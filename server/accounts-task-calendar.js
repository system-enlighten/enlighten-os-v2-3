import {coreAccountTaskTitles,machineAttendanceTaskStart} from '../src/accounts-timeliness.mjs';

const studioDate=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'});
const iso=date=>date.toISOString().slice(0,10);
const utc=day=>new Date(day+'T00:00:00Z');
const add=(day,offset)=>iso(new Date(+utc(day)+offset*86400000));
const dateAt=(year,month,day=1)=>iso(new Date(Date.UTC(year,month,day)));
const monday=day=>add(day,-((utc(day).getUTCDay()+6)%7));
export const accountDay=value=>studioDate.format(value instanceof Date?value:new Date(value));
export const validTaskDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(+utc(value))&&iso(utc(value))===value;
export const accountTaskTitles={...coreAccountTaskTitles,
  '2b':'GSTR-2B review','cmp-08':'CMP-08 · Quarterly','gstr-4':'GSTR-4 · Annual'};

export function initialAccountsSchedule(today) {
  return {activeFrom:[monday(today),today.slice(0,7)+'-01'].sort()[0],ownerId:'',managers:[],gst:[]};
}

export function accountOccurrences(settings,today) {
  const min=[settings.activeFrom,add(today,-365)].sort().pop(),result=[];
  const compositionStart=['2026-12-01',add(today,-365)].sort().pop();
  const addTask=(kind,from,to,remind,due,rule)=>{
    const composition=kind==='cmp-08'||kind==='gstr-4';
    if(composition?(from>today||to<compositionStart):(remind>today||due<min))return;
    const id=[kind,rule?.gstin,from].filter(Boolean).join(':');
    result.push({id,kind,from,to,remind,due,title:accountTaskTitles[kind]+(rule?' · '+rule.gstin:'')});
  };
  for(let day=monday(min);day<=today;day=add(day,7)){
    if(day<min)continue;
    for(const kind of day>=machineAttendanceTaskStart?['machine-attendance','petty','report']:['petty','report'])addTask(kind,add(day,-7),add(day,-1),day,day);
  }
  const current=utc(today),currentYear=current.getUTCFullYear(),currentMonth=current.getUTCMonth();
  const fiscalYear=currentYear-(currentMonth<3?1:0);
  for(let year=fiscalYear-1;year<=fiscalYear;year++){
    addTask('gstr-4',dateAt(year,3),dateAt(year+1,3,0),dateAt(year+1,3),dateAt(year+1,5,30));
  }
  const firstQuarter=utc(compositionStart);
  const quarterStart=firstQuarter.getUTCMonth()-firstQuarter.getUTCMonth()%3;
  for(let quarter=quarterStart;dateAt(firstQuarter.getUTCFullYear(),quarter)<=today;quarter+=3){
    const year=firstQuarter.getUTCFullYear();
    addTask('cmp-08',dateAt(year,quarter),dateAt(year,quarter+3,0),dateAt(year,quarter+3),dateAt(year,quarter+3,18));
  }
  const start=utc(min);
  for(let offset=0;offset<14;offset++){
    const first=dateAt(start.getUTCFullYear(),start.getUTCMonth()+offset);
    if(first>today)break;
    const date=utc(first),year=date.getUTCFullYear(),month=date.getUTCMonth();
    if(first>=min)addTask('payroll',dateAt(year,month-1),add(first,-1),first,first);
    for(const rule of settings.gst){
      if(rule.kind!=='2b')continue;
      if(rule.frequency==='quarterly'&&month%3!==0)continue;
      const end=add(first,-1),days=utc(dateAt(year,month+1,0)).getUTCDate();
      const due=dateAt(year,month,Math.min(rule.dueDay,days));
      if(due<rule.activeFrom)continue;
      addTask(rule.kind,dateAt(year,month-(rule.frequency==='quarterly'?3:1)),end,
        dateAt(year,month,Math.min(rule.remindDay,days)),due,rule);
    }
  }
  return result;
}
