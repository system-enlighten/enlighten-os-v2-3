import {finishVariantDescription} from './finish-variants.mjs';
import {orderScheduleFinishRows,requirementDescription} from './vendor-schedule-requirements.mjs';

export function vendorScheduleExcelRows(schedule){
 const offers=new Map();
 for(const offer of schedule.products||[]){
  const product=offer.product;
  const name=[product.brand,product.specs?.article||product.model].filter(Boolean).join(' · ');
  if(!name)continue;
  if(!offers.has(offer.itemId))offers.set(offer.itemId,[]);
  offers.get(offer.itemId).push(name);
 }
 const hasFinishes=schedule.items.some(item=>finishVariantDescription(item.finishes));
 const unavailable=new Set(schedule.unavailable||[]);
 return [
  ['Luminaire Schedule'],
  ['Project',schedule.project?.name||''],
  ['Vendor',schedule.vendor||''],
  [],
  ['Application','Fitting code','Fitting type','Design requirements','Quantity','Unit','Manufacturer products','Spl. Considerations / Customization',...(hasFinishes?['Finish colors']:[])],
  ...orderScheduleFinishRows(schedule.items).map(item=>[
   item.category||'',item.code||'',item.type||'',requirementDescription(item.requirements).join(' '),
   item.quantity,item.unit||'',unavailable.has(item.id)?'Not available':(offers.get(item.id)||[]).join('; '),
   item.customization||'',...(hasFinishes?[finishVariantDescription(item.finishes)]:[]),
  ]),
 ];
}

export async function downloadVendorScheduleExcel(schedule){
 const {utils,writeFile}=await import('xlsx');
 const rows=vendorScheduleExcelRows(schedule);
 const sheet=utils.aoa_to_sheet(rows);
 sheet['!cols']=[20,20,34,74,12,10,38,60].map(wch=>({wch}));
 sheet['!autofilter']={ref:'A5:H'+(5+schedule.items.length)};
 if(rows[4].length===9){sheet['!cols'].push({wch:50});sheet['!autofilter']={ref:'A5:I'+(5+schedule.items.length)};}
 const workbook=utils.book_new();
 utils.book_append_sheet(workbook,sheet,'Luminaire Schedule');
 const project=(schedule.project?.name||'Vendor').replace(/[<>:"/\\|?*\x00-\x1f]/g,'-').trim();
 writeFile(workbook,`${project||'Vendor'} - Luminaire Schedule.xlsx`);
}
