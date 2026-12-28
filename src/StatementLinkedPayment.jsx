import React,{useEffect,useMemo,useRef,useState} from 'react';
import './StatementLinkedPayment.css';

const money=n=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format((n||0)/100);
const eligible=([h,t])=>['expense','direct expense'].includes(String(t).toLowerCase())||h==='Payroll Payable'||String(t).toLowerCase()==='asset'&&!/receivable|payable|tax|gst|tds|clearing|due (?:to|from)|imprest|^cash$|^kotak$|^idfc$/i.test(h);
const path=name=>String(name||'').split('|').map(x=>x.trim()).filter(Boolean).join(' › ');

// A local picker so the linked form has identical behavior in both workspaces.
// Group by actual account type and preserve canonical values at any depth,
// including selectable parent heads. Search expands matching nested branches.
function AccountTreePicker({heads,value,onChange,other,disabled}){
 const [open,setOpen]=useState(false),[query,setQuery]=useState(''),[expanded,setExpanded]=useState(new Set());
 const root=useRef(null),trigger=useRef(null),search=useRef(null);
 const groups=useMemo(()=>{
  const types=new Map(),q=query.trim().toLowerCase();
  for(const [head,type,sub] of heads){
   const segments=String(head||'').split('|').map(s=>s.trim()).filter(Boolean);
   if(!segments.length||q&&![head,type,sub].join(' ').toLowerCase().includes(q))continue;
   const key=String(type||'Accounts');
   if(!types.has(key))types.set(key,{key:'type:'+key,label:key,children:[],head:null});
   let siblings=types.get(key).children;
   const prefix=[key];
   for(let i=0;i<segments.length;i++){
    prefix.push(segments[i]);const id=JSON.stringify(prefix);let node=siblings.find(n=>n.key===id);
    if(!node){node={key:id,label:segments[i],children:[],head:null};siblings.push(node);}
    if(i===segments.length-1)node.head=head;
    siblings=node.children;
   }
  }
  return [...types.values()].sort((a,b)=>a.label.localeCompare(b.label));
 },[heads,query]);
 useEffect(()=>{if(!open)return;search.current?.focus();const close=e=>{if(root.current&&!root.current.contains(e.target))setOpen(false)};document.addEventListener('pointerdown',close);return()=>document.removeEventListener('pointerdown',close);},[open]);
 useEffect(()=>{if(disabled)setOpen(false)},[disabled]);
 const choose=head=>{onChange(head);setOpen(false);setQuery('');trigger.current?.focus()};
 const toggle=key=>setExpanded(old=>{const next=new Set(old);next.has(key)?next.delete(key):next.add(key);return next;});
 const containsSelection=node=>node.head===value||node.children.some(containsSelection);
 const draw=nodes=><ul className="linked-head-tree">{nodes.map(n=>{
  const branch=n.children.length>0,shown=expanded.has(n.key)||Boolean(query.trim());
  return <li key={n.key}>
   <div className="linked-head-row">
    {branch&&<button type="button" className="linked-head-expand" aria-label={(shown?'Collapse ':'Expand ')+n.label} aria-expanded={shown} onClick={()=>toggle(n.key)}>{shown?'▾':'▸'}</button>}
    {n.head?<button type="button" className={'linked-head-choice'+(n.head===value?' selected':'')} aria-pressed={n.head===value} onClick={()=>choose(n.head)}>{n.label}{n.head===value&&<span aria-hidden="true">✓</span>}</button>:<button type="button" className="linked-head-branch" aria-expanded={shown} onClick={()=>toggle(n.key)}>{n.label}</button>}
   </div>
   {branch&&shown&&draw(n.children)}
  </li>;
 })}</ul>;
 return <div ref={root} className="linked-head-picker" onKeyDown={e=>{if(e.key==='Escape'&&open){e.stopPropagation();setOpen(false);trigger.current?.focus()}if(e.key==='Enter'&&e.target===search.current)e.preventDefault()}}>
  <button ref={trigger} type="button" disabled={disabled} className="linked-head-trigger" aria-label={other+' account head'+(value?': '+value:'')} aria-expanded={open} onClick={()=>{if(!open){const next=new Set();function visit(nodes){for(const n of nodes)if(containsSelection(n)){next.add(n.key);visit(n.children)}}visit(groups);if(!value&&groups.length===1)next.add(groups[0].key);else if(!value)groups.forEach(n=>next.add(n.key));setExpanded(next);setQuery('')}setOpen(!open)}}>
    <span className={!value?'linked-placeholder':''}>{value?path(value):'Select '+other+' account head'}</span><span aria-hidden="true">{open?'▴':'▾'}</span>
  </button>
  {open&&<div className="linked-head-menu">
   <input ref={search} type="search" aria-label={"Search "+other+" account heads"} placeholder="Search account heads…" value={query} onChange={e=>setQuery(e.target.value)}/>
   <div className="linked-head-options">{groups.length?draw(groups):<p className="linked-muted">No matching account heads.</p>}</div>
  </div>}
 </div>;
}

export default function StatementLinkedPayment({company,statement,request,readOnly,onBusy,onSaved}){
 const other=company==='Retina'?'Enlighten':'Retina';
 const [charts,setCharts]=useState(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[plan,setPlan]=useState(null),[confirmed,setConfirmed]=useState(false);
 const [input,setInput]=useState({statementId:statement.id,recipientHead:'',party:String(statement.beneficiary||'').slice(0,160),narration:String(statement.description||'').slice(0,400)});
 const previewRef=useRef(null),running=useRef(false);
 const heads=useMemo(()=>(charts?.remote?.chart||[]).filter(eligible),[charts]);
 const older=Boolean(charts&&statement.date<charts.cutover);
 const disabled=busy||readOnly;
 const ready=heads.some(([name])=>name===input.recipientHead)&&Boolean(input.narration.trim())&&!disabled;
 async function load(){
  setLoading(true);setMessage('');setPlan(null);setConfirmed(false);
  try{setCharts(await request({action:'charts'}));}catch(e){setCharts(null);setMessage(e.message||'Other ledger is unavailable.');}finally{setLoading(false)}
 }
 useEffect(()=>{let live=true;setLoading(true);request({action:'charts'}).then(data=>{if(live)setCharts(data)}).catch(e=>{if(live)setMessage(e.message||'Other ledger is unavailable.')}).finally(()=>{if(live)setLoading(false)});return()=>{live=false}},[statement.id,company]);
 useEffect(()=>{if(plan)previewRef.current?.scrollIntoView({block:'nearest',behavior:'smooth'})},[plan]);
 const change=(field,value)=>{setInput(x=>({...x,[field]:value}));setPlan(null);setConfirmed(false);setMessage('')};
 async function run(action){
  if(running.current||!ready||action==='statementSubmit'&&(!plan||older&&!confirmed))return;
  running.current=true;setBusy(true);onBusy?.(true);setMessage('');
  try{
   if(action==='statementPreview'){setPlan(null);setConfirmed(false);setPlan(await request({action,input}));}
   else {
    const response=await request({action,input:{...input,...(older?{confirmHistorical:confirmed}:{})},fingerprint:plan.fingerprint});
    const result=response.status==='complete'?'Statement reconciled and both ledgers posted.':'Statement reconciled in the paying ledger. The other ledger is pending; use Debit / Credit → Linked payment status → Retry missing leg.';
    await onSaved?.(result);
   }
  }catch(e){setMessage(e.message+(action==='statementSubmit'?' — check the statement and linked-payment status before retrying.':''))}
  finally{running.current=false;setBusy(false);onBusy?.(false)}
 }
 return <section className="linked-payment-panel">
  <div className="linked-payment-intro">
   <h3>Categorize for {other}</h3>
   <p>Paid by {company} · Expense recorded in {other}</p>
  </div>
  {older&&<div className="linked-review-note" role="status"><strong>Older statement · Manual review</strong><p>Choose a head and preview both entries. Nothing is posted until you confirm this individual transaction.</p></div>}
  <p className="linked-muted linked-transfer-note">For direct supplier or employee payments. New reciprocal linked balances offset automatically, without cash movement. If money went into {other}’s bank account, use a funding transfer instead.</p>
  {loading&&<div className="linked-loading" role="status">Loading {other}’s Chart of Accounts…</div>}
  {!loading&&!charts&&<div className="linked-error" role="alert">{message}<button type="button" onClick={load}>Retry connection</button></div>}
  {charts&&<form className="linked-payment-editor" onSubmit={e=>{e.preventDefault();run('statementPreview')}}>
   <div className="linked-field">
    <span className="linked-field-label">{other} account head <span className="linked-required">*</span></span>
    <AccountTreePicker heads={heads} value={input.recipientHead} onChange={v=>change('recipientHead',v)} other={other} disabled={disabled}/>
    {!heads.length&&<p className="linked-muted">No eligible expense, capital asset or payroll payable heads are available.</p>}
   </div>
   <label className="linked-field"><span className="linked-field-label">Supplier / party / employee <span className="linked-optional">optional</span></span><input maxLength={160} placeholder="Enter payee or employee" disabled={disabled} value={input.party} onChange={e=>change('party',e.target.value)}/></label>
   <label className="linked-field"><span className="linked-field-label">Narration <span className="linked-required">*</span></span><textarea required maxLength={400} rows={3} disabled={disabled} value={input.narration} onChange={e=>change('narration',e.target.value)}/></label>
   {message&&<div className="linked-error" role="alert">{message}</div>}
   {plan&&<section ref={previewRef} className="linked-journal-preview" aria-label="Journal preview">
    <div className="linked-preview-title"><h4>Journal preview</h4><strong>{money(plan.amountPaise)}</strong></div>
    {plan.legs.map(l=><div className="linked-leg" key={l.id}>
     <h5>{l.company} <span>{l.company===company?'Payment':'Expense'}</span></h5>
     <table><thead><tr><th scope="col">Account head</th><th scope="col">Debit</th><th scope="col">Credit</th></tr></thead><tbody>{l.postings.map((p,i)=><tr key={i}><td>{path(p.head)}</td><td>{p.debitPaise?money(p.debitPaise):'—'}</td><td>{p.creditPaise?money(p.creditPaise):'—'}</td></tr>)}</tbody></table>
    </div>)}
    {plan.automaticOffsets?.some(o=>o.amountPaise>0)&&<div className="linked-leg"><h5>Automatic non-cash offset</h5>{plan.automaticOffsets.filter(o=>o.amountPaise>0).map(o=><p key={o.company}>{o.company}: {money(o.amountPaise)} against reciprocal balances.</p>)}<p className="linked-muted">Estimated at preview; calculated from each ledger when posted. No cash movement.</p></div>}
    {older&&<label className="linked-confirm-review"><input type="checkbox" checked={confirmed} disabled={disabled} onChange={e=>setConfirmed(e.target.checked)}/><span>I reviewed both ledgers. This is an expense paid directly for {other}, not a transfer into its bank account, and no existing entry should be matched instead.</span></label>}
   </section>}
   <div className="linked-actions">
    {plan?<><button className="linked-secondary" type="button" onClick={()=>{setPlan(null);setConfirmed(false)}} disabled={disabled}>Edit details</button><button className="linked-primary" type="button" disabled={!ready||older&&!confirmed} onClick={()=>run('statementSubmit')}>{busy?'Saving…':'Confirm & reconcile'}</button></>:<button className="linked-primary" type="submit" disabled={!ready}>{busy?'Checking…':'Preview journal entries'}</button>}
   </div>
  </form>}
 </section>;
}
