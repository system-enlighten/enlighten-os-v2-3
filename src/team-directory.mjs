export const tabs=['Existing Client List','HNIs','Architectural','Interior Designers','Lighting Consultants','Electric Consultants','MEP Consultants','Competitors'];
export const fields={title:'Name',organisation:'Organisation name',principal:'Owner name(s)',email:'Email ID',phone:'Phone no.',mobile:'Mobile no.',office:'Office address',role:'Profession',website:'Website',interests:'Interests',reference:'Reference from',linkedin:'LinkedIn',instagram:'Instagram',budget:'Project budget • proposed / final',photos:'Approved image links',pain:'Pain areas',requirements:'Mandatory requirements',extras:'Expectations and add-ons',study:'Case study link',projects:'Project details',size:'Organisation size',approach:'Business development approach'};
export const columns=tab=>Object.keys(fields).filter(k=>tab==='Competitors'?!['interests','reference','photos','pain','requirements','extras','study'].includes(k):!['size','approach'].includes(k));
const roles={'owner':0,'architect':2,'architect / practice':2,'interior designer':3,'lighting consultant':4,'electrical consultant':5,'electric consultant':5,'mep consultant':6};
export function category(role){return tabs[roles[String(role||'').trim().toLowerCase()]]}
export function compile({contacts=[],projects=[],records=[]}){
 const groups=new Map(),profiles=records.filter(r=>r.kind==='Directory');
 const byId=new Map(projects.map(p=>[String(p.id),p]));
 for(const c of contacts){
  const tab=category(c.role),p=byId.get(String(c.projectId));
  if(!tab||!p||!c.id||!(c.name||c.company))continue;
  const key=JSON.stringify([tab,c.name,c.company,c.mobile,c.email,c.mobile||c.email?'':c.id]).toLowerCase();
  if(!groups.has(key))groups.set(key,{tab,title:c.name||c.company,organisation:c.company,role:c.role,email:c.email,mobile:c.mobile,links:[],sources:[]});
  const g=groups.get(key);g.links.push(c);
  g.sources.push([p.number,p.name].filter(Boolean).join(' · '));
 }
 const result=[];
 for(const g of groups.values()){
  const notes=profiles.filter(p=>g.links.some(c=>c.id===p.contactId&&String(c.projectId)===p.projectId));
  for(const note of notes.length?notes:[{}]){
   const first=g.links[0];
   result.push({...note,...g,contactId:note.contactId||first.id,projectId:note.projectId||String(first.projectId),sources:[...new Set(g.sources)].join(', ')});
  }
 }
 return result.concat(profiles.filter(p=>!p.contactId&&tabs.includes(p.tab)));
}
export const agents=[{id:'directory',name:'Database Agent',role:'Organise project contacts and identify repeat relationships',department:'Marketing',page:'Directory',run:compile}];
export function roster(people){return [...people.map(p=>({...p,type:'Human',role:p.speciality||p.role||p.designation||'Speciality not set'})),...agents.map(a=>({...a,type:'AI'}))]}
