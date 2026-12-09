import {createHash,randomUUID} from 'node:crypto';
import {db} from './supabase-db.js';
import {isSystemAdmin,requireAccounts,requireStudio,requireSystemAdmin} from './permissions.js';
import {machineAttendanceStorageReady,machinePunchColumns,payrollAttendanceEntries} from './payroll.js';
import {machineAttendanceCutoff,payrollWorkDay,systemLateWarningCutoff} from '../src/payroll-work-schedule.mjs';
import {calculatePayrollDay,defaultPayrollPolicy,officeOvertimeStart,payrollClock,payrollPolicyStart,preferredPayrollPunch,preparedPayrollAmounts} from '../src/payroll-policy.mjs';

import {meetingParticipantTokens_} from './meeting-participants.js';
import {attendanceDaySelected,attendanceDraftEntries,attendanceReviewMissingPunches,attendanceSelectionStatus,frozenAttendanceSummaryStatus,needsAttendanceChoices,selectedPayrollPunch} from '../src/payroll-attendance-review.mjs';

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
    ${machinePunchColumns}
    FROM enlighten_operational.payroll_machine_attendance punch
    WHERE employee_id=$1 AND attendance_date >= $2::date AND attendance_date < ($2::date+$3::interval)
    ORDER BY attendance_date`,[id,period.length===4?period+'-01-01':period+'-01',period.length===4?'1 year':'1 month']);
  return rows.map(row=>({...row,employeeId:id}));
}

export async function payrollMomVisits(reader,period,id,{includeUnlinked=false}={}){
  const rows=await reader.rows(`SELECT visits.cells, project.cells->>'projectName' AS "projectName"
    FROM enlighten_operational.site_punch_ins visits
    LEFT JOIN LATERAL (SELECT p.cells FROM enlighten_operational.projects p
      WHERE p.cells->>'projectId'=visits.cells->>'projectId' LIMIT 1) project ON true
    WHERE visits.cells->>'userId'=$1 AND coalesce(visits.cells->>'siteMomOutcome','')<>'notHeld'
      AND (visits.cells->>'siteTimeSource'='MOM' OR lower(visits.cells->>'status')='checked out')
    ORDER BY visits.record_id`,[id]);
  const ownedMeetings=new Set(),ownedPunches=new Set();
  const visits=rows.flatMap(({cells,projectName})=>{
    const timestamp=Date.parse(cells.checkInAt||cells.checkOutAt);
    if(!Number.isFinite(timestamp))return [];
    const date=isoDay(timestamp);
    if(!date.startsWith(period))return [];
    const work=String(cells.mom||cells.purpose||'').trim();
    const visit={id:'system-site-'+cells.punchId,kind:'siteVisit',source:cells.siteTimeSource==='MOM'?'Site visit MOM':'Site punches',employeeId:id,date,
      details:projectName||cells.projectId,work:/^site visit$/i.test(work)?'':work,
      start:localClock(cells.checkInAt,date),end:localClock(cells.checkOutAt,date)};
    if(cells.siteTimeSource!=='MOM'&&!officePunchForVisit(visit))return [];
    if(officePunchForVisit(visit)){
      if(cells.meetingId)ownedMeetings.add(JSON.stringify([cells.projectId,cells.meetingId,date]));
      ownedPunches.add(JSON.stringify([cells.projectId,cells.punchId,date]));
    }
    return [visit];
  });
  const meetings=await reader.rows(`SELECT meetings.cells, project.cells->>'projectName' AS "projectName", linked.cells->>'userId' AS "linkedUser"
    FROM enlighten_operational.project_meetings meetings
    LEFT JOIN LATERAL (SELECT punch.cells FROM enlighten_operational.site_punch_ins punch
      WHERE punch.cells->>'projectId'=meetings.cells->>'projectId'
        AND punch.cells->>'punchId'=nullif(meetings.cells->>'sitePunchId','') LIMIT 1) linked ON true
    LEFT JOIN LATERAL (SELECT p.cells FROM enlighten_operational.projects p
      WHERE p.cells->>'projectId'=meetings.cells->>'projectId' LIMIT 1) project ON true
    WHERE left(meetings.cells->>'date',length($1::text))=$1
      AND lower(meetings.cells->>'happened') IN ('true','yes','1','y')
      AND nullif(meetings.cells->>'actualStartAt','') IS NOT NULL
      AND nullif(meetings.cells->>'actualEndAt','') IS NOT NULL`,[period]);
  for(const {cells,projectName,linkedUser} of meetings){
    if(cells.active!==undefined&&!active(cells.active)||/zoom/i.test(cells.meetingMode)||!cells.visitPlanId&&!/site|physical/i.test(cells.meetingMode))continue;
    const participants=[...new Set(meetingParticipantTokens_(cells.participantUserIds))];
    const owner=String(cells.sitePunchId?linkedUser||'':cells.visitLeadId||(participants.length===1?participants[0]:''));
    if(owner!==id&&!(includeUnlinked&&participants.includes(id)))continue;
    const date=String(cells.date).slice(0,10);
    if(!dateValid(date)||ownedMeetings.has(JSON.stringify([cells.projectId,cells.id,date]))
      ||ownedPunches.has(JSON.stringify([cells.projectId,cells.sitePunchId,date])))continue;
    const visit={id:'site-meeting-'+cells.id,kind:'siteVisit',source:'Actual site meeting',employeeId:id,date,
      details:projectName||cells.projectId,work:String(cells.mom||'').trim(),
      start:localClock(cells.actualStartAt,date),end:localClock(cells.actualEndAt,date)};
    if(officePunchForVisit(visit))visits.push(visit);
  }
  return visits;
}

const officePunchForVisit=visit=>payrollClock(visit.start)!==null&&payrollClock(visit.end)!==null&&visit.start<visit.end;
function includeLinkedVisits(visits,corrections){
  const ids=new Set(visits.map(visit=>visit.id));
  return [...visits,...corrections.flatMap(row=>row.status==='approved'&&row.linkedVisit&&!ids.has(row.linkedVisit.id)?[row.linkedVisit]:[])];
}
const punchFields=['checkIn','checkOut'];

function effectiveSystemPunch(app,visits,correction){
  const timed=visits.filter(officePunchForVisit);
  const inAt=timed.map(visit=>visit.start).sort()[0]||'';
  const outAt=timed.map(visit=>visit.end).sort().at(-1)||'';
  const siteIn=Boolean(!app?.checkIn&&inAt&&(!app?.checkOut||inAt<app.checkOut));
  const siteOut=Boolean(!app?.checkOut&&outAt&&(!app?.checkIn||outAt>app.checkIn));
  const approved=correction?.status==='approved'?correction.times:null;
  const checkIn=siteIn?inAt:approved?.checkIn||app?.checkIn||'';
  const checkOut=siteOut?outAt:approved?.checkOut||app?.checkOut||'';
  if(!app&&!checkIn&&!checkOut)return null;
  return {...app,checkIn,checkOut,siteIn,siteOut,
    correctionReason:approved?correction.reason:''};
}

function matchPunches(studio,machine,visits,corrections,id){
  const system=new Map(studio.map(row=>[row.date,row]));
  const device=new Map(machine.map(row=>[row.date,row]));
  const byDate=new Map();
  for(const visit of visits){
    if(!byDate.has(visit.date))byDate.set(visit.date,[]);
    byDate.get(visit.date).push(visit);
  }
  const fixes=new Map(corrections.map(row=>[row.date,row]));
  return [...new Set([...system.keys(),...device.keys(),...byDate.keys(),...fixes.keys()])].sort().map(date=>{
    const app=effectiveSystemPunch(system.get(date),byDate.get(date)||[],fixes.get(date)),imported=device.get(date);
    return {...preferredPayrollPunch(app,imported),date,employeeId:id,system:app,machine:imported||null};
  });
}

const isPunchCorrection=row=>row.kind==='missedPunchCorrection';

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
    const corrections=records.filter(isPunchCorrection);
    const visits=includeLinkedVisits(await payrollMomVisits(tx,year,id),corrections);
    const officeOvertime=records.filter(entry=>entry.kind==='officeOvertime');
    const rows=matchPunches(system,machine,visits,corrections,id).map(row=>{
      const policy=activeTimingPolicy(policies,row.date);
      const warningArrival=policy?.arrival;
      const machineWarning=Boolean(warningArrival&&row.machine?.checkIn>warningArrival
        &&!payrollWorkDay(row.date).dayOff&&!holidayDays.has(row.date));
      const {halfDay,lateMinutes,overtimeMinutes,recordedOvertimeMinutes}=calculatePayrollDay(row.date,{
        punch:row,visits:visits.filter(visit=>visit.date===row.date),
        officeOvertime:officeOvertime.filter(entry=>entry.date===row.date),
        holiday:holidayDays.has(row.date),policy:policy||defaultPayrollPolicy,applyTimingRules:Boolean(policy)
      });
      return {...row,warningArrival,machineWarning,halfDay,lateMinutes,overtimeMinutes,recordedOvertimeMinutes};
    });
    const frozenDays=frozenAttendanceRegister(records,policies,officeOvertime,visits);
    const editable=allowWrites&&String(user.appAccess).toLowerCase()!=='viewer';
    return {rows,entries:[...holidays,...visits,...officeOvertime],frozenDays,machineVerified,machineAvailable,
      canImportMachine:editable&&machineAvailable,canEditEntries:editable&&entriesAvailable,canReviewAttendance:editable&&entriesAvailable&&machineAvailable};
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
  const punches=await tx.rows(`SELECT to_char(attendance_date,'YYYY-MM-DD') AS date,${machinePunchColumns}
    FROM enlighten_operational.payroll_machine_attendance punch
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
  const {arrival,departure,grace,halfDayAfter,lunchStart,lunchEnd}=policy;
  const times=[arrival,grace,halfDayAfter,lunchStart,lunchEnd,departure].map(payrollClock);
  if(times.some((time,i)=>time===null||i>0&&time<=times[i-1])||times.at(-1)+30>=1440){
    throw fail('Enter ordered shift, cutoff and lunch times.');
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
    const previous=profileFor(await setupRecords(tx,month,id),id)?.payslipProfile;
    const input=payload.payslipProfile;
    const payslipProfile=input?Object.fromEntries(
      Object.entries({employeeCode:50,address:500,state:100,pin:20}).map(([key,max])=>[key,String(input[key]||'').trim().slice(0,max)])
    ):previous;
    return upsert(tx,{id:'pay-salary-'+id+'-'+month,kind:'salary',employeeId:id,date,gross:Math.round(gross*100)/100,method,multiplier,payslipProfile},user);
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
      if(existing.data.approved===payload.approved)return existing.data;
      if(payload.approved&&!(now<officeOvertimeStart(existing.data.date,existing.data.start))){
        throw fail('Office overtime must be approved before its start time.',409);
      }
      return upsert(tx,{...existing.data,approved:payload.approved,reviewedBy:user.email,reviewedAt:new Date(now).toISOString()},user);
    }
    const {date,start,end}=payload;
    const person=employeeId(payload),details=String(payload.details||'').trim();
    if(!dateValid(date)||payrollClock(start)===null||payrollClock(end)===null||
      end<=start||!details||details.length>240||!(await employees(tx,person)).length)throw fail('Enter an employee, date, overtime hours and work remark.');
    if(!(now<officeOvertimeStart(date,start)))throw fail('Request office overtime before its start time.',409);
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

function siteVisitsByDay(visits){
  const byDay=new Map();
  for(const visit of visits){
    if(!officePunchForVisit(visit))continue;
    if(!byDay.has(visit.date))byDay.set(visit.date,new Map());
    byDay.get(visit.date).set(visit.id,visit);
  }
  return byDay;
}

function siteOvertimeVisits(frozen,current){
  return [...new Map([...(frozen||[]).map(visit=>[visit.id,visit]),...(current||[])]).values()];
}

function frozenAttendanceRegister(records,policies,officeOvertime,visits){
  const reviews=records.filter(record=>record.kind==='payrollAttendanceReview'&&lockedAttendance(record));
  const approved=new Map(officeOvertime.map(entry=>[entry.id,entry]));
  const currentSites=siteVisitsByDay(visits);
  return reviews.flatMap(review=>{
    const id=review.employeeId;
    if(!review.inputs)return (review.summary?.days||[]).map(day=>({...frozenAttendanceSummaryStatus(day),employeeId:id}));
    return review.inputs.map(day=>{
      const overtime=(day.overtime||[]).map(entry=>approved.has(entry.id)?approved.get(entry.id):entry);
      const overtimeVisits=siteOvertimeVisits(day.visits,currentSites.get(day.date));
      return {date:day.date,employeeId:id,system:day.system,machine:day.machine,holiday:day.holiday,visits:day.visits,overtimeVisits,
        ...attendanceSelectionStatus({...day,overtime,overtimeVisits},review.sources?.days?.[day.date]||
         (review.sources?.in?review.sources:null),activeTimingPolicy(policies,day.date))};
    });
  });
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

const attendanceVersion=days=>createHash('sha256').update(JSON.stringify(days)).digest('hex');
const draftValues=(entries,key)=>Object.fromEntries(Object.entries(entries).map(([date,endpoints])=>
  [date,Object.fromEntries(Object.entries(endpoints).map(([endpoint,choice])=>[endpoint,choice[key]]))]));
const reviewMetadata=review=>review?{status:review.status,frozenBy:review.frozenBy,frozenAt:review.frozenAt,
  reviewedBy:review.reviewedBy,reviewedAt:review.reviewedAt}:null;

export async function getPayrollAttendanceSelection(payload,{user,database=db}){
  requireAccounts(user);
  return database.transaction(async tx=>{
    await requirePayrollStorage(tx);
    const month=String(payload.date||'').slice(0,7),id=employeeId(payload);
    if(!monthValid(month)||!id)throw fail('Choose an employee and attendance month.');
    const existing=await payrollAttendanceReview(tx,id,month);
    const locked=['underReview','finalized'].includes(existing?.status);
    let days=locked?existing.inputs:null;
    let sources=existing?.sources||null;
    if(!days){
      ({days}=await readPayrollDays(tx,payload,{machineAvailable:await machineAttendanceStorageReady(tx)}));
      if(locked&&existing.summary?.days){
        const snapshot=new Map(existing.summary.days.map(day=>[day.date,day]));
        days=days.map(day=>({...day,system:snapshot.get(day.date)?.system,machine:snapshot.get(day.date)?.machine}));
        if(sources?.in&&sources.out){
          sources={days:Object.fromEntries(days.map(day=>[day.date,sources.days?.[day.date]||{in:sources.in,out:sources.out}]))};
        }
      }
    }
    const timingPolicy=month>=payrollPolicyStart.slice(0,7)?
      activeTimingPolicy(await setupRecords(tx,month,id),month+'-01'):null;
    const currentEntries=locked?await payrollAttendanceEntries(tx,month,id):null;
    const currentOvertime=currentEntries?new Map(currentEntries.filter(entry=>entry.kind==='officeOvertime').map(entry=>[entry.id,entry])):null;
    const currentSites=currentEntries?siteVisitsByDay(includeLinkedVisits(await payrollMomVisits(tx,month,id),
      currentEntries.filter(isPunchCorrection))):null;
    const inputVersion=attendanceVersion(days);
    if(!locked){
      if(existing?.draftTimes){
        sources={days:draftValues(attendanceDraftEntries(days,sources?.days,existing.draftTimes),'source')};
      }else if(existing?.inputVersion!==inputVersion){
        sources=null;
      }
    }
    const viewDays=currentOvertime?days.map(day=>({...day,
      overtimeVisits:siteOvertimeVisits(day.visits,currentSites.get(day.date)),
      overtime:(day.overtime||[]).map(entry=>
      currentOvertime.has(entry.id)?currentOvertime.get(entry.id):entry)})):days;
    return {days:viewDays,timingPolicy,frozenSummary:locked&&!existing.inputs?existing.summary?.days:null,
      version:locked?(existing.version||existing.summary.version):inputVersion,
      sources,draftVersion:locked?null:existing?.version||null,review:reviewMetadata(existing)};
  },{readOnly:true});
}

export async function updatePayrollAttendanceReview(payload,{user,database=db,now=Date.now()}){
  requireAccounts(user,{write:true});
  const id=employeeId(payload),date=String(payload.date||''),month=date.slice(0,7);
  if(!id||!dateValid(date)||!['saveDraft','freeze','finalize','return'].includes(payload.action))throw fail('Choose an employee, month and review action.');
  return database.transaction(async tx=>{
    await requirePayrollStorage(tx);
    await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[reviewId(id,month)]);
    const existing=await payrollAttendanceReview(tx,id,month);
    if(existing?.status==='finalized')throw fail('Attendance is already finalized.',409);
    const reviewedAt=new Date(now).toISOString();
    if(payload.action==='freeze'||payload.action==='saveDraft'){
      if(existing?.status==='underReview')throw fail('Attendance is already under review.',409);
      if((payload.draftVersion||null)!==(existing?.version||null))throw fail('Attendance choices changed. Reload before saving.',409);
      if(!await machineAttendanceStorageReady(tx))throw fail('Machine attendance storage is unavailable.',503);
      const {days}=await readPayrollDays(tx,payload,{machineAvailable:true});
      const version=attendanceVersion(days);
      if(version!==payload.version)throw fail('Attendance changed. Reload punches and review before saving.',409);
      if(payload.action==='saveDraft'){
        const draft=attendanceDraftEntries(days,payload.sources?.days);
        const draftVersion=randomUUID();
        await upsert(tx,{id:reviewId(id,month),kind:'payrollAttendanceReview',employeeId:id,date:month+'-01',
          status:'draft',inputVersion:version,version:draftVersion,sources:{days:draftValues(draft,'source')},
          draftTimes:draftValues(draft,'time'),draftSavedBy:user.userId,draftSavedAt:reviewedAt},user);
        return {updated:true,draftVersion};
      }
      if(month>=isoDay(now).slice(0,7))throw fail('Complete attendance after the month ends.',409);
      const unresolved=days.flatMap(day=>{
        const missing=attendanceReviewMissingPunches(day);
        return missing.length?[{date:day.date,missing}]:[];
      });
      if(unresolved.length){
        const detail=unresolved.map(({date,missing})=>date+' (check-'+missing.join(' and check-')+')').join(', ');
        const waiting=unresolved.some(day=>now<machineAttendanceCutoff(day.date));
        throw fail((waiting?'Wait for the Monday upload deadline for missing punches: ':
          'Resolve missed punches in Attendance before freezing this month: ')+detail+'.',409);
      }
      const choices=payload.sources?.days;
      const required=days.filter(needsAttendanceChoices);
      if(required.some(day=>!attendanceDaySelected(day,choices?.[day.date])))throw fail('Confirm both punches for every required date. Check that each selected checkout is after check-in.');
      const sources={days:Object.fromEntries(required.map(({date})=>[date,{in:choices[date].in,out:choices[date].out}]))};
      await upsert(tx,{id:reviewId(id,month),kind:'payrollAttendanceReview',employeeId:id,date:month+'-01',
        status:'underReview',inputs:days,inputVersion:version,version:randomUUID(),sources,frozenBy:user.email,frozenAt:reviewedAt},user);
    }else{
      if(existing?.status!=='underReview'||(existing.version||existing.summary.version)!==payload.version)throw fail('Reload the current attendance review.',409);
      const status=payload.action==='return'?'returned':'finalized';
      await upsert(tx,{...existing,status,reviewedBy:user.email,reviewedAt},user);
    }
    return {updated:true};
  });
}

async function readPayrollDays(tx,payload,{machineAvailable}){
  const id=employeeId(payload),date=String(payload.date||''),month=date.slice(0,7);
  if(!dateValid(date)||!(await employees(tx,id)).length)throw fail('Choose an active employee and valid payroll month.');
  const office=await studioPunches(tx,month,id),machine=machineAvailable?await machinePunches(tx,month,id):[];
  const storageReady=await payrollStorageReady(tx);
  const entries=storageReady?await payrollAttendanceEntries(tx,month,id):[];
  const correctionRecords=entries.filter(isPunchCorrection);
  const siteVisits=includeLinkedVisits(await payrollMomVisits(tx,month,id),correctionRecords);
  const leave=(await tx.rows(`SELECT cells FROM enlighten_operational.studio_leave_requests
    WHERE cells->>'userId'=$1 AND cells->>'status'='Approved'`,[id])).map(row=>row.cells);
  const paid=leave.filter(row=>String(row.paid??'').toLowerCase()!=='false'&&!/unpaid/i.test(String(row.leaveType||row.type||'')));
  const dayCount=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),0)).getUTCDate();
  const holidays=new Map(entries.filter(entry=>entry.kind==='holiday').map(entry=>[entry.date,entry.details]));
  const corrections=new Map(correctionRecords.map(row=>[row.date,row]));
  const punches=new Map(matchPunches(office,machine,siteVisits,[...corrections.values()],id).map(row=>[row.date,row]));
  const days=Array.from({length:dayCount},(_,i)=>{
    const day=month+'-'+String(i+1).padStart(2,'0'),raw=punches.get(day);
    return {date:day,system:raw?.system?.checkIn||raw?.system?.checkOut?raw.system:null,machine:raw?.machine?.checkIn||raw?.machine?.checkOut?raw.machine:null,
      holiday:holidays.get(day)||'',dayOff:payrollWorkDay(day).dayOff,
      approvedLeave:leave.some(row=>row.from?.slice(0,10)<=day&&row.to?.slice(0,10)>=day),
      punchCorrection:corrections.get(day)?.status||'',
      paidLeave:paid.some(row=>row.from?.slice(0,10)<=day&&row.to?.slice(0,10)>=day),
      visits:siteVisits.filter(entry=>entry.date===day),
      overtime:entries.filter(entry=>entry.kind==='officeOvertime'&&entry.date===day)};
  });
  return {days,storageReady,corrections:[...corrections.values()]};
}

const correctionId=(id,date)=>'missed-punch:'+JSON.stringify([id,date]);
const lockedAttendance=record=>['underReview','finalized'].includes(record?.status);
const manualSiteVisits=async(tx,id,date)=>(await payrollMomVisits(tx,date.slice(0,7),id,{includeUnlinked:true}))
  .filter(visit=>visit.date===date&&officePunchForVisit(visit));

function missingMachineFields(day){
  return day.holiday||day.dayOff||day.approvedLeave||day.visits.some(officePunchForVisit)
    ?[]:punchFields.filter(field=>!day.machine?.[field]);
}

async function correctionQueue(tx,mode,payload,uid,now){
  const month=String(payload.month||isoDay(now).slice(0,7));
  if(!monthValid(month))throw fail('Choose an attendance month.');
  if(mode==='own'){
    if(!uid||!await machineAttendanceStorageReady(tx))return {requests:[],prompts:[]};
    const end=isoDay(now).slice(0,7);
    const prior=new Date(Date.UTC(Number(end.slice(0,4)),Number(end.slice(5,7))-2,1)).toISOString().slice(0,7);
    const months=[...new Set([prior,end,month])];
    const requests=[],prompts=[];
    if(!(await employees(tx,uid)).length)return {requests,prompts};
    for(const period of months){
      const {days,corrections}=await readPayrollDays(tx,{employeeId:uid,date:period+'-01'},{machineAvailable:true});
      requests.push(...corrections);
      if(lockedAttendance(await payrollAttendanceReview(tx,uid,period)))continue;
      for(const day of days){
        const missing=missingMachineFields(day);
        if(now>=machineAttendanceCutoff(day.date)&&missing.length&&(day.system||day.machine)&&!day.punchCorrection){
          prompts.push({date:day.date,missing});
        }
      }
    }
    return {requests:requests.sort((a,b)=>b.date.localeCompare(a.date)),prompts:prompts.sort((a,b)=>b.date.localeCompare(a.date))};
  }
  const id=employeeId(payload)||null;
  const records=mode==='admin'
    ?await tx.rows(`SELECT (cells->>'dataJson')::jsonb AS data FROM ${storage}
      WHERE (cells->>'dataJson')::jsonb @> '{"kind":"missedPunchCorrection","status":"submitted"}'::jsonb
      ORDER BY (cells->>'dataJson')::jsonb->>'date' DESC`)
    :(await payrollAttendanceEntries(tx,month,id)).filter(isPunchCorrection).map(data=>({data}));
  const people=new Map((await employees(tx)).map(person=>[person.id,person.name]));
  let currentDays=new Map();
  if(mode==='accounts'&&id&&people.has(id)&&records.length&&await machineAttendanceStorageReady(tx)){
    const {days}=await readPayrollDays(tx,{employeeId:id,date:month+'-01'},{machineAvailable:true});
    currentDays=new Map(days.map(day=>[day.date,day]));
  }
  return {requests:records.map(({data})=>{
    const day=currentDays.get(data.date);
    const missing=day?missingMachineFields(day):data.missing;
    return {...data,missing,covered:!missing.length,employeeName:people.get(data.employeeId)||data.employeeId};
  }),prompts:[]};
}

export async function attendancePunchCorrections(payload,{user,database=db,now=Date.now(),allowWrites=false}){
  requireStudio(user);
  const action=payload.action,mode=payload.mode,uid=String(user.userId||'');
  if(action==='list'){
    if(mode==='admin')requireSystemAdmin(user);
    else if(mode==='accounts')requireAccounts(user);
    else if(mode!=='own')throw fail('Choose a missed punch queue.');
    return database.transaction(async tx=>{
      if(!await payrollStorageReady(tx))return {requests:[],prompts:[],editable:false};
      return {...await correctionQueue(tx,mode,payload,uid,now),
        editable:allowWrites&&String(user.appAccess).toLowerCase()!=='viewer',
        canPrepare:mode==='accounts'&&user.departmentKey==='accounts'&&!isSystemAdmin(user)};
    },{readOnly:true});
  }
  if(action!=='options'&&(!allowWrites||String(user.appAccess).toLowerCase()==='viewer'||!uid))throw fail('Attendance corrections are read only.',403);
  if(action==='options')requireAccounts(user);
  else if(['submit','close','recordReason','linkSiteVisit'].includes(action))requireAccounts(user,{write:true});
  else if(['approve','return'].includes(action))requireSystemAdmin(user);
  else if(action!=='explain')throw fail('Choose a missed punch action.');
  if(action==='submit'&&isSystemAdmin(user))throw fail('An accountant must submit the correction for admin approval.',403);
  const id=action==='explain'?uid:employeeId(payload),date=String(payload.date||''),month=date.slice(0,7);
  if(!id||!dateValid(date)||now<machineAttendanceCutoff(date))throw fail('Choose a past date whose Monday upload deadline has passed.');
  const key=correctionId(id,date),at=new Date(now).toISOString();
  if(action==='options')return database.transaction(async tx=>{
    await requirePayrollStorage(tx);
    if(!await machineAttendanceStorageReady(tx))throw fail('Machine attendance storage is unavailable.',503);
    const {days,corrections}=await readPayrollDays(tx,{employeeId:id,date},{machineAvailable:true});
    const day=days.find(row=>row.date===date);
    const existing=corrections.find(row=>row.date===date)||null;
    const linked=day.visits.filter(officePunchForVisit);
    const locked=lockedAttendance(await payrollAttendanceReview(tx,id,month));
    const editable=allowWrites&&String(user.appAccess).toLowerCase()!=='viewer';
    return {missing:missingMachineFields(day),linked,existing,locked,editable,
      canPrepare:editable&&user.departmentKey==='accounts'&&!isSystemAdmin(user),
      suggested:Object.fromEntries(punchFields.map(field=>[field,day.system?.[field]||''])),
      visits:linked.length?[]:await manualSiteVisits(tx,id,date)};
  },{readOnly:true});
  return database.transaction(async tx=>{
    await requirePayrollStorage(tx);
    await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[reviewId(id,month)]);
    if(lockedAttendance(await payrollAttendanceReview(tx,id,month)))throw fail('This employee’s attendance is already locked for the month.',409);
    const [prior]=await tx.rows(`SELECT (cells->>'dataJson')::jsonb AS data FROM ${storage} WHERE cells->>'id'=$1`,[key]);
    const existing=prior?.data;
    if(existing&&payload.version!==existing.version)throw fail('This request changed. Reload it before making changes.',409);
    if(!await machineAttendanceStorageReady(tx))throw fail('Machine attendance storage is unavailable.',503);
    const {days}=await readPayrollDays(tx,{employeeId:id,date},{machineAvailable:true});
    const day=days.find(day=>day.date===date),missing=missingMachineFields(day);
    let next;
    if(['explain','recordReason','linkSiteVisit'].includes(action)){
      if(!missing.length)throw fail('This day already has machine or site-visit attendance, or is a day off.',409);
      if(existing&&!['requested','returned'].includes(existing.status))throw fail('This request has already moved to review.',409);
      const reasonType=action==='linkSiteVisit'?'siteVisit':action==='explain'?'missed':payload.reasonType;
      if(action!=='linkSiteVisit'&&!['missed','other'].includes(reasonType))throw fail('Choose a reason for the missed punch.');
      const linkedVisit=action==='linkSiteVisit'?(await manualSiteVisits(tx,id,date)).find(visit=>visit.id===payload.visitId):null;
      if(action==='linkSiteVisit'&&!linkedVisit)throw fail('Choose a recorded site visit for this employee and date.',409);
      const reason=linkedVisit?'Site visit · '+linkedVisit.details:String(payload.reason||'').trim();
      if(!reason||reason.length>500)throw fail('Enter the reason for the missed punch, up to 500 characters.');
      next={id:key,kind:'missedPunchCorrection',employeeId:id,date,reason,reasonType,missing,
        status:linkedVisit?'approved':'requested',
        suggested:Object.fromEntries(missing.map(field=>[field,day.system?.[field]||''])),requestedAt:at,
        ...(linkedVisit?{linkedVisit,reviewedBy:uid,reviewedAt:at}:{}),
        history:existing?.history||[]};
      if(action==='recordReason'&&payload.times!=null){
        if(user.departmentKey!=='accounts'||isSystemAdmin(user))throw fail('An accountant must submit the correction for admin approval.',403);
        const times=validatedCorrectionTimes(payload.times,day,missing,now);
        next={...next,times,status:'submitted',submittedBy:uid,submittedAt:at};
      }
    }else{
      if(!existing)throw fail('The employee must enter a reason first.',409);
      if(action==='submit'){
        if(!['requested','returned'].includes(existing.status))throw fail('Choose a request awaiting Accounts review.',409);
        const times=validatedCorrectionTimes(payload.times,day,missing,now);
        next={...existing,times,missing,status:'submitted',submittedBy:uid,submittedAt:at};
      }else{
        if(action==='close'&&!missing.length&&['requested','submitted','returned'].includes(existing.status)){
          next={...existing,status:'closed',reviewedBy:uid,reviewedAt:at,reviewNote:'Attendance is now covered by source records.'};
        }else{
          if(action==='close'||existing.status!=='submitted'||existing.submittedBy===uid)throw fail('A different administrator must review the submitted correction.',409);
          if(action==='approve')validatedCorrectionTimes(existing.times,day,missing,now);
          const reviewNote=String(payload.reviewNote||'').trim();
          if(action==='return'&&(!reviewNote||reviewNote.length>500))throw fail('Enter a reason for returning the request, up to 500 characters.');
          next={...existing,status:action==='approve'?'approved':'returned',reviewedBy:uid,reviewedAt:at,reviewNote};
        }
      }
    }
    const event={action,by:uid,at,reason:['explain','recordReason','linkSiteVisit'].includes(action)?next.reason:next.reviewNote||'',
      ...(next.status==='submitted'&&next.times?{times:next.times}:{})};
    return upsert(tx,{...next,version:randomUUID(),history:[...next.history,event]},user);
  });
}

function validatedCorrectionTimes(input,day,missing,now){
  if(!missing.length||Object.keys(input||{}).some(field=>!missing.includes(field))){
    throw fail('Machine or MOM attendance changed. Review the remaining missing punches.',409);
  }
  const times=Object.fromEntries(missing.map(field=>[field,String(input?.[field]||'')]));
  if(Object.values(times).some(time=>payrollClock(time)===null||Date.parse(day.date+'T'+time+':00+05:30')>now)){
    throw fail('Enter a valid time for each missing punch.');
  }
  const start=times.checkIn||day.machine?.checkIn||day.system?.checkIn;
  const end=times.checkOut||day.machine?.checkOut||day.system?.checkOut;
  const systemIn=times.checkIn||day.system?.checkIn,systemOut=times.checkOut||day.system?.checkOut;
  if(!start||!end||end<=start||systemIn&&systemOut&&systemOut<=systemIn)throw fail('Check-out must be after check-in.');
  return times;
}

export async function preparePayrollMonth(tx,payload,{machineVerified=true,now=Date.now(),review=null}={}){
  if(review&&!review.inputs){
    const summary=review.summary;
    return machineVerified?summary:{...summary,blockers:['Machine attendance has not been verified for this environment.',...summary.blockers]};
  }
  const id=employeeId(payload),date=String(payload.date||''),month=date.slice(0,7);
  const sources=review?.sources||payrollSources(payload.sources,month);
  const {days:inputs,storageReady}=review?{days:review.inputs,storageReady:true}:
    await readPayrollDays(tx,payload,{machineAvailable:machineVerified});
  const records=storageReady?await setupRecords(tx,month,id):[];
  const currentEntries=review?await payrollAttendanceEntries(tx,month,id):null;
  const currentOvertime=currentEntries?new Map(currentEntries.filter(entry=>entry.kind==='officeOvertime').map(entry=>[entry.id,entry])):null;
  const currentSites=currentEntries?siteVisitsByDay(includeLinkedVisits(await payrollMomVisits(tx,month,id),
    currentEntries.filter(isPunchCorrection))):null;
  const dayCount=inputs.length;
  const rule=policyFor(records),salary=profileFor(records,id),today=isoDay(now);
  const timingRulesActive=date>=payrollPolicyStart&&rule.noticeIssued===true;
  const days=inputs.map(({date:day,system,machine,visits,overtime,holiday,paidLeave})=>{
    const elapsed=day<=today;
    const punch=selectedPayrollPunch({system,machine},sources?.days[day]||(!review?sources:null));
    const result=calculatePayrollDay(day,{punch:elapsed?punch:null,visits:elapsed?visits:[],
      overtimeVisits:elapsed&&currentSites?siteOvertimeVisits(visits,currentSites.get(day)):undefined,officeOvertime:elapsed?overtime.map(entry=>currentOvertime?.has(entry.id)?currentOvertime.get(entry.id):entry):[],
      policy:rule,applyTimingRules:timingRulesActive,holiday:Boolean(holiday),paidLeave:elapsed&&paidLeave});
    const unfinishedVisit=elapsed&&visits.some(visit=>!officePunchForVisit(visit));
    const inTime=[punch?.checkIn,...visits.map(visit=>visit.start)].filter(Boolean).sort()[0]||'';
    const outTime=[punch?.checkOut,...visits.map(visit=>visit.end)].filter(Boolean).sort().at(-1)||'';
    return {...result,checked:result.checked||unfinishedVisit,incomplete:result.incomplete||unfinishedVisit,unfinishedVisit,
      checkIn:inTime,checkOut:outTime,system,machine,source:[punch?.source,visits.length?'Site visit MOM':''].filter(Boolean).join(' + ')};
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
  if(days.some(day=>day.unfinishedVisit||day.incomplete&&(!review||!Object.values(sources.days[day.date]||{}).includes('none'))))blockers.push('Review incomplete punches before posting.');
  if(overtimeReview.length)blockers.push('Review site visits missing a project.');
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
    const review=id&&monthValid(month)&&await payrollStorageReady(tx)?await payrollAttendanceReview(tx,id,month):null;
    if(review&&['underReview','finalized'].includes(review.status)){
      const summary=await preparePayrollMonth(tx,payload,{machineVerified,now,review});
      return {...summary,review:reviewMetadata(review)};
    }
    return preparePayrollMonth(tx,payload,{machineVerified,now});
  },{readOnly:true});
}
