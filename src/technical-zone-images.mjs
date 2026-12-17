const normalize=value=>String(value??'').trim().replace(/\s+/g,' ').toLowerCase();
const checked=value=>['true','yes','1','y'].includes(normalize(value));
const id=value=>String(value??'').trim();
const sameRoom=(a,b)=>normalize(a.floor)===normalize(b.floor)&&normalize(a.area)===normalize(b.area);
const acceptedImage=/^image\/(?:png|jpeg|webp)$/i;
const acceptedName=/\.(?:png|jpe?g|webp)$/i;

export function technicalZoneImages(zone,zones,register,tableRows){
 if(!zone)return [];
 const images=new Map();
 const files=new Map();
 for(const file of register.files||[]){
  if(file.fileId)files.set(id(file.fileId),file);
  if(file.driveFileId)files.set(id(file.driveFileId),file);
 }
 const roomUnambiguous=!!normalize(zone.floor)&&!!normalize(zone.area)&&
  zones.filter(other=>!['false','0'].includes(normalize(other.active))&&sameRoom(other,zone)).length===1;
 const zoneId=id(zone.floorZoneId);
 function matches(drawing){
  const drawingZone=id(drawing.floorZoneId);
  if(drawingZone)return !!zoneId&&drawingZone===zoneId;
  return roomUnambiguous&&sameRoom(drawing,zone);
 }
 for(const drawing of register.drawings||[]){
  if(!checked(drawing.classified)||checked(drawing.trashed)||normalize(drawing.direction||'Received')!=='received'||
    !['3d','3d render','3d renders','3d rendering'].includes(normalize(drawing.drawingType))||!matches(drawing))continue;
  const file=files.get(id(drawing.driveFileId||drawing.fileId));
  const driveFileId=id(drawing.driveFileId||file?.driveFileId);
  if(!driveFileId||checked(file?.trashed))continue;
  const label=drawing.fileName||file?.fileName||drawing.originalFileName||'3D image';
  const mime=drawing.mimeType||file?.mimeType;
  if(mime&&mime!=='application/octet-stream'?!acceptedImage.test(mime):!acceptedName.test(label))continue;
  images.set(driveFileId,{id:driveFileId,driveFileId,label,
   url:'https://drive.google.com/thumbnail?id='+encodeURIComponent(driveFileId)+'&sz=w1600'});
 }
 for(const row of tableRows){
  if(!row.zone||!matches(row.zone))continue;
  const media=row.override?.image3d;
  if(!media?.url)continue;
  const key=media.driveFileId||media.url;
  if(!images.has(key))images.set(key,{...media,id:key,zoom:1,x:50,y:50});
 }
 return [...images.values()];
}
