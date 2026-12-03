import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source = readFileSync(new URL('../../AppsScript_Backend_v2.4/ClientPortal.gs',import.meta.url),'utf8');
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
      {id:'private',projectId:'p1',active:true,participants:'staff@example.com',title:'Private meeting',mom:'Staff notes'},
    ],
    SiteExecutionItems:[{projectId:'p1',cn:'C-1',floor:'Ground',installed:true,notes:'Private snag note'}],
  };
  const user={authorized:true,appAccess,email:'client@example.com'};
  const scope={
    CFG:{SHEETS:{PROJECTS:'projects',DESIGN_TASKS:'tasks',FILES:'files',DRAWINGS:'drawings',DASHBOARD:'dashboard',WIH:'wih'}},
    getCurrentUser_:()=>user,db_:()=>({getSheetByName:name=>tables[name]}),readTable_:name=>tables[name]||[],
    bool_:value=>value===true||value==='true',portalArray_:value=>Array.isArray(value)?value:[],
    portalGrants_:()=>[{contactId:'owner1',projectId:'p1',role,packages:['General']},{contactId:'owner2',projectId:'p2',role,packages:['All']}],
    getProject_:id=>projects.find(p=>p.projectId===id),
    mustFind_:(table,key,value)=>({object:tables[table].find(row=>row[key]===value)}),
    portalIssueAccess_:(issue,grants)=>grants.some(grant=>grant.projectId===issue.projectId&&issue.packages.some(pack=>grant.packages.includes(pack))),
    getPortalDrawingChunk_:payload=>({...payload,data:'JVBERg=='}),
    diaryMeetingParticipant_:(actor,row)=>row.participants===actor.email,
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
  assert.equal(result.project.meetings[0].title,'Kickoff');
  const json=JSON.stringify(result);
  for(const hidden of ['Private field','private-archive','private-drawing','Private assignee','Staff notes','Private snag note','Lighting plan.dwg']) assert.ok(!json.includes(hidden),hidden);
  assert.throws(()=>app.getClientPortalProject_({projectId:'p2'}),/not been shared/);
  assert.equal(app.getClientPortalPdfChunk_({issueId:'pdf',offset:0}).data,'JVBERg==');
  for(const id of ['cad','other','future','package']) assert.throws(()=>app.getClientPortalPdfChunk_({issueId:id,offset:0}),/not been shared/);
});

test('architects cannot use the client grant and optional views require their own grants',()=>{
  assert.equal(runtime({role:'Architect'}).getClientPortalProjects_().length,0);
  assert.equal(runtime({settingsRows:[]}).getClientPortalProjects_().length,0);
  assert.throws(()=>runtime({appAccess:'Admin'}).getClientPortalProjects_(),/Client portal sign-in/);
  const app=runtime({settingsRows:[{...settings[0],siteExecution:true,technical:true}]});
  const result=app.getClientPortalProject_({projectId:'p1'});
  assert.equal(result.access.siteExecution,true);
  assert.equal(result.project.execution[0].stage,'Installed');
  assert.equal(result.project.products[0].name,'Downlight');
  assert.ok(!JSON.stringify(result).includes('hidden'));
});
