import {payrollWorkDay} from './payroll-work-schedule.mjs';

export const payrollPolicyStart='2027-01-01';
export const defaultPayrollPolicy=Object.freeze({arrival:'09:00',departure:'19:00',grace:'09:10',
  secondPenalty:'09:30',halfDayAfter:'10:00',lunchStart:'13:00',lunchEnd:'14:00',afternoonCapHours:2.5});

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

export function calculatePayrollDay(date,{punch,visits=[],officeOvertime=[],holiday=false,paidLeave=false,policy=defaultPayrollPolicy,applyTimingRules=true}={}) {
  const legacy=date<payrollPolicyStart||!applyTimingRules,schedule=payrollWorkDay(date);
  const arrival=payrollClock(legacy?schedule.arrival:policy.arrival);
  const departure=payrollClock(legacy?schedule.highlightedDeparture:policy.departure);
  const grace=payrollClock(policy.grace),secondPenalty=payrollClock(policy.secondPenalty),halfDayAfter=payrollClock(policy.halfDayAfter);
  const lunchStart=payrollClock(policy.lunchStart),lunchEnd=payrollClock(policy.lunchEnd);
  const standard=legacy?8*60:departure-arrival-(lunchEnd-lunchStart);
  const office=officePunch(punch);
  const site=visits.map(visit=>({...visit,range:range(payrollClock(visit.start),payrollClock(visit.end))})).filter(visit=>visit.range);
  const timed=[office,...site.map(visit=>visit.range)].filter(Boolean);
  const first=timed.length?Math.min(...timed.map(([start])=>start)):null;
  const dayOff=holiday||Boolean(schedule.dayOff);
  const checked=first!==null||Boolean(punch?.checkIn||punch?.checkOut);
  const incomplete=Boolean(punch&&!office);
  let requiredDeparture=departure,creditMinutes=0,lateMinutes=0,lateWarning=false;
  if(!dayOff&&first!==null){
    if(legacy)creditMinutes=standard;
    else {
      lateWarning=first>arrival&&first<=grace;
      if(first<=halfDayAfter)requiredDeparture+=Math.min(30,Math.max(0,first-arrival));
      if(first>=secondPenalty&&first<=halfDayAfter)lateMinutes=120;
      else if(first>grace&&first<secondPenalty)lateMinutes=60;
      const officeMinutes=office?without([within(office,arrival,requiredDeparture)].filter(Boolean),[[lunchStart,lunchEnd]]):[];
      const creditedSite=site.map(visit=>within(visit.range,arrival,requiredDeparture));
      const actual=duration([...officeMinutes,...creditedSite]);
      if(first>=lunchEnd)creditMinutes=Math.min(actual,policy.afternoonCapHours*60);
      else if(first>halfDayAfter)creditMinutes=Math.min(actual,standard/2);
      else {
        const expected=duration(without([[Math.max(first,arrival),requiredDeparture]],[[lunchStart,lunchEnd]]));
        creditMinutes=Math.max(0,standard-lateMinutes-Math.max(0,expected-actual));
      }
    }
  }
  const afterHours=span=>dayOff?[span]:[within(span,0,arrival),within(span,requiredDeparture,1440)].filter(Boolean);
  const siteWithRemarks=site.filter(visit=>visit.details&&visit.work);
  const paidSite=siteWithRemarks.flatMap(visit=>afterHours(visit.range));
  const approvedOffice=office?officeOvertime.filter(entry=>entry.approved&&entry.details)
    .map(entry=>within(office,payrollClock(entry.start),payrollClock(entry.end))).filter(Boolean).flatMap(afterHours):[];
  const overtimeMinutes=duration([...paidSite,...approvedOffice]);
  const overtimeRemarks=[
    ...siteWithRemarks.filter(visit=>afterHours(visit.range).length).map(visit=>({date,site:visit.details,work:visit.work,start:visit.start,end:visit.end})),
    ...(office?officeOvertime.filter(entry=>entry.approved&&entry.details&&afterHours(office).some(span=>within(span,payrollClock(entry.start),payrollClock(entry.end))))
      .map(entry=>({date,site:'Office',work:entry.details,start:entry.start,end:entry.end})):[])
  ];
  return {date,working:!dayOff,checked,incomplete,leave:!dayOff&&!checked&&paidLeave?1:0,
    present:creditMinutes/standard,creditMinutes,lateMinutes,lateWarning,overtimeMinutes,overtimeRemarks,
    requiredDeparture:first===null||dayOff?'':clockTime(requiredDeparture),
    overtimeReview:site.some(visit=>afterHours(visit.range).length&&!visit.work)||officeOvertime.some(entry=>entry.approved==null)};
}


export function preparedPayrollAmounts({gross,working,present,leave,hours,multiplier,divisor,dayHours}) {
  return {
    earned:Math.round((divisor-working+present+leave)*gross/divisor),
    overtime:Math.round(hours*gross/(divisor*dayHours)*multiplier)
  };
}
