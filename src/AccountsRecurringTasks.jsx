import React,{useEffect,useState} from 'react';
import {accountsReportText,bankNames,formatAccountsMoney} from './accounts-task-summary.mjs';
import './AccountsRecurringTasks.css';

const dates=new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const formatDate=value=>value?dates.format(new Date(value+'T00:00:00Z')):'—';
const sessionTime=new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'});
const range=(from,to)=>from===to?formatDate(from):formatDate(from)+' – '+formatDate(to);

export function ReconciliationSummary({rows,onNavigate}){
 return <ul className="accounts-period-list">{rows.map(row=><li key={row.bank}>
  <div><strong>{bankNames[row.bank]||row.bank}</strong>
   <p>{row.count?`Pending ${range(row.from,row.to)} · ${row.count} ${row.count===1?'line':'lines'}`:
    row.latest?'All imported lines reconciled':'Statement import pending'}</p>
   {row.latest&&<small>Statement imported through {formatDate(row.latest)}</small>}
  </div>
  {onNavigate&&<button type="button" onClick={()=>onNavigate('Banking',row.bank)}>Open reconciliation</button>}
 </li>)}</ul>;
}

function ReminderSettings({data,onSave,onClose,busy,error}){
 const [form,setForm]=useState(data.settings);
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
   <p>Set the reminder and due day in the month after each return period.</p>
   {form.gst.map((row,index)=><fieldset key={index} className="accounts-period-gst">
    <legend>GST schedule {index+1}</legend>
    <label>GSTIN <input required maxLength={15} value={row.gstin} onChange={event=>setGst(index,{gstin:event.target.value.toUpperCase()})}/></label>
    <label>Task <select value={row.kind} onChange={event=>setGst(index,{kind:event.target.value})}><option value="3b">GSTR-3B filing</option><option value="2b">GSTR-2B review</option></select></label>
    <label>Frequency <select value={row.frequency} onChange={event=>setGst(index,{frequency:event.target.value})}><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option></select></label>
    <label>Reminder day <input required type="number" min="1" max="31" value={row.remindDay} onChange={event=>setGst(index,{remindDay:event.target.value})}/></label>
    <label>Due day <input required type="number" min="1" max="31" value={row.dueDay} onChange={event=>setGst(index,{dueDay:event.target.value})}/></label>
    <button type="button" onClick={()=>field('gst',form.gst.filter((_,i)=>i!==index))}>Remove schedule</button>
   </fieldset>)}
   <button type="button" onClick={()=>field('gst',[...form.gst,{gstin:'',kind:'3b',frequency:'monthly',remindDay:'',dueDay:''}])}>Add GST reminder</button>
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

export default function AccountsRecurringTasks({request,user,onNavigate}){
 const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [settings,setSettings]=useState(false),[review,setReview]=useState(null),[notice,setNotice]=useState('');
 const readOnly=/^viewer$/i.test(user?.appAccess);
 const canRun=task=>!readOnly&&(!task.ownerId||task.ownerId===String(user?.userId)||/^admin$/i.test(user?.appAccess));
 const fetchWorkspace=()=>request('getAccountsTasks',{},'POST');
 useEffect(()=>{
  let live=true;
  fetchWorkspace().then(value=>{if(live)setData(value);}).catch(error=>{if(live)setError(error.message);});
  return()=>{live=false;};
 },[request]);
 async function act(action,fields={}){
  if(busy)return;
  setError('');setNotice('');setBusy(true);
  try{
   const updated=await request('updateAccountsTask',{action,...fields},'POST');
   if(action==='schedule')setSettings(false);
   if(action==='complete'&&updated.kind==='report')setReview({task:updated,report:updated.report});
   else if(action==='complete'||action==='saveDraft')setReview(null);
   else if(action==='share')setReview(current=>({...current,task:{...current.task,sharedAt:updated.sharedAt}}));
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
 const taskRows=items=><ul className="accounts-period-list">{items.map(task=><li key={task.id}>
  <div><strong>{task.title}</strong><p>{range(task.from,task.to)} · {task.status}{task.status!=='Completed'?task.due<data.today?' · Overdue':' · Due '+formatDate(task.due):''}</p>
   {(task.startedAt||task.completedAt)&&<small>{task.completedAt?'Completed ':'Started '}{sessionTime.format(new Date(task.completedAt||task.startedAt))} · IST<br/></small>}
   {(task.ownerName||reminderLabel[task.reminderDelivery])&&<small>{[task.ownerName,reminderLabel[task.reminderDelivery]].filter(Boolean).join(' · ')}</small>}
  </div>
  <div className="accounts-period-actions">
   {task.kind==='payroll'&&<button type="button" onClick={()=>onNavigate('Payroll',task.from.slice(0,7))}>Open payroll</button>}
   {['3b','2b'].includes(task.kind)&&<button type="button" onClick={()=>onNavigate('GST')}>Open GST</button>}
   {canRun(task)&&task.status==='Ready'&&<button type="button" disabled={busy}
     onClick={()=>act('start',{id:task.id})}>Start</button>}
   {canRun(task)&&task.status==='In Progress'&&<button type="button" disabled={busy} onClick={()=>open(task)}>{task.kind==='report'?'Review & complete':'Complete'}</button>}
   {task.kind==='report'&&task.status==='Completed'&&<button type="button" disabled={busy} onClick={()=>open(task)}>View report</button>}
  </div>
 </li>)}</ul>;
 return <section aria-label="Recurring Accounts work" className="accounts-period-work">
  <header><h3>Recurring work</h3>{data?.settings&&<button type="button" disabled={busy} onClick={()=>{setError('');setSettings(value=>!value);}}>Reminder settings</button>}</header>
  {!data&&!error&&<p role="status">Loading recurring tasks…</p>}
  {error&&!settings&&!review&&<p role="alert">{error}</p>}
  {settings&&<ReminderSettings data={data} busy={busy} error={error} onSave={fields=>act('schedule',fields)} onClose={()=>setSettings(false)}/>}
  {data&&<>
   {!data.owner&&<p>Choose an Accounts owner in Reminder settings to enable email reminders.</p>}
   {taskRows(data.tasks.filter(task=>task.status!=='Completed'))}
   <section><h3>Bank reconciliation</h3><ReconciliationSummary rows={data.reconciliation} onNavigate={onNavigate}/>
    {data.warnings.map(warning=><p role="status" key={warning}>{warning}</p>)}
   </section>
   {data.tasks.some(task=>task.status==='Completed')&&<details><summary>Completed periods</summary>{taskRows(data.tasks.filter(task=>task.status==='Completed'))}</details>}
  </>}
  {review&&<TaskReview {...review} key={review.task.id+review.task.status} editable={canRun(review.task)&&review.task.status==='In Progress'}
   busy={busy} error={error} notice={notice} onClose={()=>setReview(null)} onAction={canRun(review.task)?act:null} onCopy={copy} onDownload={download}/>}
 </section>;
}
