import React,{useEffect,useState} from 'react';
import {BILLS,COMPANIES,HEADS,KINDS,MODES,missingFields,summaryLine} from '../server/skills/accounts-desk.js';
import './AssistantAccounts.css';

const money=paise=>'₹'+(Number(paise||0)/100).toLocaleString('en-IN');
const statusLabel={review:'With Accounts',posted:'Posted',rejected:'Rejected'};
const newId=()=>crypto.randomUUID();

// Shrink photos before upload so a phone picture stays well under the 3 MB limit.
export async function billDataUrl(file){
 if(!file)return null;
 if(file.type==='application/pdf'){
  if(file.size>3000000)throw Error('Use a PDF below 3 MB, or a photo.');
  return new Promise((ok,fail)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=()=>fail(Error('Could not read the file.'));r.readAsDataURL(file);});
 }
 if(!/^image\//.test(file.type))throw Error('Attach a photo or a PDF of the bill.');
 const bitmap=await createImageBitmap(file),scale=Math.min(1,1600/Math.max(bitmap.width,bitmap.height));
 const canvas=document.createElement('canvas');canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);
 canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
 return canvas.toDataURL('image/jpeg',.8);
}

function EntryFields({entry,onChange,inputStyle}){
 const set=(k,v)=>onChange({...entry,[k]:v});
 const field=(k,label,props={})=><label key={k}>{label}<input style={inputStyle} value={entry[k]||''} onChange={e=>set(k,e.target.value)} {...props}/></label>;
 const choose=(k,label,options)=><label key={k}>{label}<select style={inputStyle} value={entry[k]||''} onChange={e=>set(k,e.target.value)}>
  {!entry[k]&&<option value="">Choose…</option>}{options.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>;
 return <div className="aa-fields">
  {choose('kind','Type',Object.entries(KINDS))}
  {choose('company','Company',COMPANIES.map(c=>[c,c]))}
  {field('amount','Amount (₹)',{inputMode:'decimal'})}
  {field('date','Date',{type:'date'})}
  {choose('mode','Paid by',MODES.map(m=>[m,m]))}
  {field('party',entry.kind==='receipt'?'Received from':'Paid to')}
  {field('person',entry.kind==='float'?'Whose float':'Spent by / for')}
  {(entry.mode==='Cash'||entry.kind==='contra')&&field('holder','Cash with')}
  {choose('head','Head',HEADS.map(h=>[h,h]))}
  {field('project','Project or site')}
  {choose('bill','Bill',BILLS.map(b=>[b,{attached:'Attached',pending:'Pending',none:'Not needed'}[b]]))}
  <label className="aa-wide">Narration<input style={inputStyle} value={entry.narration||''} onChange={e=>set('narration',e.target.value)}/></label>
 </div>;
}

export default function AssistantAccounts({words,setWords,listening,request,assistantName='Assistant',buttonStyle,inputStyle}){
 const [drafts,setDrafts]=useState([]),[history,setHistory]=useState([]),[image,setImage]=useState(null),[fileName,setFileName]=useState('');
 const [busy,setBusy]=useState(false),[note,setNote]=useState(''),[editing,setEditing]=useState(null),[mine,setMine]=useState(null);
 const call=(action,fields={})=>request('assistantAccounts',{action,...fields},'POST');
 const loadMine=async()=>{try{setMine(await call('list'));}catch(e){setMine({error:e.message});}};
 useEffect(()=>{loadMine();},[]);

 const pick=async e=>{const f=e.target.files?.[0];e.target.value='';if(!f)return;
  try{setImage(await billDataUrl(f));setFileName(f.name);setNote('');}catch(x){setNote(x.message);}};
 const plain=({photo,requestId,missing,summary,...entry})=>entry;
 const save=async draft=>{
  const r=await call('save',{requestId:draft.requestId,entry:plain(draft),image:draft.photo||null});
  setDrafts(list=>list.filter(d=>d.requestId!==draft.requestId));
  setHistory(h=>[...h,{who:'assistant',text:'Saved: '+summaryLine(draft)+(r.reviewer?'. Sent to '+r.reviewer+' to check.':'. It is in the Accounts review list.')}]);
 };
 const send=async()=>{
  const message=words.trim();if(!message&&!image)return;
  setBusy(true);setNote('');
  const photo=image;
  try{
   const r=await call('interpret',{message,image:photo,drafts:drafts.map(plain),history:history.slice(-10)});
   const old=drafts;
   const next=r.entries.map((e,i)=>({...e,requestId:old[i]?.requestId||newId(),photo:e.usesAttachment&&photo?photo:old[i]?.photo||null}));
   setHistory(h=>[...h,{who:'me',text:message||'(bill photo)'},{who:'assistant',text:r.reply}]);
   setDrafts(next);setWords('');
   if(photo&&next.some(d=>d.photo===photo)){setImage(null);setFileName('');}
   if(r.save){for(const d of next)if(!missingFields(d).length)await save(d);loadMine();}
  }catch(e){setNote(e.message);}finally{setBusy(false);}
 };
 const confirm=async d=>{setBusy(true);setNote('');try{await save(d.photo||!image?d:{...d,photo:image});if(!d.photo&&image){setImage(null);setFileName('');}loadMine();}catch(e){setNote(e.message);}finally{setBusy(false);}};
 const attach=async(id,e)=>{const f=e.target.files?.[0];e.target.value='';if(!f)return;setBusy(true);
  try{await call('attachBill',{id,image:await billDataUrl(f)});setNote('Bill attached.');loadMine();}catch(x){setNote(x.message);}finally{setBusy(false);}};

 const pending=(mine?.entries||[]).filter(e=>e.bill==='pending'&&e.status!=='rejected');
 return <section className="aa">
  <p className="aa-hint">Tell {assistantName} what was paid or received, the way you would on the phone. For example: “Petrol ₹400 for the scooty, site visit” or “Paid Sharma Electricals ₹18,400 by UPI for profile lights, Retina.”</p>
  <div className="aa-send">
   <label className="aa-attach" style={buttonStyle}>{fileName?'Change bill':'Attach bill'}<input type="file" accept="image/*,application/pdf" onChange={pick}/></label>
   <button type="button" style={buttonStyle} disabled={busy||listening||(!words.trim()&&!image)} onClick={send}>{busy?'Reading…':'Send to '+assistantName}</button>
  </div>
  {fileName&&<p className="aa-file">Bill: {fileName} <button type="button" onClick={()=>{setImage(null);setFileName('');}}>Remove</button></p>}
  {history.length>0&&<div className="aa-log" aria-live="polite">{history.slice(-6).map((h,i)=><p key={i} className={h.who==='me'?'me':''}>{h.text}</p>)}</div>}
  {drafts.map((d,i)=>{const missing=missingFields(d);return <div className="aa-card" key={d.requestId}>
   <p className="aa-line"><strong>{summaryLine({...d,bill:d.photo&&d.bill==='pending'?'attached':d.bill})}</strong>{missing.length>0&&<span className="aa-missing">Needs {missing.join(', ')}</span>}</p>
   {editing===d.requestId&&<EntryFields entry={d} inputStyle={inputStyle} onChange={next=>setDrafts(list=>list.map((x,j)=>j===i?next:x))}/>}
   <div className="aa-actions">
    <button type="button" style={buttonStyle} disabled={busy||missing.length>0} onClick={()=>confirm(d)}>Confirm</button>
    <button type="button" style={buttonStyle} onClick={()=>setEditing(editing===d.requestId?null:d.requestId)}>{editing===d.requestId?'Done editing':'Edit'}</button>
    <button type="button" style={buttonStyle} onClick={()=>setDrafts(list=>list.filter(x=>x.requestId!==d.requestId))}>Discard</button>
   </div></div>;})}
  {drafts.length===0&&<button type="button" className="aa-manual" onClick={()=>{const d={kind:'expense',company:'',date:new Date(Date.now()+19800000).toISOString().slice(0,10),amount:'',mode:'',party:'',head:'',person:'',holder:'',project:'',narration:'',bill:'pending',usesAttachment:false,photo:null,requestId:newId()};setDrafts([d]);setEditing(d.requestId);}}>Add an entry by hand</button>}
  {note&&<p role="status" className="aa-note">{note}</p>}
  <details className="aa-mine" onToggle={e=>{if(e.currentTarget.open)loadMine();}}>
   <summary>Your entries{pending.length?` · ${pending.length} bill${pending.length>1?'s':''} to collect`:''}</summary>
   {mine?.error&&<p>{mine.error}</p>}
   {mine?.summary?.floats?.length>0&&<p className="aa-floats">{mine.summary.floats.map(f=><span key={f.person}>{f.person}'s float: <strong>{money(f.paise)}</strong></span>)}</p>}
   {(mine?.entries||[]).slice(0,30).map(e=><div className="aa-row" key={e.id}>
    <span>{e.date.slice(5).split('-').reverse().join('/')}</span>
    <span>{summaryLine({...e,amount:String(e.amountPaise/100)})}</span>
    <span className={'aa-tag '+e.status}>{statusLabel[e.status]}</span>
    {e.bill==='pending'&&e.status!=='rejected'&&<label className="aa-attach small">Attach bill<input type="file" accept="image/*,application/pdf" disabled={busy} onChange={x=>attach(e.id,x)}/></label>}
    {e.status==='rejected'&&e.reviewNote&&<span className="aa-reason">{e.reviewNote}</span>}
   </div>)}
   {mine&&!mine.error&&!(mine.entries||[]).length&&<p>Nothing logged yet.</p>}
  </details>
 </section>;
}
