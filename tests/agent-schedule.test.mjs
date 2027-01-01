import test from 'node:test';
import assert from 'node:assert/strict';
import {scheduleSettings,dueAgents,runScheduledAgents,weekday} from '../server/agent-schedule.js';
import {createAgentRunHandler} from '../api/agent-run.js';
import {createAccountsReminderHandler} from '../api/accounts-reminders.js';

const monday=Date.parse('2027-01-04T02:30:00Z'); // 8:00 AM IST, Monday
const tuesday=Date.parse('2027-01-05T02:30:00Z');
const user={authorized:true,active:true,appAccess:'Admin',email:'system.enlighten@gmail.com'};
function fakeDb(extra={}){
 const calls=[];
 return {calls,rows:async(q,a)=>{calls.push(['rows',q,a]);return extra.rows?extra.rows(q,a):[]},query:async(q,a)=>{calls.push(['query',q,a]);if(extra.query)return extra.query(q,a)}};
}
const res=()=>{const r={headers:{},code:0,body:null,setHeader(k,v){r.headers[k]=v},status(c){r.code=c;return r},json(b){r.body=b;return r}};return r};

test('settings default to the first three agents and stay off until switched on',()=>{
 const s=scheduleSettings({});
 assert.equal(s.enabled,false);
 assert.deepEqual(s.agents,['management','coordinator','accounts']);
 assert.equal(s.aiMonthlyCap,4);
 assert.deepEqual(scheduleSettings({AGENT_SCHEDULE_AGENTS:'sales, bogus ,content'}).agents,['sales']);
});
test('cadence: weekdays, weekly agents and management last',()=>{
 const all=scheduleSettings({AGENT_SCHEDULE_AGENTS:'management,coordinator,accounts,sales,archive,directory,relationships,research'});
 assert.equal(weekday('2027-01-04'),1);
 assert.deepEqual(dueAgents('2027-01-04',all),['coordinator','accounts','sales','directory','relationships','management']);
 assert.deepEqual(dueAgents('2027-01-03',all),['management']); // Sunday
 assert.deepEqual(dueAgents('2027-01-08',all),['coordinator','accounts','sales','archive','management']); // Friday
 assert.ok(dueAgents('2027-01-05',all).includes('research'));
});
test('disabled schedule does nothing',async()=>{
 const database=fakeDb();
 const r=await runScheduledAgents({database,env:{},now:monday,desk:async()=>assert.fail('ran'),identity:async()=>user});
 assert.equal(r.skipped,'disabled');assert.equal(database.calls.length,0);
});
test('runs due agents as daily read-only reports and logs the outcome',async()=>{
 const database=fakeDb(),ran=[];
 const desk=async(p,ctx)=>{ran.push(p.agent);assert.equal(p.command,'run');assert.equal(ctx.daily,true);assert.equal(ctx.user,user);return {id:'run-'+p.agent}};
 const r=await runScheduledAgents({database,env:{AGENT_SCHEDULE_ENABLED:'1'},now:monday,desk,identity:async()=>user});
 assert.deepEqual(ran,['coordinator','accounts','management']);
 assert.equal(r.failed,0);
 const logged=database.calls.find(c=>/agent_schedule_log/.test(c[1]));
 assert.ok(logged);assert.equal(JSON.parse(logged[2][4]).management.status,'ran');
});
test('one failure does not stop the others and is noted on the management report',async()=>{
 const database=fakeDb();
 const desk=async p=>{if(p.agent==='accounts')throw new Error('Accounts read failed');return {id:'run-'+p.agent}};
 const r=await runScheduledAgents({database,env:{AGENT_SCHEDULE_ENABLED:'1'},now:monday,desk,identity:async()=>user});
 assert.equal(r.failed,1);assert.equal(r.outcome.management.status,'ran');
 const note=database.calls.find(c=>/jsonb_set/.test(c[1]));
 assert.equal(note[2][0],'run-management');assert.match(note[2][1],/accounts/);
});
test('already-ran-today is a skip, not a duplicate',async()=>{
 const r=await runScheduledAgents({database:fakeDb(),env:{AGENT_SCHEDULE_ENABLED:'1',AGENT_SCHEDULE_AGENTS:'management'},now:monday,desk:async()=>({skipped:true}),identity:async()=>user});
 assert.equal(r.outcome.management.status,'skipped');
});
test('research needs a standing brief and respects the monthly AI cap',async()=>{
 const env={AGENT_SCHEDULE_ENABLED:'1',AGENT_SCHEDULE_AGENTS:'research'};
 let r=await runScheduledAgents({database:fakeDb(),env,now:tuesday,desk:async()=>assert.fail('ran'),identity:async()=>user});
 assert.equal(r.outcome.research.reason,'no standing brief');
 const capped=fakeDb({rows:async q=>/count/.test(q)?[{n:4}]:[]});
 r=await runScheduledAgents({database:capped,env:{...env,AGENT_RESEARCH_BRIEF:'Museums in North India'},now:tuesday,desk:async()=>assert.fail('ran'),identity:async()=>user});
 assert.equal(r.outcome.research.reason,'monthly AI cap reached');
 const open=fakeDb({rows:async q=>/count/.test(q)?[{n:1}]:[]});let brief;
 r=await runScheduledAgents({database:open,env:{...env,AGENT_RESEARCH_BRIEF:'Museums in North India'},now:tuesday,desk:async p=>{brief=p.brief;return {id:'x'}},identity:async()=>user});
 assert.equal(r.outcome.research.status,'ran');assert.equal(brief,'Museums in North India');
});
test('no founder identity means no runs',async()=>{
 const r=await runScheduledAgents({database:fakeDb(),env:{AGENT_SCHEDULE_ENABLED:'1'},now:monday,desk:async()=>assert.fail('ran'),identity:async()=>null});
 assert.equal(r.skipped,'identity');
});
test('endpoint: production only, needs the secret, and never runs without it',async()=>{
 const run=async()=>({day:'x',failed:0});
 let r=res();await createAgentRunHandler({env:{VERCEL_ENV:'preview'},run})({method:'GET',headers:{}},r);assert.equal(r.code,404);
 r=res();await createAgentRunHandler({env:{VERCEL_ENV:'production'},run})({method:'GET',headers:{}},r);assert.equal(r.code,503);
 r=res();await createAgentRunHandler({env:{VERCEL_ENV:'production',CRON_SECRET:'s'.repeat(20)},run})({method:'GET',headers:{authorization:'Bearer wrong'}},r);assert.equal(r.code,401);
 r=res();await createAgentRunHandler({env:{VERCEL_ENV:'production',CRON_SECRET:'s'.repeat(20)},run})({method:'POST',headers:{}},r);assert.equal(r.code,405);
});
test('accounts reminder emails stay off unless switched on',async()=>{
 const r=res();
 await createAccountsReminderHandler({env:{VERCEL_ENV:'production',CRON_SECRET:'s'.repeat(20)},run:async()=>assert.fail('sent')})({method:'GET',headers:{authorization:'Bearer '+'s'.repeat(20)}},r);
 assert.equal(r.body.skipped,'disabled');
});
