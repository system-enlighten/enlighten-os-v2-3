import {db} from './supabase-db.js';
import {isSystemAdmin,requireStudio} from './permissions.js';

const table='enlighten_operational.company_notices';
const fail=(message,statusCode=400)=>Object.assign(new Error(message),{statusCode});
const validDate=value=>typeof value==='string'&&/^20\d{2}-\d{2}-\d{2}$/.test(value)&&
  Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;

export async function companyNotices(payload,{user,database=db,allowWrites=false}){
  requireStudio(user);
  const publish=payload.action==='publish';
  if(!publish&&payload.action!=='list')throw fail('Choose a notice action.');
  const hrEditor=(isSystemAdmin(user)||user.departmentKey==='hr')&&String(user.appAccess).toLowerCase()!=='viewer';
  if(publish&&!hrEditor)throw fail('Only HR editors can publish company notices.',403);
  if(publish&&!allowWrites)throw fail('Notice publication is unavailable in this environment.',503);

  const title=typeof payload.title==='string'?payload.title.trim():'';
  const body=typeof payload.body==='string'?payload.body.trim():'';
  const {id,effectiveOn,showOfficePolicy}=payload;
  const due=payload.actionDueOn||null;
  if(publish&&(!/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(String(id))||
    !title||title.length>140||!body||body.length>4000||!validDate(effectiveOn)||
    due&&(!validDate(due)||due<effectiveOn)||typeof showOfficePolicy!=='boolean')){
    throw fail('Enter a title, notice, effective date and a valid optional action deadline.');
  }

  return database.transaction(async tx=>{
    const [schema]=await tx.rows('SELECT to_regclass($1)::text AS relation',[table]);
    if(!schema?.relation){
      if(publish)throw fail('Apply the Company Notices database update before publishing.',503);
      return {items:[],canPublish:false,setupRequired:true};
    }
    if(publish){
      await tx.query(`INSERT INTO ${table} (id,title,body,effective_on,action_due_on,show_office_policy,published_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO NOTHING`,
      [id,title,body,effectiveOn,due,showOfficePolicy,user.userId]);
    }
    const items=await tx.rows(`SELECT id,title,body,effective_on::text AS "effectiveOn",action_due_on::text AS "actionDueOn",
      show_office_policy AS "showOfficePolicy",
      COALESCE(action_due_on >= (now() AT TIME ZONE 'Asia/Kolkata')::date,false) AS pinned
      FROM ${table} ORDER BY pinned DESC,
        CASE WHEN action_due_on >= (now() AT TIME ZONE 'Asia/Kolkata')::date THEN action_due_on END ASC NULLS LAST,
        published_at DESC,id`);
    return {items,canPublish:allowWrites&&hrEditor};
  },{readOnly:!publish});
}
