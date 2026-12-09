import {reviewContractRegister,saveContractReview} from './contract-register.js';
import {createHash} from 'node:crypto';
import {db} from './supabase-db.js';
import {requireAccounts} from './permissions.js';
import {requireLegal} from './accounts-journal.js';
import {importedEstimate,isEnlightenInvoice} from '../src/archived-invoice.mjs';
import {failure} from './project-write-storage.js';

const table='enlighten_operational.business_document_archive';
const columns='id,title,reference,issue_date::text AS date,source_paths AS "sources"';
const field=(value,max)=>String(value??'').trim().slice(0,max);
const normalized=text=>text.normalize('NFKC').replace(/\s+/g,' ').trim();

function validateDocument(doc) {
 const title=field(doc?.title,220),reference=field(doc?.reference,120),date=field(doc?.date,20)||null;
 const sources=Array.isArray(doc?.sources)?[...new Set(doc.sources.map(path=>field(path,600)).filter(Boolean))]:[];
 const pages=Array.isArray(doc?.pages)?doc.pages.map(page=>String(page).trim()):[];
 if(!title||!sources.length||sources.length>40||!pages.length||pages.length>80||
    !pages.some(Boolean)||pages.some(page=>page.length>24000)||pages.join('').length>280000||
    date&&(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)){
  throw failure('Check the document title, date, source paths and page text.');
 }
 const preview=String(doc?.preview||'');
 if(preview&&(preview.length>540000||!/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/.test(preview))){
  throw failure('The document preview must be a JPEG under 400 KB.');
 }
 const fingerprint=createHash('sha256').update(JSON.stringify(pages.map(normalized)));
 if(preview)fingerprint.update(preview);
 const id=fingerprint.digest('hex');
 return {id,title,reference,date,sources,pages,preview:preview||null};
}

const jpeg=/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/;
const fontUri=/^data:font\/otf;base64,[A-Za-z0-9+/]+=*$/;
const fontName=/^[a-zA-Z0-9_ -]{1,35}$/;
const hex=/^#[a-fA-F0-9]{6}$/;
function contractDesign(value){
 if(!value||typeof value!=='object'||!(/^[a-f0-9]{64}$/).test(value.document_id)||
   !Array.isArray(value.fonts)||value.fonts.length>50||
   !Array.isArray(value.pages)||!value.pages.length||value.pages.length>80||
   JSON.stringify(value).length>3500000)throw failure('Choose a valid contract HTML design under 3.5 MB.');
 if(value.fonts.some(font=>!font||!fontName.test(font.id)||typeof font.data!=='string'||font.data.length>400000||!fontUri.test(font.data))){
  throw failure('The contract contains an invalid font.');
 }
 const numeric=val=>typeof val==='number'&&Number.isFinite(val)&&Math.abs(val)<=16000;
 for(const [index,page] of value.pages.entries()){
  if(!page||page.number!==index+1||!numeric(page.width)||!numeric(page.height)||page.width<=0||page.height<=0||
    !Array.isArray(page.runs)||page.runs.length>4000||
    (page.art&&(!jpeg.test(page.art)||page.art.length>400000))||
    page.runs.some(r=>!r||typeof r.s!=='string'||r.s.length>4000||!fontName.test(r.f)||!hex.test(r.fill)||
      ![r.x,r.y,r.size,r.angle,r.w].every(numeric))){
   throw failure('The contract contains invalid page content.');
  }
 }
 return {document_id:value.document_id,fonts:value.fonts,pages:value.pages};
}

export async function businessDocumentArchive(payload,{user,database=db,allowWrites=false}){
 const {kind,action}=payload;
 if(!['contract','invoice'].includes(kind)||!['list','read','import','attachDesign','attachArtwork','readArtwork','review'].includes(action))throw failure('Choose a document archive and action.');
 const write=action==='import'||action==='attachDesign'||action==='attachArtwork'||action==='review';
 if(kind==='contract')requireLegal(user,write);
 else requireAccounts(user,{write});
 if(write&&!allowWrites)throw failure('Document uploads are disabled in this environment.',503);
 const docs=action==='import'&&Array.isArray(payload.documents)?payload.documents:null;
 if(action==='import'&&(!docs||!docs.length||docs.length>20))throw failure('Upload between 1 and 20 documents per batch.');
 if(action==='read'&&!/^[a-f0-9]{64}$/.test(String(payload.id||'')))throw failure('Choose a saved document.');
 const imports=docs?.map(validateDocument);
 if(kind==='invoice'&&imports?.some(item=>!isEnlightenInvoice(item))){
  throw failure('Only invoices issued by Enlighten Designs can be imported into Estimates.');
 }
 if(['attachDesign','attachArtwork','readArtwork','review'].includes(action)&&kind!=='contract')throw failure('Choose a contract for this layout.');
 if(['attachArtwork','readArtwork'].includes(action)){
  if(!/^[a-f0-9]{64}$/.test(String(payload.id||''))||!Number.isInteger(payload.page)||payload.page<1||payload.page>80)
   throw failure('Choose a contract and page.');
  if(action==='attachArtwork'){
   const {image,logos}=payload;
   const measure=value=>typeof value==='number'&&Number.isFinite(value)&&Math.abs(value)<=4000;
   if(typeof image!=='string'||image.length>2900000||!/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(image)||
      !Array.isArray(logos)||logos.length>10||logos.some(logo=>!logo||![logo.x,logo.y,logo.width,logo.height].every(measure)||logo.width<=0||logo.height<=0))
    throw failure('Choose valid lossless artwork and logo placement.');
  }
 }
 const design=action==='attachDesign'?contractDesign(payload.design):null;
 return database.transaction(async tx=>{
  const [found]=await tx.rows('SELECT to_regclass($1)::text AS relation',[table]);
  if(!found?.relation)throw failure('Apply the document archive database update before opening this archive.',503);
  if(action==='readArtwork'){
   const [row]=await tx.rows('SELECT artwork AS image FROM enlighten_operational.business_contract_artwork WHERE document_id=$1 AND page_number=$2',[payload.id,payload.page]);
   if(!row)throw failure('Contract artwork is unavailable.',404);
   return row;
  }
  if(action==='attachArtwork'){
   const result=await tx.query(`INSERT INTO enlighten_operational.business_contract_artwork (document_id,page_number,artwork,logos)
     SELECT document_id,$2,$3,$4::jsonb FROM enlighten_operational.business_contract_html_designs
      WHERE document_id=$1 AND jsonb_array_length(design->'pages') >= $2
     ON CONFLICT (document_id,page_number) DO UPDATE SET artwork=excluded.artwork,logos=excluded.logos`,
     [payload.id,payload.page,payload.image,JSON.stringify(payload.logos)]);
   if((result.rowCount??result.affectedRows)!==1)throw failure('Save the contract HTML design before attaching artwork.',409);
   return {saved:1};
  }
  if(action==='review')return saveContractReview(tx,payload,user);
  if(action==='list'){
   const rows=await tx.rows(`SELECT ${columns}${kind==='invoice'?',pages':",left(pages->>0,220) AS first_page"} FROM ${table} WHERE kind=$1 ORDER BY issue_date DESC NULLS LAST,title,id`,[kind]);
   const documents=kind==='invoice'?rows.filter(isEnlightenInvoice).map(({pages,...metadata})=>{
    const {client,projectName,usable,amount}=importedEstimate({...metadata,pages});
    return {...metadata,estimate:{client,projectName,amount:usable?amount:0,unverifiedSource:!usable}};
   }):rows;
   const canUpload=allowWrites&&String(user.appAccess).toLowerCase()!=='viewer';
   if(kind==='contract'){
    const reviewed=await reviewContractRegister(tx,rows.map(({first_page,...row})=>({...row,pages:[first_page]})));
    return {...reviewed,canUpload,canReview:reviewed.canReview&&canUpload};
   }
   return {documents,canUpload};
  }
  if(action==='read'){
   const [document]=await tx.rows(`SELECT ${columns},pages,preview FROM ${table} WHERE kind=$1 AND id=$2`,[kind,payload.id]);
   if(!document||kind==='invoice'&&!isEnlightenInvoice(document))throw failure('Document not found.',404);
   if(kind==='contract'){
    const [designTable]=await tx.rows("SELECT to_regclass('enlighten_operational.business_contract_html_designs') AS relation");
    if(designTable?.relation){
     const [stored]=await tx.rows('SELECT design FROM enlighten_operational.business_contract_html_designs WHERE document_id=$1',[document.id]);
     const [artworkTable]=await tx.rows("SELECT to_regclass('enlighten_operational.business_contract_artwork') AS relation");
     const artwork=artworkTable?.relation?await tx.rows(
      'SELECT page_number AS page,logos FROM enlighten_operational.business_contract_artwork WHERE document_id=$1 ORDER BY page_number',[document.id]):[];
     return {...document,design:stored?.design,artwork};
    }
   }
   return document;
  }
  if(action==='attachDesign'){
   const result=await tx.query(`INSERT INTO enlighten_operational.business_contract_html_designs (document_id,design)
    SELECT id,$2::jsonb FROM enlighten_operational.business_document_archive WHERE kind='contract' AND id=$1
    ON CONFLICT (document_id) DO UPDATE SET design=excluded.design`,[design.document_id,JSON.stringify(design)]);
   if((result.rowCount??result.affectedRows)!==1)throw failure('The contract in this HTML design file is missing from the register.',409);
   return {saved:1};
  }
  const unique=[...new Map(imports.map(doc=>[doc.id,doc])).values()];
  const result=await tx.query(`INSERT INTO ${table} (kind,id,title,reference,issue_date,source_paths,pages,preview,imported_by)
    SELECT $1, item->>'id',item->>'title',item->>'reference',(item->>'date')::date,item->'sources',item->'pages',item->>'preview',$3
    FROM jsonb_array_elements($2::jsonb) AS item ON CONFLICT (kind,id) DO NOTHING`,[kind,JSON.stringify(unique),user.email]);
  const imported=result.rowCount??result.affectedRows;
  return {imported,duplicates:imports.length-imported};
 },{readOnly:!write});
}
