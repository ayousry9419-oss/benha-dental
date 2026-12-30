'use strict';
// يشتغل كل بضع دقائق من GitHub Actions ويبعت إشعارات الموبايل (FCM)
const RTY = { m: 'إجازة زواج', x: 'إجازة امتحانات', e: 'إجازة استثنائية' };
const days = n => n == 1 ? 'يوم' : n == 2 ? 'يومين' : n <= 10 ? n + ' أيام' : n + ' يوم';
const cairo = d => {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false })
    .formatToParts(d).reduce((a, x) => (a[x.type] = x.value, a), {});
  return { date: `${p.year}-${p.month}-${p.day}`, hour: +p.hour % 24 };
};
const fyStart = day => { const y = +day.slice(0, 4), m = +day.slice(5, 7); return (m >= 7 ? y : y - 1) + '-07-01'; };
const fyNext = fs => (+fs.slice(0, 4) + 1) + '-07-01';

function balance(d, set, absList, today) {
  const fs = fyStart(today), nx = fyNext(fs), oa = d.remAt || (set && set.openAt) || '';
  const open = d.rem0 != null && d.rem0 !== '' && !!oa && oa >= fs;
  const tot = d.lb == null || d.lb === '' ? 28 : +d.lb;
  const base = open ? +d.rem0 : tot, from = open ? oa : fs;
  const n = absList.filter(a => a.d === d.id && a.date >= from && a.date < nx).length;
  return { r: base - n };
}
function leaveEnd(l) {
  if (!l || l.t !== 'w' || !l.s) return null;
  const e = new Date(l.s + 'T00:00:00Z'); e.setUTCMonth(e.getUTCMonth() + 4); return e;
}

// الخطة: بتحوّل الأحداث لرسائل. مفيش أي اتصال هنا (عشان نقدر نختبرها)
function plan({ doctors, settings, abs, fyAbs, reqsN, reqsD, objsN, objsR, nowMs, matDue }) {
  const msgs = [], dn = id => (doctors.find(d => d.id === id) || {}).name || 'طبيب';
  const docById = id => doctors.find(d => d.id === id);
  const show = !(settings && settings.show === false);
  const c = cairo(new Date(nowMs));
  if (show) {
    const by = {};
    abs.forEach(a => (by[a.d] = by[a.d] || []).push(a));
    Object.keys(by).forEach(id => {
      const d = docById(id); if (!d) return;
      const n = by[id].length;
      msgs.push({ id: 'abs:' + by[id].map(a => a.id).sort().join(','), to: { doc: id }, title: 'غياب جديد', body: `تم إضافة ${days(n)} غياب ${d.g === 'f' ? 'ليكي' : 'ليك'}` });
      const b = balance(d, settings, fyAbs, c.date);
      if (b.r <= 0) msgs.push({ id: `zero:${id}:${fyStart(c.date)}:${b.r}`, to: { doc: id }, title: 'الرصيد', body: b.r === 0 ? 'انتهى رصيد إجازاتك' : `انتهى رصيد إجازاتك وتجاوزته بـ ${days(-b.r)}` });
    });
  }
  reqsD.filter(r => r.status === 'approved' || r.status === 'rejected').forEach(r =>
    msgs.push({ id: `dec:${r.id}:${r.status}:${r.rat}`, to: { doc: r.d }, title: 'طلب الإجازة', body: r.status === 'approved' ? `تمت الموافقة على طلب ${RTY[r.type] || 'الإجازة'}${r.type === 'e' ? (r.mode === 'rm' ? ' (حذف الشيفتات)' : ' (احتساب يوم بيوم)') : ''}` : `تم رفض طلب ${RTY[r.type] || 'الإجازة'}` }));
  objsR.filter(o => o.status === 'replied').forEach(o =>
    msgs.push({ id: `rep:${o.id}:${o.rat}`, to: { doc: o.d }, title: 'الاعتراض', body: 'تم الرد على اعتراضك' }));
  const fem = id => (docById(id) || {}).g === 'f' ? 'ت' : '';
  reqsN.filter(r => r.status === 'pending').forEach(r =>
    msgs.push({ id: 'req:' + r.id, to: { roles: ['admin'] }, title: 'طلب إجازة جديد', body: `${dn(r.d)} قدّم${fem(r.d)} طلب ${RTY[r.type] || 'إجازة'}` }));
  objsN.filter(o => o.status === 'open').forEach(o =>
    msgs.push({ id: 'obj:' + o.id, to: { roles: ['admin', 'fp'] }, title: 'اعتراض جديد', body: `${dn(o.d)} اعترض${fem(o.d)} على غياب ${o.date ? o.date.split('-').reverse().join('/') : ''}` }));
  if (matDue) {
    const today = new Date(c.date + 'T00:00:00Z');
    doctors.forEach(d => {
      const e = leaveEnd(d.lv); if (!e) return;
      const n = Math.ceil((e - today) / 86400000);
      if (n >= 1 && n <= 10) {
        msgs.push({ id: `mat:${d.id}:${c.date}`, to: { doc: d.id }, title: 'إجازة الوضع', body: `تنتهي إجازة الوضع بعد ${days(n)}` });
        msgs.push({ id: `matA:${d.id}:${c.date}`, to: { roles: ['admin'] }, title: 'إجازة وضع', body: `تنتهي إجازة وضع ${d.name} بعد ${days(n)}` });
      }
    });
  }
  return msgs;
}

function targets(to, tokens) {
  if (to.doc) return tokens.filter(t => t.doctorId === to.doc && t.role === 'doc');
  return tokens.filter(t => to.roles.includes(t.role));
}

async function run(db, messaging, nowMs) {
  const metaRef = db.collection('meta').doc('notify');
  const meta = (await metaRef.get()).data() || {};
  const last = meta.last || nowMs - 15 * 60000, since = last - 10 * 60000, sent = new Set(meta.sent || []);
  const q = (c, f) => db.collection(c).where(f, '>', since).get().then(s => s.docs.map(d => ({ ...d.data(), id: d.id })));
  const [abs, reqsN, reqsD, objsN, objsR] = await Promise.all([q('abs', 'at'), q('reqs', 'at'), q('reqs', 'rat'), q('objs', 'at'), q('objs', 'rat')]);
  const c = cairo(new Date(nowMs)), matDue = c.hour >= 9 && meta.matDay !== c.date;
  if (!abs.length && !reqsN.length && !reqsD.length && !objsN.length && !objsR.length && !matDue) return { sent: 0, skipped: true };

  const doctors = (await db.collection('doctors').get()).docs.map(d => ({ ...d.data(), id: d.id }));
  const sd = await db.collection('settings').doc('main').get();
  const settings = sd.data() || {};
  const rc = settings.ram || {}, icon = (rc.en && rc.from && rc.to && c.date >= rc.from && c.date <= rc.to) ? 'icon-ram-192.png' : 'icon-2-192.png';
  let fyAbs = [];
  for (const id of [...new Set(abs.map(a => a.d))]) {
    const s = await db.collection('abs').where('d', '==', id).get();
    fyAbs = fyAbs.concat(s.docs.map(d => ({ ...d.data(), id: d.id })));
  }
  const msgs = plan({ doctors, settings, abs, fyAbs, reqsN, reqsD, objsN, objsR, nowMs, matDue }).filter(m => !sent.has(m.id));

  let count = 0;
  if (msgs.length) {
    const tokens = (await db.collection('tokens').get()).docs.map(d => ({ ...d.data(), token: d.id }));
    for (const m of msgs) {
      const list = targets(m.to, tokens).map(t => t.token);
      for (let i = 0; i < list.length; i += 500) {
        const chunk = list.slice(i, i + 500);
        const r = await messaging.sendEachForMulticast({ tokens: chunk, data: { title: m.title, body: m.body, url: './', icon }, webpush: { headers: { Urgency: 'high', TTL: '86400' } } });
        count += r.successCount;
        for (let k = 0; k < r.responses.length; k++) {
          const e = r.responses[k].error;
          if (e && /registration-token-not-registered|invalid-registration-token|invalid-argument/.test(e.code || '')) await db.collection('tokens').doc(chunk[k]).delete();
        }
      }
      sent.add(m.id);
    }
  }
  await metaRef.set({ last: nowMs, matDay: matDue ? c.date : (meta.matDay || ''), sent: [...sent].slice(-500) });
  return { sent: count, messages: msgs.length };
}

module.exports = { plan, run, balance, targets, cairo, fyStart };

if (require.main === module) {
  const admin = require('firebase-admin');
  admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)) });
  run(admin.firestore(), admin.messaging(), Date.now()).then(r => console.log(JSON.stringify(r))).catch(e => { console.error(e); process.exit(1); });
}
