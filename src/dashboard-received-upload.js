import {dashboardZoneKey} from './dashboard-output-coverage.mjs';

const zoneId=zone=>String(zone?.floorZoneId||'');
export const dashboardReceiptCovers=(receipt,zone)=>zoneId(receipt)
 ?zoneId(receipt)===zoneId(zone):dashboardZoneKey(receipt)===dashboardZoneKey(zone);
export const dashboardReceivedZoneKey=zone=>zoneId(zone)?'id:'+zoneId(zone):zone.zoneCode
 ?'code:'+String(zone.zoneCode).trim().toLowerCase():dashboardZoneKey(zone);
export const dashboardReceivedZoneLabel=zone=>[zone.floor,zone.zoneCode||zone.cn,zone.area||zone.room].filter(Boolean).join(' · ');
export function dashboardReceivedZone(zone,drawingType){
 return {floor:zone.floor,area:zone.area||zone.room,drawingType,
  ...(zone.floorZoneId?{floorZoneId:zone.floorZoneId}:{}),
  ...(zone.zoneCode||zone.cn?{zoneCode:zone.zoneCode||zone.cn}:{})};
}
export function appendDashboardReceivedFiles(existing,selection){
 const key=file=>JSON.stringify([file.name,file.size,file.lastModified,file.type]);
 const known=new Set(existing.map(key));
 const added=[];
 for(const file of selection){
  const identity=key(file);
  if(known.has(identity))continue;
  known.add(identity);
  added.push(file);
 }
 return added;
}
export function dashboardReceivedPlan(projectId,selections,file,date){
 if(!projectId||!selections.length)throw Error('Select at least one drawing type and area.');
 if(!file||!Number.isSafeInteger(file.size)||file.size<=0||file.size>100*1024*1024)throw Error('Choose a non-empty drawing file up to 100 MB.');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||isNaN(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)throw Error('Choose a valid received date.');
 const allowed=['Layout','False Ceiling','Detail','3D'],groups=new Map();
 for(const item of selections){if(!item.floor||!item.area||!allowed.includes(item.drawingType))throw Error('Invalid drawing selection.');const group=groups.get(item.drawingType)||[];if(!group.some(v=>dashboardReceivedZoneKey(v)===dashboardReceivedZoneKey(item))){
  const {drawingType,...coverage}=dashboardReceivedZone(item,item.drawingType);
  group.push(coverage);
 }groups.set(item.drawingType,group);}
 const parts=[...groups].map(([drawingType,coverage])=>({drawingType,coverage,floors:[...new Set(coverage.map(v=>v.floor))]})),first=parts[0];
 return {parts,metadata:{projectId,drawingType:first.drawingType,floor:first.floors.join(', '),floors:first.floors,area:'',drawingParts:parts.map(({drawingType,floors,coverage})=>({drawingType,floors,coverage})),fileName:file.name,mimeType:file.type||'application/octet-stream',fileSize:file.size,fileLastModified:file.lastModified,receivedSentDate:date,notes:'Uploaded from Dashboard · Drawings Received'}};
}
export async function completeDashboardReceivedUpload(entry,file,services,onPhase=()=>{},commit=work=>work()){
 let stage='Preparing upload';
 try{
 if(!entry.session){onPhase('Preparing Google Drive upload…');entry.session=await services.request('beginReceivedUpload',{...entry.plan.metadata,drawingId:entry.id},120000);}
 if(!entry.saved){if(entry.session.drawing)entry.saved=entry.session.drawing;else{stage='Uploading to Google Drive';onPhase('Uploading to Google Drive…');const receipt=await services.transfer(entry,file,n=>onPhase(`Uploading to Google Drive… ${n}%`));if(!receipt?.complete||!receipt.completionTicket)throw Error('Drive did not confirm the completed file. Retry to resume.');entry.completion=receipt;stage='Saving received register';onPhase('Saving received register…');entry.saved=await commit(()=>services.request('finishReceivedUpload',{completionTicket:receipt.completionTicket},120000));}}
 const records=Array.isArray(entry.saved.parts)?entry.saved.parts:[entry.saved];
 entry.classified=entry.classified||new Set();
 for(const part of entry.plan.parts){if(entry.classified.has(part.drawingType))continue;const row=records.find(r=>services.typeKey(r.drawingType)===services.typeKey(part.drawingType));if(row?.classified===true||String(row?.classified).toLowerCase()==='true'){entry.classified.add(part.drawingType);continue;}if(!row?.drawingId)throw Error(`The register did not return the ${part.drawingType} entry. Retry to check the saved upload.`);stage=`Classifying ${part.drawingType}`;onPhase(`Tagging ${part.drawingType} areas and opening linked tasks…`);await commit(()=>services.classify({projectId:entry.plan.metadata.projectId,drawingId:row.drawingId,drawingType:part.drawingType,coverage:part.coverage}));entry.classified.add(part.drawingType);}
 return entry.saved;
 }catch(error){throw Error(`${stage}: ${error.message||'Request failed'}`);}
}
