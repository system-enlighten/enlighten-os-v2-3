import assert from 'node:assert/strict';
import test from 'node:test';
import {buildAccountsEntry} from '../server/accounts-entry-rules.js';
import {accountsInvoiceProjectIssue,accountsUninvoicedBalance} from '../src/accounts-invoice-links.mjs';

const project={id:'project-one',name:'Test project'};
const user={email:'accounts@example.test'};
const date='2026-12-17';
const build=(payload,records=[])=>buildAccountsEntry(payload,{
  records,projects:[project],heads:[['IDFC'],['Accounts Receivable'],['Design Fees']]
},user,{now:Date.parse('2026-12-17T12:00:00Z')});
const items=rate=>[{description:'Lighting design',quantity:1,rate}];
const details={kind:'invoice',projectId:project.id,client:'Test client',address:'Test billing address',
  date,contractReference:'CONTRACT-01',contractSignedDate:'2026-11-30'};
const estimate=build({...details,id:'proforma-00001',documentType:'Proforma Invoice',items:items('1000.00')}).record;
const orderDraft={id:'purchase-00001',kind:'purchaseOrder',projectId:project.id,proformaId:estimate.id,
  reference:'PO-097',date:'2026-12-16',amount:'800.00',attachmentId:'attachment-00001'};
const receiptDraft={id:'receipt-00001',kind:'receipt',invoiceId:estimate.id,date,bank:'IDFC',amount:'600.00',reference:'BANK-100'};
const invoiceDraft={...details,id:'invoice-00001',documentType:'Invoice',purchaseOrderId:orderDraft.id,items:items('600.00')};

test('a PO attaches to a PI without posting, and a subsequent invoice uses both references',()=>{
  const {record:order}=build(orderDraft,[estimate]);
  assert.deepEqual(order.postings,[]);
  assert.equal(order.proformaId,estimate.id);
  assert.equal(build(orderDraft,[estimate,order]).unchanged,true);
  assert.throws(()=>build({...orderDraft,id:'purchase-00002',reference:'po-097'},[estimate,order]),/already attached/);
  assert.throws(()=>build({...orderDraft,attachmentId:''},[estimate]),/attach the purchase order/);
  const {record:invoice}=build(invoiceDraft,[estimate,order]);
  assert.equal(invoice.purchaseOrderId,order.id);
  assert.equal(invoice.proformaId,estimate.id);
  assert.equal(invoice.po,order.reference);
  assert.equal(invoice.orderDate,order.date);
  assert.equal(invoice.contractReference,estimate.contractReference);
  assert.equal(invoice.contractSignedDate,estimate.contractSignedDate);
  assert.equal(invoice.amount,60000);
  assert.equal(accountsUninvoicedBalance(order,[invoice]),20000);
  const rows=[estimate,order,invoice];
  assert.throws(()=>build({...invoiceDraft,id:'invoice-00002',items:items('200.01')},rows),/exceeds the uninvoiced/);
  assert.throws(()=>build({...invoiceDraft,date:'2026-12-15'},[estimate,order]),/cannot precede/);

  const {record:receipt,generatedInvoice}=build({...receiptDraft,receiptInvoiceChoice:invoice.id},rows);
  assert.equal(generatedInvoice,null);
  assert.equal(receipt.invoiceId,invoice.id);
  assert.equal(receipt.proformaId,estimate.id);
  assert.equal(build({...receiptDraft,invoiceId:invoice.id},rows).record.proformaId,estimate.id);
  assert.throws(()=>build({...receiptDraft,receiptInvoiceChoice:'issue'},rows),/already been invoiced/);
});

test('recording a payment against an uninvoiced PI can still issue an invoice without a PO',()=>{
  const {record,generatedInvoice}=build({...receiptDraft,receiptInvoiceChoice:'issue'},[estimate]);
  assert.equal(record.invoiceId,generatedInvoice.id);
  assert.equal(generatedInvoice.purchaseOrderId,undefined);
  assert.equal(generatedInvoice.amount,60000);
  assert.equal(generatedInvoice.contractReference,estimate.contractReference);
});

test('missing invoice projects and mismatched receipt projects surface for review',()=>{
  const invoice={id:'invoice-00001',projectId:project.id};
  const receipt={id:'receipt-00001',invoiceId:invoice.id,projectId:project.id};
  assert.equal(accountsInvoiceProjectIssue(invoice,[receipt],[project]),null);
  const unlinked={...receipt,projectId:''};
  assert.deepEqual(accountsInvoiceProjectIssue(invoice,[unlinked],[project]),{message:'Payment project not linked',receipts:[unlinked]});
  assert.equal(accountsInvoiceProjectIssue({...invoice,projectId:'missing'},[receipt],[project]).message,'Project not linked');
  const other={id:'project-other',name:'Another project'};
  assert.equal(accountsInvoiceProjectIssue(invoice,[{...receipt,projectId:other.id}],[project,other]).message,'Payment linked to another project');
});
