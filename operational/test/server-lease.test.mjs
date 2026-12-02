import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { database } from '../db.mjs';
import { createApp } from '../server.mjs';

test('a second server is rejected across processes and the database is released on close',()=>{
  const root=mkdtempSync(join(tmpdir(),'siteflow-lease-'));
  const path=join(root,'data.sqlite');
  const db=database(path);
  createApp({db});
  try {
    const code=`import {database} from ${JSON.stringify(new URL('../db.mjs',import.meta.url).href)};
      import {createApp} from ${JSON.stringify(new URL('../server.mjs',import.meta.url).href)};
      const db=database(process.argv[1]); try {createApp({db});} finally {db.close();}`;
    const blocked=spawnSync(process.execPath,['--input-type=module','-e',code,path],{encoding:'utf8'});
    assert.notEqual(blocked.status,0);
    assert.match(blocked.stderr,/database already reserved/);
    const other=database(join(root,'other.sqlite')); createApp({db:other}); other.close();
    db.close();
    const allowed=spawnSync(process.execPath,['--input-type=module','-e',code,path],{encoding:'utf8'});
    assert.equal(allowed.status,0,allowed.stderr);
  } finally {db.close();rmSync(root,{recursive:true,force:true});}
});
