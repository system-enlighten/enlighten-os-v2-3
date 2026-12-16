import {dashboardZoneKey,falseCeilingOutputByZone} from '../src/dashboard-output-coverage.mjs';
import {createVendorSchedule,listVendorSchedules,reviewVendorSchedule} from './vendor-schedule.js';
import {getProductWorkflow,saveProductWorkflowDraft} from './product-workflow.js';
import {getTechnicalProjectImage} from './drive-attachments.js';
import {db} from './supabase-db.js';
import {diaryMeetingParticipant_} from './diary-projections.js';
import {drawingPortalGrants,getDirectoryDrawingAccess,readPortalIssueChunk,visiblePortalIssue} from './drawing-portal.js';
import {readProjectProductAssessment} from './product-assessments.js';
import {active,failure,now,projectChildren,projectRow,text,updateRecord} from './project-write-storage.js';
import {readProjectDocumentation} from './technical-documentation.js';
import {hasStudioAccess,requireProject} from './permissions.js';

const role=value=>/^(?:owner(?::.+)?|client)$/i.test(text(value));
const day=value=>/^\d{4}-\d{2}-\d{2}/.test(text(value))?text(value).slice(0,10):'';
const same=(a,b)=>text(a).toLowerCase()===text(b).toLowerCase();
const array=value=>{try {const parsed=Array.isArray(value)?value:JSON.parse(value||'[]');return Array.isArray(parsed)?parsed:[];}catch{return [];}};
const denied=()=>failure('This project or PDF has not been shared with your account.',403);
const completed=project=>active(project.completed)||same(project.projectStatus,'Completed');
const summary=project=>({id:String(project.projectId),number:text(project.projectNo),name:text(project.projectName),status:completed(project)?'Completed':'Ongoing'});
const rows=async(tx,table,id)=>(await projectChildren(tx,table,id,{readOnly:true})).map(row=>row.cells);

const hasDrawingAccess=user=>Boolean(user?.authorized&&user.appAccess==='Contractor');

async function readClientGrants(tx,user) {
  const allowed=(await drawingPortalGrants(tx,user.email)).filter(grant=>grant.enabled&&role(grant.role));
  const contacts=await tx.rows("SELECT cells FROM enlighten_operational.project_contacts WHERE lower(btrim(cells->>'email'))=$1",[text(user.email).toLowerCase()]);
  return allowed.flatMap(grant=>{
    const matching=contacts.filter(({cells})=>String(cells.contactId)===String(grant.contactId)&&String(cells.projectId)===grant.projectId);
    const settings=matching.length===1?matching[0].cells.clientPortalAccess:null;
    return settings?.enabled===true&&text(settings.email)&&same(settings.email,user.email)?
      [{...grant,technical:settings.technical===true}]:[];
  });
}

async function clientGrants(tx,user) {
  const drawings=hasDrawingAccess(user);
  if (!drawings&&!hasStudioAccess(user)) throw failure('Client portal sign-in required.',403);
  const grants=await readClientGrants(tx,user);
  if (!drawings&&!grants.length) throw denied();
  return grants;
}

export async function getWorkspaceAccess(_payload,{user,database=db}) {
  const studio=hasStudioAccess(user),drawings=hasDrawingAccess(user);
  if (!studio&&!drawings) throw failure('This account has no workspace access.',403);
  return database.transaction(async tx=>{
    const ids=[...new Set((await readClientGrants(tx,user)).map(grant=>grant.projectId))];
    const projects=ids.length?await tx.rows(
      "SELECT 1 FROM enlighten_operational.projects WHERE cells->>'projectId'=ANY($1::text[]) LIMIT 1",[ids]
    ):[];
    return {studio,client:projects.length>0,drawings};
  },{readOnly:true});
}

const clientTechnicalActions=new Map([
  ['listVendorSchedules',listVendorSchedules],
  ['createVendorSchedule',createVendorSchedule],
  ['reviewVendorSchedule',reviewVendorSchedule],
  ['getProductWorkflow',getProductWorkflow],
  ['saveProductWorkflowDraft',saveProductWorkflowDraft],
  ['getTechnicalProjectImage',getTechnicalProjectImage],
]);

export async function clientTechnicalWorkflow(p,{user,database=db,allowWrites=false,files}){
  const projectId=text(p.projectId),operation=p.operation,handler=clientTechnicalActions.get(operation);
  if(!handler||!projectId)throw denied();
  const grant=(await clientGrants(database,user)).some(row=>row.projectId===projectId&&row.technical);
  if(!grant)throw denied();
  if(!allowWrites&&['createVendorSchedule','reviewVendorSchedule','saveProductWorkflowDraft'].includes(operation)){
    throw failure('Client technical updates are disabled in this environment.',503);
  }
  const input={...p.payload,projectId};
  if(operation==='getTechnicalProjectImage'){
    if(!input.fileId)throw denied();
    const {overrides}=await readProjectDocumentation(database,projectId);
    const reference=Object.values(overrides||{}).some(row=>[row.fixture,row.reference].some(media=>media?.driveFileId===input.fileId));
    if(!reference){
      const assessment=await readProjectProductAssessment(database,projectId);
      if(!Object.values(assessment.groups||{}).some(group=>(group.options||[]).some(option=>option.photo?.driveFileId===input.fileId)))throw denied();
    }
  }
  // Expose only this project to the reused workflow handlers.
  const scopedUser={authorized:true,active:true,appAccess:'User',email:user.email,name:user.name,userId:user.userId,
    projectRoles:{[projectId]:'Admin'}};
  return handler(input,{user:scopedUser,database,files,studioReview:false});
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
  if (!id||!contactId||!['clientPortal','clientTechnical'].every(key=>typeof p[key]==='boolean')||
      (Object.hasOwn(p,'clientSiteExecution')&&typeof p.clientSiteExecution!=='boolean')) {
    throw failure('Choose a valid project and client access settings.');
  }
  requireProject(user,id,{write:true,admin:true});
  return database.transaction(async tx=>{
    if (!await projectRow(tx,id)) throw failure('Project not found.',404);
    const matches=await tx.rows("SELECT record_id,cells FROM enlighten_operational.project_contacts WHERE cells->>'contactId'=$1 LIMIT 2 FOR UPDATE",[contactId]);
    if (matches.length!==1||String(matches[0].cells.projectId)!==id||!active(matches[0].cells.active)||!role(matches[0].cells.role)||!text(matches[0].cells.email)) {
      throw failure('An active client contact is required for this project.',404);
    }
    const email=text(matches[0].cells.email).toLowerCase();
    const prior=matches[0].cells.clientPortalAccess;
    const siteExecution=p.clientSiteExecution??(same(prior?.email,email)&&prior?.siteExecution===true);
    await updateRecord(tx,'project_contacts',matches[0].record_id,{clientPortalAccess:{enabled:p.clientPortal,email,
      technical:p.clientPortal&&p.clientTechnical,siteExecution:p.clientPortal&&siteExecution,updatedAt:now()}});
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
const visible=(issue,project,grants)=>String(issue.projectId)===String(project.projectId)&&(issue.format==='PDF'||issue.format==='CAD'&&['plans','3d'].includes(kind(issue)))&&day(issue.issuedDate)&&
  visiblePortalIssue(issue,grants,issue.format==='CAD')&&Boolean(kind(issue))&&(completed(project)||!['as-built','maintenance'].includes(kind(issue)));
const publicFile=issue=>({name:text(issue.fileName),revision:text(issue.revision),date:day(issue.issuedDate),format:issue.format,file:'portal-pdf:'+String(issue.issueId)});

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
function dashboard(project,zones,saved,tasks,timers,received,files) {
  const work=tasks.filter(task=>!task.mergedIntoTaskId&&!active(task.coverageWithdrawn));
  const parents=new Map(work.map(task=>[String(task.designTaskId),task]));
  const states=new Map(timers.map(task=>[String(task.designTaskId),task.status]));
  const covers=(row,zone)=>same(row.floor,zone.floor)&&(!row.area||same(row.area,zone.area));
  const ceilingOutput=falseCeilingOutputByZone(files,work);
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
    if (ceilingOutput.has(dashboardZoneKey(zone))&&(active(prior.noCeiling)||!progress['FC Drawings'])) progress['FC Drawings']='Completed';
    else if (active(prior.noCeiling)&&!received.some(row=>covers(row,zone)&&/^(fc|false ceiling)$/i.test(row.drawingType)))
      progress['FC Drawings']='No ceiling';
    const checks=[['Layout','layoutReceived',/^layout$/i],['FC','fcReceived',/^(fc|false ceiling)$/i],
      ['Detail','detailReceived',/^(detail|furniture|wall elevations?)$/i],['3D','3dReceived',/^3d$/i]];
    return {floor:text(zone.floor),area:text(zone.area),zoneCode:text(zone.zoneCode),work:progress,
      received:checks.filter(([,field,pattern])=>active(prior[field])||received.some(row=>covers(row,zone)&&pattern.test(row.drawingType))).map(([name])=>name)};
  });
  return {rows:result,scope:{facade:active(project.facade),wardrobe:active(project.wardrobe),bath_elevation:active(project.bathElevation),art_curation:active(project.artCuration)}};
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

async function technical(tx,id,zones,user) {
  const output=await readProjectDocumentation(tx,id);
  const key=value=>text(value).toLowerCase().replace(/[^a-z]/g,'');
  const allowed=new Set('cn circuitnumber housingnumber fittingtype productcode type name floor area zone zonecode length lengthinmetre lengthinmetres lengthinmeters wattage power cct color colour colortemperature colourtemperature beam beamangle beamspread beamdeg beamangledeg optics distribution iprating ip cri surface mount mounting control application designintent customization cmf illuminance illumination height distance clearheight lightinglayer lightingcategory lightingclass strongrecommendation recommendedproduct recommendedproductcode'.split(' '));
  const columns=output.headers.flatMap((header,index)=>allowed.has(key(header))?[index]:[]);
  const design={headers:columns.map(index=>output.headers[index]),rows:output.rows.map(row=>columns.map(index=>text(row[index]))),
    overrides:Object.fromEntries(Object.entries(output.overrides||{}).map(([key,row])=>[key,{
      lighting:row.lighting,cmf:row.cmf,fixture:row.fixture,reference:row.reference,
    }]))};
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
  const assessment=await readProjectProductAssessment(tx,id);
  const allCodes=new Set([...lines.keys()].map(value=>value.toUpperCase().replace(/\s/g,'')));
  const [catalogRows,vendors]=await Promise.all([
    tx.rows("SELECT cells FROM enlighten_operational.technical_fittings"),
    listVendorSchedules({projectId:id},{user,database:{transaction:run=>run(tx)},studioReview:false}),
  ]);
  const selectedFittings=new Set(Object.values(assessment.groups||{}).flatMap(group=>(group.options||[]).map(option=>option.fittingId)));
  const catalogue=catalogRows.map(({cells})=>JSON.parse(cells.dataJson)).filter(fitting=>
    allCodes.has(text(fitting.fittingType).toUpperCase().replace(/\s/g,''))||selectedFittings.has(fitting.id));
  const visibleOffers=new Set(vendors.invitations.filter(row=>['submitted','approved'].includes(row.status)).map(row=>row.id));
  const assessmentFittings=vendors.products.filter(row=>visibleOffers.has(row.invitationId)).map(row=>({
    id:'vendor-'+row.id,fittingType:row.code,category:row.category,scheduleItemId:row.itemId,products:[{...row.product,accessories:row.accessories}],
  }));
  return {products:[...lines.values()],technicalSheets:{design,assessment,catalogue,vendors,assessmentFittings,
    zones:zones.map(({floor,area,zoneCode})=>({floor,area,zoneCode}))}};

}

export async function getClientPortalProject(p,{user,database=db,env=process.env}) {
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
    const lines=value=>text(value).split(/\r?\n/).map(text).filter(Boolean);
    const publishedToClient=row=>hasDrawingAccess(user)?diaryMeetingParticipant_(user,row):
      diaryMeetingParticipant_({email:user.email},{participants:row.participants});
    const meetings=records.filter(row=>active(row.active)&&publishedToClient(row)&&(active(row.happened)||text(row.mom))).map(row=>({
      id:String(row.id),title:text(row.title)||'Project meeting',date:day(row.date),location:text(row.location),time:[row.time,row.endTime].filter(Boolean).join(' – '),mode:text(row.meetingMode),people:'Shared meeting',minutes:lines(row.mom),
      decisions:[],actions:lines(row.actionItems),next:day(row.nextDate)})).sort((a,b)=>b.date.localeCompare(a.date));
    const canManageTechnical=grants.some(grant=>grant.technical);
    const scopedUser={authorized:true,active:true,appAccess:'User',email:user.email,projectRoles:{[id]:'Admin'}};
    return {access:canManageTechnical?{canManageTechnical,manualMail:![env.MOM_MAIL_CLIENT_ID,env.MOM_MAIL_CLIENT_SECRET,env.MOM_MAIL_REFRESH_TOKEN].every(Boolean)}:{},project:{...summary(project),...drawings(id,received,issues,files),...documents,
      ...(canManageTechnical?await technical(tx,id,zones,scopedUser):{products:[]}),
      location:text(project.city),stage:text(project.currentStage),startDate:day(project.startDate),completedAt:day(project.completedAt||project.completedDate),
      dashboard:dashboard(project,zones,saved,tasks,timers,received,files),tasks:[],meetings,
      maintenance:{asBuiltDrawings:issues.filter(issue=>kind(issue)==='as-built').map(publicFile),accessPlans:issues.filter(issue=>kind(issue)==='maintenance').map(publicFile)}}};
  },{readOnly:true});
}
