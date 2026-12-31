import {accountsDocumentDeletionBlockReason,accountsReceiptEligibleInvoice,accountsReceiptLinkedToInvoice,accountsRecordLinksTo as linksTo} from '../src/accounts-invoice-links.mjs';
import {isEnlightenInvoice} from '../src/archived-invoice.mjs';
import {payrollAttendanceReview,preparePayrollMonth} from './payroll-preparation.js';
import {buildAccountsEntry,buildStatementImport} from './accounts-entry-rules.js';
import {db} from './supabase-db.js';
import {randomUUID} from 'node:crypto';
import {recordAccountsTaskActivity} from './accounts-task-activity.js';
import {isSystemAdmin,requireAccounts,requireStudio} from './permissions.js';
import {
  ACCOUNTS_HEADS,ACCOUNTS_LEGACY_HEADS,accountsTransactionFingerprint_,accountsTransactionHash_,accountsTransactionSourceId_,buildDesignTransaction
} from './accounts-transaction-rules.js';

const error = (message,statusCode=400) => Object.assign(new Error(message),{statusCode});
const chartDefaults = [...ACCOUNTS_HEADS,...ACCOUNTS_LEGACY_HEADS];
const active = value => !['false','no','0','n',''].includes(String(value ?? '').trim().toLowerCase());

export async function readAccountsJournal(tx,kinds,{payrollOnly=false}={}) {
  const filter=payrollOnly?` WHERE cells->>'Record type'='payroll' OR
    (cells->>'Record type'='transaction' AND cells->>'Record JSON' LIKE '%Payroll Payable%')`:
    kinds?" WHERE cells->>'Record type'=ANY($1::text[])":'';
  const rows=await tx.rows(`SELECT record_id,source_row_number,cells FROM enlighten_operational.accounts_journal${filter}
    ORDER BY source_row_number NULLS LAST,record_id`,kinds&&!payrollOnly?[kinds]:[]);
  const entries=new Map();
  const warnings=[];
  for (const row of rows) {
    try {
      const record=JSON.parse(row.cells['Record JSON']);
      const id=record.id;
      if (!id || !record.kind || id!==String(row.cells['Record ID']) || record.kind!==row.cells['Record type'] || entries.has(id)) throw Error('Inconsistent journal entry');
      entries.set(id,{...row,record});
    } catch {
      warnings.push('Accounts Journal row '+(row.source_row_number ?? row.record_id)+' could not be read. Totals may be incomplete until this row is repaired.');
    }
  }
  return {entries,warnings,records:[...entries.values()].map(row=>row.record)};
}

export async function readAccountsChart(tx) {
  const rows=await tx.rows('SELECT head,account_type,subhead,deleted FROM enlighten_operational.accounts_chart ORDER BY head');
  const heads=new Map(chartDefaults.map(([head,type,subhead])=>[head,[head,type,subhead||'']]));
  for (const {head,account_type:type,subhead,deleted} of rows) {
    if (deleted) heads.delete(head);
    else heads.set(head,[head,type,subhead]);
  }
  return [...heads.values()];
}

const accountText=(value,limit=250)=>String(value??'').trim().slice(0,limit);
const isDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;

export async function saveAccountsHead(payload,{user,database=db}) {
  return changeJournal(user,database,async (tx,{records})=>{
    await tx.query('LOCK TABLE enlighten_operational.accounts_chart IN SHARE ROW EXCLUSIVE MODE');
    const heads=new Map((await readAccountsChart(tx)).map(head=>[head[0],head]));
    const previous=accountText(payload.previous,120);
    const head=accountText(payload.head,120);
    const type=accountText(payload.type);
    const subhead=accountText(payload.subhead,120);
    const existing=heads.get(previous);
    const remove=payload.remove===true;
    if (previous&&(!existing||JSON.stringify(existing)!==JSON.stringify(payload.expected))) throw error('The chart changed. Refresh Accounts and try again.',409);
    if (remove&&!previous) throw error('Select a head to delete.');
    if (previous&&(remove||previous!==head||existing[1]!==type)&&
        (ACCOUNTS_HEADS.some(([name])=>name===previous)||records.some(record=>record.head===previous||record.postings?.some(posting=>posting.head===previous)))) {
      throw error('System heads and heads used in transactions cannot be renamed, reclassified or deleted. You can edit their sub-head.',409);
    }
    if (!remove) {
      if (!head||!ACCOUNTS_HEADS.some(row=>row[1]===type)) throw error('Enter a head and select its type.');
      if ([...heads.keys()].some(name=>name!==previous&&name.toLowerCase()===head.toLowerCase())) throw error('A head with this name already exists.',409);
    }
    const write=(name,category,detail,deleted)=>tx.query(`INSERT INTO enlighten_operational.accounts_chart (head,account_type,subhead,deleted)
      VALUES ($1,$2,$3,$4) ON CONFLICT (head) DO UPDATE SET account_type=excluded.account_type,
      subhead=excluded.subhead,deleted=excluded.deleted`,[name,category,detail,deleted]);
    if (!remove) await write(head,type,subhead,false);
    if (previous&&(remove||previous!==head)) await write(previous,existing[1],existing[2],true);
    return readAccountsChart(tx);
  });
}

export function requireLegal(user,write=false) {
  requireStudio(user);
  if (!isSystemAdmin(user)&&user.departmentKey!=='legal') throw error('Legal & Contracts access required.',403);
  if (write&&String(user.appAccess).toLowerCase()==='viewer') throw error('View only access.',403);
}

export async function getLegalContracts(_payload,{user,database=db}) {
  requireLegal(user);
  return database.transaction(async tx=>{
    const rows=await tx.rows('SELECT contract FROM enlighten_operational.project_contracts ORDER BY project_id');
    return {projects:(await projects(tx)).map(({id,name})=>({id,name})),contracts:rows.map(row=>row.contract)};
  },{readOnly:true});
}

export async function saveLegalContract(payload,{user,database=db}) {
  requireLegal(user,true);
  const projectId=String(payload.projectId||'');
  if (!projectId) throw error('Choose a project.');
  const status=String(payload.status||'Draft');
  if (!['Draft','Signed'].includes(status)) throw error('Choose Draft or Signed.');
  const money=String(payload.amount??'').trim().replace(/,/g,'');
  const amount=Math.round(Number(money)*100);
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(money)||!amount) throw error('Enter a positive INR amount with up to two decimal places.');
  const signedDate=status==='Signed'?payload.signedDate:'';
  if (status==='Signed'&&!isDate(signedDate)) throw error('Enter a valid date.');
  const contractNumber=accountText(payload.contractNumber);
  if (!contractNumber) throw error('Enter a contract reference.');
  const documentUrl=accountText(payload.documentUrl,2000);
  if (documentUrl&&!/^https:\/\/[^\s]+$/.test(documentUrl)) throw error('Use an HTTPS contract document link.');
  return database.transaction(async tx=>{
    const [project]=await tx.rows("SELECT record_id FROM enlighten_operational.projects WHERE cells->>'projectId'=$1 LIMIT 1 FOR SHARE",[projectId]);
    if (!project) throw error('Project not found.',404);
    const contract={projectId,contractNumber,status,amount,signedDate,documentUrl,version:randomUUID(),
      updatedAt:new Date().toISOString(),updatedBy:user.email};
    const values=[projectId,JSON.stringify(contract)];
    const expected=String(payload.expectedVersion||'');
    const result=expected
      ? await tx.query("UPDATE enlighten_operational.project_contracts SET contract=$2::jsonb WHERE project_id=$1 AND contract->>'version'=$3",[...values,expected])
      : await tx.query('INSERT INTO enlighten_operational.project_contracts (project_id,contract) VALUES ($1,$2::jsonb) ON CONFLICT (project_id) DO NOTHING',values);
    if (result.rowCount!==1) throw error('Contract changed. Refresh before saving.',409);
    return contract;
  });
}

async function projects(tx) {
  const rows=await tx.rows('SELECT cells FROM enlighten_operational.projects ORDER BY source_row_number NULLS LAST,record_id');
  return rows.map(({cells:p})=>({id:String(p.projectId),name:p.projectName,projectNo:p.projectNo,client:p.clientName||p.ownerName||p.client||''}));
}

export async function getAccounts(payload,{user,database=db}) {
  requireAccounts(user);
  const payrollOnly=payload?.scope==='payroll';
  return database.transaction(async tx=>{
    await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    const {records,warnings}=await readAccountsJournal(tx,undefined,{payrollOnly});
    const heads=await readAccountsChart(tx);
    const people=await tx.rows('SELECT cells FROM enlighten_operational.people ORDER BY source_row_number NULLS LAST,record_id');
    const employees=people.map(row=>row.cells).filter(p=>active(p.active)&&p.userId)
      .map(p=>({id:String(p.userId),name:p.name,role:p.role,department:p.department}));
    if(payrollOnly)return {heads,warnings,employees,projects:[],
      records:records.filter(record=>record.kind==='payroll'||record.head==='Payroll Payable')};
    const contracts=new Map((await tx.rows("SELECT project_id,contract FROM enlighten_operational.project_contracts WHERE contract->>'status'='Signed'")).map(row=>[row.project_id,row.contract]));
    return {
      heads,warnings,
      employees,
      records:records.filter(record=>record.kind!=='deletedPartyProfile').map(record=>record.kind==='transaction'&&!record.intercompanyOperationId?{...record,deleteFingerprint:accountsTransactionHash_(record)}:record),
      projects:(await projects(tx)).map(project=>{
        const profile=records.filter(record=>record.kind==='billingProfile'&&record.projectId===project.id)
          .sort((a,b)=>String(b.updatedAt).localeCompare(String(a.updatedAt)))[0];
        const contract=contracts.get(project.id);
        return {...project,...(profile?{client:profile.client?.trim()||project.client,clientAddress:profile.address,billing:profile}:{}),
          contractAmount:contract?Number(contract.amount):null,contractNumber:contract?.contractNumber||'',contractDate:contract?.signedDate||''};
      })
    };
  },{readOnly:true});
}

async function updateEntry(tx,entry,after,actor,action) {
  const cells={...entry.cells,'Record type':after.kind,'Date':after.date,'Author':actor,'Record JSON':JSON.stringify(after)};
  await tx.query('UPDATE enlighten_operational.accounts_journal SET cells=$1::jsonb,updated_at=clock_timestamp() WHERE record_id=$2::bigint',[JSON.stringify(cells),entry.record_id]);
  await tx.query(`INSERT INTO enlighten_operational.accounts_journal_history
    (journal_record_id,action,actor,before_record,after_record) VALUES ($1::bigint,$2,$3,$4::jsonb,$5::jsonb)`,
  [entry.record_id,action,actor,JSON.stringify(entry.record),JSON.stringify(after)]);
}

async function changeJournal(user,database,work) {
  requireAccounts(user,{write:true});
  return database.transaction(async tx=>{
    await tx.query('LOCK TABLE enlighten_operational.accounts_journal IN SHARE ROW EXCLUSIVE MODE');
    const state=await readAccountsJournal(tx);
    if (state.warnings.length) throw error('Repair unreadable journal records before modifying entries.',409);
    return work(tx,state);
  });
}

export async function insertJournal(tx,records) {
  if (!records.length) return;
  const cells=records.map(record=>({'Record ID':record.id,'Record type':record.kind,'Date':record.date,
    'Author':record.author,'Record JSON':JSON.stringify(record)}));
  await tx.query('INSERT INTO enlighten_operational.accounts_journal (cells) SELECT value FROM jsonb_array_elements($1::jsonb)',[JSON.stringify(cells)]);
}

async function proofMetadata(tx,ids) {
  const rows=await tx.rows(`SELECT id,transaction_id AS "transactionId",author FROM enlighten_operational.accounts_transaction_attachments
    WHERE id=ANY($1::text[])`,[ids]);
  return new Map(rows.map(attachment=>[attachment.id,attachment]));
}

export async function deleteAccountsInvoice({id},{user,database=db}) {
  if (typeof id!=='string'||!id.trim()) throw error('Select an invoice.');
  return changeJournal(user,database,async (tx,{entries,records})=>{
    const entry=entries.get(id);
    if (!entry) throw error('Invoice not found.',404);
    const invoice=entry.record;
    if (invoice.kind==='deletedInvoice') return {deleted:true,id};
    if (!['invoice','legacyInvoice'].includes(invoice.kind)) throw error('This record is not an invoice.');
    const blocked=accountsDocumentDeletionBlockReason(invoice,records);
    if (blocked) throw error(blocked,409);
    const deleted={...invoice,kind:'deletedInvoice',postings:[],deletedBy:user.email,deletedAt:new Date().toISOString(),originalRecord:invoice};
    await updateEntry(tx,entry,deleted,user.email,'deleteInvoice');
    return {deleted:true,id};
  });
}

export async function changeAccountsInvoiceProject(payload,{user,database=db}) {
  const {id,projectId,expectedProjectId}=payload;
  if (typeof id!=='string'||!id.trim()||typeof projectId!=='string'||!projectId.trim()||
      typeof expectedProjectId!=='string') throw error('Select an invoice and a destination project.');
  return changeJournal(user,database,async(tx,{entries,records})=>{
    const entry=entries.get(id);
    if(!entry)throw error('Invoice not found.',404);
    const invoice=entry.record;
    if(!accountsReceiptEligibleInvoice(invoice))throw error('Select an issued invoice.');
    const previousProject=String(invoice.projectId||'');
    if(previousProject!==expectedProjectId&&previousProject!==projectId){
      throw error('The invoice project changed. Reload the invoice before trying again.',409);
    }
    const [destination]=await tx.rows(
      "SELECT record_id FROM enlighten_operational.projects WHERE cells->>'projectId'=$1 LIMIT 1 FOR SHARE",
      [projectId]);
    if(!destination)throw error('Destination project not found.',404);

    const receipts=records.filter(record=>record.kind==='receipt'&&accountsReceiptLinkedToInvoice(record,invoice));
    if(receipts.some(receipt=>receipt.projectId&&![previousProject,projectId].includes(String(receipt.projectId)))){
      throw error('A linked payment belongs to another project. Review its allocation before changing this invoice.',409);
    }
    const estimates=new Set([invoice.proformaId,...receipts.map(receipt=>receipt.proformaId)].filter(Boolean));
    const order=entries.get(invoice.purchaseOrderId)?.record;
    if(invoice.purchaseOrderId&&(order?.kind!=='purchaseOrder'||order.projectId!==projectId)){
      throw error('The invoice is linked to a purchase order outside the destination project.',409);
    }
    const milestone=entries.get(invoice.milestoneId)?.record;
    if(invoice.milestoneId&&(milestone?.kind!=='milestone'||String(milestone.projectId||'')!==projectId)){
      throw error('The invoice is linked to a milestone outside the destination project.',409);
    }
    if([...estimates].some(estimateId=>{
      const estimate=entries.get(estimateId)?.record;
      return estimate?.projectId&&String(estimate.projectId)!==projectId;
    })){
      throw error('The invoice is linked to an estimate outside the destination project.',409);
    }
    const profile=records.filter(record=>record.kind==='billingProfile'&&record.projectId===projectId)
      .sort((a,b)=>String(b.updatedAt).localeCompare(String(a.updatedAt)))[0];
    if(invoice.gstin&&profile?.gstin&&String(invoice.gstin).trim().toUpperCase()!==String(profile.gstin).trim().toUpperCase()){
      throw error('The invoice and destination billing profile have different GSTINs.',409);
    }

    const affected=[invoice,...receipts];
    const updated=[];
    for(const record of affected){
      // Keep issued document fields and the receipt and statement IDs as recorded.
      const next=record.projectId===projectId?record:{...record,projectId};
      if(next!==record)await updateEntry(tx,entries.get(record.id),next,user.email,'changeInvoiceProject');
      updated.push(next);
    }
    return {invoice:updated[0],receipts:updated.slice(1)};
  });
}

export async function deleteAccountsReceipt({id},{user,database=db}) {
  if (typeof id!=='string'||!id.trim()) throw error('Select a recorded payment.');
  return changeJournal(user,database,async (tx,{entries,records})=>{
    const entry=entries.get(id);
    if (!entry) throw error('Payment not found.',404);
    const receipt=entry.record;
    if (receipt.kind==='deletedReceipt') return {deleted:true,id};
    if (receipt.kind!=='receipt') throw error('Select a recorded invoice payment.');
    if (records.some(record=>record.kind==='reconciliation'&&linksTo(record,id))) {
      throw error('This payment is matched to a bank statement. Review the match in Banking before deleting it.',409);
    }
    const deleted={id,kind:'deletedReceipt',date:receipt.date,postings:[],originalRecord:receipt,
      deletedBy:user.email,deletedAt:new Date().toISOString()};
    await updateEntry(tx,entry,deleted,user.email,'deleteInvoiceReceipt');
    return {deleted:true,id};
  });
}

export async function deleteAccountsParty({id},{user,database=db}) {
  if (typeof id!=='string'||!id.trim()) throw error('Select a party profile.');
  return changeJournal(user,database,async (tx,{entries})=>{
    const entry=entries.get(id);
    if (!entry) throw error('Party profile not found.',404);
    const profile=entry.record;
    if (profile.kind==='deletedPartyProfile') return {deleted:true,id};
    if (profile.kind!=='partyProfile'||profile.postings?.length) throw error('This record is not a removable party profile.',409);
    const deleted={...profile,kind:'deletedPartyProfile',deletedBy:user.email,deletedAt:new Date().toISOString()};
    await updateEntry(tx,entry,deleted,user.email,'deletePartyProfile');
    return {deleted:true,id};
  });
}

const partyKey=value=>accountText(value).replace(/\s+/g,' ').toLowerCase();

export async function saveAccountsParty(payload,{user,database=db}) {
  const name=accountText(payload.name);
  if (!name) throw error('Enter a party name.');
  const aliases=[...new Set((Array.isArray(payload.aliases)?payload.aliases:[]).map(value=>accountText(value)).filter(Boolean))];
  const keys=new Set([name,...aliases].map(partyKey));
  return changeJournal(user,database,async(tx,{entries,records})=>{
    const entry=payload.id?entries.get(String(payload.id)):null;
    if (payload.id&&entry?.record.kind!=='partyProfile') throw error('Party profile not found.',404);
    if (records.some(record=>record.kind==='partyProfile'&&record.id!==entry?.record.id&&
      [record.name,...(record.aliases||[])].some(value=>keys.has(partyKey(value))))) {
      throw error('A party name or alias is already registered.',409);
    }
    const now=new Date().toISOString();
    const profile={id:entry?.record.id||randomUUID(),kind:'partyProfile',date:entry?.record.date||now.slice(0,10),
      name,aliases,postings:[],author:entry?.record.author||user.email,updatedAt:now};
    for (const field of ['address','contact','phone','contactEmail','gstin']) profile[field]=accountText(payload[field],1000);
    if (entry) await updateEntry(tx,entry,profile,user.email,'editPartyProfile');
    else await insertJournal(tx,[profile]);
    return profile;
  });
}

export async function editDesignTransaction({row,expectedFingerprint},{user,database=db}) {
  if (!row?.id || typeof expectedFingerprint!=='string') throw error('Select a transaction and refresh before editing.');
  return changeJournal(user,database,async (tx,{entries,records})=>{
    const entry=entries.get(String(row.id));
    if (!entry || entry.record.kind!=='transaction') throw error('Transaction not found.',404);
    const prior=entry.record;
    if(prior.intercompanyOperationId)throw error('Linked payments require a coordinated correction.',409);
    if (accountsTransactionHash_(prior)!==expectedFingerprint) throw error('Transaction changed. Refresh before editing.',409);
    const attachments=new Map();
    if (row.attachmentId) {
      const [attachment]=await tx.rows('SELECT id,transaction_id AS "transactionId",author FROM enlighten_operational.accounts_transaction_attachments WHERE id=$1',[String(row.attachmentId)]);
      if (attachment) attachments.set(attachment.id,row.attachmentId===prior.attachmentId?{...attachment,author:user.email}:attachment);
      else if (row.attachmentId===prior.attachmentId) throw error('The existing payment attachment must be migrated before editing.',409);
    }
    let replacement;
    try {
      replacement=buildDesignTransaction(row,{heads:await readAccountsChart(tx),projects:await projects(tx),attachments},user);
    } catch (cause) {
      throw error(cause.message);
    }
    const financialFields=['date','direction','amount','bank','head','projectId','entryType','fromAccount','toAccount'];
    if (records.some(record=>record.kind==='reconciliation'&&linksTo(record,prior.id)) &&
        financialFields.some(field=>String(prior[field]??'')!==String(replacement[field]??''))) {
      throw error('Review the bank reconciliation before changing this transaction’s accounting details.',409);
    }
    const source=accountsTransactionSourceId_(replacement);
    if (records.some(record=>record.id!==prior.id&&record.kind==='transaction'&&
        (accountsTransactionFingerprint_(record)===replacement.sourceFingerprint || (source&&accountsTransactionSourceId_(record)===source)))) {
      throw error('Another design transaction already uses this fingerprint or source ID.',409);
    }
    if(prior.payrollId&&(prior.head!==replacement.head||prior.amount!==replacement.amount||prior.direction!==replacement.direction)){
      throw error('Keep the ledger head, direction and amount linked to the disbursed payslip.',409);
    }
    const updated={...replacement,...(prior.payrollId?{payrollId:prior.payrollId}:{}),createdAt:prior.createdAt,author:prior.author,updatedAt:new Date().toISOString(),updatedBy:user.email};
    await updateEntry(tx,entry,updated,user.email,'editTransaction');
    return {updated:true,id:prior.id};
  });
}

function statementMatched(statement,records) {
  return records.some(record=>record.kind==='reconciliation'&&(record.statementId===statement.id||
    record.bank===statement.bank&&record.date===statement.date&&record.direction===statement.direction&&record.amount===statement.amount&&
    String(record.reference||'').toLowerCase()===String(statement.reference||'').toLowerCase()));
}

function uniqueBankMatches(records,user) {
  const used=new Set(records.filter(record=>record.kind==='reconciliation')
    .flatMap(record=>Array.isArray(record.matchIds)?record.matchIds:record.matchId?[record.matchId]:[]));
  const statements=records.filter(record=>record.kind==='statement'&&record.bank!=='Cash'&&!statementMatched(record,records));
  const books=records.filter(record=>['transaction','receipt'].includes(record.kind)&&!used.has(record.id));
  const key=record=>JSON.stringify([record.bank,record.date,record.direction,record.amount]);
  const group=rows=>{
    const map=new Map();
    for (const record of rows) {
      const k=key(record);
      if (!map.has(k)) map.set(k,[]);
      map.get(k).push(record);
    }
    return map;
  };
  const statementsByKey=group(statements),booksByKey=group(books);
  const links=[];
  for (const [k,matchingStatements] of statementsByKey) {
    const matchingBooks=booksByKey.get(k);
    if (matchingStatements.length!==1||matchingBooks?.length!==1) continue;
    const [statement]=matchingStatements,[book]=matchingBooks;
    links.push({id:randomUUID(),kind:'reconciliation',date:statement.date,valueDate:statement.valueDate||statement.date,
      bank:statement.bank,direction:statement.direction,amount:statement.amount,reference:statement.reference,
      description:book.description||statement.description,projectId:book.projectId||'',projectName:book.projectName||'',
      head:'',matchId:book.id,matchIds:[book.id],statementId:statement.id,categorizedAmount:0,postings:[],
      author:user.email,createdAt:new Date().toISOString(),matchMethod:'Unique exact date, direction and amount'});
  }
  return links;
}

function contraPairs(records) {
  const groups=new Map(),blocked=new Set();
  const transferMemo=record=>/cash\s*(deposit|withdraw)|(?:deposit|withdraw)\w*\s*cash|contra|bank\s*transfer|transfer\s*(?:to|from)\s*(?:cash|bank|idfc)/i
    .test([record.head,record.description,record.reference,record.paymentType].join(' '));
  for (const record of records) {
    if (record.kind!=='reconciliation') continue;
    const links=[record.matchId,...(Array.isArray(record.matchIds)?record.matchIds:[])];
    if (record.bank==='Cash'||record.postings?.length||new Set(links.filter(Boolean)).size>1) {
      for (const id of links) if (id) blocked.add(id);
    }
  }
  for (const record of records) {
    if (record.kind!=='transaction'||record.intercompanyOperationId||record.entryType==='Contra'||!['IDFC','Cash'].includes(record.bank)||
        !['Inflow','Outflow'].includes(record.direction)||!isDate(record.date)||
        !(Number(record.amount)>0)||!Number.isSafeInteger(Number(record.amount))||!transferMemo(record)) continue;
    const direction=record.bank==='IDFC'?record.direction:record.direction==='Inflow'?'Outflow':'Inflow';
    const key=JSON.stringify([record.date,Number(record.amount),direction]);
    if (!groups.has(key)) groups.set(key,{IDFC:[],Cash:[]});
    groups.get(key)[record.bank].push(record);
  }
  return [...groups.values()].flatMap(({IDFC,Cash})=>{
    if (IDFC.length!==1||Cash.length!==1) return [];
    const [bank]=IDFC,[cash]=Cash;
    if (blocked.has(bank.id)||blocked.has(cash.id)||records.some(record=>!/^deleted/.test(record.kind)&&linksTo(record,cash.id))) return [];
    return [{bank,cash}];
  });
}

export async function reviewContraTransfers(_payload,{user,database=db}) {
  requireAccounts(user,{write:true});
  return database.transaction(async tx=>{
    const state=await readAccountsJournal(tx);
    if (state.warnings.length) throw error('Repair unreadable journal records before reviewing transfers.',409);
    const withFingerprint=record=>({...record,fingerprint:accountsTransactionHash_(record)});
    return contraPairs(state.records).map(({bank,cash})=>({bank:withFingerprint(bank),cash:withFingerprint(cash)}));
  },{readOnly:true});
}

export async function convertContraTransfer(p,{user,database=db}) {
  if (![p.bankId,p.cashId,p.bankFingerprint,p.cashFingerprint].every(value=>typeof value==='string'&&value)) {
    throw error('Select a reviewed bank and cash pair.');
  }
  return changeJournal(user,database,async(tx,{entries,records})=>{
    const pair=contraPairs(records).find(({bank,cash})=>bank.id===p.bankId&&cash.id===p.cashId);
    if (!pair||accountsTransactionHash_(pair.bank)!==p.bankFingerprint||accountsTransactionHash_(pair.cash)!==p.cashFingerprint) {
      throw error('The transfer pair changed or is no longer eligible. Review it again.',409);
    }
    const {bank,cash}=pair;
    const incoming=bank.direction==='Inflow';
    const from=incoming?'Cash':bank.bank,to=incoming?bank.bank:'Cash';
    const amount=Number(bank.amount),timestamp=new Date().toISOString();
    const converted={...bank,entryType:'Contra',fromAccount:from,toAccount:to,head:'Cash',paymentMode:'Cash transfer',paymentType:'',
      postings:[{head:to,debit:amount,credit:0},{head:from,debit:0,credit:amount}],
      beneficiary:'',projectId:'',projectName:'',convertedFrom:[bank,cash],updatedAt:timestamp,updatedBy:user.email};
    converted.sourceFingerprint=accountsTransactionFingerprint_(converted);
    const archived={id:cash.id,kind:'convertedTransaction',date:cash.date,postings:[],convertedTo:bank.id,originalRecord:cash};
    await updateEntry(tx,entries.get(bank.id),converted,user.email,'convertContraTransfer');
    await updateEntry(tx,entries.get(cash.id),archived,user.email,'archiveContraTransferCash');
    return {id:bank.id};
  });
}

export async function importDesignTransactions(payload,{user,database=db}) {
  const {rows}=payload;
  if (!Array.isArray(rows)||!rows.length||rows.length>500) throw error('Import 1 to 500 Design transactions.');
  return changeJournal(user,database,async (tx,{records})=>{
    const data={heads:await readAccountsChart(tx),projects:await projects(tx),
      attachments:await proofMetadata(tx,[...new Set(rows.map(row=>String(row?.attachmentId||'')).filter(Boolean))])};
    const current=records.filter(record=>record.kind==='transaction');
    const byId=new Map(records.map(record=>[record.id,record]));
    const fingerprints=new Set(current.map(accountsTransactionFingerprint_));
    const sources=new Map(current.map(record=>[accountsTransactionSourceId_(record),accountsTransactionFingerprint_(record)]).filter(([id])=>id));
    const convertedFingerprints=new Set();
    for (const prior of current.flatMap(record=>Array.isArray(record.convertedFrom)?record.convertedFrom:[])) {
      const fingerprint=accountsTransactionFingerprint_(prior),source=accountsTransactionSourceId_(prior);
      convertedFingerprints.add(fingerprint);
      if (source) sources.set(source,fingerprint);
    }
    const inserted=[];
    let duplicates=0;
    for (const [index,input] of rows.entries()) {
      let row;
      try { row=buildDesignTransaction(input,data,user); }
      catch (cause) { throw error('Import row '+(index+1)+': '+cause.message); }
      const prior=byId.get(row.id);
      if (convertedFingerprints.has(row.sourceFingerprint)) {
        duplicates++;
        continue;
      }
      if (prior&&prior.kind!=='transaction') throw error('Transaction ID already belongs to another record.',409);
      if (prior&&accountsTransactionFingerprint_(prior)!==row.sourceFingerprint) throw error('Transaction ID already exists with different data.',409);
      const source=accountsTransactionSourceId_(row);
      if (source&&sources.has(source)&&sources.get(source)!==row.sourceFingerprint) throw error('Source transaction ID '+row.sourceId+' already exists with different details. Review the file.',409);
      if (prior||fingerprints.has(row.sourceFingerprint)||source&&sources.has(source)) {
        duplicates++;
        continue;
      }
      byId.set(row.id,row);
      fingerprints.add(row.sourceFingerprint);
      if (source) sources.set(source,row.sourceFingerprint);
      inserted.push(row);
    }
    const after=[...records,...inserted];
    const links=payload.autoMatch===true?uniqueBankMatches(after,user):[];
    await insertJournal(tx,[...inserted,...links]);
    const withMatches=[...after,...links];
    return {imported:inserted.length,duplicates,matched:links.length,
      unmatched:after.filter(record=>record.kind==='statement'&&!statementMatched(record,withMatches)).length};
  });
}

export async function deleteDesignTransaction(payload,{user,database=db}) {
  const requested=Array.isArray(payload.transactions)?payload.transactions:[payload];
  if (!requested.length||requested.some(item=>!item?.id)) throw error('Select transactions to delete.');
  return changeJournal(user,database,async (tx,{entries,records})=>{
    const ids=new Set();
    for (const item of requested) {
      const record=entries.get(String(item.id))?.record;
      if (!record) throw error('Transaction not found.',404);
      if (record.kind==='deletedTransaction') continue;
      if(record.intercompanyOperationId)throw error('Linked payments require a coordinated correction.',409);
      if (record.kind!=='transaction') throw error('This entry belongs to a separate Accounts workflow.');
      if (accountsTransactionHash_(record)!==item.expectedFingerprint) throw error('Transaction changed. Refresh before deleting.',409);
      ids.add(record.id);
    }
    const links=records.filter(record=>record.kind==='reconciliation'&&[...ids].some(id=>linksTo(record,id)));
    if (links.some(record=>record.postings?.length)) throw error('This transaction is linked to a posted adjustment. Review it in Banking before deleting.',409);
    const after=(record,kind)=>({id:record.id,kind,date:record.date,postings:[],deletedBy:user.email,
      deletedAt:new Date().toISOString(),originalRecord:record});
    for (const id of ids) {
      const entry=entries.get(id);
      await updateEntry(tx,entry,after(entry.record,'deletedTransaction'),user.email,'deleteTransaction');
    }
    for (const link of links) {
      await updateEntry(tx,entries.get(link.id),after(link,'deletedReconciliation'),user.email,'removeTransactionReconciliation');
    }
    return {deleted:true,count:ids.size,unmatched:links.length};
  });
}

async function entryContext(tx,records) {
  const people=await tx.rows("SELECT cells FROM enlighten_operational.people WHERE coalesce(cells->>'userId','')<>''");
  return {records,heads:await readAccountsChart(tx),projects:await projects(tx),employees:people.map(row=>row.cells)
    .filter(person=>active(person.active)).map(person=>({id:String(person.userId),name:person.name,role:person.role||person.designation||''}))};
}

function validateEntry(build) {
  try {return build();} catch(cause) {throw error(cause.message);}
}

export async function saveAccounts(payload,{user,database=db,payrollVerified=true}) {
  return changeJournal(user,database,async (tx,{entries,records})=>{
    const data=await entryContext(tx,records);
    let input=payload;
    if(payload.kind==='payroll'&&!payload.isEdit&&!entries.has(String(payload.id))){
      if(!payrollVerified)throw error('Payroll attendance sources are unavailable for posting.',409);
      const review=await payrollAttendanceReview(tx,String(payload.employeeId||''),String(payload.date||'').slice(0,7));
      if(review?.status!=='finalized')throw error('Finalize the monthly attendance review before posting payroll.',409);
      const summary=await preparePayrollMonth(tx,payload,{machineVerified:payrollVerified,review});
      if(summary.blockers.length)throw error(summary.blockers[0],409);
      if(!payload.payrollVersion||payload.payrollVersion!==summary.version)throw error('Payroll has changed. Reload the attendance and review before posting.',409);
      const employee=data.employees.find(person=>person.id===String(payload.employeeId));
      input={...payload,...summary.salary, id:payload.id, kind:'payroll', date:payload.date,
        payslip:{...summary.salary?.payslipProfile,designation:employee?.role||'',
          issuedOn:new Date(Date.now()+330*60000).toISOString().slice(0,10),workingHours:summary.working*summary.dayHours},
        working:summary.working,present:summary.present,leave:summary.leave,hours:summary.hours,dayHours:summary.dayHours,
        attendanceSummary:{lateMinutes:summary.lateMinutes, overtimeRemarks:summary.overtimeRemarks, version:summary.version, sources:review.sources, finalizedAt:review.reviewedAt, finalizedBy:review.reviewedBy}};
    }
    const existing=entries.get(String(payload.id))?.record;
    if(existing?.intercompanyOperationId)throw error('Linked payments require a coordinated correction.',409);
    async function signedContractDetails(projectId){
      const [signed]=await tx.rows(
        "SELECT contract FROM enlighten_operational.project_contracts WHERE project_id=$1 AND contract->>'status'='Signed'",
        [String(projectId)]);
      return signed?{contractReference:signed.contract.contractNumber,contractSignedDate:signed.contract.signedDate}:{};
    }
    if(!existing&&payload.kind==='invoice'&&payload.projectId){
      input={...input,...await signedContractDetails(payload.projectId)};
    }

    const sourceId=String(existing?.sourceArchiveId||payload.sourceArchiveId||'');
    const inheritedEstimateSource=payload.isEdit===true&&existing?.generatedFromReceiptId&&
      existing?.sourceArchiveId===sourceId&&payload.documentType!=='Proforma Invoice';
    if(sourceId&&payload.kind==='invoice'&&!inheritedEstimateSource){
      if(!/^[a-f0-9]{64}$/.test(sourceId)||payload.documentType!=='Proforma Invoice')throw error('Imported documents must be prepared as estimates.',400);
      const [source]=await tx.rows("SELECT pages,source_paths AS sources FROM enlighten_operational.business_document_archive WHERE kind='invoice' AND id=$1",[sourceId]);
      if(!source||!isEnlightenInvoice(source))throw error('The imported estimate source is unavailable.',404);
      if(records.some(row=>row.sourceArchiveId===sourceId&&row.documentType==='Proforma Invoice'&&row.id!==payload.id))throw error('An estimate is already linked to this source.',409);
    }
    const {record,generatedInvoice,unchanged}=validateEntry(()=>buildAccountsEntry(input,data,user));
    if(!unchanged&&record.kind==='purchaseOrder'){
      const attachments=await proofMetadata(tx,[record.attachmentId]);
      const attachment=attachments.get(record.attachmentId);
      if(!attachment||attachment.transactionId!==record.id||attachment.author!==user.email){
        throw error('Upload the purchase order for this record before saving.',400);
      }
    }

    if(sourceId&&record.kind==='invoice')record.sourceArchiveId=sourceId;
    if (unchanged) return record;
    if(generatedInvoice?.projectId){
      Object.assign(generatedInvoice,await signedContractDetails(generatedInvoice.projectId));
    }
    if (payload.isEdit) await updateEntry(tx,entries.get(record.id),record,user.email,'editAccountsEntry');
    else {
      if (generatedInvoice&&entries.has(generatedInvoice.id)) throw error('Generated invoice ID is already in use.',409);
      await insertJournal(tx,generatedInvoice?[generatedInvoice,record]:[record]);
    }
    await recordAccountsTaskActivity(tx,user,generatedInvoice?[generatedInvoice,record]:[record],records);
    return record;
  });
}

export async function importAccountsStatement(payload,{user,database=db}) {
  return changeJournal(user,database,async (tx,{records})=>{
    const data=await entryContext(tx,records);
    const {rows,links,all}=validateEntry(()=>buildStatementImport(payload,data,user));
    await insertJournal(tx,all);
    return {records:rows,imported:rows.length,duplicates:payload.rows.length-rows.length,matched:links.length};
  });
}
