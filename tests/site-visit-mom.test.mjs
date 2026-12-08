import assert from 'node:assert/strict';
import test from 'node:test';
import {siteVisitMom} from '../server/site-visit-mom.js';
import {homeAgenda} from '../server/home-agenda.js';
import {lateCheckInArrival} from '../server/payroll-preparation.js';

const projectId='east-punjabi-bagh';
const user={authorized:true,active:true,appAccess:'User',userId:'pradeep',name:'Pradeep',email:'pradeep@example.test',
  projectRoles:{[projectId]:'User'}};
const plan={id:'scheduled-visit',projectId,date:'2026-12-08',endTime:'18:30',title:'Site review',
  meetingMode:'Physical on-site meeting',scheduledByUserId:user.userId,happened:false,active:true};
const id='meeting:'+plan.id;
const at=value=>Date.parse('2026-12-08T'+value+':00+05:30');

function fixture(meeting=plan){
  const make=cells=>({record_id:crypto.randomUUID(),cells});
  const tables={
    project_meetings:meeting?[make({...meeting})]:[],site_punch_ins:[],home_agenda_sessions:[],
    execution_visits:[],projects:[make({projectId,projectName:'East Punjabi Bagh'})],people:[make(user)],project_contacts:[]
  };
  let sequence=0;
  const table=sql=>sql.match(/enlighten_operational\.(\w+)/)?.[1];
  const tx={
    rows:async(sql,args=[])=>{
      if(sql.includes('project_entity_sequences'))return [{value:++sequence}];
      const rows=tables[table(sql)];
      assert.ok(rows,sql);
      if(sql.includes('SELECT DISTINCT'))return rows.map(row=>row.cells).filter(row=>row.meetingId&&row.userId);
      if(sql.includes('AS "userId"')&&sql.includes('departedAt'))return rows.map(row=>row.cells).filter(row=>row.departedAt);
      if(sql.includes("cells->>'punchId'=$3"))return rows.filter(({cells})=>cells.projectId===args[0]&&cells.userId===args[1]&&
        (args[2]&&cells.punchId===args[2]||args[3]&&cells.meetingId===args[3]||args[4]&&cells.momVisitId===args[4]));
      if(sql.includes("cells->>'key'=$1"))return rows.filter(row=>row.cells.key===args[0]);
      if(sql.includes("cells->>'userId'=$1"))return rows.filter(row=>row.cells.userId===args[0]);
      return rows;
    },
    query:async(sql,args)=>{
      if(sql.includes('pg_advisory_xact_lock'))return;
      const rows=tables[table(sql)];
      assert.ok(rows,sql);
      if(sql.startsWith('UPDATE'))Object.assign(rows.find(row=>row.record_id===args[1]).cells,JSON.parse(args[0]));
      else if(sql.startsWith('INSERT'))rows.push(make(JSON.parse(args[0])));
    }
  };
  const database={transaction:async run=>run(tx)};
  const run=(action,stamp,options={})=>siteVisitMom({projectId,id,action,...options},{user,database,clock:()=>stamp});
  return {tables,run,database};
}

test('scheduled visit prompts for outcome and then MOM even with neither punch',async()=>{
  const {tables,run,database}=fixture();
  assert.equal((await run('list',at('18:29')))[0].reminder,false);
  const [due]=await run('list',at('18:31'));
  assert.equal(due.reminder,true);
  assert.equal(due.happened,false);
  assert.equal(due.checkInAt,'');
  assert.equal(due.checkOutAt,'');
  await assert.rejects(run('saveMom',at('18:32'),{notes:'Discussed fixture positions.'}),/Confirm that the visit happened/);
  await run('happened',at('18:32'));
  assert.equal((await run('list',at('18:33')))[0].reminder,true);
  await run('saveMom',at('18:34'),{notes:'Discussed fixture positions.'});
  assert.equal(tables.project_meetings[0].cells.mom,'Discussed fixture positions.');
  assert.equal((await run('list',at('18:35')))[0].reminder,false);
  const unrelated={...user,userId:'coworker'};
  assert.deepEqual(await siteVisitMom({action:'list'},{user:unrelated,database,clock:()=>at('18:36')}),[]);
});

test('the scheduler and other admins cannot see or act on a visit assigned to another employee',async()=>{
 const manager={...user,userId:'manager',name:'Shivam Gupta',appAccess:'Admin'};
 const visit={...plan,scheduledByUserId:manager.userId,participantUserIds:JSON.stringify([user.userId])};
 const {tables,database,run}=fixture(visit);
 tables.people.push({cells:manager});
 const managerContext={user:manager,database,clock:()=>at('18:40')};
 assert.equal((await run('list',at('18:40')))[0].reminder,true);
 assert.deepEqual(await siteVisitMom({action:'list'},{...managerContext,clock:()=>at('18:00')}),[]);
 assert.deepEqual(await siteVisitMom({action:'list'},managerContext),[]);
 assert.deepEqual(await homeAgenda({action:'list'},managerContext),[]);
 await assert.rejects(siteVisitMom({action:'happened',projectId,id},managerContext),{statusCode:404});
 await assert.rejects(homeAgenda({action:'depart',projectId,id},managerContext),{statusCode:403});
 await run('happened',at('18:41'));
 await assert.rejects(siteVisitMom({action:'saveTimes',projectId,id,siteTimes:{in:'16:00',out:'18:00'}},managerContext),{statusCode:404});
});

test('another employee’s linked attendance owns the reminder when an older schedule has no assignee',async()=>{
 const manager={...user,userId:'manager',appAccess:'Admin'};
 const {tables,database,run}=fixture({...plan,scheduledByUserId:manager.userId});
 tables.site_punch_ins.push({record_id:'pulse',cells:{projectId,userId:user.userId,punchId:'p1',meetingId:plan.id,
   checkInAt:new Date(at('16:00')).toISOString(),checkOutAt:new Date(at('18:30')).toISOString()}});
 assert.equal((await run('list',at('18:40')))[0].id,id);
 assert.deepEqual(await siteVisitMom({action:'list'},{user:manager,database,clock:()=>at('18:40')}),[]);
 tables.site_punch_ins.length=0;
 tables.home_agenda_sessions.push({record_id:'departed',cells:{
   key:JSON.stringify([user.userId,plan.date,projectId,id]),userId:user.userId,departedAt:new Date(at('16:00')).toISOString()}});
 assert.equal((await run('list',at('18:40')))[0].id,id);
 assert.deepEqual(await siteVisitMom({action:'list'},{user:manager,database,clock:()=>at('18:40')}),[]);
});

test('departure records no attendance punch and scheduled sites no longer accept live punches',async()=>{
  const {tables,database,run}=fixture({...plan,participantUserIds:[user.userId]});
  const operate=(action)=>homeAgenda({action,projectId,id},{user,database,clock:()=>at('16:00')});
  const [visit]=await operate('depart');
  assert.equal(visit.departedAt,new Date(at('16:00')).toISOString());
  assert.equal(tables.site_punch_ins.length,0);
  assert.equal((await run('list',at('16:01')))[0].departedAt,visit.departedAt);
  await assert.rejects(operate('start'),/Enter site check-in and check-out times in the MOM/);
  await assert.rejects(operate('end'),/Enter site check-in and check-out times in the MOM/);
  await assert.rejects(run('checkIn',at('16:01')),/Choose a site-visit action/);
});

test('submitted MOM times are validated and update one attendance record',async()=>{
  const {tables,run}=fixture();
  await run('happened',at('19:20'));
  await assert.rejects(run('saveMom',at('19:22'),{notes:'Notes',siteTimes:{in:'16:30'}}),/both actual site times/);
  await assert.rejects(run('saveMom',at('19:22'),{notes:'Notes',siteTimes:{in:'16:30',out:'19:40'}}),/future/);
  await run('saveMom',at('19:22'),{notes:'Notes',siteTimes:{in:'16:30',out:'19:21'}});
  assert.equal(tables.project_meetings[0].cells.mom,'Notes');
  assert.equal(tables.site_punch_ins[0].cells.checkInAt,new Date(at('16:30')).toISOString());
  assert.equal(tables.site_punch_ins[0].cells.checkOutAt,new Date(at('19:21')).toISOString());
  assert.equal(tables.site_punch_ins[0].cells.siteTimeSource,'MOM');
  await run('saveTimes',at('19:24'),{siteTimes:{in:'16:35',out:'19:22'}});
  assert.equal(tables.site_punch_ins.length,1);
  assert.equal(tables.site_punch_ins[0].cells.checkInAt,new Date(at('16:35')).toISOString());
});

test('system check-in warning applies strictly after 10:05 on working days',async()=>{
  const tx={rows:async sql=>sql.includes('to_regclass')?[{relation:'attendance'}]:[]};
  assert.equal(await lateCheckInArrival(tx,'2026-12-08','10:05'),'');
  assert.equal(await lateCheckInArrival(tx,'2026-12-08','10:06'),'10:05');
  assert.equal(await lateCheckInArrival(tx,'2026-12-05','10:06'),'');
  assert.equal(await lateCheckInArrival(tx,'2026-12-06','10:06'),'');
});
