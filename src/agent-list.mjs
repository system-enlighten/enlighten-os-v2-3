export const catalogue=[
 ['directory','Database','Marketing','Check contact coverage and incomplete profiles'],
 ['research','Marketing Research','Marketing','Find architectural practices, prospects and competitors'],
 ['relationships','Relationship','Marketing','Track contact dates, dormant relationships and draft follow-ups'],
 ['content','Content','Marketing','Create internal case studies and post drafts'],
 ['coordinator','Project Coordinator','Studio','Track drawings, approvals, meeting actions and execution dates'],
 ['archive','Concept Archive','Studio','Match concept files to projects for review'],
 ['sales','Sales','Sales','Review active enquiries, visits and proposal follow-ups'],
 ['accounts','Accounts','Accounts','Review outstanding invoices and draft payment reminders'],
 ['management','Management','Management','Review business priorities and decisions before payroll']
].map(([id,name,department,role])=>({id,name:name+' Agent',department,role,page:id==='directory'?'Directory':'Agents'}));

const words=s=>String(s||'').toLowerCase().replace(/\.key$|\.pdf$|\.pptx?$/,'').match(/[a-z0-9]+/g)?.filter(w=>!['the','and','floor','new','delhi','india','residence','house','farm','project','villa','design','lighting','concept','presentation','road','nagar','vihar','mr','mrs','phase','light','ground','first','second','for','pvt','architects','office','home','plot','layout','designs','interiors','apartment','block','enlighten'].includes(w)&&w.length>1)||[];
export function candidates(project,files){
 const names=new Set(words(project.name)),codes=words(project.num);
 return files.map(file=>{
 const tokens=new Set(words(file)),common=[...names].filter(x=>tokens.has(x)),code=codes.filter(x=>tokens.has(x));
 const score=common.reduce((n,x)=>n+(x.length>=5?3:1),0)+code.filter(x=>!names.has(x)&&x.length>=3).length*2;
 return {file,score,terms:[...new Set([...common,...code])].join(', ')};
 }).filter(x=>x.score>=3).sort((a,b)=>b.score-a.score).slice(0,6)
}
