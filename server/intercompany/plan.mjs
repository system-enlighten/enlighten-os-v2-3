/**
 * Shared server-side intercompany posting planner. Pure and side-effect-free.
 * Database adapters must validate permissions and canonical live chart/account
 * definitions before invoking this module. Never accept those definitions from a client.
 */
import { createHash } from "node:crypto";
const companies = new Set(["Retina", "Enlighten"]);
const fail = message => { throw new Error(message); };
const exact = (value,label,max=250) => {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) fail("Invalid "+label);
  return value.trim();
};
const date = value => {
  if(typeof value!=="string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail("Invalid date");
  const d=new Date(value+"T00:00:00Z");
  if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==value) fail("Invalid date");
  return value;
};
export function amountPaise(value) {
  if(typeof value!=="string" || !/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(value)) fail("Enter positive INR amount with at most two decimal places");
  const [a,b=""]=value.split(".");
  const n=BigInt(a)*100n+BigInt(b.padEnd(2,"0"));
  if(n<=0n||n>BigInt(Number.MAX_SAFE_INTEGER)) fail("Invalid amount");
  return Number(n);
}
const canonical = value => Array.isArray(value) ? value.map(canonical) :
  value && typeof value==="object" ? Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])])) : value;
const stable = value => JSON.stringify(canonical(value));
const normalizeType = s=>String(s||"").trim().toLowerCase();
function chartHead(ledger,head,types) {
  const rows=ledger.chart.filter(row=>Array.isArray(row)&&row[0]===head);
  if(rows.length!==1||!types.includes(normalizeType(rows[0][1]))) fail("Head is not uniquely active with the expected account type: "+head);
  return head;
}
function cashHead(ledger,head) {
  if(!ledger.fundingAccounts.includes(head)) fail("Select an approved actual payment account");
  return chartHead(ledger,head,["asset"]);
}
function dueHead(ledger,other,kind) {
  const head=ledger.counterparties?.[other]?.[kind];
  return chartHead(ledger,exact(head,"mapped "+kind),[kind==="dueFrom"?"asset":"liability"]);
}
function leg(company,id,role,dr,cr,amount,actualAccount,direction) {
  if(dr===cr) fail("Debit and credit must be different heads");
  return Object.freeze({company,id:id+":"+company,role,actualAccount:actualAccount||null,direction:direction||null,amountPaise:amount,
    postings:Object.freeze([{head:dr,debitPaise:amount,creditPaise:0},{head:cr,debitPaise:0,creditPaise:amount}].map(Object.freeze))});
}
/**
 * input.kind: behalf | fundingTransfer | settlement.
 * ledger snapshots: {chart:[head,type,subhead][],fundingAccounts:string[],
 * counterparties:{[other]:{dueFrom:string,dueTo:string}}}. Server-built only.
 * For settlement, authority must additionally validate the outstanding balance.
 */
export function buildIntercompanyPlan(input,ledgers) {
  const payer=exact(input.payer,"payer"), recipient=exact(input.recipient,"recipient");
  if(!companies.has(payer)||!companies.has(recipient)||payer===recipient) fail("Choose two different companies");
  const p=ledgers[payer],r=ledgers[recipient];
  if(!p||!r) fail("Both ledger connections are required");
  const operationId=exact(input.operationId,"operation ID",80);
  if(!/^[A-Za-z0-9_-]{16,80}$/.test(operationId)) fail("Use a durable operation ID");
  const kind=exact(input.kind,"kind"),day=date(input.date),n=amountPaise(input.amount), narration=exact(input.narration,"narration",400);
  const reference=input.reference?exact(input.reference,"reference",160):"";
  const party=input.party?exact(input.party,"party",160):"";
  const from=cashHead(p,exact(input.paidFrom,"paid from"));
  const pFrom=dueHead(p,recipient,"dueFrom"),pTo=dueHead(p,recipient,"dueTo");
  const rFrom=dueHead(r,payer,"dueFrom"),rTo=dueHead(r,payer,"dueTo");
  let legs, category=null, into=null, settlementOf=null;
  if(kind==="behalf") {
    if(input.receivedInto) fail("A payment on behalf must not increase the recipient cash balance");
    category=chartHead(r,exact(input.recipientHead,"recipient head"),["expense","direct expense","liability","asset"]);
    if(r.fundingAccounts.includes(category)||[rFrom,rTo].includes(category)) fail("Choose the expense, asset or accrued payable, not cash or intercompany balance");
    legs=[leg(payer,operationId,"actual-payment",pFrom,from,n,from,"Outflow"),leg(recipient,operationId,"noncash-expense-or-payable",category,rTo,n,null,null)];
  } else if(kind==="fundingTransfer") {
    into=cashHead(r,exact(input.receivedInto,"received into"));
    legs=[leg(payer,operationId,"actual-funding-out",pFrom,from,n,from,"Outflow"),leg(recipient,operationId,"actual-funding-in",into,rTo,n,into,"Inflow")];
  } else if(kind==="settlement") {
    into=cashHead(r,exact(input.receivedInto,"received into"));
    settlementOf=exact(input.settlementOf,"verified outstanding balance link",160);
    legs=[leg(payer,operationId,"settlement-out",pTo,from,n,from,"Outflow"),leg(recipient,operationId,"settlement-in",into,rFrom,n,into,"Inflow")];
  } else fail("Unsupported kind");
  if(input.historicalReview===true&&(kind!=='behalf'||!/^bank_[a-f0-9]{64}$/.test(operationId)))fail("Historical review requires a saved bank withdrawal");
  const envelope={version:1,operationId,kind,payer,recipient,date:day,amountPaise:n,from,into,category,narration,reference,party,settlementOf,...(input.autoNet===true?{autoNet:true}:{}),...(input.historicalReview===true?{historicalReview:true}:{})};
  const fingerprint=createHash("sha256").update(stable({...envelope,legs})).digest("hex");
  return Object.freeze({...envelope,fingerprint,legs:Object.freeze(legs)});
}
const refKey=v=>String(v||"").trim().toUpperCase().replace(/\s+/g,"");
const sameDate=(a,b)=>a.date===b.date;
const realPosted=row=> row&&row.id&&row.posted===true&&!row.intercompanyOperationId&&Number.isSafeInteger(row.amountPaise)&&row.amountPaise>0;
/** Review-only: no mutations, no auto-approval, no candidate created from amount alone. */
export function suggestHistoricalMatches(payerRows,recipientRows) {
  const payers=payerRows.filter(realPosted),receivers=recipientRows.filter(realPosted);
  const pairs=[];
  for(const p of payers) {
    if(!refKey(p.reference)) continue;
    const found=receivers.filter(r=>r.amountPaise===p.amountPaise&&sameDate(r,p)&&refKey(r.reference)===refKey(p.reference));
    for(const r of found) {
      const reverse=payers.filter(x=>x.amountPaise===r.amountPaise&&sameDate(x,r)&&refKey(x.reference)===refKey(r.reference));
      pairs.push({payerId:p.id,recipientId:r.id,status:"review-required",confidence:found.length===1&&reverse.length===1?"unique-exact-reference-date-amount":"ambiguous",amountPaise:p.amountPaise,date:p.date});
    }
  }
  return pairs;
}
export function classifyExistingLegs(plan,snapshots) {
  const state=plan.legs.map(leg=>{
    const rows=(snapshots[leg.company]||[]).filter(row=>row.id===leg.id||row.operationId===plan.operationId);
    if(!rows.length) return "missing";
    if(rows.length!==1||rows[0].id!==leg.id||rows[0].fingerprint!==plan.fingerprint) return "conflict";
    return "posted";
  });
  if(state.includes("conflict")) return "conflict-review-required";
  if(state.every(x=>x==="posted")) return "complete";
  if(state.every(x=>x==="missing")) return "new";
  return "partial-retry-missing-only";
}
