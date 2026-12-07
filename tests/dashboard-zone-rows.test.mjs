import test from 'node:test';
import assert from 'node:assert/strict';
import {dashboardZoneKey,dashboardZoneRowKey,dashboardZoneRows} from '../src/dashboard-output-coverage.mjs';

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
