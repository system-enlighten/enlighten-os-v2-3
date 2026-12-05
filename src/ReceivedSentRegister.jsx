import React from 'react';

const T={line:'#D8D0C2',ink:'#16202C',inkDim:'#5B6472',navy:'#0B1B33'};
const FONT_BODY="'Inter', system-ui, sans-serif";
const FONT_MONO="'IBM Plex Mono', 'Courier New', monospace";
const sheetDashboardFlag=value=>value===true||String(value).toLowerCase()==='true'||value===1;
function drawingRegisterCoverage(row,project){
  const areas=project.floorZones||Object.entries(project.zones||{}).map(([zoneCode,z])=>({zoneCode,floor:z.floor,area:z.room}));
  const coverage=row.coverage||[];
  const floors=[...new Set(coverage.map(c=>c.floor).filter(Boolean))];
  return floors.map(floor=>{
    const selected=coverage.filter(c=>c.floor===floor),known=areas.filter(a=>String(a.floor)===String(floor));
    const full=selected.some(c=>!c.area)||(known.length>0&&known.every(a=>selected.some(c=>String(c.area).trim().toLowerCase()===String(a.area||a.room).trim().toLowerCase())));
    const tag=c=>{const saved=known.find(a=>String(a.area||a.room).trim().toLowerCase()===String(c.area).trim().toLowerCase());if(saved?.tag||saved?.category)return saved.tag||saved.category;const name=String(c.area||'');return /bedroom|bed room/i.test(name)?'Bedroom':/toilet|washroom|bathroom|powder/i.test(name)?'Toilets':/kitchen|pantry/i.test(name)?'Kitchen':/stair/i.test(name)?'Staircase':/office|meeting|md room|md cabin/i.test(name)?'Office':/living|lounge|lobby|dining|dinning|reception|porch/i.test(name)?'Social Spaces':/puja|pooja|mandir/i.test(name)?'Mandir':name;};
    const summary=full?(row.drawingType||'Layout'):[...new Set(selected.map(tag).filter(Boolean))].join(' ∞ ');
    return {floor,summary:`${floor} | ${summary||row.drawingType||'Drawing'}`,details:selected.map(c=>{const z=known.find(a=>String(a.area||a.room).trim().toLowerCase()===String(c.area||'').trim().toLowerCase());return {floor,zoneCode:c.zoneCode||z?.zoneCode||'',area:c.area||'Whole floor'};})};
  });
}

export function buildDrawingRegister(project,data){
  const drawings=(data.drawings||[]).filter(d=>!d.duplicateOf&&!sheetDashboardFlag(d.trashed)&&String(d.projectId)===String(project.id));
  const files=(data.files||[]).filter(f=>!sheetDashboardFlag(f.trashed)&&String(f.projectId)===String(project.id));
  const tasks=(data.tasks||[]).filter(t=>String(t.projectId)===String(project.id));
  const parse=v=>{if(Array.isArray(v))return v;try{const a=JSON.parse(v||'[]');return Array.isArray(a)?a:[];}catch{return [];}};
  const groups=new Map(),byDrawing=new Map();
  const addCoverage=(entry,r)=>{const list=r.area?[{floor:r.floor,area:r.area,zoneCode:r.zoneCode||''}]:parse(r.floorTags).length?parse(r.floorTags).map(f=>({floor:f,area:''})):String(r.floor||'').split(',').map(f=>({floor:f.trim(),area:''}));list.filter(c=>c.floor).forEach(c=>{if(!entry.coverage.some(a=>a.floor===c.floor&&a.area===c.area))entry.coverage.push(c);});};
  for(const d of drawings){
    if(String(d.direction||'Received').toLowerCase()==='sent')continue;
    const file=files.find(f=>f.linkedEntityId===d.drawingId)||files.find(f=>d.driveFileId&&f.driveFileId===d.driveFileId);
    const key=JSON.stringify([d.driveFileId||file?.driveFileId||d.drawingId,d.revisionNo||'',d.drawingType||'']);
    if(!groups.has(key))groups.set(key,{id:key,date:d.receivedSentDate||d.createdAt||file?.uploadedAt||'',fileName:d.fileName||file?.fileName||'Drawing',drawingType:d.drawingType||'',revisionNo:d.revisionNo??'',driveUrl:d.driveUrl||file?.driveUrl||'',mimeType:d.mimeType||file?.mimeType||'',drawingIds:[],coverage:[],sent:[]});
    const row=groups.get(key);row.drawingIds.push(String(d.drawingId));addCoverage(row,d);byDrawing.set(String(d.drawingId),row);
  }
  // Additional received file rows without a Drawing_Register counterpart remain visible.
  for(const f of files.filter(f=>String(f.direction).toLowerCase()==='received')){
    if(drawings.some(d=>f.linkedEntityId===d.drawingId||(f.driveFileId&&f.driveFileId===d.driveFileId)))continue;
    const key=String(f.fileId||f.driveFileId);if(groups.has(key))continue;
    const row={id:key,date:sheetDashboardFlag(f.historicalImport)?f.originalDate||'':f.receivedSentDate||f.uploadedAt||'',fileName:f.fileName||'Drawing',drawingType:f.drawingType||'',revisionNo:f.revisionNo??'',driveUrl:f.driveUrl||'',mimeType:f.mimeType||'',coverage:[],sent:[]};addCoverage(row,f);groups.set(key,row);
  }
  // Classified area rows supersede the upload's whole-floor tags for the same file.
  for(const r of groups.values())r.coverage=r.coverage.filter(c=>c.area||!r.coverage.some(a=>a.floor===c.floor&&a.area));
  const sentSeen=new Map(),standalone=[];
  for(const f of [...files.filter(f=>String(f.direction).toLowerCase()==='sent'),...drawings.filter(d=>String(d.direction).toLowerCase()==='sent')]){
    const key=JSON.stringify([f.driveFileId||f.fileId||f.drawingId,f.revisionNo||'',f.drawingType||'']);if(sentSeen.has(key)){addCoverage(sentSeen.get(key),f);continue;}
    const task=tasks.find(t=>String(t.designTaskId)===String(f.linkedEntityId||f.designTaskId));
    const row={id:key,date:sheetDashboardFlag(f.historicalImport)?f.originalDate||'':f.receivedSentDate||f.uploadedAt||f.createdAt||task?.completedAt||'',fileName:f.fileName||task?.taskType||'Sent drawing',drawingType:f.drawingType||task?.taskType||'',revisionNo:f.revisionNo??'',driveUrl:f.driveUrl||'',mimeType:f.mimeType||'',portalFile:f.portalFile||'',coverage:[]};
    addCoverage(row,{...f,floor:f.floor||task?.floor,area:f.area||task?.area});sentSeen.set(key,row);
    const source=byDrawing.get(String(f.sourceDrawingId||task?.sourceDrawingId||''));if(source)source.sent.push(row);else standalone.push({id:`sent-${key}`,received:null,sent:[row]});
  }
  return [...[...groups.values()].map(r=>({id:r.id,received:r,sent:r.sent})),...standalone].sort((a,b)=>String(b.received?.date||b.sent[0]?.date||'').localeCompare(String(a.received?.date||a.sent[0]?.date||'')));
}

export function drawingFileType(row){
  const name=String(row.fileName||'').split(/[?#]/)[0].trim();
  const ext=name.match(/\.([a-z0-9]+)$/i)?.[1]?.toUpperCase();
  if(ext)return ext==='JPG'||ext==='JPE'?'JPEG':ext;
  const mime=String(row.mimeType||'').toLowerCase();
  if(mime.includes('pdf'))return 'PDF';
  if(mime.includes('jpeg')||mime.includes('jpg'))return 'JPEG';
  if(mime.includes('dwg')||mime.includes('acad'))return 'DWG';
  if(mime.includes('png'))return 'PNG';
  return 'FILE';
}

function DrawingCoverage({row,project}){
  const floors=drawingRegisterCoverage(row,project);
  if(!floors.length)return <span style={{color:T.inkDim}}>Not tagged</span>;
  return <div style={{display:'grid',gap:8}}>{floors.map(f=><details key={f.floor} style={{display:'block'}}><summary style={{cursor:'pointer',fontWeight:500,lineHeight:1.5}}>{f.summary}</summary><div style={{marginTop:8,maxHeight:220,overflowY:'auto'}}>{f.details.map((c,i)=><div key={i} style={{padding:'6px 0',borderTop:`1px solid ${T.line}`,fontSize:12}}>{c.zoneCode&&<strong>{c.zoneCode} · </strong>}{c.floor} | {c.area}</div>)}</div></details>)}</div>;
}


export function ReceivedSentRegister({filtered,projectSelected,query,formatProjectDate,link,manageReceived,compactHeader=false}){
  const cell={padding:'12px 10px',border:`1px solid ${T.line}`,verticalAlign:'top',textAlign:'left',fontFamily:FONT_BODY,fontSize:12,lineHeight:1.5,overflowWrap:'anywhere'};
  const head={...cell,background:'#D2CDC1',color:T.ink,fontFamily:FONT_MONO,fontSize:10,fontWeight:700,border:'1px solid #9D998F',borderBottom:'1px solid #B8B5AC',...(compactHeader?{height:'auto',padding:'6px 10px',lineHeight:1.3,whiteSpace:'nowrap',verticalAlign:'middle'}:{})};
  const groupHead={...head,textAlign:'center',fontSize:12,...(compactHeader?{padding:'5px 10px'}:{})};
  return <div role="region" aria-label="Received and sent drawings" tabIndex={0} style={{overflowX:'auto'}}><table style={{width:'100%',minWidth:1380,borderCollapse:'collapse',tableLayout:'fixed'}}><colgroup>{[85,125,205,85,190,60,80,205,160,60,85,80].map((w,i)=><col key={i} style={{width:w}}/>)}</colgroup><thead><tr><th colSpan={7} style={{...groupHead,borderRight:`3px solid ${T.ink}`}}>RECEIVED</th><th colSpan={5} style={{...groupHead,background:T.navy,color:'#fff',borderLeft:`3px solid ${T.ink}`}}>SENT</th></tr><tr>{['Date','Project','Floor / Zones','Type','Drawing Name','Rev No.','Link','Floor / Type','Drawing Name','Rev No.','Issue Date','Link'].map((h,i)=><th key={i} scope="col" style={{...head,...(i===7?{borderLeft:`3px solid ${T.ink}`}:{})}}>{h}</th>)}</tr></thead><tbody>{filtered.flatMap(g=>Array.from({length:Math.max(1,g.sent.length)},(_,i)=>{const project=g.project,r=g.received,sent=g.sent[i],span=Math.max(1,g.sent.length);return <tr key={`${g.id}-${i}`} style={{background:i%2?'#fff':'transparent'}}>{i===0&&(r?<><td rowSpan={span} style={cell}>{formatProjectDate(r.date)}</td><td rowSpan={span} style={cell}>{project.no||project.number||project.name}</td><td rowSpan={span} style={cell}><DrawingCoverage row={r} project={project}/></td><td rowSpan={span} style={cell}>{r.drawingType||'—'}</td><td rowSpan={span} style={cell}>{r.fileName}{manageReceived?.(r)}</td><td rowSpan={span} style={cell}>{r.revisionNo!==''?r.revisionNo:'—'}</td><td rowSpan={span} style={{...cell,borderRight:`3px solid ${T.ink}`}}>{link(r)}</td></>:<td colSpan={7} rowSpan={span} style={{...cell,color:T.inkDim}}>{project.no||project.number||project.name} · Sent drawing · no received source linked</td>)}{sent?<><td style={{...cell,borderLeft:`3px solid ${T.ink}`}}><DrawingCoverage row={sent} project={project}/><div style={{fontSize:11,color:T.inkDim,marginTop:6}}>{sent.drawingType}</div></td><td style={cell}>{sent.fileName}</td><td style={cell}>{sent.revisionNo!==''?sent.revisionNo:'—'}</td><td style={cell}>{formatProjectDate(sent.date)}</td><td style={cell}>{link(sent)}</td></>:<td colSpan={5} style={{...cell,color:T.inkDim,borderLeft:`3px solid ${T.ink}`}}>No sent drawing linked yet</td>}</tr>;}))}{!filtered.length&&<tr><td colSpan={12} style={cell}>No drawings found{projectSelected?' for this project':''}{query?' matching your search':''}.</td></tr>}</tbody></table></div>;
}
