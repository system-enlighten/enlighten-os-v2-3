import test from 'node:test';
import assert from 'node:assert/strict';
import XLSX from 'xlsx';
import {getClientPortalContactAccess,getClientPortalPdfChunk,getClientPortalProject,getClientPortalProjects,
  getWorkspaceAccess,saveClientPortalContactAccess} from '../server/client-portal.js';
import {isPartnerLink,workspaceForLocation,workspaceSwitch} from '../src/workspace-routing.mjs';
import {planWorkbookCells} from '../scripts/sync-workbook-cells.mjs';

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

function runtime({role='Owner',settingsRows=settings,appAccess='Contractor',contactEmail='client@example.com',grantEmail='client@example.com',allowCad=false}={}) {
  const technical=Buffer.from(JSON.stringify({headers:['FITTINGTYPE','TYPE','Private notes'],rows:[['DL','Downlight','hidden']]})).toString('base64');
  const tables={
    projects,issued_drawings:issues.map(issue=>({...issue,size:4})),
    drawing_register:[{projectId:'p1',drawingId:'A-01',classified:true,direction:'Received',floor:'Ground',area:'Living',drawingType:'Layout',fileName:'Architect plan.pdf',driveFileId:'private-drawing',receivedSentDate:'2026-11-02'}],
    files:[{projectId:'p1',direction:'Sent',driveFileId:'private-archive',sourceDrawingId:'A-01'}],
    design_tasks:[{projectId:'p1',designTaskId:'t1',floor:'Ground',area:'Living',taskType:'Wiring drawings',status:'in progress',assigneeName:'Private assignee'}],
    project_meetings:[
      {id:'internal',projectId:'p1',active:true,participants:'staff@example.com',scheduledByUserId:'studio-01',title:'Internal meeting',mom:'Internal notes'},
      {id:'published',projectId:'p1',active:true,participants:'client@example.com',title:'Kickoff',mom:'Plan reviewed',actionItems:'Confirm scope',date:'2026-11-01'},
      {id:'private',projectId:'p1',active:true,participants:'staff@example.com',title:'Private meeting',mom:'Staff notes'},
    ],
    site_execution_items:[{projectId:'p1',cn:'C-1',floor:'Ground',installed:true,notes:'Private snag note'}],
    floor_zones:[{projectId:'p1',floor:'Ground',area:'Living',zoneCode:'A',active:true}],
    technical_documentation:[{projectId:'p1',version:'v1',chunkCount:1}],
    technical_documentation_chunks:[{projectId:'p1',version:'v1',chunkIndex:0,base64:technical}],
  };
  const contacts=[{contactId:'owner1',projectId:'p1',role,email:contactEmail,active:true},{contactId:'owner2',projectId:'p2',role,email:contactEmail,active:true}];
  for (const row of contacts) {
    const setting=settingsRows.find(entry=>entry.contactId===row.contactId&&entry.projectId===row.projectId);
    if (setting) row.clientPortalAccess={email:grantEmail,...setting};
  }
  const user={authorized:true,active:true,appAccess,email:contactEmail,userId:appAccess==='Contractor'?'portal:subject':'studio-01'};
  const transaction={
    async rows(sql,[id]=[]) {
      assert.doesNotMatch(sql,/site_execution_items/);
      if (sql.includes('LEFT JOIN LATERAL')) return contacts.filter(c=>c.email===id).map(cells=>({cells,
        setting:{enabled:true,allowCad,packages:cells.projectId==='p1'?['General']:['All']}}));
      if (sql.includes('FROM enlighten_operational.project_contacts')) return contacts.filter(c=>c.email===id||c.contactId===id)
        .map(cells=>({record_id:contacts.indexOf(cells)+1,cells}));
      const table=sql.match(/FROM enlighten_operational\.(\w+)/)?.[1];
      return (tables[table]||[]).filter(row=>Array.isArray(id)?id.includes(row.projectId):
        sql.includes("cells->>'issueId'=")?row.issueId===id:row.projectId===id).map(cells=>({cells}));
    },
    async query(sql,[patch,index]) {
      assert.match(sql,/UPDATE enlighten_operational\.project_contacts/);
      Object.assign(contacts[index-1],JSON.parse(patch));
    },
  };
  const database={rows:transaction.rows,transaction:fn=>fn(transaction)};
  const files={range:async id=>{assert.equal(id,'private-archive');return Buffer.from('%PDF');}};
  return {user,database,files};
}

test('the connected portal lists only granted client projects and projects safe Studio data',async()=>{
  const app=runtime();
  assert.deepEqual((await getClientPortalProjects({},app)).map(row=>row.id),['p1']);
  const result=await getClientPortalProject({projectId:'p1'},app);
  assert.equal(result.project.name,'Shared Studio project');
  assert.deepEqual(Array.from(result.project.releases,row=>row.file),['portal-pdf:pdf']);
  assert.equal(result.project.drawingRegister.files[0].sourceDrawingId,'A-01');
  assert.equal(result.project.dashboard.rows[0].work['Wiring Drawings'],'In-progress');
  assert.equal(result.project.dashboard.scope.facade,false);
  assert.equal(result.project.meetings[0].title,'Kickoff');
  const json=JSON.stringify(result);
  for(const hidden of ['Private field','private-archive','private-drawing','Private assignee','Staff notes','Private snag note','Lighting plan.dwg']) assert.ok(!json.includes(hidden),hidden);
  await assert.rejects(getClientPortalProject({projectId:'p2'},app),{statusCode:403});
  assert.equal((await getClientPortalPdfChunk({issueId:'pdf',offset:0},app)).data,'JVBERg==');
  for(const id of ['cad','other','future','package']) await assert.rejects(getClientPortalPdfChunk({issueId:id,offset:0},app),{statusCode:403});
});

test('workspace access uses the verified member and current client grant',async()=>{
  const studioOnly=runtime({appAccess:'User',settingsRows:[]});
  const clientOnly=runtime();
  const dual=runtime({appAccess:'Admin'});
  const drawingsOnly=runtime({role:'Architect'});
  assert.deepEqual(await getWorkspaceAccess({},studioOnly),{studio:true,client:false,drawings:false});
  assert.deepEqual(await getWorkspaceAccess({},clientOnly),{studio:false,client:true,drawings:true});
  assert.deepEqual(await getWorkspaceAccess({},dual),{studio:true,client:true,drawings:false});
  assert.deepEqual(await getWorkspaceAccess({},drawingsOnly),{studio:false,client:false,drawings:true});
  assert.deepEqual(await getWorkspaceAccess({},runtime({appAccess:'Admin',grantEmail:'previous@example.com'})),
    {studio:true,client:false,drawings:false});
  await assert.rejects(getWorkspaceAccess({}, {...dual,user:{...dual.user,active:false}}),{statusCode:403});
  assert.deepEqual((await getClientPortalProjects({},dual)).map(row=>row.id),['p1']);
  const {project}=await getClientPortalProject({projectId:'p1'},dual);
  assert.deepEqual(project.meetings.map(meeting=>meeting.id),['published']);
  await assert.rejects(getClientPortalProject({projectId:'p2'},dual),{statusCode:403});
  await assert.rejects(getClientPortalPdfChunk({issueId:'other',offset:0},dual),{statusCode:403});
});

test('workspace routing honors direct partner links and offers switching only for dual access',()=>{
  const landing={pathname:'/',hash:''};
  const clientLink={pathname:'/client',hash:''};
  const studio={studio:true},client={client:true,drawings:true},dual={studio:true,client:true};
  assert.equal(workspaceForLocation(landing,studio),'studio');
  assert.equal(workspaceForLocation(clientLink,studio),'studio');
  assert.equal(workspaceForLocation(landing,client),'client');
  assert.equal(workspaceForLocation({...landing,hash:'#drawings'},client),'drawings');
  assert.equal(workspaceForLocation(landing,dual),'studio');
  assert.equal(workspaceForLocation(clientLink,dual),'client');
  assert.equal(workspaceForLocation(landing,{drawings:true}),'drawings');
  assert.equal(workspaceForLocation(landing,null),'');
  for(const link of [{pathname:'/partner',hash:''},{pathname:'/partner/',hash:'#vendor-schedule=x'},{...landing,hash:'#vendor-schedule=x'}]){
    assert.equal(isPartnerLink(link),true);
    assert.equal(workspaceForLocation(link,null),'partner');
    assert.equal(workspaceForLocation(link,dual),'partner');
  }
  assert.deepEqual(workspaceSwitch(dual,'studio'),{name:'Client',href:'/client'});
  assert.deepEqual(workspaceSwitch(dual,'client'),{name:'Studio',href:'/'});
  for(const [access,workspace] of [[studio,'studio'],[client,'client'],[null,'partner'],[dual,'partner']]){
    assert.equal(workspaceSwitch(access,workspace),null);
  }
});

test('architects cannot use the client grant and stored execution grants never return site data',async()=>{
  assert.deepEqual(await getClientPortalProjects({},runtime({role:'Architect'})),[]);
  assert.deepEqual(await getClientPortalProjects({},runtime({settingsRows:[]})),[]);
  assert.deepEqual(await getClientPortalProjects({},runtime({contactEmail:'changed@example.com'})),[]);
  await assert.rejects(getClientPortalProjects({},runtime({appAccess:'Admin',settingsRows:[]})),{statusCode:403});
  const app=runtime({settingsRows:[{...settings[0],siteExecution:true,technical:true}]});
  const result=await getClientPortalProject({projectId:'p1'},app);
  assert.equal(result.access.siteExecution,undefined);
  assert.equal(result.project.execution,undefined);
  assert.equal(result.project.products[0].name,'Downlight');
  assert.ok(!JSON.stringify(result).includes('hidden'));
});

test('only a project admin may grant client access and revocation closes all client views',async()=>{
  const fixture=runtime();
  const settings={projectId:'p1',contactId:'owner1',clientPortal:false,clientTechnical:true,clientSiteExecution:true};
  await assert.rejects(saveClientPortalContactAccess(settings,fixture),{statusCode:403});
  const admin={...fixture,user:{authorized:true,active:true,appAccess:'User',projectRoles:{p1:'Admin'}}};
  await saveClientPortalContactAccess(settings,admin);
  assert.deepEqual(await getClientPortalProjects({},fixture),[]);
  assert.deepEqual(await getClientPortalContactAccess({email:'client@example.com'},admin),[
    {...settings,clientTechnical:false,clientSiteExecution:false}
  ]);
});

test('the new directory preserves an existing site grant when it omits that setting',async()=>{
  const grant={...settings[0],siteExecution:true,technical:true};
  const fixture=runtime({settingsRows:[grant]});
  const admin={...fixture,user:{authorized:true,active:true,appAccess:'User',projectRoles:{p1:'Admin'}}};
  const request={projectId:'p1',contactId:'owner1',clientPortal:true,clientTechnical:false};
  await saveClientPortalContactAccess(request,admin);
  assert.deepEqual(await getClientPortalContactAccess({email:'client@example.com'},admin),[
    {...request,clientSiteExecution:true}
  ]);
  await assert.rejects(saveClientPortalContactAccess({...request,clientSiteExecution:null},admin),{statusCode:400});
  const changed=runtime({settingsRows:[grant],grantEmail:'previous@example.com'});
  const changedAdmin={...admin,database:changed.database};
  await saveClientPortalContactAccess(request,changedAdmin);
  assert.deepEqual(await getClientPortalContactAccess({email:'client@example.com'},changedAdmin),[
    {...request,clientSiteExecution:false}
  ]);
});

test('legacy portal access imports only against its matching directory contact',()=>{
  const book=XLSX.utils.book_new();
  for (const title of ['Projects','MomTasks','ProductAssessments','ProductAssessmentChunks','MomDiscussionFlags',
    'LinearApplicationLayout','LinearApplicationCaptions','LinearProductLinks','Chart of Accounts']) {
    XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['Header']]),title);
  }
  XLSX.utils.book_append_sheet(book,XLSX.utils.json_to_sheet([
    {projectId:'p1',contactId:'owner1',role:'Owner',email:'client@example.com'}
  ]),'Project_Contacts');
  const grant={projectId:'p1',contactId:'owner1',enabled:true,technical:true,siteExecution:false};
  XLSX.utils.book_append_sheet(book,XLSX.utils.json_to_sheet([grant]),'ClientPortalAccess');
  const row=planWorkbookCells(book).find(table=>table.table==='project_contacts').entries.get('["owner1"]');
  assert.deepEqual(row.cells.clientPortalAccess,{enabled:true,technical:true,siteExecution:false,email:'client@example.com',updatedAt:''});
  book.Sheets.ClientPortalAccess=XLSX.utils.json_to_sheet([{...grant,projectId:'p2'}]);
  assert.throws(()=>planWorkbookCells(book),/does not match its project contact/);
});

test('client workflow permissions are restricted to an explicit technical grant and allowlisted actions',async()=>{
 const {clientTechnicalWorkflow}=await import('../server/client-portal.js');
 const technical=runtime({settingsRows:[{...settings[0],technical:true}]});
 const basic=runtime();
 const action={projectId:'p1',operation:'listVendorSchedules',payload:{}};
 assert.deepEqual(await clientTechnicalWorkflow(action,technical),{invitations:[],products:[]});
 await assert.rejects(clientTechnicalWorkflow(action,basic),{statusCode:403});
 await assert.rejects(clientTechnicalWorkflow({...action,projectId:'p2'},technical),{statusCode:403});
 await assert.rejects(clientTechnicalWorkflow({...action,operation:'saveTechnicalFitting'},technical),{statusCode:403});
 await assert.rejects(clientTechnicalWorkflow({...action,operation:'createVendorSchedule'},technical),{statusCode:503});
 await assert.rejects(clientTechnicalWorkflow({...action,operation:'getTechnicalProjectImage',payload:{fileId:'unknown'}},technical),{statusCode:403});
});

test('imported meeting minutes place visit facts above the discussion without changing dates',async()=>{
 const {clientMeetingMinutes}=await import('../src/client/meeting-minutes.mjs');
 const value=clientMeetingMinutes({date:'2026-10-25',minutes:[
   'Visit summary','Visit date: 2026-10-26','Site visit time: 3:00 PM – 5:00 PM','Floor: GF + 1F',
   'Discussion','- Routing reviewed','Decisions','- Route agreed',
 ],decisions:['Route agreed']},{name:'Royal Enfield'});
 assert.deepEqual(Object.fromEntries(value.visit),{'Visit date':'2026-10-26',Site:'Royal Enfield',Time:'3:00 PM – 5:00 PM',Floor:'GF + 1F'});
 assert.deepEqual(value.sections,[['Discussion',['Routing reviewed']],['Decisions',['Route agreed']]]);
});

test('a client CAD grant exposes the published CAD format without exposing the Drive source',async()=>{
 const app=runtime({allowCad:true});
 const result=await getClientPortalProject({projectId:'p1'},app);
 const drawing=result.project.releases.find(row=>row.format==='CAD');
 assert.equal(drawing.file,'portal-pdf:cad');
 assert.equal(drawing.driveFileId,undefined);
});
