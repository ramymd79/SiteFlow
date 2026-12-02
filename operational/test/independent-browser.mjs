import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fixture,password} from './fixture.mjs';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.SITEFLOW_PLAYWRIGHT||'playwright');
const f=await fixture();
const browser=await chromium.launch({headless:true,executablePath:process.env.SITEFLOW_BROWSER,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
const failures=[];let checked=0;
async function check(name,fn){if(process.env.SITEFLOW_REVIEW_CASE&&!name.includes(process.env.SITEFLOW_REVIEW_CASE))return;try{await fn();checked++;console.log('PASS '+name);}catch(error){failures.push({name,error:error.message});console.log('FAIL '+name+': '+error.message);}}
async function open(role,width=1440,init){
 const context=await browser.newContext({viewport:{width,height:900},permissions:['microphone']});
 if(init)await context.addInitScript(init);
 const page=await context.newPage();page.setDefaultTimeout(5000);
 await page.goto(f.url);
 await page.getByLabel('البريد الإلكتروني',{exact:true}).fill(f.clients[role].email);
 await page.getByLabel('كلمة السر',{exact:true}).fill(password);
 await page.getByRole('button',{name:'دخول',exact:true}).click();
 await page.getByRole('heading',{name:'ملخص العهد',exact:true}).waitFor();return {page,context};
}
async function screen(page,name){await page.getByRole('navigation').getByRole('link',{name,exact:true}).click();await page.getByRole('heading',{name,exact:true,level:1}).waitFor();}
try{
 await check('proxy outage produces a useful Arabic error without parser internals',async()=>{
  const page=await browser.newPage();try{
   await page.goto(f.url);await page.route('**/api/login',route=>route.fulfill({status:503,contentType:'text/plain',body:'SiteFlow is restarting'}));
   await page.getByLabel('البريد الإلكتروني',{exact:true}).fill(f.clients.owner.email);
   await page.getByLabel('كلمة السر',{exact:true}).fill(password);
   await page.getByRole('button',{name:'دخول',exact:true}).click();
   const error=page.locator('.form-error');await error.waitFor();
   assert.equal(await error.textContent(),'البرنامج مش متاح دلوقتي. جرّب تاني بعد شوية.');
  }finally{await page.close();}
 });
 await check('microphone permission resolving after leaving capture stops every acquired track',async()=>{
  const {page,context}=await open('engineer',390,()=>{
   if(!navigator.mediaDevices)return;
   let release;const gate=new Promise(r=>release=r);window.__releaseMic=release;window.__micRequests=0;window.__micTracks=[];
   navigator.mediaDevices.getUserMedia=async(...args)=>{window.__micRequests++;await gate;const audio=new AudioContext(),destination=audio.createMediaStreamDestination(),oscillator=audio.createOscillator();oscillator.connect(destination);oscillator.start();window.__micAudio=audio;const stream=destination.stream;window.__micTracks=stream.getTracks();return stream;};
  });
  try{
   await screen(page,'سجّل مصروف');await page.getByRole('button',{name:'ابدأ تسجيل صوت',exact:true}).click();
   await screen(page,'العهد');await page.evaluate(()=>window.__releaseMic());
   await page.waitForFunction(()=>window.__micTracks.length>0);
   await page.waitForFunction(()=>window.__micTracks.every(t=>t.readyState==='ended'),{},{timeout:2000});
  }catch(error){console.log('MIC_DIAGNOSTIC '+JSON.stringify(await page.evaluate(()=>({requests:window.__micRequests,tracks:window.__micTracks.length,media:!!navigator.mediaDevices,recorder:!!window.MediaRecorder,types:['audio/webm','audio/mp4','audio/ogg'].map(t=>[t,window.MediaRecorder?.isTypeSupported(t)]),flash:document.querySelector('#flash')?.textContent}))));throw error;}finally{await context.close();}
 });
 await check('refresh cancellation preserves unsaved project input',async()=>{
  const {page,context}=await open('owner');let dialogs=0;page.on('dialog',d=>{dialogs++;void d.dismiss();});
  try{
   await screen(page,'المشاريع والفريق');const input=page.locator('form[data-action=project] [name=name]');
   await input.fill('اسم لسه ما اتحفظش');await page.getByRole('button',{name:'حدّث البيانات',exact:true}).click();
   await page.waitForTimeout(200);
   assert.equal(await input.inputValue(),'اسم لسه ما اتحفظش');assert.equal(dialogs,1);
  }finally{await context.close();}
 });
 await check('audit timestamps match Cairo dates across the UTC midnight boundary',async()=>{
  f.db.add(f.org,'audit',{actor:'dummy-reviewer',actorName:'مراجع توقيت مستقل',action:'project',at:'2026-12-01T22:30:00.000Z',target:'dummy',after:{name:'اختبار التوقيت'}});
  const {page,context}=await open('owner');
  try{
   await screen(page,'سجل المراجعة');
   const row=page.getByRole('row').filter({hasText:'مراجع توقيت مستقل'});
   assert.ok((await row.textContent()).includes('2026-12-02 00:30'));
  }finally{await context.close();}
 });
 await check('text input boundaries have sufficient contrast on their background',async()=>{
  const {page,context}=await open('owner');
  try{
   await screen(page,'المشاريع والفريق');
   const [border,background]=await page.locator('form[data-action=project] input[name=name]').evaluate(el=>[getComputedStyle(el).borderColor,getComputedStyle(el).backgroundColor]);
   const luminance=color=>color.match(/[\d.]+/g).slice(0,3).map(Number).map(v=>{v/=255;return v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4;}).reduce((sum,v,i)=>sum+v*[0.2126,0.7152,0.0722][i],0);
   const [a,b]=[luminance(border),luminance(background)].sort((a,b)=>b-a);
   assert.ok((a+0.05)/(b+0.05)>=3,'Input boundary contrast is '+((a+0.05)/(b+0.05)).toFixed(2)+':1');
  }finally{await context.close();}
 });
 await check('mobile layouts, RTL and accessible controls remain usable at narrow and wide widths',async()=>{
  for(const width of [320,390,1440]){
   const {page,context}=await open('owner',width);
   try{for(const name of ['العهد','المراجعة','إقفال وتقارير','المشاريع والفريق','البنود والمستخلصات','بوابة العميل','التسجيل من واتساب','سجل المراجعة']){
    await screen(page,name);
    if(name==='المشاريع والفريق')console.log('VISUAL '+JSON.stringify({name:'projects-'+width+'.png',base64:(await page.screenshot()).toString('base64')}));
    const result=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth>innerWidth,dir:document.documentElement.dir,
      missing:[...document.querySelectorAll('input:not([type=hidden]),select,textarea')].filter(e=>!e.labels?.length&&!e.getAttribute('aria-label')).map(e=>e.name)}));
    assert.equal(result.overflow,false,name+' at '+width);assert.equal(result.dir,'rtl');assert.deepEqual(result.missing,[]);
   }}finally{await context.close();}
  }
 });
}finally{await browser.close();await f.close();}
console.log(JSON.stringify({checked,failures}));assert.deepEqual(failures,[]);
