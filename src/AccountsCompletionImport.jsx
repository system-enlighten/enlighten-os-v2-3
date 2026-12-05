import React,{useState} from 'react';
import {csvRows} from './design-transactions.mjs';
import {accountCompletionPeriod} from './accounts-timeliness.mjs';

export default function AccountsCompletionImport({kind,request,onSaved}){
 const [entries,setEntries]=useState([]),[busy,setBusy]=useState(false),[message,setMessage]=useState(null);
 const payroll=kind==='payroll';
 const headings=[payroll?'payroll_month':'week_ending','completed_on','source_reference'];
 async function read(file){
  setEntries([]);setMessage(null);
  if(!file)return;
  try{
   if(!/\.csv$/i.test(file.name)||file.size>100000)throw Error('Choose a CSV file under 100 KB.');
   const [header,...rows]=csvRows(await file.text());
   if(header?.map(value=>value.trim().toLowerCase()).join(',')!==headings.join(',')||!rows.length||rows.length>120){
    throw Error('Use the CSV template and include 1 to 120 completed periods.');
   }
   setEntries(rows.map(([period,completed,reference],index)=>{
    period=period?.trim();completed=completed?.trim();reference=reference?.trim();
    if(!accountCompletionPeriod(kind,period||'')||!/^\d{4}-\d{2}-\d{2}$/.test(completed||'')||!reference){
     throw Error('Check the reporting period, completion date and reference on row '+(index+2)+'.');
    }
    return {period,completed,reference};
   }));
  }catch(error){setMessage({error:true,text:error.message});}
 }
 async function save(event){
  event.preventDefault();
  if(busy||!entries.length)return;
  setBusy(true);setMessage(null);
  try{
   const result=await request('updateAccountsTask',{action:'importHistory',kind,rows:entries},'POST');
   setEntries([]);
   setMessage({text:`${result.imported} imported${result.skipped?' · '+result.skipped+' skipped because the period was already recorded or unavailable for import':''}.`});
   onSaved?.();
  }catch(error){setMessage({error:true,text:error.message});}finally{setBusy(false);}
 }
 return <details className="accounts-task-details">
  <summary>{payroll?'Import previous payroll completions':'Import previous cash reconciliations'}</summary>
  <form className="accounts-period-form" onSubmit={save}>
   <p>Use one row per completed {payroll?'payroll month (YYYY-MM)':'week ending on Sunday (YYYY-MM-DD)'}. Include the actual completion date (YYYY-MM-DD) and a reference to the original record. This updates task history.</p>
   <a download={payroll?'payroll-completion-template.csv':'petty-cash-completion-template.csv'}
    href={'data:text/csv;charset=utf-8,'+encodeURIComponent(headings.join(',')+'\r\n')}>Download CSV template</a>
   <label>Completion history CSV<input type="file" accept=".csv,text/csv" disabled={busy} onChange={event=>{
    read(event.target.files?.[0]);event.target.value='';
   }}/></label>
   {!!entries.length&&<div className="accounts-period-table">
    <table><caption>{entries.length} periods ready to import</caption>
     <thead><tr><th>Period</th><th>Completed on</th><th>Source reference</th></tr></thead>
     <tbody>{entries.map((entry,index)=><tr key={index}><td>{entry.period}</td><td>{entry.completed}</td><td>{entry.reference}</td></tr>)}</tbody>
    </table>
   </div>}
   {message&&<p role={message.error?'alert':'status'}>{message.text}</p>}
   <button type="submit" disabled={!entries.length||busy}>{busy?'Importing…':'Import completion history'}</button>
  </form>
 </details>;
}
