// PDF image and form bounds are in source coordinates, before any preview is resized.
export async function cataloguePageLayout(page,{OPS,Util}){
 const viewport=page.getViewport({scale:1});
 const {items}=await page.getTextContent();
 const {fnArray,argsArray}=await page.getOperatorList();
 const stack=[];
 let transform=viewport.transform;
 const panels=[];
 function bounds([x1,y1,x2,y2],matrix){
  const points=[[x1,y1],[x1,y2],[x2,y1],[x2,y2]].map(([x,y])=>[
   (x*matrix[0]+y*matrix[2]+matrix[4])*1000/viewport.width,
   (x*matrix[1]+y*matrix[3]+matrix[5])*1000/viewport.height]);
  const xs=points.map(([x])=>x),ys=points.map(([,y])=>y);
  return {left:Math.max(0,Math.floor(Math.min(...xs))),top:Math.max(0,Math.floor(Math.min(...ys))),
   right:Math.min(1000,Math.ceil(Math.max(...xs))),bottom:Math.min(1000,Math.ceil(Math.max(...ys)))};
 }
 for(let i=0;i<fnArray.length;i++){
  const op=fnArray[i],args=argsArray[i];
  if(op===OPS.save||op===OPS.paintFormXObjectBegin)stack.push(transform);
  if(op===OPS.transform)transform=Util.transform(transform,args);
  if(op===OPS.paintFormXObjectBegin&&args[0])transform=Util.transform(transform,args[0]);
  const isPhoto=op===OPS.paintImageXObject||op===OPS.paintInlineImageXObject;
  const isForm=op===OPS.paintFormXObjectBegin&&args[1];
  if(isPhoto||isForm){
   const box=bounds(isPhoto?[0,0,1,1]:args[1],transform);
   const width=box.right-box.left,height=box.bottom-box.top;
   if(width>=40&&height>=27&&width*height<=430000){
    const same=panels.some(p=>p.kind===(isPhoto?'image':'form')&&['left','top','right','bottom'].every(edge=>Math.abs(p[edge]-box[edge])<4));
    if(!same)panels.push({...box,kind:isPhoto?'image':'form',depth:stack.length});
   }
  }
  if(op===OPS.restore||op===OPS.paintFormXObjectEnd)transform=stack.pop()||viewport.transform;
 }
 const labels=items.filter(item=>item.str?.trim()&&item.transform).map(item=>{
  const matrix=Util.transform(viewport.transform,[1,0,0,1,item.transform[4],item.transform[5]]);
  return {...bounds([0,0,item.width,item.height||Math.abs(item.transform[3])],matrix),text:item.str};
 });
 return {panels,labels};
}

// This single-article ERCO layout identifies the photo, drawing, and polar plot directly.
export function ercoPanelRegions(layout,product){
 const article=(product.model||product.specs?.article||'').match(/^\s*(\d{5})[. -]?(\d{3})\s*$/);
 if(!article||!/^erco$/i.test(product.brand?.trim()))return {};
 const links=layout.labels.flatMap(({text})=>Array.from(text.matchAll(/www\.erco\.com\/(\d{5}\.\d{3})\b/gi),match=>match[1]));
 if(!links.length||links.some(link=>link!==article[1]+'.'+article[2]))return {};
 const photos=layout.panels.filter(box=>box.kind==='image'&&box.depth===1);
 const forms=layout.panels.filter(box=>box.kind==='form'&&box.depth===2);
 const photo=photos.find(box=>box.left<160&&box.top<160&&box.right-box.left>310&&box.bottom-box.top>220);
 if(!photo)return {};
 const rightColumn=box=>Math.abs(box.left-photo.right)<35;
 const drawing=forms.find(box=>rightColumn(box)&&Math.abs(box.top-photo.top)<15&&box.right-box.left>310&&box.bottom-box.top>90);
 const plot=forms.find(box=>rightColumn(box)&&box.top>=photo.bottom&&box.top-photo.bottom<90&&
  box.right-box.left>130&&box.right-box.left<240&&box.bottom-box.top>100&&box.bottom-box.top<190);
 if(!drawing||!plot)return {};
 return {imageUrl:photo,diagramUrl:drawing,photometricUrl:plot};
}

function measure(box){
 return Math.max(0,box.right-box.left)*Math.max(0,box.bottom-box.top);
}

function overlap(a,b){
 return measure({left:Math.max(a.left,b.left),top:Math.max(a.top,b.top),
  right:Math.min(a.right,b.right),bottom:Math.min(a.bottom,b.bottom)});
}

export function refineCatalogueRegion(region,key,layout){
 const panels=layout?.panels||[];
 const candidates=panels.filter(p=>key==='imageUrl'?p.kind==='image':p.kind==='form'||
  (p.right-p.left<440&&p.bottom-p.top<380));
 const rank=candidates.map(box=>{
  const intersection=overlap(box,region),part=intersection/measure(box),coverage=intersection/measure(region);
  return {box,part,coverage,score:intersection/(measure(box)+measure(region)-intersection)};
 }).filter(item=>item.part>=.57&&item.coverage>=.53).sort((a,b)=>b.score-a.score);
 // Only correct the box when the PDF panel and proposed crop clearly identify the same object.
 const refined=rank[0]?.box||region;
 if(key!=='imageUrl'){
  const labels=(layout?.labels||[]).filter(label=>{
   const x=(label.left+label.right)/2,y=(label.top+label.bottom)/2;
   return x>=refined.left&&x<=refined.right&&y>=refined.top&&y<=refined.bottom;
  }).map(label=>label.text);
  const text=labels.join(' ');
  if(key==='photometricUrl'&&/h\s*\(\s*m\s*\)/i.test(text)&&/E\s*\(\s*lx\s*\)|D\s*\(\s*m\s*\)/i.test(text)&&
   !/\bcd\b|°\s+\d+°/i.test(text.replace(/\s+/g,' ')))return null;
 }
 return {...refined,page:region.page};
}
