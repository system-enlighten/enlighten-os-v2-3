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
  },render:async(number,max)=>{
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
