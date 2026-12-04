import {drawingEligibleTaskViews_,drawingReceiptMetadata_,taskBatchCoverage_} from './drawing-rules.js';
import {active,actor,failure,insertRecord,insertReturning,nextEntityId,projectChildren,text,updateRecord,writeActivity} from './project-write-storage.js';

const areaKey=area=>JSON.stringify([text(area.floor).toLowerCase(),text(area.area).toLowerCase()]);
const splitCoverage=areas=>({floor:'',area:'',workflowCoverage:JSON.stringify(areas),separateZoneWork:true});

export async function splitSelectedAreas(tx,state,requested,user,timestamp,predecessors) {
  const {task,timer,projectId,tasks}=state,original=task.cells,oldId=String(original.designTaskId);
  if (!Array.isArray(requested)||!requested.length||requested.length>200||
      requested.some(area=>!area||typeof area.floor!=='string'||typeof area.area!=='string'||!text(area.floor)||!text(area.area))) {
    throw failure('Select at least one floor and area.');
  }
  if (original.mergedIntoTaskId||active(original.coverageWithdrawn)) throw failure('The task areas changed. Refresh Work in Hand.',409);
  if (String(original.assigneeUserId)!==String(user.userId)||String(timer.cells.assigneeUserId)!==String(user.userId)) {
    throw failure('Only the assigned team member can start selected areas.',403);
  }
  if (!['Ready','Not Started','Paused'].includes(timer.cells.status)||original.status==='Completed') {
    throw failure('Pause the task before changing the areas to log.',409);
  }
  const all=taskBatchCoverage_(original),keys=new Set(requested.map(areaKey));
  const selected=all.filter(area=>keys.has(areaKey(area)));
  if (keys.size!==requested.length||selected.length!==keys.size) throw failure('The selected areas changed. Refresh Work in Hand.',409);
  if (selected.length===all.length) return state;
  if (original.parentDesignTaskId||original.revisionOf) {
    throw failure('Select areas on the main work task.',409);
  }

  const [drawings,files,dashboard]=await Promise.all(['drawing_register','files','design_dashboard'].map(table=>projectChildren(tx,table,projectId)));
  const receipts=drawingReceiptMetadata_(drawings.map(row=>row.cells),files.map(row=>row.cells));
  const [eligible]=drawingEligibleTaskViews_([{...original,...splitCoverage(selected),status:'Ready',startedAt:'',completedAt:''}],
    receipts,dashboard.map(row=>row.cells).filter(row=>active(row.noCeiling)));
  if (!eligible||taskBatchCoverage_(eligible).length!==selected.length) {
    throw failure('At least one selected area needs an eligible received drawing. Refresh the task and select only ready areas.',409);
  }

  const remainder=all.filter(area=>!keys.has(areaKey(area)));
  const children=tasks.filter(({cells})=>String(cells.parentDesignTaskId)===oldId);
  const move=[];
  const shared=new Set(Array.isArray(original.sharedWorkflowStepIds)?original.sharedWorkflowStepIds:[]);
  const preserveWorkflow=Boolean(original.preserveSplitWorkflow||children.length);
  for (const child of children) {
    const zones=taskBatchCoverage_(child.cells);
    if (zones.length&&zones.every(zone=>keys.has(areaKey(zone)))) move.push(child);
    else if (!zones.length||zones.some(zone=>keys.has(areaKey(zone)))) shared.add(String(child.cells.designTaskId));
  }
  const workflow=preserveWorkflow?{preserveSplitWorkflow:true,sharedWorkflowStepIds:[...shared]}:{};
  const sourceFor=areas=>{
    const ids=new Set(areas.flatMap(area=>area.drawingIds));
    for (const source of [original.latestSourceDrawingId,original.sourceDrawingId]) {
      const found=receipts.find(row=>String(row.drawingId)===String(source));
      if (source&&(ids.has(String(source))||found&&areas.some(area=>areaKey(area)===areaKey(found)))) return String(source);
    }
    return [...ids][0]||'';
  };
  const id=await nextEntityId(tx,'design_tasks'),who=actor(user),selectedSource=sourceFor(selected),remainingSource=sourceFor(remainder);
  await updateRecord(tx,'design_tasks',task.record_id,{...splitCoverage(remainder),...workflow,sourceDrawingId:remainingSource,
    latestSourceDrawingId:remainingSource,status:'Not Started',pendingSplitAreas:true,updatedAt:timestamp,updatedBy:who});
  await updateRecord(tx,'wih',timer.record_id,{status:'Not Started',updatedAt:timestamp});
  const next=await insertReturning(tx,'design_tasks',{...original,...splitCoverage(selected),...workflow,designTaskId:id,
    workflowActivationKey:'selected-areas:'+id,sourceDrawingId:selectedSource,latestSourceDrawingId:selectedSource,
    status:'Ready',pendingSplitAreas:false,startedAt:'',pausedAt:'',completedAt:'',actualHours:0,completedFileId:'',sentFileId:'',
    plannedStartDate:'',plannedCompletionDate:'',createdAt:timestamp,createdBy:who,updatedAt:timestamp,updatedBy:who});
  const nextTimer=await insertReturning(tx,'wih',{wihId:await nextEntityId(tx,'wih'),designTaskId:id,projectId,
    assigneeUserId:timer.cells.assigneeUserId,assigneeName:timer.cells.assigneeName,status:'Not Started',
    workDate:'',startAt:'',lastPauseAt:'',stopAt:'',currentSessionMinutes:0,totalMinutes:0,
    completionUploadRequired:timer.cells.completionUploadRequired??original.completionUploadRequired,completionFileId:'',notes:'',updatedAt:timestamp});
  for (const child of move) await updateRecord(tx,'design_tasks',child.record_id,{parentDesignTaskId:id});
  for (const successor of tasks) {
    const {cells}=successor;
    if (cells.status==='Completed'||String(cells.parentDesignTaskId)===oldId||!predecessors(cells).includes(oldId)) continue;
    await updateRecord(tx,'design_tasks',successor.record_id,{predecessorTaskIds:JSON.stringify([...predecessors(cells),id])});
  }
  for (const {record_id,cells} of dashboard) {
    const selectedRow=keys.has(areaKey(cells));
    const patch=Object.fromEntries(Object.entries(cells).filter(([key,value])=>key.endsWith('TaskId')&&String(value)===oldId)
      .map(([key])=>selectedRow?[key,id]:[key.replace(/TaskId$/,'Status'),'Not Started']));
    if (Object.keys(patch).length) await updateRecord(tx,'design_dashboard',record_id,patch);
  }
  const [prior]= (await projectChildren(tx,'wih_plans',projectId)).filter(row=>String(row.cells.designTaskId)===oldId);
  if (prior) {
    await updateRecord(tx,'wih_plans',prior.record_id,{sourceDrawingId:remainingSource||prior.cells.sourceDrawingId});
    await insertRecord(tx,'wih_plans',{...prior.cells,designTaskId:id,sourceDrawingId:selectedSource||prior.cells.sourceDrawingId,
      plannedStart:'',plannedEnd:'',updatedAt:timestamp,updatedBy:who});
  }
  await writeActivity(tx,user,'SPLIT_TASK_AREAS','DesignTask',oldId,projectId,original,{taskId:id,selected,remainder});
  return {...state,task:next,timer:nextTimer,tasks:[...tasks,next]};
}
