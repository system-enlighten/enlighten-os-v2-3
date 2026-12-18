export const isCashPosting=record=>record.entryType!=='Contra'&&/^cash$/i.test(String(record.bank||'').trim());
export function reconciliationIds(records){return new Set(records.filter(r=>r.kind==='reconciliation').flatMap(r=>Array.isArray(r.matchIds)?r.matchIds:r.matchId?[r.matchId]:[]));}
export function statementReconciliation(statement,records){return records.find(r=>r.kind==='reconciliation'&&(r.statementId===statement.id||r.bank===statement.bank&&r.date===statement.date&&r.direction===statement.direction&&r.amount===statement.amount&&String(r.reference||'').toLowerCase()===String(statement.reference||'').toLowerCase()));}
export function receiptBookDetails(receipt,invoice){
 if(receipt.kind!=='receipt')return receipt;
 return {...receipt,head:receipt.head||'Accounts Receivable',
  beneficiary:receipt.beneficiary||invoice?.client||'',
  billNumber:receipt.billNumber||invoice?.sourceNumber||invoice?.number||'',
  description:receipt.description||'Invoice receipt'};
}

export function bankBookEntries(records,bank){
 const byId=new Map(records.map(record=>[record.id,record]));
 const matched=reconciliationIds(records.filter(r=>r.kind!=='reconciliation'||r.bank===bank));let balance=0;
 return records.map((r,index)=>({...r,index})).filter(r=>(r.postings||[]).some(p=>p.head===bank&&(p.debit||p.credit))).sort((a,b)=>String(a.date).localeCompare(String(b.date))||a.index-b.index).map(r=>{
  const net=(r.postings||[]).filter(p=>p.head===bank).reduce((n,p)=>n+(p.debit||0)-(p.credit||0),0);balance+=net;
  return {...receiptBookDetails(r,byId.get(r.invoiceId)),bookAmount:Math.abs(net),bookDirection:net>=0?'Inflow':'Outflow',runningBalance:balance,reconciled:r.kind==='reconciliation'&&r.bank===bank||matched.has(r.id),status:bank==='Cash'&&r.kind!=='opening'?'Cash book':r.kind==='reconciliation'&&r.bank===bank?'Categorized':matched.has(r.id)?'Matched':r.kind==='opening'?'Opening':'Manually Added'};
 });
}


const statementKey=r=>JSON.stringify([r.bank,r.date,r.direction,r.amount,String(r.reference||'').toLowerCase()]);
export function reconciliationIndex(records){
 const byId=new Map(),byKey=new Map();
 for(const r of records){if(r.kind!=='reconciliation')continue;if(r.statementId&&!byId.has(r.statementId))byId.set(r.statementId,r);const key=statementKey(r);if(!byKey.has(key))byKey.set(key,r);}
 return row=>byId.get(row.id)||byKey.get(statementKey(row));
}
export function reconciliationCategoryError(head,category,direction,expenseRefund=false){
 if(!head||!category)return 'Select a ledger head for this unmatched statement line.';
 const expense=category==='Expense'||category==='Direct expense';
 if(expenseRefund)return direction==='Inflow'&&expense?'':'Choose an expense ledger for this deposit refund.';
 if(head==='Employee Advances')return 'Post the employee advance in Debit / Credit before reconciling.';
 if(head==='Accounts Receivable')return 'Record a receipt against the invoice before reconciling.';
 if(direction==='Inflow'&&expense)return 'Select Expense refund or reversal to use an expense ledger for this deposit.';
 if(direction==='Outflow'&&category==='Revenue')return 'Choose a ledger that accepts withdrawals.';
 return '';
}
