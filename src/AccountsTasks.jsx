import React,{useEffect,useState} from 'react';

const area='__internal_ops__';
const responsibilities=[
 ['Bank Reconciliation','accc0000-0000-4000-8000-000000000001'],
 ['Monthly Payroll','accc0000-0000-4000-8000-000000000002'],
 ['Client Billing','accc0000-0000-4000-8000-000000000003'],
 ['GST Compliance','accc0000-0000-4000-8000-000000000004'],
];

export default function AccountsTasks({request,user}){
 const [tasks,setTasks]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const readOnly=/^viewer$/i.test(user?.appAccess);
 const call=(command,fields={})=>request('assistantWork',{command,...fields},'POST');
 async function load(){const result=await call('list');setTasks(result.tasks);}
 useEffect(()=>{
  if(readOnly)return;
  let live=true;
  request('assistantWork',{command:'list'},'POST').then(result=>{if(live)setTasks(result.tasks);}).catch(error=>{if(live)setError(error.message);});
  const refresh=()=>request('assistantWork',{command:'list'},'POST').then(result=>{if(live)setTasks(result.tasks);}).catch(error=>{if(live)setError(error.message);});
  window.addEventListener('enlighten-attendance-change',refresh);
  return()=>{live=false;window.removeEventListener('enlighten-attendance-change',refresh);};
 },[request,readOnly]);
 async function update(title,requestId,task,command){
  if(busy)return;
  setBusy(true);setError('');
  try{
   const id=task?.id||(await call('create',{projectId:area,title,requestId})).id;
   await call(command,{id});
   window.dispatchEvent(new Event('enlighten-assistant-work'));
  }catch(error){setError(error.message);}
  finally{
   try{await load();}catch(error){setError(error.message);}
   setBusy(false);
  }
 }
 return <>
  <h2>Accounts tasks</h2>
  {error&&<p role="alert">{error} <button type="button" disabled={busy} onClick={()=>load().then(()=>setError('')).catch(error=>setError(error.message))}>Refresh tasks</button></p>}
  {responsibilities.map(([title,requestId])=>{
   const task=tasks?.find(task=>task.projectId===area&&task.title===title);
   const running=/in progress/i.test(task?.status||''),paused=/paused/i.test(task?.status||'');
   const command=running?'pause':paused?'resume':'start';
   return <div className="studio-home-task-row" key={requestId}>
    <div><strong>{title}</strong>{tasks&&<p>{task?.status||'Ready'}</p>}</div>
    {!readOnly&&<div className="accounts-actions">
     <button type="button" disabled={busy||!tasks} onClick={()=>update(title,requestId,task,command)}>{running?'Pause':paused?'Resume':'Start task'}</button>
     {(running||paused)&&<button type="button" disabled={busy} onClick={()=>update(title,requestId,task,'stop')}>Stop</button>}
    </div>}
   </div>;
  })}
 </>;
}
