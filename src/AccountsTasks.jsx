import AccountsTeamPanel from './AccountsTeamPanel.jsx';
import React,{useEffect,useState} from 'react';
import AccountsWorkTimers from './AccountsWorkTimers.jsx';
import AccountsRecurringTasks from './AccountsRecurringTasks.jsx';
import {accountsTaskSessions} from './accounts-task-activity.mjs';

const area='__internal_ops__';
const responsibilities=[
 ['Bank Reconciliation','accc0000-0000-4000-8000-000000000001'],
 ['Monthly Payroll','accc0000-0000-4000-8000-000000000002'],
 ['Client Billing','accc0000-0000-4000-8000-000000000003'],
 ['GST Compliance','accc0000-0000-4000-8000-000000000004'],
];

const money=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'});
const sessionTime=new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'});
const amount=value=>money.format(value/100);
const billingActions={invoice:'Saved',invoiceDispatch:'Marked as sent',receipt:'Recorded payment for'};

function TaskActivity({entries}){
 if(!entries.length)return null;
 return <details className="accounts-task-activity">
  <summary>Work recorded</summary>
  {accountsTaskSessions(entries).map(session=><section key={session.start}>
   <h4>{sessionTime.format(new Date(session.start))}</h4>
   {session.reconciliations.map(range=><p key={range.bank}>
    <strong>{range.bank} · {range.count} {range.count===1?'line':'lines'} reconciled</strong> · Statement dates {range.from}{range.to!==range.from?' to '+range.to:''}
   </p>)}
   {session.payroll.map(run=><p key={run.month}><strong>Payroll · {run.month}</strong> · {run.count} {run.count===1?'salary':'salaries'} · {amount(run.total)} net</p>)}
   <ul>{session.activity.map(entry=>{
    if(entry.kind==='reconciliation')return <li key={entry.id}>{entry.date} · {entry.reference||'Statement line'}{entry.amount!=null?' · '+amount(entry.amount):''}</li>;
    if(entry.kind==='payroll')return <li key={entry.id}>{entry.employee||'Salary'} · {entry.date.slice(0,7)}{entry.gross!=null?' · Gross '+amount(entry.gross):''}{entry.amount!=null?' · Net '+amount(entry.amount):''}</li>;
    if(entry.kind==='gstFiling')return <li key={entry.id}>{[entry.returnType,entry.period,entry.reference].filter(Boolean).join(' · ')}</li>;
    const document=[entry.documentType||'billing document',entry.documentNumber].filter(Boolean).join(' ');
    return <li key={entry.id}>{[billingActions[entry.kind]+' '+document,entry.client,entry.project,entry.amount==null?'':amount(entry.amount)].filter(Boolean).join(' · ')}</li>;
   })}</ul>
  </section>)}
 </details>;
}

export default function AccountsTasks({request,user,onNavigate,team,teamBusy,onTeamChanged}){
 const [tasks,setTasks]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [draft,setDraft]=useState(null),[history,setHistory]=useState({taskIds:[],entries:[]}),[historyError,setHistoryError]=useState('');
 const readOnly=/^viewer$/i.test(user?.appAccess);
 const call=(command,fields={})=>request('assistantWork',{command,...fields},'POST');
 async function load(){const result=await call('list');setTasks(result.tasks);}
 useEffect(()=>{
  if(readOnly)return;
  let live=true;
  const refresh=()=>{
   request('assistantWork',{command:'list'},'POST').then(result=>{if(live)setTasks(result.tasks);}).catch(error=>{if(live)setError(error.message);});
   request('getAccountsTaskActivity',{},'POST').then(result=>{if(live){setHistory(result);setHistoryError('');}}).catch(()=>{if(live)setHistoryError('Work history is currently unavailable.');});
  };
  refresh();
  window.addEventListener('enlighten-attendance-change',refresh);
  window.addEventListener('enlighten-assistant-work',refresh);
  return()=>{
   live=false;
   window.removeEventListener('enlighten-attendance-change',refresh);
   window.removeEventListener('enlighten-assistant-work',refresh);
  };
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
 async function addTask(event){
  event.preventDefault();
  if(busy||!draft?.title.trim())return;
  setBusy(true);setError('');
  try{
   const title=draft.title.trim();
   if(tasks?.some(task=>task.projectId===area&&task.title.toLowerCase()===title.toLowerCase())||
     responsibilities.some(([name])=>name.toLowerCase()===title.toLowerCase()))throw Error('A task with that name already exists.');
   const result=await call('create',{projectId:area,title,narration:'Accounts task',requestId:draft.id});
   setHistory(previous=>({...previous,taskIds:[...previous.taskIds,String(result.id)]}));
   setDraft(null);
   await load();
   window.dispatchEvent(new Event('enlighten-assistant-work'));
  }catch(error){setError(error.message);}
  finally{setBusy(false);}
 }
 const legacyPeriodic=new Set(['Monthly Payroll','GST Compliance']);
 const ownTasks=(tasks||[]).filter(task=>task.projectId===area);
 const defaults=responsibilities.map(([title,requestId])=>({title,requestId,task:ownTasks.find(task=>task.title===title)}))
  .filter(({title,task})=>!legacyPeriodic.has(title)||/progress|paused/i.test(task?.status||''));
 const defaultIds=new Set(defaults.map(row=>row.task?.id).filter(Boolean));
 const custom=ownTasks.filter(task=>history.taskIds.includes(task.id)&&!defaultIds.has(task.id)&&!legacyPeriodic.has(task.title));
 const rows=[...defaults,...custom.map(task=>({title:task.title,requestId:task.id,task}))];
 const representedTasks=new Set(rows.flatMap(row=>row.task?[String(row.task.id)]:[]));
 const assignments=team?.tasks.filter(task=>!representedTasks.has(String(task.id)))||[];
 return <div className="accounts-tasks-board">
  <AccountsWorkTimers request={request} readOnly={readOnly} activeOnly
   manualTasks={ownTasks.filter(task=>task.status==='In Progress')} onPauseManual={task=>update(task.title,task.id,task,'pause')}/>
  <AccountsRecurringTasks request={request} user={user} onNavigate={onNavigate}/>
  <section className="accounts-tasks-panel accounts-tasks-manual" aria-labelledby="accounts-other-tasks">
   <header className="accounts-tasks-panel-header">
    <h2 id="accounts-other-tasks">Other Accounts tasks</h2>
    {!readOnly&&<button type="button" className="accounts-task-primary" disabled={busy||!!draft} onClick={()=>setDraft({id:crypto.randomUUID(),title:''})}>Add task</button>}
   </header>
   {draft&&<form className="accounts-period-form accounts-task-create" onSubmit={addTask}>
    <label>Task name<input required autoFocus maxLength={120} disabled={busy} value={draft.title} onChange={event=>setDraft({...draft,title:event.target.value})}/></label>
    <footer><button type="button" disabled={busy} onClick={()=>setDraft(null)}>Cancel</button>
     <button type="submit" className="accounts-task-primary" disabled={busy}>Save task</button></footer>
   </form>}
   {historyError&&<p className="accounts-task-message" role="status">{historyError}</p>}
   {error&&<div className="accounts-task-message is-warning" role="alert">
    <span>{error}</span><button type="button" disabled={busy} onClick={()=>load().then(()=>setError('')).catch(error=>setError(error.message))}>Refresh tasks</button>
   </div>}
   {!readOnly&&!tasks&&!error&&<p className="accounts-task-message" role="status">Loading other tasks…</p>}
   <ul className="accounts-period-list">
    {rows.map(({title,requestId,task})=>{
     const running=/in progress/i.test(task?.status||''),paused=/paused/i.test(task?.status||'');
     const command=running?'pause':paused?'resume':'start';
     return <li key={requestId}>
      <div><strong>{title}</strong>{tasks&&<p><span className="accounts-task-status" data-status={task?.status||'Ready'}>{task?.status||'Ready'}</span></p>}
       {task&&<TaskActivity entries={history.entries.filter(entry=>entry.taskId===task.id)}/>}
      </div>
      {!readOnly&&<div className="accounts-period-actions">
       <button type="button" className="accounts-task-primary" disabled={busy||!tasks} onClick={()=>update(title,requestId,task,command)}>{running?'Pause':paused?'Resume':'Start task'}</button>
       {(running||paused)&&<button type="button" disabled={busy} onClick={()=>update(title,requestId,task,'stop')}>Stop</button>}
      </div>}
     </li>;
    })}
   </ul>
   {!!tasks?.some(task=>legacyPeriodic.has(task.title)&&history.entries.some(entry=>entry.taskId===task.id))&&<details className="accounts-task-details">
    <summary>Earlier payroll and GST time logs</summary>
    {tasks.filter(task=>legacyPeriodic.has(task.title)).map(task=><section key={task.id}><h3>{task.title}</h3>
     <TaskActivity entries={history.entries.filter(entry=>entry.taskId===task.id)}/></section>)}
   </details>}
  </section>
  <AccountsTeamPanel team={team} teamBusy={teamBusy} assignments={assignments} request={request} onChanged={()=>{
   onTeamChanged?.();
   window.dispatchEvent(new Event('enlighten-assistant-work'));
  }}/>
 </div>;
}
