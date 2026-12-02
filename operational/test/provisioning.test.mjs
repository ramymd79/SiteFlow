import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { database } from '../db.mjs';
import { createApp } from '../server.mjs';

test('a fresh deployment creates a blank company, and only the invite can activate its owner', async (t)=>{
 const dir=await mkdtemp(join(tmpdir(),'siteflow-bootstrap-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const data=join(dir,'production-shaped.sqlite'), dump=join(dir,'snapshot.sqlite');
 const admin=fileURLToPath(new URL('../admin.mjs',import.meta.url));
 const run=(...args)=>{
  const result=spawnSync(process.execPath,[admin,...args],{encoding:'utf8',
   env:{...process.env,SITEFLOW_DB:data,SITEFLOW_ORIGIN:'https://test.example',NODE_ENV:'production'}});
  assert.equal(result.status,0,result.stderr);
  return result.stdout;
 };
 const created=run('create-company','شركة اختبار من الصفر','owner@example.test','المالك');
 const invite=created.match(/https:\/\/test\.example\/join\/([\w-]{43})/)?.[1];
 assert.ok(invite);
 const db=database(data);
 try{
  assert.equal(db.all('SELECT * FROM companies').length,1);
  assert.equal(db.all('SELECT * FROM users').length,0);
  assert.equal(db.all('SELECT * FROM records').length,0);
  assert.equal(db.all('SELECT * FROM invitations').length,1);
 }finally{db.close();}
 run('backup',dump);
 const restored=database(dump);
 try {
  assert.equal(restored.get('PRAGMA integrity_check').integrity_check,'ok');
  assert.equal(restored.all('SELECT * FROM invitations').length,1);
 }finally{restored.close();}
 assert.match(run('check'),/Database integrity OK/);
 const appdb=database(data);
 const origin='https://test.example';
 const app=createApp({db:appdb,env:{NODE_ENV:'production',SITEFLOW_ORIGIN:origin,SITEFLOW_DB:data}});
 app.listen(0,'127.0.0.1');await once(app,'listening');
 try {
  const local='http://127.0.0.1:'+app.address().port;
  const send=async(token)=>fetch(local+'/api/join',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},
   body:JSON.stringify({token,password:'fixture-bootstrap-only!'})});
  const joined=await send(invite);
  assert.equal(joined.status,201);
  const cookie=joined.headers.get('set-cookie');
  assert.match(cookie,/^__Host-sf_session=[\w-]{43}; HttpOnly; SameSite=Strict; Path=\/; Max-Age=43200; Secure$/);
  const dataResponse=await fetch(local+'/api/state',{headers:{Cookie:cookie.split(';')[0]}});
  const state=await dataResponse.json();
  assert.equal(dataResponse.status,200);
  assert.equal(state.user.role,'owner');
  assert.deepEqual(state.projects,[]);
  assert.deepEqual(state.expenses,[]);
  assert.deepEqual(state.advances,[]);
  assert.equal((await send(invite)).status,404);
 } finally {
  await new Promise((done)=>app.close(done));appdb.close();
 }
});
