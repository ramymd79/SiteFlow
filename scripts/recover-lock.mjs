import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import { loadConfig } from './runtime.mjs';
const config=loadConfig();
const path=config.dbFile+'.server.lock';
if(!existsSync(path)){console.log('SiteFlow: no stale lock.');process.exit();}
const lock=JSON.parse(readFileSync(path,'utf8'));
if(!Number.isInteger(lock.pid)||lock.pid<1)throw new Error('SiteFlow: invalid lock; manual review required.');
try{process.kill(lock.pid,0);throw new Error('SiteFlow: lock owner is still running; refusing recovery.');}
catch(error){if(error.code!=='ESRCH')throw error;}
// A changed owner must never be removed.
if(readFileSync(path,'utf8')!==JSON.stringify(lock))throw new Error('SiteFlow: lock changed; retry status first.');
unlinkSync(path);
console.log('SiteFlow: verified dead process; stale lock cleared.');
