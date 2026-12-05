import React,{useEffect,useRef,useState} from 'react';
import {bankTimingLabels,recurringTimeliness} from './accounts-timeliness.mjs';
import {bankNames} from './accounts-task-summary.mjs';

const monthShort=new Intl.DateTimeFormat('en-IN',{month:'short',timeZone:'UTC'});
const monthLong=new Intl.DateTimeFormat('en-IN',{month:'long',year:'numeric',timeZone:'UTC'});
const dayLabel=new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const monthDate=month=>new Date(month+'-01T00:00:00Z');
const labelMonth=month=>monthLong.format(monthDate(month));
const labelDay=day=>dayLabel.format(new Date(day+'T00:00:00Z'));
const localDay=new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Kolkata'});
const countLabel=new Intl.NumberFormat('en-IN');
const taskTiming={
 onTime:{mark:'✓',name:'On time'},late:{mark:'×',name:'Completed late'},overdue:{mark:'×',name:'Overdue'},
 open:{mark:'○',name:'Open'},unknown:{mark:'?',name:'Completion date unknown'}
};
const rowOrder=['payroll','petty','report','3b','2b'];

export function RecurringMatrix({months,tasks,today}){
 const [selected,select]=useState(null),scroll=useRef(null);
 const groups=new Map();
 for(const task of tasks){
  if(!groups.has(task.title))groups.set(task.title,{kind:task.kind,months:new Map()});
  const cells=groups.get(task.title).months,month=task.to.slice(0,7);
  if(!cells.has(month))cells.set(month,[]);
  cells.get(month).push(task);
 }
 const rows=[...groups].sort(([a,one],[b,two])=>rowOrder.indexOf(one.kind)-rowOrder.indexOf(two.kind)||a.localeCompare(b));
 const hasRows=rows.length>0;
 useEffect(()=>{if(scroll.current)scroll.current.scrollLeft=scroll.current.scrollWidth;},[hasRows]);
 const details=selected?groups.get(selected.title)?.months.get(selected.month):null;
 return <section className="accounts-tasks-panel accounts-tasks-matrix" aria-labelledby="accounts-matrix-title">
  <header className="accounts-tasks-panel-header"><h2 id="accounts-matrix-title">Monthly completion</h2></header>
  {!rows.length?<p className="accounts-task-message">Completion history will appear as recurring tasks are scheduled.</p>:<>
   <div className="accounts-matrix-scroll" ref={scroll} tabIndex={0} aria-label="12-month completion matrix">
    <table className="accounts-timing-matrix">
     <thead><tr><th scope="col">Task</th>{months.map(month=><th scope="col" key={month} aria-label={labelMonth(month)}>
      {monthShort.format(monthDate(month))}<small>{month.slice(2,4)}</small>
     </th>)}</tr></thead>
     <tbody>{rows.map(([title,row])=><tr key={title}><th scope="row">{title}</th>
      {months.map(month=>{
       const entries=row.months.get(month);
       const marks=entries?.map(task=>recurringTimeliness(task,today));
       const statuses=marks&&[...new Set(marks)].map(status=>marks.filter(mark=>mark===status).length+' '+taskTiming[status].name.toLowerCase());
       return <td key={month}>{entries?<button type="button" className="accounts-matrix-cell"
        aria-label={[title,labelMonth(month),...statuses].join(' · ')}
        aria-pressed={selected?.title===title&&selected?.month===month} onClick={()=>select({title,month})}>
        {marks.map((status,index)=><span key={entries[index].id} aria-hidden="true" data-timing={status}>{taskTiming[status].mark}</span>)}
       </button>:<span className="accounts-timing-empty" aria-label="No scheduled period">—</span>}</td>;
      })}
     </tr>)}</tbody>
    </table>
   </div>
   <p className="accounts-timing-legend">
    <span data-timing="onTime">✓ On time</span><span data-timing="late">× Late or overdue</span>
    <span data-timing="open">○ Open</span><span data-timing="unknown">? Date unknown</span><span>— No scheduled period</span>
   </p>
   {details&&<div className="accounts-timing-detail" aria-live="polite">
    <strong>{selected.title} · {labelMonth(selected.month)}</strong>
    <ul>{details.map(task=>{
     const timing=taskTiming[recurringTimeliness(task,today)].name;
     const completed=task.completedAt&&new Date(task.completedAt);
     return <li key={task.id}>{labelDay(task.from)} – {labelDay(task.to)} · {timing} · Due {labelDay(task.due)}
      {completed&&Number.isFinite(+completed)?' · Completed '+localDay.format(completed):''}</li>;
    })}</ul>
   </div>}
  </>}
 </section>;
}

const bankOrder=Object.keys(bankTimingLabels);
export function BankTiming({months,banks,today}){
 const [bank,setBank]=useState(''),[pickedMonth,setPickedMonth]=useState('');
 const current=banks.find(row=>row.bank===bank)||banks[0];
 const periods=new Map((current?.periods||[]).map(period=>[period.month,period]));
 const month=pickedMonth||months.findLast(value=>periods.has(value))||months.at(-1);
 const selected=periods.get(month);
 const timingText=counts=>bankOrder.filter(key=>counts[key]).map(key=>[key,countLabel.format(counts[key])]);
 return <section className="accounts-bank-timing" aria-label="12-month reconciliation timeline">
  <header>
   <h3>12-month timeline</h3>
   {banks.length>1&&<label>Bank <select value={current.bank} onChange={event=>{setBank(event.target.value);setPickedMonth('');}}>
    {banks.map(row=><option key={row.bank} value={row.bank}>{bankNames[row.bank]||row.bank}</option>)}
   </select></label>}
  </header>
  <p>Statement lines are due the Monday after their statement week. Colours compare the recorded reconciliation date with that deadline.</p>
  <div className="accounts-bank-scroll">
   <ol className="accounts-bank-months">
    {months.map(value=>{
     const counts=periods.get(value)?.counts||{};
     const timing=timingText(counts);
     return <li key={value}><button type="button" aria-label={labelMonth(value)+' · '+(timing.map(([key,count])=>count+' '+bankTimingLabels[key]).join(', ')||'No statement lines')}
      aria-pressed={month===value} onClick={()=>setPickedMonth(value)}>
      <span className="accounts-bank-track" aria-hidden="true">
       {timing.length?timing.map(([key])=><i key={key} data-timing={key} style={{flexGrow:counts[key]}}/>):<i data-timing="empty"/>}
      </span>
      <span>{monthShort.format(monthDate(value))}<small>{value.slice(2,4)}</small></span>
     </button></li>;
    })}
   </ol>
  </div>
  <p className="accounts-timing-legend">{bankOrder.map(key=><span key={key}><i data-timing={key} aria-hidden="true"/>{bankTimingLabels[key]}</span>)}
   <span><i data-timing="empty" aria-hidden="true"/>No statement lines</span>
  </p>
  <div className="accounts-timing-detail" aria-live="polite">
   <strong>{labelMonth(month)}{current?' · '+(bankNames[current.bank]||current.bank):''}</strong>
   {selected?<><p>{timingText(selected.counts).map(([key,count])=>count+' '+bankTimingLabels[key].toLowerCase()).join(' · ')}</p>
    {selected.pending.length>0&&<ul className="accounts-bank-pending">{selected.pending.map(week=><li key={week.due}>
     <span>{labelDay(week.from)}{week.to!==week.from?' – '+labelDay(week.to):''}</span>
     <span>{countLabel.format(week.count)} pending</span>
     <span data-timing={week.due<today?'overdue':'open'}>Due {labelDay(week.due)}</span>
    </li>)}</ul>}
   </>:<p>No imported statement lines for this month.</p>}
  </div>
 </section>;
}
