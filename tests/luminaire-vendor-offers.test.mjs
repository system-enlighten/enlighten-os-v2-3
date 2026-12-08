import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import fs from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {ercoCatalogueRegions} from '../src/erco-catalogue-layout.mjs';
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

test('ERCO layout finds the original artwork without model-supplied image coordinates',()=>{
 const product={brand:'ERCO',specs:{article:'48042.000'}};
 const viewport={width:1000,height:1000,convertToViewportPoint:(x,y)=>[x,y]};
 const entry=(str,x,y)=>({str,transform:[1,0,0,1,x,y]});
 const items=[
  entry('48042.000',90,383),entry('© ERCO GmbH 2024',90,951),
  entry('Quintessence Directional luminaire',310,41),entry('104',682,97),
  entry('113',684,184),entry('124',617,154),entry('4000 cd',608,508),
  entry('h(m)',529,531),entry('IP 20',538,351)
 ];
 const [regions,other]=ercoCatalogueRegions(items,viewport,[product,{...product,specs:{article:'48043.000'}}]);
 assert.deepEqual(Object.keys(regions),['imageUrl','diagramUrl','photometricUrl','symbolsUrl']);
 assert.equal(regions.symbolsUrl.top,302);
 assert.deepEqual(other,{});
 const modern=[...items.slice(0,-1),entry('IP 20',872,251)];
 assert.equal(ercoCatalogueRegions(modern,viewport,[product])[0].symbolsUrl.top,226);
 assert.deepEqual(ercoCatalogueRegions(items.filter(item=>item.str!=='113'),viewport,[product]),[{}]);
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
