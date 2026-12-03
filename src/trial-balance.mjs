const amount = value => Number(value) || 0;

export function buildTrialBalance(heads,records,start,end) {
  const accounts = new Map(heads.map(([name,type]) => [name,{name,type,opening:0,movement:0}]));
  for (const record of records) {
    if (!record.date || record.date > end) continue;
    const bucket = start && record.date < start ? 'opening' : 'movement';
    for (const posting of record.postings || []) {
      if (!posting.head) continue;
      if (!accounts.has(posting.head)) accounts.set(posting.head,{name:posting.head,type:'Unclassified',opening:0,movement:0});
      accounts.get(posting.head)[bucket] += amount(posting.debit) - amount(posting.credit);
    }
  }

  const rows = Array.from(accounts.values(),account => ({...account,balance:account.opening+account.movement}));
  const totals = rows.reduce((sum,row) => {
    sum.debit += Math.max(0,row.balance);
    sum.credit += Math.max(0,-row.balance);
    return sum;
  },{debit:0,credit:0});
  return {rows,...totals};
}

export function buildTrialLedger(records,head,opening) {
  const entries = records.flatMap(record => {
    const postings = (record.postings || []).filter(posting => posting.head === head);
    if (!postings.length) return [];
    const amounts = postings.reduce((sum,posting) => {
      sum.debit += amount(posting.debit);
      sum.credit += amount(posting.credit);
      return sum;
    },{debit:0,credit:0});
    return [{record,...amounts}];
  }).sort((a,b) => a.record.date.localeCompare(b.record.date));

  let balance = opening;
  const rows = entries.map(row => {
    balance += row.debit-row.credit;
    return {...row,balance};
  });
  return {rows,closing:balance};
}
