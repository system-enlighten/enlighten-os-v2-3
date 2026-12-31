import React,{useState} from 'react';
import {findings,firmKey} from './prospects.mjs';
export default function Prospects({row,request}){
 const [edit,set]=useState(null),[busy,wait]=useState(false),[error,warn]=useState(''),[saved,mark]=useState([]);
 const list=findings(row.draft);
 async function save(e){
 e.preventDefault();const fields=Object.fromEntries(new FormData(e.currentTarget));
 wait(true);warn('');
 try{
 const data=await request('getMarketingWorkspace',{},'POST');
 const match=data.records.find(r=>r.kind==='Relationship'&&[r.title,r.organisation].some(v=>firmKey(v)===firmKey(fields.title)));
 if(match)throw Error('Already listed under Relationships as '+match.title+'. Edit that record to update the follow-up.');
 await request('saveMarketingRecord',{...fields,kind:'Relationship',createId:edit.id,prospectStage:'To verify'},'POST');
 mark(v=>[...v,edit.name]);set(null)
 }catch(e){warn(e.message)}finally{wait(false)}
 }
 return <section><h3>Prospects</h3>
 {list.map((r,i)=><div className="ed-line" key={i}><strong>{r.name}</strong>{saved.includes(r.name)?<span>Saved to Prospects</span>:<button disabled={busy} onClick={()=>{warn('');set({...r,id:crypto.randomUUID()})}}>Add to Prospects</button>}</div>)}
 <button disabled={busy} onClick={()=>{warn('');set({name:'',notes:'',id:crypto.randomUUID()})}}>Add another prospect</button>
 {edit&&<form key={edit.id} onSubmit={save}><fieldset disabled={busy}>
 <p>Check the source and confirm who will follow up. Saving shares this record with Marketing.</p>
 <div className="ed-bar"><label>Firm <input name="title" required defaultValue={edit.name}/></label>
 <label>Owner <input name="owner" required defaultValue="Priyanka"/></label>
 <label>Follow up by <input name="nextDate" required type="date"/></label></div>
 <label>Research and next action<textarea name="notes" maxLength={4000} defaultValue={edit.notes}/></label>
 <select name="sourceUrl" aria-label="Research source"><option value="">Choose a source if available</option>{row.sources?.map(s=><option key={s.url} value={s.url}>{s.title}</option>)}</select>
 <button className="ed-primary">Save prospect</button> <button type="button" onClick={()=>set(null)}>Cancel</button>
 {error&&<p role="alert">{error}</p>}</fieldset></form>}
 {!!saved.length&&<p role="status">Open Marketing → Prospects to manage follow-ups.</p>}</section>
}
