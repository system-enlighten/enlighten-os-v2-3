import {dashboardReceiptCovers} from '../src/dashboard-received-upload.js';
import {dashboardZoneKey,falseCeilingOutputByZone} from '../src/dashboard-output-coverage.mjs';
import {db} from './supabase-db.js';
import {requireProject,wihProjectRole} from './permissions.js';
import {normalizeType} from './received-edit.js';
import {DRAWING_RULES,drawingBatchKind_,taskBatchCoverage_,batchCoveragePatch_,drawingReceiptMetadata_,drawingStageEligible_} from './drawing-rules.js';
import {wihDelegationResolver_} from './wih-projections.js';
import {active,actor,failure,insertRecord,insertReturning,nextEntityId,now,projectChildren,projectRow,text,updateRecord,writeActivity} from './project-write-storage.js';

const label=value=>text(value).toLowerCase();
const sameArea=(a,b)=>label(a.floor)===label(b.floor)&&label(a.area)===label(b.area);
const sameZoneRecord=(a,b)=>a.floorZoneId||b.floorZoneId
  ?Boolean(a.floorZoneId&&String(a.floorZoneId)===String(b.floorZoneId)):sameArea(a,b);

export function resolveReceivedCoverage(raw,zones) {
  const coverage=[];
  for (const item of raw) {
    const area={floor:text(item?.floor),area:text(item?.area)};
    const id=text(item?.floorZoneId),code=label(item?.zoneCode);
    if (id||code) {
      const matches=zones.filter(zone=>id?String(zone.floorZoneId)===id:
        label(zone.zoneCode)===code&&sameArea(zone,area));
      if (matches.length!==1||!matches[0].floorZoneId||!sameArea(matches[0],area))
        throw failure('A selected zone changed. Refresh the Dashboard and select it again.',409);
      area.floorZoneId=String(matches[0].floorZoneId);
    }
    if (area.floor&&area.area&&!coverage.some(prior=>sameZoneRecord(prior,area))) coverage.push(area);
  }
  return coverage;
}

export function dashboardEntry(dashboard,area,zones) {
  const exact=area.floorZoneId&&dashboard.find(row=>sameZoneRecord(row.cells,area));
  const shared=dashboard.find(row=>!row.cells.floorZoneId&&sameArea(row.cells,area));
  return exact||(!area.floorZoneId||zones.filter(zone=>sameArea(zone,area)).length<=1?shared:null);
}

const decorative=type=>label(type)==='decorative selection';
const receipts=['layoutReceived','weReceived','fcReceived','detailReceived','3dReceived'];
const stages=['concept','prelimBudget','renders3d','decorativeSelection','wallElectrical','falseCeiling','light','slabElectrical',
  'facadeElevation','bathroomElevation','documentationBoq','furniture'];

export function drawingRule(type,project,master,lines) {
  const fixed=DRAWING_RULES[type];
  const matches=master.filter(row=>normalizeType(row.drawingType)===type);
  const defaults=matches.length?{receiptColumn:fixed?.receiptColumn||'',tasks:matches.filter(row=>text(row.taskTitle))
    .sort((a,b)=>Number(a.taskSequence||999)-Number(b.taskSequence||999)).map(row=>{
      const prior=fixed?.tasks.find(task=>label(task.taskType)===label(row.taskTitle));
      return {...prior,taskType:text(row.taskTitle),assignee:text(row.defaultAssignee)};
    })}:fixed;
  if (lines.some(row=>String(row.workflowVersion)==='2'&&normalizeType(row.triggerDrawingType)===type)) {
    return {receiptColumn:defaults?.receiptColumn||'',tasks:[]};
  }
  const custom=lines.filter(row=>String(row.workflowVersion)==='1'&&row.scope!=='Project'&&row.subtask&&row.triggerTaskType&&normalizeType(row.triggerDrawingType)===type);
  if (!defaults&&!custom.length) return null;
  const tasks=(defaults?.tasks||[]).map(row=>({...row}));
  for (const row of custom) if (!tasks.some(task=>label(task.taskType)===label(row.triggerTaskType))) {
    tasks.push({taskType:row.triggerTaskType,assignee:row.responsible||''});
  }
  const extra={'facade elevation drawings':'facadeElevation','furniture / joinery':'furniture',
    'lighting layout / wiring':'light','technical table / documentation':'documentationBoq'};
  for (const task of tasks) {
    const name=extra[label(task.taskType)];
    if (name&&!task.taskIdCol) Object.assign(task,{taskIdCol:name+'TaskId',designNoCol:name+'DesignNo',statusCol:name+'Status'});
  }
  return {receiptColumn:defaults?.receiptColumn||'',tasks:tasks.filter(task=>active(project.artCuration)||!decorative(task.taskType))};
}

async function designNo(tx,project,floor,type) {
  const prefix=[String(project.projectNo||project.projectId||'PRJ').replace(/^PRJ-/,''),floor||'NA',type,''].join('/');
  const key=JSON.stringify(['design',project.projectId,floor||'',type]);
  const [{value}]=await tx.rows(`INSERT INTO enlighten_operational.project_entity_sequences AS counters (entity,value)
    SELECT $1,coalesce(max(substring(cells->>'designNo' from '/([0-9]+)$')::bigint),0)+1
    FROM enlighten_operational.design_tasks WHERE cells->>'projectId'=$2 AND left(cells->>'designNo',length($3))=$3
    ON CONFLICT (entity) DO UPDATE SET value=greatest(counters.value+1,excluded.value) RETURNING value`,
  [key,project.projectId,prefix]);
  return prefix+value;
}

export async function createTask(state,input) {
  const {tx,project,tasks,wih,plans,lines,people,resolve,user}=state;
  let p=input;
  const kind=drawingBatchKind_(p);
  if (!p.parentDesignTaskId&&kind&&p.sourceDrawingId&&p.floor&&p.area) {
    const matching=tasks.filter(row=>!row.cells.mergedIntoTaskId&&!active(row.cells.coverageWithdrawn)&&drawingBatchKind_(row.cells)===kind);
    const source=String(p.sourceDrawingId);
    const known=matching.find(row=>taskBatchCoverage_(row.cells).some(area=>area.drawingIds.includes(source)));
    if (known) return known.cells;
    const batch=matching.find(({cells})=>{
      const timer=wih.find(row=>String(row.cells.designTaskId)===String(cells.designTaskId))?.cells;
      return !cells.separateZoneWork&&String(cells.workflowActivationKey||'').startsWith('drawing-batch:')&&cells.status==='Not Started'&&
        timer?.status==='Not Started'&&!timer.startAt&&!timer.stopAt&&!Number(timer.totalMinutes)&&!plans.has(String(cells.designTaskId));
    });
    const coverage=[{floor:p.floor,area:p.area,drawingIds:[source]}];
    if (batch) {
      const patch=batchCoveragePatch_(batch.cells,coverage);
      await updateRecord(tx,'design_tasks',batch.record_id,patch);
      Object.assign(batch.cells,patch);
      return batch.cells;
    }
    p={...p,floor:'',area:'',workflowScope:'Stage',workflowCoverage:JSON.stringify(coverage),workflowActivationKey:'drawing-batch:'+kind+':'+source};
  }
  const prior=!p.parentDesignTaskId&&tasks.find(({cells})=>!cells.parentDesignTaskId&&!active(cells.coverageWithdrawn)&&String(cells.workflowActivationKey||'')===String(p.workflowActivationKey||'')&&
    sameArea(cells,p)&&label(cells.taskType)===label(p.taskType)&&normalizeType(cells.dependencyDrawingType)===normalizeType(p.dependencyDrawingType));
  if (prior) {
    if (p.sourceDrawingId&&String(prior.cells.latestSourceDrawingId||prior.cells.sourceDrawingId)!==String(p.sourceDrawingId)) {
      const patch={latestSourceDrawingId:p.sourceDrawingId,drawingReviewRequired:true,updatedAt:now()};
      await updateRecord(tx,'design_tasks',prior.record_id,patch);
      Object.assign(prior.cells,patch);
    }
    return prior.cells;
  }
  const version=String(p.workflowVersion||'');
  const template=!p.parentDesignTaskId&&lines.find(row=>String(row.workflowVersion)===(version==='2'?'2':'1')&&label(row.triggerTaskType)===label(p.taskType)&&
    normalizeType(row.triggerDrawingType)===normalizeType(p.dependencyDrawingType)&&
    (version==='2'||Boolean(row.subtask)&&(row.scope==='Project'?!p.floor&&!p.area:Boolean(p.area))));
  if (template) {
    const who=text(template.responsible||p.assigneeName);
    p={...p,assigneeName:who,assigneeUserId:people.find(person=>label(person.name)===label(who))?.userId||'',
      estimatedHours:template.hours||'',milestone:template.milestone,parentTask:template.tasks};
  }
  const id=await nextEntityId(tx,'design_tasks'),at=now(),name=actor(user);
  const task=resolve({designTaskId:id,projectId:project.projectId,floor:p.floor||'',area:p.area||'',taskType:p.taskType||'',
    dependencyDrawingType:p.dependencyDrawingType||'',designNo:await designNo(tx,project,p.floor,p.dependencyDrawingType||''),
    assigneeUserId:p.assigneeUserId||'',assigneeName:p.assigneeName||'',status:p.status||'Ready',
    latestSourceDrawingId:p.sourceDrawingId||'',drawingReviewRequired:false,lineWorkId:p.lineWorkId||'',parentDesignTaskId:p.parentDesignTaskId||'',
    milestone:p.milestone||'',parentTask:p.parentTask||'',subtaskOrder:p.subtaskOrder||'',predecessorTaskId:p.predecessorTaskId||'',
    workflowScope:p.workflowScope||'Area',workflowVersion:version,workflowCoverage:p.workflowCoverage||'',
    workflowActivationKey:p.workflowActivationKey||'',workflowTemplateSnapshot:p.workflowTemplateSnapshot||'',predecessorTaskIds:p.predecessorTaskIds||'',taskCategory:p.taskCategory||'',
    meetingMode:p.meetingMode||'',startingMilestone:p.startingMilestone||'',meetingChannel:'',meetingLink:'',
    completionUploadRequired:p.completionUploadRequired!==false,optional:Boolean(p.optional),priority:'Normal',plannedStartDate:'',
    plannedCompletionDate:'',startedAt:'',pausedAt:'',completedAt:'',estimatedHours:p.estimatedHours||'',actualHours:0,
    sourceDrawingId:p.sourceDrawingId||'',completedFileId:'',sentFileId:'',remarks:p.narration||'',revisionOf:p.revisionOf||'',
    createdAt:at,createdBy:name,updatedAt:at,updatedBy:name});
  tasks.push(await insertReturning(tx,'design_tasks',task));
  wih.push(await insertReturning(tx,'wih',{wihId:await nextEntityId(tx,'wih'),designTaskId:id,projectId:project.projectId,
    assigneeUserId:task.assigneeUserId,assigneeName:task.assigneeName,status:p.status==='Blocked'?'Blocked':'Not Started',
    workDate:'',startAt:'',lastPauseAt:'',stopAt:'',currentSessionMinutes:0,totalMinutes:0,completionUploadRequired:task.completionUploadRequired,
    completionFileId:'',notes:'',updatedAt:at}));
  return task;
}

export async function repairStages(state,drawings) {
  const {tx,project,user,lines,tasks,files}=state;
  const projectId=project.projectId;
  if (wihProjectRole(user,projectId)!=='Admin') return;
  const scoped=drawingReceiptMetadata_(drawings,files.map(row=>row.cells)).filter(row=>!active(row.trashed)&&!active(row.historicalImport)&&active(row.classified)&&
    (row.driveFileId||row.fileId)&&label(row.direction||'Received')==='received'&&row.floor&&row.area);
  const visited=new Set();
  for (const line of lines.filter(row=>String(row.workflowVersion)==='2')) {
    const type=normalizeType(line.triggerDrawingType),title=String(line.triggerTaskType||'');
    const control=type==='MANUAL'&&/control.*final|final.*control|^concept$/i.test(title);
    if (type==='MANUAL'&&!control||decorative(title)&&!active(project.artCuration)) continue;
    const key=label(title)+'|'+type;
    if (visited.has(key)) continue;
    visited.add(key);
    const linked=scoped.filter(row=>drawingStageEligible_(row,control?'LAYOUT':type,title));
    if (!linked.length) continue;
    const roots=tasks.filter(({cells})=>!cells.parentDesignTaskId&&!active(cells.coverageWithdrawn)&&label(cells.taskType)===label(title));
    const covered=roots.flatMap(row=>taskBatchCoverage_(row.cells));
    if (control&&/control.*final|final.*control/i.test(title)) {
      for (const root of roots.filter(row=>!row.cells.latestSourceDrawingId&&!row.cells.sourceDrawingId)) {
        const source=linked.find(row=>taskBatchCoverage_(root.cells).some(area=>sameArea(row,area)));
        if (!source) continue;
        const patch={sourceDrawingId:source.drawingId,latestSourceDrawingId:source.drawingId};
        await updateRecord(tx,'design_tasks',root.record_id,patch);
        Object.assign(root.cells,patch);
      }
    }
    const remaining=linked.filter(row=>!covered.some(area=>sameArea(row,area)));
    const coverage=[];
    for (const row of remaining) if (!coverage.some(area=>sameArea(area,row))) coverage.push({floor:row.floor,area:row.area});
    if (!coverage.length) continue;
    remaining.sort((a,b)=>String(b.receivedSentDate||b.createdAt||'').localeCompare(String(a.receivedSentDate||a.createdAt||'')));
    await createTask(state,{taskType:title,dependencyDrawingType:type,workflowVersion:'2',workflowScope:'Stage',workflowCoverage:JSON.stringify(coverage),
      workflowActivationKey:JSON.stringify(['receipt-repair',title,type,coverage]),sourceDrawingId:remaining[0].drawingId,
      lineWorkId:line.lineWorkId,startingMilestone:line.startingMilestone,completionUploadRequired:false,assigneeName:line.responsible||''});
  }
}

export function resolveLine(row,projectId,rules) {
  const match=rule=>label(rule.task)===label(row.tasks)&&label(rule.subtask)===label(row.subtask);
  const override=rules.find(rule=>rule.projectId===projectId&&match(rule));
  const fallback=rules.find(rule=>rule.projectId==='*'&&match(rule));
  const rule=override?.responsibleId?override:override||!text(row.responsible)?fallback:null;
  return {...row,responsible:rule?rule.responsibleName||'':text(row.responsible)};
}

export async function loadDrawingWork(tx,project,user,{readOnly=false}={}) {
  const projectId=project.projectId;
  const [lineRows,taskRows,timers,planning,files,dashboard,master,delegation,staff]=await Promise.all([
    ...['line_of_work','design_tasks','wih','wih_plans','files','design_dashboard'].map(table=>projectChildren(tx,table,projectId,{readOnly})),
    tx.rows('SELECT cells FROM enlighten_operational.drawing_task_master ORDER BY source_row_number NULLS LAST,record_id'),
    tx.rows("SELECT cells FROM enlighten_operational.workflow_delegations WHERE cells->>'projectId' IN ($1,'*') ORDER BY source_row_number NULLS LAST,record_id",[projectId]),
    tx.rows('SELECT cells FROM enlighten_operational.people ORDER BY source_row_number NULLS LAST,record_id')
  ]);
  const rules=delegation.map(row=>row.cells),people=staff.map(row=>row.cells);
  const lines=lineRows.map(row=>row.cells).filter(row=>active(row.active)).map(row=>resolveLine(row,projectId,rules))
    .sort((a,b)=>Number(a.seq||a.sourceRow||0)-Number(b.seq||b.sourceRow||0));
  return {tx,project,user,lines,tasks:taskRows,wih:timers,plans:new Set(planning.map(row=>String(row.cells.designTaskId))),files,people,
    dashboard,master:master.map(row=>row.cells),rules,
    resolve:wihDelegationResolver_(rules,lineRows.map(row=>row.cells),people)};
}

export async function classifyDrawing(tx,project,payload,user,{combined=false,linkFile=true,allowRemovedSource=false}={}) {
  if (active(project.completed)||label(project.projectStatus)==='completed') throw failure('The project is completed.',409);
  const projectId=project.projectId,id=text(payload.drawingId),type=normalizeType(payload.drawingType);
  const raw=Array.isArray(payload.coverage)?payload.coverage:(Array.isArray(payload.areas)?payload.areas:String(payload.area||'').split(','))
    .map(area=>({floor:payload.floor,area}));
  const zones=raw.some(item=>item?.floorZoneId||item?.zoneCode)
    ?(await projectChildren(tx,'floor_zones',projectId)).map(row=>row.cells).filter(zone=>active(zone.active)):[];
  const coverage=resolveReceivedCoverage(raw,zones);
  if (!id||!type||!coverage.length) throw failure('Select a drawing type and at least one floor / area during classification.');
  const registry=await projectChildren(tx,'drawing_register',projectId);
  const found=registry.find(row=>String(row.cells.drawingId)===id);
  if (!found) throw failure('Received drawing not found.',404);
  const base={...found.cells};
  if (active(base.trashed)&&!(allowRemovedSource&&active(base.coverageRemoved))||base.duplicateOf) {
    throw failure('This drawing is in trash or was merged. Refresh Classify.',409);
  }
  const state=await loadDrawingWork(tx,project,user);
  const {dashboard,files,lines,master}=state;
  const rule=drawingRule(type,project,master,lines);
  if (!rule) throw failure('Unsupported drawing type: '+payload.drawingType);
  const sourceFile=files.find(({cells})=>String(cells.linkedEntityId)===String(base.drawingId))?.cells;
  const drawings=[],tasks=[],dashboardRows=[];
  for (const [index,area] of coverage.entries()) {
    const prior=!combined&&base.driveFileId?registry.find(({cells})=>!active(cells.trashed)&&String(cells.driveFileId)===String(base.driveFileId)&&sameZoneRecord(cells,area)&&
      String(cells.revisionNo)===String(base.revisionNo)&&normalizeType(cells.drawingType)===type&&active(cells.classified)):null;
    const reuse=index===0&&!active(base.classified),saved=prior||(reuse?found:null);
    const drawingId=saved?saved.cells.drawingId:await nextEntityId(tx,'drawing_register');
    const newLink=!saved&&linkFile&&base.driveFileId;
    const fileId=newLink?await nextEntityId(tx,'files'):saved?.cells.fileId||base.fileId||'';
    const row={...base,...area,floorZoneId:area.floorZoneId||'',drawingId,fileId,drawingType:type,classified:true,status:'Ready',
      ...(allowRemovedSource?{trashed:false,coverageRemoved:false}:{})};
    if (saved) {await updateRecord(tx,'drawing_register',saved.record_id,row);saved.cells=row;}
    else registry.push(await insertReturning(tx,'drawing_register',row));
    drawings.push(row);
    let target=dashboardEntry(dashboard,area,zones);
    if (!target) {
      const initial={dashboardRowId:await nextEntityId(tx,'design_dashboard'),projectId,...area,
        ...(area.floorZoneId?{}:{...Object.fromEntries(receipts.map(key=>[key,false])),
          ...Object.fromEntries(stages.map(stage=>[stage+'Status','Not Started']))}),
        updatedAt:now(),updatedBy:'system'};
      target=await insertReturning(tx,'design_dashboard',initial);
      dashboard.push(target);
    }
    const patch={updatedAt:now(),updatedBy:actor(user)};
    if (rule.receiptColumn) patch[rule.receiptColumn]=true;
    if (type==='FC') patch.noCeiling=false;
    const [receipt]=drawingReceiptMetadata_([combined?{...row,fileName:payload.fileName,mimeType:payload.mimeType}:row],files.map(item=>item.cells));
    for (const dependency of rule.tasks) {
      if (!drawingStageEligible_(receipt,type,dependency.taskType,area.area)) continue;
      const task=await createTask(state,{...area,taskType:dependency.taskType,dependencyDrawingType:type,sourceDrawingId:drawingId,
        assigneeName:combined?payload.assigneeName||dependency.assignee||'':dependency.assignee||'',assigneeUserId:combined?payload.assigneeUserId||'':''});
      if (dependency.taskIdCol) Object.assign(patch,{[dependency.taskIdCol]:task.designTaskId,
        [dependency.designNoCol]:task.designNo,[dependency.statusCol]:task.status});
      tasks.push(task);
    }
    await updateRecord(tx,'design_dashboard',target.record_id,patch);
    Object.assign(target.cells,patch);
    dashboardRows.push({...target.cells});
    const linked=saved&&files.find(({cells})=>String(cells.linkedEntityId)===String(drawingId));
    if (linked&&linkFile) {
      const metadata={...area,floorZoneId:area.floorZoneId||'',drawingType:type};
      await updateRecord(tx,'files',linked.record_id,metadata);
      Object.assign(linked.cells,metadata);
    }
    if (newLink) files.push(await insertReturning(tx,'files',{fileId,projectId,
      linkedEntityType:'Drawing',linkedEntityId:drawingId,folderCategory:'Received',fileName:payload.fileName||sourceFile?.fileName||'',
      mimeType:payload.mimeType||sourceFile?.mimeType||'',driveFileId:base.driveFileId,
      driveUrl:base.driveUrl||'',drawingType:type,...area,revisionNo:base.revisionNo||'R0',direction:'Received',uploadedAt:now(),uploadedBy:actor(user)}));
  }
  if (combined) {
    for (const [index,row] of drawings.entries()) await writeActivity(tx,user,'RECEIVE_CLASSIFY','Drawing',row.drawingId,projectId,null,
      {drawing:row,dashboardPatch:dashboardRows[index]});
  } else {
    await writeActivity(tx,user,'CLASSIFY','Drawing',id,projectId,base,{coverage,drawingType:type});
    await repairStages(state,drawings);
  }
  return {drawings,tasks,dashboardRows};
}

export async function classifyReceivedDrawing(payload,{user,database=db}) {
  const id=text(payload.projectId);
  requireProject(user,id,{write:true});
  return database.transaction(async tx=>{
    const project=await projectRow(tx,id);
    if (!project) throw failure('Project not found.',404);
    const {drawings,tasks}=await classifyDrawing(tx,project.cells,payload,user);
    return {drawings,tasks};
  });
}

export async function scopeSharedReceipt(state,entry,zones) {
  const {tx,files}=state;
  const [first,...rest]=zones;
  const source=files.find(row=>label(row.cells.direction)==='received'&&String(row.cells.linkedEntityId)===String(entry.cells.drawingId));
  await updateRecord(tx,'drawing_register',entry.record_id,{floorZoneId:first.floorZoneId});
  if (source) await updateRecord(tx,'files',source.record_id,{floorZoneId:first.floorZoneId});
  Object.assign(entry.cells,{floorZoneId:first.floorZoneId});
  const copies=[];
  for (const zone of rest) {
    const drawingId=await nextEntityId(tx,'drawing_register');
    const fileId=source?await nextEntityId(tx,'files'):'';
    const copy={...entry.cells,drawingId,fileId,floorZoneId:zone.floorZoneId};
    await insertReturning(tx,'drawing_register',copy);
    if (source) await insertReturning(tx,'files',{...source.cells,fileId,linkedEntityId:drawingId,floorZoneId:zone.floorZoneId});
    copies.push(copy);
  }
  return copies;
}

async function unlinkCeilingReceipts(state,area,entries,zones) {
  const {tx,user,project,files,tasks,wih}=state;
  const siblings=area.floorZoneId?zones.filter(zone=>sameArea(zone,area)&&String(zone.floorZoneId)!==area.floorZoneId):[];
  if (siblings.length) {
    const shared=entries.filter(({cells})=>!cells.floorZoneId);
    for (const entry of shared) await scopeSharedReceipt(state,entry,siblings);
    entries=entries.filter(row=>!shared.includes(row));
  }
  if (siblings.length&&entries.length===0) return;
  const ids=new Set(entries.map(({cells})=>String(cells.drawingId)));
  const roots=new Map(tasks.map(({cells})=>[String(cells.designTaskId),cells]));
  const affected=tasks.filter(({cells})=>{
    const root=roots.get(String(cells.parentDesignTaskId))||cells;
    return !siblings.length&&!active(cells.coverageWithdrawn)&&!cells.mergedIntoTaskId&&
      /false ceiling|fc corrections/i.test(root.parentTask||root.taskType||'')&&
      taskBatchCoverage_(cells).some(zone=>sameArea(area,zone));
  });
  const affectedIds=new Set(affected.map(({cells})=>String(cells.designTaskId)));
  const running=status=>/in.progress|running/i.test(text(status));
  if(affected.some(({cells})=>running(cells.status))||wih.some(({cells})=>affectedIds.has(String(cells.designTaskId))&&running(cells.status)))
    throw failure('Pause active false ceiling work before unlinking this drawing.',409);
  for(const row of entries) await updateRecord(tx,'drawing_register',row.record_id,{trashed:true,coverageRemoved:true});
  for(const row of files.filter(({cells})=>label(cells.direction)==='received'&&ids.has(String(cells.linkedEntityId)))) {
    await updateRecord(tx,'files',row.record_id,{trashed:true,coverageRemoved:true});
  }
  for(const {record_id,cells} of affected) {
    const remaining=taskBatchCoverage_(cells).filter(zone=>!sameArea(area,zone));
    const patch=remaining.length?{workflowCoverage:JSON.stringify(remaining),
      ...(sameArea(cells,area)?{floor:remaining[0].floor,area:remaining[0].area}:{})}:{coverageWithdrawn:true};
    await updateRecord(tx,'design_tasks',record_id,patch);
    await writeActivity(tx,user,'EDIT_COVERAGE','DesignTask',cells.designTaskId,project.projectId,cells,patch);
  }
}

export async function markNoCeiling(payload,{user,database=db}) {
  const id=text(payload.projectId);
  requireProject(user,id,{write:true});
  const unlink=payload.unlinkReceived===true;
  if (!Array.isArray(payload.coverage)||!payload.coverage.length||payload.coverage.length>500||unlink&&payload.coverage.length!==1) {
    throw failure('Select between 1 and 500 floor areas.');
  }
  return database.transaction(async tx=>{
    if(unlink) await tx.query("SELECT pg_advisory_xact_lock(hashtext('enlighten_work_timers'))");
    const project=await projectRow(tx,id);
    if (!project) throw failure('Project not found.',404);
    if (active(project.cells.completed)||label(project.cells.projectStatus)==='completed') throw failure('The project is completed.',409);
    const zones=(await projectChildren(tx,'floor_zones',id)).map(row=>row.cells).filter(zone=>active(zone.active));
    const areas=resolveReceivedCoverage(payload.coverage,zones);
    for (const area of areas) {
      const matches=zones.filter(zone=>sameArea(zone,area));
      if (!matches.length||unlink&&matches.length>1&&!area.floorZoneId)
        throw failure('Refresh the Dashboard and select a saved zone by its code.',409);
    }
    if (!areas.length) throw failure('Choose active floor areas in this project.');
    const state=await loadDrawingWork(tx,project.cells,user);
    const dashboard=state.dashboard;
    const entries=(await projectChildren(tx,'drawing_register',id)).filter(({cells})=>
      active(cells.classified)&&!active(cells.trashed)&&label(cells.direction||'Received')==='received');
    const received=entries.map(row=>row.cells);
    const output=falseCeilingOutputByZone(state.files.map(row=>row.cells),state.tasks.map(row=>row.cells));
    const updated=[];
    for (const area of areas) {
      const row=dashboardEntry(dashboard,area,zones);
      if (output.has(dashboardZoneKey(area))) {
        throw failure('An FC drawing is already recorded for '+area.floor+' · '+area.area+'. Refresh the dashboard to see the current coverage.',409);
      }
      const linked=entries.filter(({cells})=>normalizeType(cells.drawingType)==='FC'&&(area.floorZoneId?dashboardReceiptCovers(cells,area):sameArea(cells,area)));
      if(unlink&&linked.length) {
        requireProject(user,id,{write:true,admin:true});
        await unlinkCeilingReceipts(state,area,linked,zones);
      }
      if (active(row?.cells.noCeiling)&&active(row?.cells.fcReceived)&&!linked.length) continue;
      if (!unlink&&(active(row?.cells.fcReceived)||linked.length)) {
        throw failure('An FC drawing is already recorded for '+area.floor+' · '+area.area+'. Refresh the dashboard to see the current coverage.',409);
      }
      const patch={noCeiling:true,fcReceived:true,updatedAt:now(),updatedBy:actor(user)};
      if (row) await updateRecord(tx,'design_dashboard',row.record_id,patch);
      else await insertReturning(tx,'design_dashboard',{dashboardRowId:await nextEntityId(tx,'design_dashboard'),projectId:id,...area,
        ...(area.floorZoneId?{}:{...Object.fromEntries(receipts.map(key=>[key,false])),
          ...Object.fromEntries(stages.map(stage=>[stage+'Status','Not Started']))}),...patch});
      updated.push(area);
    }
    const stage=state.lines.find(line=>String(line.workflowVersion)==='2'&&/lighting layout|wiring drawings/i.test(line.triggerTaskType));
    const wiring=state.tasks.map(row=>row.cells).filter(task=>!task.parentDesignTaskId&&!task.mergedIntoTaskId&&!active(task.coverageWithdrawn)&&
      /lighting layout|wiring drawings|rcp\/flr\/cir/i.test(task.parentTask||task.taskType));
    const existing=wiring.flatMap(taskBatchCoverage_);
    const layouts=received.filter(row=>normalizeType(row.drawingType)==='LAYOUT'&&(row.driveFileId||row.fileId));
    for (const area of areas.filter(area=>!existing.some(previous=>sameArea(previous,area)))) {
      await createTask(state,{taskType:stage?.triggerTaskType||'Lighting Layout / Wiring',dependencyDrawingType:'FC',
        workflowVersion:stage?'2':'',workflowScope:'Stage',workflowCoverage:JSON.stringify([area]),
        workflowActivationKey:JSON.stringify(['no-ceiling-wiring',area.floor,area.area]),lineWorkId:stage?.lineWorkId||'',
        startingMilestone:'No ceiling',sourceDrawingId:layouts.find(layout=>sameArea(layout,area))?.drawingId||'',completionUploadRequired:false});
    }
    if (updated.length) await writeActivity(tx,user,'MARK_NO_CEILING','Project',id,id,null,{coverage:updated});
    return {count:areas.length};
  });
}

export const hasIntakeDrawingRule=(state,type)=>Boolean(drawingRule(normalizeType(type),state.project,state.master,state.lines));
