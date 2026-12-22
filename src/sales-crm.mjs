import {isClientRole} from './client-contacts.mjs';

export const REFERENCE_ROLES=['Client','Architect','Interior designer','Builder','Contractor','Consultant','Other'];

export const CONTACT_TYPE_OPTIONS=[
 ['Architect','Architect / Practice'],
 ['Interior designer','Interior designer'],
 ['Builder / Developer','Builder / Developer'],
 ['Real estate dealer','Real estate dealer'],
 ['Private homeowner','Private homeowner'],
 ['Direct client','Direct client'],
 ['Other','Other']
];

export function departmentForContact(type){
 return ['Architect','Architect / Practice','Interior designer'].includes(type)?'marketing':'sales';
}

export function inferReferenceRole(raw){
 const text=String(raw||'').trim().toLowerCase();
 if(!text)return '';
 if(text.includes('architect'))return 'Architect';
 if(text.includes('interior'))return 'Interior designer';
 if(text.includes('builder')||text.includes('developer'))return 'Builder';
 if(text.includes('contractor'))return 'Contractor';
 if(text.includes('consultant'))return 'Consultant';
 if(text.includes('client')||text.includes('owner'))return 'Client';
 return REFERENCE_ROLES.find(r=>r.toLowerCase()===text)||'Other';
}

export function inferContactTypeFromRole(raw){
 const text=String(raw||'').trim().toLowerCase();
 if(!text)return '';
 if(text.includes('architect'))return 'Architect';
 if(text.includes('interior'))return 'Interior designer';
 if(text.includes('builder')||text.includes('developer'))return 'Builder / Developer';
 if(text.includes('dealer')||text.includes('broker'))return 'Real estate dealer';
 if(text.includes('client')||text.includes('owner'))return 'Direct client';
 return '';
}

export function findDatabaseReferences(query,{contacts=[],projects=[],relationships=[]}={}){
 const q=String(query||'').trim().toLowerCase();
 if(q.length<2)return [];
 const projectMap=new Map((projects||[]).map(p=>[String(p.id),p]));
 const scoreText=text=>{
  const value=String(text||'').trim().toLowerCase();
  if(!value)return 0;
  if(value===q)return 3;
  if(value.startsWith(q))return 2;
  if(value.includes(q))return 1;
  return 0;
 };
 const results=[];
 const seen=new Set();
 for(const c of contacts){
  const name=String(c.name||'').trim();
  const nameScore=scoreText(name);
  const s=Math.max(nameScore,scoreText(c.company),scoreText(c.projectName));
  if(!s||!name)continue;
  const project=projectMap.get(String(c.projectId||''));
  const projectName=c.projectName||project?.name||'';
  const projectNo=c.projectNo||project?.number||'';
  const key=['contact',c.id,c.projectId||'',name.toLowerCase()].join(':');
  if(seen.has(key))continue;
  seen.add(key);
  results.push({
   key,
   kind:'contact',
   score:nameScore*100+s*10+(projectName?2:0),
   contactId:String(c.id),
   relationshipId:'',
   projectId:String(c.projectId||''),
   projectNo,
   projectName,
   name,
   role:inferReferenceRole(c.role)||'Client',
   rawRole:isClientRole(c.role)?'Client':c.role||'',
   company:c.company||''
  });
 }
 for(const r of relationships){
  const name=String(r.title||'').trim();
  const s=Math.max(scoreText(name),scoreText(r.organisation));
  if(!s||!name)continue;
  const project=projectMap.get(String(r.projectId||''));
  const key=['rel',r.id].join(':');
  if(seen.has(key))continue;
  seen.add(key);
  results.push({
   key,
   kind:'relationship',
   score:scoreText(name)*100+s*9,
   contactId:String(r.contactId||''),
   relationshipId:String(r.id),
   projectId:String(r.projectId||''),
   projectNo:project?.number||'',
   projectName:project?.name||'',
   name,
   role:inferReferenceRole(r.role)||'Client',
   rawRole:r.role||'Relationship',
   company:r.organisation||''
  });
 }
 for(const p of projects){
  const candidates=[[p.client,'Client'],[p.architect,'Architect']].filter(([v])=>String(v||'').trim());
  for(const [person,role] of candidates){
   const s=scoreText(person);
   if(!s)continue;
   const key=['project',p.id,role,String(person).trim().toLowerCase()].join(':');
   if(seen.has(key))continue;
   seen.add(key);
   results.push({
    key,
    kind:'project',
    score:s*108,
    contactId:'',
    relationshipId:'',
    projectId:String(p.id),
    projectNo:p.number||'',
    projectName:p.name||'',
    name:String(person).trim(),
    role,
    rawRole:role,
    company:''
   });
  }
 }
 return results.sort((a,b)=>b.score-a.score||a.name.localeCompare(b.name)).slice(0,6);
}

export function salesEnquiryTitle(draft) {
 const title = String(draft.title || '').trim();
 if (title) return title;
 const contact = String(draft.contact || '').trim();
 const location = String(draft.city || '').trim() || String(draft.area || '').trim();
 return [contact || 'Enquiry', location].filter(Boolean).join(' · ');
}

export function salesEnquiryLocation(enquiry) {
 return [...new Set([enquiry.houseNumber, enquiry.area, enquiry.city].map(value => String(value || '').trim()).filter(Boolean))].join(', ');
}

export function isPrivateHomeEnquiry(enquiry) {
 return enquiry?.developmentType === 'Private house' || enquiry?.contactType === 'Private homeowner';
}

function salesPhone(value) {
 const digits=String(value||'').replace(/\D/g,'');
 return digits.replace(/^(?:0091|91|0)(?=\d{10}$)/,'');
}

function contactNameWords(value) {
 return String(value||'').normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'').match(/[\p{L}\p{N}]+/gu)||[];
}

export function salesDirectoryMatches(contacts,{contact,phone,id}={}) {
 const names=contactNameWords(contact),number=salesPhone(phone);
 if(names.join('').length<2&&number.length<4)return [];
 return contacts.flatMap(candidate=>{
  if(candidate.id===`enquiry:${id}`)return [];
  const words=contactNameWords(candidate.name),mobile=salesPhone(candidate.mobile);
  const nameScore=names.join('').length>=2&&names.every(term=>words.some(word=>word.startsWith(term)))?
   (names.join(' ')===words.join(' ')?3:1):0;
  const phoneScore=number.length>=4&&mobile.includes(number)?(mobile===number?5:2):0;
  return nameScore||phoneScore?[{candidate,score:nameScore+phoneScore}]:[];
 }).sort((a,b)=>b.score-a.score||String(a.candidate.name||'').localeCompare(b.candidate.name||''))
  .slice(0,6).map(({candidate})=>candidate);
}

export function salesDirectory(contacts, enquiries) {
 const directory = new Map(contacts.map(contact => [contact.id, contact]));
 const normal = value => String(value || '').trim().toLowerCase();
 const enquiriesById = new Map();
 const captured = new Map(enquiries.filter(enquiry => enquiry.contact?.trim()).map(enquiry => {
  const id = `enquiry:${enquiry.id}`;
  return [id, {id, name:enquiry.contact.trim(), email:enquiry.email || '',
   mobile:enquiry.phone || '', role:isPrivateHomeEnquiry(enquiry) ? 'Property owner' : enquiry.contactType || ''}];
 }));
 for (const enquiry of enquiries) {
  const matchingContact = contacts.find(contact =>
   normal(contact.name) === normal(enquiry.contact) &&
   ((normal(enquiry.email) && normal(enquiry.email) === normal(contact.email)) ||
    (salesPhone(enquiry.phone) && salesPhone(enquiry.phone) === salesPhone(contact.mobile)))
  );
  const contact = directory.get(enquiry.architectContactId) || matchingContact ||
   captured.get(enquiry.architectContactId) || captured.get(`enquiry:${enquiry.id}`);
  if (contact) {
   directory.set(contact.id, contact);
   enquiriesById.set(enquiry.id, contact);
  }
 }
 return {contacts:[...directory.values()], byEnquiry:enquiriesById};
}
