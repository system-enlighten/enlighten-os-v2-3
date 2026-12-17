import {receiptSettlementAmount} from './accounts-tds.mjs';
import {reconciliationIndex} from './reconciliation.mjs';

export const bankNames={IDFC:'IDFC First Bank',Cash:'Cash in Hand'};
export const accountsMoney=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'});
export const formatAccountsMoney=value=>accountsMoney.format(value/100);

export function reconciliationSummary(records, through='9999-12-31') {
  const eligible=records.filter(row=>row.date<=through);
  const match=reconciliationIndex(eligible);
  const accounts=new Map([['IDFC',{bank:'IDFC',latest:'',from:'',to:'',count:0}]]);
  for (const row of eligible) {
    if(row.kind!=='statement'||!row.bank||row.bank==='Cash'||!row.date) continue;
    if(!accounts.has(row.bank)) accounts.set(row.bank,{bank:row.bank,latest:'',from:'',to:'',count:0});
    const range=accounts.get(row.bank);
    if(row.date>range.latest)range.latest=row.date;
    if(match(row))continue;
    range.count++;
    if(!range.from||row.date<range.from)range.from=row.date;
    if(row.date>range.to)range.to=row.date;
  }
  return [...accounts.values()];
}

export function weeklyAccountsReport(records,from,to) {
  const through=records.filter(row=>row.date&&row.date<=to);
  const cashHeads=new Set([...Object.keys(bankNames),...records.filter(row=>row.kind==='statement').map(row=>row.bank).filter(Boolean)]);
  const paid=new Map();
  let incoming=0,spent=0;
  for(const row of through){
    if(row.kind==='receipt'&&row.invoiceId)paid.set(row.invoiceId,(paid.get(row.invoiceId)||0) + receiptSettlementAmount(row));
    if(row.date<from||row.kind==='opening'||row.entryType==='Contra'||row.kind==='contra')continue;
    // Sum each booked movement once. Statement rows and matches without postings already have a book entry.
    const movement=(row.postings||[]).reduce((total,posting)=>cashHeads.has(posting.head)?
      total+(Number(posting.debit)||0)-(Number(posting.credit)||0):total,0);
    if(movement>0)incoming+=movement;
    if(movement<0)spent-=movement;
  }
  const receivables=through.filter(row=>['invoice','legacyInvoice'].includes(row.kind)&&row.documentType!=='Proforma Invoice')
    .map(row=>({id:row.id,client:row.client,number:row.number,project:row.projectName,due:row.dueDate||row.date,
      balance:Math.max(0,Number(row.amount)-(paid.get(row.id)||0))})).filter(row=>row.balance>0)
    .sort((a,b)=>a.due.localeCompare(b.due));
  return {from,to,incoming,spent,receivables,reconciliation:reconciliationSummary(through,to)};
}

export function accountsReportText(report) {
  const {from,to,incoming,spent,receivables,reconciliation,supplierBills=[],notes='',warnings=[]}=report;
  const balance=receivables.reduce((sum,row)=>sum+row.balance,0);
  return [
    `Weekly accounts report · ${from} to ${to}`,
    `Money received: ${formatAccountsMoney(incoming)}`,
    `Money spent: ${formatAccountsMoney(spent)}`,
    `Outstanding client invoices: ${formatAccountsMoney(balance)}`,
    ...receivables.map(row=>`${[row.number,row.client,row.project].filter(Boolean).join(' · ')} · ${formatAccountsMoney(row.balance)} · ${row.due<to?'Overdue since':'Due'} ${row.due}`),
    '', 'Pending supplier bills',
    ...(supplierBills.length?supplierBills.map(row=>`${row.reference} · ${formatAccountsMoney(row.balance)}${row.due?' · Due '+row.due:''}`):['None reported by Accounts.']),
    '', 'Statement reconciliation',
    ...reconciliation.map(row=>`${bankNames[row.bank]||row.bank} · ${row.count?row.count+' pending · '+row.from+' to '+row.to:'No unmatched imported lines'} · Imported through ${row.latest||'no statement entered'}`),
    ...(warnings.length?['','Journal notes',...warnings]:[]),
    ...(notes?['','Accountant’s notes',notes]:[])
  ].join('\n');
}
