import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import XLSX from 'xlsx';
import {prepareOperationalWorkbook,synchronizeOperationalWorkbook} from '../scripts/sync-operational-workbook.mjs';

const embedded=process.env.ENLIGHTEN_TEST_PGLITE_MODULE;
const invitationId='12345678-1234-4234-8234-123456789abc';
const projectId='PRJ-CUTOVER-FIXTURE';
const userId='CUTOVER-EMPLOYEE';
const itemId='A1|pcs';
const record={id:invitationId+'-product-1',invitationId,projectId,itemId,product:{id:'product-1',brand:'Fixture'},status:'draft'};

function fixture() {
  const book=XLSX.utils.book_new();
  const append=(name,data=[])=>XLSX.utils.book_append_sheet(book,XLSX.utils.json_to_sheet(data),name);
  append('Projects',[{projectId}]);
  append('People',[{userId,active:false}]);
  for (const title of ['Accounts Journal','AccountsReceiptDrafts','Chart of Accounts','LinearApplicationLayout',
    'LinearApplicationCaptions','LinearProductLinks','ProductAssessments','ProductAssessmentChunks','MomDiscussionFlags','MomTasks']) append(title);
  append('StudioAttendance',[{key:userId+'|2026-11-01',userId,day:'2026-11-01',checkIn:'2026-11-01T04:30:00Z'}]);
  append('StudioAttendanceCorrections',[{key:userId+'|2026-11-01',at:'2026-11-01T12:00:00Z'}]);
  append('StudioLeaveRequests',[{id:'leave-1',userId,from:'2026-11-02',to:'2026-11-02',status:'Approved'}]);
  append('Payroll Machine Attendance',['09:00','09:15'].map(checkIn=>({'Attendance JSON':
    JSON.stringify({employeeId:userId,date:'2026-11-03',checkIn,checkOut:'17:30'})})));
  append('VendorScheduleInvitations',[{id:invitationId,projectId,email:'vendor@example.test',vendor:'Fixture Vendor',
    expires:'2026-12-02T00:00:00Z',updatedAt:'2026-11-01T00:00:00Z',status:'in progress',itemsJson:JSON.stringify([{id:itemId}])}]);
  const encoded=Buffer.from(JSON.stringify(record)).toString('base64');
  append('VendorScheduleProducts',[{fittingId:record.id,dataJson:'chunked-v1',dataPart1:'b64:'+encoded.slice(0,40),dataPart2:'b64:'+encoded.slice(40)}]);
  return book;
}

test('cutover maps historical punches, leave, attendance and chunked vendor offers',()=>{
  const plan=prepareOperationalWorkbook(fixture());
  assert.equal(plan.typed.length,3);
  assert.equal(plan.typed[0].values.check_in,'09:15:00');
  assert.deepEqual(plan.typed[2].values.record,record);
  assert.equal(plan.raw.find(table=>table.table==='studio_leave_requests').entries.size,1);
});

test('cutover inserts only once and refuses to overwrite different typed records',
  {skip:!embedded&&'Embedded PostgreSQL module is required'},async()=>{
    const {PGlite}=await import(embedded);
    const db=new PGlite();
    try {
      await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;');
      for (const migration of ['202611260000_operational_base.sql','202611260005_attendance_leave.sql',
        '202611270014_workbook_sync_state.sql','202611280021_vendor_schedule.sql']) {
        await db.exec(await readFile(new URL('../supabase/migrations/'+migration,import.meta.url),'utf8'));
      }
      const database={transaction:run=>db.transaction(tx=>run({query:(...args)=>tx.query(...args),
        rows:async(...args)=>(await tx.query(...args)).rows}))};
      const book=fixture();
      const first=await synchronizeOperationalWorkbook(database,book,{apply:true});
      assert.equal(first.typed.inserted,3);
      const next=await synchronizeOperationalWorkbook(database,book);
      assert.deepEqual(next.typed,{inserted:0,updated:0,unchanged:3,conflicts:[]});
      assert.equal(next.cells.unchanged,5);
      await db.exec("UPDATE enlighten_operational.vendor_schedule_invitations SET feedback='destination edit'");
      await assert.rejects(synchronizeOperationalWorkbook(database,book,{apply:true}),/Typed row conflicts/);
    } finally {await db.close();}
  });

test('Studio break pauses shared Supabase timers, with scoped Team Availability and payroll totals',
  {skip:!embedded&&'Embedded PostgreSQL module is required'},async()=>{
    const {PGlite}=await import(embedded);
    const {getStudioDay,saveStudioDay,teamAvailability,getAccountsAttendance}=await import('../server/attendance-day.js');
    const {readTimerAttendance}=await import('../server/attendance-timer-state.js');
    const db=new PGlite();
    try {
      await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;');
      for (const migration of ['202611260000_operational_base.sql','202611260005_attendance_leave.sql','202611260006_project_sequences.sql',
        '202612030022_payroll_entries_and_accounts_activity.sql']) {
        await db.exec(await readFile(new URL('../supabase/migrations/'+migration,import.meta.url),'utf8'));
      }
      const database={rows:async(...args)=>(await db.query(...args)).rows,
        transaction:run=>db.transaction(tx=>run({query:(...args)=>tx.query(...args),
        rows:async(...args)=>(await tx.query(...args)).rows}))};
      const now=Date.parse('2026-11-02T07:00:00Z');
      const add=(table,cells)=>db.query('INSERT INTO enlighten_operational.'+table+'(cells) VALUES($1::jsonb)',[JSON.stringify(cells)]);
      const admin={userId:'admin',email:'system.enlighten@gmail.com',authorized:true,active:true,appAccess:'Admin',departmentKey:'studio'};
      const employee={userId,name:'Employee',authorized:true,active:true,appAccess:'User',departmentKey:'studio',department:'Studio'};
      await add('people',employee);
      await add('projects',{projectId,projectName:'Fixture'});
      await saveStudioDay({action:'in',lateReason:'Fixture late arrival'},{user:employee,database,now:now-60*60*1000});
      for (const i of [0,1]) {
        const designTaskId='fixture-task-'+i;
        await add('design_tasks',{designTaskId,projectId});
        await add('wih',{wihId:'fixture-wih-'+i,designTaskId,projectId,assigneeUserId:userId,status:'In Progress',
          startAt:new Date(now-11*60*1000).toISOString(),sharedSession:'fixture-session',sharedTaskIndex:i,sharedTaskCount:2});
      }
      const availability=user=>teamAvailability({action:'list',department:'studio'},{user,database,now});
      assert.equal((await availability(admin)).people[0].activeWork.length,2);
      assert.equal((await availability(employee)).people[0].activeWork.length,0);
      await assert.rejects(teamAvailability({action:'list',department:'accounts'},{user:employee,database,now}),{statusCode:403});
      const onBreak=await saveStudioDay({action:'break'},{user:employee,database,now});
      assert.deepEqual(onBreak.pausedTasks.map(timer=>timer.totalMinutes),[6,5]);
      assert.equal((await availability(admin)).people[0].status,'Busy');
      assert.equal((await availability(admin)).people[0].activeWork.length,0);
      const closed=await saveStudioDay({action:'out'},{user:employee,database,now:now+60000});
      const context={user:employee,database,now:now+120000};
      const reopen={action:'reopen',day:'2026-11-02',reason:'Checked out during lunch by mistake',expectedCheckout:closed.checkOut};
      assert.equal((await getStudioDay({},context)).day,reopen.day);
      await assert.rejects(saveStudioDay({...reopen,userId:'other'},context),{statusCode:403});
      await assert.rejects(saveStudioDay(reopen,{...context,user:{...employee,appAccess:'Viewer'}}),{statusCode:403});
      await assert.rejects(saveStudioDay({...reopen,day:'2026-11-01'},context),{statusCode:409});
      await assert.rejects(saveStudioDay({...reopen,reason:'  '},context),{statusCode:400});
      const reopened=await saveStudioDay(reopen,context);
      assert.equal(reopened.checkIn,closed.checkIn);
      assert.equal(reopened.checkOut,'');
      assert.equal(reopened.breakStart,onBreak.breakStart);
      assert.deepEqual(reopened.pausedTasks,[]);
      assert.equal((await availability(admin)).people[0].status,'Busy');
      await assert.rejects(saveStudioDay(reopen,context),{statusCode:409});
      await saveStudioDay({action:'resume'},{...context,now:now+180000});
      const second=await saveStudioDay({action:'out'},{...context,now:now+240000});
      await assert.rejects(saveStudioDay(reopen,{...context,now:now+300000}),{statusCode:409});

      const {attendanceDay}=await import('../server/attendance-history.js');
      const readContext={...context,now:now+300000};
      const forTimeline={...reopen,expectedCheckout:second.checkOut};
      const timeline=await attendanceDay({...forTimeline,action:'read'},readContext);
      assert.equal(timeline.canReopenOwnDay,true);
      assert.equal(timeline.breaks.length,1);
      assert.equal(timeline.breaks[0].end,now+180000);
      await assert.rejects(attendanceDay({...forTimeline,userId:'other'},readContext),{statusCode:403});
      await assert.rejects(attendanceDay({...forTimeline,day:'2026-11-01'},readContext),{statusCode:403});
      const ownTimeline=await attendanceDay(forTimeline,readContext);
      assert.equal(ownTimeline.checkOut,'');
      assert.equal(ownTimeline.breaks.length,1);
      assert.deepEqual(ownTimeline.history.map(correction=>correction.previous),[closed.checkOut,second.checkOut]);
      await saveStudioDay({action:'out'},{...context,now:now+360000});
      const row=await database.transaction(tx=>readTimerAttendance(tx,userId,'2026-11-02'));
      assert.equal(row.checkOut,new Date(now+360000).toISOString());
      await add('studio_leave_requests',{id:'leave-1',userId,from:'2026-11-04',to:'2026-11-04',status:'Approved'});
      await db.query("INSERT INTO enlighten_operational.payroll_machine_attendance(employee_id,attendance_date,check_in) VALUES($1,'2026-11-03','09:00')",[userId]);
      const {getPayrollAttendanceEntries,importPayrollHolidayList,savePayrollAttendanceEntry}=await import('../server/payroll.js');
      const {getAccountsTaskActivity,recordAccountsTaskActivity}=await import('../server/accounts-task-activity.js');
      const leave=(payload,user=employee)=>attendanceDay(payload,{database,user,now});
      const request={action:'leaveApply',from:'2026-11-09',to:'2026-11-10',reason:'Fixture leave'};
      const [newLeave]=await leave(request);
      await assert.rejects(leave(request),{statusCode:409});
      await assert.rejects(leave({action:'leaveReview',id:newLeave.id,status:'Approved'}),{statusCode:403});
      await leave({action:'leaveReview',id:newLeave.id,status:'Approved'},admin);
      assert.ok((await leave({action:'leaveList'})).some(item=>item.id===newLeave.id&&item.status==='Approved'));
      const holiday={date:'2026-11-05',details:'Fixture holiday'};
      assert.deepEqual(await importPayrollHolidayList({entries:[holiday,holiday]},{user:admin,database,now}),{saved:1,removed:0});
      assert.deepEqual(await importPayrollHolidayList({entries:[holiday]},{user:admin,database,now}),{saved:0,removed:0});
      await assert.rejects(savePayrollAttendanceEntry({kind:'siteVisit',date:'2026-11-04',employeeId:userId,
        details:'Fixture site',start:'10:00',end:'09:00'},{user:admin,database,now}),{statusCode:400});
      const visit=await savePayrollAttendanceEntry({kind:'siteVisit',date:'2026-11-02',employeeId:userId,
        details:'Fixture site',start:'09:00',end:'10:00'},{user:admin,database,now});
      await add('site_punch_ins',{punchId:'live-legacy',projectId,userId,checkInAt:'2026-11-06T04:00:00Z',
        checkOutAt:'2026-11-06T05:00:00Z'});
      await add('site_punch_ins',{punchId:'mom-site',projectId,userId,checkInAt:'2026-11-07T04:00:00Z',
        checkOutAt:'2026-11-07T05:00:00Z',siteTimeSource:'MOM',mom:'Fixture MOM'});
      const payrollRows=await getPayrollAttendanceEntries({year:2026},{user:admin,database:{rows:async(...args)=>(await db.query(...args)).rows}});
      assert.ok(payrollRows.some(item=>item.id===visit.id&&item.details==='Fixture site'));
      assert.deepEqual(await getAccountsAttendance({date:'2026-11-02',employeeId:userId},{user:admin,database}),
        {working:24,present:3,leave:3});
      const ops='__internal_ops__',task='fixture-accounts';
      await add('design_tasks',{designTaskId:task,projectId:ops,taskType:'Client Billing',assigneeUserId:admin.userId});
      await add('wih',{wihId:'fixture-accounts-timer',designTaskId:task,projectId:ops,assigneeUserId:admin.userId,
        status:'In Progress',startAt:new Date(now).toISOString()});
      await database.transaction(tx=>recordAccountsTaskActivity(tx,admin,[{kind:'receipt',id:'receipt-1',invoiceId:'invoice-1',amount:150}],
        [{kind:'invoice',id:'invoice-1',number:'FIXTURE-INV'}]));
      const activity=await getAccountsTaskActivity({}, {user:admin,database});
      assert.deepEqual(activity.taskIds,[task]);
      assert.equal(activity.entries[0].documentNumber,'FIXTURE-INV');
      assert.deepEqual(await getAccountsTaskActivity({}, {user:{...admin,userId:'other-admin'},database}),{taskIds:[],entries:[]});
    } finally {await db.close();}
  });
