import assert from 'node:assert/strict';
import test from 'node:test';
import {siteVisitMom} from '../server/site-visit-mom.js';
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
    projects:[make({projectId,projectName:'East Punjabi Bagh'})],people:[make(user)],project_contacts:[]
  };
  let sequence=0;
  const table=sql=>sql.match(/enlighten_operational\.(\w+)/)?.[1];
  const tx={
    rows:async(sql,args=[])=>{
      if(sql.includes('project_entity_sequences'))return [{value:++sequence}];
      const rows=tables[table(sql)];
      assert.ok(rows,sql);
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

test('separate MOM punches save into the same attendance record and support a missed check-in',async()=>{
  const {tables,run}=fixture();
  await run('checkIn',at('16:00'));
  await run('checkIn',at('16:01'));
  await run('checkOut',at('19:21'));
  assert.equal(tables.site_punch_ins.length,1);
  const [entry]=tables.site_punch_ins;
  assert.equal(entry.cells.checkInAt,new Date(at('16:00')).toISOString());
  assert.equal(entry.cells.checkOutAt,new Date(at('19:21')).toISOString());
  assert.equal((await run('list',at('19:22')))[0].reminder,true);
  const missed=fixture();
  await missed.run('checkOut',at('19:21'));
  assert.equal((await missed.run('list',at('19:22')))[0].checkInAt,'');
  assert.equal(missed.tables.site_punch_ins[0].cells.checkOutAt,new Date(at('19:21')).toISOString());
});

test('system check-in warning applies strictly after 10:05 on working days',async()=>{
  const tx={rows:async sql=>sql.includes('to_regclass')?[{relation:'attendance'}]:[]};
  assert.equal(await lateCheckInArrival(tx,'2026-12-08','10:05'),'');
  assert.equal(await lateCheckInArrival(tx,'2026-12-08','10:06'),'10:05');
  assert.equal(await lateCheckInArrival(tx,'2026-12-05','10:06'),'');
  assert.equal(await lateCheckInArrival(tx,'2026-12-06','10:06'),'');
});
