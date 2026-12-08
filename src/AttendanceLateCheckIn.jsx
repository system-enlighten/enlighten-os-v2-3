import React,{useState} from 'react';

export default function AttendanceLateCheckIn({arrival,busy,onSubmit,onCancel}){
 const [reason,setReason]=useState('');
 return <form className="attendance-fields" onSubmit={event=>{
  event.preventDefault();
  if(reason.trim()&&!busy)onSubmit(reason.trim());
 }}>
  <p role="alert">Late arrival warning. System check-in after {arrival} AM IST requires a reason.</p>
  <label>Why were you late?<textarea required maxLength={250} value={reason} onChange={event=>setReason(event.target.value)}/></label>
  <button type="submit" className="studio-home-check" disabled={busy||!reason.trim()}>Submit explanation and check in</button>
  <button type="button" disabled={busy} onClick={onCancel}>Cancel</button>
 </form>;
}

export function MachineLateExplanations({pending,request,onResolved}){
 const [reason,setReason]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const punch=pending?.[0];
 if(!punch)return null;
 return <form className="attendance-fields" key={punch.date} onSubmit={async event=>{
  event.preventDefault();
  if(busy||!reason.trim())return;
  setBusy(true);setError('');
  try{
   const result=await request('saveStudioDay',{action:'explainMachineLate',date:punch.date,lateReason:reason.trim()},'POST');
   setReason('');
   onResolved(result.pendingMachineExplanations);
  }catch(error){setError(error.message);}
  finally{setBusy(false);}
 }}>
  <p role="status">Machine late arrival warning for {punch.date} at {punch.checkIn} IST.</p>
  <label>Why were you late?<textarea required maxLength={250} value={reason} onChange={event=>setReason(event.target.value)}/></label>
  {error&&<p role="alert">{error}</p>}
  <button type="submit" disabled={busy||!reason.trim()}>Save explanation</button>
 </form>;
}
