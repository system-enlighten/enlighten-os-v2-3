import React,{useState} from 'react';

export default function AttendanceReopen({busy,onReopen,buttonClassName}){
 const [editing,setEditing]=useState(false),[reason,setReason]=useState('');
 if(!editing)return <button type="button" className={buttonClassName} disabled={busy} onClick={()=>setEditing(true)}>Reopen day</button>;
 return <form className="attendance-reopen" onSubmit={event=>{
  event.preventDefault();
  if(!busy&&reason.trim())onReopen(reason.trim());
 }}>
  <label>Reason for reopening<input autoFocus required maxLength={250} disabled={busy} value={reason}
    onChange={event=>setReason(event.target.value)}/></label>
  <div>
   <button type="button" disabled={busy} onClick={()=>{setEditing(false);setReason('');}}>Cancel</button>
   <button type="submit" className={buttonClassName} disabled={busy||!reason.trim()}>{busy?'Reopening…':'Confirm reopen'}</button>
  </div>
 </form>;
}
