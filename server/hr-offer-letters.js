import {randomUUID} from 'node:crypto';
import {db} from './supabase-db.js';
import {requireHR} from './permissions.js';
import {failure} from './project-write-storage.js';

const table='enlighten_operational.hr_offer_letters';
const fields='id,version,draft,updated_at AS "updatedAt"';
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
const date=value=>typeof value==='string'&&/^20\d\d-\d\d-\d\d$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;

async function requireStorage(tx){
  const [row]=await tx.rows("SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='enlighten_operational' AND table_name='hr_offer_letters' AND column_name='kind') AS ready");
  if(!row?.ready)throw failure('Apply the HR letters database updates to open these documents.',503);
}

function letterKind(payload){
  const kind=payload.kind??'offer';
  if(!['offer','experience'].includes(kind))throw failure('Choose an offer letter or experience letter.');
  return kind;
}

function draftFields(input,kind){
  const candidate=String(input?.candidate??'').trim(),role=String(input?.role??'').trim();
  const {offerDate,startDate,endDate}=input||{};
  const extra=Object.fromEntries(Object.entries({
    workLocation:300,officeTimings:1000,flexibleTiming:1000,attendancePolicy:1800,
    compensationNote:1800,conditions:6000,terms:6000,signatory:160,signatoryRole:160,body:6000
  }).filter(([key])=>Object.hasOwn(input||{},key)).map(([key,max])=>{
    const value=String(input[key]||'').trim();
    if(value.length>max)throw failure('One of the letter fields exceeds its length limit.');
    return [key,value];
  }));
  if(kind==='experience'){
    if(!candidate||candidate.length>160||!role||role.length>160)throw failure('Enter the employee name and designation.');
    if(!date(offerDate)||!date(startDate)||!date(endDate)||endDate<startDate)throw failure('Enter valid issue, start and end dates.');
    const engagement=input.engagement==='internship'?'internship':'employment';
    return {candidate,role,offerDate,startDate,endDate,engagement,...extra};
  }
  const gross=String(input?.gross??'').trim(),amount=Number(gross);
  if(!candidate||candidate.length>160||!role||role.length>160)throw failure('Enter a candidate name and role.');
  if(!date(offerDate)||!date(startDate))throw failure('Enter valid offer and start dates.');
  if(!/^\d{1,9}(?:\.\d{1,2})?$/.test(gross)||!Number.isFinite(amount)||amount<=0||amount>100000000){
    throw failure('Enter a valid monthly gross salary (INR).');
  }
  return {candidate,role,offerDate,startDate,gross:amount,...extra};
}

export async function listHROfferLetters(payload,{user,database=db}){
  requireHR(user);
  const kind=letterKind(payload);
  return database.transaction(async tx=>{
    await requireStorage(tx);
    return tx.rows(`SELECT ${fields} FROM ${table} WHERE kind=$1 ORDER BY updated_at DESC,id`,[kind]);
  },{readOnly:true});
}

export async function saveHROfferLetter(payload,{user,database=db}){
  requireHR(user,{write:true});
  const kind=letterKind(payload),draft=draftFields(payload.draft,kind);
  const version=randomUUID();
  const id=payload.id??randomUUID();
  if(!uuid(id)||payload.version&&(!payload.id||!uuid(payload.version)))throw failure('Select a valid offer letter.');
  return database.transaction(async tx=>{
    await requireStorage(tx);
    if(payload.version){
      const [saved]=await tx.rows(`UPDATE ${table} SET version=$2,draft=$3::jsonb,updated_by=$4,updated_at=now()
        WHERE id=$1 AND version=$5 AND kind=$6 RETURNING ${fields}`,[id,version,JSON.stringify(draft),user.email,payload.version,kind]);
      if(!saved)throw failure('This offer letter changed. Reload it before saving.',409);
      return saved;
    }
    const [row]=await tx.rows(`INSERT INTO ${table} (id,version,draft,created_by,updated_by,kind)
      VALUES ($1,$2,$3::jsonb,$4,$4,$5) ON CONFLICT (id) DO NOTHING RETURNING ${fields}`,[id,version,JSON.stringify(draft),user.email,kind]);
    if(row)return row;
    const [existing]=await tx.rows(`SELECT ${fields} FROM ${table}
      WHERE id=$1 AND created_by=$2 AND draft=$3::jsonb AND kind=$4`,[id,user.email,JSON.stringify(draft),kind]);
    if(!existing)throw failure('This offer letter already exists. Reload it before saving.',409);
    return existing;
  });
}
