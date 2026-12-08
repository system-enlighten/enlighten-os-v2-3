import {db} from './supabase-db.js';
import {dashboardDocumentationProgress} from './documentation-dashboard-status.js';
import {checkProjectRead,requireProject,requireStudio,wihProjectRole} from './permissions.js';
import {createTask,loadDrawingWork,repairStages,resolveLine} from './drawing-classification.js';
import {drawingBatchKind_,drawingEligibleTaskViews_,drawingReceiptMetadata_,taskBatchCoverage_} from './drawing-rules.js';
import {defaultDocumentationRows} from './workflow-defaults.js';
import {receivedSourceForTask_,wihDelegationResolver_} from './wih-projections.js';
import {active,failure,insertRecord,nextEntityId,now,projectChildren,projectRow,text} from './project-write-storage.js';

const label=value=>text(value).toLowerCase();
const typeDecorative=value=>label(value)==='decorative selection';
const internal=id=>/^__(?:internal_(?:os|center|ops|discussion|custom_[a-f0-9-]{36})|admin_work)__$/.test(String(id));
const completed=value=>/^completed$|^done$/i.test(String(value||''));
const isDrawingReceived=row=>!active(row.trashed)&&label(row.direction||'Received')==='received';
const projectClosed=project=>active(project.completed)||label(project.projectStatus)==='completed';
const pairKey=(floor,area)=>JSON.stringify([label(floor),label(area)]);

export const rootTasks=state=>state.tasks.map(row=>row.cells).filter(task=>!task.parentDesignTaskId&&!task.mergedIntoTaskId&&!active(task.coverageWithdrawn));
export const isWiringTask=task=>/lighting layout|wiring drawings|rcp\/flr\/cir/i.test(String(task.parentTask||task.taskType||''));

export function completedWiring(state) {
  const {dashboard}=state;
  const roots=rootTasks(state);
  const wiring=roots.filter(task=>isWiringTask(task)&&
    completed(task.status)&&taskBatchCoverage_(task).length);
  const covered=new Set(wiring.flatMap(task=>taskBatchCoverage_(task)).map(({floor,area})=>pairKey(floor,area)));
  const remaining=dashboard.map(row=>row.cells).filter(row=>row.floor&&row.area&&completed(row.lightStatus)&&!covered.has(pairKey(row.floor,row.area)));
  if (remaining.length) wiring.push({designTaskId:'legacy-wiring',workflowCoverage:JSON.stringify(remaining.map(({floor,area})=>({floor,area})))});
  return wiring;
}

export function documentationTemplates({lines,project,rules}) {
  const custom=lines.filter(row=>String(row.workflowVersion)==='2'&&label(row.tasks)==='documentation'&&row.subtask&&row.triggerTaskType);
  return custom.length?custom:defaultDocumentationRows.map(row=>resolveLine(row,project.projectId,rules));
}

export async function syncDocumentation(state) {
  const roots=rootTasks(state),wiring=completedWiring(state);
  if (!wiring.length) return;
  const templates=documentationTemplates(state);
  const byTask=new Map();
  for (const row of templates) {
    if (!byTask.has(row.triggerTaskType)) byTask.set(row.triggerTaskType,[]);
    byTask.get(row.triggerTaskType).push(row);
  }
  const existing=new Set(roots.map(task=>String(task.workflowActivationKey||'')));
  const signature=areas=>JSON.stringify(areas.map(area=>[area.floor,area.area]).sort());
  for (const item of wiring) for (const [taskType,templates] of byTask) {
    let coverage=taskBatchCoverage_(item),key='documentation:'+item.designTaskId+':'+taskType;
    if (item.designTaskId==='legacy-wiring') {
      const old=new Set(roots.filter(task=>label(task.taskType)===label(taskType)).flatMap(task=>taskBatchCoverage_(task))
        .map(({floor,area})=>pairKey(floor,area)));
      coverage=coverage.filter(area=>!old.has(pairKey(area.floor,area.area)));
      if (!coverage.length) continue;
      key+=':'+coverage.map(area=>area.floor+'|'+area.area).sort().join(';');
    }
    if (existing.has(key)||roots.some(task=>label(task.taskType)===label(taskType)&&signature(taskBatchCoverage_(task))===signature(coverage))) continue;
    const first=templates[0];
    await createTask(state,{taskType,dependencyDrawingType:'MANUAL',workflowVersion:'2',workflowScope:'Stage',
      workflowCoverage:JSON.stringify(coverage),workflowActivationKey:key,workflowTemplateSnapshot:JSON.stringify(templates),
      lineWorkId:first.lineWorkId,assigneeName:first.responsible||item.assigneeName,assigneeUserId:item.assigneeUserId,completionUploadRequired:false});
  }
}

export async function getDesignDashboard(payload,{user,database=db,readOnly=false}) {
  const id=text(payload.projectId);
  requireProject(user,id);
  return database.transaction(async tx=>{
    const project=await projectRow(tx,id,{readOnly});
    if (!project) throw failure('Project not found.',404);
    if (projectClosed(project.cells)) throw failure('The project is completed.',409);
    const state=await loadDrawingWork(tx,project.cells,user,{readOnly});
    if (!readOnly) await syncDocumentation(state);
    const drawings=(await projectChildren(tx,'drawing_register',id,{readOnly})).map(row=>row.cells);
    const files=state.files.map(row=>row.cells);
    const receivedDrawings=drawingReceiptMetadata_(drawings.filter(row=>active(row.classified)&&isDrawingReceived(row)),files);
    const rows=state.dashboard.map(row=>row.cells);
    const tasks=state.tasks.map(row=>row.cells).filter(row=>!row.mergedIntoTaskId&&!active(row.coverageWithdrawn));
    const floorZones=(await projectChildren(tx,'floor_zones',id,{readOnly})).map(row=>row.cells).filter(row=>active(row.active))
      .sort((a,b)=>Number(a.seq||0)-Number(b.seq||0));
    let documentationStatus={},documentationUnavailable=false;
    try {documentationStatus=await dashboardDocumentationProgress(tx,id,floorZones,user);}
    catch(error){
      if(error.statusCode!==409&&!(error instanceof SyntaxError))throw error;
      documentationUnavailable=true;
    }
    return {project:project.cells,rows,documentationStatus,documentationUnavailable,
      tasks:drawingEligibleTaskViews_(tasks,receivedDrawings,rows.filter(row=>active(row.noCeiling))),
      floorZones,sentFiles:files.filter(row=>label(row.direction)==='sent'),receivedDrawings,
      outputFiles:files.filter(row=>row.direction==='Output'&&!active(row.trashed)),
      fcUploadTasks:tasks.filter(task=>/false ceiling|fc corrections/i.test(String(task.parentTask||task.taskType||'')))};
  },{readOnly});
}

const globalTables=new Set(['projects','drawing_register','files','design_tasks','design_dashboard','wih','wih_plans','workflow_delegations','line_of_work','people']);
const workTables=['design_tasks','files','workflow_delegations','line_of_work','people','wih','wih_plans','design_dashboard'];
async function all(tx,table) {
  if (!globalTables.has(table)) throw Error('Unsupported workspace table.');
  return (await tx.rows(`SELECT cells FROM enlighten_operational.${table} ORDER BY source_row_number NULLS LAST,record_id`)).map(row=>row.cells);
}

// Queries on a transaction share one connection. Fetch the fast-read inputs
// in one statement to avoid waiting for each table to make a round trip.
const fastWorkSql=[...globalTables].map(table=>
  `SELECT '${table}' AS table_name, cells, source_row_number, record_id FROM enlighten_operational.${table}`
).join(' UNION ALL ')+' ORDER BY table_name, source_row_number NULLS LAST, record_id';

async function fastWorkRows(tx) {
  const tables=new Map([...globalTables].map(table=>[table,[]]));
  for (const {table_name,cells} of await tx.rows(fastWorkSql)) tables.get(table_name).push(cells);
  return tables;
}

const visibleTask=(user,row)=>{const role=wihProjectRole(user,row.projectId);return role==='Admin'||role&&user.userId&&String(row.assigneeUserId)===String(user.userId);};
const projected=task=>({wihId:'',designTaskId:task.designTaskId,projectId:task.projectId,assigneeUserId:task.assigneeUserId||'',
  assigneeName:task.assigneeName||'',status:task.status||'Not Started',startAt:'',stopAt:'',totalMinutes:0,completionUploadRequired:task.completionUploadRequired});

const delegatedDocumentationSteps=new Map(defaultDocumentationRows
  .filter(row=>['DESIGN-07-01','DESIGN-07-02'].includes(row.lineWorkId))
  .map(row=>[label(row.subtask),row.subtask]));

function pendingDocumentationRows(projects,rules,people,tasks) {
  const openProjects=new Set(projects.filter(project=>!projectClosed(project)).map(project=>String(project.projectId)));
  const staff=new Map(people.filter(person=>person.userId&&active(person.active)).map(person=>[String(person.userId),person]));
  const stepKey=(projectId,subtask)=>JSON.stringify([projectId,subtask]);
  const activated=new Set(tasks.filter(task=>label(task.parentTask)==='documentation'&&!active(task.coverageWithdrawn))
    .map(task=>stepKey(String(task.projectId),label(task.taskType))));
  const pending=new Map();
  for (const rule of rules) {
    const projectId=String(rule.projectId),subtask=label(rule.subtask),title=delegatedDocumentationSteps.get(subtask);
    const person=staff.get(String(rule.responsibleId));
    if (!title||label(rule.task)!=='documentation'||!openProjects.has(projectId)||!person) continue;
    const key=stepKey(projectId,subtask);
    if (activated.has(key)) continue;
    const task={
      designTaskId:'delegation:'+key,projectId,taskType:title,parentTask:'Documentation',status:'Blocked',
      assigneeUserId:String(person.userId),assigneeName:person.name,completionUploadRequired:false
    };
    pending.set(key,{...projected(task),task,receipt:null,plan:null,awaitingWorkflowActivation:true});
  }
  return [...pending.values()];
}

async function work(tx,payload,user) {
  const fast=String(payload.fastRead)==='true';
  const requested=text(payload.projectId);
  if (fast&&requested&&!internal(requested)) await checkProjectRead(tx,user,requested);
  const snapshot=fast?await fastWorkRows(tx):null;
  const projects=snapshot?snapshot.get('projects'):await all(tx,'projects');
  const projectIds=new Set(projects.map(row=>String(row.projectId)));
  const drawings=snapshot?snapshot.get('drawing_register'):await all(tx,'drawing_register');
  const repairIds=requested?[requested]:[...projectIds].sort();
  if (!fast&&requested&&!internal(requested)) await checkProjectRead(tx,user,requested);
  const administrator=label(user.appAccess)!=='viewer';
  if (!fast&&administrator) {
    for (const id of repairIds) {
      if (!projectIds.has(id)||wihProjectRole(user,id)!=='Admin') continue;
      const project=await projectRow(tx,id);
      if (project&&!projectClosed(project.cells)&&drawings.some(row=>String(row.projectId)===id&&active(row.classified)&&isDrawingReceived(row))) {
        await repairStages(await loadDrawingWork(tx,project.cells,user),drawings.filter(row=>String(row.projectId)===id));
      }
    }
  }
  const [designTasks,files,rules,lines,people,stored,plans,dashboard]=snapshot?
    workTables.map(table=>snapshot.get(table)):await Promise.all(workTables.map(table=>all(tx,table)));
  const art=new Set(projects.filter(row=>active(row.artCuration)).map(row=>String(row.projectId)));
  const excluded=new Set(designTasks.filter(row=>typeDecorative(row.taskType)&&!art.has(String(row.projectId))).map(row=>String(row.designTaskId)));
  const tasks=drawingEligibleTaskViews_(designTasks.filter(row=>!row.mergedIntoTaskId&&!excluded.has(String(row.designTaskId))&&
    !excluded.has(String(row.parentDesignTaskId))),drawingReceiptMetadata_(drawings,files),dashboard.filter(row=>active(row.noCeiling)))
    .map(wihDelegationResolver_(rules,lines,people));
  const taskMap=Object.fromEntries(tasks.map(task=>[String(task.designTaskId),task]));
  const receiving=new Map(drawings.filter(isDrawingReceived).map(row=>[JSON.stringify([String(row.projectId),String(row.drawingId)]),row]));
  const grouped=new Map();
  for (const drawing of drawings) {
    const id=String(drawing.projectId);
    if (!grouped.has(id)) grouped.set(id,[]);
    grouped.get(id).push(drawing);
  }
  const receiptCache=new Map();
  const receiptFor=task=>{
    const id=String(task.designTaskId),pid=String(task.projectId),source=task.latestSourceDrawingId||task.sourceDrawingId;
    if (!receiptCache.has(id)) receiptCache.set(id,source?receiving.get(JSON.stringify([pid,String(source)]))||null:
      receivedSourceForTask_(task,taskMap,grouped.get(pid)||[]));
    return receiptCache.get(id);
  };
  const known=new Set(stored.map(row=>String(row.designTaskId)));
  if (!fast&&administrator) {
    for (const task of tasks.filter(row=>repairIds.includes(String(row.projectId))&&!known.has(String(row.designTaskId))&&visibleTask(user,row)&&receiptFor(row))) {
      await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['ensure-wih:'+task.designTaskId]);
      const prior=await tx.rows("SELECT cells FROM enlighten_operational.wih WHERE cells->>'designTaskId'=$1 LIMIT 1",[String(task.designTaskId)]);
      const row=prior[0]?.cells||{...projected(task),wihId:await nextEntityId(tx,'wih'),workDate:'',lastPauseAt:'',currentSessionMinutes:0,
        completionUploadRequired:String(task.completionUploadRequired)!=='false',completionFileId:task.completedFileId||'',notes:'',updatedAt:now()};
      if (!prior.length) await insertRecord(tx,'wih',row);
      stored.push(row);
      known.add(String(task.designTaskId));
    }
  }
  const workRows=[...stored,...tasks.filter(task=>!known.has(String(task.designTaskId))).map(projected)];
  const plansByTask=new Map(plans.map(plan=>[String(plan.designTaskId),plan]));
  const result=[];
  for (const row of workRows) {
    const id=String(row.designTaskId),pid=String(row.projectId),task=taskMap[id];
    if (!task||String(task.projectId)!==pid||!projectIds.has(pid)&&!internal(pid)) continue;
    const entry=task.assigneeUserId?{...row,assigneeUserId:task.assigneeUserId,assigneeName:task.assigneeName}:row;
    let limited=false;
    if (internal(pid)) {if (!user.userId||String(entry.assigneeUserId)!==String(user.userId)) continue;}
    else if (!visibleTask(user,entry)) {
      limited=String(payload.includeRevisionSources)==='true'&&label(user.appAccess)==='user'&&wihProjectRole(user,pid)&&entry.status==='Completed';
      if (!limited) continue;
    }
    if (payload.userId&&(limited||entry.assigneeUserId!==payload.userId)||payload.userName&&(limited||entry.assigneeName!==payload.userName)||
        requested&&pid!==requested||label(payload.includeCompleted)!=='true'&&label(row.status)==='completed') continue;
    if (limited) result.push({designTaskId:row.designTaskId,projectId:row.projectId,status:row.status,revisionSourceOnly:true,
      task:{taskType:task.taskType,floor:task.floor,area:task.area,workflowCoverage:task.workflowCoverage,dependencyDrawingType:task.dependencyDrawingType},receipt:null});
    else {
      const receipt=receiptFor(task),plan=plansByTask.get(id);
      result.push({...entry,task,receipt:receipt?{drawingId:receipt.drawingId,fileName:receipt.fileName||'',
        receivedDate:String(receipt.receivedSentDate||receipt.createdAt||'').slice(0,10)}:null,
        plan:plan&&(String(plan.sourceDrawingId)===String(receipt?.drawingId)||
          String(plan.projectId)===pid&&(plan.deadlineRevisionVersion||plan.internalDueDate&&(String(payload.homeDeadlines)==='true'||task.separateZoneWork)))?plan:null});
    }
  }
  if (String(payload.includePendingDocumentation)==='true') {
    result.push(...pendingDocumentationRows(projects,rules,people,tasks).filter(row=>visibleTask(user,row)&&
      (!requested||row.projectId===requested)&&(!payload.userId||row.assigneeUserId===payload.userId)&&
      (!payload.userName||row.assigneeName===payload.userName)));
  }
  if (String(payload.includeDiagnostics)!=='true') return result;
  const pending=drawings.filter(row=>wihProjectRole(user,row.projectId)&&isDrawingReceived(row)&&!active(row.classified));
  const visible=tasks.filter(row=>projectIds.has(String(row.projectId))&&visibleTask(user,row));
  const repairs=new Map();
  const add=(pid,item)=>{
    if (!repairs.has(pid)) repairs.set(pid,[]);
    repairs.get(pid).push(item);
  };
  if (fast&&administrator) {
    for (const row of drawings.filter(row=>projectIds.has(String(row.projectId))&&(!requested||String(row.projectId)===requested)&&
      wihProjectRole(user,row.projectId)&&active(row.classified)&&isDrawingReceived(row)&&!active(row.historicalImport)&&
      (row.driveFileId||row.fileId)&&row.floor&&row.area)) {
      add(String(row.projectId),[String(row.drawingId),String(row.floor),String(row.area),String(row.drawingType),String(row.updatedAt||'')]);
    }
  }
  if (fast) for (const task of visible.filter(task=>drawingBatchKind_(task)&&['Ready','Not Started'].includes(task.status)&&
    (!requested||String(task.projectId)===requested)&&wihProjectRole(user,task.projectId)==='Admin')) {
    add(String(task.projectId),['open-drawing-task',String(task.designTaskId),String(task.updatedAt||'')]);
  }
  const repairCandidates=[...repairs].map(([projectId,items])=>({projectId,revision:JSON.stringify(items.sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))))}));
  return {rows:result,diagnostics:{pendingClassification:pending.length,visibleDesignTasks:visible.length,linkedWorkTasks:result.length,
    missingReceivedLink:visible.filter(task=>!receiptFor(task)).length,repairCandidates}};
}

export async function getWIH(payload,{user,database=db}) {
  requireStudio(user);
  const readOnly=String(payload.fastRead)==='true'||label(user.appAccess)==='viewer';
  return database.transaction(tx=>work(tx,payload,user),{readOnly});
}
