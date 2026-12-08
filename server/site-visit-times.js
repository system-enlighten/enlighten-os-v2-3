import {actor,failure,insertRecord,nextEntityId,text,updateRecord} from './project-write-storage.js';

const time=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
export function manualSiteVisitTimes(day,input,now=Date.now()){
  const inTime=text(input?.in),outTime=text(input?.out);
  if(!inTime&&!outTime)return null;
  if(!time.test(inTime)||!time.test(outTime)||!/^\d{4}-\d{2}-\d{2}$/.test(day)){
    throw failure('Enter both actual site times in IST.');
  }
  const start=Date.parse(day+'T'+inTime+':00+05:30'),end=Date.parse(day+'T'+outTime+':00+05:30');
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start||end>now){
    throw failure('Enter actual site times on the visit date. Check-out must be after check-in and cannot be in the future.');
  }
  return {checkInAt:new Date(start).toISOString(),checkOutAt:new Date(end).toISOString()};
}

export async function saveManualSiteVisitTimes(tx,{projectId,meetingId='',visitId='',day,sessionDay=day,title,mom='',punchId=''},times,user,employee=user){
  const uid=String(employee.userId||'');
  if(!uid||!times||(!meetingId&&!visitId&&!punchId))throw failure('Choose a site visit to record your times.');
  const key=JSON.stringify([projectId,uid,meetingId||visitId||punchId]);
  await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['manual-site-times:'+key]);
  if(!punchId&&meetingId){
    const sessionKey=JSON.stringify([uid,sessionDay,projectId,'meeting:'+meetingId]);
    const [session]=await tx.rows(`SELECT cells FROM enlighten_operational.home_agenda_sessions
      WHERE cells->>'key'=$1 AND cells->>'userId'=$2 LIMIT 1`,[sessionKey,uid]);
    punchId=session?.cells.punchId||'';
  }
  const found=await tx.rows(`SELECT record_id,cells FROM enlighten_operational.site_punch_ins
    WHERE cells->>'projectId'=$1 AND cells->>'userId'=$2 AND
      (($3<>'' AND cells->>'punchId'=$3) OR ($4<>'' AND cells->>'meetingId'=$4)
        OR ($5<>'' AND cells->>'momVisitId'=$5))
    LIMIT 2 FOR UPDATE`,[projectId,uid,punchId,meetingId,visitId]);
  if(found.length>1)throw failure('More than one attendance record matches this visit.',409);
  const prior=found[0],at=new Date().toISOString(),by=actor(user);
  const patch={...times,siteTimeSource:'MOM',status:'Checked out',updatedAt:at,updatedBy:by,
    ...(meetingId?{meetingId}:{}),...(visitId?{momVisitId:visitId}:{}),...(mom?{mom}:{})};
  if(prior)await updateRecord(tx,'site_punch_ins',prior.record_id,patch);
  else await insertRecord(tx,'site_punch_ins',{punchId:await nextEntityId(tx,'site_punch_ins'),projectId,userId:uid,
    person:actor(employee),purpose:title||'Site visit',...patch});
}
