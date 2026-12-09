import {db} from './supabase-db.js';
import {requireAccounts,requireAdmin} from './permissions.js';
import {failure,text} from './project-write-storage.js';
import {assignedDepartment} from './studio-settings.js';
import {accountsTimersReady,stopAccountsTimers} from './accounts-task-timers.js';
import {readAccountsJournal} from './accounts-journal.js';
import {sendMomMail} from './mom-mail.js';
import {accountDay,accountOccurrences,initialAccountsSchedule,validTaskDate} from './accounts-task-calendar.js';
import {accountCompletionPeriod,bankCompletionPeriods,bankTimeliness,reportingMonths} from '../src/accounts-timeliness.mjs';
import {accountsReportText,reconciliationSummary,weeklyAccountsReport} from '../src/accounts-task-summary.mjs';

const scheduleTable='enlighten_operational.accounts_schedule';
const tasksTable='enlighten_operational.accounts_recurring_tasks';
const activeTaskKind="kind NOT IN ('r1','gst-3b','3b')";
const emailPattern=/^[^\s,<>@]+@[^\s,<>@]+\.[^\s,<>@]+$/;
const columns=`id,kind,title,period_start::text AS "from",period_end::text AS "to",reminder_date::text AS remind,
 due_date::text AS due,owner_id AS "ownerId",status,started_at AS "startedAt",completed_at AS "completedAt",notes,
 supplier_bills AS "supplierBills",report,reminder_delivery AS "reminderDelivery",report_delivery AS "reportDelivery",
 emailed_at AS "emailedAt",shared_at AS "sharedAt",timer_started_at AS "timerStartedAt",worked_seconds AS "workedSeconds"`;
const stamp=now=>new Date(now).toISOString();
const isManager=user=>String(user.appAccess).toLowerCase()==='admin';

async function directory(tx) {
  const divisions=await tx.rows("SELECT cells FROM enlighten_operational.departments WHERE cells->>'masterId' LIKE 'WS-%'");
  const map=new Map(divisions.map(({cells})=>[text(cells.name).toLowerCase(),cells.masterId.slice(3)]));
  const rows=await tx.rows(`SELECT cells FROM enlighten_operational.people WHERE nullif(cells->>'userId','') IS NOT NULL
    AND lower(btrim(coalesce(cells->>'active',''))) NOT IN ('false','no','0','n','')`);
  const clean=rows.map(({cells})=>({id:text(cells.userId),name:text(cells.name),email:text(cells.email).toLowerCase(),
    access:text(cells.appAccess||'User').toLowerCase(),department:assignedDepartment(cells.department,map)}));
  const emails=new Map();
  for(const person of clean)emails.set(person.email,(emails.get(person.email)||0)+1);
  const people=clean.filter(person=>emailPattern.test(person.email)&&emails.get(person.email)===1);
  return {owners:people.filter(row=>row.department==='accounts'&&['admin','user'].includes(row.access)),
    managers:people.filter(row=>row.access==='admin')};
}

async function getSchedule(tx,today) {
  const [row]=await tx.rows(`SELECT settings FROM ${scheduleTable} WHERE id='accounts'`);
  return row?.settings||initialAccountsSchedule(today);
}

async function prepareTasks(tx,today) {
  await tx.query(`INSERT INTO ${scheduleTable}(id,settings) VALUES ('accounts',$1::jsonb) ON CONFLICT DO NOTHING`,
    [JSON.stringify(initialAccountsSchedule(today))]);
  const settings=await getSchedule(tx,today);
  const scheduledKinds=['machine-attendance','cmp-08','gstr-4'];
  const [constraint]=await tx.rows(`SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint
    WHERE conrelid=$1::regclass AND conname='accounts_recurring_tasks_kind_check'`,[tasksTable]);
  const occurrences=accountOccurrences(settings,today).filter(task=>
    !scheduledKinds.includes(task.kind)||constraint?.definition.includes("'"+task.kind+"'"));
  await tx.query(`INSERT INTO ${tasksTable}(id,kind,title,period_start,period_end,reminder_date,due_date)
    SELECT item->>'id',item->>'kind',item->>'title',(item->>'from')::date,(item->>'to')::date,
      (item->>'remind')::date,(item->>'due')::date FROM jsonb_array_elements($1::jsonb) AS item
    ON CONFLICT (id) DO UPDATE SET title=EXCLUDED.title,reminder_date=EXCLUDED.reminder_date,due_date=EXCLUDED.due_date
    WHERE accounts_recurring_tasks.status='Ready' AND accounts_recurring_tasks.reminder_delivery='pending'
      AND (accounts_recurring_tasks.title,accounts_recurring_tasks.reminder_date,accounts_recurring_tasks.due_date)
        IS DISTINCT FROM (EXCLUDED.title,EXCLUDED.reminder_date,EXCLUDED.due_date)`,[JSON.stringify(occurrences)]);
  return settings;
}

function chooseOwner(settings,owners) {
  return owners.find(person=>person.id===settings.ownerId)||(!settings.ownerId&&owners.length===1?owners[0]:null);
}

function validateSchedule(p,previous,people,today){
  const ownerId=text(p.ownerId);
  if(ownerId&&!people.owners.some(person=>person.id===ownerId))throw failure('Choose an active Accounts team member.');
  if(!Array.isArray(p.managers)||p.managers.length>12||p.managers.some(id=>!people.managers.some(person=>person.id===id))) {
    throw failure('Choose active management recipients.');
  }
  if(!Array.isArray(p.gst)||p.gst.length>20)throw failure('Enter a valid GST schedule.');
  const keys=new Set();
  const gst=p.gst.map(rule=>{
    const gstin=text(rule?.gstin).toUpperCase(),kind=rule?.kind,frequency=rule?.frequency;
    const remindDay=Number(rule?.remindDay),dueDay=Number(rule?.dueDay),key=gstin+':'+kind;
    if(!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/.test(gstin)||
      kind!=='2b'||!['monthly','quarterly'].includes(frequency)||
      !Number.isInteger(remindDay)||!Number.isInteger(dueDay)||remindDay<1||dueDay>31||remindDay>dueDay||keys.has(key)){
      throw failure('Enter one valid schedule for each GST registration and return, with the reminder on or before the due day.');
    }
    keys.add(key);
    return {gstin,kind,frequency,remindDay,dueDay,
      activeFrom:previous.gst.find(row=>row.gstin===gstin&&row.kind===kind)?.activeFrom||today};
  });
  return {...previous,ownerId,managers:[...new Set(p.managers)],gst};
}

export async function getAccountsTasks(_p,{user,database=db,now=Date.now()}){
  requireAccounts(user);
  const today=accountDay(now),manage=isManager(user);
  return database.transaction(async tx=>{
    const {records,warnings}=await readAccountsJournal(tx,['statement','reconciliation']);
    const months=reportingMonths(today);
    const overview={today,months,reconciliation:reconciliationSummary(records),bankTiming:bankTimeliness(records,today,months),bankCompletion:bankCompletionPeriods(records,today,months),warnings};
    const [{ready}]=await tx.rows(`SELECT to_regclass($1) IS NOT NULL AND to_regclass($2) IS NOT NULL AS ready`,[scheduleTable,tasksTable]);
    if(!ready||!await accountsTimersReady(tx))return {...overview,setupRequired:true,owner:null,tasks:[]};
    const settings=String(user.appAccess).toLowerCase()==='viewer'?await getSchedule(tx,today):await prepareTasks(tx,today);
    const people=await directory(tx);
    const rows=await tx.rows(`SELECT ${columns} FROM ${tasksTable} WHERE ${activeTaskKind} ORDER BY (status='Completed'),due_date DESC,id LIMIT 200`);
    const recurringTiming=await tx.rows(`SELECT id,title,kind,period_start::text AS "from",period_end::text AS "to",
      due_date::text AS due,status,completed_at AS "completedAt" FROM ${tasksTable}
      WHERE ${activeTaskKind} AND period_end >= $1::date AND period_end <= $2::date ORDER BY period_end,id`,[months[0]+'-01',today]);
    const owner=chooseOwner(settings,people.owners),names=new Map([...people.owners,...people.managers].map(person=>[person.id,person.name]));
    return {...overview,recurringTiming,owner:owner&&{id:owner.id,name:owner.name},
      tasks:rows.map(row=>({...row,ownerId:row.ownerId||owner?.id,ownerName:names.get(row.ownerId||owner?.id),report:undefined,supplierBills:undefined})),
      ...(manage?{settings,people:Object.fromEntries(Object.entries(people).map(([key,entries])=>[key,entries.map(({id,name})=>({id,name}))]))}:{})};
  });
}

export async function getAccountsWorkTimers(_p,{user,database=db}){
  requireAccounts(user);
  return database.transaction(async tx=>{
    if(!await accountsTimersReady(tx))return [];
    return tx.rows(`SELECT ${columns} FROM ${tasksTable}
      WHERE owner_id=$1 AND ${activeTaskKind} AND status IN ('In Progress','Paused')
      ORDER BY (status='Paused'),timer_started_at DESC NULLS LAST,started_at DESC LIMIT 50`,[String(user.userId)]);
  },{readOnly:true});
}

function approvedBills(rows) {
  if(!Array.isArray(rows)||rows.length>100)throw failure('Enter up to 100 pending supplier bills.');
  return rows.map(row=>{
    const reference=text(row?.reference),due=text(row?.due),value=String(row?.amount||'').trim();
    if(!reference||reference.length>200||!/^[0-9]{1,10}(?:\.[0-9]{1,2})?$/.test(value)||Number(value)<=0||due&&!validTaskDate(due)){
      throw failure('Enter a supplier or bill reference, a positive outstanding amount, and a valid due date if known.');
    }
    return {reference,due,balance:Math.round(Number(value)*100)};
  });
}

async function getTask(tx,id,lock=false) {
  const [task]=await tx.rows(`SELECT ${columns} FROM ${tasksTable} WHERE id=$1 AND ${activeTaskKind}${lock?' FOR UPDATE':''}`,[id]);
  if(!task)throw failure('Accounts task not found.',404);
  return task;
}

async function reportFor(tx,task) {
  if(task.report)return task.report;
  const {records,warnings}=await readAccountsJournal(tx);
  return {...weeklyAccountsReport(records,task.from,task.to),warnings,notes:task.notes,supplierBills:task.supplierBills};
}

export async function updateAccountsTask(p,{user,database=db,now=Date.now(),sendMail=sendMomMail}){
  requireAccounts(user,{write:p.action!=='report'});
  const today=accountDay(now),at=stamp(now),id=text(p.id);
  if(p.action==='importHistory'){
    if(!['payroll','petty'].includes(p.kind)||!Array.isArray(p.rows)||!p.rows.length||p.rows.length>120){
      throw failure('Choose payroll or petty cash history with 1 to 120 rows.');
    }
    const ids=new Set();
    const rows=p.rows.map((row,index)=>{
      const period=accountCompletionPeriod(p.kind,text(row?.period)),completed=text(row?.completed),reference=text(row?.reference);
      if(!period||period.to>=today||!validTaskDate(completed)||completed<period.from||completed>today||!reference||reference.length>240){
        throw failure(`Check the past period, actual completion date and source reference on row ${index+2}.`);
      }
      if(ids.has(period.id))throw failure(`Include each period once. Check row ${index+2}.`);
      ids.add(period.id);
      return {...period,completed,notes:'Historical completion · '+reference};
    });
    return database.transaction(async tx=>{
      const ownerId=chooseOwner(await getSchedule(tx,today),(await directory(tx)).owners)?.id;
      if(ownerId&&ownerId!==String(user.userId)&&!isManager(user))throw failure('The Accounts owner or an admin can import task history.',403);
      const saved=await tx.rows(`INSERT INTO ${tasksTable}
        (id,kind,title,period_start,period_end,reminder_date,due_date,owner_id,status,completed_at,completed_by,notes)
        SELECT item->>'id',item->>'kind',item->>'title',(item->>'from')::date,(item->>'to')::date,
          (item->>'due')::date,(item->>'due')::date,$2,'Completed',
          ((item->>'completed')::date::timestamp AT TIME ZONE 'Asia/Kolkata'),$3,item->>'notes'
        FROM jsonb_array_elements($1::jsonb) item ORDER BY item->>'id'
        ON CONFLICT (id) DO UPDATE SET status='Completed',completed_at=EXCLUDED.completed_at,
          completed_by=EXCLUDED.completed_by,notes=EXCLUDED.notes
        WHERE accounts_recurring_tasks.status='Ready'
          AND (accounts_recurring_tasks.owner_id IS NULL OR accounts_recurring_tasks.owner_id=$3 OR $4)
        RETURNING id`,[JSON.stringify(rows),ownerId||String(user.userId),String(user.userId),isManager(user)]);
      return {imported:saved.length,skipped:rows.length-saved.length};
    });
  }
  if(p.action==='schedule'){
    requireAdmin(user);
    return database.transaction(async tx=>{
      await prepareTasks(tx,today);
      const [prior]=await tx.rows(`SELECT settings FROM ${scheduleTable} WHERE id='accounts' FOR UPDATE`);
      const settings=validateSchedule(p,prior.settings,await directory(tx),today);
      await tx.query(`UPDATE ${scheduleTable} SET settings=$1::jsonb WHERE id='accounts'`,[JSON.stringify(settings)]);
      await tx.query(`DELETE FROM ${tasksTable} WHERE kind='2b' AND status='Ready' AND reminder_delivery='pending'
        AND NOT (id=ANY($1::text[]))`,[accountOccurrences(settings,today).map(task=>task.id)]);
      await prepareTasks(tx,today);
      return settings;
    });
  }
  if(p.action==='report')return database.transaction(async tx=>{
    const task=await getTask(tx,id);
    if(task.kind!=='report')throw failure('Choose a weekly report.');
    return reportFor(tx,task);
  },{readOnly:true});
  if(p.action==='share'){
    const message=await database.transaction(async tx=>{
      const task=await getTask(tx,id,true);
      if(task.kind!=='report'||!task.report||task.status!=='Completed')throw failure('Complete the report before sharing it.');
      if(task.ownerId!==String(user.userId)&&!isManager(user))throw failure('The report owner or an Accounts admin can share it.',403);
      if(['sent','sending','uncertain'].includes(task.reportDelivery))throw failure('This report was shared or its email status needs review.',409);
      const settings=await getSchedule(tx,today);
      const {managers}=await directory(tx);
      const to=managers.filter(person=>settings.managers.includes(person.id)).map(person=>person.email);
      if(!to.length)throw failure('Set management recipients in Reminder settings first.');
      await tx.query(`UPDATE ${tasksTable} SET report_delivery='sending' WHERE id=$1`,[id]);
      return {to,cc:[],bcc:[],subject:`Enlighten OS · Weekly accounts report · ${task.from} to ${task.to}`,body:accountsReportText(task.report)};
    });
    const delivered=await deliver(sendMail,message);
    await database.transaction(tx=>tx.query(`UPDATE ${tasksTable} SET report_delivery=$2,shared_at=$3 WHERE id=$1`,
      [id,delivered,delivered==='sent'?at:null]));
    if(delivered!=='sent')throw failure(delivered==='uncertain'?'Email delivery could not be confirmed. Check the sent mailbox before sharing again.':'Email could not be sent. The completed report is still available to copy.',503);
    return {sharedAt:at};
  }
  if(!['start','pause','resume','complete','saveDraft'].includes(p.action))throw failure('Choose an Accounts task action.');
  return database.transaction(async tx=>{
    const task=await getTask(tx,id,true),settings=await getSchedule(tx,today);
    const ownerId=task.ownerId||chooseOwner(settings,(await directory(tx)).owners)?.id;
    if(ownerId&&ownerId!==String(user.userId)&&!isManager(user))throw failure('This task is assigned to another team member.',403);
    if (p.action==='start'||p.action==='resume'){
      if(task.status==='Completed')throw failure('This period is already completed.',409);
      const expected=p.action==='start'?'Ready':'Paused';
      if(task.status===expected)await tx.query(`UPDATE ${tasksTable}
        SET status='In Progress',owner_id=coalesce(owner_id,$2),started_by=coalesce(started_by,$3),
            started_at=coalesce(started_at,$4),timer_started_at=$4 WHERE id=$1`,
        [id,ownerId||String(user.userId),String(user.userId),at]);
      return getTask(tx,id);
    }
    if(p.action==='pause'){
      if(task.status==='In Progress')await stopAccountsTimers(tx,{ownerId:task.ownerId,taskId:id,at});
      return getTask(tx,id);
    }
    if(task.status==='Completed'&&p.action==='complete')return task;
    if(!['In Progress','Paused'].includes(task.status))throw failure('Start this task before saving or completing it.',409);
    const notes=text(p.notes??task.notes);
    if(notes.length>4000)throw failure('Keep the notes within 4,000 characters.');
    const bills=p.supplierBills!==undefined&&task.kind==='report'?approvedBills(p.supplierBills):task.supplierBills;
    if(p.action==='saveDraft'){
      if(task.kind!=='report')throw failure('Choose a weekly report.');
      await tx.query(`UPDATE ${tasksTable} SET notes=$2,supplier_bills=$3::jsonb WHERE id=$1`,[id,notes,JSON.stringify(bills)]);
      return getTask(tx,id);
    }
    const report=task.kind==='report'?{...await reportFor(tx,task),notes,supplierBills:bills}:null;
    if(task.status==='In Progress')await stopAccountsTimers(tx,{ownerId:task.ownerId,taskId:id,at});
    await tx.query(`UPDATE ${tasksTable} SET status='Completed',notes=$2,supplier_bills=$3::jsonb,report=$4::jsonb,
      completed_at=$5,completed_by=$6 WHERE id=$1`,[id,notes,JSON.stringify(bills),report?JSON.stringify(report):null,at,String(user.userId)]);
    return getTask(tx,id);
  });
}

async function deliver(sendMail,message){
  try {await sendMail(message);return 'sent';}
  catch(error){return error.statusCode?'failed':'uncertain';}
}

export async function runAccountsReminderJob({database=db,now=Date.now(),sendMail=sendMomMail}={}){
  const today=accountDay(now),at=stamp(now);
  if(at<today+'T04:00:00.000Z')return {sent:0,failed:0};
  const settings=await database.transaction(tx=>prepareTasks(tx,today));
  const owner=chooseOwner(settings,(await database.transaction(directory,{readOnly:true})).owners);
  if(!owner)return {sent:0,failed:0};
  const candidates=await database.transaction(tx=>tx.rows(`SELECT id FROM ${tasksTable}
    WHERE reminder_date <= $1::date AND ${activeTaskKind} AND kind NOT IN ('machine-attendance','cmp-08','gstr-4') AND status<>'Completed' AND coalesce(owner_id,$2)=$2
      AND reminder_delivery IN ('pending','failed') AND reminder_attempt_date IS DISTINCT FROM $1::date
    ORDER BY reminder_date,id LIMIT 30`,[today,owner.id]),{readOnly:true});
  const counts=await Promise.all(candidates.map(async ({id})=>{
    const [task]=await database.transaction(tx=>tx.rows(`UPDATE ${tasksTable}
      SET reminder_delivery='sending',reminder_attempt_date=$2 WHERE id=$1 AND status<>'Completed'
        AND reminder_delivery IN ('pending','failed') AND reminder_attempt_date IS DISTINCT FROM $2::date
      RETURNING ${columns}`,[id,today]));
    if(!task)return '';
    const delivered=await deliver(sendMail,{to:[owner.email],cc:[],bcc:[],subject:`Enlighten OS · ${task.title}`,
      body:`${task.title}\nPeriod: ${task.from} to ${task.to}\nDue: ${task.due}\nOpen Accounts → Tasks in Enlighten OS to start this task.`});
    await database.transaction(tx=>tx.query(`UPDATE ${tasksTable} SET reminder_delivery=$2,emailed_at=$3 WHERE id=$1`,
      [id,delivered,delivered==='sent'?at:null]));
    return delivered;
  }));
  return {sent:counts.filter(value=>value==='sent').length,failed:counts.filter(value=>['failed','uncertain'].includes(value)).length};
}
