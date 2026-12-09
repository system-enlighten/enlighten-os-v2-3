import {db} from './supabase-db.js';
import {requireProject} from './permissions.js';
import {resolveSiteVisitLead_} from './meeting-participants.js';
import {executionVisits} from './project-visits.js';
import {active,actor,failure,projectRow,text,updateRecord} from './project-write-storage.js';
import {manualSiteVisitTimes,saveManualSiteVisitTimes} from './site-visit-times.js';

const day=value=>String(value||'').slice(0,10);
const clockInIndia=value=>{
  const time=Date.parse(value);
  return Number.isFinite(time)?new Date(time+19800000).toISOString().slice(11,16):'';
};

export async function loggedVisitMom(p,{user,database=db,allowWrites=false,clock=Date.now}){
  const projectId=text(p.projectId),planId=text(p.visitPlanId),visitId=text(p.visitId),meetingId=text(p.meetingId);
  const saving=p.action==='save';
  const role=requireProject(user,projectId,{write:saving});
  if(!['read','save'].includes(p.action)||!planId||Boolean(visitId)===Boolean(meetingId))throw failure('Choose one logged MOM.');
  if(saving&&!allowWrites)throw failure('MOM editing is unavailable in this workspace.',403);
  return database.transaction(async tx=>{
    if(!await projectRow(tx,projectId,{readOnly:!saving}))throw failure('Project not found.',404);
    const lock=saving?' FOR UPDATE':'';
    const [plan,...duplicates]=await tx.rows(`SELECT record_id,cells FROM enlighten_operational.execution_visits
      WHERE cells->>'projectId'=$1 AND cells->>'visitPlanId'=$2 LIMIT 2${lock}`,[projectId,planId]);
    if(!plan||duplicates.length||String(plan.cells.active).toLowerCase()==='false')throw failure('Visit plan not found.',404);
    let history;
    try{
      history=JSON.parse(plan.cells.history||'[]');
      if(!Array.isArray(history))throw Error();
    }catch{throw failure('Visit history could not be read.',409);}
    const index=history.findIndex(item=>String(item.visitId)===visitId);
    const visit=visitId?history[index]:null;
    if(visitId&&!visit)throw failure('Logged MOM not found.',404);
    const meetingDate=visit?day(visit.scheduledFor||visit.date):'';
    const [meeting,...otherMeetings]=await tx.rows(`SELECT record_id,cells FROM enlighten_operational.project_meetings
      WHERE cells->>'projectId'=$1 AND cells->>'visitPlanId'=$2
        AND lower(coalesce(cells->>'active','true')) NOT IN ('false','no','0','n')
        AND (($3<>'' AND cells->>'id'=$3) OR ($3='' AND left(cells->>'date',10)=$4))
      LIMIT 2${lock}`,[projectId,planId,meetingId,meetingDate]);
    if(otherMeetings.length)throw failure('More than one meeting matches this MOM.',409);
    if(!visit&&(!meeting||!active(meeting.cells.happened)||!text(meeting.cells.mom)))throw failure('Logged MOM not found.',404);
    const scheduled=meeting?.cells;
    const date=day(visit?.date||scheduled?.date);
    const people=(await tx.rows('SELECT cells FROM enlighten_operational.people')).map(row=>row.cells);
    const person=value=>value?resolveSiteVisitLead_([value],people):null;
    const visitor=person(visit?.attendanceEmployeeId)||person(visit?.visitBy)||person(scheduled?.visitLeadId);
    const registrar=person(visit?.recordedBy)||person(scheduled?.scheduledByUserId);
    const canEdit=allowWrites&&text(user.appAccess).toLowerCase()!=='viewer'&&
      (role==='Admin'||[visitor?.userId,registrar?.userId].some(id=>id&&String(id)===String(user.userId)));
    if(saving&&!canEdit)throw failure('The person who recorded or attended this visit, or a project admin, can edit this MOM.',403);
    const pointRows=visit?.pointsVersion?await tx.rows(`SELECT record_id,cells FROM enlighten_operational.mom_visit_points
      WHERE cells->>'projectId'=$1 AND cells->>'visitId'=$2
        AND coalesce(nullif(cells->>'visitPlanId',''),$3)=$3
      ORDER BY (cells->>'position')::integer,record_id${lock}`,[projectId,visitId,planId]):[];
    const points=pointRows.map(row=>JSON.parse(row.cells.recordJson));
    const version=String(visit?(visit.editedAt||visit.recordedAt||''):(scheduled.updatedAt||''));
    const physical=!/zoom/i.test(text(scheduled?.meetingMode));
    const visitorId=String(visitor?.userId||'');
    const [punch]=visitorId?await tx.rows(`SELECT record_id,cells FROM enlighten_operational.site_punch_ins
      WHERE cells->>'projectId'=$1 AND cells->>'userId'=$2
        AND (($3<>'' AND cells->>'momVisitId'=$3) OR ($4<>'' AND cells->>'meetingId'=$4)
          OR ($5<>'' AND cells->>'punchId'=$5))
      ORDER BY updated_at DESC LIMIT 1${lock}`,
    [projectId,visitorId,visitId,scheduled?.id||'',scheduled?.sitePunchId||'']):[];
    const siteTimes={
      in:clockInIndia(visit?.siteCheckInAt||scheduled?.actualStartAt||punch?.cells.checkInAt),
      out:clockInIndia(visit?.siteCheckOutAt||scheduled?.actualEndAt||punch?.cells.checkOutAt)
    };
    const notes=String(visit?.notes??scheduled?.mom??'');
    if(!saving)return {date,visitedBy:visit?.visitBy||visitor?.name||'',notes,points,canEdit,physical,siteTimes,version};
    if(p.version!==version)throw failure('This MOM changed. Close it and reopen it before editing.',409);
    const changedTimes=p.siteTimes&&(['in','out'].some(field=>text(p.siteTimes[field])!==siteTimes[field]));
    const times=changedTimes?manualSiteVisitTimes(date,p.siteTimes,clock()):null;
    if(changedTimes&&(!physical||!times||!visitor))throw failure('Enter both actual times for the recorded on-site visitor.');
    const updatedPoints=new Map();
    if(p.pointTexts!==undefined){
      if(!points.length||!Array.isArray(p.pointTexts)||p.pointTexts.length!==points.length||
        p.pointTexts.some((value,index)=>value?.id!==points[index].id||!text(value.text)||text(value.text).length>500)){
        throw failure('Keep each saved MOM point within 500 characters.');
      }
      points.forEach((point,index)=>{
        const value=text(p.pointTexts[index].text);
        if(value!==point.text)updatedPoints.set(point.id,value);
      });
    }
    const revisedNotes=points.length?(updatedPoints.size?points.map((point,index)=>(index+1)+'. '+(updatedPoints.get(point.id)??point.text)).join('\n'):notes):
      p.notes===undefined?notes:text(p.notes);
    if(!revisedNotes||revisedNotes.length>12000)throw failure('Enter MOM notes of up to 12,000 characters.');
    const at=new Date().toISOString(),by=actor(user);
    if(visit){
      const actions=updatedPoints.size?points.filter(point=>point.action).map(point=>({
        title:updatedPoints.get(point.id)??point.text,owner:point.owner,kind:point.kind,dueDate:point.dueDate
      })):visit.actionItems;
      history[index]={...visit,notes:revisedNotes,actionItems:actions,editedAt:at,editedBy:by,
        ...(times?{siteCheckInAt:times.checkInAt,siteCheckOutAt:times.checkOutAt,attendanceEmployeeId:String(visitor.userId)}:{})};
      if(JSON.stringify(history).length>48000)throw failure('This visit plan history is full.');
      await updateRecord(tx,'execution_visits',plan.record_id,{history:JSON.stringify(history),updatedAt:at,updatedBy:by});
      for(const [position,point] of points.entries()){
        const revised=updatedPoints.get(point.id);
        if(revised===undefined)continue;
        await updateRecord(tx,'mom_visit_points',pointRows[position].record_id,{recordJson:JSON.stringify({...point,text:revised})});
      }
      if(updatedPoints.size){
        await tx.query(`UPDATE enlighten_operational.mom_tasks AS task
          SET cells=task.cells||jsonb_build_object('title',edit.title,'updatedAt',$5::text),updated_at=clock_timestamp()
          FROM jsonb_to_recordset($4::jsonb) AS edit(id text,title text)
          WHERE task.cells->>'projectId'=$1 AND task.cells->>'visitPlanId'=$2 AND task.cells->>'visitId'=$3
            AND task.cells->>'pointId'=edit.id`,
        [projectId,planId,visitId,JSON.stringify([...updatedPoints].map(([id,title])=>({id,title}))),at]);
      }
    }
    if(meeting){
      const actionItems=updatedPoints.size?history[index].actionItems.map(action=>
        [action.kind==='Follow-up'?'Follow-up: '+action.title:action.title,action.owner,action.dueDate].filter(Boolean).join(' | ')).join('\n'):undefined;
      await updateRecord(tx,'project_meetings',meeting.record_id,{mom:revisedNotes,updatedAt:at,updatedBy:by,
        ...(actionItems!==undefined?{actionItems}:{}),...(times?{actualStartAt:times.checkInAt,actualEndAt:times.checkOutAt}:{})});
    }
    if(times)await saveManualSiteVisitTimes(tx,{projectId,visitId,meetingId:scheduled?.id||'',day:date,
      sessionDay:meetingDate||date,title:scheduled?.title||plan.cells.title,mom:revisedNotes,punchId:punch?.cells.punchId||''},times,user,visitor);
    else if(punch&&revisedNotes!==notes&&punch.cells.siteTimeSource==='MOM'){
      await updateRecord(tx,'site_punch_ins',punch.record_id,{mom:revisedNotes,updatedAt:at,updatedBy:by});
    }
    return {visits:await executionVisits(tx,projectId),attendanceUpdated:Boolean(times)};
  },{readOnly:!saving});
}
