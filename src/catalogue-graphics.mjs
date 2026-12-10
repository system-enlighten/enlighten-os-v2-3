import {catalogueGraphicSections,cataloguePageLayout,ercoPanelRegions,labelledDrawingRegion,labelledOpticalRegion,markedCatalogueRegions,refineCatalogueRegion} from './catalogue-layout.mjs';

const keys=['imageUrl','diagramUrl','photometricUrl'];

function canvasFor(width,height){
 const canvas=document.createElement('canvas');
 canvas.width=Math.max(1,Math.ceil(width));
 canvas.height=Math.max(1,Math.ceil(height));
 return canvas;
}

export async function openArtwork(file){
 if(file.type==='application/pdf'||/\.pdf$/i.test(file.name)){
  const path=new URL('/pdfjs/pdf.min.mjs',window.location.origin).href;
  const pdf=await import(/* @vite-ignore */ path);
  pdf.GlobalWorkerOptions.workerSrc='/pdfjs/pdf.worker.min.mjs';
  const task=pdf.getDocument({data:await file.arrayBuffer(),isEvalSupported:false,useWasm:false});
  let doc;
  try{doc=await task.promise;}
  catch(error){await task.destroy().catch(()=>{});throw error;}
  return {pages:doc.numPages,close:()=>doc.destroy(),text:async number=>{
   const page=await doc.getPage(number);
   const {items}=await page.getTextContent();
   return items.map(item=>item.str===undefined?'':item.str+(item.hasEOL?'\n':' ')).join('').trim();
  },layout:async number=>cataloguePageLayout(await doc.getPage(number),pdf),render:async(number,max)=>{
   const page=await doc.getPage(number);
   const original=page.getViewport({scale:1});
   const viewport=page.getViewport({scale:max/Math.max(original.width,original.height)});
   const canvas=canvasFor(viewport.width,viewport.height);
   await page.render({canvas,canvasContext:canvas.getContext('2d'),viewport,background:'#fff',annotationMode:pdf.AnnotationMode.DISABLE}).promise;
   return canvas;
  }};
 }
 const url=URL.createObjectURL(file);
 const image=new Image();
 try{image.src=url;await image.decode();}
 catch(error){URL.revokeObjectURL(url);throw error;}
 return {pages:1,close:async()=>URL.revokeObjectURL(url),render:async(_number,max)=>{
  const scale=Math.min(1,max/Math.max(image.naturalWidth,image.naturalHeight));
  const canvas=canvasFor(image.naturalWidth*scale,image.naturalHeight*scale);
  const context=canvas.getContext('2d');
  context.fillStyle='#fff';
  context.fillRect(0,0,canvas.width,canvas.height);
  context.drawImage(image,0,0,canvas.width,canvas.height);
  return canvas;
 }};
}

async function cropArtwork(canvas,region,key){
 const {left,top,right,bottom}=region;
 if(![left,top,right,bottom].every(Number.isInteger)||left<0||top<0||right>1000||bottom>1000||
  right-left<15||bottom-top<10||(right-left)*(bottom-top)>650000)return null;
 const x=Math.floor(canvas.width*left/1000),y=Math.floor(canvas.height*top/1000);
 const width=Math.ceil(canvas.width*right/1000)-x,height=Math.ceil(canvas.height*bottom/1000)-y;
 const scale=Math.min(1,1600/Math.max(width,height));
 const crop=canvasFor(width*scale,height*scale);
 crop.getContext('2d').drawImage(canvas,x,y,width,height,0,0,crop.width,crop.height);
 const blob=await new Promise(resolve=>crop.toBlob(resolve,'image/jpeg',.92));
 if(!blob?.size)return null;
 const previewScale=Math.min(1,640/Math.max(crop.width,crop.height));
 const preview=canvasFor(crop.width*previewScale,crop.height*previewScale);
 preview.getContext('2d').drawImage(crop,0,0,preview.width,preview.height);
 return {file:new File([blob],'catalogue-'+key+'.jpg',{type:'image/jpeg'}),image:preview.toDataURL('image/jpeg',.76)};
}

export async function readCatalogueGraphics(file,products,images,request,isCurrent){
 const artwork=await openArtwork(file);
 let searchFailed=false;
 try{
  if(artwork.layout&&products.length===1&&/^erco$/i.test(products[0].brand?.trim())&&isCurrent()){
   try{
    const exact=ercoPanelRegions(await artwork.layout(1),products[0]);
    if(Object.keys(exact).length){
     const page=await artwork.render(1,2200);
     for(const [key,region] of Object.entries(exact)){
      const crop=await cropArtwork(page,region,key);
      if(crop)images[0][key]=crop.file;
     }
    }
   }catch{/* Use the general search when the source does not expose usable PDF objects. */}
  }
  for(let first=1;first<=artwork.pages&&isCurrent();first+=4){
   const unresolved=products.map((product,index)=>({
    index,brand:product.brand,model:product.model,article:product.specs?.article,source:product.source,
    missing:keys.filter(key=>!images[index][key])
   })).filter(candidate=>candidate.missing.length);
   if(!unresolved.length)break;
   const graphicPages=[],layouts=new Map(),rendered=new Map();
   for(let page=first;page<first+4&&page<=artwork.pages&&isCurrent();page++){
    try{
     const preview=await artwork.render(page,1250);
     const image=preview.toDataURL('image/jpeg',.8);
     const layout=await artwork.layout?.(page).catch(()=>null);
     if(layout){
      layouts.set(page,layout);
      if(products.length===1){
       const areas=markedCatalogueRegions(layout);
       if(!areas.diagramUrl)areas.diagramUrl=labelledDrawingRegion(layout);
       if(!areas.photometricUrl)areas.photometricUrl=labelledOpticalRegion(layout);
       for(const [key,region] of Object.entries(areas)){
        if(!region)continue;
        if(images[0][key])continue;
        if(!rendered.has(page))rendered.set(page,await artwork.render(page,2200));
        const crop=await cropArtwork(rendered.get(page),region,key);
        if(crop)images[0][key]=crop.file;
       }
      }
     }
     const panels=layout?.panels.slice().sort((a,b)=>a.depth-b.depth).slice(0,32);
     graphicPages.push({page,panels,sections:catalogueGraphicSections(layout),image:image.length<=420000?image:preview.toDataURL('image/jpeg',.64)});
    }catch{searchFailed=true;}
   }
   const graphicCandidates=unresolved.map(candidate=>({...candidate,missing:candidate.missing.filter(key=>!images[candidate.index][key])}))
    .filter(candidate=>candidate.missing.length);
   if(!graphicCandidates.length)break;
   if(!graphicPages.length||!isCurrent())continue;
   try{
    const result=await request({graphicPages,graphicCandidates});
    const pending=[];
    if(!isCurrent())break;
    for(const {index,graphics} of result.products){
     const candidate=graphicCandidates.find(item=>item.index===index);
     if(!candidate||!graphics)continue;
     for(const key of candidate.missing){
      const proposed=graphics[key];
      if(!proposed||!graphicPages.some(item=>item.page===proposed.page))continue;
      const region=refineCatalogueRegion(proposed,key,layouts.get(proposed.page));
      if(!region)continue;
      try{
       if(!rendered.has(region.page))rendered.set(region.page,await artwork.render(region.page,2200));
       const cropped=await cropArtwork(rendered.get(region.page),region,key);
       if(cropped)pending.push({key,index,...cropped});
      }catch{searchFailed=true;}
     }
    }
    for(let n=0;n<pending.length&&isCurrent();n+=8){
     const batch=pending.slice(n,n+8);
     try{
      const {accepted}=await request({graphicReview:batch.map(({key,image})=>({key,image}))});
      if(!isCurrent())break;
      batch.forEach(({key,index,file},offset)=>{
       if(accepted.includes(offset))images[index][key]=file;
      });
     }catch{searchFailed=true;}
    }
   }catch{searchFailed=true;}
  }
  return searchFailed;
 }finally{await artwork.close().catch(()=>{});}
}
