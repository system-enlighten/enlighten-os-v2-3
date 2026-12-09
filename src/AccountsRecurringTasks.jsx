import {recurringTimeliness} from './accounts-timeliness.mjs';
import React,{useEffect,useState} from 'react';
import {accountsReportText,bankNames,formatAccountsMoney} from './accounts-task-summary.mjs';
import {BankTiming,RecurringMatrix} from './AccountsTimeliness.jsx';
import './AccountsRecurringTasks.css';
import AccountsCompletionImport from './AccountsCompletionImport.jsx';

const dates=new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const formatDate=value=>{
 const date=new Date(value+'T00:00:00Z');
 return Number.isNaN(date.valueOf())?'—':dates.format(date);
};
const sessionTime=new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'});
const range=(from,to)=>from===to?formatDate(from):formatDate(from)+' – '+formatDate(to);

export function ReconciliationSummary({rows,onNavigate}){
 return <ul className="accounts-period-list">{rows.map(row=><li key={row.bank}>
  <div><strong>{bankNames[row.bank]||row.bank}</strong>
   <p>{row.count?`${row.count.toLocaleString('en-IN')} ${row.count===1?'line':'lines'} pending`:
    row.latest?'All imported lines reconciled':'Statement import pending'}</p>
   {row.count>0&&<small>{range(row.from,row.to)}</small>}
   {row.latest&&<small>Imported through {formatDate(row.latest)}</small>}
  </div>
  {onNavigate&&<button type="button" onClick={()=>onNavigate('Banking',row.bank)}>Open reconciliation</button>}
 </li>)}</ul>;
}

function ReminderSettings({data,onSave,onClose,busy,error}){
 const [form,setForm]=useState(()=>({...data.settings,gst:data.settings.gst.filter(rule=>rule.kind==='2b')}));
 const field=(key,value)=>setForm(previous=>({...previous,[key]:value}));
 const setGst=(index,patch)=>field('gst',form.gst.map((row,i)=>i===index?{...row,...patch}:row));
 return <form className="accounts-period-form" onSubmit={event=>{event.preventDefault();onSave(form);}}>
  <h3>Reminder settings</h3>
  <p>Payroll reminders go out on the 1st. Petty cash and weekly report reminders go out Monday morning, India time.</p>
  <fieldset disabled={busy}>
   <label>Accounts owner <select value={form.ownerId} onChange={event=>field('ownerId',event.target.value)}>
    <option value="">{data.people.owners.length===1?'Use the only active Accounts member':'Select an Accounts owner'}</option>
    {data.people.owners.map(person=><option value={person.id} key={person.id}>{person.name}</option>)}
   </select></label>
   <div className="accounts-period-recipients"><strong>Weekly report recipients</strong>
    {data.people.managers.map(person=><label key={person.id}><input type="checkbox" checked={form.managers.includes(person.id)}
      onChange={event=>field('managers',event.target.checked?[...form.managers,person.id]:form.managers.filter(id=>id!==person.id))}/> {person.name}</label>)}
   </div>
   <h4>GST reminders</h4>
   <p>CMP-08 and GSTR-4 appear in Recurring work with their filing deadlines. Optional GSTR-2B reviews use the dates below.</p>
   {form.gst.map((row,index)=><fieldset key={index} className="accounts-period-gst">
    <legend>GST schedule {index+1}</legend>
    <label>GSTIN <input required maxLength={15} value={row.gstin} onChange={event=>setGst(index,{gstin:event.target.value.toUpperCase()})}/></label>
    <label>Frequency <select value={row.frequency} onChange={event=>setGst(index,{frequency:event.target.value})}><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option></select></label>
    <label>Reminder day <input required type="number" min="1" max="31" value={row.remindDay} onChange={event=>setGst(index,{remindDay:event.target.value})}/></label>
    <label>Due day <input required type="number" min="1" max="31" value={row.dueDay} onChange={event=>setGst(index,{dueDay:event.target.value})}/></label>
    <button type="button" onClick={()=>field('gst',form.gst.filter((_,i)=>i!==index))}>Remove schedule</button>
   </fieldset>)}
   <button type="button" onClick={()=>field('gst',[...form.gst,{gstin:'',kind:'2b',frequency:'monthly',remindDay:'',dueDay:''}])}>Add GSTR-2B review</button>
  </fieldset>
  {error&&<p role="alert">{error}</p>}
  <footer><button type="button" disabled={busy} onClick={onClose}>Cancel</button><button type="submit" disabled={busy}>Save settings</button></footer>
 </form>;
}

function ReportSummary({report}){
 return <>
  <dl className="accounts-period-totals">
   <div><dt>Money received</dt><dd>{formatAccountsMoney(report.incoming)}</dd></div>
   <div><dt>Money spent</dt><dd>{formatAccountsMoney(report.spent)}</dd></div>
   <div><dt>Outstanding client invoices</dt><dd>{formatAccountsMoney(report.receivables.reduce((total,row)=>total+row.balance,0))}</dd></div>
  </dl>
  {!!report.receivables.length&&<div className="accounts-period-table"><table><caption>Client invoices outstanding at week end</caption>
   <thead><tr><th>Invoice</th><th>Client</th><th>Due</th><th>Open amount</th></tr></thead>
   <tbody>{report.receivables.map(row=><tr key={row.id}><td>{row.number||'—'}</td><td>{row.client||'—'}</td>
    <td>{formatDate(row.due)}{row.due<report.to?' · Overdue':''}</td><td>{formatAccountsMoney(row.balance)}</td></tr>)}</tbody>
  </table></div>}
  <h4>Statement reconciliation</h4><ReconciliationSummary rows={report.reconciliation}/>
  {report.warnings?.map(warning=><p role="status" key={warning}>{warning}</p>)}
 </>;
}

function TaskReview({task,report,editable,busy,error,onClose,onAction,onCopy,onDownload,notice}){
 const [notes,setNotes]=useState(report?.notes||task.notes||'');
 const [bills,setBills]=useState(()=>(report?.supplierBills||[]).map(({reference,due,balance})=>({reference,due,amount:(balance/100).toFixed(2)})));
 const patchBill=(index,patch)=>setBills(rows=>rows.map((bill,i)=>i===index?{...bill,...patch}:bill));
 const save=action=>onAction(action,{id:task.id,notes,...(report?{supplierBills:bills}:{})});
 return <div className="task-discussion-overlay"><section className="accounts-period-review" role="dialog" aria-modal="true" aria-label={task.title}
  onKeyDown={event=>{if(event.key==='Escape'&&!busy)onClose();}}>
  <header><h3>{task.title}</h3><p>{range(task.from,task.to)}</p></header>
  {report&&<ReportSummary report={report}/>}
  <form className="accounts-period-form" onSubmit={event=>{event.preventDefault();save('complete');}}>
   {report&&<fieldset disabled={!editable||busy}><legend>Pending supplier bills</legend>
    <p>Add unpaid supplier bills or remaining balances for this week’s report.</p>
    {bills.map((row,index)=><div className="accounts-period-bill" key={index}>
     <label>Supplier / bill reference <input required maxLength={200} value={row.reference} onChange={event=>patchBill(index,{reference:event.target.value})}/></label>
     <label>Open amount (₹) <input required type="number" min="0.01" step="0.01" value={row.amount} onChange={event=>patchBill(index,{amount:event.target.value})}/></label>
     <label>Due date <input type="date" value={row.due} onChange={event=>patchBill(index,{due:event.target.value})}/></label>
     {editable&&<button type="button" onClick={()=>setBills(previous=>previous.filter((_,i)=>index!==i))}>Remove</button>}
    </div>)}
    {editable&&<button type="button" onClick={()=>setBills(previous=>[...previous,{reference:'',amount:'',due:''}])}>Add supplier bill</button>}
   </fieldset>}
   {editable?<label>{task.kind==='petty'?'Cash count, differences and missing receipts':'Notes'} <textarea autoFocus maxLength={4000} value={notes} disabled={busy} onChange={event=>setNotes(event.target.value)}/></label>:
    notes&&<p className="accounts-period-notes">{notes}</p>}
   {error&&<p role="alert">{error}</p>}
   {notice&&<p role="status">{notice}</p>}
   <footer>
    <button type="button" disabled={busy} onClick={onClose}>{editable?'Cancel':'Close'}</button>
    {editable&&report&&<button type="submit" disabled={busy} onClick={event=>{event.preventDefault();if(event.currentTarget.form.reportValidity())save('saveDraft');}}>Save draft</button>}
    {editable&&<button type="submit" disabled={busy}>{report?'Complete report':'Complete task'}</button>}
    {report&&task.status==='Completed'&&<>
     <button type="button" disabled={busy} onClick={()=>onCopy(report)}>Copy report</button>
     <button type="button" disabled={busy} onClick={()=>onDownload(report)}>Download report</button>
    </>}
    {report&&task.status==='Completed'&&!task.sharedAt&&!['uncertain','sending'].includes(task.reportDelivery)&&
     <button type="button" disabled={busy||!onAction} onClick={()=>onAction('share',{id:task.id})}>Email to management</button>}
    {task.sharedAt&&<span>Shared with management</span>}
   </footer>
  </form>
 </section></div>;
}

const reminderLabel={sent:'Reminder sent',failed:'Reminder email failed',sending:'Check email delivery',uncertain:'Check email delivery'};

export default function AccountsRecurringTasks({request,user,onNavigate,kind}){
 const pettyCash=kind==='petty';
 const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [settings,setSettings]=useState(false),[review,setReview]=useState(null),[notice,setNotice]=useState('');
 const [loadError,setLoadError]=useState(false),[loadVersion,setLoadVersion]=useState(0);
 const retry=()=>{setLoadError(false);setLoadVersion(version=>version+1);};
 const readOnly=/^viewer$/i.test(user?.appAccess);
 const canRun=task=>!readOnly&&(!task.ownerId||task.ownerId===String(user?.userId)||/^admin$/i.test(user?.appAccess));
 const fetchWorkspace=()=>request('getAccountsTasks',{},'POST');
 useEffect(()=>{
  let live=true;
  fetchWorkspace().then(value=>{if(live)setData(value);}).catch(()=>{if(live)setLoadError(true);});
  const sync=event=>{
   if(event.detail==='recurring-list')return;
   fetchWorkspace().then(value=>{if(live)setData(value);}).catch(()=>{});
  };
  window.addEventListener('enlighten-accounts-timer',sync);
  window.addEventListener('enlighten-attendance-change',sync);
  return()=>{
   live=false;
   window.removeEventListener('enlighten-accounts-timer',sync);
   window.removeEventListener('enlighten-attendance-change',sync);
  };
 },[request,loadVersion]);
 async function act(action,fields={}){
  if(busy)return;
  setError('');setNotice('');setBusy(true);
  try{
   const updated=await request('updateAccountsTask',{action,...fields},'POST');
   if(action==='schedule')setSettings(false);
   if(action==='complete'&&updated.kind==='report')setReview({task:updated,report:updated.report});
   else if(action==='complete'||action==='saveDraft')setReview(null);
   else if(action==='share')setReview(current=>({...current,task:{...current.task,sharedAt:updated.sharedAt}}));
   if(['start','pause','resume','complete'].includes(action)){
    window.dispatchEvent(new CustomEvent('enlighten-accounts-timer',{detail:'recurring-list'}));
   }
   setData(await fetchWorkspace());
  }catch(error){
   setError(error.message);
   if(action==='share')try{
    const current=await fetchWorkspace();
    setData(current);setReview(review=>review?{...review,task:current.tasks.find(task=>task.id===review.task.id)||review.task}:review);
   }catch{}
  }finally{setBusy(false);}
 }
 async function open(task){
  setError('');setNotice('');
  if(task.kind!=='report'){setReview({task,report:null});return;}
  setBusy(true);
  try{setReview({task,report:await request('updateAccountsTask',{action:'report',id:task.id},'POST')});}
  catch(error){setError(error.message);}finally{setBusy(false);}
 }
 async function copy(report){
  try{await navigator.clipboard.writeText(accountsReportText(report));setNotice('Report copied.');}
  catch{setError('Could not copy. Use Download report to save a text copy.');}
 }
 function download(report){
  const url=URL.createObjectURL(new Blob([accountsReportText(report)],{type:'text/plain;charset=utf-8'}));
  const link=document.createElement('a');link.href=url;link.download=`Accounts-${report.from}-to-${report.to}.txt`;link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 const tasks=(data?.tasks||[]).filter(task=>!kind||task.kind===kind);
 const progressOrder={'In Progress':0,Paused:1,Ready:2};
 const latestUpload=tasks.filter(task=>task.kind==='machine-attendance').map(task=>task.due).sort().at(-1);
 const mondayUploadPriority=task=>task.kind==='machine-attendance'&&task.due===latestUpload?0:1;
 const activeTasks=tasks.filter(task=>task.status!=='Completed')
  .sort((a,b)=>mondayUploadPriority(a)-mondayUploadPriority(b)||progressOrder[a.status]-progressOrder[b.status]||a.due.localeCompare(b.due));
 const pendingPetty=activeTasks.filter(task=>task.kind==='petty');
 const groupedPetty=!pettyCash&&pendingPetty.length>1;
 const visibleTasks=groupedPetty?activeTasks.filter(task=>task.kind!=='petty'):activeTasks;
 const completedTasks=tasks.filter(task=>task.status==='Completed');
 const taskRows=items=><ul className="accounts-period-list">{items.map(task=>{
  const machineUpload=task.kind==='machine-attendance';
  const overdue=recurringTimeliness(task,data.today)==='overdue';
  return <li key={task.id}>
   <div>
    <div className="accounts-task-title"><strong>{task.title}</strong>
     <span className="accounts-task-status" data-status={overdue?'Overdue':task.status}>{task.status==='Ready'&&overdue?'Overdue':task.status}</span>
    </div>
    <p>{range(task.from,task.to)}{task.status!=='Completed'&&<> <span aria-hidden="true">·</span> <span className={overdue?'accounts-task-late':undefined}>Due {formatDate(task.due)}{machineUpload?' · 1:00 PM IST':''}</span></>}</p>
    {(task.startedAt||task.completedAt)&&<small>{task.completedAt?'Completed ':'Started '}{sessionTime.format(new Date(task.completedAt||task.startedAt))} · IST</small>}
    {(task.ownerName||reminderLabel[task.reminderDelivery])&&<small>{[task.ownerName,reminderLabel[task.reminderDelivery]].filter(Boolean).join(' · ')}</small>}
   </div>
   <div className="accounts-period-actions">
    {task.kind==='petty'&&!pettyCash&&<button type="button" onClick={()=>onNavigate('Petty Cash Reconciliation')}>Open petty cash</button>}
    {machineUpload&&<button type="button" onClick={()=>onNavigate('Payroll',{tab:'attendance',month:task.to.slice(0,7)})}>Open Attendance</button>}
    {task.kind==='payroll'&&<button type="button" onClick={()=>onNavigate('Payroll',{tab:'attendance',month:task.from.slice(0,7)})}>Open payroll</button>}
    {['2b','cmp-08','gstr-4'].includes(task.kind)&&<button type="button" onClick={()=>onNavigate('GST')}>Open GST</button>}
    {canRun(task)&&task.status==='Ready'&&<button type="button" className="accounts-task-primary" disabled={busy}
      onClick={()=>act('start',{id:task.id})}>Start</button>}
    {canRun(task)&&['In Progress','Paused'].includes(task.status)&&<button type="button" disabled={busy}
      onClick={()=>act(task.status==='Paused'?'resume':'pause',{id:task.id})}>{task.status==='Paused'?'Resume':'Pause'}</button>}
    {canRun(task)&&['In Progress','Paused'].includes(task.status)&&<button type="button" className="accounts-task-primary" disabled={busy}
      onClick={()=>open(task)}>{task.kind==='report'?'Review & complete':'Complete'}</button>}
    {['petty','report'].includes(task.kind)&&task.status==='Completed'&&<button type="button" disabled={busy} onClick={()=>open(task)}>{task.kind==='petty'?'View reconciliation':'View report'}</button>}
   </div>
  </li>;
 })}</ul>;
 return <>
  <section aria-labelledby="accounts-recurring-title" className="accounts-tasks-panel accounts-period-work">
   <header className="accounts-tasks-panel-header">
    <h2 id="accounts-recurring-title">{pettyCash?'Weekly reconciliation':'Recurring work'}</h2>
    {pettyCash&&<button type="button" onClick={()=>onNavigate('Banking','Cash')}>Open cash book</button>}
    {!pettyCash&&data?.settings&&<button type="button" aria-expanded={settings} disabled={busy}
      onClick={()=>{setError('');setSettings(value=>!value);}}>Reminder settings</button>}
   </header>
   <div className={pettyCash?undefined:'accounts-recurring-scroll'} role={pettyCash?undefined:'region'}
    aria-label={pettyCash?undefined:'Recurring work list'} tabIndex={pettyCash?undefined:0}>
    {!data&&!loadError&&<p className="accounts-task-message" role="status">Loading recurring tasks…</p>}
    {(loadError||data?.setupRequired)&&<div className="accounts-task-message is-warning" role="alert">
     <div><strong>{data?.setupRequired?'Recurring work needs setup':'Recurring work couldn’t load'}</strong>
      {data?.setupRequired&&<p>Ask your workspace administrator to apply the Accounts Tasks database update.</p>}
     </div>
     <button type="button" onClick={retry}>Try again</button>
    </div>}
    {error&&!settings&&!review&&<p className="accounts-task-message is-warning" role="alert">{error}</p>}
    {settings&&<ReminderSettings data={data} busy={busy} error={error} onSave={fields=>act('schedule',fields)} onClose={()=>setSettings(false)}/>}
    {data&&!data.setupRequired&&<>
     {pettyCash&&!readOnly&&<AccountsCompletionImport kind="petty" request={request} onSaved={retry}/>}
     {!data.owner&&<p className="accounts-task-message">Set an Accounts owner to receive reminder emails.</p>}
     {visibleTasks.length>0&&taskRows(visibleTasks)}
     {groupedPetty&&<details className="accounts-task-details">
      <summary>Petty Cash Reconciliation <span>· {pendingPetty.length} pending</span></summary>{taskRows(pendingPetty)}
     </details>}
     {!activeTasks.length&&<p className="accounts-task-message">No recurring tasks open.</p>}
     {!!completedTasks.length&&<details className="accounts-task-details">
      <summary>Completed periods <span>{completedTasks.length}</span></summary>{taskRows(completedTasks)}
     </details>}
    </>}
   </div>
   {review&&<TaskReview {...review} key={review.task.id+review.task.status} editable={canRun(review.task)&&['In Progress','Paused'].includes(review.task.status)}
    busy={busy} error={error} notice={notice} onClose={()=>setReview(null)} onAction={canRun(review.task)?act:null} onCopy={copy} onDownload={download}/>}
  </section>
  {data?.months&&!data.setupRequired&&<RecurringMatrix months={data.months} tasks={[...(data.recurringTiming||[]),...(data.bankCompletion||[])]} today={data.today} kind={kind}/>}
  {!pettyCash&&<section className="accounts-tasks-panel accounts-tasks-bank" aria-labelledby="accounts-bank-title">
   <header className="accounts-tasks-panel-header"><h2 id="accounts-bank-title">Bank reconciliation</h2></header>
   {data?<ReconciliationSummary rows={data.reconciliation} onNavigate={onNavigate}/>:<p className="accounts-task-message">
    {loadError?'Use Banking to check reconciliation.':'Loading statement summary…'}</p>}
   {!data&&loadError&&<div className="accounts-task-message"><button type="button" onClick={()=>onNavigate('Banking')}>Open reconciliation</button></div>}
   {!!data?.warnings.length&&<details className="accounts-task-details"><summary>Journal warnings</summary>
    <ul>{data.warnings.map(warning=><li key={warning}>{warning}</li>)}</ul>
   </details>}
   {data?.months&&<BankTiming months={data.months} banks={data.bankTiming||[]} today={data.today}/>}
  </section>}
 </>;
}
