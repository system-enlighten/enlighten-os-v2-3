import assert from 'node:assert/strict';
import test from 'node:test';
import {readdir,readFile} from 'node:fs/promises';
import {appendDashboardReceivedFiles,completeDashboardReceivedUpload,dashboardReceivedPlan} from '../src/dashboard-received-upload.js';
import {dashboardWiringStatus} from '../src/dashboard-output-coverage.mjs';
import {saveProjectMeeting} from '../server/meeting-and-punch-writes.js';

test('five 3D views selected in multiple picks are uploaded independently for one zone',async()=>{
 const files=Array.from({length:5},(_,i)=>({name:`view-${i+1}.jpg`,size:256,lastModified:i,type:'image/jpeg'}));
 const selected=[...files.slice(0,2),...appendDashboardReceivedFiles(files.slice(0,2),files.slice(1))];
 assert.deepEqual(selected,files);
 const zone={floor:'2F',area:'Powder Toilet',drawingType:'3D'};
 const published=new Map(),classifications=[];
 const services={
  request:async(action,payload)=>{
   if(action==='beginReceivedUpload'){published.set(payload.drawingId,payload);return {sessionUrl:payload.drawingId};}
   assert.equal(action,'finishReceivedUpload');
   return {drawingId:payload.completionTicket,drawingType:'3D'};
  },
  transfer:async(entry)=>({complete:true,completionTicket:entry.id}),
  typeKey:String,
  classify:async(payload)=>classifications.push(payload),
 };
 await Promise.all(files.map((file,i)=>{
  const entry={id:'drawing-'+i,plan:dashboardReceivedPlan('JP-066-201',[zone],file,'2026-12-07')};
  return completeDashboardReceivedUpload(entry,file,services);
 }));
 assert.deepEqual([...published.values()].map(row=>row.fileName),files.map(file=>file.name));
 assert.equal(classifications.length,5);
 for(const row of classifications)assert.deepEqual(row.coverage,[{floor:zone.floor,area:zone.area}]);
});

test('Wiring shows Pending after ceiling receipt or completion while retaining actual work status',()=>{
 assert.equal(dashboardWiringStatus('',{ceilingReceived:true}),'Pending');
 assert.equal(dashboardWiringStatus('',{ceilingStatus:'Completed'}),'Pending');
 assert.equal(dashboardWiringStatus('In-progress',{ceilingReceived:true}),'In-progress');
 assert.equal(dashboardWiringStatus('Completed',{ceilingReceived:true}),'Completed');
 assert.equal(dashboardWiringStatus('',{ceilingReceived:false}),'');
});

test('an authorized project admin can schedule an unsigned execution visit and sign-off still protects recording it as happened',async()=>{
 const projectId='MD-24',visitPlanId='visit-1';
 const meeting={id:'meeting-1',projectId,visitPlanId,title:'Site meeting',date:'2026-11-28',time:'03:00',endTime:'06:24',
  workItems:['Furniture'],floors:['1F','2F'],participants:'Pradeep'};
 const user={authorized:true,active:true,appAccess:'Admin',userId:'employee',name:'Pradeep',email:'pradeep@example.test'};
 let savedVisit=false,checkedSignoff=false;
 const tx={
  rows:async sql=>{
   if(sql.includes('architectural_lighting_milestones')){checkedSignoff=true;return [{required:true,signed:false}];}
   if(sql.includes('.projects'))return [{record_id:1,cells:{projectId}}];
   if(sql.includes('.execution_visits'))return [{record_id:2,cells:{projectId,visitPlanId,stage:'Execution Phase',active:true}}];
   if(sql.includes('.project_meetings')||sql.includes('.people')||sql.includes('.project_contacts'))return [];
   throw Error(sql);
  },
  query:async sql=>{if(sql.includes('UPDATE enlighten_operational.execution_visits'))savedVisit=true;},
 };
 const context={user,database:{transaction:run=>run(tx)}};
 const saved=await saveProjectMeeting(meeting,context);
 assert.equal(saved.happened,false);
 assert.equal(saved.date,meeting.date);
 assert.ok(savedVisit);
 assert.equal(checkedSignoff,false);
 await assert.rejects(saveProjectMeeting({...meeting,happened:true},context),/Sign off Finalise Architectural Lighting/);
 assert.ok(checkedSignoff);
});

test('historical execution MOM saves against its scheduled visit without signing the milestone',{
 skip:!process.env.ENLIGHTEN_TEST_PGLITE_MODULE&&'Embedded PostgreSQL module required'
},async()=>{
 const {PGlite}=await import(process.env.ENLIGHTEN_TEST_PGLITE_MODULE);
 const {recordExecutionVisit,ensureVisitMomActions}=await import('../server/mom-action-writes.js');
 const {architecturalLightingMilestone}=await import('../server/architectural-lighting.js');
 const pg=new PGlite(),projectId='MD-24',visitPlanId='marking-1f',date='2026-11-28';
 const user={authorized:true,active:true,appAccess:'Admin',userId:'employee',name:'Example Visitor',email:'visitor@example.test'};
 const database={transaction:run=>pg.transaction(tx=>run({
  query:tx.query.bind(tx),rows:async(sql,args)=>(await tx.query(sql,args)).rows
 }))};
 const context={user,database,clock:()=>Date.parse('2026-12-09T06:00:00Z')};
 const add=(table,cells)=>pg.query('INSERT INTO enlighten_operational.'+table+' (cells) VALUES ($1)',[cells]);
 try{
  await pg.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;');
  const resources=new URL('../supabase/migrations/',import.meta.url);
  for(const file of (await readdir(resources)).filter(name=>name.endsWith('.sql')).sort()){
   await pg.exec(await readFile(new URL(file,resources),'utf8'));
  }
  await add('projects',{projectId});
  await add('people',{...user});
  await add('design_tasks',{projectId,designTaskId:'wiring-1f',taskType:'Wiring Drawings',status:'In Progress'});
  await add('execution_visits',{projectId,visitPlanId,stage:'Execution Phase',milestone:'Marking | Cutting',
   floor:'1F',scheduledDate:date,active:true,history:'[]'});
  await add('project_meetings',{projectId,visitPlanId,id:'meeting-1',date,active:true,happened:false,meetingMode:'Physical on-site meeting'});
  const draft={projectId,visitPlanId,visitId:'visit-1',date,scheduledFor:date,visitBy:user.name,notes:'Corrected study table sizes',
   points:[{id:'point-1',text:'Corrected study table sizes',action:true,photos:[]}],siteTimes:{in:'15:00',out:'18:24'}};
  const missing=await architecturalLightingMilestone({projectId},context);
  assert.equal(missing.ready,false);
  assert.ok(missing.blockers.some(note=>note.includes('wiring task is still open')));
  await assert.rejects(architecturalLightingMilestone({projectId,signOff:true},context),/Complete Wiring Drawings and Documentation/);
  await assert.rejects(recordExecutionVisit({...draft,date:'2026-11-29',scheduledFor:'2026-11-29',siteTimes:null},context),
   /Sign off Finalise Architectural Lighting/);
  const [plan]=await recordExecutionVisit(draft,context);
  const [saved]=JSON.parse(plan.history);
  assert.equal(saved.notes,'1. Corrected study table sizes');
  assert.equal(saved.siteCheckInAt,'2026-11-28T09:30:00.000Z');
  assert.equal(saved.siteCheckOutAt,'2026-11-28T12:54:00.000Z');
  assert.equal(plan.scheduledDate,'');
  const [retry]=await recordExecutionVisit(draft,context);
  assert.equal(JSON.parse(retry.history).length,1);
  const [summary]=(await pg.query(`SELECT
    (SELECT count(*)::int FROM enlighten_operational.architectural_lighting_milestones) AS signoffs,
    (SELECT count(*)::int FROM enlighten_operational.mom_tasks) AS tasks,
    (SELECT count(*)::int FROM enlighten_operational.site_punch_ins) AS punches,
    (SELECT cells->>'happened' FROM enlighten_operational.project_meetings WHERE cells->>'id'='meeting-1') AS happened`)).rows;
  assert.deepEqual(summary,{signoffs:0,tasks:1,punches:1,happened:'true'});
  const {loggedVisitMom}=await import('../server/logged-visit-mom.js');
  const editContext={...context,allowWrites:true,user:{...user,appAccess:'User',projectRoles:{[projectId]:'User'}}};
  const oldDate='2026-11-14',oldId='legacy-visit';
  await add('execution_visits',{projectId,visitPlanId:'snag-1f',stage:'Execution Phase',milestone:'Snag List',active:true,
   history:JSON.stringify([{visitId:oldId,date:oldDate,visitBy:user.name,recordedBy:user.name,notes:'1. Original point',pointsVersion:1}])});
  await add('mom_visit_points',{projectId,visitPlanId:'snag-1f',visitId:oldId,pointId:'p',pointKey:'sample-point',position:0,
   recordJson:JSON.stringify({id:'p',text:'Original point',action:true,owner:'Electrician',circuit:{key:'ckt',label:'1F circuit'},photos:[]})});
  await database.transaction(tx=>ensureVisitMomActions(tx,projectId,{visitPlanId:'snag-1f'},
   {visitId:oldId,date:oldDate,pointsVersion:1},new Set()));
  await pg.query(`UPDATE enlighten_operational.mom_tasks SET cells=cells||'{"completed":true}'::jsonb
    WHERE cells->>'visitId'=$1`,[oldId]);
  const logged={projectId,visitPlanId:'snag-1f',visitId:oldId};
  const opened=await loggedVisitMom({...logged,action:'read'},editContext);
  assert.equal(opened.canEdit,true);
  assert.deepEqual(opened.siteTimes,{in:'',out:''});
  const changes={...logged,action:'save',version:opened.version,siteTimes:{in:'15:00',out:'18:24'},
   pointTexts:[{id:'p',text:'Updated point'}]};
  await assert.rejects(loggedVisitMom(changes,{...editContext,user:{...editContext.user,userId:'other',name:'Other Employee',email:'other@example.test'}}),{statusCode:403});
  await loggedVisitMom(changes,editContext);
  await assert.rejects(loggedVisitMom(changes,editContext),{statusCode:409});
  const edited=await loggedVisitMom({...logged,action:'read'},editContext);
  assert.equal(edited.notes,'1. Updated point');
  assert.deepEqual(edited.siteTimes,{in:'15:00',out:'18:24'});
  assert.equal(edited.points[0].owner,'Electrician');
  assert.equal(edited.points[0].circuit.key,'ckt');
  const [linkedTask]=(await pg.query("SELECT cells FROM enlighten_operational.mom_tasks WHERE cells->>'visitId'=$1",[oldId])).rows;
  assert.equal(linkedTask.cells.title,'Updated point');
  assert.equal(linkedTask.cells.completed,true);

  await loggedVisitMom({...changes,version:edited.version,siteTimes:{in:'15:05',out:'18:27'}},editContext);
  const backfill=(await pg.query("SELECT cells FROM enlighten_operational.site_punch_ins WHERE cells->>'momVisitId'=$1",[oldId])).rows;
  assert.equal(backfill.length,1);
  assert.equal(backfill[0].cells.checkInAt,'2026-11-14T09:35:00.000Z');
  await add('project_meetings',{projectId,visitPlanId:'snag-1f',id:'legacy-meeting',date:'2026-11-21',
   active:true,happened:true,mom:'Original legacy notes',visitLeadId:user.userId});
  const meetingTarget={projectId,visitPlanId:'snag-1f',meetingId:'legacy-meeting'};
  const oldMeeting=await loggedVisitMom({...meetingTarget,action:'read'},editContext);
  assert.equal(oldMeeting.notes,'Original legacy notes');
  await loggedVisitMom({...meetingTarget,action:'save',version:oldMeeting.version,notes:'Edited legacy notes',
   siteTimes:{in:'10:00',out:'12:00'}},editContext);
  const changedMeeting=await loggedVisitMom({...meetingTarget,action:'read'},editContext);
  assert.equal(changedMeeting.notes,'Edited legacy notes');
  assert.deepEqual(changedMeeting.siteTimes,{in:'10:00',out:'12:00'});

  const workflowCoverage=JSON.stringify([{floor:'1F',area:'Study'}]);
  await pg.query("UPDATE enlighten_operational.design_tasks SET cells=cells||$1::jsonb WHERE cells->>'designTaskId'='wiring-1f'",
   [{status:'Completed',workflowCoverage}]);
  const {defaultDocumentationRows}=await import('../server/workflow-defaults.js');
  const types=[...new Set(defaultDocumentationRows.map(row=>row.triggerTaskType))];
  for(const [index,taskType] of types.entries()){
   await add('design_tasks',{projectId,designTaskId:'documentation-'+index,taskType,status:'Completed',workflowCoverage});
  }
  const ready=await architecturalLightingMilestone({projectId},context);
  assert.equal(ready.ready,true);
  assert.deepEqual(ready.blockers,[]);
  const signed=await architecturalLightingMilestone({projectId,signOff:true},context);
  assert.ok(signed.signedAt);
  assert.equal(signed.signedBy,user.name);

 }finally{await pg.close();}
});
