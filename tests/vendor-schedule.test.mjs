import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {recommendationDecisionKey} from '../src/recommendations.mjs';
import {applyOutputEdits} from '../src/technical-editing.mjs';
import {specSheetRows} from '../src/spec-sheet.mjs';
import {scheduleDesignIntent,vendorScheduleGroups} from '../src/vendor-schedule-requirements.mjs';
import {createVendorSchedule,getPartnerInvitations,getVendorOfferDatasheet,getVendorSchedule,getVendorScheduleAiAccess,getVendorSpecAsset,listVendorProjectFittings,
  listVendorSchedules,readVendorCatalogue,reviewVendorSchedule,saveStudioOfferDatasheet,saveVendorScheduleProduct,saveVendorSpecAnnotations,submitVendorSchedule,uploadVendorScheduleAsset} from '../server/vendor-schedule.js';

const embedded=process.env.ENLIGHTEN_TEST_PGLITE_MODULE;
test('a selected finish revision reuses the original invitation and preserves the submission',
 {skip:!embedded&&'Embedded PostgreSQL module is required'},async()=>{
  const {PGlite}=await import(embedded);
  const pg=new PGlite();
  try{
   await pg.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;');
   for(const file of ['202611260000_operational_base.sql','202611260004_technical_documentation.sql',
    '202611270012_product_assessment_and_mom_flags.sql','202611280021_vendor_schedule.sql',
    '202612070024_client_vendor_invitation_controls.sql','202612100036_vendor_spec_sheet_annotations.sql']){
    await pg.exec(await readFile(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'));
   }
   const database={transaction:run=>pg.transaction(tx=>run({query:(...args)=>tx.query(...args),rows:async(...args)=>(await tx.query(...args)).rows}))};
   const projectId='P-REVISION',email='vendor@example.test',code='D1CS.3S';
   const studio={database,user:{userId:'studio',authorized:true,active:true,appAccess:'Admin'}};
   const vendor={database,identity:{email}};
   const outsider={database,identity:{email:'other@example.test'}};
   const original={headers:['CN','HOUSINGNUMBER','IP','Optics'],rows:[['A1',code,'40','36°'],['A2',code,'40','24°'],['A3','W1','40','24°']]};
   await pg.query('INSERT INTO enlighten_operational.projects(cells) VALUES($1)',[{projectId,projectName:'Revision project'}]);
   await pg.query('INSERT INTO enlighten_operational.technical_documentation(cells) VALUES($1)',[{projectId,version:'v1',chunkCount:1}]);
   await pg.query('INSERT INTO enlighten_operational.technical_documentation_chunks(cells) VALUES($1)',[{
    chunkKey:'revision-0',projectId,version:'v1',chunkIndex:0,base64:Buffer.from(JSON.stringify(original)).toString('base64'),
   }]);
   const [originalRow,untouched]=vendorScheduleGroups(original,{});
   const issued=await createVendorSchedule({projectId,email,vendor:'Fixture Vendor',items:[originalRow,untouched]},studio);
   const invite={invitationId:issued.id};
   const product={id:'product-original',brand:'Original brand',model:'Original model',specs:{shape:'Round',ip:'IP40',colour:['3000 K'],control:['DALI'],
    specSheet:{optics:'36°',bodyColor:'Black',reflectorColor:'Gun metal',trimColor:'Black',dimensions:'80 mm',
     mounting:'Ceiling Surface',aiming:'Fixed',driverType:'Constant Current'}}};
   const offer=await saveVendorScheduleProduct({...invite,itemId:originalRow.id,product},vendor);
   await saveVendorScheduleProduct({...invite,itemId:untouched.id,unavailable:true},vendor);
   await submitVendorSchedule(invite,vendor);
   const [submitted]=(await getVendorSchedule(invite,vendor)).products;
   const target={...invite,projectId,offerId:offer.id,source:submitted.reviewSource,expectedVersion:''};
   const imageUrl='https://drive.google.com/thumbnail?id=revision-img';
   await reviewVendorSchedule({...target,action:'saveStudioSpec',product:{...submitted.product,brand:'Corrected brand',imageUrl}},studio);
   await reviewVendorSchedule({...target,action:'saveAnnotations',shareWithRevision:true,marks:[{
    id:'12345678-1234-4234-8234-123456789abc',kind:'rectangle',points:[[200,300],[650,800]],comment:'Confirm finish',
   }]},studio);
   const beforeShare=await getVendorSchedule(invite,vendor);
   assert.deepEqual(beforeShare.revisionRounds,[]);
   assert.deepEqual(beforeShare.products[0].annotations,[]);
   const design=applyOutputEdits(original,[
    {rowIndex:0,field:'bodyColor',value:'Black'},{rowIndex:0,field:'reflectorColor',value:'Gun metal'},
    {rowIndex:1,field:'bodyColor',value:'White'},{rowIndex:1,field:'reflectorColor',value:'Chrome'},
   ]);
   await pg.query("UPDATE enlighten_operational.technical_documentation_chunks SET cells=jsonb_set(cells,'{base64}',to_jsonb($1::text))",
    [Buffer.from(JSON.stringify(design)).toString('base64')]);
   const [black,white]=vendorScheduleGroups(design,{});
   const share={...invite,projectId,action:'shareRevision',itemIds:[black.id,white.id],feedback:'Confirm each finish.'};
   await assert.rejects(reviewVendorSchedule({...share,itemIds:[...share.itemIds,'UNRELATED|pcs|IP:40|FINISH:fake']},studio),{statusCode:409});
   await assert.rejects(reviewVendorSchedule(share,{...studio,studioReview:false}),{statusCode:403});
   const {revisionId}=await reviewVendorSchedule(share,studio);
   await assert.rejects(getVendorSchedule(invite,outsider),{statusCode:403});
   const updated=await getVendorSchedule(invite,vendor);
   assert.equal(updated.id,issued.id);
   assert.deepEqual(updated.items.map(item=>item.id),[black.id,white.id,untouched.id]);
   assert.deepEqual(updated.unavailable,[untouched.id]);
   const [sheet]=updated.revisionRounds[0].sheets;
   assert.deepEqual(sheet.targetIds,[black.id,white.id]);
   assert.equal(sheet.product.brand,'Original brand');
   assert.equal(sheet.corrected.brand,'Corrected brand');
   assert.equal(sheet.annotationProduct.brand,'Corrected brand');
   assert.equal(sheet.marks[0].comment,'Confirm finish');
   const fileContext={...vendor,env:{PROJECTS_DRIVE_ROOT_FOLDER_ID:'test-root'},files:{
    findFolders:async(_root,names)=>{assert.deepEqual(names,['Studio vendor spec assets — '+projectId]);return [{id:'revision-folder'}];},
    metadata:async()=>({name:'shared.png',mimeType:'image/png',parents:['revision-folder']}),
    download:async id=>Buffer.from(id),
   }};
   const asset={...invite,revisionId,offerId:offer.id,slot:'imageUrl',annotationAsset:true};
   assert.equal((await getVendorOfferDatasheet(asset,fileContext)).base64,Buffer.from('revision-img').toString('base64'));
   await assert.rejects(getVendorOfferDatasheet(asset,{...fileContext,identity:outsider.identity}),{statusCode:403});
   await assert.rejects(getVendorOfferDatasheet({...asset,offerId:'unshared-offer'},fileContext),{statusCode:404});
   await assert.rejects(submitVendorSchedule(invite,vendor),{statusCode:409});
   const reuse={...invite,revisionId,earlierOfferId:offer.id};
   await assert.rejects(saveVendorScheduleProduct({...reuse,itemId:untouched.id},vendor),{statusCode:409});
   const blackOffer=await saveVendorScheduleProduct({...reuse,itemId:black.id},vendor);
   assert.equal((await saveVendorScheduleProduct({...reuse,itemId:black.id},vendor)).id,blackOffer.id);
   await assert.rejects(submitVendorSchedule(invite,vendor),{statusCode:409});
   const whiteOffer=await saveVendorScheduleProduct({...reuse,itemId:white.id},vendor);
   assert.equal(whiteOffer.product.specs.specSheet.bodyColor,'White');
   assert.equal(whiteOffer.product.specs.specSheet.reflectorColor,'Chrome');
   await submitVendorSchedule(invite,vendor);
   const resubmitted=await getVendorSchedule(invite,vendor);
   assert.equal(resubmitted.status,'submitted');
   assert.ok(resubmitted.revisionRounds[0].submittedAt);
   assert.equal(resubmitted.revisionRounds[0].sheets[0].product.specs.specSheet.bodyColor,'Black');
   assert.equal((await listVendorSchedules({projectId},studio)).products.length,3);
  }finally{await pg.close();}
 });

test('Vendor Schedule preserves invitation privacy, offers, scoped review, and Drive sharing',
  {skip:!embedded&&'Embedded PostgreSQL module is required'},async()=>{
    const {PGlite}=await import(embedded);
    const pg=new PGlite();
    try {
      await pg.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;');
      for (const file of ['202611260000_operational_base.sql','202611260004_technical_documentation.sql',
        '202611270012_product_assessment_and_mom_flags.sql','202611280021_vendor_schedule.sql','202612070024_client_vendor_invitation_controls.sql','202612100036_vendor_spec_sheet_annotations.sql']) {
        await pg.exec(await readFile(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'));
      }
      const database={transaction:run=>pg.transaction(tx=>run({
        query:(...args)=>tx.query(...args),rows:async (...args)=>(await tx.query(...args)).rows
      }))};
      const projectId='PRJ-VENDOR-TEST',email='vendor@example.test';
      const studio={database,user:{userId:'studio',authorized:true,active:true,appAccess:'User',projectRoles:{[projectId]:'Admin'}}};
      const outsider={database,user:{...studio.user,projectRoles:{}}};
      const vendor={database,identity:{email}};
      await pg.query('INSERT INTO enlighten_operational.projects(cells) VALUES($1)',[JSON.stringify({projectId,projectName:'Test project'})]);
      await pg.query('INSERT INTO enlighten_operational.technical_documentation(cells) VALUES($1)',[JSON.stringify({projectId,version:'v1',chunkCount:1})]);
      const data={headers:['Fitting Type','Optics','Surface','Mount','IP','Design / Intent','Application'],rows:[
        ['A1','30°','Ceiling','Recessed','IP20','Wash the feature wall','Showroom'],
        ['A1','60°','Ceiling','Recessed','IP65','Light the outdoor entrance','Outside'],
        ['A2','','','','<>','<>','Display case'],
        ['A2','90°','Ceiling','Surface','IP65','Light the exterior','Outside']
      ]};
      await pg.query('INSERT INTO enlighten_operational.technical_documentation_chunks(cells) VALUES($1)',[
        JSON.stringify({chunkKey:'test-vendor-0',projectId,version:'v1',chunkIndex:0,base64:Buffer.from(JSON.stringify(data)).toString('base64')})]);
      const items=[{id:'A1|pcs|IP:20',code:'A1',quantity:2,unit:'pcs'},{id:'A2|pcs|IP:',code:'A2',quantity:2,unit:'pcs'}];
      const input={projectId,email,vendor:'Fixture Vendor',items};
      await assert.rejects(createVendorSchedule(input,outsider),{statusCode:403});
      await assert.rejects(createVendorSchedule({...input,items:[{...items[0],code:'OTHER'}]},studio),{statusCode:400});
      const draft=await createVendorSchedule(input,studio);
      const invite={invitationId:draft.id};
      assert.equal(scheduleDesignIntent(draft.items[0].requirements),'Wash the feature wall');
      assert.deepEqual(draft.items.map(row=>row.id),items.map(row=>row.id));
      assert.equal(scheduleDesignIntent(draft.items[1].requirements),'Display case');
      assert.doesNotMatch(draft.items[1].requirements,/90°|Outside/);
      // Simulate a previously issued invitation that only saved technical requirements.
      await pg.query('UPDATE enlighten_operational.vendor_schedule_invitations SET items=$2::jsonb WHERE id=$1',
        [draft.id,JSON.stringify([{...items[0],requirements:'Wattage: 6'},items[1],
          {id:'OLD|pcs',code:'OLD',quantity:7,unit:'pcs'}])]);
      assert.deepEqual((await getPartnerInvitations({},vendor)).map(row=>row.id),[draft.id]);
      assert.deepEqual(await getPartnerInvitations({email},{database,identity:{email:'other@example.test'}}),[]);
      assert.deepEqual(await getPartnerInvitations({}, {...vendor,clock:()=>Date.parse(draft.expires)+1}),[]);
      await assert.rejects(getVendorSchedule(invite,{database,identity:{email:'other@example.test'}}),{statusCode:403});
      const latest={...data,rows:[...data.rows.map((row,index)=>index===0
        ?['A1','42°','Ceiling','Surface','IP20','Updated wall intent','Showroom']:row),
        ['A1','42°','Ceiling','Surface','IP20','Updated wall intent','Showroom'],
        ['A1','42°','Ceiling','Surface','IP20','Updated wall intent','Showroom'],
        ['NEW','40°','Ceiling','Surface','IP20','','New fitting']
      ]};
      await pg.query("UPDATE enlighten_operational.technical_documentation_chunks SET cells=jsonb_set(cells,'{base64}',to_jsonb($1::text))",
        [Buffer.from(JSON.stringify(latest)).toString('base64')]);
      const {items:liveItems}=await getVendorSchedule(invite,vendor);
      assert.deepEqual(liveItems.map(row=>row.id),items.map(row=>row.id));
      const [inside,displayCase]=liveItems;
      assert.equal(inside.quantity,3);
      assert.ok(inside.designChanges.includes('Quantity'));
      assert.match(inside.requirements,/42°/);
      assert.doesNotMatch(inside.requirements,/30°|60°/);
      assert.equal(scheduleDesignIntent(inside.requirements),'Updated wall intent');
      assert.equal(scheduleDesignIntent(displayCase.requirements),'Display case');
      assert.equal(scheduleDesignIntent('Design Intent: —\r\nApplication:Display case'),'Display case');
      const recommended={...latest,headers:[...latest.headers,'Strong Recommendation'],
       rows:latest.rows.map(row=>[...row,row[0]==='A1'&&row[4]==='IP20'?'Already Selected':''])};
      await pg.query("UPDATE enlighten_operational.technical_documentation_chunks SET cells=jsonb_set(cells,'{base64}',to_jsonb($1::text))",
        [Buffer.from(JSON.stringify(recommended)).toString('base64')]);
      const assessment={groups:{[recommendationDecisionKey('A1|pcs','Already Selected')]:{
       selectedId:'option-1',recommendation:{status:'approved',code:'Already Selected'}
      }}};
      await pg.query('INSERT INTO enlighten_operational.product_assessments (project_id,cells) VALUES ($1,$2::jsonb)',
        [projectId,JSON.stringify({projectId,version:'approved-v1',chunkCount:1})]);
      const saveAssessment=groups=>pg.query(`INSERT INTO enlighten_operational.product_assessment_chunks
        (project_id,version,chunk_index,cells) VALUES ($1,$2,0,$3::jsonb)
        ON CONFLICT(project_id,version,chunk_index) DO UPDATE SET cells=excluded.cells`,
        [projectId,'approved-v1',JSON.stringify({chunkIndex:0,base64:Buffer.from(JSON.stringify({groups})).toString('base64')})]);
      await saveAssessment(assessment.groups);
      assert.deepEqual((await getVendorSchedule(invite,vendor)).items.map(row=>row.id),[items[1].id]);
      await assert.rejects(saveVendorScheduleProduct({...invite,itemId:items[0].id,unavailable:true},vendor),{statusCode:409});
      await pg.query("UPDATE enlighten_operational.technical_documentation_chunks SET cells=jsonb_set(cells,'{base64}',to_jsonb($1::text))",
        [Buffer.from(JSON.stringify(latest)).toString('base64')]);
      // A product selected in Studio without a separate recommendation decision also closes the fitting.
      await saveAssessment({'A1|pcs':{selectedId:'option-1',options:[{id:'option-1',brand:'Corvi',article:'Fixture'}]}});
      assert.deepEqual((await getVendorSchedule(invite,vendor)).items.map(row=>row.id),[items[1].id]);
      await assert.rejects(createVendorSchedule(input,studio),{statusCode:409});
      await saveAssessment({});
      assert.deepEqual((await getVendorSchedule(invite,vendor)).items.map(row=>row.id),items.map(row=>row.id));
      await assert.rejects(submitVendorSchedule(invite,vendor),{statusCode:400});
      assert.deepEqual(await getVendorScheduleAiAccess(invite,vendor),{allowed:true});
      const calls=[];
      const upload={...invite,name:'test.ldt',base64:Buffer.from('fixture').toString('base64')};
      const fileContext={...vendor,env:{GOOGLE_DRIVE_FOLDER_ID:'isolated-root'},files:{
        getOrCreateFolder:async root=>{assert.equal(root,'isolated-root');return 'test-folder';},
        upload:async(folder,file)=>{assert.equal(folder,'test-folder');assert.equal(file.name,'test.ldt');return {id:'test-file'};},
        addViewer:async(...args)=>calls.push(args),trash:async id=>calls.push(['trash',id])
      }};
      assert.equal((await uploadVendorScheduleAsset(upload,fileContext)).id,'test-file');
      assert.deepEqual(calls,[['test-file',email]]);
      await assert.rejects(uploadVendorScheduleAsset(upload,{...fileContext,files:{...fileContext.files,addViewer:async()=>{throw Error('failed');}}}),/failed/);
      assert.deepEqual(calls.at(-1),['trash','test-file']);
      const sourceFileId='original-vendor-file';
      const sourceUrl='https://drive.google.com/file/d/'+sourceFileId+'/view';
      const sourceUpload={...upload,originalDatasheet:true,name:'original.pdf'};
      const sourceFiles={...fileContext.files,getOrCreateFolder:async (root,name)=>{
        assert.equal(root,'isolated-root');
        assert.equal(name,'Vendor datasheets — '+draft.id);
        return 'source-folder';
      },upload:async (folder,file)=>{
        assert.equal(folder,'source-folder');
        assert.equal(file.mimeType,'application/pdf');
        return {id:sourceFileId,webViewLink:sourceUrl};
      }};
      assert.equal((await uploadVendorScheduleAsset(sourceUpload,{...fileContext,files:sourceFiles})).url,sourceUrl);
      const vendorSourceContext={...fileContext,files:sourceFiles};
      let readerCalls=0;
      const reader=async payload=>{
        readerCalls++;
        assert.equal(payload.base64,sourceUpload.base64);
        return {products:[{model:'Model A'},{model:'Model B'}],warnings:[]};
      };
      await assert.rejects(readVendorCatalogue(sourceUpload,{...vendorSourceContext,identity:{email:'wrong@example.test'}},{read:reader}),{statusCode:403});
      assert.equal(readerCalls,0);
      const readResult=await readVendorCatalogue(sourceUpload,vendorSourceContext,{read:reader});
      assert.equal(readResult.originalDatasheet,sourceUrl);
      assert.equal(readResult.products.length,2);
      assert.deepEqual(await readVendorCatalogue(sourceUpload,vendorSourceContext,{read:async()=>({products:[],warnings:[]})}),{products:[],warnings:[]});
      const spreadsheet=Buffer.from('Article,IP rating\nUnit test,IP40');
      const workbookRead=await readVendorCatalogue({...invite,name:'vendor-models.csv',base64:spreadsheet.toString('base64'),familyImport:true},
        {...fileContext,files:{...sourceFiles,upload:async (folder,file)=>{
          assert.equal(folder,'source-folder');
          assert.equal(file.mimeType,'text/csv');
          assert.deepEqual(file.bytes,spreadsheet);
          return {id:'spreadsheet-file'};
        }}},{read:async payload=>{
          assert.equal(payload.familyImport,true);
          return {products:[{model:'Spreadsheet product'}]};
        }});
      assert.match(workbookRead.originalDatasheet,/spreadsheet-file/);
      await assert.rejects(readVendorCatalogue(sourceUpload,{...vendorSourceContext,files:{...sourceFiles,upload:async()=>{throw Error('Drive upload failed');}}},{read:reader}),/Drive upload failed/);

      const product={id:'product-fixture',specs:{datasheet:'https://example.test/manufacturer.pdf',originalDatasheet:readResult.originalDatasheet,

        shape:'Round',ip:'IP20',colour:['3000 K'],control:['DALI'],life:'On request',
        specSheet:{
          trimColor:'White',reflectorColor:'Chrome Reflector',dimensions:'Diameter: 80mm',
          mounting:'Ceiling Recessed',aiming:'Fixed',r9:'> 50',optics:'36°',ugr:'<19',
          driverType:'Remote Driver | Constant Current',energy:'Depends on driver',
        },
      }};
      const colouredDesign=applyOutputEdits(latest,[0,4,5].map(rowIndex=>({
        rowIndex,field:'finishColours',value:'bodyColor',
      })));
      await pg.query("UPDATE enlighten_operational.technical_documentation_chunks SET cells=jsonb_set(cells,'{base64}',to_jsonb($1::text))",
        [Buffer.from(JSON.stringify(colouredDesign)).toString('base64')]);
      const colourItems=(await getVendorSchedule(invite,vendor)).items;
      assert.deepEqual(colourItems[0].finishColourSelection,['bodyColor']);
      assert.equal(colourItems[1].finishColourSelection,undefined);
      const spec=product.specs.specSheet;
      const withSpecs=(specs,detail)=>({...product,specs:{...product.specs,...specs,specSheet:{...spec,...detail}}});
      const submitProduct=product=>saveVendorScheduleProduct({...invite,itemId:items[0].id,product},vendor);
      await assert.rejects(submitProduct(product),/Body Color is required/);
      await assert.rejects(submitProduct(withSpecs({colour:['',' ']},{bodyColor:'Black'})),/CCT is required/);
      await assert.rejects(submitProduct(withSpecs({},{bodyColor:'Black',optics:''})),/Optics is required/);
      const bodyProduct=withSpecs({},{bodyColor:'Black',trimColor:'',reflectorColor:'',r9:'',ugr:''});
      const savedProduct=await submitProduct(bodyProduct);
      const colourRow=specSheetRows(savedProduct.product,colourItems[0].finishColourSelection).find(row=>row.key==='trim');
      assert.deepEqual([colourRow.label,colourRow.value],['Body Color','Black']);
      assert.equal(savedProduct.product.brand,'');
      assert.equal(savedProduct.product.specs.originalDatasheet,sourceUrl);
      const legacyEdit={...bodyProduct,specs:{...bodyProduct.specs}};
      delete legacyEdit.specs.originalDatasheet;
      assert.equal((await submitProduct(legacyEdit)).product.specs.originalDatasheet,sourceUrl);
      assert.equal(savedProduct.product.model,'');
      assert.equal(savedProduct.product.specs.specSheet.energy,'Depends on driver');
      assert.equal(savedProduct.product.specs.life,'On request');
      const removable={...bodyProduct,id:'product-removable',brand:'Example',model:'Fixture'};
      await saveVendorScheduleProduct({...invite,itemId:items[0].id,product:removable},vendor);
      const remove={...invite,itemId:items[0].id,deleteProductId:removable.id};
      await assert.rejects(saveVendorScheduleProduct(remove,{database,identity:{email:'other@example.test'}}),{statusCode:403});
      await assert.rejects(saveVendorScheduleProduct({...remove,itemId:items[1].id},vendor),{statusCode:404});
      assert.deepEqual(await saveVendorScheduleProduct(remove,vendor),{removed:true});
      assert.deepEqual(await saveVendorScheduleProduct(remove,vendor),{removed:true});
      assert.deepEqual((await getVendorSchedule(invite,vendor)).products.map(row=>row.product.id),[product.id]);
      const {rows:[retained]}=await pg.query('SELECT record FROM enlighten_operational.vendor_schedule_products WHERE invitation_id=$1 AND product_id=$2',[draft.id,removable.id]);
      assert.ok(retained.record.removedAt);
      assert.equal(retained.record.product.id,removable.id);
      await assert.rejects(saveVendorScheduleProduct({...invite,itemId:items[0].id,product:removable},vendor),{statusCode:409});
      await assert.rejects(saveVendorScheduleProduct({...invite,itemId:items[1].id,product},vendor),{statusCode:409});
      await assert.rejects(saveVendorScheduleProduct({...invite,itemId:items[0].id,unavailable:true},vendor),{statusCode:409});
      await saveVendorScheduleProduct({...invite,itemId:items[1].id,unavailable:true},vendor);
      assert.equal((await listVendorSchedules({projectId},studio)).products.length,0);
      assert.deepEqual(await submitVendorSchedule(invite,vendor),{status:'submitted'});
      await pg.query("UPDATE enlighten_operational.technical_documentation_chunks SET cells=jsonb_set(cells,'{base64}',to_jsonb($1::text))",
        [Buffer.from(JSON.stringify(data)).toString('base64')]);
      const submittedSchedule=await getVendorSchedule(invite,vendor);
      assert.equal(submittedSchedule.items[0].quantity,3);
      const studioSubmission=(await listVendorSchedules({projectId},studio)).invitations.find(row=>row.id===invite.invitationId);
      assert.deepEqual(studioSubmission.items,submittedSchedule.items);
      await assert.rejects(getVendorScheduleAiAccess(invite,{database,identity:{email:'other@example.test'}}),{statusCode:403});
      assert.deepEqual(await getVendorScheduleAiAccess(invite,vendor),{allowed:true});
      assert.equal((await uploadVendorScheduleAsset(upload,fileContext)).id,'test-file');
      assert.equal((await getVendorSchedule(invite,vendor)).status,'submitted');
      assert.equal((await listVendorProjectFittings({projectId},studio)).length,1);
      const revised=await saveVendorScheduleProduct({...invite,itemId:items[0].id,
        product:{...bodyProduct,brand:'Revised manufacturer'}},vendor);
      assert.equal(revised.product.brand,'Revised manufacturer');
      assert.equal((await getVendorSchedule(invite,vendor)).status,'revision');
      assert.equal((await listVendorProjectFittings({projectId},studio)).length,0);
      await assert.rejects(reviewVendorSchedule({...invite,projectId,status:'approved'},studio),{statusCode:409});
      assert.deepEqual(await submitVendorSchedule(invite,vendor),{status:'submitted'});
      assert.equal((await listVendorProjectFittings({projectId},studio)).length,1);
      await assert.rejects(reviewVendorSchedule({...invite,projectId,status:'approved'},outsider),{statusCode:403});
      const [submitted]=(await listVendorSchedules({projectId},studio)).products;
      const target={...invite,projectId,offerId:submitted.id};
      const cropUrl='https://drive.google.com/thumbnail?id=studio-cropped-image&sz=w1200';
      const fileRead={...studio,env:fileContext.env,files:{
        findFolders:async (_root,names)=>[{id:names[0].startsWith('Vendor datasheets')?'source-folder':'studio-folder'}],
        metadata:async id=>({id,name:id===sourceFileId?'original.pdf':'crop.jpg',mimeType:id===sourceFileId?'application/pdf':'image/jpeg',
          parents:[id===sourceFileId?'source-folder':'studio-folder']}),
        download:async id=>Buffer.from(id)
      }};
      assert.equal((await getVendorSpecAsset(target,fileRead)).name,'original.pdf');
      const studioFileInput={...target,name:'recovered-source.pdf',base64:Buffer.from('%PDF-Studio copy').toString('base64'),expectedVersion:''};
      let studioUploads=0;
      const studioFiles={
        getOrCreateFolder:async (root,name)=>{
          assert.equal(root,'isolated-root');
          assert.equal(name,'Studio vendor spec assets — '+projectId);
          return 'studio-folder';
        },
        upload:async (folder,file)=>{
          assert.equal(folder,'studio-folder');
          assert.equal(file.mimeType,'application/pdf');
          assert.equal(file.bytes.toString(),'%PDF-Studio copy');
          studioUploads++;
          return {id:'studio-recovered-copy'};
        },
      };
      const studioSourceContext={...studio,env:fileContext.env,files:studioFiles};
      await assert.rejects(saveStudioOfferDatasheet(studioFileInput,{...studioSourceContext,user:outsider.user}),{statusCode:403});
      await assert.rejects(saveStudioOfferDatasheet({...studioFileInput,offerId:'unrelated-offer'},studioSourceContext),{statusCode:404});
      const studioSource=await saveStudioOfferDatasheet(studioFileInput,studioSourceContext);
      assert.equal(studioSource.url,'https://drive.google.com/file/d/studio-recovered-copy/view');
      assert.deepEqual((await listVendorSchedules({projectId},studio)).products[0].studioDatasheet,studioSource);
      assert.equal((await listVendorSchedules({projectId},{...studio,studioReview:false})).products[0].studioDatasheet,undefined);
      assert.equal((await getVendorSchedule(invite,vendor)).products[0].studioDatasheet,undefined);
      await assert.rejects(saveStudioOfferDatasheet(studioFileInput,studioSourceContext),{statusCode:409});
      assert.equal(studioUploads,1);
      const studioCopy=await getVendorSpecAsset({...target,slot:'studioDatasheet'},{...fileRead,files:{...fileRead.files,
        metadata:async id=>({id,name:studioSource.name,mimeType:'application/pdf',parents:['studio-folder']})
      }});
      assert.equal(studioCopy.name,studioSource.name);
      assert.equal(studioCopy.base64,Buffer.from('studio-recovered-copy').toString('base64'));

      const offerFileContext={...fileRead,identity:vendor.identity};
      assert.equal((await getVendorOfferDatasheet(target,offerFileContext)).base64,Buffer.from(sourceFileId).toString('base64'));
      await assert.rejects(getVendorOfferDatasheet(target,{...offerFileContext,identity:{email:'wrong@example.test'}}),{statusCode:403});
      await assert.rejects(getVendorOfferDatasheet({...target,offerId:'another-offer'},offerFileContext),{statusCode:404});
      await assert.rejects(getVendorOfferDatasheet(target,{
        ...offerFileContext,clock:()=>Date.parse(draft.expires)+1
      }),{statusCode:403});

      await assert.rejects(getVendorSpecAsset(target,{...fileRead,user:outsider.user}),{statusCode:403});
      await assert.rejects(getVendorSpecAsset({...target,offerId:'another-offer'},fileRead),{statusCode:404});
      await assert.rejects(getVendorSpecAsset(target,{...fileRead,files:{...fileRead.files,metadata:async()=>({mimeType:'application/pdf',parents:['another-invitation']})}}),{statusCode:404});
      await assert.rejects(getVendorSpecAsset({...target,slot:'imageUrl'},fileRead),{statusCode:404});
      const update={...target,action:'saveStudioSpec',source:submitted.reviewSource,expectedVersion:'',
        product:{...submitted.product,brand:'Studio correction',imageUrl:cropUrl,specs:{...submitted.product.specs,datasheet:'https://example.test/replacement.pdf'}}};
      await assert.rejects(reviewVendorSchedule(update,outsider),{statusCode:403});
      const correction=await reviewVendorSchedule(update,studio);
      assert.equal(correction.product.specs.originalDatasheet,sourceUrl);
      assert.equal(correction.product.specs.datasheet,'https://example.test/manufacturer.pdf');
      assert.equal(correction.product.imageUrl,cropUrl);
      assert.equal((await getVendorSpecAsset({...target,slot:'imageUrl'},fileRead)).mimeType,'image/jpeg');
      assert.equal((await listVendorSchedules({projectId},studio)).products[0].studioProduct.brand,'Studio correction');
      assert.equal((await getVendorSchedule(invite,vendor)).products[0].product.brand,'Revised manufacturer');
      await assert.rejects(reviewVendorSchedule(update,studio),{statusCode:409});
      const marks=[{id:'12345678-1234-4234-8234-123456789abc',kind:'rectangle',points:[[200,300],[650,800]],comment:'Confirm wattage'}];
      const markup={...target,action:'saveAnnotations',source:submitted.reviewSource,expectedVersion:'',marks};
      await assert.rejects(reviewVendorSchedule(markup,outsider),{statusCode:403});
      await assert.rejects(reviewVendorSchedule({...markup,source:'outdated'},studio),{statusCode:409});
      await assert.rejects(reviewVendorSchedule({...markup,marks:[{...marks[0],points:[[-1,0],[200,300]]}]},studio),{statusCode:400});
      await assert.rejects(reviewVendorSchedule(markup,{...studio,studioReview:false}),{statusCode:403});
      const annotated=await reviewVendorSchedule(markup,studio);
      const clientOffers=await listVendorSchedules({projectId},{...studio,studioReview:false});
      assert.equal(clientOffers.products[0].annotations,undefined);
      assert.equal(clientOffers.products[0].studioProduct,undefined);
      assert.deepEqual(annotated.marks,[{...marks[0],canEditComment:true,canRemoveMark:true}]);
      const otherStudio={...studio,user:{...studio.user,userId:'other-reviewer'}};
      assert.equal((await listVendorSchedules({projectId},otherStudio)).products[0].annotations[0].canEditComment,false);
      const removeComment={...target,action:'removeAnnotationComment',source:markup.source,expectedVersion:annotated.version,markId:marks[0].id};
      await assert.rejects(reviewVendorSchedule(removeComment,otherStudio),{statusCode:403});
      await assert.rejects(reviewVendorSchedule({...markup,expectedVersion:annotated.version,marks:[]},otherStudio),{statusCode:403});
      await assert.rejects(reviewVendorSchedule({...markup,expectedVersion:annotated.version,marks:[{...marks[0],comment:'Other edit',commentAuthor:'studio'}]},otherStudio),{statusCode:403});
      const kept=await reviewVendorSchedule({...markup,expectedVersion:annotated.version},otherStudio);
      assert.equal(kept.marks[0].canEditComment,false);
      await assert.rejects(reviewVendorSchedule(markup,studio),{statusCode:409});
      const visibleNow=await getVendorSchedule(invite,vendor);
      assert.deepEqual(visibleNow.markedSheets[0].marks,marks);
      assert.equal(visibleNow.products[0].annotations[0].canEditComment,false);
      await reviewVendorSchedule({...invite,projectId,status:'revision',feedback:'Confirm wattage'},studio);
      const revision=await getVendorSchedule(invite,vendor);
      assert.equal(revision.feedback,'Confirm wattage');
      assert.deepEqual(revision.markedSheets[0].marks,marks);
      assert.equal(revision.markedSheets[0].product.brand,'Revised manufacturer');
      assert.equal(revision.markedSheets[0].studioDatasheet,undefined);
      assert.deepEqual((await listVendorSchedules({projectId},studio)).products[0].studioDatasheet,studioSource);

      assert.equal((await listVendorSchedules({projectId},studio)).products[0].studioProduct.brand,'Studio correction');
      await submitVendorSchedule(invite,vendor);
      await reviewVendorSchedule({...invite,projectId,status:'approved'},studio);
      const cleared=await reviewVendorSchedule({...removeComment,expectedVersion:''},studio);
      assert.deepEqual(cleared.marks,[{...marks[0],comment:'',canEditComment:false,canRemoveMark:true}]);
      assert.deepEqual((await getVendorSchedule(invite,vendor)).markedSheets[0].marks,[{...marks[0],comment:''}]);
      const removeMark={...removeComment,action:'removeAnnotationMark',expectedVersion:''};
      await assert.rejects(reviewVendorSchedule(removeMark,otherStudio),{statusCode:403});
      assert.deepEqual((await reviewVendorSchedule(removeMark,studio)).marks,[]);
      assert.deepEqual((await getVendorSchedule(invite,vendor)).markedSheets,[]);
      const removeSource={...target,action:'removeStudioDatasheet',expectedVersion:studioSource.version};
      await assert.rejects(reviewVendorSchedule(removeSource,{...studio,studioReview:false}),{statusCode:403});
      await assert.rejects(reviewVendorSchedule({...removeSource,expectedVersion:'old'},studio),{statusCode:409});
      await reviewVendorSchedule(removeSource,studio);
      assert.equal((await listVendorSchedules({projectId},studio)).products[0].studioDatasheet,undefined);
      assert.equal((await getVendorSpecAsset(target,fileRead)).name,'original.pdf');
      await assert.rejects(getVendorSpecAsset({...target,slot:'studioDatasheet'},fileRead),{statusCode:404});
      await assert.rejects(getVendorScheduleAiAccess(invite,vendor),{statusCode:409});
      await assert.rejects(uploadVendorScheduleAsset(upload,fileContext),{statusCode:409});
      await reviewVendorSchedule({...invite,projectId,action:'revoke'},studio);
      const revoked=(await listVendorSchedules({projectId},studio)).invitations.find(row=>row.id===draft.id);
      assert.ok(revoked.accessRevokedAt);
      assert.equal(revoked.archivedAt,null);
      await assert.rejects(getVendorSchedule(invite,vendor),{statusCode:403});
      await reviewVendorSchedule({...invite,projectId,action:'archive'},studio);
      await reviewVendorSchedule({...invite,projectId,action:'archive'},studio);
      const archived=(await listVendorSchedules({projectId},studio)).invitations.find(row=>row.id===draft.id);
      assert.ok(archived.archivedAt);
      assert.deepEqual(archived.accessRevokedAt,revoked.accessRevokedAt);
      assert.equal(archived.status,'approved');
      assert.equal((await listVendorSchedules({projectId},studio)).products.length,1);
      assert.deepEqual(await getPartnerInvitations({},vendor),[]);
      // The legacy status action remains available for other, unarchived invitations.
      const another=await createVendorSchedule(input,studio);
      await reviewVendorSchedule({invitationId:another.id,projectId,status:'revoked'},studio);
      assert.deepEqual(await getPartnerInvitations({},vendor),[]);
      await assert.rejects(getVendorSchedule(invite,vendor),{statusCode:403});
      assert.equal((await listVendorProjectFittings({projectId},studio)).length,1);
      // Reproduce an installation that has not applied the invitation controls migration.
      await pg.exec('ALTER TABLE enlighten_operational.vendor_schedule_invitations DROP COLUMN access_revoked_at, DROP COLUMN archived_at');
      for(const action of ['revoke','archive']){
        await assert.rejects(reviewVendorSchedule({invitationId:another.id,projectId,action},studio),
          {statusCode:503,message:/require the vendor invitation database update/});
      }
    } finally {await pg.close();}
  });

test('the invited vendor and Studio share current marks with author and version checks',async()=>{
 const id='12345678-1234-4234-8234-123456789abc',itemId='D1|pcs',offerId=id+'-product-1';
 const record={id:offerId,invitationId:id,itemId,product:{id:'product-1',model:'Sample'}};
 const row={id,project_id:'P',email:'supplier@example.test',status:'submitted',expires:'2099-01-01',
  items:[{id:itemId,code:'D1'}],unavailable:[],spec_sheet_review:{corrections:{[offerId]:{product:{brand:'Studio only'}}}}};
 const source='source-a';
 const tx={
  rows:async (sql,args)=>{
   if(sql.includes('offer.record')&&args?.length===3)return args[2]===offerId?[{record,source}]:[];
   if(sql.includes('vendor_schedule_invitations'))return [structuredClone(row)];
   if(sql.includes('technical_documentation')||sql.includes('product_assessments'))return [];
   if(sql.includes('vendor_schedule_products')){
    if(args?.length===3)return args[1]===itemId&&args[2]===offerId?[{record}]:[];
    if(sql.includes(' AS source'))assert.match(sql,/record - 'accessories'/);
    return args?.length===2&&args[1]!==offerId?[]:[{record,source}];
   }
   if(sql.includes('operational.projects'))return [{name:'Sample project'}];
   throw Error(sql);
  },
  query:async(sql,args)=>{
   if(sql.includes("jsonb_set(record,'{accessories}'")){
    record.accessories=JSON.parse(args[3]);
    return;
   }
   if(sql.includes('SET status=$2')){
    row.status=args[1];
    return;
   }
   assert.match(sql,/SET spec_sheet_review/);
   row.spec_sheet_review=JSON.parse(args[1]);
  }
 };
 const database={transaction:run=>run(tx)};
 const vendor={database,identity:{email:'supplier@example.test'}};
 const outsider={database,identity:{email:'other@example.test'}};
 const studio={database,user:{authorized:true,active:true,appAccess:'Admin',userId:'E1'}};
 const studioMark={id,kind:'rectangle',points:[[200,300],[700,800]],comment:'Check lens'};
 const vendorMark={...studioMark,id:'22345678-1234-4234-8234-123456789abc',comment:'Confirmed'};
 const target={invitationId:id,offerId,source};
 const studioSave={...target,projectId:'P',action:'saveAnnotations'};
 const first=await reviewVendorSchedule({...studioSave,expectedVersion:'',marks:[studioMark]},studio);
 const visible=await getVendorSchedule({invitationId:id},vendor);
 assert.equal(visible.products[0].annotations[0].comment,'Check lens');
 assert.equal(visible.products[0].annotations[0].canEditComment,false);
 assert.equal(visible.products[0].studioProduct,undefined);
 assert.equal(visible.markedSheets[0].current,true);
 await assert.rejects(getVendorSchedule({invitationId:id},outsider),{statusCode:403});
 await assert.rejects(saveVendorSpecAnnotations({...target,expectedVersion:first.version,marks:[studioMark]},outsider),{statusCode:403});
 await assert.rejects(saveVendorSpecAnnotations({...target,offerId:id+'-product-99',expectedVersion:first.version,marks:[]},vendor),{statusCode:409});
 await assert.rejects(saveVendorSpecAnnotations({...target,expectedVersion:first.version,marks:[]},vendor),{statusCode:403});
 await assert.rejects(saveVendorSpecAnnotations({...target,expectedVersion:'',marks:[studioMark,vendorMark]},vendor),{statusCode:409});
 const response=await saveVendorSpecAnnotations({...target,expectedVersion:first.version,marks:[studioMark,vendorMark]},vendor);
 assert.deepEqual(response.marks.map(mark=>mark.canEditComment),[false,true]);
 const accessoryFileId='accessory-image-id';
 const imageUrl='https://drive.google.com/thumbnail?id='+accessoryFileId+'&sz=w1200';
 const drawingFileId='accessory-drawing-id';
 const drawingUrl='https://drive.google.com/file/d/'+drawingFileId+'/view';
 const accessories=[{name:'Suspension Mount Kit',article:'SMK-1',quantity:12,unit:'pcs',imageUrl,drawingUrl}];
 const imageFolderName='Vendor accessory images — '+id;
 const files={
  findFolders:async (_root,names)=>{assert.deepEqual(names,[imageFolderName]);return [{id:'image-folder'}];},
  metadata:async fileId=>{
   assert.ok([accessoryFileId,drawingFileId].includes(fileId));
   return {parents:['image-folder'],...(fileId===accessoryFileId?{mimeType:'image/png',name:'photo.png'}:{mimeType:'application/pdf',name:'cutout.pdf'})};
  },
  download:async fileId=>Buffer.from(fileId===accessoryFileId?'photo':'drawing'),
  getOrCreateFolder:async (_root,name)=>{assert.equal(name,imageFolderName);return 'image-folder';},
  upload:async (folder,input)=>{
   assert.equal(folder,'image-folder');
   assert.ok(['image/png','application/pdf'].includes(input.mimeType));
   return {id:input.mimeType==='image/png'?accessoryFileId:drawingFileId};
  },
  addViewer:async (_fileId,email)=>assert.equal(email,row.email),
 };
 const driveContext={files,env:{PROJECTS_DRIVE_ROOT_FOLDER_ID:'root'}};
 const imageRequest={invitationId:id,name:'photo.png',base64:'cGhvdG8=',accessoryImage:true};
 await assert.rejects(uploadVendorScheduleAsset({...imageRequest,name:'photo.pdf'},{...vendor,...driveContext}),{statusCode:400});
 assert.equal((await uploadVendorScheduleAsset(imageRequest,{...vendor,...driveContext})).url,imageUrl);
 const drawingRequest={invitationId:id,name:'cutout.pdf',base64:'ZHJhd2luZw==',accessoryDrawing:true};
 assert.equal((await uploadVendorScheduleAsset(drawingRequest,{...vendor,...driveContext})).url,drawingUrl);
 await assert.rejects(uploadVendorScheduleAsset({...drawingRequest,name:'cutout.ies'},{...vendor,...driveContext}),{statusCode:400});
 const accessorySave={...target,itemId,accessories,expectedAccessories:[]};
 await assert.rejects(saveVendorScheduleProduct(accessorySave,outsider),{statusCode:403});
 await assert.rejects(saveVendorScheduleProduct({...accessorySave,offerId:id+'-product-2'},vendor),{statusCode:404});
 await assert.rejects(saveVendorScheduleProduct({...accessorySave,accessories:[{...accessories[0],quantity:0}]},vendor),{statusCode:400});
 assert.deepEqual(await saveVendorScheduleProduct(accessorySave,vendor),{accessories,status:'revision'});
 await assert.rejects(saveVendorScheduleProduct(accessorySave,vendor),{statusCode:409});
 await assert.rejects(saveVendorScheduleProduct({...accessorySave,accessories:[{...accessories[0],imageUrl:'https://example.com/photo.png'}]},vendor),{statusCode:400});
 const asset={invitationId:id,offerId,accessoryFileId};
 const imageResponse={name:'photo.png',mimeType:'image/png',base64:'cGhvdG8='};
 assert.deepEqual(await getVendorOfferDatasheet(asset,{...vendor,...driveContext}),imageResponse);
 assert.deepEqual(await getVendorSpecAsset({...asset,projectId:'P'},{...studio,...driveContext}),imageResponse);
 const drawing={...asset,accessoryFileId:drawingFileId};
 const drawingResponse={name:'cutout.pdf',mimeType:'application/pdf',base64:'ZHJhd2luZw=='};
 assert.deepEqual(await getVendorOfferDatasheet(drawing,{...vendor,...driveContext}),drawingResponse);
 assert.deepEqual(await getVendorSpecAsset({...drawing,projectId:'P'},{...studio,...driveContext}),drawingResponse);
 await assert.rejects(getVendorOfferDatasheet({...asset,accessoryFileId:'different-image-id'},{...vendor,...driveContext}),{statusCode:404});
 await assert.rejects(getVendorOfferDatasheet(asset,{...outsider,...driveContext}),{statusCode:403});
 const vendorView=await getVendorSchedule({invitationId:id},vendor);
 assert.equal(vendorView.products.length,1);
 assert.deepEqual(vendorView.products[0].accessories,accessories);
 assert.equal(vendorView.products[0].reviewSource,source);
 assert.equal(vendorView.products[0].annotationVersion,response.version);
 const studioView=await listVendorSchedules({projectId:'P'},studio);
 assert.deepEqual(studioView.products[0].accessories,accessories);
 assert.deepEqual(studioView.products[0].annotations.map(mark=>[mark.comment,mark.canEditComment]),[['Check lens',true],['Confirmed',false]]);
 row.status='approved';
 assert.equal((await getVendorSchedule({invitationId:id},vendor)).products[0].annotations.length,2);
 await assert.rejects(saveVendorSpecAnnotations({...target,expectedVersion:response.version,marks:[]},vendor),{statusCode:409});
 await assert.rejects(saveVendorScheduleProduct({...accessorySave,expectedAccessories:accessories,accessories:[]},vendor),{statusCode:409});
});
