import {db} from './supabase-db.js';
import {dashboardReceiptCovers} from '../src/dashboard-received-upload.js';
import {classifyDrawing,dashboardEntry,drawingRule,loadDrawingWork,resolveReceivedCoverage,scopeSharedReceipt} from './drawing-classification.js';
import {taskBatchCoverage_} from './drawing-rules.js';
import {requireProject} from './permissions.js';
import {active,failure,insertReturning,nextEntityId,now,projectChildren,projectRow,text,updateRecord,writeActivity} from './project-write-storage.js';
import {normalizeType} from './received-edit.js';
import {finishTask} from './task-completion.js';
import {dashboardOutputIndex,dashboardOutputLinks} from '../src/dashboard-output-coverage.mjs';
import {loadTimer,syncTaskDashboard} from './wih-timers.js';

const label=value=>text(value).toLowerCase();
const areaKey=area=>JSON.stringify([label(area?.floor),label(area?.area)]);
const received=row=>active(row.classified)&&!active(row.trashed)&&label(row.direction||'Received')==='received';
const output=row=>row.direction==='Output'&&!active(row.trashed);

function outputCoverage(file) {
  try {
    const rows=JSON.parse(file.zoneCoverageJson||'[]');
    if (Array.isArray(rows)&&rows.length) return rows;
  } catch {}
  return file.floor&&file.area&&!String(file.floor).includes(',')&&!String(file.area).includes(',')?
    [{floor:file.floor,area:file.area}]:[];
}

async function changeReceived(state,id,coverage,confirmed,zones) {
  const {tx,project,user,files,tasks,wih,dashboard,master,lines}=state,projectId=project.projectId;
  const register=await projectChildren(tx,'drawing_register',projectId);
  const base=register.find(row=>String(row.cells.drawingId)===id)?.cells;
  if (!base||!received(base)||!base.driveFileId) throw failure('Choose a classified received drawing.',404);
  const type=normalizeType(base.drawingType);
  const matching=register.filter(({cells})=>received(cells)&&normalizeType(cells.drawingType)===type);
  const revisions=matching.filter(({cells})=>cells.driveFileId===base.driveFileId&&text(cells.revisionNo)===text(base.revisionNo));
  const before=revisions.map(({cells})=>({...cells}));
  const selected=zone=>coverage.some(area=>dashboardReceiptCovers(area,zone));
  const isCovered=(receipts,zone)=>receipts.some(row=>dashboardReceiptCovers(row,zone));
  const removed=[],narrowed=[];
  for (const entry of revisions) {
    const covered=zones.filter(zone=>dashboardReceiptCovers(entry.cells,zone));
    const remaining=covered.filter(selected);
    if (!remaining.length) removed.push(entry);
    else if (remaining.length<covered.length) narrowed.push({entry,remaining});
  }
  const removedIds=new Set(removed.map(({cells})=>String(cells.drawingId)));
  const narrowedByEntry=new Map(narrowed.map(({entry,remaining})=>[entry,remaining]));
  const keep=matching.filter(({cells})=>!removedIds.has(String(cells.drawingId))).flatMap(entry=>
    narrowedByEntry.has(entry)?narrowedByEntry.get(entry):[entry.cells]);
  const removedZones=zones.filter(zone=>isCovered(before,zone)&&!isCovered(keep,zone)&&!selected(zone));
  const remainingReceipts=new Set([...keep,...coverage].map(areaKey));
  const affectedAreas=new Set(before.map(areaKey).filter(key=>!remainingReceipts.has(key)));
  const available=tasks.filter(({cells})=>!active(cells.coverageWithdrawn)&&!cells.mergedIntoTaskId);
  const roots=new Map(available.map(({cells})=>[String(cells.designTaskId),cells]));
  const timers=new Map(wih.map(({cells})=>[String(cells.designTaskId),cells]));
  const affected=available.filter(({cells})=>normalizeType((roots.get(String(cells.parentDesignTaskId))||cells).dependencyDrawingType)===type&&
    taskBatchCoverage_(cells).some(area=>affectedAreas.has(areaKey(area))));
  const isRunning=value=>/in.progress|running/i.test(text(value));
  if (affected.some(({cells})=>isRunning(cells.status)||isRunning(timers.get(String(cells.designTaskId))?.status))) {
    throw failure('Pause active drawing tasks before editing coverage.',409);
  }
  if (!confirmed&&affected.some(({cells})=>/completed|progress|paused|done/i.test(text(cells.status))||cells.startedAt||cells.completedAt||
    Number(timers.get(String(cells.designTaskId))?.totalMinutes)>0)) {
    throw failure('Work has started or completed in a removed zone. Confirm coverage correction to retain its recorded time and history.',409);
  }
  for (const {entry,remaining} of narrowed) await scopeSharedReceipt(state,entry,remaining);
  for (const entry of removed) await updateRecord(tx,'drawing_register',entry.record_id,{trashed:true,coverageRemoved:true});
  for (const entry of files.filter(({cells})=>label(cells.direction)==='received'&&removedIds.has(String(cells.linkedEntityId)))) {
    await updateRecord(tx,'files',entry.record_id,{trashed:true,coverageRemoved:true});
  }
  const withdrawn=new Set();
  for (const {record_id,cells} of affected) {
    const remaining=taskBatchCoverage_(cells).filter(area=>!affectedAreas.has(areaKey(area)));
    const patch=remaining.length?{workflowCoverage:JSON.stringify(remaining),
      ...(affectedAreas.has(areaKey(cells))?{floor:remaining[0].floor,area:remaining[0].area}:{})}:{coverageWithdrawn:true};
    if (!remaining.length) withdrawn.add(String(cells.designTaskId));
    await updateRecord(tx,'design_tasks',record_id,patch);
    await writeActivity(tx,user,'EDIT_COVERAGE','DesignTask',cells.designTaskId,projectId,cells,patch);
  }
  const receiptColumn=drawingRule(type,project,master,lines)?.receiptColumn;
  for (const {record_id,cells} of dashboard.filter(({cells})=>affectedAreas.has(areaKey(cells)))) {
    const patch={};
    if (receiptColumn&&!(type==='FC'&&active(cells.noCeiling))) patch[receiptColumn]=false;
    for (const key of Object.keys(cells).filter(key=>key.endsWith('TaskId')&&withdrawn.has(String(cells[key])))) {
      const prefix=key.slice(0,-6);
      Object.assign(patch,{[key]:'',[prefix+'DesignNo']:'',[prefix+'Status']:''});
    }
    if (Object.keys(patch).length) await updateRecord(tx,'design_dashboard',record_id,patch);
  }
  if (receiptColumn) for (const zone of removedZones) {
    if (affectedAreas.has(areaKey(zone))) continue;
    const row=dashboardEntry(dashboard,zone,zones);
    if (type==='FC'&&active(row?.cells.noCeiling)) continue;
    const patch={[receiptColumn]:false};
    if (row) await updateRecord(tx,'design_dashboard',row.record_id,patch);
    else await insertReturning(tx,'design_dashboard',{dashboardRowId:await nextEntityId(tx,'design_dashboard'),
      projectId,floor:zone.floor,area:zone.area,floorZoneId:zone.floorZoneId,...patch});
  }
  const added=zones.filter(zone=>selected(zone)&&!isCovered(before,zone))
    .map(({floor,area,floorZoneId})=>({floor,area,floorZoneId}));
  if (added.length) {
    await classifyDrawing(tx,project,{drawingId:base.drawingId,drawingType:type,coverage:added},user,{allowRemovedSource:true});
  }
  await writeActivity(tx,user,'EDIT_COVERAGE','Drawing',base.drawingId,projectId,before,{coverage});

}

async function changeOutput(state,id,coverage,confirmed) {
  const {tx,project,user,files,tasks}=state,projectId=project.projectId;
  const entry=files.find(({cells})=>String(cells.fileId)===id&&output(cells));
  if (!entry) throw failure('Choose a project output drawing.',404);
  const file=entry.cells,old=outputCoverage(file),keys=new Set(coverage.map(areaKey));
  if (!old.length) throw failure('This older drawing has no saved zone coverage.',409);
  if (!confirmed&&old.some(area=>!keys.has(areaKey(area)))) throw failure('Confirm correction of completed work coverage.',409);
  const available=tasks.filter(({cells})=>!active(cells.coverageWithdrawn)&&!cells.mergedIntoTaskId);
  const savedLinks=Array.isArray(file.dashboardWorkCoverage)?dashboardOutputLinks(file):null;
  const linkedIds=new Set(savedLinks?.map(link=>link.taskId));
  const linked=available.filter(({cells})=>linkedIds.has(String(cells.designTaskId))||String(cells.completedFileId)===id||(Array.isArray(cells.completedFileIds)&&cells.completedFileIds.includes(id))||String(cells.designTaskId)===String(file.linkedEntityId));
  const stage=label(file.drawingType||linked[0]?.cells.taskType);
  const eligible=available.filter(({cells})=>label(cells.taskType)===stage&&cells.taskCategory!=='Meeting');
  const previous=new Set(old.map(areaKey));
  const newZones=coverage.filter(area=>!previous.has(areaKey(area)));
  const eligibleKeys=new Set(eligible.flatMap(({cells})=>taskBatchCoverage_(cells)).map(areaKey));
  if (newZones.some(area=>!eligibleKeys.has(areaKey(area)))) throw failure('Open the corresponding drawing task for newly selected zones first.',409);
  const other=files.filter(({cells})=>output(cells)&&String(cells.fileId)!==id&&label(cells.drawingType)===stage);
  const allKeys=new Set([...keys,...other.flatMap(({cells})=>outputCoverage(cells)).map(areaKey)]);
  const patch={zoneCoverageJson:JSON.stringify(coverage),floor:[...new Set(coverage.map(area=>area.floor))].join(', '),
    area:[...new Set(coverage.map(area=>area.area))].join(', '),coverageCorrected:true};
  if (savedLinks) {
    const workById=new Map(available.map(({cells})=>[String(cells.designTaskId),cells]));
    const linkById=new Map(savedLinks.map(link=>[link.taskId,link.coverage.filter(area=>keys.has(areaKey(area)))]));
    for (const {cells} of eligible) {
      const taskId=String(cells.designTaskId);
      const taskKeys=new Set(taskBatchCoverage_(cells).map(areaKey));
      const additions=newZones.filter(area=>taskKeys.has(areaKey(area)));
      if (additions.length) linkById.set(taskId,[...(linkById.get(taskId)||[]),...additions]);
    }
    patch.dashboardWorkCoverage=[...linkById].filter(([taskId,areas])=>workById.has(taskId)&&areas.length)
      .map(([taskId,coverage])=>({taskId,coverage}));
  }
  const currentFile={...file,...patch};
  const index=savedLinks?dashboardOutputIndex(files.filter(row=>row!==entry).map(row=>row.cells).concat(currentFile)):null;
  await updateRecord(tx,'files',entry.record_id,patch);
  for (const {record_id,cells} of linked.filter(({cells})=>cells.status==='Completed'&&
    taskBatchCoverage_(cells).some(area=>index
      ?!index.get(String(cells.designTaskId))?.has(areaKey(area)):!allKeys.has(areaKey(area))))) {
    const change={status:'Not Started',completedAt:'',completedFileId:'',completedFileIds:[]};
    await updateRecord(tx,'design_tasks',record_id,change);
    const timer=state.wih.find(({cells:work})=>String(work.designTaskId)===String(cells.designTaskId));
    if (timer) await updateRecord(tx,'wih',timer.record_id,{status:'Not Started',completionFileId:'',completionFileIds:[],startAt:'',stopAt:''});
    await syncTaskDashboard(tx,projectId,cells.designTaskId,'Not Started',now(),user);
    await writeActivity(tx,user,'EDIT_COVERAGE','DesignTask',cells.designTaskId,projectId,cells,change);
  }
  for (const {cells} of eligible) {
    const areas=taskBatchCoverage_(cells);
    if (cells.status!=='Completed'&&areas.length&&areas.every(area=>keys.has(areaKey(area)))&&areas.some(area=>!previous.has(areaKey(area)))) {
      await finishTask(tx,await loadTimer(tx,String(cells.designTaskId),user),{},user,{...file,...patch});
    }
  }
  await writeActivity(tx,user,'EDIT_COVERAGE','File',id,projectId,file,patch);
}

export async function editDashboardDrawingCoverage(p,{user,database=db}) {
  const projectId=text(p.projectId),id=text(p.recordId);
  requireProject(user,projectId,{write:true,admin:true});
  if (!['Received','Output'].includes(p.direction)||!id||!Array.isArray(p.coverage)||!p.coverage.length||p.coverage.length>500) {
    throw failure('Choose a received or output drawing and its floor zones.');
  }
  return database.transaction(async tx=>{
    await tx.query("SELECT pg_advisory_xact_lock(hashtext('enlighten_work_timers'))");
    const project=await projectRow(tx,projectId);
    if (!project) throw failure('Project not found.',404);
    if (active(project.cells.completed)||label(project.cells.projectStatus)==='completed') throw failure('The project is completed.',409);
    const zones=(await projectChildren(tx,'floor_zones',projectId)).map(({cells})=>cells).filter(zone=>active(zone.active));
    const state=await loadDrawingWork(tx,project.cells,user);
    if (p.direction==='Received') {
      const coverage=resolveReceivedCoverage(p.coverage,zones);
      if (!coverage.length||coverage.some(area=>!zones.some(zone=>dashboardReceiptCovers(area,zone))))
        throw failure('Select saved floor and zone records.');
      await changeReceived(state,id,coverage,p.confirmWorked===true,zones);
    } else {
      const byKey=new Map(zones.map(zone=>[areaKey(zone),{floor:zone.floor,area:zone.area}]));
      const coverage=[...new Set(p.coverage.map(areaKey))].map(key=>byKey.get(key));
      if (coverage.some(area=>!area)) throw failure('Select saved floor and zone records.');
      await changeOutput(state,id,coverage,p.confirmWorked===true);
    }
    return {saved:true};
  });
}
