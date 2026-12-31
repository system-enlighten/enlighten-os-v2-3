export function projectSearch(host,request){
 let current=0;
 const add=(p,tag,label='')=>{const n=document.createElement(tag);n.textContent=label;p.append(n);return n};
 const button=(p,label,fn)=>{const b=add(p,'button',label);b.type='button';b.onclick=async()=>{b.disabled=true;try{await fn()}catch(e){add(p,'p',e.message)}finally{b.disabled=false}};return b};
 const projects=add(host,'select');projects.setAttribute('aria-label','Choose project');projects.add(new Option('Choose a project',''));
 const search=add(host,'input');search.placeholder='Filter by task, drawing, floor or owner';search.type='search';
 const results=add(host,'div');results.className='ea-results';
 let data=null,projectId='';
 async function review(task,p){
 const preview=await request('completeTask',{designTaskId:task.id,preflight:true});
 if(!p.isConnected)return;
 if(preview.blockers.length||preview.checklist.length||preview.deferredMeetings.length){add(p,'p','Review required subtasks or meetings in Studio before completing.');return}
 const form=add(p,'section');
 add(form,'strong','Review completion · '+data.name+' · '+task.name+' · '+task.id);
 const output=add(form,'select');output.setAttribute('aria-label','Completion drawing');output.add(new Option('No attachment',''));
 for(const f of preview.output)output.add(new Option(f.fileName,f.fileId));
 const notes=add(form,'textarea');notes.placeholder='Completion notes';notes.maxLength=1500;
 add(form,'p','This will close your task, stop its timer and may unlock subsequent work.');
 button(form,'Cancel',()=>form.remove());
 button(form,'Confirm completion',async()=>{
 if(!form.isConnected)return;
 await request('completeTask',{designTaskId:task.id,notes:notes.value,...(output.value?{completionFileId:output.value}:{})});
 if(form.isConnected)await refresh('Task completed.')
 });
 }
 function file(p,f){
 const label=[f.folder,f.name,f.revision&&'Rev '+f.revision,f.date].filter(Boolean).join(' · ');
 const line=add(p,'div');
 if(f.url){const a=add(line,'a',label);a.href=f.url;a.target='_blank';a.rel='noopener noreferrer'}else add(line,'span',label);
 button(line,'Create review task',()=>{
 const form=add(line,'section'),title=add(form,'input'),requestId=crypto.randomUUID();
 title.value=('Review '+f.name).slice(0,120);title.maxLength=120;
 add(form,'p','Assign to me · '+data.name+' · '+f.name);
 button(form,'Cancel',()=>form.remove());
 button(form,'Confirm new task',async()=>{
 if(!form.isConnected)return;
 const task=await request('assistantWork',{command:'create',requestId,projectId,title:title.value,narration:['Drawing reference',f.id,f.name,f.url].filter(Boolean).join(' · ')});
 if(form.isConnected)await refresh('Created task '+task.id)
 })
 })
 }
 function display(msg=''){
 results.replaceChildren();if(msg)add(results,'p',msg);if(!data)return;
 const q=search.value.trim().toLowerCase(),matches=xs=>xs.filter(Boolean).join(' ').toLowerCase().includes(q);
 const files=data.drawings.filter(f=>matches([f.name,f.code,f.folder,f.revision]));
 const tasks=data.work.filter(t=>matches([t.name,t.id,t.owner,t.status]));
 add(results,'strong',tasks.length+' tasks · '+files.length+' drawings');
 for(const task of tasks){
 const p=add(results,'details');add(p,'summary',[task.name,task.status,task.owner].filter(Boolean).join(' · '));
 p.ontoggle=()=>{if(!p.open||p.children.length>1)return;
 add(p,'p','Task '+task.id);
 const linked=data.drawings.filter(f=>f.taskId===task.id||task.output.includes(f.id));
 for(const f of linked)file(p,f);
 if(!linked.length)add(p,'p','No drawing linked to this task.');
 if(task.own&&!/^(completed|closed|cancelled|done)$/i.test(task.status))button(p,'Review completion',()=>review(task,p))
 }
 }
 const all=add(results,'details');add(all,'summary','Browse matching drawings ('+files.length+')');
 all.ontoggle=()=>{if(all.open&&all.children.length===1)for(const f of files)file(all,f)}
 }
 async function refresh(message){
 const seq=++current;projectId=projects.value;data=null;display(projectId?'Loading project…':'');
 if(!projectId)return;
 try{const d=await request('assistantProject',{projectId});if(seq===current){data=d;display(message)}}catch(e){if(seq===current)display(e.message)}
 }
 projects.onchange=()=>{search.value='';refresh()};search.oninput=()=>display();
 request('employeeOperations',{action:'profile'}).then(r=>{for(const p of r.projects)projects.add(new Option(p.name,p.id))}).catch(e=>display(e.message))
}
