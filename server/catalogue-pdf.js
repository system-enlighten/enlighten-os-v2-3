import {cataloguePageLayout,ercoPanelRegions} from '../src/catalogue-layout.mjs';
import { createRequire } from 'node:module';
import { dirname, join, sep } from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { getDocument, OPS, Util } from 'pdfjs-dist/legacy/build/pdf.mjs';

const pdfResources=dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));
const assetBudget=2_600_000;

export async function openCataloguePdf(bytes) {
 const task=getDocument({data:new Uint8Array(bytes),isEvalSupported:false,
  standardFontDataUrl:join(pdfResources,'standard_fonts')+sep,
  cMapUrl:join(pdfResources,'cmaps')+sep,cMapPacked:true,
  wasmUrl:join(pdfResources,'wasm')+sep});
 try{return await task.promise;}
 catch(error){await task.destroy();throw error;}
}

async function drawPdfPage(page,maxPixels) {
 const original=page.getViewport({scale:1});
 const viewport=page.getViewport({scale:maxPixels/Math.max(original.width,original.height)});
 const canvas=createCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height));
 await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
 return canvas;
}

function addCoordinateMarks(preview){
 // Minor registration marks indicate the normalized coordinate scale without changing geometry.
 const ctx=preview.getContext('2d');
 ctx.font='12px sans-serif';
 ctx.fillStyle='#02448b';
 for(const tick of [100,200,300,400,500,600,700,800,900]){
  ctx.fillText(String(tick),preview.width*tick/1000,13);
  ctx.fillText(String(tick),1,preview.height*tick/1000);
 }
}

export async function catalogueImage(bytes){
 const image=await loadImage(bytes);
 if(!image.width||!image.height)throw Error('The catalogue image is empty.');
 const scale=Math.min(1,1600/Math.max(image.width,image.height));
 const preview=createCanvas(Math.max(1,Math.ceil(image.width*scale)),Math.max(1,Math.ceil(image.height*scale)));
 const ctx=preview.getContext('2d');
 ctx.fillStyle='#fff';
 ctx.fillRect(0,0,preview.width,preview.height);
 ctx.drawImage(image,0,0,preview.width,preview.height);
 addCoordinateMarks(preview);
 const pageInputs=[{type:'input_text',text:'Catalogue image, page 1. Use this full image as the coordinate reference.'},
  {type:'input_image',image_url:'data:image/jpeg;base64,'+preview.toBuffer('image/jpeg').toString('base64'),detail:'high'}];
 return {image,pageInputs};
}

export async function cataloguePageInputs(pdf) {
 if(pdf.numPages>5)return null;
 const content=[];
 for(let n=1;n<=pdf.numPages;n++){
  const page=await pdf.getPage(n);
  const {items}=await page.getTextContent();
  const transcript=items.map(item=>item.str||'').join(' ').slice(0,14000);
  const preview=await drawPdfPage(page,1200);
  addCoordinateMarks(preview);
  content.push({type:'input_text',text:`PDF page ${n} of ${pdf.numPages}. Use the following full-page image for graphic regions. Text for this page: \n${transcript}`},
    {type:'input_image',image_url:'data:image/jpeg;base64,'+preview.toBuffer('image/jpeg').toString('base64'),detail:'high'});
 }
 return content;
}

export async function ercoCatalogueRegions(pdf,product){
 const layout=await cataloguePageLayout(await pdf.getPage(1),{OPS,Util});
 return Object.fromEntries(Object.entries(ercoPanelRegions(layout,product)).map(([key,region])=>[key,{...region,page:1}]));
}

export async function attachCatalogueCrops({pdf,image},products) {
 let budget=assetBudget;
 let lastPage,lastCanvas;
 const filled=new Map();
 for(const product of products){
  const images={};
  for(const [key,region] of Object.entries(product.graphics||{})){
   if(region.page>(pdf?.numPages||1))continue;
   try{
    if(region.page!==lastPage){
     lastCanvas=image||await drawPdfPage(await pdf.getPage(region.page),2200);
     lastPage=region.page;
    }
    const label=JSON.stringify(region);
    if(!filled.has(label)){
     const x=Math.floor(lastCanvas.width*region.left/1000),y=Math.floor(lastCanvas.height*region.top/1000);
     const width=Math.ceil(lastCanvas.width*region.right/1000)-x,height=Math.ceil(lastCanvas.height*region.bottom/1000)-y;
     const scale=Math.min(1,1600/Math.max(width,height));
     const crop=createCanvas(Math.ceil(width*scale),Math.ceil(height*scale));
     const ctx=crop.getContext('2d');
     ctx.fillStyle='#fff';
     ctx.fillRect(0,0,crop.width,crop.height);
     ctx.drawImage(lastCanvas,x,y,width,height,0,0,crop.width,crop.height);
     filled.set(label,crop.toBuffer('image/jpeg',92).toString('base64'));
    }
    const data=filled.get(label);
    if(data.length<=budget){
     images[key]=data;
     budget-=data.length;
    }
   }catch{
    // One unsupported or damaged region does not discard the rest.
   }
  }
  product.graphicFiles=images;
 }
}
