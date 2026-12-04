import {db} from './supabase-db.js';
import {createDriveAttachments} from './drive-attachments.js';
import {previewProjectFolder} from './drawing-publishing.js';
import {loadDrawingWork} from './drawing-classification.js';
import {taskBatchCoverage_} from './drawing-rules.js';
import {syncDocumentation} from './design-workspace.js';
import {workflowTemplates} from './workflow-subtasks.js';
import {assertPredecessors,loadTimer,predecessors,syncTaskDashboard,unlockSuccessors,updateTimer} from './wih-timers.js';
import {active,actor,failure,insertRecord,nextEntityId,now,projectChildren,text,updateRecord,writeActivity} from './project-write-storage.js';
import {workDrawingMetadata} from './work-drawing-metadata.js';
import {dashboardDrawingStage,dashboardOutputIndex,dashboardOutputLinks,recordedOutputCoverage} from '../src/dashboard-output-coverage.mjs';

const client=createDriveAttachments();
const hours=minutes=>Math.round(minutes*100/60)/100;
const studioDay=value=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(value));
const zoneKey=area=>JSON.stringify([text(area.floor).toLowerCase(),text(area.area).toLowerCase()]);
const validMetadata=(task,p)=>{
  try {return workDrawingMetadata(task,p);} catch(error) {throw failure(error.message);}
};

function workflowChildren(state,lines) {
  const {task,tasks}=state;
  assertPredecessors(task.cells,tasks);
  if (task.cells.parentDesignTaskId||task.cells.revisionOf) return [];
  const shared=new Set((Array.isArray(task.cells.sharedWorkflowStepIds)?task.cells.sharedWorkflowStepIds:[]).map(String));
  const children=tasks.filter(row=>String(row.cells.parentDesignTaskId)===String(task.cells.designTaskId)||shared.has(String(row.cells.designTaskId)));
  if ([...shared].some(id=>!children.some(row=>String(row.cells.designTaskId)===id))) throw failure('A shared workflow step is missing. Refresh Work in Hand.',409);
  if (!children.length&&!task.cells.preserveSplitWorkflow&&workflowTemplates(task.cells,lines).length) {
    throw failure('Start this task first to open its workflow subtasks.',409);
  }
  return children.map(row=>row.cells).filter(child=>child.status!=='Completed');
}

function assertMeetingNotes(task,notes) {
  if (task.taskCategory==='Meeting'&&!notes) throw failure('Record meeting minutes / outcome before completing this meeting.');
}

function assertCompletable(state,notes,lines) {
  if (workflowChildren(state,lines).length) throw failure('Complete all workflow subtasks before completing the parent task.',409);
  assertMeetingNotes(state.task.cells,notes);
}

function completionChecklist(state,lines,timers,user) {
  const pending=workflowChildren(state,lines);
  if (!pending.length) return {checklist:[],blockers:[],deferredMeetings:[]};
  const {task,tasks}=state;
  const completed=new Set(tasks.filter(row=>row.cells.status==='Completed').map(row=>String(row.cells.designTaskId)));
  const timersByTask=new Map();
  for (const {cells} of timers) {
    const id=String(cells.designTaskId);
    if (!timersByTask.has(id)) timersByTask.set(id,[]);
    timersByTask.get(id).push(cells);
  }
  const coverage=new Set(taskBatchCoverage_(task.cells).map(zoneKey));
  const drawingWorkflow=coverage.size>0&&(active(task.cells.completionUploadRequired)||active(state.timer.cells.completionUploadRequired)||
    pending.some(child=>child.taskCategory!=='Meeting'&&(active(child.completionUploadRequired)||
      active(timersByTask.get(String(child.designTaskId))?.[0]?.completionUploadRequired))));
  const checklist=[],blockers=[],eligible=[],deferredMeetings=[];
  for (const child of pending) {
    const id=String(child.designTaskId),matches=timersByTask.get(id)||[],timer=matches[0];
    const own=Boolean(user.userId)&&String(child.assigneeUserId)===String(user.userId)&&String(timer?.assigneeUserId)===String(user.userId);
    const usesDrawing=active(child.completionUploadRequired)||active(timer?.completionUploadRequired);
    const childCoverage=taskBatchCoverage_(child);
    const item={id,title:child.taskType,floor:child.floor,area:child.area,assignee:child.assigneeName,own,usesDrawing};
    if (drawingWorkflow&&child.taskCategory==='Meeting') {
      deferredMeetings.push(item);
      continue;
    }
    const reason=matches.length!==1||child.mergedIntoTaskId||active(child.coverageWithdrawn)?'Workflow step needs review':
      !own?'Assigned to another team member':
      child.taskCategory==='Meeting'?'Meeting outcome required':
      String(child.parentDesignTaskId)!==String(task.cells.designTaskId)?'Shared with another task. Complete this step separately.':
      usesDrawing&&(!childCoverage.length||childCoverage.some(zone=>!coverage.has(zoneKey(zone))))?'This step covers areas outside this drawing task':
      timer.sharedSession&&timer.status==='In Progress'?'Pause the shared session first':'';
    if (reason) blockers.push({...item,reason});
    else eligible.push({child,item});
  }
  while (eligible.length) {
    const next=eligible.findIndex(({child})=>predecessors(child).every(id=>completed.has(id))&&
      (child.status!=='Blocked'||predecessors(child).some(id=>checklist.some(item=>item.id===id))));
    if (next<0) break;
    const [{item}]=eligible.splice(next,1);
    checklist.push(item);
    completed.add(item.id);
  }
  blockers.push(...eligible.map(({item})=>({...item,reason:'Waiting for a preceding workflow step'})));
  return {checklist,blockers,deferredMeetings};
}

const linkedOutput=(row,id)=>!active(row.cells.trashed)&&row.cells.direction==='Output'&&String(row.cells.linkedEntityId)===id;

function outputFile(files,id,allowed) {
  const matches=files.filter(row=>String(row.cells.fileId)===id);
  if (matches.length!==1||active(matches[0].cells.trashed)||matches[0].cells.direction!=='Output'||
      !allowed.includes(String(matches[0].cells.linkedEntityId))) throw failure('Select an Output drawing uploaded for these tasks.',409);
  return matches[0];
}

function completionFiles(task,p,outputRows) {
  const entries=p.completionDrawings;
  if (!Array.isArray(entries)||!entries.length||entries.length>50) throw failure('Select up to 50 completion drawings.');
  const taskZones=taskBatchCoverage_(task),byZone=new Map(taskZones.map(zone=>[zoneKey(zone),zone]));
  const seen=new Set(),covered=new Set();
  const files=entries.map(entry=>{
    const id=typeof entry?.fileId==='string'?text(entry.fileId):'';
    if (!id||seen.has(id)) throw failure('Select each completion drawing once.');
    seen.add(id);
    const stored=outputFile(outputRows,id,[String(task.designTaskId)]);
    const zones=entry.coverage===undefined?taskZones:
      Array.isArray(entry.coverage)?[...new Set(entry.coverage.map(zone=>byZone.get(zoneKey(zone||{}))))]:[null];
    if (byZone.size&&!zones.length||zones.some(zone=>!zone)) throw failure('Select valid areas covered by each drawing.');
    const keys=new Set(zones.map(zoneKey));
    for (const key of keys) covered.add(key);
    const meta=validMetadata(task,{...entry,fileName:stored.cells.fileName,
      ...(zones.length?{drawingFloor:[...new Set(zones.map(zone=>zone.floor))].join(', '),
        drawingArea:[...new Set(zones.map(zone=>zone.area))].join(', ')}:{})});
    const patch={...meta,drawingType:task.taskType,
      ...(zones.length?{zoneCoverageJson:JSON.stringify(zones.map(({floor,area})=>({floor,area})))}:{})};
    return {stored,keys,patch,file:{...stored.cells,...patch}};
  });
  if (covered.size!==byZone.size) throw failure('Together the drawings must cover all areas on this task.');
  return files;
}

export async function finishTask(tx,state,p,user,file,files=file?[file]:[]) {
  const {task,timer,tasks,project,projectId}=state,id=String(task.cells.designTaskId);
  if (task.cells.status==='Completed'&&text(task.cells.completedFileId)===text(file?.fileId)) return {task:task.cells,wih:timer.cells};
  if (task.cells.status==='Completed') throw failure('This task already has a different completion file.',409);
  const row=timer.cells,timestamp=now(),notes=text(p.notes);
  if (row.sharedSession&&row.status==='In Progress') throw failure('Pause the shared session before completing a task.',409);
  if (!file&&active(row.completionUploadRequired)) throw failure('Completion drawing/file is required before task can be completed.');
  const minutes=row.status==='In Progress'&&row.startAt?Math.max(0,Math.round((Date.parse(timestamp)-Date.parse(row.startAt))/60000)||0):0;
  if (minutes) await insertRecord(tx,'work_log',{workLogId:await nextEntityId(tx,'work_log'),wihId:row.wihId,designTaskId:id,projectId,
    userId:row.assigneeUserId||user.userId,userName:row.assigneeName||actor(user),sessionDate:studioDay(timestamp),
    startAt:row.startAt,endAt:timestamp,minutes,hours:hours(minutes),action:'COMPLETE',notes,createdAt:timestamp,
    ...(task.cells.separateZoneWork?{zoneCoverageJson:task.cells.workflowCoverage}:{})});
  const manual=Number(p.actualHours),total=Number.isFinite(manual)&&manual>0?Math.round(manual*60):(Number(row.totalMinutes)||0)+minutes;
  const fileId=file?.fileId||'',fileIds=files.map(output=>output.fileId);
  const bundle=await updateTimer(tx,task,timer,
    {status:'Completed',completedAt:timestamp,actualHours:hours(total),completedFileId:fileId,completedFileIds:fileIds,remarks:notes||task.cells.remarks||'',updatedAt:timestamp,updatedBy:actor(user)},
    {status:'Completed',stopAt:timestamp,currentSessionMinutes:0,totalMinutes:total,completionFileId:fileId,completionFileIds:fileIds,notes:notes||row.notes||'',updatedAt:timestamp});
  await syncTaskDashboard(tx,projectId,id,'Completed',timestamp,user);
  await unlockSuccessors(tx,tasks,projectId,id,timestamp);
  if (!task.cells.parentDesignTaskId&&/lighting layout|wiring drawings|rcp\/flr\/cir/i.test(String(task.cells.parentTask||task.cells.taskType||''))) {
    await syncDocumentation(await loadDrawingWork(tx,project.cells,user));
  }
  await writeActivity(tx,user,'COMPLETE','DesignTask',id,projectId,task.cells,{...task.cells,status:'Completed'});
  return bundle;
}

function inlineBytes(value) {
  if (typeof value!=='string'||value.length>4*1024*1024||!/^[A-Za-z0-9+/]+={0,2}$/.test(value)) throw failure('Use a valid drawing upload under 3 MB.');
  const bytes=Buffer.from(value,'base64');
  if (!bytes.length||bytes.toString('base64').replace(/=+$/,'')!==value.replace(/=+$/,'')) throw failure('Invalid drawing upload.');
  return bytes;
}

export async function completeTask(p,{user,database=db,files=client,env=process.env}) {
  const id=text(p.designTaskId);
  if (!id) throw failure('designTaskId is required.');
  let uploaded;
  try {
    return await database.transaction(async tx=>{
      await tx.query("SELECT pg_advisory_xact_lock(hashtext('enlighten_work_timers'))");
      const state=await loadTimer(tx,id,user),{task,project,projectId}=state;
      const {lines,wih,files:outputRows}=await loadDrawingWork(tx,project.cells,user,{readOnly:true});
      if (p.preflight===true) {
        if (state.timer.cells.sharedSession&&state.timer.cells.status==='In Progress') throw failure('Pause the shared session before completing a task.',409);
        const steps=completionChecklist(state,lines,wih,user);
        const output=outputRows.filter(row=>linkedOutput(row,id))
          .sort((a,b)=>text(b.cells.uploadedAt).localeCompare(text(a.cells.uploadedAt)))
          .map(({cells})=>({fileId:cells.fileId,fileName:cells.fileName,uploadedAt:cells.uploadedAt}));
        return {...steps,output};
      }
      if (p.completionDrawings!==undefined&&(!Array.isArray(p.completionDrawings)||p.fileBase64||p.completionFileId)) {
        throw failure('Choose one method for attaching completion drawings.');
      }
      if (task.cells.status==='Completed') {
        const requested=p.completionDrawings?.map(entry=>text(entry?.fileId))||(p.completionFileId?[text(p.completionFileId)]:[]);
        const saved=Array.isArray(task.cells.completedFileIds)?task.cells.completedFileIds:
          task.cells.completedFileId?[text(task.cells.completedFileId)]:[];
        if (!p.fileBase64&&requested.length===saved.length&&new Set(requested).size===saved.length&&requested.every(id=>saved.includes(id))) {
          return {task:task.cells,wih:state.timer.cells};
        }
        throw failure('This task already has a different completion file.',409);
      }
      const {checklist,blockers,deferredMeetings}=completionChecklist(state,lines,wih,user);
      if (blockers.length||checklist.some(step=>!Array.isArray(p.completedChecklistIds)||!p.completedChecklistIds.includes(step.id))) {
        throw failure('Complete all workflow subtasks before completing the parent task. Check the completion checklist again.',409);
      }
      assertMeetingNotes(task.cells,text(p.notes));
      const requiresOutput=checklist.some(step=>step.usesDrawing)||deferredMeetings.length>0;
      if (requiresOutput&&!p.completionDrawings?.length&&!p.completionFileId&&!(p.fileBase64&&p.fileName)) throw failure('Attach the completed drawing for this work.');
      const drawingCoverage=requiresOutput?{zoneCoverageJson:JSON.stringify(taskBatchCoverage_(task.cells).map(({floor,area})=>({floor,area})))}:{};
      let file,drawings=[];
      if (p.completionDrawings!==undefined) {
        const rows=await projectChildren(tx,'files',projectId);
        drawings=completionFiles(task.cells,p,rows);
        for (const drawing of drawings) await updateRecord(tx,'files',drawing.stored.record_id,drawing.patch);
        file=drawings[0].file;
      } else if (p.fileBase64&&p.fileName) {
        const name=text(p.fileName),mimeType=text(p.mimeType)||'application/octet-stream';
        if (!name||name.length>250||!/^[\w.+-]+\/[\w.+-]+$/.test(mimeType)) throw failure('Invalid drawing filename or MIME type.');
        const bytes=inlineBytes(p.fileBase64),meta=validMetadata(task.cells,p);
        const root=await previewProjectFolder(project.cells,files,env);
        const folders=await files.findFolders(root,['Output','02 Design Output']);
        const target=folders[0]?.id||await files.getOrCreateFolder(root,'Output');
        uploaded=await files.upload(target,{name,mimeType,bytes});
        file={fileId:await nextEntityId(tx,'files'),projectId,linkedEntityType:'Design Task',linkedEntityId:id,folderCategory:'Output',
          fileName:name,mimeType,driveFileId:uploaded.id,driveUrl:uploaded.webViewLink||'https://drive.google.com/file/d/'+encodeURIComponent(uploaded.id)+'/view',
          drawingType:task.cells.taskType,...meta,...drawingCoverage,revisionNo:text(p.revisionNo),direction:'Output',uploadedAt:now(),uploadedBy:actor(user)};
        await insertRecord(tx,'files',file);
      } else if (p.completionFileId) {
        const saved=outputFile(await projectChildren(tx,'files',projectId),text(p.completionFileId),[id]);
        file=saved.cells;
        if (p.fileName||requiresOutput) {
          const patch={...validMetadata(task.cells,{...p,fileName:p.fileName||file.fileName}),...drawingCoverage,drawingType:task.cells.taskType,revisionNo:text(p.revisionNo)||file.revisionNo||''};
          await updateRecord(tx,'files',saved.record_id,patch);
          file={...file,...patch};
        }
      }
      for (const step of checklist) {
        const stepState=await loadTimer(tx,step.id,user);
        assertCompletable(stepState,'',[]);
        const stepZones=taskBatchCoverage_(stepState.task.cells).map(zoneKey);
        const supporting=step.usesDrawing?(drawings.length?
          drawings.filter(drawing=>stepZones.some(key=>drawing.keys.has(key))).map(drawing=>drawing.file):[file]):[];
        await finishTask(tx,stepState,{},user,supporting[0],supporting);
      }
      return finishTask(tx,checklist.length?await loadTimer(tx,id,user):state,p,user,file,drawings.length?drawings.map(drawing=>drawing.file):undefined);
    });
  } catch(error) {
    if (uploaded) await files.trash(uploaded.id).catch(()=>{});
    throw error;
  }
}

export async function completeDashboardWork(p,{user,database=db}) {
  const projectId=text(p.projectId),fileId=text(p.completionFileId);
  if (!projectId||!fileId||!Array.isArray(p.taskIds)||!p.taskIds.length||p.taskIds.length>50) throw failure('Select up to 50 drawing tasks and an Output drawing.');
  const ids=[...new Set(p.taskIds.map(text))];
  return database.transaction(async tx=>{
    await tx.query("SELECT pg_advisory_xact_lock(hashtext('enlighten_work_timers'))");
    const items=[];
    for (const id of ids) {
      const item=await loadTimer(tx,id,user),coverage=taskBatchCoverage_(item.task.cells);
      if (item.projectId!==projectId||item.task.cells.taskCategory==='Meeting'||!coverage.length) throw failure('Select drawing tasks linked to a floor and area in this project.');
      if (active(item.project.cells.completed)||text(item.project.cells.projectStatus).toLowerCase()==='completed') throw failure('The project is completed.',409);
      items.push({...item,coverage});
    }
    const rows=await projectChildren(tx,'files',projectId);
    const anchorId=text(rows.find(row=>String(row.cells.fileId)===fileId)?.cells.linkedEntityId);
    const saved=outputFile(rows,fileId,anchorId?[anchorId]:[]);
    const anchor=items.find(item=>String(item.task.cells.designTaskId)===anchorId)||await loadTimer(tx,anchorId,user);
    const primary=anchor.task.cells,stage=dashboardDrawingStage(primary);
    if (anchor.projectId!==projectId||!stage||primary.taskCategory==='Meeting'||
        items.some(item=>dashboardDrawingStage(item.task.cells)!==stage)) throw failure('Choose an Output drawing for the same work type in this project.',409);
    const allowed=new Map(items.flatMap(item=>item.coverage.map(area=>[zoneKey(area),area])));
    if (p.coverage!==undefined&&(!Array.isArray(p.coverage)||!p.coverage.length||p.coverage.some(area=>
      !area||typeof area.floor!=='string'||typeof area.area!=='string'||!allowed.has(zoneKey(area))))) throw failure('Select valid zones for these drawing tasks.');
    const selected=new Set(p.coverage?p.coverage.map(zoneKey):allowed.keys());
    if (items.some(item=>!item.coverage.some(area=>selected.has(zoneKey(area))))) throw failure('Each selected task must cover a selected zone.');

    const links=new Map(dashboardOutputLinks(saved.cells).map(link=>[link.taskId,link.coverage]));
    for (const item of items) {
      const taskId=String(item.task.cells.designTaskId);
      const prior=links.get(taskId)||[];
      const combined=new Map(prior.map(zone=>[zoneKey(zone),zone]));
      for (const {floor,area} of item.coverage) if (selected.has(zoneKey({floor,area}))) combined.set(zoneKey({floor,area}),{floor,area});
      links.set(taskId,[...combined.values()]);
    }
    const dashboardWorkCoverage=[...links].map(([taskId,coverage])=>({taskId,coverage}));
    const zones=new Map([...recordedOutputCoverage(saved.cells),...dashboardWorkCoverage.flatMap(link=>link.coverage)].map(zone=>[zoneKey(zone),zone]));
    const covered=[...zones.values()];
    const meta=validMetadata(primary,{fileName:saved.cells.fileName,drawingFloor:[...new Set(covered.map(area=>area.floor))].join(', '),
      drawingArea:[...new Set(covered.map(area=>area.area))].join(', ')});
    const patch={...meta,drawingType:primary.taskType,zoneCoverageJson:JSON.stringify(covered),dashboardWorkCoverage,dashboardRecordedAt:now()};
    const updated={...saved.cells,...patch};
    const outputIndex=dashboardOutputIndex(rows.filter(row=>row!==saved).map(row=>row.cells).concat(updated));
    const completes=items.filter(item=>item.coverage.every(area=>outputIndex.get(String(item.task.cells.designTaskId))?.has(zoneKey(area))));
    const {lines}=p.historical===true?{lines:[]} : await loadDrawingWork(tx,items[0].project.cells,user,{readOnly:true});
    for (const item of completes) {
      const task=item.task.cells;
      if (task.status==='Completed'&&String(task.completedFileId)!==fileId&&
          !(Array.isArray(task.completedFileIds)&&task.completedFileIds.includes(fileId))) throw failure('A selected task was already completed with a different drawing.',409);
      if (task.status!=='Completed'&&p.historical!==true) assertCompletable(item,'',lines);
    }

    await updateRecord(tx,'files',saved.record_id,patch);
    let completed=0;
    for (const item of completes) if (item.task.cells.status!=='Completed') {
      const taskId=String(item.task.cells.designTaskId);
      const coveredBy=item.coverage.map(area=>outputIndex.get(taskId).get(zoneKey(area)));
      const supporting=[...new Map([[fileId,updated],...coveredBy.map(file=>[String(file.fileId),file])]).values()];
      await finishTask(tx,await loadTimer(tx,taskId,user),{},user,updated,supporting);
      completed++;
    }
    return {completed,coveredAreas:selected.size,pending:items.length-completes.length};
  });
}

export async function completeWorkflowChecklist(p,{user,database=db}) {
  if (!Array.isArray(p.taskIds)||!p.taskIds.length||p.taskIds.length>100) throw failure('Select a workflow subtask.');
  const ids=[...new Set(p.taskIds.map(text))],projectId=text(p.projectId);
  return database.transaction(async tx=>{
    await tx.query("SELECT pg_advisory_xact_lock(hashtext('enlighten_work_timers'))");
    const states=[];
    for (const id of ids) {
      const state=await loadTimer(tx,id,user),task=state.task.cells;
      if (state.projectId!==projectId||!task.parentDesignTaskId||task.taskCategory==='Meeting'||
          active(task.completionUploadRequired)||active(state.timer.cells.completionUploadRequired)) {
        throw failure('Finish the required upload or meeting outcome in Tasks.',409);
      }
      if (task.status!=='Completed') assertCompletable(state,'',[]);
      states.push(state);
    }
    for (const state of states) if (state.task.cells.status!=='Completed') {
      await finishTask(tx,await loadTimer(tx,String(state.task.cells.designTaskId),user),{},user);
    }
    return {completed:states.length};
  });
}
