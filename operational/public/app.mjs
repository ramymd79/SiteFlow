const root = document.querySelector('#app');
const names = {owner:'مالك الشركة',finance:'المحاسب',engineer:'مهندس',supervisor:'مشرف',draft:'مسودة',supervisor_status:'مستني المشرف',finance_status:'مستني المالية',
 returned_engineer:'راجع للمهندس',returned_supervisor:'راجع للمشرف',approved:'معتمد',rejected:'مرفوض',voided:'ملغي',open:'مفتوحة',closed:'متسوّية',
 pending:'مستني الاعتماد',issue:'تسليم',opening:'رصيد افتتاحي',topup:'تغذية',return:'رد',settle:'تسوية',expense:'مصروف',reversal:'عكس حركة',
 difference:'معالجة فرق',receipt:'تحصيل',reimburse:'تعويض',recover:'رد تعويض',reopen:'إعادة فتح',web:'المتصفح',simulator:'محاكي واتساب',whatsapp:'واتساب'};
const screens = {home:'ملخص العهد',capture:'سجّل مصروف',advances:'العهد',review:'المراجعة',close:'إقفال وتقارير',projects:'المشاريع والفريق',
 contracts:'البنود والمستخلصات',portal:'بوابة العميل',whatsapp:'التسجيل من واتساب',audit:'سجل المراجعة'};
const h=(x)=>String(x??'').replace(/[&<>"']/g,(m)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const status=(x)=>names[x+'_status']||names[x]||x;
const number=new Intl.NumberFormat('en-EG',{minimumFractionDigits:2,maximumFractionDigits:2});
const cairoClock=new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function localTime(value){
 const parts=Object.fromEntries(cairoClock.formatToParts(new Date(value)).map(p=>[p.type,p.value]));
 return parts.year+'-'+parts.month+'-'+parts.day+' '+parts.hour+':'+parts.minute;
}
const money=(c)=>'<bdi class="money">'+number.format((c||0)/100)+'</bdi> جنيه';
const egp=(c)=>c==null?'':(c/100).toFixed(2);
const ltr=(value)=>'\u2066'+value+'\u2069';
const value=(k,v)=>'<input type="hidden" name="'+k+'" value="'+h(v)+'">';
const input=(k,l,v='',attrs='')=>'<label>'+h(l)+'<input name="'+k+'" value="'+h(v)+'" '+attrs+'></label>';
const area=(k,l,v='',attrs='')=>'<label class="wide">'+h(l)+'<textarea name="'+k+'" '+attrs+'>'+h(v)+'</textarea></label>';
const select=(k,l,opts,v='',blank='اختار…')=>'<label>'+h(l)+'<select name="'+k+'">'+(blank?'<option value="">'+h(blank)+'</option>':'')+
 opts.map(([id,name])=>'<option value="'+h(id)+'"'+(id===v?' selected':'')+'>'+h(name)+'</option>').join('')+'</select></label>';
const check=(k,l,yes=false,v='on')=>'<label class="check"><input type="checkbox" name="'+k+'" value="'+h(v)+'"'+(yes?' checked':'')+'>'+h(l)+'</label>';
const btn=(l,style='',key='',v='')=>'<button class="'+style+'"'+(key?' name="'+key+'" value="'+h(v)+'"':'')+'>'+h(l)+'</button>';
const tool=(l,id)=>'<button type="button" class="secondary" data-tool="'+id+'">'+h(l)+'</button>';
const link=(l,url,style='secondary')=>'<a class="action '+style+'" href="'+h(url)+'">'+h(l)+'</a>';
const form=(action,fields,buttons)=>'<form data-action="'+action+'"><div class="fields">'+fields+'</div><div class="actions">'+buttons+'</div></form>';
const card=(l,body)=>'<section class="card"><h2>'+h(l)+'</h2>'+body+'</section>';
const detail=(l,body)=>'<details><summary>'+h(l)+'</summary>'+body+'</details>';
const badge=(l,w=false)=>'<span class="badge'+(w?' warn':'')+'">'+h(l)+'</span>';
const empty=(l='مفيش بيانات لسه.')=>'<p class="muted">'+h(l)+'</p>';
const table=(head,rows,l)=>rows.length?'<div class="table"><table><thead><tr>'+head.map((x)=>'<th scope="col">'+h(x)+'</th>').join('')+
 '</tr></thead><tbody>'+rows.map((r)=>'<tr>'+r.map((x)=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>':empty(l);
const countCards=(items)=>'<div class="grid">'+items.map(([l,v])=>'<div class="metric"><p>'+h(l)+'</p><strong>'+v+'</strong></div>').join('')+'</div>';
const amount=(v='')=>input('amount','المبلغ بالجنيه',v,'inputmode="decimal" required');
const note=(l='اكتب السبب أو المرجع')=>area('note',l,'','maxlength="280"');
const date=(k,l,v)=>input(k,l,v,'type="date" required');
const attachment=(accept='image/jpeg,image/png,image/webp,application/pdf,audio/*')=>'<label class="wide">الدليل الأصلي<input type="file" name="attachment" accept="'+accept+'"><small>صورة أو صوت أو ملف لحد ٨ ميجابايت.</small></label>';
const orig=(v='')=>area('originalText','نص الدليل أو الرسالة الأصلية',v,'maxlength="6000"');
const entity=(e)=>value('id',e.id)+value('version',e.version);
const media=(m,url='/api/media/'+encodeURIComponent(m?.id||''))=>!m?'':(m.mime.startsWith('image/')?'<img loading="lazy" class="evidence" alt="'+h(m.name)+'" src="'+h(url)+'">':
 m.mime.startsWith('audio/')?'<audio controls preload="none" src="'+h(url)+'"></audio>':'')+
 '<p><a href="'+h(url)+'" target="_blank" rel="noopener">افتح الأصل · '+h(m.name)+'</a></p>';
let s,filter='',query='',flash,busy=false,draft,activeUser='',captureId=crypto.randomUUID(),draftQueue=Promise.resolve(),recording,recordingPending=false;
const finance=()=>['owner','finance'].includes(s.user.role);
const owner=()=>s.user.role==='owner';
const pname=(id)=>s.projects.find((p)=>p.id===id)?.name||'مشروع';
const uname=(id)=>s.users.find((u)=>u.id===id)?.name||(s.user.id===id?s.user.name:'');
const projects=()=>s.projects.map((p)=>[p.id,p.name]);
const project=(v='',opts=projects())=>select('project','المشروع',opts,v);
const scoped=(rows)=>rows.filter((r)=>!filter||(r.project||r.id)===filter);
const pending=(e)=>!['approved','rejected','voided'].includes(e.status);
const tabs=()=>finance()?['home','advances','review','close','projects','contracts',...(owner()?['portal']:[]),'whatsapp','audit']:
 s.user.role==='supervisor'?['home','review','advances','contracts']:['home','capture','advances','review'];
const current=()=>tabs().includes(location.hash.slice(1))?location.hash.slice(1):'home';
const projectFilter=()=>s.projects.length<2?'':card('تصفية',select('filter','المشروع',projects(),filter,'كل المشاريع'));
function alertUser(text,error=false,url='') {flash={text,error,url};showFlash();}
function showFlash() {
 const spot=document.querySelector('#flash');
 if(spot)spot.innerHTML=flash?'<div class="notice'+(flash.error?' error':'')+'" role="'+(flash.error?'alert':'status')+'">'+h(flash.text)+
 (flash.url?'<p><a target="_blank" rel="noopener" href="'+h(flash.url)+'">'+h(flash.url)+'</a></p>'+tool('انسخ الرابط','copy'):'')+'</div>':'';
}
async function api(path,data) {
 const tunnelHeaders=/\.(?:ngrok-free\.(?:app|dev)|ngrok\.(?:app|dev|io))$/.test(location.hostname)?{'ngrok-skip-browser-warning':'1'}:{};
 const res=await fetch(path,{headers:tunnelHeaders,cache:'no-store',signal:AbortSignal.timeout(20000),...(data===undefined?{}:{method:'POST',headers:{...tunnelHeaders,'Content-Type':'application/json'},body:JSON.stringify(data)})});
 let result;
 try{result=await res.json();}
 catch{throw Object.assign(new Error('البرنامج مش متاح دلوقتي. جرّب تاني بعد شوية.'),{status:res.ok?502:res.status});}
 if(result!==null&&(typeof result!=='object'||Array.isArray(result)))throw new Error('البرنامج مش متاح دلوقتي. جرّب تاني بعد شوية.');
 if(!res.ok)throw Object.assign(new Error((result?.error||'البرنامج مش متاح دلوقتي. جرّب تاني بعد شوية.')+(res.status===500&&result?.requestId?' · '+result.requestId:'')),{status:res.status});
 return result;
}
function device(mode,fn) {
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open('siteflow-browser',1);
  request.onupgradeneeded=()=>request.result.createObjectStore('drafts');
  request.onerror=()=>reject(request.error);
  request.onsuccess=()=>{
   const db=request.result,tx=db.transaction('drafts',mode),op=fn(tx.objectStore('drafts'));
   tx.oncomplete=()=>{db.close();resolve(op.result);};tx.onabort=()=>{db.close();reject(tx.error);};
  };
 });
}
function saveDraft(data,key=activeUser) {draftQueue=draftQueue.catch(()=>{}).then(()=>device('readwrite',(st)=>data?st.put(data,key):st.delete(key)));return draftQueue;}
async function state() {
 s=await api('/api/state');
 if(activeUser!==s.user.id) {
  activeUser=s.user.id;
  draft=await draftQueue.catch(()=>{}).then(()=>device('readonly',(st)=>st.get(activeUser))).catch(()=>null);
  captureId=draft?.content.id||crypto.randomUUID();
 }
}
function auth(token='') {
 root.innerHTML='<main class="welcome"><bdi class="brand">SiteFlow</bdi><h1>'+(token?'فعّل حسابك':'ادخل على عُهد المواقع')+'</h1>'+
 '<p class="muted">'+(token?'رابط الدعوة بيتستخدم مرة واحدة. اختار كلمة سر جديدة.':'تابع عهد ومصروفات المواقع من مكان واحد.')+'</p><div id="flash"></div>'+
 (token?form('join',value('token',token)+input('password','كلمة سر جديدة','','type="password" autocomplete="new-password" required minlength="12"'),btn('فعّل حسابك')):
  form('login',input('email','البريد الإلكتروني','','type="email" autocomplete="username" required dir="ltr"')+
  input('password','كلمة السر','','type="password" autocomplete="current-password" required minlength="12"'),btn('دخول')))+'</main>';showFlash();
}
function render() {
 if(!s)return auth();
 const key=current();
 const panels={home,capture,advances,review,close,projects:company,contracts,portal,whatsapp,audit:()=>card('سجل المراجعة',auditTable(s.audit))};
 root.innerHTML='<a class="skip" href="#main" data-tool="skip">روح للمحتوى</a><div class="shell"><aside class="sidebar"><div class="line"><bdi class="brand">SiteFlow</bdi>'+tool('خروج','logout')+
  '</div><small>'+h(s.company)+' · '+h(names[s.user.role])+'</small><nav aria-label="أقسام البرنامج">'+tabs().map((k)=>'<a href="#'+k+'"'+
  (k===key?' aria-current="page"':'')+'>'+screens[k]+'</a>').join('')+'</nav></aside><main id="main" tabindex="-1" class="workspace"><header class="topbar"><div><p class="muted">'+
  h(s.company)+' · '+h(s.user.name)+'</p><h1 tabindex="-1">'+screens[key]+'</h1></div>'+tool('حدّث البيانات','refresh')+'</header>'+
  (s.capabilities?.preview?'<p class="notice">نسخة تجربة. استخدم بيانات ومرفقات مصطنعة فقط.</p>':'')+
  '<div id="flash" aria-live="polite"></div>'+panels[key]()+'</main></div>';
 showFlash();
 for(const f of root.querySelectorAll('form'))syncExpenseFields(f);
}
function home() {
 const open=s.advances.filter((a)=>a.status==='open'), role=s.user.role;
 const needs=s.expenses.filter((e)=>(role==='engineer'?['draft','returned_engineer']:role==='supervisor'?['supervisor','returned_supervisor']:['finance']).includes(e.status));
 const task=role==='engineer'?'capture':role==='supervisor'?'review':'advances';
 return '<section class="hero"><small>دورة عهد المواقع</small><h2>'+(role==='engineer'?'سجّل مصروف الموقع وقت ما يحصل.':'تابع العهد واللي محتاج قرار.')+
  '</h2>'+link(screens[task],'#'+task,'')+'</section>'+countCards([['الرصيد المتاح',money(open.reduce((n,a)=>n+a.balance,0))],['عهد مفتوحة',open.length],['حركات محتاجة تدخلك',needs.length]])+
  card('حركات محتاجة تدخلك',table(['المشروع','المصروف','القيمة','الحالة'],needs.slice(0,8).map((e)=>[h(pname(e.project)),h(e.description),money(e.amount),badge(status(e.status),true)])))+
  (finance()?card('تنبيهات الحسابات','<p>فروق مفتوحة: '+s.differences.filter((d)=>d.status==='open').length+' · رسايل للتصنيف: '+s.inbox.length+
  ' · تعويضات أو رد مبالغ: '+s.expenses.filter((e)=>e.due).length+'</p><div class="actions">'+link('افتح الإقفال','#close')+link('افتح المراجعة','#review')+'</div>'):'');
}
const advanceOptions=(who,p)=>s.advances.filter((a)=>a.status==='open'&&a.person===who&&a.project===p).map((a)=>[a.id,a.name+' · '+number.format(a.balance/100)]);
function syncExpenseFields(f) {
 const setVisible=(name,show)=>{
  const control=f.elements.namedItem(name);
  const label=control?.closest?.('label');
  if(label)label.hidden=!show;
 };
 const funding=f.elements.namedItem('funding');
 const receipt=f.elements.namedItem('noReceipt');
 if(funding)setVisible('advance',funding.value==='advance');
 if(receipt)setVisible('reason',receipt.checked);
}
function expenseFields(e={},includeAdvance=true) {
 return amount(e.amountText??egp(e.amount))+input('description','بيان المصروف',e.description,'required maxlength="400"')+
  input('category','التصنيف',e.category,'required maxlength="80" placeholder="مثل خامات أو مواصلات"')+
  input('vendor','اسم المورد أو المقاول',e.vendor,'maxlength="120"')+date('occurred','تاريخ المصروف',e.occurred||s.date)+
  select('funding','اتدفع منين؟',[['advance','عهدة الشركة'],['personal','من جيب المهندس']],e.funding||'advance','')+
  (includeAdvance?select('advance','العهدة',advanceOptions(e.person||s.user.id,e.project),e.advance,'اقترح الأقدم تلقائيًا'):'')+
  check('noReceipt','مصروف من غير فاتورة',!!e.noReceipt)+input('reason','سبب عدم وجود فاتورة',e.reason,'maxlength="280"');
}
function capture() {
 if(!s.projects.length)return card('مصروف جديد',empty('اطلب من المالك يضيفك لمشروع عشان تبدأ.'));
 const d=draft?.content||{},p=d.project||s.projects[0].id;
 const suggested=s.advances.find((a)=>a.project===p&&a.person===s.user.id&&a.status==='open'&&a.balance>0)?.id;
 return card('مصروف جديد','<p class="muted">اكتب تفاصيل المصروف وأرفق الدليل. المسودة والمرفق يقدروا يفضلوا على الجهاز لو النت فصل.</p>'+
  '<p id="draft-state" role="status">'+(draft?'مسودة مسترجعة من الجهاز.':'')+'</p>'+
  form('capture',value('id',captureId)+project(p)+expenseFields({...d,project:p,amountText:d.amount,advance:d.advance||suggested})+
  orig(d.originalText)+attachment()+'<div class="wide">'+tool('ابدأ تسجيل صوت','record')+' <small id="file-state">'+h(draft?.file?.name||'')+'</small></div>'+
  (s.aiEnabled&&s.capabilities?.externalSuggestions?check('consent','أوافق على إرسال الدليل لخدمة الاقتراح عند الطلب',!!d.consent):''),
  btn('إرسال للمشرف','','intent','submit')+btn('حفظ على الخادم','secondary','intent','draft')+tool('احفظ على الجهاز','draft')+tool('اقترح البيانات','proposal')+tool('مسودة جديدة','clear')));
}
function reviewCard(e) {
 const d=e.original,keys=entity(e),r=s.user.role;
 let controls='';
 if(r==='engineer'&&['draft','returned_engineer'].includes(e.status))controls=form('review',keys+expenseFields(e)+attachment(),
  btn('إرسال للمشرف','','type','submit')+btn('حفظ التعديل','secondary','type','save'));
 if(r==='supervisor'&&['supervisor','returned_supervisor'].includes(e.status))controls=form('review',keys+expenseFields(e)+attachment()+note('ملاحظة المشرف'),
  btn('إرسال للمالية','','type','send'))+detail('إرجاع للمهندس',form('review',keys+note('سبب الإرجاع'),btn('إرجاع','danger','type','return')));
 if(finance()){
  controls=detail('سجل التعديلات',auditTable(s.audit.filter((a)=>a.target===e.id)));
  if(e.status==='finance')controls+=form('review',keys+(e.funding==='personal'?'<p>من جيب المهندس.</p>':select('advance','أكد العهدة',advanceOptions(e.person,e.project),e.advance))+
   note('سبب الرفض أو الإرجاع'),btn('اعتماد','','type','approve')+btn('إرجاع للمشرف','secondary','type','return')+btn('رفض','danger','type','reject'));
  if(e.status==='approved')controls+=detail('تصحيح مصروف معتمد',form('correct',keys+amount(egp(e.amount))+
   input('description','البيان المصحح',e.description,'required')+note('سبب التصحيح')+check('void','إلغاء وعكس المصروف'),btn('سجّل التصحيح')));
  if(pending(e)&&e.status!=='finance')controls+=detail('اقفل حركة معلقة بدون خصم',form('cancelPending',keys+note('سبب الإقفال'),btn('اقفل الحركة','danger')));
  if(e.due)controls+=form('reimburse',value('id',e.id)+value('expected',e.due)+note('مرجع السداد أو الرد'),
   btn(e.due>0?'سجّل تعويض المهندس':'سجّل رد التعويض')+' '+money(Math.abs(e.due)));
 }
 return card(e.description,'<div class="line"><p>'+h(pname(e.project))+' · '+h(uname(e.person))+' · '+h(e.occurred)+'</p><strong>'+money(e.amount)+'</strong></div>'+
  '<p>'+badge(status(e.status))+' '+(e.noReceipt?badge('من غير فاتورة',true):'')+' '+(e.duplicate?badge('مصروف محتمل تكراره',true):'')+
  ' '+(e.late?badge('اتسجل بعد إقفال الفترة',true):'')+'</p>'+
  (e.reason?'<p>سبب غياب الفاتورة · '+h(e.reason)+'</p>':'')+(e.note?'<p class="notice">'+h(e.note)+'</p>':'')+
  (d.text?'<p>'+h(d.text)+'</p>':'')+media(d.media)+(e.supplements||[]).map((v)=>'<p>دليل إضافي · '+h(v.at.slice(0,10))+'</p>'+media(v.media)).join('')+
  '<p class="muted">المصدر · '+h(names[d.source])+
  (e.reviewer?' · راجعه '+h(uname(e.reviewer)):'')+'</p>'+controls);
}
function review() {
 const r=s.user.role,list=scoped(s.expenses).filter((e)=>[e.description,e.vendor,e.category,uname(e.person),status(e.status)]
  .some((text)=>String(text||'').toLocaleLowerCase().includes(query.toLocaleLowerCase()))),needed=(e)=>(finance()?['finance']:r==='supervisor'?['supervisor','returned_supervisor']:['draft','returned_engineer']).includes(e.status);
 const tasks=list.filter(needed),others=list.filter((e)=>!needed(e));
 return projectFilter()+card('بحث المصروفات',form('search',input('query','البيان أو المورد أو الحالة',query,'type="search" maxlength="120"'),btn('ابحث','secondary')))+
  tasks.map(reviewCard).join('')+(tasks.length?'':card('صندوق المراجعة',empty('مفيش حركات محتاجة قرار منك.')))+
  (others.length?card('الحركات التانية',others.map((e)=>detail(e.description+' · '+status(e.status),reviewCard(e))).join('')):'');
}
function reverse(r) {
  if(!finance()||!['opening','issue','topup','return','receipt'].includes(r.type)||s.ledger.some((e)=>e.reverses===r.id))return '';
  return detail('عكس القيد',form('reverseEntry',value('id',r.id)+note('سبب التصحيح'),btn('سجّل عكس القيد','danger')));
}
function replaceReceipt(r) {
 if(!s.ledger.some((e)=>e.reverses===r.id)||s.ledger.some((e)=>e.replaces===r.id))return '';
 return detail('سجّل تحصيل بديل بنفس المرجع',form('receipt',value('project',r.project)+value('replaces',r.id)+amount()+
  note('سبب التصحيح'),btn('احفظ التحصيل البديل')));
}
function advances() {
 const create=finance()&&s.projects.length?card('عهدة جديدة',form('advance',project(filter)+
  select('person','مستلم العهدة',custodianOptions(filter),'',filter?'اختار من فريق المشروع':'اختار المشروع الأول')+
  input('name','اسم العهدة','','required')+amount()+check('opening','رصيد افتتاحي لعهدة قديمة')+note('مرجع فريد للتسليم أو الرصيد الافتتاحي'),btn('افتح العهدة'))):'';
 return create+projectFilter()+scoped(s.advances).map((a)=>card(a.name,'<p>'+h(pname(a.project))+' · '+h(uname(a.person))+' · '+badge(status(a.status))+'</p>'+
  '<p>الرصيد '+money(a.balance)+' · تحت المراجعة '+money(a.pending)+'</p>'+detail('تاريخ العهدة',table(['التاريخ','الحركة','تأثير على الرصيد','المرجع'],
   a.history.map((r)=>[h(r.posted),h(status(r.type)),money(r.cash),h(r.note)+(a.status==='open'?reverse(r):'')])))+
  (finance()&&a.status==='open'?detail('تغذية أو رد أو تسوية',form('advanceMove',entity(a)+
   select('type','نوع الحركة',[['topup','تغذية'],['return','رد باقي العهدة'],['settle','تسوية وإغلاق']],'topup','')+
   input('amount','المبلغ بالجنيه، للتغذية أو الرد','','inputmode="decimal"')+note(),btn('احفظ حركة العهدة')))+
   detail('جرد وتسجيل فرق',form('difference',entity(a)+input('counted','المبلغ الموجود فعليًا بالجنيه','','inputmode="decimal" required')+note('ملاحظة الجرد'),btn('سجّل الفرق'))):
   finance()?detail('إعادة فتح لتصحيح مالي',form('advanceMove',entity(a)+value('type','reopen')+note('سبب إعادة الفتح'),btn('افتح العهدة للتصحيح'))):''))).join('')+
  (s.advances.length?'':card('العهد',empty()));
}
function custodianOptions(id) {
 const members=s.projects.find((p)=>p.id===id)?.members || [];
 return s.users.filter((u)=>!u.disabled&&members.includes(u.id)).map((u)=>[u.id,u.name]);
}

const auditNames={capture:'تسجيل',send:'إرسال للمالية',submit:'إرسال للمشرف',save:'حفظ مسودة',return:'إرجاع أو رد',approve:'اعتماد',reject:'رفض',
 correct:'تصحيح',void:'إلغاء',close:'إقفال',invite:'دعوة',join:'إنشاء حساب',members:'تعديل الفريق',project:'إضافة مشروع',advance:'فتح عهدة',
 revokeInvite:'إلغاء دعوة',accountStatus:'تغيير حالة حساب',aiSettings:'تغيير إعداد الاقتراحات',passwordReset:'إعادة تعيين كلمة السر',
 resolveDifference:'معالجة فرق',whatsapp_received:'استلام رسالة واتساب',whatsapp_media:'حالة مرفق واتساب',dismissMessage:'استبعاد رسالة',
 linkMessage:'ربط رقم بموظف',classifyMessage:'تصنيف رسالة',cancelPending:'إغلاق مصروف معلق',reverseEntry:'عكس قيد',
 item:'إضافة بند',variation:'طلب تغيير',approveVariation:'قرار تغيير',progress:'تسجيل إنجاز',approveProgress:'قرار إنجاز',
 certificateDraft:'تجهيز مسودة مستخلص',approveCertificate:'اعتماد مستخلص',rejectCertificate:'رفض مستخلص',
 photo:'إضافة صورة',portalPublish:'إصدار رابط عميل',portalRevoke:'إلغاء رابط عميل'};
function auditTable(rows) {
 const fields={description:'البيان',amount:'المبلغ',category:'التصنيف',vendor:'المورد',advance:'العهدة',occurred:'تاريخ المصروف',noReceipt:'من غير فاتورة',
 funding:'طريقة الدفع',status:'الحالة',reason:'السبب',note:'الملاحظة',through:'الإقفال لحد',cash:'أثر العهدة',paid:'التعويض',delta:'الفرق',resolution:'المعالجة',
 name:'الاسم',client:'العميل',project:'المشروع',role:'الدور',disabled:'الحساب متوقف',enabled:'مفعّل'};
 const display=(k,v)=>v==null?'—':(['amount','cash','paid','delta'].includes(k)?money(v):k==='status'?h(status(v)):k==='advance'?h(s.advances.find((a)=>a.id===v)?.name||v):
  k==='funding'?h(v==='personal'?'شخصي':'عهدة'):k==='project'?h(pname(v)):k==='role'?h(names[v]||v):typeof v==='boolean'?(v?'أيوه':'لأ'):h(v));
 return table(['المستخدم','الوقت (القاهرة)','الحركة','التغيير'],rows.map((a)=>[h(a.actorName),'<bdi>'+h(localTime(a.at))+'</bdi>',h(auditNames[a.action]||names[a.action]||a.action),
  detail('تفاصيل',table(['الخانة','قبل','بعد'],Object.keys(fields).filter((k)=>a.before?.[k]!==a.after?.[k]).map((k)=>[
   h(fields[k]),display(k,a.before?.[k]),display(k,a.after?.[k])]),'الإجراء محفوظ في السجل.'))]));
}
function close() {
 const queued=scoped(s.expenses).filter(pending),nr=scoped(s.expenses).filter((e)=>e.noReceipt),delta=scoped(s.differences).filter((d)=>d.status==='open');
 const q=filter?'?project='+encodeURIComponent(filter):'';
 return projectFilter()+countCards([['مصروفات معلقة',queued.length],['فروق مفتوحة',delta.length],['من غير فاتورة',nr.length]])+
  card('النواقص قبل الإقفال',table(['المشروع','المصروف','التاريخ','الحالة'],queued.map((e)=>[h(pname(e.project)),h(e.description),h(e.occurred),badge(status(e.status),true)]))+
  (s.inbox.length?'<p>رسايل للتصنيف: '+s.inbox.length+'</p>':'')+link('افتح المراجعة','#review'))+
  (delta.length?card('فروق الجرد',delta.map((d)=>detail(pname(d.project)+' · '+ltr(egp(d.delta))+' جنيه',
   '<p>المتوقع '+money(d.expected)+' · الموجود '+money(d.counted)+' · '+h(d.note)+'</p>'+
   form('resolveDifference',entity(d)+select('type','المعالجة',[['explained','فسّر الفرق بدون حركة فلوس'],['adjust','سجّل أثر الفرق على العهدة']],'explained','')+
   note('سبب المعالجة'),btn('احفظ المعالجة')))).join('')):'')+
  card('إقفال الأسبوع',(s.weeks.length?'<p>آخر إقفال لحد '+h(s.weeks[0].through)+'</p>':'')+
   '<p class="muted">اختار يوم منتهي بعد مراجعة النواقص. التصحيح المالي اللاحق بيتسجل كتعديل جديد.</p>'+
   form('close',date('through','اقفل لحد يوم','')+note('ملاحظة الإقفال'),btn('اقفل الفترة'))+
   s.weeks.map((w)=>detail('الفترة المقفولة لحد '+w.through,'<p>'+h(w.note)+'</p><div class="actions">'+
    link('حركات الفترة','/api/export/period-ledger?week='+encodeURIComponent(w.id))+
    link('أرصدة وقت الإقفال','/api/export/period-advances?week='+encodeURIComponent(w.id))+'</div>')).join(''))+
  card('صرف وتحصيل المشروعات',table(['المشروع','المصروف المعتمد','المتحصل فعليًا'],scoped(s.summaries).map((p)=>[h(p.name),money(p.cost),money(p.collected)]))+
   (s.projects.length?detail('سجّل تحصيل من عميل',form('receipt',project(filter)+amount()+note('مرجع التحصيل'),btn('احفظ التحصيل'))):'')+
   detail('حركات التحصيل السابقة',table(['المشروع','التاريخ','المبلغ','المرجع'],scoped(s.ledger).filter((r)=>r.type==='receipt')
     .map((r)=>[h(pname(r.project)),h(r.posted),money(r.collected),h(r.note)+reverse(r)+replaceReceipt(r)]))))+
  card('مصروفات من غير فاتورة',table(['المشروع','البيان','السبب','المبلغ','الحالة'],nr.map((e)=>[h(pname(e.project)),h(e.description),h(e.reason),money(e.amount),badge(status(e.status))])))+
  card('تصدير الكشوف','<div class="actions">'+[['كشف العهد','advances'],['الحركات المالية','ledger'],['صرف وتحصيل','projects'],['من غير فاتورة','no-receipt']]
   .map(([l,id])=>link(l,'/api/export/'+id+q)).join('')+'</div>');
}
function company() {
 const memberFields=(p)=>'<div class="wide checks">'+s.users.map((u)=>check('members[]',u.name+' · '+names[u.role],p.members.includes(u.id),u.id)).join('')+'</div>';
 return (owner()?card('مشروع جديد',form('project',input('name','اسم المشروع','','required')+input('client','اسم العميل'),btn('أضف المشروع'))):'')+
  card('المشاريع',s.projects.map((p)=>detail(p.name,'<p>'+h(p.client||'لسه اسم العميل مش متسجل.')+'</p>'+
   (owner()?form('members',entity(p)+memberFields(p),btn('احفظ فريق المشروع')):'<p>'+h(p.members.map(uname).join('، '))+'</p>'))).join('')||empty())+
  card('الفريق',table(['الاسم','الدور','البريد','الموبايل','الحالة'],s.users.map((u)=>[h(u.name),h(names[u.role]),h(u.email),h(u.phone),
   (u.disabled?badge('متوقف',true):badge('نشط'))+(owner()&&u.role!=='owner'?detail(u.disabled?'شغّل الحساب':'وقّف الحساب',
   form('accountStatus',value('id',u.id)+value('disabled',u.disabled?'off':'on')+note('السبب'),btn(u.disabled?'إعادة التفعيل':'إيقاف الحساب',u.disabled?'':'danger'))):'')]))+
   (owner()?detail('ادعُ عضو جديد',form('invite',input('name','الاسم','','required')+input('email','البريد الإلكتروني','','type="email" required dir="ltr"')+
    input('phone','الموبايل لربط واتساب','','inputmode="tel" dir="ltr"')+select('role','الدور',[['engineer','مهندس'],['supervisor','مشرف'],['finance','محاسب']],'engineer','')+
    '<div class="wide checks">'+s.projects.map((p)=>check('projects[]',p.name,false,p.id)).join('')+'</div>',btn('أنشئ رابط الدعوة'))):'')+
   (s.invitations.length?detail('دعوات لسه ما اتفعّلتش',table(['الاسم','البريد','الدور','التحكم'],s.invitations.map((i)=>[
    h(i.name),h(i.email),h(names[i.role]),form('revokeInvite',value('id',i.id),btn('الغي الدعوة','danger'))]))):''))+
  (owner()?card('اقتراحات المصروف',s.capabilities?.externalSuggestions?
    '<p class="muted">الفريق يقدر يطلب اقتراح بإذن صاحب التسجيل.</p>'+
    form('aiSettings',check('enabled','السماح باقتراحات الخدمة الخارجية',s.aiEnabled),btn('احفظ إعداد الاقتراحات')):
    '<p class="muted">اقتراح النص متاح. اقتراح الصورة والصوت يظهر لما خدمة الذكاء تتفعّل على الخادم.</p>'):'');
}
function certificate(c) {
 return table(['البند','الإنجاز','السابق','التراكمي','الحالي'],c.rows.map((r)=>[h(r.name),h(r.percent/100)+'٪',money(r.previous),money(r.cumulative),money(r.current)]))+
  '<p>إجمالي الحالي '+money(c.gross)+' · خصم '+money(c.deduction)+' · احتجاز '+money(c.retention)+' · استرداد دفعة '+money(c.recovery)+'</p>'+
  '<p><strong>الصافي '+money(c.due)+'</strong></p>';
}
function contracts() {
 const edit=owner()||s.user.role==='supervisor';
 const items=scoped(s.items).map((i)=>[i.id,pname(i.project)+' · '+i.name]);
 const decision=(op,r)=>form(op,entity(r),btn('اعتماد')+btn('رفض','danger','reject','on'));
 return projectFilter()+card('بنود المشروع',table(['المشروع','البند','الوحدة','كمية الاتفاق','الكمية الحالية','السعر','الإنجاز','المنجز'],
  scoped(s.items).map((i)=>[h(pname(i.project)),h(i.name),h(i.unit),h(i.qty/1000),h(i.quantity/1000),money(i.price),h(i.percent/100)+'٪',money(i.earned)]))+
  (owner()&&s.projects.length?detail('أضف بند',form('item',project(filter)+input('name','البند','','required')+input('unit','الوحدة','','required')+
   input('quantity','كمية الاتفاق','','inputmode="decimal" required')+input('price','سعر الوحدة بالجنيه','','inputmode="decimal" required'),btn('احفظ البند'))):''))+
  card('التقدم والتغييرات',(edit&&items.length?detail('سجّل إنجاز',form('progress',select('item','البند',items)+
   input('percent','نسبة الإنجاز التراكمي','','inputmode="decimal" required')+note('ملاحظة'),btn('أرسل الإنجاز')))+
   detail('سجّل تغيير',form('variation',select('item','البند',items)+select('direction','نوع التغيير',[['add','زيادة'],['reduce','نقص']],'add','')+
   input('quantity','الكمية','','inputmode="decimal" required')+note('سبب التغيير'),btn('أرسل التغيير'))):'')+
   scoped(s.progress).map((p)=>detail((s.items.find((i)=>i.id===p.item)?.name||'بند')+' · '+p.percent/100+'٪ · '+status(p.status),
    '<p>'+h(p.note)+'</p>'+(finance()&&p.status==='pending'?decision('approveProgress',p):''))).join('')+
   scoped(s.variations).map((v)=>detail('تغيير '+ltr(String(v.quantity/1000))+' · '+status(v.status),'<p>'+h(v.note)+'</p>'+
    (finance()&&v.status==='pending'?decision('approveVariation',v):''))).join('')+
   (edit&&s.projects.length?detail('أضف صورة للمشروع',form('photo',project(filter)+input('name','وصف الصورة','','required')+
   attachment('image/jpeg,image/png,image/webp'),btn('احفظ الصورة'))):''))+
  (finance()?card('مستخلصات العميل',(s.projects.length?detail('جهّز مسودة مستخلص',form('certificate',project(filter)+
   input('deduction','خصومات بالجنيه','','inputmode="decimal"')+input('retention','احتجاز بالجنيه','','inputmode="decimal"')+
   input('recovery','استرداد دفعة مقدمة بالجنيه','','inputmode="decimal"'),btn('جهّز المسودة'))):'')+
   scoped(s.certificateDrafts).filter((c)=>c.status==='draft').map((c)=>detail(pname(c.project)+' · مسودة',certificate(c)+decision('approveCertificate',c))).join('')+
   scoped(s.certificates).map((c)=>detail(pname(c.project)+' · مستخلص '+c.posted,certificate(c)+link('صدّر المستخلص','/api/export/certificate?id='+encodeURIComponent(c.id)))).join('')):'');
}
function portal() {
 return s.projects.map((p)=>{
  const open=s.portals.some((l)=>l.project===p.id);
  return card(p.name,'<p>'+(open?'فيه رابط نشط. إصدار رابط جديد يلغي القديم.':'لسه مفيش رابط للعميل.')+'</p>'+
   form('portal',value('project',p.id)+check('progress','اعرض الإنجاز المعتمد')+'<div class="wide checks">'+
    s.photos.filter((f)=>f.project===p.id).map((f)=>check('photos[]','صورة · '+f.name,false,f.id)).join('')+
    s.certificates.filter((c)=>c.project===p.id).map((c)=>check('certificates[]','مستخلص · '+c.posted+' · '+egp(c.due)+' جنيه',false,c.id)).join('')+'</div>',
    btn('أصدر رابط خاص')+(open?btn('اقفل الرابط','danger','revoke','on'):'')));
 }).join('')||card('بوابة العميل',empty('أضف مشروع الأول.'));
}
function whatsapp() {
 const unlinked=(m)=>owner()?form('linkMessage',entity(m)+select('person','المهندس بعد التأكد من الرقم',s.users.filter((u)=>u.role==='engineer'&&(!u.phone||u.phone===m.sender)).map((u)=>[u.id,u.name]))+
  note('سبب الربط أو الاستبعاد'),btn('اربط الرقم')+btn('استبعد من المراجعة','danger','dismiss','on')):empty('مستني المالك يتأكد من رقم المرسل.');
 const download=(m)=>form('retryWhatsApp',value('id',m.id),btn('حمّل المرفق الأصلي','secondary'));
 const dismiss=(m)=>detail('استبعد رسالة بسبب',form('dismissMessage',entity(m)+note('سبب الاستبعاد'),btn('استبعد الرسالة','danger')));
 const inbox=s.inbox.map((m)=>detail(uname(m.person)+' · '+localTime(m.created).slice(0,10),'<p>'+h(m.text)+'</p>'+media(m.media)+
  (m.status==='unlinked'?'<p>رقم غير مربوط · <bdi>'+h(m.sender)+'</bdi></p>'+unlinked(m):
  m.mediaId&&!m.media?'<p class="notice">'+(m.mediaStatus==='failed'?'آخر محاولة لتحميل الأصل ما نجحتش.':'المرفق لسه مستني التحميل.')+'</p>'+download(m)+dismiss(m):
  form('classifyMessage',entity(m)+project(m.project,s.projects.filter((p)=>p.members.includes(m.person)).map((p)=>[p.id,p.name]))+
   expenseFields({description:m.text.slice(0,400)},false),btn('أرسل للمشرف'))+dismiss(m)))).join('');
 return card('رسايل واتساب للتصنيف',
  (s.capabilities?.whatsapp?'':'<p class="muted">ربط واتساب الحقيقي لسه غير مفعّل. المحاكي متاح للمالك.</p>')+(inbox||empty()))+
  (owner()?card('محاكي واتساب','<p class="muted">الرسالة التجريبية بتروح لصندوق المشرف. استخدم موبايل مهندس مربوط بالشركة.</p>'+
   form('simulator',input('external','معرّف الرسالة',crypto.randomUUID(),'required')+input('sender','موبايل المرسل','','required inputmode="tel" dir="ltr"')+
    project()+expenseFields({},false)+orig()+attachment(),btn('سجّل رسالة محاكاة'))):'');
}
async function client(token) {
 try {
  const x=await api('/api/portal/'+token);
  root.innerHTML='<main class="client"><section class="hero"><bdi class="brand">SiteFlow</bdi><h1>'+h(x.name)+'</h1><small>متابعة مشروعك</small></section>'+
   (x.progress.length?card('الإنجاز',table(['البند','الإنجاز'],x.progress.map((p)=>[h(p.name),h(p.percent/100)+'٪']))):'')+
   (x.certificates.length?card('المستخلصات',x.certificates.map((c)=>detail('مستخلص · '+c.posted,certificate(c))).join('')):'')+
   (x.photos.length?card('الصور',x.photos.map((f)=>'<h3>'+h(f.name)+'</h3>'+media(f.media,'/api/portal/'+token+'/media/'+encodeURIComponent(f.media.id))).join('')):'')+
   (!x.progress.length&&!x.certificates.length&&!x.photos.length?card('متابعة المشروع',empty('الشركة لسه ما شاركتش تفاصيل.')):'')+'</main>';
 } catch {root.innerHTML='<main class="welcome"><bdi class="brand">SiteFlow</bdi><h1>رابط المشروع غير متاح</h1><p>اطلب رابط جديد من الشركة.</p></main>';}
}

function data(f,submitter) {
 const out={};
 for(const [k,v] of submitter?new FormData(f,submitter):new FormData(f)){
  if(v instanceof File)continue;
  if(k.endsWith('[]'))(out[k.slice(0,-2)]??=[]).push(v);else out[k]=v;
 }
 return out;
}
async function encode(file) {
 if(!file?.size)return;
 if(file.size>8*1024*1024)throw new Error('المرفق أكبر من ٨ ميجابايت.');
 const content=await new Promise((resolve,reject)=>{
  const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]);r.onerror=()=>reject(r.error);r.readAsDataURL(file);
 });
 return {mime:file.type,name:file.name,content};
}
function hasUnsavedForms() {
 return [...root.querySelectorAll('form[data-action]')].filter(f=>!['capture','search'].includes(f.dataset.action)).some(f=>
  [...f.elements].some(el=>{
   if(!el.name||['hidden','submit','button'].includes(el.type))return false;
   if(el.type==='file')return el.files.length>0;
   if(['checkbox','radio'].includes(el.type))return el.checked!==el.defaultChecked;
   if(el.tagName==='SELECT'){
    const initial=[...el.options].findIndex(option=>option.defaultSelected);
    return el.selectedIndex!==(initial<0?0:initial);
   }
   return el.value!==el.defaultValue;
  }));
}
function draftStatus(text) {const target=document.querySelector('#draft-state');if(target)target.textContent=text;}
async function remember(f,file=f.elements.attachment.files[0]||draft?.file) {
 draft={content:data(f),file};
 try{await saveDraft(draft);draftStatus('المسودة محفوظة على الجهاز.');}
 catch(error){draftStatus('تعذّر حفظ المسودة على الجهاز. سيب الصفحة مفتوحة وجرب تاني.');throw error;}
}
function fail(error,form) {
 if(error.status===401&&s) {
  if(recording?.recorder.state==='recording')recording.recorder.stop();
  s=null;activeUser='';draft=null;captureId=crypto.randomUUID();
  flash={text:'جلسة الدخول انتهت. ادخل تاني عشان تكمل.',error:true};render();return;
 }
 const text=['TypeError','TimeoutError','AbortError'].includes(error.name)?'الاتصال مش متاح دلوقتي. جرّب تاني لما يرجع النت.':error.message;
 alertUser(text,true);
 if(!form?.isConnected)return;
 const alert=document.createElement('p');
 alert.className='notice error form-error';
 alert.tabIndex=-1;
 alert.textContent=text;
 form.querySelector('.actions').before(alert);
 alert.focus();
}
root.addEventListener('submit',async(event)=>{
 const f=event.target.closest('form[data-action]');if(!f)return;
 event.preventDefault();if(busy)return;
 if(recording?.recorder.state==='recording'){alertUser('وقّف التسجيل الأول عشان الصوت يتحفظ.',true);return;}
 const action=f.dataset.action,input=data(f,event.submitter),controls=[...f.querySelectorAll('button')];
 if(action==='search'){query=input.query.trim();render();return;}
 const confirmAction=['close','cancelPending','reverseEntry','revokeInvite','dismissMessage'].includes(action) ||
  action==='accountStatus'&&input.disabled==='on' || action==='portal'&&input.revoke==='on' ||
  action==='advanceMove'&&['settle','reopen'].includes(input.type);
 if(confirmAction&&!confirm('تأكد من التفاصيل. تنفّذ الإجراء دلوقتي؟'))return;
 f.querySelector('.form-error')?.remove();
 busy=true;flash={text:'جاري الحفظ…'};showFlash();controls.forEach((b)=>b.disabled=true);
 try{
  if(action==='capture'){
   await remember(f).catch(()=>{});
   input.draft=input.intent==='draft';delete input.intent;
   draftStatus('جاري الإرسال…');
  }
  const file=f.elements.attachment?.files[0]||(action==='capture'?draft?.file:null);
  if(file)input.file=await encode(file);
  const authFlow=['login','join'].includes(action);
  const result=await api(authFlow?'/api/'+action:action==='retryWhatsApp'?'/api/whatsapp-media':'/api/action',
   authFlow||action==='retryWhatsApp'?input:{action,...input});
  if(action==='capture'){
   await saveDraft(null).catch(()=>{});draft=null;captureId=crypto.randomUUID();
  }
  if(action==='join')history.replaceState(null,'','/');
  const url=result?.token?location.origin+(action==='portal'?'/client/':'/join/')+result.token:'';
  flash={url,error:action==='retryWhatsApp'&&!result?.ok,text:action==='retryWhatsApp'&&!result?.ok?'المرفق ما اتحمّلش. راجع حالة الربط أو صلاحية المرفق.':
   result?.repeated?'الرسالة دي متسجلة قبل كده.':url?'الرابط جاهز. انسخه وابعته للشخص المقصود.':
   action==='capture'?(result?.status==='draft'?'المسودة اتحفظت على الخادم.':'المصروف وصل لصندوق المشرف.'):'اتحفظ بنجاح.'};
  try{await state();render();}catch{showFlash();}
 }catch(err){fail(err,f);if(action==='capture')draftStatus('الإرسال ما اتأكدش. جرّب تاني بعد ما تراجع حفظ المسودة.');}
 finally{busy=false;controls.forEach((b)=>b.disabled=false);}
});
root.addEventListener('input',(event)=>{
 const f=event.target.closest('form[data-action=capture]');
 if(f&&event.target.type!=='file')void remember(f).catch(()=>{});
});
root.addEventListener('change',(event)=>{
 const el=event.target;
 if(el.name==='filter'){filter=el.value;render();return;}
 const f=el.closest('form[data-action]');if(!f)return;
 if(el.name==='funding'||el.name==='noReceipt')syncExpenseFields(f);
 if(f.dataset.action==='advance'&&el.name==='project') {
  const choices=custodianOptions(el.value);
  const hint=!el.value?'اختار المشروع الأول':choices.length?'اختار من فريق المشروع':'ضيف عضو للمشروع الأول';
  f.elements.person.innerHTML='<option value="">'+hint+'</option>'+choices.map(([id,name])=>'<option value="'+h(id)+'">'+h(name)+'</option>').join('');
 }
 if(f.dataset.action!=='capture')return;
 if(el.name==='project'){
  f.elements.advance.innerHTML='<option value="">اقترح الأقدم تلقائيًا</option>'+advanceOptions(s.user.id,el.value).map(([id,l])=>'<option value="'+h(id)+'">'+h(l)+'</option>').join('');
  f.elements.advance.value=s.advances.find((a)=>a.project===el.value&&a.person===s.user.id&&a.status==='open'&&a.balance>0)?.id||'';
 }
 void remember(f).catch(()=>{});
});
async function record(f,btn){
 if(recording?.recorder.state==='recording'){recording.recorder.stop();return;}
 if(recordingPending)return;
 if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)throw new Error('التسجيل المباشر مش متاح. ارفع ملف صوت.');
 const mime=['audio/webm','audio/mp4','audio/ogg'].find((v)=>MediaRecorder.isTypeSupported(v));
 if(!mime)throw new Error('صيغة التسجيل مش مدعومة. ارفع ملف صوت.');
 const user=activeUser;
 let stream;
 recordingPending=true;btn.disabled=true;
 try{stream=await navigator.mediaDevices.getUserMedia({audio:true});}
 catch(error){throw new Error(error.name==='NotAllowedError'?'اسمح باستخدام الميكروفون أو ارفع ملف صوت.':'الميكروفون مش متاح دلوقتي. راجع توصيله أو ارفع ملف صوت.');}
 finally{recordingPending=false;if(btn.isConnected)btn.disabled=false;}
 if(user!==activeUser||!f.isConnected||current()!=='capture'){stream.getTracks().forEach(track=>track.stop());return;}
 let recorder;try{recorder=new MediaRecorder(stream,{mimeType:mime});}
 catch(error){stream.getTracks().forEach((track)=>track.stop());throw error;}
 const chunks=[];
 const timer=setTimeout(()=>{if(recorder.state==='recording')recorder.stop();},90000);
 recording={recorder};
 recorder.ondataavailable=(e)=>{if(e.data.size)chunks.push(e.data);};
 recorder.onstop=()=>{
  clearTimeout(timer);stream.getTracks().forEach((t)=>t.stop());recording=null;
  if(!chunks.length||user!==activeUser)return;
  const sound=new File(chunks,'تسجيل-المصروف.'+mime.split('/')[1],{type:mime});
  if(f.isConnected){
   f.elements.attachment.value='';f.querySelector('#file-state').textContent=sound.name;btn.textContent='ابدأ تسجيل صوت';
   void remember(f,sound).catch(()=>{});
  }else{
   draft={content:data(f),file:sound};void saveDraft(draft,user).catch(()=>{});
  }
 };
 recorder.start();btn.textContent='وقف التسجيل';
}
root.addEventListener('click',async(event)=>{
 const button=event.target.closest('[data-tool]');if(!button||busy)return;
 const op=button.dataset.tool,f=button.closest('form');
 try{
  if(op==='skip'){event.preventDefault();document.querySelector('#main')?.focus();return;}
  if(op==='logout'){
   if(recording?.recorder.state==='recording'){alertUser('وقّف التسجيل قبل الخروج.',true);return;}
   await api('/api/logout',{});s=null;activeUser='';flash=null;draft=null;render();return;
  }
  if(op==='refresh'){if(recording?.recorder.state==='recording')return;if(hasUnsavedForms()&&!confirm('التحديث هيمسح التعديلات اللي لسه ما اتحفظتش. تكمل؟'))return;await state();flash={text:'اتحدثت البيانات.'};render();return;}
  if(op==='copy'){await navigator.clipboard.writeText(flash.url);button.textContent='اتنسخ';return;}
  if(op==='record'){await record(f,button);return;}
  if(op==='draft'){await remember(f);return;}
  if(op==='clear'){
   if(recording?.recorder.state==='recording')return;
   if(draft&&!confirm('تمسح المسودة الموجودة على الجهاز وتبدأ واحدة جديدة؟'))return;
   await saveDraft(null);draft=null;captureId=crypto.randomUUID();render();return;
  }
  if(op==='proposal'){
   button.disabled=true;
   const consent=f.elements.consent?.checked===true;
   const originalText=f.elements.originalText.value.trim();
   const file=consent?await encode(f.elements.attachment.files[0]||draft?.file):undefined;
   if(!originalText&&!file){alertUser('اكتب نص الدليل عشان تطلب اقتراح. تقدر تكمل التسجيل يدوي.');return;}
   const result=await api('/api/proposal',{originalText,file,consent});
   if(!['amount','description','category'].some((k)=>result[k])){alertUser('مفيش اقتراح واضح من الدليل. كمّل البيانات يدوي.');return;}
   for(const k of ['amount','description','category'])if(result[k])f.elements[k].value=result[k];
   alertUser('البيانات ظهرت كاقتراح. راجعها قبل الإرسال.');
   await remember(f);
  }
 }catch(error){fail(error);}
 finally{button.disabled=false;}
});
window.addEventListener('beforeunload',event=>{if(hasUnsavedForms()){event.preventDefault();event.returnValue='';}});
root.addEventListener('click',event=>{
 const destination=event.target.closest('nav a[href^="#"]');
 if(destination&&s&&destination.hash!==location.hash&&hasUnsavedForms()&&!confirm('فيه تعديلات لسه ما اتحفظتش. تسيب الصفحة؟'))event.preventDefault();
});
window.addEventListener('hashchange',()=>{if(s){
 if(recording?.recorder.state==='recording')recording.recorder.stop();
 filter='';query='';flash=null;render();
 document.querySelector('#main h1')?.focus({preventScroll:true});
}});
setInterval(async()=>{
 if(!s||busy||document.hidden||!navigator.onLine||!['home','audit'].includes(current()))return;
 const old=s;
 try{
  const {revision}=await api('/api/revision');
  if(revision===old.revision||s!==old||busy||!['home','audit'].includes(current()))return;
  const updated=await api('/api/state');
  if(s===old&&!busy&&['home','audit'].includes(current())){s=updated;render();}
 }catch(error){if(error.status===401&&s===old)fail(error);}
},15000);
window.addEventListener('offline',()=>alertUser('النت فصل. تقدر تحفظ مسودة المصروف على الجهاز.',true));
window.addEventListener('online',()=>alertUser('النت رجع. تقدر تبعت المسودة أو تحدّث البيانات.'));
async function start(){
 const [,route,token]=location.pathname.split('/');
 if(route==='client')return client(token);
 if(route==='join')return auth(token);
 try{await state();render();}
 catch(error){if(error.status!==401)flash={text:'البرنامج مش متاح دلوقتي. افتحه تاني بعد شوية.',error:true};auth();}
}
void start();
