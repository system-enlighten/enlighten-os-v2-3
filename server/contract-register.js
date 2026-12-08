import {readAccountsJournal} from './accounts-journal.js';
import {failure} from './project-write-storage.js';

const normalized=value=>String(value||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const code=value=>String(value||'').match(/^\s*([a-z]{2,4})[\s_-]+(\d{2,4})\b/i)?.slice(1).join('-').toUpperCase();
const title=value=>normalized(value).replace(/ pages copy$/,'').replace(/shamilar/g,'shalimar');
const location=value=>title(value)
 .replace(/new friend(?:s| s)? colony/g,'nfc')
 .replace(/royal enfeild/g,'royal enfield')
 .replace(/health club|heath club/g,'healthclub');
const locationWords=value=>location(value).split(' ').filter(word=>word.length>=3&&
 !['residence','project','delhi','gurugram','gurgaon','new','copy','centre','design','school','india','in'].includes(word));
const addressKey=value=>normalized(value).replace(/new delhi in$|new delhi$/,'').trim();
const groupKey=value=>title(value).replace(/^(?:residence|project)\s+/,'');
const genericLocation=/^(?:residence\s+)?(?:gurgaon|gurugram|delhi|new delhi|noida|hyderabad|jaipur)$/;
const nonProceed=/^(cancelled|canceled|not proceed(?:ed)?|did not proceed|declined|lost)$/i;
const versionRef=value=>normalized(value).replace(/^(?:copy of|revised copy)\s+/,'');
const validId=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);

function revision(doc){
 const page=doc.pages?.[0]||'';
 const display=page.slice(0,220).match(/^\s*Revision\s+(\d+)\b/im);
 const reference=doc.reference.match(/(?:[-_ ]|^)R(?:ev\s*)?(\d+)\s*$/i);
 return display?Number(display[1]):reference?Number(reference[1]):null;
}

function projectMatch(doc,projects){
 const name=groupKey(doc.title);
 const address=addressKey(doc.title);
 const direct=projects.filter(p=>name&&(!genericLocation.test(title(doc.title)))&&
   (groupKey(p.name)===name||addressKey(p.name)===address));
 if(direct.length===1)return direct[0];
 const subject=locationWords(doc.title);
 const folders=doc.sources.flatMap(path=>path.split('/').slice(1,-1)).map(code).filter(Boolean);
 const candidates=projects.filter(p=>code(p.code)&&folders.includes(code(p.code)));
 const sameLocation=project=>{
  const region={AGB:'aurangabad',CN:'chennai',JP:'jaipur',RJ:'jaipur',DEL:'delhi'}[code(project.code)?.split('-')[0]]||'';
  const words=new Set(location(project.name+' '+project.code+' '+region).split(' '));
  return subject.length>0&&subject.every(word=>words.has(word));
 };
 if(candidates.length===1&&sameLocation(candidates[0]))return candidates[0];
 if(subject.length<2||/^(?:residence|project)(?: |$)/.test(title(doc.title))||genericLocation.test(title(doc.title)))return null;
 const nearby=projects.filter(sameLocation);
 return nearby.length===1&&!candidates.length?nearby[0]:null;
}

export function contractRegister(documents,projects,reviews,signed,activity){
 const map=new Map(projects.map(p=>[p.id,p]));
 const reviewById=new Map(reviews.map(row=>[row.document_id,row]));
 const signedByProject=new Map(signed.map(item=>[item.projectId,item]));
 const groups=new Map();
 for(const doc of documents){
  const saved=reviewById.get(doc.id);
  const project=(saved?.project_id&&map.get(saved.project_id))||projectMatch(doc,projects);
  const isAgreement=/^non disclosure agreement\b|^nda\b/.test(title(doc.title));
  const name=groupKey(doc.title);
  const ref=versionRef(doc.reference).replace(/\s+r\d+$/,'');
  const key=isAgreement?'agreement:'+doc.id:project?'project:'+project.id:'proposal:'+name+(genericLocation.test(title(doc.title))?':'+ref:'');
  const group=groups.get(key)||{id:key,title:project?.name||doc.title.replace(/\s*· Pages copy$/i,''),projectId:project?.id||'',
   projectCode:project?.code||'',isAgreement,revisions:[]};
  const {pages,...metadata}=doc;
  group.revisions.push({...metadata,revision:revision(doc),review:saved||null});
  groups.set(key,group);
 }
 for(const group of groups.values()){
  const project=map.get(group.projectId);
  const approval=signedByProject.get(group.projectId);
  const exact=approval?.contractNumber?group.revisions.filter(doc=>versionRef(doc.reference)===versionRef(approval.contractNumber)):[];
  const final=group.revisions.find(doc=>doc.review?.outcome==='final')||(exact.length===1?exact[0]:null);
  const evidence=[
   ...(approval?['Signed contract recorded']:[]),
   ...(activity.paid.has(group.projectId)?['Customer payment recorded']:[]),
   ...(project?.completed?['Project completed']:[]),
   ...(activity.worked.has(group.projectId)?['Project delivery work logged']:[]),
  ];
  const declined=group.revisions.some(doc=>doc.review?.outcome==='not-proceeded')||nonProceed.test(project?.status||'');
  group.evidence=evidence;
  group.outcome=final?'final':group.isAgreement?'agreement':declined&&evidence.length?'conflict':declined?'not-proceeded':evidence.length?'proceeded':group.projectId?'proposal':'unmatched';
  group.revisions.sort((a,b)=>(b.revision??-1)-(a.revision??-1)||(b.date||'').localeCompare(a.date||'')||a.title.localeCompare(b.title));
  group.revisions=group.revisions.map(doc=>({...doc,status:doc.id===final?.id?'final':final?'superseded':group.outcome==='not-proceeded'?'not-proceeded':group.isAgreement?'agreement':'proposal'}));
  group.activeId=final?.id||group.revisions[0].id;
  group.date=group.revisions.find(doc=>doc.id===group.activeId)?.date||'';
 }
 return [...groups.values()].sort((a,b)=>b.date.localeCompare(a.date)||a.title.localeCompare(b.title));
}

export async function reviewContractRegister(tx,documents){
 const projects=(await tx.rows("SELECT cells FROM enlighten_operational.projects WHERE coalesce(cells->>'projectId','')<>''")).map(({cells:p})=>({
  id:String(p.projectId),name:String(p.projectName||p.projectNo||p.projectId),code:String(p.projectNo||''),status:String(p.projectStatus||''),
  completed:/^(?:true|yes|1)$/i.test(String(p.completed))||/^completed$/i.test(String(p.projectStatus))
 }));
 const [{table}]=await tx.rows("SELECT to_regclass('enlighten_operational.business_contract_reviews')::text AS table");
 const reviews=table?await tx.rows('SELECT document_id,project_id,outcome,note,updated_at::text AS version FROM enlighten_operational.business_contract_reviews'):[];
 const signed=(await tx.rows("SELECT contract FROM enlighten_operational.project_contracts WHERE contract->>'status'='Signed'")).map(row=>row.contract);
 const {records}=await readAccountsJournal(tx,['receipt']);
 const paid=new Set(records.filter(r=>r.projectId&&!r.isAdvance&&Number(r.amount)>0).map(r=>String(r.projectId)));
 const logged=await tx.rows(`SELECT DISTINCT w.cells->>'projectId' AS id
   FROM enlighten_operational.wih w
   JOIN enlighten_operational.design_tasks t ON t.cells->>'designTaskId'=w.cells->>'designTaskId'
     AND t.cells->>'projectId'=w.cells->>'projectId'
   WHERE coalesce(w.cells->>'totalMinutes','') ~ '^[0-9]+(\\.[0-9]+)?$'
     AND CASE WHEN coalesce(w.cells->>'totalMinutes','') ~ '^[0-9]+(\\.[0-9]+)?$'
       THEN (w.cells->>'totalMinutes')::numeric>0 ELSE false END
     AND coalesce(t.cells->>'taskType','') ~* 'draw|technical table|installation|commission|documentation'
     AND coalesce(t.cells->>'taskType','') !~* 'proposal|estimate|pitch'`);
 return {projects,groups:contractRegister(documents,projects,reviews,signed,{paid,worked:new Set(logged.map(row=>row.id))}),canReview:Boolean(table)};
}

export async function saveContractReview(tx,payload,user){
 const {id,outcome}=payload;
 const project=String(payload.projectId||'');
 const note=String(payload.note||'').trim();
 if(!validId(id)||!['proposal','final','not-proceeded'].includes(outcome)||note.length>1000||
    (outcome==='final'&&(!project||!note))||(outcome==='not-proceeded'&&!note)){
  throw failure('Choose the outcome and record the supporting evidence.');
 }
 if(project){
  const [found]=await tx.rows("SELECT record_id FROM enlighten_operational.projects WHERE cells->>'projectId'=$1 FOR UPDATE",[project]);
  if(!found)throw failure('Choose an existing project.',404);
 }
 const [doc]=await tx.rows("SELECT id FROM enlighten_operational.business_document_archive WHERE kind='contract' AND id=$1 FOR UPDATE",[id]);
 if(!doc)throw failure('Contract revision not found.',404);
 const [existing]=await tx.rows('SELECT updated_at::text AS version FROM enlighten_operational.business_contract_reviews WHERE document_id=$1',[id]);
 if((existing?.version||'')!==String(payload.version||''))throw failure('This review changed. Refresh and try again.',409);
 if(outcome==='final'){
  const [final]=await tx.rows("SELECT document_id FROM enlighten_operational.business_contract_reviews WHERE project_id=$1 AND outcome='final' AND document_id<>$2",[project,id]);
  if(final)throw failure('This project already has a final contract. Reopen that revision before choosing a replacement.',409);
 }
 await tx.query(`INSERT INTO enlighten_operational.business_contract_reviews (document_id,project_id,outcome,note,updated_by)
   VALUES ($1,nullif($2,''),$3,$4,$5)
   ON CONFLICT (document_id) DO UPDATE SET project_id=excluded.project_id,outcome=excluded.outcome,note=excluded.note,
    updated_by=excluded.updated_by,updated_at=clock_timestamp()`,[id,project,outcome,note,user.email]);
 return {saved:true};
}
