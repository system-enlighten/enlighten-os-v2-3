import test from 'node:test';
import assert from 'node:assert/strict';
import {buildTrialBalance,buildTrialLedger} from '../src/trial-balance.mjs';

const heads = [['Cash','Asset'],['Capital','Equity'],['Supplies','Expense']];
const start = '2026-04-01', end = '2026-12-03';
const entry = (date,debit,credit,amount,kind='transaction') => ({date,kind,postings:[{head:debit,debit:amount},{head:credit,credit:amount}]});
const cash = result => result.rows.find(row => row.name === 'Cash');

test('opening cash carries forward even when period payments exceed period receipts', () => {
  const prior = entry('2026-03-31','Cash','Capital',100000);
  const payment = entry('2026-04-02','Supplies','Cash',30000);
  const future = entry('2026-12-04','Supplies','Cash',90000);
  const trial = buildTrialBalance(heads,[prior,payment,future],start,end);
  assert.deepEqual(cash(trial),{name:'Cash',type:'Asset',opening:100000,movement:-30000,balance:70000});
  assert.equal(trial.debit,100000);
  assert.equal(trial.credit,100000);
  const ledger = buildTrialLedger([payment],'Cash',cash(trial).opening);
  assert.equal(ledger.rows[0].balance,70000);
  assert.equal(ledger.closing,70000);
});

test('a start-date opening journal counts once and a genuine credit balance stays credit', () => {
  const opening = entry(start,'Cash','Capital',20000,'opening');
  const payment = entry(end,'Supplies','Cash',30000);
  const trial = buildTrialBalance(heads,[opening,payment],start,end);
  assert.equal(cash(trial).opening,0);
  assert.equal(cash(trial).balance,-10000);
  assert.equal(trial.debit,30000);
  assert.equal(trial.credit,30000);
  assert.equal(buildTrialLedger([payment,opening],'Cash',0).closing,-10000);
});

test('all-time reports and ledgers with no period postings reconcile to the carried balance', () => {
  const prior = entry('2026-03-31','Cash','Capital',100000);
  assert.equal(cash(buildTrialBalance(heads,[prior],'',end)).balance,100000);
  assert.equal(buildTrialLedger([],'Cash',cash(buildTrialBalance(heads,[prior],start,end)).opening).closing,100000);
});
