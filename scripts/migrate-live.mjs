import { spawn } from 'node:child_process';
import { openSync, closeSync, existsSync, copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { request } from 'node:http';
import { createServer as portProbe } from 'node:net';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { loadConfig, edge, root,localHealth } from './runtime.mjs';

const delay=(ms)=>new Promise(r=>setTimeout(r,ms));
export function signature(db){
  const digest=createHash('sha256');
  const tables=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
  const counts={};
  for(const {name} of tables){
    const rows=db.prepare('SELECT * FROM "'+name.replaceAll('"','""')+'" ORDER BY rowid').all();
    counts[name]=rows.length;
    digest.update(name);
    for(const row of rows)for(const [key,value]of Object.entries(row)){
      digest.update(key);digest.update(value instanceof Uint8Array?Buffer.from(value):JSON.stringify(value));digest.update('\0');
    }
  }
  return {sha256:digest.digest('hex'),counts};
}
function relay(port){
  return (req,res)=>{
    const upstream=request({hostname:'127.0.0.1',port,path:req.url,method:req.method,headers:req.headers},response=>{
      res.writeHead(response.statusCode,response.headers);response.pipe(res);
    });
    upstream.on('error',()=>{if(!res.headersSent)res.writeHead(503,{'Retry-After':'2'});res.end('SiteFlow is restarting');});
    req.on('aborted',()=>upstream.destroy());
    res.on('close',()=>{if(!res.writableFinished)upstream.destroy();});
    req.pipe(upstream);
  };
}
export async function migrate(context,configuration){
  if(!context||context.migrated)throw new Error('Missing or already migrated live context');
  const config=loadConfig(configuration);
  if(config.origin!==context.origin)throw new Error('Origin mismatch');
  if(existsSync(config.dbFile+'.server.lock'))throw new Error('Destination database already in use');
  const probe=portProbe();
  await new Promise((ok,bad)=>{probe.once('error',bad);probe.listen(config.port,'127.0.0.1',ok);});
  await new Promise(ok=>probe.close(ok));
  context.gated=true;
  let child,oldClosed=false;
  const started=Date.now();
  try{
    const deadline=Date.now()+35000;
    while(context.active.size){
      if(Date.now()>deadline)throw new Error('Active requests did not drain; migration cancelled');
      await delay(50);
    }
    const before=signature(context.db.db);
    const snapshot=resolve(dirname(configuration),'cutover-'+Date.now()+'.sqlite');
    await context.db.backup(snapshot);
    const saved=new DatabaseSync(snapshot,{readOnly:true});
    try{
      if(saved.prepare('PRAGMA integrity_check').get().integrity_check!=='ok'||saved.prepare('PRAGMA foreign_key_check').all().length)throw new Error('Backup integrity failed');
      if(signature(saved).sha256!==before.sha256)throw new Error('Backup content mismatch');
    }finally{saved.close();}
    copyFileSync(snapshot,config.dbFile);
    const logs=resolve(dirname(configuration),'logs');mkdirSync(logs,{recursive:true});
    const out=openSync(resolve(logs,'app.stdout.log'),'a',0o600),err=openSync(resolve(logs,'app.stderr.log'),'a',0o600);
    try{
      child=spawn(process.execPath,[fileURLToPath(new URL('./runtime.mjs',import.meta.url)),configuration],
        {cwd:root,detached:true,windowsHide:true,stdio:['ignore',out,err]});
      child.unref();
    }finally{closeSync(out);closeSync(err);}
    let ready=false;
    for(let i=0;i<100;i++){
      await delay(100);
      try{
        const response=await localHealth(config);
        if(response.status===200&&response.data.version==='0.2.2'){ready=true;break;}
      }catch{}
    }
    if(!ready)throw new Error('New backend did not become healthy');
    const dest=new DatabaseSync(config.dbFile,{readOnly:true});
    try{if(signature(dest).sha256!==before.sha256)throw new Error('Backend altered business data during startup');}
    finally{dest.close();}
    // No old requests remain, and the new backend has not been exposed yet.
    context.db.close();oldClosed=true;
    context.db.close=()=>{};
    context.listener.removeAllListeners('request');
    context.listener.on('request',edge(relay(config.port),config.origin));
    context.migrated=true;context.gated=false;
    process.chdir(root);
    const receipt={version:'0.2.2',source:root,database:config.dbFile,backendPid:child.pid,
      relayPid:process.pid,tunnelPid:context.tunnelPid,publicPort:context.port,backendPort:config.port,
      origin:config.origin,snapshot,signature:before,gateMilliseconds:Date.now()-started,completed:new Date().toISOString()};
    writeFileSync(resolve(dirname(configuration),'migration-receipt.json'),JSON.stringify(receipt,null,2),{mode:0o600});
    return receipt;
  }catch(error){
    if(!oldClosed){if(child)child.kill();context.gated=false;}
    throw error;
  }
}
