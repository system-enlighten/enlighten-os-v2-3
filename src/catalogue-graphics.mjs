import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { ercoCatalogueRegions } from './erco-catalogue-layout.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc = workerUrl;

export async function readCatalogueGraphics(pdfUrl, products, signal) {
 signal.throwIfAborted();
 const task = getDocument({url:pdfUrl, isEvalSupported:false});
 const cancel = () => { void task.destroy().catch(() => {}); };
 signal.addEventListener('abort',cancel,{once:true});
 try {
  const pdf = await task.promise;
  let detected = products.map(() => ({}));
  if(products.some(product => product.brand?.trim().toLowerCase()==='erco')){
   const page = await pdf.getPage(1);
   try{
    const {items}=await page.getTextContent();
    detected=ercoCatalogueRegions(items,page.getViewport({scale:1}),products);
   }catch{
    signal.throwIfAborted();
   }
  }
  const crops = new Map();
  const graphics = [];
  for (const [index,product] of products.entries()) {
   const regions={...product.graphics,...detected[index]};
   const images = {};
   for (const [key,region] of Object.entries(regions||{})) {
    signal.throwIfAborted();
    if(region.page>pdf.numPages)continue;
    const cropKey=JSON.stringify(region);
    if(!crops.has(cropKey)){
     try{
      crops.set(cropKey,await cropPage(await pdf.getPage(region.page),region));
     }catch{
      signal.throwIfAborted();
      crops.set(cropKey,null);
     }
    }
    const blob=crops.get(cropKey);
    if(blob)images[key]=new File([blob],'catalogue-'+key+'.jpg',{type:'image/jpeg'});
   }
   graphics.push(images);
  }
  return graphics;
 } finally {
  signal.removeEventListener('abort',cancel);
  if(!signal.aborted)await task.destroy();
 }
}

async function cropPage(page,{left,top,right,bottom}) {
 const unit=page.getViewport({scale:1});
 const cropWidth=unit.width*(right-left)/1000;
 const cropHeight=unit.height*(bottom-top)/1000;
 const viewport=page.getViewport({scale:Math.min(4,1100/Math.max(cropWidth,cropHeight))});
 const canvas=document.createElement('canvas');
 canvas.width=Math.ceil(viewport.width*(right-left)/1000);
 canvas.height=Math.ceil(viewport.height*(bottom-top)/1000);
 try {
  await page.render({canvas,viewport,transform:[1,0,0,1,-viewport.width*left/1000,-viewport.height*top/1000]}).promise;
  return await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.91));
 } finally {
  canvas.width=canvas.height=0;
 }
}
