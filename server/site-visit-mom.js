import {db} from './supabase-db.js';
import {projectRoleFor,requireProject} from './permissions.js';
import {studioMember} from './studio-settings.js';
import {active,actor,failure,insertRecord,nextEntityId,text,updateRecord} from './project-write-storage.js';
import {resolveSiteVisitParticipants_} from './meeting-participants.js';
import {recordExecutionVisit} from './mom-action-writes.js';
import {requireExecutionSignoff} from './meeting-and-punch-writes.js';

const dayAt=at=>new Date(Date.parse(at)+19800000).toISOString().slice(0,10);
const scheduledEnd=(day,time)=>Date.parse(day+'T'+(/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)?time:'19:00')+':00+05:30');
const isPhysical=row=>! /zoom/i.test(text(row.meetingMode))&&(row.visitPlanId||/site|physical/i.test(text(row.meetingMode)));
const rowKey=(projectId,id)=>JSON.stringify([String(projectId),String(id)]);

async function visitRows(tx,user,uid,at){
  const today=dayAt(at),visible=id=>Boolean(projectRoleFor(user,String(id)));
  const [meetingRows,punchRows,sessionRows,people,contacts,projects]=await Promise.all([
    tx.rows("SELECT record_id,cells FROM enlighten_operational.project_meetings WHERE left(cells->>'date',10)<=$1",[today]),
    tx.rows("SELECT record_id,cells FROM enlighten_operational.site_punch_ins WHERE cells->>'userId'=$1",[uid]),
    tx.rows("SELECT record_id,cells FROM enlighten_operational.home_agenda_sessions WHERE cells->>'userId'=$1",[uid]),
    tx.rows('SELECT cells FROM enlighten_operational.people'),
    tx.rows('SELECT cells FROM enlighten_operational.project_contacts'),
    tx.rows('SELECT cells FROM enlighten_operational.projects')
  ]);
  const names=new Map(projects.map(({cells})=>[String(cells.projectId),cells.projectName]));
  const punches=new Map(punchRows.map(row=>[rowKey(row.cells.projectId,row.cells.punchId),row]));
  const punchesByMeeting=new Map(punchRows.filter(row=>row.cells.meetingId)
    .map(row=>[rowKey(row.cells.projectId,row.cells.meetingId),row]));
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
    const members=resolveSiteVisitParticipants_(row,people.map(v=>v.cells),contacts.map(v=>v.cells));
    const assigned=members.some(member=>String(member.userId)===uid)||[row.scheduledByUserId,row.visitLeadId].some(value=>String(value)===uid);
    if(!assigned&&!punch)continue;
    const responsible=String(row.visitLeadId||row.scheduledByUserId||'');
    items.push({id,projectId,projectName:names.get(projectId),day,title:row.title||'Site visit',meeting,session,sessionKey,punch,
      canRecordMom:responsible?responsible===uid:assigned||!!punch,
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
  const {id,projectId,projectName,day,title,happened,notHeld,mom,canRecordMom,due}=item;
  const visitPlanId=item.meeting?.cells.visitPlanId||'';
  const checkInAt=item.punch?.cells.checkInAt||'',checkOutAt=item.punch?.cells.checkOutAt||'';
  return {id,projectId,projectName,visitPlanId,day,title,happened,notHeld,mom,checkInAt,checkOutAt,canRecordMom,
    canPunch:day===today&&!notHeld,reminder:canRecordMom&&due&&!notHeld&&!mom};
}

async function punchVisit(tx,item,action,uid,user,at){
  const projectId=item.projectId,start=action==='checkIn',field=start?'checkInAt':'checkOutAt';
  const prior=item.punch?.cells;
  if(prior?.[field])return;
  if(start&&prior?.checkOutAt)throw failure('Check-out is already recorded for this visit.',409);
  const by=actor(user);
  const row={punchId:prior?.punchId||await nextEntityId(tx,'site_punch_ins'),projectId,userId:uid,person:by,
    purpose:item.title,...(item.mom?{mom:item.mom}:{}),...(item.meeting?{meetingId:item.meeting.cells.id}:{}),[field]:at,
    status:start?'Checked in':'Checked out',updatedAt:at,updatedBy:by};
  if(item.punch)await updateRecord(tx,'site_punch_ins',item.punch.record_id,row);
  else await insertRecord(tx,'site_punch_ins',row);
  if(item.sessionKey){
    const patch={key:item.sessionKey,userId:uid,punchId:row.punchId,[start?'startAt':'endAt']:at};
    if(item.session)await updateRecord(tx,'home_agenda_sessions',item.session.record_id,patch);
    else await insertRecord(tx,'home_agenda_sessions',patch);
  }
}

async function saveVisitOutcome(tx,item,action,notes,user,at){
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
  }else if(item.meeting){
    await updateRecord(tx,'project_meetings',item.meeting.record_id,{...meta,happened,...(action==='saveMom'?{mom:notes}:{})});
  }else if(action==='saveMom'){
    await insertRecord(tx,'project_meetings',{id:'site-mom:'+item.punch.cells.punchId,projectId:item.projectId,
      date:item.day,title:item.title,sitePunchId:item.punch.cells.punchId,meetingMode:'Physical on-site meeting',scheduledByUserId:String(user.userId),active:true,happened:true,
      mom:notes,actualStartAt:item.punch.cells.checkInAt||'',actualEndAt:item.punch.cells.checkOutAt||'',createdAt:at,createdBy:by,...meta});
  }
  if(item.punch)await updateRecord(tx,'site_punch_ins',item.punch.record_id,{...meta,...(action==='saveMom'?{mom:notes}:{})});
}

export async function siteVisitMom(payload,{user,database=db,clock=Date.now}){
  const uid=studioMember(user),action=payload.action,at=new Date(clock()).toISOString(),today=dayAt(at);
  if(!['list','checkIn','checkOut','happened','notHeld','saveMom'].includes(action))throw failure('Choose a site-visit action.');
  return database.transaction(async tx=>{
    if(action==='list'){
      const visits=await visitRows(tx,user,uid,at);
      return visits.map(item=>displayVisit(item,today)).filter(item=>item.reminder||item.canPunch)
        .sort((a,b)=>Number(b.reminder)-Number(a.reminder)||b.day.localeCompare(a.day));
    }
    const projectId=text(payload.projectId),id=text(payload.id);
    requireProject(user,projectId,{write:true});
    await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['home-agenda:'+uid+'|'+today]);
    await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['site-visit-mom:'+rowKey(projectId,id)]);
    const item=(await visitRows(tx,user,uid,at)).find(row=>row.id===id&&row.projectId===projectId);
    if(!item)throw failure('This visit is unavailable for your account.',404);
    if(action==='checkIn'||action==='checkOut'){
      if(item.day!==today||item.notHeld)throw failure('Punches are available on the visit date.',409);
      await punchVisit(tx,item,action,uid,user,at);
    }else await saveVisitOutcome(tx,item,action,text(payload.notes),user,at);
    return {updated:true};
  },{readOnly:action==='list'});
}
