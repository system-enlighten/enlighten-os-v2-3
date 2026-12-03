import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source = ['DiaryTimeline','ProductAssessment','VendorSchedule','ClientPortal'].map(file=>
  readFileSync(new URL('../../AppsScript_Backend_v2.4/'+file+'.gs',import.meta.url),'utf8')
).join('\n');
const projects = [
  {projectId:'p1',projectNo:'A',projectName:'Shared Studio project',address:'Private field',startDate:'2026-01-02'},
  {projectId:'p2',projectNo:'B',projectName:'Other project'},
];
const issues = [
  {issueId:'pdf',projectId:'p1',active:true,format:'PDF',fileName:'Lighting plan.pdf',drawingCode:'FLR',revision:'2',issuedDate:'2026-11-20',floor:'Ground',area:'Living',archiveFileId:'private-archive',packages:['General']},
  {issueId:'cad',projectId:'p1',active:true,format:'CAD',fileName:'Lighting plan.dwg',drawingCode:'FLR',issuedDate:'2026-11-20',packages:['General']},
  {issueId:'other',projectId:'p2',active:true,format:'PDF',fileName:'Other project.pdf',issuedDate:'2026-11-20',packages:['General']},
  {issueId:'future',projectId:'p1',active:true,format:'PDF',fileName:'As-built drawings.pdf',issuedDate:'2026-11-20',packages:['General']},
  {issueId:'package',projectId:'p1',active:true,format:'PDF',fileName:'Kitchen plan.pdf',issuedDate:'2026-11-20',packages:['Kitchen']},
];
const settings=[{contactId:'owner1',projectId:'p1',enabled:true}];

function runtime({role='Owner',settingsRows=settings,appAccess='Contractor'}={}) {
  const tables={
    projects,IssuedDrawings:issues,ClientPortalAccess:settingsRows,
    drawings:[{projectId:'p1',drawingId:'A-01',classified:true,direction:'Received',floor:'Ground',area:'Living',drawingType:'Layout',fileName:'Architect plan.pdf',driveFileId:'private-drawing',receivedSentDate:'2026-11-02'}],
    files:[{projectId:'p1',direction:'Sent',driveFileId:'private-archive',sourceDrawingId:'A-01'}],
    tasks:[{projectId:'p1',designTaskId:'t1',floor:'Ground',area:'Living',taskType:'Wiring drawings',status:'in progress',assigneeName:'Private assignee'}],
    ProjectMeetings:[
      {id:'published',projectId:'p1',active:true,participants:'client@example.com',title:'Kickoff',mom:'Plan reviewed',actionItems:'Confirm scope',date:'2026-11-01'},
      {id:'named',projectId:'p1',active:true,participants:'Project Owner',title:'Lighting review',date:'2026-11-03'},
      {id:'private',projectId:'p1',active:true,participants:'staff@example.com',title:'Private meeting',date:'2026-11-05',visitPlanId:'private-plan',mom:'Staff notes'},
      {id:'other-meeting',projectId:'p2',active:true,title:'Other project meeting',date:'2026-11-07',mom:'Other minutes'},
    ],
    DiaryEntries:[{entryId:'meeting:named',projectId:'p1',momText:'Reviewed lighting options',decisions:'Keep warm white'}],
    ExecutionVisits:[
      {projectId:'p1',visitPlanId:'lighting-plan',title:'Lighting mockup',history:JSON.stringify([{visitId:'visit1',date:'2026-11-04',notes:''}])},
      {projectId:'p1',visitPlanId:'private-plan',title:'Staff visit',history:JSON.stringify([{visitId:'private-visit',date:'2026-11-05',notes:'Staff visit detail'}])},
    ],
    MomVisitPoints:[{projectId:'p1',visitPlanId:'lighting-plan',visitId:'visit1',position:1,recordJson:JSON.stringify({id:'point1',text:'Adjust the beam angle',action:true})}],
    TechnicalFittings:[
      {dataJson:JSON.stringify({id:'fitting',fittingType:'DL',iconUrl:'/technical-library/downlight.svg',products:[{id:'fixture',brand:'Studio vendor',specs:{article:'DL1',price:1200}}]})},
      {dataJson:JSON.stringify({id:'unrelated',fittingType:'OTHER',products:[{id:'unrelated',brand:'Other catalogue brand'}]})},
    ],
    ProductAssessments:[{projectId:'p1',version:'reviewed',chunkCount:1}],
    ProductAssessmentChunks:[{projectId:'p1',version:'reviewed',chunkIndex:0,base64:Buffer.from(JSON.stringify({groups:{'DL|pcs':{
      selectedId:'fixture',options:[{id:'fixture',brand:'Studio vendor',article:'DL1',price:1200,ratings:[4,5,4,5],remarks:'Approved finish'}],
    }}})).toString('base64')}],
    VendorScheduleInvitations:[
      {projectId:'p1',id:'vendor-1',vendor:'Shared vendor',status:'submitted'},
      {projectId:'p2',id:'vendor-2',vendor:'Unrelated vendor',status:'submitted'},
    ],
    SiteExecutionItems:[{projectId:'p1',cn:'C-1',floor:'Ground',installed:true,notes:'Private snag note'}],
  };
  const user={authorized:true,appAccess,email:'client@example.com'};
  const scope={
    CFG:{SHEETS:{PROJECTS:'projects',DESIGN_TASKS:'tasks',FILES:'files',DRAWINGS:'drawings',DASHBOARD:'dashboard',WIH:'wih'}},
    getCurrentUser_:()=>user,db_:()=>({getSheetByName:name=>tables[name]}),readTable_:name=>tables[name]||[],
    bool_:value=>value===true||value==='true',portalArray_:value=>Array.isArray(value)?value:[],
    portalGrants_:()=>[{contactId:'owner1',projectId:'p1',name:'Project Owner',role,packages:['General']},{contactId:'owner2',projectId:'p2',role,packages:['All']}],
    getProject_:id=>projects.find(p=>p.projectId===id),
    findRow_:(table,key,value)=>{const object=tables[table].find(row=>row[key]===value);return object?{object}:null;},
    mustFind_:(table,key,value)=>({object:tables[table].find(row=>row[key]===value)}),
    portalIssueAccess_:(issue,grants)=>grants.some(grant=>grant.projectId===issue.projectId&&issue.packages.some(pack=>grant.packages.includes(pack))),
    getPortalDrawingChunk_:payload=>({...payload,data:'JVBERg=='}),
    technicalFittingData_:row=>JSON.parse(row.dataJson),
    Utilities:{base64Decode:value=>Buffer.from(value,'base64'),newBlob:buffer=>({getDataAsString:()=>buffer.toString('utf8')})},
    listFloorZones_:()=>[{floor:'Ground',area:'Living',zoneCode:'A'}],
    readTechnicalDocumentationForProject_:()=>({headers:['FITTINGTYPE','TYPE','Private notes'],rows:[['DL','Downlight','hidden']]}),
  };
  runInNewContext(source,scope);
  return scope;
}

test('the connected portal lists only granted client projects and projects safe Studio data',()=>{
  const app=runtime();
  assert.deepEqual(Array.from(app.getClientPortalProjects_(),row=>row.id),['p1']);
  const result=app.getClientPortalProject_({projectId:'p1'});
  assert.equal(result.project.name,'Shared Studio project');
  assert.deepEqual(Array.from(result.project.releases,row=>row.file),['portal-pdf:pdf']);
  assert.equal(result.project.drawingRegister.files[0].sourceDrawingId,'A-01');
  assert.equal(result.project.dashboard.rows[0].work['Wiring Drawings'],'In-progress');
  assert.deepEqual(Array.from(result.project.meetings,row=>row.title),['Lighting mockup','Lighting review','Kickoff']);
  assert.equal(result.project.meetings[0].actions[0],'Adjust the beam angle');
  assert.equal(result.project.meetings[1].decisions[0],'Keep warm white');
  assert.equal(result.project.meetings[2].minutes[0],'Plan reviewed');
  assert.ok(!result.project.technicalSheets);
  const json=JSON.stringify(result);
  for(const hidden of ['Private field','private-archive','private-drawing','Private assignee','Staff notes','Staff visit detail','Other minutes','Private snag note','Lighting plan.dwg']) assert.ok(!json.includes(hidden),hidden);
  assert.throws(()=>app.getClientPortalProject_({projectId:'p2'}),/not been shared/);
  assert.equal(app.getClientPortalPdfChunk_({issueId:'pdf',offset:0}).data,'JVBERg==');
  for(const id of ['cad','other','future','package']) assert.throws(()=>app.getClientPortalPdfChunk_({issueId:id,offset:0}),/not been shared/);
});

test('architects cannot use the client grant and legacy execution grants return no site data',()=>{
  assert.equal(runtime({role:'Architect'}).getClientPortalProjects_().length,0);
  assert.equal(runtime({settingsRows:[]}).getClientPortalProjects_().length,0);
  assert.throws(()=>runtime({appAccess:'Admin'}).getClientPortalProjects_(),/Client portal sign-in/);
  const app=runtime({settingsRows:[{...settings[0],siteExecution:true,technical:true}]});
  const result=app.getClientPortalProject_({projectId:'p1'});
  assert.equal(result.access.siteExecution,undefined);
  assert.equal(result.project.execution,undefined);
  assert.equal(result.project.technicalSheets.design.rows[0][0],'DL');
  assert.equal(result.project.technicalSheets.zones[0].zoneCode,'A');
  assert.equal(result.project.technicalSheets.assessment.groups['DL|pcs'].options[0].remarks,'Approved finish');
  assert.equal(result.project.technicalSheets.catalogue[0].products[0].specs.article,'DL1');
  assert.equal(result.project.technicalSheets.catalogue.length,1);
  assert.deepEqual(Array.from(result.project.technicalSheets.vendors.invitations,row=>row.id),['vendor-1']);
  assert.equal(result.project.products[0].name,'Downlight');
  assert.ok(!JSON.stringify(result).includes('hidden'));
});
