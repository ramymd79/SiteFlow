import { readFileSync, writeFileSync, realpathSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { createServer,request } from 'node:http';
import { isIP } from 'node:net';
import { database } from '../operational/db.mjs';
import { createApp } from '../operational/server.mjs';

export const root=fileURLToPath(new URL('../',import.meta.url));
export const configPath=resolve(root,'private/runtime/config.json');
export function localHealth(config){
  return new Promise((ok,bad)=>{
    const req=request({hostname:'127.0.0.1',port:config.port,path:'/health',
      headers:{Host:new URL(config.origin).host,'x-forwarded-proto':'https'}},res=>{
      let body='';res.on('data',chunk=>body+=chunk);res.on('end',()=>{
        try{ok({status:res.statusCode,data:JSON.parse(body)});}catch(error){bad(error);}
      });
    });
    req.on('error',bad);req.setTimeout(1000,()=>req.destroy(new Error('Health request timed out')));req.end();
  });
}
export function loadConfig(path=configPath) {
  const config=JSON.parse(readFileSync(path,'utf8'));
  const dbFile=resolve(dirname(path),config.database);
  if(new URL(config.origin).protocol!=='https:')throw new Error('SiteFlow requires an HTTPS origin.');
  return {...config,dbFile,configPath:path,stateFile:resolve(dirname(path),config.stateFile||'current.json')};
}
export function application(config) {
  const db=database(config.dbFile);
  try {
    const app=createApp({db,env:{NODE_ENV:'production',SITEFLOW_ORIGIN:config.origin,SITEFLOW_DB:config.dbFile,
      SITEFLOW_PREVIEW:'true',SITEFLOW_TRUST_LOCAL_PROXY:'true'}});
    return {db,handler:app.listeners('request')[0]};
  } catch(error){db.close();throw error;}
}
export function edge(handler,origin) {
  return (req,res)=>{
    res.setHeader('Cache-Control','no-store');
    if(req.headers.host!==new URL(origin).host){res.writeHead(421);res.end('SiteFlow preview only');return;}
    if(req.headers['x-forwarded-proto']!=='https'){
      if(!['GET','HEAD'].includes(req.method)){res.writeHead(403);res.end();return;}
      const route=String(req.url||'/');
      res.writeHead(308,{Location:origin+(route.startsWith('/')&&!route.startsWith('//')?route:'/')});res.end();return;
    }
    const visitor=req.headers['cf-connecting-ip'];
    if(typeof visitor==='string'&&isIP(visitor))req.headers['x-siteflow-client-ip']=visitor;
    else delete req.headers['x-siteflow-client-ip'];
    res.setHeader('Strict-Transport-Security','max-age=86400');
    res.setHeader('X-SiteFlow-Preview','synthetic-data-only');
    handler(req,res);
  };
}
export function record(config,extra={}) {
  writeFileSync(config.stateFile,JSON.stringify({origin:config.origin,
    database:realpathSync(config.dbFile),port:config.port,pid:process.pid,source:root,nodeVersion:process.version,executable:process.execPath,
    publicPort:config.publicPort,tunnelPid:config.tunnelPid,relayPid:config.relayPid,
    started:new Date().toISOString(),...extra},null,2),{mode:0o600});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const config=loadConfig(process.argv[2]||configPath);
  process.chdir(root);
  const app=application(config);
  const server=createServer(edge(app.handler,config.origin));
  server.requestTimeout=30000;server.headersTimeout=15000;
  server.on('error',(err)=>{app.db.close();console.error(err.message);process.exitCode=1;});
  const stop=()=>server.close(()=>{app.db.close();process.exit();});
  process.on('SIGINT',stop);process.on('SIGTERM',stop);
  server.listen(config.port,'127.0.0.1',()=>{record(config);console.log('SiteFlow running from '+root);});
}
