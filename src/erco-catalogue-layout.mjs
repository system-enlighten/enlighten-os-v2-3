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
