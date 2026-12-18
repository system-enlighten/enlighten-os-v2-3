import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';
import {buildAccountsEntry} from '../server/accounts-entry-rules.js';
import {reconciliationCategoryError} from '../src/reconciliation.mjs';

const user={email:'bookkeeper@example.test'};
const heads=[['IDFC','Asset'],['Bank Charges','Expense'],['Direct Project Costs','Direct expense'],
 ['Design Fees','Revenue'],['Suspense Clearing','Asset'],['Accounts Receivable','Asset'],['Employee Advances','Asset']];
const statement={id:'bank-statement-001',kind:'statement',bank:'IDFC',date:'2026-09-09',reference:'TXN-262',
 direction:'Inflow',amount:122059};
const payload={...statement,id:'bank-statement-001-REC',kind:'reconciliation',statementId:statement.id,
 amount:'1220.59',head:'Direct Project Costs',mode:'manual'};
const build=(changes={},records=[statement])=>buildAccountsEntry({...payload,...changes},{records,projects:[],heads},user);
const refundPostings=[{head:'IDFC',debit:122059,credit:0},{head:'Direct Project Costs',debit:0,credit:122059}];

test('a deposit can reverse an expense only after the refund option is selected',()=>{
 assert.throws(()=>build(),/Select Expense refund or reversal/);
 const {record}=build({expenseRefund:true});
 assert.deepEqual(record.postings,refundPostings);
 assert.equal(record.expenseRefund,true);
 assert.equal(record.statementId,statement.id);
 assert.equal(build({expenseRefund:true},[statement,record]).unchanged,true);
 assert.throws(()=>build({expenseRefund:true,head:'Design Fees'}),/Choose an expense ledger/);
 assert.throws(()=>build({expenseRefund:true,head:'Other head'}),/Select a ledger head/);
 assert.throws(()=>build({head:'Accounts Receivable'}),/Record a receipt/);
});

test('a partial match only posts the refund remainder and a full match posts nothing',()=>{
 const match={...statement,id:'book-deposit-001',kind:'transaction',amount:22059};
 const split=build({expenseRefund:true,mode:'split',matchIds:[match.id]},[statement,match]).record;
 assert.deepEqual(split.matchIds,[match.id]);
 assert.deepEqual(split.postings,[{head:'IDFC',debit:100000,credit:0},{head:'Direct Project Costs',debit:0,credit:100000}]);
 const matched=build({mode:'match',matchIds:[match.id],expenseRefund:true},[statement,{...match,amount:122059}]).record;
 assert.deepEqual(matched.postings,[]);
 assert.equal(matched.expenseRefund,undefined);
});

test('ordinary deposits and withdrawals still use eligible heads for their direction',()=>{
 assert.equal(reconciliationCategoryError('Suspense Clearing','Asset','Inflow'),'');
 assert.equal(reconciliationCategoryError('Design Fees','Revenue','Inflow'),'');
 assert.equal(reconciliationCategoryError('Bank Charges','Expense','Inflow',true),'');
 assert.notEqual(reconciliationCategoryError('Employee Advances','Asset','Inflow'),'');
 const withdrawal={...statement,direction:'Outflow'};
 assert.throws(()=>build({direction:'Outflow',expenseRefund:true},[withdrawal]),/Choose an expense ledger/);
 assert.throws(()=>build({direction:'Outflow',head:'Design Fees'},[withdrawal]),/Choose a ledger that accepts withdrawals/);
 assert.deepEqual(build({direction:'Outflow'},[withdrawal]).record.postings,[
  {head:'Direct Project Costs',debit:122059,credit:0},{head:'IDFC',debit:0,credit:122059},
 ]);
});

const appsScript=new URL('../../AppsScript_Backend_v2.4/',import.meta.url);
test('Apps Script saves the same expense refund against the statement',
 {skip:!existsSync(appsScript)&&'Apps Script backend is bundled separately'},async()=>{
  const backend=(await Promise.all(['Accounts.gs','AccountsReconciliation.gs'].map(file=>readFile(new URL(file,appsScript),'utf8')))).join('\n');
  const run=expenseRefund=>runInNewContext(backend+`
   accountsAccess_=()=>user;
   accountsRecords_=()=>[statement];
   accountsChart_=()=>heads;
   accountsSheet_=()=>({appendRow:row=>saved.push(JSON.parse(row[4]))});
   accountsSave_(input);
  `,{input:{...payload,expenseRefund},user,statement,heads,saved:[],REQUEST_CONTEXT:null,
   withLock_:fn=>fn(),listProjects_:()=>[],recordAccountsTaskActivity_:()=>{}});
  assert.throws(()=>run(false),/Select Expense refund or reversal/);
  const refund=run(true);
  assert.equal(refund.expenseRefund,true);
  assert.deepEqual(JSON.parse(JSON.stringify(refund.postings)),refundPostings);
 });
