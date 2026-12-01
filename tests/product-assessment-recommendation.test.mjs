import assert from 'node:assert/strict';
import test from 'node:test';
import {decodeAssessment} from '../server/product-assessment-format.js';
import {validateProductAssessment} from '../server/product-assessment-rules.js';
import {recommendationDecision, recommendationDecisionKey} from '../src/recommendations.mjs';

const fitting='DOWNLIGHT|pcs';
const option={id:'catalog-1',fittingId:'fitting-1',productId:'product-1',brand:'Example',
  article:'DL 01',price:'',quantity:'',remarks:'',ratings:[0,0,0,0],photo:null};

test('mixed catalogue recommendation decisions survive validation, storage and readback',()=>{
  const approved=recommendationDecisionKey(fitting,'DL 01');
  const declined=recommendationDecisionKey(fitting,'DL 02');
  const legacy='LINEAR|m';
  const input={groups:{
    [approved]:{options:[option],selectedId:option.id,recommendation:{code:'DL 01',status:'approved'}},
    [declined]:{options:[],selectedId:'',recommendation:{code:'DL 02',status:'declined'}},
    [legacy]:{options:[],selectedId:''}
  }};
  const normalized=validateProductAssessment(input);
  const payload=Buffer.from(JSON.stringify(normalized)).toString('base64');
  const readback=decodeAssessment({chunkCount:1},[{chunkIndex:0,base64:payload}]);
  assert.deepEqual(readback,input);
  assert.equal(recommendationDecision(readback,fitting,'DL 01'),'approved');
  assert.equal(recommendationDecision(readback,fitting,'DL 02'),'declined');
});

test('malformed and unselected approval decisions are rejected',()=>{
  for(const recommendation of [{code:'DL 01',status:'unknown'},{code:'DL 01',status:'approved'},
    {code:' ',status:'declined'}]){
    assert.throws(()=>validateProductAssessment({groups:{[fitting]:{options:[],selectedId:'',recommendation}}}),
      /Invalid product recommendation decision/);
  }
});
