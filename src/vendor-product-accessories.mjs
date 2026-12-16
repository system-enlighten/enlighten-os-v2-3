export const accessoryUnits={pcs:'Pieces',sets:'Sets',m:'Metres'};
export const maxAccessories=20;
export const accessoryDrawingId=url=>/^https:\/\/drive\.google\.com\/file\/d\/([\w-]{5,200})\/view$/.exec(url||'')?.[1]||'';
export const accessoryImageId=url=>/^https:\/\/drive\.google\.com\/thumbnail\?id=([\w-]{5,200})(?:&sz=w\d{1,4})?$/.exec(url||'')?.[1]||'';

export function normalizeVendorAccessories(value){
 if(!Array.isArray(value)||value.length>maxAccessories)throw Error('Add up to 20 accessories per product.');
 return value.map(row=>{
  const {name,article='',quantity,unit,imageUrl='',drawingUrl=''}=row||{};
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
  return {name:name.trim(),article:article.trim(),quantity,unit,...(imageUrl?{imageUrl}:{}),...(drawingUrl?{drawingUrl}:{})};
 });
}
