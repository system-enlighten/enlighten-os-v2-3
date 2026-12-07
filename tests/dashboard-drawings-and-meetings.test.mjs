import assert from 'node:assert/strict';
import test from 'node:test';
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
