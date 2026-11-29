import {createHash} from 'node:crypto';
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
const fail=message=>{throw new Error(message);};

function validateTarget() {
  if (env.VERCEL_ENV||productionTargetFailures(env).length) fail('Use a private terminal with the dedicated production target settings.');
  if (env.SUPABASE_PRODUCTION_DATA_TARGET!==env.SUPABASE_PRODUCTION_PROJECT_REF) fail('Confirm the approved project ref in SUPABASE_PRODUCTION_DATA_TARGET.');
  const cert=env.SUPABASE_PRODUCTION_CA_FILE;
  if (!cert||!statSync(cert,{throwIfNoEntry:false})?.isFile()) fail('Provide the trusted production CA file.');
  return {projectRef:env.SUPABASE_PRODUCTION_PROJECT_REF,cert:resolve(cert),url:parsePreviewDatabaseUrl(env.SUPABASE_PRODUCTION_DATABASE_URL)};
}

function validatePreviewTarget() {
  const projectRef='mypofxuvupmrgjqeczmd';
  const url=parsePreviewDatabaseUrl(env.SUPABASE_PREVIEW_DATABASE_URL||'');
  const username=decodeURIComponent(url.username);
  if (env.VERCEL_ENV||!['postgres:','postgresql:'].includes(url.protocol)||!url.password||url.search||url.hash||
      url.pathname!=='/postgres'||!['','5432'].includes(url.port)||
      !(url.hostname==='db.'+projectRef+'.supabase.co'&&username==='postgres'||
        /^[a-z0-9-]+\.pooler\.supabase\.com$/.test(url.hostname)&&username==='postgres.'+projectRef)) {
    fail('Use a private terminal with the isolated Preview database URL.');
  }
  return {projectRef,url,ca:env.SUPABASE_DB_CA};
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

async function sync(target,apply) {
  const workbook=readFileSync(file);
  const checksum=sha256(workbook);
  const book=readOperationalWorkbook(workbook);
  const requiredTabs=['StudioAttendance','StudioAttendanceCorrections','StudioLeaveRequests',
    'VendorScheduleInvitations','VendorScheduleProducts','Payroll Machine Attendance'];
  const absentTabs=requiredTabs.filter(title=>!Object.hasOwn(book.Sheets,title));
  const confirmedEmptyTabs=[...new Set((env.SUPABASE_CONFIRMED_EMPTY_SOURCE_TABS||'').split('|').map(value=>value.trim()).filter(Boolean))].sort();
  if (confirmedEmptyTabs.some(title=>!absentTabs.includes(title))) fail('Empty-source confirmations must name absent cutover tabs.');
  const missingCutoverTabs=absentTabs.filter(title=>!confirmedEmptyTabs.includes(title));
  if (apply&&missingCutoverTabs.length) fail('Production workbook is missing cutover data tabs.');
  const prepared=prepareOperationalWorkbook(book);
  const baselineFile=env.SUPABASE_RECONCILIATION_BASELINE_FILE;
  const baseline=baselineFile?readFileSync(baselineFile):null;
  const baselineChecksum=baseline?sha256(baseline):null;
  const typedBaseline=baseline?prepareOperationalWorkbook(readOperationalWorkbook(baseline)).typed:[];
  const database=createDatabase({maintenance:true,env:{SUPABASE_DATABASE_URL:target.url.toString(),
    SUPABASE_DB_CA:target.ca??readFileSync(target.cert,'utf8')}});
  try {
    return await database.transaction(async tx=>{
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
      const tables=(await tx.rows("SELECT tablename FROM pg_tables WHERE schemaname=$1 ORDER BY tablename",[schema]))
        .map(row=>row.tablename);
      if (!tables.length||tables.some(name=>!/^[a-z][a-z0-9_]*$/.test(name))) fail('Unexpected operational schema.');
      if (apply) {
        await tx.query("SELECT pg_advisory_xact_lock(hashtext('enlighten_workbook_sync'))");
        for (const table of tables) await tx.query('LOCK TABLE '+schema+'.'+table+' IN SHARE ROW EXCLUSIVE MODE');
      }
      const pendingLegacyAttendanceTransitions=tables.includes('deferred_attendance_transitions')?
        Number((await tx.rows('SELECT count(*) AS pending FROM '+schema+'.deferred_attendance_transitions'))[0].pending):0;
      if (apply&&pendingLegacyAttendanceTransitions) fail('Resolve pending legacy attendance transitions before cutover.');
      const fingerprint=[];
      for (const table of tables) {
        const [row]=await tx.rows("SELECT count(*) AS rows, md5(coalesce(string_agg(hash,'' ORDER BY hash),'')) AS digest FROM "+
          "(SELECT md5(to_jsonb(t)::text) AS hash FROM "+schema+'.'+table+' t) hashes');
        fingerprint.push([table,row.rows,row.digest]);
      }
      const nested={transaction:work=>work(tx)};
      const plan=await synchronizeOperationalWorkbook(nested,book,{prepared,typedBaseline});
      const facts={target:target.projectRef,checksum,baselineChecksum,missingCutoverTabs,confirmedEmptyTabs,
        pendingLegacyAttendanceTransitions,fingerprint,plan};
      const review=sha256(JSON.stringify(facts));
      if (!apply) return {review,...facts};
      if (approval!=='--approve='+review) fail('The approved reviewed delta does not match this workbook and destination snapshot.');
      if (plan.cells.issues.length||plan.typed.conflicts.length||plan.assessmentsAndFlags.conflicts.length) {
        fail('Conflicts require reconciliation before applying.');
      }
      const applied=await synchronizeOperationalWorkbook(nested,book,{prepared,typedBaseline,apply:true});
      const after=await synchronizeOperationalWorkbook(nested,book,{prepared,typedBaseline});
      if (after.cells.inserted||after.cells.updated||after.cells.issues.length||after.typed.inserted||after.typed.updated||
          after.typed.conflicts.length||after.assessmentsAndFlags.inserted||after.assessmentsAndFlags.conflicts.length) {
        fail('Post-apply reconciliation did not converge. Transaction rolled back.');
      }
      return {review,checksum,baselineChecksum,applied,after};
    },{readOnly:!apply});
  } finally {
    await database.close();
  }
}

try {
  if (!file||extra.length||!['backup','plan','preview-plan','apply','rollback','rehearse-restore'].includes(command)||
      (['backup','plan','preview-plan'].includes(command)&&approval)) {
    fail('Usage: node scripts/production-data.mjs backup|plan|preview-plan|apply|rollback|rehearse-restore <file> [--approve=<sha256>]');
  }
  const target=command==='preview-plan'?validatePreviewTarget():validateTarget();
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
    console.log(JSON.stringify(await sync(target,command==='apply'),null,2));
  }
} catch {
  console.error('Production data operation failed. No success was confirmed. Check target, approval, and operation state privately.');
  process.exitCode=1;
}
