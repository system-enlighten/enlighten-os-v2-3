import assert from 'node:assert/strict';
import test from 'node:test';
import {operationalRoutingFailures,productionTargetFailures} from '../server/preview-isolation.js';
import {createDatabase} from '../server/supabase-db.js';

const ref='abcdefghijklmnopqrst';
const env={VERCEL_ENV:'production',VERCEL_GIT_COMMIT_REF:'main',SUPABASE_PRODUCTION_ROUTING:'1',
  SUPABASE_OPERATIONAL_ACCESS:'1',SUPABASE_DIRECT_OPERATIONAL_READS:'1',SUPABASE_PRODUCTION_OPERATIONAL_DATA_VERIFIED:'1',
  SUPABASE_PRODUCTION_PROJECT_REF:ref,SUPABASE_PRODUCTION_DATABASE_URL:'postgresql://postgres:'+ 'fixture@db.'+ref+'.supabase.co:5432/postgres',
  SUPABASE_PRODUCTION_DRIVE_ROOT_ID:'production-root',GOOGLE_DRIVE_FOLDER_ID:'production-root',
  SUPABASE_PREVIEW_DRIVE_ROOT_ID:'preview-root',SUPABASE_DB_CA:'-----BEGIN CERTIFICATE-----'};

test('production routing requires the release context, explicit opt in and matching independent targets',()=>{
  assert.deepEqual(operationalRoutingFailures(env),[]);
  for (const changed of [{SUPABASE_PRODUCTION_ROUTING:'0'}, {VERCEL_GIT_COMMIT_REF:'supabase-consolidated'},
    {SUPABASE_PRODUCTION_PROJECT_REF:'mypofxuvupmrgjqeczmd'},
    {SUPABASE_PRODUCTION_OPERATIONAL_DATA_VERIFIED:''}, {GOOGLE_DRIVE_FOLDER_ID:'preview-root'}]) {
    assert.notEqual(operationalRoutingFailures({...env,...changed}).length,0);
  }
  assert.notEqual(productionTargetFailures({...env,SUPABASE_PRODUCTION_DATABASE_URL:env.SUPABASE_PRODUCTION_DATABASE_URL+'?host=elsewhere'}).length,0);
});

test('production pool uses only the verified production URL and enforces TLS',async()=>{
  class Pool {
    constructor(config) {
      assert.equal(config.connectionString,env.SUPABASE_PRODUCTION_DATABASE_URL);
      assert.equal(config.ssl.rejectUnauthorized,true);
    }
    on() {}
    async query() {return {rows:[]};}
    async end() {}
  }
  const db=createDatabase({env:{...env,SUPABASE_DATABASE_URL:'postgresql://irrelevant'},PoolClass:Pool});
  await db.rows('SELECT 1');
  await db.close();
  await assert.rejects(createDatabase({env:{...env,SUPABASE_PRODUCTION_ROUTING:'0'},PoolClass:Pool}).rows('SELECT 1'),
    /Operational access disabled/);
});

test('serverless production uses the verified transaction pooler with a transaction-local timeout',async()=>{
  const host='aws-1-ap-southeast-1.pooler.supabase.com';
  const configured='postgresql://postgres.'+ref+':fixture@'+host+':5432/postgres';
  const calls=[];
  class Pool {
    constructor(config) {
      assert.equal(config.connectionString,configured.replace(':5432/',':6543/'));
      assert.equal(config.ssl.rejectUnauthorized,true);
      assert.equal(config.statement_timeout,undefined);
    }
    on() {}
    async connect() {
      return {
        async query(sql,values) {
          calls.push([sql,values]);
          return {rows:[{result:1}]};
        },
        release(broken) {assert.equal(broken,false);}
      };
    }
  }
  const db=createDatabase({env:{...env,SUPABASE_PRODUCTION_DATABASE_URL:configured},PoolClass:Pool});
  assert.deepEqual(await db.transaction(tx=>tx.rows('SELECT $1::int AS result',[1]),{readOnly:true}),[{result:1}]);
  assert.deepEqual(await db.rows('SELECT $1::int AS result',[1]),[{result:1}]);
  assert.deepEqual(calls,[
    ["BEGIN READ ONLY; SET LOCAL statement_timeout = '15s'",undefined],
    ['SELECT $1::int AS result',[1]],['COMMIT',undefined],
    ["BEGIN; SET LOCAL statement_timeout = '15s'",undefined],
    ['SELECT $1::int AS result',[1]],['COMMIT',undefined]
  ]);
});

test('timer attendance uses the operational PostgreSQL row and fails closed on duplicate days',async()=>{
  const {readTimerAttendance}=await import('../server/attendance-timer-state.js');
  const cells={checkIn:'2026-11-29T04:30:00Z'};
  const tx={rows:async(sql,params)=>{
    assert.match(sql,/enlighten_operational[.]studio_attendance/);
    assert.deepEqual(params,['fixture|2026-11-29']);
    return [{cells}];
  }};
  assert.deepEqual(await readTimerAttendance(tx,'fixture','2026-11-29'),cells);
  await assert.rejects(readTimerAttendance({rows:async()=>[{cells},{cells}]},'fixture','2026-11-29'),{statusCode:409});
});
