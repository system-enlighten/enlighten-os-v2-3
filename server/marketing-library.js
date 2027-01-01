import {db} from './supabase-db.js';
import {requireStudio,isSystemAdmin} from './permissions.js';
import {failure} from './project-write-storage.js';

const table='enlighten_operational.marketing_library';
export function marketingLibrary(write){
 return async (p,{user,database=db})=>{
  requireStudio(user);
  const admin=isSystemAdmin(user);
  if(!admin&&(write||user.departmentKey!=='marketing'||!user.userId||!user.email))
   throw failure('Marketing document access denied.',403);
  const where=admin?'TRUE':'shared AND member_id=$1 AND member_email=$2';
  const args=admin?[]:[String(user.userId),user.email.trim().toLowerCase()];
  return database.transaction(async tx=>{
   if(write){
    if(typeof p.shared!=='boolean'||!Number.isInteger(p.version)||typeof p.id!=='string')
     throw failure('Select a document and confirm access.');
    const changed=await tx.rows(`UPDATE ${table} SET shared=$1,version=version+1,changed_at=now(),changed_by=$2
      WHERE id=$3 AND version=$4 RETURNING id`,[p.shared,user.userId,p.id,p.version]);
    if(!changed.length)throw failure('Access changed. Refresh before trying again.',409);
   }else if(p.id!==undefined){
    const [file]=await tx.rows(`SELECT filename,encode(pdf,'base64') AS content FROM ${table} WHERE ${where} AND id=$${args.length+1}`,[...args,p.id]);
    if(!file)throw failure('This document is unavailable.',404);
    return file;
   }
   const documents=await tx.rows(`SELECT id,title,filename,encode(cover_png,'base64') AS cover${admin?',member_name,member_email,version,shared,changed_at':''}
    FROM ${table} WHERE ${where} ORDER BY id`,args);
   return {admin,documents};
  },{readOnly:!write});
 };
}
