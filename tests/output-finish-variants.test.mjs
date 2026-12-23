import assert from 'node:assert/strict';
import test from 'node:test';
import {finishVariantDescription,scheduleFinishImageKey} from '../src/finish-variants.mjs';
import {applyOutputEdits,outputDownloadText,scheduleFinishColourSelection,sourceFieldValues} from '../src/technical-editing.mjs';
import {compareOutput,mergeOutputReview} from '../src/output-reconcile.mjs';
import {designRequirements,orderScheduleFinishRows,scheduleItemsForLinkedOffer,submissionReviewItems,vendorScheduleGroups} from '../src/vendor-schedule-requirements.mjs';
import {vendorScheduleExcelRows} from '../src/vendor-schedule-excel.mjs';

const code='D1CS.3S';
const design={
 headers:['HANDLE','CN','HOUSINGNUMBER','BEAM ANGLE','IP'],
 rows:Array.from({length:63},(_,index)=>[
  String(index+1),'A'+(index+1),code,index<41?'15':index<60?'36':'24','40'
 ])
};

test('submission review uses exact current finish requirements and preserves earlier offer links',()=>{
 const source={headers:['CN','HOUSINGNUMBER','LENGTHINMETRE','Body Color','IP','Control'],rows:[
  ['A1','L.CS.S2','17.141','Black','','On/Off'],
  ['A2','L.CS.S2','12.293','White','','On/Off'],
 ]};
 const [black,white]=vendorScheduleGroups(source,{}).map(group=>({...group,requirements:designRequirements(source,group,[])}));
 const legacy={id:'L.CS.S2|m|IP:',code:'L.CS.S2',quantity:29.434,unit:'m',requirements:'Earlier track requirement'};
 const issuedWhite={...white,quantity:10,requirements:'Control: DALI',customization:'Earlier finish note'};
 const currentWhite={...white,customization:''};
 const review=submissionReviewItems([issuedWhite,legacy],[black,currentWhite,{...black,id:'Unrelated|m|IP:65|FINISH:xyz'}]);
 assert.deepEqual([...review.keys()],[white.id,black.id,legacy.id]);
 assert.deepEqual(review.get(black.id).finishes,{bodyColor:'Black'});
 assert.deepEqual(review.get(white.id).finishes,{bodyColor:'White'});
 assert.equal(review.get(white.id).requirements,'Control: On/Off');
 assert.equal(review.get(white.id).quantity,12.293);
 assert.equal(review.get(white.id).issuedQuantity,10);
 assert.equal(review.get(white.id).customization,'');
 assert.equal(review.get(legacy.id).earlierFinishRequirement,true);
 assert.equal(review.get(legacy.id).requirements,legacy.requirements);
 assert.equal(review.get(legacy.id).quantity,29.434);
 assert.equal(issuedWhite.requirements,'Control: DALI');
});

test('earlier fitting links remain accessible after a finish split without crossing IP ratings',()=>{
 const source={headers:['CN','HOUSINGNUMBER','IP','Body Color'],rows:[
  ['A1',code,'40','Black'],['A2',code,'40','White'],['A3',code,'40',''],['A4',code,'65','Black'],
 ]};
 const items=vendorScheduleGroups(source,{});
 const base=code+'|pcs';
 const [black,white,plain]=items;
 assert.deepEqual(scheduleItemsForLinkedOffer(items,{itemId:base+'|IP:40'}),[black,white,plain]);
 assert.deepEqual(scheduleItemsForLinkedOffer(items,{itemId:base,product:{specs:{ip:'IP40'}}}),[black,white,plain]);
 assert.deepEqual(scheduleItemsForLinkedOffer(items,{itemId:white.id}),[white]);
 assert.deepEqual(scheduleItemsForLinkedOffer(items,{itemId:plain.id,reviewItem:{finishes:{}}}),[plain]);
 assert.deepEqual(scheduleItemsForLinkedOffer(items,{itemId:base+'|IP:40|FINISH:old'}),[]);
});

test('schedule and Excel keep finish variants of the same fitting and IP rating together',()=>{
 const source={headers:['CN','HOUSINGNUMBER','IP','Body Color','Reflector Color'],rows:[
  ['A1',code,'40','Black','Gun metal'],['A2','D1CR.3S','40','',''],
  ['A3',code,'65','Black','Gun metal'],['A4',code,'40','White','Chrome'],
 ]};
 const items=vendorScheduleGroups(source,{});
 const [black,recessed,otherRating,white]=items;
 assert.deepEqual(orderScheduleFinishRows(items),[black,white,recessed,otherRating]);
 assert.deepEqual(items,[black,recessed,otherRating,white]);
 const exported=vendorScheduleExcelRows({items}).slice(5);
 assert.deepEqual(exported.map(row=>[row[1],row.at(-1)]),[
  [code,'Body Color: Black · Reflector Color: Gun metal'],
  [code,'Body Color: White · Reflector Color: Chrome'],
  ['D1CR.3S',''],
  [code,'Body Color: Black · Reflector Color: Gun metal'],
 ]);
});

test('finish assignments split the same 63 fixtures with their own beam angles and stable image keys',()=>{
 const white=Array.from({length:41},(_,rowIndex)=>({rowIndex,field:'bodyColor',value:rowIndex?'matte white':'Matte White'}));
 const black=Array.from({length:19},(_,index)=>({rowIndex:index+41,field:'bodyColor',value:'Black'}));
 const updated=applyOutputEdits(design,[...white,...black]);
 const before=vendorScheduleGroups(design,{});
 assert.deepEqual(before.map(group=>[group.id,group.quantity]),[[code+'|pcs|IP:40',63]]);
 const groups=vendorScheduleGroups(updated,{});
 assert.deepEqual(groups.map(group=>[group.finishes.bodyColor,group.quantity,designRequirements(updated,group,[]).match(/Beam angle \/ spread: (\d+)/)?.[1]]),[
  ['Matte White',41,'15'],['Black',19,'36'],[undefined,3,'24']
 ]);
 assert.equal(groups.reduce((sum,group)=>sum+group.quantity,0),63);
 assert.deepEqual(scheduleFinishColourSelection(updated,groups[0].sourceIndices),['bodyColor','trimColor','reflectorColor']);
 assert.equal(scheduleFinishColourSelection(updated,groups[2].sourceIndices),undefined);
 assert.equal(new Set(groups.map(group=>scheduleFinishImageKey(group.id))).size,3);
 const reordered={...updated,rows:[...updated.rows].reverse()};
 assert.deepEqual(new Set(vendorScheduleGroups(reordered,{}).map(group=>group.id)),new Set(groups.map(group=>group.id)));
 assert.match(finishVariantDescription(groups[0].finishes),/Body Color: Matte White/);
 assert.equal(vendorScheduleExcelRows({items:groups})[5].at(-1),'Body Color: Matte White');
});

test('a drawing refresh preserves all three finishes by fixture handle and excludes them from CAD export',()=>{
 const updated=applyOutputEdits(design,[
  {rowIndex:0,field:'trimColor',value:'White'},
  {rowIndex:0,field:'reflectorColor',value:'Silver'},
  {rowIndex:0,field:'bodyColor',value:'Black'}
 ]);
 const drawing={...design,rows:[...design.rows].reverse()};
 const review=compareOutput(updated,drawing);
 assert.deepEqual(review.changes,[]);
 const merged=mergeOutputReview(review,{});
 const index=merged.rows.findIndex(row=>row[0]==='1');
 assert.equal(sourceFieldValues(merged,[index],'trimColor')[0].value,'White');
 assert.equal(sourceFieldValues(merged,[index],'reflectorColor')[0].value,'Silver');
 assert.equal(sourceFieldValues(merged,[index],'bodyColor')[0].value,'Black');
 assert.equal(outputDownloadText(merged).split('\n')[0],design.headers.join('\t'));
 assert.equal(vendorScheduleGroups(merged,{}).length,2);
});

test('linear lengths remain measured independently within each finish group',()=>{
 const linear={headers:['CN','HOUSINGNUMBER','LENGTHINMETRE','Trim Colour'],
  rows:[['A1','L1','1.25','Bronze'],['A2','L1','0.75','bronze'],['A3','L1','3','Black']]};
 assert.deepEqual(vendorScheduleGroups(linear,{}).map(group=>[group.finishes.trimColor,group.quantity,group.unit]),[
  ['Bronze',2,'m'],['Black',3,'m']
 ]);
 const changed=applyOutputEdits(linear,[{rowIndex:0,field:'trimColor',value:'Black'}]);
 assert.deepEqual(changed.headers,linear.headers);
});
