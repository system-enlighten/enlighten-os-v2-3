import {createPublicKey,verify} from 'node:crypto';
const error=(statusCode,message)=>Object.assign(Error(message),{statusCode});
const configError=()=>error(503,'Cross-company connection is not configured in this environment.');
export function config(company,env=process.env){
 if(env.VERCEL_ENV!=='production')throw configError();
 let c;try{c=JSON.parse(env.INTERCOMPANY_V1_CONFIG||'')}catch{throw configError()}
 const safeSlug=/^[a-zA-Z0-9_-]+$/, safeId=/^(?:team|prj)_[A-Za-z0-9]+$/;
 const peer=company==='Retina'?'Enlighten':'Retina';
 if(c.company!==company||c.peer!==peer||![c.team,c.localName,c.peerName].every(v=>safeSlug.test(v||''))||![c.teamId,c.localId,c.peerId].every(v=>safeId.test(v||''))||!/^\d{4}-\d{2}-\d{2}$/.test(c.cutover||''))throw configError();
 let u;try{u=new URL(c.peerOrigin)}catch{throw configError()}
 if(u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash||u.port)throw configError();
 return {...c,peerOrigin:u.origin};
}
export async function verifyProjectToken(token,c,peer,{fetcher=fetch,now=Date.now()}={}){
 const deny=()=>error(401,'Untrusted intercompany service.');
 if(typeof token!=='string'||token.length>16000)throw deny();
 const parts=token.split('.');if(parts.length!==3||parts.some(s=>!/^[A-Za-z0-9_-]+$/.test(s)))throw deny();
 let header,p;try{header=JSON.parse(Buffer.from(parts[0],'base64url'));p=JSON.parse(Buffer.from(parts[1],'base64url'))}catch{throw deny()}
 const issuers=['https://oidc.vercel.com','https://oidc.vercel.com/'+c.team];
 const project=peer?c.peerName:c.localName,projectId=peer?c.peerId:c.localId;
 if(header.alg!=='RS256'||typeof header.kid!=='string'||!issuers.includes(p.iss)||p.aud!=='https://vercel.com/'+c.team||
 p.sub!=='owner:'+c.team+':project:'+project+':environment:production'||p.owner_id!==c.teamId||p.project_id!==projectId||
 !Number.isFinite(p.exp)||!Number.isFinite(p.iat)||p.exp<=now/1000||p.iat>now/1000+60||(p.nbf!==undefined&&(!Number.isFinite(p.nbf)||p.nbf>now/1000+60)))throw deny();
 let keys;try{const r=await fetcher(p.iss+'/.well-known/jwks',{redirect:'error',signal:AbortSignal.timeout(6500)});if(!r.ok)throw Error();keys=(await r.json()).keys}catch{throw error(503,'Service identity verification unavailable.')}
 const jwk=Array.isArray(keys)?keys.find(k=>k.kid===header.kid&&k.kty==='RSA'&&(!k.alg||k.alg==='RS256')&&(!k.use||k.use==='sig')):null;
 let valid=false;try{valid=Boolean(jwk&&verify('RSA-SHA256',Buffer.from(parts[0]+'.'+parts[1]),createPublicKey({key:jwk,format:'jwk'}),Buffer.from(parts[2],'base64url')))}catch{}
 if(!valid)throw deny();
 return true;
}
export function makePeer(c,req,{fetcher=fetch}={}){
 return async(action,payload)=>{
  const token=req.headers?.['x-vercel-oidc-token'];
  await verifyProjectToken(token,c,false,{fetcher});
  const path=c.peer==='Enlighten'?'/api?action=intercompanyPeer':'/api/intercompany-peer';
  const headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
  // Deployment-protection automation credential is server-only. Project identity
  // is still independently verified by the recipient using the signed OIDC token.
  if(process.env.INTERCOMPANY_PEER_VERCEL_BYPASS)headers['x-vercel-protection-bypass']=process.env.INTERCOMPANY_PEER_VERCEL_BYPASS;
  let response;
  try{response=await fetcher(c.peerOrigin+path,{method:'POST',headers,body:JSON.stringify({action,payload}),redirect:'error',signal:AbortSignal.timeout(20000)});}
  catch(e){console.warn('Intercompany transport failed',c.peer,action,e?.name==='TimeoutError'?'timeout':'network');throw error(503,'Connection to '+c.peer+' is unavailable. Retry connection.');}
  const result=await response.json().catch(()=>null);
  if(!response.ok||!result?.ok){
   console.warn('Intercompany peer response',c.peer,action,response.status,result?.ok===false?'app':'gateway');
   const message=result?.code==='HISTORICAL_MATCH_REVIEW'?'Possible existing entry or incoming transfer in '+c.peer+'. Review both ledgers before recording another expense.':action==='chart'?'Unable to load '+c.peer+' account heads. Retry connection.':'The other ledger could not validate this payment. Check the linked-payment status.';
   throw error([400,403,404,409].includes(response.status)?response.status:503,message);
  }
  return result.data;
 };
}
// A minimal cached readiness probe returns only success/failure, never ledger
// data or identity details. It performs the same authenticated, read-only chart
// exchange as the Accounts UI and cannot create/modify financial records.
let healthCache=null,healthInFlight=null;
export async function handleHealth(req,res,company,makeCoordinator){
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='GET')return res.status(405).json({ok:false});
 if(process.env.VERCEL_ENV!=='production')return res.status(503).json({ok:false});
 if(!healthCache||Date.now()-healthCache.at>45000){
  if(!healthInFlight)healthInFlight=(async()=>{
   let ready=false;
   try{const c=config(company),service=await makeCoordinator(c,req),data=await service.charts();
    ready=Boolean(data?.local?.chart?.length&&data?.remote?.chart?.length);
   }catch(e){console.warn('Intercompany readiness failed',company,e?.statusCode||e?.status||503);}
   healthCache={at:Date.now(),ready};healthInFlight=null;
  })();
  await healthInFlight;
 }
 const ready=healthCache.ready;
 return res.status(ready?200:503).json({ok:ready});
}
export async function handlePeer(req,res,company,makeCoordinator){
 res.setHeader('Cache-Control','no-store');
 try{
  if(req.method!=='POST')return res.status(405).json({ok:false});
  const c=config(company);
  const auth=req.headers?.authorization;
  if(typeof auth!=='string'||!auth.startsWith('Bearer '))throw error(401,'Untrusted intercompany service.');
  await verifyProjectToken(auth.slice(7),c,true);
  const body=typeof req.body==='string'?JSON.parse(req.body):req.body;
  if(!body||JSON.stringify(body).length>30000||!['chart','validate','commit'].includes(body.action))throw error(400,'Invalid peer request.');
  const service=await makeCoordinator(c);
  const data=await service.peerAction(body.action,body.payload||{});
  return res.status(200).json({ok:true,data});
 }catch(e){const status=[400,401,403,404,409,503].includes(e.statusCode||e.status)?(e.statusCode||e.status):503;
  console.warn('Intercompany inbound operation failed',company,status,/^[0-9A-Z]{5}$/.test(String(e?.code||''))?e.code:'');
  return res.status(status).json({ok:false,error:'Peer operation could not be completed.',...(e.peerCode==='HISTORICAL_MATCH_REVIEW'?{code:e.peerCode}:{})})}
}
