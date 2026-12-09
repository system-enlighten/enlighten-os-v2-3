import React,{useEffect,useRef,useState} from 'react';
import './PayrollAttendanceGrid.css';
import {machineAttendanceStatus,payrollWorkDay,systemLateWarningCutoff} from './payroll-work-schedule.mjs';

import {attendanceSourceOptions,needsAttendanceChoices} from './payroll-attendance-review.mjs';

const monthName=new Intl.DateTimeFormat('en',{month:'long',timeZone:'UTC'});
const weekday=new Intl.DateTimeFormat('en',{weekday:'short',timeZone:'UTC'});
const codeLabels={P:'Present',L:'Late',H:'Holiday',A:'Absent',HD:'Half day',O:'Overtime'};
function durationLabel(minutes){
 const hours=Math.floor(minutes/60),remainder=minutes%60;
 return [hours?hours+'h':'',remainder?remainder+'m':''].filter(Boolean).join(' ')||'0h';
}
function timeLabel(time){
 const match=/^(\d{1,2}):(\d{2})/.exec(time||'');
 if(!match)return '';
 const hour=Number(match[1]);
 return (hour%12||12)+':'+match[2]+(hour<12?' AM':' PM');
}

export default function PayrollAttendanceGrid({year,month,latestMonth,employee,employees,selectEmployee,rows,holidays,visits,overtime=[],review,now,machineAvailable,loading}){
 const [showKey,setShowKey]=useState(false);
 const scroll=useRef(null);
 useEffect(()=>{
  if(showKey)return;
  const target=scroll.current?.querySelector('[data-month="'+month+'"]');
  if(target){
   const header=scroll.current.querySelector('thead');
   scroll.current.scrollTop=Math.max(0,target.offsetTop-(header?.offsetHeight||0));
  }
 },[month,showKey,!!review]);
 useEffect(()=>{if(review)setShowKey(false);},[!!review]);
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
   const machineStatus=machineAvailable&&!loading?machineAttendanceStatus(date,machineIn,machineOut,now):'';
   const siteCovered=siteVisits.some(visit=>visit.start&&visit.end>visit.start);
   const correction=day?.system?.correctionReason;
   const machineAbsent=machineStatus==='Absent'&&!holiday&&!schedule.dayOff&&!siteCovered&&!correction;
   const machineMissed=machineStatus==='Missed'&&!siteCovered&&!correction;
   const lateMinutes=day?.lateMinutes||0,overtimeMinutes=day?.overtimeMinutes||0;
   const complete=entry&&exit&&entry<exit&&(officeIn&&officeOut||siteCovered)&&!siteVisits.some(visit=>!visit.start||!visit.end);
   const code=holiday?'H':complete?(day?.halfDay?'HD':lateMinutes||late||day?.system?.lateWarning?'L':'P'):
    machineAbsent&&!officeIn&&!officeOut&&!siteVisits.length?'A':'';
   const visitContext=siteVisits.map(visit=>['Site visit',visit.details,visit.work,
    [timeLabel(visit.start),timeLabel(visit.end)].filter(Boolean).join(' – ')].filter(Boolean).join(' · ')).join('\n');
   const overtimeContext=overtime.filter(entry=>entry.date===date).map(entry=>['Office overtime',entry.details,
    [timeLabel(entry.start),timeLabel(entry.end)].filter(Boolean).join(' – ')].filter(Boolean).join(' · ')).join('\n');
   const explanation=(time,limit,reason,extra='')=>time?([reason,time>limit?visitContext:'',time>limit?extra:''].filter(Boolean).join('\n')||
    (time>limit?'No reason recorded.':undefined)):undefined;
   const punchNote=(derived,reason)=>[derived?'Time from site visit record':null,reason,visitContext,
    correction?'Approved correction · '+correction:null].filter(Boolean).join('\n');
   const latePunch=time=>Boolean(time&&!holiday&&!schedule.dayOff&&time>arrival);
   return {date,label:(index+1)+'/'+(dayIndex+1),entry,exit,systemIn,systemOut,machineIn,machineOut,
    systemLate:Boolean(systemIn&&!holiday&&!schedule.dayOff&&(systemIn>systemLateWarningCutoff||day?.system?.lateWarning)),machineLate:latePunch(machineIn),lateReason:day?.system?.lateReason,
    lateWarning:day?.system?.lateWarning,machineWarning:day?.machineWarning,departure:schedule.highlightedDeparture,
    machineAbsent,machineMissed,siteCovered,correction,siteIn:day?.system?.siteIn,siteOut:day?.system?.siteOut,
    systemInReason:punchNote(day?.system?.siteIn,day?.system?.lateReason)||explanation(systemIn,systemLateWarningCutoff),
    machineInReason:punchNote(false,day?.system?.machineLateReason||day?.system?.lateReason)||explanation(machineIn,arrival),
    systemOutReason:punchNote(day?.system?.siteOut,overtimeContext)||explanation(systemOut,schedule.highlightedDeparture),
    machineOutReason:punchNote(false,overtimeContext)||explanation(machineOut,schedule.highlightedDeparture),
    dayOff:schedule.dayOff,holiday,code,lateMinutes,overtimeMinutes,source:day?.source||''};
  })};
 }).filter(group=>!review||group.monthly===month);
 function punch(day,endpoint,source,time,reason){
  if(!time&&source==='machine'&&(day.siteCovered||day.correction)){
   return <small className="payroll-grid-visit-time" title={reason}>{day.siteCovered?'Site visit':'Approved'}</small>;
  }
  if(!time&&source==='machine'&&day.machineMissed)return <span title="One machine punch is missing">Missed</span>;
  if(!time)return null;
  if(!review)return timeLabel(time);
  const record=review.days.get(day.date);
  if(!record?.[source]?.[endpoint==='in'?'checkIn':'checkOut'])return timeLabel(time);
  return <button type="button" className="payroll-grid-choice" aria-pressed={review.choices[day.date]?.[endpoint]===source}
   aria-label={day.date+' '+source+' check-'+endpoint+' '+timeLabel(time)} disabled={!review.editable}
   onClick={()=>review.onSelect(day.date,endpoint,source)} title={reason}>{timeLabel(time)}</button>;
 }
 return <section className="payroll-attendance-sheet" aria-label="Yearly attendance grid">
  {showKey?<dl className="payroll-grid-key">{Object.entries(codeLabels).map(([code,label])=><React.Fragment key={code}><dt>{code}</dt><dd>{label}</dd></React.Fragment>)}<dt>IST</dt><dd>From 2 December 2026, office hours are Monday–Friday, 9:00 AM–7:00 PM. Lunch is 1:00–1:30 PM and rest is 1:30–2:00 PM. From December 2026, Saturday and Sunday are weekly days off.</dd></dl>:
   <div className="payroll-grid-scroll" ref={scroll} tabIndex={0} aria-label="Attendance calendar, scroll to view dates">
    <table className="payroll-grid-table">
     <thead><tr><th className="payroll-grid-label">{year}</th><th colSpan={31}>{Object.entries(codeLabels).map(([code,label])=>code+' · '+label).join('   \u00a0   ')}</th></tr></thead>
     {monthGroups.map(({monthly,name,days})=>{
      const blank=Array.from({length:31-days.length},(_,i)=><td key={'blank-'+i} className="payroll-grid-empty"/>);
      return <tbody key={monthly} data-month={monthly}>
       <tr className="payroll-grid-dates"><th scope="row" className="payroll-grid-label">{name}</th>{days.map(day=><th key={day.date} scope="col"><time dateTime={day.date}>{day.label}</time></th>)}{blank}</tr>
       <tr className="payroll-grid-weekdays"><th className="payroll-grid-label"/>{days.map(day=><td key={day.date}
        title={day.dayOff?'Weekly day off':undefined}>{day.dayOff||weekday.format(new Date(day.date))}</td>)}{blank}</tr>
       <tr className="payroll-grid-status"><th scope="row" className="payroll-grid-label"><span className="payroll-grid-sr">Status</span></th>{days.map(day=><td key={day.date}
        title={[day.holiday?.details||codeLabels[day.code],day.code==='L'?'Deduction: '+durationLabel(day.lateMinutes):'',
         day.overtimeMinutes?'Overtime: '+durationLabel(day.overtimeMinutes):'',day.source].filter(Boolean).join(' · ')}>
        {day.code&&<span className="payroll-grid-status-item">{day.code}{day.code==='L'&&' −'+durationLabel(day.lateMinutes)}</span>}
        {day.overtimeMinutes>0&&<span className="payroll-grid-status-item">O +{durationLabel(day.overtimeMinutes)}</span>}
       </td>)}{blank}</tr>
       <tr className="payroll-grid-times"><th scope="row" className="payroll-grid-label">System In</th>{days.map(day=>{
        if(!day.systemIn&&!day.systemOut&&(day.holiday||day.dayOff))return <td key={day.date} rowSpan={2} className="payroll-grid-day-off" title={day.holiday?.details}>
         <span>{day.holiday?.details||day.dayOff}</span>
        </td>;
        return <td key={day.date} className={day.systemLate?'payroll-grid-late':undefined} title={day.systemInReason}>{punch(day,'in','system',day.systemIn,day.systemInReason)}{day.siteIn&&<small className="payroll-grid-visit-time">Site visit</small>}{day.lateWarning&&<small className="payroll-grid-warning">Warning{day.lateReason&&' · '+day.lateReason}</small>}</td>;
       })}{blank}</tr>
       <tr className="payroll-grid-times"><th scope="row" className="payroll-grid-label">System Out</th>{days.filter(day=>day.systemIn||day.systemOut||!day.holiday&&!day.dayOff).map(day=><td key={day.date} className={day.systemOut>=day.departure?'payroll-grid-late-out':undefined} title={day.systemOutReason}>{punch(day,'out','system',day.systemOut,day.systemOutReason)}{day.siteOut&&<small className="payroll-grid-visit-time">Site visit</small>}</td>)}{blank}</tr>
       <tr className="payroll-grid-times payroll-grid-machine"><th scope="row" className="payroll-grid-label">Machine In</th>{days.map(day=>{
        if(!day.machineIn&&!day.machineOut&&(day.holiday||day.dayOff||day.machineAbsent))return <td key={day.date} rowSpan={2}
          className={day.machineAbsent?'payroll-grid-absent':'payroll-grid-day-off'} title={day.holiday?.details}>
          {day.machineAbsent?'Absent':<span>{day.holiday?.details||day.dayOff}</span>}
        </td>;
        return <td key={day.date} className={!day.machineIn&&day.machineMissed?'payroll-grid-missed':day.machineLate?'payroll-grid-late':undefined} title={day.machineInReason}>
          {punch(day,'in','machine',day.machineIn,day.machineInReason)}{day.machineWarning&&<small className="payroll-grid-warning">Warning</small>}
        </td>;
       })}{blank}</tr>
       <tr className="payroll-grid-times payroll-grid-machine"><th scope="row" className="payroll-grid-label">Machine Out</th>{days
        .filter(day=>day.machineIn||day.machineOut||!day.holiday&&!day.dayOff&&!day.machineAbsent)
        .map(day=><td key={day.date} className={!day.machineOut&&day.machineMissed?'payroll-grid-missed':day.machineOut>=day.departure?'payroll-grid-late-out':undefined} title={day.machineOutReason}>{punch(day,'out','machine',day.machineOut,day.machineOutReason)}</td>)}{blank}</tr>
       {review&&<tr className="payroll-grid-times"><th scope="row" className="payroll-grid-label">Missing punches</th>{days.map(day=>{
        const record=review.days.get(day.date);
        return <td key={day.date}>{record&&needsAttendanceChoices(record)&&['in','out'].map(endpoint=>
         attendanceSourceOptions(record,endpoint).includes('none')&&<button type="button" key={endpoint} className="payroll-grid-choice"
          aria-label={day.date+' no check-'+endpoint} aria-pressed={review.choices[day.date]?.[endpoint]==='none'}
          disabled={!review.editable} onClick={()=>review.onSelect(day.date,endpoint,'none')}>No {endpoint}</button>
        )}</td>;
       })}{blank}</tr>}
      </tbody>;
     })}
    </table>
   </div>}
  <nav className="payroll-grid-tabs" aria-label="Attendance sheets">
   {employees.map(person=><button type="button" key={person.id} aria-pressed={!showKey&&employee===String(person.id)} onClick={()=>{selectEmployee(String(person.id));setShowKey(false);}}>{person.name}</button>)}
   {!review&&<button type="button" aria-pressed={showKey} onClick={()=>setShowKey(true)}>Attendance key</button>}
  </nav>
 </section>;
}
