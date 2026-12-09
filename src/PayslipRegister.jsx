import React,{useRef,useState} from 'react';
import {Payslip,downloadCompanyDocument,printCompanyDocument} from './CompanyDocuments.jsx';

const monthFormat=new Intl.DateTimeFormat('en-IN',{month:'long',year:'numeric',timeZone:'UTC'});
export const payslipEmployeeKey=run=>String(run.employeeId||run.employee||'');
const monthLabel=month=>monthFormat.format(new Date(month+'-01T00:00:00Z'));

export default function PayslipRegister({runs,employees,employeeKey,onEmployee,month,onMonth,selectedId,onSelect,numberWords,formatMoney,loading,canEdit,onSave,busy}){
 const [edit,setEdit]=useState(null);
 const documentRef=useRef(null),previewRef=useRef(null);
 const people=new Map(employees.map(person=>[String(person.id),person.name]));
 for(const run of runs){
  const key=payslipEmployeeKey(run);
  if(key&&!people.has(key))people.set(key,run.employee||key);
 }
 const grouped=new Map();
 const slips=runs.filter(run=>(!employeeKey||payslipEmployeeKey(run)===employeeKey)&&(!month||run.date.startsWith(month)))
  .sort((a,b)=>b.date.localeCompare(a.date)||String(a.employee).localeCompare(String(b.employee))||String(a.id).localeCompare(String(b.id)));
 for(const run of slips){
  const period=run.date.slice(0,7);
  if(!grouped.has(period))grouped.set(period,[]);
  grouped.get(period).push(run);
 }
 const selected=slips.find(run=>run.id===selectedId)||slips[0];
 const title=selected?'Payslip '+selected.employee+' '+selected.date.slice(0,7):'';
 const editable=selected&&canEdit?.(selected);
 const editing=editable&&edit?.id===selected.id;
 async function save(event){
  event.preventDefault();
  if(!editing||busy)return;
  try{
   await onSave(selected,edit.advance,edit.expectedAdvance);
   setEdit(null);
  }catch(error){setEdit(current=>current?.id===selected.id?{...current,error:error.message}:current);}
 }
 function select(id){
  setEdit(null);
  onSelect(id);
  if(previewRef.current)previewRef.current.scrollTop=0;
 }
 return <div className="invoice-workspace payslip-register">
  <section className="invoice-list" aria-label="Payslip register">
   <header><h2>Payslip register</h2></header>
   <div className="payslip-filters">
    <label>Employee<select value={employeeKey} onChange={event=>{onEmployee(event.target.value);select(null);}}>
     <option value="">All employees</option>
     {[...people].sort((a,b)=>a[1].localeCompare(b[1])).map(([id,name])=><option key={id} value={id}>{name}</option>)}
    </select></label>
    <label>Month<input type="month" value={month} onChange={event=>{onMonth(event.target.value);select(null);}}/></label>
    {month&&<button type="button" onClick={()=>{onMonth('');select(null);}}>Show all months</button>}
   </div>
   {loading?<p role="status">Loading payslips…</p>:!slips.length&&<p>No posted payslips for this selection.</p>}
   {[...grouped].map(([period,items])=><section key={period} aria-label={monthLabel(period)}>
    <h3 className="payslip-month">{monthLabel(period)}</h3>
    {items.map(run=><button type="button" key={run.id} className="invoice-list-row" aria-current={selected?.id===run.id}
     onClick={()=>select(run.id)}><strong>{run.employee}</strong><small>Net pay {formatMoney(run.amount)}</small></button>)}
   </section>)}
  </section>
  <section className="invoice-detail" aria-label="Live payslip preview">
   {selected?<><header className="invoice-detail-heading">
    <dl className="invoice-header-summary"><div><dt>Employee</dt><dd>{selected.employee}</dd></div>
     <div><dt>Payroll month</dt><dd>{monthLabel(selected.date.slice(0,7))}</dd></div>
     <div><dt>Net pay</dt><dd>{formatMoney(selected.amount)}</dd></div></dl>
   </header>
   <nav className="invoice-toolbar" aria-label="Payslip actions">
    {editable&&!editing&&<button type="button" disabled={busy} onClick={()=>setEdit({
     id:selected.id,expectedAdvance:selected.advance??0,advance:((selected.advance??0)/100).toFixed(2)
    })}>Edit payslip</button>}
    <button type="button" onClick={()=>downloadCompanyDocument(documentRef.current,title)}>Download HTML</button>
    <button type="button" onClick={()=>printCompanyDocument(documentRef.current,title)}>Print / Save as PDF</button>
   </nav>
   {editing&&<form className="accounts-form" aria-label="Edit payslip" onSubmit={save}>
    <fieldset disabled={busy}>
     <div className="accounts-fields"><label>Advance recovery (INR)
      <input type="number" min="0" step="0.01" value={edit.advance} autoFocus
       onChange={event=>setEdit({...edit,advance:event.target.value,error:''})}/>
     </label></div>
     {edit.error&&<p role="alert" className="accounts-error">{edit.error}</p>}
     <div className="accounts-actions">
      <button type="submit">{busy?'Saving…':'Save payslip'}</button>
      <button type="button" onClick={()=>setEdit(null)}>Cancel</button>
     </div>
    </fieldset>
   </form>}
   <div className="invoice-live payslip-live" ref={previewRef}>
    <div className="invoice-paper-pane">
     <Payslip ref={documentRef} run={selected} employee={employees.find(person=>String(person.id)===String(selected.employeeId))} numberWords={numberWords}/>
    </div>
    {!!selected.attendanceSummary?.overtimeRemarks?.length&&<details className="payslip-overtime">
     <summary>Overtime remarks</summary><ul>{selected.attendanceSummary.overtimeRemarks.map((entry,index)=>
      <li key={index}>{entry.date} · {entry.site} · {entry.work} · {entry.start}–{entry.end}</li>)}</ul>
    </details>}
   </div></>:<p className="invoice-action-message">Select a posted payslip to preview it.</p>}
  </section>
 </div>;
}
