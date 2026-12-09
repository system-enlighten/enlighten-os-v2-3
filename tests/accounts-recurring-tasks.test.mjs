import assert from 'node:assert/strict';
import {readdir,readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {accountDay,accountOccurrences,initialAccountsSchedule} from '../server/accounts-task-calendar.js';
import {getAccountsTasks,getAccountsWorkTimers,runAccountsReminderJob,updateAccountsTask} from '../server/accounts-recurring-tasks.js';
import {accountsTimersReady,stopAccountsTimers} from '../server/accounts-task-timers.js';
import {createAccountsReminderHandler} from '../api/accounts-reminders.js';

import {accountCompletionPeriod,bankCompletionPeriods,bankReviewDue,bankTimeliness,recurringTimeliness,reportingMonths,weeklyCompletionSlots} from '../src/accounts-timeliness.mjs';

test('weekly completion shows four slots and keeps both closing periods in Week 4',()=>{
 const tasks=[
  {to:'2026-11-08',due:'2026-11-09',status:'Completed',completedAt:'2026-11-09T04:00:00Z'},
  {to:'2026-11-22',due:'2026-11-23',status:'Completed',completedAt:'2026-11-24T04:00:00Z'},
  {to:'2026-11-29',due:'2026-11-30',status:'Ready'},
 ];
 assert.deepEqual(weeklyCompletionSlots('2026-11',tasks,'2026-12-05'),[
  {week:1,status:'overdue',periods:[{to:'2026-11-01',status:'overdue',completed:false}]},
  {week:2,status:'completed',periods:[{to:'2026-11-08',status:'onTime',completed:true}]},
  {week:3,status:'overdue',periods:[{to:'2026-11-15',status:'overdue',completed:false}]},
  {week:4,status:'overdue',periods:[{to:'2026-11-22',status:'late',completed:true},{to:'2026-11-29',status:'overdue',completed:false}]},
 ]);
 assert.deepEqual(weeklyCompletionSlots('2026-12',tasks,'2026-12-05').map(slot=>slot.status),Array(4).fill('neutral'));
 const mixed=[{...tasks[1],completedAt:'2026-11-23T04:00:00Z'},tasks[2]];
 assert.equal(weeklyCompletionSlots('2026-11',mixed,'2026-11-30')[3].status,'neutral');
 assert.equal(weeklyCompletionSlots('2026-11',mixed,'2026-12-01')[3].status,'overdue');
 assert.equal(weeklyCompletionSlots('2026-11',[mixed[0],{...tasks[2],status:'Completed',completedAt:'2026-12-02T04:00:00Z'}],'2026-12-05')[3].status,'completed');
 const missingPayroll=accountCompletionPeriod('payroll','2026-11');
 assert.equal(missingPayroll.due,'2026-12-01');
 assert.equal(recurringTimeliness(missingPayroll,'2026-12-01'),'open');
 assert.equal(recurringTimeliness(missingPayroll,'2026-12-02'),'overdue');
});

test('Monthly completion and reconciliation use reporting periods and genuine India completion dates',()=>{
 const today='2026-12-05',months=reportingMonths(today);
 assert.equal(months.length,12);
 assert.equal(months[0],'2026-01');
 assert.equal(months.at(-1),'2026-12');
 assert.equal(reportingMonths('2027-01-01')[0],'2026-02');
 const task={due:'2026-12-01',status:'Completed'};
 assert.equal(recurringTimeliness({...task,completedAt:'2026-12-01T18:29:59Z'},today),'onTime');
 assert.equal(recurringTimeliness({...task,completedAt:'2026-12-01T18:30:00Z'},today),'late');
 assert.equal(recurringTimeliness(task,today),'unknown');
 assert.equal(recurringTimeliness({...task,status:'Ready'},today),'overdue');
 assert.equal(recurringTimeliness({...task,status:'Ready',due:today},today),'open');
 assert.equal(bankReviewDue('2026-11-30'),'2026-12-07');
 assert.equal(bankReviewDue('2026-11-29'),'2026-11-30');
 const dates=['2026-11-23','2026-11-24','2026-11-25','2026-11-26','2026-11-27','2026-12-04','2025-12-22'];
 const timestamps=['2026-11-24T00:00:00Z','2026-11-28T18:30:00Z','2026-11-30T18:30:00Z',null];
 const statements=dates.map((date,i)=>({id:'line'+i,date,kind:'statement',bank:'IDFC'}));
 const links=timestamps.map((createdAt,i)=>({kind:'reconciliation',statementId:'line'+i,createdAt}));
 const [result]=bankTimeliness([...statements,...links],today,months);
 assert.deepEqual(result.periods,[
  {month:'2026-11',counts:{early:1,near:1,late:1,unknown:1,overdue:1},
   pending:[{from:'2026-11-27',to:'2026-11-27',due:'2026-11-30',count:1}]},
  {month:'2026-12',counts:{open:1},pending:[{from:'2026-12-04',to:'2026-12-04',due:'2026-12-07',count:1}]}
 ]);
 assert.equal(bankTimeliness([],today,months).length,0);
});

test('Accounts schedules use India dates, Monday-to-Sunday reporting, prior payroll month, and configured GST periods',()=>{
  assert.equal(accountDay(new Date('2026-12-31T20:00:00Z')),'2027-01-01');
  const settings={...initialAccountsSchedule('2027-01-01'),gst:[
    {gstin:'07ABCDE1234F1Z7',kind:'3b',frequency:'quarterly',remindDay:3,dueDay:6,activeFrom:'2026-12-20'},
    {gstin:'07ABCDE1234F1Z7',kind:'2b',frequency:'monthly',remindDay:2,dueDay:4,activeFrom:'2026-12-20'}
  ]};
  const current=accountOccurrences(settings,'2027-01-04');
  assert.deepEqual(current.find(task=>task.id==='payroll:2026-12-01'),{
    id:'payroll:2026-12-01',kind:'payroll',from:'2026-12-01',to:'2026-12-31',remind:'2027-01-01',due:'2027-01-01',title:'Monthly Payroll'
  });
  assert.ok(current.some(task=>task.id==='report:2026-12-28'&&task.to==='2027-01-03'&&task.due==='2027-01-04'));
  assert.ok(!current.some(task=>task.kind==='3b'));
  assert.ok(current.some(task=>task.kind==='2b'&&task.from==='2026-12-01'));
  assert.equal(new Set(current.map(task=>task.id)).size,current.length);
});

test('composition filings use quarterly and financial-year deadlines',()=>{
 const settings=initialAccountsSchedule('2026-12-09');
 const filings=day=>accountOccurrences(settings,day).filter(task=>['cmp-08','gstr-4'].includes(task.kind));
 assert.deepEqual(filings('2026-12-09').map(({id,from,to,remind,due})=>({id,from,to,remind,due})),[
  {id:'gstr-4:2026-04-01',from:'2026-04-01',to:'2027-03-31',remind:'2027-04-01',due:'2027-06-30'},
  {id:'cmp-08:2026-10-01',from:'2026-10-01',to:'2026-12-31',remind:'2027-01-01',due:'2027-01-18'}
 ]);
 assert.ok(filings('2027-01-01').some(task=>task.id==='cmp-08:2027-01-01'&&task.due==='2027-04-18'));
 assert.ok(filings('2027-04-01').some(task=>task.id==='cmp-08:2027-04-01'&&task.due==='2027-07-18'));
 assert.ok(filings('2027-10-01').some(task=>task.id==='cmp-08:2027-07-01'&&task.due==='2027-10-18'));
 assert.ok(!accountOccurrences(settings,'2027-01-18').some(task=>['r1','gst-3b','3b'].includes(task.kind)));
});

test('machine attendance completion uses the Monday deadline in India',()=>{
 assert.equal(accountCompletionPeriod('machine-attendance','2026-11-29'),null);
 const task=accountCompletionPeriod('machine-attendance','2026-12-06');
 assert.deepEqual([task.from,task.to,task.due],['2026-11-30','2026-12-06','2026-12-07']);
 const timing=(row,time)=>recurringTimeliness(row,task.due,Date.parse(time));
 assert.equal(timing(task,'2026-12-07T12:59:59+05:30'),'open');
 assert.equal(timing(task,'2026-12-07T13:00:00+05:30'),'overdue');
 assert.equal(timing({...task,status:'Completed',completedAt:'2026-12-07T13:01:00+05:30'},'2026-12-07T14:00:00+05:30'),'late');
 assert.deepEqual(weeklyCompletionSlots('2026-11',[],'2026-12-09','machine-attendance').map(slot=>slot.status),Array(4).fill('neutral'));
});

test('bank completion groups imported statement work into the weekly completion grid',()=>{
 const today='2026-12-08',months=reportingMonths(today);
 const records=[
  {id:'line2',kind:'statement',bank:'IDFC',date:'2026-12-01'},
  {id:'line1',kind:'statement',bank:'IDFC',date:'2026-11-30'},
  {id:'line3',kind:'statement',bank:'IDFC',date:'2026-11-23'},
  {id:'cash',kind:'statement',bank:'Cash',date:'2026-12-01'},
  {kind:'reconciliation',statementId:'line3',createdAt:'2026-11-29T04:00:00Z'}
 ];
 const bank=bankCompletionPeriods(records,today,months);
 const [december]=bank.filter(task=>task.to.startsWith('2026-12'));
 assert.equal(december.total,2);
 assert.equal(december.pending,2);
 assert.equal(recurringTimeliness(december,today),'overdue');
 const placeholders=['2026-12-13','2026-12-20','2026-12-27'].map(to=>({...accountCompletionPeriod('bank',to),noStatements:true}));
 assert.deepEqual(weeklyCompletionSlots('2026-12',[december,...placeholders],today).map(slot=>slot.status),
  ['overdue','neutral','neutral','neutral']);
 assert.equal(bank.find(task=>task.to==='2026-11-29').status,'Completed');
});

test('Accounts scheduler rejects missing authorization and non-production requests',async()=>{
  const reply=async(env,authorization)=>{
    let status;
    const res={setHeader(){},status(value){status=value;return this;},json(){return status;}};
    return createAccountsReminderHandler({env,run:()=>assert.fail('The worker must not run.')})({method:'GET',headers:{authorization}},res);
  };
  assert.equal(await reply({VERCEL_ENV:'preview',CRON_SECRET:'test-secret'},'Bearer test-secret'),404);
  assert.equal(await reply({VERCEL_ENV:'production',CRON_SECRET:'test-secret'},'Bearer other-value'),401);
  assert.equal(await reply({VERCEL_ENV:'production'},''),503);
});

test('Recurring Accounts tasks persist progress, send once, and share a reviewed weekly snapshot',{
  skip:!process.env.ENLIGHTEN_TEST_PGLITE_MODULE&&'Embedded PostgreSQL module required'
},async()=>{
  const {PGlite}=await import(process.env.ENLIGHTEN_TEST_PGLITE_MODULE);
  const pg=new PGlite(),migrations=new URL('../supabase/migrations/',import.meta.url);
  const database={transaction:(work,{readOnly=false}={})=>pg.transaction(async tx=>{
    if(readOnly)await tx.exec('SET TRANSACTION READ ONLY');
    return work({query:tx.query.bind(tx),rows:async(sql,args)=>(await tx.query(sql,args)).rows});
  })};
  const owner={authorized:true,active:true,appAccess:'User',departmentKey:'accounts',userId:'accounts-owner',name:'Accountant'};
  const admin={...owner,userId:'manager',appAccess:'Admin',name:'Manager'};
  const now=Date.parse('2026-12-07T04:30:00Z');
  const outgoing=[];
  const ctx={user:owner,database,now,sendMail:async message=>outgoing.push(message)};
  const call=(action,p={},user=owner)=>updateAccountsTask({action,...p},{...ctx,user});
  const fields=(id,kind,date,data={})=>({id,kind,date,...data});
  const journal=row=>pg.query('INSERT INTO enlighten_operational.accounts_journal(cells) VALUES ($1::jsonb)',[JSON.stringify({
    'Record ID':row.id,'Record type':row.kind,'Date':row.date,'Record JSON':JSON.stringify(row)
  })]);
  try{
    await pg.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;');
    const recurring='202612040023_accounts_recurring_tasks.sql';
    const timers='202612080025_accounts_task_timers_and_compliance.sql';
    const attendance='202612080026_weekly_machine_attendance_task.sql';
    const composition='202612090035_composition_accounts_tasks.sql';
    for(const file of (await readdir(migrations)).filter(file=>file.endsWith('.sql')&&![recurring,timers,attendance,composition].includes(file)).sort()){
      await pg.exec(await readFile(new URL(file,migrations),'utf8'));
    }
    for(const person of [
      {...owner,email:'accounts@example.test',department:'Accounts'},
      {...admin,email:'manager@example.test',department:'Accounts'}
    ])await pg.query('INSERT INTO enlighten_operational.people(cells) VALUES ($1::jsonb)',[JSON.stringify(person)]);
    const full='2026-12-02',bank='IDFC';
    await journal(fields('stmt1','statement','2026-12-01',{bank,reference:'match',amount:500,direction:'Inflow'}));
    await journal(fields('stmt2','statement',full,{bank,reference:'pending',amount:100,direction:'Outflow'}));
    await journal(fields('stmt3','statement','2026-12-06',{bank,reference:'later',amount:800,direction:'Outflow'}));
    await journal(fields('match1','reconciliation','2026-12-01',{bank,statementId:'stmt1',postings:[]}));
    await journal(fields('out','transaction',full,{postings:[{head:'Cash',credit:6000},{head:'Studio Overheads',debit:6000}]}));
    await journal(fields('move','transaction',full,{entryType:'Contra',postings:[{head:'Cash',debit:3000},{head:bank,credit:3000}]}));
    await journal(fields('invoice','invoice','2026-11-29',{client:'Fixture',number:'INV-1',dueDate:'2026-12-01',amount:24000}));
    await journal(fields('advance','receipt',full,{invoiceId:'invoice',amount:9000,postings:[{head:bank,debit:9000}]}));
    await journal(fields('future','receipt','2026-12-08',{invoiceId:'invoice',amount:5000,postings:[{head:bank,debit:5000}]}));
    await assert.rejects(getAccountsTasks({}, {...ctx,user:{...owner,departmentKey:'studio'}}),{statusCode:403});
    const beforeSetup=await getAccountsTasks({},ctx);
    assert.equal(beforeSetup.setupRequired,true);
    assert.deepEqual(beforeSetup.tasks,[]);
    assert.equal(beforeSetup.reconciliation[0].count,2);
    await pg.exec(await readFile(new URL(recurring,migrations),'utf8'));
    assert.equal(await database.transaction(accountsTimersReady),false);
    await pg.query(`INSERT INTO enlighten_operational.accounts_recurring_tasks
      (id,kind,title,period_start,period_end,reminder_date,due_date,owner_id,status,started_at,reminder_delivery)
      VALUES ('legacy-running','report','Legacy report','2026-11-02','2026-11-08','2026-11-09','2026-11-09',$1,'In Progress','2026-11-09T04:30:00Z','sent')`,[owner.userId]);
    await pg.exec(await readFile(new URL(timers,migrations),'utf8'));
    const [legacy]=await getAccountsWorkTimers({},ctx);
    assert.equal(legacy.status,'Paused');
    assert.equal(legacy.workedSeconds,0);
    assert.ok(!(await getAccountsTasks({},ctx)).tasks.some(task=>task.kind==='machine-attendance'));
    await pg.exec(await readFile(new URL(attendance,migrations),'utf8'));
    assert.ok(!(await getAccountsTasks({},ctx)).tasks.some(task=>task.kind==='cmp-08'));
    await pg.query(`INSERT INTO enlighten_operational.accounts_recurring_tasks
      (id,kind,title,period_start,period_end,reminder_date,due_date,owner_id,status,timer_started_at)
      VALUES ('retired-gst','r1','Retired GST return','2026-11-01','2026-11-30','2026-12-01','2026-12-05',$1,'In Progress',CURRENT_TIMESTAMP)`,[owner.userId]);
    await pg.exec(await readFile(new URL(composition,migrations),'utf8'));
    let workspace=await getAccountsTasks({},ctx);
    assert.ok(workspace.tasks.some(task=>task.kind==='cmp-08'&&task.due==='2027-01-18'));
    assert.ok(workspace.tasks.some(task=>task.kind==='gstr-4'&&task.due==='2027-06-30'));
    assert.ok(!workspace.tasks.some(task=>task.id==='retired-gst'));
    assert.ok(!(await getAccountsWorkTimers({},ctx)).some(task=>task.id==='retired-gst'));
    assert.deepEqual((await pg.query("SELECT status,timer_started_at FROM enlighten_operational.accounts_recurring_tasks WHERE id='retired-gst'")).rows,
      [{status:'Paused',timer_started_at:null}]);
    const upload=workspace.tasks.find(task=>task.kind==='machine-attendance');
    assert.deepEqual([upload.from,upload.to,upload.due],['2026-11-30','2026-12-06','2026-12-07']);
    assert.deepEqual(workspace.reconciliation,[{bank,latest:'2026-12-06',from:'2026-12-02',to:'2026-12-06',count:2}]);
    assert.ok(workspace.tasks.some(task=>task.id==='payroll:2026-11-01'));
    assert.ok(workspace.recurringTiming.some(task=>task.kind==='payroll'&&task.to==='2026-11-30'));
    assert.equal(workspace.bankTiming[0].periods[0].counts.unknown,1);
    assert.ok(workspace.tasks.some(task=>task.id==='petty:2026-11-30'));
    await assert.rejects(call('schedule',{ownerId:owner.userId,managers:[admin.userId],gst:[]}),{statusCode:403});
    await call('schedule',{ownerId:owner.userId,managers:[admin.userId],gst:[]},admin);
    const jobs={database,now,sendMail:ctx.sendMail};
    assert.deepEqual(await runAccountsReminderJob(jobs),{sent:3,failed:0});
    assert.deepEqual(await runAccountsReminderJob(jobs),{sent:0,failed:0});
    assert.ok(outgoing.every(mail=>mail.to[0]==='accounts@example.test'&&!mail.body.includes('₹')&&!mail.subject.includes('GSTR')));
    const previousPayroll={kind:'payroll',rows:[{period:'2026-10',completed:'2026-11-04',reference:'October signed payroll register'}]};
    await assert.rejects(call('importHistory',previousPayroll,{...owner,userId:'different-accountant'}),{statusCode:403});
    await assert.rejects(call('importHistory',{kind:'petty',rows:[{period:'2026-11-28',completed:'2026-11-30',reference:'Invalid Saturday'}]}),{statusCode:400});
    assert.deepEqual(await call('importHistory',previousPayroll),{imported:1,skipped:0});
    assert.deepEqual(await call('importHistory',previousPayroll),{imported:0,skipped:1});
    assert.deepEqual(await call('importHistory',{kind:'petty',rows:[{period:'2026-11-22',completed:'2026-11-23',reference:'Cash count 22 November'}]}),{imported:1,skipped:0});
    const imported=await getAccountsTasks({},ctx);
    assert.equal(recurringTimeliness(imported.recurringTiming.find(task=>task.id==='payroll:2026-10-01'),'2026-12-07'),'late');
    assert.equal(imported.recurringTiming.find(task=>task.id==='petty:2026-11-16').status,'Completed');
    assert.equal(imported.bankTiming[0].periods[0].counts.unknown,1);
    workspace=await getAccountsTasks({},ctx);
    const {id}=workspace.tasks.find(task=>task.id==='report:2026-11-30');
    await assert.rejects(call('complete',{id}),/Start this task/);
    await assert.rejects(call('start',{id},{...owner,userId:'different-accountant'}),{statusCode:403});
    const started=await call('start',{id});
    assert.equal(started.status,'In Progress');
    const at=(action,seconds)=>updateAccountsTask({action,id},{...ctx,now:now+seconds*1000});
    assert.equal((await at('pause',95)).workedSeconds,95);
    assert.equal((await at('resume',215)).status,'In Progress');
    await database.transaction(tx=>stopAccountsTimers(tx,{ownerId:owner.userId,at:new Date(now+245000).toISOString()}));
    const paused=(await getAccountsWorkTimers({},ctx)).find(task=>task.id===id);
    assert.equal(paused.status,'Paused');
    assert.equal(paused.workedSeconds,125);
    const report=await call('report',{id});
    assert.equal(report.incoming,9000);
    assert.equal(report.spent,6000);
    assert.equal(report.receivables[0].balance,15000);
    const supplierBills=[{reference:'Studio supplies / BILL-7',amount:'235.40',due:'2026-12-12'}];
    await call('saveDraft',{id,supplierBills,notes:'Verify one pending receipt.'});
    assert.equal((await call('report',{id})).supplierBills[0].balance,23540);
    const completed=await call('complete',{id});
    assert.equal(completed.status,'Completed');
    assert.equal(completed.report.supplierBills[0].balance,23540);
    await journal(fields('lateEntry','receipt',full,{invoiceId:'invoice',amount:100,postings:[{head:bank,debit:100}]}));
    assert.equal((await call('report',{id})).incoming,9000);
    await call('share',{id});
    assert.equal(outgoing.at(-1).to[0],'manager@example.test');
    assert.match(outgoing.at(-1).body,/Studio supplies/);
    await assert.rejects(call('share',{id}),{statusCode:409});
    for(const id of ['payroll:2026-11-01','petty:2026-11-30']){
      await call('start',{id});
      const closed=await call('complete',{id,notes:'Checked and reviewed.'});
      assert.equal(closed.status,'Completed');
      assert.equal(closed.notes,'Checked and reviewed.');
    }
    await call('schedule',{ownerId:owner.userId,managers:[admin.userId],gst:[
      {gstin:'07ABCDE1234F1Z7',kind:'2b',frequency:'monthly',remindDay:7,dueDay:12}
    ]},admin);
    const gst=(await getAccountsTasks({},ctx)).tasks.find(task=>task.kind==='2b');
    assert.equal(gst.from,'2026-11-01');
    assert.equal(gst.due,'2026-12-12');

  }finally{await pg.close();}
});
