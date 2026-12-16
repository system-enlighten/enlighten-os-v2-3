import assert from 'node:assert/strict';
import test from 'node:test';
import {decodeAssessment} from '../server/product-assessment-format.js';
import {validateProductAssessment} from '../server/product-assessment-rules.js';
import {recommendationDecision, recommendationDecisionKey} from '../src/recommendations.mjs';
import {assessmentGroups,linkedAssessmentGroup,savedAssessmentGroup} from '../src/product-assessment.mjs';
import {identifyVendorAccessories,normalizeVendorAccessories} from '../src/vendor-product-accessories.mjs';
import {vendorScheduleGroups} from '../src/vendor-schedule-requirements.mjs';
import {buildColumnTable} from '../src/technical-column-logic.mjs';
import {selectedProductTechnicalRows} from '../src/product-technical.mjs';
import {finalScheduleRows,productQuantities} from '../src/project-product-documents.mjs';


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

test('assessment keeps each schedule IP variant, quantity, and vendor offer separate',()=>{
  const code='L1CS|033';
  const base=code+'|m';
  const design={
    headers:['CN','HOUSING NUMBER','TYPE','LENGTHINMETRES','IP rating'],
    rows:[
      ['A01',code,'Fill Light [Linear]','9.2','IP40'],
      ['A01',code,'Fill Light [Linear]','31.514','20'],
      ['A03',code,'Fill Light [Linear]','8','IP 54'],
    ],
  };
  const offers=[
    ['LOWBAY-150W',40,40],
    ['LOWBAY-20W BLACK',20,20],
    ['LOWBAY-20W WHITE',54,54],
  ];
  const products=offers.map(([article,itemRating,productRating],i)=>({
    id:'vendor-'+i,fittingType:code,scheduleItemId:base+'|IP:'+itemRating,
    products:[{id:'p'+i,brand:'ILC',specs:{article,ip:productRating}}],
  }));
  // A vendor can submit an equivalent with a different IP rating.
  products[0].products[0].specs.ip=20;
  // Old invitations identified the fitting by code and unit only.
  products[1].scheduleItemId=base;
  const {groups}=assessmentGroups(design,products,{splitVariants:true});
  assert.deepEqual(groups.map(({id,quantity,catalogOptions})=>[id,quantity,catalogOptions.map(o=>o.article)]),
    offers.map(([article,rating],i)=>[code+'|IP:'+rating+'|m',[9.2,31.514,8][i],[article]]));
  assert.deepEqual(vendorScheduleGroups(design,{}).map(g=>g.quantity),[9.2,31.514,8]);

  const option=groups[1].catalogOptions[0];
  const legacy={[base]:{selectedId:option.id,options:[{...option,quantity:83.464,ratings:[2,3,4,5]}]}};
  assert.deepEqual(groups.map(g=>savedAssessmentGroup(g,legacy,groups).selectedId),['',option.id,'']);
  const saved=validateProductAssessment({groups:Object.fromEntries(groups.map(g=>[
    g.id,{options:g.catalogOptions,selectedId:g.catalogOptions[0].id},
  ]))});
  const circuits=buildColumnTable(design).rows;
  assert.deepEqual(selectedProductTechnicalRows(circuits,saved,products,design).rows.map(row=>[row.selectedProduct.article,row.quantity]),
    offers.map(([article],i)=>[article,['9.2 m','31.514 m','8 m'][i]]));
  assert.deepEqual(finalScheduleRows(productQuantities(design,products).groups,products,saved).map(row=>row.quantity),[9.2,31.514,8]);
});

test('accessory selections are saved per option and survive catalogue refresh and vendor edits',()=>{
  const accessories=[{name:'Kit',article:'K-1',quantity:1,unit:'pcs'},{name:'Bracket',article:'B-1',quantity:2,unit:'pcs'}];
  const [kit,bracket]=identifyVendorAccessories(accessories);
  const vendorEdit=normalizeVendorAccessories([{...bracket},{...kit,name:'Suspension kit',quantity:3,drawingUrl:'https://drive.google.com/file/d/drawing-id/view'}]);
  assert.deepEqual(identifyVendorAccessories(vendorEdit).map(item=>item.id),[bracket.id,kit.id]);
  const alternative={...option,id:'catalog-2',productId:'product-2'};
  const stored=validateProductAssessment({groups:{[fitting]:{
    selectedId:option.id,options:[{...option,selectedAccessoryIds:[kit.id]},alternative],
  }}});
  const base64=Buffer.from(JSON.stringify(stored)).toString('base64');
  const readback=decodeAssessment({chunkCount:1},[{chunkIndex:0,base64}]);
  const refreshed=linkedAssessmentGroup({catalogOptions:[option,alternative]},readback.groups[fitting]);
  assert.deepEqual(refreshed.options.map(item=>item.selectedAccessoryIds),[[kit.id],undefined]);
  assert.throws(()=>validateProductAssessment({groups:{[fitting]:{
    selectedId:option.id,options:[{...option,selectedAccessoryIds:['invalid id']}],
  }}}),/Invalid accessory selections/);
});
