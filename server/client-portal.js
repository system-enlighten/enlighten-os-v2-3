import {db} from './supabase-db.js';
import {diaryMeetingParticipant_} from './diary-projections.js';
import {drawingPortalGrants,getDirectoryDrawingAccess,readPortalIssueChunk,visiblePortalIssue} from './drawing-portal.js';
import {decodeAssessment} from './product-assessment-format.js';
import {active,failure,now,projectChildren,projectRow,text,updateRecord} from './project-write-storage.js';
import {readProjectDocumentation} from './technical-documentation.js';
import {requireProject} from './permissions.js';

const role=value=>/^(?:owner(?::.+)?|client)$/i.test(text(value));
const day=value=>/^\d{4}-\d{2}-\d{2}/.test(text(value))?text(value).slice(0,10):'';
const same=(a,b)=>text(a).toLowerCase()===text(b).toLowerCase();
const array=value=>{try {const parsed=Array.isArray(value)?value:JSON.parse(value||'[]');return Array.isArray(parsed)?parsed:[];}catch{return [];}};
const denied=()=>failure('This project or PDF has not been shared with your account.',403);
const completed=project=>active(project.completed)||same(project.projectStatus,'Completed');
const summary=project=>({id:String(project.projectId),number:text(project.projectNo),name:text(project.projectName),status:completed(project)?'Completed':'Ongoing'});
const rows=async(tx,table,id)=>(await projectChildren(tx,table,id,{readOnly:true})).map(row=>row.cells);

async function clientGrants(tx,user) {
  if (!user?.authorized||user.appAccess!=='Contractor') throw failure('Client portal sign-in required.',403);
  const allowed=(await drawingPortalGrants(tx,user.email)).filter(grant=>grant.enabled&&role(grant.role));
  const contacts=await tx.rows("SELECT cells FROM enlighten_operational.project_contacts WHERE lower(btrim(cells->>'email'))=$1",[text(user.email).toLowerCase()]);
  return allowed.flatMap(grant=>{
    const matching=contacts.filter(({cells})=>String(cells.contactId)===String(grant.contactId)&&String(cells.projectId)===grant.projectId);
    const settings=matching.length===1?matching[0].cells.clientPortalAccess:null;
    return settings?.enabled===true&&text(settings.email)&&same(settings.email,user.email)?
      [{...grant,technical:settings.technical===true,siteExecution:settings.siteExecution===true}]:[];
  });
}

export async function getClientPortalProjects(_payload,{user,database=db}) {
  return database.transaction(async tx=>{
    const ids=[...new Set((await clientGrants(tx,user)).map(grant=>grant.projectId))];
    const projects=await tx.rows("SELECT cells FROM enlighten_operational.projects WHERE cells->>'projectId'=ANY($1::text[]) ORDER BY source_row_number NULLS LAST,record_id",[ids]);
    return projects.map(({cells})=>summary(cells));
  },{readOnly:true});
}

export async function getClientPortalContactAccess(payload,{user,database=db}) {
  const contacts=(await getDirectoryDrawingAccess(payload,{user,database})).filter(contact=>role(contact.role));
  if (!contacts.length) return [];
  const settings=await database.rows("SELECT cells FROM enlighten_operational.project_contacts WHERE lower(btrim(cells->>'email'))=$1",[text(payload.email).toLowerCase()]);
  return contacts.map(contact=>{
    const saved=settings.find(({cells})=>String(cells.contactId)===String(contact.contactId)&&String(cells.projectId)===contact.projectId)?.cells.clientPortalAccess;
    const entry=same(saved?.email,payload.email)?saved:null;
    return {projectId:contact.projectId,contactId:contact.contactId,clientPortal:entry?.enabled===true,
      clientTechnical:entry?.technical===true,clientSiteExecution:entry?.siteExecution===true};
  });
}

export async function saveClientPortalContactAccess(p,{user,database=db}) {
  const id=text(p.projectId),contactId=text(p.contactId);
  if (!id||!contactId||!['clientPortal','clientTechnical','clientSiteExecution'].every(key=>typeof p[key]==='boolean')) {
    throw failure('Choose a valid project and client access settings.');
  }
  requireProject(user,id,{write:true,admin:true});
  return database.transaction(async tx=>{
    if (!await projectRow(tx,id)) throw failure('Project not found.',404);
    const matches=await tx.rows("SELECT record_id,cells FROM enlighten_operational.project_contacts WHERE cells->>'contactId'=$1 LIMIT 2 FOR UPDATE",[contactId]);
    if (matches.length!==1||String(matches[0].cells.projectId)!==id||!active(matches[0].cells.active)||!role(matches[0].cells.role)||!text(matches[0].cells.email)) {
      throw failure('An active client contact is required for this project.',404);
    }
    await updateRecord(tx,'project_contacts',matches[0].record_id,{clientPortalAccess:{enabled:p.clientPortal,email:text(matches[0].cells.email).toLowerCase(),
      technical:p.clientPortal&&p.clientTechnical,siteExecution:p.clientPortal&&p.clientSiteExecution,updatedAt:now()}});
    return {saved:true};
  });
}

function kind(issue) {
  const label=[issue.drawingCode,issue.fileName].map(text).join(' ').replace(/[_-]+/g,' ');
  for (const [pattern,type] of [[/\bas built\b/i,'as-built'],[/\bmaintenance access plan\b/i,'maintenance'],[/\bluminaire schedule\b/i,'finalSchedule'],
    [/\b(?:specification sheets?|spec sheet)\b/i,'specification'],[/\b(?:final boq|bill of quantities)\b/i,'boq'],
    [/\b(?:3d|render|renders|perspective)\b/i,'3d'],[/\b(?:estimate|technical table|linear light table)\b/i,'']]) if (pattern.test(label)) return type;
  return 'plans';
}
const visible=(issue,project,grants)=>String(issue.projectId)===String(project.projectId)&&issue.format==='PDF'&&day(issue.issuedDate)&&
  visiblePortalIssue(issue,grants)&&Boolean(kind(issue))&&(completed(project)||!['as-built','maintenance'].includes(kind(issue)));
const publicFile=issue=>({name:text(issue.fileName),revision:text(issue.revision),date:day(issue.issuedDate),format:'PDF',file:'portal-pdf:'+String(issue.issueId)});

export async function getClientPortalPdfChunk(p,{user,database=db,files}) {
  const issue=await database.transaction(async tx=>{
    const grants=await clientGrants(tx,user);
    const matches=await tx.rows("SELECT cells FROM enlighten_operational.issued_drawings WHERE cells->>'issueId'=$1 LIMIT 2",[text(p.issueId)]);
    if (matches.length!==1||!grants.some(grant=>grant.projectId===String(matches[0].cells.projectId))) throw denied();
    const entry=matches[0].cells,project=await projectRow(tx,String(entry.projectId),{readOnly:true});
    if (!project||!visible(entry,project.cells,grants)) throw denied();
    return entry;
  },{readOnly:true});
  return readPortalIssueChunk(issue,p.offset,files);
}

const workColumns=[['Finalise Controls',/control finalisation|finalise controls/i],['Wall Elec Drawings',/wall electrical|lighting user interface/i,'wallElectrical'],
  ['Concept',/concept.*freeze|concept.*2d|initial concept/i,'concept'],['FC Drawings',/false ceiling|fc corrections/i,'falseCeiling'],
  ['3D Renders',/night renders|^3d renders$/i,'renders3d'],['Wiring Drawings',/lighting layout|wiring drawings|rcp\/flr\/cir/i,'light'],
  ['Documentation',/^documentation$|technical table \/ documentation|execution bundle.*gfc/i,'documentationBoq'],
  ['Bathroom Stone Drawings',/bathroom|bath elevation/i,'bathroomElevation'],['Facade Elevation Drawings',/facade/i,'facadeElevation'],
  ['Furniture Drawings',/furniture|joinery/i,'furniture'],['Finalize Decorative Lighting',/decorative/i,'decorativeSelection']];
function status(values) {
  const items=values.map(text).filter(Boolean);
  if (!items.length) return '';
  if (items.every(value=>/completed|^done$/i.test(value))) return 'Completed';
  for (const [pattern,value] of [[/review/i,'Up for review'],[/progress|^started$|paused|completed|^done$/i,'In-progress'],
    [/^aligned$/i,'Aligned'],[/ready|assigned|^open$/i,'Open']]) if (items.some(item=>pattern.test(item))) return value;
  return 'Pending';
}
function dashboard(project,zones,saved,tasks,timers,received) {
  const work=tasks.filter(task=>!task.mergedIntoTaskId&&!active(task.coverageWithdrawn));
  const parents=new Map(work.map(task=>[String(task.designTaskId),task]));
  const states=new Map(timers.map(task=>[String(task.designTaskId),task.status]));
  const covers=(row,zone)=>same(row.floor,zone.floor)&&(!row.area||same(row.area,zone.area));
  const result=zones.filter(zone=>active(zone.active)).map(zone=>{
    const prior=saved.find(row=>covers(row,zone))||{};
    const scoped=work.filter(task=>task.floor?covers(task,zone):array((parents.get(String(task.parentDesignTaskId))||task).workflowCoverage).some(area=>covers(area,zone)));
    const progress=Object.fromEntries(workColumns.map(([label,pattern,key])=>{
      const matches=scoped.filter(task=>pattern.test(text(task.parentTask||task.taskType)));
      const children=matches.filter(task=>task.parentDesignTaskId);
      const relevant=children.length&&label!=='FC Drawings'?children:matches;
      return [label,status(relevant.map(task=>states.get(String(task.designTaskId))||task.status))||
        (key&&(prior[key+'TaskId']||prior[key+'DesignNo'])?status([prior[key+'Status']]):'')];
    }));
    if (active(prior.noCeiling)) progress['FC Drawings']='No ceiling';
    const checks=[['Layout','layoutReceived',/^layout$/i],['FC','fcReceived',/^(fc|false ceiling)$/i],
      ['Detail','detailReceived',/^(detail|furniture|wall elevations?)$/i],['3D','3dReceived',/^3d$/i]];
    return {floor:text(zone.floor),area:text(zone.area),zoneCode:text(zone.zoneCode),work:progress,
      received:checks.filter(([,field,pattern])=>active(prior[field])||received.some(row=>covers(row,zone)&&pattern.test(row.drawingType))).map(([name])=>name)};
  });
  return {rows:result,scope:{wardrobe:active(project.wardrobe),bath_elevation:active(project.bathElevation),art_curation:active(project.artCuration)}};
}

function drawings(id,received,issues,files) {
  const items=received.filter(row=>!/\.(dwg|dxf|dwt|dwf)$/i.test(text(row.fileName))&&!/dwg|dxf|autocad/i.test(text(row.mimeType)));
  const drawings=items.map(row=>({id:String(row.drawingId),type:text(row.drawingType),fileName:text(row.fileName),floor:text(row.floor),
    area:text(row.area),zone:text(row.zoneCode),received:day(row.receivedSentDate),rev:row.revisionNo}));
  const register=drawings.map(row=>({projectId:id,drawingId:row.id,revisionNo:row.rev,drawingType:row.type,fileName:row.fileName,
    floor:row.floor,area:row.area,zoneCode:row.zone,receivedSentDate:row.received}));
  const receivedIds=new Set(drawings.map(row=>row.id)),releases=[],published=[];
  for (const issue of issues.filter(row=>['plans','3d'].includes(kind(row)))) {
    const code=text(issue.drawingCode)||'Drawing',key=JSON.stringify([code,issue.floor||'',issue.area||'']);
    const parent=files.find(row=>!active(row.trashed)&&same(row.direction,'Sent')&&[issue.sourceFileId,issue.archiveFileId].filter(Boolean).includes(row.driveFileId));
    const source=receivedIds.has(String(parent?.sourceDrawingId))?String(parent.sourceDrawingId):'';
    const drawingId=source||'issued:'+key;
    if (!drawings.some(row=>row.id===drawingId)) drawings.push({id:drawingId,type:code,floor:text(issue.floor),area:text(issue.area),zone:''});
    const file=publicFile(issue);
    releases.push({...file,id:key,drawingId,rev:file.revision,category:kind(issue),code,packages:array(issue.packages)});
    published.push({projectId:id,fileId:String(issue.issueId),sourceDrawingId:source,direction:'Sent',drawingType:code,
      floor:issue.floor,area:issue.area,fileName:file.name,revisionNo:file.revision,receivedSentDate:file.date,portalFile:file.file});
  }
  return {drawings,releases,drawingRegister:{drawings:register,files:published,tasks:[]}};
}

async function technical(tx,id) {
  const output=await readProjectDocumentation(tx,id);
  const key=value=>text(value).toLowerCase().replace(/[^a-z]/g,'');
  const allowed=new Set('cn circuitnumber housingnumber fittingtype productcode type name floor area zone length lengthinmetre lengthinmetres lengthinmeters wattage power cct colourtemperature beamangle iprating ip cri surface mount mounting control application strongrecommendation recommendedproduct recommendedproductcode'.split(' '));
  const columns=output.headers.flatMap((header,index)=>allowed.has(key(header))?[index]:[]);
  const design={headers:columns.map(index=>output.headers[index]),rows:output.rows.map(row=>columns.map(index=>text(row[index])))};
  const code=design.headers.findIndex(header=>['housingnumber','fittingtype','productcode'].includes(key(header)));
  const type=design.headers.findIndex(header=>['name','type'].includes(key(header)));
  const recommendation=design.headers.findIndex(header=>['strongrecommendation','recommendedproduct','recommendedproductcode'].includes(key(header)));
  const lines=new Map();
  for (const row of design.rows) {
    if (!row[code]) continue;
    if (!lines.has(row[code])) lines.set(row[code],{id:row[code],name:row[type]||row[code],recommended:false,qty:0});
    const line=lines.get(row[code]);
    line.qty++;
    line.recommended ||= Boolean(row[recommendation]&&row[recommendation]!=='<>');
  }
  const [meta]=await tx.rows('SELECT cells FROM enlighten_operational.product_assessments WHERE project_id=$1',[id]);
  const parts=meta?await tx.rows('SELECT cells FROM enlighten_operational.product_assessment_chunks WHERE project_id=$1 AND version=$2',[id,meta.cells.version]):[];
  const assessment=meta?decodeAssessment(meta.cells,parts.map(row=>row.cells)):{groups:{}};
  const options=[];
  for (const [code,item] of lines) {
    const entries=Object.entries(assessment.groups||{}).filter(([name])=>name.split('|')[0]===code.toUpperCase().replace(/\s/g,''));
    const unique=new Map(entries.flatMap(([,group])=>(group.options||[]).filter(option=>option.brand&&option.article).map(option=>{
      const id=String(option.productId||option.id);
      return [id,{id,brand:text(option.brand),model:text(option.article),specs:{article:text(option.article),
        ...(option.price!==''&&Number.isFinite(Number(option.price))?{price:Number(option.price)}:{})}}];
    })));
    if (unique.size) options.push({id:'client-'+code,fittingType:code,category:item.name,products:[...unique.values()]});
  }
  const products=[...lines.values()],sheet={design,products:options,assessment:{groups:{},version:text(meta?.cells.version)}};
  return {products,technicalSheets:{recommendations:sheet,assessment:sheet,
    schedule:products.map(item=>({id:item.id,code:item.id,type:item.name,category:'',requirements:'',quantity:item.qty,unit:'pcs'}))}};
}

export async function getClientPortalProject(p,{user,database=db}) {
  const id=text(p.projectId);
  return database.transaction(async tx=>{
    const grants=(await clientGrants(tx,user)).filter(grant=>grant.projectId===id);
    if (!grants.length) throw denied();
    const found=await projectRow(tx,id,{readOnly:true});
    if (!found) throw denied();
    const project=found.cells;
    const [issued,register,files,zones,saved,tasks,timers,records]=await Promise.all(
      ['issued_drawings','drawing_register','files','floor_zones','design_dashboard','design_tasks','wih','project_meetings'].map(table=>rows(tx,table,id)));
    const issues=issued.filter(issue=>visible(issue,project,grants)).sort((a,b)=>day(b.issuedDate).localeCompare(day(a.issuedDate))||
      text(b.revision).localeCompare(text(a.revision),undefined,{numeric:true}));
    const received=register.filter(row=>!row.duplicateOf&&!active(row.trashed)&&active(row.classified)&&same(row.direction||'Received','Received'));
    const documents={};
    for (const type of ['finalSchedule','specification','boq']) {
      const issue=issues.find(record=>kind(record)===type);
      if (issue) {const file=publicFile(issue);documents[type]={...file,issued:file.date,items:[]};}
    }
    const siteExecution=grants.some(grant=>grant.siteExecution);
    const execution=siteExecution?(await tx.rows("SELECT cells FROM enlighten_operational.site_execution_items WHERE cells->>'projectId'=$1",[id])).map(({cells})=>({
      name:text(cells.cn)||'Lighting circuit',location:[cells.floor,cells.zone].map(text).filter(Boolean).join(' · '),
      stage:active(cells.installed)?'Installed':text(cells.delivery)||'Pending',canProceed:active(cells.installed),detail:''})):[];
    const lines=value=>text(value).split(/\r?\n/).map(text).filter(Boolean);
    const meetings=records.filter(row=>active(row.active)&&diaryMeetingParticipant_(user,row)&&(active(row.happened)||text(row.mom))).map(row=>({
      id:String(row.id),title:text(row.title)||'Project meeting',date:day(row.date),people:'Shared meeting',minutes:lines(row.mom),
      decisions:[],actions:lines(row.actionItems),next:day(row.nextDate)})).sort((a,b)=>b.date.localeCompare(a.date));
    return {access:{siteExecution},project:{...summary(project),...drawings(id,received,issues,files),...documents,
      ...(grants.some(grant=>grant.technical)?await technical(tx,id):{products:[]}),
      location:text(project.city),stage:text(project.currentStage),startDate:day(project.startDate),completedAt:day(project.completedAt||project.completedDate),
      dashboard:dashboard(project,zones,saved,tasks,timers,received),execution,tasks:[],meetings,
      maintenance:{asBuiltDrawings:issues.filter(issue=>kind(issue)==='as-built').map(publicFile),accessPlans:issues.filter(issue=>kind(issue)==='maintenance').map(publicFile)}}};
  },{readOnly:true});
}
