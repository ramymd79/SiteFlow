import { createServer } from 'node:http';
import { isIP } from 'node:net';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { database, hash, InputError, matches, passwordHash, requireThat as check, secret, uid } from './db.mjs';
import { audit, domain, emailAddress, publicPortal, publicPortalMedia } from './domain.mjs';
import { challenge, downloadWhatsAppAttachment, evidence, proposal, receiveWhatsApp, whatsappConfig } from './integrations.mjs';

const path = (name) => fileURLToPath(new URL('public/'+name,import.meta.url));
const version=JSON.parse(readFileSync(new URL('package.json',import.meta.url),'utf8')).version;
const staticFiles = new Map([
  ['/',['index.html','text/html; charset=utf-8']],
  ['/app.mjs',['app.mjs','text/javascript; charset=utf-8']],
  ['/style.css',['style.css','text/css; charset=utf-8']],
  ['/icon.svg',['icon.svg','image/svg+xml']],
  ['/fonts/ibm-plex-sans-arabic-regular.woff2',['fonts/ibm-plex-sans-arabic-regular.woff2','font/woff2']],
  ['/fonts/ibm-plex-sans-arabic-medium.woff2',['fonts/ibm-plex-sans-arabic-medium.woff2','font/woff2']],
  ['/fonts/ibm-plex-sans-arabic-semibold.woff2',['fonts/ibm-plex-sans-arabic-semibold.woff2','font/woff2']],
]);
const sessionAge = 12 * 3600;
function clientIP(req, env) {
  const direct=req.socket.remoteAddress;
  const edge=req.headers['x-siteflow-client-ip'];
  return env.SITEFLOW_TRUST_LOCAL_PROXY==='true' && ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(direct) &&
    typeof edge==='string' && isIP(edge) ? edge : direct || 'local';
}
const baseHeaders = {
  'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff', 'X-Frame-Options':'DENY',
  'Referrer-Policy':'no-referrer', 'X-Robots-Tag':'noindex, nofollow',
  'Content-Security-Policy':"default-src 'self'; object-src 'none'; frame-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; img-src 'self' blob:; media-src 'self' blob:; font-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'"
};
function respond(res,status,type,data,extra={}) {
  res.writeHead(status,{ ...baseHeaders, 'Content-Type':type,...extra });
  res.end(data);
}
function json(res,status,data,extra) { respond(res,status,'application/json; charset=utf-8',JSON.stringify(data),extra); }
function cookieValue(req,secure) {
  const name=secure?'__Host-sf_session':'sf_session';
  return (req.headers.cookie || '').split(';').map((v)=>v.trim()).find((v)=>v.startsWith(name+'='))?.slice(name.length+1);
}
function sessionCookie(token,secure,maxAge=sessionAge) {
  return (secure?'__Host-sf_session':'sf_session')+'='+token+'; HttpOnly; SameSite=Strict; Path=/; Max-Age='+maxAge+(secure?'; Secure':'');
}
async function body(req, max=11_200_000) {
  check(!req.headers['content-length'] || Number(req.headers['content-length']) <= max,'الطلب أكبر من الحد.',413);
  const parts=[]; let size=0;
  for await (const part of req) {
    size+=part.length;
    if (size>max) { req.resume(); throw new InputError('الطلب أكبر من الحد.',413); }
    parts.push(part);
  }
  return Buffer.concat(parts);
}
async function payload(req,max) {
  check(req.headers['content-type']?.split(';')[0] === 'application/json','صيغة الطلب غير مدعومة.',415);
  try {
    const result = JSON.parse(await body(req,max));
    check(result && typeof result==='object' && !Array.isArray(result),'الطلب غير صحيح.');
    return result;
  } catch (error) {
    if (error instanceof SyntaxError) throw new InputError('الطلب غير صحيح.');
    throw error;
  }
}
function throttle(db,key,max,count=true) {
  db.transaction(()=>{
    const now=Date.now();
    db.run('DELETE FROM login_limits WHERE expires<?',now);
    const row=db.get('SELECT count FROM login_limits WHERE key=?',key);
    check((row?.count || 0)<max,'محاولات كتير. جرب بعد شوية.',429);
    if (count) db.run('INSERT INTO login_limits VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET count=count+1',key,1,now+900000);
  });
}
function password(value) {
  check(typeof value === 'string' && value.length>=12 && value.length<=128,'كلمة السر لازم تكون بين ١٢ و١٢٨ حرف.');
  return value;
}
function downloadMedia(res,file) {
  check(file,'الملف مش موجود أو مش متاح للحساب.',404);
  const disposition = file.mime === 'application/pdf' ? 'attachment' : 'inline';
  respond(res,200,file.mime,file.bytes,{
    'Content-Length':file.bytes.length,'Content-Disposition':disposition+"; filename*=UTF-8''"+encodeURIComponent(file.name).replaceAll("'",'%27'),
    'Cross-Origin-Resource-Policy':'same-origin'
  });
}
const money = (value) => (value || 0)/100;
function csvCell(value) {
  let s=String(value ?? '');
  if (typeof value === 'string' && /^[\s]*[=+\-@\t\r\n]/.test(s)) s="'"+s;
  return '"'+s.replaceAll('"','""')+'"';
}
const ledgerLabels={opening:'رصيد افتتاحي',issue:'تسليم',topup:'تغذية',return:'رد',expense:'مصروف',settle:'تسوية',difference:'معالجة فرق',
  reversal:'عكس حركة',reimburse:'تعويض',recover:'رد تعويض',receipt:'تحصيل',reopen:'إعادة فتح'};
const csv = (rows) => '\ufeff'+rows.map((row)=>row.map(csvCell).join(',')).join('\r\n');
function downloadCsv(res,name,rows) {
  respond(res,200,'text/csv; charset=utf-8',csv(rows),{'Content-Disposition':'attachment; filename="'+name+'.csv"'});
}
function exportReport(res,s,kind,search) {
  const project=(id)=>s.projects.find((p)=>p.id===id)?.name || '';
  const person=(id)=>s.users.find((u)=>u.id===id)?.name || '';
  const filter=search.get('project');
  const has=(p)=>!filter || p===filter;
  if (kind==='advances') return downloadCsv(res,kind,[['العهدة','المشروع','المستلم','الحالة','الرصيد','معلق'],
    ...s.advances.filter((a)=>has(a.project)).map((a)=>[a.name,project(a.project),person(a.person),
      a.status==='open'?'مفتوحة':'متسوية',money(a.balance),money(a.pending)])]);
  if (kind==='no-receipt') return downloadCsv(res,kind,[['المشروع','التاريخ','الموظف','الوصف','السبب','المبلغ','الحالة'],
    ...s.expenses.filter((e)=>e.noReceipt && has(e.project)).map((e)=>[project(e.project),e.occurred,person(e.person),e.description,e.reason,money(e.amount),e.status])]);
  if (kind==='projects') return downloadCsv(res,kind,[['المشروع','المصروف المعتمد','المتحصل فعليًا'],
    ...s.summaries.filter((p)=>has(p.id)).map((p)=>[p.name,money(p.cost),money(p.collected)])]);
  if (kind==='certificate') {
    const cert=s.certificates.find((c)=>c.id===search.get('id'));
    check(cert,'المستخلص مش موجود.',404);
    return downloadCsv(res,kind,[['البند','الوحدة','الإنجاز ٪','السابق','التراكمي','الحالي'],
      ...cert.rows.map((r)=>[r.name,r.unit,r.percent/100,money(r.previous),money(r.cumulative),money(r.current)]),
      ['الإجمالي','','','','',money(cert.gross)],['الخصم','','','','',money(cert.deduction)],
      ['الاحتجاز','','','','',money(cert.retention)],['استرداد دفعة','','','','',money(cert.recovery)],
      ['الصافي','','','','',money(cert.due)]]);
  }
  let movements=s.ledger;
  if (kind==='period-ledger' || kind==='period-advances') {
    const closed=s.weeks.find((v)=>v.id===search.get('week'));
    check(closed,'الأسبوع المقفول مش موجود.',404);
    const older=s.weeks.find((v)=>v.through<closed.through)?.through || '';
    movements=movements.filter((e)=>e.posted<=closed.through);
    if(kind==='period-advances') return downloadCsv(res,kind,[['الفترة لحد','العهدة','المشروع','المستلم','الحالة وقت الإقفال','الرصيد'],
      ...s.advances.filter((a)=>has(a.project)).flatMap((a)=>{
        const history=movements.filter((e)=>e.advance===a.id);
        if(!history.length)return [];
        const lifecycle=history.find((e)=>['reopen','settle'].includes(e.type));
        return [[closed.through,a.name,project(a.project),person(a.person),lifecycle?.type==='settle'?'متسوية':'مفتوحة',
          money(history.reduce((sum,e)=>sum+e.cash,0))]];
      })]);
    movements=movements.filter((e)=>e.posted>(closed.from ?? older));
  } else check(kind==='ledger','التقرير مش موجود.',404);
  return downloadCsv(res,kind,[['المعرف','التاريخ','المشروع','النوع','المستلم','تأثير على العهدة','تكلفة','مستحق الموظف','تحصيل','مرجع'],
    ...movements.filter((e)=>has(e.project)).map((e)=>[e.id,e.posted,project(e.project),ledgerLabels[e.type] || e.type,person(e.person),
      money(e.cash),money(e.cost),money(e.owed),money(e.collected),e.note])]);
}

export function createApp({ db=database(), env=process.env, origin } = {}) {
  const production=env.NODE_ENV==='production';
  check(!production || (env.SITEFLOW_ORIGIN && new URL(env.SITEFLOW_ORIGIN).protocol==='https:' && env.SITEFLOW_DB),
    'Production requires SITEFLOW_ORIGIN (HTTPS) and SITEFLOW_DB on persistent storage.');
  const secure=production || env.SITEFLOW_ORIGIN?.startsWith('https:');
  const config=whatsappConfig(env);
  const assets=production?new Map([...staticFiles.values()].map(([name])=>[name,readFileSync(path(name))])):null;
  db.acquireServerLease();
  const server=createServer(async (req,res)=>{
    const requestId=uid();
    try {
      const url=new URL(req.url,'http://localhost');
      const route=url.pathname;
      const method=req.method;
      if (method==='GET' && route==='/health') return json(res,200,{ ok:db.get('SELECT 1 AS ok').ok===1,version });
      if (route==='/api/whatsapp') {
        if (method==='GET') return respond(res,200,'text/plain',challenge(url.searchParams,config));
        check(method==='POST','طريقة الطلب غير مدعومة.',405);
        const count=await receiveWhatsApp(db,await body(req,1200000),req.headers['x-hub-signature-256'],config);
        return json(res,200,{ count });
      }
      if (method==='POST') {
        const expected=env.SITEFLOW_ORIGIN || origin || 'http://'+req.headers.host;
        check(req.headers.origin===expected,'الطلب لازم ييجي من نفس عنوان البرنامج.',403);
      }
      const portal=route.match(/^\/api\/portal\/([\w-]{43})(?:\/media\/([\w-]+))?$/);
      if (method==='GET' && portal) {
        if (portal[2]) return downloadMedia(res,db.transaction(()=>publicPortalMedia(db,portal[1],portal[2]),false));
        return json(res,200,db.transaction(()=>publicPortal(db,portal[1]),false));
      }
      const staticEntry = staticFiles.get(route) || (/^\/client\/[\w-]{43}$/.test(route) || /^\/join\/[\w-]{43}$/.test(route) ? staticFiles.get('/') : null);
      if (method==='GET' && staticEntry) return respond(res,200,staticEntry[1],assets?.get(staticEntry[0]) ?? readFileSync(path(staticEntry[0])));
      const rawToken=cookieValue(req,secure);
      const token=/^[\w-]{43}$/.test(rawToken || '') ? rawToken : '';
      const clientAddress=clientIP(req,env);
      const session=(user)=>{
        const next=secret();
        if (token) db.run('DELETE FROM sessions WHERE token=?',hash(token));
        db.run('DELETE FROM sessions WHERE expires<=?',Date.now());
        db.run('INSERT INTO sessions VALUES (?,?,?)',hash(next),user.id,Date.now()+sessionAge*1000);
        return sessionCookie(next,secure);
      };
      const sessionUser=()=>{
        const user=token && db.get('SELECT u.id,u.name,u.company,u.role FROM users u JOIN sessions s ON u.id=s.user_id WHERE s.token=? AND s.expires>?',
          hash(token),Date.now());
        check(user && db.userEnabled(user.company,user.id),'سجّل الدخول عشان تكمل.',401);
        return user;
      };
      if (method==='POST' && route==='/api/login') {
        const input=await payload(req,4096);
        const email=emailAddress(input.email);
        const pass=password(input.password);
        throttle(db,'origin:'+clientAddress, production?150:500);
        const pair='login:'+hash(clientAddress+'|'+email);
        throttle(db,pair,10);
        const user=db.get('SELECT * FROM users WHERE email=?',email);
        check(await matches(pass,user?.password),'البريد أو كلمة السر مش صحيحين.',401);
        const cookie=db.transaction(()=>{
          const latest=db.get('SELECT password FROM users WHERE id=?',user.id);
          check(latest?.password===user.password && db.userEnabled(user.company,user.id),'البريد أو كلمة السر مش صحيحين.',401);
          db.run('DELETE FROM login_limits WHERE key=?',pair);
          return session(user);
        });
        return json(res,200,{ok:true},{'Set-Cookie':cookie});
      }
      if (method==='POST' && route==='/api/join') {
        const input=await payload(req,4096);
        const invitation=String(input.token || '');
        check(/^[\w-]{43}$/.test(invitation),'الدعوة غير صالحة.',404);
        throttle(db,'join:'+clientAddress,50);
        const digest=hash(invitation);
        check(db.get('SELECT token FROM invitations WHERE token=? AND expires>?',digest,Date.now()),'الدعوة منتهية أو اتستخدمت.',404);
        const credentials=await passwordHash(password(input.password));
        const user=db.transaction(()=>{
          const row=db.get('SELECT * FROM invitations WHERE token=? AND expires>?',digest,Date.now());
          check(row,'الدعوة منتهية أو اتستخدمت.',404);
          const data=JSON.parse(row.data);
          if (data.resetUser) {
            const who=db.lookupUser(row.company,data.resetUser);
            check(who && db.userEnabled(row.company,who.id),'الحساب مش متاح.',404);
            db.run('UPDATE users SET password=? WHERE id=? AND company=?',credentials,who.id,row.company);
            db.run('DELETE FROM sessions WHERE user_id=?',who.id);
            db.run('DELETE FROM invitations WHERE company=? AND json_extract(data,\'$.resetUser\')=?',row.company,who.id);
            audit(db,who,'passwordReset',null,{role:who.role},who.id);
            return who;
          }
          check(!db.get('SELECT id FROM users WHERE email=?',data.email),'تعذّر تفعيل الدعوة. ارجع لمسؤول الاستضافة.',409);
          check(!data.phone || !db.get('SELECT id FROM users WHERE company=? AND phone=?',row.company,data.phone),'الموبايل مربوط بحساب تاني.',409);
          const who={id:uid(),company:row.company,name:data.name};
          db.run('INSERT INTO users VALUES (?,?,?,?,?,?,?)',who.id,row.company,data.email,data.name,data.role,credentials,data.phone || '');
          for (const id of data.projects || []) {
            const p=db.record(row.company,'project',id);
            if (p) db.change(row.company,'project',p,{members:[...p.members,who.id]});
          }
          db.run('DELETE FROM invitations WHERE token=?',digest);
          audit(db,who,'join',null,{role:data.role},who.id);
          return who;
        });
        return json(res,201,{ok:true},{'Set-Cookie':session(user)});
      }
      if (method==='POST' && route==='/api/logout') {
        if (token) db.run('DELETE FROM sessions WHERE token=?',hash(token));
        return json(res,200,{ok:true},{'Set-Cookie':sessionCookie('',secure,0)});
      }
      const user=sessionUser();
      const app=domain(db,user);
      if (method==='GET' && route==='/api/revision') {
        const row=db.get("SELECT id FROM records WHERE company=? AND kind='audit' ORDER BY rowid DESC LIMIT 1",user.company);
        return json(res,200,{revision:row?.id || ''});
      }
      if (method==='GET' && route==='/api/state') {
        const state=db.transaction(()=>app.snapshot(),false);
        return json(res,200,{...state,capabilities:{
          preview:env.SITEFLOW_PREVIEW==='true',
          whatsapp:config?.META_COMPANY_ID===user.company,
          externalSuggestions:!!(env.OPENAI_API_KEY && env.OPENAI_EXPENSE_MODEL),
        }});
      }
      if (method==='GET' && route.startsWith('/api/media/')) return downloadMedia(res,app.authorizedMedia(route.slice(11)));
      if (method==='GET' && route.startsWith('/api/export/')) {
        check(['owner','finance'].includes(user.role),'التصدير متاح للمالك والحسابات.',403);
        return exportReport(res,db.transaction(()=>app.snapshot(),false),route.slice(12),url.searchParams);
      }
      if (method==='POST' && route==='/api/proposal') {
        check(['owner','finance','engineer','supervisor'].includes(user.role),'الخدمة غير متاحة.',403);
        throttle(db,'proposal:'+user.id,25);
        const input=await payload(req);
        const fresh=sessionUser();
        const aiEnabled=db.record(fresh.company,'preferences','ai')?.enabled === true;
        if (aiEnabled && input.consent === true && env.OPENAI_API_KEY && env.OPENAI_EXPENSE_MODEL) {
          throttle(db,'provider:company:'+fresh.company,60);
          throttle(db,'provider:deployment',180);
        }
        return json(res,200,await proposal(input,evidence(input.file),aiEnabled ? env : {}));
      }
      if (method==='POST' && route==='/api/whatsapp-media') {
        const {id}=await payload(req,4096),fresh=sessionUser();
        check(['owner','finance'].includes(fresh.role),'الصلاحية دي مش متاحة للحساب.',403);
        throttle(db,'wa-media:'+fresh.company,40);
        return json(res,200,{ok:await downloadWhatsAppAttachment(db,fresh,id,config)});
      }
      if (method==='POST' && route==='/api/action') {
        const { action,...input }=await payload(req);
        const file=evidence(input.file);
        const result=db.transaction(()=>domain(db,sessionUser()).dispatch(action,input,file));
        return json(res,200,result);
      }
      throw new InputError('العنوان مش موجود.',404);
    } catch (error) {
      const status=error instanceof InputError?error.status:500;
      if (status===500) console.error(JSON.stringify({ requestId, error:error.code || error.name }));
      if (!res.headersSent && !res.destroyed) json(res,status,{error:status===500?'حصل خطأ. استخدم رقم المتابعة لو المشكلة تكررت.':error.message, requestId});
    }
  });
  server.requestTimeout=30000;
  server.headersTimeout=15000;
  return server;
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const host=process.env.SITEFLOW_HOST || '127.0.0.1';
  const port=Number(process.env.PORT || 3030);
  createApp().listen(port,host,()=>console.log('SiteFlow available on '+host+':'+port));
}
