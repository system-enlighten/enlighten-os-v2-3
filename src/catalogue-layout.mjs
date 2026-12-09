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
  const [a,b,c,d,x,y]=item.transform;
  const xScale=Math.hypot(a,b)||1,yScale=Math.hypot(c,d)||1;
  const matrix=Util.transform(viewport.transform,[a/xScale,b/xScale,c/yScale,d/yScale,x,y]);
  return {...bounds([0,0,item.width,item.height||yScale],matrix),text:item.str};
 });
 const annotations=await page.getAnnotations?.().catch(()=>[])||[];
 const marks=annotations.filter(annotation=>annotation.subtype==='Square'&&annotation.rect?.length===4)
  .map(annotation=>bounds(annotation.rect,viewport.transform));
 return {panels,labels,marks};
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

function centerInside(label,box){
 const x=(label.left+label.right)/2,y=(label.top+label.bottom)/2;
 return x>=box.left&&x<=box.right&&y>=box.top&&y<=box.bottom;
}

const sectionNames={
 diagramUrl:/^(?:(?:dimension(?:al)?|mechanical|installation|cut[- ]?out)\s+(?:drawing|dimensions?)|drawing|dimensions?|cut[- ]?out drawing)$/i,
 photometricUrl:/^(?:optometric|photometric|photometry|light distribution)(?:\s+(?:data|diagram|curve|information))?$/i,
 applications:/^(?:application\s+areas?|applications?|certifications?|compliance|symbols)$/i
};
const plotLabel=/UNIT\s*:\s*cd|AVERAGE BEAM ANGLE|C(?:0\/180|90\/270)/i;
const dimensionLabel=/(?:Ø|\b)\d+(?:[.,]\d+)?\s*mm\b/i;
const drawingNote=/track line|all dimensions|tolerance|(?:height|length|diameter)\s*[:=]/i;
const dimensionCallout=text=>dimensionLabel.test(text)&&!/\btolerance\b|all dimensions/i.test(text);

export function catalogueGraphicSections(layout){
 const labels=layout?.labels||[];
 return Object.fromEntries(Object.entries(sectionNames).flatMap(([key,pattern])=>{
  const heading=labels.find(label=>pattern.test(label.text.trim()));
  if(!heading)return [];
  const next=labels.filter(label=>label.top>heading.bottom+5&&Math.abs(label.left-heading.left)<90&&
   Object.values(sectionNames).some(test=>test.test(label.text.trim()))).sort((a,b)=>a.top-b.top)[0];
  return [[key,{left:Math.max(0,heading.left-100),top:heading.bottom,
   right:Math.min(1000,Math.max(heading.right+120,heading.left+325)),bottom:next?.top||1000}]];
 }));
}

export function markedCatalogueRegions(layout){
 const sections=catalogueGraphicSections(layout);
 const labels=layout?.labels||[];
 return Object.fromEntries(['diagramUrl','photometricUrl'].flatMap(key=>{
  const section=sections[key];
  const eligible=(layout?.marks||[]).filter(mark=>measure(mark)>900&&measure(mark)<100000);
  const match=eligible.find(mark=>{
   const inside=labels.filter(label=>centerInside(label,mark)).map(label=>label.text);
   if(section&&(mark.left<section.left-10||mark.top<section.top-12||mark.bottom>section.bottom+6))return false;
   if(key==='photometricUrl')return !!section&&inside.some(text=>plotLabel.test(text));
   if(sections.photometricUrl&&mark.top>=sections.photometricUrl.top||
    sections.applications&&centerInside(mark,sections.applications))return false;
   return inside.filter(dimensionCallout).length>=2&&(!!section||inside.some(text=>drawingNote.test(text)));
  });
  return match?[[key,match]]:[];
 }));
}

function surround(boxes,padding=0){
 return {left:Math.max(0,Math.min(...boxes.map(box=>box.left))-padding),
  top:Math.max(0,Math.min(...boxes.map(box=>box.top))-padding),
  right:Math.min(1000,Math.max(...boxes.map(box=>box.right))+padding),
  bottom:Math.min(1000,Math.max(...boxes.map(box=>box.bottom))+padding)};
}

export function labelledDrawingRegion(layout){
 const labels=layout?.labels||[];
 const top=labels.find(label=>/^track line$/i.test(label.text.trim()));
 if(!top)return null;
 const note=labels.find(label=>/all dimensions.*mm.*tolerance/i.test(label.text)&&
  label.top>top.bottom&&label.top-top.top<250&&label.right>=top.left-75);
 if(!note)return null;
 const panel={left:Math.max(0,Math.min(top.left,note.left)-135),top:top.top-5,
  right:Math.min(1000,top.right+55),bottom:note.bottom+4};
 const inside=labels.filter(label=>centerInside(label,panel));
 if(inside.filter(label=>dimensionCallout(label.text)).length<2)return null;
 const technicalLabels=inside.filter(label=>dimensionCallout(label.text)||label===top||label===note||
  /with driver|without driver/i.test(label.text));
 return surround(technicalLabels,8);
}

export function labelledOpticalRegion(layout){
 const sections=catalogueGraphicSections(layout);
 if(!sections.photometricUrl)return null;
 const labels=layout.labels.filter(label=>centerInside(label,sections.photometricUrl));
 const captions=labels.filter(label=>/AVERAGE BEAM ANGLE/i.test(label.text));
 // A row with several different plots requires a marked selection or a match to the selected option.
 if(captions.length!==1)return null;
 const caption=captions[0];
 const plot=labels.filter(label=>label.bottom<=caption.bottom+3&&label.top>=caption.top-110&&
  (/^[-+\/\s]*\d+(?:[.,]\d+)?°?$/.test(label.text.trim())||plotLabel.test(label.text)||/^C\d+\/\d+/.test(label.text)));
 if(plot.length<8||!plot.some(label=>/UNIT\s*:\s*cd/i.test(label.text)))return null;
 const box=surround(plot,6);
 if(box.right-box.left>210||box.bottom-box.top>160)return null;
 return box;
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
  const sections=catalogueGraphicSections(layout);
  const applicationArea=sections.applications;
  const section=sections[key];
  if(applicationArea&&centerInside(refined,applicationArea))return null;
  if(section&&!centerInside(refined,section))return null;
  const labels=(layout?.labels||[]).filter(label=>centerInside(label,refined)).map(label=>label.text);
  if(key==='diagramUrl'){
   const nearby={left:refined.left-25,top:refined.top-20,right:refined.right+35,bottom:refined.bottom+35};
   const callouts=(layout?.labels||[]).filter(label=>dimensionCallout(label.text)&&centerInside(label,nearby)&&
    (!section||centerInside(label,section))&&(!sections.photometricUrl||label.bottom<sections.photometricUrl.top));
   if(callouts.some(label=>label.left<refined.left||label.right>refined.right||label.top<refined.top||label.bottom>refined.bottom)){
    return {...surround([refined,...callouts],3),page:region.page};
   }
  }
  const text=labels.join(' ');
  if(key==='photometricUrl'&&/h\s*\(\s*m\s*\)/i.test(text)&&/E\s*\(\s*lx\s*\)|D\s*\(\s*m\s*\)/i.test(text)&&
   !/\bcd\b|°\s+\d+°/i.test(text.replace(/\s+/g,' ')))return null;
 }
 return {...refined,page:region.page};
}
