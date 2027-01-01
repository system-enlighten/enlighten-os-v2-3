import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {marketingLibrary} from '../server/marketing-library.js';
test('Private library enforces individual releases, identity, revocation and stale updates',{skip:!process.env.ENLIGHTEN_TEST_PGLITE_MODULE},async()=>{
 const {PGlite}=await import(process.env.ENLIGHTEN_TEST_PGLITE_MODULE);
 const pg=new PGlite();
 try{
  await pg.exec('CREATE SCHEMA enlighten_operational;CREATE ROLE anon; CREATE ROLE authenticated;');
  await pg.exec(await readFile(new URL('../supabase/migrations/202701010044_marketing_library.sql',import.meta.url),'utf8'));
  await pg.exec("INSERT INTO enlighten_operational.marketing_library(id,title,filename,pdf,member_id,member_name,member_email) SELECT n::text,'Guide','sample.pdf','demo','m','Example','m@example.com' FROM generate_series(1,2) AS n");
  await pg.exec(await readFile(new URL('../supabase/migrations/202701020046_marketing_library_covers.sql',import.meta.url),'utf8'));
  await pg.exec("UPDATE enlighten_operational.marketing_library SET cover_png=convert_to('cover'||id,'UTF8')");
  const database={transaction:f=>pg.transaction(tx=>f({rows:async(s,v)=>(await tx.query(s,v)).rows}))};
  const user={active:true,authorized:true,appAccess:'User',email:'m@example.com',userId:'m',departmentKey:'marketing'};
  const member={database,user},admin={database,user:{...user,email:'system.enlighten@gmail.com',appAccess:'Admin',userId:'a'}};
  const read=marketingLibrary(false),write=marketingLibrary(true),p={id:'1',version:0,shared:true};
  assert.equal((await read({},admin)).documents.length,2);
  assert.equal((await read({},member)).documents.length,0);
  await assert.rejects(write(p,member),{statusCode:403});
  await assert.rejects(read(p,member),{statusCode:404});
  await write(p,admin);
  await assert.rejects(write(p,admin),{statusCode:409});
  const visible=(await read({},member)).documents;
  assert.equal(visible.length,1);
  assert.equal(Buffer.from(visible[0].cover,'base64').toString(),'cover1');
  assert.equal(visible[0].member_email,undefined);
  assert.equal((await read(p,member)).content,'ZGVtbw==');
  for(const patch of [{email:'x@example.com'},{userId:'x'},{departmentKey:'sales'}])
   await assert.rejects(read(p,{database,user:{...user,...patch}}));
  await assert.rejects(read({id:'2'},member),{statusCode:404});
  await write({...p,version:1,shared:false},admin);
  assert.equal((await read({},member)).documents.length,0);
  await assert.rejects(read(p,member),{statusCode:404});
 }finally{await pg.close()}
});
