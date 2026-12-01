import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createIntakeWorker} from '../api/intake-worker.js';
import {pollDrawingMailbox} from '../server/mailbox-poller.js';

const project='rxkzjdwldynxcsayvjbm';
const address='drawing@example.test';
const start=Date.parse('2026-11-28T00:00:00Z');
const env={
  VERCEL_ENV:'production',VERCEL_GIT_COMMIT_REF:'main',SUPABASE_PRODUCTION_ROUTING:'1',
  SUPABASE_OPERATIONAL_ACCESS:'1',SUPABASE_DIRECT_OPERATIONAL_READS:'1',SUPABASE_DIRECT_OPERATIONAL_WRITES:'1',
  SUPABASE_PRODUCTION_OPERATIONAL_DATA_VERIFIED:'1',SUPABASE_PRODUCTION_PROJECT_REF:project,
  SUPABASE_PRODUCTION_DATABASE_URL:'postgresql://postgres:fixture@db.'+project+'.supabase.co:5432/postgres',
  SUPABASE_PRODUCTION_DRIVE_ROOT_ID:'production-root',GOOGLE_DRIVE_FOLDER_ID:'production-root',
  EMAIL_INTAKE_POLL_ENABLED:'1',EMAIL_INTAKE_LEGACY_DISABLED:'1',EMAIL_INTAKE_ADDRESS:address,
  EMAIL_ALLOWED_SENDERS:'sender@example.test',EMAIL_INTAKE_START_MS:String(start),
  EMAIL_INTAKE_PRODUCTION_MAILBOX:address,EMAIL_INTAKE_APP_URL:'https://example.test',
  EMAIL_INTAKE_PRODUCTION_ORIGIN:'https://example.test',EMAIL_INTAKE_WORKER_SECRET:'fixture-secret-012345678901234567890123'
};

test('production intake endpoint enforces environment, method and bearer credentials',async()=>{
  const calls=[];
  const poll=async ({pageToken})=>{calls.push(pageToken);return {processed:0,nextPageToken:'next'};};
  async function request(overrides={},settings=env) {
    const res={setHeader(){},status(value){this.statusCode=value;return this;},json(body){this.body=body;}};
    await createIntakeWorker({env:settings,poll})({
      method:'POST',headers:{authorization:'Bearer '+env.EMAIL_INTAKE_WORKER_SECRET},body:{pageToken:'cursor'},...overrides
    },res);
    return res;
  }
  assert.equal((await request({}, {...env,VERCEL_ENV:'preview'})).statusCode,404);
  assert.equal((await request({method:'GET'})).statusCode,405);
  assert.equal((await request({headers:{authorization:'Bearer invalid'}})).statusCode,401);
  assert.equal((await request({body:{pageToken:123}})).statusCode,400);
  assert.equal((await request()).body.nextPageToken,'next');
  assert.deepEqual(calls,['cursor']);
});

test('production poller checks the legacy handoff and mailbox before touching data',async()=>{
  const unavailable=new Proxy({},{get(){assert.fail('Unexpected external adapter access');}});
  for (const settings of [{...env,EMAIL_INTAKE_LEGACY_DISABLED:'0'},{...env,VERCEL_GIT_COMMIT_REF:'review'}]) {
    await assert.rejects(pollDrawingMailbox({env:settings,database:unavailable,mailbox:unavailable}),/Production handoff/);
  }
  await assert.rejects(pollDrawingMailbox({env,database:unavailable,mailbox:{
    profile:async()=>({emailAddress:'preview@example.test'})
  }}),/OAuth identity/);
});

test('production retry skips Gmail IDs already recorded by the legacy worker or a previous poll',async()=>{
  const ledger=new Set(['legacy-1']);
  const tx={
    rows:async (sql,args)=>{
      if (sql.includes('FROM enlighten_operational.people')) return [{cells:{active:true,userId:'admin',appAccess:'Admin'}}];
      if (sql.includes('project_roles')) return [];
      if (sql.includes('advisory_xact_lock')) return [{acquired:true}];
      if (sql.includes("cells->>'messageId'")) return ledger.has(args[0])?[{}]:[];
      assert.fail('Unexpected read '+sql);
    },
    query:async (sql,args)=>{
      assert.match(sql,/INSERT INTO enlighten_operational.email_intake_messages/);
      const id=JSON.parse(args[0]).messageId;
      assert(!ledger.has(id));
      ledger.add(id);
    }
  };
  const database={transaction:async fn=>fn(tx),rows:async()=>[]};
  const messages=['legacy-1','new-1','new-1'].map(id=>({
    id,internalDate:String(start),payload:{headers:[{name:'From',value:'nonmember@example.test'}]}
  }));
  const mailbox={profile:async()=>({emailAddress:address}),labels:async()=>({labels:[{
    id:'Label_1',name:'ENLIGHTEN_DRAWINGS',type:'user'
  }]}),threads:async()=>({threads:[{id:'thread'}]}),thread:async()=>({messages})};
  assert.equal((await pollDrawingMailbox({env,database,mailbox})).processed,1);
  assert.equal((await pollDrawingMailbox({env,database,mailbox})).processed,0);
  assert.deepEqual([...ledger],['legacy-1','new-1']);
});
