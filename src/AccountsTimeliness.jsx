import React,{useEffect,useRef,useState} from 'react';
import {bankTimingLabels,recurringTimeliness,weeklyCompletionSlots} from './accounts-timeliness.mjs';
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
const weeklyKinds=new Set(['petty','report']);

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
       if(!entries)return <td key={month}><span className="accounts-timing-empty" aria-label="No scheduled period">—</span></td>;
       const slots=weeklyKinds.has(row.kind)?weeklyCompletionSlots(month,entries,today):null;
       const weekLabel=slot=>'Week ending '+labelDay(slot.to)+' · '+(taskTiming[slot.status]?.name||'No scheduled period');
       const marks=entries.map(task=>recurringTimeliness(task,today));
       const statuses=slots?slots.map(weekLabel):[...new Set(marks)].map(status=>marks.filter(mark=>mark===status).length+' '+taskTiming[status].name.toLowerCase());
       return <td key={month}><button type="button" className="accounts-matrix-cell"
        aria-label={[title,labelMonth(month),...statuses].join(' · ')}
        aria-pressed={selected?.title===title&&selected?.month===month} onClick={()=>select({title,month})}>
        {slots?<span className="accounts-week-strip" aria-hidden="true">{slots.map(slot=><i key={slot.to} data-timing={slot.status} title={weekLabel(slot)}/>)}</span>:
         marks.map((status,index)=><span key={entries[index].id} aria-hidden="true" data-timing={status}>{taskTiming[status].mark}</span>)}
       </button></td>;
      })}
     </tr>)}</tbody>
    </table>
   </div>
   <p className="accounts-timing-legend">
    <span data-timing="onTime"><i className="accounts-week-key" data-timing="onTime" aria-hidden="true"/>✓ On time</span>
    <span data-timing="late"><i className="accounts-week-key" data-timing="late" aria-hidden="true"/>
     <i className="accounts-week-key" data-timing="overdue" aria-hidden="true"/>× Late or overdue</span>
    <span data-timing="open"><i className="accounts-week-key" data-timing="open" aria-hidden="true"/>○ Open</span>
    <span data-timing="unknown"><i className="accounts-week-key" data-timing="unknown" aria-hidden="true"/>? Date unknown</span>
    <span><i className="accounts-week-key" data-timing="empty" aria-hidden="true"/>— No scheduled period</span>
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
  <div className="accounts-bank-scroll">
   <ol className="accounts-bank-months">
    {months.map(value=>{
     const counts=periods.get(value)?.counts||{};
     const completed=(counts.early||0)+(counts.near||0)+(counts.late||0)+(counts.unknown||0);
     const pending=(counts.open||0)+(counts.overdue||0);
     const hasLines=completed+pending>0;
     const description=hasLines?`${countLabel.format(completed)} completed · ${countLabel.format(pending)} pending`:'No statement lines';
     return <li key={value}><button type="button" aria-label={labelMonth(value)+' · '+description}
      aria-pressed={month===value} onClick={()=>setPickedMonth(value)}>
      <span className="accounts-bank-track" aria-hidden="true">
       {hasLines?<>{completed>0&&<i data-total="completed" style={{flexGrow:completed}}/>}
        {pending>0&&<i data-total="pending" style={{flexGrow:pending}}/>}</>:<i data-total="empty"/>}
      </span>
      <span>{monthShort.format(monthDate(value))}<small>{value.slice(2,4)}</small></span>
      <span className="accounts-bank-counts" aria-hidden="true">{hasLines?<>
       <span data-total="completed">{countLabel.format(completed)} done</span>
       <span data-total="pending">{countLabel.format(pending)} pending</span>
      </>:'—'}</span>
     </button></li>;
    })}
   </ol>
  </div>
  <p className="accounts-timing-legend accounts-bank-key">
   <span><i data-total="completed" aria-hidden="true"/>Completed</span>
   <span><i data-total="pending" aria-hidden="true"/>Pending</span>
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
