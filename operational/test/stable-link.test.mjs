import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer,request} from 'node:http';
import {once} from 'node:events';
import {createHmac} from 'node:crypto';
import {fixture,password,png} from './fixture.mjs';
import {createStableProxy} from '../../scripts/stable-link-proxy.mjs';

const origin='https://assigned.ngrok-free.app',old='https://existing.example.test';
async function send(port,path='/',{body,method,headers={}}={}){
 return new Promise((ok,bad)=>{
  const req=request({hostname:'127.0.0.1',port,path,method:method||(body?'POST':'GET'),headers:{Host:new URL(origin).host,'x-forwarded-proto':'https',...(body?{Origin:origin,'Content-Type':'application/json'}:{}),...headers}},res=>{
   const parts=[];res.on('data',d=>parts.push(d));res.on('end',()=>ok({status:res.statusCode,headers:res.headers,bytes:Buffer.concat(parts)}));
  });req.on('error',bad);req.end(body?JSON.stringify(body):undefined);
 });
}
async function start(server){server.listen(0,'127.0.0.1');await once(server,'listening');return server.address().port;}
const close=server=>new Promise(r=>server.close(r));

test('new HTTPS hostname shares existing accounts and media while rejecting host/CSRF spoofing',async(t)=>{
 const f=await fixture({NODE_ENV:'production',SITEFLOW_ORIGIN:old,SITEFLOW_DB:'dummy-persistent-fixture'});
 const proxy=createStableProxy({origin,backendOrigin:old,backendPort:Number(new URL(f.url).port)});
 const port=await start(proxy);t.after(async()=>{await close(proxy);await f.close();});
 const login=await send(port,'/api/login',{body:{email:f.clients.owner.email,password}});
 assert.equal(login.status,200);assert.match(login.headers['set-cookie'][0],/^__Host-sf_session=.*; Secure$/);
 const cookie=login.headers['set-cookie'][0].split(';')[0];
 const state=await send(port,'/api/state',{headers:{Cookie:cookie}});assert.equal(state.status,200);
 assert.equal(JSON.parse(state.bytes).user.id,(await f.must(f.send('owner','/api/state'))).user.id);
 const e=await f.must(f.action('engineer','capture',f.captureData({funding:'personal'})));
 const media=await send(port,'/api/media/'+e.original.media.id,{headers:{Cookie:cookie}});
 assert.equal(media.status,200);assert.deepEqual(media.bytes,Buffer.from(png.content,'base64'));
 assert.equal((await send(port,'/api/state')).status,401);
 assert.equal((await send(port,'/health',{headers:{Host:'wrong.example'}})).status,421);
 assert.equal((await send(port,'/api/login',{body:{},headers:{Origin:'https://wrong.example'}})).status,403);
 assert.equal((await send(port,'/api/login',{body:{},headers:{Origin:''}})).status,403);
 const http=await send(port,'/app.mjs',{headers:{'x-forwarded-proto':'http'}});
 assert.equal(http.status,308);assert.equal(http.headers.location,origin+'/app.mjs');
 assert.equal((await send(port,'/api/login',{body:{},headers:{'x-forwarded-proto':'http'}})).status,403);
});

test('proxy strips identity headers and keeps requests closed before a hostname is assigned',async(t)=>{
 let accepted,ready='';
 const backend=createServer((req,res)=>{accepted=req.headers;res.writeHead(200,{'Content-Type':'application/json'});res.end('{}');});
 const backendPort=await start(backend);
 const proxy=createStableProxy({origin:()=>ready,backendOrigin:old,backendPort});
 const port=await start(proxy);t.after(async()=>{await close(proxy);await close(backend);});
 assert.equal((await send(port,'/health')).status,503);ready=origin;
 assert.equal((await send(port,'/health',{headers:{'cf-connecting-ip':'198.51.100.2','x-siteflow-client-ip':'198.51.100.3','x-forwarded-for':'198.51.100.4'}})).status,200);
 assert.equal(accepted.host,new URL(old).host);
 for(const key of ['cf-connecting-ip','x-siteflow-client-ip','x-forwarded-for'])assert.equal(accepted[key],undefined);
 assert.throws(()=>createStableProxy({origin:'https://bad.example/path',backendOrigin:old,backendPort}));
});

test('signed webhook keeps its original body through the new proxy',async(t)=>{
 const env={NODE_ENV:'production',SITEFLOW_ORIGIN:old,SITEFLOW_DB:'dummy-persistent-fixture',META_APP_SECRET:'dummy-webhook-secret',META_VERIFY_TOKEN:'dummy',META_ACCESS_TOKEN:'dummy',META_PHONE_ID:'1234567',META_GRAPH_VERSION:'v26.0'};
 const f=await fixture(env),proxy=createStableProxy({origin,backendOrigin:old,backendPort:Number(new URL(f.url).port)});
 const port=await start(proxy);t.after(async()=>{await close(proxy);await f.close();});
 const body={object:'whatsapp_business_account',entry:[{changes:[{field:'messages',value:{metadata:{phone_number_id:'1234567'},messages:[{id:'stable-link-message',from:'201011223344',type:'text',text:{body:'رسالة اختبار محلية'}}]}}]}]};
 const signature='sha256='+createHmac('sha256',env.META_APP_SECRET).update(JSON.stringify(body)).digest('hex');
 const r=await send(port,'/api/whatsapp',{body,headers:{Origin:'','x-hub-signature-256':signature}});
 assert.equal(r.status,200);assert.equal(JSON.parse(r.bytes).count,1);
});
