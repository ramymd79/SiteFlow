import { openSync, writeFileSync, closeSync, unlinkSync, readFileSync, realpathSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

// Fail closed on stale locks: the operator must verify the old PID has exited.
// Canonical paths ensure drive aliases and junctions share the same lease.
export function acquireServerLease(file) {
  if (file === ':memory:') return () => {};
  const lock=realpathSync(file)+'.server.lock';
  const token=randomUUID();
  let fd;
  try { fd=openSync(lock,'wx',0o600); }
  catch (error) {
    if(error.code==='EEXIST') throw new Error('SiteFlow: database already reserved by another server, or a stale lock needs review. '+lock);
    throw error;
  }
  try { writeFileSync(fd,JSON.stringify({pid:process.pid,token,started:new Date().toISOString(),file:realpathSync(file)})); }
  catch(error) { closeSync(fd); unlinkSync(lock); throw error; }
  let released=false;
  const release=()=>{
    if(released)return;
    const owner=JSON.parse(readFileSync(lock,'utf8'));
    if(owner.token!==token)throw new Error('SiteFlow: database lock ownership changed.');
    closeSync(fd); unlinkSync(lock); released=true;
    process.removeListener('exit',onExit);
  };
  const onExit=()=>{try{release();}catch{}};
  process.once('exit',onExit);
  return release;
}
