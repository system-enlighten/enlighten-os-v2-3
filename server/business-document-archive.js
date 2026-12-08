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

export async function businessDocumentArchive(payload,{user,database=db,allowWrites=false}){
 const {kind,action}=payload;
 if(!['contract','invoice'].includes(kind)||!['list','read','import','attachLayouts'].includes(action))throw failure('Choose a document archive and action.');
 const write=action==='import'||action==='attachLayouts';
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
 const layouts=payload.layouts;
 if(action==='attachLayouts'&&(kind!=='contract'||!Array.isArray(layouts)||!layouts.length||layouts.length>12||
   layouts.some(row=>!row||!(/^[a-f0-9]{64}$/).test(row.document_id)||!Number.isInteger(row.page_number)||
   row.page_number<1||row.page_number>80||typeof row.complete_layout!=='boolean'||
   typeof row.image!=='string'||row.image.length>100000||!/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/.test(row.image)))){
  throw failure('Choose valid contract page layouts.');
 }
 return database.transaction(async tx=>{
  const [found]=await tx.rows('SELECT to_regclass($1)::text AS relation',[table]);
  if(!found?.relation)throw failure('Apply the document archive database update before opening this archive.',503);
  if(action==='list'){
   const rows=await tx.rows(`SELECT ${columns}${kind==='invoice'?',pages':''} FROM ${table} WHERE kind=$1 ORDER BY issue_date DESC NULLS LAST,title,id`,[kind]);
   const documents=kind==='invoice'?rows.filter(isEnlightenInvoice).map(({pages,...metadata})=>{
    const {client,projectName,usable,amount}=importedEstimate({...metadata,pages});
    return {...metadata,estimate:{client,projectName,amount:usable?amount:0,unverifiedSource:!usable}};
   }):rows;
   return {documents,canUpload:allowWrites&&String(user.appAccess).toLowerCase()!=='viewer'};
  }
  if(action==='read'){
   const [document]=await tx.rows(`SELECT ${columns},pages,preview FROM ${table} WHERE kind=$1 AND id=$2`,[kind,payload.id]);
   if(!document||kind==='invoice'&&!isEnlightenInvoice(document))throw failure('Document not found.',404);
   if(kind==='contract'){
    const [layoutTable]=await tx.rows("SELECT to_regclass('enlighten_operational.business_contract_page_layouts') AS relation");
    if(layoutTable?.relation){
     const layouts=await tx.rows('SELECT page_number,image,complete_layout FROM enlighten_operational.business_contract_page_layouts WHERE document_id=$1 ORDER BY page_number',[document.id]);
     return {...document,layouts};
    }
   }
   return document;
  }
  if(action==='attachLayouts'){
   const pages=[...new Map(layouts.map(row=>[row.document_id+':'+row.page_number,row])).values()];
   const result=await tx.query(`INSERT INTO enlighten_operational.business_contract_page_layouts
    (document_id,page_number,image,complete_layout)
    SELECT layout.document_id,layout.page_number,layout.image,layout.complete_layout
    FROM jsonb_to_recordset($1::jsonb) AS layout(document_id text,page_number int,image text,complete_layout bool)
    JOIN enlighten_operational.business_document_archive doc ON doc.kind='contract' AND doc.id=layout.document_id
    ON CONFLICT (document_id,page_number) DO UPDATE SET image=excluded.image,complete_layout=excluded.complete_layout`,[JSON.stringify(pages)]);
   if((result.rowCount??result.affectedRows)!==pages.length)throw failure('A contract in the layout file is missing from the archive.',409);
   return {saved:pages.length};
  }
  const unique=[...new Map(imports.map(doc=>[doc.id,doc])).values()];
  const result=await tx.query(`INSERT INTO ${table} (kind,id,title,reference,issue_date,source_paths,pages,preview,imported_by)
    SELECT $1, item->>'id',item->>'title',item->>'reference',(item->>'date')::date,item->'sources',item->'pages',item->>'preview',$3
    FROM jsonb_array_elements($2::jsonb) AS item ON CONFLICT (kind,id) DO NOTHING`,[kind,JSON.stringify(unique),user.email]);
  const imported=result.rowCount??result.affectedRows;
  return {imported,duplicates:imports.length-imported};
 },{readOnly:!write});
}
