import React,{useEffect,useRef,useState} from 'react';
import {BILLS,COMPANIES,HEADS,KINDS,MODES,missingFields,summaryLine} from '../server/skills/accounts-desk.js';
import {useContinuousVoice} from './useContinuousVoice.js';
import './AssistantAccounts.css';

const money=paise=>'₹'+(Number(paise||0)/100).toLocaleString('en-IN');
const statusLabel={review:'With Accounts',posted:'Posted',rejected:'Rejected'};
const newId=()=>crypto.randomUUID();
const plain=({photo,requestId,missing,summary,...entry})=>entry;
const shown=d=>summaryLine({...d,bill:d.photo&&d.bill==='pending'?'attached':d.bill});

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
  {field('date','Date',{type:'date'})}
  {field('party',entry.kind==='receipt'?'Received from':'Paid to')}
  {field('person',entry.kind==='float'?'Whose float':'Spent by / for')}
  {(entry.mode==='Cash'||entry.kind==='contra')&&field('holder','Cash with')}
  {choose('head','Head',HEADS.map(h=>[h,h]))}
  {field('project','Project or site')}
  {choose('bill','Bill',BILLS.map(b=>[b,{attached:'Attached',pending:'Pending',none:'Not needed'}[b]]))}
  <label className="aa-wide">Narration<input style={inputStyle} value={entry.narration||''} onChange={e=>set('narration',e.target.value)}/></label>
 </div>;
}

// Tap-to-answer options under each draft, so nobody has to open a form.
function Options({entry,onChange,inputStyle}){
 const set=(k,v)=>onChange({...entry,[k]:v});
 const chips=(k,label,values)=><div className="aa-options" role="group" aria-label={label}><span>{label}</span>
  {values.map(v=><button type="button" key={v} aria-pressed={entry[k]===v} className={entry[k]===v?'on':''} onClick={()=>set(k,v)}>{v}</button>)}</div>;
 return <>
  {chips('company','Company',COMPANIES)}
  {chips('mode','Paid by',MODES)}
  {!Number(String(entry.amount).replace(/,/g,''))&&<label className="aa-options"><span>Amount ₹</span><input style={{...inputStyle,maxWidth:160}} inputMode="decimal" value={entry.amount||''} onChange={e=>set('amount',e.target.value)}/></label>}
  {entry.kind==='float'&&!entry.person&&<label className="aa-options"><span>Whose float</span><input style={{...inputStyle,maxWidth:200}} value={entry.person||''} onChange={e=>set('person',e.target.value)}/></label>}
 </>;
}

export default function AssistantAccounts({request,assistantName='Assistant',buttonStyle,inputStyle}){
 const [drafts,setDrafts]=useState([]),[history,setHistory]=useState([]),[image,setImage]=useState(null),[fileName,setFileName]=useState('');
 const [busy,setBusy]=useState(false),[note,setNote]=useState(''),[editing,setEditing]=useState(null),[mine,setMine]=useState(null),[typed,setTyped]=useState('');
 const state=useRef({drafts:[],history:[],image:null,busy:false,queue:[]});
 state.current.drafts=drafts;state.current.history=history;state.current.image=image;
 const call=(action,fields={})=>request('assistantAccounts',{action,...fields},'POST');
 const loadMine=async()=>{try{setMine(await call('list'));}catch(e){setMine({error:e.message});}};
 useEffect(()=>{loadMine();},[]);
 const logRef=useRef(null);
 useEffect(()=>{const el=logRef.current;if(el)el.scrollTop=el.scrollHeight;},[history]);

 const post=async draft=>{
  const r=await call('save',{requestId:draft.requestId,entry:plain(draft),image:draft.photo||null});
  setDrafts(list=>list.filter(d=>d.requestId!==draft.requestId));
  setHistory(h=>[...h,{who:'assistant',text:'Posted: '+shown(draft)+(r.reviewer?'. '+r.reviewer+' will check it.':'. It is in the Accounts review list.')}]);
 };
 // Words from the mic or the keyboard. While one message is being read, later ones wait their turn.
 const send=async message=>{
  message=String(message||'').trim();
  const s=state.current;
  if(!message&&!s.image)return;
  if(s.busy){s.queue.push(message);return;}
  s.busy=true;setBusy(true);setNote('');
  const photo=s.image;
  setHistory(h=>[...h,{who:'me',text:message||'(bill photo)'}]);
  try{
   const r=await call('interpret',{message,image:photo,drafts:s.drafts.map(plain),history:s.history.slice(-10)});
   const old=s.drafts;
   const next=r.entries.map((e,i)=>({...e,requestId:old[i]?.requestId||newId(),photo:e.usesAttachment&&photo?photo:old[i]?.photo||null}));
   s.drafts=next;setDrafts(next);
   setHistory(h=>[...h,{who:'assistant',text:r.reply}]);
   if(photo&&next.some(d=>d.photo===photo)){s.image=null;setImage(null);setFileName('');}
   if(r.save){for(const d of next)if(!missingFields(d).length)await post(d);loadMine();}
  }catch(e){setNote(e.message);}
  finally{s.busy=false;setBusy(false);const more=s.queue.splice(0).filter(Boolean).join('. ');if(more)send(more);}
 };
 const voice=useContinuousVoice({onUtterance:send});

 const pick=async e=>{const f=e.target.files?.[0];e.target.value='';if(!f)return;
  try{setImage(await billDataUrl(f));setFileName(f.name);setNote('');}catch(x){setNote(x.message);}};
 const confirm=async d=>{setBusy(true);setNote('');
  try{await post(d.photo||!image?d:{...d,photo:image});if(!d.photo&&image){setImage(null);setFileName('');}loadMine();}
  catch(e){setNote(e.message);}finally{setBusy(false);}};
 const attach=async(id,e)=>{const f=e.target.files?.[0];e.target.value='';if(!f)return;setBusy(true);
  try{await call('attachBill',{id,image:await billDataUrl(f)});setNote('Bill attached.');loadMine();}catch(x){setNote(x.message);}finally{setBusy(false);}};
 const update=(i,next)=>setDrafts(list=>list.map((x,j)=>j===i?next:x));

 const pending=(mine?.entries||[]).filter(e=>e.bill==='pending'&&e.status!=='rejected');
 return <section className="aa">
  <div className="aa-mic">
   {voice.supported&&<button type="button" className={'aa-mic-button'+(voice.active?' on':'')} aria-pressed={voice.active}
     aria-label={voice.active?'Stop listening':'Talk to '+assistantName} onClick={voice.toggle}>
    {voice.active?<span className="aa-pulse" aria-hidden="true"/>:<svg aria-hidden="true" width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>}
   </button>}
   <div className="aa-mic-text">
    <strong>{!voice.supported?'Voice input is not available in this browser. Type below.':voice.active?(busy?'Listening · '+assistantName+' is drafting':'Listening · just talk'):'Tap to talk to '+assistantName}</strong>
    <span>{voice.active?(voice.interim||'Say what was paid or received. Pause after each sentence. Tap again to stop.'):'For example: “Petrol 400 for the scooty, site visit”, then “Enlighten”, then “post it”.'}</span>
   </div>
  </div>
  {voice.error&&<p role="alert" className="aa-missing">{voice.error}</p>}

  {history.length>0&&<div className="aa-log" ref={logRef} aria-live="polite">{history.slice(-8).map((h,i)=><p key={i} className={h.who==='me'?'me':''}>{h.text}</p>)}</div>}

  {drafts.map((d,i)=>{const missing=missingFields(d);return <div className="aa-card" key={d.requestId}>
   <p className="aa-kicker">Draft{drafts.length>1?' '+(i+1):''} · {KINDS[d.kind]}</p>
   <p className="aa-line"><strong>{shown(d)}</strong></p>
   <Options entry={d} inputStyle={inputStyle} onChange={next=>update(i,next)}/>
   {editing===d.requestId&&<EntryFields entry={d} inputStyle={inputStyle} onChange={next=>update(i,next)}/>}
   <div className="aa-actions">
    <button type="button" className="aa-post" disabled={busy||missing.length>0} onClick={()=>confirm(d)}>{missing.length?'Needs '+missing.join(', '):'Post'}</button>
    <button type="button" style={buttonStyle} onClick={()=>setEditing(editing===d.requestId?null:d.requestId)}>{editing===d.requestId?'Fewer details':'More details'}</button>
    <button type="button" style={buttonStyle} onClick={()=>setDrafts(list=>list.filter(x=>x.requestId!==d.requestId))}>Discard</button>
   </div></div>;})}

  <form className="aa-send" onSubmit={e=>{e.preventDefault();const t=typed;setTyped('');send(t);}}>
   <input style={{...inputStyle,flex:'1 1 200px'}} placeholder="Or type here" value={typed} onChange={e=>setTyped(e.target.value)} aria-label={'Type to '+assistantName}/>
   <button type="submit" style={buttonStyle} disabled={!typed.trim()&&!image}>Send</button>
   <label className="aa-attach" style={buttonStyle}>{fileName?'Change bill':'Attach bill'}<input type="file" accept="image/*,application/pdf" onChange={pick}/></label>
  </form>
  {fileName&&<p className="aa-file">Bill: {fileName}. {assistantName} reads it with your next sentence. <button type="button" onClick={()=>{setImage(null);setFileName('');}}>Remove</button></p>}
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
