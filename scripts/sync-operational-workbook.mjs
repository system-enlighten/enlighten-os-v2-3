import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {createDatabase} from '../server/supabase-db.js';
import {readOperationalWorkbook,readSupplementalBackfill,readTab} from './read-operational-workbook.mjs';
import {readAssessmentAndFlagRows,synchronizeAssessmentAndFlagRows} from './sync-assessment-and-mom.mjs';
import {validatePayrollPunches} from '../server/payroll.js';
import {planWorkbookCells,synchronizeWorkbookCells} from './sync-workbook-cells.mjs';

const normal=value=>JSON.stringify(value,(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)?
  (item instanceof Date?item.toISOString():Object.fromEntries(Object.entries(item).sort(([a],[b])=>a.localeCompare(b)))):item);
const at=value=>{
  if (!value) return null;
  const stamp=new Date(value);
  if (!Number.isFinite(+stamp)) throw Error('Invalid workbook timestamp.');
  return stamp.toISOString();
};

function typedRows(book) {
  const data=readSupplementalBackfill(book),rows=[];
  const add=(table,key,values,metadata={})=>rows.push({table,key,values,metadata});
  if (data.linearLayout) add('linear_application_layout',{singleton:true},
    {version:data.linearLayout.version,layout:data.linearLayout.layout},{updated_by:'Workbook export',updated_at:at(data.linearLayout.updatedAt)});
  for (const row of data.linearCaptions) add('linear_application_captions',{application_id:row.applicationId},{caption:row.caption,code:row.code},
    {updated_by:row.updatedBy||'Workbook export',updated_at:at(row.updatedAt)});
  for (const row of data.linearLinks) add('linear_product_links',{application_id:row.applicationId,reference_key:row.referenceKey},
    {fitting_id:row.fittingId,product_id:row.productId},{updated_by:'Workbook export'});
  for (const row of data.accountsChart) add('accounts_chart',{head:row.head},{account_type:row.type,subhead:row.subhead,deleted:row.deleted});
  for (const {cells:row} of readTab(book,'AccountsReceiptDrafts',{required:true})) {
    if (!/^wamid\.[a-zA-Z0-9_+=\/-]{1,250}$/.test(row.id)||!row.author||!['ready','processing'].includes(row.status)) {
      throw Error('Invalid receipt draft source record.');
    }
    add('accounts_receipt_drafts',{id:row.id},{author:row.author,transaction_id:row.transactionId,status:row.status,lease:row.lease,
      data:row.data?JSON.parse(row.data):null},{created_at:at(row.createdAt),updated_at:at(row.updatedAt)});
  }
  const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
  const marketingKinds=new Set(['Case study','Relationship','Enquiry']);
  for (const {cells:row} of readTab(book,'Marketing Records')) {
    const details=JSON.parse(row.details);
    if (typeof row.id!=='string'||!row.id.trim()||!marketingKinds.has(row.kind)||
        !details||typeof details!=='object'||Array.isArray(details)||!uuid.test(row.version)) {
      throw Error('Invalid marketing record in export.');
    }
    add('marketing_records',{id:row.id},{kind:row.kind,details,version:row.version.toLowerCase()});
  }
  const employees=new Set(readTab(book,'People',{required:true}).map(({cells})=>String(cells.userId||'')).filter(Boolean));
  const latestPunches=new Map();
  for (const {cells} of readTab(book,'Payroll Machine Attendance')) {
    const [punch]=validatePayrollPunches([JSON.parse(cells['Attendance JSON'])],employees);
    latestPunches.set(JSON.stringify([punch.employeeId,punch.date]),punch);
  }
  for (const punch of latestPunches.values()) {
    add('payroll_machine_attendance',{employee_id:punch.employeeId,attendance_date:punch.date},
      {check_in:punch.checkIn?punch.checkIn+':00':null,check_out:punch.checkOut?punch.checkOut+':00':null});
  }

  const invitations=new Map();
  const states=new Set(['draft','in progress','revision','submitted','approved','rejected','revoked']);
  for (const {cells:row} of readTab(book,'VendorScheduleInvitations')) {
    const items=JSON.parse(row.itemsJson),unavailable=JSON.parse(row.unavailableJson||'[]');
    const itemIds=new Set(Array.isArray(items)?items.map(item=>item?.id):[]);
    if (!uuid.test(row.id)||invitations.has(row.id)||!row.projectId||!row.email||!row.vendor||!row.expires||
        !states.has(row.status)||!itemIds.size||itemIds.has(undefined)||itemIds.size!==items.length||
        !Array.isArray(unavailable)||unavailable.some(id=>!itemIds.has(id))) {
      throw Error('Invalid vendor schedule invitation in export.');
    }
    invitations.set(row.id,{project:row.projectId,itemIds});
    add('vendor_schedule_invitations',{id:row.id},{project_id:row.projectId,email:String(row.email).trim().toLowerCase(),
      vendor:row.vendor,expires:at(row.expires),status:row.status,items,unavailable,feedback:row.feedback||''},
      {updated_at:at(row.updatedAt)});
  }
  for (const {cells:row} of readTab(book,'VendorScheduleProducts')) {
    const json=row.dataJson==='chunked-v1'?Buffer.from(
      Array.from({length:16},(_,i)=>String(row['dataPart'+(i+1)]||'').replace(/^b64:/,'')).join(''),'base64').toString('utf8'):row.dataJson;
    const record=JSON.parse(json),invitation=invitations.get(record.invitationId),productId=record.product?.id;
    if (!invitation||record.projectId!==invitation.project||!invitation.itemIds.has(record.itemId)||
        !/^product-[a-zA-Z0-9-]{1,100}$/.test(productId)||record.id!==record.invitationId+'-'+productId||row.fittingId!==record.id) {
      throw Error('Invalid vendor product or invitation relationship in export.');
    }
    add('vendor_schedule_products',{invitation_id:record.invitationId,product_id:productId},{item_id:record.itemId,record});
  }
  return rows;
}

async function syncTyped(tx,rows,apply,emptyDestination,baseline,onTable) {
  const report={inserted:0,updated:0,unchanged:0,conflicts:[]};
  const groups=Map.groupBy(rows,row=>row.table);
  for (const [name,source] of groups) {
    const keyNames=Object.keys(source[0].key),columns=Object.keys(source[0].values);
    const table='enlighten_operational.'+name;
    const keyOf=row=>JSON.stringify(keyNames.map(key=>row[key]));
    const select=[...keyNames,...columns].map(column=>column==='attendance_date'?
      "to_char(attendance_date,'YYYY-MM-DD') AS attendance_date":column).join(',');
    const rowDigest=onTable?', md5(to_jsonb(dst)::text) AS row_digest':'';
    const matrix=emptyDestination?[]:await tx.rows('SELECT '+select+rowDigest+' FROM '+table+(onTable?' AS dst':''));
    const existing=new Map(matrix.map(row=>[keyOf(row),Object.fromEntries(columns.map(column=>[column,row[column]]))]));
    const prior=new Map(baseline.filter(row=>row.table===name).map(row=>[keyOf(row.key),row.values]));
    const compareBaseline=['linear_application_layout','linear_application_captions'].includes(name);
    const seen=new Set(),pending=[],updates=[];
    const data=row=>({...row.key,...row.values,...Object.fromEntries(Object.entries(row.metadata).filter(([,value])=>value!=null))});
    for (const row of source) {
      const key=keyOf(row.key);
      const current=existing.get(key);
      if (seen.has(key)) report.conflicts.push({table:name,key:row.key});
      else if (current) {
        if (normal(row.values)===normal(current)) report.unchanged++;
        else if (compareBaseline&&prior.has(key)&&normal(prior.get(key))===normal(current)) {
          report.updated++;
          updates.push(data(row));
        } else report.conflicts.push({table:name,key:row.key});
      } else {
        report.inserted++;
        pending.push(data(row));
      }
      seen.add(key);
    }
    if (onTable) {
      const destinationOnly=matrix.filter(row=>!seen.has(keyOf(row))).map(row=>row.row_digest).sort();
      onTable({table:name,destinationOnly:destinationOnly.length,
        destinationDigest:createHash('sha256').update(JSON.stringify(destinationOnly)).digest('hex')});
    }
    if (apply&&name==='linear_product_links'&&pending.length) {
      const fittings=await tx.rows("SELECT cells->>'fittingId' AS id,cells->>'dataJson' AS data FROM enlighten_operational.technical_fittings WHERE cells->>'fittingId'=ANY($1::text[])",
        [[...new Set(pending.map(row=>row.fitting_id))]]);
      const byId=new Map(fittings.map(fitting=>[fitting.id,JSON.parse(fitting.data)]));
      if (pending.some(row=>!byId.get(row.fitting_id)?.products?.some(product=>String(product.id)===row.product_id))) {
        throw Error('Linear product link references a missing fitting or product.');
      }
    }
    if (apply) for (const [shape,batch] of Map.groupBy(updates,row=>Object.keys(row).join(','))) {
      const set=shape.split(',').filter(column=>!keyNames.includes(column)).map(column=>column+'=src.'+column).join(',');
      const match=keyNames.map(column=>'existing.'+column+'=src.'+column).join(' AND ');
      for (let i=0;i<batch.length;i+=250) {
        const chunk=batch.slice(i,i+250);
        const result=await tx.query(`UPDATE ${table} AS existing SET ${set}
          FROM jsonb_populate_recordset(NULL::${table},$1::jsonb) AS src WHERE ${match}`,[JSON.stringify(chunk)]);
        if ((result.rowCount??result.affectedRows)!==chunk.length) throw Error('Typed reconciliation update count changed.');
      }
    }
    if (apply) for (const [shape,batch] of Map.groupBy(pending,row=>Object.keys(row).join(','))) {
      for (let i=0;i<batch.length;i+=250) {
        await tx.query(`INSERT INTO ${table} (${shape}) SELECT ${shape}
          FROM jsonb_populate_recordset(NULL::${table},$1::jsonb)`,[JSON.stringify(batch.slice(i,i+250))]);
      }
    }
  }
  if (apply&&report.conflicts.length) throw Object.assign(Error('Typed row conflicts rolled back the synchronization.'),{report});
  return report;
}

export function prepareOperationalWorkbook(book) {
  return {integrity:workbookIntegrity(book),raw:planWorkbookCells(book),typed:typedRows(book),supplemental:readAssessmentAndFlagRows(book)};
}

export async function synchronizeOperationalWorkbook(database,book,{apply=false,prepared=prepareOperationalWorkbook(book),emptyDestination=false,onTable,typedBaseline=[]}={}) {
  const {integrity,raw,typed,supplemental}=prepared;
  return database.transaction(async tx=>{
    const nested={transaction:work=>work(tx)};
    const report={integrity,cells:await synchronizeWorkbookCells(nested,raw,{apply,emptyDestination,onTable})};
    report.typed=await syncTyped(tx,typed,apply,emptyDestination,typedBaseline,onTable);
    report.assessmentsAndFlags=await synchronizeAssessmentAndFlagRows(nested,supplemental,{apply,parentsPlanned:true});
    return report;
  },{readOnly:!apply});
}

export function workbookIntegrity(book) {
  const projects=new Set(readTab(book,'Projects',{required:true}).map(row=>String(row.cells.projectId)));
  const historical=new Set(['Drawing_Register','Design_Dashboard','Design_Tasks','WIH','Work_Log','Files','Activity_Log']);
  const historicalMissingProjects={};
  for (const title of book.SheetNames) {
    for (const {cells} of readTab(book,title)) {
      const id=String(cells.projectId||'');
      if (!id||id==='*'||/^__.*__$/.test(id)||projects.has(id)) continue;
      if (!historical.has(title)) throw Error('Missing project relationship in '+title+'.');
      historicalMissingProjects[title]=(historicalMissingProjects[title]||0)+1;
    }
  }
  const ledger=new Map();
  let journalRecords=0;
  for (const {cells} of readTab(book,'Accounts Journal',{required:true})) {
    const record=JSON.parse(cells['Record JSON']);
    if (String(cells['Record ID'])!==record.id||cells['Record type']!==record.kind||!Array.isArray(record.postings)) {
      throw Error('Inconsistent Accounts Journal record.');
    }
    journalRecords++;
    let balance=0n;
    for (const posting of record.postings) {
      if (!posting.head||!Number.isSafeInteger(posting.debit)||posting.debit<0||
          !Number.isSafeInteger(posting.credit)||posting.credit<0) throw Error('Invalid Accounts Journal posting.');
      const entry=ledger.get(posting.head)||{debits:0n,credits:0n};
      entry.debits+=BigInt(posting.debit);
      entry.credits+=BigInt(posting.credit);
      ledger.set(posting.head,entry);
      balance+=BigInt(posting.debit)-BigInt(posting.credit);
    }
    if (balance!==0n) throw Error('Unbalanced Accounts Journal record.');
  }
  return {journalRecords,ledgerHeads:ledger.size,historicalMissingProjects};
}

if (process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    const [path,approval,...unknown]=process.argv.slice(2);
    if (!path||unknown.length) throw Error('Usage: node sync-operational-workbook.mjs <export.xlsx> [--apply=<sha256>]');
    const bytes=readFileSync(path);
    const sha256=createHash('sha256').update(bytes).digest('hex');
    const apply=approval!==undefined;
    if (apply&&approval!=='--apply='+sha256) throw Error('Apply requires the SHA-256 of the exact workbook reviewed in dry run.');
    const database=createDatabase();
    try {
      const report=await synchronizeOperationalWorkbook(database,readOperationalWorkbook(bytes),{apply});
      console.log(JSON.stringify({sha256,apply,...report},null,2));
    } finally {
      await database.close();
    }
  } catch(error) {
    console.error(error.report?JSON.stringify({error:error.message,report:error.report}):error.message);
    process.exitCode=1;
  }
}
