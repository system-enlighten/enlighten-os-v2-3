import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {test} from 'node:test';
import {createDatabase} from '../server/supabase-db.js';

function fixture(disconnectAt) {
  const calls=[];
  const socketError=new Error('Connection terminated unexpectedly');
  const client=Object.assign(new EventEmitter(),{
    async query(sql) {
      calls.push(sql);
      if (sql===disconnectAt) {
        this.emit('error',socketError);
        throw socketError;
      }
    },
    release(broken) {calls.push(['release',broken]);}
  });
  class Pool extends EventEmitter {
    constructor(options) {
      super();
      assert.equal(options.ssl.rejectUnauthorized,true);
      assert.equal(options.keepAlive,true);
      assert.equal(options.max,1);
      assert.equal(options.statement_timeout,undefined);
    }
    async connect() {return client;}
    async end() {}
  }
  const db=createDatabase({PoolClass:Pool,maintenance:true,
    env:{SUPABASE_DATABASE_URL:'postgresql://fixture@localhost/db',SUPABASE_DB_CA:'-----BEGIN CERTIFICATE-----'}});
  return {db,client,calls,socketError};
}

test('a checked-out connection error between queries discards the client without an unhandled event',async()=>{
  const {db,client,calls,socketError}=fixture();
  await assert.rejects(db.transaction(async tx=>{
    client.emit('error',socketError);
    await tx.query('SELECT 1');
  }),{code:'PG_CONNECTION_LOST'});
  assert.deepEqual(calls,['BEGIN',['release',true]]);
  assert.equal(client.listenerCount('error'),0);
  await db.close();
});

test('a disconnect while acknowledging COMMIT is reported as uncertain',async()=>{
  const {db,calls}=fixture('COMMIT');
  await assert.rejects(db.transaction(tx=>tx.query('SELECT 1')),{code:'PREVIEW_COMMIT_UNKNOWN'});
  assert.deepEqual(calls,['BEGIN','SELECT 1','COMMIT',['release',true]]);
  await db.close();
});

test('ordinary importer failures roll back on the intact connection',async()=>{
  const {db,calls}=fixture();
  await assert.rejects(db.transaction(()=>{throw new Error('fixture conflict');}),/fixture conflict/);
  assert.deepEqual(calls,['BEGIN','ROLLBACK',['release',false]]);
  await db.close();
});

test('parallel transaction callers are serialized on a PostgreSQL client',async()=>{
  const {db,client}=fixture();
  let running=false;
  const issued=[];
  client.query=async sql=>{
    assert.equal(running,false);
    running=true;
    issued.push(sql);
    await new Promise(resolve=>setImmediate(resolve));
    running=false;
    return {rows:[]};
  };
  await db.transaction(tx=>Promise.all([tx.rows('SELECT 1'),tx.rows('SELECT 2'),tx.rows('SELECT 3')]));
  assert.deepEqual(issued,['BEGIN','SELECT 1','SELECT 2','SELECT 3','COMMIT']);
  await db.close();
});
