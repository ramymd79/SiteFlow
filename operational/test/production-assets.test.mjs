import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,copyFile,cp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {once} from 'node:events';

test('a running production frontend stays matched to its loaded backend until restart',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'siteflow-assets-'));
 let app,db;
 try{
  for(const file of ['server.mjs','db.mjs','domain.mjs','integrations.mjs','server-lease.mjs','package.json'])await copyFile(new URL('../'+file,import.meta.url),join(dir,file));
  await cp(fileURLToPath(new URL('../public',import.meta.url)),join(dir,'public'),{recursive:true});
  const mod=await import(pathToFileURL(join(dir,'server.mjs')));
  const {database}=await import(pathToFileURL(join(dir,'db.mjs')));
  db=database(join(dir,'data.sqlite'));
  app=mod.createApp({db,env:{NODE_ENV:'production',SITEFLOW_ORIGIN:'https://dummy.example.test',SITEFLOW_DB:join(dir,'data.sqlite')}});
  app.listen(0,'127.0.0.1');await once(app,'listening');
  const css=join(dir,'public/style.css'),original=await readFile(css,'utf8');
  await writeFile(css,'body{color:red}');
  const response=await fetch('http://127.0.0.1:'+app.address().port+'/style.css');
  assert.equal(await response.text(),original);
 }finally{if(app?.listening)await new Promise(r=>app.close(r));db?.close();await rm(dir,{recursive:true,force:true});}
});
