import {db} from './supabase-db.js';
import {readAccountsJournal,readAccountsChart,insertJournal} from './accounts-journal.js';
import {requireAccounts} from './permissions.js';
import {makeCoordinator,ledgerSnapshot} from './intercompany/coordinator.mjs';
import {config,makePeer} from './intercompany/oidc.mjs';
import {sqlOperationStore} from './intercompany/sql-store.mjs';
const deny=()=>Object.assign(Error('Cross-company posting is unavailable.'),{statusCode:503});
export function createEnlightenService(c,req,database=db){
 if(process.env.VERCEL_ENV!=='production'||process.env.SUPABASE_ACCOUNTS_BACKFILL_VERIFIED!=='1'||process.env.SUPABASE_DIRECT_OPERATIONAL_WRITES!=='1')throw deny();
 const adapter={atomic:(work,{readOnly=false}={})=>database.transaction(async tx=>{
  if(!readOnly)await tx.query('LOCK TABLE enlighten_operational.accounts_journal IN SHARE ROW EXCLUSIVE MODE');
  const state=await readAccountsJournal(tx);
  if(state.warnings.length)throw Object.assign(Error('Review unreadable journal records before linked posting.'),{statusCode:409});
  const chart=await readAccountsChart(tx);
  const store=sqlOperationStore(tx,'enlighten_operational');
  const appendMany=async rows=>{if(rows.some(r=>state.entries.has(r.id))||new Set(rows.map(r=>r.id)).size!==rows.length)throw Object.assign(Error('Linked journal ID already exists.'),{statusCode:409});await insertJournal(tx,rows);};
  return work({...store,snapshot:()=>ledgerSnapshot('Enlighten',chart),records:()=>state.records,
   appendMany,append:r=>appendMany([r])});
 },{readOnly})};
 return makeCoordinator({company:'Enlighten',adapter,peer:req?makePeer(c,req):null,cutover:c.cutover});
}
export async function enlightenIntercompanyAction(p,{user},req){
 requireAccounts(user,{write:true});
 const c=config('Enlighten'),service=createEnlightenService(c,req);
 const action=p?.action, actor=user.email;
 if(action==='charts')return service.charts();
 if(action==='list')return service.list(actor);
 if(action==='preview')return service.preview(p.draft,actor);
 if(action==='submit')return service.submit(p.draft,p.fingerprint,actor);
 if(action==='statementPreview')return service.statementPreview(p.input,actor);
 if(action==='statementSubmit')return service.statementSubmit(p.input,p.fingerprint,actor);
 if(action==='retry')return service.retry(p.id,actor);
 throw Object.assign(Error('Unknown linked payment action.'),{statusCode:400});
}
