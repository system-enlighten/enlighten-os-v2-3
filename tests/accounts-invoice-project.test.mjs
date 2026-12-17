import assert from 'node:assert/strict';
import test from 'node:test';
import {changeAccountsInvoiceProject} from '../server/accounts-journal.js';

const user={email:'accounts@example.test',authorized:true,active:true,appAccess:'User',departmentKey:'accounts'};
const invoice={id:'invoice-1',kind:'legacyInvoice',number:'INV-001',date:'2026-10-21',projectId:'',
  projectName:'Original name on invoice',amount:35000000,gstin:'',postings:[{head:'Accounts Receivable',debit:35000000}]};
const receipt={id:'receipt-1',kind:'receipt',invoiceId:invoice.id,date:'2026-10-21',projectId:'',
  amount:35000000,bank:'PNB',reference:'BANK-REF',postings:[{head:'PNB',debit:35000000}]};
const match={id:'match-1',kind:'reconciliation',statementId:'statement-1',matchIds:[receipt.id],amount:35000000};
const statement={id:match.statementId,kind:'statement',amount:35000000};
const destination='project-1';
const payload={id:invoice.id,projectId:destination,expectedProjectId:''};

function databaseFor(records,projectExists=true){
  const updates=[],history=[];
  return {updates,history,transaction:run=>run({
    rows:async sql=>sql.includes('operational.projects')?(projectExists?[{record_id:99}]:[]):
      records.map((record,index)=>({record_id:index+1,cells:{
        'Record ID':record.id,'Record type':record.kind,'Record JSON':JSON.stringify(record)
      }})),
    query:async(sql,parameters)=>{
      if(sql.startsWith('UPDATE'))updates.push(JSON.parse(JSON.parse(parameters[0])['Record JSON']));
      if(sql.includes('INSERT INTO enlighten_operational.accounts_journal_history')){
        history.push({action:parameters[1],actor:parameters[2],before:JSON.parse(parameters[3]),after:JSON.parse(parameters[4])});
      }
    }
  })};
}

test('invoice reassignment updates only project allocation and audits the invoice and linked receipt',async()=>{
  const database=databaseFor([invoice,receipt,match,statement]);
  const result=await changeAccountsInvoiceProject(payload,{user,database});
  assert.deepEqual(result,{invoice:{...invoice,projectId:destination},receipts:[{...receipt,projectId:destination}]});
  assert.deepEqual(database.updates,[result.invoice,...result.receipts]);
  assert.deepEqual(database.history.map(record=>[record.action,record.actor,record.before.id,record.after.projectId]),[
    ['changeInvoiceProject',user.email,invoice.id,destination],
    ['changeInvoiceProject',user.email,receipt.id,destination]
  ]);
});

test('retry preserves the match and a stale or conflicting allocation makes no writes',async()=>{
  const repeat=databaseFor([{...invoice,projectId:destination},{...receipt,projectId:destination},match,statement]);
  await changeAccountsInvoiceProject(payload,{user,database:repeat});
  assert.deepEqual(repeat.updates,[]);
  const stale=databaseFor([{...invoice,projectId:'another-project'},receipt,match]);
  await assert.rejects(changeAccountsInvoiceProject(payload,{user,database:stale}),/project changed/);
  assert.deepEqual(stale.updates,[]);
  const conflicts=databaseFor([invoice,{...receipt,projectId:'another-project'},match]);
  await assert.rejects(changeAccountsInvoiceProject(payload,{user,database:conflicts}),/linked payment belongs/);
  assert.deepEqual(conflicts.updates,[]);
});
