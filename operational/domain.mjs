import { hash, InputError, now, requireThat as check, secret, uid } from './db.mjs';

export const roles = { owner: 'مالك', finance: 'محاسب', supervisor: 'مشرف', engineer: 'مهندس' };
const financial = ['owner', 'finance'];
const cairoDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' });
export const day = () => cairoDate.format(new Date());
export const emailAddress = (value) => {
  const e = text(value, 254).toLowerCase();
  check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e), 'اكتب بريد إلكتروني صحيح.');
  return e;
};
export function text(value, max = 500, required = true) {
  const result = typeof value === 'string' ? value.trim() : '';
  check((!required || result.length) && result.length <= max, 'راجع البيانات المطلوبة وطول النص.');
  return result;
}
export function decimal(value, digits = 2, { zero = false, cap = 999_999_999_999 } = {}) {
  const normalized = String(value ?? '').trim().replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) % 16)).replace('٫', '.');
  check(new RegExp('^\\d{1,12}(?:\\.\\d{1,' + digits + '})?$').test(normalized), 'اكتب رقم صحيح بدقته المطلوبة.');
  const [whole, fraction = ''] = normalized.split('.');
  const amount = Number(whole) * 10 ** digits + Number(fraction.padEnd(digits, '0'));
  check(Number.isSafeInteger(amount) && amount <= cap && (zero || amount > 0), 'الرقم خارج الحدود المسموحة.');
  return amount;
}
export function phoneNumber(value) {
  const p = text(value, 40, false).replace(/[\s()-]/g, '').replace(/^\+/, '').replace(/^00/, '');
  if (!p) return '';
  const international = p.startsWith('01') && p.length === 11 ? '2' + p : p;
  check(/^[1-9][0-9]{7,14}$/.test(international), 'اكتب رقم موبايل صحيح.');
  return international;
}
const boolean = (v) => v === true || v === 'on';
const roleCheck = (user, list) => check(list.includes(user.role), 'الصلاحية دي مش متاحة للحساب.', 403);
const date = (v) => {
  check(typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v), 'اختار تاريخ صحيح.');
  const d = new Date(v + 'T00:00:00Z');
  check(!Number.isNaN(d.valueOf()) && d.toISOString().slice(0,10) === v && v <= day(), 'اختار تاريخ صحيح لحد النهارده.');
  return v;
};
const rounded = (a, b, denominator) => {
  const value = (BigInt(a) * BigInt(b) + BigInt(denominator) / 2n) / BigInt(denominator);
  check(value <= 999_999_999_999n, 'قيمة البند كبيرة.');
  return Number(value);
};
const net = (entries, field) => entries.reduce((total, entry) => {
  const amount = total + (entry[field] || 0);
  check(Number.isSafeInteger(amount), 'الإجمالي أكبر من الحد اللي البرنامج يقدر يحسبه بالقرش.');
  return amount;
}, 0);
const sortOldest = (a, b) => a.created.localeCompare(b.created) || a.id.localeCompare(b.id);

export function audit(db, user, action, before, after, target) {
  const safe = (value) => {
    if (!value) return null;
    const { password, token, original, ...rest } = value;
    return rest;
  };
  return db.add(user.company, 'audit', { actor: user.id, actorName: user.name, action, at: now(), target,
    before: safe(before), after: safe(after) });
}

export function createInvitation(db, company, data) {
  const token = secret();
  db.run('INSERT INTO invitations VALUES (?,?,?,?)', hash(token), company, JSON.stringify(data), Date.now() + 86400000);
  return token;
}

function accounts(db, company) {
  return db.all('SELECT id,name,email,role,phone FROM users WHERE company=? ORDER BY name', company);
}

export function domain(db, user) {
  const c = user.company;
  const list = (kind) => db.list(c, kind);
  const add = (kind, data, id) => db.add(c, kind, { ...data, created: now() }, id);
  const change = (kind, record, patch) => db.change(c, kind, record, patch);
  const get = (kind, id) => {
    const r = typeof id === 'string' && db.record(c, kind, id);
    check(r, 'العنصر مش موجود.', 404);
    return r;
  };
  const version = (record, input) => check(record.version === Number(input.version),
    'البيانات اتغيرت. افتحها تاني قبل ما تكمل.', 409);
  const person = (id) => {
    const p = typeof id === 'string' && db.lookupUser(c, id);
    check(p, 'المستخدم مش موجود في الشركة.', 404);
    return p;
  };
  const project = (id, who = user) => {
    const p = get('project', id);
    check(financial.includes(who.role) || p.members.includes(who.id), 'المشروع مش متاح للحساب.', 403);
    return p;
  };
  const canSee = (expense) => {
    project(expense.project);
    check(user.role !== 'engineer' || expense.person === user.id, 'المصروف مش متاح للحساب.', 403);
    check(user.role !== 'supervisor' || !['draft','returned_engineer'].includes(expense.status), 'المصروف لسه عند المهندس.', 403);
    return expense;
  };
  function latestWeek() { return list('week')[0]?.through || ''; }
  function posting() { const today = day(); check(today > latestWeek(), 'اليوم داخل أسبوع مقفول. سجّل التصحيح في فترة مفتوحة.', 409); return today; }
  const ledger = () => list('ledger');
  const entriesFor = (advance) => ledger().filter((e) => e.advance === advance);
  const balance = (advance) => net(entriesFor(advance), 'cash');
  const owed = (expense) => net(ledger().filter((e) => e.expense === expense), 'owed');
  const openAdvance = (id, projectId, personId) => {
    const a = get('advance', id);
    check(a.project === projectId && a.person === personId && a.status === 'open', 'اختار عهدة مفتوحة للشخص والمشروع.');
    return a;
  };
  function suggested(projectId, personId) {
    return list('advance').filter((a) => a.project === projectId && a.person === personId && a.status === 'open'
      && balance(a.id) > 0).sort(sortOldest)[0]?.id || '';
  }
  function entry(type, data) {
    return add('ledger', { cash: 0, cost: 0, owed: 0, collected: 0, ...data, type, posted: posting(), actor: user.id });
  }
  function log(action, before, after, target = after?.id ?? before?.id) {
    audit(db, user, action, before, after, target);
    return after;
  }
  function fields(input, old = {}) {
    const noReceipt = boolean(input.noReceipt);
    const funding = input.funding === 'personal' ? 'personal' : 'advance';
    return { amount: decimal(input.amount), description: text(input.description, 400), category: text(input.category, 80),
      vendor: text(input.vendor, 120, false), noReceipt,
      reason: noReceipt ? text(input.reason, 280) : '',
      occurred: date(input.occurred || old.occurred || day()),
      funding,
      advance: funding === 'advance' ? text(input.advance, 100, false) : '' };
  }
  function checkEvidence(e) {
    const invoice = e.original?.media?.mime;
    check(e.noReceipt || invoice?.startsWith('image/') || invoice === 'application/pdf',
      'ارفق صورة الفاتورة أو ملفها، أو علّم المصروف إنه من غير فاتورة واكتب السبب.');
    if (e.funding === 'advance' && e.advance) openAdvance(e.advance, e.project, e.person);
  }
  function newExpense(input, file, source = 'web', owner = user, external = '') {
    const p = project(input.project, owner);
    const id = text(input.id, 100);
    check(/^[a-zA-Z0-9_-]{16,100}$/.test(id), 'معرّف التسجيل غير صالح.');
    const existing = db.record(c, 'expense', id);
    if (existing) {
      check(existing.person === owner.id && existing.project === p.id, 'التسجيل موجود بالفعل.', 409);
      return existing;
    }
    const data = fields(input);
    const original = { text: text(input.originalText, 6000, false),
      ...(file ? { media: db.saveMedia(c, file) } : {}), source, external };
    const expense = { ...data, original, person: owner.id, project: p.id, status: boolean(input.draft) ? 'draft' : 'supervisor' };
    if (expense.funding === 'advance' && !expense.advance) expense.advance = suggested(p.id, owner.id);
    checkEvidence(expense);
    return log('capture', null, add('expense', expense, id));
  }
  function approveExpense(e, select) {
    let advance = '', account;
    if (e.funding === 'advance') {
      account = openAdvance(select, e.project, e.person);
      advance = account.id;
      check(balance(advance) >= e.amount, 'المصروف أكبر من الرصيد. راجع العهدة أو طريقة الدفع.', 409);
    }
    const movement = entry('expense', { project: e.project, advance, expense: e.id, person: e.person,
      cash: advance ? -e.amount : 0, cost: e.amount, owed: advance ? 0 : e.amount, note: e.description });
    if (account) change('advance', account, {});
    return { advance, movement: movement.id, approvedAt: movement.posted };
  }

  function useMessage(input, file, source = 'simulator') {
    const external = text(input.external, 250);
    const digest = hash(source + ':' + external);
    const seen = db.record(c, 'message', digest);
    if (seen) return { id: seen.expense, repeated: true };
    const sender = phoneNumber(input.sender);
    const owner = sender && db.get('SELECT id,company,name,role FROM users WHERE company=? AND phone=?', c, sender);
    const engineer = owner?.role === 'engineer' ? owner : null;
    const eligible = engineer ? list('project').filter((p) => p.members.includes(engineer.id)) : [];
    const p = input.project || (eligible.length === 1 ? eligible[0].id : '');
    if (source === 'whatsapp') {
      const media = file && db.saveMedia(c, file);
      const message = add('inbox', { sender, person: engineer?.id || '', project: p || '', text: text(input.originalText, 6000, false),
        media: media || null, external, received:day(), status: engineer ? 'new' : 'unlinked' }, digest);
      add('message', { expense: message.id, sender, source }, digest);
      log('whatsapp_received', null, message);
      return { id: message.id };
    }
    check(engineer, 'رقم المرسل مش مربوط بمهندس في الشركة.', 422);
    const e = newExpense({ ...input, project: p, id: digest }, file, source, engineer, external);
    add('message', { expense: e.id, sender, source }, digest);
    return e;
  }

  function dispatch(action, input, file) {
    switch (action) {
      case 'invite': {
        roleCheck(user, ['owner']);
        const role = text(input.role, 40);
        check(['finance','engineer','supervisor'].includes(role), 'اختار دور من القائمة.');
        const email = emailAddress(input.email);
        check(!db.get('SELECT id FROM users WHERE email=?', email), 'البريد مستخدم بالفعل.', 409);
        const name = text(input.name, 100);
        const phone = phoneNumber(input.phone);
        check(!phone || !accounts(db,c).some((a) => a.phone === phone), 'الرقم مربوط بمستخدم تاني.', 409);
        const ids = Array.isArray(input.projects) ? [...new Set(input.projects)] : [];
        ids.forEach((id) => project(id));
        const token = createInvitation(db, c, { role, email, name, phone, projects: ids });
        log('invite', null, { role, name }, email);
        return { token };
      }
      case 'project': {
        roleCheck(user, ['owner']);
        return log('project', null, add('project', { name: text(input.name, 120), client: text(input.client, 120, false), members: [] }));
      }
      case 'members': {
        roleCheck(user, ['owner']);
        const p = project(input.id); version(p,input);
        const members = Array.isArray(input.members) ? [...new Set(input.members)] : [];
        members.forEach(person);
        return log('members', p, change('project', p, { members }));
      }
      case 'advance': {
        roleCheck(user, financial);
        const p = project(input.project), who = person(input.person);
        check(p.members.includes(who.id), 'ضيف الشخص للمشروع الأول.');
        const a = add('advance', { project: p.id, person: who.id, name: text(input.name, 120), status: 'open' });
        entry(boolean(input.opening) ? 'opening' : 'issue', { advance: a.id, project: p.id, person: who.id,
          cash: decimal(input.amount), note: text(input.note, 280) });
        return log('advance', null, a);
      }
      case 'advanceMove': {
        roleCheck(user, financial);
        const a = get('advance', input.id); version(a,input);
        const note = text(input.note, 280);
        if (input.type === 'reopen') {
          check(a.status === 'closed', 'العهدة مفتوحة بالفعل.', 409);
          entry('reopen', { advance:a.id,project:a.project,person:a.person,note });
          return log('reopen',a,change('advance',a,{status:'open'}));
        }
        check(a.status === 'open', 'العهدة مقفولة.');
        if (input.type === 'settle') {
          check(balance(a.id) === 0 && !list('expense').some((e) => e.advance === a.id && pending(e)),
            'لازم الرصيد يبقى صفر والحركات المعلقة تتراجع قبل التسوية.', 409);
          check(!unresolvedDifferences(a.id).length, 'عالج الفروق المفتوحة قبل التسوية.', 409);
          entry('settle', { advance: a.id, project: a.project, person: a.person, note });
          return log('settle', a, change('advance', a, { status: 'closed' }));
        }
        check(['topup','return'].includes(input.type), 'اختار نوع حركة صحيح.');
        const amount = decimal(input.amount);
        const cash = input.type === 'return' ? -amount : amount;
        check(balance(a.id) + cash >= 0, 'المبلغ أكبر من الرصيد.', 409);
        const e = entry(input.type, { advance: a.id, project: a.project, person: a.person, cash, note });
        log(input.type, null, e, a.id);
        change('advance', a, {});
        return e;
      }
      case 'difference': {
        roleCheck(user, financial);
        const a = get('advance', input.id); version(a,input);
        check(a.status === 'open', 'العهدة مقفولة.');
        check(!unresolvedDifferences(a.id).length, 'فيه فرق مفتوح للعهدة بالفعل.', 409);
        const counted = decimal(input.counted, 2, { zero: true });
        const delta = counted - balance(a.id);
        check(delta, 'الجرد مطابق للرصيد. مفيش فرق.');
        return log('difference', null, add('difference', { advance: a.id, project: a.project, counted,
          expected: balance(a.id), delta, note: text(input.note,280), status: 'open', posted: posting() }));
      }
      case 'resolveDifference': {
        roleCheck(user, financial);
        const d = get('difference', input.id); version(d,input);
        check(d.status === 'open', 'الفرق اتعالج بالفعل.', 409);
        const a = get('advance', d.advance);
        check(a.status === 'open', 'العهدة مقفولة.');
        check(['adjust','explained'].includes(input.type), 'اختار طريقة التسوية.');
        const note = text(input.note, 280);
        if (input.type === 'adjust') {
          check(balance(a.id) === d.expected, 'الرصيد اتغير بعد الجرد. وثّق سبب إلغاء الفرق واعمل جرد جديد.', 409);
          entry('difference', { advance: a.id, project: a.project, person: a.person, cash: d.delta, note, difference: d.id });
          change('advance', a, {});
        }
        return log('resolveDifference', d, change('difference', d, { status: input.type, resolution: note }));
      }
      case 'capture':
        roleCheck(user, ['engineer']);
        return newExpense(input, file);
      case 'simulator':
        roleCheck(user, ['owner']);
        return useMessage(input, file);
      case 'linkMessage': {
        roleCheck(user, ['owner']);
        const m = get('inbox',input.id); version(m,input);
        check(m.status === 'unlinked', 'الرسالة اتراجعت بالفعل.', 409);
        const note = text(input.note,280);
        if (boolean(input.dismiss)) return log('dismissMessage',m,change('inbox',m,{status:'dismissed',note}));
        const who=person(input.person);
        check(who.role === 'engineer' && (!who.phone || who.phone === m.sender), 'اختار مهندس موبايله مطابق أو حسابه لسه بدون موبايل.');
        const existing=db.get('SELECT id FROM users WHERE company=? AND phone=?',c,m.sender);
        check(!existing || existing.id === who.id,'رقم الموبايل متسجل لحساب تاني.',409);
        db.run('UPDATE users SET phone=? WHERE company=? AND id=?',m.sender,c,who.id);
        for (const other of list('inbox').filter((r)=>r.sender === m.sender && r.status === 'unlinked')) {
          log('linkMessage',other,change('inbox',other,{status:'new',person:who.id,note}));
        }
        return { ok:true };
      }
      case 'classifyMessage': {
        roleCheck(user, financial);
        const m = get('inbox', input.id); version(m,input);
        check(m.status === 'new', 'الرسالة اتصنفت بالفعل.', 409);
        const owner = person(m.person), p = project(input.project, owner);
        const e = { ...fields(input), person: owner.id, project: p.id, status: 'supervisor',
          original: { media: m.media, text: m.text, source: 'whatsapp', external: m.external } };
        if (e.funding === 'advance' && !e.advance) e.advance = suggested(p.id, owner.id);
        checkEvidence(e);
        const saved = log('capture', null, add('expense', e));
        log('classifyMessage', m, change('inbox', m, { status:'classified', expense:saved.id }));
        return saved;
      }
      case 'review': {
        const e = canSee(get('expense', input.id)); version(e,input);
        const op = input.type;
        if (user.role === 'engineer') {
          check(['draft','returned_engineer'].includes(e.status) && ['save','submit'].includes(op), 'الحركة مش متاحة للتعديل.', 409);
          const f = fields(input,e); checkEvidence({ ...e, ...f });
          return log(op, e, change('expense', e, { ...f, status: op === 'submit' ? 'supervisor' : e.status }));
        }
        if (user.role === 'supervisor') {
          check(['supervisor','returned_supervisor'].includes(e.status) && ['send','return'].includes(op), 'الحركة مش في صندوق المشرف.', 409);
          const note = text(input.note,280,op === 'return');
          const f = op === 'send' ? fields(input,e) : {};
          if (op === 'send') checkEvidence({ ...e,...f });
          return log(op,e,change('expense',e,{ ...f, note, reviewer:user.id, status:op === 'send' ? 'finance' : 'returned_engineer' }));
        }
        roleCheck(user,financial);
        check(e.status === 'finance' && ['approve','reject','return'].includes(op), 'الحركة مش مستنية قرار من المالية.', 409);
        if (op === 'approve') return log(op,e,change('expense',e,{ ...approveExpense(e,input.advance || e.advance), status:'approved', approver:user.id }));
        return log(op,e,change('expense',e,{ note:text(input.note,280), status:op === 'reject' ? 'rejected' : 'returned_supervisor', approver:user.id }));
      }
      case 'correct': {
        roleCheck(user, financial);
        const e = get('expense', input.id); version(e,input);
        check(e.status === 'approved', 'التصحيح متاح للمصروف المعتمد بس.', 409);
        const note = text(input.note,280);
        const old = get('ledger',e.movement);
        const account = old.advance ? openAdvance(old.advance,e.project,e.person) : null;
        entry('reversal', { project:e.project, advance:old.advance, expense:e.id, person:e.person,
          cash:-old.cash, cost:-old.cost, owed:-old.owed, note, reverses:old.id });
        if (boolean(input.void)) {
          if (account) change('advance', account, {});
          return log('void',e,change('expense',e,{ status:'voided', note }));
        }
        const revised = { ...e, amount:decimal(input.amount), description:text(input.description,400) };
        return log('correct',e,change('expense',e,{ amount:revised.amount, description:revised.description, note,
          ...approveExpense(revised,e.advance) }));
      }
      case 'reimburse': {
        roleCheck(user,financial);
        const e = get('expense',input.id);
        check(e.funding === 'personal', 'المصروف مش مدفوع من جيب المهندس.');
        const due = owed(e.id);
        check(due !== 0 && Number(input.expected) === due, 'المبلغ المستحق اتغير. راجعه تاني.',409);
        const r = entry(due > 0 ? 'reimburse' : 'recover', { project:e.project, expense:e.id, person:e.person,
          owed:-due, paid:due, note:text(input.note,280) });
        return log(r.type,null,r,e.id);
      }
      case 'receipt': {
        roleCheck(user,financial);
        const p = project(input.project);
        const reference = text(input.note,280);
        const id = hash(p.id + ':' + reference);
        check(!db.record(c,'receiptKey',id),'مرجع التحصيل ده متسجل في المشروع بالفعل.',409);
        const r = entry('receipt',{ project:p.id, collected:decimal(input.amount), note:reference });
        add('receiptKey',{ ledger:r.id },id);
        return log('receipt',null,r);
      }
      case 'close': {
        roleCheck(user,financial);
        const through = date(input.through);
        check(through < day() && through > latestWeek(),'اختار يوم انتهى وبعد آخر إقفال.');
        check(!list('expense').some((e) => e.occurred <= through && pending(e)) &&
          !list('difference').some((d) => d.posted <= through && d.status === 'open') &&
          !list('inbox').some((m) => ['new','unlinked'].includes(m.status) && m.received <= through),
          'عالج المصروفات والرسائل والفروق المعلقة لحد تاريخ الإقفال.',409);
        return log('close',null,add('week',{ through, note:text(input.note,280), actor:user.id }));
      }
      case 'item': {
        roleCheck(user,['owner']);
        const p = project(input.project);
        const qty = decimal(input.quantity,3), price = decimal(input.price);
        rounded(qty,price,1000);
        return log('item',null,add('item',{ project:p.id,name:text(input.name,120),unit:text(input.unit,30),qty,price }));
      }
      case 'variation': {
        roleCheck(user,['owner','supervisor']);
        const item = get('item',input.item); project(item.project);
        const quantity = decimal(input.quantity,3);
        return log('variation',null,add('variation',{ item:item.id,project:item.project,
          quantity:input.direction === 'reduce' ? -quantity : quantity,note:text(input.note,280),status:'pending' }));
      }
      case 'approveVariation': {
        roleCheck(user,financial);
        const v = get('variation',input.id); version(v,input);
        check(v.status === 'pending','التغيير اتراجع بالفعل.',409);
        const item = get('item',v.item);
        if (!boolean(input.reject)) {
          const newQty = itemQty(item) + v.quantity;
          check(newQty >= 0,'الكمية الجديدة أقل من صفر.');
          const approved = lastProgress(item.id);
          const prior = priorCertified(item.project,item.id);
          check(rounded(rounded(newQty,item.price,1000),approved,10000) >= prior,
            'التغيير يخلي المنجز أقل من اللي اتحسب في المستخلصات.');
        }
        return log('approveVariation',v,change('variation',v,{ status:boolean(input.reject) ? 'rejected' : 'approved' }));
      }
      case 'progress': {
        roleCheck(user,['owner','supervisor']);
        const item = get('item',input.item); project(item.project);
        return log('progress',null,add('progress',{ item:item.id,project:item.project,
          percent:decimal(input.percent,2,{zero:true,cap:10000}),note:text(input.note,280,false),status:'pending' }));
      }
      case 'approveProgress': {
        roleCheck(user,financial);
        const p = get('progress',input.id); version(p,input);
        const item = get('item',p.item);
        check(p.status === 'pending','التقدم اتراجع بالفعل.',409);
        const reject = boolean(input.reject);
        if (!reject) check(p.percent >= lastProgress(p.item) &&
          rounded(rounded(itemQty(item),item.price,1000),p.percent,10000) >= priorCertified(item.project,item.id),
          'النسبة أقل من آخر تقدم معتمد.');
        return log('approveProgress',p,change('progress',p,{ status:reject ? 'rejected' : 'approved', reviewed:now() }));
      }
      case 'certificate': {
        roleCheck(user,financial);
        const p = project(input.project);
        return log('certificateDraft',null,add('certificateDraft',{ project:p.id, ...certificate(p.id,input), status:'draft' }));
      }
      case 'approveCertificate': {
        roleCheck(user,financial);
        const draft = get('certificateDraft',input.id); version(draft,input);
        check(draft.status === 'draft','المستخلص اتراجع بالفعل.',409);
        if (boolean(input.reject)) return log('rejectCertificate',draft,change('certificateDraft',draft,{status:'rejected'}));
        const current = certificate(draft.project,{},draft);
        check(JSON.stringify(current) === JSON.stringify({ rows:draft.rows,gross:draft.gross, deduction:draft.deduction,
          retention:draft.retention, recovery:draft.recovery, due:draft.due, previous:draft.previous }),
          'الإنجاز أو المستخلص السابق اتغير. ارفض المسودة وجهّز واحدة جديدة.',409);
        const issued = add('certificate',{ ...current, project:draft.project, draft:draft.id, posted:posting(), actor:user.id });
        change('certificateDraft',draft,{status:'approved'});
        return log('approveCertificate',draft,issued);
      }
      case 'photo': {
        roleCheck(user,['owner','supervisor']);
        const p = project(input.project);
        check(file?.mime.startsWith('image/'),'اختار صورة للمشروع.');
        return log('photo',null,add('photo',{ project:p.id,name:text(input.name,120),media:db.saveMedia(c,file) }));
      }
      case 'portal': {
        roleCheck(user,['owner']);
        const p = project(input.project);
        const existing = list('portal').find((item) => item.project === p.id && item.active);
        if (existing) change('portal',existing,{ active:false });
        if (boolean(input.revoke)) return log('portalRevoke',existing,null,p.id);
        const token = secret();
        const selected = Array.isArray(input.photos) ? [...new Set(input.photos)] : [];
        const certificates = Array.isArray(input.certificates) ? [...new Set(input.certificates)] : [];
        for (const id of selected) check(get('photo',id).project === p.id,'الصورة من مشروع تاني.');
        for (const id of certificates) check(get('certificate',id).project === p.id,'المستخلص من مشروع تاني.');
        const link = add('portal',{ project:p.id,active:true,progress:boolean(input.progress),photos:selected,certificates },hash(token));
        log('portalPublish',null,link,p.id);
        return { token };
      }
      default: throw new InputError('العملية غير معروفة.',404);
    }
  }

  const unresolvedDifferences = (id) => list('difference').filter((d) => d.advance === id && d.status === 'open');
  const prev = (projectId) => list('certificate').find((x) => x.project === projectId);
  const priorCertified = (projectId,item) => prev(projectId)?.rows.find((r)=>r.item === item)?.cumulative || 0;
  const lastProgress = (item) => list('progress').filter((p) => p.item === item && p.status === 'approved')
    .sort((a,b)=>b.reviewed.localeCompare(a.reviewed))[0]?.percent || 0;
  const itemQty = (item) => item.qty + list('variation').filter((v) => v.item === item.id && v.status === 'approved')
    .reduce((sum,v)=>sum+v.quantity,0);
  function certificate(projectId,input,draft) {
    const rows = list('item').filter((x)=>x.project === projectId).map((item)=>{
      const previous = priorCertified(projectId,item.id);
      const qty = itemQty(item), percent = lastProgress(item.id);
      const cumulative = rounded(rounded(qty,item.price,1000),percent,10000);
      check(cumulative >= previous,'القيمة المنجزة أقل من المعتمد السابق.');
      return { item:item.id,name:item.name,unit:item.unit,qty,price:item.price,percent,previous,cumulative,current:cumulative-previous };
    });
    const gross = net(rows,'current');
    check(gross > 0,'مفيش شغل جديد معتمد للمستخلص.');
    const deduction = draft?.deduction ?? decimal(input.deduction || '0',2,{zero:true});
    const retention = draft?.retention ?? decimal(input.retention || '0',2,{zero:true});
    const recovery = draft?.recovery ?? decimal(input.recovery || '0',2,{zero:true});
    const due = gross - deduction - retention - recovery;
    check(due >= 0,'إجمالي الخصومات أكبر من الشغل الحالي.');
    return { rows,gross,deduction,retention,recovery,due,previous:prev(projectId)?.id || '' };
  }

  function snapshot() {
    const admin = financial.includes(user.role);
    const projects = list('project').filter((p)=>admin || p.members.includes(user.id));
    const visible = new Set(projects.map((p)=>p.id));
    const expenses = list('expense').filter((e)=>visible.has(e.project) &&
      (admin || (user.role === 'engineer' ? e.person === user.id : !['draft','returned_engineer'].includes(e.status))));
    const movements = ledger();
    const advances = list('advance').filter((a)=>visible.has(a.project) &&
      (admin || (user.role === 'engineer' && a.person === user.id) || user.role === 'supervisor')).map((a)=>({
        ...a, balance:net(movements.filter((e)=>e.advance === a.id),'cash'),
        pending:net(expenses.filter((e)=>e.advance === a.id && pending(e)),'amount'),
        history:admin || user.role === 'engineer' ? movements.filter((e)=>e.advance === a.id) : []
      })).sort(sortOldest);
    const summaries = admin ? projects.map((p)=>({ id:p.id,name:p.name,
      cost:net(movements.filter((e)=>e.project===p.id),'cost'),
      collected:net(movements.filter((e)=>e.project===p.id),'collected') })) : [];
    const auditRows = admin ? list('audit') : [];
    const mapProjects = (kind) => list(kind).filter((record)=>visible.has(record.project));
    const revision = db.get("SELECT id FROM records WHERE company=? AND kind='audit' ORDER BY rowid DESC LIMIT 1",c)?.id || '';
    return { revision, user:{ id:user.id,role:user.role,name:user.name }, company:db.get('SELECT name FROM companies WHERE id=?',c).name,
      date:day(), projects:projects.map((p)=>user.role==='engineer' ? { ...p,members:[] } : p),
      users:admin ? accounts(db,c) : user.role === 'supervisor' ? accounts(db,c).filter((a)=>projects.some((p)=>p.members.includes(a.id)))
        .map(({id,name,role})=>({id,name,role})) : [],
      expenses:expenses.map((e)=>({ ...e,
        duplicate:expenses.some((o)=>o.id!==e.id && !['voided','rejected'].includes(o.status) && o.project===e.project &&
          ((o.original.media && o.original.media.digest===e.original.media?.digest) ||
          (o.person===e.person && o.amount===e.amount && o.occurred===e.occurred && o.vendor===e.vendor))),
        due:admin?net(movements.filter((r)=>r.expense===e.id),'owed'):0,
      })),
      advances,summaries, ledger:admin?movements:[], differences:admin?list('difference'):[], weeks:admin?list('week'):[],
      audit:auditRows, inbox:admin?list('inbox').filter((e)=>['new','unlinked'].includes(e.status)):[],
      items:user.role !== 'engineer' ? mapProjects('item').map((i)=>({ ...i,quantity:itemQty(i),percent:lastProgress(i.id),
        earned:rounded(rounded(itemQty(i),i.price,1000),lastProgress(i.id),10000) })) : [],
      variations:user.role !== 'engineer' ? mapProjects('variation') : [],
      progress:user.role !== 'engineer' ? mapProjects('progress') : [],
      certificates:admin?mapProjects('certificate'):[], certificateDrafts:admin?mapProjects('certificateDraft'):[],
      photos:user.role !== 'engineer' ? mapProjects('photo'):[],
      portals:user.role==='owner'?list('portal').filter((p)=>p.active).map((p)=>({project:p.project})):[],
    };
  }
  function authorizedMedia(id) {
    if (financial.includes(user.role)) return db.media(c,id);
    const e = list('expense').find((x)=>x.original.media?.id === id);
    if (e) { canSee(e); return db.media(c,id); }
    const f = list('photo').find((x)=>x.media.id===id);
    if (f && user.role==='supervisor') { project(f.project); return db.media(c,id); }
  }
  return { dispatch,snapshot,authorizedMedia,useMessage };
}

export const pending = (e) => !['approved','rejected','voided'].includes(e.status);

export function publicPortal(db, token) {
  check(/^[A-Za-z0-9_-]{43}$/.test(token), 'الرابط غير متاح.',404);
  const id = hash(token);
  const row = db.get("SELECT company FROM records WHERE kind='portal' AND id=?",id);
  const link = row && db.record(row.company,'portal',id);
  check(link?.active,'الرابط غير متاح.',404);
  const company = row.company;
  const p = db.record(company,'project',link.project);
  const photos = link.photos.map((id)=>db.record(company,'photo',id)).filter((photo)=>photo?.project === p.id);
  const certificates = link.certificates.map((id)=>db.record(company,'certificate',id))
    .filter((cert)=>cert?.project === p.id).map(({ id,rows,gross,deduction,retention,recovery,due,posted }) =>
      ({ id,rows,gross,deduction,retention,recovery,due,posted }));
  const approved = db.list(company,'progress').filter((r)=>r.project === p.id && r.status === 'approved')
    .sort((a,b)=>b.reviewed.localeCompare(a.reviewed));
  const progress = link.progress ? db.list(company,'item').filter((i)=>i.project === p.id).map((i)=>({
    name:i.name,percent:approved.find((r)=>r.item===i.id)?.percent || 0 })) : [];
  return { company, name:p.name, photos, certificates, progress };
}
