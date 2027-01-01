import {test} from 'node:test';
import assert from 'node:assert/strict';
import {change,report,performanceApi} from '../server/marketing-performance.js';
const refs=Array.from({length:7},(_,i)=>({id:String(i)}));
const receipts=[{id:'r1',projectId:'P1',amount:590000,date:'2027-02-05',invoiceId:'i'}];
const go=(l,p,a=true)=>change(l,p,a,'tester',refs,receipts,'2027-12-31');
const start={start:'2027-01'};
const log={op:'log',ref:'0',type:'Project',date:'2027-01-12',due:'2027-01-14',note:'client introduction',next:'call',project:'P-1',stage:'Civil',need:'wall wash',authority:'Owner'};
const deal={op:'deal',projectId:'P1',ref:'0',date:'2027-02-01',source:'New',note:'new referral'};
test('Approval, deduplication, time and follow-ups',()=>{
 const l=go(start,log,false),id=l.events[0].id;
 assert.equal(report(l,'2027-01',[]).total,30000);
 assert.throws(()=>go(l,{op:'approve',id},false));
 go(l,{op:'approve',id});
 go(l,{op:'done',id,note:'called',date:log.due,next:'email',due:'2027-01-20'},false);
 assert.equal(l.events.length,2);
 go(l,{...log,project:'P1'});
 assert.throws(()=>go(l,{op:'approve',id:l.events[2].id}));
 assert.equal(report(l,'2027-01',[]).total,31000);
 assert.equal(report(l,'2027-02',[]).target,10);
 assert.throws(()=>go(l,{...log,need:''}));
 assert.throws(()=>go(l,{...log,date:'2027-02-30'}));
});
test('Intro cap and no commission for existing enquiries',()=>{
 let l=start;
 for(const {id:ref} of refs){
  l=go(l,{...log,ref,type:'Introduction'});
  go(l,{op:'approve',id:l.events.at(-1).id});
 }
 go(l,{...log,type:'Existing enquiry'});
 assert.equal(report(l,'2027-01',[]).bonus,2500);
 assert.equal(go(start,{...deal,source:'Existing'}).deals[0].rate,0);
});
test('Receipt validation, reversals, and repeat attribution',()=>{
 const l=go(start,deal),fee={op:'fee',deal:l.deals[0].id,receipt:'r1',amount:'500000',cleared:true};
 assert.throws(()=>go(l,fee,false));
 assert.throws(()=>go(l,{...fee,amount:600000}));
 go(l,fee);
 assert.throws(()=>go(l,fee));
 assert.equal(report(l,'2027-02',receipts).commission,10000);
 assert.equal(report(l,'2027-02',[]).commission,0);
 assert.equal(report(l,'2027-01',receipts).commission,0);
 const repeat={...deal,projectId:'P2',source:'Repeat'};
 assert.throws(()=>go(l,repeat));
 go(l,{...repeat,managed:true});
 assert.equal(l.deals[1].rate,1);
 go(l,{op:'void',id:l.fees[0].id,reason:'correction'});
 assert.equal(report(l,'2027-02',receipts).commission,0);
});
test('Quarter rating weights, pending and target',()=>{
 const l=go(start,{op:'score',month:'2027-03',values:[100,100,100,100,100]});
 assert.equal(report(l,'2027-01',[]).score,65);
 assert.equal(report(l,'2027-01',[]).goal,30);
 assert.equal(report(l,'2027-04',[]).score,null);
 assert.equal(report(l,'2027-04',[]).goal,60);
});
test('Only assigned marketing identity or founder may access, stale updates blocked',async()=>{
 const user={authorized:true,active:true,appAccess:'User',departmentKey:'marketing',userId:'m',email:'m@example.org'};
 const database={transaction:f=>f({rows:async sql=>sql.includes('marketing_performance')?[{ledger:{...start,owner:'m',email:user.email},version:1}]:[]})};
 const p={month:'2027-02'};
 for(const patch of [{userId:'x'},{email:'other@example.org'},{departmentKey:'sales'},{appAccess:'Viewer'}])
  await assert.rejects(performanceApi(false)(p,{user:{...user,...patch},database}),{statusCode:403});
 const data=await performanceApi(false)(p,{user,database});
 assert.equal(data.total,30000);
 assert.deepEqual(data.available,[]);
 await assert.rejects(performanceApi(true)({...p,version:0},{user,database}),{statusCode:409});
});
test('One event cannot earn both an introduction and a project incentive',()=>{
 const l=go(start,log);
 go(l,{op:'approve',id:l.events[0].id});
 go(l,{...log,type:'Introduction'});
 assert.throws(()=>go(l,{op:'approve',id:l.events[1].id}));
});
test('Private plan migration, enrolment and versioned writes in Postgres',{skip:!process.env.ENLIGHTEN_TEST_PGLITE_MODULE},async()=>{
 const {PGlite}=await import(process.env.ENLIGHTEN_TEST_PGLITE_MODULE);
 const pg=new PGlite();
 try{
 const {readFile}=await import('node:fs/promises');
 await pg.exec(`CREATE SCHEMA enlighten_operational; CREATE ROLE anon; CREATE ROLE authenticated;
 SET search_path TO enlighten_operational,public;
 CREATE TABLE people(cells jsonb); CREATE TABLE accounts_journal(record_id int,source_row_number int,cells jsonb);
 CREATE TABLE projects(cells jsonb); CREATE TABLE marketing_records(id text,kind text,details jsonb);
 INSERT INTO people VALUES ('{"userId":"m","email":"test@example.org","department":"Marketing","active":true,"appAccess":"User"}');
 INSERT INTO marketing_records VALUES ('0','Relationship','{"title":"Example"}');`);
 const sql=await readFile(new URL('../supabase/migrations/202701010043_marketing_performance.sql',import.meta.url),'utf8');
 await pg.exec(sql);await pg.exec(sql);
 const database={transaction:f=>pg.transaction(tx=>f({query:tx.query.bind(tx),rows:async(s,v)=>(await tx.query(s,v)).rows}))};
 const user={active:true,authorized:true,appAccess:'Admin',email:'system.enlighten@gmail.com',userId:'admin'};
 const member={...user,userId:'m',email:'test@example.org',departmentKey:'marketing',appAccess:'User'};
 const p={month:'2027-01'};
 const save=performanceApi(true),read=performanceApi(false);
 await assert.rejects(read(p,{database,user:member}),{statusCode:403});
 const res=await save({...p,version:0,op:'setup',owner:'m',start:p.month},{database,user});
 assert.equal(res.version,1);
 assert.equal((await read(p,{database,user:member})).refs[0].title,'Example');
 await save({...p,op:'score',values:[90,80,78,89,85],version:1},{database,user});
 assert.equal((await read(p,{database,user:member})).version,2);
 await assert.rejects(save({...p,op:'score',version:2},{database,user:member}),{statusCode:403});
 }finally{await pg.close()}
});
