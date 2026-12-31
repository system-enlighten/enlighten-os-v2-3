import test from 'node:test';
import assert from 'node:assert/strict';
import {missingFields,normalizeEntry,rupeesToPaise,skillPrompt,summaryLine,RESPONSE_SCHEMA} from '../server/skills/accounts-desk.js';
import {assistantAccounts,deskSummary,interpretAccountsMessage,saveAccountsEntry} from '../server/assistant-accounts.js';
import {restrictedWriteGate} from '../server/restricted-writes.js';

const staff={authorized:true,active:true,appAccess:'User',email:'pradeep@example.com',name:'Pradeep',userId:'U-7',departmentKey:'studio'};
const today='2026-12-15';

test('Indian amounts become paise and unknown amounts stay blank',()=>{
  assert.equal(rupeesToPaise('1,08,500'),10850000);
  assert.equal(rupeesToPaise('₹ 400.50'),40050);
  assert.equal(rupeesToPaise('about 400'),0);
});

test('Drafts never invent a company, mode or future date',()=>{
  const e=normalizeEntry({kind:'expense',company:'Acme',mode:'Paytm',amount:'400',date:'2027-01-01'},{today});
  assert.equal(e.company,'');assert.equal(e.mode,'');assert.equal(e.date,today);assert.equal(e.bill,'pending');
  assert.deepEqual(missingFields(e),['company','payment mode','payment head']);
});

test('Receipts, floats and contras need no bill; a float needs a person',()=>{
  const f=normalizeEntry({kind:'float',company:'Enlighten',amount:'3000',mode:'UPI',bill:'pending'},{today});
  assert.equal(f.bill,'none');assert.deepEqual(missingFields(f),['whose float']);
});

test('Spreadsheet formula text is neutralised',()=>{
  assert.equal(normalizeEntry({party:'=HYPERLINK("x")'},{today}).party,'\'=HYPERLINK("x")');
});

test('Summary line reads like a sentence',()=>{
  const e=normalizeEntry({kind:'expense',company:'Enlighten',amount:'400',mode:'Float',person:'Pradeep',head:'Site Visit | Petrol',bill:'pending'},{today});
  assert.equal(summaryLine(e),"₹400 · Site Visit | Petrol · Pradeep's float · Enlighten · bill pending");
});

test('Inter-company transfers need no bill and read clearly in both books',()=>{
  const out=normalizeEntry({kind:'payment',company:'Retina',amount:'31500',mode:'Cash',party:'Enlighten',head:'Inter-company transfer'},{today});
  assert.equal(out.bill,'none');
  assert.equal(summaryLine(out),'₹31,500 · Inter-company transfer · to Enlighten · Retina');
  const dep=normalizeEntry({kind:'contra',company:'Enlighten',amount:'31500',mode:'Cash',holder:'Owner',party:'IDFC bank'},{today});
  assert.equal(summaryLine(dep),'₹31,500 · Cash (Owner) → IDFC bank · Enlighten');
});

test('The skill shows the model how to split a chained message into separate entries',()=>{
  const p=skillPrompt({speaker:'Owner',isOwner:true,today,people:[],drafts:[],history:[],message:'x',hasAttachment:false});
  assert.match(p.instructions,/never a contra/);assert.match(p.instructions,/Movements: \["Retina cash pays/);
  assert.deepEqual(RESPONSE_SCHEMA.required,['movements','entries','reply','save']);
});

test('The response schema is strict for the model',()=>{
  const item=RESPONSE_SCHEMA.properties.entries.items;
  assert.equal(item.additionalProperties,false);
  assert.deepEqual([...item.required].sort(),Object.keys(item.properties).sort());
});

test('Prompt carries rules, examples, drafts and speaker',()=>{
  const p=skillPrompt({speaker:'Pradeep',isOwner:false,today,people:[{name:'Ravi',department:'Accounts'}],drafts:[],history:[],message:'petrol 400',hasAttachment:true});
  assert.match(p.instructions,/never mixed/);assert.match(p.instructions,/Worked examples/);
  assert.match(p.input,/speaker is Pradeep\./);assert.match(p.input,/photo of a bill/);
});

const fakeDb=(handler=()=>[])=>({
  calls:[],
  async rows(sql,params){this.calls.push([sql,params]);return handler(sql,params);},
  transaction(fn){return fn({rows:this.rows.bind(this),query:async(sql,params)=>{this.calls.push([sql,params]);}});},
});

test('Interpret normalises model output and refuses an unconfirmed save',async()=>{
  const database=fakeDb(sql=>sql.includes('operational.people')?[{name:'Ravi',department:'Accounts'}]:[]);
  const model=async()=>({reply:'Which company?',save:true,entries:[{kind:'expense',company:'',date:today,amount:'400',mode:'Float',party:'',head:'Site Visit | Petrol',person:'Pradeep',holder:'',project:'',narration:'Petrol',bill:'pending',usesAttachment:false}]});
  const r=await interpretAccountsMessage({message:'petrol 400'},{user:staff,database,model,today});
  assert.equal(r.save,false);assert.deepEqual(r.entries[0].missing,['company']);
});

test('Interpret rejects non-image attachments before calling the model',async()=>{
  await assert.rejects(interpretAccountsMessage({message:'x',image:'https://example.com/a.png'},{user:staff,database:fakeDb(),model:async()=>{throw Error('called');}}),/PNG, JPG/);
});

test('Save refuses incomplete entries and bad request ids before touching the database',async()=>{
  const database=fakeDb();
  await assert.rejects(saveAccountsEntry({requestId:'nope',entry:{}},{user:staff,database}),/Invalid request/);
  await assert.rejects(saveAccountsEntry({requestId:crypto.randomUUID(),entry:{amount:'400'}},{user:staff,database,today}),/company/);
  assert.equal(database.calls.length,0);
});

test('Save is idempotent per request',async()=>{
  const prior={id:'e1',status:'review',authorId:staff.userId};
  const database=fakeDb(sql=>/WHERE request_id=/.test(sql)?[prior]:[]);
  const r=await saveAccountsEntry({requestId:crypto.randomUUID(),entry:{kind:'receipt',company:'Retina',amount:'108500',mode:'Cash',head:'Advance from Customers'}},{user:staff,database,today});
  assert.equal(r.repeated,true);assert.equal(r.entry,prior);
  await assert.rejects(saveAccountsEntry({requestId:crypto.randomUUID(),entry:{kind:'receipt',company:'Retina',amount:'108500',mode:'Cash',head:'Advance from Customers'}},
    {user:{...staff,userId:'U-OTHER'},database,today}),{statusCode:409});
});

test('Viewers cannot use the accounts assistant and unknown actions fail',async()=>{
  await assert.rejects(assistantAccounts({action:'list'},{user:{...staff,appAccess:'Viewer'},database:fakeDb()}),/staff account/);
  await assert.rejects(assistantAccounts({action:'__proto__'},{user:staff,database:fakeDb()}),/Unsupported/);
});

test('Desk summary keeps the companies apart and tracks floats and cash',()=>{
  const s=deskSummary([
    {kind:'float',company:'Enlighten',person:'Pradeep',mode:'UPI',amountPaise:300000,date:'2026-12-01',status:'posted',bill:'none'},
    {kind:'expense',company:'Enlighten',person:'Pradeep',mode:'Float',amountPaise:40000,date:'2026-12-14',status:'review',bill:'pending'},
    {kind:'receipt',company:'Retina',holder:'Owner',mode:'Cash',amountPaise:10850000,date:'2026-12-13',status:'review',bill:'none'},
    {kind:'contra',company:'Retina',holder:'Owner',party:'IDFC bank',mode:'Cash',amountPaise:5000000,date:'2026-12-15',status:'review',bill:'none'},
    {kind:'purchase',company:'Retina',mode:'UPI',amountPaise:1840000,date:'2026-12-15',status:'rejected',bill:'pending'}],today);
  assert.deepEqual(s.spent,{Enlighten:40000,Retina:0});
  assert.deepEqual(s.floats,[{person:'Pradeep',paise:260000}]);
  assert.deepEqual(s.cash,[{holder:'Owner',company:'Retina',paise:5850000}]);
  assert.equal(s.billsPending,1);assert.equal(s.toReview,3);
});

test('Saving entries is gated with task writes; reading is not',()=>{
  assert.equal(restrictedWriteGate('assistantAccounts',{action:'save'},{}),'SUPABASE_WIH_WRITES');
  assert.equal(restrictedWriteGate('assistantAccounts',{action:'list'},{}),'');
  assert.equal(restrictedWriteGate('assistantAccounts',{action:'save'},{SUPABASE_WIH_WRITES:'1'}),'');
});


test('Susie loads the live Debit / Credit payment heads for Studio staff',async()=>{
  const database=fakeDb(sql=>sql.includes('accounts_chart')?[
    {head:'Client Hospitality',account_type:'Expense'},
    {head:'Site Visit | Petrol',deleted:true},
    {head:'Kotak',account_type:'Asset'},
  ]:[]);
  const {paymentHeads}=await assistantAccounts({action:'paymentHeads'},{user:staff,database});
  assert.ok(paymentHeads.includes('Client Hospitality'));
  assert.ok(paymentHeads.includes('Design Fees'));
  assert.ok(!paymentHeads.includes('Site Visit | Petrol'));
  assert.ok(!paymentHeads.includes('Kotak'));
  assert.equal(database.calls.length,1);
  assert.equal(restrictedWriteGate('assistantAccounts',{action:'paymentHeads'},{}),'');
});

test('Susie suggests only current payment heads and requires selection for an unmatched payment',async()=>{
  const database=fakeDb(sql=>sql.includes('accounts_chart')?[{head:'Site Fuel',account_type:'Expense'}]:[]);
  const model=async({instructions})=>{
    assert.match(instructions,/"Site Fuel"/);
    assert.doesNotMatch(instructions,/Petrol and travel/);
    const entry={kind:'expense',amount:'101',mode:'UPI'};
    return {save:true,entries:[
      {...entry,company:'Enlighten',head:'site fuel'},
      {...entry,company:'Retina',head:'Petrol and travel'},
    ]};
  };
  const result=await interpretAccountsMessage({message:'Petrol ₹101'},{user:staff,database,model,today});
  assert.equal(result.entries[0].head,'Site Fuel');
  assert.equal(result.entries[1].head,'');
  assert.deepEqual(result.entries[1].missing,['payment head']);
  assert.equal(result.save,false);
});

test('Posting refuses a stale payment head before inserting an entry',async()=>{
  const database=fakeDb(sql=>sql.includes('accounts_chart')?[{head:'Design Fees',deleted:true}]:[]);
  const entry={kind:'receipt',company:'Enlighten',amount:'500',mode:'UPI',head:'Design Fees'};
  await assert.rejects(saveAccountsEntry({requestId:crypto.randomUUID(),entry},{user:staff,database,today}),/no longer available/);
  assert.ok(database.calls.every(([sql])=>!sql.includes('INSERT')));
});
