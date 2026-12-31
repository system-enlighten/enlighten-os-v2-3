import React,{useState,useMemo} from 'react';
import DesignTransactions from './DesignTransactions.jsx';
import {imprestAccounts,imprestLedger,historicalImprestSuggestions,isImprestAccount} from './imprest.mjs';
const money=n=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format((n||0)/100);
export default function EmployeeImprestWorkspace({records,heads,projects,request,onSaved,readOnly,loading}){
 const [expanded,setExpanded]=useState({}),[editor,setEditor]=useState(null),[review,setReview]=useState(false);
 const accounts=useMemo(()=>imprestAccounts(heads).map(head=>{
  const entries=imprestLedger(records,head);
  return {head,entries,balance:entries.at(-1)?.balance||0};
 }),[records,heads]);
 const suggestions=useMemo(()=>historicalImprestSuggestions(records,heads),[records,heads]);
 const selectEdit=record=>setEditor({record});
 if(loading)return <p>Loading employee imprest accounts…</p>;
 return <section className="employee-imprest">
 <header><h2>Employee imprest accounts</h2><p>Fund employee accounts through a bank or Cash transaction categorized to their imprest head. Record spending from the employee account, without recording another company cash withdrawal.</p></header>
 <div className="imprest-total"><span>Total imprest outstanding</span><strong>{money(accounts.reduce((n,a)=>n+a.balance,0))}</strong></div>
 {!accounts.length&&<p>No employee imprest heads yet. Add an Asset head named “Imprest | Employee” in Chart of Accounts.</p>}
 {accounts.map(({head,entries,balance})=><section className="imprest-account" key={head}>
  <div className="imprest-account-header"><button type="button" aria-expanded={!!expanded[head]} onClick={()=>setExpanded(current=>({...current,[head]:!current[head]}))}>{expanded[head]?'▾':'▸'} {head.split('|')[1].trim()}</button><span>{entries.length} entries</span><strong>{money(balance)}</strong>{!readOnly&&<button type="button" onClick={()=>setEditor({account:head})}>Add expense</button>}</div>
  {expanded[head]&&<div className="accounts-scroll"><table><thead><tr><th>Date</th><th>Head / narration</th><th>Debit</th><th>Credit</th><th>Balance</th><th>Action</th></tr></thead><tbody>{entries.map(({record,net,balance})=><tr key={record.id}><td>{record.date}</td><td><strong>{record.head||record.kind}</strong><div>{record.description||record.reference||'—'}</div></td><td>{net>0?money(net):'—'}</td><td>{net<0?money(-net):'—'}</td><td>{money(balance)}</td><td>{!readOnly&&record.kind==='transaction'&&record.deleteFingerprint&&isImprestAccount(record.bank,heads)&&<button type="button" onClick={()=>selectEdit(record)}>Edit</button>}</td></tr>)}{!entries.length&&<tr><td colSpan={6}>No posted entries.</td></tr>}</tbody></table></div>}
 </section>)}
 <section className="imprest-review"><button type="button" aria-expanded={review} onClick={()=>setReview(v=>!v)}>Review older cash expenses ({suggestions.length})</button>
 {review&&<><p>Suggestions only: the party name matches an employee imprest account. Review the original payment and funding before changing its account. No historical transaction is changed automatically.</p><div className="accounts-scroll"><table><thead><tr><th>Date</th><th>Current head</th><th>Narration</th><th>Amount</th><th>Suggested source</th><th>Action</th></tr></thead><tbody>{suggestions.map(({record,account})=><tr key={record.id}><td>{record.date}</td><td>{record.head}</td><td>{record.description}</td><td>{money(record.amount)}</td><td>{account}</td><td>{!readOnly&&record.deleteFingerprint&&<button type="button" onClick={()=>selectEdit(record)}>Review / Edit</button>}</td></tr>)}{!suggestions.length&&<tr><td colSpan={6}>No exact employee-name matches. Other historical entries may still require review.</td></tr>}</tbody></table></div></>}
 </section>
 {editor&&<div className="trial-edit-overlay"><section className="trial-edit-panel" role="dialog" aria-modal="true" aria-label={editor.account?'Add employee expense':'Review or edit expense'}><DesignTransactions key={editor.record?.id||editor.account} initialEdit={editor.record||null} initialImprest={editor.account||null} records={records} heads={heads} projects={projects} request={request} readOnly={readOnly} onSaved={onSaved} onCloseEditor={()=>setEditor(null)}/></section></div>}
 </section>;
}
