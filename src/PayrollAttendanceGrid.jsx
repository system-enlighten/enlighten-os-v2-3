import React,{useEffect,useId,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import './PayrollAttendanceGrid.css';
import {machineAttendanceStatus,payrollWorkDay,systemLateWarningCutoff} from './payroll-work-schedule.mjs';

import {attendanceSourceOptions,needsAttendanceChoices} from './payroll-attendance-review.mjs';

const monthName=new Intl.DateTimeFormat('en',{month:'long',timeZone:'UTC'});
const weekday=new Intl.DateTimeFormat('en',{weekday:'short',timeZone:'UTC'});
const codeLabels={P:'Present',L:'Late',H:'Holiday',A:'Absent',HD:'Half day',O:'Overtime'};
const hoursLabel=minutes=>String(minutes/60);
function timeLabel(time){
 const match=/^(\d{1,2}):(\d{2})/.exec(time||'');
 if(!match)return '';
 const hour=Number(match[1]);
 return (hour%12||12)+':'+match[2]+(hour<12?' AM':' PM');
}

export default function PayrollAttendanceGrid({year,month,latestMonth,employee,employees,selectEmployee,rows,holidays,visits,frozenMonths,overtime=[],review,now,machineAvailable,loading,onMissedPunch,onLeaveMissedPunch,missedMenu}){
 const scroll=useRef(null);
 const tooltipId=useId();
 const [hovered,setHovered]=useState(null);
 const inReview=Boolean(review);
 useEffect(()=>setHovered(null),[employee,month,inReview,loading]);
 useEffect(()=>{
  if(!hovered)return;
  const close=()=>setHovered(null);
  window.addEventListener('scroll',close,true);
  window.addEventListener('resize',close);
  return()=>{
   window.removeEventListener('scroll',close,true);
   window.removeEventListener('resize',close);
  };
 },[hovered]);
 const visitTooltip=day=>{
  const open=event=>{
   const bounds=event.currentTarget.getBoundingClientRect();
   const width=Math.min(300,window.innerWidth-16);
   const above=window.innerHeight-bounds.bottom<170&&bounds.top>window.innerHeight-bounds.bottom;
   setHovered({employee,date:day.date,visitLog:day.visitLog,width,
    left:Math.max(8,Math.min(bounds.left,window.innerWidth-width-8)),
    ...(above?{bottom:window.innerHeight-bounds.top+6}:{top:bounds.bottom+6})});
  };
  const close=()=>setHovered(null);
  return {onPointerEnter:event=>{if(event.pointerType==='mouse')open(event);},onPointerLeave:close,onFocus:open,onBlur:close,
   onKeyDown:event=>{if(event.key==='Escape')close();},
   'aria-describedby':hovered?.employee===employee&&hovered.date===day.date?tooltipId:undefined};
 };
 const highlightedTime=(day,time,field)=>time&&day.visitLog.some(visit=>visit[field]===time);

 useEffect(()=>{
  const target=scroll.current?.querySelector('[data-month="'+month+'"]');
  if(target){
   const header=scroll.current.querySelector('thead');
   scroll.current.scrollTop=Math.max(0,target.offsetTop-(header?.offsetHeight||0));
  }
 },[month,!!review,loading]);
 const monthIndexes=loading?[]:review?[Number(month.slice(5))-1]:Array.from({length:latestMonth},(_,offset)=>latestMonth-offset-1);
 const monthGroups=monthIndexes.map(index=>{
  const monthly=year+'-'+String(index+1).padStart(2,'0');
  const days=new Date(Date.UTC(Number(year),index+1,0)).getUTCDate();
  const frozen=frozenMonths.has(monthly);
  return {monthly,frozen,name:monthName.format(new Date(monthly+'-01')),days:Array.from({length:days},(_,dayIndex)=>{
   const date=monthly+'-'+String(dayIndex+1).padStart(2,'0');
   const row=rows.get(date);
   const day=frozen&&!row?.frozen?null:row,holiday=holidays.get(date),siteVisits=visits.get(date)||[];
   const visitLog=day?.overtimeVisits||siteVisits;
   const officeIn=day?.checkIn||'',officeOut=day?.checkOut||'';
   const systemIn=day?.system?.checkIn||'',systemOut=day?.system?.checkOut||'';
   const machineIn=day?.machine?.checkIn||'',machineOut=day?.machine?.checkOut||'';
   const entry=[officeIn,...siteVisits.map(visit=>visit.start)].filter(Boolean).sort()[0];
   const exit=[officeOut,...siteVisits.map(visit=>visit.end)].filter(Boolean).sort().at(-1);
   const schedule=payrollWorkDay(date);
   const arrival=day?.warningArrival||schedule.arrival;
   const machineStatus=(!frozen||day)&&machineAvailable&&!loading?machineAttendanceStatus(date,machineIn,machineOut,now):'';
   const siteCovered=siteVisits.some(visit=>visit.start&&visit.end>visit.start);
   const correction=day?.system?.correctionReason;
   const machineAbsent=machineStatus==='Absent'&&!holiday&&!schedule.dayOff&&!siteCovered&&!correction;
   const machineMissed=machineStatus==='Missed'&&!siteCovered&&!correction;
   const lateMinutes=day?.lateMinutes||0,overtimeMinutes=day?.overtimeMinutes||0;
   const complete=entry&&exit&&entry<exit&&(officeIn&&officeOut||siteCovered)&&!siteVisits.some(visit=>!visit.start||!visit.end);
   const code=holiday?'H':complete?(day?.halfDay?'HD':lateMinutes?'L':'P'):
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
   return {date,visitLog,label:(index+1)+'/'+(dayIndex+1),officeIn,officeOut,systemIn,systemOut,machineIn,machineOut,
    systemLate:Boolean(systemIn&&!holiday&&!schedule.dayOff&&(systemIn>systemLateWarningCutoff||day?.system?.lateWarning)),machineLate:latePunch(machineIn),lateReason:day?.system?.lateReason,
    lateWarning:day?.system?.lateWarning,machineWarning:day?.machineWarning,departure:schedule.highlightedDeparture,
    machineAbsent,machineMissed,siteCovered,correction,siteIn:day?.system?.siteIn,siteOut:day?.system?.siteOut,
    systemInReason:punchNote(day?.system?.siteIn,day?.system?.lateReason)||explanation(systemIn,systemLateWarningCutoff),
    machineInReason:punchNote(false,day?.system?.machineLateReason||day?.system?.lateReason)||explanation(machineIn,arrival),
    systemOutReason:punchNote(day?.system?.siteOut,overtimeContext)||explanation(systemOut,schedule.highlightedDeparture),
    machineOutReason:punchNote(false,overtimeContext)||explanation(machineOut,schedule.highlightedDeparture),
    dayOff:schedule.dayOff,holiday,code,lateMinutes,overtimeMinutes,source:day?.source||''};
  })};
 });
 function punch(day,endpoint,source,time,reason){
  if(!time&&source==='machine'&&(day.siteCovered||day.correction)){
   return <small className="payroll-grid-visit-time" title={reason}>{day.siteCovered?'Site visit':'Approved'}</small>;
  }
  if(!time&&source==='machine'&&day.machineMissed){
   const expanded=missedMenu?.date===day.date&&missedMenu.endpoint===endpoint;
   return onMissedPunch?<button className="payroll-grid-missed-action" type="button" aria-label={day.date+' missed machine check-'+endpoint}
    aria-expanded={expanded} aria-controls={expanded?'attendance-missed-menu':undefined}
    onPointerEnter={event=>{if(event.pointerType==='mouse')onMissedPunch(day.date,endpoint,event.currentTarget,false);}}
    onPointerLeave={event=>{if(event.pointerType==='mouse')onLeaveMissedPunch();}}
    onClick={event=>onMissedPunch(day.date,endpoint,event.currentTarget,true)}>Missed</button>:
    <span title="One machine punch is missing">Missed</span>;
  }
  if(!time)return null;
  if(!review)return timeLabel(time);
  const record=review.days.get(day.date);
  if(!record?.[source]?.[endpoint==='in'?'checkIn':'checkOut'])return timeLabel(time);
  return <button type="button" className="payroll-grid-choice" aria-pressed={review.choices[day.date]?.[endpoint]===source}
   aria-label={day.date+' '+source+' check-'+endpoint+' '+timeLabel(time)} disabled={!review.editable}
   onClick={()=>review.onSelect(day.date,endpoint,source)} title={reason}>{timeLabel(time)}</button>;
 }
 return <section className="payroll-attendance-sheet" aria-label="Yearly attendance grid">
   <div className="payroll-grid-scroll" ref={scroll} tabIndex={0} aria-label="Attendance calendar, scroll to view dates">
    <table className="payroll-grid-table">
     <thead><tr><th className="payroll-grid-label">{year}</th><th colSpan={31}>
      <span className="payroll-grid-legend" aria-label="Attendance key">{Object.entries(codeLabels).map(([code,label])=>
       <span key={code}>{code} · {label}</span>)}</span>
     </th></tr></thead>
     {monthGroups.map(({monthly,name,days,frozen})=>{
      const blank=Array.from({length:31-days.length},(_,i)=><td key={'blank-'+i} className="payroll-grid-empty"/>);
      return <tbody key={monthly} data-month={monthly}>
       <tr className="payroll-grid-dates"><th scope="row" className="payroll-grid-label">{name}</th>{days.map(day=><th key={day.date} scope="col"><time dateTime={day.date}>{day.label}</time></th>)}{blank}</tr>
       <tr className="payroll-grid-weekdays"><th className="payroll-grid-label"/>{days.map(day=><td key={day.date}
        title={day.dayOff?'Weekly day off':undefined}>{day.dayOff||weekday.format(new Date(day.date))}</td>)}{blank}</tr>
       <tr className="payroll-grid-status"><th scope="row" className="payroll-grid-label"><span className="payroll-grid-sr">Status</span></th>{days.map(day=><td key={day.date}
        title={[day.holiday?.details||codeLabels[day.code],day.lateMinutes?'Deduction: '+hoursLabel(day.lateMinutes)+' hours':'',
         day.overtimeMinutes?'Payroll overtime: '+hoursLabel(day.overtimeMinutes)+' hours':'',day.source].filter(Boolean).join(' · ')}>
        {day.code&&<span className="payroll-grid-status-item">{day.code}{day.code==='L'&&day.lateMinutes>0&&' '+hoursLabel(day.lateMinutes)}</span>}
        {day.overtimeMinutes>0&&<span className="payroll-grid-status-item">O {hoursLabel(day.overtimeMinutes)}</span>}
        {day.visitLog.length>0&&<span className="payroll-grid-site-marker" tabIndex={0}
         aria-label={'Site visit on '+day.date} {...visitTooltip(day)}>Site visit</span>}
       </td>)}{blank}</tr>
       {frozen?<>
        <tr className="payroll-grid-times"><th scope="row" className="payroll-grid-label">Final In</th>{days.map(day=>{
         if(!day.officeIn&&!day.officeOut&&(day.holiday||day.dayOff))return <td key={day.date} rowSpan={2} className="payroll-grid-day-off" title={day.holiday?.details}>
          <span>{day.holiday?.details||day.dayOff}</span>
         </td>;
         const siteTime=highlightedTime(day,day.officeIn,'start');
         return <td key={day.date} className={siteTime?'payroll-grid-site-time':undefined}
          {...(siteTime?visitTooltip(day):{title:day.source})}>{timeLabel(day.officeIn)}</td>;
        })}{blank}</tr>
        <tr className="payroll-grid-times"><th scope="row" className="payroll-grid-label">Final Out</th>{days
         .filter(day=>day.officeIn||day.officeOut||!day.holiday&&!day.dayOff)
         .map(day=>{
          const siteTime=highlightedTime(day,day.officeOut,'end');
          return <td key={day.date} className={siteTime?'payroll-grid-site-time':undefined}
           {...(siteTime?visitTooltip(day):{title:day.source})}>{timeLabel(day.officeOut)}</td>;
         })}{blank}</tr>
       </>:<>
       <tr className="payroll-grid-times"><th scope="row" className="payroll-grid-label">System In</th>{days.map(day=>{
        if(!day.systemIn&&!day.systemOut&&(day.holiday||day.dayOff))return <td key={day.date} rowSpan={2} className="payroll-grid-day-off" title={day.holiday?.details}>
         <span>{day.holiday?.details||day.dayOff}</span>
        </td>;
        return <td key={day.date} className={day.siteIn?'payroll-grid-site-time':day.systemLate?'payroll-grid-late':undefined}
         {...(day.siteIn&&day.visitLog.length?visitTooltip(day):{title:day.systemInReason})}>{punch(day,'in','system',day.systemIn,day.systemInReason)}{day.siteIn&&<small className="payroll-grid-visit-time">Site visit</small>}{day.lateWarning&&<small className="payroll-grid-warning">Warning{day.lateReason&&' · '+day.lateReason}</small>}</td>;
       })}{blank}</tr>
       <tr className="payroll-grid-times"><th scope="row" className="payroll-grid-label">System Out</th>{days.filter(day=>day.systemIn||day.systemOut||!day.holiday&&!day.dayOff).map(day=><td key={day.date} className={day.siteOut?'payroll-grid-site-time':day.systemOut>=day.departure?'payroll-grid-late-out':undefined}
         {...(day.siteOut&&day.visitLog.length?visitTooltip(day):{title:day.systemOutReason})}>{punch(day,'out','system',day.systemOut,day.systemOutReason)}{day.siteOut&&<small className="payroll-grid-visit-time">Site visit</small>}</td>)}{blank}</tr>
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
       </>}
      </tbody>;
     })}
    </table>
   </div>
  <nav className="payroll-grid-tabs" aria-label="Attendance sheets">
   {employees.map(person=><button type="button" key={person.id} aria-pressed={employee===String(person.id)} onClick={()=>selectEmployee(String(person.id))}>{person.name}</button>)}
  </nav>
  {hovered?.employee===employee&&createPortal(<div id={tooltipId} role="tooltip" className="payroll-grid-site-tooltip"
   style={{width:hovered.width,left:hovered.left,top:hovered.top,bottom:hovered.bottom}}>
   <strong>Site visits · {new Date(hovered.date+'T00:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'})}</strong>
   <ul>{hovered.visitLog.map((visit,index)=><li key={visit.id||index}>
    <strong>{visit.details||'Site visit'}</strong><br/>
    {visit.start&&visit.end?timeLabel(visit.start)+' – '+timeLabel(visit.end)+' IST':'Visit times incomplete'}
   </li>)}</ul>
  </div>,document.body)}
 </section>;
}
