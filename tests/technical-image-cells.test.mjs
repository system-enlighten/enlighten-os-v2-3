import assert from 'node:assert/strict';
import test from 'node:test';
import {reframeImage} from '../src/technical-image-framing.mjs';
import {technicalZoneImages} from '../src/technical-zone-images.mjs';

test('pinching tracks the image under the pointer and dragging moves the crop within the cell',()=>{
 const frame={width:100,height:100},image={width:200,height:100};
 const center={x:50,y:50};
 const zoom=reframeImage({},frame,image,{x:80,y:75},{x:80,y:75},2);
 assert.deepEqual(zoom,{zoom:2,x:60,y:75});
 assert.deepEqual(reframeImage(zoom,frame,image,center,{x:80,y:100}),{zoom:2,x:50,y:25});
 assert.deepEqual(reframeImage({},frame,image,center,center,20),{zoom:5,x:50,y:50});
 assert.deepEqual(reframeImage({},frame,image,center,{x:5000,y:5000}),{zoom:1,x:0,y:50});
});

test('suggests classified zone 3Ds and images already assigned to circuits in that zone',()=>{
 const a={floorZoneId:'a',floor:'GF',area:'Lobby'},b={floorZoneId:'b',floor:'GF',area:'Lobby'};
 const drawing={floorZoneId:'a',classified:'true',direction:'Received',drawingType:'3D',fileName:'Render.JPG'};
 const register={drawings:[
  {...drawing,driveFileId:'a-image'},
  {...drawing,driveFileId:'wrong-zone',floorZoneId:'b'},
  {...drawing,driveFileId:'wrong-column',drawingType:'Detail'},
  {...drawing,driveFileId:'not-classified',classified:false},
  {...drawing,driveFileId:'old-lobby',floorZoneId:'',floor:'GF',area:'Lobby'},
  {...drawing,driveFileId:'pdf',mimeType:'application/pdf'},
  {...drawing,driveFileId:'trashed'},
  {...drawing,driveFileId:'a-image'},
 ],files:[{driveFileId:'trashed',trashed:true}]};
 const rows=[
  {zone:a,override:{image3d:{driveFileId:'cell-upload',url:'https://example.com/3d.png',zoom:3}}},
  {zone:b,override:{image3d:{driveFileId:'cell-b',url:'https://example.com/3d-b.png'}}},
 ];
 assert.deepEqual(technicalZoneImages(a,[a,b],register,rows).map(asset=>asset.id),['a-image','cell-upload']);
 assert.deepEqual(technicalZoneImages(a,[a],register,[]).map(asset=>asset.id),['a-image','old-lobby']);
 assert.deepEqual(technicalZoneImages(null,[a,b],register,rows),[]);
});
