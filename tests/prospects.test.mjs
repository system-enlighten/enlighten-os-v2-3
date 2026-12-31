import {test} from 'node:test';
import assert from 'node:assert/strict';
import {findings,firmKey} from '../src/prospects.mjs';
import {buildMarketingDetails} from '../server/marketing-rules.js';
test('saved numbered report separates firms',()=>assert.deepEqual(findings('Intro\n1. Firm A\nProject A\n\n2. **Firm B**\nProject B\nIf you want more'),[{name:'Firm A',notes:'Project A'},{name:'Firm B',notes:'Project B'}]));
test('duplicate key',()=>assert.equal(firmKey('A.B studio'),firmKey('AB Studio')));
test('prospect handoff',()=>{
 const p={kind:'Relationship',title:'Example',owner:'Priyanka',prospectStage:'To verify',sourceUrl:'https://example.org'};
 assert.throws(()=>buildMarketingDetails(p));
 assert.equal(buildMarketingDetails({...p,nextDate:'2027-01-04'}).details.owner,'Priyanka');
 assert.throws(()=>buildMarketingDetails({...p,nextDate:'2027-01-04',sourceUrl:'javascript:test'}))
})
