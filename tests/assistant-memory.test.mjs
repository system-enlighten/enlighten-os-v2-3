import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {assistantChat} from '../server/assistant-chat.js';
import {assistantAccounts} from '../server/assistant-accounts.js';
import {readConversation,rememberConversation} from '../server/assistant-memory.js';

const user={authorized:true,active:true,appAccess:'User',userId:'person-one',name:'First user',
  email:'one@example.test',projectRoles:{project:'User'}};
const other={...user,userId:'person-two',name:'Second user',email:'two@example.test'};
const admin={...other,appAccess:'Admin',email:'system.enlighten@gmail.com'};
const task={projectId:'project',id:'task-one'};
const embedded=process.env.ENLIGHTEN_TEST_PGLITE_MODULE;

test('viewer requests never reach assistant conversation storage',async()=>{
  const context={user:{...user,appAccess:'Viewer'},database:{rows(){throw new Error('Storage accessed');}}};
  await assert.rejects(assistantChat({action:'history'},context),{statusCode:403});
  await assert.rejects(assistantAccounts({action:'history'},context),{statusCode:403});
});

test('assistant conversations and task discussions remain private across sessions', {skip:!embedded},async t=>{
  const {PGlite}=await import(embedded);
  const pg=new PGlite();
  t.after(()=>pg.close());
  const migration=new URL('../supabase/migrations/202612150038_assistant_conversations.sql',import.meta.url);
  await pg.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA enlighten_operational;
    GRANT USAGE ON SCHEMA enlighten_operational TO authenticated,service_role;
    CREATE TABLE enlighten_operational.wih (cells jsonb, updated_at timestamptz DEFAULT now());
    CREATE TABLE enlighten_operational.design_tasks (cells jsonb);
    CREATE TABLE enlighten_operational.projects (cells jsonb);
    CREATE TABLE enlighten_operational.people (cells jsonb);
    CREATE TABLE enlighten_operational.accounts_chart (head text,account_type text,subhead text,deleted boolean);
    INSERT INTO enlighten_operational.projects VALUES ('{"projectId":"project","projectName":"Project A"}');
    INSERT INTO enlighten_operational.wih(cells) VALUES
      ('{"projectId":"project","designTaskId":"task-one","assigneeUserId":"person-one","status":"Completed"}'),
      ('{"projectId":"project","designTaskId":"task-two","assigneeUserId":"person-two","status":"Assigned"}');
    INSERT INTO enlighten_operational.design_tasks VALUES
      ('{"projectId":"project","designTaskId":"task-one","assigneeUserId":"person-one","taskType":"Lighting layout"}'),
      ('{"projectId":"project","designTaskId":"task-two","assigneeUserId":"person-two","taskType":"Wiring layout"}');
  `);
  await pg.exec(await readFile(migration,'utf8'));
  const database={rows:async(sql,params)=>(await pg.query(sql,params)).rows,
    transaction:fn=>pg.transaction(tx=>fn({rows:async(sql,params)=>(await tx.query(sql,params)).rows}))};
  const calls=[];
  const context={database,user,model:async input=>{calls.push(input);return 'Confirmed for later review.';}};
  const send=(message,selection,options={})=>assistantChat({
    action:'send',message,task:selection,requestId:randomUUID(),...options,
  },context);

  assert.deepEqual((await assistantChat({action:'tasks'},context)).tasks.map(row=>row.title),['Lighting layout']);
  const first=await send('Use track lighting in the lobby.',task);
  await send('What did we decide?',task);
  assert.deepEqual(calls[1].history,[first.turn]);
  assert.equal(calls[1].task.status,'Completed');
  await send('Plan the week.');
  assert.deepEqual(calls[2].history,[]);
  const requestId=randomUUID();
  const initial=await send('Remember Friday.',null,{requestId});
  assert.deepEqual(await send('Remember Friday.',null,{requestId}),initial);
  assert.equal(calls.length,4);
  for(const viewer of [other,admin]){
    assert.deepEqual((await assistantChat({action:'history',userId:user.userId},{database,user:viewer})).turns,[]);
    await assert.rejects(assistantChat({action:'history',task},{database,user:viewer}),{statusCode:403});
  }
  const reload=await assistantChat({action:'history',task},{database,user});
  assert.deepEqual(reload.turns.map(row=>row.message),['Use track lighting in the lobby.','What did we decide?']);
  const recent=await readConversation(database,user.userId,'general',{limit:1});
  const older=await readConversation(database,user.userId,'general',{limit:1,before:recent.older});
  assert.deepEqual(older.turns.map(row=>row.message),['Plan the week.']);
  assert.equal(older.older,null);

  await rememberConversation(database,{userId:user.userId,topic:'accounts',requestId:randomUUID(),message:'Private receipt note',reply:'Got it.'});
  let prompt;
  await assistantAccounts({action:'interpret',message:'What did I say?',history:[{who:'me',text:'INJECTED HISTORY'}]},{
    user,database,model:async input=>{prompt=input.input;return {reply:'You asked about a receipt.',entries:[]};},
  });
  assert.match(prompt,/Private receipt note/);
  assert.doesNotMatch(prompt,/INJECTED HISTORY/);
  assert.equal((await assistantAccounts({action:'history'},{user,database})).turns.length,2);
  assert.deepEqual((await assistantAccounts({action:'history',userId:user.userId},{user:admin,database})).turns,[]);

  for(let i=0;i<12;i++){
    await rememberConversation(database,{userId:user.userId,topic:'task:'+JSON.stringify(['project','task-one']),
      requestId:randomUUID(),message:'Progress note '+i,reply:'Recorded.'});
  }
  await send('What was the decision on track lighting?',task);
  assert.ok(calls.at(-1).earlier.some(turn=>turn.message===first.turn.message));
  assert.ok(calls.at(-1).history.every(turn=>turn.message!==first.turn.message));

  await pg.exec('SET ROLE authenticated');
  await assert.rejects(pg.query('SELECT * FROM enlighten_operational.assistant_conversations'),{code:'42501'});
  await pg.exec('RESET ROLE; SET ROLE service_role');
  const written=await rememberConversation(database,{userId:user.userId,topic:'general',requestId:randomUUID(),message:'Service write',reply:'Some text.'});
  assert.equal(written.reply,'Some text.');
});
