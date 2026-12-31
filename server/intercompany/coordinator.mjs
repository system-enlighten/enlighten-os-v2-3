import {createHash} from 'node:crypto';
import {buildIntercompanyPlan} from './plan.mjs';

export const otherCompany = company => company==='Retina'?'Enlighten':'Retina';
const problem=(message,statusCode=400)=>Object.assign(Error(message),{statusCode});
const expect=(condition,message,statusCode)=>{if(!condition)throw problem(message,statusCode)};
const fields=['operationId','kind','payer','recipient','date','amount','paidFrom','receivedInto','recipientHead','narration','reference','party','settlementOf'];
const refKey=v=>String(v||'').trim().toLowerCase().replace(/\s+/g,'');
const dateIst=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Kolkata'});
const currency=p=>(p/100).toFixed(2);
const asDraft=plan=>({operationId:plan.operationId,kind:plan.kind,payer:plan.payer,recipient:plan.recipient,date:plan.date,amount:currency(plan.amountPaise),paidFrom:plan.from,receivedInto:plan.into||'',recipientHead:plan.category||'',narration:plan.narration,reference:plan.reference,party:plan.party,settlementOf:plan.settlementOf||'',...(plan.autoNet===true?{autoNet:true}:{}),...(plan.historicalReview===true?{historicalReview:true}:{})});
const checkType=(c,head,types)=>expect(c.chart.some(r=>r[0]===head&&types.includes(String(r[1]).toLowerCase())), 'Account head has changed; review again.',409);
const debitBalance=(records,head)=>records.reduce((sum,r)=>sum+(r.postings||[]).filter(p=>p.head===head).reduce((s,p)=>s+Number(p.debit||0)-Number(p.credit||0),0),0);
// Offset only eligible, newly posted linked entries, never old migrated/manual
// classifications. Gross actual ledger balances also cap the offset, so a
// pre-existing adjustment cannot cause either due account to become negative.
const eligibleRoles=new Set(['actual-payment','noncash-expense-or-payable','actual-funding-out','actual-funding-in','settlement-out','settlement-in','automatic-offset']);
function dueBalances(company,records,cutover){
 const other=otherCompany(company),from='Due from '+other,to='Due to '+other;
 const eligible=records.filter(r=>r.intercompanyOperationId&&eligibleRoles.has(r.intercompanyRole)&&r.date>=cutover&&r.intercompanyHistoricalReview!==true);
 const dueFrom=debitBalance(records,from),dueTo=-debitBalance(records,to);
 const linkedFrom=debitBalance(eligible,from),linkedTo=-debitBalance(eligible,to);
 return {dueFromPaise:dueFrom,dueToPaise:dueTo,netPaise:dueFrom-dueTo,linkedFromPaise:linkedFrom,linkedToPaise:linkedTo};
}
function offsetAmount(b){
 const n=Math.min(b.dueFromPaise,b.dueToPaise,b.linkedFromPaise,b.linkedToPaise);
 return Number.isSafeInteger(n)&&n>0?n:0;
}
function automaticOffsetRecord(company,plan,record,records,cutover,actor){
 // Historical review never causes any automatic change. An explicit later new
 // payment may net only the nonhistorical linked balances.
 if(plan.autoNet!==true||plan.date<cutover||plan.historicalReview||plan.kind==='settlement')return null;
 const amount=offsetAmount(dueBalances(company,[...records,record],cutover));
 if(!amount)return null;
 const other=otherCompany(company),dueFrom='Due from '+other,dueTo='Due to '+other;
 return {...record,id:record.id+':offset',intercompanyRole:'automatic-offset',
  date:dateIst(),valueDate:dateIst(),bank:'',direction:'Outflow',amount,head:dueTo,
  description:'Automatic reciprocal balance offset with '+other+' · '+plan.reference,
  reference:'OFFSET-'+plan.operationId,beneficiary:other,intercompanyParty:'',
  paymentMode:'Intercompany non-cash offset',author:actor,
  postings:[{head:dueTo,debit:amount,credit:0},{head:dueFrom,debit:0,credit:amount}]};
}
function withOffset(company,plan,leg,actor,records,cutover){
 const record=nativeLegRecord(plan,leg,actor);
 const offset=automaticOffsetRecord(company,plan,record,records,cutover,actor);
 return offset?[record,offset]:[record];
}
function previewOffsets(plan,local,remote,cutover){
 if(plan.autoNet!==true||!local.intercompanyBalances||!remote.intercompanyBalances||plan.historicalReview||plan.date<cutover||plan.kind==='settlement')return plan;
 const offsets=plan.legs.map((leg,index)=>{
  const b={...(index===0?local:remote).intercompanyBalances},other=otherCompany(leg.company);
  for(const p of leg.postings){
   if(p.head==='Due from '+other){b.dueFromPaise+=p.debitPaise-p.creditPaise;b.linkedFromPaise+=p.debitPaise-p.creditPaise;}
   if(p.head==='Due to '+other){b.dueToPaise+=p.creditPaise-p.debitPaise;b.linkedToPaise+=p.creditPaise-p.debitPaise;}
  }
  return {company:leg.company,amountPaise:offsetAmount(b),netPaise:b.dueFromPaise-b.dueToPaise};
 });
 // Advisory only. Each ledger computes the actual value atomically at posting.
 // Thus concurrent or reordered payments converge to the same net balances.
 return {...plan,automaticOffsets:offsets};
}
export function ledgerSnapshot(company,chart){
 const other=otherCompany(company);
 chart=chart.map(([name,type,subhead])=>[name,/^(current|fixed|non[- ]current) asset$/i.test(String(type))?'Asset':type,subhead]);
 // Only actual active payment sources; never classify arbitrary assets as cash.
 const names=company==='Retina'?['Kotak','Cash']:['IDFC','Cash'];
 const fundingAccounts=chart.filter(([name,type])=>String(type).toLowerCase()==='asset'&&(names.includes(name)||/^Imprest\s*\|\s*[^|]+$/i.test(name))).map(r=>r[0]);
 return {chart,fundingAccounts,counterparties:{[other]:{dueFrom:'Due from '+other,dueTo:'Due to '+other}}};
}
export function sanitizeDraft(company,raw,cutover,{statementReview=false}={}){
 expect(raw&&typeof raw==='object'&&!Array.isArray(raw),'Invalid payment.');
 expect(Object.keys(raw).every(k=>fields.includes(k)||statementReview&&k==='historicalReview'),'Unexpected payment details.');
 const input=Object.fromEntries(fields.filter(k=>raw[k]!==undefined).map(k=>[k,raw[k]]));
 input.payer=company;input.recipient=otherCompany(company);
 // Historical posting is exclusive to a saved bank statement and explicitly
 // confirmed after preview. Generic/manual payments retain the original cutover.
 const historical=statementReview&&raw.historicalReview===true&&/^bank_[a-f0-9]{64}$/.test(input.operationId||'')&&input.kind==='behalf';
 expect(typeof input.date==='string'&&(input.date>=cutover||historical)&&input.date<=dateIst(),'Older transactions must be reviewed in Banking; new payments must not be future dated.');
 if(historical)input.historicalReview=true;
 expect(typeof input.reference==='string'&&refKey(input.reference).length>=3,'Enter a unique bank reference or cash voucher number.');
 expect(['behalf','fundingTransfer','settlement'].includes(input.kind),'Choose payment type.');
 return input;
}
function planFromLocal(company,draft,current,peer,cutover,options){
 const input=sanitizeDraft(company,draft,cutover,options);
 // During the rolling release, an older peer must never receive a new-format plan.
 if(peer.autoNetVersion===1&&!input.historicalReview&&input.kind!=='settlement')input.autoNet=true;
 const plan=buildIntercompanyPlan(input,{[company]:current,[otherCompany(company)]:peer});
 expect(plan.legs.every(l=>l.postings.every(p=>p.debitPaise>=0&&p.creditPaise>=0)), 'Invalid journal.');
 return plan;
}
function expectedRemotePlan(company,plan,current){
 const payer=otherCompany(company);
 expect(plan?.payer===payer&&plan.recipient===company,'Incorrect posting direction.',403);
 // Reconstruct the approved payer-side mapping. The originating project is
 // authenticated, but still validate the exact arithmetic and immutable envelope.
 const srcChart=[[plan.from,'Asset'],['Due from '+company,'Asset'],['Due to '+company,'Liability']];
 const source=ledgerSnapshot(payer,srcChart);
 const rebuilt=buildIntercompanyPlan(asDraft(plan),{[payer]:source,[company]:current});
 expect(rebuilt.fingerprint===plan.fingerprint&&JSON.stringify(rebuilt.legs)===JSON.stringify(plan.legs),'Payment envelope conflicts with current chart.',409);
 return rebuilt;
}
function validateLocal(company,plan,chart,records,{checkExisting=true}={}){
 const leg=plan.legs.find(l=>l.company===company);
 expect(leg&&leg.postings.length===2,'Missing journal leg.');
 const peer=otherCompany(company);
 const dueFrom='Due from '+peer,dueTo='Due to '+peer;
 checkType(chart,dueFrom,['asset']);checkType(chart,dueTo,['liability']);
 for(const p of leg.postings)checkType(chart,p.head,['asset','liability','expense','direct expense']);
 if(leg.actualAccount)expect(chart.fundingAccounts.includes(leg.actualAccount),'Funding source is no longer active.',409);
 if(plan.kind==='behalf'&&company===plan.recipient){
  const category=chart.chart.find(r=>r[0]===plan.category)?.[1]?.toLowerCase();
  // Only expenses, explicit payroll payable, or nonfinancial capital assets.
  // No third-party receivable/payable, tax or intercompany double-posting.
  const excluded=/receivable|payable|tax|gst|tds|clearing|due (?:to|from)|imprest|^cash$|^kotak$|^idfc$/i;
  expect(['expense','direct expense'].includes(category)||plan.category==='Payroll Payable'||category==='asset'&&!excluded.test(plan.category),'Choose an expense, capital asset or accrued Payroll Payable.');
  if(plan.category==='Payroll Payable')expect(-debitBalance(records,plan.category)>=plan.amountPaise,'Insufficient accrued payroll payable. Review before posting.',409);
 }
 if(plan.kind==='settlement'){
  const outstanding=company===plan.payer?-debitBalance(records,dueTo):debitBalance(records,dueFrom);
  expect(outstanding>=plan.amountPaise,'Settlement exceeds the outstanding intercompany balance. Review before posting.',409);
 }
 if(checkExisting&&leg.actualAccount){
  const duplicate=records.some(r=>r.id!==leg.id&&['transaction','reconciliation','receipt'].includes(r.kind)&&r.postings?.length&&r.bank===leg.actualAccount&&r.direction===leg.direction&&Number(r.amount)===plan.amountPaise&&refKey(r.reference)===refKey(plan.reference));
  expect(!duplicate,'A posted transaction already uses this account, amount and reference. Review the existing transaction first.',409);
 }
 return leg;
}
export function nativeLegRecord(plan,leg,actor,now=new Date().toISOString()){
 const head=leg.actualAccount?leg.postings.find(p=>p.head!==leg.actualAccount).head:leg.postings[0].head;
 const r={id:leg.id,kind:'transaction',entryType:'Intercompany',intercompanyOperationId:plan.operationId,intercompanyFingerprint:plan.fingerprint,intercompanyRole:leg.role,
  date:plan.date,valueDate:plan.date,company:leg.company==='Enlighten'?'Design':'Product',bank:leg.actualAccount||'',direction:leg.direction||'Outflow',
  amount:plan.amountPaise,head,description:leg.company===plan.payer&&plan.kind==='behalf'&&plan.party?plan.narration+' · Paid to '+plan.party:plan.narration,reference:plan.reference,beneficiary:plan.kind==='behalf'&&leg.company===plan.recipient?plan.party||otherCompany(leg.company):otherCompany(leg.company),
  intercompanyParty:plan.party||'',...(plan.historicalReview?{intercompanyHistoricalReview:true}:{}),
  projectId:'',projectName:'',paymentMode:leg.actualAccount?'Intercompany payment':'Intercompany non-cash',
  author:actor,createdAt:now,postings:leg.postings.map(p=>({head:p.head,debit:p.debitPaise,credit:p.creditPaise}))};
 return r;
}
// A bank-statement payment is derived entirely from the actual saved line.
const statementOperationId=(company,id)=>{
 expect(typeof id==='string'&&id.length>0&&id.length<=250,'Select a saved statement line.');
 return 'bank_'+createHash('sha256').update(JSON.stringify([company,id])).digest('hex');
};
const statementMatch=(r,row)=>r.kind==='reconciliation'&&(r.statementId===row.id||r.bank===row.bank&&r.date===row.date&&r.direction===row.direction&&r.amount===row.amount&&refKey(r.reference)===refKey(row.reference));
function statementDraft(company,input,records,cutover,{submit=false}={}){
 expect(input&&typeof input==='object'&&Object.keys(input).every(k=>['statementId','recipientHead','narration','party','confirmHistorical'].includes(k)),'Invalid bank payment details.');
 expect(input.confirmHistorical===undefined||typeof input.confirmHistorical==='boolean','Invalid review confirmation.');
 const operationId=statementOperationId(company,input.statementId);
 const stmt=records.find(r=>r.kind==='statement'&&r.id===input.statementId);
 expect(stmt,'Statement line is no longer available.',404);
 expect(stmt.direction==='Outflow'&&stmt.bank===(company==='Retina'?'Kotak':'IDFC')&&Number.isSafeInteger(stmt.amount)&&stmt.amount>0,'Select a bank withdrawal.');
 const historical=stmt.date<cutover;
 if(submit&&historical)expect(input.confirmHistorical===true,'Confirm your review of this older statement before posting.',409);
 expect(!records.some(r=>statementMatch(r,stmt)),'Statement is already reconciled. Review the existing match.',409);
 const duplicate=records.some(r=>['transaction','receipt','reconciliation'].includes(r.kind)&&r.postings?.length&&r.bank===stmt.bank&&r.direction===stmt.direction&&Number(r.amount)===stmt.amount&&(r.date===stmt.date||(refKey(stmt.reference).length>=3&&refKey(r.reference)===refKey(stmt.reference))));
 expect(!duplicate,'A possible existing book entry matches this withdrawal. Use Match or review it first.',409);
 const raw=String(stmt.reference||'').trim();
 // Generic statement references (TXN-53 etc.) are not a cross-bank reference.
 // For older lines prefer the bank's numeric payment reference in the saved narration.
 const actualRef=historical&&/^TXN[- ]?\d+$/i.test(raw)?String(stmt.description||'').match(/\b\d{10,18}\b/)?.[0]:null;
 const reference=actualRef||(refKey(raw).length>=3&&raw.length<=160?raw:'BANK-'+operationId.slice(5,29));
 return {stmt,draft:{operationId,kind:'behalf',date:stmt.date,amount:currency(stmt.amount),paidFrom:stmt.bank,recipientHead:input.recipientHead,narration:input.narration,reference,party:input.party||'',...(historical?{historicalReview:true}:{})}};
}
// On older items check the recipient's existing statement and journal as well.
 // A matching incoming bank line is a funding transfer candidate, not an expense.
 function rejectHistoricalRecipientDuplicate(plan,records){
  if(!plan.historicalReview)return;
  const reference=refKey(plan.reference),strongRef=reference.length>=10&&!reference.startsWith('bank-');
  const exists=records.some(r=>{
   if(r.id===plan.legs.find(l=>l.company===plan.recipient)?.id||Number(r.amount)!==plan.amountPaise)return false;
   const text=refKey([r.reference,r.description].filter(Boolean).join(' '));
   if(strongRef&&text.includes(reference)&&['statement','transaction','receipt','reconciliation'].includes(r.kind))return true;
   if(r.date!==plan.date)return false;
   const inboundBank=r.direction==='Inflow'&&Boolean(r.bank)&&['statement','receipt','transaction','reconciliation'].includes(r.kind);
   if(inboundBank)return true;
   return Boolean(r.postings?.length&&r.postings.some(p=>p.head===plan.category&&Number(p.debit)>0));
  });
  if(exists)throw Object.assign(problem('Possible existing entry or incoming transfer in '+plan.recipient+'. Review the two ledgers before recording another expense.',409),{peerCode:'HISTORICAL_MATCH_REVIEW'});
 }
 function matchRecord(plan,stmt,actor,company){
 const payer=plan.legs.find(l=>l.company===company);
 return {id:plan.operationId+':bank-match',kind:'reconciliation',mode:'match',statementId:stmt.id,matchId:payer.id,matchIds:[payer.id],
  date:stmt.date,valueDate:stmt.valueDate||stmt.date,bank:stmt.bank,direction:stmt.direction,amount:stmt.amount,reference:stmt.reference||'',
  description:plan.narration,head:'',beneficiary:plan.party||otherCompany(company),projectId:'',projectName:'',categorizedAmount:0,postings:[],
  intercompanyOperationId:plan.operationId,intercompanyFingerprint:plan.fingerprint,intercompanyRole:'bank-match',author:actor,createdAt:new Date().toISOString()};
}
// Native adapter contract:
// atomic(work): a transaction that locks the native journal/register.
// session {snapshot(), records(), op(id), byReference(ref), save(op), append(record), complete(id)}
// All insert/update operations execute in the same native transaction.
// peer(action,payload) authenticates server-to-server; no browser tokens.
export function makeCoordinator({company,adapter,peer,cutover}){
 const other=otherCompany(company);
 const inspect=async()=>adapter.atomic(async s=>({...await s.snapshot(),autoNetVersion:1,intercompanyBalances:dueBalances(company,await s.records(),cutover)}),{readOnly:true});
 const peerAction=async (action,payload)=> {
  if(action==='chart')return inspect();
  if(action==='validate'||action==='commit'){
   return adapter.atomic(async s=>{
    const previous=await s.op(payload.plan?.operationId);
    if(previous){
     expect(previous.role==='recipient'&&previous.plan.fingerprint===payload.plan?.fingerprint,'Conflicting operation. Review manually.',409);
     return {id:previous.id,fingerprint:previous.plan.fingerprint,status:'complete'};
    }
    const snapshot=await s.snapshot(), plan=expectedRemotePlan(company,payload.plan,snapshot);
    const historical=plan.date<cutover;
    expect(plan.date<=dateIst()&&(!historical||plan.historicalReview===true&&/^bank_[a-f0-9]{64}$/.test(plan.operationId)&&plan.kind==='behalf'),'Older transactions must be reviewed in Banking.',409);
    if(historical&&action==='commit')expect(payload.historicalConfirmed===true,'Historical review confirmation is required.',409);
    const recs=await s.records();
    rejectHistoricalRecipientDuplicate(plan,recs);
    const leg=validateLocal(company,plan,snapshot,recs);
    expect(typeof payload.actor==='string'&&payload.actor.length<=250&&payload.actor.includes('@'),'Invalid posting actor.',403);
    const previousRef=await s.byReference(refKey(plan.reference),plan.payer);
    expect(!previousRef,'This payment reference is already linked. Review the duplicate.',409);
    if(action==='validate')return {valid:true,fingerprint:plan.fingerprint};
    const op={id:plan.operationId,role:'recipient',status:'complete',plan,actor:payload.actor,ref:refKey(plan.reference)};
    await s.appendMany(withOffset(company,plan,leg,payload.actor,recs,cutover));
    await s.save(op);
    return {id:op.id,fingerprint:plan.fingerprint,status:'complete'};
   });
  }
  throw problem('Unsupported peer operation.',404);
 };
 async function deliver(op){
  // Origin leg is already committed. Never remove it or issue a replacement.
  let response;
  try{response=await peer('commit',{plan:op.plan,actor:op.actor,...(op.plan.historicalReview===true?{historicalConfirmed:true}:{})})}catch{return {id:op.id,status:'pending',message:'Payer saved. Other ledger pending; retry the same linked payment.'}}
  if(response?.status!=='complete'||response.id!==op.id||response.fingerprint!==op.plan.fingerprint)return {id:op.id,status:'pending',message:'Peer confirmation unavailable; retry the same linked payment.'};
  try{await adapter.atomic(async s=>{const current=await s.op(op.id);expect(current?.role==='payer'&&current.plan.fingerprint===op.plan.fingerprint,'Conflicting operation.',409);await s.complete(op.id)})}
  catch{return {id:op.id,status:'pending',message:'Both legs may be saved; retry will verify the existing operation.'}}
  return {id:op.id,status:'complete'};
 }
 return {
  peerAction,
  async charts(){return {local:await inspect(),remote:await peer('chart',{}),cutover}},
  async preview(draft,actor){
   expect(!String(draft?.operationId||'').startsWith('bank_'),'Use Banking for a linked statement payment.');
   const current=await inspect(), remote=await peer('chart',{});
   const plan=planFromLocal(company,draft,current,remote,cutover);
   await adapter.atomic(async s=>validateLocal(company,plan,await s.snapshot(),await s.records()),{readOnly:true});
   await peer('validate',{plan,actor});
   return previewOffsets(plan,current,remote,cutover);
  },
  async submit(draft,expectedFingerprint,actor){
   expect(!String(draft?.operationId||'').startsWith('bank_'),'Use Banking for a linked statement payment.');
   const existing=await adapter.atomic(async s=>s.op(draft?.operationId),{readOnly:true});
   if(existing){
    expect(existing.role==='payer'&&existing.actor===actor&&existing.plan.fingerprint===expectedFingerprint,'Existing operation conflicts; use its review and retry control.',409);
    return existing.status==='complete'?{id:existing.id,status:'complete'}:deliver(existing);
   }
   const current=await inspect(),remote=await peer('chart',{});
   const plan=planFromLocal(company,draft,current,remote,cutover);
   expect(plan.fingerprint===expectedFingerprint,'Payment changed; preview both entries again.',409);
   await peer('validate',{plan,actor});
   const op=await adapter.atomic(async s=>{
    const prior=await s.op(plan.operationId);
    if(prior){
     expect(prior.role==='payer'&&prior.actor===actor&&prior.plan.fingerprint===plan.fingerprint,'Conflicting operation.',409);
     return prior;
    }
    expect(!await s.byReference(refKey(plan.reference),company),'This reference already belongs to a linked payment. Review or retry it.',409);
    const records=await s.records();
    const leg=validateLocal(company,plan,await s.snapshot(),records);
    const next={id:plan.operationId,role:'payer',status:'pending',plan,actor,ref:refKey(plan.reference)};
    await s.appendMany(withOffset(company,plan,leg,actor,records,cutover));await s.save(next);
    return next;
   });
   return op.status==='complete'?{id:op.id,status:'complete'}:deliver(op);
  },
  async statementPreview(input,actor){
   const remote=await peer('chart',{});
   const plan=await adapter.atomic(async s=>{
    const snapshot=await s.snapshot(),records=await s.records();
    const {draft}=statementDraft(company,input,records,cutover);
    const next=planFromLocal(company,draft,snapshot,remote,cutover,{statementReview:true});
    expect(!await s.byReference(refKey(next.reference),company),'This reference is already linked. Review the earlier payment.',409);
    validateLocal(company,next,snapshot,records);
    return next;
   },{readOnly:true});
   await peer('validate',{plan,actor});
   return previewOffsets(plan,await inspect(),remote,cutover);
  },
  async statementSubmit(input,expectedFingerprint,actor){
   const operationId=statementOperationId(company,input?.statementId);
   const existing=await adapter.atomic(s=>s.op(operationId),{readOnly:true});
   if(existing){
    expect(existing.role==='payer'&&existing.actor===actor&&existing.plan.fingerprint===expectedFingerprint,'Statement already linked; review the existing operation.',409);
    return existing.status==='complete'?{id:existing.id,status:'complete'}:deliver(existing);
   }
   const remote=await peer('chart',{});
   const verified=await adapter.atomic(async s=>{
    const snapshot=await s.snapshot(),records=await s.records();
    const {draft}=statementDraft(company,input,records,cutover,{submit:true});
    const plan=planFromLocal(company,draft,snapshot,remote,cutover,{statementReview:true});
    expect(plan.fingerprint===expectedFingerprint,'Bank payment changed. Review both entries again.',409);
    validateLocal(company,plan,snapshot,records);
    return plan;
   },{readOnly:true});
   await peer('validate',{plan:verified,actor});
   const op=await adapter.atomic(async s=>{
    const previous=await s.op(operationId);
    if(previous){
     expect(previous.role==='payer'&&previous.actor===actor&&previous.plan.fingerprint===expectedFingerprint,'Statement already linked; review the existing operation.',409);
     return previous;
    }
    const snapshot=await s.snapshot(),records=await s.records();
    const {stmt,draft}=statementDraft(company,input,records,cutover,{submit:true});
    const plan=planFromLocal(company,draft,snapshot,remote,cutover,{statementReview:true});
    expect(plan.fingerprint===expectedFingerprint,'Bank payment changed. Review both entries again.',409);
    expect(!await s.byReference(refKey(plan.reference),company),'Payment reference already linked. Review the earlier payment.',409);
    const leg=validateLocal(company,plan,snapshot,records);
    const next={id:operationId,role:'payer',status:'pending',plan,actor,ref:refKey(plan.reference)};
    await s.appendMany([...withOffset(company,plan,leg,actor,records,cutover),matchRecord(plan,stmt,actor,company)]);
    await s.save(next);
    return next;
   });
   return op.status==='complete'?{id:op.id,status:'complete'}:deliver(op);
  },
  async list(actor){return adapter.atomic(s=>s.list(actor),{readOnly:true})},
  async retry(id,actor){
   const op=await adapter.atomic(s=>s.op(id),{readOnly:true});
   expect(op?.role==='payer'&&op.actor===actor,'This operation is not available for retry.',404);
   return op.status==='complete'?{id,status:'complete'}:deliver(op);
  }
 };
}
