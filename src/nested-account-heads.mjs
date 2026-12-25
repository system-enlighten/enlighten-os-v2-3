// Presentation only: canonical stored head names and types remain unchanged.
export const LEGACY_INTERCOMPANY_HEAD = 'Payment behalf of Retina';
export const isLegacyIntercompanyHead = name => String(name||'').trim().toLowerCase()===LEGACY_INTERCOMPANY_HEAD.toLowerCase();
const split = name => String(name||'').split('|').map(x=>x.trim()).filter(Boolean);
export const accountPath = name => split(name).join(' › ');
export function accountHeadTree(rows=[],query='') {
 const q=String(query||'').trim().toLowerCase(), roots=[];
 for(const row of rows) {
  const [name,type,subhead]=row, path=split(name);
  if(!path.length||q&&![name,type,subhead].join(' ').toLowerCase().includes(q))continue;
  let siblings=roots;
  for(let i=0;i<path.length;i++){
   const key=JSON.stringify([type,...path.slice(0,i+1)]);
   let node=siblings.find(n=>n.key===key);
   if(!node){node={key,label:path[i],children:[],row:null};siblings.push(node);}
   if(i===path.length-1)node.row=row;
   siblings=node.children;
  }
 }
 return roots;
}
export function groupedAccountHeadTree(rows=[],query=''){
 const groups=new Map();
 for(const row of rows){let type=row[1]||'Other';if(!groups.has(type))groups.set(type,[]);groups.get(type).push(row);}
 return [...groups].map(([type,items])=>({key:JSON.stringify([type]),label:type,children:accountHeadTree(items,query),row:null})).filter(x=>x.children.length);
}
export function selectedAccountPath(nodes,name){
 for(const node of nodes){if(node.row?.[0]===name)return [node.key];const child=selectedAccountPath(node.children,name);if(child.length)return [node.key,...child];}
 return [];
}
export function addChildHead(parent,child){
 const p=split(parent),c=String(child||'').trim();
 if(!p.length||!c||c.includes('|'))throw Error('Enter a single sub-head name.');
 const name=[...p,c].join(' | ');if(name.length>120)throw Error('Full account head exceeds 120 characters.');
 return name;
}
export function legacyIntercompanyRecord(row){
 return isLegacyIntercompanyHead(row?.head)||Boolean(row?.postings?.some(p=>isLegacyIntercompanyHead(p.head)));
}
