/* 正式營運版的引擎：真實時間、真實資料，員工／店長／老闆各自登入使用。
   瀏覽器（單機模式）和伺服器（全店共用）跑同一份程式：伺服器會先檢查權限，再呼叫 OS.live.act()。
   排班計算（人力需求、勞基法、AI 排班）直接沿用 schedule.js，只是把「日期」換算成「本週／下週 + 星期幾」。 */
(function (root) {
  const OS = root.OS;
  const S = OS.SEED;
  const Sch = OS.sched;
  const L = (OS.live = {});
  const sum = OS.sum;
  const pad = (n) => String(n).padStart(2, '0');
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const num = (x, d) => { const v = Number(x); return Number.isFinite(v) ? v : (d || 0); };
  const plain = (x) => Array.from(String(x == null ? '' : x)).map((ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? ' ' : ch)).join('').trim();
  const txt = (x, max) => Array.from(plain(x)).slice(0, max || 40).join('');
  class Oops extends Error {}
  L.Oops = Oops;
  const no = (msg) => { throw new Oops(msg); };

  L.RANK = { staff: 1, manager: 2, owner: 3 };
  L.ROLE = { staff: '員工', manager: '店長', owner: '老闆' };
  L.AREA = { owner: '老闆', manager: '管理', kitchen: '廚房', floor: '外場' };
  L.KEEP_DAYS = 120;
  L.MIN_WAGE = 196; // 2026 年基本工資（時薪，2026-01-01 起）；低於這個只提醒、不擋

  /* ---------- 時間：一律用台灣時間（UTC+8），伺服器在哪個時區都一樣 ----------
     營業日：到換日時間（預設凌晨 4:00，店長可以在設定改 0–6 點）才算新的一天。
     所以週五晚上的班做到週六 01:30、週六 00:20 才日結，都算週五。
     clock() 回傳 { ts, date 營業日, min 從營業日 0 點算起的分鐘, dow 營業日星期幾, cut 換日時間 }：
     週六 00:20 → date 週五、min 1460（24×60＋20）；min 的範圍是 cut 到 cut＋1440。 */
  L.DAY_START = 240;
  // offset：試用模式把「現在」移到別的時間（毫秒）；正式營運一直是 0
  L.offset = 0;
  // 瀏覽器拿到資料時設成那家店的換日時間（只給沒傳 cut 的 clock() 用）；伺服器一律明確傳 cut
  L.cut = L.DAY_START;
  // 這家店的換日時間（分鐘）：沒設定過的舊資料用預設 4:00
  L.cutOf = (st) => {
    const v = st && st.store ? st.store.dayStart : null;
    return typeof v === 'number' && Number.isFinite(v) ? Math.min(360, Math.max(0, Math.round(v))) : L.DAY_START;
  };
  L.clock = (ts, cut) => {
    const t = ts == null ? Date.now() + L.offset : ts;
    const c = cut == null ? L.cut : cut;
    const d = new Date(t + 8 * 3600e3 - c * 60e3);
    return { ts: t, date: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`, min: d.getUTCHours() * 60 + d.getUTCMinutes() + c, dow: (d.getUTCDay() + 6) % 7, cut: c };
  };
  L.at = (st, ts) => L.clock(ts, L.cutOf(st)); // 這家店的「現在」
  // 一天裡的時刻（0–1439）換成營業日的分鐘：換日時間以前的（例如 02:00）算這個營業日的尾巴（26:00）
  L.dayMin = (m, cut) => (m < cut ? m + 1440 : m);
  // 訊息、紀錄上的時間：過了午夜的寫實際的日期（營業日週五的 00:20 → 週六的日期 00:20）
  L.stamp = (date, t) => `${L.md(t >= 1440 ? L.addDays(date, 1) : date)} ${OS.hm(t)}`;
  const parts = (date) => date.split('-').map(Number);
  L.addDays = (date, n) => { const [y, m, d] = parts(date); const x = new Date(Date.UTC(y, m - 1, d + n)); return `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}`; };
  L.dowOf = (date) => { const [y, m, d] = parts(date); return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; };
  L.monday = (date) => L.addDays(date, -L.dowOf(date));
  L.md = (date) => `${+date.slice(5, 7)}/${+date.slice(8, 10)}`;
  L.dayLabel = (date) => `${L.md(date)}（${OS.WEEK[L.dowOf(date)]}）`;
  L.dim = (date) => { const [y, m] = parts(date); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
  L.isDate = (x) => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x);
  // 叫貨單幾點到：換算成「今天 0 點起算的分鐘」（昨天叫、明天到的都對得上）
  L.due = (p, now) => p.eta - Math.round((Date.parse(now.date) - Date.parse(p.date)) / 864e5) * 1440;
  // 這個營業日內（到換日時間前）寫幾點到；之後寫明天或日期
  L.dueText = (p, now) => {
    const m = L.due(p, now);
    const cut = now.cut == null ? L.DAY_START : now.cut;
    if (m <= now.min) return '預計已到';
    if (m < 1440 + cut) return `預計 ${OS.hmd(m)} 到`;
    return m < 2880 + cut ? '預計明天到' : `預計 ${L.md(L.addDays(now.date, Math.floor((m - cut) / 1440)))} 到`;
  };

  /* ---------- 建立門市 ---------- */
  // o: { store, ownerName, ownerPin（已雜湊）, sample, samplePins（每位範例員工一組臨時 PIN，已雜湊）或 samplePin（大家同一組，試用模式用） }
  L.create = function create(o, ts) {
    const now = L.clock(ts, L.DAY_START);
    const st = {
      v: 1, rev: 1, created: now.date,
      store: { name: txt(o.store, 24) || '我的餐廳', target: 52000, capacity: S.capacity, base: 240, open: OS.OPEN, close: OS.END, dayStart: L.DAY_START },
      staff: [{ id: 'u1', name: txt(o.ownerName, 12) || '老闆', title: '老闆', area: 'owner', role: 'owner', wage: 0, ft: true, pin: o.ownerPin, tv: 1, active: true }],
      avail: {}, shifts: [], pub: {}, leaves: [], swaps: [], att: [],
      tasks: S.tasks.map(({ id, phase, title, due, area, sop }) => ({ id, phase, title, due, area, sop })),
      done: {}, ing: [], pos: [], counts: [], sales: {}, notes: [], docs: clone(S.docs), qa: [], msgs: [], log: [],
      seq: { u: 1, shift: 0, swap: 0, leave: 0, att: 0, po: 0, count: 0, note: 0, msg: 0, log: 0, task: 100, doc: 0, ing: 0, qa: 0 },
    };
    if (o.sample) {
      S.staff.forEach((s, i) => {
        st.seq.u += 1;
        const id = `u${st.seq.u}`;
        const pin = (o.samplePins && o.samplePins[i]) || o.samplePin;
        st.staff.push({ id, name: s.name, title: s.title, area: s.area, role: s.area === 'manager' ? 'manager' : 'staff', wage: s.wage, ft: !!s.ft, cap: s.cap || 0, pin, pinTemp: true, tv: 1, active: true });
        if (S.avail[s.id]) st.avail[id] = S.avail[s.id].slice();
      });
      st.ing = S.ing.map((i) => ({ ...i }));
      st.seq.ing = st.ing.length;
    }
    log(st, now, null, `建立門市「${st.store.name}」`, [o.sample ? '已載入範例員工、食材與 SOP（每位範例員工有一組臨時 PIN，第一次登入要改成自己的）' : '從空白開始：先到「員工」新增人員']);
    notify(st, now, 'all', `【歡迎】${st.store.name} 營運中樞開通了：打卡、班表、任務、請假換班都在這裡`);
    return st;
  };

  /* ---------- 小工具 ---------- */
  const staffOf = (st, id) => st.staff.find((s) => s.id === id);
  L.staffOf = staffOf;
  L.active = (st) => st.staff.filter((s) => s.active);
  L.crew = (st) => st.staff.filter((s) => s.active && s.area !== 'owner'); // 會排班的人
  const rankOf = (st, id) => { const s = staffOf(st, id); return s && s.active ? L.RANK[s.role] || 0 : 0; };
  L.rankOf = rankOf;
  // 任務做完了沒（任務編號不重複，所以哪一天勾的都算）
  const taskDone = (st, id) => Object.keys(st.done).some((d) => st.done[d][id]);
  function log(st, now, who, text, chain) {
    st.seq.log += 1;
    st.log.unshift({ id: st.seq.log, date: now.date, t: now.min, who: who || '', text, chain: chain || [] });
    if (st.log.length > 300) st.log.length = 300;
  }
  function notify(st, now, to, text) {
    st.seq.msg += 1;
    st.msgs.unshift({ id: st.seq.msg, date: now.date, t: now.min, to, text });
    if (st.msgs.length > 200) st.msgs.length = 200;
  }
  // 系統自己發的通知（例如有人一直猜 PIN）：給店長和老闆，也記在操作紀錄
  L.systemNote = (st, text, ts, to) => {
    const now = L.at(st, ts);
    notify(st, now, to || 'manager', text);
    log(st, now, '', text, []);
    st.rev += 1;
  };
  L.msgFor = (st, sid) => {
    const me = staffOf(st, sid);
    if (!me) return [];
    // 給個人的通知只有本人看得到；給組別的，店長和老闆也看得到；給店長的，老闆也看得到
    const r = rankOf(st, sid);
    return st.msgs.filter((m) => m.to === 'all' || m.to === sid || m.to === me.area
      || (r >= 2 && ['manager', 'kitchen', 'floor'].includes(m.to)) || (r >= 3 && m.to === 'owner'));
  };

  /* ---------- 預估：依同星期的實際日結學習，沒有資料時用基準單量 ---------- */
  const P = (() => { const tot = sum(OS.HOURS, (h) => S.forecast[h]); const o = {}; OS.HOURS.forEach((h) => { o[h] = S.forecast[h] / tot; }); return o; })();
  const avgWF = sum(Sch.WF) / 7;
  L.dayForecast = (st, date) => {
    const d = L.dowOf(date);
    const hist = []; // 用到的日子：{ date, orders }，數字說明會列出來
    for (let k = 1; k <= 8 && hist.length < 4; k += 1) { const day = L.addDays(date, -7 * k); const x = st.sales[day]; if (x && x.orders) hist.push({ date: day, orders: x.orders }); }
    if (hist.length) return { n: Math.round(sum(hist, (x) => x.orders) / hist.length), src: `近 ${hist.length} 週同星期平均`, hist };
    const wf = Sch.WF[d] / avgWF;
    return { n: Math.round(st.store.base * wf), src: '基準單量（還沒有日結資料）', hist, base: st.store.base, wf };
  };
  L.hourShare = (h) => P[h] || 0; // 這個小時占一天單量的比例（來客曲線）
  L.hourForecast = (st, date, h) => Math.round(L.dayForecast(st, date).n * P[h]);

  /* ---------- 週視圖：把日期換算成 schedule.js 用的 w／d ---------- */
  L.view = function view(st, now, me) {
    const mon0 = L.monday(now.date);
    const dates = [0, 1].map((w) => OS.WEEK.map((_, d) => L.addDays(mon0, w * 7 + d)));
    const where = (date) => { for (let w = 0; w < 2; w += 1) { const d = dates[w].indexOf(date); if (d >= 0) return { w, d }; } return null; };
    // 複本：在週視圖上的計算不會動到正式資料，要寫回時用 writeBack()
    const shifts = [];
    st.shifts.forEach((sh) => { const p = where(sh.date); if (p) shifts.push({ ...sh, w: p.w, d: p.d }); });
    const leaves = [];
    st.leaves.forEach((l) => { const p = where(l.date); if (p) leaves.push({ ...l, w: p.w, d: p.d }); });
    // 本週以前兩週的班（已發布的）：連續上班要跨週算，g＝離本週一幾天（上週日＝-1）
    const prior = [];
    const from = L.addDays(mon0, -14);
    st.shifts.forEach((sh) => { if (sh.date < mon0 && sh.date >= from && !sh.draft) prior.push({ sid: sh.sid, g: Math.round((Date.parse(sh.date) - Date.parse(mon0)) / 864e5) }); });
    const actor = staffOf(st, me);
    return {
      staff: L.crew(st), avail: st.avail, shifts, leaves, prior, swaps: st.swaps, seq: st.seq, log: [], msgs: [],
      dow: now.dow, clock: now.min, role: 'staff', me, actorName: actor ? actor.name : '',
      pubW: [!!st.pub[mon0], !!st.pub[L.addDays(mon0, 7)]], mon0, dates,
      fcFn: (w, d, h) => L.hourForecast(st, dates[w][d], h),
    };
  };
  // 把 schedule.js 在週視圖上做的改變寫回正式資料
  function writeBack(st, v, now) {
    const inWin = (date) => v.dates[0].includes(date) || v.dates[1].includes(date);
    const strip = (x) => { const { w, d, late, kept, ...r } = x; return { ...r, date: v.dates[w][d] }; };
    st.shifts = st.shifts.filter((x) => !inWin(x.date)).concat(v.shifts.map(strip));
    st.pub[v.mon0] = !!v.pubW[0];
    st.pub[L.addDays(v.mon0, 7)] = !!v.pubW[1];
    v.msgs.slice().reverse().forEach((m) => notify(st, now, m.to, m.text));
    v.log.slice().reverse().forEach((l) => log(st, now, v.actorName, l.text, l.chain));
  }

  /* ---------- 計算：每個畫面的數字都從這裡來 ---------- */
  L.workMin = (a, now) => {
    const end = a.out != null ? a.out : (a.date === now.date ? now.min : a.in);
    return Math.max(0, end - a.in);
  };
  L.attCost = (st, a, now) => { const s = staffOf(st, a.sid); const m = L.workMin(a, now); return OS.workH({ s: 0, e: m }) * (s ? s.wage : 0); };

  L.derive = function derive(st, me, ts) {
    const now = L.at(st, ts);
    S.capacity = st.store.capacity || S.capacity;
    const D = { now, me: staffOf(st, me) || null };
    D.rank = rankOf(st, me);
    D.mgr = D.rank >= 2;
    const v = L.view(st, now, me);
    D.v = v;
    D.mon0 = v.mon0;
    D.dates = v.dates;
    D.fc = L.dayForecast(st, now.date);
    D.cov = Sch.coverage(v, 0)[now.dow];
    D.today = st.shifts.filter((x) => x.date === now.date && !x.draft).sort((a, b) => a.s - b.s);
    D.attToday = st.att.filter((a) => a.date === now.date);
    D.onDuty = D.attToday.filter((a) => a.out == null);
    D.myOpen = D.onDuty.find((a) => a.sid === me) || null;
    // 員工拿到的資料只有自己的打卡，別人只有「今天誰在班」（st.duty）：只有名字，沒有時間
    if (st.duty) st.duty.forEach((sid) => { if (!D.onDuty.some((a) => a.sid === sid)) D.onDuty.push({ sid, duty: true }); });
    D.myToday = D.today.filter((x) => x.sid === me);
    // 這個班的打卡：打卡時對到的班；沒對到班的，看同一個人還在上班的那筆（一天兩個班也分得開）
    D.attOf = (sh) => D.attToday.find((a) => a.shift === sh.id) || D.attToday.find((a) => a.sid === sh.sid && !a.shift && a.in < sh.e);
    // 誰還沒打卡：只有店長和老闆算（員工看不到別人的打卡，算了也不準）
    D.late = !D.mgr ? [] : D.today.filter((sh) => sh.s + 5 < now.min && sh.e > now.min && !D.attOf(sh) && !D.attToday.some((a) => a.sid === sh.sid && a.out == null));
    D.forgot = st.att.filter((a) => a.out == null && a.date < now.date);
    const dn = st.done[now.date] || {};
    D.tasks = st.tasks.filter((t) => !t.date || t.date === now.date || (t.kind === 'sopq' && !taskDone(st, t.id))).map((t) => { const due = L.dayMin(t.due, now.cut); return { ...t, due, done: dn[t.id] || null, overdue: !dn[t.id] && due < now.min }; }).sort((a, b) => a.due - b.due);
    D.myTasks = D.mgr ? D.tasks : D.tasks.filter((t) => t.area === (D.me && D.me.area) || t.area === 'all');
    D.inv = st.ing.map((i) => {
      const inbound = st.pos.filter((p) => p.iid === i.id && p.st === 'sent');
      const inQty = sum(inbound, (p) => p.qty);
      const status = i.stock <= 0 ? 'out' : i.stock < i.safety ? 'low' : i.stock < i.safety * 1.5 ? 'watch' : 'ok';
      const sug = Math.max(0, Math.ceil((i.par - i.stock - inQty) / (i.step || 1)) * (i.step || 1));
      const lastC = st.counts.filter((c) => c.vals[i.id] != null).slice(-8);
      const uses = lastC.map((c) => c.usage[i.id]).filter((x) => x != null && x >= 0);
      const last = uses[uses.length - 1];
      const avg = uses.length > 1 ? sum(uses.slice(0, -1)) / (uses.length - 1) : null;
      // 預估剩量：帳上 − 平常一天的用量（盤點時可以一鍵帶入，再改實際不同的）
      const typical = uses.length ? sum(uses) / uses.length : null;
      const est = typical == null ? null : Math.max(0, (i.step || 1) >= 5 && Number.isInteger(i.par) ? Math.round(i.stock - typical) : Math.round((i.stock - typical) * 10) / 10);
      return { ...i, inbound, inQty, status, sug, last, avg, est, odd: avg != null && last != null && avg > 0 && last > avg * 1.25 };
    });
    D.pendingLeaves = st.leaves.filter((l) => l.st === 'pending');
    D.pendingSwaps = st.swaps.filter((s) => s.st === 'pending');
    D.closed = !!st.sales[now.date];
    D.month = L.month(st, now);
    D.msgs = L.msgFor(st, me);
    D.alerts = alerts(st, D);
    return D;
  };

  L.month = function month(st, now) {
    const pre = now.date.slice(0, 7);
    const dim = L.dim(now.date);
    const days = Object.keys(st.sales).filter((d) => d.startsWith(pre)).sort();
    const rev = sum(days, (d) => st.sales[d].rev);
    const orders = sum(days, (d) => st.sales[d].orders);
    const att = st.att.filter((a) => a.date.startsWith(pre));
    const labor = sum(att, (a) => L.attCost(st, a, now));
    const food = sum(st.pos.filter((p) => p.date.startsWith(pre)), (p) => p.cost);
    const loss = sum(st.counts.filter((c) => c.date.startsWith(pre)), (c) => c.lossCost || 0);
    const target = st.store.target * dim;
    const proj = days.length ? (rev / days.length) * dim : 0;
    const lateN = att.filter((a) => a.late > 5).length;
    const perDay = [];
    for (let i = 1; i <= dim; i += 1) { const d = `${pre}-${pad(i)}`; perDay.push({ date: d, rev: st.sales[d] ? st.sales[d].rev : null, future: d > now.date }); }
    const hours = {};
    att.forEach((a) => { hours[a.sid] = (hours[a.sid] || 0) + OS.workH({ s: 0, e: L.workMin(a, now) }); });
    return { pre, dim, days, rev, orders, labor, food, loss, target, proj, lateN, perDay, hours, avgTicket: orders ? rev / orders : 0 };
  };

  function alerts(st, D) {
    const A = [];
    const add = (lvl, view, text, sub, min) => { if (D.rank >= (min || 1)) A.push({ lvl, view, text, sub }); };
    D.late.forEach((sh) => add('high', 'today', `${staffOf(st, sh.sid).name} ${OS.hm(sh.s)} 的班還沒打卡`, `已過 ${D.now.min - sh.s} 分鐘`, 2));
    D.forgot.forEach((a) => add('mid', 'team', `${staffOf(st, a.sid).name} ${L.md(a.date)} 忘記打卡下班`, '請店長補登下班時間', 2));
    const shortNow = D.cov.filter((c) => c.short > 0 && c.h * 60 + 60 > D.now.min);
    if (shortNow.length) {
      const runs = [];
      shortNow.forEach((c) => { const r = runs[runs.length - 1]; if (r && r[1] === c.h) r[1] = c.h + 1; else runs.push([c.h, c.h + 1]); });
      const none = !D.cov.some((c) => c.sched > 0);
      add('mid', 'schedule', none ? '今天還沒有排班' : `今天 ${runs.map(([a, b]) => `${a}:00–${b}:00`).join('、')} 人力不足`, `預估 ${D.fc.n} 單，缺 ${shortNow.reduce((n, c) => n + c.short, 0)} 人時（${D.fc.src}）`, 2);
    }
    D.inv.filter((i) => i.status === 'out' || i.status === 'low').forEach((i) => add(i.status === 'out' ? 'high' : 'mid', 'stock', `${i.name} ${i.status === 'out' ? '沒了' : '低於安全量'}`, `剩 ${OS.qty(Math.max(0, i.stock), i.unit)}${i.inQty ? `，在途 ${OS.qty(i.inQty, i.unit)}` : ''}`, 1));
    D.inv.filter((i) => i.odd).forEach((i) => add('mid', 'stock', `${i.name} 用量比平常多`, `上次 ${OS.qty(i.last, i.unit)}，平均 ${OS.qty(i.avg, i.unit)}`, 2));
    D.pendingLeaves.forEach((l) => add('info', 'schedule', `${staffOf(st, l.sid).name} 申請 ${L.dayLabel(l.date)} 請假`, '等待核准', 2));
    D.pendingSwaps.forEach((s) => add('info', 'schedule', `${staffOf(st, s.from).name} 想換班給 ${staffOf(st, s.to).name}`, '等待核准', 2));
    const od = D.myTasks.filter((t) => t.overdue);
    if (od.length) add('mid', 'today', `${od.length} 項任務逾時`, od.slice(0, 2).map((t) => t.title).join('、'), 1);
    if (!D.closed && D.now.min >= (st.store.close || OS.END) - 30) add('mid', 'sales', '今天還沒日結', '打烊後輸入營收與單數，報表與預估才會準', 2);
    const nextPub = st.pub[L.addDays(D.mon0, 7)];
    if (!nextPub && D.now.dow >= 3) add('mid', 'schedule', '下週班表還沒發布', '依 HR-01，班表每週四公布', 2);
    return A;
  }

  /* ---------- 今天的流程：依角色排出今天該做的事，標出下一步 ---------- */
  // 每一步：{ k, title, sub, state: 'done'|'now'|'todo', btn: { act, text, id?, v?, w? } | null, parts? }
  L.flow = function flow(st, D) {
    const t = D.now.min;
    const today = D.now.date;
    const close = st.store.close || OS.END;
    const steps = [];
    const add = (k, title, sub, done, due, btn, parts) => steps.push({ k, title, sub, state: done ? 'done' : due ? 'now' : 'todo', btn: btn || null, parts: parts || null });
    const me = D.me;
    const att = D.attToday.filter((a) => a.sid === me.id);
    const sh = D.myToday;
    const sent = st.pos.filter((p) => p.st === 'sent');
    const arrived = sent.filter((p) => L.due(p, D.now) <= t); // 照時間應該到了
    const lowBare = D.inv.filter((i) => (i.status === 'out' || i.status === 'low') && !i.inQty);
    const lowN = D.inv.filter((i) => i.status === 'out' || i.status === 'low').length;
    const countT = st.counts.filter((c) => c.date === today).pop();
    const sugN = D.inv.filter((i) => i.sug > 0).length;
    const next = (list) => list.find((p) => !p.done);
    // 打烊三步：盤點 → 日結 → 照建議叫貨（盤點後的叫貨才算）
    const closeParts = () => {
      const ordered = !!countT && st.pos.some((p) => p.date === today && p.at >= countT.at);
      return [
        { k: 'count', text: '盤點', done: !!countT, btn: { act: 'closeStep', id: 'count', text: '開始盤點' } },
        { k: 'close', text: '日結', done: D.closed, btn: { act: 'closeStep', id: 'close', text: '填日結' } },
        { k: 'order', text: '照建議叫貨', done: ordered || (!!countT && !sugN), btn: { act: 'closeStep', id: 'order', text: `照建議叫貨（${sugN} 項）` } },
      ];
    };
    const clockSteps = (first) => {
      if (!sh.length && !att.length) return;
      if (first) {
        const a = att[0];
        add('in', '上班打卡', a ? `${OS.hm(a.in)} 已打卡${a.late > 5 ? `・遲到 ${a.late} 分` : ''}` : `班表 ${OS.hm(sh[0].s)}–${OS.hm(sh[0].e)}`, !!a, !!sh.length && t >= sh[0].s - 30, a ? null : { act: 'clockIn', text: '上班打卡' });
        return;
      }
      const last = sh[sh.length - 1];
      const out = att.length && att.every((a) => a.out != null);
      add('out', '下班打卡', out ? `${OS.hm(att[att.length - 1].out)} 下班` : last ? `${OS.hm(last.e)} 下班` : '臨時支援，做完記得打卡', !!out, !!D.myOpen && (!last || t >= last.e - 15), D.myOpen ? { act: 'clockOut', text: '下班打卡' } : null);
    };
    if (!D.mgr) {
      clockSteps(true);
      const left = D.myTasks.filter((x) => !x.done);
      add('tasks', `${L.AREA[me.area] || ''}任務`, left.length ? `完成 ${D.myTasks.length - left.length}/${D.myTasks.length}・下一項 ${OS.hm(left[0].due)} ${left[0].title}` : `${D.myTasks.length} 項都完成了`, !left.length, left.some((x) => x.due <= t + 60), left.length ? { act: 'scrollTo', id: 'tasks', text: '看任務' } : null);
      if (me.area === 'kitchen' && (sent.length || st.pos.some((p) => p.arr && p.arr.date === today))) {
        const soon = sent.slice().sort((a, b) => L.due(a, D.now) - L.due(b, D.now))[0];
        add('recv', '驗收到貨', arrived.length ? `${arrived.length} 張應該到了，點驗收入庫` : sent.length ? `${sent.length} 張在途・最早${L.dueText(soon, D.now).slice(2)}` : '今天的貨都驗收了', !sent.length, arrived.length > 0, sent.length ? { act: 'go', v: 'stock', text: '去驗收' } : null);
      }
      if (me.area === 'kitchen' && D.inv.length) add('count', '打烊盤點', countT ? `${OS.hm(countT.at)} 完成` : '打烊前盤點剩餘食材', !!countT, t >= close - 60, countT ? null : { act: 'countOpen', text: '開始盤點' });
      clockSteps(false);
      return steps;
    }
    if (me.role === 'owner') {
      const shortH = D.cov.filter((c) => c.short > 0 && c.h * 60 + 60 > t).reduce((n, c) => n + c.short, 0);
      add('fc', '今天的預估與人力', `預估 ${D.fc.n} 單・${shortH ? `還缺 ${shortH} 人時` : '人力足夠'}`, !shortH, shortH > 0, shortH ? { act: 'go', v: 'schedule', text: '看排班' } : { act: 'why', id: 'fc', v: today, text: '看預估' });
      const y = L.addDays(today, -1);
      const ys = st.sales[y];
      add('yday', '昨天的日結', ys ? `${OS.money(ys.rev)}・${ys.orders} 單・達成 ${OS.pct(ys.rev / Math.max(1, st.store.target))}` : '店長還沒登記', !!ys, !ys, ys ? { act: 'why', id: 'sale', v: y, text: '看昨天' } : { act: 'go', v: 'sales', text: '去報表' });
      const M = D.month;
      add('month', '本月進度', M.days.length ? `預估月營收 ${OS.money(M.proj)}（目標 ${OS.money(M.target)}）` : '本月還沒有日結', M.days.length > 0 && M.proj >= M.target, false, { act: 'go', v: 'sales', text: '看報表' });
      const al = D.alerts.length;
      add('alerts', '需要處理的事', al ? `${al} 項提醒，店長在處理` : '沒有提醒', !al, D.alerts.some((a) => a.lvl === 'high'), al ? { act: 'scrollTo', id: 'alerts', text: '看提醒' } : null);
    } else {
      const started = D.today.filter((x) => x.s <= t);
      add('crew', '開店出勤', D.today.length ? `在班 ${D.onDuty.length} 人${D.late.length ? `・${D.late.length} 人還沒打卡` : started.length ? '・該到的都到了' : `・第一班 ${OS.hm(D.today[0].s)}`}` : '今天還沒有排班', D.today.length > 0 && started.length > 0 && !D.late.length, D.late.length > 0 || !D.today.length, D.today.length ? { act: 'scrollTo', id: 'floor', text: '看出勤' } : { act: 'go', v: 'schedule', text: '去排班' });
      add('stock', '驗收與庫存', [arrived.length ? `${arrived.length} 張待驗收` : sent.length ? `${sent.length} 張在途` : '', lowN ? `${lowN} 項低於安全量${lowBare.length ? '' : '（已叫貨）'}` : '庫存都在安全量以上'].filter(Boolean).join('・'), !arrived.length && !lowBare.length, arrived.length > 0 || lowBare.length > 0, lowBare.length ? { act: 'orderOpen', id: lowBare.map((i) => i.id).join(','), text: '補叫低庫存' } : { act: 'go', v: 'stock', text: '看庫存' });
      const pl = D.pendingLeaves.length;
      const ps = D.pendingSwaps.length;
      add('req', '請假與換班', pl + ps ? `${[pl ? `${pl} 筆請假` : '', ps ? `${ps} 筆換班` : ''].filter(Boolean).join('、')}待核准` : '沒有待核准的申請', !(pl + ps), pl + ps > 0, pl + ps ? { act: 'go', v: 'schedule', text: '去核准' } : null);
      const nm = L.addDays(D.mon0, 7);
      const nN = st.shifts.filter((x) => x.date >= nm && x.date < L.addDays(nm, 7)).length;
      add('pub', '下週班表', st.pub[nm] ? `已發布・${nN} 個班` : nN ? `草稿 ${nN} 個班・週四前發布` : '還沒排・週四前發布', !!st.pub[nm], D.now.dow >= 3, st.pub[nm] ? null : { act: 'goWeek', w: 1, text: nN ? '檢查並發布' : 'AI 排下週' });
    }
    clockSteps(true);
    const parts = closeParts();
    const np = next(parts);
    add('close', '打烊三步', np ? `${me.role === 'owner' ? '通常由店長做・' : ''}下一步：${np.text}` : '盤點、日結、叫貨都完成了', !np, t >= close - 60, np ? np.btn : null, parts);
    clockSteps(false);
    // 店長和老闆的打卡（有排班才有）放在最前面和最後面
    const inS = steps.findIndex((s) => s.k === 'in');
    if (inS > 0) steps.unshift(steps.splice(inS, 1)[0]);
    return steps;
  };

  /* ---------- 動作：permission 是最低角色；伺服器在呼叫前也會檢查 ---------- */
  const A = {};
  const PERM = {};
  const def = (name, min, fn) => { A[name] = fn; PERM[name] = min; };
  L.PERM = PERM;

  def('clockIn', 'staff', (st, a, c) => {
    if (st.att.some((x) => x.sid === c.me && x.out == null && x.date === c.now.date)) no('你已經在上班中');
    if (st.att.filter((x) => x.sid === c.me && x.date === c.now.date).length >= 6) no('今天已經打了 6 次上班卡，再有需要請店長補登');
    const sh = st.shifts.filter((x) => x.sid === c.me && x.date === c.now.date && !x.draft && x.e > c.now.min - 30).sort((x, y) => Math.abs(x.s - c.now.min) - Math.abs(y.s - c.now.min))[0];
    st.seq.att += 1;
    const late = sh ? Math.max(0, c.now.min - sh.s) : 0;
    st.att.push({ id: `a${st.seq.att}`, sid: c.me, date: c.now.date, shift: sh ? sh.id : null, in: c.now.min, out: null, late });
    const name = c.who.name;
    const chain = [sh ? `班表 ${OS.hm(sh.s)}–${OS.hm(sh.e)}${late > 5 ? `，遲到 ${late} 分鐘` : late === 0 && sh.s > c.now.min ? `，提早 ${sh.s - c.now.min} 分鐘` : ''}` : '今天沒有排班（臨時支援）'];
    if (late > 5) notify(st, c.now, 'manager', `【出勤】${name} ${OS.hm(c.now.min)} 到班，遲到 ${late} 分鐘`);
    if (!sh) notify(st, c.now, 'manager', `【出勤】${name} 沒有排班，${OS.hm(c.now.min)} 打卡上班`);
    log(st, c.now, name, `${name} 打卡上班`, chain);
    return `${OS.hm(c.now.min)} 上班打卡完成`;
  });
  def('clockOut', 'staff', (st, a, c) => {
    const x = st.att.filter((y) => y.sid === c.me && y.out == null).sort((p, q) => (p.date + p.in).localeCompare(q.date + q.in)).pop();
    if (!x) no('你還沒打卡上班');
    if (x.date !== c.now.date) no(`${L.md(x.date)} 的上班沒有打下班卡，請店長補登`);
    x.out = c.now.min;
    const h = OS.workH({ s: x.in, e: x.out });
    log(st, c.now, c.who.name, `${c.who.name} 打卡下班`, [`${OS.hm(x.in)}–${OS.hm(x.out)}，有薪工時 ${h.toFixed(1)} 小時`]);
    return `下班打卡完成，今天 ${h.toFixed(1)} 小時`;
  });
  def('fixAtt', 'manager', (st, a, c) => {
    const x = st.att.find((y) => y.id === a.id) || no('找不到這筆打卡');
    const out = num(a.out, -1);
    if (out <= x.in) no('下班時間要晚於上班時間');
    if (out > x.in + 1440) no('下班時間最晚到隔天同一個時間');
    x.out = out;
    x.fixedBy = c.me;
    log(st, c.now, c.who.name, `${c.who.name} 補登下班：${staffOf(st, x.sid).name} ${L.md(x.date)}`, [`${OS.hm(x.in)}–${OS.hm(out)}`]);
    notify(st, c.now, x.sid, `【出勤】${L.md(x.date)} 的下班時間已由 ${c.who.name} 補登為 ${OS.hmd(out)}`);
    return '已補登';
  });

  def('task', 'staff', (st, a, c) => {
    const t = st.tasks.find((x) => x.id === a.id) || no('找不到任務');
    const day = (st.done[c.now.date] = st.done[c.now.date] || {});
    if (a.done) {
      day[t.id] = { by: c.me, at: c.now.min };
      const due = L.dayMin(t.due, c.now.cut);
      if (due < c.now.min - 10) log(st, c.now, c.who.name, `${c.who.name} 完成：${t.title}`, [`逾時 ${c.now.min - due} 分鐘`]);
    } else delete day[t.id];
    return a.done ? '已完成' : '已取消勾選';
  });

  /* 排班 */
  // 班的時間：上班在這個營業日裡（換日時間以前），下班可以過午夜，最晚到上班後 24 小時（22:00–02:00 存成 1320–1560）
  const shiftTimes = (a, c) => {
    const sv = num(a.s, -1);
    const ev = num(a.e, -1);
    if (sv < 0 || sv >= 1440 + c.now.cut) no('上班時間不對');
    if (ev <= sv) no('下班時間要晚於上班時間');
    if (ev > sv + 1440) no('一個班最長到隔天同一個時間');
    return { sv, ev };
  };
  const shiftArg = (st, a, c) => {
    const s = staffOf(st, a.sid);
    if (!s || !s.active || s.area === 'owner') no('找不到這位員工');
    if (!L.isDate(a.date)) no('日期不對');
    if (a.date < c.now.date) no('不能排過去的班');
    return { s, ...shiftTimes(a, c) };
  };
  def('addShift', 'manager', (st, a, c) => {
    const { s, sv, ev } = shiftArg(st, a, c);
    st.seq.shift += 1;
    const sh = { id: `sh${st.seq.shift}`, sid: s.id, date: a.date, s: sv, e: ev };
    const mon = L.monday(a.date);
    if (!st.pub[mon] && mon > L.monday(c.now.date)) sh.draft = true;
    st.shifts.push(sh);
    const v = L.view(st, c.now, c.me);
    const p = v.shifts.find((x) => x.id === sh.id);
    const bad = p ? Sch.law(v, p.w).issues.filter((x) => x.sid === s.id && x.lvl === 'bad' && (x.id === sh.id || x.d === p.d)) : [];
    const chain = [`${s.name} ${L.dayLabel(a.date)} ${OS.hm(sv)}–${OS.hm(ev)}`, `人力成本 +${OS.money(OS.workH(sh) * s.wage)}`];
    if (bad.length) chain.push(`勞基法提醒：${bad[0].rule}`);
    if (!sh.draft) { notify(st, c.now, s.id, `【排班】${c.who.name}幫你排了 ${L.dayLabel(a.date)} ${OS.hm(sv)}–${OS.hm(ev)}`); chain.push(`通知 ${s.name}`); }
    log(st, c.now, c.who.name, `${c.who.name} 加排班：${s.name}`, chain);
    return bad.length ? `已排，但注意：${bad[0].rule}` : `已排 ${s.name} ${OS.hm(sv)}–${OS.hm(ev)}`;
  });
  def('editShift', 'manager', (st, a, c) => {
    const sh = st.shifts.find((x) => x.id === a.id) || no('這個班已經不在了');
    const s = staffOf(st, sh.sid);
    const old = `${OS.hm(sh.s)}–${OS.hm(sh.e)}`;
    if (a.remove) {
      st.shifts = st.shifts.filter((x) => x !== sh);
      st.swaps.forEach((w) => { if (w.shift === sh.id && w.st === 'pending') w.st = 'no'; });
      if (!sh.draft) notify(st, c.now, sh.sid, `【排班】${L.dayLabel(sh.date)} ${old} 的班已取消`);
      log(st, c.now, c.who.name, `${c.who.name} 刪除班：${s.name} ${L.dayLabel(sh.date)} ${old}`, [`人力成本 -${OS.money(OS.workH(sh) * s.wage)}`]);
      return `已刪除 ${s.name} 的班`;
    }
    const { sv, ev } = shiftTimes(a, c);
    sh.s = sv; sh.e = ev;
    if (!sh.draft) notify(st, c.now, sh.sid, `【排班】${L.dayLabel(sh.date)} 的班改為 ${OS.hm(sv)}–${OS.hm(ev)}`);
    log(st, c.now, c.who.name, `${c.who.name} 調整班：${s.name} ${L.dayLabel(sh.date)}`, [`${old} → ${OS.hm(sv)}–${OS.hm(ev)}`]);
    return `已更新 ${s.name} 的班`;
  });
  const weekOf = (a) => (a.w === 0 ? 0 : 1);
  def('autoSchedule', 'manager', (st, a, c) => {
    const w = weekOf(a);
    const from = w ? 0 : c.now.dow + (c.now.min >= 9 * 60 ? 1 : 0);
    if (from > 6) no('本週已經沒有可以排的日子了，請排下週');
    if (L.crew(st).length < 2) no('先到「員工」新增至少 2 位員工');
    const v = L.view(st, c.now, c.me);
    const msg = Sch.auto(v, w, from);
    writeBack(st, v, c.now);
    return msg;
  });
  def('publish', 'manager', (st, a, c) => {
    const w = weekOf(a);
    const v = L.view(st, c.now, c.me);
    if (!Sch.shifts(v, w).length) no('這週還沒有班可以發布');
    const msg = Sch.publish(v, w);
    writeBack(st, v, c.now);
    return msg;
  });
  def('clearWeek', 'manager', (st, a, c) => {
    const w = weekOf(a);
    const v = L.view(st, c.now, c.me);
    const msg = Sch.clear(v, w, w ? 0 : c.now.dow + 1);
    writeBack(st, v, c.now);
    return msg;
  });
  def('setAvail', 'staff', (st, a, c) => {
    const sid = a.sid && rankOf(st, c.me) >= 2 ? a.sid : c.me;
    const d = num(a.d, -1);
    if (d < 0 || d > 6 || !S.availName[a.v]) no('時段不對');
    st.avail[sid] = (st.avail[sid] || ['all', 'all', 'all', 'all', 'all', 'all', 'all']).slice();
    st.avail[sid][d] = a.v;
    const clash = st.shifts.filter((x) => x.sid === sid && x.date > c.now.date && L.dowOf(x.date) === d && !OS.availOk(st.avail, sid, d, x.s, x.e));
    const name = staffOf(st, sid).name;
    if (clash.length) notify(st, c.now, 'manager', `【排班】${name} 改了週${OS.WEEK[d]}的可上班時段（${S.availName[a.v]}），和 ${clash.map((x) => L.dayLabel(x.date)).join('、')} 已排的班衝突`);
    log(st, c.now, c.who.name, `${name} 更新可上班時段`, [`週${OS.WEEK[d]}：${S.availName[a.v]}`, clash.length ? '和已排的班衝突，已通知店長' : 'AI 排班會照這個排']);
    return `週${OS.WEEK[d]}：${S.availName[a.v]}`;
  });
  def('leaveReq', 'staff', (st, a, c) => {
    if (!L.isDate(a.date) || a.date <= c.now.date) no('請選明天以後的日子');
    if (a.date > L.addDays(c.now.date, 90)) no('只能申請 90 天內的請假');
    if (st.leaves.some((l) => l.sid === c.me && l.date === a.date && l.st !== 'no')) no('這天已經申請過了');
    if (st.leaves.filter((l) => l.sid === c.me && l.st === 'pending').length >= 10) no('你已經有 10 筆請假在等核准，請先等店長處理');
    st.seq.leave += 1;
    st.leaves.push({ id: `lv${st.seq.leave}`, sid: c.me, date: a.date, why: txt(a.why, 30), st: 'pending', at: c.now.date });
    const sh = st.shifts.filter((x) => x.sid === c.me && x.date === a.date);
    notify(st, c.now, 'manager', `【請假】${c.who.name} 申請 ${L.dayLabel(a.date)} 請假${a.why ? `（${txt(a.why, 30)}）` : ''}`);
    log(st, c.now, c.who.name, `${c.who.name} 申請請假`, [`${L.dayLabel(a.date)}${sh.length ? `，原本有 ${sh.map((x) => `${OS.hm(x.s)}–${OS.hm(x.e)}`).join('、')} 的班` : '（當天沒有班）'}`, '通知店長']);
    return '已送出請假申請';
  });
  def('leaveDecide', 'manager', (st, a, c) => {
    const lv = st.leaves.find((x) => x.id === a.id) || no('找不到申請');
    if (lv.st !== 'pending') no('這筆已經處理過了');
    const s = staffOf(st, lv.sid);
    lv.st = a.ok ? 'ok' : 'no';
    lv.by = c.me;
    if (!a.ok) { notify(st, c.now, lv.sid, `【請假】${L.dayLabel(lv.date)} 的請假未核准`); log(st, c.now, c.who.name, `${c.who.name} 退回請假：${s.name}`, [L.dayLabel(lv.date)]); return '已退回'; }
    const gone = st.shifts.filter((x) => x.sid === lv.sid && x.date === lv.date);
    st.shifts = st.shifts.filter((x) => !gone.includes(x));
    const v = L.view(st, c.now, c.me);
    const p = v.leaves.find((x) => x.id === lv.id);
    const short = p ? Sch.coverage(v, p.w)[p.d].filter((x) => x.short > 0).map((x) => `${x.h}:00`) : [];
    notify(st, c.now, lv.sid, `【請假】${L.dayLabel(lv.date)} 請假已核准`);
    log(st, c.now, c.who.name, `${c.who.name} 核准請假：${s.name}`, [gone.length ? `${L.dayLabel(lv.date)} 移除 ${gone.length} 個班` : `${L.dayLabel(lv.date)} 原本就沒有排班`, short.length ? `當天缺人時段：${short.join('、')}，請到排班補人` : '當天人力仍足夠']);
    return '已核准請假';
  });
  def('swapReq', 'staff', (st, a, c) => {
    const sh = st.shifts.find((x) => x.id === a.shift) || no('找不到這個班');
    if (sh.sid !== c.me) no('只能換自己的班');
    if (sh.date < c.now.date || (sh.date === c.now.date && sh.s <= c.now.min)) no('已經開始的班不能換');
    const to = staffOf(st, a.to);
    if (!to || !to.active || to.id === c.me) no('請選代班同事');
    if (st.swaps.some((w) => w.shift === sh.id && w.st === 'pending')) no('這個班已經在申請中');
    st.seq.swap += 1;
    st.swaps.push({ id: `sw${st.seq.swap}`, shift: sh.id, from: c.me, to: to.id, why: txt(a.why, 40), st: 'pending', at: c.now.date });
    notify(st, c.now, 'manager', `【換班】${c.who.name} 申請 ${L.dayLabel(sh.date)} ${OS.hm(sh.s)}–${OS.hm(sh.e)} 由 ${to.name} 代班`);
    notify(st, c.now, to.id, `【換班】${c.who.name} 想請你代 ${L.dayLabel(sh.date)} ${OS.hm(sh.s)}–${OS.hm(sh.e)} 的班，等店長核准`);
    log(st, c.now, c.who.name, `${c.who.name} 申請換班`, [`${L.dayLabel(sh.date)} ${OS.hm(sh.s)}–${OS.hm(sh.e)} → ${to.name}`, '通知店長與代班同事']);
    return '已送出換班申請';
  });
  def('swapDecide', 'manager', (st, a, c) => {
    const sw = st.swaps.find((x) => x.id === a.id) || no('找不到申請');
    if (sw.st !== 'pending') no('這筆已經處理過了');
    const sh = st.shifts.find((x) => x.id === sw.shift);
    if (!sh) { sw.st = 'no'; no('這個班已經被刪除，申請自動取消'); }
    sw.st = a.ok ? 'ok' : 'no';
    sw.by = c.me;
    const from = staffOf(st, sw.from);
    const to = staffOf(st, sw.to);
    if (a.ok) {
      sh.sid = sw.to;
      notify(st, c.now, sw.from, `【換班】已核准：${L.dayLabel(sh.date)} ${OS.hm(sh.s)}–${OS.hm(sh.e)} 由 ${to.name} 代班`);
      notify(st, c.now, sw.to, `【換班】你接下 ${L.dayLabel(sh.date)} ${OS.hm(sh.s)}–${OS.hm(sh.e)}（代 ${from.name}）`);
      log(st, c.now, c.who.name, `${c.who.name} 核准換班`, [`${L.dayLabel(sh.date)} ${OS.hm(sh.s)}–${OS.hm(sh.e)}：${from.name} → ${to.name}`, `人力成本 ${OS.money(OS.workH(sh) * (to.wage - from.wage))}`]);
      return '已核准，班表更新';
    }
    notify(st, c.now, sw.from, '【換班】申請被退回，原班表不變');
    log(st, c.now, c.who.name, `${c.who.name} 退回換班`, [`${from.name} → ${to.name}`]);
    return '已退回';
  });

  /* 庫存 */
  const ingOf = (st, id) => st.ing.find((i) => i.id === id) || no('找不到這項食材');
  const newPO = (st, i, q, c) => {
    st.seq.po += 1;
    const po = { id: `PO-${String(st.seq.po).padStart(3, '0')}`, iid: i.id, qty: q, cost: Math.round(q * i.cost * 100) / 100, sup: i.sup, date: c.now.date, at: c.now.min, eta: c.now.min + (i.lead || 0), st: 'sent', by: c.me };
    st.pos.push(po);
    return po;
  };
  const etaText = (po, now) => (po.eta < 1440 + now.cut ? `預計 ${OS.hmd(po.eta)} 到` : '明天到'); // 換日時間以前到的都算今天
  def('order', 'manager', (st, a, c) => {
    const i = ingOf(st, a.iid);
    const q = num(a.qty);
    if (q <= 0 || q > 100000) no('數量不對');
    const po = newPO(st, i, q, c);
    notify(st, c.now, 'kitchen', `【叫貨】${po.id} ${i.name} ${OS.qty(q, i.unit)}，${i.sup}${etaText(po, c.now)}，到貨請驗收`);
    log(st, c.now, c.who.name, `${c.who.name} 叫貨：${i.name} ${OS.qty(q, i.unit)}`, [`${po.id}・${i.sup}・${OS.money(po.cost)}`, '通知廚房驗收']);
    return `已送出 ${po.id}`;
  });
  // 照建議叫貨：每項補到標準量（扣掉在途），一次送出；ids 可以只挑幾項
  def('orderAll', 'manager', (st, a, c) => {
    const pick = Array.isArray(a.ids) ? a.ids.map(String) : null;
    const list = L.derive(st, c.me, c.now.ts).inv.filter((i) => i.sug > 0 && (!pick || pick.includes(i.id)));
    if (!list.length) no('目前沒有建議叫貨的食材');
    const made = list.map((x) => ({ i: ingOf(st, x.id), po: newPO(st, ingOf(st, x.id), x.sug, c) }));
    const total = sum(made, (m) => m.po.cost);
    const sups = [...new Set(made.map((m) => m.i.sup))];
    notify(st, c.now, 'kitchen', `【叫貨】一次送出 ${made.length} 張：${made.map((m) => `${m.i.name} ${OS.qty(m.po.qty, m.i.unit)}（${etaText(m.po, c.now)}）`).join('、')}，到貨請驗收`);
    log(st, c.now, c.who.name, `${c.who.name} 照建議叫貨（${made.length} 項）`, [`${made[0].po.id}–${made[made.length - 1].po.id}・${sups.length} 家供應商・共 ${OS.money(total)}`, '每項補到標準量（已扣掉在途）', '通知廚房驗收']);
    return `已送出 ${made.length} 張叫貨單，共 ${OS.money(total)}`;
  });
  def('receive', 'staff', (st, a, c) => {
    const po = st.pos.find((p) => p.id === a.id) || no('找不到叫貨單');
    if (po.st !== 'sent') no('這張已經驗收過了');
    const i = ingOf(st, po.iid);
    const q = a.qty == null ? po.qty : num(a.qty, -1);
    if (q < 0) no('數量不對');
    po.st = 'arrived';
    po.got = q;
    po.arr = { date: c.now.date, at: c.now.min, by: c.me };
    i.stock = Math.round((i.stock + q) * 100) / 100;
    if (q !== po.qty) notify(st, c.now, 'manager', `【到貨】${po.id} ${i.name} 叫 ${OS.qty(po.qty, i.unit)}、到 ${OS.qty(q, i.unit)}，數量不符`);
    log(st, c.now, c.who.name, `${c.who.name} 驗收 ${po.id}`, [`${i.name} +${OS.qty(q, i.unit)} → 庫存 ${OS.qty(i.stock, i.unit)}`]);
    return `已入庫 ${i.name} ${OS.qty(q, i.unit)}`;
  });
  def('count', 'staff', (st, a, c) => {
    const vals = {};
    const usage = {};
    const chain = [];
    let lossCost = 0;
    Object.entries(a.vals || {}).forEach(([iid, raw]) => {
      const i = st.ing.find((x) => x.id === iid);
      const v = num(raw, -1);
      if (!i || v < 0) return;
      vals[iid] = v;
      usage[iid] = Math.round((i.stock - v) * 100) / 100;
      if (usage[iid] < 0) chain.push(`${i.name} 比帳上多 ${OS.qty(-usage[iid], i.unit)}（有到貨沒驗收？）`);
      i.stock = v;
    });
    if (!Object.keys(vals).length) no('至少填一項');
    st.seq.count += 1;
    const entry = { id: `c${st.seq.count}`, date: c.now.date, at: c.now.min, by: c.me, vals, usage };
    st.counts.push(entry);
    if (st.counts.length > 400) st.counts.splice(0, st.counts.length - 400);
    const D = L.derive(st, c.me, c.now.ts);
    D.inv.filter((i) => vals[i.id] != null && i.odd).forEach((i) => {
      const extra = i.last - i.avg;
      lossCost += extra * i.cost;
      chain.push(`${i.name} 用了 ${OS.qty(i.last, i.unit)}，比平均多 ${OS.pct(extra / i.avg)}`);
    });
    entry.lossCost = Math.round(lossCost);
    if (lossCost > 0) notify(st, c.now, 'manager', `【盤點】${chain.filter((x) => x.includes('比平均多')).join('；')}，請確認份量與報廢`);
    const low = D.inv.filter((i) => vals[i.id] != null && (i.status === 'low' || i.status === 'out'));
    if (low.length) { chain.push(`低於安全量：${low.map((i) => i.name).join('、')} → 叫貨建議已更新`); notify(st, c.now, 'manager', `【庫存】盤點後低於安全量：${low.map((i) => `${i.name} ${OS.qty(i.stock, i.unit)}`).join('、')}`); }
    const t = st.tasks.find((x) => /盤點/.test(x.title));
    if (t) { const day = (st.done[c.now.date] = st.done[c.now.date] || {}); if (!day[t.id]) day[t.id] = { by: c.me, at: c.now.min }; }
    log(st, c.now, c.who.name, `${c.who.name} 完成盤點（${Object.keys(vals).length} 項）`, chain.length ? chain.slice(0, 6) : ['用量都在平常範圍']);
    return `盤點完成：${Object.keys(vals).length} 項`;
  });
  def('ingSave', 'manager', (st, a, c) => {
    const name = txt(a.name, 16);
    if (!name) no('請填食材名稱');
    let i = a.id ? st.ing.find((x) => x.id === a.id) : null;
    if (!i) { st.seq.ing += 1; i = { id: `i${st.seq.ing}`, stock: 0 }; st.ing.push(i); }
    Object.assign(i, { name, unit: txt(a.unit, 4) || 'kg', safety: Math.max(0, num(a.safety)), par: Math.max(0, num(a.par)), cost: Math.max(0, num(a.cost)), sup: txt(a.sup, 16), lead: Math.max(0, num(a.lead, 240)), step: Math.max(0.1, num(a.step, 1)) });
    if (a.stock != null && a.stock !== '') i.stock = Math.max(0, num(a.stock));
    log(st, c.now, c.who.name, `${c.who.name} ${a.id ? '修改' : '新增'}食材：${name}`, [`安全量 ${OS.qty(i.safety, i.unit)}、標準量 ${OS.qty(i.par, i.unit)}、${OS.money(i.cost)}/${i.unit}`]);
    return `已儲存 ${name}`;
  });
  def('ingRemove', 'manager', (st, a, c) => {
    const i = ingOf(st, a.id);
    st.ing = st.ing.filter((x) => x !== i);
    log(st, c.now, c.who.name, `${c.who.name} 刪除食材：${i.name}`, []);
    return `已刪除 ${i.name}`;
  });

  /* 日結 */
  def('dayClose', 'manager', (st, a, c) => {
    const date = L.isDate(a.date) ? a.date : c.now.date;
    if (date > c.now.date || date < L.addDays(c.now.date, -31)) no('只能登記今天和過去 31 天');
    const rev = Math.round(num(a.rev, -1));
    const orders = Math.round(num(a.orders, -1));
    if (rev < 0 || orders < 0) no('營收和單數要填數字');
    const ch = [num(a.dine), num(a.take), num(a.deliv)].map((x) => Math.max(0, Math.round(x)));
    const had = !!st.sales[date];
    st.sales[date] = { rev, orders, ch, note: txt(a.note, 80), by: c.me, at: c.now.min };
    const tgt = st.store.target;
    const fc = L.dayForecast(st, date);
    notify(st, c.now, 'owner', `【日結】${L.dayLabel(date)} 營收 ${OS.money(rev)}、${orders} 單，目標達成 ${OS.pct(rev / tgt)}`);
    log(st, c.now, c.who.name, `${c.who.name} ${had ? '修改' : '完成'}日結：${L.dayLabel(date)}`, [`營收 ${OS.money(rev)}（目標 ${OS.money(tgt)}，${OS.pct(rev / tgt)}）`, `${orders} 單，客單價 ${OS.money(orders ? rev / orders : 0)}`, `下週同一天預估會參考這天的單量（目前 ${fc.n} 單）`]);
    return `已${had ? '更新' : '完成'} ${L.md(date)} 日結`;
  });

  /* 公告、知識 */
  def('note', 'manager', (st, a, c) => {
    const title = txt(a.title, 30);
    if (!title) no('請填標題');
    st.seq.note += 1;
    st.notes.unshift({ id: `n${st.seq.note}`, date: c.now.date, title, body: txt(a.body, 300), by: c.me, read: [c.me] });
    if (st.notes.length > 50) st.notes.length = 50;
    notify(st, c.now, 'all', `【公告】${title}`);
    log(st, c.now, c.who.name, `${c.who.name} 發布公告`, [title, '通知全體']);
    return '已發布公告';
  });
  def('readNote', 'staff', (st, a, c) => {
    const n = st.notes.find((x) => x.id === a.id) || no('找不到公告');
    if (!n.read.includes(c.me)) n.read.push(c.me);
    return '已讀';
  });
  /* 知識中心：查不到的問題併進同一個「補充 SOP」任務（以前一題一個任務，一直問就一直長） */
  L.ASK_MAX = 20; // 每人每小時最多問幾題
  L.SOPQ_MAX = 30; // 「補充 SOP」任務最多記幾題（最新的在前）
  // 比對用：去掉空白、標點、大小寫，「湯太鹹怎麼辦？」和「湯 太鹹 怎麼辦」算同一題
  L.qKey = (q) => String(q || '').toLowerCase().replace(/[\s　,.?!:;'"()[\]~\-，。、？！：；「」『』“”‘’（）【】～…．]+/g, '');
  // 還沒做完的「補充 SOP」任務（不管是哪天建的）
  L.sopq = (st) => st.tasks.find((t) => t.kind === 'sopq' && !taskDone(st, t.id)) || null;
  const sopqTitle = (t) => `補充 SOP：「${t.qs[0].q}」${t.qs.length > 1 ? `等 ${t.qs.length} 題` : ''}`;
  const phaseAt = (due) => (S.phases.find((p) => due >= p.s && due < p.e) || S.phases[S.phases.length - 1]).id;
  function sopqTask(st, now) {
    let t = L.sopq(st);
    const due = Math.min(now.cut + 1440 - 1, now.min + 120); // 兩小時內，不超過這個營業日
    if (!t) {
      st.seq.task += 1;
      t = { id: `t${st.seq.task}`, kind: 'sopq', date: now.date, phase: phaseAt(due), title: '', due, area: 'manager', sop: '', qs: [] };
      st.tasks.push(t);
    } else if (t.date !== now.date) Object.assign(t, { date: now.date, due, phase: phaseAt(due) });
    // 舊版一題一個、還沒做的「補充 SOP：「…」」任務：併進來
    const old = st.tasks.filter((x) => !x.kind && /^補充 SOP：「/.test(x.title) && !taskDone(st, x.id));
    old.forEach((x) => {
      const q = x.title.replace(/^補充 SOP：「/, '').replace(/」$/, '');
      const key = L.qKey(q);
      if (key && !t.qs.some((y) => y.key === key)) t.qs.push({ q, key, n: 1, who: [], date: x.date || now.date });
    });
    if (old.length) st.tasks = st.tasks.filter((x) => !old.includes(x));
    return t;
  }
  def('ask', 'staff', (st, a, c) => {
    const q = txt(a.q, 60);
    const key = L.qKey(q);
    if (!key) no('請輸入問題');
    const res = OS.answer(q, st.docs);
    const found = res.doc ? `找到 ${res.doc.id}` : '';
    const mine = st.qa.filter((x) => x.who === c.me && x.ts > c.now.ts - 3600e3);
    // 同一個人 10 分鐘內問一樣的：不再記一次
    if (mine.some((x) => x.key === key && x.ts > c.now.ts - 600e3)) return found || '這題剛剛問過了，已經轉給店長';
    if (mine.length >= L.ASK_MAX) no(`這一小時已經問了 ${L.ASK_MAX} 題，先不記錄、也不轉給店長。查不到的請直接問店長或組長，過一會兒再試。`);
    st.seq.qa += 1;
    st.qa.unshift({ id: `q${st.seq.qa}`, date: c.now.date, at: c.now.min, ts: c.now.ts, q, key, who: c.me, doc: res.doc ? res.doc.id : null });
    if (st.qa.length > 100) st.qa.length = 100;
    if (res.doc) return found;
    const t = sopqTask(st, c.now);
    const hit = t.qs.find((x) => x.key === key);
    if (hit) {
      hit.n += 1;
      if (!hit.who.includes(c.me)) hit.who.push(c.me);
    } else {
      t.qs.unshift({ q, key, n: 1, who: [c.me], date: c.now.date });
      // 通知店長：同一個任務 30 分鐘最多一則，其他的看任務裡的清單
      if (!t.noted || c.now.ts - t.noted > 30 * 60e3) {
        t.noted = c.now.ts;
        notify(st, c.now, 'manager', `【知識中心】${c.who.name} 問了「${q}」，知識庫查不到${t.qs.length > 1 ? `（目前有 ${t.qs.length} 題待補充）` : ''}，請補充 SOP`);
      }
    }
    if (t.qs.length > L.SOPQ_MAX) t.qs.length = L.SOPQ_MAX;
    t.title = sopqTitle(t);
    return '查不到，已轉給店長補充';
  });
  def('docSave', 'manager', (st, a, c) => {
    const title = txt(a.title, 30);
    const steps = String(a.steps || '').split('\n').map((x) => txt(x, 120)).filter(Boolean).slice(0, 30);
    if (!title || !steps.length) no('請填標題和至少一個步驟');
    let d = a.id ? st.docs.find((x) => x.id === a.id) : null;
    const cat = S.docCats[a.cat] ? a.cat : 'SOP';
    if (!d) { st.seq.doc += 1; d = { id: `${cat}-${String(50 + st.seq.doc)}`, cat, ver: 'v1.0', pages: 1 }; st.docs.push(d); } else d.ver = `v${(parseFloat(String(d.ver).slice(1)) + 0.1).toFixed(1)}`;
    Object.assign(d, { cat, title, steps, kw: String(a.kw || '').split(/[,，、\s]+/).map((x) => txt(x, 12)).filter(Boolean).slice(0, 20).concat([title]) });
    // 「補充 SOP」裡現在查得到答案的問題拿掉；全部都有答案了，任務就不用了
    const chain = [title, `${steps.length} 個步驟`];
    const t = L.sopq(st);
    if (t) {
      const left = (t.qs || []).filter((x) => !OS.answer(x.q, st.docs).doc);
      const solved = (t.qs || []).length - left.length;
      if (solved) chain.push(`「補充 SOP」裡 ${solved} 題現在查得到了${left.length ? `，還剩 ${left.length} 題` : '，全部補齊'}`);
      if (!left.length) st.tasks = st.tasks.filter((x) => x !== t);
      else { t.qs = left; t.title = sopqTitle(t); }
    }
    notify(st, c.now, 'all', `【SOP】${d.id}《${title}》${a.id ? `更新為 ${d.ver}` : '新增'}，請閱讀`);
    log(st, c.now, c.who.name, `${c.who.name} ${a.id ? '更新' : '新增'} ${d.id}`, chain);
    return `已儲存 ${d.id}`;
  });

  /* 員工與設定 */
  L.lowWage = (s) => !!s && s.role !== 'owner' && s.wage < L.MIN_WAGE;
  def('staffSave', 'manager', (st, a, c) => {
    const myRank = rankOf(st, c.me);
    const role = L.RANK[a.role] ? a.role : 'staff';
    if (L.RANK[role] >= myRank && myRank < 3) no('店長只能新增或修改員工；店長與老闆由老闆設定');
    const name = txt(a.name, 12);
    if (!name) no('請填姓名');
    let s = a.id ? staffOf(st, a.id) : null;
    if (s && L.RANK[s.role] >= myRank && myRank < 3) no('只有老闆能修改店長');
    if (s && s.role === 'owner' && role !== 'owner' && st.staff.filter((x) => x.role === 'owner' && x.active).length < 2) no('至少要留一位老闆');
    const isNew = !s;
    if (isNew) {
      if (!a.pinHash) no('新員工要設定 PIN');
      st.seq.u += 1;
      s = { id: `u${st.seq.u}`, tv: 1, active: true };
      st.staff.push(s);
    }
    const area = L.AREA[a.area] ? a.area : 'floor';
    Object.assign(s, { name, title: txt(a.title, 10) || L.ROLE[role], area: role === 'owner' ? 'owner' : area === 'owner' ? 'manager' : area, role, wage: Math.max(0, Math.round(num(a.wage))), ft: !!a.ft, cap: a.ft ? 0 : Math.max(0, Math.round(num(a.cap, 24))) });
    if (a.pinHash) { s.pin = a.pinHash; s.pinTemp = true; s.tv = (s.tv || 1) + 1; }
    if (isNew) notify(st, c.now, s.id, `【歡迎】${name}，用你的名字和 PIN 登入；第一次登入請改成自己的 PIN`);
    const low = L.lowWage(s) ? `注意：時薪 ${OS.money(s.wage)} 低於 2026 年基本工資 ${OS.money(L.MIN_WAGE)}` : '';
    log(st, c.now, c.who.name, `${c.who.name} ${isNew ? '新增' : '修改'}人員：${name}`, [`${L.ROLE[role]}・${L.AREA[s.area]}・${s.ft ? '全職' : `兼職每週 ≤${s.cap}h`}・時薪 ${OS.money(s.wage)}`, low, a.pinHash && !isNew ? 'PIN 已重設，舊的登入失效' : ''].filter(Boolean));
    return low ? `已儲存 ${name}（${low}）` : `已儲存 ${name}`;
  });
  def('staffRemove', 'manager', (st, a, c) => {
    const s = staffOf(st, a.id) || no('找不到這個人');
    if (s.id === c.me) no('不能停用自己');
    if (L.RANK[s.role] >= rankOf(st, c.me) && rankOf(st, c.me) < 3) no('只有老闆能停用店長');
    if (s.role === 'owner' && st.staff.filter((x) => x.role === 'owner' && x.active).length < 2) no('至少要留一位老闆');
    s.active = false;
    s.tv = (s.tv || 1) + 1;
    const gone = st.shifts.filter((x) => x.sid === s.id && x.date > c.now.date);
    st.shifts = st.shifts.filter((x) => !gone.includes(x));
    log(st, c.now, c.who.name, `${c.who.name} 停用人員：${s.name}`, [`移除之後的 ${gone.length} 個班`, '打卡與薪資紀錄保留']);
    return `已停用 ${s.name}`;
  });
  def('setPin', 'staff', (st, a, c) => {
    if (!a.pinHash) no('請輸入新 PIN');
    const s = staffOf(st, c.me);
    s.pin = a.pinHash;
    s.pinTemp = false;
    delete s.pinShort;
    s.tv = (s.tv || 1) + 1;
    log(st, c.now, s.name, `${s.name} 更改了自己的 PIN`, ['其他裝置需要重新登入']);
    return 'PIN 已更新';
  });
  // 登出所有裝置：token 版本加一，每支手機、電腦都要重新登入（伺服器的 /logout {all} 會呼叫）
  def('logoutAll', 'staff', (st, a, c) => {
    const s = staffOf(st, c.me);
    s.tv = (s.tv || 1) + 1;
    log(st, c.now, s.name, `${s.name} 登出所有裝置`, ['每台裝置都要重新登入']);
    return '所有裝置都已登出';
  });
  def('settings', 'manager', (st, a, c) => {
    const s = st.store;
    s.name = txt(a.name, 24) || s.name;
    s.target = Math.max(0, Math.round(num(a.target, s.target)));
    s.capacity = Math.min(40, Math.max(3, num(a.capacity, s.capacity)));
    s.base = Math.max(0, Math.round(num(a.base, s.base)));
    // 換日時間：0–6 點（以 30 分鐘為單位）；過了這個時間才算新的營業日
    if (a.dayStart != null && a.dayStart !== '') s.dayStart = Math.min(360, Math.max(0, Math.round(num(a.dayStart, L.cutOf(st)) / 30) * 30));
    log(st, c.now, c.who.name, `${c.who.name} 修改門市設定`, [`每日目標 ${OS.money(s.target)}、每人每小時 ${s.capacity} 單、基準 ${s.base} 單／天`, `每天 ${OS.hm(L.cutOf(st))} 換日`]);
    return '設定已儲存';
  });
  def('taskSave', 'manager', (st, a, c) => {
    const title = txt(a.title, 40);
    if (!title) no('請填任務內容');
    const raw = num(a.due, -1);
    if (raw < 0 || raw >= 1440 + c.now.cut) no('時間不對');
    const due = L.dayMin(raw, c.now.cut); // 02:00 這種換日前的時間，算這個營業日的尾巴
    let t = a.id ? st.tasks.find((x) => x.id === a.id) : null;
    if (!t) { st.seq.task += 1; t = { id: `t${st.seq.task}` }; st.tasks.push(t); }
    const ph = S.phases.find((p) => due >= p.s && due < p.e) || S.phases[S.phases.length - 1];
    Object.assign(t, { title, due, phase: ph.id, area: ['kitchen', 'floor', 'manager', 'all'].includes(a.area) ? a.area : 'all', sop: txt(a.sop, 8) });
    if (a.today) t.date = c.now.date; else delete t.date;
    notify(st, c.now, t.area === 'manager' ? 'manager' : t.area, `【任務】${title}（${OS.hmd(due)} 前${a.today ? '，只有今天' : '，每天'}）`);
    log(st, c.now, c.who.name, `${c.who.name} ${a.id ? '修改' : '新增'}任務`, [`${title}・${OS.hm(due)}・${S.areas[t.area]}${a.today ? '・只有今天' : '・每天'}`]);
    return '任務已儲存';
  });
  def('taskRemove', 'manager', (st, a, c) => {
    const t = st.tasks.find((x) => x.id === a.id) || no('找不到任務');
    st.tasks = st.tasks.filter((x) => x !== t);
    log(st, c.now, c.who.name, `${c.who.name} 刪除任務`, [t.title]);
    return '已刪除任務';
  });

  /* ---------- 執行一個動作 ---------- */
  L.can = (st, me, type) => !!PERM[type] && rankOf(st, me) >= L.RANK[PERM[type]];
  const TEMP_OK = { setPin: 1, logoutAll: 1 };
  L.act = function act(st, type, arg, me, ts) {
    if (!A[type]) no('不支援的動作');
    if (!L.can(st, me, type)) no('你的角色不能做這件事');
    // 臨時 PIN（範例員工、店長幫忙設的、還原時新出現的人）或舊的 4–5 位 PIN：先改成自己的 6–8 位 PIN 才能做別的事
    if (!TEMP_OK[type] && staffOf(st, me).pinTemp) no(staffOf(st, me).pinShort ? 'PIN 現在至少要 6 位數字，請先改一組新的 PIN' : '請先把臨時 PIN 改成你自己的 PIN');
    const now = L.at(st, ts);
    S.capacity = st.store.capacity || S.capacity;
    const msg = A[type](st, arg || {}, { me, now, who: staffOf(st, me) });
    L.prune(st, now);
    st.rev += 1;
    return msg;
  };
  L.prune = (st, now) => {
    const cut = L.addDays(now.date, -L.KEEP_DAYS);
    st.shifts = st.shifts.filter((x) => x.date >= cut);
    st.att = st.att.filter((x) => x.date >= cut);
    st.leaves = st.leaves.filter((x) => x.date >= cut);
    st.pos = st.pos.filter((x) => x.date >= cut);
    st.tasks = st.tasks.filter((t) => !t.date || t.date >= L.addDays(now.date, -7) || (t.kind === 'sopq' && !taskDone(st, t.id)));
    Object.keys(st.done).forEach((d) => { if (d < L.addDays(now.date, -31)) delete st.done[d]; });
    st.swaps = st.swaps.filter((w) => st.shifts.some((x) => x.id === w.shift) || w.st === 'pending');
  };
  // 資料快太大時（伺服器存檔前檢查）：先把比較不重要的舊紀錄砍短。打卡、班表、日結不動（薪資和預估要用）。
  // 回傳砍了什麼，給伺服器記在 log 裡
  L.compact = (st, now) => {
    const cut = (k, n) => { const before = st[k].length; if (before > n) st[k] = st[k].slice(0, n); return before - st[k].length; };
    const tail = (k, n) => { const before = st[k].length; if (before > n) st[k] = st[k].slice(-n); return before - st[k].length; };
    const old = L.addDays(now.date, -60);
    const posBefore = st.pos.length;
    st.pos = st.pos.filter((p) => p.st === 'sent' || p.date >= old);
    const out = {
      log: cut('log', 150), msgs: cut('msgs', 100), qa: cut('qa', 40), notes: cut('notes', 30), counts: tail('counts', 150), pos: posBefore - st.pos.length,
    };
    const gone = Object.entries(out).filter(([, n]) => n > 0);
    if (gone.length) { log(st, now, '', '資料快滿了，系統自動精簡舊紀錄', gone.map(([k, n]) => `${k} 少了 ${n} 筆`)); st.rev += 1; }
    return out;
  };

  // 傳給前端的資料：去掉 PIN；員工看不到薪資、營收與成本。ts：現在（算「今天誰在班」用）
  L.visible = function visible(st, me, ts) {
    const out = clone(st);
    const r = rankOf(st, me);
    delete out.epoch;
    // pinShort（PIN 還是舊的 4–5 位數）只有本人和老闆看得到，不讓別人知道誰的 PIN 比較好猜
    out.staff.forEach((s) => { s.hasPin = !!s.pin; delete s.pin; delete s.tv; if (r < 2 && s.id !== me) s.wage = 0; if (r < 3 && s.id !== me) delete s.pinShort; });
    if (r < 2) {
      // 員工看不到金額，但單數照給：大家的預估、需要人數才會一樣
      out.sales = Object.fromEntries(Object.entries(out.sales).map(([d, x]) => [d, { rev: 0, orders: x.orders, ch: [0, 0, 0], closed: true }]));
      out.pos.forEach((p) => { p.cost = 0; });
      out.ing.forEach((i) => { i.cost = 0; }); // 食材單價
      out.counts.forEach((c) => { delete c.lossCost; }); // 盤點異常用量的金額
      out.store.target = 0; // 每日營收目標
      // 打卡：只給自己的紀錄；別人只給「今天誰在班」的名字（不給幾點上班、有沒有遲到）
      const today = L.at(st, ts).date;
      out.duty = [...new Set(st.att.filter((a) => a.date === today && a.out == null && a.sid !== me).map((a) => a.sid))];
      out.att = out.att.filter((a) => a.sid === me);
      out.leaves.forEach((l) => { if (l.sid !== me) delete l.why; }); // 班表上看得到誰請假，看不到原因
      out.swaps = out.swaps.filter((w) => w.from === me || w.to === me);
      out.log = [];
      out.qa = out.qa.filter((q) => q.who === me);
      out.tasks.forEach((t) => { if (t.kind === 'sopq') { t.title = '補充 SOP'; delete t.qs; } }); // 別人問了什麼
      if (out.demo) out.demo.fill = {};
    }
    out.msgs = L.msgFor(st, me);
    return out;
  };
  // 登入名單：沒登入的人也看得到，只給點名字需要的（老闆、店長排前面，但不給角色）
  L.loginList = (st) => L.active(st).map((s, i) => ({ s, i })).sort((a, b) => (L.RANK[b.s.role] || 0) - (L.RANK[a.s.role] || 0) || a.i - b.i).map(({ s }) => ({ id: s.id, name: s.name, title: s.title }));

  /* ---------- 備份還原：嚴格檢查形狀（只接受這個系統匯出的檔案） ----------
     少了欄位的檔案以前也能還原，還原後每個動作都出錯；最小的 JSON 也會把整家店換掉。
     L.checkBackup 回傳問題（空字串＝沒問題），L.validate 回傳能不能還原。 */
  const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  const KIND = {
    s: (x) => typeof x === 'string',
    n: (x) => typeof x === 'number' && Number.isFinite(x),
    b: (x) => typeof x === 'boolean',
    d: (x) => L.isDate(x),
    o: isObj,
    a: Array.isArray,
    role: (x) => !!L.RANK[x],
    area: (x) => !!L.AREA[x],
  };
  L.SEQ = ['u', 'shift', 'swap', 'leave', 'att', 'po', 'count', 'note', 'msg', 'log', 'task', 'doc', 'ing', 'qa'];
  // 每種紀錄一定要有、而且型別要對的欄位（s 字串、n 數字、b 是非、d 日期、o 物件、a 陣列）
  const NEED = {
    staff: { id: 's', name: 's', title: 's', role: 'role', area: 'area', wage: 'n', active: 'b' },
    shifts: { id: 's', sid: 's', date: 'd', s: 'n', e: 'n' },
    leaves: { id: 's', sid: 's', date: 'd', st: 's' },
    swaps: { id: 's', shift: 's', from: 's', to: 's', st: 's' },
    att: { id: 's', sid: 's', date: 'd', in: 'n' },
    tasks: { id: 's', title: 's', due: 'n', area: 's' },
    ing: { id: 's', name: 's', unit: 's', stock: 'n', safety: 'n', par: 'n' },
    pos: { id: 's', iid: 's', date: 'd', st: 's', qty: 'n', eta: 'n' },
    counts: { date: 'd', vals: 'o', usage: 'o' },
    notes: { id: 's', title: 's', read: 'a' },
    docs: { id: 's', title: 's' },
    qa: { id: 's', q: 's' },
    msgs: { id: 'n', date: 'd', to: 's', text: 's' },
    log: { id: 'n', date: 'd', text: 's', chain: 'a' },
  };
  L.checkBackup = function checkBackup(x) {
    if (!isObj(x) || x.v !== 1) return '不是這個系統匯出的檔案';
    if (!isObj(x.store) || !KIND.s(x.store.name) || !['target', 'capacity', 'base'].every((k) => KIND.n(x.store[k]))) return '門市設定不完整';
    // 換日時間：舊備份沒有這欄（＝預設 4:00）；有的話要是 0–360 分鐘
    if (x.store.dayStart != null && !(KIND.n(x.store.dayStart) && x.store.dayStart >= 0 && x.store.dayStart <= 360)) return '換日時間（store.dayStart）不對';
    if (!isObj(x.seq)) return '少了編號（seq）';
    const badSeq = L.SEQ.find((k) => !KIND.n(x.seq[k]) || x.seq[k] < 0);
    if (badSeq) return `編號 seq.${badSeq} 不對`;
    const list = Object.keys(NEED).find((k) => !Array.isArray(x[k]));
    if (list) return `少了 ${list}`;
    const map = ['avail', 'pub', 'done', 'sales'].find((k) => !isObj(x[k]));
    if (map) return `少了 ${map}`;
    let bad = '';
    Object.keys(NEED).some((k) => x[k].some((r, i) => {
      const f = isObj(r) ? Object.keys(NEED[k]).find((key) => !KIND[NEED[k][key]](r[key])) : '（整筆）';
      if (f) bad = `${k} 第 ${i + 1} 筆的 ${f} 不對`;
      return !!f;
    }));
    if (bad) return bad;
    const ids = x.staff.map((s) => s.id);
    if (new Set(ids).size !== ids.length) return '人員有重複的 id';
    if (!x.staff.some((s) => s.role === 'owner' && s.active)) return '沒有老闆帳號';
    const maxU = Math.max(0, ...ids.map((id) => (/^u\d+$/.test(id) ? Number(id.slice(1)) : 0)));
    if (x.seq.u < maxU) return '人員編號 seq.u 比現有的人小';
    const sale = Object.keys(x.sales).find((d) => !L.isDate(d) || !isObj(x.sales[d]) || !KIND.n(x.sales[d].rev) || !KIND.n(x.sales[d].orders));
    if (sale) return `日結 ${sale} 不對`;
    if (Object.keys(x.done).some((d) => !isObj(x.done[d]))) return '任務完成紀錄不對';
    if (Object.keys(x.avail).some((id) => !Array.isArray(x.avail[id]))) return '可上班時段不對';
    return '';
  };
  L.validate = (x) => !L.checkBackup(x);
})(typeof window !== 'undefined' ? window : globalThis);
