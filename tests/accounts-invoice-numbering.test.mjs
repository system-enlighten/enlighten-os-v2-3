import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
import {bankBookEntries,receiptBookDetails} from '../src/reconciliation.mjs';
import {buildAccountsEntry} from '../server/accounts-entry-rules.js';

const user={email:'accounts@example.test'};
const now=Date.parse('2026-12-31T19:00:00Z'); // 1 January in India
const issueDate='2027-01-01';
const project={id:'project-one',name:'Test project'};
const invoiceDetails={kind:'invoice',documentType:'Invoice',projectId:project.id,client:'Test client',
 address:'Test address',items:[{description:'Design',quantity:1,rate:'1000.00'}]};
const estimate={...invoiceDetails,id:'estimate-0001',kind:'invoice',documentType:'Proforma Invoice',date:'2026-11-01',
 amount:100000,items:[{description:'Design',quantity:1,rate:100000,amount:100000}],projectName:project.name};
const imported={id:'imported-0001',kind:'legacyInvoice',date:'2026-12-09',amount:50000,
 sourceNumber:'E-IN-26-27-1204',projectName:project.name,client:estimate.client};
const context=records=>({records,projects:[project],heads:[['IDFC'],['Accounts Receivable'],['Design Fees']]});
const build=(payload,records)=>buildAccountsEntry(payload,context(records),user,{now});
const receipt={id:'receipt-00001',kind:'receipt',invoiceId:estimate.id,date:'2026-12-02',amount:'200.00',
 bank:'IDFC',reference:'BANK-123'};

test('invoice numbers use the Indian financial year and the highest reserved number for each calendar month',()=>{
 const records=[imported,
  {kind:'invoice',number:'E-IN-26-27-999'},
  {kind:'deletedInvoice',originalRecord:{number:'E-IN-26-27-1206'}},
  {kind:'invoice',number:'E-IN-26-27-1109'}];
 const next=(date,rows=records,other={})=>build({...invoiceDetails,id:'invoice-00001',date,...other},rows).record.number;
 assert.equal(next('2026-12-09'),'E-IN-26-27-1207');
 assert.equal(next('2027-01-01'),'E-IN-26-27-0101');
 assert.equal(next('2027-04-01'),'E-IN-27-28-0401');
 assert.equal(next('2026-12-09',records,{documentType:'Bill of Supply'}),'E-IN-26-27-1207');
 assert.equal(next('2026-12-09',[{number:'E-PI-26-27-014'}],{documentType:'Proforma Invoice'}),'E-PI-26-27-015');
 assert.throws(()=>next('2026-12-09',[{sourceNumber:'E-IN-26-27-1299'}]),/reached 99/);
 assert.equal(imported.sourceNumber,'E-IN-26-27-1204');
});

test('an earlier receipt can be allocated to the imported invoice without issuing a second invoice',()=>{
 const records=[estimate,imported];
 assert.throws(()=>build(receipt,records),/Choose an existing invoice or confirm/);
 const payload={...receipt,receiptInvoiceChoice:imported.id};
 const result=build(payload,records);
 assert.equal(result.generatedInvoice,null);
 assert.equal(result.record.date,receipt.date);
 assert.equal(result.record.invoiceId,imported.id);
 assert.equal(result.record.proformaId,estimate.id);
 assert.equal(result.record.generatedInvoiceId,undefined);
 assert.deepEqual(result.record.postings,[
   {head:'IDFC',debit:20000,credit:0},{head:'Accounts Receivable',debit:0,credit:20000}
 ]);
 assert.equal(build(payload,[...records,result.record]).unchanged,true);
 assert.throws(()=>build({...payload,id:'receipt-00002',reference:'BANK-124',amount:'301.00'},
   [...records,result.record]),/outstanding balance/);
 assert.throws(()=>build(payload,[estimate,{...imported,projectName:'Another project'}]),/Choose an outstanding invoice/);
 const otherEstimateReceipt={...result.record,id:'receipt-00003',proformaId:'estimate-other'};
 assert.throws(()=>build(payload,[...records,otherEstimateReceipt]),/Choose an outstanding invoice/);
 assert.equal(build({...receipt,invoiceId:imported.id},records).record.invoiceId,imported.id);
});

test('confirming issuance for a past receipt uses the selected payment date and its monthly invoice series',()=>{
 assert.throws(()=>build(receipt,[estimate]),/confirm that a new invoice should be issued/);
 const {record,generatedInvoice}=build({...receipt,receiptInvoiceChoice:'issue'},[
  estimate,{kind:'invoice',number:'E-IN-26-27-0102'},imported
 ]);
 assert.equal(record.date,'2026-12-02');
 assert.equal(generatedInvoice.date,receipt.date);
 assert.equal(generatedInvoice.dueDate,receipt.date);
 assert.equal(generatedInvoice.number,'E-IN-26-27-1205');
 assert.equal(generatedInvoice.amount,20000);
 assert.equal(record.invoiceId,generatedInvoice.id);
 const issuedToday=build({...receipt,date:issueDate},[estimate]);
 assert.equal(issuedToday.generatedInvoice.number,'E-IN-26-27-0101');
 const olderEstimate={...estimate,date:'2023-08-07'};
 const historical=build({...receipt,date:'2023-10-08',receiptInvoiceChoice:'issue'},[
  olderEstimate,{kind:'legacyInvoice',sourceNumber:'E-IN-23-24-1011'}
 ]);
 assert.equal(historical.generatedInvoice.date,'2023-10-08');
 assert.equal(historical.generatedInvoice.number,'E-IN-23-24-1012');
 assert.throws(()=>build({...receipt,receiptInvoiceChoice:'issue',date:'2023-08-06'},[olderEstimate]),/precede the estimate/);
 assert.throws(()=>build({...receipt,receiptInvoiceChoice:'issue',date:'2027-01-02'},[estimate]),/future/);
 const converted={...imported,id:estimate.id+'-INVOICE'};
 assert.throws(()=>build({...receipt,receiptInvoiceChoice:'issue'},[estimate,converted]),/already created/);
});

const appsScriptWorkflow=new URL('../../AppsScript_Backend_v2.4/AccountsWorkflow.gs',import.meta.url);
test('Apps Script numbering also reserves the imported series and uses the selected payment date',
 {skip:!existsSync(appsScriptWorkflow)&&'Apps Script backend is bundled separately'},async()=>{
 const backend=await readFile(appsScriptWorkflow,'utf8');
 const scope={imported,receipt,estimate};
 const result=runInNewContext(backend+`
  ({
    next:accountsInvoiceNumber_('2026-12-12',[imported]),
    generated:accountsReceiptInvoice_(estimate,{...receipt,amount:20000},[imported]),
    matches:accountsInvoiceMatchesEstimate(imported,estimate,[])
  });
 `,scope);
 assert.equal(result.next,'E-IN-26-27-1205');
 assert.equal(result.generated.number,'E-IN-26-27-1205');
 assert.equal(result.generated.date,receipt.date);
 assert.equal(result.matches,true);
});


test('recorded invoice receipts carry their client and invoice number into the selected bank book',()=>{
 const {record,generatedInvoice}=build({...receipt,receiptInvoiceChoice:'issue'},[estimate]);
 const [entry]=bankBookEntries([generatedInvoice,record],'IDFC');
 assert.equal(entry.id,record.id);
 assert.equal(entry.date,receipt.date);
 assert.equal(entry.beneficiary,estimate.client);
 assert.equal(entry.billNumber,generatedInvoice.number);
 assert.equal(entry.bookDirection,'Inflow');
 assert.equal(entry.bookAmount,record.amount);
 assert.equal(entry.runningBalance,record.amount);
 assert.deepEqual(bankBookEntries([generatedInvoice,record],'Cash'),[]);
 assert.equal(receiptBookDetails(record,generatedInvoice).kind,'receipt');
 assert.equal(record.billNumber,undefined);
});


test('after deleting a payment, the issued invoice can be edited and paid again without a second invoice',()=>{
 const {record,generatedInvoice}=build({...receipt,receiptInvoiceChoice:'issue'},[estimate]);
 const edit={...invoiceDetails,id:generatedInvoice.id,isEdit:true,date:receipt.date};
 assert.throws(()=>build(edit,[estimate,generatedInvoice,record]),/Paid documents/);
 const deleted={id:record.id,kind:'deletedReceipt',date:record.date,originalRecord:record,postings:[]};
 const records=[estimate,generatedInvoice,deleted];
 assert.deepEqual(bankBookEntries(records,'IDFC'),[]);
 const editedInvoice=build(edit,records).record;
 assert.equal(editedInvoice.number,generatedInvoice.number);
 assert.equal(editedInvoice.proformaId,estimate.id);
 assert.equal(editedInvoice.generatedFromReceiptId,record.id);
 const retry={...receipt,id:'receipt-reposted-01',date:'2026-12-01'};
 const open=[estimate,editedInvoice,deleted];
 assert.throws(()=>build({...retry,receiptInvoiceChoice:'issue'},open),/already created/);
 const saved=build({...retry,invoiceId:editedInvoice.id},open);
 assert.equal(saved.generatedInvoice,null);
 assert.equal(saved.record.date,'2026-12-01');
 assert.equal(saved.record.invoiceId,editedInvoice.id);
 assert.equal(saved.record.proformaId,estimate.id);
 assert.equal(bankBookEntries([...open,saved.record],'IDFC').length,1);
 assert.throws(()=>build(edit,[...open,saved.record]),/Paid documents/);
});
