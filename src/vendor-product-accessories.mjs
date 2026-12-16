export const accessoryUnits={pcs:'Pieces',sets:'Sets',m:'Metres'};
export const maxAccessories=20;
export const accessoryDrawingId=url=>/^https:\/\/drive\.google\.com\/file\/d\/([\w-]{5,200})\/view$/.exec(url||'')?.[1]||'';
export const accessoryImageId=url=>/^https:\/\/drive\.google\.com\/thumbnail\?id=([\w-]{5,200})(?:&sz=w\d{1,4})?$/.exec(url||'')?.[1]||'';

const validAccessoryId=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(id);

export function normalizeSelectedAccessoryIds(ids){
 if(!Array.isArray(ids)||ids.length>maxAccessories||ids.some(id=>!validAccessoryId(id)))throw Error('Invalid accessory selections.');
 return [...new Set(ids)];
}

// Older offers have no IDs. Assign the same IDs for display and the first vendor edit.
export function identifyVendorAccessories(items=[]){
 const used=new Set(items.map(item=>item.id).filter(Boolean));
 return items.map(item=>{
  if(item.id)return item;
  let hash=2166136261;
  for(const char of JSON.stringify([item.name,item.article||'']))hash=Math.imul(hash^char.charCodeAt(0),16777619);
  const prefix='legacy-'+(hash>>>0).toString(36);
  let number=1;
  while(used.has(prefix+'-'+number))number++;
  const id=prefix+'-'+number;
  used.add(id);
  return {...item,id};
 });
}

export function normalizeVendorAccessories(value){
 if(!Array.isArray(value)||value.length>maxAccessories)throw Error('Add up to 20 accessories per product.');
 const ids=new Set();
 return value.map(row=>{
  const {id,name,article='',quantity,unit,imageUrl='',drawingUrl=''}=row||{};
  if(id!==undefined){
   if(!validAccessoryId(id)||ids.has(id))throw Error('Invalid or duplicate accessory ID.');
   ids.add(id);
  }
  if(typeof name!=='string'||!name.trim()||name.trim().length>150)throw Error('Enter an accessory name of up to 150 characters.');
  if(typeof article!=='string'||article.trim().length>150)throw Error('Use up to 150 characters for the accessory catalogue number.');
  if(typeof quantity!=='number'||!Number.isFinite(quantity)||quantity<=0||quantity>1e6||!Object.hasOwn(accessoryUnits,unit)){
   throw Error('Enter a positive quantity and unit for each accessory.');
  }
  if(typeof imageUrl!=='string'||imageUrl&&!accessoryImageId(imageUrl)){
   throw Error('Upload a PNG, JPEG or WebP accessory image.');
  }
  if(typeof drawingUrl!=='string'||drawingUrl&&!accessoryDrawingId(drawingUrl)){
   throw Error('Upload a PDF or image for the dimensions / cut-out drawing.');
  }
  return {name:name.trim(),article:article.trim(),quantity,unit,...(id?{id}:{}),...(imageUrl?{imageUrl}:{}),...(drawingUrl?{drawingUrl}:{})};
 });
}
