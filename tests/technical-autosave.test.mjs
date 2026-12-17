import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createTechnicalAutosaveQueue} from '../src/technical-autosave-queue.mjs';

test('leaving a page waits for the current write and a more recent edit',async()=>{
 let edit,completeFirst;
 const writes=[];
 const first={dirty:true,ready:true,change:{},save:()=>new Promise(resolve=>{
  writes.push('first');
  completeFirst=resolve;
 })};
 edit=first;
 const queue=createTechnicalAutosaveQueue(()=>edit,()=>{});
 const active=queue.flush();
 await Promise.resolve();
 edit={dirty:true,ready:true,change:{},save:async()=>{writes.push('second');return true;}};
 const leaving=queue.finish();
 completeFirst(true);
 assert.equal(await active,true);
 assert.equal(await leaving,true);
 assert.deepEqual(writes,['first','second']);
 assert.equal(queue.pending(),false);
});

test('a failed write stays pending, does not loop, and can be retried',async()=>{
 let calls=0;
 const edit={dirty:true,ready:true,change:{},save:async()=>++calls===2};
 const results=[];
 const queue=createTechnicalAutosaveQueue(()=>edit,failed=>results.push(failed));
 assert.equal(await queue.finish(),false);
 assert.equal(queue.pending(),true);
 assert.equal(await queue.finish(),false);
 assert.equal(calls,1);
 assert.equal(await queue.flush(true),true);
 assert.equal(queue.pending(),false);
 assert.deepEqual(results,[true,false]);
});

test('a pending edit waits for its writer to be ready',async()=>{
 const edit={dirty:true,ready:false,change:{},save:async()=>true};
 const queue=createTechnicalAutosaveQueue(()=>edit,()=>{});
 assert.equal(await queue.finish(),false);
 edit.ready=true;
 assert.equal(await queue.finish(),true);
});
