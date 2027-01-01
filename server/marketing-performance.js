import {randomUUID} from 'node:crypto';
import {db} from './supabase-db.js';
import {requireStudio,isSystemAdmin} from './permissions.js';
import {active,failure} from './project-write-storage.js';
import {readAccountsJournal} from './accounts-journal.js';

const table='enlighten_operational.marketing_performance';
const today=()=>new Date(Date.now()+19800000).toISOString().slice(0,10);
function check(ok,msg){if(!ok) throw failure(msg)}
function field(x){
 check(typeof x==='string'&&x.trim()&&x.length<=500,'Complete all fields using up to 500 characters each.');
 return x.trim();
}
function date(v){
 check(typeof v==='string'&&/^20\d\d-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().startsWith(v),'Check the date.');
 return v;
}
function month(v){
 check(typeof v==='string'&&/^2027-(0[1-9]|1[012])$/.test(v),'Choose a month in 2027.');
 return v;
}
const key=s=>s.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const target=m=>Math.min(m*5,20);
const quarter=m=>Math.floor((Number(m.slice(5))-1)/3)*3+1;
const weights=[35,20,15,15,10,5];
export function change(ledger,p,admin,actor,refs,receipts,now=today()){
 const {events=[],deals=[],fees=[],ratings=[]}=ledger;
 const id=randomUUID(),by={actor,at:new Date().toISOString()};
 const restricted=()=>{if(!admin)throw failure('Founder approval required.',403)};
 const ref=()=>{check(refs.some(r=>r.id===p.ref),'Select an existing relationship.');return p.ref};
 function past(v){date(v);check(v<=now&&v.slice(0,7)>=ledger.start&&v<'2028','Choose a completed date in the active plan.');return v}
 function event(){const e=events.find(x=>x.id===p.id);check(e,'Activity not found.');return e}
 switch(p.op){
 case 'log':{
  check(['Introduction','Project','Follow-up','Existing enquiry','Cancelled'].includes(p.type),'Choose an activity.');
  const paid=['Introduction','Project'].includes(p.type);
  const e={id,...by,ref:ref(),type:p.type,date:past(p.date),note:field(p.note),next:field(p.next),due:date(p.due),status:paid?'Pending':'Logged'};
  check(e.due>=e.date,'The next action must follow the activity.');
  if(e.type==='Project'){
   for(const k of ['project','stage','need','authority'])e[k]=field(p[k]);
   check(key(e.project),'Enter a project name.');
  }
  events.push(e);break;
 }
 case 'done':{
  const e=event();check(!e.done,'Already completed.');
  e.done={...by,date:past(p.date),note:field(p.note)};
  check(e.done.date>=e.date,'Check the follow-up date.');
  if(p.next){const due=date(p.due);check(due>=e.done.date,'Check next date.');events.push({...by,id,ref:e.ref,date:e.done.date,type:'Follow-up',note:e.done.note,next:field(p.next),due,status:'Logged'})}
  break;
 }
 case 'approve':case 'decline':{
  restricted();const e=event();check(e.status==='Pending'||(p.op==='decline'&&e.status==='Approved'),'Already reviewed.');
  if(p.op==='approve'){
   check(!events.some(x=>x.status==='Approved'&&x.ref===e.ref&&x.date===e.date&&x.type!==e.type),'Only one meeting category can be credited for this relationship on this date.');
   check(!events.some(x=>x.status==='Approved'&&x.type===e.type&&(e.project?key(x.project)===key(e.project):x.ref===e.ref)),'Already credited. Record repeat meetings as follow-ups.');
  }
  e.status=p.op==='approve'?'Approved':'Declined';e.review={...by,reason:p.op==='decline'?field(p.reason):''};break;
 }
 case 'deal':{
  restricted();const source=field(p.source),signed=past(p.date),projectId=field(p.projectId);
  check(!deals.some(d=>d.projectId===projectId),'Project already attributed.');
  check(['New','Revived','Repeat','Existing'].includes(source),'Choose a source.');
  const prior=deals.filter(d=>d.ref===ref()&&d.rate).sort((a,b)=>a.date.localeCompare(b.date))[0];
  if(source==='Repeat'){
   check(prior&&signed>=prior.date&&signed<String(+prior.date.slice(0,4)+1)+prior.date.slice(4),'Outside repeat window or missing first appointment. Review manually.');
   check(p.managed===true,'Confirm active relationship management.');
  }else check(!prior||source==='Existing','Use repeat attribution for this relationship.');
  deals.push({id,...by,ref:ref(),date:signed,projectId,source,note:field(p.note),rate:source==='New'?2:source==='Existing'?0:1});break;
 }
 case 'fee':{
  restricted();const r=receipts.find(x=>x.id===p.receipt),d=deals.find(x=>x.id===p.deal);
  check(r&&d?.rate&&r.projectId&&String(r.projectId)===d.projectId&&r.date>=d.date,'Select a matching cleared project receipt.');
  check(!fees.some(f=>f.receipt===r.id&&!f.void),'Receipt already credited.');
  const amount=Number(p.amount);
  check(/^\d+(\.\d{1,2})?$/.test(String(p.amount))&&amount>0&&amount<=Number(r.amount)&&p.cleared===true,'Confirm the cleared net consultancy portion within the receipt total.');
  fees.push({id,...by,receipt:r.id,deal:d.id,date:past(r.date),amount,gross:Number(r.amount),projectId:d.projectId,invoice:r.invoiceId,commission:Math.round(Math.round(amount*100)*d.rate/100)/100});break;
 }
 case 'void':{
  restricted();const f=fees.find(x=>x.id===p.id&&!x.void);check(f,'Credit unavailable.');f.void={...by,reason:field(p.reason)};break;
 }
 case 'score':{
  restricted();const values=p.values;
  check(Array.isArray(values)&&values.length===5&&values.every(x=>Number.isInteger(x)&&x>=0&&x<=100),'Enter five ratings from 0 to 100.');
  ratings.push({...by,q:quarter(month(p.month)),values});break;
 }
 default:throw failure('Unknown activity.');
 }
 return {...ledger,events,deals,fees,ratings};
}
export function report(l,m,receipts){
 month(m);
 const {events=[],fees=[],ratings=[]}=l;
 const inMonth=e=>e.date.startsWith(m),approved=events.filter(e=>e.status==='Approved');
 const count=approved.filter(e=>inMonth(e)&&e.type==='Project').length;
 const intro=approved.filter(e=>inMonth(e)&&e.type==='Introduction').length;
 const credits=fees.filter(f=>!f.void&&inMonth(f)).map(f=>{
  const r=receipts.find(x=>x.id===f.receipt);
  return {...f,valid:!!r&&r.date===f.date&&String(r.projectId)===f.projectId&&+r.amount===f.gross&&r.invoiceId===f.invoice};
 });
 const commission=credits.reduce((a,f)=>a+(f.valid?Math.round(f.commission*100):0),0)/100;
 const base=m>=l.start?30000:0,bonus=count*1000+Math.min(5,intro)*500;
 const q=quarter(m),months=[q,q+1,q+2].map(n=>'2027-'+String(n).padStart(2,'0')).filter(x=>x>=l.start);
 const goal=months.reduce((a,x)=>a+target(+x.slice(5)),0);
 const held=approved.filter(e=>e.type==='Project'&&months.includes(e.date.slice(0,7))).length;
 const ratings5=ratings.filter(x=>x.q===q).at(-1)?.values;
 const scores=[goal?Math.min(100,held*100/goal):0,...(ratings5||[])];
 return {base,count,intro,bonus,commission,total:base+bonus+commission,credits,goal,held,ratings5,
 score:ratings5&&goal?Math.round(scores.reduce((s,v,i)=>s+v*weights[i],0))/100:null,target:target(+m.slice(5))};
}
export function performanceApi(write){
 return async(p,{user,database=db})=>{
  requireStudio(user);
  const admin=isSystemAdmin(user);
  if(!admin&&(!user.userId||user.departmentKey!=='marketing'||/^viewer$/i.test(user.appAccess)))throw failure('Marketing member access required.',403);
  return database.transaction(async tx=>{
   const [row]=await tx.rows("SELECT version,ledger FROM "+table+" WHERE plan='2027'"+(write?' FOR UPDATE':''));
   if(!row)throw failure('Install the performance plan migration.');
   let l=row.ledger;
   if(!admin&&(!l.owner||l.owner!==String(user.userId)||l.email!==user.email.toLowerCase()))throw failure('This plan is private to the assigned team member and founder.',403);
   if(write&&p.op==='setup'&&row.ledger.owner)throw failure('Plan already assigned.');
   if(write&&row.version!==p.version)throw failure('Another update was saved. Refresh and review before saving.',409);
   if(!l.owner){
    const members=(await tx.rows("SELECT cells FROM enlighten_operational.people WHERE lower(cells->>'department') LIKE '%marketing%'")).map(x=>x.cells)
     .filter(x=>active(x.active)&&x.userId&&x.email&&!/^viewer$/i.test(x.appAccess))
     .map(x=>({id:String(x.userId),name:x.name,email:x.email.trim().toLowerCase()}));
    if(!write)return {admin,members,version:row.version};
    const member=members.find(x=>x.id===p.owner);
    check(p.op==='setup'&&member,'Choose an active marketing team member.');
    l={owner:member.id,email:member.email,name:member.name,start:month(p.start)};
   }
   const refs=await tx.rows("SELECT id::text,details->>'title' AS title,details->>'nextDate' AS due FROM enlighten_operational.marketing_records WHERE kind='Relationship' ORDER BY title");
   const {records:receipts,warnings}=await readAccountsJournal(tx,['receipt']);
   const projects=admin?await tx.rows("SELECT cells->>'projectId' AS id,cells->>'projectName' AS title FROM enlighten_operational.projects ORDER BY title"):[];
   if(write){
    if(p.op==='deal')check(projects.some(x=>x.id===p.projectId),'Select an existing project.');
    if(p.op!=='setup')l=change(l,p,admin,user.userId,refs,receipts);

    await tx.query("UPDATE "+table+" SET ledger=$1::jsonb,version=version+1 WHERE plan='2027'",[JSON.stringify(l)]);
   }
   const deals=l.deals||[],events=l.events||[];
   const available=admin?receipts.filter(r=>deals.some(d=>d.rate&&d.projectId===String(r.projectId))&&!(l.fees||[]).some(f=>f.receipt===r.id&&!f.void))
    .map(({id,date,amount,projectId,projectName})=>({id,date,amount,projectId,projectName})):[];
   const m=month(p.month);
   return {version:row.version+Number(write),admin,refs,projects,available,events,deals,name:l.name,start:l.start,today:today(),month:m,
    warning:warnings.length?'Some Accounts receipts could not be verified. Confirm totals before payment.':'',...report(l,m,receipts)};
  },{readOnly:!write});
 };
}
