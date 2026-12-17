import {finishColourFields} from './spec-sheet.mjs';

export const outputFinishFields=Object.fromEntries(finishColourFields.map(([key,label])=>[
 key,{label,headers:[label.replace(' ','_').toUpperCase()]}
]));
const headerKey=value=>String(value??'').replace(/[^a-z]/gi,'').toLowerCase().replace('colour','color');
const keys=new Set(Object.values(outputFinishFields).map(({label})=>headerKey(label)));
export const isOutputFinishHeader=header=>keys.has(headerKey(header));
export const outputFinishColumn=(headers,field)=>headers.findIndex(header=>
 headerKey(header)===headerKey(outputFinishFields[field]?.label));

export function outputFinishReader(headers){
 const columns=finishColourFields.map(([key])=>[key,outputFinishColumn(headers,key)]);
 return row=>Object.fromEntries(columns.flatMap(([key,column])=>{
  const value=String(row[column]??'').trim().replace(/\s+/g,' ');
  return value&&!/^(?:<>|[—–-])$/.test(value)?[[key,value]]:[];
 }));
}

function stableKey(value){
 let hash=14695981039346656037n;
 for(const character of value)hash=BigInt.asUintN(64,(hash^BigInt(character.codePointAt(0)))*1099511628211n);
 return hash.toString(36);
}

export function finishVariantSuffix(finishes){
 if(!Object.keys(finishes).length)return '';
 const key=JSON.stringify(finishColourFields.map(([field])=>finishes[field]?.toLowerCase()||''));
 return '|FINISH:'+stableKey(key);
}

export const scheduleFinishImageKey=id=>'schedule-image:'+stableKey(id);

export function finishVariantDescription(finishes={}){
 return finishColourFields.flatMap(([key,label])=>finishes[key]?[label+': '+finishes[key]]:[]).join(' · ');
}
