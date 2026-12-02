export function accountsTaskSessions(entries){
 const sessions=new Map();
 for(const entry of entries){
  const key=entry.sessionStart;
  if(!sessions.has(key))sessions.set(key,[]);
  sessions.get(key).push(entry);
 }
 return [...sessions].map(([start,activity])=>{
  const reconciliations=new Map(),payroll=new Map();
  const unique=new Map();
  for(const entry of activity){
   const key=entry.kind+'|'+entry.recordId;
   if(!unique.has(key)||entry.recordedAt>unique.get(key).recordedAt)unique.set(key,entry);
  }
  for(const entry of unique.values()){
   if(entry.kind==='reconciliation'&&entry.date){
    const bank=entry.bank||'Bank';
    const range=reconciliations.get(bank)||{bank,from:entry.date,to:entry.date,count:0};
    range.from=entry.date<range.from?entry.date:range.from;
    range.to=entry.date>range.to?entry.date:range.to;
    range.count++;
    reconciliations.set(bank,range);
   }
   if(entry.kind==='payroll'){
    const month=entry.date.slice(0,7);
    const run=payroll.get(month)||{month,count:0,total:0};
    run.count++;
    run.total+=entry.amount||0;
    payroll.set(month,run);
   }
  }
  return {start,activity:[...unique.values()],reconciliations:[...reconciliations.values()],payroll:[...payroll.values()]};
 }).sort((a,b)=>b.start.localeCompare(a.start));
}
