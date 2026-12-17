import assert from 'node:assert/strict';
import test from 'node:test';
import {buildAccountsEntry} from '../server/accounts-entry-rules.js';
import {ACCOUNTS_HEADS} from '../server/accounts-transaction-rules.js';
import {accountsReceiptBalance} from '../src/accounts-invoice-links.mjs';
import {expectedInvoiceTds,receiptSettlementAmount,TDS_RECEIVABLE} from '../src/accounts-tds.mjs';
import {weeklyAccountsReport} from '../src/accounts-task-summary.mjs';
import {bankBookEntries} from '../src/reconciliation.mjs';

const project={id:'project-tds',name:'TDS test project'};
const user={email:'accounts@example.test'};
const date='2026-12-17';
const invoiceDraft={id:'invoice-tds-01',kind:'invoice',documentType:'Invoice',projectId:project.id,
 date,client:'Test client',address:'Test billing address',po:'PO-123',
 items:[{description:'Lighting design consultancy',quantity:1,rate:'250000.00'}]};
const receiptDraft={id:'receipt-tds-01',kind:'receipt',invoiceId:invoiceDraft.id,
 date,bank:'IDFC',reference:'TEST-REF',amount:'228813.00',tdsAmount:'21187.00'};
const build=(payload,records=[])=>buildAccountsEntry(payload,{records,projects:[project],heads:ACCOUNTS_HEADS},user,
 {now:Date.parse(date+'T12:00:00Z')});

test('business invoices show an editable expected deduction and keep the gross fee and PO',()=>{
 const invoice=build({...invoiceDraft,tdsMode:'expected',tdsRate:10}).record;
 assert.equal(expectedInvoiceTds(invoice),2500000);
 assert.equal(invoice.amount,25000000);
 assert.equal(invoice.po,'PO-123');
 assert.equal(invoice.amount-expectedInvoiceTds(invoice),22500000);
 assert.deepEqual(invoice.postings,[
  {head:'Accounts Receivable',debit:25000000,credit:0},{head:'Design Fees',debit:0,credit:25000000}
 ]);
 const revised=build({...invoiceDraft,isEdit:true,tdsMode:'expected',tdsRate:'2.25'},[invoice]).record;
 assert.equal(expectedInvoiceTds(revised),562500);
 assert.equal(revised.number,invoice.number);
 for(const tdsRate of ['',0,-1,'1.001',102,'1e1']){
  assert.throws(()=>build({...invoiceDraft,tdsMode:'expected',tdsRate}),/Enter a TDS rate/);
 }
 assert.throws(()=>build({...invoiceDraft,tdsMode:'invalid'}),/Select a TDS option/);
});

test('personal invoices retain the full payable amount, with no expected TDS or tax posting',()=>{
 const invoice=build({...invoiceDraft,tdsMode:'none',tdsRate:10}).record;
 assert.equal(expectedInvoiceTds(invoice),0);
 assert.equal(invoice.tdsBasisPoints,undefined);
 assert.equal(expectedInvoiceTds(build(invoiceDraft).record),0);
 const {record}=build({...receiptDraft,amount:'250000.00',tdsAmount:''},[invoice]);
 assert.equal(record.tdsAmount,undefined);
 assert.equal(accountsReceiptBalance(invoice,[record]),0);
 assert.equal(record.postings.length,2);
});

test('actual TDS clears the gross receivable while bank matching uses the cash received',()=>{
 const invoice=build({...invoiceDraft,tdsMode:'expected',tdsRate:10}).record;
 const {record}=build(receiptDraft,[invoice]);
 assert.equal(record.amount,22881300);
 assert.equal(record.tdsAmount,2118700);
 assert.equal(receiptSettlementAmount(record),25000000);
 assert.equal(accountsReceiptBalance(invoice,[record]),0);
 assert.deepEqual(record.postings,[
  {head:'IDFC',debit:22881300,credit:0},{head:'Accounts Receivable',debit:0,credit:22881300},
  {head:TDS_RECEIVABLE,debit:2118700,credit:0},{head:'Accounts Receivable',debit:0,credit:2118700}
 ]);
 const statement={id:'statement-tds-01',kind:'statement',date,bank:'IDFC',direction:'Inflow',
  amount:22881300,reference:receiptDraft.reference};
 const match=build({id:'bank-match-tds-01',kind:'reconciliation',date,bank:'IDFC',direction:'Inflow',
  amount:'228813.00',statementId:statement.id,reference:statement.reference,matchIds:[record.id]},
  [invoice,record,statement]).record;
 assert.deepEqual(match.matchIds,[record.id]);
 assert.deepEqual(match.postings,[]);
 assert.equal(bankBookEntries([invoice,record,statement,match],'IDFC').find(row=>row.id===record.id).bookAmount,22881300);
 const report=weeklyAccountsReport([invoice,record,statement,match],date,date);
 assert.equal(report.incoming,22881300);
 assert.deepEqual(report.receivables,[]);
 assert.equal(build(receiptDraft,[invoice,record,statement,match]).unchanged,true);
 assert.throws(()=>build({...receiptDraft,tdsAmount:'25000.00'},[invoice]),/plus TDS exceeds/);
 assert.throws(()=>build({...receiptDraft,tdsAmount:'-1'},[invoice]),/Enter an INR amount/);
});

test('partial payments and payment-first invoices use the sum of cash and TDS',()=>{
 const estimate=build({...invoiceDraft,documentType:'Proforma Invoice',tdsMode:'expected',tdsRate:10}).record;
 const {record,generatedInvoice}=build({...receiptDraft,amount:'90000',tdsAmount:'10000',receiptInvoiceChoice:'issue'},[estimate]);
 assert.equal(generatedInvoice.amount,10000000);
 assert.equal(expectedInvoiceTds(generatedInvoice),1000000);
 assert.equal(record.invoiceId,generatedInvoice.id);
 assert.equal(accountsReceiptBalance(generatedInvoice,[record]),0);
 assert.equal(accountsReceiptBalance(estimate,[record]),15000000);
 assert.equal(generatedInvoice.items.reduce((sum,item)=>sum+item.amount,0),10000000);
 const second=build({...receiptDraft,id:'receipt-tds-02',amount:'135000',tdsAmount:'15000',reference:'TEST-REF-2',
  receiptInvoiceChoice:'issue'},[estimate,generatedInvoice,record]);
 assert.equal(second.generatedInvoice.amount,15000000);
 assert.equal(accountsReceiptBalance(estimate,[record,second.record]),0);
});
