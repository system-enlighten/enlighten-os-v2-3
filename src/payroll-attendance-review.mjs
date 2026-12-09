import {calculatePayrollDay,defaultPayrollPolicy,payrollClock,preferredPayrollPunch} from './payroll-policy.mjs';

export const attendanceEndpoints={in:'checkIn',out:'checkOut'};

export function attendanceSourceOptions(day,endpoint){
 const field=attendanceEndpoints[endpoint];
 const sources=['system','machine'].filter(source=>day[source]?.[field]);
 return sources.length?sources:['none'];
}

export function needsAttendanceChoices(day){
 return Boolean(day.system||day.machine||!day.holiday&&!day.dayOff&&!day.paidLeave||day.visits.length);
}

export function attendanceDaySelected(day,choices){
 if(!needsAttendanceChoices(day))return true;
 if(!Object.keys(attendanceEndpoints).every(endpoint=>attendanceSourceOptions(day,endpoint).includes(choices?.[endpoint])))return false;
 const start=day[choices.in]?.checkIn,end=day[choices.out]?.checkOut;
 return !start||!end||end>start;
}

export function attendanceReviewMissingPunches(day){
 if(day.holiday||day.dayOff||day.approvedLeave||day.punchCorrection==='approved'||
  (!day.system&&!day.machine&&!day.punchCorrection))return [];
 if(day.visits.some(visit=>payrollClock(visit.start)!==null&&payrollClock(visit.end)!==null&&visit.end>visit.start))return [];
 return Object.entries(attendanceEndpoints).filter(([,field])=>!day.system?.[field]&&!day.machine?.[field])
  .map(([endpoint])=>endpoint);
}

export function attendanceDraftEntries(days,choices={},savedTimes){
 return Object.fromEntries(days.filter(needsAttendanceChoices).flatMap(day=>{
  const endpoints=Object.entries(attendanceEndpoints).flatMap(([endpoint,field])=>{
   const source=choices?.[day.date]?.[endpoint];
   const time=day[source]?.[field]||'';
   return attendanceSourceOptions(day,endpoint).includes(source)&&
    (!savedTimes||savedTimes[day.date]?.[endpoint]===time)?[[endpoint,{source,time}]]:[];
  });
  return endpoints.length?[[day.date,Object.fromEntries(endpoints)]]:[];
 }));
}

export function selectedPayrollPunch({system,machine},choices){
 const preferred=preferredPayrollPunch(system,machine);
 const corrected=system?.correctionReason&&(!system.checkIn||!system.checkOut);
 const fallback=corrected?{
  ...system,checkIn:system.checkIn||machine?.checkIn,checkOut:system.checkOut||machine?.checkOut,source:'System'
 }:preferred;
 if(!choices)return fallback;
 const inPunch=choices.in?{system,machine}[choices.in]:fallback;
 const outPunch=choices.out?{system,machine}[choices.out]:fallback;
 const checkIn=inPunch?.checkIn||'',checkOut=outPunch?.checkOut||'';
 if(!checkIn&&!checkOut)return null;
 const labels={system:'System',machine:'Machine'};
 return {checkIn,checkOut,siteIn:Boolean(inPunch?.siteIn),siteOut:Boolean(outPunch?.siteOut),
  lateWarning:Boolean(inPunch?.lateWarning),
  source:[checkIn?(labels[choices.in]||fallback?.source)+' in':'',
   checkOut?(labels[choices.out]||fallback?.source)+' out':''].filter(Boolean).join(' / ')};
}

export function attendanceSelectionStatus(day,choices,policy){
 const punch=selectedPayrollPunch(day,choices);
 const {halfDay,lateMinutes,overtimeMinutes,recordedOvertimeMinutes}=calculatePayrollDay(day.date,{
  punch,visits:day.visits,officeOvertime:day.overtime,holiday:Boolean(day.holiday),
  policy:policy||defaultPayrollPolicy,applyTimingRules:Boolean(policy)
 });
 return {checkIn:punch?.checkIn||'',checkOut:punch?.checkOut||'',source:punch?.source||'',
  attendanceLateWarning:Boolean(punch?.lateWarning),halfDay,lateMinutes,overtimeMinutes,recordedOvertimeMinutes};
}

export function frozenAttendanceSummaryStatus(day){
 if(day.recordedOvertimeMinutes!==undefined)return {...day,attendanceLateWarning:Boolean(day.lateWarning)};
 const {recordedOvertimeMinutes}=calculatePayrollDay(day.date,{
  punch:/site visit/i.test(day.source||'')?null:day,holiday:day.working===false,
  applyTimingRules:false
 });
 return {...day,attendanceLateWarning:Boolean(day.lateWarning),
  recordedOvertimeMinutes:Math.max(day.overtimeMinutes||0,recordedOvertimeMinutes)};
}
