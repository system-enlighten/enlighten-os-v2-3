import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {listHROfferLetters,saveHROfferLetter} from '../server/hr-offer-letters.js';
import {getPayrollSetup,savePayrollSetup} from '../server/payroll-preparation.js';

const hr={authorized:true,active:true,appAccess:'User',departmentKey:'hr',userId:'hr-1',email:'hr@example.test'};
const accounts={...hr,departmentKey:'accounts'};
const draft={candidate:'Sample Candidate',role:'Lighting Designer',offerDate:'2026-12-08',startDate:'2027-01-04',
 gross:'60000.50',terms:'As discussed',signatory:'HR'};
const id='6670a3a4-66f2-4d5c-aad0-5e746af05815';
const embedded=process.env.ENLIGHTEN_TEST_PGLITE_MODULE;

test('only HR can manage offer letters, and invalid drafts are rejected before writes',async()=>{
 const database={transaction:()=>assert.fail('Unauthorized and invalid requests must not reach storage.')};
 await assert.rejects(listHROfferLetters({}, {user:accounts,database}),{statusCode:403});
 await assert.rejects(saveHROfferLetter({draft},{user:{...hr,appAccess:'Viewer'},database}),{statusCode:403});
 await assert.rejects(saveHROfferLetter({draft:{...draft,gross:'0'}},{user:hr,database}),{statusCode:400});
 await assert.rejects(saveHROfferLetter({draft:{...draft,startDate:'2027-02-30'}},{user:hr,database}),{statusCode:400});
});

test('HR saves editable offer letters independently of effective payroll salaries',{
 skip:!embedded&&'Embedded PostgreSQL module required'
},async()=>{
 const {PGlite}=await import(embedded);
 const pg=new PGlite();
 const database={transaction:(run,{readOnly}={})=>pg.transaction(async tx=>{
  if(readOnly)await tx.exec('SET TRANSACTION READ ONLY');
  return run({query:tx.query.bind(tx),rows:async(sql,args)=>(await tx.query(sql,args)).rows});
 })};
 const ctx={user:hr,database},month='2027-01';
 try{
  await pg.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;');
  for(const migration of ['202611260000_operational_base.sql','202612030022_payroll_entries_and_accounts_activity.sql','202612080027_hr_offer_letters.sql','202612080028_hr_experience_letters.sql']){
   await pg.exec(await readFile(new URL('../supabase/migrations/'+migration,import.meta.url),'utf8'));
  }
  await pg.query('INSERT INTO enlighten_operational.people (cells) VALUES ($1::jsonb)',[
   JSON.stringify({userId:'employee',active:true,name:draft.candidate})]);
  await savePayrollSetup({kind:'salary',month,employeeId:'employee',gross:51000,method:'Working days',multiplier:1},ctx);
  const created=await saveHROfferLetter({id,draft},ctx);
  assert.equal(created.draft.gross,60000.50);
  assert.equal((await saveHROfferLetter({id,draft},ctx)).version,created.version);
  const saved=await saveHROfferLetter({id,version:created.version,draft:{...draft,role:'Senior Lighting Designer'}},ctx);
  assert.notEqual(saved.version,created.version);
  await assert.rejects(saveHROfferLetter({id,version:created.version,draft},ctx),{statusCode:409});
  assert.deepEqual(await listHROfferLetters({},ctx),[saved]);
  const experience=await saveHROfferLetter({kind:'experience',draft:{
   candidate:draft.candidate,role:draft.role,offerDate:'2027-03-01',startDate:'2027-01-04',endDate:'2027-02-27',engagement:'internship'
  }},ctx);
  assert.deepEqual(await listHROfferLetters({kind:'experience'},ctx),[experience]);
  assert.deepEqual(await listHROfferLetters({kind:'offer'},ctx),[saved]);
  await assert.rejects(saveHROfferLetter({kind:'offer',id:experience.id,version:experience.version,draft},ctx),{statusCode:409});
  const setup=(await getPayrollSetup({month},ctx)).people[0].salary;
  assert.equal(setup.gross,51000);
  await savePayrollSetup({...setup,month,payslipProfile:{employeeCode:'007',address:'Fixture address',state:'Delhi',pin:'110028'}},ctx);
  const updated=(await getPayrollSetup({month:'2027-02'},ctx)).people[0].salary;
  assert.deepEqual(updated.payslipProfile,{employeeCode:'007',address:'Fixture address',state:'Delhi',pin:'110028'});
 }finally{await pg.close();}
});
