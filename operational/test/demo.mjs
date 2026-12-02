import { fixture,password } from './fixture.mjs';

const demo=await fixture();
try {
  await demo.addAdvance('عهدة الموقع','1000');
  await demo.addAdvance('عهدة تانية','500');
} catch (error) {
  await demo.close();
  throw error;
}
console.log('Local demo: '+demo.url);
console.log('Password (demo only): '+password);
for (const role of ['owner','engineer','supervisor','finance','other']) {
  console.log(role+': '+demo.clients[role].email);
}
let closing=false;
async function exit() {
  if(closing)return;
  closing=true;
  await demo.close();
  process.exit(0);
}
process.on('SIGINT',exit);
process.on('SIGTERM',exit);
