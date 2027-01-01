import {db} from './supabase-db.js';
import {isSystemAdmin,requireStudio} from './permissions.js';
import {failure} from './project-write-storage.js';
import {catalogue} from '../src/agent-list.mjs';
import {cadence,scheduleSettings,indiaDay,weekday} from './agent-schedule.js';

// Founder-only, read-only overview of all nine agents: switches, last runs,
// morning-run outcomes, reports waiting for review and AI use this month.
const runs='enlighten_operational.agent_runs',log='enlighten_operational.agent_schedule_log';
const ai=new Set(['research','content']);
const dayNames=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const runTime={hour:7,minute:45,label:'7:45 AM IST'};

export function describeDays(days){
 if(!days?.length)return '';
 if(days.length===7)return 'Every day';
 if(days.join()==='1,2,3,4,5,6')return 'Mon to Sat';
 return days.map(d=>dayNames[d]).join(', ');
}
// Next India date (YYYY-MM-DD) on which a scheduled agent runs, counting today if the run time is still ahead.
export function nextRun(days,now){
 if(!days?.length)return null;
 const ist=new Date(now+19800000),before=ist.getUTCHours()*60+ist.getUTCMinutes()<runTime.hour*60+runTime.minute;
 for(let i=before?0:1;i<8;i++){
  const day=indiaDay(now+i*86400000);
  if(days.includes(weekday(day)))return day;
 }
 return null;
}
const at=v=>new Date(v).getTime();
const summaryOf=r=>Array.isArray(r?.summary)?r.summary.map(String).slice(0,6):[];
const brief=r=>({id:r.id,agent:r.agent,started:r.started,finished:r.finished,status:r.status,scheduled:!!r.daily,reply:!!r.parent_id,
 review:r.review||'',by:r.by||'',summary:summaryOf(r)});

export function summarise({runs:list=[],logs=[],env=process.env,now=Date.now(),names={}}){
 const settings=scheduleSettings(env),today=indiaDay(now),month=today.slice(0,7);
 const since=now-30*86400000;
 const latestLog=logs[0]||null;
 const agents=catalogue.map(a=>{
  const mine=list.filter(r=>r.agent===a.id).map(r=>({...r,by:names[r.member_id]||''}));
  const done=mine.filter(r=>!['Running'].includes(r.status));
  const last=done[0]||null,lastScheduled=mine.find(r=>r.daily)||null;
  const recent=mine.filter(r=>at(r.started)>=since);
  const plan=cadence[a.id];
  const on=!!plan&&settings.enabled&&settings.agents.includes(a.id);
  const morning=latestLog?.outcome?.[a.id]||null;
  let state='idle';
  if(last?.status==='Failed'||morning?.status==='failed')state='failed';
  else if(mine.some(r=>r.status==='In review'))state='review';
  else if(last)state='ok';
  return {id:a.id,name:a.name,department:a.department,role:a.role,ai:ai.has(a.id),
   schedule:{on,available:!!plan,days:describeDays(plan?.days),next:on?nextRun(plan.days,now):null,time:runTime.label,
    reason:!plan?'Runs only when someone asks':!settings.enabled?'Morning runs are switched off':on?'':'Not switched on for morning runs'},
   state,last:last&&brief(last),lastScheduled:lastScheduled&&brief(lastScheduled),
   morning:morning&&{day:latestLog.day,status:morning.status,reason:morning.reason||''},
   waiting:mine.filter(r=>r.status==='In review').length,
   runs30:recent.length,failed30:recent.filter(r=>r.status==='Failed').length,
   recent:mine.slice(0,6).map(brief)};
 });
 const thisMonth=list.filter(r=>Number.isFinite(at(r.started))&&indiaDay(at(r.started)).slice(0,7)===month);
 const scheduledAi=thisMonth.filter(r=>r.daily&&ai.has(r.agent)&&r.status!=='Failed').length;
 const manualAi=thisMonth.filter(r=>!r.daily&&(ai.has(r.agent)||r.parent_id)&&r.status!=='Failed').length;
 return {
  generated:new Date(now).toISOString(),today,
  schedule:{enabled:settings.enabled,time:runTime.label,agents:settings.agents,researchBrief:!!settings.researchBrief},
  lastMorning:latestLog&&{day:latestLog.day,started:latestLog.started,finished:latestLog.finished,
   identity:latestLog.outcome?.identity||'',
   ran:Object.values(latestLog.outcome||{}).filter(o=>o?.status==='ran').length,
   failed:Object.values(latestLog.outcome||{}).filter(o=>o?.status==='failed').length,
   skipped:Object.values(latestLog.outcome||{}).filter(o=>o?.status==='skipped').length},
  ai:{scheduled:scheduledAi,cap:settings.aiMonthlyCap,manual:manualAi},
  totals:{on:agents.filter(a=>a.schedule.on).length,waiting:agents.reduce((n,a)=>n+a.waiting,0),
   failed30:agents.reduce((n,a)=>n+a.failed30,0),runs30:agents.reduce((n,a)=>n+a.runs30,0)},
  agents
 };
}

async function readLogs(database){
 // The log table is optional: a missing table shows "no morning run yet" rather than an error.
 try{return await database.rows(`SELECT id,day::text AS day,started,finished,outcome FROM ${log} ORDER BY started DESC LIMIT 14`)}
 catch(error){console.error('Agent schedule log unavailable',error.code||error.name);return []}
}
export async function agentDashboard(p={},{user,database=db,env=process.env,now=Date.now()}){
 requireStudio(user);
 if(!isSystemAdmin(user))throw failure('Founder access required.',403);
 if(p.command==='report'){
  const id=String(p.id||'');
  if(!/^[0-9a-f-]{36}$/i.test(id))throw failure('Report unavailable.',404);
  const [row]=await database.rows(`SELECT id,agent,brief,started,finished,status,daily,parent_id,review,report FROM ${runs} WHERE id=$1`,[id]);
  if(!row)throw failure('Report unavailable.',404);
  return row;
 }
 const [list,logs]=await Promise.all([
  database.rows(`SELECT id,member_id,agent,brief,started,finished,status,daily,parent_id,review,report->'summary' AS summary FROM ${runs}
   WHERE started>now()-interval '90 days' ORDER BY started DESC LIMIT 600`),
  readLogs(database)]);
 const ids=[...new Set(list.map(r=>String(r.member_id)))];
 let names={};
 if(ids.length){
  try{
   const people=await database.rows("SELECT cells->>'userId' AS id,cells->>'name' AS name FROM enlighten_operational.people WHERE cells->>'userId'=ANY($1::text[])",[ids]);
   names=Object.fromEntries(people.map(r=>[r.id,r.name||'']));
  }catch(error){console.error('Agent dashboard names unavailable',error.code||error.name)}
 }
 return summarise({runs:list.map(r=>({...r,summary:r.summary})),logs,env,now,names});
}
