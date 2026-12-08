import {createHash,randomUUID} from 'node:crypto';
import {db} from './supabase-db.js';
import {isSystemAdmin,requireAccounts,requireStudio} from './permissions.js';
import {machineAttendanceStorageReady,payrollAttendanceEntries} from './payroll.js';
import {payrollWorkDay,systemLateWarningCutoff} from '../src/payroll-work-schedule.mjs';
import {calculatePayrollDay,defaultPayrollPolicy,payrollClock,payrollPolicyStart,preferredPayrollPunch,preparedPayrollAmounts} from '../src/payroll-policy.mjs';

const storage='enlighten_operational.payroll_attendance_entries';
const fail=(message,statusCode=400)=>Object.assign(new Error(message),{statusCode});
const active=value=>['true','yes','1','y'].includes(String(value??'').toLowerCase());
const isoDay=(now=Date.now())=>new Date(Number(now)+330*60000).toISOString().slice(0,10);
const dateValid=date=>/^20\d{2}-(?:0[1-9]|1[0-2])-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date;
const monthValid=month=>/^20\d{2}-(?:0[1-9]|1[0-2])$/.test(month);
const canManage=user=>isSystemAdmin(user)||user.departmentKey==='hr';
function access(user,{manage=false,write=false}={}){
  requireStudio(user);
  if(!(canManage(user)||!manage&&user.departmentKey==='accounts'))throw fail('Payroll access required.',403);
  if(write&&String(user.appAccess).toLowerCase()==='viewer')throw fail('View only access.',403);
}

async function employees(reader,id=null){
  const rows=await reader.rows("SELECT cells FROM enlighten_operational.people WHERE ($1::text IS NULL OR cells->>'userId'=$1)",[id]);
  return rows.map(row=>row.cells).filter(person=>person.userId&&active(person.active)).map(person=>({
    id:String(person.userId),name:person.name
  }));
}

const employeeId=payload=>String(payload.employeeId||'').trim();
function localClock(value,date){
  if(payrollClock(value)!==null)return value;
  if(!value||!Number.isFinite(Date.parse(value)))return '';
  const local=new Date(Date.parse(value)+330*60000).toISOString();
  return local.startsWith(date)?local.slice(11,16):'';
}

async function studioPunches(reader,period,id){
  const rows=await reader.rows(`SELECT cells FROM enlighten_operational.studio_attendance
    WHERE cells->>'userId'=$1 AND left(coalesce(nullif(cells->>'day',''),split_part(cells->>'key','|',2)),length($2::text))=$2
    ORDER BY updated_at, record_id`,[id,period]);
  return rows.map(({cells})=>{
    const date=String(cells.day||String(cells.key||'').split('|')[1]||'').slice(0,10);
    return {employeeId:id,date,checkIn:localClock(cells.checkIn,date),checkOut:localClock(cells.checkOut,date),lateWarning:cells.lateWarning===true||cells.lateWarning==='true',lateReason:String(cells.lateReason||''),machineLateReason:String(cells.machineLateReason||'')};
  }).filter(row=>dateValid(row.date)&&(row.checkIn||row.checkOut||row.machineLateReason));
}

async function machinePunches(reader,period,id){
  const rows=await reader.rows(`SELECT to_char(attendance_date,'YYYY-MM-DD') AS date,
    coalesce(to_char(check_in,'HH24:MI'),'') AS "checkIn", coalesce(to_char(check_out,'HH24:MI'),'') AS "checkOut"
    FROM enlighten_operational.payroll_machine_attendance
    WHERE employee_id=$1 AND attendance_date >= $2::date AND attendance_date < ($2::date+$3::interval)
    ORDER BY attendance_date`,[id,period.length===4?period+'-01-01':period+'-01',period.length===4?'1 year':'1 month']);
  return rows.map(row=>({...row,employeeId:id}));
}

async function systemSiteVisits(reader,period,id){
  const rows=await reader.rows(`SELECT visits.cells, project.cells->>'projectName' AS "projectName"
    FROM enlighten_operational.site_punch_ins visits
    LEFT JOIN LATERAL (SELECT p.cells FROM enlighten_operational.projects p
      WHERE p.cells->>'projectId'=visits.cells->>'projectId' LIMIT 1) project ON true
    WHERE visits.cells->>'userId'=$1 ORDER BY visits.record_id`,[id]);
  return rows.flatMap(({cells,projectName})=>{
    const timestamp=Date.parse(cells.checkInAt||cells.checkOutAt);
    if(!Number.isFinite(timestamp))return [];
    const date=isoDay(timestamp);
    if(!date.startsWith(period))return [];
    const work=String(cells.mom||cells.purpose||'').trim();
    return [{id:'system-site-'+cells.punchId,kind:'siteVisit',source:'System site visit',employeeId:id,date,
      details:projectName||cells.projectId,work:/^site visit$/i.test(work)?'':work,
      start:localClock(cells.checkInAt,date),end:localClock(cells.checkOutAt,date)}];
  });
}

const officePunchForVisit=visit=>payrollClock(visit.start)!==null&&payrollClock(visit.end)!==null&&visit.start<visit.end;

function mergeSiteVisits(system,manual){
  const rows=new Map(system.map(entry=>[JSON.stringify([entry.date,entry.start,entry.end]),entry]));
  for(const entry of manual){
    const key=JSON.stringify([entry.date,entry.start,entry.end]),prior=rows.get(key);
    if(!prior?.work||entry.work)rows.set(key,entry);
  }
  return [...rows.values()];
}

function matchPunches(studio,machine){
  const system=new Map(studio.map(row=>[row.date,row]));
  const device=new Map(machine.map(row=>[row.date,row]));
  return [...new Set([...system.keys(),...device.keys()])].sort().map(date=>{
    const app=system.get(date),imported=device.get(date);
    return {...preferredPayrollPunch(app,imported),date,system:app||null,machine:imported||null};
  });
}

export async function getPayrollAttendanceRegister(payload,{user,database=db,machineVerified=false,allowWrites=false}){
  access(user);
  const year=String(payload.year||''),id=employeeId(payload);
  if(!/^20\d{2}$/.test(year)||!id)throw fail('Choose an employee and attendance year.');
  return database.transaction(async tx=>{
    if(!(await employees(tx,id)).length)throw fail('Choose an active employee.');
    const system=await studioPunches(tx,year,id);
    const machineAvailable=machineVerified||await machineAttendanceStorageReady(tx);
    const entriesAvailable=machineVerified||await payrollStorageReady(tx);
    const machine=machineAvailable?await machinePunches(tx,year,id):[];
    const records=entriesAvailable?await payrollAttendanceEntries(tx,year,id):[];
    const holidays=records.filter(entry=>entry.kind==='holiday');
    const holidayDays=new Set(holidays.map(entry=>entry.date));
    const policies=entriesAvailable&&year>=payrollPolicyStart.slice(0,4)?await setupRecords(tx,year+'-12',id):[];
    const visits=mergeSiteVisits(await systemSiteVisits(tx,year,id),records.filter(entry=>entry.kind==='siteVisit'));
    const rows=matchPunches(system,machine).map(row=>{
      const policy=activeTimingPolicy(policies,row.date);
      const warningArrival=policy?.arrival;
      const machineWarning=Boolean(warningArrival&&row.machine?.checkIn>warningArrival
        &&!payrollWorkDay(row.date).dayOff&&!holidayDays.has(row.date));
      return {...row,warningArrival,machineWarning};
    });
    const editable=allowWrites&&String(user.appAccess).toLowerCase()!=='viewer';
    return {rows,entries:[...holidays,...visits,...records.filter(entry=>entry.kind==='officeOvertime')],machineVerified,machineAvailable,
      canImportMachine:editable&&machineAvailable,canEditEntries:editable&&entriesAvailable};
  },{readOnly:true});
}

async function payrollStorageReady(reader){
  const [row]=await reader.rows('SELECT to_regclass($1)::text AS relation',[storage]);
  return Boolean(row?.relation);
}

async function requirePayrollStorage(reader){
  if(!await payrollStorageReady(reader))throw fail('Payroll settings storage is unavailable. Apply the payroll attendance migration.',503);
}

async function setupRecords(reader,month,id=null){
  const rows=await reader.rows(`SELECT (cells->>'dataJson')::jsonb AS data FROM ${storage}
    WHERE (cells->>'dataJson')::jsonb->>'kind' IN ('salary','policy')
      AND left((cells->>'dataJson')::jsonb->>'date',7)<=$1
      AND ($2::text IS NULL OR (cells->>'dataJson')::jsonb->>'kind'='policy' OR (cells->>'dataJson')::jsonb->>'employeeId'=$2)
    ORDER BY (cells->>'dataJson')::jsonb->>'date' DESC,record_id DESC`,[month,id]);
  return rows.map(row=>row.data);
}

const profileFor=(rows,id)=>rows.find(record=>record.kind==='salary'&&record.employeeId===id)||null;
const policyFor=rows=>rows.find(record=>record.kind==='policy')||defaultPayrollPolicy;

function activeTimingPolicy(rows,day){
  if(day<payrollPolicyStart)return null;
  const policy=rows.find(record=>record.kind==='policy'&&record.date<=day);
  return policy?.noticeIssued===true?policy:null;
}

export async function pendingMachineExplanations(tx,id,today,records){
  if(today<payrollPolicyStart||!await payrollStorageReady(tx)||!await machineAttendanceStorageReady(tx))return [];
  const policies=await setupRecords(tx,today.slice(0,7),id);
  if(!policies.some(record=>record.kind==='policy'&&record.noticeIssued===true))return [];
  const holidays=await tx.rows(`SELECT (cells->>'dataJson')::jsonb->>'date' AS date FROM ${storage}
    WHERE (cells->>'dataJson')::jsonb->>'kind'='holiday'
      AND (cells->>'dataJson')::jsonb->>'date' BETWEEN $1 AND $2`,[payrollPolicyStart,today]);
  const holidayDays=new Set(holidays.map(row=>row.date));
  const explained=new Set(records.filter(row=>row.machineLateReason||row.lateReason)
    .map(row=>String(row.day||String(row.key||'').split('|')[1]||'').slice(0,10)));
  const punches=await tx.rows(`SELECT to_char(attendance_date,'YYYY-MM-DD') AS date,to_char(check_in,'HH24:MI') AS "checkIn"
    FROM enlighten_operational.payroll_machine_attendance
    WHERE employee_id=$1 AND attendance_date BETWEEN $2::date AND $3::date AND check_in IS NOT NULL
    ORDER BY attendance_date DESC`,[id,payrollPolicyStart,today]);
  return punches.filter(({date,checkIn})=>{
    const policy=activeTimingPolicy(policies,date);
    return policy&&checkIn>policy.arrival&&!holidayDays.has(date)&&!payrollWorkDay(date).dayOff&&!explained.has(date);
  });
}

export async function lateCheckInArrival(tx,day,clock){
  const cutoff=systemLateWarningCutoff;
  if(clock<=cutoff||payrollWorkDay(day).dayOff)return '';
  if(!await payrollStorageReady(tx))return cutoff;
  const entries=await payrollAttendanceEntries(tx,day.slice(0,7));
  return entries.some(entry=>entry.kind==='holiday'&&entry.date===day)?'':cutoff;
}

export async function getPayrollSetup(payload,{user,database=db}){
  access(user,{manage:true});
  const month=String(payload.month||'');
  if(!monthValid(month))throw fail('Choose a valid effective month.');
  return database.transaction(async tx=>{
    await requirePayrollStorage(tx);
    const people=await employees(tx);
    const rows=await setupRecords(tx,month);
    return {policy:policyFor(rows),people:people.map(person=>({...person,salary:profileFor(rows,person.id)}))};
  },{readOnly:true});
}

function policyInput(input){
  const policy=Object.fromEntries(Object.keys(defaultPayrollPolicy).map(key=>[key,input[key]]));
  const {arrival,departure,grace,secondPenalty,halfDayAfter,lunchStart,lunchEnd,afternoonCapHours}=policy;
  const times=[arrival,grace,secondPenalty,halfDayAfter,lunchStart,lunchEnd,departure].map(payrollClock);
  if(times.some((time,i)=>time===null||i>0&&time<=times[i-1])||times[6]+30>=1440||
    !Number.isFinite(afternoonCapHours)||afternoonCapHours<=0||afternoonCapHours>(times[6]-times[5])/60){
    throw fail('Enter ordered shift, cutoff and lunch times and a valid afternoon credit cap.');
  }
  return policy;
}

async function upsert(tx,row,user){
  await tx.query(`INSERT INTO ${storage} (cells) VALUES ($1::jsonb)
    ON CONFLICT ((cells->>'id')) DO UPDATE SET cells=excluded.cells,updated_at=clock_timestamp()`,
  [JSON.stringify({id:row.id,dataJson:JSON.stringify(row),updatedBy:user.email,updatedAt:new Date().toISOString()})]);
  return row;
}

export async function savePayrollSetup(payload,{user,database=db}){
  access(user,{manage:true,write:true});
  const month=String(payload.month||''),id=employeeId(payload);
  if(!monthValid(month))throw fail('Choose a valid effective month.');
  const date=month+'-01';
  return database.transaction(async tx=>{
    if(payload.kind==='policy'){
      if(date<payrollPolicyStart)throw fail('The new timing rules begin in January 2027.');
      if(payload.noticeIssued!==true)throw fail('Confirm that the office notice was issued before activating the timing rules.');
      await requirePayrollStorage(tx);
      return upsert(tx,{...policyInput(payload),kind:'policy',id:'pay-policy-'+month,date,noticeIssued:true},user);
    }
    if(payload.kind!=='salary'||!(await employees(tx,id)).length)throw fail('Choose an active employee.');
    const gross=Number(payload.gross),multiplier=Number(payload.multiplier),method=payload.method;
    if(!Number.isFinite(gross)||gross<.01||gross>100000000||!Number.isFinite(multiplier)||multiplier<0||multiplier>5||
      !['Working days','Calendar days'].includes(method))throw fail('Enter salary, daily wage basis and a valid overtime multiplier.');
    await requirePayrollStorage(tx);
    return upsert(tx,{id:'pay-salary-'+id+'-'+month,kind:'salary',employeeId:id,date,gross:Math.round(gross*100)/100,method,multiplier},user);
  });
}

export async function savePayrollOfficeOvertime(payload,{user,database=db,now=Date.now()}){
  access(user,{write:true});
  const approve=payload.action==='decide';
  if(approve)access(user,{manage:true,write:true});
  const id=String(payload.id||randomUUID()),key='office-ot-'+id;
  if(!/^[a-f0-9-]{36}$/i.test(id))throw fail('Invalid overtime record.');
  return database.transaction(async tx=>{
    await requirePayrollStorage(tx);
    if(approve){
      if(typeof payload.approved!=='boolean')throw fail('Choose approve or reject.');
      const [existing]=await tx.rows(`SELECT (cells->>'dataJson')::jsonb AS data FROM ${storage} WHERE cells->>'id'=$1 FOR UPDATE`,[key]);
      if(existing?.data?.kind!=='officeOvertime')throw fail('Overtime request not found.',404);
      return upsert(tx,{...existing.data,approved:payload.approved,reviewedBy:user.email,reviewedAt:new Date(now).toISOString()},user);
    }
    const {date,start,end}=payload;
    const person=employeeId(payload),details=String(payload.details||'').trim();
    if(!dateValid(date)||date>isoDay(now)||payrollClock(start)===null||payrollClock(end)===null||
      end<=start||!details||details.length>240||!(await employees(tx,person)).length)throw fail('Enter an employee, date, overtime hours and work remark.');
    const row={id:key,kind:'officeOvertime',date,employeeId:person,start,end,details,approved:null};
    const result=await tx.query(`INSERT INTO ${storage} (cells) VALUES ($1::jsonb)
      ON CONFLICT ((cells->>'id')) DO NOTHING`,[JSON.stringify({id:key,dataJson:JSON.stringify(row),updatedBy:user.email,updatedAt:new Date(now).toISOString()})]);
    if(!result.rowCount)throw fail('This overtime request already exists.',409);
    return row;
  });
}

export async function listPayrollOfficeOvertime(payload,{user,database=db}){
  access(user);
  const month=String(payload.month||'');
  if(!monthValid(month))throw fail('Choose a valid month.');
  await requirePayrollStorage(database);
  const rows=await payrollAttendanceEntries(database,month,employeeId(payload)||null);
  return rows.filter(row=>row.kind==='officeOvertime');
}

const punchSources=['system','machine'];
const reviewId=(id,month)=>'pay-attendance-review-'+month+':'+id;
function payrollSources(input,month){
  if(input==null)return null;
  const valid=pair=>pair&&punchSources.includes(pair.in)&&punchSources.includes(pair.out);
  if(!valid(input))throw fail('Choose a system or machine source for both punches.');
  const overrides=Object.entries(input.days||{});
  if(overrides.length>31||overrides.some(([date,pair])=>!dateValid(date)||!date.startsWith(month+'-')||!valid(pair))){
    throw fail('Choose valid daily punch sources for this payroll month.');
  }
  return {in:input.in,out:input.out,days:Object.fromEntries(overrides.sort(([a],[b])=>a.localeCompare(b))
    .map(([date,pair])=>[date,{in:pair.in,out:pair.out}]))};
}

function selectedPunch(row,source){
  if(!row||!source)return row;
  const checkIn=row[source.in]?.checkIn||'',checkOut=row[source.out]?.checkOut||'';
  if(!checkIn&&!checkOut)return null;
  return {checkIn,checkOut,source:(source.in==='system'?'System':'Machine')+' in / '+(source.out==='system'?'System':'Machine')+' out'};
}

export async function payrollAttendanceReview(tx,id,month){
  const [row]=await tx.rows(`SELECT (cells->>'dataJson')::jsonb AS data FROM ${storage}
    WHERE cells->>'id'=$1`,[reviewId(id,month)]);
  return row?.data||null;
}

export async function listPayrollAttendanceReviews({month},{user,database=db}){
  requireAccounts(user);
  if(!monthValid(String(month||'')))throw fail('Choose a payroll month.');
  if(!await payrollStorageReady(database))return [];
  return database.rows(`SELECT data->>'employeeId' AS "employeeId",data->>'status' AS status
    FROM (SELECT (cells->>'dataJson')::jsonb AS data FROM ${storage}) reviews
    WHERE data->>'kind'='payrollAttendanceReview' AND left(data->>'date',7)=$1
      AND data->>'status' IN ('underReview','finalized')`,[month]);
}

export async function updatePayrollAttendanceReview(payload,{user,database=db,machineVerified=false,now=Date.now()}){
  requireAccounts(user,{write:true});
  if(!machineVerified)throw fail('Machine attendance has not been verified for this environment.',409);
  const id=employeeId(payload),date=String(payload.date||''),month=date.slice(0,7);
  if(!id||!dateValid(date)||!['freeze','finalize','return'].includes(payload.action))throw fail('Choose an employee, month and review action.');
  return database.transaction(async tx=>{
    await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[reviewId(id,month)]);
    const existing=await payrollAttendanceReview(tx,id,month);
    if(existing?.status==='finalized')throw fail('Attendance is already finalized.',409);
    const reviewedAt=new Date(now).toISOString();
    if(payload.action==='freeze'){
      if(existing?.status==='underReview')throw fail('Attendance is already under review.',409);
      const sources=payrollSources(payload.sources,month);
      if(!sources)throw fail('Select both punch sources before freezing attendance.');
      const summary=await preparePayrollMonth(tx,{employeeId:id,date,sources},{machineVerified,now});
      if(summary.blockers.length)throw fail(summary.blockers[0],409);
      if(summary.version!==payload.version)throw fail('Attendance changed. Reload and review it before freezing.',409);
      await upsert(tx,{id:reviewId(id,month),kind:'payrollAttendanceReview',employeeId:id,date:month+'-01',
        status:'underReview',summary,sources,frozenBy:user.email,frozenAt:reviewedAt},user);
    }else{
      if(existing?.status!=='underReview'||existing.summary.version!==payload.version)throw fail('Reload the current attendance review.',409);
      const status=payload.action==='return'?'returned':'finalized';
      await upsert(tx,{...existing,status,reviewedBy:user.email,reviewedAt},user);
    }
    return {updated:true};
  });
}

export async function preparePayrollMonth(tx,payload,{machineVerified=true,now=Date.now()}={}){
  const id=employeeId(payload),date=String(payload.date||''),month=date.slice(0,7);
  if(!dateValid(date)||!(await employees(tx,id)).length)throw fail('Choose an active employee and valid payroll month.');
  const sources=payrollSources(payload.sources,month);
  const office=await studioPunches(tx,month,id),machine=machineVerified?await machinePunches(tx,month,id):[];
  const storageReady=machineVerified||await payrollStorageReady(tx);
  const entries=storageReady?await payrollAttendanceEntries(tx,month,id):[];
  const siteVisits=mergeSiteVisits(await systemSiteVisits(tx,month,id),entries.filter(entry=>entry.kind==='siteVisit'));
  const records=storageReady?await setupRecords(tx,month,id):[];
  const paid=(await tx.rows(`SELECT cells FROM enlighten_operational.studio_leave_requests
    WHERE cells->>'userId'=$1 AND cells->>'status'='Approved'`,[id])).map(row=>row.cells)
    .filter(row=>String(row.paid??'').toLowerCase()!=='false'&&!/unpaid/i.test(String(row.leaveType||row.type||'')));
  const dayCount=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),0)).getUTCDate();
  const holidayDates=new Set(entries.filter(entry=>entry.kind==='holiday').map(entry=>entry.date));
  const punches=new Map(matchPunches(office,machine).map(row=>[row.date,row]));
  const rule=policyFor(records),salary=profileFor(records,id),today=isoDay(now);
  const timingRulesActive=date>=payrollPolicyStart&&rule.noticeIssued===true;
  const days=Array.from({length:dayCount},(_,i)=>{
    const day=month+'-'+String(i+1).padStart(2,'0'),rawPunch=punches.get(day),elapsed=day<=today;
    const punch=selectedPunch(rawPunch,sources?.days[day]||sources);
    const visits=siteVisits.filter(entry=>entry.date===day);
    const overtime=entries.filter(entry=>entry.kind==='officeOvertime'&&entry.date===day);
    const result=calculatePayrollDay(day,{punch:elapsed?punch:null,visits:elapsed?visits:[],officeOvertime:elapsed?overtime:[],
      policy:rule,applyTimingRules:timingRulesActive,holiday:holidayDates.has(day),paidLeave:elapsed&&paid.some(row=>row.from?.slice(0,10)<=day&&row.to?.slice(0,10)>=day)});
    const unfinishedVisit=elapsed&&visits.some(visit=>!officePunchForVisit(visit));
    const inTime=[punch?.checkIn,...visits.map(visit=>visit.start)].filter(Boolean).sort()[0]||'';
    const outTime=[punch?.checkOut,...visits.map(visit=>visit.end)].filter(Boolean).sort().at(-1)||'';
    return {...result,checked:result.checked||unfinishedVisit,incomplete:result.incomplete||unfinishedVisit,
      checkIn:inTime,checkOut:outTime,system:rawPunch?.system||null,machine:rawPunch?.machine||null,source:[punch?.source,visits.length?(visits.some(visit=>visit.source)?'System site visit':'Site visit'):''].filter(Boolean).join(' + ')};
  });
  const total=field=>days.reduce((sum,row)=>sum+row[field],0);
  const working=days.filter(day=>day.working).length;
  const present=Number(total('present').toFixed(6));
  const leave=total('leave'),overtimeMinutes=total('overtimeMinutes');
  const hours=Number((overtimeMinutes/60).toFixed(6)),lateMinutes=total('lateMinutes');
  const dayHours=(payrollClock(rule.departure)-payrollClock(rule.arrival)-payrollClock(rule.lunchEnd)+payrollClock(rule.lunchStart))/60;
  const incomplete=days.filter(day=>day.incomplete).map(day=>day.date);
  const overtimeReview=days.filter(day=>day.overtimeReview).map(day=>day.date);
  const overtimeRemarks=days.flatMap(day=>day.overtimeRemarks);
  const blockers=[];
  if(!machineVerified)blockers.push('Machine attendance has not been verified for this environment.');
  if(storageReady&&!salary)blockers.push('HR needs to set this employee’s salary for the selected month.');
  if(machineVerified&&date>=payrollPolicyStart&&!timingRulesActive)blockers.push('HR needs to issue the office notice and activate the new timing rules.');
  if(month>=today.slice(0,7))blockers.push('The payroll month is still open.');
  if(incomplete.length)blockers.push('Review incomplete punches before posting.');
  if(overtimeReview.length)blockers.push('Review pending overtime or site visits missing a work remark.');
  const hoursPerDay=timingRulesActive?dayHours:8;
  const amounts=salary&&working?preparedPayrollAmounts({gross:Math.round(salary.gross*100),working,present,leave,hours,
    multiplier:salary.multiplier,divisor:salary.method==='Calendar days'?dayCount:working,dayHours:hoursPerDay}):null;
  const version=createHash('sha256').update(JSON.stringify({id,month,salary,rule,days,sources})).digest('hex');
  return {month,working,present,leave,hours,dayHours:hoursPerDay,amounts,lateMinutes,incomplete,overtimeReview,
    overtimeRemarks,blockers,salary,version,days,machineVerified,sources};
}

export async function getPayrollDraft(payload,{user,database=db,machineVerified=false,now=Date.now()}){
  requireAccounts(user);
  return database.transaction(async tx=>{
    const id=employeeId(payload),month=String(payload.date||'').slice(0,7);
    const review=machineVerified&&id&&monthValid(month)?await payrollAttendanceReview(tx,id,month):null;
    if(review&&['underReview','finalized'].includes(review.status)){
      return {...review.summary,review:{status:review.status,frozenBy:review.frozenBy,frozenAt:review.frozenAt,
        reviewedBy:review.reviewedBy,reviewedAt:review.reviewedAt}};
    }
    return preparePayrollMonth(tx,payload,{machineVerified,now});
  },{readOnly:true});
}
