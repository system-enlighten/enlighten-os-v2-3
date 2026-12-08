import React,{useEffect,useState} from 'react';
import './AttendancePunchCorrections.css';

const labels={checkIn:'Check-in',checkOut:'Check-out'};
const states={requested:'With Accounts',submitted:'Awaiting admin approval',returned:'Returned for correction',
 approved:'Approved',closed:'Covered by attendance records'};

export default function AttendancePunchCorrections({request,mode,month='',employeeId=''}){
 const [data,setData]=useState(null),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [ownMonth,setOwnMonth]=useState('');
 const period=mode==='own'?ownMonth:month;
 const [draft,setDraft]=useState(null),[busy,setBusy]=useState(false),[revision,reload]=useState(0);
 const scope=JSON.stringify([mode,period,employeeId]);
 const current=data?.scope===scope?data.result:null;
 useEffect(()=>{
  let live=true;
  request('attendancePunchCorrections',{action:'list',mode,month:period,employeeId},'POST').then(result=>{
   if(live)setData({scope,result});
  }).catch(error=>{if(live)setError(error.message);});
  return()=>{live=false;};
 },[request,mode,period,employeeId,scope,revision]);
 useEffect(()=>{
  const refresh=()=>reload(value=>value+1);
  window.addEventListener('enlighten-attendance-change',refresh);
  window.addEventListener('focus',refresh);
  const timer=window.setInterval(()=>{if(!document.hidden)refresh();},60000);
  return()=>{
   window.removeEventListener('enlighten-attendance-change',refresh);
   window.removeEventListener('focus',refresh);
   window.clearInterval(timer);
  };
 },[]);
 async function save(action,row,fields){
  if(busy)return;
  setBusy(true);setError('');setNotice('');
  try{
   await request('attendancePunchCorrections',{action,employeeId:row.employeeId,date:row.date,version:row.version,...fields},'POST');
   setDraft(null);
   if(action==='explain')setOwnMonth(row.date.slice(0,7));
   setNotice({explain:'Reason sent to Accounts.',submit:'Correction sent for admin approval.',
    approve:'Correction approved and applied.',return:'Correction returned to Accounts.',close:'Request closed.'}[action]);
   window.dispatchEvent(new Event('enlighten-attendance-change'));
  }catch(error){setError(error.message);reload(value=>value+1);}
  finally{setBusy(false);}
 }
 const own=mode==='own',admin=mode==='admin',rows=current?.requests||[],prompts=current?.prompts||[];
 const editing=draft?.scope===scope?draft:null;
 const open=(action,row={})=>{setError('');setNotice('');setDraft({scope,action,row,
  date:row.date||'',reason:row.reason||'',times:Object.fromEntries((row.missing||[]).map(key=>[key,row.times?.[key]||row.suggested?.[key]||''])),reviewNote:''});};
 if(!current&&!error||admin&&!rows.length&&!error&&!notice)return null;
 const pending=own?prompts.length:rows.filter(row=>admin||['requested','returned'].includes(row.status)).length;
 return <details className="punch-corrections">
  <summary>{admin?'Missed punch approvals':'Missed punches'}{pending>0?' · '+pending:''}</summary>
  {error&&<p role="alert">{error}</p>}
  {notice&&<p role="status">{notice}</p>}
  {own&&current?.editable&&<div className="punch-correction-actions">
   <button type="button" disabled={busy} onClick={()=>open('explain')}>Report a missed punch</button>
  </div>}
  {own&&prompts.map(row=><div className="punch-correction-row" key={row.date}>
   <span><strong>{row.date}</strong> · Missing machine {row.missing.map(key=>labels[key].toLowerCase()).join(' and ')}</span>
   {current.editable&&<button type="button" disabled={busy} onClick={()=>open('explain',row)}>Enter reason</button>}
  </div>)}
  {rows.map(row=><div className="punch-correction-row" key={row.id}>
   <div><strong>{row.employeeName?row.employeeName+' · ':''}{row.date}</strong> · {states[row.status]}
    <small>{row.reason}</small>
    {row.times&&<small>{Object.entries(row.times).map(([key,value])=>labels[key]+' '+value).join(' · ')} IST</small>}
    {row.reviewNote&&<small>{row.reviewNote}</small>}
   </div>
   {current.editable&&<div className="punch-correction-actions">
    {own&&row.status==='requested'&&<button type="button" disabled={busy} onClick={()=>open('explain',row)}>Edit reason</button>}
    {current.canPrepare&&['requested','returned'].includes(row.status)&&!row.covered&&<button type="button" disabled={busy} onClick={()=>open('submit',row)}>Edit punches</button>}
    {mode==='accounts'&&row.covered&&['requested','submitted','returned'].includes(row.status)&&
     <button type="button" disabled={busy} onClick={()=>save('close',row)}>Close covered request</button>}
    {admin&&<><button type="button" disabled={busy} onClick={()=>save('approve',row)}>Approve</button>
     <button type="button" disabled={busy} onClick={()=>open('return',row)}>Return</button></>}
   </div>}
  </div>)}
  {!own&&!rows.length&&!error&&<p>No requests for review.</p>}
  {editing&&<form className="punch-correction-form" onSubmit={event=>{
   event.preventDefault();
   if(editing.action==='explain')save('explain',{...editing.row,date:editing.date},{reason:editing.reason});
   else if(editing.action==='submit')save('submit',editing.row,{times:editing.times});
   else save('return',editing.row,{reviewNote:editing.reviewNote});
  }}>
   {editing.action==='explain'&&<>
    <label>Date <input type="date" required readOnly={!!editing.row.version||!!editing.row.date} value={editing.date}
     onChange={event=>setDraft({...editing,date:event.target.value})}/></label>
    <label>Why did you miss the punch? <textarea required maxLength={500} value={editing.reason}
     onChange={event=>setDraft({...editing,reason:event.target.value})}/></label>
   </>}
   {editing.action==='submit'&&editing.row.missing.map(key=><label key={key}>{labels[key]} (IST)
    <input type="time" required value={editing.times[key]||''} onChange={event=>setDraft({...editing,times:{...editing.times,[key]:event.target.value}})}/>
   </label>)}
   {editing.action==='return'&&<label>Reason for returning the request <textarea required maxLength={500} value={editing.reviewNote}
    onChange={event=>setDraft({...editing,reviewNote:event.target.value})}/></label>}
   <div className="punch-correction-actions">
    <button disabled={busy}>{editing.action==='explain'?'Send reason':editing.action==='submit'?'Send for approval':'Return to Accounts'}</button>
    <button type="button" disabled={busy} onClick={()=>setDraft(null)}>Cancel</button>
   </div>
  </form>}
 </details>;
}
