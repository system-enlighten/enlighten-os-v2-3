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
  const response=await fetcher(c.peerOrigin+'/api/intercompany-peer',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({action,payload}),redirect:'error',signal:AbortSignal.timeout(12000)});
  const result=await response.json().catch(()=>null);
  if(!response.ok||!result?.ok)throw error([400,403,404,409].includes(response.status)?response.status:503,'The other ledger could not validate this payment. Check the linked-payment status.');
  return result.data;
 };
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
 }catch(e){return res.status([400,401,403,404,409,503].includes(e.statusCode)?e.statusCode:503).json({ok:false,error:'Peer operation could not be completed.'})}
}
