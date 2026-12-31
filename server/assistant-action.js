import {createHmac,timingSafeEqual,createHash} from 'node:crypto';
import {db} from './supabase-db.js';
import {studioMember} from './studio-settings.js';
import {requireProject,visibleProjectIds} from './permissions.js';
import {failure,active,text,projectChildren,insertRecord,nextEntityId,actor,now} from './project-write-storage.js';
import {restrictedWriteGate} from './restricted-writes.js';
import {loadTimer} from './wih-timers.js';
import {completeTask} from './task-completion.js';
import {createDriveAttachments} from './drive-attachments.js';
import {previewProjectFolder} from './drawing-publishing.js';
import {projectCategories} from './project-drive.js';

async function interpret(message,env){
 if(!env.OPENAI_API_KEY)throw failure('Voice instructions need the assistant’s OpenAI connection.',503);
 const properties={action:{type:'string',enum:['attach','attachAndComplete','clarify']},latest:{type:'boolean'}};
 for(const key of ['project','task','folder','drawing'])properties[key]={type:'string'};
 const response=await fetch('https://api.openai.com/v1/responses',{
  method:'POST',headers:{Authorization:'Bearer '+env.OPENAI_API_KEY,'Content-Type':'application/json'},signal:AbortSignal.timeout(25000),
  body:JSON.stringify({model:env.OPENAI_ASSISTANT_CHAT_MODEL||'gpt-5.4-mini',store:false,
   instructions:'Extract a single affirmative instruction in English, Hindi or Hinglish to link a drawing to a task. Only attachAndComplete when also asked to mark complete. For questions, negatives, unrelated or conflicting requests use clarify. Extract only explicit identifying words, no generic words like project, task, drawing or file. Use empty strings for absent details or this task. folder is the specified Google Drive subfolder within Output, or empty for default Output. Preserve other folder names. latest only if latest revision requested.',
   input:message,text:{format:{type:'json_schema',name:'drawing_request',strict:true,schema:{type:'object',properties,required:Object.keys(properties),additionalProperties:false}}}})
 });
 if(!response.ok)throw failure('Could not interpret the instruction. Try again.',502);
 const body=await response.json();
 const result=body.output?.flatMap(o=>o.content||[]).find(c=>c.type==='output_text');
 if(!result)throw failure('Please specify a project, task and drawing.');
 return JSON.parse(result.text);
}

const norm=s=>text(s).toLowerCase().replace(/bengaluru/g,'bangalore').replace(/[^\p{L}\p{M}\d]+/gu,' ').trim();
const matches=(label,q)=>!norm(q)||norm(q).split(' ').every(part=>(' '+norm(label)+' ').includes(' '+part+' '));
const conflict=()=>failure('The task or drawing changed. Review the instruction again.',409);
const fingerprint=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const revision=/\b(?:rev(?:ision)?|r)\s*(\d+)\b/i;
export function latestSheet(rows){
 const parsed=rows.map(r=>{const name=norm(r.name),rev=name.match(revision);
 return {r,key:r.path+'/'+name.replace(revision,'').trim(),rev:rev?Number(rev[1]):null}});
 if(new Set(parsed.map(x=>x.key)).size!==1)return rows;
 const numbered=parsed.every(x=>x.rev!==null);
 if(!numbered&&parsed.some(x=>x.rev!==null))return rows;
 const value=x=>numbered?x.rev:Date.parse(x.r.modifiedTime);
 const max=Math.max(...parsed.map(value));
 return parsed.filter(x=>value(x)===max).map(x=>x.r);
}
async function search(project,files,env,intent){
 const root=await previewProjectFolder(project,files,env);
 const queue=(await files.findFolders(root,projectCategories.Output)).map(f=>({id:f.id,path:f.name||'Output'}));
 const results=[];
 let pages=0;
 while(queue.length){
  const {id,path,pageToken}=queue.shift();
  if(++pages>50)throw failure('Too many folders to check safely. Use the project Drive view.');
  const page=await files.children(id,{pageToken});
  if(page.nextPageToken)queue.push({id,path,pageToken:page.nextPageToken});
  for(const f of page.files){
   if(f.trashed||!f.parents?.includes(id))continue;
   if(f.mimeType==='application/vnd.google-apps.folder'){queue.push({id:f.id,path:path+'/'+f.name});continue}
   if(f.mimeType?.startsWith('application/vnd.google-apps.')||!/[.](pdf|dwg|dxf|png|jpe?g)$/i.test(f.name)||!(Number(f.size)>0))continue;
   if(matches('Output '+path,intent.folder)&&matches(f.name,intent.drawing)){
    results.push({id:f.id,path,name:f.name,mimeType:f.mimeType,size:f.size,modifiedTime:f.modifiedTime,parent:id});
   }
  }
 }
 return intent.latest?latestSheet(results):results;
}
function sign(secret,data){
 return createHmac('sha256',secret).update('susie-drawing-v1:'+data).digest('base64url');
}
function open(token,secret,uid){
 const [data,sig,...rest]=String(token).split('.');
 const expected=sign(secret,data);
 if(rest.length||!sig||Buffer.byteLength(sig)!==expected.length||!timingSafeEqual(Buffer.from(expected),Buffer.from(sig)))throw failure('Invalid review.',403);
 const plan=JSON.parse(Buffer.from(data,'base64url').toString());
 if(plan.uid!==uid||plan.expires<Date.now())throw failure('Review expired. Please start again.',403);
 return plan;
}
function choose(rows,key,query,plan){
 const selected=plan.picks[key];
 const pool=selected?rows.filter(r=>r.id===selected):rows.filter(r=>matches(r.label,query));
 if(selected&&pool.length!==1)throw conflict();
 if(!rows.length)throw failure(key==='drawing'?'No matching drawing in this project’s Output folder. Check the name and folder.':'No available '+key+' found.');
 if(pool.length===1)return pool[0];
 const options=pool.length?pool:rows;
 if(options.length>100)throw failure('Please give a more specific '+key+' name.');
 return {field:key,choices:options.map(({id,label})=>({id,label}))};
}
export async function assistantAction(p,{user,database=db,env=process.env,files=createDriveAttachments({env}),parse=interpret}){
 const uid=studioMember(user),secret=env.ENLIGHTEN_PROXY_SECRET;
 if(!/^(admin|user)$/i.test(user.appAccess)||!secret||restrictedWriteGate('completeTask',{},env))throw failure('Task updates unavailable.',403);
 const confirming=p.command==='confirm';
 let plan;
 if(p.command==='review'){
  const message=text(p.message);
  if(!message||message.length>4000)throw failure('Enter one drawing instruction.');
  const intent=await parse(message,env);
  if(!['attach','attachAndComplete'].includes(intent.action))throw failure('Ask me to attach a drawing to a task. Say “mark complete” too if needed.');
  plan={uid,intent,picks:{},expires:Date.now()+600000};
 }else{
  plan=open(p.token,secret,uid);
  if(confirming){if(!plan.digest)throw failure('Review required.',403)}
  else if(p.command==='choose'&&plan.field&&plan.options.includes(p.id)){
   plan.picks[plan.field]=p.id;
   delete plan.options;delete plan.field;
  }else throw failure('Review required.',403);
 }
 function issue(result){
  if(confirming)throw conflict();
  if(result.field){plan.field=result.field;plan.options=result.choices.map(c=>c.id)}
  const data=Buffer.from(JSON.stringify(plan)).toString('base64url');
  return {...result,token:data+'.'+sign(secret,data)};
 }
 const {intent,picks}=plan,finish=intent.action==='attachAndComplete';
 const projects=await database.rows("SELECT cells FROM enlighten_operational.projects WHERE ($1::text[] IS NULL OR cells->>'projectId'=ANY($1))",[visibleProjectIds(user)]);
 const project=choose(projects.map(({cells:c})=>({id:text(c.projectId),label:[c.projectNo,c.projectName].filter(Boolean).join(' · '),cells:c})),'project',intent.project,plan);
 if(project.field)return issue(project);
 const projectId=picks.project=project.id;
 requireProject(user,projectId,{write:true});
 const tasks=await database.rows("SELECT cells FROM enlighten_operational.design_tasks WHERE cells->>'projectId'=$1",[projectId]);
 const task=choose(tasks.map(r=>r.cells).filter(t=>t.designTaskId&&!t.mergedIntoTaskId&&!active(t.trashed)&&!active(t.coverageWithdrawn))
 .map(t=>({id:text(t.designTaskId),label:[t.taskType,t.floor,t.area,t.assigneeName,t.status,t.designTaskId].filter(Boolean).join(' · '),cells:t})),'task',intent.task,plan);
 if(task.field)return issue(task);
 const designTaskId=picks.task=task.id;
 if(task.cells.status==='Completed')throw failure('Already completed. No changes made.',409);
 async function check(ctx){
  const steps=await completeTask({designTaskId,preflight:true},ctx);
  if(finish&&(steps.blockers.length||steps.checklist.length||steps.deferredMeetings.length))throw failure('Open the task to review its required workflow steps before completion.',409);
 }
 if(!confirming)await check({user,database,files,env});
 const drawings=await search(project.cells,files,env,intent);
 const drawing=choose(drawings.map(f=>({id:f.id,label:f.path+'/'+f.name+' · modified '+f.modifiedTime+' · '+f.size+' bytes · '+f.id.slice(-6),file:f})),'drawing','',plan);
 if(drawing.field)return issue(drawing);
 picks.drawing=drawing.id;
 const f=drawing.file;
 const digest=fingerprint([project.cells.driveFolderId,project.label,task.cells,f]);
 if(!confirming){
  plan.digest=digest;
  return issue({project:project.label,task:task.label,drawing:drawing.label,driveId:f.id,finish});
 }
 if(plan.digest!==digest)throw conflict();
 return database.transaction(async tx=>{
  await tx.query("SELECT pg_advisory_xact_lock(hashtext('enlighten_work_timers'))");
  const state=await loadTimer(tx,designTaskId,user);
  if(state.projectId!==projectId||state.project.cells.driveFolderId!==project.cells.driveFolderId||fingerprint(state.task.cells)!==fingerprint(task.cells))throw conflict();
  const ctx={user,env,files,database:{transaction:fn=>fn(tx)}};
  await check(ctx);
  const links=(await projectChildren(tx,'files',projectId)).map(row=>row.cells)
   .filter(c=>c.driveFileId===f.id&&!active(c.trashed)&&!c.trashedAt&&c.direction==='Output'&&text(c.linkedEntityId)===designTaskId&&c.linkedEntityType==='Design Task');
  if(links.length>1||links.length&&links[0].fileName!==f.name)throw conflict();
  const fileId=links[0]?.fileId||await nextEntityId(tx,'files');
  if(!links.length)await insertRecord(tx,'files',{fileId,projectId,linkedEntityType:'Design Task',linkedEntityId:designTaskId,
   folderCategory:'Output',direction:'Output',fileName:f.name,mimeType:f.mimeType,driveFileId:f.id,
   driveUrl:'https://drive.google.com/file/d/'+encodeURIComponent(f.id)+'/view',drawingType:task.cells.taskType,
   revisionNo:norm(f.name).match(revision)?.[1]||'',uploadedAt:now(),uploadedBy:actor(user)});
  if(finish)await completeTask({designTaskId,completionFileId:fileId},ctx);
  return {done:true,message:project.label+' · '+task.cells.taskType+' — '+f.name+(links.length?' already linked':' attached')+(finish?' and task completed.':'.')};
 });
}
