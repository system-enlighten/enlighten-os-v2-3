const amount = value => Number(value) || 0;
const DEBIT_NORMAL_TYPES = new Set(['Asset', 'Direct expense', 'Expense']);
const CREDIT_NORMAL_TYPES = new Set(['Liability', 'Revenue']);

export function trialBalanceSides(row) {
  const value = amount(row?.balance);
  if (!value) return {debit:0,credit:0};
  const type = String(row?.type || '');
  if (DEBIT_NORMAL_TYPES.has(type)) return {debit:value,credit:0};
  if (CREDIT_NORMAL_TYPES.has(type) || (type === 'Equity' && !/drawings?/i.test(String(row?.name || '')))) {
    return {debit:0,credit:-value};
  }
  return value >= 0 ? {debit:value,credit:0} : {debit:0,credit:-value};
}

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
    const {debit,credit} = trialBalanceSides(row);
    sum.debit += debit;
    sum.credit += credit;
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
