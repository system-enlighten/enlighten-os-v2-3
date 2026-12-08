import test from 'node:test';
import assert from 'node:assert/strict';
import {calculatePayrollDay,defaultPayrollPolicy,preferredPayrollPunch,preparedPayrollAmounts} from '../src/payroll-policy.mjs';
import {getPayrollAttendanceRegister,preparePayrollMonth,savePayrollSetup} from '../server/payroll-preparation.js';

const monday='2027-01-04';
const punch=(checkIn,checkOut)=>({checkIn,checkOut});
const payDay=(checkIn,checkOut)=>calculatePayrollDay(monday,{punch:punch(checkIn,checkOut)});

test('January bands give a warning at 09:10 and the agreed deduction and checkout afterward',()=>{
 assert.deepEqual([payDay('09:10','19:10').creditMinutes,payDay('09:10','19:10').lateWarning],[540,true]);
 assert.deepEqual([payDay('09:11','19:11').creditMinutes,payDay('09:11','19:11').requiredDeparture],[480,'19:11']);
 assert.deepEqual([payDay('09:29','19:29').creditMinutes,payDay('09:29','19:29').lateMinutes],[480,60]);
 assert.deepEqual([payDay('09:30','19:30').creditMinutes,payDay('09:30','19:30').requiredDeparture],[420,'19:30']);
 assert.deepEqual([payDay('10:00','19:30').creditMinutes,payDay('10:00','19:30').lateMinutes],[420,120]);
 assert.equal(payDay('10:00','19:00').creditMinutes,390);
 assert.equal(payDay('10:01','19:00').present,.5);
 assert.equal(payDay('14:00','15:15').creditMinutes,75);
 assert.equal(payDay('14:00','18:00').creditMinutes,150);
});

test('December and unpublished January keep attendance without applying the new timing deductions',()=>{
 for(const date of ['2026-12-04',monday]){
  const day=calculatePayrollDay(date,{punch:punch('09:30','19:30'),applyTimingRules:date.startsWith('2026')});
  assert.equal(day.present,1);
  assert.equal(day.lateMinutes,0);
 }
});

test('overtime pays posted site work and approved office hours once, excluding late make-up time',()=>{
 const visits=[{start:'19:15',end:'20:15',details:'Project site',work:'Focus fixtures'}];
 const officeOvertime=[{start:'19:20',end:'21:00',details:'Document focus',approved:true},
  {start:'21:00',end:'22:00',details:'Unapproved',approved:null}];
 const day=calculatePayrollDay(monday,{punch:punch('09:20','21:30'),visits,officeOvertime});
 assert.equal(day.requiredDeparture,'19:20');
 assert.equal(day.overtimeMinutes,100);
 assert.equal(day.overtimeRemarks.length,2);
 assert.equal(day.overtimeReview,true);
 assert.equal(calculatePayrollDay(monday,{visits:[{...visits[0],work:''}]}).overtimeMinutes,0);
});

test('a complete system punch wins, machine fills a missing system pair, and incomplete records are flagged',()=>{
 assert.equal(preferredPayrollPunch(punch('09:02','19:05'),punch('08:55','19:10')).source,'System');
 assert.equal(preferredPayrollPunch(punch('09:02',''),punch('08:55','19:10')).source,'Machine');
 assert.equal(payDay('09:00','').incomplete,true);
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

test('mixed machine and system punches freeze as a reviewable snapshot',async()=>{
 const {getPayrollDraft,updatePayrollAttendanceReview}=await import('../server/payroll-preparation.js');
 let saved=null,machineIn='09:00';
 const tx={rows:async (sql,args)=>{
  if(sql.includes("WHERE cells->>'id'=$1"))return saved?.id===args[0]?[{data:saved}]:[];
  if(sql.includes('operational.people'))return [{cells:{userId:employee,name:'Example',active:true}}];
  if(sql.includes('studio_attendance'))return [systemRow];
  if(sql.includes('payroll_machine_attendance'))return [{date:monday,checkIn:machineIn,checkOut:'19:30'}];
  if(sql.includes("IN ('salary','policy')"))return [
   {data:{kind:'salary',employeeId:employee,gross:30000,method:'Working days',multiplier:1}},
   {data:{kind:'policy',...defaultPayrollPolicy,noticeIssued:true}}
  ];
  return [];
 },query:async (sql,args)=>{
  if(sql.startsWith('INSERT INTO'))saved=JSON.parse(JSON.parse(args[0]).dataJson);
 }};
 const context={user,database:{transaction:run=>run(tx)},machineVerified:true,now:Date.parse('2027-02-02')};
 const options={employeeId:employee,date:monday,sources:{in:'machine',out:'system'}};
 const draft=await getPayrollDraft(options,context);
 assert.deepEqual(draft.blockers,[]);
 const day=draft.days.find(row=>row.date===monday);
 assert.deepEqual([day.checkIn,day.checkOut],['09:00','19:10']);
 await assert.rejects(updatePayrollAttendanceReview({...options,action:'freeze',version:'stale'},context),/Attendance changed/);
 await updatePayrollAttendanceReview({...options,action:'freeze',version:draft.version},context);
 machineIn='08:55';
 const frozen=await getPayrollDraft({...options,sources:{in:'system',out:'machine'}},context);
 assert.equal(frozen.review.status,'underReview');
 assert.equal(frozen.version,draft.version);
 assert.equal(frozen.days.find(row=>row.date===monday).checkIn,'09:00');
 await updatePayrollAttendanceReview({...options,action:'finalize',version:draft.version},context);
 assert.equal((await getPayrollDraft(options,context)).review.status,'finalized');
 await assert.rejects(updatePayrollAttendanceReview({...options,action:'return',version:draft.version},context),/already finalized/);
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
