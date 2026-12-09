import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {calculatePayrollDay,defaultPayrollPolicy,preferredPayrollPunch,preparedPayrollAmounts} from '../src/payroll-policy.mjs';
import {attendanceSelectionStatus,frozenAttendanceSummaryStatus} from '../src/payroll-attendance-review.mjs';
import {getPayrollAttendanceRegister,preparePayrollMonth,savePayrollSetup} from '../server/payroll-preparation.js';

const monday='2027-01-04';
const punch=(checkIn,checkOut)=>({checkIn,checkOut});
const payDay=(checkIn,checkOut)=>calculatePayrollDay(monday,{punch:punch(checkIn,checkOut)});

test('January preserves checkout make-up time and uses rounded late and half-day cutoffs',()=>{
 assert.deepEqual([payDay('09:10','19:10').creditMinutes,payDay('09:10','19:10').lateWarning],[540,true]);
 assert.deepEqual([payDay('09:11','19:11').creditMinutes,payDay('09:11','19:11').requiredDeparture],[540,'19:11']);
 assert.deepEqual([payDay('09:21','19:21').creditMinutes,payDay('09:21','19:21').lateMinutes],[510,30]);
 assert.deepEqual([payDay('09:30','19:30').creditMinutes,payDay('09:30','19:30').requiredDeparture],[510,'19:30']);
 assert.deepEqual([payDay('10:00','19:30').creditMinutes,payDay('10:00','19:30').lateMinutes],[480,60]);
 assert.equal(payDay('10:00','19:00').creditMinutes,450);
 assert.equal(payDay('10:01','19:00').halfDay,false);
 assert.equal(payDay('10:16','19:30').halfDay,true);
 assert.equal(payDay('09:15','19:15').lateMinutes,0);
 assert.equal(payDay('09:16','19:16').lateMinutes,30);
 assert.equal(payDay('14:00','15:15').creditMinutes,75);
 assert.equal(payDay('14:00','18:00').creditMinutes,240);
 assert.equal(payDay('14:00','20:30').creditMinutes,330);
 assert.equal(payDay('09:07','19:07').requiredDeparture,'19:07');
 assert.equal(payDay('09:07','19:07').lateMinutes,0);
 assert.equal(payDay('09:20','19:20').lateMinutes,30);
 assert.equal(payDay('09:45','19:30').lateMinutes,30);
});

test('historical short shifts show half day and unpublished January timing stays inactive',()=>{
 const short=calculatePayrollDay('2026-11-04',{punch:punch('10:00','13:44')});
 assert.equal(short.halfDay,true);
 assert.equal(short.present,.5);
 assert.equal(calculatePayrollDay('2026-11-04',{punch:punch('10:00','')}).halfDay,false);
 assert.equal(calculatePayrollDay('2026-12-04',{punch:punch('09:30','19:30')}).lateMinutes,30);
 assert.equal(calculatePayrollDay(monday,{punch:punch('09:30','19:30'),applyTimingRules:false}).lateMinutes,0);
});

test('historical early departures count as half days when the final quarter of the shift is missed',()=>{
 const date='2026-11-28';
 const early=calculatePayrollDay(date,{punch:punch('10:02','15:24')});
 assert.deepEqual([early.halfDay,early.present],[true,.5]);
 assert.equal(calculatePayrollDay(date,{punch:punch('10:02','16:15')}).halfDay,true);
 assert.equal(calculatePayrollDay(date,{punch:punch('10:02','16:16')}).halfDay,false);
 const visits=[{start:'15:30',end:'18:00',details:'Project site'}];
 assert.equal(calculatePayrollDay(date,{punch:punch('10:02','15:24'),visits}).present,1);
});

test('daily overtime rounds at the requested minute boundaries',()=>{
 for(const [outTime,expected] of [['19:14',0],['19:15',0],['19:16',30],['19:40',30],['19:41',30],['19:45',30],['19:46',60],
  ['20:14',60],['20:15',60],['20:16',90],['20:20',90],['20:26',90]]){
  const day=calculatePayrollDay(monday,{punch:punch('09:00','19:00'),
   visits:[{start:'19:00',end:outTime,details:'Project',work:'Approved site work'}]});
  assert.equal(day.overtimeMinutes,expected,outTime);
 }
});

test('overtime pays posted site work and approved office hours once, excluding late make-up time',()=>{
 const visits=[{start:'19:15',end:'20:15',details:'Project site',work:'Focus fixtures'}];
 const officeOvertime=[{start:'19:20',end:'21:00',details:'Document focus',approved:true,reviewedAt:'2027-01-04T12:00:00Z'},
  {start:'21:00',end:'22:00',details:'Unapproved',approved:null}];
 const day=calculatePayrollDay(monday,{punch:punch('09:20','21:30'),visits,officeOvertime});
 assert.equal(day.requiredDeparture,'19:20');
 assert.equal(day.overtimeMinutes,60);
 assert.equal(day.overtimeRemarks.length,2);
 assert.equal(day.overtimeReview,false);
 assert.equal(calculatePayrollDay(monday,{visits:[{...visits[0],work:''}]}).overtimeMinutes,60);
});

test('attendance and frozen summaries count only overtime approved before work',()=>{
 const date='2026-11-16',system=punch('10:44','19:31'),machine=punch('10:30','18:04');
 const day={date,system,machine,visits:[],overtime:[]};
 const status=attendanceSelectionStatus(day);
 assert.deepEqual([status.lateMinutes,status.recordedOvertimeMinutes,status.overtimeMinutes],[30,0,0]);
 assert.equal(attendanceSelectionStatus(day,{in:'system',out:'machine'}).recordedOvertimeMinutes,0);
 assert.equal(attendanceSelectionStatus({...day,system:punch('','19:31'),machine:null}).recordedOvertimeMinutes,0);
 const entry={start:'18:00',end:'19:00',details:'Approved work',approved:true,reviewedAt:'2026-11-16T12:29:59Z'};
 const approved=attendanceSelectionStatus({...day,overtime:[entry]});
 assert.deepEqual([approved.recordedOvertimeMinutes,approved.overtimeMinutes],[60,60]);
 const frozen=frozenAttendanceSummaryStatus({date,...system,source:'System',overtimeMinutes:0});
 assert.equal(frozen.recordedOvertimeMinutes,0);
 assert.equal(frozenAttendanceSummaryStatus({...status,overtimeMinutes:60,recordedOvertimeMinutes:90}).recordedOvertimeMinutes,60);
 for(const reviewedAt of [undefined,'2026-11-16T12:30:00Z','2026-11-16T13:00:00Z']){
  assert.equal(attendanceSelectionStatus({...day,overtime:[{...entry,reviewedAt}]}).overtimeMinutes,0);
 }
 assert.equal(payDay('09:20','19:20').recordedOvertimeMinutes,0);
 assert.equal(payDay('09:20','19:36').recordedOvertimeMinutes,0);
});

test('the 10 AM attendance schedule rounds arrivals at :15 and :45 with exact ties down',()=>{
 for(const [time,late] of [['09:57',0],['10:14',0],['10:15',0],['10:16',30],['10:30',30],['10:45',30],['10:46',60],['11:00',60]]){
  assert.equal(calculatePayrollDay('2026-11-05',{punch:punch(time,'18:20')}).lateMinutes,late,time);
 }
 assert.equal(calculatePayrollDay('2026-11-05',{punch:punch('09:57','18:20')}).overtimeMinutes,0);
});

test('a complete system punch wins, machine fills a missing system pair, and incomplete records are flagged',()=>{
 assert.equal(preferredPayrollPunch(punch('09:02','19:05'),punch('08:55','19:10')).source,'System');
 assert.equal(preferredPayrollPunch(punch('09:02',''),punch('08:55','19:10')).source,'Machine');
 assert.equal(payDay('09:00','').incomplete,true);
});

test('review choices update lateness and overtime independently for each selected punch',()=>{
 const day={date:'2026-11-14',
  system:{...punch('12:38','18:20'),lateWarning:true},
  machine:punch('10:01','13:59'),
  overtime:[{start:'18:00',end:'18:20',details:'Approved work',approved:true,reviewedAt:'2026-11-14T10:00:00Z'}]};
 const defaultStatus=attendanceSelectionStatus(day);
 assert.equal(defaultStatus.lateMinutes,150);
 assert.equal(defaultStatus.overtimeMinutes,30);
 const machineIn=attendanceSelectionStatus(day,{in:'machine'});
 assert.deepEqual([machineIn.checkIn,machineIn.checkOut,machineIn.lateMinutes,machineIn.halfDay],['10:01','18:20',0,false]);
 assert.equal(machineIn.attendanceLateWarning,false);
 const machineBoth=attendanceSelectionStatus(day,{in:'machine',out:'machine'});
 assert.equal(machineBoth.halfDay,true);
 assert.equal(machineBoth.overtimeMinutes,0);
 assert.equal(attendanceSelectionStatus(day,{in:'machine',out:'none'}).checkOut,'');
});

const employee='employee-1';
const user={authorized:true,active:true,userId:employee,departmentKey:'accounts',appAccess:'User'};
const systemRow={cells:{key:employee+'|'+monday,userId:employee,checkIn:'2027-01-04T03:40:00Z',checkOut:'2027-01-04T13:40:00Z'}};

test('the attendance grid reads system time in IST while machine backfill is gated',async()=>{
 const database={transaction:async run=>run({rows:async sql=>{
  if(sql.includes('operational.people'))return [{cells:{userId:employee,name:'Example',active:true}}];
  if(sql.includes('studio_attendance'))return [systemRow];
  if(sql.includes('site_punch_ins'))return [{projectName:'Project site',cells:{punchId:'site-1',
    checkInAt:'2027-01-04T14:40:00Z',checkOutAt:'2027-01-04T15:10:00Z',purpose:'Focus lights'}}];
  if(sql.includes('project_meetings'))return [];
  if(sql.includes('to_regclass'))return [{relation:null}];
  throw Error('A source without storage was queried');
 }})};
 const register=await getPayrollAttendanceRegister({year:'2027',employeeId:employee},{user,database});
 assert.equal(register.machineVerified,false);
 assert.equal(register.rows[0].checkIn,'09:10');
 assert.equal(register.rows[0].checkOut,'19:10');
 assert.equal(register.entries[0].work,'Focus lights');
 assert.equal(register.entries[0].start,'20:10');
});

test('the payroll draft blocks posting before HR activates the new timing policy',async()=>{
 const tx={rows:async sql=>{
  if(sql.includes('operational.people'))return [{cells:{userId:employee,name:'Example',active:true}}];
  if(sql.includes('studio_attendance'))return [systemRow];
  if(sql.includes('to_regclass'))return [{relation:'payroll_attendance_entries'}];
  if(sql.includes("IN ('salary','policy')"))return [{data:{kind:'salary',employeeId:employee,gross:30000,method:'Working days',multiplier:1}}];
  return [];
 }};
 const draft=await preparePayrollMonth(tx,{employeeId:employee,date:monday},{now:Date.parse('2027-02-02')});
 assert.equal(draft.present,1);
 assert.equal(draft.salary?.gross,30000);
 assert.match(draft.blockers.join(' '),/office notice/);
 await assert.rejects(savePayrollSetup({kind:'policy',month:'2027-01'},{user,database:{}}),/Payroll access required/);
 await assert.rejects(savePayrollSetup({kind:'policy',month:'2027-01'},{user:{...user,departmentKey:'hr'},database:{transaction:run=>run({})}}),/office notice/);
});


test('complete attendance pays the fixed gross salary on either daily wage basis',()=>{
 const month={gross:3000000,working:21,present:20,leave:1,hours:0,multiplier:1,dayHours:9};
 for(const divisor of [21,31])assert.equal(preparedPayrollAmounts({...month,divisor}).earned,month.gross);
});

test('machine CSV preserves employee IDs and combines punches for the same day',async()=>{
 const {readAttendanceReport}=await import('../src/payroll-attendance.mjs');
 const text=async()=>[
  'Employee ID,Name,Date,Check In,Check Out',
  '007,"Example, Employee",04/01/2027,9:16 AM,',
  '007,"Example, Employee",2027-01-04,09:10,7:10 PM',
 ].join('\r\n');
 const [person]=await readAttendanceReport({name:'machine.csv',size:200,text});
 assert.deepEqual(person,{id:'007',name:'Example, Employee',days:[{date:monday,checkIn:'09:10',checkOut:'19:10'}]});
});

test('lone machine punches around departure are check-outs in daily CSV and Time Cards',async()=>{
 const {readAttendanceReport}=await import('../src/payroll-attendance.mjs');
 const csv=[
  'Employee ID,Date,Check In,Check Out',
  '007,2026-11-14,6:03 PM,',
  '007,2026-11-16,10:02 AM,',
  '007,2026-11-17,,2:00 PM',
  '007,2026-11-18,10:00 AM,6:03 PM',
  '007,2026-12-07,6:03 PM,',
 ].join('\n');
 const [csvPerson]=await readAttendanceReport({name:'machine.csv',size:csv.length,text:async()=>csv});
 assert.deepEqual(csvPerson.days.map(({checkIn,checkOut})=>[checkIn,checkOut]),
  [['','18:03'],['10:02',''],['','14:00'],['10:00','18:03'],['18:03','']]);
 const grid=Array.from({length:10},()=>Array(15).fill(''));
 grid[0][9]='Example';
 grid[1][1]='2026-11-14 ~ 2026-11-14';
 grid[1][8]='User ID';
 grid[1][9]='007';
 grid[6][0]='Time Card';
 grid[8][1]='In';
 grid[8][2]='Out';
 grid[9][0]='14 Sat';
 grid[9][1]='18:03';
 const x=await import('xlsx');
 const book=x.utils.book_new();
 x.utils.book_append_sheet(book,x.utils.aoa_to_sheet(grid),'Punches');
 const data=x.write(book,{type:'array',bookType:'xlsx'});
 const [card]=await readAttendanceReport({name:'machine.xlsx',size:data.byteLength,arrayBuffer:async()=>data});
 assert.deepEqual(card.days,[{date:'2026-11-14',checkIn:'',checkOut:'18:03'}]);
});

test('a system check-in after 10:05 IST requires a reason each working day',async()=>{
 const {saveStudioDay}=await import('../server/attendance-day.js');
 let stored;
 const tx={
  rows:async sql=>sql.includes('to_regclass')?[{relation:'payroll_attendance_entries'}]:
   sql.includes("IN ('salary','policy')")?[{data:{kind:'policy',date:'2027-01-01',noticeIssued:true,arrival:'09:00'}}]:[],
  query:async(sql,args)=>{if(sql.includes('INSERT INTO'))stored=JSON.parse(args[0]);},
 };
 const context={user,database:{transaction:run=>run(tx)},now:Date.parse('2027-01-04T04:36:00Z')};
 assert.deepEqual(await saveStudioDay({action:'in'},context),{lateReasonRequired:true,arrival:'10:05'});
 assert.equal(stored,undefined);
 const response=await saveStudioDay({action:'in',lateReason:'Transport delay'},context);
 assert.equal(response.lateWarning,true);
 assert.equal(stored.lateReason,'Transport delay');
});

test('the December calendar marks both weekend days off without changing November Saturdays',async()=>{
 const {payrollWorkDay}=await import('../src/payroll-work-schedule.mjs');
 assert.equal(payrollWorkDay('2026-11-28').dayOff,'');
 assert.equal(payrollWorkDay('2026-11-29').dayOff,'Sunday');
 assert.equal(payrollWorkDay('2026-12-05').dayOff,'Saturday');
 assert.equal(payrollWorkDay('2026-12-06').dayOff,'Sunday');
});

test('daily attendance choices require every working date, and reviewed punches stay frozen',async()=>{
 const {getPayrollAttendanceSelection,getPayrollDraft,updatePayrollAttendanceReview}=await import('../server/payroll-preparation.js');
 const {needsAttendanceChoices}=await import('../src/payroll-attendance-review.mjs');
 let saved=null,machineIn='09:00',machineOut='19:30',gross;
 const tx={rows:async(sql,args)=>{
  if(sql.includes('to_regclass'))return [{relation:args[0]}];
  if(sql.includes("WHERE cells->>'id'=$1"))return saved?.id===args[0]?[{data:saved}]:[];
  if(sql.includes("SELECT cells->>'dataJson' AS data FROM")&&saved?.date.startsWith(args[0])&&saved.employeeId===args[1]){
   return [{data:JSON.stringify(saved)}];
  }
  if(sql.includes('operational.people'))return [{cells:{userId:employee,name:'Example',active:true}}];
  if(sql.includes('studio_attendance'))return [systemRow];
  if(sql.includes('payroll_machine_attendance'))return [{date:monday,checkIn:machineIn,checkOut:machineOut}];
  if(sql.includes("IN ('salary','policy')"))return [
   ...(gross?[{data:{kind:'salary',employeeId:employee,gross,method:'Working days',multiplier:1}}]:[]),
   {data:{kind:'policy',date:'2027-01-01',...defaultPayrollPolicy,noticeIssued:true}}
  ];
  return [];
 },query:async (sql,args)=>{
  if(sql.startsWith('INSERT INTO'))saved=JSON.parse(JSON.parse(args[0]).dataJson);
 }};
 const context={user,database:{transaction:run=>run(tx)},machineVerified:false,now:Date.parse('2027-02-02')};
 const options={employeeId:employee,date:monday};
 const first=await getPayrollAttendanceSelection(options,context);
 const draftSave={...options,action:'saveDraft',version:first.version,sources:{days:{[monday]:{in:'machine',out:'machine'}}}};
 const savedDraft=await updatePayrollAttendanceReview(draftSave,{...context,now:Date.parse('2027-01-04T12:00:00Z')});
 assert.equal(saved.status,'draft');
 await assert.rejects(updatePayrollAttendanceReview(draftSave,context),/choices changed/);
 machineOut='19:35';
 const changed=await getPayrollAttendanceSelection(options,context);
 assert.equal(changed.draftVersion,savedDraft.draftVersion);
 assert.deepEqual(changed.sources.days,{[monday]:{in:'machine'}});
 // The final checkout is available from System even when the machine missed it.
 machineOut='';
 const selection=await getPayrollAttendanceSelection(options,context);
 const days=Object.fromEntries(selection.days.filter(needsAttendanceChoices).map(day=>[day.date,{in:'none',out:'none'}]));
 days[monday]={in:'machine',out:'system'};
 const freeze={...options,action:'freeze',version:selection.version,draftVersion:selection.draftVersion,sources:{days}};
 await assert.rejects(updatePayrollAttendanceReview({...freeze,version:'stale'},context),/Attendance changed/);
 await assert.rejects(updatePayrollAttendanceReview({...freeze,sources:{days:{[monday]:days[monday]}}},context),/every required date/);
 await assert.rejects(updatePayrollAttendanceReview(freeze,{...context,now:Date.parse('2027-01-31T18:29:59Z')}),/after the month ends/);
 await updatePayrollAttendanceReview(freeze,context);
 machineIn='08:55';
 const review=await getPayrollAttendanceSelection(options,context);
 assert.equal(review.review.status,'underReview');
 assert.equal(review.days.find(day=>day.date===monday).machine.checkIn,'09:00');
 await updatePayrollAttendanceReview({...options,action:'finalize',version:review.version},context);
 gross=30000;
 const draft=await getPayrollDraft(options,{...context,machineVerified:true});
 assert.equal(draft.review.status,'finalized');
 assert.deepEqual(draft.blockers,[]);
 const selected=draft.days.find(day=>day.date===monday);
 assert.deepEqual([selected.checkIn,selected.checkOut],['09:00','19:10']);
 const register=await getPayrollAttendanceRegister({year:'2027',employeeId:employee},{...context,machineVerified:true});
 const frozen=register.frozenDays.find(day=>day.date===monday);
 assert.equal(register.rows.find(day=>day.date===monday).machine.checkIn,'08:55');
 assert.deepEqual([frozen.checkIn,frozen.checkOut,frozen.lateMinutes,frozen.overtimeMinutes],['09:00','19:10',0,0]);
 assert.equal(frozen.source,'Machine in / System out');
 await assert.rejects(updatePayrollAttendanceReview({...options,action:'return',version:review.version},context),/already finalized/);
});

test('machine attendance distinguishes absent and missed at the following Monday cutoff in IST',async()=>{
 const {machineAttendanceCutoff,machineAttendanceStatus}=await import('../src/payroll-work-schedule.mjs');
 const friday='2026-12-04',deadline=Date.parse('2026-12-07T07:30:00Z');
 assert.equal(machineAttendanceCutoff(friday),deadline);
 assert.equal(machineAttendanceStatus(friday,'','',deadline-1),'');
 assert.equal(machineAttendanceStatus(friday,'','',deadline),'Absent');
 assert.equal(machineAttendanceStatus(friday,'09:00','',deadline),'Missed');
 assert.equal(machineAttendanceStatus(friday,'','19:00',deadline),'Missed');
 assert.equal(machineAttendanceStatus(friday,'09:00','19:00',deadline),'');
 assert.equal(machineAttendanceStatus('2026-12-07','','',deadline),'');
});

test('holiday CSV accepts a whole year of dates and the server rejects mixed calendar years',async()=>{
 const {readHolidayList}=await import('../src/payroll-holidays.mjs');
 const {importPayrollHolidayList}=await import('../server/payroll.js');
 const entries=await readHolidayList({name:'holidays.csv',size:72,text:async()=>[
   'Date,Holiday Name','2027-01-26,Republic Day','2027-08-15,Independence Day'
 ].join('\r\n')});
 assert.deepEqual(entries.map(row=>row.date),['2027-01-26','2027-08-15']);
 await assert.rejects(importPayrollHolidayList({entries:[...entries,{date:'2028-01-26',details:'Republic Day'}]},
  {user,database:{}}),/one calendar year/);
});

test('replacing a yearly holiday list deletes omitted dates without changing other records',{
 skip:!process.env.ENLIGHTEN_TEST_PGLITE_MODULE&&'Embedded PostgreSQL module required'
},async()=>{
 const {PGlite}=await import(process.env.ENLIGHTEN_TEST_PGLITE_MODULE);
 const {importPayrollHolidayList,payrollAttendanceEntries}=await import('../server/payroll.js');
 const pg=new PGlite();
 const wrap=tx=>({query:tx.query.bind(tx),rows:async(sql,args)=>(await tx.query(sql,args)).rows});
 try{
  await pg.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;');
  for(const migration of ['202611260000_operational_base.sql','202612030022_payroll_entries_and_accounts_activity.sql']){
   await pg.exec(await readFile(new URL('../supabase/migrations/'+migration,import.meta.url),'utf8'));
  }
  const context={user:{...user,email:'accounts@example.test'},database:{transaction:run=>pg.transaction(tx=>run(wrap(tx)))}};
  await importPayrollHolidayList({year:'2026',entries:[
   {date:'2026-11-10',details:'.'},{date:'2026-11-11',details:'Bhai Dooj'}]},context);
  await importPayrollHolidayList({year:'2027',entries:[{date:'2027-01-26',details:'Republic Day'}]},context);
  const overtime={id:'office-ot-test',kind:'officeOvertime',date:'2026-11-10'};
  await pg.query('INSERT INTO enlighten_operational.payroll_attendance_entries(cells) VALUES ($1::jsonb)',
   [JSON.stringify({id:overtime.id,dataJson:JSON.stringify(overtime)})]);
  await assert.rejects(importPayrollHolidayList({year:'2026',entries:[{date:'2027-01-26',details:'Wrong year'}]},context),/one calendar year/);
  assert.equal((await payrollAttendanceEntries(wrap(pg),'2026')).length,3);
  assert.deepEqual(await importPayrollHolidayList({year:'2026',entries:[{date:'2026-11-11',details:'Bhai Dooj'}]},context),{saved:0,removed:1});
  assert.deepEqual((await payrollAttendanceEntries(wrap(pg),'2026')).map(row=>row.id).sort(),['holiday-2026-11-11','office-ot-test']);
  assert.equal((await payrollAttendanceEntries(wrap(pg),'2027')).length,1);
  assert.equal((await importPayrollHolidayList({year:'2026',entries:[]},context)).removed,1);
 }finally{await pg.close();}
});

test('actual site times fill missing system punches and other missed punches need an approved correction',{
 skip:!process.env.ENLIGHTEN_TEST_PGLITE_MODULE&&'Embedded PostgreSQL module required'
},async()=>{
 const {PGlite}=await import(process.env.ENLIGHTEN_TEST_PGLITE_MODULE);
 const {attendancePunchCorrections,getPayrollAttendanceSelection,updatePayrollAttendanceReview}=await import('../server/payroll-preparation.js');
 const pg=new PGlite();
 try{
  await pg.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;');
  for(const migration of ['202611260000_operational_base.sql','202611260005_attendance_leave.sql','202612030022_payroll_entries_and_accounts_activity.sql']){
   await pg.exec(await readFile(new URL('../supabase/migrations/'+migration,import.meta.url),'utf8'));
  }
  const database={transaction:(run,{readOnly}={})=>pg.transaction(async tx=>{
   if(readOnly)await tx.exec('SET TRANSACTION READ ONLY');
   return run({query:tx.query.bind(tx),rows:async(sql,args)=>(await tx.query(sql,args)).rows});
  })};
  const insert=(table,cells)=>pg.query('INSERT INTO enlighten_operational.'+table+'(cells) VALUES ($1::jsonb)',[JSON.stringify(cells)]);
  const staff={...user,departmentKey:'studio',name:'Pradeep',email:'pradeep@example.test'};
  const accounts={...user,userId:'accounts',email:'accountant@example.test'};
  const admin={...user,userId:'admin',email:'system.enlighten@gmail.com',appAccess:'Admin'};
  await insert('people',{...staff,active:true});
  await insert('projects',{projectId:'p1',projectName:'East Punjabi Bagh'});
  await insert('site_punch_ins',{projectId:'p1',punchId:'mom-punch',userId:employee,siteTimeSource:'MOM',mom:'Reviewed circuits',
   checkInAt:'2026-12-02T03:30:00Z',checkOutAt:'2026-12-02T13:30:00Z'});
  await insert('studio_attendance',{key:employee+'|2026-12-02',day:'2026-12-02',userId:employee,checkOut:'2026-12-02T14:00:00Z'});
  await insert('project_meetings',{id:'actual-site',projectId:'p1',date:'2026-12-04',meetingMode:'Physical on-site meeting',
   happened:true,active:true,visitLeadId:employee,actualStartAt:'2026-12-04T03:40:00Z',
   actualEndAt:'2026-12-04T12:30:00Z',mom:'Checked lighting locations'});
  await insert('project_meetings',{id:'planned-only',projectId:'p1',date:'2026-12-03',meetingMode:'Physical on-site meeting',
   happened:false,active:true,visitLeadId:employee,actualStartAt:'2026-12-03T03:40:00Z',actualEndAt:'2026-12-03T12:30:00Z'});
  await pg.query("INSERT INTO enlighten_operational.payroll_machine_attendance(employee_id,attendance_date,check_in) VALUES ($1,'2026-12-03','09:05')",[employee]);
  await pg.query("INSERT INTO enlighten_operational.payroll_machine_attendance(employee_id,attendance_date,check_in) VALUES ($1,'2026-11-14','18:03')",[employee]);
  const context={database,now:Date.parse('2026-12-08T07:30:00Z'),allowWrites:true};
  const getRegister=()=>getPayrollAttendanceRegister({year:'2026',employeeId:employee},{...context,user:accounts});
  const register=await getRegister();
  const site=register.rows.find(row=>row.date==='2026-12-02');
  assert.deepEqual([site.system.checkIn,site.system.checkOut,site.system.siteIn,site.system.siteOut],['09:00','19:30',true,false]);
  assert.equal(site.machine,null);
  assert.equal(register.rows.find(row=>row.date==='2026-12-04').system.checkIn,'09:10');
  const date='2026-12-03',payload={employeeId:employee,date};
  const call=(actor,action,fields={})=>attendancePunchCorrections({action,...payload,...fields},{...context,user:actor});
  const legacyDate='2026-11-14';
  assert.deepEqual(register.rows.find(row=>row.date===legacyDate).machine,
   {date:legacyDate,employeeId:employee,checkIn:'',checkOut:'18:03'});
  assert.deepEqual((await call(accounts,'options',{date:legacyDate})).missing,['checkIn']);
  const {importPayrollMachineAttendance,readPayrollMachineAttendance}=await import('../server/payroll.js');
  await assert.rejects(call(accounts,'recordReason',{
   date:legacyDate,reasonType:'missed',reason:'Wrong punch direction',times:{checkOut:'18:03'}
  }),/Review the remaining missing punches/);
  const importContext={database:{...database,rows:async(sql,args)=>(await pg.query(sql,args)).rows},user:accounts};
  const legacyRow={employeeId:employee,date:legacyDate,checkIn:'10:00',checkOut:''};
  assert.deepEqual(await importPayrollMachineAttendance({rows:[legacyRow]},importContext),{saved:1});
  assert.deepEqual(await importPayrollMachineAttendance({rows:[legacyRow]},importContext),{saved:0});
  const merged=(await readPayrollMachineAttendance({year:'2026'},importContext)).find(row=>row.date===legacyDate);
  assert.deepEqual(merged,{...legacyRow,checkOut:'18:03'});

  const own=await call(staff,'list',{mode:'own'});
  assert.deepEqual(own.prompts,[{date,missing:['checkOut']}]);
  await assert.rejects(call(staff,'explain',{date:'2026-12-02',reason:'Site visit recorded'}),/already has machine or site-visit attendance/);
  const request=await call(staff,'explain',{reason:'Missed punch while leaving the office.'});
  assert.equal(request.status,'requested');
  const beforeApproval=await getPayrollAttendanceSelection(payload,{...context,user:accounts});
  const {attendanceSourceOptions,attendanceDaySelected,needsAttendanceChoices}=await import('../src/payroll-attendance-review.mjs');
  const selectedDays=Object.fromEntries(beforeApproval.days.filter(needsAttendanceChoices).map(day=>[day.date,{
   in:attendanceSourceOptions(day,'in')[0],out:attendanceSourceOptions(day,'out')[0]
  }]));
  assert.ok(beforeApproval.days.every(day=>attendanceDaySelected(day,selectedDays[day.date])));
  await assert.rejects(updatePayrollAttendanceReview({...payload,action:'freeze',version:beforeApproval.version,sources:{days:selectedDays}},
   {...context,user:accounts,now:Date.parse('2027-01-07T07:30:00Z')}),/Resolve missed punches.*2026-12-03 \(check-out\)/);
  await assert.rejects(call(staff,'submit',{version:request.version,times:{checkOut:'19:12'}}),{statusCode:403});
  await assert.rejects(call(admin,'submit',{version:request.version,times:{checkOut:'19:12'}}),/An accountant must submit/);
  const submitted=await call(accounts,'submit',{version:request.version,times:{checkOut:'19:12'}});
  assert.equal(submitted.status,'submitted');
  assert.equal((await getRegister()).rows.find(row=>row.date===date).system,null);
  await assert.rejects(call(accounts,'approve',{version:submitted.version}),{statusCode:403});
  assert.equal((await call(admin,'list',{mode:'admin'})).requests[0].date,date);
  const approved=await call(admin,'approve',{version:submitted.version});
  assert.equal(approved.status,'approved');
  assert.deepEqual(approved.history.map(event=>event.action),['explain','submit','approve']);
  assert.deepEqual((await call(admin,'list',{mode:'admin'})).requests,[]);
  const day=(await getPayrollAttendanceSelection(payload,{...context,user:accounts})).days.find(day=>day.date===date);
  assert.equal(day.system.checkOut,'19:12');
  assert.equal(day.machine.checkOut,'');
  assert.equal(day.system.correctionReason,request.reason);

  const linkedOptions=await call(accounts,'options',{date:'2026-12-02'});
  assert.equal(linkedOptions.linked[0].id,'system-site-mom-punch');
  assert.deepEqual(linkedOptions.missing,[]);
  await insert('project_meetings',{id:'joint-site',projectId:'p1',date:'2026-12-01',meetingMode:'Physical on-site meeting',
   happened:true,active:true,visitLeadId:'another-lead',participantUserIds:[employee,'another-lead'],
   actualStartAt:'2026-12-01T04:30:00Z',actualEndAt:'2026-12-01T12:30:00Z',mom:'Joint site review'});
  await pg.query("INSERT INTO enlighten_operational.payroll_machine_attendance(employee_id,attendance_date,check_in) VALUES ($1,'2026-12-01','10:00'),($1,'2026-11-30','10:00')",[employee]);
  const fallback=await call(accounts,'options',{date:'2026-12-01'});
  assert.deepEqual(fallback.linked,[]);
  assert.equal(fallback.visits[0].id,'site-meeting-joint-site');
  await assert.rejects(call(staff,'linkSiteVisit',{date:'2026-12-01',visitId:fallback.visits[0].id}),{statusCode:403});
  await assert.rejects(call(accounts,'linkSiteVisit',{date:'2026-12-01',visitId:'site-meeting-actual-site'}),{statusCode:409});
  const linked=await call(accounts,'linkSiteVisit',{date:'2026-12-01',visitId:fallback.visits[0].id});
  assert.equal(linked.status,'approved');
  assert.equal((await getRegister()).rows.find(row=>row.date==='2026-12-01').system.checkOut,'18:00');
  assert.equal((await call(accounts,'options',{date:'2026-12-01'})).linked[0].id,linked.linkedVisit.id);

  const other=await call(accounts,'recordReason',{date:'2026-11-30',reasonType:'other',
   reason:'Machine was unavailable',times:{checkOut:'18:00'}});
  assert.equal(other.status,'submitted');
  assert.equal((await call(admin,'approve',{date:'2026-11-30',version:other.version})).reasonType,'other');

  const overtimeDate='2026-11-16';
  const snapshot={date:overtimeDate,system:punch('10:10','19:31'),machine:null,holiday:'',visits:[],overtime:[]};
  const earlyDate='2026-11-28';
 const earlySnapshot={...snapshot,date:earlyDate,system:punch('10:02','15:24')};
 const reviewId='pay-attendance-review-2026-11:'+employee;
  const review={id:reviewId,employeeId:employee,date:'2026-11-01',kind:'payrollAttendanceReview',
   status:'finalized',version:'fixed',inputs:[snapshot,earlySnapshot],
   sources:{days:{[overtimeDate]:{in:'system',out:'system'},[earlyDate]:{in:'system',out:'system'}}}};
  await insert('payroll_attendance_entries',{id:reviewId,dataJson:JSON.stringify(review)});
  const payrollContext={...context,user:accounts,machineVerified:true};
  const {getPayrollDraft}=await import('../server/payroll-preparation.js');
  const monthly=()=>getPayrollDraft({date:'2026-11-01',employeeId:employee},payrollContext);
  assert.equal((await monthly()).days[0].overtimeMinutes,0);
  const sitePunch={projectId:'p1',userId:employee,status:'Checked out',
   checkInAt:'2026-11-16T12:20:00Z',checkOutAt:'2026-11-16T14:01:00Z'};
  await insert('site_punch_ins',{...sitePunch,punchId:'not-held',siteMomOutcome:'notHeld'});
  assert.equal((await monthly()).days[0].overtimeMinutes,0);
  await insert('site_punch_ins',{...sitePunch,punchId:'physical-attendance'});
  const frozenDay=(await getRegister()).frozenDays.find(item=>item.date===overtimeDate);
  assert.deepEqual([frozenDay.checkIn,frozenDay.checkOut,frozenDay.overtimeMinutes],['10:10','19:31',90]);
  const frozenEarlyDay=(await getRegister()).frozenDays.find(item=>item.date===earlyDate);
  assert.deepEqual([frozenEarlyDay.checkIn,frozenEarlyDay.checkOut,frozenEarlyDay.halfDay],['10:02','15:24',true]);
  const draftEarlyDay=(await monthly()).days.find(item=>item.date===earlyDate);
  assert.equal(draftEarlyDay.present,.5);
  const selection=await getPayrollAttendanceSelection({date:'2026-11-01',employeeId:employee},payrollContext);
  assert.equal(attendanceSelectionStatus(selection.days[0],selection.sources.days[overtimeDate]).overtimeMinutes,90);
  assert.deepEqual((await monthly()).overtimeRemarks,[{date:overtimeDate,site:'East Punjabi Bagh',
   work:'Recorded site visit',start:'17:50',end:'19:31'}]);
 }finally{await pg.close();}
});

test('office overtime can be requested in advance and requires a decision before the IST start',async()=>{
 const {savePayrollOfficeOvertime}=await import('../server/payroll-preparation.js');
 const date='2026-12-10',start='19:00',end='19:30';
 const id='10000000-0000-4000-8000-000000000001';
 let record;
 const tx={
  rows:async sql=>sql.includes('to_regclass')?[{relation:'payroll_attendance_entries'}]:
   sql.includes('operational.people')?[{cells:{userId:employee,name:'Example',active:true}}]:
   sql.includes('FOR UPDATE')&&record?[{data:record}]:[],
  query:async(sql,args)=>{
   if(sql.includes('INSERT INTO'))record=JSON.parse(JSON.parse(args[0]).dataJson);
   return {rowCount:1};
  }
 };
 const database={transaction:run=>run(tx)};
 const accounts={...user,departmentKey:'accounts',email:'accounts@example.test'};
 const hr={...user,departmentKey:'hr',email:'hr@example.test'};
 const request={id,date,employeeId:employee,start,end,details:'Review light fixtures'};
 const approve={id,action:'decide',approved:true};
 await assert.rejects(savePayrollOfficeOvertime(request,{user:accounts,database,now:Date.parse(date+'T13:30Z')}),/before its start/);
 await savePayrollOfficeOvertime(request,{user:accounts,database,now:Date.parse('2026-12-09T13:00Z')});
 await assert.rejects(savePayrollOfficeOvertime(approve,{user:hr,database,now:Date.parse(date+'T13:30Z')}),/before its start/);
 const result=await savePayrollOfficeOvertime(approve,{user:hr,database,now:Date.parse(date+'T13:29:59Z')});
 assert.equal(result.reviewedAt,'2026-12-10T13:29:59.000Z');
 assert.equal(calculatePayrollDay(date,{punch:punch('09:00','19:30'),officeOvertime:[result]}).overtimeMinutes,30);
});

test('a frozen machine check-in and site checkout count the full day without creating office overtime',()=>{
 for(const [date,checkIn,checkOut,overtime] of [
  ['2026-11-23','10:00','18:07',0],['2026-11-28','09:58','18:24',30]
 ]){
  const visit={start:'15:00',end:checkOut,details:'Project site',work:'Documented work'};
  const day={date,system:{...punch('15:00',checkOut),siteIn:true,siteOut:true},machine:punch(checkIn,''),
   visits:[visit],overtime:[{start:'18:00',end:'22:00',approved:true,reviewedAt:date+'T10:00:00Z',details:'Office work'}]};
  const chosen=attendanceSelectionStatus(day,{in:'machine',out:'system'});
  assert.deepEqual([chosen.checkIn,chosen.checkOut,chosen.halfDay,chosen.lateMinutes,chosen.overtimeMinutes],
   [checkIn,checkOut,false,0,overtime]);
  const totals=calculatePayrollDay(date,{punch:{...punch(checkIn,checkOut),siteOut:true},visits:[visit],officeOvertime:day.overtime});
  assert.equal(totals.present,1);
  assert.ok(totals.overtimeRemarks.every(remark=>remark.site==='Project site'));
  assert.equal(attendanceSelectionStatus(day,{in:'system',out:'system'}).halfDay,true);
 }
});

test('a site arrival and office checkout can bookend one shift without filling gaps between site-only visits',()=>{
 const date='2027-01-04';
 const morning={start:'09:00',end:'11:00',details:'Project site',work:'Documented work'};
 const mixed=calculatePayrollDay(date,{punch:{...punch('09:00','19:00'),siteIn:true},visits:[morning]});
 assert.equal(mixed.creditMinutes,540);
 assert.equal(mixed.halfDay,false);
 const siteOnly=calculatePayrollDay(date,{punch:{...punch('09:00','17:00'),siteIn:true,siteOut:true},
  visits:[morning,{...morning,start:'16:00',end:'17:00'}]});
 assert.equal(siteOnly.creditMinutes,180);
 assert.equal(siteOnly.halfDay,true);
});
