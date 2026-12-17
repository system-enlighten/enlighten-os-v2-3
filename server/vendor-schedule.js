import {finishVariantSuffix,outputFinishReader,scheduleFinishImageKey} from '../src/finish-variants.mjs';
import {sendMomMail} from './mom-mail.js';
import {draftProductFromSheet} from './product-ai.js';
import {randomUUID} from 'node:crypto';
import {accessoryDrawingId,accessoryImageId,normalizeVendorAccessories} from '../src/vendor-product-accessories.mjs';
import {normalizeSpecAnnotations} from '../src/spec-annotations.mjs';
import {db} from './supabase-db.js';
import {checkProjectRead,requireProject} from './permissions.js';
import {failure,text} from './project-write-storage.js';
import {getTechnicalDocumentation,readProjectDocumentation} from './technical-documentation.js';
import {getProductAssessment,readProjectProductAssessment} from './product-assessments.js';
import {buildTechnicalFitting} from './technical-fitting-rules.js';
import {createDriveAttachments,decodeUpload,projectsDriveRoot,studioVendorSpecFolder,catalogueSpreadsheetTypes} from './drive-attachments.js';
import {designRequirements,requirementSections,requirementValues,vendorScheduleGroups,vendorScheduleIpSuffix} from '../src/vendor-schedule-requirements.mjs';
import {buildColumnTable} from '../src/technical-column-logic.mjs';
import {scheduleFinishColourSelection,sourceFieldValues} from '../src/technical-editing.mjs';

const invites='enlighten_operational.vendor_schedule_invitations';
const offers='enlighten_operational.vendor_schedule_products';
// Changes to the accessory list do not invalidate annotations on the sheet.
const sheetSource=(record='record')=>`md5((${record} - 'accessories')::text)`;
const activeOffer="record->>'removedAt' IS NULL";
const editable=new Set(['draft','revision','in progress']);
const vendorCanAmend=status=>editable.has(status)||status==='submitted';
const amendedStatus=status=>status==='submitted'?'revision':status==='draft'?'in progress':status;
const requireAmendable=status=>{
  if(!vendorCanAmend(status))throw failure('This schedule is closed for changes.',409);
};
const reviewable=new Set(['submitted','revision','approved','rejected']);
const markupOpen=status=>status==='submitted'||status==='revision';
const vendorAnnotationAuthor=identity=>'vendor:'+email(identity.email);
const codeKey=value=>text(value).toUpperCase().replace(/\s/g,'');
const email=value=>text(value).toLowerCase();
const annotationAuthor=user=>String(user.userId||email(user.email));
const canRemoveMark=(mark,author)=>Boolean(author&&
  (!mark.markAuthor||mark.markAuthor===author)&&(!mark.comment||mark.commentAuthor===author));
const publicMarks=(marks,author='')=>(marks||[]).map(({commentAuthor,markAuthor,canEditComment,canRemoveMark:removePermission,...mark})=>
  author?{...mark,canEditComment:Boolean(commentAuthor&&commentAuthor===author),
    ...(canRemoveMark({commentAuthor,markAuthor,...mark},author)?{canRemoveMark:true}:{})}:mark);
const uuid=value=>/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value||'');
const scoped=tx=>({transaction:run=>run(tx)});
const drive=createDriveAttachments();
const sourceFileTypes=new Set(['application/pdf','image/png','image/jpeg','image/webp',...catalogueSpreadsheetTypes]);
const sourceFolderName=id=>'Vendor datasheets — '+id;
const accessoryFolderName=id=>'Vendor accessory images — '+id;
const attachedAccessoryImage=(record,id)=>id&&(record?.accessories||[]).some(item=>
  accessoryImageId(item.imageUrl)===id||accessoryDrawingId(item.drawingUrl)===id)?id:'';

function datasheetDriveId(link) {
  try {
    const url=new URL(link);
    if(url.origin!=='https://drive.google.com')return '';
    const id=url.pathname.match(/^\/file\/d\/([\w-]+)(?:\/|$)/)?.[1]||url.searchParams.get('id');
    return /^[\w-]{5,200}$/.test(id||'')?id:'';
  }catch{return '';}
}

export async function getVendorSpecAsset(p,{user,database=db,files=drive,env=process.env}) {
  const id=text(p.projectId);
  requireProject(user,id);
  if(p.finishItemId!==undefined){
    if(typeof p.finishItemId!=='string'||p.finishItemId.length>200||!p.finishItemId.includes('|FINISH:'))
      throw failure('Choose a fitting finish.',400);
    const fileId=await database.transaction(async tx=>{
      await checkProjectRead(tx,user,id);
      const design=await readProjectDocumentation(tx,id);
      return datasheetDriveId(design.overrides?.[scheduleFinishImageKey(p.finishItemId)]?.reference?.url);
    },{readOnly:true});
    return loadVendorSpecFile(fileId,studioVendorSpecFolder(id),{files,env,imageOnly:true});
  }
  if(!uuid(p.invitationId)||typeof p.offerId!=='string')throw failure('Choose a vendor product.',404);
  const slot=p.slot||'';
  if(!['','studioDatasheet','imageUrl','diagramUrl','photometricUrl','symbolsUrl','controlDiagramUrl'].includes(slot))
    throw failure('Choose a datasheet asset.',400);
  const fileId=await database.transaction(async tx=>{
    await checkProjectRead(tx,user,id);
    const [offer]=await tx.rows(`SELECT offer.record,${sheetSource('offer.record')} AS source,to_jsonb(invite)->'spec_sheet_review' AS review FROM ${offers} offer JOIN ${invites} invite ON invite.id=offer.invitation_id
      WHERE invite.project_id=$1 AND invite.id=$2 AND offer.record->>'id'=$3 AND offer.record->>'removedAt' IS NULL
      AND invite.status IN ('submitted','revision','approved','rejected')`,[id,p.invitationId,p.offerId]);
    if(!offer)return '';
    if(p.accessoryFileId)return attachedAccessoryImage(offer.record,p.accessoryFileId);
    if(!slot){
      const specs=offer.record.product.specs;
      return datasheetDriveId(specs?.originalDatasheet||specs?.datasheet);
    }
    if(slot==='studioDatasheet')return datasheetDriveId(offer.review?.studioDatasheets?.[p.offerId]?.url);
    const correction=offer.review?.corrections?.[p.offerId];
    if(correction?.source!==offer.source)return '';
    const product=correction.product;
    return datasheetDriveId(slot==='imageUrl'?product.imageUrl:slot==='diagramUrl'?product.specs?.diagramUrl:product.specs?.specSheet?.[slot]);
  },{readOnly:true});
  const folder=p.accessoryFileId?accessoryFolderName(p.invitationId):slot?studioVendorSpecFolder(id):sourceFolderName(p.invitationId);
  return loadVendorSpecFile(fileId,folder,{files,env,imageOnly:Boolean(!p.accessoryFileId&&slot&&slot!=='studioDatasheet')});
}

export async function getVendorOfferDatasheet(p,{files=drive,env=process.env,...context}) {
  if(typeof p.offerId!=='string')throw failure('Choose a vendor product.',404);
  const fileId=await forVendor(context,p,async(tx,row)=>{
    const [offer]=await tx.rows(`SELECT record FROM ${offers} WHERE invitation_id=$1 AND record->>'id'=$2 AND ${activeOffer}`,
      [row.id,p.offerId]);
    if(p.accessoryFileId)return attachedAccessoryImage(offer?.record,p.accessoryFileId);
    const specs=offer?.record.product.specs;
    return datasheetDriveId(specs?.originalDatasheet||specs?.datasheet);
  });
  const folder=p.accessoryFileId?accessoryFolderName(p.invitationId):sourceFolderName(p.invitationId);
  return loadVendorSpecFile(fileId,folder,{files,env});
}

async function loadVendorSpecFile(fileId,folderName,{files,env,imageOnly=false}) {
  const unavailable=()=>failure('Use the original link or choose a local copy for cropping.',404);
  const root=projectsDriveRoot(env);
  if(!root||!fileId)throw unavailable();
  const folders=await files.findFolders(root,[folderName]);
  if(folders.length!==1)throw unavailable();
  const file=await files.metadata(fileId);
  if(file.trashed||!file.parents?.includes(folders[0].id)||!sourceFileTypes.has(file.mimeType)||
     imageOnly&&!file.mimeType.startsWith('image/'))throw unavailable();
  const bytes=await files.download(fileId,{file,limit:3*1024*1024});
  return {name:file.name,mimeType:file.mimeType,base64:bytes.toString('base64')};
}


function bounded(value,max) {
  const clean=text(value);
  if (clean.length>max||/^[=+@]/.test(clean)) throw failure('Enter a plain text label within the length limit.');
  return clean;
}

function enrich(items,design) {
  const headers=(design?.headers||[]).map(value=>codeKey(value).replace(/[^A-Z0-9]/g,''));
  const col=['HOUSINGNUMBER','FITTINGTYPE','PRODUCTCODE'].map(key=>headers.indexOf(key)).find(index=>index>=0);
  if(col===undefined||!Array.isArray(design?.rows))return items;
  const byIp=vendorScheduleIpSuffix(design.headers),readFinishes=outputFinishReader(design.headers);
  const beams=headers.map((h,i)=>/^(BEAM(?:ANGLE|SPREAD|DEG(?:REE)?S?)?(?:DEG)?|OPTICS|DISTRIBUTION)$/.test(h)?i:-1).filter(i=>i>=0);
  const surface=headers.indexOf('SURFACE'),mount=headers.findIndex(h=>h==='MOUNT'||h==='MOUNTING');
  const customCols=headers.map((h,i)=>/^(?:SPECIALCONSIDERATIONSCUSTOMIZATIONS?|SPLCONSIDERATIONSCUSTOMIZATIONS?|SPECIALCONSIDERATIONS?|CUSTOMIZATIONS?)$/.test(h)?i:-1).filter(i=>i>=0);
  const details=new Map();
  const addDetail=(mapKey,row,index)=>{
    const entry=details.get(mapKey)||{beams:new Map(),mounts:new Map(),customizations:new Map(),sourceIndices:[]};
    details.set(mapKey,entry);
    entry.sourceIndices.push(index);
    for (const i of beams) {
      const value=text(row[i]);
      if (value&&value!=='<>') entry.beams.set(value.toLowerCase(),value);
    }
    const mountValue=[row[surface],row[mount]].map(text).filter(v=>v&&v!=='<>').join(' ');
    if (mountValue) entry.mounts.set(mountValue.toLowerCase(),mountValue);
    for (const i of customCols) {
      const value=text(row[i]);
      if (value&&value!=='<>') entry.customizations.set(value.toLowerCase(),value);
    }
  };
  for (const [index,row] of design.rows.entries()) {
    const code=codeKey(row[col]);
    if (!code) continue;
    addDetail(code,row,index);
    const finishSuffix=finishVariantSuffix(readFinishes(row));
    if(finishSuffix)addDetail(code+byIp(row)+finishSuffix,row,index);
    else addDetail(code+byIp(row),row,index);
  }
  return items.map(item=>{
    const code=codeKey(item.code);
    const suffix=item.id.slice((code+'|'+item.unit).length);
    const detail=details.get(code+suffix),lines=[item.requirements];
    if(detail){
      const saved=requirementSections(item.requirements);
      const source=requirementSections(designRequirements(design,detail,[]));
      for(const label of ['Design Intent','Applications']){
        const values=requirementValues(source,label);
        if(values.length&&!requirementValues(saved,label).length)lines.push(label+': '+values.join(' · '));
      }
    }
    if (detail?.beams.size&&!/(?:^|\n)(?:Beam angle|Optics \/ beam angle)/i.test(item.requirements)) {
      lines.push('Beam angle / spread: '+[...detail.beams.values()].join(' · '));
    }
    if (detail?.mounts.size&&!/(?:^|\n)Surface \/ mount:/i.test(item.requirements)) {
      lines.push('Surface / mount: '+[...detail.mounts.values()].join(' · '));
    }
    const customization=detail?.customizations.size?[...detail.customizations.values()].join('\n'):text(item.customization);
    return {...item,requirements:lines.filter(Boolean).join('\n'),customization};
  });
}

function currentQuoteGroups(design,assessment) {
  return new Map(vendorScheduleGroups(design,assessment,[],true).map(group=>[group.id,group]));
}

function refreshIssuedItems(items,design,assessment) {
  if(!design?.rows?.length)return items;
  const current=currentQuoteGroups(design,assessment);
  const bySource=new Map(buildColumnTable(design).rows.flatMap(row=>row.sourceIndices.map(index=>[index,row])));
  return items.flatMap(item=>{
    const group=current.get(item.id);
    if(!group)return [];
    const related=[...new Set(group.sourceIndices.map(index=>bySource.get(index)).filter(Boolean))];
    const designText=designRequirements(design,group,related);
    const updatedSections=requirementSections(designText);
    const oldSections=requirementSections(item.requirements);
    const legacy=oldSections.filter(({label})=>label&&!updatedSections.some(section=>section.label===label));
    const requirements=[
      designText,
      ...legacy.map(({label,values})=>label+': '+values.join(' · ')),
    ].filter(Boolean).join('\n')||text(item.requirements);
    const fields=sourceFieldValues(design,group.sourceIndices,'customization');
    const customization=fields.some(field=>field.column>=0)?[...new Set(fields.map(field=>text(field.value)).filter(value=>value&&value!=='<>'))].join('\n'):text(item.customization);
    const finishColourSelection=scheduleFinishColourSelection(design,group.sourceIndices)??item.finishColourSelection;
    const quantity=group.missingLengths?item.quantity:group.quantity;
    const type=group.type||item.type;
    const designChanges=[
      quantity!==item.quantity&&'Quantity',
      type!==item.type&&'Fitting type',
      requirements!==text(item.requirements)&&'Design requirements',
      customization!==text(item.customization)&&'Special considerations',
    ].filter(Boolean);
    return [{...item,type,quantity,requirements,customization,finishColourSelection,finishes:group.finishes??item.finishes,designChanges}];
  });
}

async function currentIssuedItems(tx,row) {
  const design=await readProjectDocumentation(tx,row.project_id);
  const assessment=await readProjectProductAssessment(tx,row.project_id);
  return refreshIssuedItems(row.items,design,assessment);
}

async function invitation(tx,p,identity,lock=false,clock=Date.now) {
  if (!uuid(p.invitationId)||!identity?.email) throw failure('Sign in with your invited Google account.',403);
  const [row]=await tx.rows(`SELECT * FROM ${invites} WHERE id=$1 ${lock?'FOR UPDATE':''}`,[p.invitationId]);
  if (!row||row.email!==email(identity.email)||row.status==='revoked'||row.archived_at||row.access_revoked_at||Date.parse(row.expires)<=clock()) {
    throw failure('Invitation unavailable for this Google account.',403);
  }
  if(lock)requireAmendable(row.status);
  return row;
}

const forVendor=({identity,database=db,clock},p,run,write=false)=>database.transaction(async tx=>
  run(tx,await invitation(tx,p,identity,write,clock)),{readOnly:!write});
const publicInvitation=row=>({id:row.id,vendor:row.vendor,email:row.email,status:row.status,expires:row.expires,
  feedback:row.feedback,unavailable:row.unavailable,archivedAt:row.archived_at,accessRevokedAt:row.access_revoked_at,mailSentAt:row.mail_sent_at});
const products=async(tx,id)=>(await tx.rows(`SELECT record FROM ${offers} WHERE invitation_id=$1 AND ${activeOffer} ORDER BY product_id`,[id])).map(row=>row.record);

export async function createVendorSchedule(p,{user,database=db,clock=Date.now}) {
  const projectId=text(p.projectId),address=email(p.email),vendor=bounded(p.vendor,180);
  requireProject(user,projectId,{admin:true,write:true});
  if (!vendor||address.length>254||!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)) throw failure('Enter the vendor and invited Google email.');
  return database.transaction(async tx=>{
    const context={user,database:scoped(tx)};
    const design=await getTechnicalDocumentation({projectId},context);
    const assessment=await getProductAssessment({projectId},context);
    if (!Array.isArray(p.items)||!p.items.length||p.items.length>500) throw failure('Choose schedule fittings.');
    const current=currentQuoteGroups(design,assessment);
    const items=enrich(p.items.map(item=>{
      const code=bounded(item?.code,180),id=bounded(item?.id,200),{unit,quantity}=item||{};
      const base=codeKey(code)+'|'+unit;
      if (!code||(id!==base&&!id.startsWith(base+'|IP:'))||!['m','pcs'].includes(unit)||
          !Number.isFinite(quantity)||quantity<0) {
        throw failure('The schedule entry for '+(code||'an unnamed fitting')+' is invalid. Reload the schedule and try again.');
      }
      if(!current.has(id))throw failure(code+' is no longer open for quoting. Reload the schedule and choose again.',409);
      const icon=text(item.icon);
      if (icon.length>2000||icon&&!/^https:\/\/[^\s]+$|^\/(?:technical-library|application-library)\/[\w.-]+$/.test(icon)) throw failure('Use an HTTPS asset URL.');
      return {id,code,unit,quantity,icon,category:bounded(item.category,150),type:bounded(item.type,300),requirements:bounded(item.requirements,2000),customization:bounded(item.customization,1000),finishes:current.get(id).finishes,finishColourSelection:scheduleFinishColourSelection(design,current.get(id).sourceIndices)};
    }),design);
    const json=JSON.stringify(items);
    if (json.length>45000||new Set(items.map(i=>i.id)).size!==items.length) throw failure('Choose fewer unique schedule rows.');
    const id=randomUUID(),expires=new Date(clock()+30*86400000).toISOString();
    await tx.query(`INSERT INTO ${invites}(id,project_id,email,vendor,expires,items) VALUES($1,$2,$3,$4,$5,$6::jsonb)`,
      [id,projectId,address,vendor,expires,json]);
    return {id,projectId,email:address,vendor,expires,status:'draft',items};
  });
}

async function saveOfferAnnotations(tx,row,p,author) {
  const annotations=row.spec_sheet_review||{},drafts=annotations.drafts||{};
  if(typeof p.offerId!=='string'||!p.offerId.startsWith(row.id+'-product-'))throw failure('Choose a submitted product.');
  const [offer]=await tx.rows(`SELECT record,${sheetSource()} AS source FROM ${offers}
    WHERE invitation_id=$1 AND record->>'id'=$2 AND ${activeOffer}`,[row.id,p.offerId]);
  if(!offer||!row.items.some(item=>item.id===offer.record.itemId)||offer.source!==p.source)
    throw failure('The submitted sheet changed. Reopen it before saving annotations.',409);
  if((drafts[p.offerId]?.version||'')!==p.expectedVersion)
    throw failure('Someone updated the annotations. Reopen the sheet before saving.',409);
  const draft=drafts[p.offerId];
  const shared=annotations.shared?.find(sheet=>sheet.id===p.offerId&&sheet.source===offer.source);
  const baseline=draft?.source===offer.source?draft.marks:shared?.marks||[];
  if(draft&&draft.source!==offer.source&&draft.marks.some(mark=>!canRemoveMark(mark,author)))
    throw failure('This older draft has comments from another reviewer.',409);
  let marks;
  try{marks=normalizeSpecAnnotations(p.marks);}catch(error){throw failure(error.message);}
  for(const previous of baseline){
    const next=marks.find(mark=>mark.id===previous.id);
    if(!next&&!canRemoveMark(previous,author))throw failure('Only the author can remove this annotation.',403);
    if(next&&!canRemoveMark(previous,author)&&
       (next.kind!==previous.kind||JSON.stringify(next.points)!==JSON.stringify(previous.points)))
      throw failure('Only the author can move this annotation.',403);
    if(next&&previous.comment&&previous.commentAuthor!==author&&next.comment!==previous.comment)
      throw failure('Only the author can change or remove this comment.',403);
  }
  marks=marks.map(mark=>{
    const previous=baseline.find(item=>item.id===mark.id);
    return {...mark,markAuthor:previous?previous.markAuthor:author,
      ...(mark.comment?{commentAuthor:previous?.comment?previous.commentAuthor:author}:{})};
  });
  const version=randomUUID();
  const updated={...drafts,[p.offerId]:{version,source:offer.source,marks}};
  if(JSON.stringify(updated).length>256000)throw failure('This submission has reached its annotation limit.');
  if(!Object.hasOwn(row,'spec_sheet_review'))throw failure('The spec-sheet annotation database update is required.',503);
  await tx.query(`UPDATE ${invites} SET spec_sheet_review=$2::jsonb WHERE id=$1`,[row.id,JSON.stringify({...annotations,drafts:updated})]);
  return {version,marks:publicMarks(marks,author)};
}

export const saveVendorSpecAnnotations=(p,c)=>forVendor(c,p,(tx,row)=>{
  if(!markupOpen(row.status))throw failure('Submit this sheet before adding annotations.',409);
  return saveOfferAnnotations(tx,row,p,vendorAnnotationAuthor(c.identity));
},true);

function annotatedOffer(row,record,source,author){
  const review=row.spec_sheet_review||{};
  const draft=review.drafts?.[record.id];
  const shared=review.shared?.find(sheet=>sheet.id===record.id&&sheet.source===source);
  return {...record,reviewSource:source,annotationVersion:draft?.version||'',
    annotations:publicMarks(draft?.source===source?draft.marks:shared?.marks,author)};
}

async function preserveMarkedOffer(tx,row,existing){
  if(!existing)return;
  const review=row.spec_sheet_review||{};
  const { [existing.record.id]:draft,...drafts }=review.drafts||{};
  if(!draft||draft.source!==existing.source)return;
  const item=row.items.find(item=>item.id===existing.record.itemId);
  if(!item)return;
  const prior=review.shared||[];
  const shared=prior.filter(sheet=>sheet.id!==existing.record.id);
  if(draft.marks.length)shared.push({id:existing.record.id,source:existing.source,item,product:existing.record.product,accessories:existing.record.accessories,marks:draft.marks});
  const updated=JSON.stringify({...review,drafts,shared});
  if(updated.length>600000)throw failure('This submission has reached its annotation history limit.',409);
  await tx.query(`UPDATE ${invites} SET spec_sheet_review=$2::jsonb WHERE id=$1`,[row.id,updated]);
}

export const getVendorSchedule=(p,c)=>forVendor(c,p,async(tx,row)=>{
  const [project]=await tx.rows("SELECT cells->>'projectName' AS name FROM enlighten_operational.projects WHERE cells->>'projectId'=$1",[row.project_id]);
  if (!project) throw failure('Invitation project is unavailable.',404);
  const items=editable.has(row.status)?await currentIssuedItems(tx,row):row.items;
  const {email:_,...result}=publicInvitation(row);
  const byItem=new Map(items.map(item=>[item.id,item]));
  const author=vendorAnnotationAuthor(c.identity);
  const found=await tx.rows(`SELECT record,${sheetSource()} AS source FROM ${offers}
    WHERE invitation_id=$1 AND ${activeOffer} ORDER BY product_id`,[row.id]);
  const products=found.filter(({record})=>byItem.has(record.itemId)).map(({record,source})=>annotatedOffer(row,record,source,author));
  const current=new Map(products.map(offer=>[offer.id,offer]));
  const markedSheets=(row.spec_sheet_review?.shared||[]).filter(sheet=>current.get(sheet.id)?.reviewSource!==sheet.source)
    .map(sheet=>({...sheet,marks:publicMarks(sheet.marks)}));
  for(const offer of products)if(offer.annotations.length)markedSheets.push({id:offer.id,source:offer.reviewSource,
    item:byItem.get(offer.itemId),product:offer.product,accessories:offer.accessories,marks:publicMarks(offer.annotations),current:true});
  return {...result,project,items,markedSheets,unavailable:result.unavailable.filter(id=>byItem.has(id)),products};
});

export async function getPartnerInvitations(_payload,{identity,database=db,clock=Date.now}){
  if(!identity?.email)throw failure('Sign in with your invited Google account.',403);
  return database.transaction(tx=>tx.rows(`
    SELECT invite.id,invite.vendor,invite.status,invite.expires,project.cells->>'projectName' AS project
    FROM ${invites} invite
    JOIN enlighten_operational.projects project ON project.cells->>'projectId'=invite.project_id
    WHERE invite.email=$1 AND invite.status<>'revoked' AND invite.archived_at IS NULL AND invite.access_revoked_at IS NULL AND invite.expires>$2
    ORDER BY invite.expires DESC,invite.id
  `,[email(identity.email),new Date(clock()).toISOString()]),{readOnly:true});
}

export const saveVendorScheduleProduct=(p,c)=>forVendor(c,p,async(tx,row)=>{
  const item=(await currentIssuedItems(tx,row)).find(item=>item.id===p.itemId);
  if (!item) throw failure('This fitting is no longer open for an offer. Reload the schedule.',409);
  if (Object.hasOwn(p,'accessories')) {
    if(typeof p.offerId!=='string'||!p.offerId.startsWith(row.id+'-product-')||
       p.product||p.deleteProductId!==undefined||p.unavailable!==undefined)throw failure('Choose one saved product for the accessories.');
    let accessories,expected;
    try{
      accessories=normalizeVendorAccessories(p.accessories);
      expected=normalizeVendorAccessories(p.expectedAccessories);
    }catch(error){throw failure(error.message);}
    const [existing]=await tx.rows(`SELECT record FROM ${offers} WHERE invitation_id=$1 AND item_id=$2
      AND record->>'id'=$3 AND ${activeOffer}`,[row.id,item.id,p.offerId]);
    if(!existing)throw failure('Product not found for this fitting.',404);
    const before=JSON.stringify(normalizeVendorAccessories(existing.record.accessories||[]));
    if(before!==JSON.stringify(expected))throw failure('Someone updated the accessories. Reopen the product before saving.',409);
    if(before===JSON.stringify(accessories))return {accessories,status:row.status};
    const status=amendedStatus(row.status);
    await tx.query(`UPDATE ${offers} SET record=jsonb_set(record,'{accessories}',$4::jsonb)
      WHERE invitation_id=$1 AND item_id=$2 AND record->>'id'=$3`,[row.id,item.id,p.offerId,JSON.stringify(accessories)]);
    await tx.query(`UPDATE ${invites} SET status=$2,updated_at=now() WHERE id=$1`,[row.id,status]);
    return {accessories,status};
  }
  if (p.deleteProductId!==undefined) {
    if (!/^product-[a-zA-Z0-9-]{1,100}$/.test(p.deleteProductId)||p.product||typeof p.unavailable==='boolean') {
      throw failure('Choose one saved product to remove.');
    }
    const params=[row.id,item.id,p.deleteProductId];
    const [existing]=await tx.rows(`SELECT record,${sheetSource()} AS source FROM ${offers} WHERE invitation_id=$1 AND item_id=$2 AND product_id=$3`,params);
    if (!existing) throw failure('Product not found for this fitting.',404);
    if (!existing.record.removedAt) {
      await preserveMarkedOffer(tx,row,existing);
      await tx.query(`UPDATE ${offers} SET record=record||jsonb_build_object('removedAt',clock_timestamp())
        WHERE invitation_id=$1 AND item_id=$2 AND product_id=$3`,params);
      await tx.query(`UPDATE ${invites} SET status=$2,updated_at=now() WHERE id=$1`,[row.id,amendedStatus(row.status)]);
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
      [row.id,JSON.stringify([...unavailable]),amendedStatus(row.status)]);
    return {unavailable:[...unavailable]};
  }
  if (row.unavailable.includes(item.id)) throw failure('Mark this fitting available before adding a product.',409);
  const input=p.product;
  if (!input||!/^product-[a-zA-Z0-9-]{1,100}$/.test(input.id)) throw failure('Product identifier is required.');
  const [existing]=await tx.rows(`SELECT record,${sheetSource()} AS source FROM ${offers} WHERE invitation_id=$1 AND product_id=$2`,[row.id,input.id]);
  const originalDatasheet=input.specs?.originalDatasheet||existing?.record.product.specs?.originalDatasheet;
  if(originalDatasheet&&!datasheetDriveId(originalDatasheet))throw failure('The original catalogue link is invalid. Read the file again.');
  let product;
  try {
    product=buildTechnicalFitting({id:'vendor-offer',fittingType:item.code,
      products:[{...input,specs:{...input.specs,originalDatasheet},linearApplicationIds:undefined,ratings:{},rating:0}]},{vendorSpecification:true,finishColourSelection:item.finishColourSelection}).products[0];
  } catch (error) {throw failure(error.message);}
  const record={id:row.id+'-'+product.id,invitationId:row.id,projectId:row.project_id,itemId:item.id,
    code:item.code,category:item.category,product,status:'draft',
    ...(existing?.record.accessories?{accessories:existing.record.accessories}:{})};
  const result=await tx.query(`INSERT INTO ${offers} AS existing(invitation_id,product_id,item_id,record) VALUES($1,$2,$3,$4::jsonb)
    ON CONFLICT(invitation_id,product_id) DO UPDATE SET record=excluded.record
    WHERE existing.item_id=excluded.item_id AND existing.record->>'removedAt' IS NULL`,
  [row.id,product.id,item.id,JSON.stringify(record)]);
  if ((result.rowCount??result.affectedRows)!==1) throw failure('Product was removed or belongs to a different fitting.',409);
  const [saved]=await tx.rows(`SELECT ${sheetSource()} AS source FROM ${offers} WHERE invitation_id=$1 AND product_id=$2`,[row.id,product.id]);
  if(existing&&existing.source!==saved.source)await preserveMarkedOffer(tx,row,existing);
  await tx.query(`UPDATE ${invites} SET status=$2,updated_at=now() WHERE id=$1`,[row.id,amendedStatus(row.status)]);
  return record;
},true);

export const submitVendorSchedule=(p,c)=>forVendor(c,p,async(tx,row)=>{
  if(row.status==='submitted')return {status:'submitted'};
  const items=(await currentIssuedItems(tx,row)).map(({designChanges,...item})=>item);
  const visible=new Set(items.map(item=>item.id));
  const offers=await products(tx,row.id);
  if (!row.unavailable.some(id=>visible.has(id))&&!offers.some(offer=>visible.has(offer.itemId)))
    throw failure('Add a manufacturer product or mark a fitting unavailable.');
  await tx.query(`UPDATE ${invites} SET status='submitted',items=$2::jsonb,updated_at=now() WHERE id=$1`,[row.id,JSON.stringify(items)]);
  return {status:'submitted'};
},true);

export async function listVendorSchedules(p,{user,database=db,studioReview=true}) {
  const id=text(p.projectId);
  requireProject(user,id);
  return database.transaction(async tx=>{
    await checkProjectRead(tx,user,id);
    const rows=await tx.rows(`SELECT * FROM ${invites} WHERE project_id=$1 ORDER BY updated_at,id`,[id]);
    const ids=rows.filter(row=>reviewable.has(row.status)).map(row=>row.id);
    const found=await tx.rows(`SELECT record,${sheetSource()} AS source FROM ${offers} WHERE invitation_id=ANY($1::uuid[]) AND ${activeOffer} ORDER BY invitation_id,product_id`,[ids]);
    const byId=new Map(rows.map(row=>[row.id,row]));
    return {invitations:rows.map(row=>({...publicInvitation(row),...(reviewable.has(row.status)?{items:row.items}:{})})),products:found.map(({record,source})=>{
      if(!studioReview)return record;
      const invite=byId.get(record.invitationId);
      const draft=invite?.spec_sheet_review?.drafts?.[record.id];
      const shared=invite?.spec_sheet_review?.shared?.find(sheet=>sheet.id===record.id);
      const previous=shared&&shared.source!==source?{...shared,marks:publicMarks(shared.marks,annotationAuthor(user))}:undefined;
      const correction=invite?.spec_sheet_review?.corrections?.[record.id];
      return {...record,studioDatasheet:invite?.spec_sheet_review?.studioDatasheets?.[record.id],studioProduct:correction?.source===source?correction.product:undefined,
        correctionVersion:correction?.version||'',reviewSource:source,reviewItem:invite?.items.find(item=>item.id===record.itemId),
        annotationVersion:draft?.version||'',staleAnnotations:Boolean(draft&&draft.source!==source),
        previousMarkedSheet:previous,
        canClearStale:!draft?.marks.some(mark=>!canRemoveMark(mark,annotationAuthor(user))),
        annotations:publicMarks(draft?.source===source?draft.marks:shared?.source===source?shared.marks:[],annotationAuthor(user))};
    })};
  },{readOnly:true});
}

export async function listVendorProjectFittings(p,c) {
  const data=await listVendorSchedules(p,c);
  const ids=new Set(data.invitations.filter(row=>['submitted','approved'].includes(row.status)).map(row=>row.id));
  return data.products.filter(row=>ids.has(row.invitationId)).map(row=>({id:'vendor-'+row.id,fittingType:row.code,category:row.category,scheduleItemId:row.itemId,products:[{...row.product,accessories:row.accessories,vendorOfferId:row.id,vendorInvitationId:row.invitationId}]}));
}

export async function saveStudioOfferDatasheet(p,{user,database=db,files=drive,env=process.env}) {
  const projectId=text(p.projectId);
  requireProject(user,projectId,{write:true,admin:true});
  if(!uuid(p.invitationId)||typeof p.offerId!=='string')throw failure('Choose a vendor product.',404);
  const input=decodeUpload(p);
  const root=projectsDriveRoot(env);
  if(!root)throw failure('Studio datasheet storage is unavailable.',503);
  let uploaded;
  try{
    return await database.transaction(async tx=>{
      const [invite]=await tx.rows(`SELECT * FROM ${invites} WHERE project_id=$1 AND id=$2 FOR UPDATE`,[projectId,p.invitationId]);
      if(!invite)throw failure('Invitation unavailable.',404);
      if(invite.archived_at||!['submitted','approved','revision'].includes(invite.status))
        throw failure('This product is closed for Studio updates.',409);
      if(!Object.hasOwn(invite,'spec_sheet_review'))throw failure('The spec-sheet review database update is required.',503);
      const [offer]=await tx.rows(`SELECT item_id FROM ${offers} WHERE invitation_id=$1 AND record->>'id'=$2 AND ${activeOffer}`,
        [invite.id,p.offerId]);
      if(!offer||!invite.items.some(item=>item.id===offer.item_id))throw failure('Choose a submitted product.',404);
      const review=invite.spec_sheet_review||{};
      const studioDatasheets=review.studioDatasheets||{};
      if((studioDatasheets[p.offerId]?.version||'')!==(p.expectedVersion||''))
        throw failure('Someone saved a newer Studio datasheet. Reopen the product and try again.',409);
      const folder=await files.getOrCreateFolder(root,studioVendorSpecFolder(projectId));
      uploaded=await files.upload(folder,input);
      const saved={name:input.name,url:'https://drive.google.com/file/d/'+encodeURIComponent(uploaded.id)+'/view',version:randomUUID()};
      await tx.query(`UPDATE ${invites} SET spec_sheet_review=$2::jsonb WHERE id=$1`,[invite.id,
        JSON.stringify({...review,studioDatasheets:{...studioDatasheets,[p.offerId]:saved}})]);
      return saved;
    });
  }catch(error){
    if(uploaded?.id){
      const linked=await database.transaction(async tx=>{
        const [row]=await tx.rows(`SELECT spec_sheet_review FROM ${invites} WHERE id=$1 AND project_id=$2`,[p.invitationId,projectId]);
        return datasheetDriveId(row?.spec_sheet_review?.studioDatasheets?.[p.offerId]?.url)===uploaded.id;
      },{readOnly:true}).catch(()=>true);
      if(!linked)await files.trash(uploaded.id).catch(()=>{});
    }
    throw error;
  }
}

export async function reviewVendorSchedule(p,{user,database=db,sendMail=sendMomMail,studioReview=true}) {
  const id=text(p.projectId),status=p.status,feedback=bounded(p.feedback,1000);
  requireProject(user,id,{write:true,admin:true});
  if (!uuid(p.invitationId)) throw failure('Invitation unavailable.',404);
  const action=p.action;
  if(!studioReview&&['saveAnnotations','removeAnnotationComment','removeAnnotationMark','removeStudioDatasheet','saveStudioSpec'].includes(action))throw failure('Studio project access required.',403);
  if (!['archive','revoke','delete','sendMail','saveAnnotations','removeAnnotationComment','removeAnnotationMark','removeStudioDatasheet','saveStudioSpec'].includes(action)&&!['revision','approved','rejected','revoked'].includes(status)) throw failure('Choose a review status.');
  return database.transaction(async tx=>{
    const [row]=await tx.rows(`SELECT * FROM ${invites} WHERE id=$1 AND project_id=$2 FOR UPDATE`,[p.invitationId,id]);
    if (!row) throw failure('Invitation unavailable.',404);
    if (action==='sendMail') {
      if(row.archived_at||row.access_revoked_at||row.status==='revoked'||Date.parse(row.expires)<=Date.now())throw failure('This invitation link is inactive.',409);
      const recipients=value=>[...new Set(String(value||'').split(/[,;]/).map(email).filter(Boolean))];
      const to=[row.email],cc=recipients(p.cc),bcc=recipients(p.bcc);
      const subject=text(p.subject),letter=text(p.body);
      if(!subject||subject.length>250||/[\r\n]/.test(subject)||!letter||letter.length>16000||
          cc.length+bcc.length>49||![...to,...cc,...bcc].every(value=>/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(value))) {
        throw failure('Enter valid email addresses, a subject and a cover letter.');
      }
      const link='https://enlightenspirit.com/#vendor-schedule='+encodeURIComponent(row.id);
      const body=letter.includes('[Open luminaire schedule]')?letter.replaceAll('[Open luminaire schedule]',link):
        letter.includes(link)?letter:letter+'\n\n'+link;
      await sendMail({to,cc,bcc,subject,body});
      const mailSentAt=new Date().toISOString();
      await tx.query(`UPDATE ${invites} SET mail_sent_at=$2,updated_at=now() WHERE id=$1 AND project_id=$3`,[p.invitationId,mailSentAt,id]);
      return {mailSentAt};
    }
    if (action==='delete') {
      if (row.archived_at||row.mail_sent_at||!['draft','revoked'].includes(row.status)||row.feedback||row.unavailable?.length||
          (await tx.rows(`SELECT 1 FROM ${offers} WHERE invitation_id=$1 LIMIT 1`,[p.invitationId])).length) {
        throw failure('Only unused invitations can be deleted.',409);
      }
      await tx.query(`DELETE FROM ${invites} WHERE id=$1 AND project_id=$2`,[p.invitationId,id]);
      return {deleted:true};
    }
    if (action==='archive'||action==='revoke') {
      try {
        await tx.query(`UPDATE ${invites} SET access_revoked_at=coalesce(access_revoked_at,now()),
          archived_at=CASE WHEN $2 THEN coalesce(archived_at,now()) ELSE archived_at END,updated_at=now()
          WHERE id=$1 AND project_id=$3`,[p.invitationId,action==='archive',id]);
      } catch (error) {
        if(error.code==='42703'&&/\b(?:access_revoked_at|archived_at)\b/i.test(error.message)) {
          throw failure('Revoke access and Archive require the vendor invitation database update. Contact your administrator.',503);
        }
        throw error;
      }
      return {updated:true};
    }
    if(action==='removeStudioDatasheet'){
      if(row.archived_at||!['submitted','approved','revision'].includes(row.status))
        throw failure('This product is closed for Studio updates.',409);
      const [offer]=await tx.rows(`SELECT item_id FROM ${offers} WHERE invitation_id=$1 AND record->>'id'=$2 AND ${activeOffer}`,[row.id,p.offerId]);
      if(!offer||!row.items.some(item=>item.id===offer.item_id))throw failure('Choose a submitted product.',404);
      const review=row.spec_sheet_review||{};
      const copies={...review.studioDatasheets};
      if(!copies[p.offerId])return {removed:true};
      if(copies[p.offerId].version!==p.expectedVersion)
        throw failure('Someone saved a newer Studio datasheet. Reopen the product and try again.',409);
      delete copies[p.offerId];
      await tx.query(`UPDATE ${invites} SET spec_sheet_review=$2::jsonb WHERE id=$1`,
        [row.id,JSON.stringify({...review,studioDatasheets:copies})]);
      return {removed:true};
    }
    if (action==='saveStudioSpec') {
      if(row.archived_at||!['submitted','approved','revision'].includes(row.status))
        throw failure('This product is closed for Studio updates.',409);
      if(!Object.hasOwn(row,'spec_sheet_review'))throw failure('The spec-sheet review database update is required.',503);
      if(typeof p.offerId!=='string'||!p.offerId.startsWith(row.id+'-product-'))throw failure('Choose a submitted product.');
      const [offer]=await tx.rows(`SELECT record,${sheetSource()} AS source FROM ${offers}
        WHERE invitation_id=$1 AND record->>'id'=$2 AND ${activeOffer}`,[row.id,p.offerId]);
      const item=row.items.find(item=>item.id===offer?.record.itemId);
      const review=row.spec_sheet_review||{};
      const corrections=review.corrections||{};
      if(!item||offer.source!==p.source||(corrections[p.offerId]?.version||'')!==p.expectedVersion)
        throw failure('The sheet changed. Reopen it before saving your updates.',409);
      if(!p.product||p.product.id!==offer.record.product.id)throw failure('Choose a submitted product.');
      let product;
      try {
        product=buildTechnicalFitting({id:'studio-vendor-spec',fittingType:item.code,products:[{
          ...p.product,id:offer.record.product.id,vendorSpecification:true,
          specs:{...p.product.specs,datasheet:offer.record.product.specs?.datasheet,originalDatasheet:offer.record.product.specs?.originalDatasheet}
        }]}).products[0];
      }catch(error){throw failure(error.message);}
      const version=randomUUID();
      const next={...corrections,[p.offerId]:{source:offer.source,version,product}};
      if(JSON.stringify(next).length>600000)throw failure('This submission has reached its Studio update limit.');
      await tx.query(`UPDATE ${invites} SET spec_sheet_review=$2::jsonb WHERE id=$1`,
        [row.id,JSON.stringify({...review,corrections:next})]);
      return {product,version};
    }
    if (row.archived_at) throw failure('This invitation has been archived.',409);
    const annotations=row.spec_sheet_review||{};
    const drafts=annotations.drafts||{};
    if (action==='saveAnnotations') {
      if(!markupOpen(row.status)||row.access_revoked_at)throw failure('This submission is closed for annotations.',409);
      return saveOfferAnnotations(tx,row,p,annotationAuthor(user));
    }
    if(action==='removeAnnotationComment'||action==='removeAnnotationMark'){
      const removeMark=action==='removeAnnotationMark';
      const author=annotationAuthor(user);
      const draft=drafts[p.offerId];
      const shared=annotations.shared||[];
      const snapshot=shared.find(sheet=>sheet.id===p.offerId&&sheet.source===p.source);
      const currentDraft=draft?.source===p.source?draft:undefined;
      const matches=mark=>mark.id===p.markId&&(removeMark||Boolean(mark.comment));
      const matching=[currentDraft,snapshot].flatMap(sheet=>sheet?.marks.filter(matches)||[]);
      if(!matching.length)throw failure('This annotation or comment has already been removed.',409);
      if(!author||matching.some(mark=>removeMark?!canRemoveMark(mark,author):mark.commentAuthor!==author))
        throw failure('Only the author can remove this annotation or comment.',403);
      if(currentDraft&&(currentDraft.version||'')!==p.expectedVersion)
        throw failure('Someone updated the annotations. Reopen the sheet before saving.',409);
      const clear=marks=>removeMark?marks.filter(mark=>!matches(mark)):
        marks.map(({commentAuthor,...mark})=>matches(mark)?{...mark,comment:''}:{...mark,commentAuthor});
      const nextDraft=currentDraft?{...currentDraft,version:randomUUID(),marks:clear(currentDraft.marks)}:undefined;
      const nextSnapshot=snapshot?{...snapshot,marks:clear(snapshot.marks)}:undefined;
      await tx.query(`UPDATE ${invites} SET spec_sheet_review=$2::jsonb WHERE id=$1`,[row.id,JSON.stringify({
        ...annotations,drafts:nextDraft?{...drafts,[p.offerId]:nextDraft}:drafts,
        shared:shared.map(sheet=>sheet===snapshot?nextSnapshot:sheet),
      })]);
      return {marks:publicMarks((nextDraft||nextSnapshot).marks,author),version:nextDraft?.version};
    }
    if (status!=='revoked'&&row.status!=='submitted') throw failure('Only submitted schedules may be reviewed.',409);
    const requested=status==='revision'?Object.entries(drafts).filter(([,draft])=>draft.marks.length):[];
    if(!studioReview&&requested.length)throw failure('A Studio reviewer is preparing marked sheets for this revision.',409);
    if(status==='revision'&&!feedback&&!requested.length)throw failure('Enter the revision requested or save annotations.');
    if(requested.length){
      const current=await tx.rows(`SELECT record,${sheetSource()} AS source FROM ${offers}
        WHERE invitation_id=$1 AND ${activeOffer}`,[row.id]);
      const byOfferId=new Map(current.map(offer=>[offer.record.id,offer]));
      const currentShared=requested.map(([offerId,draft])=>{
        const offer=byOfferId.get(offerId);
        const item=row.items.find(item=>item.id===offer?.record.itemId);
        if(!item||offer.source!==draft.source)throw failure('A marked sheet changed. Review its annotations before requesting a revision.',409);
        return {id:offerId,source:offer.source,item,product:offer.record.product,accessories:offer.record.accessories,marks:draft.marks};
      });
      const shared=[...(annotations.shared||[]).filter(sheet=>!currentShared.some(current=>current.id===sheet.id)),...currentShared];
      const snapshot=JSON.stringify({shared,corrections:annotations.corrections,studioDatasheets:annotations.studioDatasheets});
      if(snapshot.length>600000)throw failure('Share fewer marked sheets in one revision request.');
      await tx.query(`UPDATE ${invites} SET status=$2,feedback=$3,updated_at=now(),spec_sheet_review=$4::jsonb WHERE id=$1`,
        [row.id,status,feedback,snapshot]);
    }else if(status==='revision'&&Object.hasOwn(row,'spec_sheet_review')){
      await tx.query(`UPDATE ${invites} SET status=$2,feedback=$3,updated_at=now(),spec_sheet_review=$4::jsonb WHERE id=$1`,
        [row.id,status,feedback,JSON.stringify({shared:annotations.shared,corrections:annotations.corrections,studioDatasheets:annotations.studioDatasheets})]);
    }else{
      await tx.query(`UPDATE ${invites} SET status=$2,feedback=$3,updated_at=now() WHERE id=$1`,[row.id,status,feedback]);
    }
    return {status};
  });
}

export const getVendorScheduleAiAccess=(p,c)=>forVendor(c,p,(_tx,row)=>{
  requireAmendable(row.status);
  return {allowed:true};
});

export const uploadVendorScheduleAsset=(p,{files=drive,env=process.env,...context})=>{
  const input=decodeUpload(p,{ies:true,ldt:true,catalogue:p.originalDatasheet===true});
  return forVendor(context,p,async(_tx,row)=>{
    const root=projectsDriveRoot(env);
    if (!root) throw failure('Preview Drive is not configured.',503);
    if(p.accessoryImage&&(p.originalDatasheet||!input.mimeType.startsWith('image/')))throw failure('Choose a PNG, JPEG or WebP accessory image.');
    if(p.originalDatasheet&&!sourceFileTypes.has(input.mimeType))throw failure('Choose a PDF, image or spreadsheet.');
    if(p.accessoryDrawing&&(p.accessoryImage||p.originalDatasheet||!input.mimeType.startsWith('image/')&&input.mimeType!=='application/pdf')){
      throw failure('Choose a PDF, PNG, JPEG or WebP accessory drawing.');
    }
    const folderName=p.accessoryImage||p.accessoryDrawing?accessoryFolderName(row.id):p.originalDatasheet?sourceFolderName(row.id):'Vendor Schedule Assets';
    const folder=await files.getOrCreateFolder(root,folderName);
    const file=await files.upload(folder,input);
    try {await files.addViewer(file.id,row.email);}
    catch(error) {await files.trash(file.id).catch(()=>{});throw error;}
    if(p.accessoryDrawing)return {id:file.id,url:'https://drive.google.com/file/d/'+encodeURIComponent(file.id)+'/view'};
    return {id:file.id,url:!p.originalDatasheet&&input.mimeType.startsWith('image/')?'https://drive.google.com/thumbnail?id='+encodeURIComponent(file.id)+'&sz=w1200':
      file.webViewLink||'https://drive.google.com/open?id='+encodeURIComponent(file.id)};
  },true);
};


export async function readVendorCatalogue(p,context,{read=draftProductFromSheet}={}) {
  const input=decodeUpload(p,{catalogue:true});
  await getVendorScheduleAiAccess(p,context);
  const draft=await read(p);
  if(!draft.products.length)return draft;
  const original=await uploadVendorScheduleAsset({...p,name:input.name,originalDatasheet:true},context);
  return {...draft,originalDatasheet:original.url};
}
