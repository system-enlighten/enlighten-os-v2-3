import {randomUUID} from 'node:crypto';
import {db} from './supabase-db.js';
import {requireAccounts} from './permissions.js';

const kinds=new Set(['invoice','invoiceDispatch','receipt','payroll','reconciliation','gstFiling']);
const taskNames=['Bank Reconciliation','Monthly Payroll','Client Billing','GST Compliance'];
const accountsTask=`d.cells->>'projectId'='__internal_ops__' AND (d.cells->>'taskType'=ANY($2::text[]) OR d.cells->>'remarks'='Accounts task')`;
const ledger='enlighten_operational.accounts_task_activity';

export async function getAccountsTaskActivity(_payload,{user,database=db}) {
  requireAccounts(user);
  if (!user.userId) return {taskIds:[],entries:[]};
  return database.transaction(async tx=>{
    const userId=String(user.userId);
    const tasks=await tx.rows(`SELECT d.cells->>'designTaskId' AS id FROM enlighten_operational.design_tasks d
      WHERE d.cells->>'assigneeUserId'=$1 AND ${accountsTask} ORDER BY d.record_id`,[userId,taskNames]);
    const taskIds=tasks.map(task=>task.id);
    const rows=await tx.rows(`SELECT cells FROM ${ledger} WHERE cells->>'userId'=$1 AND cells->>'taskId'=ANY($2::text[])
      ORDER BY (cells->>'recordedAt')::timestamptz DESC,record_id DESC LIMIT 1000`,[userId,taskIds]);
    const entries=rows.map(({cells})=>({...JSON.parse(cells.activityJson),id:cells.id,taskId:cells.taskId,
      sessionStart:new Date(cells.sessionStart).toISOString(),recordedAt:new Date(cells.recordedAt).toISOString()}));
    return {taskIds,entries};
  },{readOnly:true});
}

export async function recordAccountsTaskActivity(tx,user,records,documents) {
  const entries=records.filter(record=>kinds.has(record?.kind));
  if (!entries.length||!user.userId) return;
  await tx.query('SAVEPOINT accounts_task_activity');
  try {
    await appendAccountsTaskActivity(tx,user,entries,documents);
  } catch {
    await tx.query('ROLLBACK TO SAVEPOINT accounts_task_activity');
    console.warn('Accounts task activity was not recorded.');
  }
  await tx.query('RELEASE SAVEPOINT accounts_task_activity');
}

async function appendAccountsTaskActivity(tx,user,entries,documents) {
  const userId=String(user.userId);
  const [timer]=await tx.rows(`SELECT w.cells->>'designTaskId' AS id,w.cells->>'startAt' AS start
    FROM enlighten_operational.wih w JOIN enlighten_operational.design_tasks d ON d.cells->>'designTaskId'=w.cells->>'designTaskId'
    WHERE w.cells->>'assigneeUserId'=$1 AND w.cells->>'status'='In Progress' AND w.cells->>'projectId'='__internal_ops__'
      AND nullif(w.cells->>'startAt','') IS NOT NULL AND ${accountsTask} ORDER BY w.record_id LIMIT 1`,[userId,taskNames]);
  if (!timer) return;
  const sessionStart=new Date(timer.start).toISOString(),recordedAt=new Date().toISOString();
  const invoices=new Map(documents.filter(record=>['invoice','legacyInvoice'].includes(record.kind)).map(record=>[String(record.id),record]));
  const rows=entries.map(record=>{
    const invoice=invoices.get(String(record.sentInvoiceId||record.invoiceId||record.proformaId||''))||record;
    const activity={kind:record.kind,recordId:String(record.id),date:String(record.date||''),bank:record.bank||'',reference:record.reference||'',
      amount:Number.isFinite(record.amount)?record.amount:null,documentType:invoice.documentType||'',documentNumber:invoice.number||'',
      project:invoice.projectName||'',client:invoice.client||'',employee:record.kind==='payroll'?record.employee||'':'',
      gross:record.kind==='payroll'&&Number.isFinite(record.gross)?record.gross:null,period:record.period||'',returnType:record.returnType||''};
    return {id:randomUUID(),userId,taskId:timer.id,sessionStart,recordedAt,activityJson:JSON.stringify(activity)};
  });
  await tx.query(`INSERT INTO ${ledger}(cells) SELECT value FROM jsonb_array_elements($1::jsonb)`,[JSON.stringify(rows)]);
}
