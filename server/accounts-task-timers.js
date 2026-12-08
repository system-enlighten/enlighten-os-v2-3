const table='enlighten_operational.accounts_recurring_tasks';

export async function accountsTimersReady(tx){
  const [row]=await tx.rows(`SELECT EXISTS (
    SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass($1)
    AND attname='timer_started_at' AND NOT attisdropped
  ) AS ready`,[table]);
  return Boolean(row?.ready);
}

export async function stopAccountsTimers(tx,{ownerId,taskId,at,status='Paused'}){
  await tx.query(`UPDATE ${table}
    SET worked_seconds=worked_seconds+greatest(0,floor(extract(epoch FROM ($2::timestamptz-timer_started_at))))::int,
        timer_started_at=NULL,status=$3
    WHERE owner_id=$1 AND status='In Progress' AND ($4::text IS NULL OR id=$4)`,
  [ownerId,at,status,taskId||null]);
}
