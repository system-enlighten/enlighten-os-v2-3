import {createHash} from 'node:crypto';
import {readTab} from './read-operational-workbook.mjs';
import {inspectOperationalWorkbook} from './reconcile-operational-workbook.mjs';

const keys={
  readme:[],lookups:[],home_agenda_sessions:['key'],studio_briefings:['id'],assistant_profiles:['userId'],
  studio_leave_requests:['id'],studio_attendance_corrections:['key','at'],line_of_work_comments:['id'],internal_work_areas:['id'],
  payroll_attendance_entries:['id'],accounts_task_activity:['id'],
  assigned_work_acceptance:['key'],assigned_work_comments:['id'],studio_attendance:['key'],active_time:['batchId','section','projectId'],
  app_feedback:['feedbackId'],feedback_attachments:['uploadId'],diary_entries:['entryId'],studio_journal:['projectId'],
  site_execution_items:['projectId','itemKey'],wih_plans:['designTaskId'],application_images:['id'],
  studio_threads:['threadId'],studio_thread_comments:['commentId'],project_books:['projectId'],project_closeout:['projectId'],
  workflow_delegations:['delegationId'],email_drawing_intakes:['intakeId'],email_intake_messages:['messageId'],
  project_onboarding:['checklistId'],technical_workbooks:['projectId'],technical_tables:['tableId'],
  technical_table_chunks:['tableId','version','chunkIndex'],technical_fittings:['fittingId'],
  duplicate_drawing_cleanup:['projectId','removedFileId'],drawing_portal_access:['projectId','contactId'],
  issued_drawings:['issueId'],mom_tasks:['momTaskId'],execution_visits:['visitPlanId'],project_meetings:['id'],
  site_punch_ins:['punchId'],project_roles:['projectId','userId'],drawing_task_master:['drawingTypeId','taskId'],
  designations:['masterId'],departments:['masterId'],projects:['projectId'],project_contacts:['contactId'],
  line_of_work:['lineWorkId'],floor_zones:['floorZoneId'],people:['userId'],contacts:['contactId'],
  drawing_register:['drawingId'],design_dashboard:['dashboardRowId'],design_tasks:['designTaskId'],wih:['wihId'],
  work_log:['workLogId'],execution:['executionId'],meetings:['meetingId'],mom:['momId'],site_visits:['siteVisitId'],
  files:['fileId'],activity_log:['activityId','timestamp','entityType','entityId'],accounts_journal:['Record ID'],technical_documentation:['projectId'],
  technical_documentation_chunks:['chunkKey'],mom_visit_points:['pointKey']
};
const digest=cells=>createHash('sha256').update(JSON.stringify(Object.fromEntries(Object.entries(cells).sort(([a],[b])=>a.localeCompare(b))))).digest('hex');
const historical=new Set(['active_time','activity_log']);
function identity(table,row,occurrences) {
  if (historical.has(table)) {
    const hash=digest(row.cells),index=(occurrences.get(hash)||0)+1;
    occurrences.set(hash,index);
    return JSON.stringify([hash,index]);
  }
  const columns=keys[table];
  if (!columns) throw Error('Missing identity rules for '+table+'.');
  if (!columns.length) return JSON.stringify([row.sourceRow]);
  const values=columns.map(column=>String(row.cells[column]??'').trim());
  if (values.some((value,index)=>!value&&!(table==='drawing_task_master'&&index===1||table==='active_time'&&index===2||table==='activity_log'&&index>=2))) return null;
  return JSON.stringify(values);
}

export function planWorkbookCells(book) {
  const grants=new Map();
  for (const {sourceRow,cells} of readTab(book,'ClientPortalAccess')) {
    const id=String(cells.contactId||'').trim();
    const project=String(cells.projectId||'').trim();
    const parse=value=>String(value??'').trim().toLowerCase();
    if (!id||!project||grants.has(id)||['enabled','technical','siteExecution'].some(key=>
      !['','true','false','1','0','yes','no'].includes(parse(cells[key])))) throw Error('Invalid ClientPortalAccess row '+sourceRow+'.');
    const enabled=['true','1','yes'].includes(parse(cells.enabled));
    grants.set(id,{project,settings:{enabled,technical:enabled&&['true','1','yes'].includes(parse(cells.technical)),
      siteExecution:enabled&&['true','1','yes'].includes(parse(cells.siteExecution)),updatedAt:String(cells.updatedAt||'')}});
  }
  const applied=new Set();
  const plan=inspectOperationalWorkbook(book).tabs.filter(tab=>tab.format==='cells').map(({table,title})=>{
    const entries=new Map(),issues=[],occurrences=new Map();
    for (const row of readTab(book,title)) {
      if (table==='project_contacts') {
        const id=String(row.cells.contactId||'').trim(),grant=grants.get(id);
        if (grant) {
          const email=String(row.cells.email||'').trim().toLowerCase();
          if (!email||grant.project!==String(row.cells.projectId||'').trim()||
            !/^(?:owner(?::.+)?|client)$/i.test(String(row.cells.role||'').trim())) {
            throw Error('ClientPortalAccess does not match its project contact.');
          }
          row.cells.clientPortalAccess={...grant.settings,email};
          applied.add(id);
        }
      }
      const key=identity(table,row,occurrences);
      if (!key) issues.push({table,sourceRow:row.sourceRow,reason:'missing identity'});
      else if (entries.has(key)) issues.push({table,sourceRow:row.sourceRow,reason:'duplicate identity'});
      else entries.set(key,{...row,hash:digest(row.cells)});
    }
    return {table,entries,issues};
  });
  if (applied.size!==grants.size) throw Error('ClientPortalAccess contains an unmatched directory contact.');
  return plan;
}

function* batches(rows,limit=1000) {
  let batch=[],size=0;
  for (const row of rows) {
    const bytes=Buffer.byteLength(JSON.stringify(row))+1;
    if (batch.length&&(batch.length===limit||size+bytes>2_000_000)) {
      yield batch;
      batch=[];
      size=0;
    }
    batch.push(row);
    size+=bytes;
  }
  if (batch.length) yield batch;
}

export async function synchronizeWorkbookCells(database,plan,{apply=false,emptyDestination=false,onTable}={}) {
  return database.transaction(async tx=>{
    const issues=plan.flatMap(item=>item.issues);
    const report={inserted:0,updated:0,unchanged:0,destinationOnly:0,issues};
    if (apply) {
      await tx.query("SELECT pg_advisory_xact_lock(hashtext('enlighten_workbook_sync'))");
      if (issues.length) throw Object.assign(Error('Source identity conflicts prevent synchronization.'),{report});
      for (const table of [...plan.map(item=>item.table)].sort()) {
        if (!Object.hasOwn(keys,table)) throw Error('Unknown reconciliation table.');
        await tx.query('LOCK TABLE enlighten_operational.'+table+' IN SHARE ROW EXCLUSIVE MODE');
      }
    }
    for (const {table,entries} of plan) {
      if (!Object.hasOwn(keys,table)) throw Error('Unknown reconciliation table.');
      const target='enlighten_operational.'+table;
      const existing=new Map(),duplicates=new Set(),occurrences=new Map(),destinationOnly=[];
      const rowDigest=onTable?', md5(to_jsonb(dst)::text) AS row_digest':'';
      const rows=emptyDestination?[]:await tx.rows('SELECT record_id,source_row_number,cells'+rowDigest+' FROM '+
        target+(onTable?' AS dst':'')+' ORDER BY source_row_number NULLS LAST,record_id');
      for (const row of rows) {
        const key=identity(table,{sourceRow:row.source_row_number,cells:row.cells},occurrences);
        if (!entries.has(key)) destinationOnly.push(row.row_digest);
        if (!key) continue;
        if (existing.has(key)) duplicates.add(key);
        else existing.set(key,row);
      }
      const prior=new Map((emptyDestination?[]:await tx.rows('SELECT source_key,source_hash,record_id FROM enlighten_operational.workbook_sync_state WHERE table_name=$1',[table]))
        .map(row=>[row.source_key,row]));
      report.destinationOnly+=destinationOnly.length;
      const newRows=[],updates=[],stateRows=[];
      for (const [key,source] of entries) {
        const current=existing.get(key),baseline=prior.get(key),currentHash=current&&digest(current.cells);
        let row=source;
        if (table==='project_contacts'&&current?.cells.clientPortalAccess&&!Object.hasOwn(source.cells,'clientPortalAccess')) {
          const cells={...source.cells,clientPortalAccess:current.cells.clientPortalAccess};
          row={...source,cells,hash:digest(cells)};
        }
        const conflict=duplicates.has(key)||baseline&&String(current?.record_id)!==String(baseline.record_id)||
          current&&currentHash!==row.hash&&baseline?.source_hash!==currentHash;
        if (conflict) {
          issues.push({table,sourceRow:row.sourceRow,reason:'destination conflict'});
          continue;
        }
        if (currentHash===row.hash) report.unchanged++;
        else if (current) report.updated++;
        else report.inserted++;
        if (!apply) continue;
        const recordId=current?.record_id;
        if (!current) {
          newRows.push({key,sourceRow:row.sourceRow,cells:row.cells,hash:row.hash});
          continue;
        } else if (currentHash!==row.hash) {
          updates.push({recordId,cells:row.cells});
        }
        if (baseline?.source_hash!==row.hash) {
          stateRows.push({key,hash:row.hash,recordId});
        }
      }
      for (const chunk of batches(updates)) {
        const updated=await tx.query(`UPDATE ${target} t SET cells=src.cells,updated_at=clock_timestamp()
          FROM jsonb_to_recordset($1::jsonb) AS src("recordId" bigint,cells jsonb) WHERE t.record_id=src."recordId"`,
        [JSON.stringify(chunk)]);
        if ((updated.rowCount??updated.affectedRows)!==chunk.length) throw Error('Workbook batch update count changed.');
      }
      for (const chunk of batches(newRows)) {
        const inserted=await tx.query(`WITH src AS (
          SELECT * FROM jsonb_to_recordset($2::jsonb) AS s("sourceRow" integer,cells jsonb,key text,hash text)
        ), saved AS (
          INSERT INTO ${target} (source_row_number,cells) SELECT "sourceRow",cells FROM src RETURNING source_row_number,record_id
        )
        INSERT INTO enlighten_operational.workbook_sync_state (table_name,source_key,source_hash,record_id)
        SELECT $1,src.key,src.hash,saved.record_id FROM src JOIN saved ON saved.source_row_number=src."sourceRow"`,
        [table,JSON.stringify(chunk)]);
        if ((inserted.rowCount??inserted.affectedRows)!==chunk.length) throw Error('Workbook batch insert count changed.');
      }
      for (const chunk of batches(stateRows)) {
        await tx.query("INSERT INTO enlighten_operational.workbook_sync_state (table_name,source_key,source_hash,record_id) "+
          "SELECT $1,value->>'key',value->>'hash',(value->>'recordId')::bigint FROM jsonb_array_elements($2::jsonb) "+
          "ON CONFLICT (table_name,source_key) DO UPDATE SET source_hash=excluded.source_hash",[table,JSON.stringify(chunk)]);
      }
      onTable?.({table,rows:entries.size,inserted:newRows.length,updated:updates.length,
        destinationOnly:destinationOnly.length,
        destinationDigest:createHash('sha256').update(JSON.stringify(destinationOnly.sort())).digest('hex')});
    }
    if (apply&&issues.length) throw Object.assign(Error('Destination conflicts rolled back the synchronization.'),{report});
    return report;
  },{readOnly:!apply});
}
