import {db} from './supabase-db.js';
import {projectRoleFor,requireProject} from './permissions.js';
import {studioMember} from './studio-settings.js';
import {active,actor,failure,insertRecord,text,updateRecord} from './project-write-storage.js';
import {scheduledSiteAttendees} from './meeting-participants.js';
import {recordExecutionVisit} from './mom-action-writes.js';
import {manualSiteVisitTimes,saveManualSiteVisitTimes} from './site-visit-times.js';
import {requireExecutionSignoff} from './meeting-and-punch-writes.js';

const dayAt=at=>new Date(Date.parse(at)+19800000).toISOString().slice(0,10);
const scheduledEnd=(day,time)=>Date.parse(day+'T'+(/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)?time:'19:00')+':00+05:30');
const isPhysical=row=>!/zoom/i.test(text(row.meetingMode))&&(row.visitPlanId||/site|physical/i.test(text(row.meetingMode)));
const rowKey=(projectId,id)=>JSON.stringify([String(projectId),String(id)]);

async function visitRows(tx,user,uid,at){
  const today=dayAt(at),visible=id=>Boolean(projectRoleFor(user,String(id)));
  const [meetingRows,punchRows,linkedOwners,sessionRows,departureRows,people,contacts,projects]=await Promise.all([
    tx.rows("SELECT record_id,cells FROM enlighten_operational.project_meetings WHERE left(cells->>'date',10)<=$1",[today]),
    tx.rows("SELECT record_id,cells FROM enlighten_operational.site_punch_ins WHERE cells->>'userId'=$1",[uid]),
    tx.rows(`SELECT DISTINCT cells->>'projectId' AS "projectId",cells->>'meetingId' AS "meetingId",cells->>'userId' AS "userId"
      FROM enlighten_operational.site_punch_ins WHERE nullif(cells->>'meetingId','') IS NOT NULL
        AND nullif(cells->>'userId','') IS NOT NULL`),
    tx.rows("SELECT record_id,cells FROM enlighten_operational.home_agenda_sessions WHERE cells->>'userId'=$1",[uid]),
    tx.rows(`SELECT cells->>'key' AS key,cells->>'userId' AS "userId"
      FROM enlighten_operational.home_agenda_sessions WHERE nullif(cells->>'departedAt','') IS NOT NULL`),
    tx.rows('SELECT cells FROM enlighten_operational.people'),
    tx.rows('SELECT cells FROM enlighten_operational.project_contacts'),
    tx.rows('SELECT cells FROM enlighten_operational.projects')
  ]);
  const names=new Map(projects.map(({cells})=>[String(cells.projectId),cells.projectName]));
  const punches=new Map(punchRows.map(row=>[rowKey(row.cells.projectId,row.cells.punchId),row]));
  const punchesByMeeting=new Map(punchRows.filter(row=>row.cells.meetingId)
    .map(row=>[rowKey(row.cells.projectId,row.cells.meetingId),row]));
  const attendanceOwners=new Map();
  for(const owner of linkedOwners){
    if(!owner.meetingId||!owner.userId)continue;
    const key=rowKey(owner.projectId,owner.meetingId);
    if(!attendanceOwners.has(key))attendanceOwners.set(key,new Set());
    attendanceOwners.get(key).add(owner.userId);
  }
  const departureOwners=new Map();
  for(const row of departureRows){
    try{
      const [owner,day,projectId,agendaId]=JSON.parse(row.key);
      if(owner!==row.userId||typeof agendaId!=='string'||!agendaId.startsWith('meeting:'))continue;
      const key=JSON.stringify([projectId,agendaId,day]);
      if(!departureOwners.has(key))departureOwners.set(key,new Set());
      departureOwners.get(key).add(owner);
    }catch{}
  }
  const staff=people.map(row=>row.cells),projectContacts=contacts.map(row=>row.cells);
  const sessions=new Map(sessionRows.map(row=>[row.cells.key,row]));
  const linkedPunches=new Set();
  const items=[];
  for(const meeting of meetingRows){
    const row=meeting.cells,projectId=String(row.projectId),day=text(row.date).slice(0,10);
    if(!row.id||row.sitePunchId||!names.has(projectId)||!visible(projectId))continue;
    const id='meeting:'+row.id,sessionKey=JSON.stringify([uid,day,projectId,id]);
    const session=sessions.get(sessionKey),sessionPunch=session?.cells.punchId&&punches.get(rowKey(projectId,session.cells.punchId));
    const punch=sessionPunch||punchesByMeeting.get(rowKey(projectId,row.id));
    if(punch)linkedPunches.add(rowKey(projectId,punch.cells.punchId));
    if(!isPhysical(row)||row.active!==undefined&&!active(row.active))continue;
    const assigned=scheduledSiteAttendees(row,staff,projectContacts);
    const punchOwners=attendanceOwners.get(rowKey(projectId,row.id));
    const departures=departureOwners.get(JSON.stringify([projectId,id,day]));
    const lead=String(row.visitLeadId||'');
    const reporters=lead?new Set([lead]):punchOwners||departures||(assigned.size?assigned:new Set([String(row.scheduledByUserId||'')]));
    const canRecordMom=reporters.has(uid);
    if(!canRecordMom&&!punch&&!session?.cells.departedAt)continue;
    items.push({id,projectId,projectName:names.get(projectId),day,title:row.title||'Site visit',meeting,punch,departedAt:session?.cells.departedAt||'',
      canRecordMom,
      happened:active(row.happened),notHeld:row.siteMomOutcome==='notHeld',mom:text(row.mom),
      due:day<today||active(row.happened)||Boolean(punch?.cells.checkOutAt)||Date.parse(at)>=scheduledEnd(day,row.endTime)});
  }
  for(const punch of punchRows){
    const row=punch.cells,projectId=String(row.projectId),stamp=text(row.checkInAt||row.checkOutAt);
    if(!row.punchId||!stamp||!Number.isFinite(Date.parse(stamp))||!names.has(projectId)||!visible(projectId)||
      linkedPunches.has(rowKey(projectId,row.punchId)))continue;
    const day=dayAt(stamp);
    if(day>today)continue;
    items.push({id:'punch:'+row.punchId,projectId,projectName:names.get(projectId),day,title:row.purpose||'Site visit',punch,
      canRecordMom:true,happened:row.siteMomOutcome==='happened'||Boolean(text(row.mom)),notHeld:row.siteMomOutcome==='notHeld',
      mom:text(row.mom),due:day<today||Boolean(row.checkOutAt)||Date.parse(at)>=scheduledEnd(day)});
  }
  return items;
}

function displayVisit(item,today){
  const {id,projectId,projectName,day,title,happened,notHeld,mom,canRecordMom,due,departedAt}=item;
  const checkInAt=item.punch?.cells.checkInAt||'',checkOutAt=item.punch?.cells.checkOutAt||'';
  const canEnterTimes=happened&&!notHeld&&(canRecordMom||Boolean(item.punch||departedAt));
  return {id,projectId,projectName,day,title,happened,mom,checkInAt,checkOutAt,canRecordMom,departedAt,
    canEnterTimes,visibleToday:day===today&&!notHeld,
    awaitingTimes:canEnterTimes&&(!checkInAt||!checkOutAt)&&Boolean(item.punch||departedAt||item.meeting?.cells.siteMomOutcome==='happened'&&mom),
    reminder:canRecordMom&&due&&!notHeld&&!mom};
}

function attendanceContext(item){
  return {projectId:item.projectId,meetingId:item.meeting?.cells.id||'',punchId:item.punch?.cells.punchId||'',
    day:item.day,title:item.title,mom:item.mom};
}

async function saveVisitOutcome(tx,item,action,notes,times,user,at){
  if(!item.canRecordMom||!item.due||item.notHeld||item.mom)throw failure('This visit is no longer awaiting your MOM.',409);
  const happened=action!=='notHeld',siteMomOutcome=happened?'happened':'notHeld',by=actor(user);
  const meta={siteMomOutcome,updatedAt:at,updatedBy:by};
  if(action==='saveMom'&&(!item.happened||!notes||notes.length>12000))throw failure('Confirm that the visit happened and enter up to 12,000 characters of MOM.');
  if(action==='notHeld'&&item.happened)throw failure('This visit is already marked as happened.',409);
  const meeting=item.meeting?.cells;
  if(meeting?.visitPlanId&&action==='happened'){
    const [plan]=await tx.rows("SELECT cells FROM enlighten_operational.execution_visits WHERE cells->>'projectId'=$1 AND cells->>'visitPlanId'=$2",
      [item.projectId,meeting.visitPlanId]);
    if(plan)await requireExecutionSignoff(tx,item.projectId,plan.cells);
  }
  if(meeting?.visitPlanId&&action==='saveMom'){
    await recordExecutionVisit({projectId:item.projectId,visitPlanId:meeting.visitPlanId,visitId:'site-mom:'+meeting.id,
      date:item.day,scheduledFor:item.day,notes,visitBy:by,actionItems:[]},
    {user,database:{transaction:fn=>fn(tx)},allowAssignedSiteReporter:true});
    await updateRecord(tx,'project_meetings',item.meeting.record_id,meta);
  }else if(item.meeting){
    await updateRecord(tx,'project_meetings',item.meeting.record_id,{...meta,happened,...(action==='saveMom'?{mom:notes}:{})});
  }else if(action==='saveMom'){
    await insertRecord(tx,'project_meetings',{id:'site-mom:'+item.punch.cells.punchId,projectId:item.projectId,
      date:item.day,title:item.title,sitePunchId:item.punch.cells.punchId,meetingMode:'Physical on-site meeting',scheduledByUserId:String(user.userId),active:true,happened:true,
      mom:notes,actualStartAt:times?.checkInAt||item.punch.cells.checkInAt||'',actualEndAt:times?.checkOutAt||item.punch.cells.checkOutAt||'',createdAt:at,createdBy:by,...meta});
  }
  if(action==='saveMom'&&times)await saveManualSiteVisitTimes(tx,{...attendanceContext(item),mom:notes},times,user);
  if(item.punch)await updateRecord(tx,'site_punch_ins',item.punch.record_id,{...meta,...(action==='saveMom'?{mom:notes}:{})});
}

export async function siteVisitMom(payload,{user,database=db,clock=Date.now}){
  const uid=studioMember(user),action=payload.action,now=clock(),at=new Date(now).toISOString(),today=dayAt(at);
  if(!['list','happened','notHeld','saveMom','saveTimes'].includes(action))throw failure('Choose a site-visit action.');
  return database.transaction(async tx=>{
    if(action==='list'){
      const visits=await visitRows(tx,user,uid,at);
      return visits.map(item=>displayVisit(item,today)).filter(item=>item.reminder||item.visibleToday||item.awaitingTimes)
        .sort((a,b)=>Number(b.reminder)-Number(a.reminder)||b.day.localeCompare(a.day));
    }
    const projectId=text(payload.projectId),id=text(payload.id);
    requireProject(user,projectId,{write:true});
    await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['home-agenda:'+uid+'|'+today]);
    await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['site-visit-mom:'+rowKey(projectId,id)]);
    const item=(await visitRows(tx,user,uid,at)).find(row=>row.id===id&&row.projectId===projectId);
    if(!item)throw failure('This visit is unavailable for your account.',404);
    if(action==='saveTimes'){
      if(!displayVisit(item,today).canEnterTimes)throw failure('Confirm that the site visit happened before entering its times.',409);
      const times=manualSiteVisitTimes(item.day,payload.siteTimes,now);
      if(!times)throw failure('Enter both actual site times in IST.');
      await saveManualSiteVisitTimes(tx,attendanceContext(item),times,user);
    }else{
      const times=action==='saveMom'?manualSiteVisitTimes(item.day,payload.siteTimes,now):null;
      await saveVisitOutcome(tx,item,action,text(payload.notes),times,user,at);
    }
    return {updated:true};
  },{readOnly:action==='list'});
}
