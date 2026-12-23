import assert from 'node:assert/strict';
import test from 'node:test';
import {decodeAssessment} from '../server/product-assessment-format.js';
import {validateProductAssessment} from '../server/product-assessment-rules.js';
import {recommendationDecision, recommendationDecisionKey} from '../src/recommendations.mjs';
import {assessmentGroups,linkedAssessmentGroup,savedAssessmentGroup} from '../src/product-assessment.mjs';
import {identifyVendorAccessories,normalizeVendorAccessories} from '../src/vendor-product-accessories.mjs';
import {vendorScheduleGroups} from '../src/vendor-schedule-requirements.mjs';
import {buildColumnTable,groupedQuantity} from '../src/technical-column-logic.mjs';
import {recommendationCatalogue} from '../src/recommendation-catalogue.mjs';
import {technicalFilterValues} from '../src/technical-filters.mjs';
import {productTechnicalHeaders,selectedProductTechnicalRows} from '../src/product-technical.mjs';
import {finalScheduleCsv,finalScheduleRows,groupFinalScheduleProducts,productQuantities,selectedProjectSpecSheets} from '../src/project-product-documents.mjs';


const fitting='DOWNLIGHT|pcs';
const option={id:'catalog-1',fittingId:'fitting-1',productId:'product-1',brand:'Example',
  article:'DL 01',price:'',quantity:'',remarks:'',ratings:[0,0,0,0],photo:null};

test('final product schedule includes only approved catalogue variants and retains assessed quantities for other rows',()=>{
 const code='L1CS|032';
 const catalogueProduct={id:'tube',brand:'Corvi',model:'Tube Linkable',specs:{manufacturerFamily:{models:
  [250,500,1000].map(size=>({id:'model-'+size,article:'Tube '+size,size:String(size),variants:[{
   id:'variant-'+size,sku:'Tube Linkable · Static · 4000K · 120°',
   configuration:{led:'Static',cct:'4000K',beam:'120'},
  }]})),
 }}};
 const products=[
  {id:'corvi',fittingType:'L1CS|316',products:[catalogueProduct]},
  {id:'vendor',fittingType:code,products:[{id:'vendor-tube',brand:'ILC',specs:{article:'Vendor tube'}}]},
 ];
 const catalogue=recommendationCatalogue(products);
 const [tube250,tube500,pending]=catalogue.filter(entry=>entry.exactProduct);
 const vendor=catalogue.find(entry=>entry.brand==='ILC');
 const ref=entry=>'catalog:'+entry.id;
 const output={headers:['CN','HOUSINGNUMBER','LENGTHINMETRES','Strong Recommendation'],rows:[
  ['A1',code,'.25',ref(tube250)],['A1',code,'.25',ref(tube250)],
  ['A2',code,'.5',ref(tube500)],['A3',code,'1',ref(pending)],
  ['A4',code,'2',''],['A5','L1CS|099','1',ref(pending)],
 ]};
 const approval=entry=>[recommendationDecisionKey(code+'|m',ref(entry)),{
  options:[entry],selectedId:entry.id,recommendation:{code:ref(entry),status:'approved'},
 }];
 const assessment={groups:Object.fromEntries([approval(tube250),approval(tube500),[code+'|m',{
  options:[{...vendor,quantity:4.5}],selectedId:vendor.id,
 }]])};
 const groups=productQuantities(output,products,[],assessment).groups;
 const rows=finalScheduleRows(groups,products,assessment);
 assert.deepEqual(rows.map(row=>[row.article,row.make,row.quantity]),[
  ['Tube 250','Corvi',.5],['Tube 500','Corvi',.5],['Vendor tube','ILC',3],
 ]);
 assert.ok(rows.slice(0,2).every(row=>row.colour.includes('4000K')&&row.beam==='120°'));
 assert.equal(new Set(rows.map(row=>row.sheetId)).size,3);
 assert.equal(selectedProjectSpecSheets(groups,products,assessment,{includeSavedOnly:true}).sheets.length,3);
 const unresolved=productQuantities(output,[],[],assessment).groups;
 assert.equal(selectedProjectSpecSheets(unresolved,[],assessment).sheets[0].complete,false);
});

test('final schedule groups matching Corvi variants across fitting types and shows the original piece lengths',()=>{
 const fittingCodes=['L1CS|032','L1CS|033'];
 const products=[{id:'corvi',fittingType:'L1CS|316',products:[{id:'tube',brand:'Corvi',model:'Tube Linkable',specs:{
  manufacturerFamily:{models:[250,500,1000].map(size=>({id:'model-'+size,article:'Tube '+size,size:String(size),variants:[{
   id:'v-'+size,sku:'Tube Linkable · Static · 4000K · 120°',configuration:{led:'Static',cct:'4000K',beam:'120'},
  }]}))},
 }}]}];
 const options=recommendationCatalogue(products).filter(entry=>entry.exactProduct);
 const ref=option=>'catalog:'+option.id;
 const design={headers:['CN','HOUSINGNUMBER','LENGTHINMETRES','Strong Recommendation'],rows:[
  ['A1',fittingCodes[0],'1',ref(options[2])],['A2',fittingCodes[0],'1',ref(options[2])],
  ['A3',fittingCodes[1],'1',ref(options[2])],['A4',fittingCodes[1],'1',ref(options[2])],
  ['A5',fittingCodes[0],'.5',ref(options[1])],['A6',fittingCodes[1],'.75',ref(options[1])],
  ['A7',fittingCodes[0],'.25',ref(options[0])],['A8',fittingCodes[1],'',ref(options[0])],
 ]};
 const assessment={groups:Object.fromEntries(fittingCodes.flatMap(code=>options.map(option=>[
  recommendationDecisionKey(code+'|m',ref(option)),{
   options:[option],selectedId:option.id,recommendation:{code:ref(option),status:'approved'},
  },
 ])))};
 const raw=finalScheduleRows(productQuantities(design,products,[],assessment).groups,products,assessment);
 assert.equal(raw.length,6);
 const grouped=groupFinalScheduleProducts(raw);
 assert.deepEqual(grouped.map(row=>[row.article,row.code,row.quantity,row.quantityLabel]),[
  ['Tube 1000',fittingCodes.join(' / '),4,'1 m × 4 pcs'],
  ['Tube 500',fittingCodes.join(' / '),1.25,'0.5 m × 1 pc\n0.75 m × 1 pc'],
  ['Tube 250',fittingCodes.join(' / '),.25,'0.25 m × 1 pc\n[length missing]'],
 ]);
 assert.equal(new Set(grouped.map(row=>row.sheetId)).size,3);
 assert.match(finalScheduleCsv(grouped),/"4","m","","1 m × 4 pcs"/);
 const adjusted=groupFinalScheduleProducts([{...raw[0],quantity:5},raw[3]])[0];
 assert.equal(adjusted.hasQuantityOverride,true);
 assert.equal(adjusted.quantity,7);
 assert.equal(adjusted.quantityLabel,'1 m × 4 pcs');
});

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

test('product technical table combines saved recommendations and assessment selections at source-row level',()=>{
 const base='D1|pcs';
 const fittings=[
  {id:'approved-family',fittingType:'OTHER',products:[{id:'family',brand:'Family make',imageUrl:'/technical-library/photo.png',specs:{
   article:'Family',manufacturerFamily:{models:[{id:'m',article:'Model',power:'20',variants:[
    {id:'v',sku:'Exact SKU',power:'12',flux:'850',configuration:{cct:'3000K',beam:'30'}},
   ]}]}},
  }]},
  {id:'assessed-fitting',fittingType:'D1',products:[{id:'p',brand:'Vendor',model:'Assessed',specs:{article:'Assessed'}}]},
 ];
 const options=recommendationCatalogue(fittings);
 const approved=options.find(option=>option.exactProduct);
 const assessed=options.find(option=>option.article==='Assessed');
 const design={headers:['CN','HOUSINGNUMBER','IP RATING','Strong Recommendation'],rows:[
  ['A1','D1','40','catalog:'+approved.id],
  ['A1','D1','40','catalog:'+approved.id],
  ['A1','D1','40','Other declined'],
  ['A2','D1','40','catalog:'+approved.id],
  ['A3','D2','40','catalog:'+approved.id],
  ['A4','D3','54','Legacy approval'],
  ['A4','D3','20','Legacy approval'],
  ['A5','D3','54','Other pending'],
 ]};
 const legacy={...option,brand:'Older make',article:'Legacy approval',id:'older'};
 const groups={
  [recommendationDecisionKey(base,'catalog:'+approved.id)]:{selectedId:approved.id,options:[approved],recommendation:{code:'catalog:'+approved.id,status:'approved'}},
  [base]:{selectedId:assessed.id,options:[assessed]},
  ['D3|pcs']:{selectedId:legacy.id,options:[legacy],recommendation:{code:'Legacy approval',status:'approved'}},
 };
 const stored=validateProductAssessment({groups});
 const {rows}=selectedProductTechnicalRows(buildColumnTable(design).rows,stored,fittings,design);
 assert.deepEqual(rows.map(row=>[row.cn,row.modelNo,row.quantity,row.sourceIndices]),[
  ['A1','Exact SKU','2 Pcs',[0,1]],['A1','Assessed','1 Pc',[2]],['A2','Exact SKU','1 Pc',[3]],
  ['A4','Legacy approval','1 Pc',[5]],['A4','Legacy approval','1 Pc',[6]],
 ]);
 assert.equal(rows[0].productName,'Model / Exact SKU');
 assert.equal(rows[0].productEnergy,'12 W');
 assert.equal(rows[0].productBrightness,'850 lm');
 assert.equal(rows[0].productPhoto.url,'/technical-library/photo.png');
});

test('schedule retains assessed IP variants without adding them to the invitation',()=>{
 const design={headers:['CN','HOUSINGNUMBER','IP Rating','Strong Recommendation'],rows:[
  ['A1','D1','40',''],['A2','D1','54',''],['A3','D2','20','Recommendation'],
 ]};
 const approvedKey=recommendationDecisionKey('D2|pcs','Recommendation');
 const assessment={groups:{
  'D1|IP:40|pcs':{selectedId:option.id,options:[option]},
  [approvedKey]:{selectedId:option.id,options:[option],recommendation:{code:'Recommendation',status:'approved'}},
 }};
 assert.deepEqual(vendorScheduleGroups(design,assessment).map(group=>group.id),['D1|pcs|IP:54']);
 assert.deepEqual(vendorScheduleGroups(design,assessment,[],false,{includeAssessed:true}).map(group=>[group.id,group.quantity]),[
  ['D1|pcs|IP:40',1],['D1|pcs|IP:54',1],
 ]);
});

test('vendor quote eligibility preserves assessment choices as IP groups split or collapse',()=>{
 const design={headers:['CN','HOUSINGNUMBER','IP Rating'],rows:[['A1','D1','40'],['A2','D1','54']]};
 const selected={selectedId:option.id,options:[option]};
 const base='D1|pcs',ip40='D1|IP:40|pcs',ip54='D1|IP:54|pcs';
 const groups={[base]:selected};
 assert.deepEqual(vendorScheduleGroups(design,{groups}),[]);
 assert.deepEqual(vendorScheduleGroups(design,{groups:{...groups,[ip54]:{selectedId:'',options:[option]}}}).map(g=>g.id),[base+'|IP:54']);
 const collapsed={...design,rows:[design.rows[0]]};
 assert.deepEqual(vendorScheduleGroups(collapsed,{groups:{[ip40]:selected}}),[]);
 assert.deepEqual(vendorScheduleGroups(collapsed,{groups:{[ip54]:selected}}).map(g=>g.id),[base+'|IP:40']);
});

test('product table shows brand and a concise name while keeping Corby configuration in technical columns',()=>{
 const design={headers:['CN','HOUSINGNUMBER','Strong Recommendation'],rows:[
  ['A1','L1',''],['A2','D1',''],['A3','D2',''],
 ]};
 const configuration={led:'Static',cct:'4000K',beam:'120',reflector:'Not Applicable',trim:'Not Applicable',control:'On/Off'};
 const generated='Tube Linkable · Static · 4000K · 120° · Not Applicable · Not Applicable · On/Off';
 const products=[
  {id:'tube',fittingType:'L1',products:[{id:'corby',brand:'Corby',model:'Tube Linkable',specs:{
   manufacturerFamily:{models:[{id:'m',article:'Tube Linkable',variants:[{id:'v',sku:generated,configuration}]}]},
  }}]},
  {id:'alpha',fittingType:'D1',products:[{id:'a',brand:'ILC',model:'ALPHA -20W (IP40 C-W)',specs:{article:'ALPHA -20W (IP40 C-W)'}}]},
  {id:'mini',fittingType:'D2',products:[{id:'b',brand:'ILC',model:'MINI-S 20W (IP40 C-W)',specs:{article:'MINI-S 20W (IP40 C-W)'}}]},
 ];
 const catalog=recommendationCatalogue(products);
 const chosen=[catalog.find(item=>item.exactProduct),catalog.find(item=>item.code==='D1'),catalog.find(item=>item.code==='D2')];
 design.rows[0][2]='catalog:'+chosen[0].id;
 const groups=Object.fromEntries([[recommendationDecisionKey('L1|m',design.rows[0][2]),chosen[0]],
  ['D1|pcs',chosen[1]],['D2|pcs',chosen[2]]].map(([id,entry],index)=>[id,{
   selectedId:entry.id,options:[entry],...(index===0?{recommendation:{code:design.rows[0][2],status:'approved'}}:{}),
  }]));
 const {rows}=selectedProductTechnicalRows(buildColumnTable(design).rows,validateProductAssessment({groups}),products,design);
 assert.deepEqual(productTechnicalHeaders.slice(3,5),['BRAND','NAME / MODEL NO.']);
 assert.deepEqual(rows.map(row=>technicalFilterValues(row,true).slice(3,5)),[
  ['Corby','Tube Linkable'],['ILC','ALPHA -20W (IP40 C-W)'],['ILC','MINI-S 20W (IP40 C-W)'],
 ]);
 assert.equal(rows[0].productColour,'Static | 4000K');
 assert.equal(rows[0].productOptics,'120°');
 assert.equal(rows[0].productControl,'On/Off');
 const fallback=selectedProductTechnicalRows(buildColumnTable(design).rows,{groups},[],design).rows[0];
 assert.equal(fallback.productName,'Tube Linkable');
});

test('legacy Corvi selections show Tube One, recorded design specs and grouped lengths',()=>{
 const selection={...option,id:'legacy',brand:'Corvi',
  article:'Tube Linkable · Static · 4000K · 120° · Not Applicable · Not Applicable · On/Off'};
 const design={
  headers:['CN','HOUSINGNUMBER','Length in metres','CMF','Beam Direction','Cut-out width (mm)','Illuminance'],
  rows:[1,1,0.5].map(length=>['A1','L1',length,'18 W/m, 1600 lm, 4000 K, 120°','Downward','24','300 lx']),
 };
 const assessment={groups:{'L1|m':{selectedId:selection.id,options:[selection]}}};
 const [tube]=selectedProductTechnicalRows(buildColumnTable(design).rows,assessment,[],design).rows;
 assert.deepEqual([
  tube.productBrand,tube.productName,tube.productBrightness,tube.productEnergy,tube.productOptics,
  tube.productAim,tube.productColour,tube.productControl,tube.productCutout,groupedQuantity(tube),
 ],['Corvi','Tube Linkable / Tube One','1600 lm','18 W/m','120°','Downward','4000K | Static','On/Off','24 mm','1 m × 2 pcs\n0.5 m × 1 pc']);
 assert.deepEqual(technicalFilterValues(tube,true).slice(-2),['24 mm','1 m × 2 pcs\n0.5 m × 1 pc']);
 const noFlux={...design,rows:design.rows.map(row=>row.map((value,index)=>index===3?'18 W/m, 4000 K':value))};
 const [missing]=selectedProductTechnicalRows(buildColumnTable(noFlux).rows,assessment,[],noFlux).rows;
 assert.equal(missing.productBrightness,'');
});

test('configured recommendation inherits family specifications when variant fields are empty',()=>{
 const product={id:'tube',brand:'Corvi',model:'Tube Linkable',specs:{
  power:'18 W',flux:'1600 lm',recess:'24',control:['On/Off'],specSheet:{aiming:'Downward'},
  manufacturerFamily:{models:[{id:'m',article:'Tube Linkable',variants:[
   {id:'v',sku:'Tube Linkable · Static · 4000K · 120°',configuration:{led:'Static',cct:'4000K',beam:'120°'}},
  ]}]},
 }};
 const products=[{id:'corvi',fittingType:'L1',products:[product]}];
 const chosen=recommendationCatalogue(products).find(item=>item.exactProduct);
 const code='catalog:'+chosen.id;
 const design={headers:['CN','HOUSINGNUMBER','LENGTH','Strong Recommendation'],rows:[['A1','L1','1000',code]]};
 const assessment={groups:{[recommendationDecisionKey('L1|m',code)]:{
  selectedId:chosen.id,options:[chosen],recommendation:{code,status:'approved'},
 }}};
 const [tube]=selectedProductTechnicalRows(buildColumnTable(design).rows,assessment,products,design).rows;
 assert.deepEqual([tube.productName,tube.productBrightness,tube.productEnergy,tube.productOptics,tube.productAim,tube.productControl,tube.productCutout],
  ['Tube Linkable / Tube One','1600 lm','18 W','120°','Downward','On/Off','24 mm']);
});
