import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {employeeOperations} from '../server/employee-operations.js';
import {listAccountsEntries} from '../server/assistant-accounts.js';
import {restrictedWriteGate} from '../server/restricted-writes.js';
import {istToday} from '../server/skills/accounts-desk.js';

test('employee writes retain attendance and Accounts write gates',()=>{
  assert.equal(restrictedWriteGate('employeeOperations',{action:'punch',direction:'in'},{}),'SUPABASE_ATTENDANCE_WRITES');
  assert.equal(restrictedWriteGate('employeeOperations',{action:'punch',direction:'out'},{SUPABASE_ATTENDANCE_WRITES:'1'}),'SUPABASE_WIH_WRITES');
  assert.equal(restrictedWriteGate('employeeOperations',{action:'submitExpense'},{}),'SUPABASE_WIH_WRITES');
  assert.equal(restrictedWriteGate('employeeOperations',{action:'tasks'},{}),'');
});

const embedded=process.env.ENLIGHTEN_TEST_PGLITE_MODULE;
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
      const expense={action:'submitExpense',requestId:crypto.randomUUID(),projectId:'P1',company:'Enlighten',
        date:istToday(),amount:'120.50',mode:'Float',head:'Site Fuel',narration:'Site travel'};
      const result=await employeeOperations(expense,context);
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
