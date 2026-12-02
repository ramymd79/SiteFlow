import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fixture,password,png,wav } from './fixture.mjs';

const require=createRequire(import.meta.url);
const playwright=require(process.env.SITEFLOW_PLAYWRIGHT || 'playwright');
const browserType=playwright[process.env.SITEFLOW_ENGINE || 'chromium'];
const f=await fixture();
let browser;
try {
 const chromium=browserType.name()==='chromium';
 browser=await browserType.launch({headless:true,executablePath:process.env.SITEFLOW_BROWSER,
  ...(chromium?{args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']}:{})});
 const contexts=[],errors=[];
 const open=async(role,mobile=false)=>{
  const context=await browser.newContext(mobile?{viewport:{width:typeof mobile==='number'?mobile:390,height:844},
   ...(browserType.name()==='firefox'?{}:{isMobile:true,hasTouch:true})}:{viewport:{width:1440,height:940}});
  contexts.push(context);
  if(process.env.SITEFLOW_GENERATED_AUDIO==='true'&&chromium)await context.addInitScript(()=>{
   if(!navigator.mediaDevices)return;
   navigator.mediaDevices.getUserMedia=async()=>{
    const audio=new AudioContext(),destination=audio.createMediaStreamDestination(),oscillator=audio.createOscillator();
    oscillator.connect(destination);oscillator.start();
    for(const track of destination.stream.getTracks()){
     const stop=track.stop.bind(track);track.stop=()=>{stop();void audio.close();};
    }
    return destination.stream;
   };
  });
  const page=await context.newPage();
  page.on('dialog',(dialog)=>dialog.accept());
  page.on('pageerror',(err)=>errors.push(err.message));
  await page.goto(f.url);
  await page.getByLabel('البريد الإلكتروني',{exact:true}).fill(f.clients[role].email);
  await page.getByLabel('كلمة السر',{exact:true}).fill(password);
  await page.getByRole('button',{name:'دخول',exact:true}).click();
  await page.getByRole('heading',{name:'ملخص العهد',exact:true}).waitFor();
  return {page,context};
 };
 const screen=async(p,label)=>{
  await p.getByRole('navigation').getByRole('link',{name:label,exact:true}).click();
  await p.getByRole('heading',{level:1,name:label,exact:true}).waitFor();
 };
 const fill=(p,k,v)=>p.locator('[name="'+k+'"]').fill(v);
 const click=(p,name)=>p.getByRole('button',{name,exact:true}).click();
 const ok=(p)=>p.locator('.notice[role=status]').getByText('اتحفظ بنجاح.',{exact:true}).waitFor();

 const owner=(await open('owner')).page;
 await screen(owner,'المشاريع والفريق');
 await fill(owner.locator('form[data-action=project]'),'name','موقع إضافي');
 await click(owner,'أضف المشروع');await ok(owner);
 await owner.locator('summary').filter({hasText:'موقع إضافي'}).waitFor();
 await owner.getByText('ادعُ عضو جديد',{exact:true}).click();
 const invite=owner.locator('form[data-action=invite]');
 await fill(invite,'name','مشرف مدعو');
 await fill(invite,'email','invited@example.test');
 await invite.locator('[name=role]').selectOption('supervisor');
 await invite.getByLabel('موقع النور',{exact:true}).check();
 await click(invite,'أنشئ رابط الدعوة');
 const inviteUrl=await owner.locator('#flash a').getAttribute('href');
 const newcomer=await browser.newPage();
 await newcomer.goto(inviteUrl);
 await newcomer.getByLabel('كلمة سر جديدة').fill(password);
 await click(newcomer,'فعّل حسابك');
 await newcomer.getByRole('heading',{name:'ملخص العهد',exact:true}).waitFor();
 assert.equal(await newcomer.getByRole('navigation').getByRole('link',{name:'المشاريع والفريق'}).count(),0);
 await newcomer.close();

 const accountant=(await open('finance')).page;
 const announce=async(name,sum)=>{
  const a=accountant.locator('form[data-action=advance]');
  await a.locator('[name=project]').selectOption(f.project.id);
  assert.ok(!(await a.locator('[name=person] option').allTextContents()).includes('صاحب الشركة'));
  await a.locator('[name=person]').selectOption(f.engineer.id);
  await fill(a,'name',name);await fill(a,'amount',sum);await fill(a,'note','إيصال عهدة '+name);
  await click(a,'افتح العهدة');await ok(accountant);
 };
 await screen(accountant,'العهد');await announce('عهدة قديمة','1000');await announce('عهدة ثانية','500');
 const tech=await open('engineer',true), engineer=tech.page;
 await screen(engineer,'سجّل مصروف');
 const capture=engineer.locator('form[data-action=capture]');
 assert.equal(await capture.locator('[name=reason]').isVisible(),false);
 assert.match(await capture.locator('[name=advance] option:checked').textContent(),/عهدة قديمة/);
 await capture.locator('[name=advance]').selectOption({label:'عهدة ثانية · 500.00'});
 await tech.context.setOffline(true);
 await fill(capture,'amount','200.25');await fill(capture,'description','فاتورة بلاط');
 await fill(capture,'category','خامات');await fill(capture,'originalText','أصل دليل البلاط');
 await capture.locator('[name=attachment]').setInputFiles({name:png.name,mimeType:png.mime,buffer:Buffer.from(png.content,'base64')});
 await click(capture,'احفظ على الجهاز');
 await engineer.locator('#draft-state').getByText('المسودة محفوظة على الجهاز.').waitFor();
 await click(capture,'إرسال للمشرف');
 await engineer.locator('#flash [role=alert]').waitFor();
 await tech.context.setOffline(false);
 await engineer.reload();
 await engineer.getByText('مسودة مسترجعة من الجهاز.',{exact:true}).waitFor();
 assert.equal(await capture.locator('[name=amount]').inputValue(),'200.25');
 assert.equal(await capture.locator('#file-state').textContent(),png.name);
 await click(capture,'إرسال للمشرف');
 await engineer.getByText('المصروف وصل لصندوق المشرف.',{exact:true}).waitFor();
 assert.equal(await engineer.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);

 const supervisor=(await open('supervisor')).page;
 await screen(supervisor,'المراجعة');
 const review=supervisor.locator('form[data-action=review]').first();
 await fill(review,'description','بلاط بعد مراجعة المشرف');
 await click(review,'إرسال للمالية');await ok(supervisor);
 await screen(accountant,'المراجعة');await click(accountant,'حدّث البيانات');
 const appr=accountant.locator('form[data-action=review]').first();
 await accountant.getByRole('heading',{name:'بلاط بعد مراجعة المشرف'}).waitFor();
 const mediaUrl=await accountant.getByRole('link',{name:/افتح الأصل/}).getAttribute('href');
 assert.deepEqual(await (await accountant.request.get(f.url+mediaUrl)).body(),Buffer.from(png.content,'base64'));
 await click(appr,'اعتماد');await ok(accountant);
 await screen(accountant,'العهد');
 const card=accountant.locator('section.card').filter({has:accountant.getByRole('heading',{name:'عهدة ثانية',exact:true})});
 await card.getByText('299.75',{exact:true}).waitFor();
 await screen(accountant,'إقفال وتقارير');
 const download=accountant.waitForEvent('download');
 await accountant.getByRole('link',{name:'الحركات المالية',exact:true}).click();
 assert.equal((await download).suggestedFilename(),'ledger.csv');

 await screen(engineer,'سجّل مصروف');
 await fill(capture,'amount','42');
 await fill(capture,'description','تسجيل عامل يومية');
 await fill(capture,'category','مصنعية');
 await capture.locator('[name=funding]').selectOption('personal');
 assert.equal(await capture.locator('[name=advance]').isVisible(),false);
 await capture.getByLabel('مصروف من غير فاتورة').check();
 assert.equal(await capture.locator('[name=reason]').isVisible(),true);
 await fill(capture,'reason','عامل يومية');
 await capture.locator('[name=attachment]').setInputFiles({name:wav.name,mimeType:wav.mime,buffer:Buffer.from(wav.content,'base64')});
 await click(capture,'حفظ على الخادم');
 await engineer.getByText('المسودة اتحفظت على الخادم.',{exact:true}).waitFor();
 await screen(engineer,'المراجعة');
 await click(engineer,'إرسال للمشرف');await ok(engineer);
 await click(supervisor,'حدّث البيانات');
 await click(supervisor,'إرسال للمالية');await ok(supervisor);
 await click(accountant,'حدّث البيانات');
 await screen(accountant,'المراجعة');
 const audio=accountant.locator('audio');
 await audio.waitFor();
 assert.deepEqual(await (await accountant.request.get(f.url+(await audio.getAttribute('src')))).body(),Buffer.from(wav.content,'base64'));
 await click(accountant,'اعتماد');await ok(accountant);
 if(chromium){
  await tech.context.grantPermissions(['microphone'],{origin:f.url});
  await screen(engineer,'سجّل مصروف');
  await click(capture,'ابدأ تسجيل صوت');
  await capture.getByRole('button',{name:'وقف التسجيل',exact:true}).waitFor();
  await click(capture,'وقف التسجيل');
  await capture.locator('#file-state').getByText(/تسجيل-المصروف\.(webm|mp4|ogg)/).waitFor();
 }

 await screen(owner,'البنود والمستخلصات');
 await owner.locator('summary').filter({hasText:'أضف بند'}).click();
 const item=owner.locator('form[data-action=item]');
 await item.locator('[name=project]').selectOption(f.project.id);
 await fill(item,'name','دهان الشقة');await fill(item,'unit','متر');
 await fill(item,'quantity','100');await fill(item,'price','200');
 await click(item,'احفظ البند');await ok(owner);
 await owner.locator('summary').filter({hasText:'سجّل إنجاز'}).click();
 const progress=owner.locator('form[data-action=progress]');
 await progress.locator('[name=item]').selectOption({label:'موقع النور · دهان الشقة'});
 await fill(progress,'percent','50');await click(progress,'أرسل الإنجاز');await ok(owner);
 await owner.locator('summary').filter({hasText:'دهان الشقة · 50٪'}).click();
 await click(owner.locator('form[data-action=approveProgress]'),'اعتماد');await ok(owner);
 await owner.locator('summary').filter({hasText:'جهّز مسودة مستخلص'}).click();
 const cert=owner.locator('form[data-action=certificate]');
 await cert.locator('[name=project]').selectOption(f.project.id);
 await fill(cert,'retention','100');await click(cert,'جهّز المسودة');await ok(owner);
 await owner.locator('summary').filter({hasText:'موقع النور · مسودة'}).click();
 await owner.getByText('9,900.00',{exact:true}).waitFor();
 await click(owner.locator('form[data-action=approveCertificate]'),'اعتماد');await ok(owner);
 await owner.locator('summary').filter({hasText:'أضف صورة للمشروع'}).click();
 const photo=owner.locator('form[data-action=photo]');
 await photo.locator('[name=project]').selectOption(f.project.id);
 await fill(photo,'name','صورة موقع مسموحة');
 await photo.locator('[name=attachment]').setInputFiles({name:png.name,mimeType:png.mime,buffer:Buffer.from(png.content,'base64')});
 await click(photo,'احفظ الصورة');await ok(owner);

 await screen(owner,'التسجيل من واتساب');
 const wa=owner.locator('form[data-action=simulator]');
 await fill(wa,'sender','01011223344');
 await wa.locator('[name=project]').selectOption(f.project.id);
 await fill(wa,'description','أجرة نقل من المحاكي');await fill(wa,'amount','80');await fill(wa,'category','مواصلات');
 await fill(wa,'originalText','دفعت ٨٠ جنيه مواصلات');
 await wa.getByLabel('مصروف من غير فاتورة').check();await fill(wa,'reason','مواصلات');
 await click(wa,'سجّل رسالة محاكاة');await ok(owner);
 await click(supervisor,'حدّث البيانات');
 await supervisor.getByRole('heading',{name:'أجرة نقل من المحاكي',exact:true}).waitFor();

 await screen(owner,'بوابة العميل');
 const portal=owner.locator('section.card').filter({has:owner.getByRole('heading',{name:'موقع النور',exact:true})});
 await portal.getByLabel('اعرض الإنجاز المعتمد').check();
 await portal.getByLabel('صورة · صورة موقع مسموحة').check();
 await portal.getByLabel(/مستخلص ·/).check();
 await click(portal,'أصدر رابط خاص');
 const publicUrl=await owner.locator('#flash a').getAttribute('href');
 const external=await browser.newPage();
 await external.goto(publicUrl);
 await external.getByRole('heading',{name:'موقع النور',exact:true}).waitFor();
 await external.getByRole('heading',{name:'الصور',exact:true}).waitFor();
 await external.getByRole('heading',{name:'المستخلصات',exact:true}).waitFor();
 assert.equal(await external.getByRole('link',{name:'العهد',exact:true}).count(),0);
 await click(portal,'اقفل الرابط');await ok(owner);
 await external.reload();
 await external.getByRole('heading',{name:'رابط المشروع غير متاح'}).waitFor();
 await external.close();

 await screen(accountant,'العهد');
 const checked=accountant.locator('section.card').filter({has:accountant.getByRole('heading',{name:'عهدة ثانية',exact:true})});
 await checked.getByText('جرد وتسجيل فرق',{exact:true}).click();
 const difference=checked.locator('form[data-action=difference]');
 await fill(difference,'counted','290');await fill(difference,'note','جرد العهدة');
 await click(difference,'سجّل الفرق');await ok(accountant);
 await screen(accountant,'إقفال وتقارير');
 const differences=accountant.locator('section.card').filter({has:accountant.getByRole('heading',{name:'فروق الجرد',exact:true})});
 await differences.locator('summary').first().click();
 const resolve=accountant.locator('form[data-action=resolveDifference]');
 await resolve.locator('[name=type]').selectOption('adjust');await fill(resolve,'note','معالجة الجرد');
 await click(resolve,'احفظ المعالجة');await ok(accountant);
 await screen(accountant,'العهد');
 await checked.getByText('290.00',{exact:true}).waitFor();
 await screen(accountant,'إقفال وتقارير');
 await accountant.getByText('سجّل تحصيل من عميل',{exact:true}).click();
 const receipt=accountant.locator('form[data-action=receipt]').first();
 await receipt.locator('[name=project]').selectOption(f.project.id);
 await fill(receipt,'amount','1000');await fill(receipt,'note','دفعة عميل للاختبار');
 await click(receipt,'احفظ التحصيل');await ok(accountant);
 await accountant.getByText('حركات التحصيل السابقة',{exact:true}).click();
 const cashRow=accountant.getByRole('row').filter({hasText:'دفعة عميل للاختبار'});
 await cashRow.getByText('عكس القيد',{exact:true}).click();
 const reverse=cashRow.locator('form[data-action=reverseEntry]');
 await fill(reverse,'note','القيمة كانت أقل');await click(reverse,'سجّل عكس القيد');await ok(accountant);
 await accountant.getByText('حركات التحصيل السابقة',{exact:true}).click();
 await cashRow.getByText('سجّل تحصيل بديل بنفس المرجع',{exact:true}).click();
 const replacement=cashRow.locator('form[data-action=receipt]');
 await fill(replacement,'amount','850.25');await fill(replacement,'note','المبلغ الصحيح');
 await click(replacement,'احفظ التحصيل البديل');await ok(accountant);
 await accountant.locator('section.card').filter({has:accountant.getByRole('heading',{name:'صرف وتحصيل المشروعات',exact:true})})
  .locator('table').first().getByText('850.25',{exact:true}).waitFor();
 const compact=(await open('owner',320)).page;
 for(const section of ['العهد','المراجعة','إقفال وتقارير','المشاريع والفريق','البنود والمستخلصات','بوابة العميل','التسجيل من واتساب','سجل المراجعة']){
  await screen(compact,section);
  assert.equal(await compact.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true,section+' overflows the page');
  assert.ok(await compact.locator('nav a').evaluateAll((links)=>links.every((link)=>{
   const rect=link.getBoundingClientRect();return rect.left>=0&&rect.right<=innerWidth;
  })),section+' clips the navigation');
  assert.equal(await compact.evaluate(()=>document.documentElement.dir),'rtl');
 }
 assert.deepEqual(errors,[]);
 for(const c of contexts)await c.close();
 console.log('Browser checks passed: owner, mobile engineer, supervisor, accountant, client; invite, offline draft, media, finance, CSV, contract, WhatsApp simulator and revocation.');
} finally {
 await browser?.close();
 await f.close();
}
