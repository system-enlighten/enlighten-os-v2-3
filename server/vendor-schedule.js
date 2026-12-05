import {randomUUID} from 'node:crypto';
import {db} from './supabase-db.js';
import {checkProjectRead,requireProject} from './permissions.js';
import {failure,text} from './project-write-storage.js';
import {getTechnicalDocumentation,readProjectDocumentation} from './technical-documentation.js';
import {getProductAssessment} from './product-assessments.js';
import {buildTechnicalFitting} from './technical-fitting-rules.js';
import {createDriveAttachments,decodeUpload,projectsDriveRoot} from './drive-attachments.js';

const invites='enlighten_operational.vendor_schedule_invitations';
const offers='enlighten_operational.vendor_schedule_products';
const activeOffer="record->>'removedAt' IS NULL";
const editable=new Set(['draft','revision','in progress']);
const reviewable=new Set(['submitted','revision','approved','rejected']);
const codeKey=value=>text(value).toUpperCase().replace(/\s/g,'');
const email=value=>text(value).toLowerCase();
const uuid=value=>/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value||'');
const scoped=tx=>({transaction:run=>run(tx)});
const drive=createDriveAttachments();

function bounded(value,max) {
  const clean=text(value);
  if (clean.length>max||/^[=+@]/.test(clean)) throw failure('Enter a plain text label within the length limit.');
  return clean;
}

function enrich(items,design) {
  const headers=design.headers.map(value=>codeKey(value).replace(/[^A-Z0-9]/g,''));
  const col=['HOUSINGNUMBER','FITTINGTYPE','PRODUCTCODE'].map(key=>headers.indexOf(key)).find(index=>index>=0);
  const beams=headers.map((h,i)=>/^(BEAM(?:ANGLE|SPREAD|DEG(?:REE)?S?)?(?:DEG)?|OPTICS|DISTRIBUTION)$/.test(h)?i:-1).filter(i=>i>=0);
  const surface=headers.indexOf('SURFACE'),mount=headers.findIndex(h=>h==='MOUNT'||h==='MOUNTING');
  const details=new Map();
  for (const row of design.rows) {
    const code=codeKey(row[col]);
    const entry=details.get(code)||{beams:new Map(),mounts:new Map()};
    details.set(code,entry);
    for (const i of beams) {
      const value=text(row[i]);
      if (value&&value!=='<>') entry.beams.set(value.toLowerCase(),value);
    }
    const value=[row[surface],row[mount]].map(text).filter(v=>v&&v!=='<>').join(' ');
    if (value) entry.mounts.set(value.toLowerCase(),value);
  }
  return items.map(item=>{
    const detail=details.get(codeKey(item.code)),lines=[item.requirements];
    if (detail?.beams.size&&!/(?:^|\n)(?:Beam angle|Optics \/ beam angle)/i.test(item.requirements)) {
      lines.push('Beam angle / spread: '+[...detail.beams.values()].join(' · '));
    }
    if (detail?.mounts.size&&!/(?:^|\n)Surface \/ mount:/i.test(item.requirements)) {
      lines.push('Surface / mount: '+[...detail.mounts.values()].join(' · '));
    }
    return {...item,requirements:lines.filter(Boolean).join('\n')};
  });
}

async function invitation(tx,p,identity,lock=false,clock=Date.now) {
  if (!uuid(p.invitationId)||!identity?.email) throw failure('Sign in with your invited Google account.',403);
  const [row]=await tx.rows(`SELECT * FROM ${invites} WHERE id=$1 ${lock?'FOR UPDATE':''}`,[p.invitationId]);
  if (!row||row.email!==email(identity.email)||row.status==='revoked'||Date.parse(row.expires)<=clock()) {
    throw failure('Invitation unavailable for this Google account.',403);
  }
  if (lock&&!editable.has(row.status)) throw failure('This schedule has already been submitted.',409);
  return row;
}

const forVendor=({identity,database=db,clock},p,run,write=false)=>database.transaction(async tx=>
  run(tx,await invitation(tx,p,identity,write,clock)),{readOnly:!write});
const publicInvitation=row=>({id:row.id,vendor:row.vendor,email:row.email,status:row.status,expires:row.expires,
  feedback:row.feedback,unavailable:row.unavailable});
const products=async(tx,id)=>(await tx.rows(`SELECT record FROM ${offers} WHERE invitation_id=$1 AND ${activeOffer} ORDER BY product_id`,[id])).map(row=>row.record);

export async function createVendorSchedule(p,{user,database=db,clock=Date.now}) {
  const projectId=text(p.projectId),address=email(p.email),vendor=bounded(p.vendor,180);
  requireProject(user,projectId,{admin:true,write:true});
  if (!vendor||address.length>254||!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)) throw failure('Enter the vendor and invited Google email.');
  return database.transaction(async tx=>{
    const context={user,database:scoped(tx)};
    const design=await getTechnicalDocumentation({projectId},context);
    const assessment=await getProductAssessment({projectId},context);
    const headers=design.headers.map(codeKey);
    const col=['HOUSINGNUMBER','FITTINGTYPE','PRODUCTCODE'].map(key=>headers.indexOf(key)).find(i=>i>=0);
    const codes=new Set(design.rows.map(row=>codeKey(row[col])).filter(Boolean));
    if (!Array.isArray(p.items)||!p.items.length||p.items.length>500) throw failure('Choose schedule fittings.');
    const items=enrich(p.items.map(item=>{
      const code=bounded(item?.code,180),id=bounded(item?.id,200),{unit,quantity}=item||{};
      if (!codes.has(codeKey(code))||id!==codeKey(code)+'|'+unit||!['m','pcs'].includes(unit)||
          !Number.isFinite(quantity)||quantity<0||assessment.groups[id]?.recommendation?.status==='approved') {
        throw failure('Invalid schedule fitting or approved recommendation.');
      }
      const icon=text(item.icon);
      if (icon.length>2000||icon&&!/^https:\/\/[^\s]+$|^\/(?:technical-library|application-library)\/[\w.-]+$/.test(icon)) throw failure('Use an HTTPS asset URL.');
      return {id,code,unit,quantity,icon,category:bounded(item.category,150),type:bounded(item.type,300),requirements:bounded(item.requirements,2000)};
    }),design);
    const json=JSON.stringify(items);
    if (json.length>45000||new Set(items.map(i=>i.id)).size!==items.length) throw failure('Choose fewer unique schedule rows.');
    const id=randomUUID(),expires=new Date(clock()+30*86400000).toISOString();
    await tx.query(`INSERT INTO ${invites}(id,project_id,email,vendor,expires,items) VALUES($1,$2,$3,$4,$5,$6::jsonb)`,
      [id,projectId,address,vendor,expires,json]);
    return {id,projectId,email:address,vendor,expires,status:'draft',items};
  });
}

export const getVendorSchedule=(p,c)=>forVendor(c,p,async(tx,row)=>{
  const [project]=await tx.rows("SELECT cells->>'projectName' AS name FROM enlighten_operational.projects WHERE cells->>'projectId'=$1",[row.project_id]);
  if (!project) throw failure('Invitation project is unavailable.',404);
  const design=await readProjectDocumentation(tx,row.project_id);
  const {email:_,...result}=publicInvitation(row);
  return {...result,project,items:enrich(row.items,design),products:await products(tx,row.id)};
});

export async function getPartnerInvitations(_payload,{identity,database=db,clock=Date.now}){
  if(!identity?.email)throw failure('Sign in with your invited Google account.',403);
  return database.transaction(tx=>tx.rows(`
    SELECT invite.id,invite.vendor,invite.status,invite.expires,project.cells->>'projectName' AS project
    FROM ${invites} invite
    JOIN enlighten_operational.projects project ON project.cells->>'projectId'=invite.project_id
    WHERE invite.email=$1 AND invite.status<>'revoked' AND invite.expires>$2
    ORDER BY invite.expires DESC,invite.id
  `,[email(identity.email),new Date(clock()).toISOString()]),{readOnly:true});
}

export const saveVendorScheduleProduct=(p,c)=>forVendor(c,p,async(tx,row)=>{
  const item=row.items.find(item=>item.id===p.itemId);
  if (!item) throw failure('Choose a fitting from this invitation.');
  if (p.deleteProductId!==undefined) {
    if (!/^product-[a-zA-Z0-9-]{1,100}$/.test(p.deleteProductId)||p.product||typeof p.unavailable==='boolean') {
      throw failure('Choose one saved product to remove.');
    }
    const params=[row.id,item.id,p.deleteProductId];
    const [existing]=await tx.rows(`SELECT record FROM ${offers} WHERE invitation_id=$1 AND item_id=$2 AND product_id=$3`,params);
    if (!existing) throw failure('Product not found for this fitting.',404);
    if (!existing.record.removedAt) {
      await tx.query(`UPDATE ${offers} SET record=record||jsonb_build_object('removedAt',clock_timestamp())
        WHERE invitation_id=$1 AND item_id=$2 AND product_id=$3`,params);
      await tx.query(`UPDATE ${invites} SET status=CASE WHEN status='draft' THEN 'in progress' ELSE status END,
        updated_at=now() WHERE id=$1`,[row.id]);
    }
    return {removed:true};
  }
  if (typeof p.unavailable==='boolean') {
    const unavailable=new Set(row.unavailable);
    if (p.unavailable) {
      const existing=await tx.rows(`SELECT 1 FROM ${offers} WHERE invitation_id=$1 AND item_id=$2 AND ${activeOffer} LIMIT 1`,[row.id,item.id]);
      if (existing.length) throw failure('This fitting already has a saved offer.',409);
      unavailable.add(item.id);
    } else unavailable.delete(item.id);
    await tx.query(`UPDATE ${invites} SET unavailable=$2::jsonb,status=$3,updated_at=now() WHERE id=$1`,
      [row.id,JSON.stringify([...unavailable]),row.status==='draft'?'in progress':row.status]);
    return {unavailable:[...unavailable]};
  }
  if (row.unavailable.includes(item.id)) throw failure('Mark this fitting available before adding a product.',409);
  const input=p.product;
  if (!input||!/^product-[a-zA-Z0-9-]{1,100}$/.test(input.id)||!text(input.brand)||!text(input.model)) throw failure('Enter manufacturer and model.');
  let product;
  try {
    product=buildTechnicalFitting({id:'vendor-offer',fittingType:item.code,
      products:[{...input,linearApplicationIds:undefined,ratings:{},rating:0}]}).products[0];
  } catch (error) {throw failure(error.message);}
  const record={id:row.id+'-'+product.id,invitationId:row.id,projectId:row.project_id,itemId:item.id,
    code:item.code,category:item.category,product,status:'draft'};
  const result=await tx.query(`INSERT INTO ${offers} AS existing(invitation_id,product_id,item_id,record) VALUES($1,$2,$3,$4::jsonb)
    ON CONFLICT(invitation_id,product_id) DO UPDATE SET record=excluded.record
    WHERE existing.item_id=excluded.item_id AND existing.record->>'removedAt' IS NULL`,
  [row.id,product.id,item.id,JSON.stringify(record)]);
  if ((result.rowCount??result.affectedRows)!==1) throw failure('Product was removed or belongs to a different fitting.',409);
  if (row.status==='draft') await tx.query(`UPDATE ${invites} SET status='in progress',updated_at=now() WHERE id=$1`,[row.id]);
  return record;
},true);

export const submitVendorSchedule=(p,c)=>forVendor(c,p,async(tx,row)=>{
  if (!row.unavailable.length&&!(await products(tx,row.id)).length) throw failure('Add a manufacturer product or mark a fitting unavailable.');
  await tx.query(`UPDATE ${invites} SET status='submitted',updated_at=now() WHERE id=$1`,[row.id]);
  return {status:'submitted'};
},true);

export async function listVendorSchedules(p,{user,database=db}) {
  const id=text(p.projectId);
  requireProject(user,id);
  return database.transaction(async tx=>{
    await checkProjectRead(tx,user,id);
    const rows=await tx.rows(`SELECT * FROM ${invites} WHERE project_id=$1 ORDER BY updated_at,id`,[id]);
    const ids=rows.filter(row=>reviewable.has(row.status)).map(row=>row.id);
    const found=await tx.rows(`SELECT record FROM ${offers} WHERE invitation_id=ANY($1::uuid[]) AND ${activeOffer} ORDER BY invitation_id,product_id`,[ids]);
    return {invitations:rows.map(publicInvitation),products:found.map(row=>row.record)};
  },{readOnly:true});
}

export async function listVendorProjectFittings(p,c) {
  const data=await listVendorSchedules(p,c);
  const ids=new Set(data.invitations.filter(row=>['submitted','approved'].includes(row.status)).map(row=>row.id));
  return data.products.filter(row=>ids.has(row.invitationId)).map(row=>({id:'vendor-'+row.id,fittingType:row.code,category:row.category,products:[row.product]}));
}

export async function reviewVendorSchedule(p,{user,database=db}) {
  const id=text(p.projectId),status=p.status,feedback=bounded(p.feedback,1000);
  requireProject(user,id,{write:true,admin:true});
  if (!uuid(p.invitationId)) throw failure('Invitation unavailable.',404);
  if (!['revision','approved','rejected','revoked'].includes(status)) throw failure('Choose a review status.');
  if (status==='revision'&&!feedback) throw failure('Enter the revision requested.');
  return database.transaction(async tx=>{
    const [row]=await tx.rows(`SELECT status FROM ${invites} WHERE id=$1 AND project_id=$2 FOR UPDATE`,[p.invitationId,id]);
    if (!row) throw failure('Invitation unavailable.',404);
    if (status!=='revoked'&&row.status!=='submitted') throw failure('Only submitted schedules may be reviewed.',409);
    await tx.query(`UPDATE ${invites} SET status=$2,feedback=$3,updated_at=now() WHERE id=$1`,[p.invitationId,status,feedback]);
    return {status};
  });
}

export const getVendorScheduleAiAccess=(p,c)=>forVendor(c,p,(_tx,row)=>{
  if (!editable.has(row.status)) throw failure('This schedule has already been submitted.',409);
  return {allowed:true};
});

export const uploadVendorScheduleAsset=(p,{files=drive,env=process.env,...context})=>{
  const input=decodeUpload(p,{ies:true,ldt:true});
  return forVendor(context,p,async(_tx,row)=>{
    const root=projectsDriveRoot(env);
    if (!root) throw failure('Preview Drive is not configured.',503);
    const folder=await files.getOrCreateFolder(root,'Vendor Schedule Assets');
    const file=await files.upload(folder,input);
    try {await files.addViewer(file.id,row.email);}
    catch(error) {await files.trash(file.id).catch(()=>{});throw error;}
    return {id:file.id,url:input.mimeType.startsWith('image/')?'https://drive.google.com/thumbnail?id='+encodeURIComponent(file.id)+'&sz=w1200':
      file.webViewLink||'https://drive.google.com/open?id='+encodeURIComponent(file.id)};
  },true);
};
