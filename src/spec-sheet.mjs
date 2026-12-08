export const specSheetFields=[
 ['designIntent','Design intent'],['trimColor','Trim colour'],['reflectorColor','Reflector / body colour'],['dimensions','Dimensions / opening / recessing depth'],['mounting','Mounting'],['aiming','Aiming / adjustment range'],['weight','Weight (with unit)'],['ik','IK rating'],['r9','R9'],['optics','Optics / beam angle'],['ugr','UGR'],['sdcm','MacAdam ellipse / SDCM'],['brightness','Brightness / luminaire output (lm) or illuminance (lx)'],['driverType','Driver type'],['driverWattage','Driver wattage (W)'],['voltage','Input / output voltage and surge protection'],['electricalClass','Electrical class'],['ambient','Ambient temperature'],['maximum','Maximum temperature'],['thd','Maximum THD'],['powerFactor','System power factor'],['energy','Energy used (W or W/m)'],['lifeRating','Life rating (e.g. L90/B10)'],['lifeYears','Life based on 6 hours/day'],['customization','Special considerations / customization'],['accessories','Accessories'],['equivalents','Equivalent makes'],['notes','Installation notes'],['sampleApproval','Sample approval requirement']
];
export function specificationNotes(details={}){
 return [details.notes,details.sampleApproval].filter(value=>String(value??'').trim()).join('\n\n');
}
export const specSheetAssets=[['photometricUrl','Photometric distribution diagram'],['symbolsUrl','Compliance / protection symbols'],['controlDiagramUrl','Control / compatibility diagram']];
export const defaultHighlights=['shape','trim','dimensions','mounting','ip','cct','optics','driver','dimming'];
export const requiredSpecLegend='Yellow fields are mandatory when quoting equivalents.';
const join=(...v)=>v.filter(x=>x!==''&&x!=null).join(' | ');
export function specificationUnit(value,label){
 const text=String(value??'').trim();
 if(!text)return '';
 const units={W:/(?:^|[^A-Za-z])(?:W\/m|W|watts?)\b/i,lm:/(?:^|[^A-Za-z])(?:lm|lumens?)\b/i,mm:/(?:^|[^A-Za-z])(?:mm|cm|m)\b/i,h:/(?:^|[^A-Za-z])(?:h|hrs?|hours?)\b/i};
 const base=label.split(' ')[0];
 return units[base]?.test(text)?text+(label.includes(' recess')?' recess':''):`${text} ${label}`;
}
const unit=specificationUnit;
export function productDimensions(spec){
 return spec.specSheet?.dimensions||join(unit(spec.size,'mm'),unit(spec.recess,'mm recess'));
}
export function productPower(spec){
 return spec.specSheet?.energy||unit(spec.power,'W');
}
export function productMinimumCri(spec){
 return spec.specSheet?.minimumCri||(spec.cri??'');
}
export function productBrightness(spec){
 const brightness=String(spec.specSheet?.brightness||'').trim();
 if(/^\d+(?:[.,]\d+)?\s*(?:cd|candela)\b/i.test(brightness))return unit(spec.flux,'lm');
 return brightness||unit(spec.flux,'lm');
}
export function productOptics(spec){
 const distribution=spec.distribution;
 return spec.specSheet?.optics||(Array.isArray(distribution)?distribution.join(', '):distribution)||'';
}
export function productRatedLife(spec){
 const text=String(spec.life??'').trim();
 return /^\d+(?:\.\d+)?$/.test(text)?unit(text,'h'):text;
}
export function missingVendorSpecField(product){
 const s=product.specs||{},d=s.specSheet||{};
 const values=[
  ['Shape',s.shape],['Trim color',d.trimColor],['Reflector color',d.reflectorColor],
  ['Dimensions and recessing depth',productDimensions(s)],['Mounting',d.mounting],['Aiming',d.aiming],
  ['IP rating',s.ip],['CCT',s.colour],['R9',d.r9],['Optics',productOptics(s)],['UGR',d.ugr],
  ['Driver type',d.driverType],['Dimming type',s.control],
 ];
 return values.find(([,value])=>!String(value??'').trim())?.[0];
}
export function productLifeYears(spec){
 const hours=Number(spec.life);
 return spec.specSheet?.lifeYears||(hours>0?`${Number((hours/(365*6)).toFixed(1))} years`:'');
}
export function specSheetRows(product){const s=product.specs||{},d=s.specSheet||{};return [
 {section:'Mechanical'},
 {key:'shape',label:'Shape',value:s.shape||''},
 {key:'trim',label:'Trim Color | Reflector Color',value:join(d.trimColor,d.reflectorColor)},
 {key:'dimensions',label:'Dimensions | Recessing Depth',value:productDimensions(s)},
 {key:'mounting',label:'Mounting | Aiming',value:join(d.mounting,d.aiming)},
 {key:'weight',label:'Weight',value:d.weight||''},
 {key:'ip',label:'IP Rating',value:s.ip||''},
 {key:'ik',label:'IK Rating',value:d.ik||''},
 {section:'Optical'},
 {key:'cct',label:'CCT | R9',value:join(Array.isArray(s.colour)?s.colour.join(', '):s.colour,d.r9)},
 {key:'optics',label:'Optics | UGR',value:join(productOptics(s),d.ugr)},
 {key:'cri',label:'min CRI',value:productMinimumCri(s)},
 {key:'sdcm',label:'MacAdam Ellipse',value:d.sdcm||''},
 {section:'Electrical'},
 {key:'brightness',label:'Brightness',value:productBrightness(s)},
 {key:'driver',label:'Driver Type',value:d.driverType||''},
 {key:'dimming',label:'Dimming Type',value:Array.isArray(s.control)?s.control.join(' | '):s.control||''},
 {key:'voltage',label:'I/O Voltage Range',value:d.voltage||''},
 {key:'electricalClass',label:'Electrical Class',value:d.electricalClass||''},
 {key:'temperature',label:'T ambient | T maximum',value:join(d.ambient,d.maximum)},
 {key:'thd',label:'max THD | System Power Factor',value:join(d.thd,d.powerFactor)},
 {key:'energy',label:'Energy Used',value:productPower(s)},
 {key:'life',label:'Life Expectancy',value:join(d.lifeRating,productRatedLife(s))},
 {key:'lifeYears',label:'Life [ Based on 6hrs/day ]',value:productLifeYears(s)},
 {section:'Spl. Considerations / Customization'}
 ];}
export function escapeSpecHtml(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}

