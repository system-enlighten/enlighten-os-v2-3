import {requireProject} from './permissions.js';
import {db} from './supabase-db.js';
import {studioMember} from './studio-settings.js';
import {failure,active,text} from './project-write-storage.js';

export function workIndex(tasks,files,uid){
 const drawings=files.filter(f=>!active(f.trashed)&&!f.trashedAt&&['Output','Received','Sent','Base'].includes(f.direction)&&f.fileName).map(f=>({
   id:f.fileId,name:f.fileName,code:f.drawingCode,revision:f.revisionNo,folder:f.direction,date:text(f.uploadedAt).slice(0,10),
   taskId:f.linkedEntityType==='Design Task'?text(f.linkedEntityId):'',
   url:/^[A-Za-z0-9_-]{10,200}$/.test(f.driveFileId||'')?'https://drive.google.com/open?id='+f.driveFileId:''
 })).sort((a,b)=>b.date.localeCompare(a.date));
 const work=tasks.filter(t=>!t.mergedIntoTaskId&&!active(t.coverageWithdrawn)&&!active(t.trashed)&&t.designTaskId).map(t=>({
   id:text(t.designTaskId),name:[t.taskType,t.floor,t.area].filter(Boolean).join(' · ')||t.designTaskId,
   owner:t.assigneeName,own:text(t.assigneeUserId)===uid,status:t.status||'Check status',
   output:[...new Set([t.completedFileId,...(Array.isArray(t.completedFileIds)?t.completedFileIds:[])].filter(Boolean))]
 }));
 return {work,drawings}
}
export async function assistantProject(p,{user,database=db}){
 const uid=studioMember(user),id=text(p.projectId);
 if(!/^(admin|user)$/i.test(user.appAccess))throw failure('Staff access required.',403);
 requireProject(user,id);
 return database.transaction(async tx=>{
 const [project]=await tx.rows("SELECT cells->>'projectName' name FROM enlighten_operational.projects WHERE cells->>'projectId'=$1",[id]);
 if(!project)throw failure('Project unavailable.',404);
 const read=async table=>(await tx.rows("SELECT cells FROM enlighten_operational."+table+" WHERE cells->>'projectId'=$1",[id])).map(r=>r.cells);
 return {name:project.name,...workIndex(await read('design_tasks'),await read('files'),uid)}
 },{readOnly:true})
}
