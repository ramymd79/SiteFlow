import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './fixture.mjs';
import {decimal,phoneNumber} from '../domain.mjs';
import {localSuggestion,evidence} from '../integrations.mjs';

test('suggestions preserve the complete grouped monetary amount and never take a partial amount',()=>{
  for(const text of ['دفعت 1,200.50 جنيه خامات','دفعت ١٬٢٠٠٫٥٠ جنيه خامات','دفعت ۱٬۲۰۰٫۵۰ جنيه خامات']){
    assert.equal(localSuggestion(text).amount,'1200.50',text);
  }
  for(const text of ['دفعت 12,34.50 جنيه','دفعت 123.456 جنيه','دفعت -150 جنيه','دفعت 1.200,50 جنيه']){
    assert.equal(localSuggestion(text).amount,'',text);
  }
  assert.equal(localSuggestion('دفعت ١٢٠٫٥٠ جنيه مواصلات').amount,'120.50');
});

test('Arabic and Persian phone digits identify the same Egyptian sender',()=>{
  assert.equal(phoneNumber('٠١٠١١٢٢٣٣٤٤'),'201011223344');
  assert.equal(phoneNumber('+٢٠ ١٠١١٢٢٣٣٤٤'),'201011223344');
  assert.equal(phoneNumber('۰۱۰۱۱۲۲۳۳۴۴'),'201011223344');
  assert.equal(phoneNumber('01011223344'),'201011223344');
});

test('independent money model survives repeated corrections, void, reimburse/recovery and closing an advance',async(t)=>{
  const f=await fixture();t.after(()=>f.close());
  const act=(r,a,d)=>f.must(f.action(r,a,d));
  let a=await f.addAdvance('عهدة مستقلة','1000.05');
  await act('finance','advanceMove',{id:a.id,version:a.version,type:'topup',amount:'200.10',note:'تغذية مستقلة'});
  let e=await act('engineer','capture',f.captureData({amount:'300.25'}));
  e=await act('supervisor','review',f.formOf(e,{type:'send'}));
  e=await act('finance','review',f.formOf(e,{type:'approve'}));
  const balance=async()=>{const s=await f.must(f.send('finance','/api/state'));return [s.advances.find(x=>x.id===a.id).balance,s.summaries.find(x=>x.id===f.project.id).cost];};
  assert.deepEqual(await balance(),[89990,30025]);
  for(const [amount,cash,cost]of [['400.75',79940,40075],['100.01',110014,10001]]){
    e=await act('finance','correct',{id:e.id,version:e.version,amount,description:'تصحيح مستقل',note:'مرجع المراجعة'});
    assert.deepEqual(await balance(),[cash,cost]);
  }
  e=await act('finance','correct',{id:e.id,version:e.version,void:true,note:'إلغاء موثق'});
  assert.deepEqual(await balance(),[120015,0]);
  let personal=await act('engineer','capture',f.captureData({amount:'50.25',funding:'personal'}));
  personal=await act('supervisor','review',f.formOf(personal,{type:'send'}));
  personal=await act('finance','review',f.formOf(personal,{type:'approve'}));
  await act('finance','reimburse',{id:personal.id,expected:5025,note:'سداد مستقل'});
  personal=await act('finance','correct',{id:personal.id,version:personal.version,void:true,note:'إلغاء بعد السداد'});
  let s=await f.must(f.send('finance','/api/state'));
  assert.equal(s.expenses.find(x=>x.id===personal.id).due,-5025);
  await act('finance','reimburse',{id:personal.id,expected:-5025,note:'استرداد السداد'});
  assert.deepEqual(await balance(),[120015,0]);
  a=(await f.must(f.send('finance','/api/state'))).advances.find(x=>x.id===a.id);
  await act('finance','advanceMove',{id:a.id,version:a.version,type:'return',amount:'1200.15',note:'رد كامل الرصيد'});
  a=(await f.must(f.send('finance','/api/state'))).advances.find(x=>x.id===a.id);
  await act('finance','advanceMove',{id:a.id,version:a.version,type:'settle',note:'تسوية مستقلة'});
  assert.deepEqual(await balance(),[0,0]);
});

test('out-of-order progress approvals and simultaneous certificate drafts cannot double bill',async(t)=>{
  const f=await fixture();t.after(()=>f.close());const act=(r,a,d)=>f.must(f.action(r,a,d));
  const item=await act('owner','item',{project:f.project.id,name:'اختبار تقدم مستقل',unit:'متر',quantity:'100',price:'10'});
  const earlier=await act('supervisor','progress',{item:item.id,percent:'90'});
  const later=await act('supervisor','progress',{item:item.id,percent:'50'});
  await act('finance','approveProgress',{id:later.id,version:later.version});
  await act('finance','approveProgress',{id:earlier.id,version:earlier.version});
  assert.equal((await f.must(f.send('owner','/api/state'))).items.find(x=>x.id===item.id).percent,9000);
  const drafts=await Promise.all([act('finance','certificate',{project:f.project.id}),act('finance','certificate',{project:f.project.id})]);
  const result=await Promise.all(drafts.map(d=>f.action('finance','approveCertificate',{id:d.id,version:d.version})));
  assert.deepEqual(result.map(r=>r.status).sort(),[200,400]);
  const s=await f.must(f.send('owner','/api/state'));assert.equal(s.certificates.length,1);assert.equal(s.certificates[0].gross,90000);
});

test('amount validation and attachment signatures reject malformed lower-trust input',()=>{
  assert.equal(decimal('۱۲۳٫۴۵'),12345);
  for(const v of ['-1','1e3','1.001','Infinity','NaN','1,000','١٫٢٫٣'])assert.throws(()=>decimal(v));
  assert.throws(()=>evidence({mime:'image/png',name:'x.png',content:Buffer.from('<script>bad</script>').toString('base64')}));
});


test('pending cancellation unblocks membership changes while role checks and AI settings stay enforced',async(t)=>{
 const f=await fixture();t.after(()=>f.close());const act=(r,a,d)=>f.must(f.action(r,a,d));
 const e=await act('engineer','capture',f.captureData({funding:'personal',draft:true}));
 let p=(await f.must(f.send('owner','/api/state'))).projects.find(p=>p.id===f.project.id);
 assert.equal((await f.action('owner','members',{id:p.id,version:p.version,members:p.members.filter(x=>x!==f.engineer.id)})).status,409);
 assert.equal((await f.action('supervisor','cancelPending',{id:e.id,version:e.version,note:'غير مسموح'})).status,403);
 await act('finance','cancelPending',{id:e.id,version:e.version,note:'إلغاء موثق قبل تغيير الفريق'});
 await act('owner','members',{id:p.id,version:p.version,members:p.members.filter(x=>x!==f.engineer.id)});
 assert.equal((await f.send('engineer','/api/media/'+e.original.media.id)).status,403);
 assert.equal((await f.action('engineer','aiSettings',{enabled:true})).status,403);
 await act('owner','aiSettings',{enabled:true});
 assert.equal((await f.must(f.send('finance','/api/state'))).aiEnabled,true);
 await act('owner','aiSettings',{enabled:false});
 assert.equal((await f.must(f.send('owner','/api/state'))).ledger.length,0);
});

test('unknown WhatsApp sender is linked explicitly, media retried, classified once and other notices dismissed',async(t)=>{
 const env={META_GRAPH_VERSION:'v26.0',META_APP_SECRET:'dummy-review-secret',META_VERIFY_TOKEN:'dummy',META_PHONE_ID:'1234567',META_ACCESS_TOKEN:'dummy'};
 const f=await fixture(env);t.after(()=>f.close());const act=(r,a,d)=>f.must(f.action(r,a,d));
 const {createHmac}=await import('node:crypto');const {receiveWhatsApp,downloadWhatsAppAttachment}=await import('../integrations.mjs');
 const {token}=await act('owner','invite',{role:'engineer',email:'new-engineer@example.test',name:'مهندس ربط جديد',phone:'',projects:[f.project.id]});
 await f.must(f.request('/api/join',{token,password:'independent-dummy-password!'}),201);
 let state=await f.must(f.send('owner','/api/state'));const who=state.users.find(u=>u.email==='new-engineer@example.test');
 const payload={object:'whatsapp_business_account',entry:[{changes:[{field:'messages',value:{metadata:{phone_number_id:env.META_PHONE_ID},messages:[
  {id:'independent-image',type:'image',from:'201022233344',image:{id:'1003',caption:'صورة أصلية'}},
  {id:'independent-text',type:'text',from:'201022233344',text:{body:'نص للاختبار'}}]}}]}]};
 const raw=Buffer.from(JSON.stringify(payload)),sig='sha256='+createHmac('sha256',env.META_APP_SECRET).update(raw).digest('hex');
 assert.equal(await receiveWhatsApp(f.db,raw,sig,{...env,META_COMPANY_ID:f.org},async()=>{throw new Error('must not fetch unlinked sender');}),2);
 state=await f.must(f.send('owner','/api/state'));let image=state.inbox.find(m=>m.mediaId==='1003');assert.equal(image.status,'unlinked');
 await act('owner','linkMessage',{id:image.id,version:image.version,person:who.id,note:'تحقق من الموبايل'});
 state=await f.must(f.send('owner','/api/state'));image=state.inbox.find(m=>m.id===image.id);
 assert.equal(image.person,who.id);assert.equal(image.status,'new');
 await downloadWhatsAppAttachment(f.db,{id:state.user.id,company:f.org,role:'owner'},image.id,{...env,META_COMPANY_ID:f.org},async()=>({mime:'image/png',name:'fixture.png',bytes:Buffer.from((await import('./fixture.mjs')).png.content,'base64')}));
 state=await f.must(f.send('owner','/api/state'));image=state.inbox.find(m=>m.id===image.id);
 const input={id:image.id,version:image.version,project:f.project.id,amount:'125.25',description:'مصروف من رسالة',category:'خامات',funding:'personal'};
 await act('finance','classifyMessage',input);assert.equal((await f.action('finance','classifyMessage',input)).status,409);
 const text=(await f.must(f.send('owner','/api/state'))).inbox.find(m=>m.external==='independent-text');
 await act('finance','dismissMessage',{id:text.id,version:text.version,note:'مكرر في الأصل'});
 state=await f.must(f.send('owner','/api/state'));assert.equal(state.inbox.length,0);assert.equal(state.expenses.length,1);assert.equal(state.ledger.length,0);
});

test('external suggestions require consent and keep financial treatment outside model output',async()=>{
 const {proposal}=await import('../integrations.mjs');const previous=globalThis.fetch;const calls=[];
 try{
  globalThis.fetch=async(url,options)=>{calls.push({url,body:JSON.parse(options.body)});return new Response(JSON.stringify({output:[{content:[{type:'output_text',text:JSON.stringify({amount:'-120',description:'اقتراح فقط',category:'خامات'})}]}]}),{status:200});};
  const env={OPENAI_API_KEY:'dummy-never-networked',OPENAI_EXPENSE_MODEL:'dummy-model'};
  assert.equal((await proposal({originalText:'دفعت ١٢ جنيه',consent:false},undefined,env)).method,'local');assert.equal(calls.length,0);
  const suggestion=await proposal({originalText:'فاتورة',consent:true},undefined,env);
  assert.equal(suggestion.amount,'');assert.equal(suggestion.method,'ai');assert.equal(calls.length,1);
  assert.equal(calls[0].body.store,false);assert.equal(calls[0].body.tools,undefined);
 }finally{globalThis.fetch=previous;}
});

test('CSV neutralizes project-name formulas and never exports another company',async(t)=>{
 const f=await fixture();t.after(()=>f.close());
 await f.must(f.action('owner','project',{name:'=1+1',client:'اختبار مصطنع'}));
 const csv=String(await f.must(f.send('finance','/api/export/projects')));assert.ok(csv.includes('"\'=1+1"'));
 const other=String(await f.must(f.send('other','/api/export/projects')));assert.ok(!other.includes('=1+1'));
});
