export const accessoryUnits={pcs:'Pieces',sets:'Sets',m:'Metres'};
export const maxAccessories=20;

export function normalizeVendorAccessories(value){
 if(!Array.isArray(value)||value.length>maxAccessories)throw Error('Add up to 20 accessories per product.');
 return value.map(row=>{
  const {name,article='',quantity,unit}=row||{};
  if(typeof name!=='string'||!name.trim()||name.trim().length>150)throw Error('Enter an accessory name of up to 150 characters.');
  if(typeof article!=='string'||article.trim().length>150)throw Error('Use up to 150 characters for the accessory catalogue number.');
  if(typeof quantity!=='number'||!Number.isFinite(quantity)||quantity<=0||quantity>1e6||!Object.hasOwn(accessoryUnits,unit)){
   throw Error('Enter a positive quantity and unit for each accessory.');
  }
  return {name:name.trim(),article:article.trim(),quantity,unit};
 });
}
