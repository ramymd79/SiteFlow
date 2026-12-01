import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { database, requireThat as check, uid } from './db.mjs';
import { createInvitation, emailAddress, text } from './domain.mjs';

const [command, ...args] = process.argv.slice(2);
if (!['create-company','reset-password','invalidate-restored-access','backup','check'].includes(command)) {
  console.log('Usage: npm run admin -- create-company "اسم الشركة" owner@example.com "اسم المالك"');
  console.log('       npm run admin -- backup PATH');
  console.log('       npm run admin -- check');
  console.log('       npm run admin -- reset-password owner@example.com');
  console.log('       npm run admin -- invalidate-restored-access');
  process.exitCode=1;
} else {
  const db=database();
  try {
    if (command==='create-company') {
      const [name,email,nameOfOwner]=args;
      const id=uid();
      const token=db.transaction(()=>{
        const address=emailAddress(email);
        check(!db.get('SELECT id FROM users WHERE email=?',address),'البريد مستخدم بالفعل.');
        db.run('INSERT INTO companies VALUES (?,?)',id,text(name,120));
        return createInvitation(db,id,{role:'owner',name:text(nameOfOwner,100),email:address});
      });
      console.log('Company ID: '+id);
      console.log((process.env.SITEFLOW_ORIGIN || 'http://127.0.0.1:'+ (process.env.PORT || 3030))+'/join/'+token);
    } else if (command==='reset-password') {
      const email=emailAddress(args[0]);
      const user=db.get('SELECT id,company FROM users WHERE email=?',email);
      check(user,'الحساب مش موجود.');
      const token=db.transaction(()=>{
        db.run("DELETE FROM invitations WHERE company=? AND json_extract(data,'$.resetUser')=?",user.company,user.id);
        return createInvitation(db,user.company,{ resetUser:user.id });
      });
      console.log((process.env.SITEFLOW_ORIGIN || 'http://127.0.0.1:'+ (process.env.PORT || 3030))+'/join/'+token);
    } else if (command==='invalidate-restored-access') {
      check(process.env.SITEFLOW_DB,'حدد قاعدة البيانات المسترجعة صراحة.');
      db.transaction(()=>{
        db.run('DELETE FROM sessions');
        db.run('DELETE FROM invitations');
        db.run("UPDATE records SET data=json_set(data,'$.active',json('false')),version=version+1 WHERE kind='portal' AND json_extract(data,'$.active')=1");
      });
      console.log('Restored sessions, invitations and client links invalidated');
    } else if (command==='backup') {
      check(args[0],'حدد مسار النسخة الاحتياطية.');
      const dest=resolve(args[0]);
      check(!existsSync(dest),'مسار النسخة موجود بالفعل.');
      await db.backup(dest);
      console.log('Backup complete');
    } else {
      const integrity=db.get('PRAGMA integrity_check').integrity_check;
      const references=db.all('PRAGMA foreign_key_check').length;
      check(integrity==='ok' && references===0,'Integrity check failed');
      console.log('Database integrity OK');
    }
  } finally {db.close();}
}
