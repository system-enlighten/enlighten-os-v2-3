import {randomUUID} from 'node:crypto';
import catalogue from '../public/technical-library/database.json' with {type:'json'};
import {db} from './supabase-db.js';
import {listTechnicalFittings} from './technical-tables.js';
import {recommendationCatalogue} from '../src/recommendation-catalogue.mjs';
import {requireSalesAccess} from './marketing.js';
import {failure,actor} from './project-write-storage.js';
import {sendMomMail} from './mom-mail.js';
import {mockupMail} from '../src/sales-mockup-message.mjs';

const table='enlighten_operational.sales_mockup_requests';
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const emailPattern=/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
const asRecord=row=>({...row.details,id:row.id,enquiryId:row.enquiry_id,version:row.version,createdAt:row.created_at});
const successStatus='sent';

async function mockupTransaction(database,work,options){
  try{
    return await database.transaction(work,options);
  }catch(error){
    if(error.code==='42P01'&&/sales_mockup_requests\b/.test(error.message)){
      throw failure('Mockup requests are unavailable until the Sales mockup database update is applied.',503);
    }
    if(error.code==='42501'&&/sales_mockup_requests\b/.test(error.message)){
      throw failure('The app database role needs access to Sales mockup requests.',503);
    }
    throw error;
  }
}

async function requireEnquiry(tx,enquiryId){
  if(!uuid(enquiryId))throw failure('Choose a saved enquiry.');
  const [row]=await tx.rows("SELECT id FROM enlighten_operational.marketing_records WHERE id=$1 AND kind='Enquiry'",[enquiryId]);
  if(!row)throw failure('Enquiry not found.',404);
}

async function readRequest(tx,enquiryId,id,lock=false){
  const [row]=await tx.rows(`SELECT id,enquiry_id,version,details,created_at FROM ${table}
    WHERE id=$1 AND enquiry_id=$2${lock?' FOR UPDATE':''}`,[id,enquiryId]);
  return row&&asRecord(row);
}

function field(value,max,label,{required=false,multiline=false}={}){
  if(value==null)value='';
  if(typeof value!=='string'||value.length>max||(!multiline&&/[\r\n]/.test(value))||(required&&!value.trim())){
    throw failure(`Enter a valid ${label} (up to ${max} characters).`);
  }
  return value.trim();
}

function sameDraft(a,b){
  return ['recipient','site','siteStage','requiredBy','notes'].every(key=>a[key]===b[key])&&
    a.items.length===b.items.length&&a.items.every((line,index)=>['optionId','quantity','unit'].every(key=>line[key]===b.items[index][key]));
}

function readDraft(p){
  const recipient=field(p.recipient,254,'Retina email address',{required:true});
  if(!emailPattern.test(recipient))throw failure('Enter a valid Retina email address.');
  const site=field(p.site,180,'site or project name',{required:true});
  const siteStage=field(p.siteStage,200,'construction stage');
  const requiredBy=field(p.requiredBy,10,'date');
  if(requiredBy&&(!/^\d{4}-\d{2}-\d{2}$/.test(requiredBy)||!Number.isFinite(Date.parse(requiredBy))||
    new Date(requiredBy).toISOString().slice(0,10)!==requiredBy))throw failure('Choose a valid required-by date.');
  const notes=field(p.notes,2400,'mockup notes',{multiline:true});
  if(!Array.isArray(p.items)||!p.items.length||p.items.length>40)throw failure('Add 1 to 40 products.');
  const ids=new Set();
  const items=p.items.map(item=>{
    const optionId=field(item?.optionId,160,'catalogue product',{required:true});
    if(ids.has(optionId))throw failure('Add each product once and set its total quantity.');
    ids.add(optionId);
    const quantity=Number(item?.quantity);
    if(!Number.isFinite(quantity)||quantity<=0||quantity>100000)throw failure('Enter a positive quantity of up to 100,000 for each product.');
    const unit=field(item?.unit,12,'unit',{required:true});
    if(!['pcs','m','sets'].includes(unit))throw failure('Choose a valid unit.');
    return {optionId,quantity,unit};
  });
  return {recipient,site,siteStage,requiredBy,notes,items};
}

export async function getSalesMockupRequests({enquiryId},{user,database=db,env=process.env}){
  requireSalesAccess(user);
  return mockupTransaction(database,async tx=>{
    await requireEnquiry(tx,enquiryId);
    const rows=await tx.rows(`SELECT id,enquiry_id,version,details,created_at FROM ${table}
      WHERE enquiry_id=$1 ORDER BY created_at DESC,id`,[enquiryId]);
    const recipient=String(env.RETINA_MOCKUP_EMAIL||'').trim();
    return {requests:rows.map(asRecord),defaultRecipient:emailPattern.test(recipient)?recipient:''};
  },{readOnly:true});
}

export async function saveSalesMockupRequest(p,{user,database=db,loadFittings=listTechnicalFittings}){
  requireSalesAccess(user,true);
  if(!uuid(p.id))throw failure('Invalid mockup request ID.');
  const input=readDraft(p);
  return mockupTransaction(database,async tx=>{
    await requireEnquiry(tx,p.enquiryId);
    await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['sales-mockup:'+p.id]);
    const prior=await readRequest(tx,p.enquiryId,p.id,true);
    if(prior&&sameDraft(prior,input))return prior;
    if((prior?.version||'')!==(p.expectedVersion||'')||prior&&prior.status!=='draft'){
      throw failure('This request changed. Reopen it before editing.',409);
    }
    const fittings=new Map(catalogue.fittings.map(fitting=>[fitting.id,fitting]));
    for(const fitting of await loadFittings({}, {user,database:tx})){
      fittings.set(fitting.id,{...fittings.get(fitting.id),...fitting});
    }
    const options=new Map(recommendationCatalogue([...fittings.values()].filter(fitting=>!fitting.deleted))
      .filter(option=>!option.legacyFamily).map(option=>[option.id,option]));
    const snapshots=new Map((prior?.items||[]).map(item=>[item.optionId,item]));
    const items=input.items.map(line=>{
      const option=options.get(line.optionId);
      const previous=snapshots.get(line.optionId);
      if(!option&&!previous)throw failure('A selected product is unavailable. Refresh the catalogue and select it again.',409);
      const {article,brand,code,details}=previous||option;
      return {...line,article,brand,code,details:details||''};
    });
    const details={...input,items,status:'draft',createdBy:prior?.createdBy||actor(user)};
    const version=randomUUID();
    const [row]=prior?await tx.rows(`UPDATE ${table} SET version=$3,details=$4::jsonb
      WHERE id=$1 AND enquiry_id=$2 RETURNING *`,[p.id,p.enquiryId,version,JSON.stringify(details)]):
      await tx.rows(`INSERT INTO ${table} (id,enquiry_id,version,details) VALUES ($1,$2,$3,$4::jsonb)
        ON CONFLICT (id) DO NOTHING RETURNING *`,[p.id,p.enquiryId,version,JSON.stringify(details)]);
    if(!row)throw failure('This request ID already exists.',409);
    return asRecord(row);
  });
}

export async function sendSalesMockupRequest(p,{user,database=db,sendMail=sendMomMail}){
  requireSalesAccess(user,true);
  if(!uuid(p.id))throw failure('Invalid mockup request ID.');
  const claim=await mockupTransaction(database,async tx=>{
    await requireEnquiry(tx,p.enquiryId);
    const prior=await readRequest(tx,p.enquiryId,p.id,true);
    if(!prior)throw failure('Mockup request not found.',404);
    if(prior.status!=='draft')return {record:prior,deliver:false};
    if(prior.version!==p.expectedVersion)throw failure('This request changed. Reopen it before sending.',409);
    const version=randomUUID();
    const patch={status:'sending',sendingAt:new Date().toISOString()};
    const [row]=await tx.rows(`UPDATE ${table} SET version=$3,details=(details-'sendError')||$4::jsonb
      WHERE id=$1 AND enquiry_id=$2 RETURNING *`,[p.id,p.enquiryId,version,JSON.stringify(patch)]);
    return {record:asRecord(row),deliver:true};
  });
  if(!claim.deliver)return claim.record;
  const {record}=claim;
  let result={status:successStatus,sentAt:new Date().toISOString(),sentBy:actor(user)};
  try{
    const {subject,body}=mockupMail(record);
    await sendMail({to:[record.recipient],cc:[],bcc:[],subject,body});
    result.sentAt=new Date().toISOString();
  }catch(error){
    result=error.mailDelivery==='unsent'?
      {status:'draft',sendError:'Email could not be sent. Check mail configuration and try again.'}:
      {status:'unconfirmed',sendError:'Email delivery could not be confirmed. Check the Sent folder for this request reference.'};
  }
  const [row]=await database.rows(`UPDATE ${table} SET version=$4,details=(details-'sendingAt')||$5::jsonb
    WHERE id=$1 AND enquiry_id=$2 AND version=$3 RETURNING *`,[record.id,record.enquiryId,record.version,randomUUID(),JSON.stringify(result)]);
  if(!row)throw failure('Refresh the request to check its delivery status.',409);
  return asRecord(row);
}
