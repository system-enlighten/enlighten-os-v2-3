import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {createIntakeWorker} from '../api/intake-worker.js';
import {existingPreviewDriveAccount,validationBranch,validationMailboxAddress,validationSender} from '../server/isolated-validation.js';
import {createIntakeMailbox,intakeAttachments} from '../server/intake-mail.js';
import {sendMomMail} from '../server/mom-mail.js';
import {operationalPreviewFailures,operationalProductionFailures} from '../server/preview-isolation.js';
import {createDatabase} from '../server/supabase-db.js';
import {pollDrawingMailbox} from '../server/mailbox-poller.js';
import {createDriveAttachments} from '../server/drive-attachments.js';

const ref='mypofxuvupmrgjqeczmd';
const production='rxkzjdwldynxcsayvjbm';
const env={
  VERCEL_ENV:'preview',VERCEL_URL:'fixture.example.test',VERCEL_GIT_COMMIT_REF:validationBranch,
  ENLIGHTEN_ISOLATED_VALIDATION:'1',SUPABASE_OPERATIONAL_ACCESS:'1',SUPABASE_DIRECT_OPERATIONAL_READS:'1',
  ENLIGHTEN_VALIDATION_MAIL_SECRET:'preview_fixture_only_secret_long_enough',
  SUPABASE_PREVIEW_PROJECT_REF:ref,SUPABASE_PRODUCTION_PROJECT_REF:production,
  SUPABASE_PREVIEW_DATABASE_URL:`postgres://enlighten_release_preview:unused@db.${ref}.supabase.co:5432/enlighten_release_validation`,
  PROJECTS_DRIVE_ROOT_FOLDER_ID:'fixtureOnly',SUPABASE_PREVIEW_DRIVE_ROOT_ID:'fixtureOnly',
  ENLIGHTEN_VALIDATION_DRIVE_ROOT_ID:'fixtureOnly',SUPABASE_PRODUCTION_DRIVE_ROOT_ID:'productionOnly',
  GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON:JSON.stringify({client_email:'enlighten-validation@fixture-project.iam.gserviceaccount.com',
    private_key:'unused'})
};

test('disposable target is required before a pool or a real storage client can be selected',async()=>{
  assert.deepEqual(operationalPreviewFailures(env),[]);
  for (const override of [
    {VERCEL_GIT_COMMIT_REF:'supabase-consolidated'},
    {ENLIGHTEN_ISOLATED_VALIDATION:undefined},
    {SUPABASE_PREVIEW_DATABASE_URL:env.SUPABASE_PREVIEW_DATABASE_URL.replace('/enlighten_release_validation','/postgres')},
    {SUPABASE_PREVIEW_DATABASE_URL:env.SUPABASE_PREVIEW_DATABASE_URL.replace('enlighten_release_preview:','postgres:')},
    {SUPABASE_PREVIEW_DATABASE_URL:env.SUPABASE_PREVIEW_DATABASE_URL+'?options=unsafe'},
    {SUPABASE_PREVIEW_DATABASE_URL:env.SUPABASE_PREVIEW_DATABASE_URL.replace(ref,production)},
    {ENLIGHTEN_VALIDATION_DRIVE_ROOT_ID:'productionOnly'},
    {GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON:undefined}
  ]) {
    const attempted={...env,...override};
    assert.notEqual(operationalPreviewFailures(attempted).length,0);
    const db=createDatabase({env:attempted,PoolClass:class {constructor(){assert.fail('pool must not be created');}}});
    await assert.rejects(db.rows('SELECT 1'),/Validation database access disabled/);
  }
  assert(operationalProductionFailures({...env,VERCEL_ENV:'production',VERCEL_GIT_COMMIT_REF:'main'})
    .includes('validation-must-use-preview'));
});

test('the approved existing Drive identity is constrained to the fixture tree',async()=>{
  const runtime={...env,GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON:JSON.stringify({client_email:existingPreviewDriveAccount,
    private_key:'fixture-test-key'})};
  assert.deepEqual(operationalPreviewFailures(runtime),[]);
  assert.notEqual(operationalPreviewFailures({...runtime,GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON:
    JSON.stringify({client_email:'unapproved-preview@enlighten-os.iam.gserviceaccount.com',private_key:'x'})}).length,0);
  const calls=[];
  const request=async(input,options)=>{
    const url=new URL(input);
    calls.push([url.pathname,options.method,url.searchParams.get('alt')]);
    const id=url.pathname.split('/').at(-1);
    if (url.searchParams.get('alt')) return new Response('AC1014');
    const parents={fixtureOnly:[],fixtureFile:['fixtureOnly'],otherFile:[],otherFolder:[]}[id];
    assert(parents);
    return Response.json({id,parents,size:6,trashed:false});
  };
  const drive=createDriveAttachments({env:runtime,request,getToken:async()=>'fixture'});
  assert.equal((await drive.download('fixtureFile')).toString(),'AC1014');
  await assert.rejects(drive.download('otherFile',{file:{size:6}}),{statusCode:403});
  await assert.rejects(drive.copy('otherFile','fixtureOnly','name'),{statusCode:403});
  await assert.rejects(drive.children('otherFolder'),{statusCode:403});
  assert.equal(calls.filter(([,method,alt])=>method==='POST'||alt==='media').length,1);
});

test('Preview worker requires a separate secret and uses synthetic mail and attachment bytes',async()=>{
  const never=()=>assert.fail('live Gmail transport must not run');
  const mailbox=createIntakeMailbox({env,request:never,getToken:never});
  const list=await mailbox.threads('Label_Validation');
  const message=await mailbox.message(list.threads[0].id);
  assert.equal((await mailbox.profile()).emailAddress,validationMailboxAddress);
  assert.equal((await intakeAttachments(message,mailbox)[0].bytes()).toString(),'AC1014');
  await sendMomMail({},{env,request:never,getToken:never});
  let polled=0,status;
  const handler=createIntakeWorker({env,poll:async({env:settings,mailbox:sink})=>{
    assert.equal(settings.EMAIL_ALLOWED_SENDERS,validationSender);
    assert.equal((await sink.profile()).emailAddress,validationMailboxAddress);
    const id='validation-receipt@example.test';
    assert.deepEqual(await sink.sent(id),{messages:[]});
    await sink.send(Buffer.from('Message-ID: <'+id+'>\r\n\r\nFixture').toString('base64url'));
    assert.deepEqual(await sink.sent(id),{messages:[{id}]});
    polled++;
    return {processed:1,sent:1};
  }});
  const res={setHeader(){},status(value){status=value;return this;},json(){}};
  await handler({method:'POST',headers:{authorization:'Bearer production-token'}},res);
  assert.equal(status,401);
  await handler({method:'POST',headers:{authorization:'Bearer '+env.ENLIGHTEN_VALIDATION_MAIL_SECRET}},res);
  assert.equal(status,200);
  assert.equal(polled,1);
});

const embedded=process.env.ENLIGHTEN_TEST_PGLITE_MODULE;
test('fixture mail stages a drawing, reaches only the sink, and skips the second poll',
  {skip:!embedded&&'Embedded PostgreSQL module is required'},async()=>{
    const {PGlite}=await import(embedded);
    const pg=new PGlite();
    const destination=tx=>({query:(...args)=>tx.query(...args),rows:async(...args)=>(await tx.query(...args)).rows});
    const database={...destination(pg),transaction:run=>pg.transaction(tx=>run(destination(tx)))};
    const fixtureEnv={...env,SUPABASE_DIRECT_OPERATIONAL_WRITES:'1'};
    const handler=createIntakeWorker({env:fixtureEnv,poll:options=>pollDrawingMailbox({...options,database})});
    const req={method:'POST',headers:{authorization:'Bearer '+env.ENLIGHTEN_VALIDATION_MAIL_SECRET}};
    let status,result;
    const res={setHeader(){},status(value){status=value;return this;},json(value){result=value;}};
    try {
      await pg.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;');
      await pg.exec(await readFile(new URL('../supabase/migrations/202611260000_operational_base.sql',import.meta.url),'utf8'));
      for (const [email,appAccess] of [[validationMailboxAddress,'Admin'],[validationSender,'User']]) {
        await pg.query('INSERT INTO enlighten_operational.people(cells) VALUES($1::jsonb)',
          [JSON.stringify({email,userId:email,active:true,appAccess})]);
      }
      await handler(req,res);
      assert.equal(status,200);
      assert.deepEqual(result,{ok:true,processed:1,sent:1,failed:0,uncertain:0});
      await handler(req,res);
      assert.equal(status,200);
      assert.deepEqual(result,{ok:true,processed:0,sent:0,failed:0,uncertain:0});
      const [row]=await database.rows('SELECT cells FROM enlighten_operational.email_drawing_intakes');
      assert.equal(row.cells.status,'Awaiting confirmation');
      assert.equal(JSON.parse(row.cells.detailsJson).files[0].name,'validation.dwg');
      const [ledger]=await database.rows('SELECT cells FROM enlighten_operational.email_intake_messages');
      assert.ok(ledger.cells.pollerDeliveredAt);
    } finally {await pg.close();}
  });
