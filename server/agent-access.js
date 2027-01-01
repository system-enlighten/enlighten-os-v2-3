import {db} from './supabase-db.js';
import {requireStudio,requireSystemAdmin} from './permissions.js';
import {failure} from './project-write-storage.js';
import {catalogue} from '../src/agent-list.mjs';
const table='enlighten_operational.agent_access';
const known=new Set(catalogue.map(a=>a.id));
const missing=e=>e?.code==='42P01';

// Extra agents the system admin granted to this person. Until the table exists, nobody has extra agents.
export async function grantedAgents(user,database=db){
 if(!user?.userId||/^viewer$/i.test(user.appAccess))return [];
 try{
  const rows=await database.rows('SELECT agent FROM '+table+' WHERE member_id=$1',[String(user.userId)]);
  return rows.map(r=>r.agent).filter(id=>known.has(id));
 }catch(e){if(missing(e))return [];throw e}
}

export async function agentAccess(p,{user,database=db}){
 requireStudio(user);requireSystemAdmin(user);
 if(p.action==='list'){
  try{
   const rows=await database.rows('SELECT member_id,agent,granted_by,granted_at FROM '+table+' ORDER BY member_id,agent');
   return {ready:true,grants:rows.filter(r=>known.has(r.agent))};
  }catch(e){if(missing(e))return {ready:false,grants:[]};throw e}
 }
 if(p.action!=='save')throw failure('Unknown agent access action.');
 const memberId=String(p.userId||'').trim();
 const agents=[...new Set((Array.isArray(p.agents)?p.agents:[]).map(String))];
 if(!memberId)throw failure('Choose a team member.');
 if(agents.some(id=>!known.has(id)))throw failure('Unknown agent.');
 return database.transaction(async tx=>{
  const people=await tx.rows("SELECT cells FROM enlighten_operational.people WHERE cells->>'userId'=$1 LIMIT 2",[memberId]);
  if(people.length!==1)throw failure('Choose a unique team member.');
  if(agents.length&&/^viewer$/i.test(String(people[0].cells.appAccess||'')))throw failure('Viewers cannot use agents. Change App Access to User in HR → Team Master first.');
  await tx.query('DELETE FROM '+table+' WHERE member_id=$1 AND NOT (agent=ANY($2::text[]))',[memberId,agents]);
  for(const agent of agents)await tx.query('INSERT INTO '+table+'(member_id,agent,granted_by) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[memberId,agent,String(user.userId)]);
  const rows=await tx.rows('SELECT member_id,agent,granted_by,granted_at FROM '+table+' WHERE member_id=$1 ORDER BY agent',[memberId]);
  return {userId:memberId,grants:rows};
 }).catch(e=>{if(missing(e))throw failure('Agent access is not switched on yet. Apply the agent access database step first.',503);throw e});
}
