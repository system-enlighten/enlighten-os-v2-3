import test from 'node:test';
import assert from 'node:assert/strict';
import {imprestLedger,imprestPaymentError,normalizePaymentSource} from '../src/imprest.mjs';
import {accountHeadTree} from '../src/nested-account-heads.mjs';
import {buildIntercompanyPlan,amountPaise,suggestHistoricalMatches} from '../server/intercompany/plan.mjs';
import {enlightenIntercompanyAction} from '../server/intercompany-adapter.js';
const bank='Imprest | Example',chart=[[bank,'Asset'],['Fuel','Expense'],['Bank','Asset']];
test('employee account is preserved by nesting and cash entry',()=>{
 const row={entryType:'Expense',bank,paymentMode:'Cash',head:'Fuel',direction:'Outflow'};
 assert.equal(accountHeadTree(chart,'Example')[0].children[0].row[0],bank);
 assert.equal(normalizePaymentSource(row,chart).bank,bank);
 assert.equal(imprestPaymentError(row,chart),'');
 assert.ok(imprestPaymentError({...row,direction:'Inflow'},chart));
 assert.ok(imprestPaymentError({...row,head:'Bank'},chart));
});
test('employee ledger excludes other balances and accumulates in date order',()=>{
 const records=[['2026-01-03',bank,0,350],['2026-01-01',bank,1000,0],['2026-01-02','Cash',20,0]].map(([date,head,debit,credit])=>({date,postings:[{head,debit,credit}]}));
 assert.deepEqual(imprestLedger(records,bank).map(r=>r.balance),[1000,650]);
});
const ledger=other=>({fundingAccounts:['Bank'],chart:[...chart,['Receivable','Asset'],['Payable','Liability']],counterparties:{[other]:{dueFrom:'Receivable',dueTo:'Payable'}}});
const ledgers={Enlighten:ledger('Retina'),Retina:ledger('Enlighten')};
const payment={operationId:'test_operation_001',kind:'behalf',payer:'Enlighten',recipient:'Retina',date:'2026-12-31',paidFrom:'Bank',recipientHead:'Fuel',amount:'350.75',narration:'Test'};
test('linked supplier expense balances both books without inflating recipient cash',()=>{
 const p=buildIntercompanyPlan(payment,ledgers);
 assert.equal(p.amountPaise,35075);
 assert.equal(p.legs[1].actualAccount,null);
 assert.deepEqual(p.legs.map(l=>l.postings.map(i=>i.head)),[['Receivable','Bank'],['Fuel','Payable']]);
 for(const l of p.legs)assert.equal(l.postings.reduce((a,b)=>a+b.debitPaise-b.creditPaise,0),0);
 assert.throws(()=>buildIntercompanyPlan({...payment,receivedInto:'Bank'},ledgers));
 assert.throws(()=>amountPaise('0.001'));
});
test('historical matching cannot rely on amount alone',()=>{
 const r={posted:true,date:'2026-01-01',amountPaise:35075};
 assert.deepEqual(suggestHistoricalMatches([{...r,id:'a'}],[{...r,id:'b'}]),[]);
});
test('other departments cannot access linked payments',async()=>{
 await assert.rejects(enlightenIntercompanyAction({action:'charts'},{user:{authorized:true,active:true,appAccess:'User',departmentKey:'marketing'}},{}),/Accounts/);
});
