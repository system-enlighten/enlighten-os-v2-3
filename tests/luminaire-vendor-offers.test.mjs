import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import fs from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {draftProductFromSheet} from '../server/product-ai.js';
import {readFileAsBase64} from '../src/file-base64.mjs';
import {sourceFieldValues} from '../src/technical-editing.mjs';

test('vendor links scope submissions to issued items and deduplicate retries',()=>{
 const db=new Map();
 const rows=table=>db.get(table)||[];
 const ctx=vm.createContext({
  Utilities:{getUuid:randomUUID,DigestAlgorithm:{SHA_256:'sha256'},computeDigest:(_,s)=>createHash('sha256').update(s).digest(),base64EncodeWebSafe:b=>b.toString('base64url')},
  requireFields_:()=>{},technicalImportAdmin_:id=>assert.equal(id,'project-1'),ensureProjectAccessTable_:()=>{},withLock_:f=>f(),
  findRow_:(t,k,v)=>{const object=rows(t).find(r=>r[k]===v);return object&&{object};},
  readTable_:rows,appendObject_:(t,v)=>db.set(t,[...rows(t),v])
 });
 vm.runInContext(fs.readFileSync(new URL('../../AppsScript_Backend_v2.4/LuminaireEquivalents.gs',import.meta.url),'utf8'),ctx);
 const {token}=ctx.createLuminaireInvitation_({projectId:'project-1',items:[{id:'D1|pcs',code:'D1',quantity:3,unit:'Pc'}]});
 assert.equal(ctx.vendorLuminaireEquivalent_({token,itemId:'D1|pcs'},false).item.code,'D1');
 assert.throws(()=>ctx.vendorLuminaireEquivalent_({token,itemId:'other'},false),/unavailable/);
 const payload={token,itemId:'D1|pcs',submissionId:randomUUID(),offer:{vendor:'Vendor',email:'person@example.com',brand:'Brand',model:'M1',price:'25',currency:'INR',warranty:'3 years',documents:[{name:'IP test report',url:'https://example.com/report.pdf'}]}};
 const first=ctx.vendorLuminaireEquivalent_(payload,true);
 assert.equal(ctx.vendorLuminaireEquivalent_(payload,true).offerId,first.offerId);
 const offers=ctx.listLuminaireEquivalentOffers_({projectId:'project-1'});
 assert.equal(offers.length,1);
 assert.equal(offers[0].documents[0].name,'IP test report');
 rows('LuminaireInvitations')[0].expires='2000-01-01T00:00:00.000Z';
 assert.throws(()=>ctx.vendorLuminaireEquivalent_({token,itemId:payload.itemId},false),/expired/);
});

test('catalogue import sends images as image input and PDFs as files',async()=>{
 for(const [name,type] of [['fixture.jpg','input_image'],['fixture.pdf','input_file']]){
  const draft=await draftProductFromSheet({name,base64:'YQ=='},{OPENAI_API_KEY:'test'},async(_url,init)=>{
   const body=JSON.parse(init.body);assert.equal(body.input[0].content[1].type,type);
   const shape=body.text.format.schema.properties.products.items.properties.specs.properties.specSheet;
   assert.ok(shape.properties.mounting);
   return {ok:true,json:async()=>({output:[{content:[{type:'output_text',text:JSON.stringify({products:[],warnings:[]})}]}]})};
  });
  assert.equal(draft.requiresReview,true);
 }
});

test('spec sheet catalogue import keeps concise values and exposes only valid PDF graphic regions',async()=>{
 const draft=await draftProductFromSheet({name:'erco.pdf',base64:'YQ==',separateSpecSheets:true},
  {OPENAI_API_KEY:'test'},async(_url,init)=>{
   const body=JSON.parse(init.body);
   const fields=body.text.format.schema.properties.products.items.properties;
   assert.ok(fields.graphics.properties.symbolsUrl);
   assert.ok(!fields.specs.properties.specSheet.properties.notes);
   assert.match(body.instructions,/Diameter: 113mm \| Opening: 104mm \| Height: 124mm/);
   const product=Object.fromEntries(Object.keys(fields).map(key=>[key,'']));
   product.notes='Raw catalogue summary';
   product.specs=Object.fromEntries(Object.entries(fields.specs.properties).map(([key,value])=>[key,value.type==='array'?[]:'']));
   product.specs.shape='round';
   product.specs.flux='356';
   product.specs.control=['DALI','Switchable'];
   product.specs.specSheet=Object.fromEntries(Object.keys(fields.specs.properties.specSheet.properties).map(key=>[key,'']));
   Object.assign(product.specs.specSheet,{brightness:'4000 cd',mounting:'Recessed ceiling mount',notes:'Technical details'});
   product.graphics={
    imageUrl:{page:1,left:80,top:100,right:520,bottom:400},
    diagramUrl:{page:1,left:810,top:100,right:510,bottom:400},
    symbolsUrl:null
   };
   return {ok:true,json:async()=>({output:[{content:[{type:'output_text',text:JSON.stringify({products:[product],warnings:[]})}]}]})};
  });
 const [product]=draft.products;
 assert.deepEqual(product.graphics,{imageUrl:{page:1,left:80,top:100,right:520,bottom:400}});
 assert.equal(product.notes,'');
 assert.equal(product.specs.specSheet.notes,undefined);
 assert.equal(product.specs.specSheet.mounting,'Ceiling recessed');
 assert.equal(product.specs.shape,'Round');
 assert.equal(product.specs.flux,'356');
 assert.equal(product.specs.specSheet.brightness,'');
 assert.deepEqual(product.specs.control,['DALI']);
});

test('PDF import sends numbered page previews and returns source crops across catalogue layouts',async()=>{
 for(const name of ['recessed.pdf','linear.pdf']){
  const bytes=fs.readFileSync(new URL('../public/spec-sheet-samples/'+name,import.meta.url));
  const draft=await draftProductFromSheet({name,base64:bytes.toString('base64'),separateSpecSheets:true},
   {OPENAI_API_KEY:'test'},async(_url,init)=>{
    const body=JSON.parse(init.body);
    assert.match(body.input[0].content[1].text,/PDF page 1/);
    assert.match(body.input[0].content[2].image_url,/^data:image\/jpeg;base64,/);
    assert.equal(body.reasoning.effort,'none');
    const fields=body.text.format.schema.properties.products.items.properties;
    const product=Object.fromEntries(Object.keys(fields).map(key=>[key,'']));
    product.brand=name==='recessed.pdf'?'Manufacturer A':'Manufacturer B';
    product.specs=Object.fromEntries(Object.entries(fields.specs.properties).map(([key,value])=>[
     key,value.type==='array'?[]:''
    ]));
    product.specs.specSheet=Object.fromEntries(Object.keys(fields.specs.properties.specSheet.properties).map(key=>[key,'']));
    product.graphics={
     imageUrl:{page:1,left:600,top:170,right:930,bottom:490},
     diagramUrl:{page:1,left:520,top:515,right:790,bottom:740},
     photometricUrl:{page:1,left:800,top:515,right:950,bottom:700},
     symbolsUrl:{page:1,left:520,top:740,right:700,bottom:890}
    };
    return Response.json({output:[{content:[{type:'output_text',text:JSON.stringify({products:[product],warnings:[]})}]}]});
   });
  const images=Object.values(draft.products[0].graphicFiles);
  assert.equal(images.length,4);
  for(const jpeg of images)assert.equal(Buffer.from(jpeg,'base64').subarray(0,2).toString('hex'),'ffd8');
 }
});

test('photographed datasheets return source images and preserve larger drawing crops',async()=>{
 const {createCanvas,loadImage}=await import('@napi-rs/canvas');
 const canvas=createCanvas(2600,1800),ctx=canvas.getContext('2d');
 ctx.fillStyle='white';
 ctx.fillRect(0,0,2600,1800);
 ctx.fillStyle='red';ctx.fillRect(0,0,1300,800);
 ctx.fillStyle='blue';ctx.fillRect(1300,0,1300,800);
 ctx.fillStyle='green';ctx.fillRect(0,900,1300,800);
 const draft=await draftProductFromSheet({name:'datasheet.png',
  base64:canvas.toBuffer('image/png').toString('base64'),separateSpecSheets:true},{OPENAI_API_KEY:'test'},async(_url,init)=>{
   const body=JSON.parse(init.body);
   assert.match(body.input[0].content[1].text,/Catalogue image, page 1/);
   const fields=body.text.format.schema.properties.products.items.properties;
   const product=Object.fromEntries(Object.keys(fields).map(key=>[key,'']));
   product.specs=Object.fromEntries(Object.entries(fields.specs.properties).map(([key,value])=>[key,value.type==='array'?[]:'']));
   product.specs.specSheet=Object.fromEntries(Object.keys(fields.specs.properties.specSheet.properties).map(key=>[key,'']));
   product.graphics={
    imageUrl:{page:1,left:0,top:0,right:500,bottom:440},
    diagramUrl:{page:1,left:500,top:0,right:1000,bottom:440},
    photometricUrl:{page:1,left:0,top:500,right:500,bottom:940},
    symbolsUrl:{page:2,left:0,top:500,right:500,bottom:940}
   };
   return Response.json({output:[{content:[{type:'output_text',text:JSON.stringify({products:[product],warnings:[]})}]}]});
 });
 const graphics=draft.products[0].graphicFiles;
 assert.deepEqual(Object.keys(graphics),['imageUrl','diagramUrl','photometricUrl']);
 for(const [key,color] of [['imageUrl',0],['diagramUrl',2],['photometricUrl',1]]){
  const image=await loadImage(Buffer.from(graphics[key],'base64'));
  assert.equal(image.width,1300);
  const probe=createCanvas(1,1).getContext('2d');
  probe.drawImage(image,100,100,1,1,0,0,1,1);
  const channels=probe.getImageData(0,0,1,1).data;
  assert.equal(channels[color],Math.max(channels[0],channels[1],channels[2]));
 }
});

test('catalogue import trims OPENAI_API_KEY and translates expired/unauthorized key errors to Vercel guidance',async()=>{
 await draftProductFromSheet({name:'fixture.pdf',base64:'YQ=='},{OPENAI_API_KEY:'  sk-test\n'},async(_url,init)=>{
  assert.equal(init.headers.Authorization,'Bearer sk-test');
  return {ok:true,json:async()=>({output:[{content:[{type:'output_text',text:JSON.stringify({products:[],warnings:[]})}]}]})};
 });
 await assert.rejects(
  ()=>draftProductFromSheet({name:'fixture.pdf',base64:'YQ=='},{OPENAI_API_KEY:'expired'},async()=>({
   ok:false,status:401,json:async()=>({error:{message:'Your API key has expired. Create a new API key to continue.'}})
  })),
  /OPENAI_API_KEY in Vercel is invalid or expired/
 );
});

test('catalogue import sends low reasoning effort for gpt-5, reads csv as input_text, and times out cleanly',async()=>{
 await draftProductFromSheet({name:'catalog.csv',base64:Buffer.from('Brand,Model\nERCO,Optec').toString('base64')},{OPENAI_API_KEY:'test'},async(_url,init)=>{
  const body=JSON.parse(init.body);
  assert.equal(body.reasoning?.effort,'low');
  assert.equal(body.input[0].content[1].type,'input_text');
  assert.match(body.input[0].content[1].text,/ERCO,Optec/);
  return {ok:true,json:async()=>({output:[{content:[{type:'output_text',text:JSON.stringify({products:[],warnings:[]})}]}]})};
 });
 await assert.rejects(
  ()=>draftProductFromSheet({name:'fixture.pdf',base64:'YQ=='},{OPENAI_API_KEY:'test'},async()=>{
   const err=new Error('aborted');err.name='TimeoutError';throw err;
  }),
  /Catalogue reading timed out at OpenAI/
 );
});

test('readFileAsBase64 reads arrayBuffer safely, falls back to FileReader, and does not hang on empty/aborted input',async()=>{
 const encoded=await readFileAsBase64({async arrayBuffer(){return Uint8Array.from([65,66,67]).buffer;}});
 assert.equal(encoded,'QUJD');
 const prevReader=globalThis.FileReader;
 let nativeReadStarted=false;
 globalThis.FileReader=class{
  readAsArrayBuffer(){throw Error('Native data-URL read should be preferred');}
  readAsDataURL(){nativeReadStarted=true;setTimeout(()=>{this.result='data:application/pdf;base64,REVG';this.onload?.();},0);}
 };
 try{
  const fallback=readFileAsBase64({async arrayBuffer(){return new Promise(()=>{});}},50);
  assert.equal(nativeReadStarted,true);
  assert.equal(await fallback,'REVG');
 }finally{globalThis.FileReader=prevReader;}
 await assert.rejects(()=>readFileAsBase64({async arrayBuffer(){return new ArrayBuffer(0);}}),/empty/);
 await assert.rejects(()=>readFileAsBase64({async arrayBuffer(){return new Promise(()=>{});}},10),/browser could not read/);
});

test('sourceFieldValues reads Customization / Special Considerations headers across naming variants',()=>{
 for(const header of ['CUSTOMIZATION','Spl. Considerations / Customization','SPECIAL_CONSIDERATIONS_CUSTOMIZATIONS']){
  const values=sourceFieldValues({headers:['Fitting Type',header],rows:[['D1CS.3S','Custom matte white bezel']]},[0],'customization');
  assert.equal(values[0].value,'Custom matte white bezel');
 }
});

test('ERCO 48042.000 imports all three embedded graphics when vision returns no regions',
 {skip:!process.env.ERCO_CATALOGUE_FIXTURE},async()=>{
 const bytes=fs.readFileSync(process.env.ERCO_CATALOGUE_FIXTURE);
 const draft=await draftProductFromSheet({
  name:'erco-48042-000-en-specs.pdf',base64:bytes.toString('base64'),separateSpecSheets:true
 },{OPENAI_API_KEY:'test'},async(_url,init)=>{
  const fields=JSON.parse(init.body).text.format.schema.properties.products.items.properties;
  const product=Object.fromEntries(Object.keys(fields).map(key=>[key,'']));
  product.brand='ERCO';
  product.model='48042.000';
  product.specs=Object.fromEntries(Object.entries(fields.specs.properties).map(([key,value])=>[
   key,value.type==='array'?[]:''
  ]));
  product.specs.specSheet=Object.fromEntries(Object.keys(fields.specs.properties.specSheet.properties).map(key=>[key,'']));
  product.graphics={imageUrl:null,diagramUrl:null,photometricUrl:null,symbolsUrl:null};
  return Response.json({output:[{content:[{type:'output_text',text:JSON.stringify({products:[product],warnings:[]})}]}]});
 });
 const [product]=draft.products;
 assert.deepEqual(Object.keys(product.graphicFiles),['imageUrl','diagramUrl','photometricUrl']);
 const {loadImage}=await import('@napi-rs/canvas');
 for(const [key,panel] of Object.entries(product.graphicFiles)){
  const image=await loadImage(Buffer.from(panel,'base64'));
  if(key==='diagramUrl')assert.ok(image.width>2*image.height);
  else assert.ok(image.width>image.height&&image.width<1.1*image.height);
 }
});

test('a second artwork pass recovers missing crops for non-ERCO candidates without replacing existing crops',async()=>{
 const {createCanvas,loadImage}=await import('@napi-rs/canvas');
 const canvas=createCanvas(1000,1000),ctx=canvas.getContext('2d');
 ctx.fillStyle='white';ctx.fillRect(0,0,1000,1000);
 ctx.fillStyle='red';ctx.fillRect(80,100,320,300);
 ctx.fillStyle='blue';ctx.fillRect(550,100,380,250);
 ctx.fillStyle='green';ctx.fillRect(550,570,250,250);
 const photo={page:1,left:80,top:100,right:400,bottom:400};
 const drawing={page:1,left:550,top:100,right:930,bottom:350};
 const optical={page:1,left:550,top:570,right:800,bottom:820};
 const schemas=[];
 const reply=products=>Response.json({output:[{content:[{type:'output_text',text:JSON.stringify({products,warnings:[]})}]}]});
 const draft=await draftProductFromSheet({
  name:'fixture.png',base64:canvas.toBuffer('image/png').toString('base64'),separateSpecSheets:true
 },{OPENAI_API_KEY:'test'},async(_url,init)=>{
  const body=JSON.parse(init.body);
  schemas.push(body.text.format.name);
  if(body.text.format.name==='catalogue_graphic_regions'){
   const [candidates,page,artwork]=body.input[0].content;
   assert.deepEqual(JSON.parse(candidates.text).map(({index,missing})=>({index,missing})),[
    {index:0,missing:['diagramUrl','photometricUrl']},
    {index:1,missing:['imageUrl','diagramUrl','photometricUrl']}
   ]);
   assert.match(page.text,/page 1/);
   assert.equal(artwork.type,'input_image');
   return reply([
    {index:1,graphics:{imageUrl:{...photo,page:2},diagramUrl:null,photometricUrl:null}},
    {index:0,graphics:{imageUrl:optical,diagramUrl:drawing,photometricUrl:optical}}
   ]);
  }
  const fields=body.text.format.schema.properties.products.items.properties;
  const product=Object.fromEntries(Object.keys(fields).map(key=>[key,'']));
  product.brand='Another Lighting Brand';
  product.specs=Object.fromEntries(Object.entries(fields.specs.properties).map(([key,value])=>[
   key,value.type==='array'?[]:''
  ]));
  product.specs.specSheet=Object.fromEntries(Object.keys(fields.specs.properties.specSheet.properties).map(key=>[key,'']));
  return reply([
   {...product,model:'OPT-A',graphics:{imageUrl:photo,diagramUrl:null,photometricUrl:{...optical,page:3},symbolsUrl:null}},
   {...product,model:'OPT-B',graphics:{imageUrl:null,diagramUrl:null,photometricUrl:null,symbolsUrl:null}}
  ]);
 });
 assert.deepEqual(schemas,['product_import_draft','catalogue_graphic_regions']);
 assert.deepEqual(draft.products[0].graphics,{imageUrl:photo,diagramUrl:drawing,photometricUrl:optical});
 assert.deepEqual(draft.products[1].graphicFiles,{});
 const sizes={imageUrl:[320,300],diagramUrl:[380,250],photometricUrl:[250,250]};
 for(const [key,dimensions] of Object.entries(sizes)){
  const crop=await loadImage(Buffer.from(draft.products[0].graphicFiles[key],'base64'));
  assert.deepEqual([crop.width,crop.height],dimensions);
 }
});

test('browser artwork requests use numbered JPEG pages and ignore mismatched candidates and pages',async()=>{
 const {locateCatalogueGraphics}=await import('../server/product-ai.js');
 const graphicPages=[{page:7,image:'data:image/jpeg;base64,/9j/AA=='}];
 const graphicCandidates=[{index:0,brand:'Delta Light',model:'Spy',missing:['imageUrl','diagramUrl','photometricUrl']}];
 const photo={page:7,left:80,top:100,right:410,bottom:400};
 const draw={page:7,left:520,top:150,right:700,bottom:350};
 const result=await locateCatalogueGraphics({graphicPages,graphicCandidates},{OPENAI_API_KEY:'test'},async(_url,init)=>{
  const body=JSON.parse(init.body);
  assert.equal(body.text.format.name,'catalogue_graphic_regions');
  const [identity,page,artwork]=body.input[0].content;
  assert.match(identity.text,/Delta Light/);
  assert.match(page.text,/page 7/);
  assert.equal(artwork.image_url,graphicPages[0].image);
  const products=[
   {index:8,graphics:{imageUrl:photo}},
   {index:0,graphics:{imageUrl:photo,diagramUrl:draw,photometricUrl:{...draw,page:1}}}
  ];
  return Response.json({output:[{content:[{type:'output_text',text:JSON.stringify({products})}]}]});
 });
 assert.deepEqual(result,{products:[{index:0,graphics:{imageUrl:photo,diagramUrl:draw}}]});
 await assert.rejects(locateCatalogueGraphics({graphicPages:[{page:1,image:'https://example.com/photo.jpg'}],graphicCandidates},
  {OPENAI_API_KEY:'test'},()=>assert.fail('External images must not be forwarded')),/readable datasheet pages/);
});

test('crop refinement follows PDF panels and rejects a numeric table in the optical slot',async()=>{
 const {refineCatalogueRegion}=await import('../src/catalogue-layout.mjs');
 const photo={kind:'image',left:90,top:80,right:510,bottom:360};
 const drawing={kind:'form',left:525,top:80,right:945,bottom:220};
 const icon={kind:'image',left:525,top:230,right:620,bottom:290};
 const layout={panels:[photo,drawing,icon],labels:[
  {text:'h(m)',left:531,top:520,right:550,bottom:531},
  {text:'E(lx)',left:585,top:520,right:610,bottom:531},
  {text:'D(m)',left:632,top:520,right:651,bottom:531}
 ]};
 assert.deepEqual(refineCatalogueRegion({page:1,left:85,top:75,right:515,bottom:393},'imageUrl',layout),{...photo,page:1});
 assert.deepEqual(refineCatalogueRegion({page:1,left:505,top:75,right:945,bottom:300},'diagramUrl',layout),{...drawing,page:1});
 assert.equal(refineCatalogueRegion({page:1,left:510,top:503,right:680,bottom:680},'photometricUrl',layout),null);
});

test('crop review accepts only valid indexes for cropped artwork',async()=>{
 const {reviewCatalogueCrops}=await import('../server/product-ai.js');
 const image='data:image/jpeg;base64,/9j/AA==';
 const result=await reviewCatalogueCrops({graphicReview:[{key:'diagramUrl',image},{key:'photometricUrl',image}]},
  {OPENAI_API_KEY:'test'},async(_url,init)=>{
   const body=JSON.parse(init.body);
   assert.match(body.instructions,/table of distances, lux or diameters/);
   assert.equal(body.input[0].content.length,4);
   assert.equal(body.text.format.name,'catalogue_crop_review');
   return Response.json({output:[{content:[{type:'output_text',text:JSON.stringify({accepted:[0,0,7]})}]}]});
  });
 assert.deepEqual(result,{accepted:[0]});
});

test('application icons are rejected even when an image object matches the proposed boxes',async()=>{
 const {markedCatalogueRegions,refineCatalogueRegion}=await import('../src/catalogue-layout.mjs');
 const layout={
  panels:[{kind:'image',left:735,top:865,right:786,bottom:908}],
  marks:[{left:735,top:865,right:786,bottom:908}],
  labels:[
   {left:750,top:523,right:826,bottom:535,text:'DRAWING'},
   {left:677,top:706,right:873,bottom:722,text:'OPTOMETRIC DATA'},
   {left:676,top:842,right:815,bottom:856,text:'Application Area'},
   {left:746,top:906,right:775,bottom:915,text:'HOTELS'}
  ]
 };
 const hotel={page:1,left:729,top:861,right:791,bottom:913};
 assert.equal(refineCatalogueRegion(hotel,'diagramUrl',layout),null);
 assert.equal(refineCatalogueRegion(hotel,'photometricUrl',layout),null);
 assert.deepEqual(markedCatalogueRegions(layout),{});
});

test('marked ILC MINI-S PDF selects the dimensioned drawing and the first polar plot',
 {skip:!process.env.ILC_CATALOGUE_FIXTURE},async()=>{
 const {openCataloguePdf}=await import('../server/catalogue-pdf.js');
 const {cataloguePageLayout,markedCatalogueRegions,refineCatalogueRegion}=await import('../src/catalogue-layout.mjs');
 const pdfjs=await import('pdfjs-dist/legacy/build/pdf.mjs');
 const pdf=await openCataloguePdf(fs.readFileSync(process.env.ILC_CATALOGUE_FIXTURE));
 try{
  const layout=await cataloguePageLayout(await pdf.getPage(1),pdfjs);
  const {diagramUrl,photometricUrl}=markedCatalogueRegions(layout);
  assert.ok(diagramUrl.top>530&&diagramUrl.bottom<680&&diagramUrl.left<675&&diagramUrl.right>890);
  assert.ok(photometricUrl.left>670&&photometricUrl.right<785&&photometricUrl.bottom<810);
  assert.ok(layout.labels.some(label=>label.text.includes('24.3 DEG')&&label.left>=photometricUrl.left&&label.right<=photometricUrl.right));
  const iconRow={page:1,left:665,top:858,right:990,bottom:965};
  assert.equal(refineCatalogueRegion(iconRow,'photometricUrl',{...layout,marks:[]}),null);
 }finally{await pdf.destroy();}
});

test('Horizon track sheet preserves 165 mm and extracts the 36° plot with or without PDF markup',
 {skip:!process.env.HORIZON_CATALOGUE_FIXTURE},async()=>{
 const {openCataloguePdf}=await import('../server/catalogue-pdf.js');
 const {cataloguePageLayout,labelledDrawingRegion,labelledOpticalRegion,markedCatalogueRegions,refineCatalogueRegion}=await import('../src/catalogue-layout.mjs');
 const pdfjs=await import('pdfjs-dist/legacy/build/pdf.mjs');
 const pdf=await openCataloguePdf(fs.readFileSync(process.env.HORIZON_CATALOGUE_FIXTURE));
 try{
  const layout=await cataloguePageLayout(await pdf.getPage(1),pdfjs);
  const plain={...layout,marks:[]};
  const marked=markedCatalogueRegions(layout);
  const length=layout.labels.find(label=>label.text==='165mm');
  const angle=layout.labels.find(label=>label.text.includes('36.2 DEG'));
  assert.ok(length&&angle);
  const contains=(outer,inner)=>outer&&outer.left<=inner.left&&outer.top<=inner.top&&outer.right>=inner.right&&outer.bottom>=inner.bottom;
  assert.ok(contains(marked.diagramUrl,length));
  assert.ok(contains(marked.photometricUrl,angle));
  assert.ok(contains(labelledDrawingRegion(plain),length));
  assert.ok(contains(labelledOpticalRegion(plain),angle));
  const clipped={page:1,left:679,top:530,right:830,bottom:630};
  assert.ok(contains(refineCatalogueRegion(clipped,'diagramUrl',plain),length));
 }finally{await pdf.destroy();}
});
