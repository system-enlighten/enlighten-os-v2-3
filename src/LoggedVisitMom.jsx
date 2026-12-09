import React,{useEffect,useRef,useState} from 'react';
import {MomPhotoLinks} from './MomPoints.jsx';
import SiteVisitTimeFields from './SiteVisitTimeFields.jsx';
import './LoggedVisitMom.css';

export default function LoggedVisitMom({target,title,request,onClose,onSaved}){
 const dialog=useRef(null);
 const [mom,setMom]=useState(null),[error,setError]=useState(''),[retry,reload]=useState(0);
 const [editing,edit]=useState(false),[busy,setBusy]=useState(false);
 useEffect(()=>{dialog.current?.showModal();},[]);
 useEffect(()=>{
  let live=true;
  request('loggedVisitMom',{...target,action:'read'},'POST').then(result=>{
   if(live)setMom(result);
  }).catch(failure=>{if(live)setError(failure.message);});
  return()=>{live=false;};
 },[target,request,retry]);
 async function submit(event){
  event.preventDefault();
  if(!editing||busy)return;
  setBusy(true);setError('');
  try{
   const changes=mom.points.length?{pointTexts:mom.points.map(({id,text})=>({id,text}))}:{notes:mom.notes};
   const result=await request('loggedVisitMom',{...target,action:'save',version:mom.version,...changes,
    ...(mom.physical?{siteTimes:mom.siteTimes}:{})},'POST');
   onSaved(result);
  }catch(failure){setError(failure.message);}
  finally{setBusy(false);}
 }
 return <dialog ref={dialog} className="logged-visit-mom" aria-label="Logged visit MOM" onCancel={event=>{
  event.preventDefault();if(!busy)onClose();
 }}>
  <form onSubmit={submit}>
   <header><h3>{editing?'Edit visit MOM':'Logged visit MOM'}</h3><p>{title}</p></header>
   {error&&<p role="alert">{error}</p>}
   {!mom&&!error&&<p role="status">Loading visit MOM…</p>}
   {!mom&&error&&<button type="button" onClick={()=>{setError('');reload(value=>value+1);}}>Retry</button>}
   {mom&&<>
    {mom.physical?<SiteVisitTimeFields date={mom.date} value={mom.siteTimes} disabled={busy||!editing}
     onChange={siteTimes=>setMom(previous=>({...previous,siteTimes}))}/>:<p>Visit date · {mom.date}</p>}
    {mom.visitedBy&&<p>Visited by · {mom.visitedBy}</p>}
    {mom.points.length?<ol>{mom.points.map((point,index)=><li key={point.id}>
     {editing?<textarea aria-label={'MOM point '+(index+1)} required rows={2} maxLength={500} disabled={busy}
      value={point.text} onChange={event=>{
       const value=event.target.value;
       setMom(previous=>({...previous,points:previous.points.map(item=>item.id===point.id?{...item,text:value}:item)}));
      }}/>:<p>{point.text}</p>}
     {point.circuit&&<div>Circuit · {point.circuit.label}</div>}
     {point.owner&&<div>Responsible person · {point.owner}</div>}
     {!!point.photos?.length&&<MomPhotoLinks photos={point.photos}/>}
    </li>)}</ol>:editing?<label>Meeting minutes<textarea required rows={7} maxLength={12000} disabled={busy}
     value={mom.notes} onChange={event=>setMom({...mom,notes:event.target.value})}/></label>:<p className="logged-visit-notes">{mom.notes}</p>}
   </>}
   <footer>
    <button type="button" disabled={busy} onClick={onClose}>{editing?'Cancel':'Close'}</button>
    {mom?.canEdit&&(editing?<button key="save" type="submit" disabled={busy}>{busy?'Saving…':'Save changes'}</button>:
     <button key="edit" type="button" onClick={()=>edit(true)}>Edit MOM</button>)}
   </footer>
  </form>
 </dialog>;
}
