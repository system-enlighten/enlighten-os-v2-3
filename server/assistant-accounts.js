import {randomUUID} from 'node:crypto';
import {readConversation,rememberConversation} from './assistant-memory.js';
import {paymentHeadNames} from '../src/payment-heads.mjs';
import {readAccountsChart} from './accounts-journal.js';
import {db} from './supabase-db.js';
import {isSystemAdmin,requireAccounts} from './permissions.js';
import {accountsAssignee,studioMember} from './studio-settings.js';
import {createTask,loadDrawingWork} from './drawing-classification.js';
import {actor,failure,insertReturning,nextEntityId,now,text,updateRecord} from './project-write-storage.js';
import {KINDS,SPENDS,RESPONSE_SCHEMA,istToday,missingFields,normalizeEntry,rupeesToPaise,skillPrompt,summaryLine} from './skills/accounts-desk.js';

const table='enlighten_operational.assistant_account_entries';
const area='__internal_ops__';
const imagePattern=/^data:(image\/(png|jpeg|webp)|application\/pdf);base64,[A-Za-z0-9+/]+={0,2}$/;
const uuidPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const columns=`id,company,kind,entry_date::text AS date,amount_paise AS "amountPaise",mode,party,head,person,holder,project,narration,bill,
 (bill_image IS NOT NULL) AS "hasBill",status,author_user_id AS "authorId",author_name AS "authorName",review_task_id AS "reviewTaskId",
 bill_task_id AS "billTaskId",reviewed_by AS "reviewedBy",reviewed_at AS "reviewedAt",review_note AS "reviewNote",created_at AS "createdAt"`;

const staff=user=>{if(!/^(admin|user)$/i.test(user.appAccess))throw failure('A staff account is required.',403);return studioMember(user);};
function accountsMember(user){try{requireAccounts(user);return true;}catch{return false;}}
function validImage(value){
  if(value==null||value==='')return null;
  if(typeof value!=='string'||value.length>4200000||!imagePattern.test(value))throw failure('Use a PNG, JPG, WebP or PDF bill below 3 MB.');
  return value;
}

async function readPaymentHeads(tx){
  return paymentHeadNames(await readAccountsChart(tx));
}

async function getPaymentHeads(_payload,{database=db}){
  return {paymentHeads:await database.transaction(readPaymentHeads,{readOnly:true})};
}

// ---------- interpret: the skill turns words (and a bill photo) into drafts ----------
async function callModel({instructions,input,image}){
  if(!process.env.OPENAI_API_KEY)throw failure('The assistant needs OPENAI_API_KEY on the server. You can still add the entry by hand.',503);
  const content=[{type:'input_text',text:input}];
  if(image)content.push(image.startsWith('data:application/pdf')?{type:'input_file',filename:'bill.pdf',file_data:image}:{type:'input_image',image_url:image});
  const response=await fetch('https://api.openai.com/v1/responses',{method:'POST',signal:AbortSignal.timeout(90000),
    headers:{Authorization:'Bearer '+process.env.OPENAI_API_KEY,'Content-Type':'application/json'},
    body:JSON.stringify({model:process.env.OPENAI_ASSISTANT_ACCOUNTS_MODEL||process.env.OPENAI_RECEIPT_MODEL||'gpt-5.4-mini',store:false,
      max_output_tokens:2500,instructions,input:[{role:'user',content}],
      text:{format:{type:'json_schema',name:'accounts_desk',strict:true,schema:RESPONSE_SCHEMA}}})});
  if(!response.ok)throw failure('The assistant could not read that. Try again, or add the entry by hand.',502);
  const result=await response.json();
  const output=(result.output||[]).flatMap(v=>v.content||[]).filter(v=>v.type==='output_text').map(v=>v.text).join('');
  try{return JSON.parse(output);}catch{throw failure('The assistant could not read that. Try again, or add the entry by hand.',502);}
}

export async function interpretAccountsMessage(p,{user,database=db,model=callModel,today=istToday()}){
  const message=text(p.message).slice(0,2000),image=validImage(p.image);
  if(!message&&!image)throw failure('Say or type what was paid or received.');
  const userId=staff(user);
  const {turns}=await readConversation(database,userId,'accounts',{limit:5});
  const history=turns.flatMap(turn=>[{who:'me',text:turn.message},{who:'assistant',text:turn.reply}]);
  const {people,paymentHeads}=await database.transaction(async tx=>{
    const people=await tx.rows(`SELECT cells->>'name' AS name,cells->>'department' AS department FROM enlighten_operational.people
      WHERE nullif(cells->>'userId','') IS NOT NULL AND lower(btrim(coalesce(cells->>'active',''))) NOT IN ('false','no','0','n','') LIMIT 80`);
    return {people,paymentHeads:await readPaymentHeads(tx)};
  },{readOnly:true});
  const normalize=raw=>normalizeEntry(raw,{today,paymentHeads});
  const drafts=(Array.isArray(p.drafts)?p.drafts:[]).slice(0,10).map(normalize);
  const prompt=skillPrompt({speaker:actor(user),isOwner:isSystemAdmin(user),today,people,drafts,history,message:message||'Here is a bill.',hasAttachment:Boolean(image),paymentHeads});
  const answer=await model({...prompt,image});
  const entries=(Array.isArray(answer?.entries)?answer.entries:[]).slice(0,10).map(d=>{
    const e=normalize(d);
    return {...e,missing:missingFields(e),summary:summaryLine(e)};
  });
  const reply=text(answer?.reply).slice(0,600)||'Done.';
  const turn=await rememberConversation(database,{userId,topic:'accounts',requestId:randomUUID(),message:message||'(bill attached)',reply});
  return {reply,turn,save:answer?.save===true&&entries.length>0&&entries.every(e=>!e.missing.length),entries,paymentHeads};
}

// ---------- tasks in the person's normal task list ----------
async function createAreaTask(tx,user,{title,narration,assignee,key}){
  const state=await loadDrawingWork(tx,{projectId:area},user);
  const activation='accounts-desk:'+key;
  const task=state.tasks.find(row=>row.cells.workflowActivationKey===activation)?.cells||await createTask(state,{
    taskType:title.slice(0,120),dependencyDrawingType:'MANUAL',workflowActivationKey:activation,narration:narration.slice(0,2000),
    taskCategory:'Admin / Owner',workflowScope:'Project',assigneeName:actor(assignee),assigneeUserId:String(assignee.userId),completionUploadRequired:false});
  if(!state.wih.some(row=>String(row.cells.designTaskId)===String(task.designTaskId))){
    await insertReturning(tx,'wih',{wihId:await nextEntityId(tx,'wih'),designTaskId:task.designTaskId,projectId:area,assigneeName:actor(assignee),
      assigneeUserId:String(assignee.userId),status:'Not Started',startAt:'',totalMinutes:0,completionUploadRequired:false,updatedAt:now()});
  }
  return String(task.designTaskId);
}

async function completeAreaTask(tx,user,taskId,remarks){
  if(!taskId)return;
  const at=now();
  for(const name of ['design_tasks','wih']){
    const rows=await tx.rows(`SELECT record_id,cells FROM enlighten_operational.${name} WHERE cells->>'designTaskId'=$1 AND cells->>'projectId'=$2 FOR UPDATE`,[taskId,area]);
    for(const row of rows){
      if(row.cells.status==='Completed')continue;
      await updateRecord(tx,name,row.record_id,name==='wih'?{status:'Completed',stopAt:at,currentSessionMinutes:0,updatedAt:at}:
        {status:'Completed',completedAt:at,remarks,updatedAt:at,updatedBy:actor(user)});
    }
  }
}

async function reviewer(tx){
  const [row]=await tx.rows("SELECT settings->>'ownerId' AS id FROM enlighten_operational.accounts_schedule WHERE id='accounts'");
  if(!row?.id)return null;
  try{return {...await accountsAssignee(tx,row.id),userId:row.id};}catch{return null;}
}

// ---------- save, list, review, attach ----------
export async function saveAccountsEntry(p,{user,database=db,today=istToday(),entrySource='the assistant'}){
  const uid=staff(user),requestId=text(p.requestId);
  if(!uuidPattern.test(requestId))throw failure('Invalid request. Reopen the assistant.');
  const draft=normalizeEntry(p.entry,{today}),missing=missingFields(draft),image=validImage(p.image);
  if(missing.length)throw failure('Add '+missing.join(', ')+' before saving.');
  return database.transaction(async tx=>{
    await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['accounts-desk:'+requestId]);
    const [prior]=await tx.rows(`SELECT ${columns} FROM ${table} WHERE request_id=$1`,[requestId]);
    if(prior){
      if(prior.authorId!==uid)throw failure('Request ID already in use. Reopen the form.',409);
      return {entry:prior,repeated:true};
    }
    const entry=normalizeEntry(p.entry,{today,paymentHeads:await readPaymentHeads(tx)});
    if(draft.head&&!entry.head)throw failure('That payment head is no longer available. Select a current payment head.');
    const bill=image&&SPENDS.includes(entry.kind)?'attached':entry.bill;
    const id=randomUUID(),line=summaryLine({...entry,bill});
    const check=await reviewer(tx);
    const reviewTaskId=check?await createAreaTask(tx,user,{assignee:check,key:id+':review',title:'Review entry: '+line,
      narration:`Logged by ${actor(user)} through ${entrySource}. ${KINDS[entry.kind]}. ${entry.narration}`.trim()}):null;
    const billTaskId=bill==='pending'?await createAreaTask(tx,user,{assignee:{...user,userId:uid},key:id+':bill',
      title:'Collect bill: '+(entry.party||entry.head||KINDS[entry.kind])+' · ₹'+(rupeesToPaise(entry.amount)/100).toLocaleString('en-IN'),
      narration:'Attach the bill in the assistant (Accounts) once you have it. '+line}):null;
    const [saved]=await tx.rows(`INSERT INTO ${table}(id,request_id,company,kind,entry_date,amount_paise,mode,party,head,person,holder,project,narration,bill,
      bill_image,author_email,author_user_id,author_name,review_task_id,bill_task_id)
      VALUES ($1,$2,$3,$4,$5::date,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) RETURNING ${columns}`,
      [id,requestId,entry.company,entry.kind,entry.date,rupeesToPaise(entry.amount),entry.mode,entry.party,entry.head,entry.person,entry.holder,
        entry.project,entry.narration,bill,image,user.email,uid,actor(user),reviewTaskId,billTaskId]);
    return {entry:saved,reviewer:check?actor(check):null};
  });
}

export function deskSummary(entries,today=istToday()){
  const live=entries.filter(e=>e.status!=='rejected'),month=today.slice(0,7),floats={},cash={};
  const add=(map,key,value)=>{if(key)map[key]=(map[key]||0)+value;};
  for(const e of live){
    const a=Number(e.amountPaise)||0;
    if(e.kind==='float')add(floats,e.person,a);
    else if(e.mode==='Float')add(floats,e.person,-a);
    const holder=e.holder||e.authorName;
    if(e.mode==='Cash'&&e.kind==='receipt')add(cash,holder+'|'+e.company,a);
    else if(e.mode==='Cash'&&(SPENDS.includes(e.kind)||e.kind==='float'))add(cash,holder+'|'+e.company,-a);
    if(e.kind==='contra'&&e.mode==='Cash'){add(cash,holder+'|'+e.company,-a);if(!/bank/i.test(e.party))add(cash,e.party+'|'+e.company,a);}
  }
  const spent=c=>live.filter(e=>SPENDS.includes(e.kind)&&e.company===c&&String(e.date).startsWith(month)).reduce((s,e)=>s+Number(e.amountPaise),0);
  const pending=live.filter(e=>e.bill==='pending'&&SPENDS.includes(e.kind));
  return {month,spent:{Enlighten:spent('Enlighten'),Retina:spent('Retina')},
    toReview:live.filter(e=>e.status==='review').length,billsPending:pending.length,billsPendingPaise:pending.reduce((s,e)=>s+Number(e.amountPaise),0),
    floats:Object.entries(floats).map(([person,paise])=>({person,paise})).filter(x=>x.paise!==0),
    cash:Object.entries(cash).filter(([,v])=>v!==0).map(([k,paise])=>{const [holder,company]=k.split('|');return {holder,company,paise};})};
}

export async function listAccountsEntries(p,{user,database=db,ownOnly=false}){
  const uid=ownOnly?studioMember(user):staff(user),all=!ownOnly&&accountsMember(user);
  const status=['review','posted','rejected','all'].includes(p.status)?p.status:'all';
  return database.transaction(async tx=>{
    const rows=await tx.rows(`SELECT ${columns} FROM ${table} WHERE (author_user_id=$2 OR (NOT $5::boolean AND ($1::boolean OR lower(person)=lower($3))))
      AND ($4='all' OR status=$4) ORDER BY entry_date DESC,created_at DESC LIMIT 500`,[all,uid,text(user.name),status,ownOnly]);
    return {entries:rows,canReview:all&&!/^viewer$/i.test(user.appAccess),summary:deskSummary(rows)};
  },{readOnly:true});
}

export async function reviewAccountsEntry(p,{user,database=db}){
  requireAccounts(user,{write:true});
  const id=text(p.id),decision=p.decision,note=text(p.note).slice(0,500);
  if(!uuidPattern.test(id)||!['posted','rejected'].includes(decision))throw failure('Choose an entry and a decision.');
  if(decision==='rejected'&&!note)throw failure('Say why the entry is rejected.');
  return database.transaction(async tx=>{
    const [row]=await tx.rows(`SELECT ${columns} FROM ${table} WHERE id=$1 FOR UPDATE`,[id]);
    if(!row)throw failure('Entry not found.',404);
    if(row.status!=='review')throw failure('This entry was already reviewed.',409);
    const [saved]=await tx.rows(`UPDATE ${table} SET status=$2,reviewed_by=$3,reviewed_at=clock_timestamp(),review_note=$4,updated_at=clock_timestamp()
      WHERE id=$1 RETURNING ${columns}`,[id,decision,actor(user),note]);
    await completeAreaTask(tx,user,row.reviewTaskId,decision==='posted'?'Entry checked and posted.':'Entry rejected: '+note);
    if(decision==='rejected')await completeAreaTask(tx,user,row.billTaskId,'Entry rejected.');
    return {entry:saved};
  });
}

export async function attachAccountsBill(p,{user,database=db}){
  const uid=staff(user),id=text(p.id),image=validImage(p.image);
  if(!uuidPattern.test(id)||!image)throw failure('Choose an entry and a bill photo.');
  return database.transaction(async tx=>{
    const [row]=await tx.rows(`SELECT ${columns} FROM ${table} WHERE id=$1 FOR UPDATE`,[id]);
    if(!row)throw failure('Entry not found.',404);
    if(row.authorId!==uid&&!accountsMember(user))throw failure('Only the person who logged it, or Accounts, can attach its bill.',403);
    const [saved]=await tx.rows(`UPDATE ${table} SET bill_image=$2,bill='attached',updated_at=clock_timestamp() WHERE id=$1 RETURNING ${columns}`,[id,image]);
    await completeAreaTask(tx,user,row.billTaskId,'Bill attached.');
    return {entry:saved};
  });
}

export async function readAccountsBill(p,{user,database=db,ownOnly=false}){
  const uid=ownOnly?studioMember(user):staff(user),id=text(p.id);
  if(!uuidPattern.test(id))throw failure('Choose an entry.');
  return database.transaction(async tx=>{
    const [row]=await tx.rows(`SELECT bill_image AS image,author_user_id AS "authorId" FROM ${table} WHERE id=$1`,[id]);
    if(!row?.image||(row.authorId!==uid&&(ownOnly||!accountsMember(user))))throw failure('Bill unavailable.',404);
    return {image:row.image};
  },{readOnly:true});
}

function accountsHistory(payload,{user,database=db}){
  return readConversation(database,staff(user),'accounts',{before:payload.before});
}

const commands={history:accountsHistory,paymentHeads:getPaymentHeads,interpret:interpretAccountsMessage,save:saveAccountsEntry,list:listAccountsEntries,review:reviewAccountsEntry,
  attachBill:attachAccountsBill,bill:readAccountsBill};
export const assistantAccountsReadCommands=['list','bill','paymentHeads','history'];
export async function assistantAccounts(p,context){
  staff(context.user);
  const run=Object.hasOwn(commands,p.action)?commands[p.action]:null;
  if(!run)throw failure('Unsupported accounts assistant command.');
  return run(p,context);
}
