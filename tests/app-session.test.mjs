import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import handler,{createAppSession,verifyAppSession,sessionNeedsRenewal,SESSION_SECONDS} from '../api/index.js';

const secret='s'.repeat(40),audience='client-id',host='www.example.com',identity={email:'a@example.com',sub:'123'};
const day=24*60*60*1000;

function legacyCookie(now){
  const iat=Math.floor(now/1000),payload=Buffer.from(JSON.stringify({v:1,identity,audience,host,iat,exp:iat+12*60*60})).toString('base64url');
  return payload+'.'+createHmac('sha256',secret).update('enlighten-session-v1:'+payload).digest('base64url');
}
function response(){
  const headers={};let status=0,body=null;
  return {headers,setHeader(k,v){headers[k.toLowerCase()]=v;},status(code){status=code;return this;},json(data){body=data;return this;},get result(){return {status,body,headers};}};
}

test('a session lasts 90 days without use and then ends',()=>{
  const now=Date.UTC(2027,0,2),cookie=createAppSession(identity,secret,audience,host,now);
  assert.equal(SESSION_SECONDS,90*24*60*60);
  assert.deepEqual(verifyAppSession(cookie,secret,audience,host,now+89*day),identity);
  assert.equal(verifyAppSession(cookie,secret,audience,host,now+91*day),null);
});

test('sessions issued before the change (12 hours) are still accepted and renewed',()=>{
  const now=Date.UTC(2027,0,2),cookie=legacyCookie(now);
  assert.deepEqual(verifyAppSession(cookie,secret,audience,host,now+60_000),identity);
  assert.equal(sessionNeedsRenewal(cookie,secret,audience,host,now+60_000),true);
  assert.equal(verifyAppSession(cookie,secret,audience,host,now+13*60*60*1000),null);
});

test('a session is renewed once a day, not on every request',()=>{
  const now=Date.UTC(2027,0,2),cookie=createAppSession(identity,secret,audience,host,now);
  assert.equal(sessionNeedsRenewal(cookie,secret,audience,host,now+60*60*1000),false);
  assert.equal(sessionNeedsRenewal(cookie,secret,audience,host,now+day+1000),true);
  assert.equal(sessionNeedsRenewal('bad.cookie',secret,audience,host,now),false);
});

test('tampered, other-host or other-audience cookies are refused',()=>{
  const now=Date.now(),cookie=createAppSession(identity,secret,audience,host,now);
  assert.equal(verifyAppSession(cookie,secret,audience,'other.example.com',now),null);
  assert.equal(verifyAppSession(cookie,secret,'other-client',host,now),null);
  assert.equal(verifyAppSession(cookie,'x'.repeat(40),audience,host,now),null);
});

test('authSession renews an old session cookie and sign out clears it',async()=>{
  const env={...process.env};
  Object.assign(process.env,{ENLIGHTEN_PROXY_SECRET:secret,GOOGLE_CLIENT_ID:audience});
  try{
    const old=createAppSession(identity,secret,audience,host,Date.now()-2*day);
    const r1=response();
    await handler({method:'GET',query:{action:'authSession'},headers:{host,cookie:'enlighten_session='+old}},r1);
    assert.equal(r1.result.body.data.signedIn,true);
    const renewed=/enlighten_session=([^;]+);.*Max-Age=(\d+)/.exec(r1.result.headers['set-cookie']||'');
    assert.ok(renewed,'expected a renewed cookie');
    assert.equal(Number(renewed[2]),SESSION_SECONDS);
    assert.deepEqual(verifyAppSession(renewed[1],secret,audience,host),identity);

    const fresh=createAppSession(identity,secret,audience,host);
    const r2=response();
    await handler({method:'GET',query:{action:'authSession'},headers:{host,cookie:'enlighten_session='+fresh}},r2);
    assert.equal(r2.result.headers['set-cookie'],undefined);

    const r3=response();
    await handler({method:'POST',query:{},body:JSON.stringify({action:'authSignOut'}),headers:{host,origin:'https://'+host,cookie:'enlighten_session='+old}},r3);
    assert.match(r3.result.headers['set-cookie'],/enlighten_session=; .*Max-Age=0/);
  }finally{process.env=env;}
});
