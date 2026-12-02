import {createServer,request} from 'node:http';

const hopHeaders=['connection','proxy-connection','keep-alive','te','trailer','upgrade','transfer-encoding'];
const validOrigin=value=>{
 const parsed=new URL(value);
 if(parsed.protocol!=='https:'||parsed.username||parsed.password||parsed.origin!==value)throw new Error('SiteFlow requires an exact HTTPS origin.');
 return parsed;
};
export function createStableProxy({origin,backendOrigin,backendPort}) {
 const upstreamOrigin=validOrigin(backendOrigin);
 if(!Number.isInteger(backendPort)||backendPort<1||backendPort>65535)throw new Error('Invalid backend port.');
 if(typeof origin!=='function')validOrigin(origin);
 const server=createServer((req,res)=>{
  const value=typeof origin==='function'?origin():origin;
  res.setHeader('Cache-Control','no-store');
  if(!value){res.writeHead(503,{'Retry-After':'2'});res.end('SiteFlow is preparing the new link');return;}
  const publicOrigin=validOrigin(value);
  if(req.headers.host?.toLowerCase()!==publicOrigin.host.toLowerCase()){res.writeHead(421);res.end();return;}
  const safe=['GET','HEAD'].includes(req.method);
  if(req.headers['x-forwarded-proto']!=='https'){
   if(!safe){res.writeHead(403);res.end();return;}
   const path=String(req.url||'/');
   res.writeHead(308,{Location:publicOrigin.origin+(path.startsWith('/')&&!path.startsWith('//')?path:'/')});res.end();return;
  }
  const webhook=req.method==='POST'&&String(req.url).split('?')[0]==='/api/whatsapp';
  if(!safe&&!webhook&&req.headers.origin!==publicOrigin.origin){res.writeHead(403);res.end();return;}
  const headers={...req.headers};
  for(const name of [...hopHeaders,...String(req.headers.connection||'').split(',').map(s=>s.trim().toLowerCase()),
    'forwarded','x-forwarded-for','x-forwarded-host','cf-connecting-ip','x-siteflow-client-ip'])delete headers[name];
  headers.host=upstreamOrigin.host;
  headers['x-forwarded-proto']='https';
  if(req.headers.origin===publicOrigin.origin)headers.origin=upstreamOrigin.origin;
  const upstream=request({hostname:'127.0.0.1',port:backendPort,path:req.url,method:req.method,headers},reply=>{
   const responseHeaders={...reply.headers};
   for(const name of hopHeaders)delete responseHeaders[name];
   if(responseHeaders.location){
    const target=new URL(responseHeaders.location,upstreamOrigin);
    if(target.origin===upstreamOrigin.origin)responseHeaders.location=publicOrigin.origin+target.pathname+target.search+target.hash;
   }
   responseHeaders['strict-transport-security']='max-age=86400';
   res.writeHead(reply.statusCode,responseHeaders);reply.pipe(res);
  });
  upstream.setTimeout(30000,()=>upstream.destroy(new Error('Upstream timeout')));
  upstream.on('error',()=>{
   if(res.destroyed)return;
   if(res.headersSent){res.destroy();return;}
   res.writeHead(503,{'Content-Type':'application/json; charset=utf-8','Retry-After':'2'});
   res.end(JSON.stringify({error:'البرنامج مش متاح دلوقتي. جرّب تاني بعد شوية.'}));
  });
  req.on('aborted',()=>upstream.destroy());
  res.on('close',()=>{if(!res.writableFinished)upstream.destroy();});
  req.pipe(upstream);
 });
 server.requestTimeout=30000;server.headersTimeout=15000;
 return server;
}
