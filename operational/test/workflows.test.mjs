import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { join } from 'node:path';
import { database,uid } from '../db.mjs';
import { day,decimal } from '../domain.mjs';
import { fixture,png,wav,yesterday } from './fixture.mjs';

test('concurrent review and approval affect exactly one advance; two tenants and project membership stay separate',async(t)=>{
 const f=await fixture();t.after(()=>f.close());
 const first=await f.addAdvance('العهدة الأولى','1000');
 const second=await f.addAdvance('العهدة الثانية','500');
 const payload=f.captureData();
 assert.equal((await f.action('engineer','capture',f.captureData({project:f.privateProject.id}))).status,403);
 const expense=await f.must(f.action('engineer','capture',payload));
 assert.equal(expense.advance,first.id);
 assert.equal((await f.must(f.action('engineer','capture',payload))).id,expense.id);
 assert.equal((await f.send('other','/api/media/'+expense.original.media.id)).status,404);
 assert.equal((await f.action('other','review',{id:expense.id,version:expense.version,type:'approve'})).status,404);
 assert.equal((await f.action('engineer','advance',{name:'غير مسموح'})).status,403);
 const edits=f.formOf(expense,{type:'send',advance:second.id,description:'تعديل المشرف'});
 const review=await Promise.all([f.action('supervisor','review',edits),f.action('supervisor2','review',edits)]);
 assert.deepEqual(review.map((r)=>r.status).sort(),[200,409]);
 const sent=review.find((r)=>r.status===200).data;
 const before=await f.must(f.send('finance','/api/state'));
 const site=before.projects.find((p)=>p.id===f.project.id);
 assert.equal((await f.action('owner','members',{id:site.id,version:site.version,members:site.members.filter((id)=>id!==f.engineer.id)})).status,409);
 assert.equal((await f.action('owner','members',{id:site.id,version:site.version,members:[f.engineer.id]})).status,409);
 assert.equal(before.advances.find((a)=>a.id===second.id).balance,50000);
 const decision={id:sent.id,version:sent.version,type:'approve',advance:second.id};
 assert.equal((await f.action('supervisor','review',decision)).status,409);
 const approval=await Promise.all([f.action('finance','review',decision),f.action('owner','review',decision)]);
 assert.deepEqual(approval.map((r)=>r.status).sort(),[200,409]);
 assert.equal((await f.action('finance','review',decision)).status,409);
 const current=await f.must(f.send('finance','/api/state'));
 assert.equal(current.advances.find((a)=>a.id===first.id).balance,100000);
 assert.equal(current.advances.find((a)=>a.id===second.id).balance,29975);
 assert.equal(current.ledger.filter((e)=>e.type==='expense').length,1);
 assert.equal(current.audit.find((a)=>a.action==='send').after.description,'تعديل المشرف');
 const media=await f.must(f.send('finance','/api/media/'+expense.original.media.id));
 assert.deepEqual(media,Buffer.from(png.content,'base64'));
 assert.equal((await f.send('engineer','/api/export/ledger')).status,403);
 assert.match(String(await f.must(f.send('finance','/api/export/ledger'))),/200\.25/);
 assert.deepEqual((await f.must(f.send('other','/api/state'))).projects,[]);
 assert.equal((await f.send('finance','/api/action',{action:'advance'}, {Origin:'https://invalid.example'})).status,403);
});

test('returns, no invoice, oversized expense, cash difference, reimbursement, closed periods and backup',async(t)=>{
 const f=await fixture();t.after(()=>f.close());
 const a=await f.addAdvance('عهدة','500');
 const act=(r,n,d)=>f.must(f.action(r,n,d));
 const capture=(extra)=>act('engineer','capture',f.captureData(extra));
 const send=(e)=>act('supervisor','review',f.formOf(e,{type:'send'}));
 const approve=(e)=>act('finance','review',f.formOf(e,{type:'approve'}));
 assert.equal((await f.action('engineer','capture',f.captureData({file:undefined,noReceipt:true,reason:''}))).status,400);
 let large=await capture({amount:'900'});
 large=await act('supervisor','review',f.formOf(large,{type:'return',note:'راجع الرقم'}));
 large=await act('engineer','review',f.formOf(large,{type:'submit'}));
 large=await send(large);
 assert.equal((await f.action('finance','review',f.formOf(large,{type:'approve'}))).status,409);
 large=await act('finance','review',f.formOf(large,{type:'return',note:'أكبر من الرصيد'}));
 large=await send(large);
 await act('finance','review',f.formOf(large,{type:'reject',note:'غير مطابق'}));
 let personal=await capture({amount:'80.15',funding:'personal',file:wav,noReceipt:true,reason:'عامل يومية'});
 assert.equal((await f.action('finance','close',{through:yesterday(),note:'اختبار'})).status,409);
 personal=await approve(await send(personal));
 await act('finance','reimburse',{id:personal.id,expected:8015,note:'مرجع سداد'});
 assert.equal((await f.action('finance','reimburse',{id:personal.id,expected:8015,note:'مكرر'})).status,409);
 const d=await act('finance','difference',{id:a.id,version:a.version,counted:'490.55',note:'عد يدوي'});
 assert.equal(d.delta,-945);
 assert.equal((await f.action('finance','advanceMove',{id:a.id,version:a.version,type:'settle',note:'غير متوازن'})).status,409);
 await act('finance','resolveDifference',{id:d.id,version:d.version,type:'adjust',note:'عجز مثبت'});
 let current=(await f.must(f.send('finance','/api/state'))).advances[0];
 await act('finance','advanceMove',{id:a.id,version:current.version,type:'return',amount:'490.55',note:'إيصال رد'});
 current=(await f.must(f.send('finance','/api/state'))).advances[0];
 assert.equal(current.balance,0);
 await act('finance','advanceMove',{id:a.id,version:current.version,type:'settle',note:'محضر التسوية'});
 await act('finance','close',{through:yesterday(),note:'إقفال أسبوع'});
 await act('finance','correct',{id:personal.id,version:personal.version,amount:'70.10',description:'تصحيح يومية',note:'مراجعة إيصال'});
 await act('finance','receipt',{project:f.project.id,amount:'1000.05',note:'إيصال 912'});
 const s=await f.must(f.send('owner','/api/state'));
 assert.equal(s.advances[0].status,'closed');
 assert.equal(s.expenses.find((e)=>e.id===personal.id).due,-1005);
 assert.equal(s.summaries.find((p)=>p.id===f.project.id).cost,7010);
 assert.equal(s.summaries.find((p)=>p.id===f.project.id).collected,100005);
 assert.equal(s.ledger.find((r)=>r.type==='reversal').posted,day());
 assert.match(String(await f.must(f.send('finance','/api/export/no-receipt'))),/عامل يومية/);
 assert.throws(()=>f.db.run("DELETE FROM records WHERE kind='ledger'"),/immutable/);
 const dest=join(f.dir,'restored.sqlite');
 await f.db.backup(dest);
 const restored=database(dest);
 try{
  assert.equal(restored.get('PRAGMA integrity_check').integrity_check,'ok');
  assert.equal(restored.list(f.org,'week').length,1);
  assert.deepEqual(Buffer.from(restored.media(f.org,personal.original.media.id).bytes),Buffer.from(wav.content,'base64'));
  assert.deepEqual(restored.list(f.org,'ledger'),f.db.list(f.org,'ledger'));
 }finally{restored.close();}
});

test('certificates carry forward prior gross, project photos enforce client permissions and revocation',async(t)=>{
 const f=await fixture();t.after(()=>f.close());
 const act=(r,n,d)=>f.must(f.action(r,n,d));
 const item=await act('owner','item',{project:f.project.id,name:'دهان',unit:'متر',quantity:'100',price:'200'});
 const progress=async(percent)=>{
  const p=await act('supervisor','progress',{item:item.id,percent});
  return act('finance','approveProgress',{id:p.id,version:p.version});
 };
 await progress('50');
 let c=await act('finance','certificate',{project:f.project.id,retention:'100',deduction:'50',recovery:'20'});
 c=await act('finance','approveCertificate',{id:c.id,version:c.version});
 assert.equal(c.gross,1_000_000);
 assert.equal(c.due,983_000);
 await progress('60');
 let next=await act('finance','certificate',{project:f.project.id});
 next=await act('finance','approveCertificate',{id:next.id,version:next.version});
 assert.equal(next.gross,200_000);
 assert.equal(next.rows[0].previous,1_000_000);
 assert.equal(next.rows[0].cumulative,1_200_000);
 assert.equal((await f.action('finance','certificate',{project:f.project.id})).status,400);
 const variation=await act('supervisor','variation',{item:item.id,quantity:'10',note:'تزودت المساحة'});
 await act('finance','approveVariation',{id:variation.id,version:variation.version});
 const photo=await act('supervisor','photo',{project:f.project.id,name:'مسموح',file:png});
 const secret=await act('owner','photo',{project:f.privateProject.id,name:'داخلي',file:png});
 assert.equal((await f.action('owner','portal',{project:f.project.id,photos:[secret.id]})).status,400);
 const {token}=await act('owner','portal',{project:f.project.id,photos:[photo.id],certificates:[next.id],progress:true});
 const p=await f.must(f.request('/api/portal/'+token));
 assert.equal(p.certificates.length,1);
 assert.equal(p.photos[0].name,'مسموح');
 assert.equal(p.progress[0].percent,6000);
 assert.equal(Object.hasOwn(p,'expenses'),false);
 assert.equal((await f.request('/api/portal/'+token+'/media/'+secret.media.id)).status,404);
 assert.equal((await f.request('/api/media/'+photo.media.id)).status,401);
 assert.deepEqual(await f.must(f.request('/api/portal/'+token+'/media/'+photo.media.id)),Buffer.from(png.content,'base64'));
 await act('owner','portal',{project:f.project.id,revoke:true});
 assert.equal((await f.request('/api/portal/'+token)).status,404);
 assert.equal((await f.request('/api/portal/'+token+'/media/'+photo.media.id)).status,404);
});

test('WhatsApp simulator and signed webhook input deduplicate while text suggestions never post money',async(t)=>{
 const env={META_GRAPH_VERSION:'v26.0',META_APP_SECRET:'local-test-secret',META_VERIFY_TOKEN:'local-verification',
  META_PHONE_ID:'1234567',META_ACCESS_TOKEN:'test'};
 const f=await fixture(env);t.after(()=>f.close());
 const phone='01011223344';
 const simulated=f.captureData({external:'same-message',sender:phone});
 assert.equal((await f.action('owner','simulator',{...simulated,sender:'01022222222'})).status,422);
 const first=await f.must(f.action('owner','simulator',simulated));
 const again=await f.must(f.action('owner','simulator',simulated));
 assert.equal(again.id,first.id);
 assert.equal(again.repeated,true);
 const message={object:'whatsapp_business_account',entry:[{changes:[{field:'messages',value:{metadata:{phone_number_id:env.META_PHONE_ID},
  messages:[{id:uid(),type:'text',from:'201011223344',text:{body:'دفعت ١٢٠٫٥٠ جنيه مواصلات'}}]}}]}]};
 const sig='sha256='+createHmac('sha256',env.META_APP_SECRET).update(JSON.stringify(message)).digest('hex');
 assert.equal((await f.request('/api/whatsapp',message,undefined,{'X-Hub-Signature-256':'sha256=invalid'})).status,403);
 assert.equal((await f.must(f.request('/api/whatsapp',message,undefined,{'X-Hub-Signature-256':sig}))).count,1);
 assert.equal((await f.must(f.request('/api/whatsapp',message,undefined,{'X-Hub-Signature-256':sig}))).count,0);
 const s=await f.must(f.send('owner','/api/state'));
 assert.equal(s.inbox.length,1);
 const p=await f.must(f.send('engineer','/api/proposal',{originalText:s.inbox[0].text}));
 assert.equal(p.amount,'120.50');
 assert.equal(p.category,'مواصلات');
 await f.must(f.action('finance','classifyMessage',{id:s.inbox[0].id,version:s.inbox[0].version,project:f.project.id,description:p.description,
  category:p.category,amount:p.amount,occurred:yesterday(),noReceipt:true,reason:'مواصلات'}));
 const after=await f.must(f.send('owner','/api/state'));
 assert.equal(after.inbox.length,0);
 assert.equal(after.expenses.length,2);
 assert.equal(after.ledger.length,0);
 assert.equal(decimal('۱۲۳٫۴۵'),12345);
});

test('different expenses competing for one balance cannot overdraw it; recovery invalidates old sessions',async(t)=>{
 const f=await fixture();t.after(()=>f.close());
 const a=await f.addAdvance('عهدة مشتركة','100');
 const act=(r,n,d)=>f.must(f.action(r,n,d));
 const prepared=[];
 for(const description of ['أول مصروف','تاني مصروف']){
  const e=await act('engineer','capture',f.captureData({description,amount:'80'}));
  prepared.push(await act('supervisor','review',f.formOf(e,{type:'send'})));
 }
 const results=await Promise.all(prepared.map((e)=>f.action('finance','review',f.formOf(e,{type:'approve'}))));
 assert.deepEqual(results.map((r)=>r.status).sort(),[200,409]);
 const before=await f.must(f.send('finance','/api/state'));
 assert.equal(before.advances.find((r)=>r.id===a.id).balance,2000);
 const {createInvitation}=await import('../domain.mjs');
 const token=createInvitation(f.db,f.org,{resetUser:f.engineer.id});
 assert.equal((await f.request('/api/join',{token,password:'another-unique-password!'})).status,201);
 assert.equal((await f.send('engineer','/api/state')).status,401);
 assert.equal((await f.request('/api/join',{token,password:'another-unique-password!'})).status,404);
 assert.equal((await f.request('/api/login',{email:f.clients.engineer.email,password:'another-unique-password!'})).status,200);
});

test('closed-period exports are stable, late invoices keep their evidence, and ledger corrections are additive',async(t)=>{
 const f=await fixture();t.after(()=>f.close());
 const run=(role,action,data)=>f.must(f.action(role,action,data));
 const advance=await f.addAdvance('عهدة باقية','500');
 const original=f.db.list(f.org,'ledger').find((m)=>m.advance===advance.id);
 // Add a synthetic pre-existing posting to model the beginning of the closed period.
 f.db.add(f.org,'ledger',{...original,id:undefined,version:undefined,posted:yesterday(),cash:50000,note:'مرجع سابق'});
 const duplicated=await f.action('finance','advance',{name:'تكرار',person:f.engineer.id,project:f.project.id,amount:'500',note:'إيصال تسليم عهدة باقية'});
 assert.equal(duplicated.status,409);
 const week=await run('finance','close',{through:yesterday(),note:'إقفال'});
 const base='/api/export/period-advances?week='+week.id;
 const old=await f.must(f.send('finance',base));
 assert.match(String(old),/500/);
 const paid=await run('finance','receipt',{project:f.project.id,amount:'300',note:'مرجع تحصيل'});
 await run('finance','reverseEntry',{id:paid.id,note:'قيد بديل موثق'});
 assert.equal((await f.action('finance','reverseEntry',{id:paid.id,note:'تاني'})).status,409);
 assert.equal((await f.must(f.send('finance','/api/state'))).summaries.find((p)=>p.id===f.project.id).collected,0);
 const replacement={project:f.project.id,replaces:paid.id,amount:'275.35',note:'تصحيح الرقم'};
 const next=await run('finance','receipt',replacement);
 assert.equal(next.note,paid.note);
 assert.equal(next.replaces,paid.id);
 assert.equal((await f.action('finance','receipt',replacement)).status,409);
 assert.equal((await f.must(f.send('finance','/api/state'))).summaries.find((p)=>p.id===f.project.id).collected,27535);
 assert.deepEqual(await f.must(f.send('finance',base)),old);
 const e=await run('engineer','capture',f.captureData({file:wav,noReceipt:true,reason:'المرفق صوت'}));
 let after=await run('supervisor','review',f.formOf(e,{type:'return',note:'ارفق الفاتورة'}));
 after=await run('engineer','review',f.formOf(after,{type:'submit',noReceipt:false,file:png}));
 assert.equal(after.original.media.id,e.original.media.id);
 assert.equal(after.supplements.length,1);
 const current=await f.must(f.send('finance','/api/state'));
 assert.equal(current.expenses.find((v)=>v.id===e.id).late,true);
 assert.deepEqual(await f.must(f.send('supervisor','/api/media/'+after.supplements[0].media.id)),Buffer.from(png.content,'base64'));
 assert.equal((await f.send('other','/api/export/period-advances?week='+week.id)).status,404);
});

test('owner can revoke an invitation and disable access immediately, while other roles cannot',async(t)=>{
 const f=await fixture();t.after(()=>f.close());
 const run=(r,a,d)=>f.must(f.action(r,a,d));
 const {token}=await run('owner','invite',{name:'حساب للاختبار',email:'revoke@example.test',role:'supervisor',projects:[f.project.id]});
 const st=await f.must(f.send('owner','/api/state'));
 const inv=st.invitations.find((v)=>v.email==='revoke@example.test');
 assert.notEqual(inv.id,token);
 await run('owner','revokeInvite',{id:inv.id});
 assert.equal((await f.request('/api/join',{token,password:'synthetic-password-only!'})).status,404);
 const fin=(await f.must(f.send('finance','/api/state'))).user;
 assert.equal((await f.action('other','accountStatus',{id:fin.id,disabled:true,note:'اختبار العزل'})).status,404);
 assert.equal((await f.action('finance','accountStatus',{id:f.engineer.id,disabled:true,note:'مش مسموح'})).status,403);
 await run('owner','accountStatus',{id:fin.id,disabled:true,note:'انتهاء الصلاحية'});
 assert.equal((await f.send('finance','/api/state')).status,401);
 const {password}=await import('./fixture.mjs');
 assert.equal((await f.request('/api/login',{email:f.clients.finance.email,password})).status,401);
 await run('owner','accountStatus',{id:fin.id,disabled:false,note:'إعادة التفويض'});
 assert.equal((await f.send('finance','/api/state')).status,401);
 assert.equal((await f.request('/api/login',{email:f.clients.finance.email,password})).status,200);
});

test('certificate uses one rounding at fractional quantity and progress',async(t)=>{
 const f=await fixture();t.after(()=>f.close());
 const run=(role,action,data)=>f.must(f.action(role,action,data));
 const item=await run('owner','item',{project:f.project.id,name:'بند كسري',unit:'متر',quantity:'0.51',price:'0.01'});
 const other=await run('owner','item',{project:f.project.id,name:'بند كامل',unit:'وحدة',quantity:'1',price:'10'});
 for(const row of [item,other]) {
  const p=await run('owner','progress',{item:row.id,percent:'90'});
  await run('finance','approveProgress',{id:p.id,version:p.version});
 }
 const draft=await run('finance','certificate',{project:f.project.id});
 assert.equal(draft.rows.find((r)=>r.item===item.id).current,0);
 assert.equal(draft.gross,900);
});

test('WhatsApp retains an incoming notice if media fetch fails and processes later text in the same batch',async(t)=>{
 const env={META_GRAPH_VERSION:'v26.0',META_APP_SECRET:'synthetic-local-fixture',META_VERIFY_TOKEN:'synthetic-check',
  META_PHONE_ID:'1234567',META_ACCESS_TOKEN:'synthetic'};
 const f=await fixture(env);t.after(()=>f.close());
 const {receiveWhatsApp,downloadWhatsAppAttachment}=await import('../integrations.mjs');
 const payload={object:'whatsapp_business_account',entry:[{changes:[{field:'messages',value:{metadata:{phone_number_id:env.META_PHONE_ID},
  messages:[{id:uid(),type:'image',from:'201011223344',image:{id:'1001',caption:'فاتورة محفوظ نصها'}},
    {id:uid(),type:'audio',from:'12025550149',audio:{id:'1002'}},
    {id:uid(),type:'text',from:'201011223344',text:{body:'النص التالي'}}]}}]}]};
 const raw=Buffer.from(JSON.stringify(payload)), sig='sha256='+createHmac('sha256',env.META_APP_SECRET).update(raw).digest('hex');
 const config={...env,META_COMPANY_ID:f.org};
 let calls=0;
 assert.equal(await receiveWhatsApp(f.db,raw,sig,config,async()=>{calls++;throw new Error('simulated failure');}),3);
 assert.equal(calls,1);
 const state=await f.must(f.send('finance','/api/state'));
 assert.equal(state.inbox.length,3);
 const waiting=state.inbox.find((m)=>m.mediaId==='1001');
 assert.equal(waiting.mediaStatus,'failed');
 assert.equal(state.inbox.find((m)=>m.mediaId==='1002').status,'unlinked');
 const actor=f.db.lookupUser(f.org,state.user.id);
 assert.equal(await downloadWhatsAppAttachment(f.db,actor,waiting.id,config,async()=>({
   mime:png.mime,name:png.name,bytes:Buffer.from(png.content,'base64')})),true);
 const stored=(await f.must(f.send('finance','/api/state'))).inbox.find((m)=>m.id===waiting.id);
 assert.equal(stored.mediaStatus,'ready');
 assert.deepEqual(await f.must(f.send('finance','/api/media/'+stored.media.id)),Buffer.from(png.content,'base64'));
});
