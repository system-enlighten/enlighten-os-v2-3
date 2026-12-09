import {payrollWorkDay} from './payroll-work-schedule.mjs';

export const payrollPolicyStart='2027-01-01';
export const defaultPayrollPolicy=Object.freeze({arrival:'09:00',departure:'19:00',grace:'09:10',
  halfDayAfter:'10:00',lunchStart:'13:00',lunchEnd:'14:00'});

export function payrollClock(value) {
  const match=/^(\d{2}):(\d{2})$/.exec(String(value||''));
  if(!match||Number(match[1])>23||Number(match[2])>59)return null;
  return Number(match[1])*60+Number(match[2]);
}

const range=(start,end)=>start!=null&&end!=null&&end>start?[start,end]:null;
const clockTime=minutes=>String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0');
const within=([a,b],start,end)=>range(Math.max(a,start),Math.min(b,end));
const intervals=items=>{
  const merged=[];
  for(const [start,end] of items.filter(Boolean).sort((a,b)=>a[0]-b[0])){
    const previous=merged.at(-1);
    if(previous&&start<=previous[1])previous[1]=Math.max(previous[1],end);
    else merged.push([start,end]);
  }
  return merged;
};
const duration=rows=>intervals(rows).reduce((sum,[start,end])=>sum+end-start,0);
const roundHalfHour=minutes=>Math.floor((minutes+14)/30)*30;

export const officeOvertimeStart=(date,start)=>payrollClock(start)===null?NaN:Date.parse(date+'T'+start+':00+05:30');
export function hasPriorOfficeOvertimeApproval(entry,date=entry.date){
  const reviewed=Date.parse(entry.reviewedAt||'');
  return entry.approved===true&&Number.isFinite(reviewed)&&reviewed<officeOvertimeStart(date,entry.start);
}
const without=(rows,excluded)=>excluded.reduce((list,[a,b])=>list.flatMap(([start,end])=>[
  range(start,Math.min(end,a)),range(Math.max(start,b),end)
]).filter(Boolean),rows);

export function officePunch(punch) {
  if(!punch)return null;
  return range(payrollClock(punch.checkIn),payrollClock(punch.checkOut));
}

export function preferredPayrollPunch(system,machine) {
  if(officePunch(system))return {...system,source:'System'};
  if(officePunch(machine))return {...machine,source:'Machine'};
  if(system?.checkIn||system?.checkOut)return {...system,source:'System'};
  if(machine?.checkIn||machine?.checkOut)return {...machine,source:'Machine'};
  return null;
}

export function calculatePayrollDay(date,{punch,visits=[],overtimeVisits=visits,officeOvertime=[],holiday=false,paidLeave=false,policy=defaultPayrollPolicy,applyTimingRules=true}={}) {
  const legacy=date<payrollPolicyStart||!applyTimingRules,schedule=payrollWorkDay(date);
  const arrival=payrollClock(legacy?schedule.arrival:policy.arrival);
  const departure=payrollClock(legacy?schedule.departure:policy.departure);
  const grace=payrollClock(policy.grace),halfDayAfter=payrollClock(policy.halfDayAfter);
  const lunchStart=payrollClock(policy.lunchStart),lunchEnd=payrollClock(policy.lunchEnd);
  const standard=legacy?8*60:departure-arrival-(lunchEnd-lunchStart);
  const selected=officePunch(punch);
  const office=punch?.siteIn||punch?.siteOut?null:selected;
  // A selected office punch and a site punch can bookend one attendance day.
  const mixed=Boolean(punch?.siteIn)!==Boolean(punch?.siteOut)?selected:null;
  const attendance=office||mixed;
  const site=visits.map(visit=>({...visit,range:range(payrollClock(visit.start),payrollClock(visit.end))})).filter(visit=>visit.range);
  const timed=[attendance,...site.map(visit=>visit.range)].filter(Boolean);
  const first=timed.length?Math.min(...timed.map(([start])=>start)):null;
  const roundedArrival=first===null?null:roundHalfHour(first);
  const dayOff=holiday||Boolean(schedule.dayOff);
  const hourlyAttendance=!legacy&&first!==null&&first>=lunchEnd;
  let halfDay=false;
  const checked=first!==null||Boolean(punch?.checkIn||punch?.checkOut);
  const incomplete=Boolean(punch&&!selected&&!site.length);
  let requiredDeparture=departure,creditMinutes=0,lateMinutes=0,lateWarning=false;
  if(!dayOff&&first!==null){
    if(legacy){
      const worked=duration(timed.map(span=>within(span,arrival,departure)));
      const last=Math.max(...timed.map(([,end])=>end));
      const earlyDeparture=departure-roundHalfHour(last);
      const missedFinalQuarter=earlyDeparture>=(departure-arrival)/4;
      halfDay=worked>0&&(worked<=standard/2||missedFinalQuarter);
      if(!halfDay&&date<payrollPolicyStart)lateMinutes=Math.max(0,roundedArrival-arrival);
      creditMinutes=halfDay?standard/2:Math.max(0,standard-lateMinutes);
    }
    else {
      lateWarning=first>arrival&&first<=grace;
      const latestDeparture=departure+30;
      if(roundedArrival<=halfDayAfter)requiredDeparture+=Math.min(30,Math.max(0,first-arrival));
      const creditUntil=hourlyAttendance?latestDeparture:requiredDeparture;
      const attendanceMinutes=attendance?without([within(attendance,arrival,creditUntil)].filter(Boolean),[[lunchStart,lunchEnd]]):[];
      const creditedSite=site.map(visit=>within(visit.range,arrival,creditUntil));
      const actual=duration([...attendanceMinutes,...creditedSite]);
      halfDay=!hourlyAttendance&&(roundedArrival>halfDayAfter||actual>0&&actual<=standard/2);
      if(hourlyAttendance){creditMinutes=actual;requiredDeparture=latestDeparture;}
      else if(halfDay)creditMinutes=Math.min(actual,standard/2);
      else {
        lateMinutes=Math.max(0,roundedArrival-arrival);
        const expected=duration(without([[Math.max(first,arrival),requiredDeparture]],[[lunchStart,lunchEnd]]));
        creditMinutes=Math.max(0,standard-lateMinutes-Math.max(0,expected-actual));
      }
    }
  }
  const afterHours=(span,shiftEnd=requiredDeparture)=>dayOff?[span]:
    [within(span,0,arrival),within(span,shiftEnd,1440)].filter(Boolean);
  const overtimeSite=overtimeVisits.map(visit=>{
    const span=range(payrollClock(visit.start),payrollClock(visit.end));
    return {...visit,spans:span?afterHours(span,attendance?requiredDeparture:departure):[]};
  }).filter(visit=>visit.spans.length);
  const eligibleSite=overtimeSite.filter(visit=>visit.details);
  const paidSite=eligibleSite.flatMap(visit=>visit.spans);
  const officeAllowed=office&&!legacy?within(office,0,departure+30):office;
  const officeOvertimeSpans=officeAllowed?officeOvertime.filter(entry=>entry.details&&hasPriorOfficeOvertimeApproval(entry,date)).map(entry=>{
    const span=within(officeAllowed,payrollClock(entry.start),payrollClock(entry.end));
    return {entry,spans:span?afterHours(span):[]};
  }).filter(row=>row.spans.length):[];
  const approvedSpans=[...paidSite,...officeOvertimeSpans.flatMap(row=>row.spans)];
  const overtimeMinutes=roundHalfHour(duration(approvedSpans));
  const overtimeRemarks=[
    ...eligibleSite.map(visit=>({date,site:visit.details,work:visit.work||'Recorded site visit',start:visit.start,end:visit.end})),
    ...officeOvertimeSpans.flatMap(({entry,spans})=>spans.map(([start,end])=>
      ({date,site:'Office',work:entry.details,start:clockTime(start),end:clockTime(end)})))
  ];
  return {date,working:!dayOff,checked,incomplete,halfDay,leave:!dayOff&&!checked&&paidLeave?1:0,
    present:creditMinutes/standard,creditMinutes,lateMinutes,lateWarning,overtimeMinutes,recordedOvertimeMinutes:overtimeMinutes,overtimeRemarks,
    requiredDeparture:first===null||dayOff||!legacy&&first>=lunchEnd?'':clockTime(requiredDeparture),
    overtimeReview:overtimeSite.some(visit=>!visit.details)};
}


export function preparedPayrollAmounts({gross,working,present,leave,hours,multiplier,divisor,dayHours}) {
  return {
    earned:Math.round((divisor-working+present+leave)*gross/divisor),
    overtime:Math.round(hours*gross/(divisor*dayHours)*multiplier)
  };
}
