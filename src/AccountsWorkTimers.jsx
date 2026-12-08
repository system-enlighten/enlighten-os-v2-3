import React,{useEffect,useState} from 'react';

function displayElapsed(task,now){
 const started=Date.parse(task.timerStartedAt);
 const active=task.status==='In Progress'&&Number.isFinite(started)?Math.max(0,Math.floor((now-started)/1000)):0;
 const seconds=Number(task.workedSeconds||0)+active;
 return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60]
  .map(value=>String(value).padStart(2,'0')).join(':');
}

export default function AccountsWorkTimers({request,readOnly=false}){
 const [tasks,setTasks]=useState([]),[now,setNow]=useState(Date.now);
 const [busy,setBusy]=useState(''),[error,setError]=useState('');
 const running=tasks.some(task=>task.status==='In Progress');
 useEffect(()=>{
  let live=true;
  const read=()=>request('getAccountsWorkTimers',{},'POST').then(rows=>{
   if(live){setTasks(rows);setNow(Date.now());setError('');}
  }).catch(error=>{if(live)setError(error.message);});
  read();
  window.addEventListener('enlighten-attendance-change',read);
  window.addEventListener('focus',read);
  return()=>{
   live=false;
   window.removeEventListener('enlighten-attendance-change',read);
   window.removeEventListener('focus',read);
  };
 },[request]);
 useEffect(()=>{
  if(!running)return;
  const timer=window.setInterval(()=>setNow(Date.now()),1000);
  return()=>window.clearInterval(timer);
 },[running]);
 async function toggle(task){
  if(busy||readOnly)return;
  setBusy(task.id);setError('');
  try{
   const updated=await request('updateAccountsTask',{id:task.id,action:task.status==='Paused'?'resume':'pause'},'POST');
   setTasks(items=>items.map(item=>item.id===updated.id?updated:item).filter(item=>item.status!=='Completed'));
   setNow(Date.now());
  }catch(error){setError(error.message);}
  finally{setBusy('');}
 }
 return <section className="studio-home-attendance accounts-work-timers" aria-label="Accounts work timers">
  <div><p className="studio-home-kicker">Work timer</p>
   {error&&<p role="alert">{error}</p>}
   {!tasks.length&&!error&&<small>Start a recurring item in Tasks to track time.</small>}
  </div>
  {!!tasks.length&&<ul>{tasks.map(task=><li key={task.id}>
   <span>{task.title}{task.status==='Paused'&&<small> · Paused</small>}</span>
   <time aria-label="Elapsed work time">{displayElapsed(task,now)}</time>
   {!readOnly&&<button type="button" aria-label={(task.status==='Paused'?'Resume ':'Pause ')+task.title}
     disabled={!!busy} onClick={()=>toggle(task)}>{task.status==='Paused'?'Resume':'Pause'}</button>}
  </li>)}</ul>}
 </section>;
}
