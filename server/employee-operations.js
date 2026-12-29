import {assistantAccounts, listAccountsEntries, readAccountsBill, saveAccountsEntry} from './assistant-accounts.js';
import {getStudioDay, saveStudioDay} from './attendance-day.js';
import {getWIH} from './design-workspace.js';
import {rescheduleProjectMeeting,saveProjectMeeting} from './meeting-and-punch-writes.js';
import {listEmployeeMeetingChoices,resolveEmployeeMeetingStage} from './employee-meeting-choices.js';
import {validVisitDate} from './project-visits.js';
import {getPersonalCalendar,savePersonalCalendarBlock} from './wih-calendar.js';
import {db} from './supabase-db.js';
import {visibleProjectIds} from './permissions.js';
import {failure, text} from './project-write-storage.js';
import {istToday} from './skills/accounts-desk.js';
import {internalAreaRows, studioMember} from './studio-settings.js';

async function projectsFor(user, database) {
  return database.transaction(async tx=>{
    const projects=await tx.rows(`SELECT cells->>'projectId' AS id, cells->>'projectName' AS name
      FROM enlighten_operational.projects
      WHERE ($1::text[] IS NULL OR cells->>'projectId'=ANY($1))
      ORDER BY lower(cells->>'projectName'),record_id`,[visibleProjectIds(user)]);
    return projects.filter(project=>project.id&&project.name);
  },{readOnly:true});
}

const requestIdPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const calendarClock=/^(?:[01]\d|2[0-3]):[0-5]\d$/;

function calendarTimeSlot({date,time,endTime}){
  if(!validVisitDate(date)||date<istToday())throw failure('Choose today or a future date.');
  if(!calendarClock.test(time)||!calendarClock.test(endTime)||endTime<=time){
    throw failure('Enter a start time and a later end time.');
  }
}

export const employeeOperationsReadActions=['profile','tasks','attendance','expenses','paymentHeads','bill','calendar','meetingChoices'];

export async function employeeOperations(payload,context) {
  const {user,database=db}=context;
  const uid=studioMember(user);
  const canWrite=!/^viewer$/i.test(user.appAccess);
  const action=payload.action;
  if(action==='profile'){
    return {name:user.name||user.email,department:user.department,canWrite,today:istToday(),projects:await projectsFor(user,database)};
  }
  if(action==='tasks'){
    const [rows,projects,internal]=await Promise.all([
      getWIH({userId:uid,includeCompleted:true,fastRead:true,homeDeadlines:true},context),
      projectsFor(user,database),
      database.transaction(internalAreaRows,{readOnly:true})
    ]);
    const names=new Map([...projects,...internal].map(project=>[project.id,project.name]));
    return rows.filter(row=>String(row.assigneeUserId)===uid).map(row=>({
      id:row.designTaskId,title:row.task?.taskType||row.title||'Work item',
      project:names.get(String(row.projectId))||'', status:row.status||'',
      area:[row.task?.floor,row.task?.area].filter(Boolean).join(' · '),
      due:text(row.plan?.internalDueDate).slice(0,10),
    }));
  }
  if(action==='attendance')return getStudioDay({includeRecent:true},context);
  if(action==='calendar')return getPersonalCalendar(payload,context,{maxDays:42,includeEditing:true});
  if(action==='meetingChoices')return listEmployeeMeetingChoices(payload,context);
  if(action==='expenses')return listAccountsEntries({status:'all'},{...context,ownOnly:true});
  if(action==='bill')return readAccountsBill({id:payload.id},{...context,ownOnly:true});
  if(action==='paymentHeads')return assistantAccounts({action},context);
  if(!canWrite)throw failure('This account has view-only access.',403);
  if(action==='rescheduleMeeting'||action==='rescheduleCalendarTask'){
    const id=text(payload.id),projectId=text(payload.projectId),expectedVersion=payload.expectedVersion;
    const date=text(payload.date),time=text(payload.time),endTime=text(payload.endTime);
    calendarTimeSlot({date,time,endTime});
    if(action==='rescheduleMeeting'){
      return rescheduleProjectMeeting({id,projectId,expectedVersion,date,time,endTime},context);
    }
    const startAt=new Date(date+'T'+time+':00+05:30').toISOString();
    const endAt=new Date(date+'T'+endTime+':00+05:30').toISOString();
    const saved=await savePersonalCalendarBlock({id,expectedVersion,startAt,endAt},context,{rescheduleTask:true});
    return {id:saved.id,date};
  }
  if(action==='addCalendarTask'){
    const id=text(payload.requestId),title=text(payload.title);
    if(!requestIdPattern.test(id))throw failure('Open a new task form and try again.');
    if(!title||title.length>150)throw failure('Enter the task name in up to 150 characters.');
    const date=text(payload.date),time=text(payload.time),endTime=text(payload.endTime);
    calendarTimeSlot({date,time,endTime});
    const saved=await savePersonalCalendarBlock({title,startAt:date+'T'+time+':00+05:30',
      endAt:date+'T'+endTime+':00+05:30'},context,{taskId:'employee-task:'+uid+':'+id.toLowerCase()});
    return {id:saved.id,date};
  }
  if(action==='scheduleMeeting'){
    const id=text(payload.requestId);
    if(!requestIdPattern.test(id)) {
      throw failure('Open a new meeting form and try again.');
    }
    const meeting={id:'employee-meeting:'+id.toLowerCase(),happened:false};
    for(const [key,limit] of Object.entries({projectId:120,visitPlanId:500,title:150,date:10,time:5,endTime:5,
      meetingMode:40,participants:500,location:300,agenda:1500})){
      meeting[key]=text(payload[key]);
      if(meeting[key].length>limit)throw failure('One of the meeting fields is too long.');
    }
    calendarTimeSlot(meeting);
    const saved=await saveProjectMeeting(meeting,context,{createOnly:true,resolveVisit:resolveEmployeeMeetingStage});
    return {id:saved.id,date:saved.date};
  }
  if(action==='punch'){
    if(!['in','out'].includes(payload.direction))throw failure('Choose check-in or check-out.');
    return saveStudioDay({action:payload.direction,lateReason:payload.lateReason},context);
  }
  if(action==='submitExpense'){
    if(payload.company&&text(payload.company)!=='Enlighten'){
      throw failure('Employee Operations accepts Enlighten expenses. Refresh the app and open a new expense form.');
    }
    const projectId=text(payload.projectId);
    const project=projectId&&(await projectsFor(user,database)).find(item=>item.id===projectId);
    if(projectId&&!project)throw failure('Choose a project you can access.',403);
    const today=istToday();
    const date=text(payload.date);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||
      new Date(date).toISOString().slice(0,10)!==date||date>today)throw failure('Enter a valid expense date up to today.');
    const narration=text(payload.narration);
    if(!narration||narration.length>500)throw failure('Enter the expense description in up to 500 characters.');
    return saveAccountsEntry({
      requestId:payload.requestId,image:payload.image,
      entry:{kind:'expense',company:'Enlighten',date,amount:payload.amount,mode:payload.mode,head:payload.head,
        party:payload.party,project:project?.name||'',narration,person:user.name||user.email,
        bill:payload.image?'attached':'pending'}
    },{...context,today,entrySource:'Employee Operations'});
  }
  throw failure('Unknown Employee Operations action.');
}
