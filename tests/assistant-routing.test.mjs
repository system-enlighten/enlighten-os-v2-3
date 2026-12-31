import {test} from 'node:test';
import assert from 'node:assert/strict';
import {suggest} from '../public/enlighten-assistant.mjs';
import {catalogue} from '../src/agent-list.mjs';
test('voice and typed phrases suggest only permitted agents',()=>{
 const ids=catalogue.map(a=>a.id);
 for(const [q,id] of Object.entries({'overdue invoices':'accounts','project deadlines':'coordinator','priorities today':'management','missing concepts':'archive','sales proposals':'sales','follow-ups':'relationships','directory':'directory','case study':'content','research architects':'research'}))assert.equal(suggest(q,ids),id);
 assert.equal(suggest('outstanding invoices',['research']),'')
})
