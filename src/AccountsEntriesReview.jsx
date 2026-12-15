import React,{useEffect,useState} from 'react';
import {KINDS,summaryLine} from '../server/skills/accounts-desk.js';
import './AssistantAccounts.css';

const money=paise=>'₹'+(Number(paise||0)/100).toLocaleString('en-IN');
const line=e=>summaryLine({...e,amount:String(e.amountPaise/100)});

// Accounts → Team & Tasks: entries the assistant recorded, for both companies, waiting to be checked.
export default function AccountsEntriesReview({request}){
 const [data,setData]=useState(null),[company,setCompany]=useState(''),[status,setStatus]=useState('review'),[busy,setBusy]=useState(false);
 const [note,setNote]=useState(''),[reasons,setReasons]=useState({}),[bills,setBills]=useState({});
 const call=(action,fields={})=>request('assistantAccounts',{action,...fields},'POST');
 const load=async()=>{try{setData(await call('list',{status:'all'}));}catch(e){setData({error:e.message});}};
 useEffect(()=>{load();},[]);
 const decide=async(e,decision)=>{setBusy(true);setNote('');
  try{await call('review',{id:e.id,decision,note:reasons[e.id]||''});await load();}catch(x){setNote(x.message);}finally{setBusy(false);}};
 const showBill=async e=>{if(bills[e.id])return setBills(b=>({...b,[e.id]:null}));
  try{const r=await call('bill',{id:e.id});setBills(b=>({...b,[e.id]:r.image}));}catch(x){setNote(x.message);}};
 if(!data)return <section className="aa"><p>Loading assistant entries…</p></section>;
 if(data.error)return <section className="aa"><p>{data.error}</p></section>;
 const s=data.summary,list=data.entries.filter(e=>(!company||e.company===company)&&(status==='all'||e.status===status));
 return <section className="aa" style={{margin:'0 0 24px'}}>
  <h3 style={{margin:0}}>Assistant entries</h3>
  <p className="aa-floats">
   <span>To check: <strong>{s.toReview}</strong></span>
   <span>Bills to collect: <strong>{s.billsPending}</strong> ({money(s.billsPendingPaise)})</span>
   <span>Enlighten spent this month: <strong>{money(s.spent.Enlighten)}</strong></span>
   <span>Retina spent this month: <strong>{money(s.spent.Retina)}</strong></span>
  </p>
  {s.floats.length>0&&<p className="aa-floats">{s.floats.map(f=><span key={f.person}>{f.person}'s float: <strong>{money(f.paise)}</strong></span>)}</p>}
  {s.cash.length>0&&<p className="aa-floats">{s.cash.map(c=><span key={c.holder+c.company}>Cash with {c.holder} ({c.company}): <strong>{money(c.paise)}</strong></span>)}</p>}
  <div className="aa-send">
   <select value={company} onChange={e=>setCompany(e.target.value)}><option value="">Both companies</option><option>Enlighten</option><option>Retina</option></select>
   <select value={status} onChange={e=>setStatus(e.target.value)}><option value="review">To check</option><option value="posted">Posted</option><option value="rejected">Rejected</option><option value="all">All</option></select>
   <button type="button" onClick={load} disabled={busy}>Refresh</button>
  </div>
  {note&&<p role="status">{note}</p>}
  {list.length===0&&<p>Nothing here.</p>}
  {list.map(e=><div className="aa-card" key={e.id} style={{borderWidth:1}}>
   <p className="aa-line"><strong>{line(e)}</strong><span className={'aa-tag '+e.status}>{e.status==='review'?'To check':e.status==='posted'?'Posted':'Rejected'}</span></p>
   <p style={{margin:0,fontSize:13}}>{e.date} · {KINDS[e.kind]} · {e.mode}{e.project?' · '+e.project:''} · logged by {e.authorName}{e.narration?' · '+e.narration:''}{e.reviewedBy?' · checked by '+e.reviewedBy:''}{e.reviewNote?' · '+e.reviewNote:''}</p>
   {e.hasBill&&<button type="button" className="aa-manual" onClick={()=>showBill(e)}>{bills[e.id]?'Hide bill':'View bill'}</button>}
   {bills[e.id]&&(bills[e.id].startsWith('data:application/pdf')?<object data={bills[e.id]} type="application/pdf" width="100%" height="420">PDF bill</object>:<img src={bills[e.id]} alt={'Bill for '+line(e)} style={{maxWidth:'100%',maxHeight:420,objectFit:'contain'}}/>)}
   {e.status==='review'&&data.canReview&&<div className="aa-actions">
    <button type="button" disabled={busy} onClick={()=>decide(e,'posted')}>Checked, post it</button>
    <input placeholder="Reason, if rejecting" value={reasons[e.id]||''} onChange={x=>setReasons(r=>({...r,[e.id]:x.target.value}))} style={{flex:'1 1 180px'}}/>
    <button type="button" disabled={busy||!(reasons[e.id]||'').trim()} onClick={()=>decide(e,'rejected')}>Reject</button>
   </div>}
  </div>)}
 </section>;
}
