import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {getSalesMockupRequests,saveSalesMockupRequest,sendSalesMockupRequest} from '../server/sales-mockup.js';
import {recommendationCatalogue} from '../src/recommendation-catalogue.mjs';
import {sendMomMail} from '../server/mom-mail.js';

const embedded=process.env.ENLIGHTEN_TEST_PGLITE_MODULE;
const migration=name=>readFile(new URL('../supabase/migrations/'+name,import.meta.url),'utf8');
const user={authorized:true,active:true,appAccess:'User',departmentKey:'sales',name:'Sales tester'};
const fittings=[{id:'test-fitting',fittingType:'SM1',products:[
  {id:'test-a',brand:'Retina',model:'Demo Spot',specs:{article:'RT-SM1'}},
  {id:'test-b',brand:'Retina',model:'Demo Profile',specs:{article:'RT-PL1'}}
]}];

test('enquiry mockups persist selected products and dispatch at most once', {skip:!embedded&&'Embedded PostgreSQL is required'},async()=>{
  const {PGlite}=await import(embedded);
  const sql=new PGlite();
  try{
    await sql.exec('CREATE SCHEMA enlighten_operational;');
    await sql.exec(await migration('202611270015_marketing_records.sql'));
    const enquiryId=randomUUID(),other=randomUUID();
    await sql.query("INSERT INTO enlighten_operational.marketing_records VALUES ($1,'Enquiry','{}',$2),($3,'Enquiry','{}',$4)",
      [enquiryId,randomUUID(),other,randomUUID()]);
    const adapter=tx=>({query:tx.query.bind(tx),rows:async(q,p)=>(await tx.query(q,p)).rows});
    const database={...adapter(sql),transaction:work=>sql.transaction(tx=>work(adapter(tx)))};
    const context={user,database,loadFittings:async()=>fittings,env:{RETINA_MOCKUP_EMAIL:'retina@example.test'}};
    await assert.rejects(getSalesMockupRequests({enquiryId},context),
      {statusCode:503,message:'Mockup requests are unavailable until the Sales mockup database update is applied.'});
    await sql.exec(await migration('202612210039_sales_mockup_requests.sql'));
    await sql.exec(await migration('202612210039_sales_mockup_requests.sql'));
    const items=recommendationCatalogue(fittings).map((option,index)=>({optionId:option.id,quantity:index+1,unit:index?'m':'pcs'}));
    const payload={id:randomUUID(),enquiryId,recipient:'retina@example.test',site:'Sample showroom',
      siteStage:'False ceiling and wiring complete',requiredBy:'2027-01-15',notes:'Use the presentation area.',items};
    assert.equal((await getSalesMockupRequests({enquiryId},context)).defaultRecipient,'retina@example.test');
    await assert.rejects(saveSalesMockupRequest(payload,{...context,user:{...user,appAccess:'Viewer'}}),{statusCode:403});
    await assert.rejects(getSalesMockupRequests({enquiryId},{...context,user:{...user,departmentKey:'accounts'}}),{statusCode:403});
    await assert.rejects(saveSalesMockupRequest({...payload,recipient:'retina@example.test\r\nBcc: other@example.test'},context),/valid Retina email/);
    await assert.rejects(saveSalesMockupRequest({...payload,items:[{...items[0],optionId:'missing'}]},context),{statusCode:409});
    const draft=await saveSalesMockupRequest(payload,context);
    assert.equal(draft.status,'draft');
    assert.deepEqual(draft.items.map(item=>item.article),['RT-SM1','RT-PL1']);
    assert.equal((await saveSalesMockupRequest(payload,context)).version,draft.version);
    await assert.rejects(saveSalesMockupRequest({...payload,notes:'Stale edit'},context),{statusCode:409});
    assert.deepEqual((await getSalesMockupRequests({enquiryId:other},context)).requests,[]);
    await assert.rejects(sendSalesMockupRequest({id:draft.id,enquiryId:other,expectedVersion:draft.version},context),{statusCode:404});
    const sendPayload={id:draft.id,enquiryId,expectedVersion:draft.version};
    const unsent=await sendSalesMockupRequest(sendPayload,{...context,
      sendMail:async()=>{throw Object.assign(new Error('Unavailable'),{mailDelivery:'unsent'});}});
    assert.equal(unsent.status,'draft');
    assert.ok(unsent.sendError);
    sendPayload.expectedVersion=unsent.version;

    let releaseSend,notifyClaim;
    const claimed=new Promise(resolve=>{notifyClaim=resolve;});
    const waitToSend=new Promise(resolve=>{releaseSend=resolve;});
    const delivered=[];
    const sender={...context,sendMail:async message=>{delivered.push(message);notifyClaim();await waitToSend;}};
    const firstSend=sendSalesMockupRequest(sendPayload,sender);
    await claimed;
    try{
      assert.equal((await sendSalesMockupRequest(sendPayload,sender)).status,'sending');
    }finally{releaseSend();}
    const sent=await firstSend;
    assert.equal(sent.status,'sent');
    assert.equal((await sendSalesMockupRequest(sendPayload,sender)).status,'sent');
    assert.equal(delivered.length,1);
    assert.deepEqual(delivered[0].to,['retina@example.test']);
    assert.match(delivered[0].body,/RT-SM1.*1 pcs/);
    assert.match(delivered[0].body,/RT-PL1.*2 m/);
    assert.match(delivered[0].body,/False ceiling and wiring complete/);
    assert.match(delivered[0].body,/2027-01-15/);
    assert.equal((await getSalesMockupRequests({enquiryId},context)).requests[0].status,'sent');

    const second=await saveSalesMockupRequest({...payload,id:randomUUID()},context);
    const uncertain={id:second.id,enquiryId,expectedVersion:second.version};
    const uncertainResult=await sendSalesMockupRequest(uncertain,{...context,sendMail:async()=>{throw new Error('Transport timeout');}});
    assert.equal(uncertainResult.status,'unconfirmed');
    assert.equal((await sendSalesMockupRequest(uncertain,sender)).status,'unconfirmed');
    assert.equal(delivered.length,1);
  }finally{await sql.close();}
});

test('mail transport distinguishes a confirmed rejection from an ambiguous send',async()=>{
  const message={to:['retina@example.test'],cc:[],bcc:[],subject:'Mockup',body:'Test only'};
  await assert.rejects(sendMomMail(message,{getToken:async()=>'',request:async()=>assert.fail('No token')}),{mailDelivery:'unsent'});
  await assert.rejects(sendMomMail(message,{getToken:async()=>'fixture',request:async()=>({ok:false,status:403})}),{mailDelivery:'unsent'});
  await assert.rejects(sendMomMail(message,{getToken:async()=>'fixture',request:async()=>({ok:false,status:503})}),
    error=>error.statusCode===503&&error.mailDelivery===undefined);
});
