import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { matchesErcoArticle, readErcoArticleSpecifications, readErcoCatalogueLayout } from './erco-catalogue-layout.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc = workerUrl;

async function withCataloguePdf(pdfUrl, signal, read) {
 signal.throwIfAborted();
 const source=typeof pdfUrl==='string'?{url:pdfUrl}:{data:pdfUrl};
 const task = getDocument({...source, isEvalSupported:false});
 const cancel = () => { void task.destroy().catch(() => {}); };
 signal.addEventListener('abort',cancel,{once:true});
 try {
  return await read(await task.promise);
 } finally {
  signal.removeEventListener('abort',cancel);
  if(!signal.aborted)await task.destroy();
 }
}

async function findErcoLayout(pdf) {
 const page=await pdf.getPage(1);
 const {items}=await page.getTextContent();
 const layout=readErcoCatalogueLayout(items,page.getViewport({scale:1}));
 return layout?{...layout,candidate:readErcoArticleSpecifications(items,layout.article)}:null;
}

export function previewCatalogueGraphics(pdfUrl,signal) {
 return withCataloguePdf(pdfUrl,signal,async pdf=>{
  const layout=await findErcoLayout(pdf);
  if(!layout)return null;
  const images=await extractGraphics(pdf,layout.regions,new Map(),signal);
  return Object.keys(images).length?{article:layout.article,images,candidate:layout.candidate}:null;
 });
}

export function readCatalogueGraphics(pdfUrl,products,signal) {
 return withCataloguePdf(pdfUrl,signal,async pdf=>{
  let layout;
  if(products.some(product=>product.brand?.trim().toLowerCase()==='erco')){
   try{layout=await findErcoLayout(pdf);}
   catch{signal.throwIfAborted();}
  }
  const crops=new Map(),sets=[];
  for(const product of products){
   const fallback=layout&&matchesErcoArticle(product,layout.article)?layout.regions:{};
   sets.push(await extractGraphics(pdf,{...product.graphics,...fallback},crops,signal));
  }
  return sets;
 });
}

async function extractGraphics(pdf,regions,crops,signal) {
 const images={};
 for(const [key,region] of Object.entries(regions)){
  signal.throwIfAborted();
  if(region.page>pdf.numPages)continue;
  const cropKey=JSON.stringify(region);
  if(!crops.has(cropKey)){
   try{crops.set(cropKey,await cropPage(await pdf.getPage(region.page),region));}
   catch{signal.throwIfAborted();crops.set(cropKey,null);}
  }
  const blob=crops.get(cropKey);
  if(blob)images[key]=new File([blob],'catalogue-'+key+'.jpg',{type:'image/jpeg'});
 }
 return images;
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
