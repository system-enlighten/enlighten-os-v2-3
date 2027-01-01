import test from 'node:test';
import assert from 'node:assert/strict';
import {agentDashboard,summarise,nextRun,describeDays} from '../server/agent-dashboard.js';

const admin={authorized:true,active:true,userId:'1',appAccess:'Admin',email:'system.enlighten@gmail.com'};
const staff={authorized:true,active:true,userId:'2',appAccess:'User',departmentKey:'studio'};
const env={AGENT_SCHEDULE_ENABLED:'1',AGENT_SCHEDULE_AGENTS:'management,coordinator,accounts'};
const friday=Date.parse('2027-01-01T14:00:00Z'); // 7:30 PM IST, Friday

test('only the founder can open the dashboard or any report',async()=>{
 const database={rows:async()=>{throw Error('no read expected')}};
 await assert.rejects(agentDashboard({},{user:staff,database}),/Founder access required/);
 await assert.rejects(agentDashboard({command:'report',id:'x'},{user:admin,database}),/unavailable/);
});
test('lists all nine agents with switches, schedule and next run',()=>{
 const d=summarise({env,now:friday});
 assert.equal(d.agents.length,9);
 assert.equal(d.totals.on,3);
 const m=d.agents.find(a=>a.id==='management'),c=d.agents.find(a=>a.id==='coordinator'),content=d.agents.find(a=>a.id==='content'),sales=d.agents.find(a=>a.id==='sales');
 assert.equal(m.schedule.on,true);assert.equal(m.schedule.days,'Every day');assert.equal(m.schedule.next,'2027-01-02');
 assert.equal(c.schedule.days,'Mon to Sat');
 assert.equal(content.schedule.on,false);assert.equal(content.schedule.available,false);assert.match(content.schedule.reason,/only when someone asks/);
 assert.equal(sales.schedule.on,false);assert.match(sales.schedule.reason,/Not switched on/);
 assert.equal(summarise({env:{},now:friday}).agents.find(a=>a.id==='management').schedule.on,false);
 assert.equal(m.state,'idle');assert.equal(d.lastMorning,null);
});
test('next run counts today only before 7:45 AM IST',()=>{
 assert.equal(nextRun([5],Date.parse('2027-01-01T02:00:00Z')),'2027-01-01'); // 7:30 AM IST Friday
 assert.equal(nextRun([5],Date.parse('2027-01-01T02:30:00Z')),'2027-01-08');
 assert.equal(nextRun([],friday),null);
 assert.equal(describeDays([1]),'Mon');
});
test('last run, failures, waiting reports and AI use',()=>{
 const runs=[
  {id:'a',member_id:'1',agent:'management',started:new Date('2027-01-01T02:16:00Z'),status:'In review',daily:'2027-01-01',summary:['3 priorities']},
  {id:'b',member_id:'2',agent:'coordinator',started:'2027-01-01T02:15:00Z',status:'Failed',daily:null,summary:null},
  {id:'c',member_id:'1',agent:'research',started:'2027-01-01T05:00:00Z',status:'In review',daily:null,summary:['Public research']},
  {id:'d',member_id:'1',agent:'research',started:'2026-12-31T05:00:00Z',status:'Reviewed',daily:null,summary:[]},
  {id:'e',member_id:'1',agent:'management',started:'2027-01-01T03:00:00Z',status:'In review',daily:null,parent_id:'a',summary:[]}
 ];
 const logs=[{day:'2027-01-01',started:'2027-01-01T02:15:00Z',outcome:{coordinator:{status:'failed',reason:'timeout'},accounts:{status:'ran'},management:{status:'ran'}}}];
 const d=summarise({runs:runs.sort((x,y)=>new Date(y.started)-new Date(x.started)),logs,env,now:friday,names:{'2':'Asha'}});
 const m=d.agents.find(a=>a.id==='management'),c=d.agents.find(a=>a.id==='coordinator'),r=d.agents.find(a=>a.id==='research');
 assert.equal(m.state,'review');assert.equal(m.waiting,2);assert.equal(m.lastScheduled.id,'a');assert.deepEqual(m.lastScheduled.summary,['3 priorities']);
 assert.equal(c.state,'failed');assert.equal(c.last.by,'Asha');assert.deepEqual(c.morning,{day:'2027-01-01',status:'failed',reason:'timeout'});
 assert.equal(r.last.id,'c');assert.equal(r.runs30,2);
 assert.deepEqual(d.lastMorning&&[d.lastMorning.ran,d.lastMorning.failed],[2,1]);
 assert.deepEqual(d.ai,{scheduled:0,cap:4,manual:2}); // one research run this month plus one question
 assert.equal(d.totals.waiting,3);
});
test('reads all members’ runs and survives a missing log table',async()=>{
 const seen=[];
 const database={rows:async(q,a)=>{seen.push(q);
  if(q.includes('agent_schedule_log'))throw Object.assign(Error('missing'),{code:'42P01'});
  if(q.includes('people'))return [{id:'1',name:'Shivum'}];
  return [{id:'a',member_id:'1',agent:'sales',started:'2027-01-01T05:00:00Z',status:'In review',summary:['1 follow-ups due']}]}};
 const d=await agentDashboard({},{user:admin,database,env,now:friday});
 assert.doesNotMatch(seen[0],/member_id=\$1/);
 assert.equal(d.agents.find(a=>a.id==='sales').last.by,'Shivum');
 assert.equal(d.lastMorning,null);
});
