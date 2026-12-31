import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {assistantAction,latestSheet} from '../server/assistant-action.js';
const sheets=['Layout R2.pdf','Layout R10.pdf'].map((name,i)=>({name,id:'example-file-'+i,size:'450',modifiedTime:'2026-03-01',parents:['output'],mimeType:'application/pdf'}));
test('latest revision respects sheet boundaries',()=>{
 assert.deepEqual(latestSheet(sheets),[sheets[1]]);
 assert.equal(latestSheet([...sheets,{name:'Kitchen R20.pdf'}]).length,3);
});
test('signed drawing workflow with real completion and simulated Drive',{skip:!process.env.ENLIGHTEN_TEST_PGLITE_MODULE},async()=>{
 const {PGlite}=await import(process.env.ENLIGHTEN_TEST_PGLITE_MODULE);
 const pg=new PGlite();
 try{
 const migrations=new URL('../supabase/migrations/',import.meta.url);
 await pg.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;');
 for(const file of (await readdir(migrations)).filter(n=>n.endsWith('.sql')).sort())await pg.exec(await readFile(new URL(file,migrations),'utf8'));
 const rows=async(sql,args)=>(await pg.query(sql,args)).rows;
 const database={rows,transaction:fn=>pg.transaction(tx=>fn({query:tx.query.bind(tx),rows:async(sql,args)=>(await tx.query(sql,args)).rows}))};
 const user={appAccess:'Admin',userId:'admin',active:true,authorized:true,name:'Test'};
 const env={SUPABASE_WIH_WRITES:'1',ENLIGHTEN_PROXY_SECRET:'test',PROJECTS_DRIVE_ROOT_FOLDER_ID:'root'};
 const files={metadata:async()=>({}),within:async()=>true,findFolders:async()=>[{id:'output',name:'Output'}],children:async()=>({files:sheets})};
 const put=(table,c)=>pg.query('INSERT INTO enlighten_operational.'+table+'(cells) VALUES ($1::jsonb)',[JSON.stringify(c)]);
 const task={projectId:'p',designTaskId:'T1',taskType:'Concept',status:'Not Started',assigneeUserId:'admin'};
 await put('projects',{projectId:'p',projectName:'Bangalore',driveFolderId:'project'});
 await put('design_tasks',task);await put('wih',{...task,wihId:'W1'});
 const ctx={database,user,files,env,parse:async()=>({project:'Bengaluru',task:'Concept',action:'attachAndComplete',latest:true})};
 const request={command:'review',message:'attach latest and finish'};
 const review=await assistantAction(request,ctx);
 assert.match(review.drawing,/R10/);
 const confirm={command:'confirm',token:review.token};
 const count=async()=> (await rows('select * from enlighten_operational.files')).length;
 assert.equal(await count(),0);
 await assert.rejects(assistantAction({...confirm,token:review.token+'x'},ctx),/Invalid review/);
 await assert.rejects(assistantAction(confirm,{...ctx,user:{...user,userId:'other'}}),/expired/);
 sheets[1].size='500';
 await assert.rejects(assistantAction(confirm,ctx),/changed/);
 sheets[1].size='450';
 await pg.exec("alter table enlighten_operational.design_tasks add constraint failtest check (cells->>'status'<>'Completed')");
 await assert.rejects(assistantAction(confirm,ctx),/failtest/);
 assert.equal(await count(),0);
 await pg.exec("alter table enlighten_operational.design_tasks drop constraint failtest");
 assert.equal((await assistantAction(confirm,ctx)).done,true);
 await assert.rejects(assistantAction(confirm,ctx),/Already completed/);
 assert.equal(await count(),1);
 assert.equal((await rows('select cells from enlighten_operational.design_tasks'))[0].cells.status,'Completed');
 }finally{await pg.close()}
});
