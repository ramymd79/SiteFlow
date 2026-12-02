import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { database, uid } from '../db.mjs';
import { createInvitation,day } from '../domain.mjs';
import { createApp } from '../server.mjs';
export const password='SiteFlow-test-only-632!';

export const png={name:'فاتورة.png',mime:'image/png',
 content:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/8ioAAAAASUVORK5CYII='};
export const wav={name:'أصل.wav',mime:'audio/wav',content:(()=>{
 const b=Buffer.alloc(46); b.write('RIFF');b.writeUInt32LE(38,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);
 b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(8000,24);b.writeUInt32LE(16000,28);b.writeUInt16LE(2,32);
 b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(2,40);
 return b.toString('base64');
})()};
export const yesterday=()=>new Date(Date.parse(day()+'T12:00:00Z')-86400000).toISOString().slice(0,10);

export async function fixture(env={}) {
 const dir=await mkdtemp(join(tmpdir(),'siteflow-'));
 const db=database(join(dir,'siteflow.sqlite'));
 const org=uid(),otherOrg=uid();
 db.run('INSERT INTO companies VALUES (?,?)',org,'تشطيبات النور');
 db.run('INSERT INTO companies VALUES (?,?)',otherOrg,'شركة منفصلة');
 const server=createApp({db,env:{...env,META_COMPANY_ID:org}});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const url='http://127.0.0.1:'+server.address().port;
 const clients={};
 async function request(route,body,cookie,headers={}) {
  const result=await fetch(url+route,{headers:{ Origin:env.SITEFLOW_ORIGIN || url,...(cookie?{Cookie:cookie}:{}),...(body===undefined?{}:{'Content-Type':'application/json'}),...headers },
   ...(body===undefined?{}:{method:'POST',body:JSON.stringify(body)})});
  const type=result.headers.get('content-type');
  const data=type?.startsWith('application/json')?await result.json():Buffer.from(await result.arrayBuffer());
  return { status:result.status,data,headers:result.headers };
 }
 async function send(role,route,body,headers) {return request(route,body,clients[role]?.cookie,headers);}
 async function must(result,expected=200){
  const r=await result;
  if(r.status!==expected)throw new Error(r.status+' instead of '+expected+' '+JSON.stringify(r.data));
  return r.data;
 }
 const make=async(role,email,name,company=org,phone='',projects=[])=>{
  const token=createInvitation(db,company,{role:role.startsWith('supervisor')?'supervisor':role==='other'?'owner':role,email,name,phone,projects});
  const result=await request('/api/join',{token,password});
  await must(result,201);
  clients[role]={cookie:result.headers.get('set-cookie').split(';')[0],email,token};
  return clients[role];
 };
 const action=(role,action,data={})=>send(role,'/api/action',{action,...data});
 await make('owner','owner@example.test','صاحب الشركة');
 const project=await must(action('owner','project',{name:'موقع النور',client:'العميل الأول'}));
 const privateProject=await must(action('owner','project',{name:'مشروع داخلي'}));
 await make('engineer','engineer@example.test','مهندس الموقع',org,'201011223344',[project.id]);
 await make('supervisor','supervisor@example.test','مشرف الموقع',org,'',[project.id]);
 await make('supervisor2','second@example.test','المشرف الثاني',org,'',[project.id]);
 await make('finance','finance@example.test','محاسب الشركة');
 await make('other','other@example.test','مالك الشركة التانية',otherOrg);
 const engineer=(await must(send('engineer','/api/state'))).user;
 const addAdvance=(name,amount)=>must(action('finance','advance',{name,amount,person:engineer.id,project:project.id,note:'إيصال تسليم '+name}));
 const captureData=(overrides={})=>({id:uid(),occurred:yesterday(),description:'خامات',category:'خامات',vendor:'المورد',amount:'200.25',
   funding:'advance',originalText:'فاتورة الموقع',file:png,project:project.id,...overrides});
 const formOf=(e,extra={})=>({id:e.id,version:e.version,occurred:e.occurred,amount:(e.amount/100).toFixed(2),description:e.description,category:e.category,
   vendor:e.vendor,funding:e.funding,advance:e.advance,reason:e.reason,noReceipt:e.noReceipt,...extra});
 return {db,dir,org,otherOrg,url,clients,project,privateProject,engineer,request,send,must,action,addAdvance,captureData,formOf,
  close:async()=>{await new Promise((resolve)=>server.close(resolve));db.close();await rm(dir,{recursive:true,force:true});}};
}
