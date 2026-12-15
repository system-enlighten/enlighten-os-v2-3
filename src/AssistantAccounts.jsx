import React,{useEffect,useRef,useState} from 'react';
import {BILLS,COMPANIES,KINDS,MODES,SPENDS,describeEntry,missingFields,rupeesToPaise,summaryLine} from '../server/skills/accounts-desk.js';
import {ConversationLog} from './AssistantChat.jsx';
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

function EntryFields({entry,onChange,paymentHeads,headError,onReloadHeads}){
 const set=(k,v)=>onChange({...entry,[k]:v});
 const field=(k,label,props={})=><label key={k}>{label}<input value={entry[k]||''} onChange={e=>set(k,e.target.value)} {...props}/></label>;
 const choose=(k,label,options)=><label key={k}>{label}<select value={entry[k]||''} onChange={e=>set(k,e.target.value)}>
  {!entry[k]&&<option value="">Choose…</option>}{options.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>;
 return <div className="aa-fields">
  {choose('kind','Type',Object.entries(KINDS))}
  {field('date','Date',{type:'date'})}
  {field('party',entry.kind==='receipt'?'Received from':entry.kind==='contra'?'Moved to':'Paid to')}
  {field('person',entry.kind==='float'?'Whose float':'Spent by / for')}
  {(entry.mode==='Cash'||entry.kind==='contra')&&field('holder',entry.kind==='contra'?'Moved from':'Cash with')}
  <label>Payment head
   <select value={paymentHeads?.includes(entry.head)?entry.head:''} disabled={!paymentHeads} onChange={e=>set('head',e.target.value)}>
    <option value="">{paymentHeads?'Select payment head':headError?'Payment heads unavailable':'Loading payment heads…'}</option>
    {paymentHeads?.map(head=><option key={head} value={head}>{head}</option>)}
   </select>
   {headError&&<button type="button" className="aa-link" onClick={onReloadHeads}>Retry loading payment heads</button>}
  </label>
  {field('project','Project or site')}
  {choose('bill','Bill',BILLS.map(b=>[b,{attached:'Attached',pending:'Pending',none:'Not needed'}[b]]))}
  <label className="aa-wide">Narration<input value={entry.narration||''} onChange={e=>set('narration',e.target.value)}/></label>
 </div>;
}

// Tap-to-answer options under each draft, so nobody has to open a form.
function Options({entry,onChange}){
 const set=(k,v)=>onChange({...entry,[k]:v});
 const chips=(k,label,values)=><div className="aa-options" role="group" aria-label={label}><span>{label}</span>
  <div>{values.map(v=><button type="button" key={v} aria-pressed={entry[k]===v} className={entry[k]===v?'on':''} onClick={()=>set(k,v)}>{v}</button>)}</div></div>;
 return <>
  {chips('company','Company',COMPANIES)}
  {chips('mode',entry.kind==='receipt'?'Received by':entry.kind==='contra'?'Moved as':'Paid by',MODES)}
  {!rupeesToPaise(entry.amount)&&<label className="aa-options"><span>Amount ₹</span><div><input inputMode="decimal" value={entry.amount||''} onChange={e=>set('amount',e.target.value)}/></div></label>}
  {entry.kind==='float'&&!entry.person&&<label className="aa-options"><span>Whose float</span><div><input value={entry.person||''} onChange={e=>set('person',e.target.value)}/></div></label>}
 </>;
}

function DraftCard({draft,index,total,editing,busy,onEdit,onChange,onPost,onDiscard,paymentHeads,headError,onReloadHeads}){
 const missing=missingFields(draft),paise=rupeesToPaise(draft.amount);
 const bill=draft.photo&&draft.bill==='pending'?'attached':draft.bill;
 return <article className="aa-card" aria-label={'Draft '+(index+1)+': '+summaryLine(draft)}>
  <header><span>{total>1?(index+1)+' of '+total+' · ':''}{KINDS[draft.kind]}</span><span>{draft.date.slice(8)+'/'+draft.date.slice(5,7)}</span></header>
  <p className="aa-amount">{paise?'₹'+(paise/100).toLocaleString('en-IN'):'Amount?'}</p>
  <p className="aa-what">{describeEntry(draft)}{SPENDS.includes(draft.kind)&&bill!=='none'?<em className={bill}>{bill==='attached'?'Bill attached':'Bill pending'}</em>:null}</p>
  {draft.narration&&<p className="aa-narration">{draft.narration}</p>}
  <Options entry={draft} onChange={onChange}/>
  {editing&&<EntryFields entry={draft} onChange={onChange} paymentHeads={paymentHeads} headError={headError} onReloadHeads={onReloadHeads}/>}
  <footer>
   <button type="button" className="aa-post" disabled={busy||missing.length>0} onClick={onPost}>{missing.length?'Needs '+missing.join(', '):'Post'}</button>
   <button type="button" className="aa-link" aria-expanded={editing} onClick={onEdit}>{editing?'Hide details':'Details'}</button>
   <button type="button" className="aa-link" onClick={onDiscard}>Discard</button>
  </footer>
 </article>;
}

export default function AssistantAccounts({request,assistantName='Assistant'}){
 const [drafts,setDrafts]=useState([]),[turns,setTurns]=useState([]),[older,setOlder]=useState(null),[loadingHistory,setLoadingHistory]=useState(false),[image,setImage]=useState(null),[fileName,setFileName]=useState('');
 const [busy,setBusy]=useState(false),[note,setNote]=useState(''),[editing,setEditing]=useState(null),[mine,setMine]=useState(null),[typed,setTyped]=useState('');
 const [paymentHeads,setPaymentHeads]=useState(null),[headError,setHeadError]=useState(false);
 const state=useRef({drafts:[],image:null,busy:false,queue:[]});
 state.current.drafts=drafts;state.current.image=image;
 const call=(action,fields={})=>request('assistantAccounts',{action,...fields},'POST');
 const loadMine=async()=>{try{setMine(await call('list'));}catch(e){setMine({error:e.message});}};
 const loadPaymentHeads=async()=>{
  setHeadError(false);
  try{setPaymentHeads((await call('paymentHeads')).paymentHeads);}
  catch{setHeadError(true);}
 };
 const loadHistory=async before=>{
  setLoadingHistory(true);
  try{
   const page=await call('history',{before});
   setTurns(current=>[...page.turns.filter(turn=>!current.some(item=>item.id===turn.id)),...current]);
   setOlder(page.older);
  }catch(e){setNote(e.message);}finally{setLoadingHistory(false);}
 };
 useEffect(()=>{loadMine();loadPaymentHeads();loadHistory();},[]);

 const post=async draft=>{
  const r=await call('save',{requestId:draft.requestId,entry:plain(draft),image:draft.photo||null});
  setDrafts(list=>list.filter(d=>d.requestId!==draft.requestId));
  setNote('Posted: '+shown(draft)+(r.reviewer?'. '+r.reviewer+' will check it.':'. It is in the Accounts review list.'));
 };
 // Words from the mic or the keyboard. While one message is being read, later ones wait their turn.
 const send=async message=>{
  message=String(message||'').trim();
  const s=state.current;
  if(!message&&!s.image)return;
  if(s.busy){s.queue.push(message);return;}
  s.busy=true;setBusy(true);setNote('');
  const photo=s.image;
  try{
   const r=await call('interpret',{message,image:photo,drafts:s.drafts.map(plain)});
   setPaymentHeads(r.paymentHeads);setHeadError(false);
   const old=s.drafts;
   const next=r.entries.map((e,i)=>({...e,requestId:old[i]?.requestId||newId(),photo:e.usesAttachment&&photo?photo:old[i]?.photo||null}));
   s.drafts=next;setDrafts(next);
   if(r.turn)setTurns(current=>current.some(turn=>turn.id===r.turn.id)?current:[...current,r.turn]);
   if(photo&&next.some(d=>d.photo===photo)){s.image=null;setImage(null);setFileName('');}
   if(r.save){for(const d of next)if(!missingFields(d).length)await post(d);loadMine();}
  }catch(e){setNote(e.message);}
  finally{s.busy=false;setBusy(false);const more=s.queue.splice(0).filter(Boolean).join('. ');if(more)send(more);}
 };
 const voice=useContinuousVoice({onUtterance:send,pauseMs:2000});

 const pick=async e=>{const f=e.target.files?.[0];e.target.value='';if(!f)return;
  try{setImage(await billDataUrl(f));setFileName(f.name);setNote('');}catch(x){setNote(x.message);}};
 const confirm=async d=>{setBusy(true);setNote('');
  try{await post(d.photo||!image?d:{...d,photo:image});if(!d.photo&&image){setImage(null);setFileName('');}loadMine();}
  catch(e){setNote(e.message);}finally{setBusy(false);}};
 const attach=async(id,e)=>{const f=e.target.files?.[0];e.target.value='';if(!f)return;setBusy(true);
  try{await call('attachBill',{id,image:await billDataUrl(f)});setNote('Bill attached.');loadMine();}catch(x){setNote(x.message);}finally{setBusy(false);}};
 const update=(i,next)=>setDrafts(list=>list.map((x,j)=>j===i?next:x));

 const postAll=async()=>{setBusy(true);setNote('');
  try{for(const d of drafts.filter(x=>!missingFields(x).length))await post(d);loadMine();}catch(e){setNote(e.message);}finally{setBusy(false);}};
 const ready=drafts.filter(d=>!missingFields(d).length);
 const pending=(mine?.entries||[]).filter(e=>e.bill==='pending'&&e.status!=='rejected');
 const status=!voice.supported?'Voice is not available in this browser':voice.active?(busy?assistantName+' is drafting…':'Listening'):'Tap to talk';
 return <section className="aa">
  <div className={'aa-mic'+(voice.active?' live':'')}>
   {voice.supported&&<button type="button" className="aa-mic-button" aria-pressed={voice.active}
     aria-label={voice.active?'Stop listening':'Talk to '+assistantName} onClick={voice.toggle}>
    {voice.active?<span className="aa-stop" aria-hidden="true"/>:<svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>}
   </button>}
   <div className="aa-mic-text">
    <strong>{status}</strong>
    <span>{voice.active?(voice.interim||'Speak naturally and pause between sentences. Tap again to stop.'):'Say what was paid, received or moved. You can say several things at once.'}</span>
   </div>
  </div>
  {voice.error&&<p role="alert" className="aa-alert">{voice.error}</p>}

  <ConversationLog turns={turns} older={older} onOlder={()=>loadHistory(older)} busy={busy||loadingHistory}/>

  {drafts.length>0&&<div className="aa-drafts">
   <div className="aa-drafts-head"><h3>{drafts.length===1?'Draft':drafts.length+' drafts'}</h3>
    {ready.length>1&&<button type="button" className="aa-post" disabled={busy} onClick={postAll}>Post all {ready.length}</button>}</div>
   {drafts.map((d,i)=><DraftCard key={d.requestId} draft={d} index={i} total={drafts.length} busy={busy} editing={editing===d.requestId}
     paymentHeads={paymentHeads} headError={headError} onReloadHeads={loadPaymentHeads}
     onEdit={()=>setEditing(editing===d.requestId?null:d.requestId)} onChange={next=>update(i,next)} onPost={()=>confirm(d)}
     onDiscard={()=>setDrafts(list=>list.filter(x=>x.requestId!==d.requestId))}/>)}
  </div>}

  <form className="aa-type" onSubmit={e=>{e.preventDefault();const t=typed;setTyped('');send(t);}}>
   <input placeholder={'Or type to '+assistantName} value={typed} onChange={e=>setTyped(e.target.value)} aria-label={'Type to '+assistantName}/>
   <label className="aa-clip" title="Attach bill photo or PDF"><span aria-hidden="true">📎</span><span className="aa-sr">Attach bill</span><input type="file" accept="image/*,application/pdf" onChange={pick}/></label>
   <button type="submit" disabled={!typed.trim()&&!image}>Send</button>
  </form>
  {fileName&&<p className="aa-file">Bill attached: {fileName}. {assistantName} reads it with your next sentence. <button type="button" className="aa-link" onClick={()=>{setImage(null);setFileName('');}}>Remove</button></p>}
  {drafts.length===0&&<button type="button" className="aa-link" onClick={()=>{const d={kind:'expense',company:'',date:new Date(Date.now()+19800000).toISOString().slice(0,10),amount:'',mode:'',party:'',head:'',person:'',holder:'',project:'',narration:'',bill:'pending',usesAttachment:false,photo:null,requestId:newId()};setDrafts([d]);setEditing(d.requestId);}}>Add an entry by hand</button>}
  {note&&<p role="status" className="aa-alert">{note}</p>}

  <details className="aa-mine" onToggle={e=>{if(e.currentTarget.open)loadMine();}}>
   <summary>Your entries{pending.length?` · ${pending.length} bill${pending.length>1?'s':''} to collect`:''}</summary>
   {mine?.error&&<p>{mine.error}</p>}
   {mine?.summary?.floats?.length>0&&<p className="aa-floats">{mine.summary.floats.map(f=><span key={f.person}>{f.person}'s float <strong>{money(f.paise)}</strong></span>)}</p>}
   {(mine?.entries||[]).slice(0,30).map(e=><div className="aa-row" key={e.id}>
    <span>{e.date.slice(8)+'/'+e.date.slice(5,7)}</span>
    <span>{summaryLine({...e,amount:String(e.amountPaise/100)})}</span>
    <span className={'aa-tag '+e.status}>{statusLabel[e.status]}</span>
    {e.bill==='pending'&&e.status!=='rejected'&&<label className="aa-link aa-attach">Attach bill<input type="file" accept="image/*,application/pdf" disabled={busy} onChange={x=>attach(e.id,x)}/></label>}
    {e.status==='rejected'&&e.reviewNote&&<span className="aa-reason">{e.reviewNote}</span>}
   </div>)}
   {mine&&!mine.error&&!(mine.entries||[]).length&&<p>Nothing logged yet.</p>}
  </details>
 </section>;
}
