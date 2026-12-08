import {coreAccountTaskTitles} from '../src/accounts-timeliness.mjs';

const studioDate=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'});
const iso=date=>date.toISOString().slice(0,10);
const utc=day=>new Date(day+'T00:00:00Z');
const add=(day,offset)=>iso(new Date(+utc(day)+offset*86400000));
const dateAt=(year,month,day=1)=>iso(new Date(Date.UTC(year,month,day)));
const monday=day=>add(day,-((utc(day).getUTCDay()+6)%7));
export const accountDay=value=>studioDate.format(value instanceof Date?value:new Date(value));
export const validTaskDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(+utc(value))&&iso(utc(value))===value;
export const accountTaskTitles={...coreAccountTaskTitles,
  '3b':'GSTR-3B filing','2b':'GSTR-2B review',r1:'GSTR-1 · Sales','gst-3b':'GSTR-3B · Sales and purchases','machine-attendance':'Upload machine attendance'};

export function initialAccountsSchedule(today) {
  return {activeFrom:[monday(today),today.slice(0,7)+'-01'].sort()[0],ownerId:'',managers:[],gst:[]};
}

export function accountOccurrences(settings,today) {
  const min=[settings.activeFrom,add(today,-365)].sort().pop(),result=[];
  const complianceStart=['2026-12-01',add(today,-365)].sort().pop();
  const addTask=(kind,from,to,remind,due,rule)=>{
    if(remind>today||due<(['r1','gst-3b'].includes(kind)?complianceStart:min))return;
    const id=[kind,rule?.gstin,from].filter(Boolean).join(':');
    result.push({id,kind,from,to,remind,due,title:accountTaskTitles[kind]+(rule?' · '+rule.gstin:'')});
  };
  for(let day=monday(min);day<=today;day=add(day,7)){
    if(day<min)continue;
    for(const kind of day>='2026-12-07'?['machine-attendance','petty','report']:['petty','report'])addTask(kind,add(day,-7),add(day,-1),day,day);
  }
  const start=utc([min,complianceStart].sort()[0]);
  for(let offset=0;offset<14;offset++){
    const first=dateAt(start.getUTCFullYear(),start.getUTCMonth()+offset);
    if(first>today)break;
    const date=utc(first),year=date.getUTCFullYear(),month=date.getUTCMonth();
    if(first>=min)addTask('payroll',dateAt(year,month-1),add(first,-1),first,first);
    if(first>='2026-12-01'){
      const from=dateAt(year,month-1),to=add(first,-1);
      addTask('r1',from,to,first,dateAt(year,month,5));
      addTask('gst-3b',from,to,dateAt(year,month,8),dateAt(year,month,15));
    }
    for(const rule of settings.gst){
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
