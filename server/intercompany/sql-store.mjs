// Private schemas only; no browser DB or user-supplied identifiers.
export function sqlOperationStore(tx,schema){
 if(!['retina_inventory','retina_synthetic_uat','enlighten_operational'].includes(schema))throw Error('Invalid journal schema.');
 const table=schema+'.intercompany_operations';
 const op=r=>r?{id:r.operation_id,role:r.leg_role,status:r.status,plan:r.plan,actor:r.actor,ref:r.reference_key}:null;
 return {
  async op(id){if(typeof id!=='string'||id.length>80)return null;return op((await tx.query('SELECT * FROM '+table+' WHERE operation_id=$1',[id])).rows[0])},
  async byReference(ref,payer){return op((await tx.query('SELECT * FROM '+table+' WHERE reference_key=$1 AND payer=$2',[ref,payer])).rows[0])},
  async save(item){await tx.query('INSERT INTO '+table+' (operation_id,leg_role,status,plan,actor,reference_key,payer,fingerprint) VALUES($1,$2,$3,$4::jsonb,$5,$6,$7,$8)',[item.id,item.role,item.status,JSON.stringify(item.plan),item.actor,item.ref,item.plan.payer,item.plan.fingerprint])},
  async complete(id){const r=await tx.query('UPDATE '+table+' SET status=\'complete\',updated_at=clock_timestamp() WHERE operation_id=$1 AND leg_role=\'payer\'',[id]);if(r.rowCount!==1)throw Error('Operation not found.')},
  async list(actor){return (await tx.query('SELECT * FROM '+table+' WHERE actor=$1 AND leg_role=\'payer\' ORDER BY created_at DESC LIMIT 100',[actor])).rows.map(op)}
 };
}
