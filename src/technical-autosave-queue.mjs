export function createTechnicalAutosaveQueue(read, onResult){
 let completed,failed,running;
 const pending=()=> {
  const edit=read();
  return edit.dirty&&edit.change!==completed;
 };

 function flush(retry=false){
  if(running)return running;
  const edit=read();
  if(!pending())return Promise.resolve(true);
  if(!edit.ready||(!retry&&edit.change===failed))return Promise.resolve(false);

  running=Promise.resolve().then(edit.save).catch(()=>false).then(result=>{
   if(result){
    completed=edit.change;
    failed=undefined;
   }else failed=edit.change;
   onResult(!result);
   return Boolean(result);
  }).finally(()=>{running=null;});
  return running;
 }

 async function finish(){
  while(pending()||running){
   if(!await flush())return false;
   // Let React apply the completed write before reading a newer edit.
   if(pending()&&!read().ready)await new Promise(resolve=>setTimeout(resolve,0));
  }
  return true;
 }
 return {pending,flush,finish};
}
