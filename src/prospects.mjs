export const stages=['To verify','Contacted','Follow-up','Meeting booked','Handed over','Archived'];
export const firmKey=s=>String(s||'').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
export function findings(text){
 const parts=text.split(/^\s*(?:#{1,4}\s*)?\d+[.)]\s+/m);
 return parts.slice(1).map(part=>{
 const [name,...rest]=part.trim().split('\n');
 return {name:name.replaceAll('**','').trim(),notes:rest.join('\n').split(/\n\s*If you want/i)[0].trim()}
 }).filter(r=>r.name&&r.name.length<150)
}
