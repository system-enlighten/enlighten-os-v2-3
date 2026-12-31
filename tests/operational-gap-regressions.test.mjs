import assert from 'node:assert/strict';
import {readdir,readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {convertContraTransfer,reviewContraTransfers,saveAccounts} from '../server/accounts-journal.js';
import {attendanceDay} from '../server/attendance-history.js';
import {assistantWork} from '../server/assistant-work.js';
import {saveWihPlan} from '../server/wih-calendar.js';
import {resumeTask,startTask} from '../server/wih-timers.js';
import {completeDashboardWork,completeTask} from '../server/task-completion.js';
import {markNoCeiling} from '../server/drawing-classification.js';
import {createTaskRevisions} from '../server/task-revisions.js';
import {beginWorkDrawingUpload,finishWorkDrawingUpload} from '../server/drawing-uploads.js';
import {editDashboardDrawingCoverage} from '../server/drawing-coverage.js';
import {saveTechnicalDocumentation} from '../server/technical-documentation.js';
import {saveProductAssessment} from '../server/product-assessments.js';
import {getDesignDashboard,getWIH} from '../server/design-workspace.js';
import {getSalesSitePhoto,saveSalesRecord,uploadSalesSitePhoto} from '../server/marketing.js';
import {restrictedWriteGate} from '../server/restricted-writes.js';
import {dashboardOutputIndex,dashboardZoneKey,falseCeilingOutputByZone} from '../src/dashboard-output-coverage.mjs';

import {departmentTeam} from '../server/studio-settings.js';
import {saveTeamMember} from '../server/team-settings.js';

const employee={authorized:true,active:true,appAccess:'User',userId:'employee-test',name:'Test Employee',
  email:'employee@example.test',projectRoles:{'project-test':'User'}};

test('False ceiling output coverage is scoped to the recorded areas and ignores unrelated files',()=>{
  const kitchen={floor:'GF',area:'Kitchen'};
  const utility={floor:'GF',area:'Utility Area'};
  const upstairs={floor:'2F',area:'Kitchen'};
  const file=(id,direction,drawingType,zones)=>({fileId:id,direction,drawingType,linkedEntityId:id,
    zoneCoverageJson:JSON.stringify(zones)});
  const files=[
    file('ceiling','Output','False Ceiling Drawings',[kitchen,utility]),
    file('received','Received','FC',[upstairs]),
    {...file('removed','Output','FC',[upstairs]),trashed:true},
    file('layout','Output','Lighting Layout / Wiring',[upstairs]),
    file('unassigned','Output','False Ceiling Drawings',[]),
  ];
  const output=falseCeilingOutputByZone(files,[]);
  assert.deepEqual([...output.keys()],[kitchen,utility].map(dashboardZoneKey));
  assert.equal(output.get(dashboardZoneKey(kitchen)).fileId,'ceiling');
});

test('Dashboard no-ceiling, reviewed Contra, and Sales site photos persist with scoped access',{
  skip:!process.env.ENLIGHTEN_TEST_PGLITE_MODULE&&'Embedded PostgreSQL module is required'
},async()=>{
  const {PGlite}=await import(process.env.ENLIGHTEN_TEST_PGLITE_MODULE);
  const pg=new PGlite();
  const migrations=new URL('../supabase/migrations/',import.meta.url);
  const rows=async (sql,args)=> (await pg.query(sql,args)).rows;
  const database={rows,transaction:(fn,{readOnly=false}={})=>pg.transaction(async tx=>{
    if (readOnly) await tx.exec('SET TRANSACTION READ ONLY');
    return fn({query:tx.query.bind(tx),rows:async(sql,args)=>(await tx.query(sql,args)).rows});
  })};
  const put=(table,cells)=>pg.query(`INSERT INTO enlighten_operational.${table}(cells) VALUES ($1::jsonb)`,[JSON.stringify(cells)]);
  try {
    await pg.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;');
    for (const file of (await readdir(migrations)).filter(name=>name.endsWith('.sql')).sort()) {
      await pg.exec(await readFile(new URL(file,migrations),'utf8'));
    }

    const projectId='project-test',coverage=[{floor:'Ground',area:'Lobby'}];
    await put('projects',{projectId,projectName:'Fixture'});
    await put('floor_zones',{projectId,floorZoneId:'FZ-000001',zoneCode:'Z1',...coverage[0],active:true});
    await put('design_dashboard',{projectId,dashboardRowId:'DSH-000001',...coverage[0],layoutReceived:true});
    const mark={projectId,coverage};
    await assert.rejects(markNoCeiling(mark,{user:{...employee,projectRoles:{}},database}),{statusCode:403});
    await assert.rejects(markNoCeiling({...mark,coverage:[...coverage,{floor:'Other',area:'Lobby'}]},{user:employee,database}),{statusCode:409,message:/saved zone by its code/});
    assert.deepEqual(await markNoCeiling(mark,{user:employee,database}),{count:1});
    assert.deepEqual(await markNoCeiling(mark,{user:employee,database}),{count:1});
    const [dashboard]=await rows('SELECT cells FROM enlighten_operational.design_dashboard');
    assert.equal(dashboard.cells.layoutReceived,true);
    assert.equal(dashboard.cells.noCeiling,true);
    assert.equal(dashboard.cells.fcReceived,true);
    assert.equal((await rows('SELECT cells FROM enlighten_operational.activity_log')).length,1);
    const dashboardContext={user:{...employee,projectRoles:{[projectId]:'Admin'}},database};
    const snapshot=await getDesignDashboard({projectId},{...dashboardContext,readOnly:true});
    assert.equal(snapshot.tasks.filter(task=>task.taskType==='Lighting Layout / Wiring').length,1);
    const ceilingProject='ceiling-unlink-fixture';
    const ceilingUser={...employee,projectRoles:{[ceilingProject]:'Admin'}};
    const kitchen={floor:'GF',area:'Kitchen'},utility={floor:'GF',area:'Utility Area'};
    await put('projects',{projectId:ceilingProject,projectName:'Ceiling fixture'});
    for (const [index,zone] of [kitchen,utility].entries()) {
      await put('floor_zones',{projectId:ceilingProject,floorZoneId:'CEIL-Z'+index,zoneCode:index?'G':'F',...zone,active:true});
      await put('drawing_register',{projectId:ceilingProject,drawingId:'CEIL-R'+index,driveFileId:'shared-ceiling-drawing',
        direction:'Received',drawingType:'FC',classified:true,...zone});
      await put('files',{projectId:ceilingProject,fileId:'CEIL-F'+index,linkedEntityId:'CEIL-R'+index,driveFileId:'shared-ceiling-drawing',
        direction:'Received',drawingType:'FC',...zone});
    }
    const markKitchen={projectId:ceilingProject,coverage:[kitchen],unlinkReceived:true};
    await assert.rejects(markNoCeiling(markKitchen,{user:{...employee,projectRoles:{[ceilingProject]:'User'}},database}),{statusCode:403});
    await assert.rejects(markNoCeiling({...markKitchen,unlinkReceived:false},{user:ceilingUser,database}),{statusCode:409});
    await markNoCeiling(markKitchen,{user:ceilingUser,database});
    await markNoCeiling(markKitchen,{user:ceilingUser,database});
    const receiptsAfter=await rows("SELECT cells FROM enlighten_operational.drawing_register WHERE cells->>'projectId'=$1 ORDER BY cells->>'drawingId'",[ceilingProject]);
    assert.equal(receiptsAfter[0].cells.coverageRemoved,true);
    assert.equal(receiptsAfter[1].cells.trashed,undefined);
    const savedFiles=await rows("SELECT cells FROM enlighten_operational.files WHERE cells->>'projectId'=$1 ORDER BY cells->>'fileId'",[ceilingProject]);
    assert.equal(savedFiles[0].cells.coverageRemoved,true);
    assert.equal(savedFiles[1].cells.trashed,undefined);
    assert.equal(savedFiles[1].cells.driveFileId,'shared-ceiling-drawing');
    const kitchenSnapshot=await getDesignDashboard({projectId:ceilingProject},{user:ceilingUser,database,readOnly:true});
    assert.equal(kitchenSnapshot.rows.find(row=>row.area==='Kitchen').noCeiling,true);
    assert.deepEqual(kitchenSnapshot.receivedDrawings.map(row=>row.area),['Utility Area']);
    await put('files',{projectId:ceilingProject,fileId:'CEILING-OUT',drawingType:'False Ceiling Drawings',direction:'Output',
      linkedEntityId:'FC-TASK',zoneCoverageJson:JSON.stringify([utility])});
    await assert.rejects(markNoCeiling({...markKitchen,coverage:[utility]},{user:ceilingUser,database}),{statusCode:409});

    const docsProject='doc-fixture';
    const docsZones=[
      {floor:'GF',area:'Formal Lounge',zoneCode:'A'},{floor:'1F',area:'Family Lounge',zoneCode:'B'},
      {floor:'1F',area:'Kitchen',zoneCode:'C'},{floor:'1F',area:'Passage',zoneCode:'D'}
    ];
    await put('projects',{projectId:docsProject,projectName:'Documentation fixture'});
    for(const [index,zone] of docsZones.entries())await put('floor_zones',{
      projectId:docsProject,floorZoneId:`DOC-ZONE-${index}`,...zone,active:true
    });
    // Existing task completion alone is insufficient evidence that the final sheets exist.
    await put('design_tasks',{projectId:docsProject,designTaskId:'LEGACY-DOC',taskType:'Documentation',status:'Completed',...docsZones[2]});
    const docsContext={user:{...employee,projectRoles:{[docsProject]:'Admin'}},database};
    const getDocs=async()=> (await getDesignDashboard({projectId:docsProject},{...docsContext,readOnly:true})).documentationStatus;
    assert.deepEqual(await getDocs(),{});

    const savedOutput=await saveTechnicalDocumentation({projectId:docsProject,expectedVersion:'',rules:{},
      headers:['CN','FLOOR','HOUSINGNUMBER','TYPE'],
      rows:[['A01','GF','FIX-ONE','Downlight'],['B01','1F','FIX-TWO','Downlight'],['B02','1F','','Downlight']]},docsContext);
    const a=dashboardZoneKey(docsZones[0]),b=dashboardZoneKey(docsZones[1]),c=dashboardZoneKey(docsZones[2]),d=dashboardZoneKey(docsZones[3]);
    assert.equal((await getDocs())[a].status,'In-progress');
    assert.equal((await getDocs())[b].status,'In-progress');
    assert.equal((await getDocs())[c],undefined);
    await put('technical_workbooks',{projectId:docsProject,dataJson:JSON.stringify({workbookId:'fixture-native'}),
      nativeOutput:{workbookId:'fixture-native',circuits:['D01'],updatedAt:'2026-12-04T17:00:00.000Z'}});
    assert.equal((await getDocs())[d].status,'In-progress');

    const product=(id,fitting,article)=>({id,fittingType:fitting,products:[{
      id:`product-${id}`,brand:'Fixture Lighting',model:article,specs:{article,specSheet:{energy:'6 W'}}
    }]});
    const fitting=product('doc-one','FIX-ONE','SKU-1');
    await put('technical_fittings',{fittingId:fitting.id,dataJson:JSON.stringify(fitting)});
    const choice=article=>({selectedId:'approved',options:[{
      id:'approved',brand:'Fixture Lighting',article,price:'',quantity:'',remarks:'',ratings:[0,0,0,0]
    }]});
    const groups={'FIX-ONE|pcs':choice('SKU-1'),'FIX-TWO|pcs':choice('SKU-2')};
    const assessed=await saveProductAssessment({projectId:docsProject,expectedVersion:'',groups},docsContext);
    assert.equal((await getDocs())[a].status,'Completed');
    assert.equal((await getDocs())[b].status,'In-progress');
    const missingFitting=product('doc-two','FIX-TWO','SKU-2');
    await put('technical_fittings',{fittingId:missingFitting.id,dataJson:JSON.stringify(missingFitting)});
    assert.equal((await getDocs())[b].status,'In-progress');
    await saveTechnicalDocumentation({projectId:docsProject,expectedVersion:savedOutput.version,rules:{},
      headers:savedOutput.headers,rows:savedOutput.rows.slice(0,2)},docsContext);
    assert.equal((await getDocs())[b].status,'Completed');
    await saveProductAssessment({projectId:docsProject,expectedVersion:assessed.version,
      groups:{...groups,'FIX-ONE|pcs':{options:groups['FIX-ONE|pcs'].options,selectedId:''}}},docsContext);
    assert.equal((await getDocs())[a].status,'In-progress');
    assert.equal((await getDocs())[b].status,'Completed');

    const upstairs={floor:'First',area:'Hall'};
    await put('floor_zones',{projectId,floorZoneId:'FZ-000002',zoneCode:'Z2',...upstairs,active:true});
    await put('drawing_register',{projectId,drawingId:'DRW-000001',direction:'Received',classified:true,drawingType:'LAYOUT',
      driveFileId:'fixture-dwg',revisionNo:'R0',...coverage[0]});
    await put('design_tasks',{projectId,designTaskId:'DSG-TEST-OLD',taskType:'Layout checking',dependencyDrawingType:'LAYOUT',
      status:'Paused',...coverage[0]});
    await put('wih',{projectId,designTaskId:'DSG-TEST-OLD',wihId:'WIH-TEST-OLD',status:'Paused',totalMinutes:25});
    const correction={projectId,direction:'Received',recordId:'DRW-000001',coverage:[upstairs]};
    await assert.rejects(editDashboardDrawingCoverage(correction,{user:employee,database}),{statusCode:403});
    await assert.rejects(editDashboardDrawingCoverage(correction,dashboardContext),{statusCode:409});
    assert.deepEqual(await editDashboardDrawingCoverage({...correction,confirmWorked:true},dashboardContext),{saved:true});
    const receipts=(await rows("SELECT cells FROM enlighten_operational.drawing_register WHERE cells->>'projectId'=$1",[projectId])).map(row=>row.cells);
    assert.equal(receipts.find(row=>row.drawingId==='DRW-000001').coverageRemoved,true);
    assert.equal(receipts.find(row=>!row.trashed).area,'Hall');
    const [preservedTimer]=await rows("SELECT cells FROM enlighten_operational.wih WHERE cells->>'wihId'='WIH-TEST-OLD'");
    assert.equal(preservedTimer.cells.totalMinutes,25);
    await put('files',{projectId,fileId:'FIL-000007',direction:'Output',drawingType:'Fixture drawing',
      zoneCoverageJson:JSON.stringify([...coverage,upstairs]),driveFileId:'private-output'});
    await put('design_tasks',{projectId,designTaskId:'DSG-TEST-COMPLETE',taskType:'Fixture drawing',status:'Completed',completedFileId:'FIL-000007',...coverage[0]});
    await put('wih',{projectId,designTaskId:'DSG-TEST-COMPLETE',wihId:'WIH-TEST-COMPLETE',status:'Completed',totalMinutes:45});
    const output={projectId,direction:'Output',recordId:'FIL-000007',coverage:[upstairs]};
    await assert.rejects(editDashboardDrawingCoverage(output,dashboardContext),{statusCode:409});
    await editDashboardDrawingCoverage({...output,confirmWorked:true},dashboardContext);
    const afterCorrection=await getDesignDashboard({projectId},{...dashboardContext,readOnly:true});
    assert.deepEqual(JSON.parse(afterCorrection.outputFiles[0].zoneCoverageJson),[upstairs]);
    assert.equal(afterCorrection.outputFiles[0].driveFileId,'private-output');
    assert(!afterCorrection.tasks.some(task=>task.designTaskId==='DSG-TEST-OLD'));
    const [reopened]=await rows("SELECT cells FROM enlighten_operational.wih WHERE cells->>'wihId'='WIH-TEST-COMPLETE'");
    assert.equal(reopened.cells.status,'Not Started');
    assert.equal(reopened.cells.totalMinutes,45);

    const revisionProject='revision-fixture';
    const floorZoneId='revision-zone-1', revisionZone={floor:'GF',area:'Pitstop & Detailing Studio'}, waitingZone={floor:'GF',area:'Service Advisor'};
    await put('projects',{projectId:revisionProject,projectName:'Revision fixture',driveFolderId:'project-folder'});
    for (const [id,zone] of [[floorZoneId,revisionZone],['revision-zone-2',waitingZone]]) {
      await put('floor_zones',{projectId:revisionProject,floorZoneId:id,...zone,active:true});
    }
    await put('drawing_register',{projectId:revisionProject,drawingId:'DRW-REVISION-RECEIPT',direction:'Received',classified:true,
      drawingType:'Reflected Ceiling Plan',driveFileId:'received-fc',...revisionZone});
    await put('design_dashboard',{projectId:revisionProject,dashboardRowId:'DASH-REVISION-WAITING',fcReceived:true,...waitingZone});
    const revisionUser={...employee,projectRoles:{[revisionProject]:'User'}};
    const revisionContext={user:revisionUser,database};
    for (const zone of [revisionZone,waitingZone]) {
      await assert.rejects(markNoCeiling({projectId:revisionProject,coverage:[zone]},revisionContext),/FC drawing is already recorded/);
    }

    const originalTask='DSG-REVISION-ORIGINAL';
    await put('design_tasks',{projectId:revisionProject,designTaskId:originalTask,taskType:'False Ceiling Drawings',dependencyDrawingType:'FC',
      assigneeUserId:'former-owner',status:'In Progress',workflowCoverage:JSON.stringify([revisionZone,waitingZone])});
    await put('wih',{projectId:revisionProject,designTaskId:originalTask,wihId:'WIH-REVISION-ORIGINAL',assigneeUserId:'former-owner',
      status:'In Progress',totalMinutes:45});
    await put('files',{projectId:revisionProject,fileId:'partial-output',fileName:'previous.dwg',direction:'Output',
      linkedEntityId:originalTask,zoneCoverageJson:JSON.stringify([revisionZone]),driveFileId:'previous-drive-file'});
    const revisionInput={projectId:revisionProject,taskIds:[originalTask],zoneIds:[floorZoneId],assignToSelf:true,
      requestId:'11111111-1111-4111-8111-111111111111',remarks:'Revise architectural details'};
    await assert.rejects(createTaskRevisions(revisionInput,{...revisionContext,user:{...revisionUser,appAccess:'Viewer'}}),{statusCode:403});
    await assert.rejects(createTaskRevisions({...revisionInput,zoneIds:['revision-zone-2']},revisionContext),/recorded output drawing/);

    const uploadContext={...revisionContext,env:{PROJECTS_DRIVE_ROOT_FOLDER_ID:'fixture-root'},files:{
      metadata:async id=>id==='project-folder'?{id}:{id,name:'revised.dwg',size:'100',parents:['output-folder']},
      within:async()=>true,findFolders:async()=>[{id:'output-folder'}],
      startResumable:async()=>({started:true})
    }};
    const uploadInput={projectId:revisionProject,designTaskId:originalTask,uploadId:'revision-upload',fileName:'revised.dwg',
      mimeType:'application/octet-stream',fileSize:100};
    await assert.rejects(beginWorkDrawingUpload(uploadInput,uploadContext),{statusCode:403});
    const [newRevision]=await createTaskRevisions(revisionInput,revisionContext);
    assert.equal(newRevision.assigneeUserId,employee.userId);
    assert.equal(newRevision.revisionOf,originalTask);
    assert.equal(newRevision.area,revisionZone.area);
    assert.equal((await createTaskRevisions(revisionInput,revisionContext))[0].designTaskId,newRevision.designTaskId);
    assert((await getDesignDashboard({projectId:revisionProject},{...revisionContext,readOnly:true})).tasks.some(
      task=>task.designTaskId===newRevision.designTaskId));
    const revisedUpload={...uploadInput,designTaskId:newRevision.designTaskId};
    assert.deepEqual(await beginWorkDrawingUpload(revisedUpload,uploadContext),{started:true});
    const revisedFile=await finishWorkDrawingUpload({...revisedUpload,driveFileId:'new-drive-file'},uploadContext);
    const completedRevision=await completeTask({designTaskId:newRevision.designTaskId,
      completionDrawings:[{fileId:revisedFile.fileId,coverage:[revisionZone]}]},revisionContext);
    assert.equal(completedRevision.task.status,'Completed');
    assert.equal(completedRevision.task.completedFileId,revisedFile.fileId);
    assert.equal(completedRevision.wih.totalMinutes,0);
    const [originalTimer]=await rows("SELECT cells FROM enlighten_operational.wih WHERE cells->>'designTaskId'=$1",[originalTask]);
    assert.equal(originalTimer.cells.status,'In Progress');
    assert.equal(originalTimer.cells.totalMinutes,45);
    const [previousDrawing]=await rows("SELECT cells FROM enlighten_operational.files WHERE cells->>'fileId'='partial-output'");
    assert.equal(previousDrawing.cells.driveFileId,'previous-drive-file');

    const accounts={...employee,departmentKey:'accounts'};
    const adminAccounts={...accounts,userId:'accounts-admin',appAccess:'Admin',email:'manager@example.test'};
    const systemAccounts={...adminAccounts,email:'system.enlighten@gmail.com'};
    const teamMember={name:'Test Accountant',email:'new-accountant@example.test',department:'Accounts',appAccess:'User',active:true};
    await assert.rejects(saveTeamMember(teamMember,{user:adminAccounts,database}),{statusCode:403});
    const {member}=await saveTeamMember(teamMember,{user:systemAccounts,database});
    const newTask={command:'create',projectId:'__internal_ops__',title:'Review supplier balances',assigneeUserId:member.userId,
      requestId:'11111111-1111-4111-8111-111111111112'};
    await assert.rejects(assistantWork(newTask,{user:accounts,database}),{statusCode:403});
    await assert.rejects(assistantWork({...newTask,projectId},{user:adminAccounts,database}),{statusCode:400});
    const assigned=await assistantWork(newTask,{user:adminAccounts,database});
    assert.equal((await assistantWork(newTask,{user:adminAccounts,database})).id,assigned.id);
    const assignee={...accounts,userId:member.userId,email:member.email,name:member.name};
    assert((await assistantWork({command:'list'},{user:assignee,database})).tasks.some(task=>task.id===assigned.id));
    assert(!(await assistantWork({command:'list'},{user:accounts,database})).tasks.some(task=>task.id===assigned.id));
    const available=await departmentTeam({department:'accounts'},{user:adminAccounts,database});
    assert.equal(available.canAssign,true);
    assert.equal(available.canAddMember,false);
    assert(available.tasks.some(task=>task.id===assigned.id&&task.assigneeId===member.userId));
    assert((await departmentTeam({department:'accounts'},{user:systemAccounts,database})).canAddMember);

    const common={kind:'transaction',date:'2026-11-25',amount:50000,entryType:'Payment'};
    for (const record of [{...common,id:'bank-transfer',bank:'IDFC',direction:'Outflow',description:'Cash withdrawal'},
      {...common,id:'cash-transfer',bank:'Cash',direction:'Inflow',description:'Transfer from bank'}]) {
      await put('accounts_journal',{'Record ID':record.id,'Record type':record.kind,'Record JSON':JSON.stringify(record)});
    }
    await assert.rejects(reviewContraTransfers({}, {user:employee,database}),{statusCode:403});
    const [{bank,cash}]=await reviewContraTransfers({}, {user:accounts,database});
    const transfer={bankId:bank.id,cashId:cash.id,bankFingerprint:bank.fingerprint,cashFingerprint:cash.fingerprint};
    await assert.rejects(convertContraTransfer({...transfer,cashFingerprint:'stale'},{user:accounts,database}),{statusCode:409});
    await assert.rejects(convertContraTransfer(transfer,{user:{...accounts,appAccess:'Viewer'},database}),{statusCode:403});
    assert.deepEqual(await convertContraTransfer(transfer,{user:accounts,database}),{id:bank.id});
    assert.deepEqual(await reviewContraTransfers({}, {user:accounts,database}),[]);
    const ledger=(await rows('SELECT cells FROM enlighten_operational.accounts_journal')).map(row=>JSON.parse(row.cells['Record JSON']));
    assert.deepEqual(ledger.find(entry=>entry.id===bank.id).postings,[{head:'Cash',debit:50000,credit:0},{head:'IDFC',debit:0,credit:50000}]);
    assert.equal(ledger.find(entry=>entry.id===cash.id).originalRecord.amount,50000);
    assert.equal((await rows('SELECT action FROM enlighten_operational.accounts_journal_history')).length,2);

    const statement=async (id,date,direction,amount)=>{
      const record={id,kind:'statement',bank:'IDFC',reference:'Fixture '+id,date,direction,amount,postings:[]};
      await put('accounts_journal',{'Record ID':id,'Record type':record.kind,'Record JSON':JSON.stringify(record)});
      return {...record,id:id+'-REC',kind:'reconciliation',statementId:id,mode:'contra',contraAccount:'Cash',amount:(amount/100).toFixed(2)};
    };
    const existing=await statement('fixture-match-statement','2026-11-25','Outflow',50000);
    const accountContext={user:accounts,database};
    await assert.rejects(saveAccounts(existing,accountContext),/matching transfer exists/);
    const linked=await saveAccounts({...existing,contraMatchId:bank.id},accountContext);
    assert.deepEqual(linked.matchIds,[bank.id]);
    assert.deepEqual(linked.postings,[]);
    const withdrawal=await statement('fixture-withdrawal','2026-11-26','Outflow',100000);
    const fresh=await saveAccounts(withdrawal,accountContext);
    assert.ok(Number.isFinite(Date.parse(fresh.createdAt)));
    assert.deepEqual(fresh.postings,[{head:'Cash',debit:100000,credit:0},{head:'IDFC',debit:0,credit:100000}]);
    assert.deepEqual(await saveAccounts(withdrawal,accountContext),fresh);
    await assert.rejects(saveAccounts({...withdrawal,id:'fixture-duplicate-entry'},accountContext),/already reconciled/);
    const deposit=await statement('fixture-deposit','2026-11-26','Inflow',100000);
    assert.deepEqual((await saveAccounts(deposit,accountContext)).postings,
      [{head:'IDFC',debit:100000,credit:0},{head:'Cash',debit:0,credit:100000}]);

    const day='2026-11-28',checkIn=day+'T04:29:00.000Z',start=day+'T09:59:00+05:30';
    await put('studio_attendance',{key:employee.userId+'|'+day,userId:employee.userId,day,checkIn,checkOut:'',
      entriesJson:JSON.stringify([{start:'10:00',end:'11:00',note:'Fixture work'}])});
    const attendanceContext={user:employee,database,now:Date.parse('2026-12-04T12:00:00+05:30')};
    const checkout={action:'confirmCheckout',day,end:'18:00'};
    const memberAdmin={...employee,appAccess:'Admin'};
    const latestAttendance=await attendanceDay({action:'read',day:''},attendanceContext);
    assert.equal(latestAttendance.day,day);
    assert.equal(latestAttendance.checkIn,checkIn);
    assert.equal(latestAttendance.pending,true);
    assert.equal((await attendanceDay({action:'read',day:'2026-12-04'},attendanceContext)).checkIn,'');
    const firstAttendance=await attendanceDay({action:'read',day:''},
      {...attendanceContext,user:{...employee,userId:'fixture-new-employee'}});
    assert.equal(firstAttendance.day,'2026-12-04');
    assert.equal(firstAttendance.checkIn,'');
    assert.equal((await attendanceDay({action:'read',day},attendanceContext)).canConfirmCheckout,true);
    assert.equal((await attendanceDay({action:'read',day},attendanceContext)).canCorrectTimes,false);
    await assert.rejects(attendanceDay({...checkout,end:'10:30'},attendanceContext),{statusCode:400});
    await assert.rejects(attendanceDay({...checkout,userId:'other-user'},{...attendanceContext,user:memberAdmin}),{statusCode:403});
    await assert.rejects(attendanceDay(checkout,{...attendanceContext,user:{...employee,appAccess:'Viewer'}}),{statusCode:403});
    const confirmed=await attendanceDay(checkout,attendanceContext);
    assert.equal(confirmed.checkOut,day+'T12:30:00.000Z');
    assert.equal(confirmed.pending,false);
    assert.equal(confirmed.history.at(-1).checkout,confirmed.checkOut);
    await assert.rejects(attendanceDay(checkout,attendanceContext),{statusCode:400});
    await assert.rejects(attendanceDay({...checkout,action:'correctTimes',start},attendanceContext),{statusCode:403});

    const timerId='DSG-TEST-SESSION';
    await put('design_tasks',{projectId,designTaskId:timerId,taskType:'Fixture timer',status:'Not Started',assigneeUserId:employee.userId});
    await put('wih',{projectId,designTaskId:timerId,wihId:'WIH-TEST-SESSION',status:'Not Started',assigneeUserId:employee.userId});
    const timer=await assistantWork({command:'start',id:timerId},{user:employee,database});
    const [savedTimer]=await rows("SELECT cells FROM enlighten_operational.wih WHERE cells->>'designTaskId'=$1",[timerId]);
    assert.ok(Number.isFinite(Date.parse(timer.task.startAt)));
    assert.equal(timer.task.startAt,savedTimer.cells.startAt);
    assert.equal((await assistantWork({command:'start',id:timerId},{user:employee,database})).task.startAt,timer.task.startAt);

    const worker={...employee,userId:'area-worker-test'};
    const groupedId='DSG-TEST-GROUPED';
    const coverageZones=['Dining Room','Kitchen','Lounge','Entry','Study','Bedroom','Guest Room',
      'Hall','Library','Balcony','Terrace'].map(area=>({floor:'Second',area}));
    await put('design_tasks',{projectId,designTaskId:groupedId,taskType:'Control Finalisation',dependencyDrawingType:'MANUAL',
      workflowCoverage:JSON.stringify(coverageZones),status:'In Progress',assigneeUserId:worker.userId,completionUploadRequired:false});
    await put('wih',{projectId,designTaskId:groupedId,wihId:'WIH-TEST-GROUPED',status:'Paused',assigneeUserId:worker.userId,
      totalMinutes:22,completionUploadRequired:false});
    for (const [index,zone] of coverageZones.entries()) {
      await put('design_dashboard',{...zone,projectId,dashboardRowId:'DSH-AREA-'+index,controlTaskId:groupedId,controlStatus:'Paused'});
    }
    const steps=[
      {designTaskId:'DSG-SELECTED-STEP',parentDesignTaskId:groupedId,...coverageZones[0],status:'Completed'},
      {designTaskId:'DSG-PENDING-STEP',parentDesignTaskId:groupedId,...coverageZones[4],status:'Ready'},
      {designTaskId:'DSG-SHARED-STEP',parentDesignTaskId:groupedId,taskCategory:'Meeting',status:'Ready'},
      {designTaskId:'DSG-WAITING-STEP',predecessorTaskId:groupedId,status:'Blocked'}
    ];
    for (const step of steps) await put('design_tasks',{projectId,...step,taskType:'Fixture workflow step'});
    const workContext={user:worker,database};
    await assert.rejects(resumeTask({designTaskId:groupedId,coverage:[{floor:'Second',area:'Unknown'}]},workContext),{statusCode:409});
    await assert.rejects(startTask({designTaskId:groupedId,coverage:[coverageZones[0]]},{user:employee,database}),{statusCode:403});
    const selectedZones=coverageZones.slice(0,4),remainingZones=coverageZones.slice(4);
    const selection=await resumeTask({designTaskId:groupedId,coverage:selectedZones},workContext);
    assert.notEqual(selection.task.designTaskId,groupedId);
    assert.equal(selection.wih.status,'In Progress');
    assert.deepEqual(JSON.parse(selection.task.workflowCoverage).map(zone=>zone.area),selectedZones.map(zone=>zone.area));
    assert.equal(selection.wih.totalMinutes,0);
    await assert.rejects(resumeTask({designTaskId:groupedId,coverage:selectedZones},workContext),{statusCode:409});
    const [selectedStep,pendingStep,sharedStep,waitingStep]=await Promise.all(steps.map(async step=>{
      const [row]=await rows("SELECT cells FROM enlighten_operational.design_tasks WHERE cells->>'designTaskId'=$1",[step.designTaskId]);
      return row.cells;
    }));
    assert.equal(selectedStep.parentDesignTaskId,selection.task.designTaskId);
    assert.equal(selectedStep.status,'Completed');
    assert.equal(pendingStep.parentDesignTaskId,groupedId);
    assert.equal(sharedStep.parentDesignTaskId,groupedId);
    assert.deepEqual(JSON.parse(waitingStep.predecessorTaskIds),[groupedId,selection.task.designTaskId]);
    await assert.rejects(completeTask({designTaskId:selection.task.designTaskId,actualHours:0.5},workContext),/Complete all workflow subtasks/);
    const splitCheck=await completeTask({designTaskId:selection.task.designTaskId,preflight:true},workContext);
    assert.deepEqual(splitCheck.blockers.map(step=>step.id),[sharedStep.designTaskId]);
    assert.deepEqual(splitCheck.checklist,[]);
    await pg.query(`UPDATE enlighten_operational.design_tasks SET cells=jsonb_set(cells,'{status}',to_jsonb('Completed'::text))
      WHERE cells->>'designTaskId'=$1`,[sharedStep.designTaskId]);
    await pg.query(`UPDATE enlighten_operational.wih SET cells=jsonb_set(cells,'{startAt}',to_jsonb($2::text))
      WHERE cells->>'designTaskId'=$1`,[selection.task.designTaskId,new Date(Date.now()-120000).toISOString()]);
    await completeTask({designTaskId:selection.task.designTaskId,actualHours:0.5},workContext);
    const [workLog]=await rows("SELECT cells FROM enlighten_operational.work_log WHERE cells->>'designTaskId'=$1",[selection.task.designTaskId]);
    assert.deepEqual(JSON.parse(workLog.cells.zoneCoverageJson).map(zone=>zone.area),selectedZones.map(zone=>zone.area));
    const [pendingTimer]=await rows("SELECT cells FROM enlighten_operational.wih WHERE cells->>'designTaskId'=$1",[groupedId]);
    const [pendingTask]=await rows("SELECT cells FROM enlighten_operational.design_tasks WHERE cells->>'designTaskId'=$1",[groupedId]);
    assert.equal(pendingTimer.cells.status,'Not Started');
    assert.equal(pendingTask.cells.pendingSplitAreas,true);
    assert.equal(pendingTimer.cells.totalMinutes,22);
    assert.deepEqual(JSON.parse(pendingTask.cells.workflowCoverage).map(zone=>zone.area),remainingZones.map(zone=>zone.area));
    const progress=(await rows("SELECT cells FROM enlighten_operational.design_dashboard WHERE cells->>'floor'='Second'")).map(({cells})=>cells);
    assert.deepEqual(progress.map(row=>[row.area,row.controlStatus]).sort(),
      [...selectedZones.map(zone=>[zone.area,'Completed']),...remainingZones.map(zone=>[zone.area,'Not Started'])].sort());

    const ceilingId='DSG-TEST-CEILING-COMPLETE',checkId='DSG-TEST-CEILING-REVIEW',lastId='DSG-TEST-CEILING-FINAL';
    const savedDrawing='FILE-CEILING-UPLOADED',approvalId='DSG-TEST-CEILING-APPROVAL';
    const addCeilingWork=async (id,task,timer={})=>{
      const assignment={assigneeUserId:worker.userId,assigneeName:worker.name};
      await put('design_tasks',{projectId,designTaskId:id,...assignment,...task});
      await put('wih',{projectId,designTaskId:id,wihId:'WIH-'+id,...assignment,...timer});
    };
    await addCeilingWork(ceilingId,{taskType:'False Ceiling Drawings',status:'In Progress',separateZoneWork:true,
      workflowCoverage:JSON.stringify(selectedZones),sharedWorkflowStepIds:[approvalId]},{status:'In Progress',completionUploadRequired:true,startAt:new Date(Date.now()-120000).toISOString()});
    await addCeilingWork(checkId,{taskType:'Typical Section Detail | Draw',parentDesignTaskId:ceilingId,...selectedZones[0],
      status:'Ready',remarks:'Original review notes'},{status:'Not Started',completionUploadRequired:true});
    await addCeilingWork(lastId,{taskType:'Typical Section Detail | Draw',parentDesignTaskId:ceilingId,...selectedZones[1],
      predecessorTaskId:checkId,status:'Blocked'},{status:'Blocked',completionUploadRequired:true});
    await addCeilingWork(approvalId,{taskType:'Issue & Discuss / Approval',taskCategory:'Meeting',parentDesignTaskId:groupedId,
      predecessorTaskId:lastId,status:'Blocked'},{status:'Blocked',completionUploadRequired:false});
    await put('files',{projectId,fileId:savedDrawing,fileName:'ceiling.dwg',driveFileId:'drive-ceiling',direction:'Output',
      linkedEntityId:ceilingId,uploadedAt:'2026-12-04T10:00:00Z'});
    await put('files',{projectId,fileId:'FILE-OTHER-OUTPUT',fileName:'other.dwg',direction:'Output',linkedEntityId:groupedId});
    await put('files',{projectId,fileId:'FILE-TRASHED-OUTPUT',fileName:'trashed.dwg',direction:'Output',linkedEntityId:ceilingId,trashed:true});
    const checkCeiling=()=>completeTask({designTaskId:ceilingId,preflight:true},workContext);
    const ceilingCheck=await checkCeiling();
    assert.deepEqual(ceilingCheck.checklist.map(step=>step.id),[checkId,lastId]);
    assert.ok(ceilingCheck.checklist.every(step=>step.usesDrawing));
    assert.deepEqual(ceilingCheck.blockers,[]);
    assert.deepEqual(ceilingCheck.deferredMeetings.map(step=>step.id),[approvalId]);
    await assert.rejects(completeTask({designTaskId:ceilingId,completedChecklistIds:[checkId,lastId]},workContext),/Attach the completed drawing/);
    assert.deepEqual(ceilingCheck.output.map(file=>file.fileId),[savedDrawing]);
    await assert.rejects(completeTask({designTaskId:ceilingId,preflight:true},{user:employee,database}),{statusCode:403});
    await assert.rejects(completeTask({designTaskId:ceilingId,completionFileId:savedDrawing,completedChecklistIds:[checkId]},workContext),/Complete all workflow subtasks/);
    await assert.rejects(completeTask({designTaskId:ceilingId,completionFileId:'FILE-OTHER-OUTPUT',completedChecklistIds:[checkId,lastId]},workContext),/uploaded for these tasks/);
    const moveCheck=(area)=>pg.query(`UPDATE enlighten_operational.design_tasks SET cells=cells||jsonb_build_object('area',$2::text)
      WHERE cells->>'designTaskId'=$1`,[checkId,area]);
    await moveCheck(remainingZones[0].area);
    assert.match((await checkCeiling()).blockers.find(step=>step.id===checkId)?.reason,/outside this drawing task/);
    await assert.rejects(completeTask({designTaskId:ceilingId,completionFileId:savedDrawing,completedChecklistIds:[checkId,lastId]},workContext),/Complete all workflow subtasks/);
    await moveCheck(selectedZones[0].area);
    const completedDrawing={designTaskId:ceilingId,completionFileId:savedDrawing,fileName:'ceiling.dwg',completedChecklistIds:[checkId,lastId],actualHours:.5};
    const completed=await completeTask(completedDrawing,workContext);
    assert.equal(completed.task.completedFileId,savedDrawing);
    assert.equal(completed.wih.status,'Completed');
    const stepRecords=await rows("SELECT cells FROM enlighten_operational.design_tasks WHERE cells->>'designTaskId' IN ($1,$2)",[checkId,lastId]);
    assert.equal(stepRecords.length,2);
    assert.ok(stepRecords.every(({cells})=>cells.status==='Completed'&&cells.completedFileId===savedDrawing));
    const [approvalRecord]=await rows("SELECT cells FROM enlighten_operational.design_tasks WHERE cells->>'designTaskId'=$1",[approvalId]);
    assert.equal(approvalRecord.cells.status,'Ready');
    assert.equal(approvalRecord.cells.completedFileId,undefined);
    await assert.rejects(completeTask({designTaskId:approvalId},workContext),/Record meeting minutes/);
    const [outputRecord]=await rows("SELECT cells FROM enlighten_operational.files WHERE cells->>'fileId'=$1",[savedDrawing]);
    assert.deepEqual(JSON.parse(outputRecord.cells.zoneCoverageJson),selectedZones);
    assert.equal((await rows("SELECT cells FROM enlighten_operational.files WHERE cells->>'linkedEntityId'=$1 AND cells->>'fileId'=$2",[ceilingId,savedDrawing])).length,1);
    assert.equal(stepRecords.find(({cells})=>cells.designTaskId===checkId).cells.remarks,'Original review notes');
    assert.equal((await completeTask(completedDrawing,workContext)).task.completedFileId,savedDrawing);

    const multiId='DSG-TEST-MULTI-OUTPUT',multiSteps=['DSG-TEST-MULTI-STEP-A','DSG-TEST-MULTI-STEP-B'];
    const multiFiles=['FILE-CEILING-MULTI-A','FILE-CEILING-MULTI-B'];
    await addCeilingWork(multiId,{taskType:'False Ceiling Drawings',status:'In Progress',separateZoneWork:true,
      workflowCoverage:JSON.stringify(selectedZones.slice(0,2))},{status:'In Progress',completionUploadRequired:true});
    for (const [index,stepId] of multiSteps.entries()) {
      await addCeilingWork(stepId,{taskType:'Typical Section Detail | Draw',parentDesignTaskId:multiId,
        ...selectedZones[index],status:'Ready'},{status:'Not Started',completionUploadRequired:true});
      await put('files',{projectId,fileId:multiFiles[index],fileName:`ceiling-${index}.dwg`,driveFileId:`drive-multi-${index}`,
        direction:'Output',linkedEntityId:multiId});
    }
    const completionDrawings=multiFiles.map((fileId,index)=>({fileId,coverage:[selectedZones[index]]}));
    const multiRequest={designTaskId:multiId,completionDrawings,completedChecklistIds:multiSteps,actualHours:.5};
    await assert.rejects(completeTask({...multiRequest,completionDrawings:[completionDrawings[0],completionDrawings[0]]},workContext),/once/);
    await assert.rejects(completeTask({...multiRequest,completionDrawings:[completionDrawings[0]]},workContext),/cover all areas/);
    await assert.rejects(completeTask({...multiRequest,completionDrawings:[completionDrawings[0],{fileId:savedDrawing,coverage:[selectedZones[1]]}]},workContext),/uploaded for these tasks/);
    const multiResult=await completeTask(multiRequest,workContext);
    assert.deepEqual(multiResult.task.completedFileIds,multiFiles);
    assert.deepEqual(multiResult.wih.completionFileIds,multiFiles);
    assert.equal(multiResult.task.completedFileId,multiFiles[0]);
    for (const [index,stepId] of multiSteps.entries()) {
      const [step]=await rows("SELECT cells FROM enlighten_operational.design_tasks WHERE cells->>'designTaskId'=$1",[stepId]);
      const [attachment]=await rows("SELECT cells FROM enlighten_operational.files WHERE cells->>'fileId'=$1",[multiFiles[index]]);
      assert.equal(step.cells.status,'Completed');
      assert.deepEqual(step.cells.completedFileIds,[multiFiles[index]]);
      assert.deepEqual(JSON.parse(attachment.cells.zoneCoverageJson),[selectedZones[index]]);
    }
    const retried=await completeTask({...multiRequest,completionDrawings:[...completionDrawings].reverse()},workContext);
    assert.deepEqual(retried.task.completedFileIds,multiFiles);

    const wiringId='DSG-TEST-WIRING-COVERAGE',otherWiring='DSG-TEST-WIRING-SIBLING';
    const wirings=['OUT-WIRING-PART','OUT-WIRING-OTHER'];
    await addCeilingWork(wiringId,{taskType:'Lighting Layout / Wiring',status:'Not Started',
      workflowCoverage:JSON.stringify(selectedZones.slice(0,2))},{status:'Not Started',completionUploadRequired:true});
    await addCeilingWork(otherWiring,{taskType:'Lighting Layout / Wiring',status:'Not Started',...selectedZones[2]},
      {status:'Not Started',completionUploadRequired:true});
    for(const fileId of wirings) await put('files',{projectId,fileId,fileName:'wiring.dwg',direction:'Output',linkedEntityId:wiringId});
    const requestWiring={projectId,taskIds:[wiringId],completionFileId:wirings[0],coverage:[selectedZones[0]],historical:true};
    assert.deepEqual(await completeDashboardWork(requestWiring,workContext),{completed:0,coveredAreas:1,pending:1});
    const partial=await getDesignDashboard({projectId},{...workContext,readOnly:true});
    const partialIndex=dashboardOutputIndex(partial.outputFiles);
    assert.equal(partialIndex.get(wiringId).get(dashboardZoneKey(selectedZones[0])).fileId,wirings[0]);
    assert.equal(partialIndex.get(wiringId).has(dashboardZoneKey(selectedZones[1])),false);
    assert.equal(partial.tasks.find(task=>task.designTaskId===wiringId).status,'Not Started');
    await pg.query(`UPDATE enlighten_operational.files SET cells=cells||'{"direction":"Sent"}'::jsonb WHERE cells->>'fileId'=$1`,[wirings[0]]);
    await assert.rejects(completeDashboardWork({...requestWiring,completionFileId:savedDrawing},workContext),/same work type/);
    await assert.rejects(completeDashboardWork(requestWiring,{user:employee,database}),{statusCode:403});
    assert.deepEqual(await completeDashboardWork({...requestWiring,completionFileId:wirings[1],coverage:[selectedZones[1]]},workContext),
      {completed:1,coveredAreas:1,pending:0});
    const linkedSibling={...requestWiring,completionFileId:wirings[1],taskIds:[otherWiring],coverage:[selectedZones[2]]};
    assert.deepEqual(await completeDashboardWork(linkedSibling,workContext),{completed:1,coveredAreas:1,pending:0});
    assert.deepEqual(await completeDashboardWork(linkedSibling,workContext),{completed:0,coveredAreas:1,pending:0});
    const [completedWiring]=await rows("SELECT cells FROM enlighten_operational.design_tasks WHERE cells->>'designTaskId'=$1",[wiringId]);
    assert.equal(completedWiring.cells.status,'Completed');
    assert.deepEqual(new Set(completedWiring.cells.completedFileIds),new Set(wirings));
    const updatedDashboard=await getDesignDashboard({projectId},{...workContext,readOnly:true});
    const finalIndex=dashboardOutputIndex([...updatedDashboard.outputFiles,...updatedDashboard.sentFiles]);
    assert.equal(finalIndex.get(wiringId).get(dashboardZoneKey(selectedZones[0])).fileId,wirings[0]);
    assert.equal(finalIndex.get(otherWiring).get(dashboardZoneKey(selectedZones[2])).fileId,wirings[1]);
    assert.equal([...updatedDashboard.outputFiles,...updatedDashboard.sentFiles].filter(file=>wirings.includes(file.fileId)).length,2);

    const tatZones=[{floor:'Third',area:'North',drawingIds:['DRW-TAT-NORTH']},{floor:'Third',area:'South',drawingIds:['DRW-TAT-SOUTH']}];
    for (const zone of tatZones) await put('drawing_register',{projectId,drawingId:zone.drawingIds[0],floor:zone.floor,area:zone.area,
      direction:'Received',classified:true,receivedSentDate:'2026-11-28'});
    const deadlineTask=async id=>{
      await put('design_tasks',{projectId,designTaskId:id,taskType:'Fixture deadline',dependencyDrawingType:'MANUAL',
        sourceDrawingId:tatZones[1].drawingIds[0],workflowCoverage:JSON.stringify(tatZones),status:'Not Started',assigneeUserId:worker.userId});
      await put('wih',{projectId,designTaskId:id,wihId:'WIH-'+id,status:'Not Started',assigneeUserId:worker.userId,totalMinutes:0});
    };
    const datedId='DSG-TEST-REVISE-DEADLINE';
    await deadlineTask(datedId);
    await put('wih_plans',{projectId,designTaskId:datedId,assigneeUserId:worker.userId,sourceDrawingId:tatZones[1].drawingIds[0],
      receivedDate:'2026-11-28',tatDays:9,internalDueDate:'2026-12-07',clientDueDate:'2026-12-08',updatedAt:'old-deadline'});
    const draft={designTaskId:datedId,coverage:[tatZones[0]],deadlineRevision:{
      date:'2026-12-12',reason:'Architect revised drawing is pending.',expectedVersion:'old-deadline'}};
    await assert.rejects(saveWihPlan(draft,{user:employee,database}),{statusCode:403});
    await assert.rejects(saveWihPlan({...draft,deadlineRevision:{...draft.deadlineRevision,reason:' '}},workContext),/Enter a reason/);
    await assert.rejects(saveWihPlan({...draft,deadlineRevision:{...draft.deadlineRevision,expectedVersion:'stale'}},workContext),{statusCode:409});
    const revised=await saveWihPlan(draft,workContext);
    assert.notEqual(revised.designTaskId,datedId);
    assert.equal(revised.internalDueDate,'2026-12-12');
    assert.equal(revised.originalInternalDueDate,'2026-12-07');
    assert.equal(revised.clientDueDate,'2026-12-08');
    assert.equal(revised.deadlineRevisionReason,draft.deadlineRevision.reason);
    const [sourcePlan]=await rows("SELECT cells FROM enlighten_operational.wih_plans WHERE cells->>'designTaskId'=$1",[datedId]);
    assert.equal(sourcePlan.cells.internalDueDate,'2026-12-07');
    const [newTimer]=await rows("SELECT cells FROM enlighten_operational.wih WHERE cells->>'designTaskId'=$1",[revised.designTaskId]);
    assert.equal(newTimer.cells.status,'Not Started');
    assert.equal(newTimer.cells.startAt,'');

    const clearDeadline={designTaskId:revised.designTaskId,deadlineRevision:{
      date:'',reason:'Awaiting revised drawings from the architect.',expectedVersion:revised.deadlineRevisionVersion}};
    await assert.rejects(saveWihPlan({...clearDeadline,deadlineRevision:{...clearDeadline.deadlineRevision,date:undefined}},workContext),/explicitly leave it blank/);
    await assert.rejects(saveWihPlan({...clearDeadline,deadlineRevision:{...clearDeadline.deadlineRevision,reason:' '}},workContext),/Enter a reason/);
    const cleared=await saveWihPlan(clearDeadline,workContext);
    assert.equal(cleared.internalDueDate,'');
    assert.equal(cleared.originalInternalDueDate,'2026-12-07');
    assert.equal(cleared.clientDueDate,'2026-12-08');
    assert.equal(cleared.deadlineRevisionReason,clearDeadline.deadlineRevision.reason);
    const workRows=await getWIH({projectId,fastRead:true,homeDeadlines:true},workContext);
    assert.equal(workRows.find(row=>row.designTaskId===cleared.designTaskId)?.plan?.internalDueDate,'');
    assert.equal(workRows.find(row=>row.designTaskId===datedId)?.plan?.internalDueDate,'2026-12-07');

    const setNewDate={designTaskId:cleared.designTaskId,deadlineRevision:{
      date:'2026-12-15',reason:'Revised drawings received and checked.',expectedVersion:cleared.deadlineRevisionVersion}};
    await assert.rejects(saveWihPlan({...setNewDate,deadlineRevision:{...setNewDate.deadlineRevision,expectedVersion:revised.deadlineRevisionVersion}},workContext),{statusCode:409});
    const rescheduled=await saveWihPlan(setNewDate,workContext);
    assert.equal(rescheduled.internalDueDate,'2026-12-15');
    assert.equal(rescheduled.originalInternalDueDate,'2026-12-07');
    assert.equal(rescheduled.clientDueDate,'2026-12-08');
    const deadlineHistory=await rows(`SELECT cells FROM enlighten_operational.activity_log
      WHERE cells->>'action'='REVISE_DEADLINE' AND cells->>'entityId'=$1 ORDER BY cells->>'activityId'`,[cleared.designTaskId]);
    assert.deepEqual(deadlineHistory.map(row=>JSON.parse(row.cells.newValueJson).internalDueDate),['2026-12-12','','2026-12-15']);

    const undatedId='DSG-TEST-INITIAL-DEADLINE';
    await deadlineTask(undatedId);
    const planned=await saveWihPlan({designTaskId:undatedId,coverage:[tatZones[0]],tatOnly:true,initialDeadline:'2026-12-09'},workContext);
    assert.notEqual(planned.designTaskId,undatedId);
    assert.equal(planned.internalDueDate,'2026-12-09');
    assert.deepEqual(await rows("SELECT cells FROM enlighten_operational.wih_plans WHERE cells->>'designTaskId'=$1",[undatedId]),[]);
    const [taskWithTat]=await rows("SELECT cells FROM enlighten_operational.design_tasks WHERE cells->>'designTaskId'=$1",[planned.designTaskId]);
    assert.deepEqual(JSON.parse(taskWithTat.cells.workflowCoverage).map(zone=>zone.area),['North']);
    assert.equal(taskWithTat.cells.status,'Not Started');

    const user={...employee,departmentKey:'sales'},leadId='12345678-aaaa-bbbb-cccc-123456789abc',id='fixture-photo';
    const jpeg=Buffer.from([255,216,255,224,0,1]);
    const uploaded=new Map();
    const files={
      getOrCreateFolder:async (root,name)=>{assert.equal(root,'fixture-root');assert.equal(name,'Sales Site Photos');return 'photos-folder';},
      upload:async (folder,input)=>{assert.equal(folder,'photos-folder');assert.deepEqual(input.bytes,jpeg);uploaded.set(id,input);return {id};},
      metadata:async photo=>uploaded.get(photo),
      download:async photo=>{assert.equal(photo,id);return jpeg;}
    };
    const context={user,database,files,env:{GOOGLE_DRIVE_FOLDER_ID:'fixture-root'}};
    const input={leadId,mimeType:'image/jpeg',base64:jpeg.toString('base64')};
    assert.equal(restrictedWriteGate('uploadSalesSitePhoto',input,{VERCEL_ENV:'production'}),'SUPABASE_MARKETING_WRITES');
    await assert.rejects(uploadSalesSitePhoto(input,{...context,user:{...user,appAccess:'Viewer'}}),{statusCode:403});
    assert.deepEqual(await uploadSalesSitePhoto(input,context),{id});
    await assert.rejects(getSalesSitePhoto({leadId,id},context),{statusCode:404});
    const enquiry={createId:leadId,kind:'Enquiry',title:'Synthetic enquiry',sitePhotosJson:JSON.stringify([id])};
    const anotherLead='12345678-aaaa-bbbb-cccc-123456789abd';
    await assert.rejects(saveSalesRecord({...enquiry,createId:anotherLead},context),{statusCode:403});
    const saved=await saveSalesRecord(enquiry,context);
    assert.deepEqual(await getSalesSitePhoto({leadId,id},context),{url:'data:image/jpeg;base64,'+jpeg.toString('base64')});
    await saveSalesRecord({...saved,title:'Renamed'},{...context,files:{metadata:async()=>assert.fail('Existing attachment need not be fetched on edit.')}});
    await assert.rejects(getSalesSitePhoto({leadId,id},{...context,user:employee}),{statusCode:403});
  } finally {
    await pg.close();
  }
});
