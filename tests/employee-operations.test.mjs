import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {employeeOperations} from '../server/employee-operations.js';
import {listAccountsEntries} from '../server/assistant-accounts.js';
import {restrictedWriteGate} from '../server/restricted-writes.js';
import {istToday} from '../server/skills/accounts-desk.js';
import {addCalendarDays,calendarEntries,calendarLanes,calendarRange,renderEmployeeCalendar} from '../public/employee-operations-calendar.mjs';
import {eventTimeRange,initialTimeRange,moveTimeRange,resizeTimeRange,timeField} from '../public/employee-operations-time-range.mjs';
import {executionVisits} from '../server/project-visits.js';

test('employee calendar shows a six-week grid and lays out overlapping day events',()=>{
  const day='2026-12-31';
  assert.deepEqual(calendarRange(day,'Month'),{start:'2026-11-29',end:'2027-01-09'});
  const entries=calendarEntries({
    meetings:[
      {id:'1',title:'Site',date:day,time:'09:00',endTime:'10:00',edit:{id:'1',version:'v1'}},
      {id:'2',title:'Review',date:day,time:'9:30 AM',endTime:'11:00 AM'},
      {id:'3',title:'Holiday',date:day},
    ],
    blocks:[{id:'4',title:'Focus',startAt:'2026-12-30T18:00:00Z',endAt:'2026-12-30T20:00:00Z'}],
  });
  assert.deepEqual(calendarLanes(entries,day).map(e=>[e.from,e.to,e.lane,e.lanes]),[
    [0,90,0,1],[540,600,0,2],[570,660,1,2],
  ]);
  const input={day,today:day,entries,canSchedule:true,canAddTask:true,escape:String};
  assert.equal((renderEmployeeCalendar({...input,view:'Month'}).match(/class="calendar-cell /g)||[]).length,42);
  const hourly=renderEmployeeCalendar({...input,view:'Day'});
  assert.match(hourly,/Holiday/);
  assert.match(hourly,/Select time at 9 AM/);
  assert.match(hourly,/data-time-edge="start"/);
  assert.match(hourly,/data-time-edge="end"/);
  assert.match(hourly,/data-time-edge="move"/);
  assert.match(hourly,/data-calendar-edit="meeting:1"/);
  assert.equal((hourly.match(/class="calendar-hour"/g)||[]).length,24);
});

test('calendar selection snaps both handles and stays within a single day',()=>{
  assert.deepEqual(initialTimeRange(557),{start:555,end:615});
  const selected=resizeTimeRange(initialTimeRange(557),'start',531);
  assert.deepEqual(selected,{start:530,end:615});
  assert.deepEqual(resizeTimeRange(selected,'end',500),{start:530,end:535});
  assert.deepEqual(resizeTimeRange(selected,'end',1440),{start:530,end:1439});
  assert.equal(timeField(1439),'23:59');
  assert.deepEqual(moveTimeRange({start:540,end:600},571),{start:570,end:630});
  assert.deepEqual(moveTimeRange({start:540,end:600},1450),{start:1379,end:1439});
  const day='2026-12-31',start=Date.parse(day+'T09:17:00+05:30');
  assert.deepEqual(eventTimeRange({start,end:start+27*60000},day),{start:557,end:584});
  assert.equal(eventTimeRange({start,end:start+86400000},day),null);
});

test('employee writes retain attendance and Accounts write gates',()=>{
  assert.equal(restrictedWriteGate('employeeOperations',{action:'punch',direction:'in'},{}),'SUPABASE_ATTENDANCE_WRITES');
  assert.equal(restrictedWriteGate('employeeOperations',{action:'punch',direction:'out'},{SUPABASE_ATTENDANCE_WRITES:'1'}),'SUPABASE_WIH_WRITES');
  assert.equal(restrictedWriteGate('employeeOperations',{action:'submitExpense'},{}),'SUPABASE_WIH_WRITES');
  assert.equal(restrictedWriteGate('employeeOperations',{action:'tasks'},{}),'');
});

const embedded=process.env.ENLIGHTEN_TEST_PGLITE_MODULE;
test('employee meeting creation reuses the project diary and respects access and retries',
  {skip:!embedded&&'Embedded PostgreSQL required'},async()=>{
    const {PGlite}=await import(embedded),pg=new PGlite();
    try{
      await pg.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;');
      for(const file of ['202611260000_operational_base.sql','202611260003_diary_sources.sql','202611260007_personal_calendar.sql']){
        await pg.exec(await readFile(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'));
      }
      await pg.exec(`INSERT INTO enlighten_operational.projects(cells) VALUES
        ('{"projectId":"P1","projectName":"Site One"}'),('{"projectId":"P2","projectName":"Site Two"}');
        INSERT INTO enlighten_operational.line_of_work(cells) VALUES
        ('{"projectId":"P1","lineWorkId":"LOW-1","workflowVersion":"2","active":true,
          "milestone":"Lighting concept","tasks":"Lighting concept","taskCategory":"Meeting","subtask":"Concept review"}'),
        ('{"projectId":"P2","lineWorkId":"LOW-2","workflowVersion":"2","active":true,
          "milestone":"Other stage","tasks":"Other stage","taskCategory":"Meeting","subtask":"Other client"}');`);
      const database={rows:async(...args)=>(await pg.query(...args)).rows,transaction:run=>pg.transaction(tx=>run({
        query:(...args)=>tx.query(...args),rows:async(...args)=>(await tx.query(...args)).rows,
      }))};
      const user={authorized:true,active:true,appAccess:'User',userId:'U1',name:'Employee One',projectRoles:{P1:'User'}};
      const date=istToday(),context={user,database};
      const meeting={action:'scheduleMeeting',requestId:crypto.randomUUID(),projectId:'P1',title:'Site review',date,time:'09:00',
        endTime:'10:00',meetingMode:'Physical on-site meeting',participants:'Employee One'};
      const saved=await employeeOperations(meeting,context);
      assert.deepEqual(await employeeOperations(meeting,context),saved);
      await assert.rejects(employeeOperations({...meeting,title:'Changed'},context),{statusCode:409});
      await assert.rejects(employeeOperations({...meeting,projectId:'P2'},context),{statusCode:403});
      await assert.rejects(employeeOperations({...meeting,endTime:'08:00'},context),{statusCode:400});
      await assert.rejects(employeeOperations(meeting,{...context,user:{...user,appAccess:'Viewer'}}),{statusCode:403});
      const dates=calendarRange(date,'Month');
      const calendar={action:'calendar',...dates};
      const {meetings}=await employeeOperations(calendar,context);
      assert.deepEqual(meetings.map(entry=>[entry.title,entry.projectName,entry.time,entry.endTime]),[['Site review','Site One','09:00','10:00']]);
      const other={...user,userId:'U2',name:'Other',projectRoles:{P2:'User'}};
      assert.deepEqual((await employeeOperations(calendar,{user:other,database})).meetings,[]);

      const admin={...context,user:{...user,projectRoles:{P1:'Admin'}}};
      const choices={action:'meetingChoices',projectId:'P1'};
      const {stages}=await employeeOperations(choices,admin);
      const stage=stages.find(row=>row.id==='DM-P1-LOW-1');
      assert.ok(stage,JSON.stringify(stages));
      assert.equal(stage.title,'Concept review');
      assert.equal(stage.stage,'Lighting concept');
      assert.equal((await employeeOperations(choices,context)).canLink,false);
      await assert.rejects(employeeOperations({...choices,projectId:'P2'},admin),{statusCode:403});

      const linked={...meeting,requestId:crypto.randomUUID(),title:stage.title,visitPlanId:stage.id,agenda:'Review the lighting concept'};
      await assert.rejects(employeeOperations(linked,context),{statusCode:403});
      await assert.rejects(employeeOperations({...linked,visitPlanId:'DM-P2-LOW-2'},admin),{statusCode:404});
      const linkedResult=await employeeOperations(linked,admin);
      assert.deepEqual(await employeeOperations(linked,admin),linkedResult);
      assert.equal((await employeeOperations(choices,admin)).stages.find(row=>row.id===stage.id).scheduled,true);
      await assert.rejects(employeeOperations({...linked,requestId:crypto.randomUUID()},admin),{statusCode:409});
      const linkedEvent=(await employeeOperations(calendar,context)).meetings.find(row=>row.title===stage.title);
      assert.deepEqual(linkedEvent.workItems,['Lighting concept']);
      const newDay=addCalendarDays(date,1);
      const rescheduleMeeting={action:'rescheduleMeeting',id:linkedResult.id,projectId:'P1',
        expectedVersion:linkedEvent.edit.version,date:newDay,time:'10:25',endTime:'11:40'};
      const peer={...user,userId:'U3',name:'Another team member'};
      const peerEvent=(await employeeOperations(calendar,{user:peer,database})).meetings.find(row=>row.title===stage.title);
      assert.equal(peerEvent.edit,undefined);
      await assert.rejects(employeeOperations(rescheduleMeeting,{user:peer,database}),{statusCode:403});
      await assert.rejects(employeeOperations({...rescheduleMeeting,expectedVersion:'older'},admin),{statusCode:409});
      assert.deepEqual(await employeeOperations(rescheduleMeeting,context),{id:linkedResult.id,date:newDay});
      assert.deepEqual(await employeeOperations(rescheduleMeeting,context),{id:linkedResult.id,date:newDay});
      const visit=(await executionVisits(database,'P1')).find(row=>row.visitPlanId===stage.id);
      assert.equal(visit.scheduledDate,newDay);
      assert.equal(visit.scheduledMeeting.id,linkedResult.id);
      assert.equal(visit.scheduledMeeting.time,'10:25');
      assert.equal(visit.scheduledMeeting.endTime,'11:40');
      assert.equal(visit.scheduledMeeting.agenda,linked.agenda);
      const updatedDay=await employeeOperations({action:'calendar',start:newDay,end:newDay},context);
      assert.equal(updatedDay.meetings[0].time,'10:25');

      const task={action:'addCalendarTask',requestId:crypto.randomUUID(),date,title:'Prepare meeting notes',time:'11:05',endTime:'11:35'};
      const savedTask=await employeeOperations(task,context);
      assert.deepEqual(await employeeOperations(task,context),savedTask);
      await assert.rejects(employeeOperations({...task,requestId:crypto.randomUUID(),title:'Overlap'},context),{statusCode:409});
      const {blocks}=await employeeOperations(calendar,context);
      assert.deepEqual(blocks.map(row=>[row.kind,row.title]),[['task',task.title]]);
      assert.deepEqual((await employeeOperations(calendar,{user:other,database})).blocks,[]);
      const rescheduleTask={action:'rescheduleCalendarTask',id:savedTask.id,expectedVersion:blocks[0].version,
        date:newDay,time:'12:10',endTime:'12:55'};
      await assert.rejects(employeeOperations(rescheduleTask,{user:other,database}),{statusCode:404});
      await assert.rejects(employeeOperations({...rescheduleTask,expectedVersion:'older'},context),{statusCode:409});
      assert.deepEqual(await employeeOperations(rescheduleTask,context),{id:savedTask.id,date:newDay});
      assert.deepEqual(await employeeOperations(rescheduleTask,context),{id:savedTask.id,date:newDay});
      const updatedTask=(await employeeOperations({action:'calendar',start:newDay,end:newDay},context)).blocks[0];
      assert.equal(updatedTask.title,task.title);
      assert.equal(updatedTask.startAt,new Date(newDay+'T12:10:00+05:30').toISOString());
      assert.equal(updatedTask.kind,'task');
    }finally{await pg.close();}
  });
test('employee expense submission reaches the existing Accounts queue and remains private in the employee app',
  {skip:!embedded&&'Embedded PostgreSQL required'},async()=>{
    const {PGlite}=await import(embedded),pg=new PGlite();
    try{
      await pg.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;');
      for(const file of ['202611260000_operational_base.sql','202611260006_project_sequences.sql','202612150037_assistant_account_entries.sql']){
        await pg.exec(await readFile(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'));
      }
      await pg.exec(`CREATE TABLE enlighten_operational.accounts_chart (head text,account_type text,subhead text,deleted boolean);
        CREATE TABLE enlighten_operational.accounts_schedule (id text,settings jsonb);
        INSERT INTO enlighten_operational.projects(cells) VALUES ('{"projectId":"P1","projectName":"Site One"}'),('{"projectId":"P2","projectName":"Site Two"}');
        INSERT INTO enlighten_operational.accounts_chart VALUES ('Site Fuel','Expense','',false);
        INSERT INTO enlighten_operational.design_tasks(cells) VALUES
          ('{"designTaskId":"DSG-000010","projectId":"P1","assigneeUserId":"U1","taskType":"Review site lighting","status":"Ready"}'),
          ('{"designTaskId":"DSG-000011","projectId":"P1","assigneeUserId":"U2","taskType":"Other employee task","status":"Ready"}');`);
      const database={rows:async(...args)=>(await pg.query(...args)).rows,transaction:run=>pg.transaction(tx=>run({
        query:(...args)=>tx.query(...args),rows:async(...args)=>(await tx.query(...args)).rows,
      }))};
      const user={authorized:true,active:true,appAccess:'User',userId:'U1',email:'one@example.test',name:'Same Name',projectRoles:{P1:'User'}};
      const other={...user,userId:'U2',email:'two@example.test',departmentKey:'accounts'};
      const context={database,user};
      const expense={action:'submitExpense',requestId:crypto.randomUUID(),projectId:'P1',
        date:istToday(),amount:'120.50',mode:'Float',head:'Site Fuel',narration:'Site travel'};
      const result=await employeeOperations(expense,context);
      assert.equal(result.entry.company,'Enlighten');
      await assert.rejects(employeeOperations({...expense,company:'Retina'},context),{statusCode:400});
      assert.equal(result.entry.project,'Site One');
      assert.equal(Number(result.entry.amountPaise),12050);
      assert.equal(result.entry.status,'review');
      assert.equal(result.entry.authorId,'U1');
      assert.equal((await employeeOperations(expense,context)).entry.id,result.entry.id);
      assert.deepEqual((await employeeOperations({action:'expenses'},{database,user:other})).entries,[]);
      assert.equal((await listAccountsEntries({status:'review'},{database,user:other})).entries[0].id,result.entry.id);
      await assert.rejects(employeeOperations({...expense,projectId:'P2'},context),{statusCode:403});
      await assert.rejects(employeeOperations(expense,{database,user:other}),{statusCode:409});
      await assert.rejects(employeeOperations(expense,{database,user:{...user,appAccess:'Viewer'}}),{statusCode:403});
      const {projects}=await employeeOperations({action:'profile'},context);
      assert.deepEqual(projects,[{id:'P1',name:'Site One'}]);
      const tasks=await employeeOperations({action:'tasks'},context);
      assert.ok(tasks.some(task=>task.title==='Review site lighting'));
      assert.ok(!tasks.some(task=>task.title==='Other employee task'));

      const start=Date.parse('2026-12-08T03:00:00Z'),end=start+8*60*60*1000;
      const checkIn=await employeeOperations({action:'punch',direction:'in'},{...context,now:start});
      assert.equal(checkIn.checkIn,new Date(start).toISOString());
      await assert.rejects(employeeOperations({action:'punch',direction:'in'},{...context,now:start}),{statusCode:409});
      await employeeOperations({action:'punch',direction:'out'},{...context,now:end});
      const attendance=await employeeOperations({action:'attendance'},{...context,now:end});
      assert.deepEqual(attendance.recent,[{day:'2026-12-08',checkIn:new Date(start).toISOString(),checkOut:new Date(end).toISOString()}]);
      const otherAttendance=await employeeOperations({action:'attendance'},{database,user:other,now:end});
      assert.deepEqual(otherAttendance.recent,[]);
    }finally{await pg.close();}
  });
