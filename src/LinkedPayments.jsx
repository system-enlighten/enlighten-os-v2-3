import React,{useEffect,useMemo,useState} from 'react';
const money=n=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format((n||0)/100);
const today=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Kolkata'});
const other=company=>company==='Retina'?'Enlighten':'Retina';
const balanceText=(b,peer)=>b.netPaise>0?peer+' owes you '+money(b.netPaise):b.netPaise<0?'You owe '+peer+' '+money(-b.netPaise):'No net amount due';
const sameBalances=(a,b)=>a.dueFromPaise===b.dueToPaise&&a.dueToPaise===b.dueFromPaise;
function BalanceSummary({charts,peer}){
 const local=charts?.local?.intercompanyBalances,remote=charts?.remote?.intercompanyBalances;
 if(!local||!remote)return null;
 return <div style={{border:'1px solid #ccd2d0',background:'#f4f6f2',padding:12,display:'grid',gap:8}}>
 <strong>Intercompany balances</strong>
 <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(160px,1fr))',gap:8}}>
 <div><small>Due from {peer}</small><div><strong>{money(local.dueFromPaise)}</strong></div></div>
 <div><small>Due to {peer}</small><div><strong>{money(local.dueToPaise)}</strong></div></div>
 <div><small>Net position</small><div><strong>{balanceText(local,peer)}</strong></div></div>
 </div>
 {!sameBalances(local,remote)&&<small role="status" style={{color:'#9b531d'}}>The two ledgers do not yet agree. Review pending linked payments or older entries before making a cash settlement.</small>}
 <small>New reciprocal linked balances are automatically offset without a bank or cash transfer. Older entries remain for review.</small>
 </div>
}
export default function LinkedPayments({company,request,records=[],readOnly=false,onSaved,HeadPicker}){
 const peer=other(company);
 const [open,setOpen]=useState(false),[review,setReview]=useState(false),[charts,setCharts]=useState(null),[ops,setOps]=useState([]),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[plan,setPlan]=useState(null),[draft,setDraft]=useState(null),[query,setQuery]=useState('');
 const historical=useMemo(()=>records.filter(r=>!r.intercompanyOperationId&&['transaction','reconciliation'].includes(r.kind)&&r.postings?.length&&[r.head,r.reference,r.beneficiary,r.description].some(v=>String(v||'').toLowerCase().includes(peer.toLowerCase()))),[records,peer]);
 const filtered=historical.filter(r=>!query||[r.date,r.head,r.reference,r.beneficiary,r.description].some(v=>String(v||'').toLowerCase().includes(query.toLowerCase())));
 const call=(action,extra={})=>request({action,...extra});
 async function refreshOps(){setOps(await call('list'))}
 async function start(){
  if(open){setOpen(false);return}
  setOpen(true);setBusy(true);setMessage('');
  try{const data=await call('charts');setCharts(data);if(!draft)setDraft({operationId:crypto.randomUUID(),kind:'behalf',date:today(),amount:'',paidFrom:'',receivedInto:'',recipientHead:'',narration:'',reference:'',party:'',settlementOf:''});await refreshOps()}
  catch(e){setMessage(e.message||'Linked payment connection is unavailable.');setCharts(null)}finally{setBusy(false)}
 }
 const edit=(key,value)=>{setPlan(null);setDraft(f=>({...f,[key]:value,...(key==='kind'?{recipientHead:'',receivedInto:'',settlementOf:''}:{})}))};
 async function preview(e){
  e.preventDefault();setBusy(true);setMessage('');
  try{setPlan(await call('preview',{draft}));}catch(e){setMessage(e.message)}finally{setBusy(false)}
 }
 async function post(){
  if(!plan||busy)return;setBusy(true);setMessage('');
  try{const response=await call('submit',{draft,fingerprint:plan.fingerprint});setMessage(response.status==='complete'?'Payment recorded in both ledgers.':response.message||'Payment saved locally; receiving ledger pending. Retry this operation only.');
   setPlan(null);setDraft({operationId:crypto.randomUUID(),kind:'behalf',date:today(),amount:'',paidFrom:'',receivedInto:'',recipientHead:'',narration:'',reference:'',party:'',settlementOf:''});await refreshOps();setCharts(await call('charts'));await onSaved?.();
  }catch(e){setMessage(e.message+' — if the payment may have saved, check linked operations before trying again.');try{await refreshOps()}catch{}}finally{setBusy(false)}
 }
 async function retry(id){
  setBusy(true);setMessage('');
  try{const p=await call('retry',{id});setMessage(p.status==='complete'?'Both ledger entries confirmed.':p.message||'Receiving ledger pending.');await refreshOps();setCharts(await call('charts'));await onSaved?.()}
  catch(e){setMessage(e.message)}finally{setBusy(false)}
 }
 const fieldStyle={display:'grid',gap:4};
 const group={display:'grid',gap:12,gridTemplateColumns:'repeat(auto-fit,minmax(210px,1fr))'};
 const allowed=(charts?.remote.chart||[]).filter(([h,t])=>['expense','direct expense'].includes(String(t).toLowerCase())||h==='Payroll Payable'||String(t).toLowerCase()==='asset'&&!/receivable|payable|tax|gst|tds|clearing|due (?:to|from)|imprest|^cash$|^kotak$|^idfc$/i.test(h));
 return <section style={{border:'1px solid var(--rule,#c3c6c6)',padding:12,marginBottom:16}}>
 <div style={{display:'flex',flexWrap:'wrap',gap:8,alignItems:'center'}}><strong>Linked business payments</strong>
 {!readOnly&&<button type="button" disabled={busy} aria-expanded={open} onClick={start}>{open?'Close':'Payment for '+peer}</button>}
 <button type="button" aria-expanded={review} onClick={()=>setReview(v=>!v)}>Review older transactions ({historical.length})</button></div>
 {message&&<p role="status">{message}</p>}
 {open&&busy&&!charts&&<p>Checking both ledgers…</p>}
 {open&&charts&&draft&&<form onSubmit={preview} style={{display:'grid',gap:12,marginTop:10}}>
 <p style={{margin:0}}>Choose the actual paying account. For a direct payment to a supplier or employee of {peer}, use Payment on behalf; no deposit is created in {peer}.</p>
 <BalanceSummary charts={charts} peer={peer}/>
 <fieldset disabled={busy||readOnly} style={{border:0,padding:0,margin:0, ...group}}>
 <label style={fieldStyle}>Transaction type<select value={draft.kind} onChange={e=>edit('kind',e.target.value)}><option value="behalf">Paid supplier / expense for {peer}</option><option value="fundingTransfer">Actual transfer to {peer}</option><option value="settlement">Settle amount due to {peer}</option></select></label>
 <label style={fieldStyle}>Paid from · {company}<select required value={draft.paidFrom} onChange={e=>edit('paidFrom',e.target.value)}><option value="">Select account</option>{charts.local.fundingAccounts.map(h=><option key={h}>{h}</option>)}</select></label>
 {draft.kind==='behalf'?<div style={fieldStyle}><HeadPicker heads={allowed} value={draft.recipientHead} onChange={h=>edit('recipientHead',h)} label={peer+' expense / asset head'} placeholder={'Select '+peer+' head'}/></div>:<label style={fieldStyle}>Received into · {peer}<select required value={draft.receivedInto} onChange={e=>edit('receivedInto',e.target.value)}><option value="">Select account</option>{charts.remote.fundingAccounts.map(h=><option key={h}>{h}</option>)}</select></label>}
 {draft.kind==='settlement'&&<label style={fieldStyle}>Settlement reference<input required value={draft.settlementOf} onChange={e=>edit('settlementOf',e.target.value)}/></label>}
 <label style={fieldStyle}>Payment date<input required type="date" min={charts.cutover} max={today()} value={draft.date} onChange={e=>edit('date',e.target.value)}/></label>
 <label style={fieldStyle}>Amount (INR)<input required type="number" min=".01" step=".01" value={draft.amount} onChange={e=>edit('amount',e.target.value)}/></label>
 <label style={fieldStyle}>Unique bank / voucher reference<input required minLength={3} maxLength={160} value={draft.reference} onChange={e=>edit('reference',e.target.value)}/></label>
 <label style={fieldStyle}>Supplier / party / employee<input maxLength={160} value={draft.party} onChange={e=>edit('party',e.target.value)}/></label>
 <label style={fieldStyle}>Narration<textarea required maxLength={400} value={draft.narration} onChange={e=>edit('narration',e.target.value)}/></label>
 </fieldset>
 <div><button type="submit" disabled={busy||readOnly}>Preview linked journal entries</button></div>
 {plan&&<section style={{background:'#f6f6ef',padding:12,border:'1px solid #b9c3c5'}}><h3>Confirm linked journal entries</h3><table style={{width:'100%'}}><thead><tr><th>Business</th><th>Head</th><th>Debit</th><th>Credit</th></tr></thead><tbody>{plan.legs.flatMap(l=>l.postings.map((p,i)=><tr key={l.id+i}><td>{i===0?l.company:''}</td><td>{p.head}</td><td>{p.debitPaise?money(p.debitPaise):'—'}</td><td>{p.creditPaise?money(p.creditPaise):'—'}</td></tr>))}</tbody></table>{plan.automaticOffsets?.some(o=>o.amountPaise>0)&&<div style={{margin:'12px 0',borderTop:'1px solid #cbd2cc',paddingTop:10}}><strong>Automatic non-cash offset</strong>{plan.automaticOffsets.filter(o=>o.amountPaise>0).map(o=><p key={o.company} style={{margin:'6px 0'}}>{o.company}: debit Due to {other(o.company)} · credit Due from {other(o.company)} · {money(o.amountPaise)}</p>)}<small>Calculated from current eligible balances when each ledger posts. No cash movement.</small></div>}<button type="button" disabled={busy||readOnly} onClick={post}>Confirm linked payment</button></section>}
 </form>}
 {open&&ops.length>0&&<section style={{marginTop:12}}><h3>Linked payment status</h3><table style={{width:'100%'}}><thead><tr><th>Date / reference</th><th>Amount</th><th>Status</th><th>Action</th></tr></thead><tbody>{ops.map(o=><tr key={o.id}><td>{o.plan.date} · {o.plan.reference}{o.plan.party?' · '+o.plan.party:''}</td><td>{money(o.plan.amountPaise)}</td><td>{o.status==='complete'?'Both ledgers confirmed':'Pending — payer saved'}</td><td>{o.status==='pending'&&<button type="button" disabled={busy} onClick={()=>retry(o.id)}>Retry missing leg</button>}</td></tr>)}</tbody></table></section>}
 {review&&<section style={{marginTop:12}}><p>These existing transactions mention {peer}. They are suggestions for review only; no entry has been reclassified or duplicated.</p><input type="search" placeholder="Search older transactions" aria-label="Search historical transactions" value={query} onChange={e=>setQuery(e.target.value)}/><div style={{overflow:'auto',maxHeight:420}}><table style={{width:'100%'}}><thead><tr><th>Date</th><th>Head</th><th>Reference</th><th>Narration</th><th>Amount</th></tr></thead><tbody>{filtered.map(r=><tr key={r.id} style={{background:'#fff7df'}}><td>{r.date}</td><td>{r.head||'—'}</td><td>{r.reference||'—'}</td><td>{r.description||r.beneficiary||'—'}</td><td>{money(r.amount)}</td></tr>)}{!filtered.length&&<tr><td colSpan={5}>No matching review candidates.</td></tr>}</tbody></table></div></section>}
 </section>
}
