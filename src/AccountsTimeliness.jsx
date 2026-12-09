import React,{useEffect,useRef,useState} from 'react';
import {bankTimingLabels,completionPeriods,coreAccountTaskTitles,recurringTimeliness,weeklyCompletionSlots} from './accounts-timeliness.mjs';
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
 onTime:{name:'Completed on time'},late:{name:'Completed late'},overdue:{name:'Overdue'},
 open:{name:'Open'},noData:{name:'No statement lines imported'},unknown:{name:'Completed, date unknown'}
};
const rowOrder=Object.keys(coreAccountTaskTitles);
const weeklyKinds=new Set(['machine-attendance','bank','petty','report']);
const weekLabel=slot=>[`Week ${slot.week}`,...slot.periods.map(period=>
 `Ending ${labelDay(period.to)} · ${taskTiming[period.status]?.name||'No scheduled period'}${period.total?' · '+period.pending+' of '+period.total+' pending':''}`)].join(' · ');

function WeeklyMarks({slots}){
 return <span className="accounts-week-strip" aria-hidden="true">{slots.map(slot=>
  <span key={slot.week} title={weekLabel(slot)}><small>{slot.week}</small><i data-timing={slot.status}/></span>
 )}</span>;
}

export function RecurringMatrix({months,tasks,today,kind}){
 const [selected,select]=useState(null),scroll=useRef(null);
 const groups=new Map();
 for(const task of tasks.filter(task=>rowOrder.includes(task.kind)&&(!kind||task.kind===kind))){
  const title=coreAccountTaskTitles[task.kind];
  if(!groups.has(title))groups.set(title,{kind:task.kind,months:new Map()});
  const cells=groups.get(title).months,month=task.to.slice(0,7);
  if(!cells.has(month))cells.set(month,[]);
  cells.get(month).push(task);
 }
 for(const [periodKind,title] of Object.entries(coreAccountTaskTitles)){
  if(kind&&kind!==periodKind)continue;
  if(!groups.has(title))groups.set(title,{kind:periodKind,months:new Map()});
  const cells=groups.get(title).months;
  for(const month of months){
   const saved=cells.get(month)||[];
   const recorded=new Set(saved.map(task=>task.to));
   cells.set(month,[...saved,...completionPeriods(month,periodKind).filter(period=>!recorded.has(period.to))
    .map(period=>({...period,unrecorded:true,noStatements:periodKind==='bank'}))].sort((a,b)=>a.to.localeCompare(b.to)));
  }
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
       const entries=row.months.get(month)||[];
       const slots=weeklyKinds.has(row.kind)?weeklyCompletionSlots(month,entries,today,row.kind):null;
       if(!entries.length)return <td key={month}><span role="img" aria-label="No scheduled period">
        {slots?<WeeklyMarks slots={slots}/>:<span className="accounts-timing-empty">—</span>}
       </span></td>;
       const marks=entries.map(task=>recurringTimeliness(task,today));
       const displayMark=(task,status)=>task.status==='Completed'?['✓','completed']:status==='overdue'?['×','overdue']:['—','neutral'];
       const statuses=slots?slots.map(weekLabel):[...new Set(marks)].map(status=>marks.filter(mark=>mark===status).length+' '+taskTiming[status].name.toLowerCase());
       return <td key={month}><button type="button" className="accounts-matrix-cell"
        aria-label={[title,labelMonth(month),...statuses].join(' · ')}
        aria-pressed={selected?.title===title&&selected?.month===month} onClick={()=>select({title,month})}>
        {slots?<WeeklyMarks slots={slots}/>:
         marks.map((status,index)=>{
          const [mark,color]=displayMark(entries[index],status);
          return <span key={entries[index].id} aria-hidden="true" data-timing={color}>{mark}</span>;
         })}
       </button></td>;
      })}
     </tr>)}</tbody>
    </table>
   </div>
   <p className="accounts-timing-legend">
    <span data-timing="completed"><i className="accounts-week-key" data-timing="completed" aria-hidden="true"/>Completed</span>
    <span data-timing="overdue"><i className="accounts-week-key" data-timing="overdue" aria-hidden="true"/>Overdue</span>
   </p>
   {details&&<div className="accounts-timing-detail" aria-live="polite">
    <strong>{selected.title} · {labelMonth(selected.month)}</strong>
    <ul>{details.map(task=>{
     const timing=taskTiming[recurringTimeliness(task,today)].name;
     const completed=task.completedAt&&new Date(task.completedAt);
     return <li key={task.id}>{labelDay(task.from)} – {labelDay(task.to)} · {timing}{task.unrecorded&&timing==='Overdue'?' (completion not recorded)':''} · Due {labelDay(task.due)}{task.kind==='machine-attendance'?' at 1:00 PM IST':''}{task.total?' · '+task.pending+' of '+task.total+' pending':''}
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
