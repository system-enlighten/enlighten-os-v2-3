import test from 'node:test';
import assert from 'node:assert/strict';
import {agentAccess,grantedAgents} from '../server/agent-access.js';
import {agentDesk} from '../server/agent-desk.js';
const founder={authorized:true,active:true,userId:'F',appAccess:'Admin',email:'system.enlighten@gmail.com',departmentKey:'management',projectRoles:{}};
const studio={authorized:true,active:true,userId:'S1',appAccess:'User',departmentKey:'studio',projectRoles:{}};
const missingTable=()=>{throw Object.assign(new Error('relation does not exist'),{code:'42P01'})};

test('only the system admin can list or change agent access',async()=>{
 await assert.rejects(agentAccess({action:'list'},{user:studio,database:{rows:async()=>[]}}),/Admin access required/);
 await assert.rejects(agentAccess({action:'list'},{user:{...founder,email:'other@example.com'},database:{rows:async()=>[]}}),/System administrator/);
});
test('before the database step, nobody has extra agents and saving explains why',async()=>{
 const database={rows:async()=>missingTable(),transaction:async()=>missingTable()};
 assert.deepEqual(await agentAccess({action:'list'},{user:founder,database}),{ready:false,grants:[]});
 assert.deepEqual(await grantedAgents(studio,database),[]);
 await assert.rejects(agentAccess({action:'save',userId:'S1',agents:['sales']},{user:founder,database}),/database step/);
});
test('grants ignore unknown agents and viewers',async()=>{
 const database={rows:async(q,args)=>{assert.match(q,/agent_access/);assert.deepEqual(args,['S1']);return [{agent:'sales'},{agent:'retired'}]}};
 assert.deepEqual(await grantedAgents(studio,database),['sales']);
 assert.deepEqual(await grantedAgents({...studio,appAccess:'Viewer'},{rows:async()=>{throw new Error('should not query')}}),[]);
});
test('save replaces one person’s extra agents and rejects bad input',async()=>{
 const calls=[];
 const tx={rows:async(q,args)=>{calls.push(q);if(q.includes('people'))return [{cells:{userId:'S1',appAccess:'User'}}];return args.length===1?[{member_id:'S1',agent:'sales'}]:[]},query:async(q,args)=>{calls.push(q+' '+JSON.stringify(args))}};
 const database={transaction:async fn=>fn(tx)};
 await assert.rejects(agentAccess({action:'save',userId:'S1',agents:['nope']},{user:founder,database}),/Unknown agent/);
 const r=await agentAccess({action:'save',userId:'S1',agents:['sales','sales']},{user:founder,database});
 assert.deepEqual(r.grants,[{member_id:'S1',agent:'sales'}]);
 assert.ok(calls.some(c=>c.startsWith('DELETE')&&c.includes('["S1",["sales"]]')));
 assert.equal(calls.filter(c=>c.startsWith('INSERT')).length,1);
 const viewerTx={...tx,rows:async q=>q.includes('people')?[{cells:{userId:'V',appAccess:'Viewer'}}]:[]};
 await assert.rejects(agentAccess({action:'save',userId:'V',agents:['sales']},{user:founder,database:{transaction:async fn=>fn(viewerTx)}}),/Viewers cannot use agents/);
});
test('a granted agent shows on the person’s Agents page alongside department agents',async()=>{
 const database={rows:async q=>q.includes('agent_access')?[{agent:'sales'}]:[]};
 const r=await agentDesk({command:'list',department:'Studio'},{user:studio,database});
 assert.deepEqual(r.ids,['coordinator','archive','sales']);
 assert.deepEqual(r.granted,['sales']);
});
