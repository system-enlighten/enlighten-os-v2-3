import React,{useEffect,useState} from 'react';
import {VendorSchedulePortal} from './VendorSchedule.jsx';

const selectedInvitation=()=>/^#vendor-schedule=([a-f0-9-]+)$/i.exec(window.location.hash)?.[1]||'';

export default function PartnerWorkspace({request}){
 const [selected,setSelected]=useState(selectedInvitation);
 const [invitations,setInvitations]=useState(null),[error,setError]=useState(''),[attempt,setAttempt]=useState(0);
 useEffect(()=>{
  const read=()=>setSelected(selectedInvitation());
  window.addEventListener('hashchange',read);
  return ()=>window.removeEventListener('hashchange',read);
 },[]);
 useEffect(()=>{
  if(selected)return;
  let active=true;
  setError('');setInvitations(null);
  request('getPartnerInvitations',{},'POST').then(rows=>{
   if(!Array.isArray(rows))throw Error('Could not load invitations.');
   if(active)setInvitations(rows);
  }).catch(error=>{if(active)setError(error.message);});
  return ()=>{active=false;};
 },[request,selected,attempt]);

 if(selected)return <>
  <div className="partner-workspace partner-workspace-back"><a href="/partner">All invitations</a></div>
  <VendorSchedulePortal key={selected} request={request} invitationId={selected}/>
 </>;
 return <main className="partner-workspace">
  <h1>Partner workspace</h1>
  <h2>Luminaire schedule invitations</h2>
  {error?<p role="alert">{error} <button type="button" onClick={()=>setAttempt(n=>n+1)}>Retry</button></p>:
   invitations?invitations.length?<ul>{invitations.map(invite=><li key={invite.id}>
    <a href={`/partner#vendor-schedule=${encodeURIComponent(invite.id)}`}>{invite.project}</a>
    <span>{invite.status==='draft'?'Not started':invite.status}</span>
   </li>)}</ul>:<p>No active invitations for this Google account.</p>:<p role="status">Loading invitations…</p>}
 </main>;
}
