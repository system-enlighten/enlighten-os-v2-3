import {createHash,X509Certificate} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {closeSync,existsSync,mkdtempSync,openSync,readFileSync,rmSync,rmdirSync,statSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createDatabase} from '../server/supabase-db.js';
import {parsePreviewDatabaseUrl,productionTargetFailures} from '../server/preview-isolation.js';
import {readOperationalWorkbook} from './read-operational-workbook.mjs';
import {prepareOperationalWorkbook,synchronizeOperationalWorkbook} from './sync-operational-workbook.mjs';

const schema='enlighten_operational';
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const env=process.env;
const [command,file,approval,...extra]=process.argv.slice(2);
const preview=command==='preview-plan'||command==='preview-apply';
let stage='arguments',relation;
const fail=message=>{throw new Error(message);};

class PreviewError extends Error {
  constructor(code,message) {
    super(message);
    this.code=code;
  }
}
const previewFail=(code,message)=>{throw new PreviewError(code,message);};

function previewDiagnostic(error) {
  if (error instanceof PreviewError) return {code:error.code,message:error.message};
  if (error?.code==='PREVIEW_COMMIT_UNKNOWN') return {code:error.code,
    message:'The connection failed during COMMIT. Run preview-plan to verify the result before attempting another write.'};
  const cause=error?.cause?.code?error.cause:error;
  const known={
    ENOENT:'File or directory was not found.', EACCES:'File access was denied.', EPERM:'File access was denied.',
    EISDIR:'Expected a workbook file but received a directory.',
    ENOTFOUND:'PostgreSQL hostname could not be resolved.', EAI_AGAIN:'PostgreSQL DNS lookup failed temporarily.',
    ECONNREFUSED:'PostgreSQL rejected the network connection.', ENETUNREACH:'PostgreSQL network is unreachable.',
    ETIMEDOUT:'The PostgreSQL connection timed out.', ECONNRESET:'The PostgreSQL connection reset.',
    PG_CONNECTION_LOST:'PostgreSQL disconnected during the read-only plan.',
    CERT_HAS_EXPIRED:'The TLS certificate expired.', CERT_NOT_YET_VALID:'The TLS certificate is not yet valid.',
    ERR_TLS_CERT_ALTNAME_INVALID:'The PostgreSQL hostname does not match the TLS certificate.',
    UNABLE_TO_VERIFY_LEAF_SIGNATURE:'The server certificate could not be verified with the supplied CA.',
    UNABLE_TO_GET_ISSUER_CERT_LOCALLY:'The supplied CA does not establish the server certificate chain.',
    SELF_SIGNED_CERT_IN_CHAIN:'The server certificate chain is not trusted by the supplied CA.',
    DEPTH_ZERO_SELF_SIGNED_CERT:'The server sent an untrusted self-signed certificate.',
    '28P01':'PostgreSQL rejected the login credentials.', '28000':'PostgreSQL or the pooler denied this login.',
    '3D000':'The target database does not exist.', '3F000':'The operational schema is missing.',
    '42501':'PostgreSQL denied schema or table access. Check the maintenance role and RLS.',
    '42P01':'A required relation is missing. Check applied schema migrations.',
    '42703':'A required column is missing. Check applied schema migrations.',
    '42883':'A required PostgreSQL function or operator is missing.',
    '57014':'PostgreSQL canceled the read, possibly because of a statement timeout.',
    '55P03':'PostgreSQL could not acquire a read lock within the allowed time.',
    '53300':'PostgreSQL or the pooler has no available connections.',
    '25001':'The session rejected the requested transaction isolation level.',
    '25006':'PostgreSQL blocked an operation in the read-only transaction.'
  };
  if (Object.hasOwn(known,cause?.code)) return {code:cause.code,message:known[cause.code]};
  if (/tenant or user not found/i.test(cause?.message||'')) return {code:'POOLER_USER_UNKNOWN',message:'The pooler could not resolve the project or login.'};
  if (/timeout exceeded when trying to connect|connection timeout/i.test(cause?.message||'')) return {code:'PG_CONNECT_TIMEOUT',message:'The database adapter could not open a connection before its timeout.'};
  if (/connection terminated|socket hang up/i.test(cause?.message||'')) return {code:'PG_CONNECTION_LOST',message:'The PostgreSQL connection terminated.'};
  if (cause instanceof SyntaxError&&/workbook|baseline/.test(stage)) return {code:'WORKBOOK_SYNTAX',message:'The workbook or a structured cell contains invalid syntax.'};
  const sourceRules=[
    ['Expected an Enlighten OS operational workbook export.', 'The workbook lacks Projects, People or Accounts Journal.'],
    ['Missing required workbook tab ', 'A tab required by workbook validation is absent.'],
    ['Duplicate column headers in ', 'A workbook tab contains duplicate column headers.'],
    ['Unmapped operational workbook tab ', 'The workbook contains a tab without an import mapping.'],
    ['Duplicate destination for ', 'Multiple workbook tabs map to the same table.'],
    ['Missing project relationship in ', 'A source row has an unrecognized project relationship.'],
    ['Invalid or duplicate supplemental source key.', 'A supplemental row has an invalid or duplicate key.'],
    ['Inconsistent Accounts Journal record.', 'An Accounts Journal record has an inconsistent ID, type or postings list.'],
    ['Invalid Accounts Journal posting.', 'An Accounts Journal posting contains invalid values.'],
    ['Unbalanced Accounts Journal record.', 'An Accounts Journal record does not balance.'],
    ['Invalid vendor schedule invitation in export.', 'A vendor invitation failed source validation.'],
    ['Invalid vendor product or invitation relationship in export.', 'A vendor product has an invalid invitation or item relationship.'],
    ['Invalid receipt draft source record.', 'An Accounts receipt draft failed source validation.'],
    ['Invalid marketing record in export.', 'A marketing record failed source validation.'],
    ['Invalid attendance date.', 'A payroll punch has an invalid date.'],
    ['Invalid attendance time.', 'A payroll punch has an invalid time.'],
    ['Map punches to active team members before importing.', 'A payroll punch does not map to an employee in the workbook.'],
    ['Invalid workbook timestamp.', 'A source row contains an invalid timestamp.']
  ];
  if (/workbook|baseline/.test(stage)) {
    const rule=sourceRules.find(([prefix])=>cause?.message?.startsWith(prefix));
    if (rule) return {code:'WORKBOOK_VALIDATION',message:rule[1]};
  }
  if (stage==='reconciliation'&&/^Project must be synchronized before its assessment\.$|^MOM task must be synchronized before its discussion flag\.$/.test(cause?.message||'')) {
    return {code:'DESTINATION_RELATIONSHIP',message:'A supplemental record found an ambiguous project or MOM task in the destination.'};
  }
  const sqlState=/^[0-9][0-9A-Z]{4}$/.test(cause?.code||'')?cause.code:undefined;
  return {code:sqlState||'UNCLASSIFIED',message:'The operation stopped at the reported stage. Raw provider details were omitted.'};
}

function validateTarget() {
  if (env.VERCEL_ENV||productionTargetFailures(env).length) fail('Use a private terminal with the dedicated production target settings.');
  if (env.SUPABASE_PRODUCTION_DATA_TARGET!==env.SUPABASE_PRODUCTION_PROJECT_REF) fail('Confirm the approved project ref in SUPABASE_PRODUCTION_DATA_TARGET.');
  const cert=env.SUPABASE_PRODUCTION_CA_FILE;
  if (!cert||!statSync(cert,{throwIfNoEntry:false})?.isFile()) fail('Provide the trusted production CA file.');
  return {projectRef:env.SUPABASE_PRODUCTION_PROJECT_REF,cert:resolve(cert),url:parsePreviewDatabaseUrl(env.SUPABASE_PRODUCTION_DATABASE_URL)};
}

function validatePreviewTarget() {
  const projectRef='mypofxuvupmrgjqeczmd';
  stage='preview-target';
  if (env.VERCEL_ENV) previewFail('HOSTED_CONTEXT','Run preview-plan in a private local terminal outside the Vercel runtime.');
  const raw=env.SUPABASE_PREVIEW_DATABASE_URL?.trim();
  if (!raw) previewFail('PREVIEW_URL_MISSING','Load SUPABASE_PREVIEW_DATABASE_URL in this PowerShell session.');
  if (/\s/.test(raw)||/^["']|["']$/.test(raw)) previewFail('PREVIEW_URL_FORMAT','Remove literal surrounding quotes and percent-encode whitespace or reserved characters in the password.');
  let url,username,password;
  try {
    url=parsePreviewDatabaseUrl(raw);
    username=decodeURIComponent(url.username);
    password=decodeURIComponent(url.password);
  } catch {previewFail('PREVIEW_URL_PARSE','The URL or its percent encoding is invalid.');}
  if (!['postgres:','postgresql:'].includes(url.protocol)) previewFail('PREVIEW_URL_PROTOCOL','Use a postgresql: or postgres: URI.');
  if (!password) previewFail('PREVIEW_URL_PASSWORD','The Preview URI has no password.');
  if (url.search||url.hash) previewFail('PREVIEW_URL_SUFFIX','Remove query parameters and fragments. Encode reserved password characters inside the URI. TLS is configured separately.');
  if (url.pathname!=='/postgres') previewFail('PREVIEW_URL_DATABASE','The Preview URI must name the /postgres database.');
  if (!['','5432'].includes(url.port)) previewFail('PREVIEW_URL_PORT','Use the direct or session-pooler endpoint on port 5432, not the transaction pooler.');
  const direct=url.hostname==='db.'+projectRef+'.supabase.co';
  const pooler=/^[a-z0-9-]+\.pooler\.supabase\.com$/.test(url.hostname);
  if (!direct&&!pooler) previewFail('PREVIEW_URL_HOST','The host does not identify the isolated Preview project or a Supabase session pooler.');
  if (username!==(direct?'postgres':'postgres.'+projectRef)) previewFail('PREVIEW_URL_USER','The username does not match the isolated Preview target and endpoint type.');
  stage='preview-ca';
  const ca=env.SUPABASE_DB_CA?.replace(/\\r\\n|\\n/g,'\n').trim();
  if (!ca) previewFail('PREVIEW_CA_MISSING','Load the trusted PEM certificate content in SUPABASE_DB_CA.');
  const certificates=ca.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g);
  if (!certificates||ca.replace(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g,'').trim()) {
    previewFail('PREVIEW_CA_FORMAT','SUPABASE_DB_CA must contain PEM certificate blocks, not a filename, quoted value or base64-only string.');
  }
  try {for (const certificate of certificates) new X509Certificate(certificate);}
  catch {previewFail('PREVIEW_CA_INVALID','A PEM certificate block could not be parsed.');}
  return {projectRef,url,ca};
}

function tool(name,args,target) {
  const {url,cert}=target;
  const safeEnv=Object.fromEntries(Object.entries(env).filter(([key])=>
    /^(path|systemroot|windir|tmp|temp|lang|lc_[a-z_]+)$/i.test(key)));
  Object.assign(safeEnv,{PGHOST:url.hostname,PGPORT:url.port||'5432',PGDATABASE:'postgres',
    PGUSER:decodeURIComponent(url.username),PGPASSWORD:decodeURIComponent(url.password),
    PGSSLMODE:'verify-full',PGSSLROOTCERT:cert,PGCONNECT_TIMEOUT:'10'});
  const result=spawnSync(name,args,{env:safeEnv,stdio:['ignore','ignore','ignore'],shell:false});
  if (result.error||result.status!==0) fail(name+' failed. Verify the PostgreSQL tools and target in a private terminal.');
}

function reviewedBackup(path,sourceRef=env.SUPABASE_PRODUCTION_PROJECT_REF) {
  const metadata=JSON.parse(readFileSync(path+'.manifest.json','utf8'));
  const bytes=readFileSync(path);
  const checksum=sha256(bytes);
  if (metadata.projectRef!==sourceRef||metadata.schema!==schema||
      metadata.sha256!==checksum||bytes.subarray(0,5).toString()!=='PGDMP') {
    fail('Backup manifest, target or checksum does not match.');
  }
  return checksum;
}

function restore(path,target) {
  const scratch=mkdtempSync(join(tmpdir(),'enlighten-restore-'));
  const sql=join(scratch,'restore.sql');
  const before=`DO $guard$ BEGIN
    IF to_regclass('enlighten_operational.deferred_attendance_transitions') IS NOT NULL THEN
      IF EXISTS (SELECT 1 FROM enlighten_operational.deferred_attendance_transitions) THEN
        RAISE EXCEPTION 'Resolve pending attendance transitions before rollback';
      END IF;
      DROP TABLE enlighten_operational.deferred_attendance_transitions;
    END IF;
  END $guard$;`;
  try {
    closeSync(openSync(sql,'wx',0o600));
    // The schema-scoped dump is already verified by its manifest and checksum.
    // Filtering at restore time would omit CREATE SCHEMA and the schema ACL.
    tool('pg_restore',['--clean','--if-exists','--exit-on-error','--file='+sql,path],target);
    tool('psql',['--no-password','--no-psqlrc','--set=ON_ERROR_STOP=1','--single-transaction',
      '--command='+before,'--file='+sql],target);
  } finally {
    rmSync(sql,{force:true});
    rmdirSync(scratch);
  }
}

async function checkPreviewSchema(tx,tables,prepared,apply) {
  const [session]=await tx.rows(`SELECT current_setting('transaction_read_only')='on' AS read_only,
    has_schema_privilege($1::text,'USAGE') AS can_use_schema`,[schema]);
  if (session?.read_only!==!apply) previewFail('TRANSACTION_MODE','PostgreSQL did not confirm the expected transaction mode.');
  if (!session.can_use_schema) previewFail('SCHEMA_USAGE_DENIED','The database login lacks USAGE on enlighten_operational.');
  const required=new Map([
    ['workbook_sync_state',['table_name','source_key','source_hash','record_id']],
    ['vendor_schedule_invitations',['id','project_id','email','vendor','expires','status','items','unavailable','feedback','updated_at']],
    ['vendor_schedule_products',['invitation_id','product_id','item_id','record']],
    ['payroll_machine_attendance',['employee_id','attendance_date','check_in','check_out']],
    ['product_assessments',['project_id','cells']],
    ['product_assessment_chunks',['project_id','version','chunk_index','cells']],
    ['mom_discussion_flags',['project_id','mom_task_id','cells']]
  ]);
  for (const {table} of prepared.raw) required.set(table,['record_id','source_row_number','cells']);
  for (const {table,key,values} of prepared.typed) required.set(table,[...Object.keys(key),...Object.keys(values)]);
  for (const name of required.keys()) {
    if (!tables.includes(name)) {
      relation=name;
      const migration=name==='workbook_sync_state'?'014':name.startsWith('vendor_schedule_')?'021':
        name==='payroll_machine_attendance'?'000':/^product_assessment|^mom_discussion_flags$/.test(name)?'012':null;
      previewFail('REQUIRED_TABLE_MISSING',migration?`Required table is missing. Verify migration ${migration} in Preview.`:
        'Required table is missing. Compare Preview with the release migration catalog.');
    }
  }
  const catalog=await tx.rows(`SELECT c.relname AS name,has_table_privilege(c.oid,'SELECT') AS can_read,
    row_security_active(c.oid) AS rls_active,ARRAY(SELECT a.attname::text FROM pg_attribute a
      WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped) AS columns
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname=$1 AND c.relname=ANY($2::text[])`,[schema,tables]);
  const byTable=new Map(catalog.map(row=>[row.name,row]));
  for (const name of tables) {
    relation=name;
    const row=byTable.get(name);
    if (!row?.can_read) previewFail('TABLE_SELECT_DENIED','The database login lacks SELECT on this table.');
    if (row.rls_active) previewFail('TABLE_RLS_FILTERS_READ','RLS applies to this login. The plan needs full read visibility to reconcile all rows.');
    const missing=(required.get(name)||[]).filter(column=>!row.columns.includes(column));
    if (missing.length) previewFail('REQUIRED_COLUMN_MISSING','Missing expected columns: '+missing.join(', ')+'. Check the Preview migration catalog.');
  }
  relation=undefined;
}

async function sync(target,apply) {
  stage='workbook-file';
  const workbook=readFileSync(file);
  const checksum=sha256(workbook);
  stage='workbook-validation';
  const book=readOperationalWorkbook(workbook);
  const requiredTabs=['StudioAttendance','StudioAttendanceCorrections','StudioLeaveRequests',
    'VendorScheduleInvitations','VendorScheduleProducts','Payroll Machine Attendance','PayrollAttendanceEntries','AccountsTaskActivity'];
  const absentTabs=requiredTabs.filter(title=>!Object.hasOwn(book.Sheets,title));
  const scope=preview?'full':env.SUPABASE_CUTOVER_SCOPE||'full';
  if (!['full','core'].includes(scope)) fail('Unknown production cutover scope.');
  const deferredSourceTabs=scope==='core'?absentTabs:[];
  const confirmedEmptyTabs=[...new Set((env.SUPABASE_CONFIRMED_EMPTY_SOURCE_TABS||'').split('|').map(value=>value.trim()).filter(Boolean))].sort();
  if (confirmedEmptyTabs.some(title=>!absentTabs.includes(title))) {
    if (preview) previewFail('EMPTY_SOURCE_OVERRIDE','SUPABASE_CONFIRMED_EMPTY_SOURCE_TABS must contain only recognized cutover tabs absent from this export.');
    fail('Empty-source confirmations must name absent cutover tabs.');
  }
  const missingCutoverTabs=absentTabs.filter(title=>!deferredSourceTabs.includes(title)&&!confirmedEmptyTabs.includes(title));
  if (apply&&!preview&&missingCutoverTabs.length) fail('Production workbook is missing cutover data tabs.');
  const prepared=prepareOperationalWorkbook(book);
  const baselineFile=env.SUPABASE_RECONCILIATION_BASELINE_FILE;
  stage='baseline-file';
  const baseline=baselineFile?readFileSync(baselineFile):null;
  const baselineChecksum=baseline?sha256(baseline):null;
  stage='baseline-validation';
  const typedBaseline=baseline?prepareOperationalWorkbook(readOperationalWorkbook(baseline)).typed:[];
  stage='database-connect';
  const database=createDatabase({maintenance:true,env:{SUPABASE_DATABASE_URL:target.url.toString(),
    SUPABASE_DB_CA:target.ca??readFileSync(target.cert,'utf8')}});
  try {
    return await database.transaction(async tx=>{
      stage='database-transaction';
      await tx.query('SET TRANSACTION ISOLATION LEVEL '+(preview&&apply?'READ COMMITTED':'REPEATABLE READ'));
      stage='schema-preflight';
      if (preview) {
        const [catalog]=await tx.rows('SELECT to_regnamespace($1) IS NOT NULL AS present',[schema]);
        if (!catalog?.present) previewFail('SCHEMA_MISSING','enlighten_operational is missing. Verify the target and applied Preview migrations.');
      }
      const tables=(await tx.rows("SELECT tablename FROM pg_tables WHERE schemaname=$1 ORDER BY tablename",[schema]))
        .map(row=>row.tablename);
      if (!tables.length||tables.some(name=>!/^[a-z][a-z0-9_]*$/.test(name))) {
        if (preview) previewFail('SCHEMA_TABLES_UNEXPECTED','The operational schema contains no tables or has unsupported table names.');
        fail('Unexpected operational schema.');
      }
      if (!preview&&scope==='full'&&['payroll_attendance_entries','accounts_task_activity'].some(table=>!tables.includes(table))) {
        fail('Apply the approved Payroll and Accounts activity schema before planning a full cutover.');
      }
      if (apply) {
        stage='destination-lock';
        if (preview) await tx.query("SET LOCAL lock_timeout='15s'");
        await tx.query("SELECT pg_advisory_xact_lock(hashtext('enlighten_workbook_sync'))");
        for (const table of tables) {
          relation=table;
          await tx.query('LOCK TABLE '+schema+'.'+table+' IN SHARE ROW EXCLUSIVE MODE');
        }
        relation=undefined;
      }
      if (preview) {
        stage='schema-preflight';
        await checkPreviewSchema(tx,tables,prepared,apply);
      }
      stage='legacy-transition-read';
      const pendingLegacyAttendanceTransitions=tables.includes('deferred_attendance_transitions')?
        Number((await tx.rows('SELECT count(*) AS pending FROM '+schema+'.deferred_attendance_transitions'))[0].pending):0;
      if (apply&&pendingLegacyAttendanceTransitions) {
        if (preview) previewFail('PENDING_TRANSITIONS','Resolve pending legacy attendance transitions before synchronizing Preview.');
        fail('Resolve pending legacy attendance transitions before cutover.');
      }
      async function fingerprintOf(names) {
        const result=[];
        for (const name of names) {
          relation=name;
          const [row]=await tx.rows("SELECT count(*) AS rows, md5(coalesce(string_agg(hash,'' ORDER BY hash),'')) AS digest FROM "+
            "(SELECT md5(to_jsonb(t)::text) AS hash FROM "+schema+'.'+name+' t) hashes');
          result.push([name,row.rows,row.digest]);
        }
        relation=undefined;
        return result;
      }
      stage='destination-fingerprint';
      const fingerprint=await fingerprintOf(tables);
      stage='reconciliation';
      const nested={transaction:work=>work(tx)};
      const destinationOnly=[];
      const collect=(entries)=>({table,destinationOnly,destinationDigest})=>{
        if (destinationOnly) entries.push({table,rows:destinationOnly,digest:destinationDigest});
      };
      const plan=await synchronizeOperationalWorkbook(nested,book,{prepared,typedBaseline,onTable:collect(destinationOnly)});
      const facts={target:target.projectRef,scope,checksum,baselineChecksum,missingCutoverTabs,deferredSourceTabs,confirmedEmptyTabs,
        pendingLegacyAttendanceTransitions,fingerprint,plan,destinationOnly};
      const review=sha256(JSON.stringify(facts));
      if (!apply) {
        stage='read-only-completion';
        return {review,...facts};
      }
      if (approval!=='--approve='+review) {
        if (preview) previewFail('REVIEW_CHANGED','The workbook, baseline or destination changed. Run preview-plan and review the fresh delta.');
        fail('The approved reviewed delta does not match this workbook and destination snapshot.');
      }
      if (plan.cells.issues.length||plan.typed.conflicts.length||plan.assessmentsAndFlags.conflicts.length) {
        if (preview) previewFail('RECONCILIATION_CONFLICT','The destination or source contains a conflict. No records were applied.');
        fail('Conflicts require reconciliation before applying.');
      }
      stage='apply';
      const applied=await synchronizeOperationalWorkbook(nested,book,{prepared,typedBaseline,apply:true});
      stage='verify-before-commit';
      const remaining=[];
      const after=await synchronizeOperationalWorkbook(nested,book,{prepared,typedBaseline,onTable:collect(remaining)});
      if (JSON.stringify(remaining)!==JSON.stringify(destinationOnly)) {
        if (preview) previewFail('DESTINATION_ONLY_CHANGED','Destination-only row identities or contents changed. Synchronization rolled back.');
        fail('Destination-only row identities or contents changed. Synchronization rolled back.');
      }
      const writableTables=new Set(['workbook_sync_state',...prepared.raw.map(item=>item.table),
        ...prepared.typed.map(item=>item.table)]);
      if (prepared.supplemental.assessments.length) writableTables.add('product_assessments');
      if (prepared.supplemental.chunks.length) writableTables.add('product_assessment_chunks');
      if (prepared.supplemental.flags.length) writableTables.add('mom_discussion_flags');
      const untouched=fingerprint.filter(([name])=>!writableTables.has(name));
      const current=await fingerprintOf(untouched.map(([name])=>name));
      if (JSON.stringify(current)!==JSON.stringify(untouched)) {
        if (preview) previewFail('UNMAPPED_TABLE_CHANGED','A table outside the workbook apply plan changed. Synchronization rolled back.');
        fail('A table outside the workbook apply plan changed. Synchronization rolled back.');
      }
      if (after.cells.inserted||after.cells.updated||after.cells.issues.length||after.typed.inserted||after.typed.updated||
          after.typed.conflicts.length||after.assessmentsAndFlags.inserted||after.assessmentsAndFlags.conflicts.length) {
        if (preview) previewFail('DID_NOT_CONVERGE','Post-apply reconciliation did not converge. Synchronization rolled back.');
        fail('Post-apply reconciliation did not converge. Transaction rolled back.');
      }
      stage='commit';
      return {review,scope,checksum,baselineChecksum,deferredSourceTabs,applied,after,
        target:target.projectRef,destinationOnly:remaining};
    },{readOnly:!apply});
  } finally {
    await database.close();
  }
}

try {
  if (!file||extra.length||!['backup','plan','preview-plan','preview-apply','apply','rollback','rehearse-restore'].includes(command)||
      (command==='preview-apply'&&!/^--approve=[a-f0-9]{64}$/.test(approval||''))||
      (['backup','plan','preview-plan'].includes(command)&&approval)) {
    if (preview) previewFail('PREVIEW_USAGE','Run preview-plan without approval arguments or preview-apply with its reviewed --approve token.');
    fail('Usage: node scripts/production-data.mjs backup|plan|preview-plan|apply|rollback|rehearse-restore <file> [--approve=<sha256>]');
  }
  if (preview&&typeof Map.groupBy!=='function') previewFail('NODE_RUNTIME','Use Node.js 22 or newer for workbook reconciliation.');
  const target=preview?validatePreviewTarget():validateTarget();
  if (command==='backup') {
    const path=resolve(file);
    if (existsSync(path)||existsSync(path+'.manifest.json')) fail('Choose a new backup filename.');
    closeSync(openSync(path,'wx',0o600));
    tool('pg_dump',['--no-password','--format=custom','--schema='+schema,'--file='+path],target);
    const metadata={projectRef:env.SUPABASE_PRODUCTION_PROJECT_REF,schema,createdAt:new Date().toISOString(),
      sha256:sha256(readFileSync(path))};
    writeFileSync(path+'.manifest.json',JSON.stringify(metadata,null,2),{flag:'wx',mode:0o600});
    console.log(JSON.stringify({backup:path,...metadata}));
  } else if (command==='rollback'||command==='rehearse-restore') {
    const path=resolve(file);
    const rehearsal=command==='rehearse-restore';
    const sourceRef=rehearsal?env.SUPABASE_RESTORE_SOURCE_PROJECT_REF:env.SUPABASE_PRODUCTION_PROJECT_REF;
    if (rehearsal&&(!/^[a-z0-9]{20}$/.test(sourceRef||'')||sourceRef===env.SUPABASE_PRODUCTION_PROJECT_REF||
      env.SUPABASE_RESTORE_DISPOSABLE_TARGET!==env.SUPABASE_PRODUCTION_PROJECT_REF)) {
      fail('Rehearsal requires a separately confirmed disposable target and source reference.');
    }
    const checksum=reviewedBackup(path,sourceRef);
    if (approval!=='--approve='+checksum||
      env.SUPABASE_ROLLBACK_WRITERS_STOPPED!=='1') fail('Rollback requires the approved custom backup checksum and an offline writer.');
    restore(path,target);
    console.log(JSON.stringify({restored:true,rehearsal,sha256:checksum}));
  } else {
    if (command==='apply') {
      if (!env.SUPABASE_PRODUCTION_BACKUP_FILE||env.SUPABASE_CUTOVER_WRITERS_FROZEN!=='1') {
        fail('Apply requires a verified backup archive and frozen writers.');
      }
      reviewedBackup(resolve(env.SUPABASE_PRODUCTION_BACKUP_FILE));
    }
    console.log(JSON.stringify(await sync(target,command==='apply'||command==='preview-apply'),null,2));
  }
} catch (error) {
  if (preview) console.error(JSON.stringify({operation:command,readOnly:command==='preview-plan',stage,relation,...previewDiagnostic(error)}));
  else console.error('Production data operation failed. No success was confirmed. Check target, approval, and operation state privately.');
  process.exitCode=1;
}
