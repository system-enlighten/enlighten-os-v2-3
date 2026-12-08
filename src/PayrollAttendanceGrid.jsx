import React,{useEffect,useRef,useState} from 'react';
import './PayrollAttendanceGrid.css';
import {payrollWorkDay,systemLateWarningCutoff} from './payroll-work-schedule.mjs';

const monthName=new Intl.DateTimeFormat('en',{month:'long',timeZone:'UTC'});
const weekday=new Intl.DateTimeFormat('en',{weekday:'short',timeZone:'UTC'});
const codeLabels={P:'Present',L:'Late',I:'Incomplete punch',H:'Holiday',S:'Site visit',A:'Absent'};
function timeLabel(time){
 const match=/^(\d{1,2}):(\d{2})/.exec(time||'');
 if(!match)return '';
 const hour=Number(match[1]);
 return (hour%12||12)+':'+match[2]+(hour<12?' AM':' PM');
}

export default function PayrollAttendanceGrid({year,month,latestMonth,employee,employees,selectEmployee,rows,holidays,visits,overtime=[],busy,readOnly,onEdit,today,machineAvailable,loading}){
 const [showKey,setShowKey]=useState(false);
 const scroll=useRef(null);
 useEffect(()=>{
  if(showKey)return;
  const target=scroll.current?.querySelector('[data-month="'+month+'"]');
  if(target){
   const header=scroll.current.querySelector('thead');
   scroll.current.scrollTop=Math.max(0,target.offsetTop-(header?.offsetHeight||0));
  }
 },[month,showKey]);
 const monthGroups=Array.from({length:latestMonth},(_,offset)=>{
  const index=latestMonth-offset-1;
  const monthly=year+'-'+String(index+1).padStart(2,'0');
  const days=new Date(Date.UTC(Number(year),index+1,0)).getUTCDate();
  return {monthly,name:monthName.format(new Date(monthly+'-01')),days:Array.from({length:days},(_,dayIndex)=>{
   const date=monthly+'-'+String(dayIndex+1).padStart(2,'0');
   const day=rows.get(date),holiday=holidays.get(date),siteVisits=visits.get(date)||[];
   const officeIn=day?.checkIn||'',officeOut=day?.checkOut||'';
   const systemIn=day?.system?.checkIn||'',systemOut=day?.system?.checkOut||'';
   const machineIn=day?.machine?.checkIn||'',machineOut=day?.machine?.checkOut||'';
   const entry=[officeIn,...siteVisits.map(visit=>visit.start)].filter(Boolean).sort()[0];
   const exit=[officeOut,...siteVisits.map(visit=>visit.end)].filter(Boolean).sort().at(-1);
   const schedule=payrollWorkDay(date);
   const arrival=day?.warningArrival||schedule.arrival;
   const late=Boolean(officeIn&&!holiday&&!schedule.dayOff&&officeIn>(day?.source==='System'?systemLateWarningCutoff:arrival));
   const code=holiday?'H':siteVisits.some(visit=>!visit.end)?'I':siteVisits.length?'S':officeIn&&officeOut?(late?'L':'P'):officeIn||officeOut?'I':'';
   const machineAbsent=machineAvailable&&!loading&&date<today&&!holiday&&!schedule.dayOff&&!machineIn&&!machineOut;
   const visitContext=siteVisits.map(visit=>['Site visit',visit.details,visit.work,
    [timeLabel(visit.start),timeLabel(visit.end)].filter(Boolean).join(' – ')].filter(Boolean).join(' · ')).join('\n');
   const overtimeContext=overtime.filter(entry=>entry.date===date).map(entry=>['Office overtime',entry.details,
    [timeLabel(entry.start),timeLabel(entry.end)].filter(Boolean).join(' – ')].filter(Boolean).join(' · ')).join('\n');
   const explanation=(time,limit,reason,extra='')=>time?([reason,time>limit?visitContext:'',time>limit?extra:''].filter(Boolean).join('\n')||
    (time>limit?'No reason recorded.':undefined)):undefined;
   const latePunch=time=>Boolean(time&&!holiday&&!schedule.dayOff&&time>arrival);
   return {date,label:(index+1)+'/'+(dayIndex+1),entry,exit,systemIn,systemOut,machineIn,machineOut,
    systemLate:Boolean(systemIn&&!holiday&&!schedule.dayOff&&(systemIn>systemLateWarningCutoff||day?.system?.lateWarning)),machineLate:latePunch(machineIn),lateReason:day?.system?.lateReason,
    lateWarning:day?.system?.lateWarning,machineWarning:day?.machineWarning,departure:schedule.highlightedDeparture,
    machineAbsent,systemInReason:explanation(systemIn,systemLateWarningCutoff,day?.system?.lateReason),
    machineInReason:explanation(machineIn,arrival,day?.system?.machineLateReason||day?.system?.lateReason),
    systemOutReason:explanation(systemOut,schedule.highlightedDeparture,null,overtimeContext),
    machineOutReason:explanation(machineOut,schedule.highlightedDeparture,null,overtimeContext),
    dayOff:schedule.dayOff,holiday,code:day?.system?.lateWarning&&!holiday&&!siteVisits.length&&code==='P'?'L':code,siteVisits,source:day?.source||''};
  })};
 });
 return <section className="payroll-attendance-sheet" aria-label="Yearly attendance grid">
  {showKey?<dl className="payroll-grid-key">{Object.entries(codeLabels).map(([code,label])=><React.Fragment key={code}><dt>{code}</dt><dd>{label}</dd></React.Fragment>)}<dt>IST</dt><dd>From 2 December 2026, office hours are Monday–Friday, 9:00 AM–7:00 PM. Lunch is 1:00–1:30 PM and rest is 1:30–2:00 PM. From December 2026, Saturday and Sunday are weekly days off.</dd></dl>:
   <div className="payroll-grid-scroll" ref={scroll} tabIndex={0} aria-label="Attendance calendar, scroll to view dates">
    <table className="payroll-grid-table">
     <thead><tr><th className="payroll-grid-label">{year}</th><th colSpan={31}>P · Present &nbsp; L · Late &nbsp; I · Incomplete punch &nbsp; H · Holiday &nbsp; S · Site visit</th></tr></thead>
     {monthGroups.map(({monthly,name,days})=>{
      const blank=Array.from({length:31-days.length},(_,i)=><td key={'blank-'+i} className="payroll-grid-empty"/>);
      return <tbody key={monthly} data-month={monthly}>
       <tr className="payroll-grid-dates"><th scope="row" className="payroll-grid-label">{name}</th>{days.map(day=><th key={day.date} scope="col"><time dateTime={day.date}>{day.label}</time></th>)}{blank}</tr>
       <tr className="payroll-grid-weekdays"><th className="payroll-grid-label"/>{days.map(day=><td key={day.date}>{day.dayOff?<span className="payroll-grid-weekly-off" title="Weekly day off">{day.dayOff}</span>:weekday.format(new Date(day.date))}</td>)}{blank}</tr>
       <tr className="payroll-grid-status"><th scope="row" className="payroll-grid-label"><span className="payroll-grid-sr">Status</span></th>{days.map(day=><td key={day.date} title={day.holiday?.details||[codeLabels[day.code],day.source].filter(Boolean).join(' · ')}>
        {day.code}{day.holiday&&(day.entry||day.exit)&&!readOnly&&<button type="button" disabled={busy} className="payroll-grid-entry-link" onClick={()=>onEdit(day.holiday)} title={day.holiday.details}>Edit</button>}
        {day.siteVisits.map(visit=>{
         const times=[timeLabel(visit.start),timeLabel(visit.end)].filter(Boolean).join(' – ');
         const context=['Site visit',visit.details,visit.work,times].filter(Boolean).join(' · ');
         return readOnly||visit.source?<small key={visit.id} className="payroll-grid-visit-time" title={context}>{timeLabel(visit.end||visit.start)}</small>:
          <button key={visit.id} type="button" disabled={busy} className="payroll-grid-entry-link" onClick={()=>onEdit(visit)} title={context}>
           {timeLabel(visit.end||visit.start)}
          </button>;
        })}
       </td>)}{blank}</tr>
       <tr className="payroll-grid-times"><th scope="row" className="payroll-grid-label">System In</th>{days.map(day=>{
        if(!day.systemIn&&!day.systemOut&&(day.holiday||day.dayOff))return <td key={day.date} rowSpan={2} className="payroll-grid-day-off">
         {day.holiday&&!readOnly?<button type="button" disabled={busy} title={day.holiday.details} onClick={()=>onEdit(day.holiday)}>{day.holiday.details}</button>:<span>{day.holiday?.details||day.dayOff}</span>}
        </td>;
        return <td key={day.date} className={day.systemLate?'payroll-grid-late':undefined} title={day.systemInReason}>{timeLabel(day.systemIn)}{day.lateWarning&&<small className="payroll-grid-warning">Warning{day.lateReason&&' · '+day.lateReason}</small>}</td>;
       })}{blank}</tr>
       <tr className="payroll-grid-times"><th scope="row" className="payroll-grid-label">System Out</th>{days.filter(day=>day.systemIn||day.systemOut||!day.holiday&&!day.dayOff).map(day=><td key={day.date} className={day.systemOut>=day.departure?'payroll-grid-late-out':undefined} title={day.systemOutReason}>{timeLabel(day.systemOut)}</td>)}{blank}</tr>
       <tr className="payroll-grid-times payroll-grid-machine"><th scope="row" className="payroll-grid-label">Machine In</th>{days.map(day=>{
        if(!day.machineIn&&!day.machineOut&&(day.holiday||day.dayOff||day.machineAbsent))return <td key={day.date} rowSpan={2}
          className={day.machineAbsent?'payroll-grid-absent':'payroll-grid-day-off'} title={day.holiday?.details}>
          {day.dayOff&&!day.holiday?<span>{day.dayOff}</span>:day.holiday?.details||'Absent'}
        </td>;
        return <td key={day.date} className={day.machineLate?'payroll-grid-late':undefined} title={day.machineInReason}>
          {timeLabel(day.machineIn)}{day.machineWarning&&<small className="payroll-grid-warning">Warning</small>}
        </td>;
       })}{blank}</tr>
       <tr className="payroll-grid-times payroll-grid-machine"><th scope="row" className="payroll-grid-label">Machine Out</th>{days
        .filter(day=>day.machineIn||day.machineOut||!day.holiday&&!day.dayOff&&!day.machineAbsent)
        .map(day=><td key={day.date} className={day.machineOut>=day.departure?'payroll-grid-late-out':undefined} title={day.machineOutReason}>{timeLabel(day.machineOut)}</td>)}{blank}</tr>
      </tbody>;
     })}
    </table>
   </div>}
  <nav className="payroll-grid-tabs" aria-label="Attendance sheets">
   {employees.map(person=><button type="button" key={person.id} aria-pressed={!showKey&&employee===String(person.id)} onClick={()=>{selectEmployee(String(person.id));setShowKey(false);}}>{person.name}</button>)}
   <button type="button" aria-pressed={showKey} onClick={()=>setShowKey(true)}>Attendance key</button>
  </nav>
 </section>;
}
