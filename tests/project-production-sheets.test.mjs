import assert from 'node:assert/strict';
import test from 'node:test';
import {projectProductionSheets,productionSheetColumns} from '../src/project-production-sheets.mjs';

test('production sheets preserve circuits, finish variants and exact quantities at each linear cut length',()=>{
 const data={
  headers:['CN','FLOOR','HOUSINGNUMBER','TYPE','LENGTHINMETRE','LENGTH','BODY_COLOR','BEAM ANGLE','RETINA SKU','BOM REVISION','PARTS REQUIRED'],
  rows:[
   ['A1','GF','D1CS.3S','Downlight','','','Black','24','D-SKU','3','Driver D1'],
   ['A1','GF','D1CS.3S','Downlight','','','Black','24','D-SKU','3','Driver D1'],
   ['A1','GF','D1CS.3S','Downlight','','','White','36','D-SKU','3','Driver D1'],
   ['A2','GF','L1','Linear','1.25','','White','','PROFILE-1'],
   ['A2','GF','L1','Linear','','1250 mm','white','','PROFILE-1'],
   ['A2','GF','L1','Linear','','2 m','White','','PROFILE-1'],
   ['A2','1F','L1','Linear','1.25','','White','','PROFILE-1']
  ]
 };
 const zones=[{floor:'GF',zoneCode:'A',area:'Lobby'},{floor:'1F',zoneCode:'A',area:'Bedroom'}];
 const model=projectProductionSheets(data,zones);
 assert.deepEqual(model.basic.map(row=>[row.sku,row.zone,row.count,row.beam,row.bomRevision,row.parts,row.finishes]),[
  ['D-SKU','Lobby',2,'24','3','Driver D1','Body Color: Black'],
  ['D-SKU','Lobby',1,'36','3','Driver D1','Body Color: White']
 ]);
 assert.deepEqual(model.linear.map(row=>[row.sku,row.zone,row.circuit,row.lengthMm,row.count]),[
  ['PROFILE-1','Lobby','A2',1250,2],['PROFILE-1','Lobby','A2',2000,1],['PROFILE-1','Bedroom','A2',1250,1]
 ]);
 assert.equal(model.linear.reduce((total,line)=>total+line.count*line.lengthMm,0),5750);
 assert.equal(productionSheetColumns(false,model.basic).some(([key])=>key==='parts'),true);
 assert.equal(productionSheetColumns(true,model.linear).some(([key])=>key==='lengthMm'),true);
});

test('missing codes and cut lengths are reported without dropping the latter from the linear count',()=>{
 const data={headers:['CN','HOUSINGNUMBER','FINISHED CUT LENGTH MM'],rows:[
  ['B1','L2',''],
  ['B2','L2','123.4'],
  ['B3','','700'],
  ['','D1','']
 ]};
 const model=projectProductionSheets(data);
 assert.equal(model.linear[0].lengthMm,null);
 assert.equal(model.linear[0].count,1);
 assert.match(model.linear[0].note,/Cut length missing/);
 assert.equal(model.linear[1].lengthMm,123);
 assert.match(model.linear[1].note,/Confirm rounded cut length/);
 assert.deepEqual(model.unassigned,['Output row 3 · B3 has no product code.']);
 assert.equal(model.basic[0].note,'Circuit missing');
});

test('the chosen manufacturer article is carried through from saved Product Assessment',()=>{
 const data={headers:['CN','HOUSINGNUMBER'],rows:[['C1','D1']]};
 const assessment={groups:{'D1|pcs':{selectedId:'option-1',options:[{id:'option-1',brand:'Retina',article:'Approved-01'}]}}};
 assert.equal(projectProductionSheets(data,[],[],assessment).basic[0].article,'Retina · Approved-01');
});
