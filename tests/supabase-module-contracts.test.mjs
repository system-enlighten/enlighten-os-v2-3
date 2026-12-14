import assert from 'node:assert/strict';
import {test} from 'node:test';
import {deleteAccountsInvoice,deleteAccountsParty,deleteAccountsReceipt,editDesignTransaction,saveAccounts,saveAccountsParty} from '../server/accounts-journal.js';
import {accountsTransactionHash_} from '../server/accounts-transaction-rules.js';
import {getLinearApplicationLayout,saveLinearApplicationLayout,saveLinearProductLink} from '../server/linear-applications.js';
import {importPayrollMachineAttendance,readPayrollMachineAttendance} from '../server/payroll.js';
import {getTechnicalTable,saveTechnicalTable} from '../server/technical-tables.js';
import {listExecutionVisits} from '../server/project-visits.js';
import {getProjectDiary} from '../server/project-diary.js';
import {createDriveAttachments,isDriveConfigured,projectsDriveRoot,getAccountsTransactionAttachment,getTechnicalProjectImage,uploadAccountsTransactionAttachment} from '../server/drive-attachments.js';

test('Drive failures expose only safe classifications for token, request and upstream errors',async()=>{
  const file='test-file-id';
  const privateDetail=new Error('private upstream detail');
  const tokenFailure=createDriveAttachments({getToken:async()=>{throw privateDetail;}});
  const transportFailure=createDriveAttachments({getToken:async()=>'token',request:async()=>{throw privateDetail;}});
  const denied=createDriveAttachments({getToken:async()=>'token',request:async()=>new Response('private upstream detail',{status:403})});
  for (const [drive,code] of [[tokenFailure,'DRIVE_AUTH_FAILED'],[transportFailure,'DRIVE_TRANSPORT_FAILED'],[denied,'DRIVE_HTTP_403']]) {
    await assert.rejects(drive.metadata(file),error=>error.code===code&&!error.message.includes('private')&&!error.cause);
  }
});

test('Drive token exchange preserves only recognized OAuth and network diagnostics',async()=>{
  const cases=[
    [{response:{status:400,data:{error:'invalid_grant',error_description:'private'}}},'DRIVE_OAUTH_INVALID_GRANT'],
    [{response:{status:401,data:{error:'invalid_client'}}},'DRIVE_OAUTH_INVALID_CLIENT'],
    [{response:{status:400,data:{error:'unauthorized_client'}}},'DRIVE_OAUTH_UNAUTHORIZED_CLIENT'],
    [{cause:{code:'ENOTFOUND'}},'DRIVE_OAUTH_NETWORK_FAILURE'],
    [{response:{status:400,data:{error:'PRIVATE_TOKEN'}}},'DRIVE_OAUTH_HTTP_400']
  ];
  for (const [upstream,expected] of cases) {
    const drive=createDriveAttachments({getToken:async()=>{throw upstream;},request:async()=>assert.fail('Drive request followed failed token exchange')});
    await assert.rejects(drive.metadata('fixture-id'),error=>error.code===expected&&!error.cause&&!error.message.includes('private'));
  }
});

test('Preview Drive mutations reject targets outside the test root',async()=>{
  const env={VERCEL_ENV:'preview',SUPABASE_PREVIEW_DRIVE_ROOT_ID:'preview-root',GOOGLE_DRIVE_FOLDER_ID:'preview-root'};
  const mutations=[];
  const drive=createDriveAttachments({env,getToken:async()=>'token',request:async(url,options)=>{
    if (options.method) {
      mutations.push(options.method);
      return Response.json({id:'created-fixture'});
    }
    const id=new URL(url).pathname.split('/').pop();
    return Response.json({id,parents:id==='fixture-folder'?['preview-root']:[]});
  }});
  await assert.rejects(drive.trash('outside-file'),{statusCode:403});
  await assert.rejects(drive.move('fixture-folder',{add:['outside-folder']}),{statusCode:403});
  await assert.rejects(drive.spreadsheetBatch('outside-sheet',[]),{statusCode:403});
  assert.deepEqual(mutations,[]);
  await drive.createFolder('fixture-folder','Disposable');
  assert.deepEqual(mutations,['POST']);
});

const accounts = {authorized:true,active:true,userId:'accounts-user',email:'accounts@example.test',appAccess:'User',departmentKey:'accounts'};
const admin = {...accounts,appAccess:'Admin'};
const viewer = {...accounts,appAccess:'Viewer'};

function journalDatabase(records) {
  const writes=[];
  const database={
    transaction: work=>work({
      async rows(sql) {
        if (sql.includes('accounts_journal')) return records.map((record,index)=>({
          record_id:index+1, cells:{'Record ID':record.id,'Record type':record.kind,'Record JSON':JSON.stringify(record)}
        }));
        if (sql.includes('enlighten_operational.projects')) return [{cells:{projectId:'project-1',projectName:'Test project'}}];
        return [];
      },
      async query(sql,parameters) {if (!sql.startsWith('LOCK')) writes.push({sql,parameters});}
    })
  };
  return {database,writes};
}

test('a posted payslip can recover an advance only before disbursement', async()=>{
  const run={id:'payroll-fixture-01',kind:'payroll',employeeId:'employee-01',employee:'Example Employee',
    date:'2026-11-30',amount:1925000,advance:0,deductions:50000,earned:1975000,
    author:accounts.email,payslip:{designation:'Designer'},attendanceSummary:{version:'finalized'}};
  const advance={id:'advance-fixture-01',kind:'transaction',employeeId:run.employeeId,
    postings:[{head:'Employee Advances',debit:250000,credit:0}]};
  const open=journalDatabase([run,advance]);
  const payload={id:run.id,date:run.date,kind:'payroll',isEdit:true,expectedAdvance:0,advance:'2000.00'};
  const saved=await saveAccounts(payload,{user:accounts,database:open.database,payrollVerified:false});
  assert.equal(saved.amount,1725000);
  assert.equal(saved.advance,200000);
  assert.deepEqual(saved.attendanceSummary,run.attendanceSummary);
  assert.deepEqual(saved.payslip,run.payslip);
  assert.equal(saved.author,run.author);
  assert.deepEqual(Object.fromEntries(saved.postings.filter(row=>row.credit).map(row=>[row.head,row.credit])),{
    'Payroll Payable':1725000,'Employee Advances':200000,'Payroll Deductions Payable':50000
  });
  assert.equal(saved.postings.reduce((net,row)=>net+row.debit-row.credit,0),0);
  assert.ok(open.writes.some(write=>write.sql.includes('accounts_journal_history')));
  await assert.rejects(saveAccounts({...payload,advance:'3000.00'},{user:accounts,database:open.database}),/advance balance/);
  await assert.rejects(saveAccounts(payload,{user:viewer,database:open.database}),{statusCode:403});
  const updated=journalDatabase([saved,advance]);
  await assert.rejects(saveAccounts(payload,{user:accounts,database:updated.database}),/payslip has changed/);
  const disburse={id:'salary-disbursement-01',kind:'transaction',date:'2026-12-09',head:'Payroll Payable',
    direction:'Outflow',bank:'IDFC',payrollId:run.id,amount:'19250.00'};
  await assert.rejects(saveAccounts(disburse,{user:accounts,database:updated.database}),/Net pay has changed/);
  const payment=await saveAccounts({...disburse,amount:'17250.00'},{user:accounts,database:updated.database});
  assert.equal(payment.payrollId,run.id);
  for(const paid of [payment,{...payment,payrollId:undefined,beneficiary:run.employee,
    reference:'SALARY-2026-11-EXAMPLE',amount:100000}]){
    const closed=journalDatabase([saved,advance,paid]);
    await assert.rejects(saveAccounts({...payload,expectedAdvance:200000},{user:accounts,database:closed.database}),
      /salary has already been disbursed/);
    assert.deepEqual(closed.writes,[]);
  }
});

test('invoice deletion preserves numbering and audit and refuses dependent receipts', async ()=>{
  const invoice={id:'invoice-1',kind:'invoice',number:'E-IN-26-27-001',date:'2026-11-04',postings:[{head:'Receivable',debit:100,credit:0}]};
  const linked=journalDatabase([invoice,{id:'receipt',kind:'receipt',invoiceId:invoice.id}]);
  await assert.rejects(deleteAccountsInvoice({id:invoice.id},{user:accounts,database:linked.database}),{statusCode:409});
  assert.equal(linked.writes.length,0);
  const standalone=journalDatabase([invoice]);
  assert.deepEqual(await deleteAccountsInvoice({id:invoice.id},{user:accounts,database:standalone.database}),{deleted:true,id:invoice.id});
  const after=JSON.parse(JSON.parse(standalone.writes[0].parameters[0])['Record JSON']);
  assert.equal(after.number,invoice.number);
  assert.deepEqual(after.originalRecord,invoice);
  assert.deepEqual(after.postings,[]);
  assert.match(standalone.writes[1].sql,/accounts_journal_history/);
});

test('saved estimate deletion preserves the estimate number and blocks linked invoices and payments',async()=>{
  const estimate={id:'estimate-1',kind:'invoice',documentType:'Proforma Invoice',number:'E-PI-23-24-001',
    date:'2023-08-07',sourceArchiveId:'archive-source',postings:[]};
  for (const linked of [{kind:'receipt',proformaId:estimate.id},
    {kind:'invoice',proformaId:estimate.id},{kind:'legacyInvoice',id:estimate.id+'-INVOICE'},
    {kind:'invoiceDispatch',sentInvoiceId:estimate.id}]) {
    const state=journalDatabase([estimate,{id:'dependent',...linked}]);
    await assert.rejects(deleteAccountsInvoice({id:estimate.id},{user:accounts,database:state.database}),{statusCode:409});
    assert.deepEqual(state.writes,[]);
  }
  const state=journalDatabase([estimate]);
  await assert.rejects(deleteAccountsInvoice({id:estimate.id},{user:viewer,database:state.database}),{statusCode:403});
  assert.deepEqual(await deleteAccountsInvoice({id:estimate.id},{user:accounts,database:state.database}),{deleted:true,id:estimate.id});
  const record=JSON.parse(JSON.parse(state.writes[0].parameters[0])['Record JSON']);
  assert.equal(record.kind,'deletedInvoice');
  assert.deepEqual(record.originalRecord,estimate);
  assert.equal(record.number,estimate.number);
  assert.match(state.writes[1].sql,/accounts_journal_history/);
});

test('invoice receipt deletion preserves the issued invoice and leaves an audit record',async()=>{
 const invoice={id:'invoice-test-001',kind:'invoice',generatedFromReceiptId:'receipt-test-001'};
 const receipt={id:invoice.generatedFromReceiptId,kind:'receipt',invoiceId:invoice.id,date:'2026-12-11',bank:'IDFC',
  amount:100000,postings:[{head:'IDFC',debit:100000,credit:0}]};
 const state=journalDatabase([invoice,receipt]);
 await assert.rejects(deleteAccountsReceipt({id:receipt.id},{user:viewer,database:state.database}),{statusCode:403});
 await assert.rejects(deleteAccountsReceipt({id:invoice.id},{user:accounts,database:state.database}),{statusCode:400});
 for(const match of [{matchId:receipt.id},{matchIds:[receipt.id]}]){
  const linked=journalDatabase([invoice,receipt,{id:'bank-match',kind:'reconciliation',...match}]);
  await assert.rejects(deleteAccountsReceipt({id:receipt.id},{user:accounts,database:linked.database}),{statusCode:409});
  assert.equal(linked.writes.length,0);
 }
 assert.deepEqual(await deleteAccountsReceipt({id:receipt.id},{user:accounts,database:state.database}),{deleted:true,id:receipt.id});
 const after=JSON.parse(JSON.parse(state.writes[0].parameters[0])['Record JSON']);
 assert.equal(after.kind,'deletedReceipt');
 assert.equal(state.writes[0].parameters[1],2);
 assert.deepEqual(after.postings,[]);
 assert.deepEqual(after.originalRecord,receipt);
 assert.equal(state.writes[1].parameters[1],'deleteInvoiceReceipt');
 const retry=journalDatabase([invoice,after]);
 assert.deepEqual(await deleteAccountsReceipt({id:receipt.id},{user:accounts,database:retry.database}),{deleted:true,id:receipt.id});
 assert.deepEqual(retry.writes,[]);
});

test('a reopened invoice issued from an archived estimate can be edited',async()=>{
 const invoice={id:'generated-invoice-01',kind:'invoice',documentType:'Invoice',number:'E-IN-26-27-1202',
  author:accounts.email,date:'2026-12-11',generatedFromReceiptId:'receipt-deleted-1',proformaId:'estimate-tested-1',
  sourceArchiveId:'a'.repeat(64)};
 const deleted={id:invoice.generatedFromReceiptId,kind:'deletedReceipt'};
 const state=journalDatabase([invoice,deleted]);
 const saved=await saveAccounts({id:invoice.id,kind:'invoice',isEdit:true,projectId:'project-1',documentType:'Invoice',
  date:invoice.date,dueDate:invoice.date,client:'Sample client',address:'Sample address',
  items:[{description:'Design',quantity:1,rate:'1000.00'}]},{user:accounts,database:state.database});
 assert.equal(saved.sourceArchiveId,invoice.sourceArchiveId);
 assert.equal(saved.number,invoice.number);
 assert.equal(saved.proformaId,invoice.proformaId);
});

test('removing an Accounts party preserves its journal row and linked transactions',async()=>{
  const profile={id:'party-1',kind:'partyProfile',name:'Fixture party',date:'2026-11-04',postings:[]};
  const linked={id:'transaction-1',kind:'transaction',beneficiary:profile.name};
  const {database,writes}=journalDatabase([profile,linked]);
  await assert.rejects(deleteAccountsParty({id:profile.id},{user:viewer,database}),{statusCode:403});
  await assert.rejects(deleteAccountsParty({id:linked.id},{user:accounts,database}),{statusCode:409});
  assert.deepEqual(await deleteAccountsParty({id:profile.id},{user:accounts,database}),{deleted:true,id:profile.id});
  assert.equal(writes.length,2);
  assert.equal(writes[0].parameters[1],1);
  const archived=JSON.parse(JSON.parse(writes[0].parameters[0])['Record JSON']);
  assert.equal(archived.kind,'deletedPartyProfile');
  assert.equal(archived.name,profile.name);
  assert.deepEqual(JSON.parse(writes[1].parameters[3]),profile);
  const retry=journalDatabase([archived,linked]);
  assert.deepEqual(await deleteAccountsParty({id:profile.id},{user:accounts,database:retry.database}),{deleted:true,id:profile.id});
  assert.deepEqual(retry.writes,[]);
});

test('saving an Accounts party enforces alias uniqueness and preserves its identity',async()=>{
  const prior={id:'party-1',kind:'partyProfile',name:'Fixture',aliases:['Old alias'],date:'2026-11-04',author:'original@example.test'};
  const {database,writes}=journalDatabase([prior]);
  const payload={name:'Other',aliases:[' old   ALIAS ']};
  await assert.rejects(saveAccountsParty(payload,{user:viewer,database}),{statusCode:403});
  await assert.rejects(saveAccountsParty(payload,{user:accounts,database}),{statusCode:409});
  await assert.rejects(saveAccountsParty({...payload,id:'missing'},{user:accounts,database}),{statusCode:404});
  assert.equal(writes.length,0);
  const saved=await saveAccountsParty({...payload,id:prior.id,name:' Renamed '},{user:accounts,database});
  assert.equal(saved.id,prior.id);
  assert.equal(saved.author,prior.author);
  assert.equal(saved.date,prior.date);
  assert.equal(saved.name,'Renamed');
  assert.deepEqual(saved.aliases,['old   ALIAS']);
  assert.equal(writes[1].parameters[1],'editPartyProfile');
  const created=await saveAccountsParty({name:'Unique',aliases:['Different','Different']},{user:accounts,database});
  assert.deepEqual(created.aliases,['Different']);
  assert.match(writes[2].sql,/INSERT INTO enlighten_operational.accounts_journal/);
});

test('transaction edits rebuild balanced postings and reject stale or reconciled changes', async ()=>{
  const prior={id:'transaction-0001',kind:'transaction',date:'2026-11-04',projectId:'project-1',
    bank:'IDFC',direction:'Outflow',head:'Studio Overheads',amount:1500,paymentMode:'NEFT',author:'original@example.test'};
  const row={...prior,amount:'16.50'};
  const expectedFingerprint=accountsTransactionHash_(prior);
  const linked=journalDatabase([prior,{id:'match',kind:'reconciliation',matchIds:[prior.id]}]);
  await assert.rejects(editDesignTransaction({row,expectedFingerprint},{user:accounts,database:linked.database}),{statusCode:409});
  assert.equal(linked.writes.length,0);
  const open=journalDatabase([prior]);
  await assert.rejects(editDesignTransaction({row,expectedFingerprint:'stale'},{user:accounts,database:open.database}),{statusCode:409});
  await editDesignTransaction({row,expectedFingerprint},{user:accounts,database:open.database});
  const updated=JSON.parse(JSON.parse(open.writes[0].parameters[0])['Record JSON']);
  assert.equal(updated.projectId,prior.projectId);
  assert.equal(updated.author,prior.author);
  assert.deepEqual(updated.postings,[{head:'Studio Overheads',debit:1650,credit:0},{head:'IDFC',debit:0,credit:1650}]);
});

test('linear layout starts empty and uses optimistic versioning and admin writes', async ()=>{
  const empty=await getLinearApplicationLayout({}, {user:viewer,database:{one:async()=>null}});
  assert.deepEqual(empty,{version:0,deleted:[],references:{},images:{},order:[],customApplications:[],variantIcons:{},variantCodes:{}});
  const payload={expectedVersion:1,deleted:['first:1'],references:{'first:0':['second:0']},images:{},
    order:['second:0','custom-1'],customApplications:[{id:'custom-1',caption:'Cove',code:'LP1-C',url:'https://drive.google.com/thumbnail?id=custom'}],
    variantIcons:{'second:0':{side:'https://drive.google.com/thumbnail?id=example'}},variantCodes:{'second:0':{side:'LP1-B'}}};
  let writes=0;
  const database={async one(sql,values) {assert.match(sql,/version=\$3/);assert.equal(values[2],1);return writes++?null:{version:2};}};
  await assert.rejects(saveLinearApplicationLayout(payload,{user:viewer,database}),{statusCode:403});
  const result=await saveLinearApplicationLayout(payload,{user:admin,database});
  assert.equal(result.version,2);
  assert.deepEqual(result.variantIcons,payload.variantIcons);
  assert.deepEqual(result.variantCodes,payload.variantCodes);
  assert.deepEqual(result.order,payload.order);
  assert.deepEqual(result.customApplications,payload.customApplications);
  await assert.rejects(saveLinearApplicationLayout(payload,{user:admin,database}),{statusCode:409});
});

test('linear product association requires the selected fitting to contain the product', async ()=>{
  const payload={applicationId:'linear',referenceKey:'LP1:3',fittingId:'fitting',productId:'product'};
  const database={transaction:work=>work({async rows(sql,values) {
    if (sql.includes('technical_fittings')) return [{cells:{dataJson:JSON.stringify({products:[{id:'product'}]})}}];
    assert.match(sql,/ON CONFLICT \(application_id,reference_key\)/);
    assert.deepEqual(values,['linear','LP1:3','fitting','product',admin.email]);
    return [payload];
  }})};
  assert.deepEqual(await saveLinearProductLink(payload,{user:admin,database}),payload);
  await assert.rejects(saveLinearProductLink({...payload,productId:'unrelated'},{user:admin,database}),{statusCode:400});
});

test('payroll reads respect Accounts access and imports validate and deduplicate employee days', async ()=>{
  const punch={employeeId:'employee',date:'2026-11-04',checkIn:'09:00',checkOut:'17:30'};
  const reader={async rows(sql,args) {assert.match(sql,/payroll_machine_attendance/);assert.deepEqual(args,[2026]);return [punch];}};
  assert.deepEqual(await readPayrollMachineAttendance({year:'2026'},{user:viewer,database:reader}),[punch]);
  await assert.rejects(readPayrollMachineAttendance({year:'2026'},{user:{...viewer,departmentKey:'studio'},database:reader}),{statusCode:403});
  const database={transaction:work=>work({
    rows:async sql=>sql.includes('to_regclass')?[{relation:'payroll_machine_attendance'}]:[{cells:{userId:'employee',active:true}}],
    async query(sql,args) {
      assert.match(sql,/IS DISTINCT FROM/);
      assert.deepEqual(JSON.parse(args[0]),[punch]);
      return {rowCount:1};
    }
  })};
  assert.deepEqual(await importPayrollMachineAttendance({rows:[punch,punch]},{user:accounts,database}),{saved:1});
  await assert.rejects(importPayrollMachineAttendance({rows:[punch,{...punch,checkIn:'10:00'}]},{user:accounts,database}),{statusCode:400});
  await assert.rejects(importPayrollMachineAttendance({rows:[punch]},{user:viewer,database}),{statusCode:403});
});

test('technical table reads use the stored project and writes reject stale versions', async ()=>{
  const projectId='project-1';
  const table={tableId:'TECH-000001',projectId,activeVersion:'current'};
  const data=[['A1',...Array(13).fill('')]];
  const user={...accounts,projectRoles:{[projectId]:'User'}};
  let writes=0;
  const database={transaction:work=>work({
    async rows(sql,values) {
      if (sql.includes('technical_tables')) return [{record_id:1,cells:table}];
      if (sql.includes('technical_table_chunks')) return [{cells:{chunkIndex:0,text:'b64:'+Buffer.from(JSON.stringify(data)).toString('base64')}}];
      assert.deepEqual(values,[projectId]);
      return [{}];
    },
    async query(sql) {if (!sql.startsWith('LOCK')) writes++;}
  })};
  assert.deepEqual((await getTechnicalTable({tableId:table.tableId},{user,database})).rows,data);
  await assert.rejects(getTechnicalTable({tableId:table.tableId,projectId:'another'},{user:{...user,projectRoles:{another:'User'}},database}),{statusCode:403});
  const payload={tableId:table.tableId,projectId,rows:data,expectedVersion:'stale'};
  await assert.rejects(saveTechnicalTable(payload,{user,database}),{statusCode:409});
  assert.equal(writes,0);
  const result=await saveTechnicalTable({...payload,expectedVersion:'current'},{user,database});
  assert.notEqual(result.activeVersion,'current');
  assert.equal(writes,2);
});

test('execution visits join only the latest matching pending meeting', async ()=>{
  const projectId='project-1';
  const visit={projectId,visitPlanId:'visit',scheduledDate:'2026-11-04T00:00:00'};
  const base={visitPlanId:'visit',date:'2026-11-04',active:true};
  const meetings=[
    {...base,id:'prior',updatedAt:'2026-11-01'},
    {...base,id:'pending',updatedAt:'2026-11-02'},
    {...base,id:'already-held',updatedAt:'2026-11-03',happened:true},
    {...base,id:'deleted',updatedAt:'2026-11-04',active:false}
  ];
  const user={...accounts,projectRoles:{[projectId]:'User'}};
  const database={transaction:work=>work({async rows(sql,params) {
    assert.deepEqual(params,[projectId]);
    if (sql.includes('project_meetings')) return meetings.map(cells=>({cells}));
    if (sql.includes('execution_visits')) return [{cells:visit}];
    return [{}];
  }})};
  const [result]=await listExecutionVisits({projectId},{user,database});
  assert.equal(result.scheduledDate,'2026-11-04');
  assert.equal(result.scheduledMeeting.id,'pending');
  await assert.rejects(listExecutionVisits({projectId:'outside'},{user,database}),{statusCode:403});
});

test('Drive upload uses the configured folder and a bounded binary response', async ()=>{
  const calls=[];
  const drive=createDriveAttachments({getToken:async()=>'test-token',request:async(url,options)=>{
    calls.push({url,options});
    assert.equal(options.headers.Authorization,'Bearer test-token');
    if (options.method==='POST') return Response.json({id:'test-file-id'});
    if (url.includes('alt=media')) return new Response('attachment');
    return Response.json({id:'test-file-id',size:'10',trashed:false});
  }});
  assert.deepEqual(await drive.upload('test-folder-id',{name:'image.png',mimeType:'image/png',bytes:Buffer.from('attachment')}),{id:'test-file-id'});
  assert.match(calls[0].options.body.toString(),/"parents":\["test-folder-id"\]/);
  assert.equal((await drive.download('test-file-id')).toString(),'attachment');
});

test('technical images require an authorized project and a file inside its Drive folder', async ()=>{
  const projectId='project-1';
  const user={...viewer,projectRoles:{[projectId]:'User'}};
  const database={rows:async()=>[{cells:{projectId,driveFolderId:'project-folder'}}]};
  let reads=0;
  const file={id:'drive-image',mimeType:'image/png'};
  const files={
    async metadata() {reads++;return file;},
    async within(info,folder) {assert.equal(info,file);assert.equal(folder,'project-folder');return false;},
    async download() {assert.fail('Files outside the project must not be downloaded');}
  };
  await assert.rejects(getTechnicalProjectImage({projectId:'private',fileId:'drive-image'},{user,database,files}),{statusCode:403});
  assert.equal(reads,0);
  await assert.rejects(getTechnicalProjectImage({projectId,fileId:'drive-image'},{user,database,files}),{statusCode:403});
  assert.equal(reads,1);
});

test('Accounts attachment authorization precedes Drive access and metadata failures clean up the file', async ()=>{
  const proof={transactionId:'transaction-demo',name:'bill.pdf',base64:Buffer.from('pdf bytes').toString('base64')};
  const calls=[];
  const files={
    async upload(folder,input) {calls.push(['upload',folder,input.name]);return {id:'drive-file'};},
    async trash(id) {calls.push(['trash',id]);},
    async download() {assert.fail('No active transaction owns this file');}
  };
  const database={
    async query() {throw Error('metadata failed');},
    async one() {return {file_id:'drive-file',name:'bill.pdf',mime_type:'application/pdf'};},
    async rows() {return [{record:JSON.stringify({id:'other'})}];}
  };
  await assert.rejects(uploadAccountsTransactionAttachment(proof,{user:viewer,database,files}),{statusCode:403});
  assert.deepEqual(calls,[]);
  const env={ACCOUNTS_TRANSACTION_ATTACHMENTS_FOLDER_ID:'test-folder'};
  await assert.rejects(uploadAccountsTransactionAttachment(proof,{user:accounts,database,files,env}),/metadata failed/);
  assert.deepEqual(calls,[['upload','test-folder','bill.pdf'],['trash','drive-file']]);
  await assert.rejects(getAccountsTransactionAttachment({attachmentId:'proof'},{user:accounts,database,files}),{statusCode:404});
});

test('a diary invitation exposes the invited meeting without granting project workflow access', async ()=>{
  const invited={...viewer,name:'Preview User',projectRoles:{}};
  const projectId='private-project';
  const data={
    projects:[{projectId,projectName:'Private'}],
    project_meetings:[
      {id:'invited',projectId,participants:'Preview User',active:true,date:'2026-11-04'},
      {id:'private',projectId,participants:'Another Person',active:true,date:'2026-11-05'}
    ],
    diary_entries:[{entryId:'meeting:invited',projectId,summary:'Invited notes'},{entryId:'meeting:private',projectId,summary:'Private notes'}]
  };
  const database={transaction:work=>work({
    async rows(sql) {
      const table=sql.match(/enlighten_operational\."(\w+)"/)?.[1];
      assert.ok(table);
      return (data[table]||[]).map(cells=>({cells}));
    }
  })};
  const result=await getProjectDiary({projectId},{user:invited,database});
  assert.deepEqual(result.meetings.map(row=>row.id),['invited']);
  assert.equal(result.timeline[0].detail.summary,'Invited notes');
  assert.equal(result.timeline[0].canOpenWorkflow,false);
  assert.equal(result.timeline[0].canManageMomTasks,false);
});

test('the Preview Drive variables enable OAuth and supply the project root fallback',()=>{
  const env={GOOGLE_DRIVE_CLIENT_ID:'fixture-id',GOOGLE_DRIVE_CLIENT_SECRET:'fixture-secret',
    GOOGLE_DRIVE_REFRESH_TOKEN:'fixture-token',GOOGLE_DRIVE_FOLDER_ID:'preview-root'};
  assert.equal(isDriveConfigured(env),true);
  assert.equal(isDriveConfigured({...env,GOOGLE_DRIVE_REFRESH_TOKEN:''}),false);
  assert.equal(projectsDriveRoot(env),'preview-root');
  assert.equal(projectsDriveRoot({...env,PROJECTS_DRIVE_ROOT_FOLDER_ID:'configured-root'}),'configured-root');
});
