import React,{useEffect,useState} from 'react';
const money=n=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format((n||0)/100);
const eligible=([h,t])=>['expense','direct expense'].includes(String(t).toLowerCase())||h==='Payroll Payable'||String(t).toLowerCase()==='asset'&&!/receivable|payable|tax|gst|tds|clearing|due (?:to|from)|imprest|^cash$|^kotak$|^idfc$/i.test(h);
export default function StatementLinkedPayment({company,statement,request,HeadPicker,readOnly,onBusy,onSaved}){
 const other=company==='Retina'?'Enlighten':'Retina';
 const [charts,setCharts]=useState(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[plan,setPlan]=useState(null);
 const [input,setInput]=useState({statementId:statement.id,recipientHead:'',party:String(statement.beneficiary||'').slice(0,160),narration:String(statement.description||'').slice(0,400)});
 async function load(){
  setLoading(true);setMessage('');
  try{setCharts(await request({action:'charts'}));}catch(e){setMessage(e.message||'Other ledger is unavailable.');}finally{setLoading(false)}
 }
 useEffect(()=>{let live=true;request({action:'charts'}).then(data=>{if(live)setCharts(data)}).catch(e=>{if(live)setMessage(e.message||'Other ledger is unavailable.')}).finally(()=>{if(live)setLoading(false)});return()=>{live=false}},[statement.id,company]);
 const older=charts&&statement.date<charts.cutover;
 const change=(field,value)=>{setInput(x=>({...x,[field]:value}));setPlan(null);setMessage('')};
 async function run(action){
  if(busy||readOnly||older)return;
  setBusy(true);onBusy?.(true);setMessage('');
  try{
   if(action==='statementPreview')setPlan(await request({action,input}));
   else {
    const response=await request({action,input,fingerprint:plan.fingerprint});
    const result=response.status==='complete'?'Statement reconciled and both ledgers posted.':'Statement reconciled in the paying ledger. The other ledger is pending; use Debit / Credit → Linked payment status → Retry missing leg.';
    await onSaved?.(result);
   }
  }catch(e){setMessage(e.message+(action==='statementSubmit'?' — if a save may have occurred, check the statement and linked-payment status before retrying.':''))}
  finally{setBusy(false);onBusy?.(false)}
 }
 return <section style={{display:'grid',gap:10,minWidth:0}}>
  <h3 style={{margin:0}}>Payment for {other}</h3>
  <p style={{margin:0}}>The selected withdrawal will be matched to the new linked payment. {other}'s bank balance will not change.</p>
  {loading&&<p role="status">Loading {other}'s Chart of Accounts…</p>}
  {message&&<p role="alert" style={{color:'#a13b28'}}>{message}</p>}
  {!loading&&!charts&&<button type="button" onClick={load}>Retry connection</button>}
  {older&&<p role="status">This statement predates the linked-payment cutover ({charts.cutover}). Keep it in historical review; no posting will be made.</p>}
  {charts&&<form onSubmit={e=>{e.preventDefault();run('statementPreview')}} style={{display:'grid',gap:10}}>
    <fieldset disabled={busy||readOnly||older} style={{border:0,margin:0,padding:0,display:'grid',gap:10,minWidth:0}}>
     <div><HeadPicker heads={charts.remote.chart.filter(eligible)} value={input.recipientHead} onChange={v=>change('recipientHead',v)} label={other+' expense / payable head'} placeholder={'Select '+other+' account head'}/></div>
     <label>Party / employee<input maxLength={160} value={input.party} onChange={e=>change('party',e.target.value)}/></label>
     <label>Narration<textarea required maxLength={400} rows={3} value={input.narration} onChange={e=>change('narration',e.target.value)}/></label>
     <button type="submit" disabled={!input.recipientHead||!input.narration.trim()||busy||readOnly||older}>{busy?'Checking…':'Preview both journal entries'}</button>
    </fieldset>
    {plan&&<section style={{border:'1px solid #c6c8c3',padding:10,background:'#f6f6ef',minWidth:0}}>
      <strong>Confirm journal entries · {money(plan.amountPaise)}</strong>
      <div style={{overflowX:'auto'}}><table style={{width:'100%',fontSize:12}}><thead><tr><th>Business / head</th><th>Debit</th><th>Credit</th></tr></thead><tbody>{plan.legs.flatMap(l=>l.postings.map((p,i)=><tr key={l.id+i}><td>{i===0&&<strong>{l.company} · </strong>}{p.head}</td><td>{p.debitPaise?money(p.debitPaise):'—'}</td><td>{p.creditPaise?money(p.creditPaise):'—'}</td></tr>))}</tbody></table></div>
      <button type="button" disabled={busy||readOnly||older} onClick={()=>run('statementSubmit')}>{busy?'Saving…':'Reconcile & Post to Both Ledgers'}</button>
    </section>}
  </form>}
 </section>
}
