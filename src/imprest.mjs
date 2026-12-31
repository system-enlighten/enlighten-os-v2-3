// An employee's own asset sub-ledger, not the company's Cash or Bank.
export const isImprestHead=name=>/^Imprest\s*\|\s*[^|]+$/i.test(String(name||'').trim());
export const imprestAccounts=chart=>chart.filter(([name,type])=>type==='Asset'&&isImprestHead(name)).map(([name])=>name);
export const paymentAccounts=chart=>['IDFC','Cash',...imprestAccounts(chart)];
export const isImprestAccount=(name,chart)=>imprestAccounts(chart).includes(name);
export function normalizePaymentSource(row,chart) {
 // Respect explicitly selected employee funding accounts for cash payments;
 // preserve the old cash-mode default for ordinary cash payments.
 return row.entryType!=='Contra'&&/^cash$/i.test(String(row.paymentMode||'').trim())&&!isImprestAccount(row.bank,chart)
  ? {...row,bank:'Cash'}:row;
}
export function imprestPaymentError(row,chart) {
 if(!isImprestAccount(row.bank,chart))return '';
 if(row.entryType==='Contra'||row.direction!=='Outflow')return 'Use a bank or company Cash entry to fund or return employee imprest.';
 if(!['Expense','Direct expense'].includes(chart.find(([name])=>name===row.head)?.[1]))return 'Choose an expense head for an employee imprest payment.';
 return '';
}
export function imprestLedger(records,head){
 let balance=0;
 return records.filter(r=>r.postings?.some(p=>p.head===head&&(p.debit||p.credit)))
  .slice().sort((a,b)=>String(a.date).localeCompare(String(b.date))).map(record=>{
   const net=record.postings.filter(p=>p.head===head).reduce((n,p)=>n+(Number(p.debit)||0)-(Number(p.credit)||0),0);
   balance+=net;
   return {record,net,balance};
  });
}
export function historicalImprestSuggestions(records,chart){
 const categories=new Map(chart.map(([head,type])=>[head,type]));
 const accounts=imprestAccounts(chart);
 return records.filter(r=>r.kind==='transaction'&&r.bank==='Cash'&&r.direction==='Outflow'&&['Expense','Direct expense'].includes(categories.get(r.head)))
  .flatMap(record=>{
   const party=String(record.beneficiary||'').trim().toLowerCase();
   const matches=accounts.filter(head=>head.split('|')[1].trim().toLowerCase()===party);
   return matches.length===1?[{record,account:matches[0]}]:[];
  });
}
