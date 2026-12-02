import {isCustomizationHeader} from './technical-editing.mjs';
const norm=v=>{const n=String(v??'').trim().toUpperCase().replace(/\s/g,'');return /^(STRONG_?RECOMMENDATION|RECOMMENDEDPRODUCT(?:CODE)?)$/.test(n)?'STRONG_RECOMMENDATION':n;};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function sameRowOrder(before,after){
 if(before.length!==after.length)return false;
 const positions=rows=>{
  const found=new Map();
  rows.forEach((row,index)=>{
   const signature=JSON.stringify(row.values);
   found.set(signature,found.has(signature)?-1:index);
  });
  return found;
 };
 const afterPositions=positions(after);
 return [...positions(before)].every(([signature,index])=>{
  const nextIndex=afterPositions.get(signature);
  return index===-1||nextIndex===undefined||nextIndex===-1||nextIndex===index;
 });
}
export function mergeConcurrentOutput(base,local,latest,choices={}){
 const headers=[...latest.headers];
 for(const h of local.headers)if(!headers.some(x=>norm(x)===norm(h)))headers.push(h);
 if(headers.length>80)throw Error('The merged Output exceeds 80 columns. Download your edits before resolving the schema.');
 const keys=headers.map(norm),conflicts=[],rows=[],manualRows=[];
 const hiddenColumns=headers.map(isCustomizationHeader);
 const visibleFixtures=fixtures=>fixtures.map(row=>Object.fromEntries(headers.flatMap((header,index)=>hiddenColumns[index]?[]:[[header,row.values[index]]])));
 const groups=data=>{
  const cols=new Map(data.headers.map((h,i)=>[norm(h),i])),manual=new Map((data.manualRows||[]).map(r=>[r.rowIndex,r.id])),map=new Map();
  const read=(row,k)=>String(row[cols.get(k)]??'');
  data.rows.forEach((row,i)=>{
   const id=manual.get(i),handle=read(row,'HANDLE').trim();
   const key=id?'manual:'+id:handle?'handle:'+handle.toUpperCase():'circuit:'+norm(read(row,'FLOOR'))+'|'+norm(read(row,'CN'));
   if(!map.has(key))map.set(key,[]);
   map.get(key).push({values:keys.map(k=>read(row,k)),manualId:id||''});
  });
  return map;
 };
 const b=groups(base),l=groups(local),r=groups(latest);
 const resolve=(id,label,field,before,mine,theirs,display=value=>value)=>{
  if(same(mine,before))return theirs;
  if(same(theirs,before)||same(mine,theirs))return mine;
  conflicts.push({id,label,field,mine:display(mine),theirs:display(theirs)});
  return choices[id]==='mine'?mine:theirs;
 };
 for(const key of new Set([...r.keys(),...l.keys(),...b.keys()])){
  const before=b.get(key)||[],mine=l.get(key)||[],theirs=r.get(key)||[];
  let merged;
  if(before.length>0&&sameRowOrder(before,mine)&&sameRowOrder(before,theirs)){
   merged=theirs.map((row,index)=>{
    const label=before.length===1?key:key+' · Fixture '+(index+1);
    return {...row,values:keys.map((field,i)=>hiddenColumns[i]?row.values[i]:resolve(key+'|'+index+'|'+field,label,headers[i],before[index].values[i],mine[index].values[i],row.values[i]))};
   });
  }else{
   merged=resolve(key+'|rows',key,'Fixture rows',before,mine,theirs,visibleFixtures);
  }
  for(const row of merged){if(row.manualId)manualRows.push({id:row.manualId,rowIndex:rows.length});rows.push(row.values);}
 }
 if(rows.length>2000)throw Error('The merged Output exceeds 2,000 rows.');
 // Preserve the latest drawing baseline and unrelated circuit/media overrides.
 return {data:{...latest,headers,rows,manualRows},conflicts};
}
