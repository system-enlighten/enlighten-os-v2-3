import test from 'node:test';
import assert from 'node:assert/strict';
import {dashboardZoneKey,dashboardZoneRowKey,dashboardZoneRows} from '../src/dashboard-output-coverage.mjs';
import {dashboardReceiptCovers,dashboardReceivedPlan,dashboardReceivedZone} from '../src/dashboard-received-upload.js';
import {classifyReceivedDrawing,markNoCeiling} from '../server/drawing-classification.js';
import {editDashboardDrawingCoverage} from '../server/drawing-coverage.js';

const h={floorZoneId:'FZ-H',zoneCode:'H',floor:'2F',area:'Bath Room'};
const g={floorZoneId:'FZ-G',zoneCode:'G',floor:'2F',area:'Bath Room'};

test('zones G and H have separate dashboard rows even with the same floor and room',()=>{
  assert.deepEqual(dashboardZoneRows({},[g,h]),[g,h]);
  assert.notEqual(dashboardZoneRowKey(g),dashboardZoneRowKey(h));
  assert.equal(dashboardZoneKey(g),dashboardZoneKey(h),'existing work records are scoped by floor and area');
});

test('confirmed saves render locally while the dashboard refreshes',()=>{
  assert.deepEqual(dashboardZoneRows({floorZones:[h,g]}),[h,g]);
  assert.deepEqual(dashboardZoneRows({floorZones:[h]},[h,g]),[h,g]);
  assert.deepEqual(dashboardZoneRows({floorZones:[]}),[]);
  assert.deepEqual(dashboardZoneRows({floorZones:[h]},[]),[]);
});

test('legacy projects use zone codes from the saved zone map',()=>{
  const zones={G:{floor:'2F',room:'Bath Room'},H:{floor:'2F',room:'Bath Room'}};
  assert.deepEqual(dashboardZoneRows({zones}).map(zone=>zone.zoneCode),['G','H']);
});

test('revision coverage preserves the IDs of separately selected same-name zones',()=>{
  const selections=[g,h,g].map(zone=>dashboardReceivedZone(zone,'False Ceiling'));
  const file={name:'revision.dwg',size:256,type:'application/acad'};
  const plan=dashboardReceivedPlan('P',selections,file,'2026-12-10');
  assert.deepEqual(plan.parts[0].coverage,[g,h]);
  assert.equal(dashboardReceiptCovers(g,h),false);
  assert.equal(dashboardReceiptCovers({floor:g.floor,area:g.area},h),true);
});

function drawingDatabase(){
  const projectId='P';
  const rows=new Map();
  let sequence=0;
  const table=name=>{if(!rows.has(name))rows.set(name,[]);return rows.get(name);};
  const put=(name,cells)=>{
    const entry={record_id:++sequence,cells:{projectId,...cells}};
    table(name).push(entry);return entry;
  };
  put('projects',{});
  for(const zone of [g,h,{...h,floorZoneId:'FZ-I',zoneCode:'I'}])put('floor_zones',{...zone,active:true});
  put('drawing_register',{drawingId:'legacy',floor:g.floor,area:g.area,direction:'Received',drawingType:'FC',
    classified:true,driveFileId:'drive-old',fileId:'file-old',revisionNo:'R0'});
  put('files',{fileId:'file-old',linkedEntityId:'legacy',floor:g.floor,area:g.area,direction:'Received',
    driveFileId:'drive-old',fileName:'earlier.dwg'});
  put('design_dashboard',{floor:g.floor,area:g.area,fcReceived:true,layoutReceived:true});
  put('design_tasks',{taskType:'Lighting Layout / Wiring',floor:g.floor,area:g.area,designTaskId:'wiring'});
  put('line_of_work',{active:true,workflowVersion:'2',triggerDrawingType:'FC',triggerTaskType:'Lighting Layout / Wiring'});
  const tx={
    rows:async(sql,args)=>{
      if(sql.includes('project_entity_sequences'))return [{value:++sequence}];
      if(sql.includes('AS id')&&sql.includes('activity_log'))return [{id:++sequence}];
      const name=sql.match(/enlighten_operational\.(\w+)/)?.[1];
      if(sql.startsWith('INSERT INTO'))return [put(name,JSON.parse(args[0]))];
      if(sql.startsWith('SELECT'))return table(name).filter(entry=>!args?.length||entry.cells.projectId===args[0])
        .map(entry=>structuredClone(entry));
      throw Error(sql);
    },
    query:async(sql,args)=>{
      if(sql.startsWith('SELECT pg_advisory')||sql.startsWith('LOCK TABLE'))return;
      const name=sql.match(/enlighten_operational\.(\w+)/)?.[1];
      if(sql.startsWith('INSERT INTO'))return put(name,JSON.parse(args[0]));
      if(sql.startsWith('UPDATE'))return Object.assign(table(name).find(entry=>entry.record_id===args[1]).cells,JSON.parse(args[0]));
      throw Error(sql);
    }
  };
  return {projectId,table,put,database:{transaction:work=>work(tx)}};
}

const admin={authorized:true,active:true,appAccess:'Admin',userId:'E1',name:'Test admin'};

test('marking No ceiling on one zone keeps the shared drawing on its sibling zones',async()=>{
  const {projectId,table,put,database}=drawingDatabase();
  const coverage=[dashboardReceivedZone(g)];
  await markNoCeiling({projectId,coverage,unlinkReceived:true},{user:admin,database});
  const old=table('drawing_register').map(entry=>entry.cells);
  assert.deepEqual(old.map(row=>row.floorZoneId),['FZ-H','FZ-I']);
  assert.ok(old.every(row=>!row.trashed&&row.driveFileId==='drive-old'));
  assert.equal(table('design_dashboard').find(entry=>entry.cells.floorZoneId==='FZ-G').cells.noCeiling,true);
  assert.equal(table('design_dashboard')[0].cells.layoutReceived,true);

  put('drawing_register',{drawingId:'new',drawingType:'FC',driveFileId:'drive-new',fileId:'file-new',revisionNo:'R0'});
  put('files',{fileId:'file-new',linkedEntityId:'new',direction:'Received',driveFileId:'drive-new',fileName:'new.dwg'});
  const result=await classifyReceivedDrawing({projectId,drawingId:'new',drawingType:'FC',coverage:[g,h]},{user:admin,database});
  assert.deepEqual(result.drawings.map(row=>row.floorZoneId),['FZ-G','FZ-H']);
  assert.equal(new Set(result.drawings.map(row=>row.fileId)).size,2);
  assert.equal(table('design_dashboard').find(entry=>entry.cells.floorZoneId==='FZ-G').cells.noCeiling,false);
  assert.equal(table('drawing_register').filter(entry=>entry.cells.driveFileId==='drive-old').length,2);
});

test('editing coverage removes only the unchecked zone from an older shared receipt',async()=>{
  const {projectId,table,database}=drawingDatabase();
  await editDashboardDrawingCoverage({projectId,direction:'Received',recordId:'legacy',coverage:[h]},{user:admin,database});
  const [entry]=table('drawing_register');
  assert.equal(entry.cells.floorZoneId,h.floorZoneId);
  assert.equal(entry.cells.driveFileId,'drive-old');
  assert.equal(entry.cells.trashed,undefined);
  const [shared,...overrides]=table('design_dashboard').map(({cells})=>cells);
  assert.equal(shared.layoutReceived,true);
  assert.deepEqual(overrides.map(row=>[row.floorZoneId,row.fcReceived]),[['FZ-G',false],['FZ-I',false]]);
});
