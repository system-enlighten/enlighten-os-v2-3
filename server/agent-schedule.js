import {randomUUID} from 'node:crypto';
import {db} from './supabase-db.js';
import {isSystemAdmin,loadOperationalIdentity} from './permissions.js';
import {agentDesk} from './agent-desk.js';

// Scheduled agent runs. Every run is read-only and saved as a report "In review";
// agents only draft and flag. Nothing is sent to clients, staff or suppliers.
const founder='system.enlighten@gmail.com';
const log='enlighten_operational.agent_schedule_log';
const runs='enlighten_operational.agent_runs';
// Days are India weekdays: 0 Sunday … 6 Saturday. Management runs last so it reads the freshest picture.
export const cadence={
 coordinator:{days:[1,2,3,4,5,6]},
 accounts:{days:[1,2,3,4,5,6]},
 sales:{days:[1,2,3,4,5,6]},
 archive:{days:[5]},
 directory:{days:[1]},
 relationships:{days:[1]},
 research:{days:[2],ai:true},
 management:{days:[0,1,2,3,4,5,6]}
};
export const defaultAgents=['management','coordinator','accounts'];
const order=['coordinator','accounts','sales','archive','directory','relationships','research','management'];

export function scheduleSettings(env=process.env){
 const listed=String(env.AGENT_SCHEDULE_AGENTS||'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean);
 const agents=(listed.length?listed:defaultAgents).filter(id=>cadence[id]);
 const cap=Number.parseInt(env.AGENT_AI_MONTHLY_CAP||'4',10);
 return {enabled:env.AGENT_SCHEDULE_ENABLED==='1',agents,aiMonthlyCap:Number.isSafeInteger(cap)&&cap>=0?Math.min(cap,31):4,
  researchBrief:String(env.AGENT_RESEARCH_BRIEF||'').trim().slice(0,4000)};
}
export const indiaDay=now=>new Date(now+19800000).toISOString().slice(0,10);
export function weekday(day){return new Date(day+'T00:00:00Z').getUTCDay()}
export function dueAgents(day,settings){
 return order.filter(id=>settings.agents.includes(id)&&cadence[id].days.includes(weekday(day)));
}
async function founderUser(database){
 const [person]=await database.rows("SELECT cells->>'googleSubject' AS sub,cells->>'email' AS email FROM enlighten_operational.people WHERE lower(trim(cells->>'email'))=$1 AND cells->>'googleSubject'<>''",[founder]);
 if(!person)return null;
 const user=await loadOperationalIdentity(person,{database});
 return isSystemAdmin(user)?user:null;
}
async function aiRunsThisMonth(database,agent,day){
 const [row]=await database.rows(`SELECT count(*)::int AS n FROM ${runs} WHERE agent=$1 AND daily IS NOT NULL AND daily>=date_trunc('month',$2::date) AND status<>'Failed'`,[agent,day]);
 return row?.n||0;
}
async function record(database,entry){
 // The log is best-effort: a missing log table must never stop the agents.
 try{
  await database.query(`INSERT INTO ${log}(id,day,started,finished,outcome) VALUES($1,$2,$3,$4,$5::jsonb)
   ON CONFLICT (id) DO UPDATE SET finished=excluded.finished,outcome=excluded.outcome`,
   [entry.id,entry.day,entry.started,entry.finished,JSON.stringify(entry.outcome)]);
 }catch(error){console.error('Agent schedule log unavailable',error.code||error.name)}
}

export async function runScheduledAgents({database=db,env=process.env,now=Date.now(),desk=agentDesk,identity=founderUser}={}){
 const settings=scheduleSettings(env),day=indiaDay(now);
 if(!settings.enabled)return {skipped:'disabled',day};
 const entry={id:randomUUID(),day,started:new Date(now).toISOString(),finished:null,outcome:{}};
 const user=await identity(database);
 if(!user){entry.finished=new Date().toISOString();entry.outcome.identity='unavailable';await record(database,entry);return {skipped:'identity',day}}
 const due=dueAgents(day,settings);
 for(const agent of due){
  const started=Date.now();
  try{
   if(cadence[agent].ai){
    if(agent==='research'&&!settings.researchBrief){entry.outcome[agent]={status:'skipped',reason:'no standing brief'};continue}
    if(await aiRunsThisMonth(database,agent,day)>=settings.aiMonthlyCap){entry.outcome[agent]={status:'skipped',reason:'monthly AI cap reached'};continue}
   }
   const brief=agent==='research'?settings.researchBrief:'Scheduled '+(agent==='management'?'daily management briefing':'daily review');
   const result=await desk({command:'run',agent,brief},{user,database,daily:true});
   entry.outcome[agent]=result?.skipped?{status:'skipped',reason:'already ran today'}:{status:'ran',run:result?.id,ms:Date.now()-started};
  }catch(error){
   entry.outcome[agent]={status:'failed',reason:String(error.message||error.name||'error').slice(0,160),ms:Date.now()-started};
  }
 }
 const failures=Object.entries(entry.outcome).filter(([,o])=>o.status==='failed').map(([id])=>id);
 const brief=entry.outcome.management;
 if(failures.length&&brief?.status==='ran'&&brief.run){
  // Put failed agents at the top of today's Management report so they are seen.
  try{
   await database.query(`UPDATE ${runs} SET report=jsonb_set(report,'{summary}',to_jsonb(ARRAY[$2::text])||coalesce(report->'summary','[]'::jsonb)) WHERE id=$1 AND report IS NOT NULL`,
    [brief.run,'Agent runs failed today · '+failures.join(', ')+'. Check before relying on those reports.']);
  }catch(error){console.error('Agent failure note unavailable',error.code||error.name)}
 }
 entry.finished=new Date().toISOString();
 await record(database,entry);
 const failed=failures.length;
 return {day,due,outcome:entry.outcome,failed};
}
