import {reconciliationIndex} from './reconciliation.mjs';
import {machineAttendanceDueTime} from './payroll-work-schedule.mjs';

const indiaDate=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'});
const dayMillis=86400000;
const asDay=value=>{
 if(value instanceof Date)return Number.isFinite(+value)?indiaDate.format(value):'';
 if(typeof value!=='string')return '';
 if(/^\d{4}-\d{2}-\d{2}$/.test(value)){
  const date=new Date(value+'T00:00:00Z');
  return Number.isFinite(+date)&&date.toISOString().slice(0,10)===value?value:'';
 }
 if(!/^\d{4}-\d{2}-\d{2}T/.test(value)||!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(value))return '';
 const date=new Date(value);
 return Number.isFinite(+date)?indiaDate.format(date):'';
};

export function reportingMonths(today){
 const year=Number(today.slice(0,4)),month=Number(today.slice(5,7))-1;
 return Array.from({length:12},(_,index)=>new Date(Date.UTC(year,month-11+index,1)).toISOString().slice(0,7));
}

export function recurringTimeliness(task,today,now=Date.now()){
 if(task.noStatements)return 'noData';
 if(task.kind==='machine-attendance'){
  const deadline=Date.parse(task.due+'T'+machineAttendanceDueTime);
  if(task.status!=='Completed')return now>=deadline?'overdue':'open';
  const completed=Date.parse(task.completedAt);
  if(Number.isFinite(completed))return completed<=deadline?'onTime':'late';
 }
 if(task.status!=='Completed')return task.due<today?'overdue':'open';
 const completed=asDay(task.completedAt);
 return !completed?'unknown':completed<=task.due?'onTime':'late';
}

export const coreAccountTaskTitles={payroll:'Monthly Payroll','machine-attendance':'Machine Attendance Upload',bank:'Bank Reconciliation',petty:'Petty Cash Reconciliation',report:'Weekly Accounts Report'};
export const machineAttendanceTaskStart='2026-12-07';
const dateAt=time=>new Date(time).toISOString().slice(0,10);
const asMillis=date=>Date.parse(date+'T00:00:00Z');

export function accountCompletionPeriod(kind,period){
 if(!Object.hasOwn(coreAccountTaskTitles,kind))return null;
 if(kind==='payroll'&&!/^\d{4}-(0[1-9]|1[0-2])$/.test(period))return null;
 const end=kind==='payroll'?asMillis(period+'-01'):asMillis(asDay(period));
 if(!Number.isFinite(end)||kind!=='payroll'&&new Date(end).getUTCDay()!==0)return null;
 const due=kind==='payroll'?dateAt(Date.UTC(new Date(end).getUTCFullYear(),new Date(end).getUTCMonth()+1,1)):dateAt(end+dayMillis);
 if(kind==='machine-attendance'&&due<machineAttendanceTaskStart)return null;
 const from=kind==='payroll'?period+'-01':dateAt(end-6*dayMillis);
 return {id:`${kind}:${from}`,kind,title:coreAccountTaskTitles[kind],from,to:dateAt(asMillis(due)-dayMillis),due};
}

function monthWeekEnds(month){
 const start=asMillis(month+'-01'),firstSunday=start+((7-new Date(start).getUTCDay())%7)*dayMillis;
 const weeks=[];
 for(let end=firstSunday;Number.isFinite(end);end+=7*dayMillis){
  const to=dateAt(end);
  if(!to.startsWith(month))break;
  weeks.push(to);
 }
 return weeks;
}

export function completionPeriods(month,kind){
 return (kind==='payroll'?[month]:monthWeekEnds(month)).map(period=>accountCompletionPeriod(kind,period)).filter(Boolean);
}

export function weeklyCompletionSlots(month,tasks,today,kind='petty',now=Date.now()){
 const byEnd=new Map(tasks.map(task=>[task.to,task]));
 const weeks=Array.from({length:4},()=>[]);
 monthWeekEnds(month).forEach((to,index)=>{
  const task=byEnd.get(to)||accountCompletionPeriod(kind,to);
  if(!task)return;
  const period={to,status:recurringTimeliness(task,today,now),completed:task.status==='Completed'};
  if(task.kind==='bank')Object.assign(period,{pending:task.pending??0,total:task.total??0});
  weeks[Math.min(index,3)].push(period);
 });
 return weeks.map((periods,index)=>{
  const overdue=periods.some(period=>period.status==='overdue');
  const tracked=periods.filter(period=>period.status!=='noData');
  const completed=tracked.length>0&&tracked.every(period=>period.completed);
  return {week:index+1,status:overdue?'overdue':completed?'completed':'neutral',periods};
 });
}

export function bankReviewDue(date){
 const day=new Date(date+'T00:00:00Z');
 // Close every statement week on the following Monday, including transactions from Monday itself.
 const remaining=7-((day.getUTCDay()+6)%7);
 return new Date(+day+remaining*dayMillis).toISOString().slice(0,10);
}

export function bankCompletionPeriods(records,today,months){
 const weeks=new Map(),match=reconciliationIndex(records),first=months[0]+'-01';
 for(const row of records){
  if(row.kind!=='statement'||!row.bank||row.bank==='Cash'||!row.date||asDay(row.date)!==row.date||row.date>today)continue;
  const due=bankReviewDue(row.date),to=dateAt(asMillis(due)-dayMillis);
  if(to<first||!months.includes(to.slice(0,7)))continue;
  const task=weeks.get(to)||{...accountCompletionPeriod('bank',to),total:0,pending:0,completedAt:'',unknown:false};
  task.total++;
  const reconciliation=match(row);
  if(!reconciliation)task.pending++;
  else{
   const completed=asDay(reconciliation.createdAt);
   if(!completed||completed>today)task.unknown=true;
   else if(completed>task.completedAt)task.completedAt=completed;
  }
  weeks.set(to,task);
 }
 return [...weeks.values()].map(({unknown,...task})=>({...task,status:task.pending?'Ready':'Completed',
  completedAt:task.pending||unknown?'':task.completedAt}));
}

export const bankTimingLabels={
 early:'3+ days early',near:'On due date or 1–2 days early',late:'Completed late',
 overdue:'Pending past due',open:'Pending, not due',unknown:'Completion date unknown'
};

function bankOutcome(due,completed,today){
 if(!completed)return due<today?'overdue':'open';
 const completionDay=asDay(completed.createdAt);
 if(!completionDay||completionDay>today)return 'unknown';
 const daysEarly=(Date.parse(due)-Date.parse(completionDay))/dayMillis;
 return daysEarly<0?'late':daysEarly<3?'near':'early';
}

export function bankTimeliness(records,today,months){
 const match=reconciliationIndex(records),first=months[0],byBank=new Map();
 for(const row of records){
  if(row.kind!=='statement'||!row.bank||row.bank==='Cash'||asDay(row.date)!==row.date||!row.date||row.date>today)continue;
  const month=row.date.slice(0,7);
  if(month<first)continue;
  if(!byBank.has(row.bank))byBank.set(row.bank,new Map());
  const periods=byBank.get(row.bank);
  if(!periods.has(month))periods.set(month,{month,counts:{},pending:new Map()});
  const period=periods.get(month);
  const due=bankReviewDue(row.date),outcome=bankOutcome(due,match(row),today);
  period.counts[outcome]=(period.counts[outcome]||0)+1;
  if(outcome!=='overdue'&&outcome!=='open')continue;
  const week=period.pending.get(due)||{due,from:row.date,to:row.date,count:0};
  week.from=row.date<week.from?row.date:week.from;
  week.to=row.date>week.to?row.date:week.to;
  week.count++;
  period.pending.set(due,week);
 }
 return [...byBank].map(([bank,periods])=>({bank,periods:[...periods.values()].map(({month,counts,pending})=>({
  month,counts,pending:[...pending.values()].sort((a,b)=>a.due.localeCompare(b.due))
 }))}));
}
