// Both layouts are used in ERCO's Quintessence article sheets. Match the
// printed article and the drawing's dimensions before using their page grid.
export function readErcoCatalogueLayout(textItems, viewport) {
 const items = textItems.filter(item => item.str?.trim()).map(item => {
  const [x, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
  return {text:item.str.trim(), x:x/viewport.width*1000, y:y/viewport.height*1000};
 });
 const at = (pattern, x, y, tolerance = 12) => items.some(item =>
  pattern.test(item.text) && Math.abs(item.x-x)<=tolerance && Math.abs(item.y-y)<=tolerance);
 const article = items.find(item => /^\d{5}\.\d{3}(?:\s|$)/.test(item.text) &&
  Math.abs(item.x-90)<=10 && Math.abs(item.y-383)<=10)?.text.split(/\s/)[0];
 if(!article || !at(/^©\s*ERCO GmbH/,90,951) ||
  !at(/^Quintessence Directional luminaire$/i,310,41) ||
  !at(/^104$/,682,97) || !at(/^113$/,684,184) || !at(/^124$/,617,154))return null;
 const region = (left,top,right,bottom) => ({page:1,left,top,right,bottom});
 const result = {
  imageUrl:region(89,81,518,368),
  diagramUrl:region(529,84,958,205),
 };
 if(at(/^\d+\s*cd$/i,610,502,20) && at(/^h\(m\)$/,529,531)){
  result.photometricUrl=region(529,375,738,514);
 }
 if(at(/^IP\s*\d+$/,538,351)){
  result.symbolsUrl=region(529,302,738,368);
 }else if(at(/^IP\s*\d+$/,872,251)){
  result.symbolsUrl=region(749,226,958,294);
 }
 return {article,regions:result};
}

export function matchesErcoArticle(product,article) {
 return product.brand?.trim().toLowerCase()==='erco' &&
  (product.specs?.article||product.model)?.trim()===article;
}

export function ercoCatalogueRegions(textItems,viewport,products) {
 const layout=readErcoCatalogueLayout(textItems,viewport);
 return products.map(product=>layout&&matchesErcoArticle(product,layout.article)?layout.regions:{});
}

export function readErcoArticleSpecifications(textItems,article) {
 if(article!=='48042.000')return null;
 const source=textItems.map(item=>item.str).join(' ').replace(/\s+/g,' ');
 const capture=pattern=>pattern.exec(source)?.[1]||'';
 const flux=capture(/Luminous flux of the luminaire\s+(\d+(?:\.\d+)?)\s*lm\b/i);
 const power=capture(/Connected load\s+(\d+(?:\.\d+)?)\s*W\b/i);
 const cct=capture(/LED module:.*?\b(\d{4})\s*K\b/i);
 if(!flux||!power||!cct)return null;
 const ral=capture(/White\s*\(RAL\s*(\d{4})\)/i);
 const weight=capture(/Weight\s+(\d+(?:\.\d+)?)\s*kg/i);
 const voltage=capture(/Technical Region:\s*(\d+\s*-\s*\d+\s*V\s*\d+\/\d+\s*Hz)/i);
 const electricalClass=capture(/(?:Safety class|Protection Class)\s+([IVX]+)\b/i);
 const life=capture(/L90\/B10\s*([<>≤≥]?\s*\d+)\s*h/i);
 const cri=capture(/Colour rendition index\s+CRI\s+(\d+)/i);
 const sdcm=capture(/Colour deviation\s+(\d+(?:\.\d+)?)\s*SDCM/i);
 const dali=/\bDALI-2\b/i.test(source);
 const tilts=/0°\s*-\s*30° tilt/i.test(source);
 const rotation=/rotatable through 360°/i.test(source);
 const lockable=/Lockable angle of rotation/i.test(source);
 const reflector=/silver, mirror-finish/i.test(source)?'Silver mirror finish':'';
 const antiGlare=/Anti-glare element:\s*aluminium, black/i.test(source)?'black anti-glare':'';
 return {brand:'ERCO',model:article,family:'Quintessence',specs:{
  article,shape:'Round',power,flux,cri,life:life.replace(/\s+/g,''),colour:[cct+'K'],
  ip:capture(/\b(IP\s*\d{2})\b/i).replace(/\s/g,''),control:dali?['DALI']:[],
  specSheet:{
   trimColor:ral?'White (RAL '+ral+')':'',
   reflectorColor:[reflector,antiGlare].filter(Boolean).join(', '),
   dimensions:'Diameter: 113mm | Opening: 104mm | Height: 124mm',
   mounting:'Ceiling recessed',
   aiming:[rotation&&'360° '+(lockable?'lockable ':'')+'rotation',tilts&&'0–30° tilt'].filter(Boolean).join(', '),
   weight:weight?weight+' kg':'',optics:/Spherolit lens, spot/i.test(source)?'Spherolit lens, spot':'',
   sdcm:sdcm?sdcm+' SDCM':'',voltage,electricalClass:electricalClass?'Class '+electricalClass:'',
   driverType:/Dimming method\s+CCR\b/i.test(source)?'Remote Driver | Constant Current':'Remote Driver',
   lifeRating:life?'L90/B10':''
  }
 }};
}
