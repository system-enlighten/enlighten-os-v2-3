import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import './AttendancePunchCorrections.css';

const labels={checkIn:'Check-in',checkOut:'Check-out'};
const states={requested:'With Accounts',submitted:'Awaiting admin approval',returned:'Returned for correction',
 approved:'Approved',closed:'Covered by attendance records'};

export function MissedPunchReason({request,employeeId,date,anchor,focusOnOpen,onClose,onSaved,onEnter,onLeave,onInteract}){
 const menu=useRef(null);
 const [record,setRecord]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [kind,setKind]=useState(''),[visitId,setVisitId]=useState(''),[reason,setReason]=useState(''),[times,setTimes]=useState({});
 const inspecting=Boolean(kind);
 useLayoutEffect(()=>{
  const element=menu.current;
  function position(){
   const rect=anchor.getBoundingClientRect();
   const width=element.offsetWidth,height=element.offsetHeight;
   const left=Math.max(8,Math.min(rect.left,window.innerWidth-width-8));
   const below=rect.bottom+4;
   const top=below+height<=window.innerHeight-8?below:Math.max(8,rect.top-height-4);
   element.style.left=left+'px';element.style.top=top+'px';
  }
  position();
  const observer=new ResizeObserver(position);
  observer.observe(element);
  window.addEventListener('resize',position);
  window.addEventListener('scroll',position,true);
  return()=>{
   observer.disconnect();
   window.removeEventListener('resize',position);
   window.removeEventListener('scroll',position,true);
  };
 },[anchor]);
 useLayoutEffect(()=>{
  if(focusOnOpen)menu.current?.querySelector('button')?.focus();
 },[focusOnOpen]);
 useEffect(()=>{
  function dismiss(event){
   if(!busy&&event.key==='Escape'){
    event.preventDefault();onClose();anchor.focus();
   }
  }
  function outside(event){
   if(!busy&&!anchor.contains(event.target)&&!menu.current?.contains(event.target))onClose();
  }
  document.addEventListener('keydown',dismiss);
  document.addEventListener('pointerdown',outside);
  return()=>{
   document.removeEventListener('keydown',dismiss);
   document.removeEventListener('pointerdown',outside);
  };
 },[anchor,busy,onClose]);
 useEffect(()=>{
  if(!inspecting)return;
  let active=true;
  request('attendancePunchCorrections',{action:'options',employeeId,date},'POST').then(data=>{
   if(!active)return;
   setRecord(data);
   setVisitId(data.visits.length===1?data.visits[0].id:'');
   setReason(data.existing?.reason||'');
   setTimes(Object.fromEntries(data.missing.map(field=>[field,data.existing?.times?.[field]||data.suggested[field]||''])));
  }).catch(failure=>{if(active)setError(failure.message);});
  return()=>{active=false;};
 },[request,employeeId,date,inspecting]);
 const editable=record?.editable&&!record.locked&&record.missing.length>0
  &&(!record.existing||['requested','returned'].includes(record.existing.status));
 const visitLabel=visit=>[visit.details,visit.start+'–'+visit.end+' IST'].filter(Boolean).join(' · ');
 async function save(event){
  event.preventDefault();
  if(busy||!editable)return;
  const site=kind==='siteVisit';
  setBusy(true);setError('');
  try{
   const result=await request('attendancePunchCorrections',{action:site?'linkSiteVisit':'recordReason',employeeId,date,
    version:record.existing?.version,reasonType:kind,reason,visitId,...(!site&&record.canPrepare?{times}:{})},'POST');
   onSaved(site?'Site visit linked to attendance.':result.status==='submitted'?'Correction sent for admin approval.':'Reason saved for Accounts review.');
  }catch(failure){setError(failure.message);}
  finally{setBusy(false);}
 }
 const reasons=[['siteVisit','Site visit'],['missed','Missed punch'],['other','Other reason']];
 return createPortal(<section ref={menu} id="attendance-missed-menu" className="punch-corrections missed-punch-menu"
  role="group" aria-label={'Missed punch options for '+date}
  onPointerEnter={onEnter} onPointerLeave={onLeave} onFocusCapture={onInteract}>
  <div className="missed-punch-options">
   {reasons.map(([key,label])=><button key={key} type="button" aria-pressed={kind===key} disabled={busy}
    onClick={()=>{onInteract();setKind(key);}}>{label}</button>)}
  </div>
  {error&&<p role="alert">{error}</p>}
  {inspecting&&!record&&!error&&<p role="status">Checking punches…</p>}
  {record?.linked.length>0&&<p>Linked site visit · {record.linked.map(visitLabel).join(' / ')}</p>}
  {record?.existing&&!editable&&<p>{states[record.existing.status]} · {record.existing.reason}</p>}
  {record?.locked&&<p>This month is locked for review.</p>}
  {record&&!record.missing.length&&!record.linked.length&&<p>The attendance record already covers this date.</p>}
  {editable?<form onSubmit={save} className="punch-correction-form">
   {kind==='siteVisit'&&(record.visits.length?<label>Recorded site visit<select required value={visitId} disabled={busy} onChange={event=>setVisitId(event.target.value)}>
    <option value="">Choose a visit</option>{record.visits.map(visit=><option key={visit.id} value={visit.id}>{visitLabel(visit)}</option>)}
   </select></label>:<p>No timed site visit matches this employee and date. Log the actual times in the visit MOM first.</p>)}
   {kind&&kind!=='siteVisit'&&<>
    <label>Reason details<textarea required maxLength={500} disabled={busy} value={reason} onChange={event=>setReason(event.target.value)}/></label>
    {record.canPrepare&&record.missing.map(field=><label key={field}>{labels[field]} (IST)
     <input type="time" required disabled={busy} value={times[field]||''}
      onChange={event=>setTimes({...times,[field]:event.target.value})}/>
    </label>)}
   </>}
   <div className="punch-correction-actions">
    <button disabled={busy||!kind||kind==='siteVisit'&&!visitId}>{kind==='siteVisit'?'Link site visit':record.canPrepare?'Send for approval':'Save reason'}</button>
   </div>
  </form>:null}
 </section>,document.body);
}

export default function AttendancePunchCorrections({request,mode,month='',employeeId='',lazy=false}){
 const [data,setData]=useState(null),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [ownMonth,setOwnMonth]=useState('');
 const [expanded,setExpanded]=useState(false);
 const enabled=!lazy||expanded;
 const period=mode==='own'?ownMonth:month;
 const [draft,setDraft]=useState(null),[busy,setBusy]=useState(false),[revision,reload]=useState(0);
 const scope=JSON.stringify([mode,period,employeeId]);
 const current=data?.scope===scope?data.result:null;
 useEffect(()=>{
  if(!enabled)return;
  let live=true;
  request('attendancePunchCorrections',{action:'list',mode,month:period,employeeId},'POST').then(result=>{
   if(live)setData({scope,result});
  }).catch(error=>{if(live)setError(error.message);});
  return()=>{live=false;};
 },[request,mode,period,employeeId,scope,revision,enabled]);
 useEffect(()=>{
  if(!enabled)return;
  const refresh=()=>reload(value=>value+1);
  window.addEventListener('enlighten-attendance-change',refresh);
  window.addEventListener('focus',refresh);
  const timer=window.setInterval(()=>{if(!document.hidden)refresh();},60000);
  return()=>{
   window.removeEventListener('enlighten-attendance-change',refresh);
   window.removeEventListener('focus',refresh);
   window.clearInterval(timer);
  };
 },[enabled]);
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
 if(!lazy&&(!current&&!error||admin&&!rows.length&&!error&&!notice))return null;
 const pending=own?prompts.length:rows.filter(row=>admin||['requested','returned'].includes(row.status)).length;
 return <details className="punch-corrections" onToggle={event=>setExpanded(event.currentTarget.open)}>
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
  {enabled&&!current&&!error&&<p role="status">Loading missed punches…</p>}
  {!own&&current&&!rows.length&&!error&&<p>No requests for review.</p>}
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
