/* 餐廳營運中樞：聯動引擎。
   所有模組共用同一份 state；畫面上看到的數字都由 derive() 從 state 算出來，
   所以叫貨、排班、打卡、回覆評論、模擬營業，任何一個動作都會同時改到其他模組。 */
(function (root) {
  const OS = root.OS;
  const S = OS.SEED;
  const KEY = 'restaurant-os-demo-v3';
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const sum = (a, f) => a.reduce((n, x) => n + (f ? f(x) : x), 0);
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const pad = (n) => String(n).padStart(2, '0');

  OS.hm = (m) => { const v = Math.floor(m); return `${pad(Math.floor(v / 60) % 24)}:${pad(v % 60)}`; };
  OS.money = (n) => `NT$${Math.round(n).toLocaleString('en-US')}`;
  OS.pct = (x, d) => `${(x * 100).toFixed(d || 0)}%`;
  OS.qty = (x, unit) => `${Number(x.toFixed(x >= 100 || Number.isInteger(x) ? 0 : 1))} ${unit}`;
  OS.need = (f) => Math.max(2, Math.ceil(f / S.capacity) + 1);
  // 有薪工時＝班表時間扣掉休息（連續工作 4 小時要休 30 分鐘）
  OS.workH = (sh) => { const span = (sh.e - sh.s) / 60; return span - (span > 8.5 ? 1 : span > 4 ? 0.5 : 0); };
  // 今日預估單量：歷史同時段 × 天氣 × 活動
  OS.fc = (st, h) => {
    const W = S.weather[st.factors.weather];
    const P = S.promo[st.factors.promo];
    return Math.round((S.forecast[h] || 0) * W.mult * P.mult * (P.late && h >= 19 ? P.late : 1));
  };
  OS.mix = (st) => {
    const m = S.weather[st.factors.weather].mix.slice();
    const P = S.promo[st.factors.promo];
    if (P.deliv) { m[0] -= P.deliv; m[2] += P.deliv; }
    return m;
  };
  OS.availOk = (av, sid, d, s, e) => {
    const a = ((av || {})[sid] || [])[d] || 'all';
    return a === 'all' || (a === 'am' && e <= 15 * 60) || (a === 'pm' && s >= 14 * 60);
  };
  OS.estWait = (need, on) => 10 * Math.max(1, need / Math.max(1, on)) ** 2;
  OS.sum = sum;
  OS.clamp = clamp;

  OS.dayInfo = () => {
    const d = new Date();
    const date = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    return { date, dow: (date.getDay() + 6) % 7, key: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` };
  };
  OS.dateLabel = (date) => `${date.getMonth() + 1}/${date.getDate()}（${OS.WEEK[(date.getDay() + 6) % 7]}）`;

  function rng(st) { st.seed = (st.seed * 16807) % 2147483647; return (st.seed - 1) / 2147483646; }
  const ingOf = (st, id) => st.ing.find((i) => i.id === id);
  const staffOf = (st, id) => st.staff.find((s) => s.id === id);
  const todayShifts = (st) => st.shifts.filter((sh) => !sh.w && sh.d === st.dow);
  OS.staffOf = staffOf;
  OS.todayShifts = todayShifts;
  OS.actor = (st) => st.actorName || ({ staff: staffOf(st, st.me).name, manager: '陳店長', owner: '老闆' }[st.role]);
  OS.dayName = (sh) => `${sh.w ? '下週' : '週'}${OS.WEEK[sh.d]}`;

  function log(st, kind, text, chain) {
    st.log.unshift({ id: ++st.seq.log, t: Math.floor(st.clock), kind, text, chain: chain || [] });
    if (st.log.length > 120) st.log.length = 120;
  }
  OS.log = log;
  // LINE 推播預覽：to 可以是 manager、owner、all、kitchen、floor 或員工 id
  function notify(st, to, text) {
    st.seq.msg = (st.seq.msg || 0) + 1;
    st.msgs.unshift({ id: st.seq.msg, t: Math.floor(st.clock), to, text });
    if (st.msgs.length > 80) st.msgs.length = 80;
  }
  OS.notify = notify;
  OS.msgFor = (st, role, sid) => st.msgs.filter((m) => (role === 'staff'
    ? m.to === 'all' || m.to === sid || m.to === staffOf(st, sid).area
    : role === 'manager' ? m.to !== 'owner' : true));

  function buildShifts(todayDow) {
    const out = [];
    let n = 0;
    for (let d = 0; d < 7; d += 1) {
      const rel = (d - todayDow + 7) % 7;
      const list = d === todayDow ? S.todayShifts : (d >= 5 ? S.weekendShifts : S.weekdayShifts)
        .filter((r) => !(S.daysOff[r[0]] || []).includes(rel) && OS.availOk(S.avail, r[0], d, r[1], r[2]));
      list.forEach((r) => { n += 1; out.push({ id: `sh${n}`, sid: r[0], w: 0, d, s: r[1], e: r[2], late: r[3] || 0 }); });
    }
    return out;
  }

  // 每一張單平均會用掉多少食材（依點單熱度、天氣、通路）
  const weight = (st, m) => m.w * (S.soups.includes(m.id) ? S.weather[st.factors.weather].soup : 1);
  function perOrderUse(st) {
    const mx = OS.mix(st);
    const perOrder = mx[0] * 2 + mx[1] * 1.5 + mx[2] * 2.5;
    const W = sum(st.menu, (m) => weight(st, m));
    const use = {};
    st.menu.forEach((m) => Object.entries(m.bom).forEach(([k, v]) => { use[k] = (use[k] || 0) + (weight(st, m) / W) * v * perOrder; }));
    return use;
  }
  const bomCost = (st, m) => sum(Object.entries(m.bom), ([k, v]) => v * ingOf(st, k).cost);
  OS.bomCost = bomCost;

  /* ---------- 模擬營業 ---------- */
  function onDutyAt(st, t) { return todayShifts(st).filter((sh) => sh.s <= t && sh.e > t && st.att[sh.id] != null && st.att[sh.id] <= t).length; }

  function pickItem(st) {
    const tot = sum(st.menu, (m) => weight(st, m));
    let r = rng(st) * tot;
    for (const m of st.menu) { r -= weight(st, m); if (r <= 0) return m; }
    return st.menu[0];
  }
  const canMake = (st, m) => Object.entries(m.bom).every(([k, v]) => ingOf(st, k).stock >= v - 1e-9);

  function makeOrder(st, t, quiet) {
    const r = rng(st);
    const mx = OS.mix(st);
    const ch = r < mx[0] ? 'dine' : r < mx[0] + mx[1] ? 'take' : 'deliv';
    const n = ch === 'dine' ? 1 + Math.floor(rng(st) * 3) : ch === 'take' ? 1 + Math.floor(rng(st) * 2) : 2 + Math.floor(rng(st) * 2);
    const items = {};
    let amt = 0;
    for (let i = 0; i < n; i += 1) {
      const m = pickItem(st);
      if (!canMake(st, m)) {
        st.lost += m.price;
        st.lostQty[m.id] = (st.lostQty[m.id] || 0) + 1;
        if (st.out[m.id] == null) {
          st.out[m.id] = Math.floor(t);
          const miss = Object.entries(m.bom).filter(([k, v]) => ingOf(st, k).stock < v).map(([k]) => ingOf(st, k).name);
          if (!quiet) log(st, 'stock', `${m.name} 停售`, [`${miss.join('、')} 用完`, `POS 自動標示「${m.name}」售完`, '之後點這道菜的客人算進「錯失營收」', 'LINE 通知店長與廚房']);
          notify(st, 'manager', `【停售】${m.name} 因${miss.join('、')}用完已停售（${OS.hm(t)}）`);
          notify(st, 'kitchen', `【停售】${m.name} 已停售，POS 已標示售完`);
          notify(st, 'floor', `【停售】${m.name} 今天售完了，點餐時請先告知客人、改推其他湯麵`);
        }
        continue;
      }
      Object.entries(m.bom).forEach(([k, v]) => {
        const ing = ingOf(st, k);
        ing.stock = Math.max(0, ing.stock - v);
        st.actual[k] = Math.max(0, st.actual[k] - v * (1 + (S.drift[k] || 0.01) * (0.5 + rng(st))));
        st.used[k] = (st.used[k] || 0) + v;
        if (ing.stock < ing.safety && !st.lowLogged[k]) {
          st.lowLogged[k] = Math.floor(t);
          notify(st, 'manager', `【庫存】${ing.name} 剩 ${OS.qty(ing.stock, ing.unit)}，低於安全量，請確認叫貨`);
          if (!quiet) log(st, 'stock', `${ing.name} 低於安全庫存`, [`剩 ${OS.qty(ing.stock, ing.unit)}（安全量 ${OS.qty(ing.safety, ing.unit)}）`, '門市營運：叫貨建議已更新', '工作台：異常提醒 +1']);
        }
      });
      items[m.id] = (items[m.id] || 0) + 1;
      amt += m.price;
    }
    if (!amt) return;
    const h = Math.floor(t / 60);
    const need = OS.need(OS.fc(st, h));
    const base = { dine: 10, take: 8, deliv: 13 }[ch];
    const wait = Math.round(base * Math.max(1, need / Math.max(1, onDutyAt(st, t))) ** 2 * (0.85 + rng(st) * 0.3));
    st.seq.order += 1;
    st.orders.push({ id: st.seq.order, t: Math.floor(t), ch, items, amt, wait });
  }

  function hourEnd(st, h, quiet) {
    const os = st.orders.filter((o) => Math.floor(o.t / 60) === h);
    if (!os.length) return;
    const w = Math.round(sum(os, (o) => o.wait) / os.length);
    const x = { f: OS.fc(st, h), need: OS.need(OS.fc(st, h)) };
    const outNow = st.menu.filter((m) => st.out[m.id] != null && st.out[m.id] < (h + 1) * 60);
    const r = rng(st);
    let rv = null;
    if (w >= 14 && r < (w >= 17 ? 0.9 : 0.6)) {
      rv = { star: w >= 18 ? 1 : 2, cat: '出餐速度', text: rng(st) < 0.5 ? `${h} 點多來吃，等了 ${w} 分鐘才上餐，店員很忙，人明顯不夠。` : `外帶說 10 分鐘好，結果等了 ${w} 分鐘。` };
    } else if (outNow.length && r < 0.5) {
      rv = { star: 3, cat: '餐點', text: `${h} 點來，${outNow[0].name}竟然賣完了，有點失望。` };
    } else if (w <= 10 && x.f >= 24 && r < 0.2) {
      rv = { star: 5, cat: '出餐速度', text: `${h} 點尖峰來，出餐還是很快，牛肉麵一樣好吃。` };
    }
    if (!rv) return;
    st.seq.review += 1;
    const review = { id: `r${st.seq.review}`, ago: 0, t: (h + 1) * 60, slot: h, replied: false, reply: '', fresh: true, ...rv };
    st.reviews.unshift(review);
    if (rv.star <= 2) notify(st, 'manager', `【負評】Google ${rv.star}★：「${rv.text.slice(0, 24)}…」請 24 小時內回覆`);
    if (!quiet) {
      const chain = rv.star <= 2
        ? [`${h}:00 平均出餐 ${w} 分鐘`, `需要 ${x.need} 人、實際在班 ${onDutyAt(st, h * 60 + 30)} 人`, `新增 ${rv.star}★ 評論`, '客服與輿情：未回覆負評 +1']
        : rv.star === 3 ? [`${outNow[0].name} 停售中`, '新增 3★ 評論', '客服與輿情：餐點類評論 +1'] : [`${h}:00 平均出餐 ${w} 分鐘`, '新增 5★ 評論'];
      log(st, 'review', `Google 新評論 ${rv.star}★`, chain);
    }
  }

  OS.advance = function advance(st, mins, quiet) {
    const t0 = st.clock;
    const t1 = Math.min(OS.END, t0 + mins);
    if (t1 <= t0) return 0;
    const before = { n: st.orders.length, rev: sum(st.orders, (o) => o.amt) };
    const evs = [];
    OS.HOURS.forEach((h) => {
      const a = Math.max(t0, h * 60);
      const b = Math.min(t1, h * 60 + 60);
      if (b <= a) return;
      const exp = OS.fc(st, h) * ((b - a) / 60) * (0.9 + rng(st) * 0.2);
      let n = Math.floor(exp);
      if (rng(st) < exp - n) n += 1;
      for (let i = 0; i < n; i += 1) evs.push({ t: a + rng(st) * (b - a), k: 'order' });
      const he = h * 60 + 60;
      if (he > t0 && he <= t1) evs.push({ t: he - 0.01, k: 'hour', h });
    });
    todayShifts(st).forEach((sh) => {
      if (st.att[sh.id] != null) return;
      const at = sh.late ? sh.s + sh.late : sh.s - 3;
      if (at < t1 && sh.e > t0) evs.push({ t: Math.max(at, t0), k: 'in', sh });
      if (sh.late && sh.s + 5 >= t0 && sh.s + 5 < t1) evs.push({ t: sh.s + 5, k: 'late', sh });
    });
    st.pos.forEach((po) => { if (po.st === 'sent' && po.eta >= t0 && po.eta < t1) evs.push({ t: po.eta, k: 'po', po }); });
    // 員工照表操課：到期的廚房／外場任務大多會被完成，少數漏掉的會變成逾時
    st.tasks.forEach((tk) => { if (!tk.done && !tk.hold && tk.area !== 'manager' && tk.due >= t0 && tk.due < t1) evs.push({ t: tk.due - 1, k: 'task', tk }); });
    evs.sort((x, y) => x.t - y.t);
    evs.forEach((ev) => {
      st.clock = ev.t;
      if (ev.k === 'order') makeOrder(st, ev.t, quiet);
      else if (ev.k === 'hour') hourEnd(st, ev.h, quiet);
      else if (ev.k === 'late') {
        if (st.att[ev.sh.id] == null) notify(st, 'manager', `【出勤】${staffOf(st, ev.sh.sid).name} ${OS.hm(ev.sh.s)} 的班還沒打卡`);
      } else if (ev.k === 'task') {
        if (rng(st) < 0.88) {
          const who = todayShifts(st).find((sh) => sh.s <= ev.t && sh.e > ev.t && st.att[sh.id] != null && staffOf(st, sh.sid).area === ev.tk.area);
          ev.tk.done = true;
          ev.tk.doneBy = who ? staffOf(st, who.sid).name : '值班同仁';
          ev.tk.doneAt = Math.floor(ev.t - rng(st) * 12);
        } else ev.tk.hold = true;
      }
      else if (ev.k === 'in') {
        st.att[ev.sh.id] = Math.floor(ev.t);
        if (!quiet && ev.sh.late) log(st, 'att', `${staffOf(st, ev.sh.sid).name} ${OS.hm(ev.t)} 打卡`, [`遲到 ${ev.sh.late} 分鐘`, `在班人數 ${onDutyAt(st, ev.t)} 人`, '出餐時間開始回穩']);
      } else if (ev.k === 'po') {
        const ing = ingOf(st, ev.po.iid);
        ing.stock += ev.po.qty;
        st.actual[ing.id] += ev.po.qty;
        ev.po.st = 'arrived';
        notify(st, 'kitchen', `【到貨】${ev.po.id} ${ing.name} ${OS.qty(ev.po.qty, ing.unit)} 已到，請驗收入庫（OPS-01）`);
        if (ing.stock >= ing.safety) delete st.lowLogged[ing.id];
        Object.keys(st.out).forEach((mid) => { const m = st.menu.find((x) => x.id === mid); if (canMake(st, m)) delete st.out[mid]; });
        if (!quiet) log(st, 'po', `${ev.po.id} 到貨：${ing.name} ${OS.qty(ev.po.qty, ing.unit)}`, [`庫存 ${OS.qty(ing.stock - ev.po.qty, ing.unit)} → ${OS.qty(ing.stock, ing.unit)}`, '停售品項自動恢復販售', '廚房任務：驗收入庫（OPS-01）']);
      }
    });
    st.clock = t1;
    if (!quiet) {
      const n = st.orders.length - before.n;
      const rev = sum(st.orders, (o) => o.amt) - before.rev;
      log(st, 'sim', `模擬營業 ${OS.hm(t0)} → ${OS.hm(t1)}`, [`新增 ${n} 單、營收 +${OS.money(rev)}`, '庫存依菜單用量自動扣減', '營收、毛利、健康度同步更新']);
    }
    return t1 - t0;
  };

  /* ---------- 建立／讀取 ---------- */
  OS.create = function create(role) {
    const day = OS.dayInfo();
    const st = {
      v: 3, seed: 20261204, dateKey: day.key, dow: day.dow, clock: OS.OPEN, role: role || 'manager', me: 's3',
      factors: { weather: 'sun', promo: 'none' }, avail: clone(S.avail), leaves: [], counts: [], msgs: [], pub: false,
      menu: clone(S.menu), ing: clone(S.ing), staff: clone(S.staff), shifts: buildShifts(day.dow), att: {},
      orders: [], pos: [], used: {}, out: {}, lost: 0, lostQty: {}, lowLogged: {},
      reviews: S.reviews.map((r, i) => ({ id: `r${i + 1}`, replied: false, reply: '', t: 0, ...r })),
      tasks: clone(S.tasks).map((t) => ({ ...t, src: 'routine', doneBy: t.done ? '早班' : null })),
      swaps: [], events: clone(S.events), notes: S.notes.map((n) => ({ ...n, read: [] })), qa: [], asked: 0, priceLog: [],
      seq: { order: 1000, log: 0, po: 0, task: 100, shift: 900, swap: 0, review: 100, msg: 0, leave: 0 },
      log: [],
    };
    st.actual = {};
    st.ing.forEach((i) => { st.actual[i.id] = i.stock; });
    todayShifts(st).forEach((sh) => { if (sh.s < OS.OPEN) st.att[sh.id] = sh.s - 3; });
    notify(st, 'all', `【朝會】今天預估 ${sum(OS.HOURS, (h) => OS.fc(st, h))} 單，主推番茄牛肉麵；12:00、18:00 尖峰請準時到班，等候超過 15 分鐘主動告知客人（SOP-02）`);
    OS.advance(st, 90, true);
    log(st, 'sim', '載入示範情境：午間尖峰 12:30', [`11:00 開門到現在 ${st.orders.length} 單`, '吳俊傑 12:00 的班還沒打卡', '牛腱用得比平常快']);
    return st;
  };

  OS.load = function load() {
    try {
      const raw = root.localStorage && root.localStorage.getItem(KEY);
      if (raw) {
        const st = JSON.parse(raw);
        if (st.v === 3 && st.dateKey === OS.dayInfo().key) return st;
      }
    } catch (e) { /* 沒有 localStorage 也能跑 */ }
    return OS.create();
  };
  OS.save = function save(st) { try { root.localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* ignore */ } };

  /* ---------- 歷史資料（示範用，依日期固定產生） ---------- */
  const WF = [0.86, 0.84, 0.9, 0.95, 1.05, 1.3, 1.2];
  function seeded(n) { let s = n % 2147483647; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }
  OS.history = function history(st, days) {
    const out = [];
    const today = OS.dayInfo().date;
    for (let i = days; i >= 1; i -= 1) {
      const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
      const r = seeded(date.getFullYear() * 400 + date.getMonth() * 32 + date.getDate());
      const dow = (date.getDay() + 6) % 7;
      const rev = Math.round(48000 * WF[dow] * (0.92 + r() * 0.16));
      const labor = sum(st.shifts.filter((sh) => !sh.w && sh.d === dow), (sh) => OS.workH(sh) * staffOf(st, sh.sid).wage);
      out.push({ date, dow, rev, orders: Math.round(rev / 206), food: rev * (0.335 + r() * 0.02), labor, deliv: rev * (0.14 + r() * 0.03) });
    }
    return out;
  };
  const SEASON = [1.12, 1.05, 0.93, 0.95, 0.97, 0.94, 0.98, 1.0, 0.95, 1.0, 1.02, 1.1];

  /* ---------- derive：所有畫面的數字都從這裡來 ---------- */
  OS.derive = function derive(st) {
    const D = { st };
    const now = st.clock;
    D.now = now;
    D.day = OS.dayInfo();
    D.phase = S.phases.find((p) => now >= p.s && now < p.e) || S.phases[S.phases.length - 1];
    D.closed = now >= OS.CLOSE;
    D.ended = now >= OS.END;
    const today = todayShifts(st);
    D.today = today;

    D.hours = OS.HOURS.map((h) => {
      const f = OS.fc(st, h);
      const need = OS.need(f);
      const mid = h * 60 + 30;
      const sched = today.filter((sh) => sh.s <= mid && sh.e > mid).length;
      const os = st.orders.filter((o) => Math.floor(o.t / 60) === h);
      const past = (h + 1) * 60 <= now;
      const cur = !past && h * 60 <= now;
      return { h, f, need, sched, short: Math.max(0, need - sched), extra: Math.max(0, sched - need), orders: os.length, rev: sum(os, (o) => o.amt), wait: os.length ? sum(os, (o) => o.wait) / os.length : 0, past, cur };
    });

    const O = st.orders;
    D.orders = O.length;
    D.revenue = sum(O, (o) => o.amt);
    D.avgTicket = D.orders ? D.revenue / D.orders : 0;
    D.target = S.store.target;
    D.ach = D.revenue / D.target;
    const fTot = sum(D.hours, (x) => x.f);
    const fDone = sum(D.hours, (x) => x.f * clamp((now - x.h * 60) / 60, 0, 1));
    D.paceShare = fDone / fTot;
    D.expectedNow = D.target * D.paceShare;
    D.pace = D.expectedNow ? D.revenue / D.expectedNow : 1;
    D.remainOrders = fTot - fDone;
    D.projRevenue = D.revenue + (D.remainOrders * (D.avgTicket || 205)) * (1 - (st.out.m1 != null ? 0.2 : 0));
    D.avgWait = O.length ? sum(O, (o) => o.wait) / O.length : 0;
    const recent = O.filter((o) => o.t > now - 60);
    D.recentWait = recent.length ? sum(recent, (o) => o.wait) / recent.length : 0;
    D.lost = st.lost;

    D.ch = [['dine', '內用'], ['take', '外帶'], ['deliv', '外送']].map(([k, name]) => {
      const os = O.filter((o) => o.ch === k);
      return { k, name, n: os.length, rev: sum(os, (o) => o.amt) };
    });
    D.items = st.menu.map((m) => {
      const q = sum(O, (o) => o.items[m.id] || 0);
      const c = bomCost(st, m);
      return { id: m.id, name: m.name, price: m.price, cat: m.cat, q, rev: q * m.price, out: st.out[m.id] != null, outAt: st.out[m.id], lostQty: st.lostQty[m.id] || 0, cost: c, fc: c / m.price };
    }).sort((a, b) => b.rev - a.rev);

    // 人力
    D.onDuty = today.filter((sh) => sh.s <= now && sh.e > now && st.att[sh.id] != null);
    D.schedNow = today.filter((sh) => sh.s <= now && sh.e > now);
    D.late = D.schedNow.filter((sh) => st.att[sh.id] == null);
    D.hourNow = clamp(Math.floor(now / 60), 11, 20);
    D.needNow = D.closed ? 2 : OS.need(OS.fc(st, D.hourNow));
    D.gaps = D.hours.filter((x) => !x.past && x.short > 0);
    const wage = (sid) => staffOf(st, sid).wage;
    const w0 = st.shifts.filter((sh) => !sh.w);
    D.laborToday = sum(today, (sh) => OS.workH(sh) * wage(sh.sid));
    D.laborSoFar = sum(today, (sh) => (st.att[sh.id] == null ? 0 : Math.min(OS.workH(sh), Math.max(0, Math.min(now, sh.e) - st.att[sh.id]) / 60)) * wage(sh.sid));
    D.laborWeek = sum(w0, (sh) => OS.workH(sh) * wage(sh.sid));
    D.weekHours = {};
    st.staff.forEach((s) => { D.weekHours[s.id] = sum(w0.filter((x) => x.sid === s.id), OS.workH); });
    D.todayHours = {};
    st.staff.forEach((s) => { D.todayHours[s.id] = sum(today.filter((x) => x.sid === s.id), OS.workH); });

    // 庫存：依剩下時段的預估單量，算出今天還要用多少、什麼時候會用完
    const use = perOrderUse(st);
    D.inv = st.ing.map((i) => {
      const inbound = st.pos.filter((p) => p.iid === i.id && p.st === 'sent');
      let stock = i.stock;
      let need = 0;
      let runout = null;
      D.hours.forEach((x) => {
        const a = Math.max(now, x.h * 60);
        const b = x.h * 60 + 60;
        if (b <= a) return;
        inbound.forEach((p) => { if (p.eta < b && p.eta >= now && !p.counted) { stock += p.qty; p.counted = true; } });
        const n = x.f * ((b - a) / 60) * (use[i.id] || 0);
        need += n;
        if (runout == null && stock - n < 0) runout = a + (n ? (stock / n) * (b - a) : 0);
        stock -= n;
      });
      inbound.forEach((p) => { delete p.counted; });
      const inQty = sum(inbound.filter((p) => p.eta < OS.END), (p) => p.qty);
      const nextDay = i.lead >= 1440;
      let sug = nextDay ? i.par - Math.max(0, i.stock + inQty - need) : need + i.safety - i.stock - inQty;
      sug = sug > 0.01 ? Math.ceil(sug / i.step) * i.step : 0;
      let status = 'ok';
      if (i.stock <= 0.001) status = 'out';
      else if (i.stock < i.safety) status = 'low';
      else if (runout != null && runout < OS.CLOSE) status = 'risk';
      const end = i.stock + inQty - need;
      if (status === 'ok' && end < i.safety && !nextDay) status = 'watch';
      return { ...i, used: st.used[i.id] || 0, inbound, inQty, need, runout: runout != null && runout < OS.CLOSE ? runout : null, end, sug, nextDay, status, arriveAt: now + i.lead };
    });
    D.foodToday = sum(D.inv, (i) => i.used * i.cost);
    D.foodPct = D.revenue ? D.foodToday / D.revenue : 0;
    D.laborPct = D.revenue ? D.laborSoFar / D.revenue : 0;

    // 本月
    const date = D.day.date;
    const dom = date.getDate();
    const dim = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
    const hist = OS.history(st, 40);
    D.hist = hist;
    const mtd = hist.filter((x) => x.date.getMonth() === date.getMonth());
    const fee = S.store.platformFee;
    const elapsed = dom - 1 + D.paceShare;
    const M = { days: dom, dim };
    M.revenue = sum(mtd, (x) => x.rev) + D.revenue;
    M.food = sum(mtd, (x) => x.food) + D.foodToday;
    M.labor = sum(mtd, (x) => x.labor) + D.laborSoFar;
    M.rent = (S.store.rent * elapsed) / dim;
    M.util = (S.store.utilities * elapsed) / dim;
    M.platform = sum(mtd, (x) => x.deliv) * fee + D.ch[2].rev * fee;
    M.other = M.revenue * 0.05;
    M.gross = M.revenue - M.food;
    M.net = M.revenue - M.food - M.labor - M.rent - M.util - M.platform - M.other;
    M.target = S.store.target * dim * 0.98;
    M.proj = elapsed > 0 ? (M.revenue / elapsed) * dim : 0;
    M.costs = [['食材', M.food], ['人力', M.labor], ['租金', M.rent], ['水電瓦斯', M.util], ['外送平台抽成', M.platform], ['其他', M.other]].map(([name, v]) => ({ name, v, p: M.revenue ? v / M.revenue : 0 }));
    D.month = M;
    D.months = [];
    for (let k = 11; k >= 0; k -= 1) {
      const md = new Date(date.getFullYear(), date.getMonth() - k, 1);
      if (k === 0) {
        D.months.push({ label: `${md.getMonth() + 1}月`, rev: M.proj, gross: M.proj * (M.gross / Math.max(1, M.revenue)), net: M.proj * (M.net / Math.max(1, M.revenue)), est: true });
      } else {
        const r = seeded(md.getFullYear() * 13 + md.getMonth())();
        const rev = 1380000 * SEASON[md.getMonth()] * (0.95 + r * 0.1) * (1 + (11 - k) * 0.006);
        D.months.push({ label: `${md.getMonth() + 1}月`, rev, gross: rev * (0.655 - r * 0.012), net: rev * (0.15 + r * 0.03) });
      }
    }
    D.week = hist.slice(-6).map((x) => ({ label: `${x.date.getMonth() + 1}/${x.date.getDate()}`, dow: x.dow, rev: x.rev })).concat([{ label: '今天', dow: D.day.dow, rev: D.revenue, today: true }]);

    // 評論
    const rv = st.reviews;
    const R = { list: rv, n: rv.length, avg: sum(rv, (r) => r.star) / rv.length, dist: [5, 4, 3, 2, 1].map((s) => ({ s, n: rv.filter((r) => r.star === s).length })) };
    R.cats = S.reviewCats.map((c) => { const l = rv.filter((r) => r.cat === c); return { c, n: l.length, avg: l.length ? sum(l, (r) => r.star) / l.length : 0, neg: l.filter((r) => r.star <= 2).length }; });
    R.neg = rv.filter((r) => r.star <= 2);
    R.unreplied = rv.filter((r) => !r.replied && r.star <= 3);
    R.waitRv = rv.filter((r) => r.cat === '出餐速度' && r.star <= 3);
    R.slots = {};
    R.waitRv.forEach((r) => { R.slots[r.slot] = (R.slots[r.slot] || 0) + 1; });
    R.sent = { pos: rv.filter((r) => r.star >= 4).length, mid: rv.filter((r) => r.star === 3).length, neg: R.neg.length };
    D.rv = R;

    // 任務
    const myArea = staffOf(st, st.me).area;
    D.tasks = st.tasks.map((t) => ({ ...t, overdue: !t.done && t.due < now, soon: !t.done && t.due >= now && t.due - now <= 60 }));
    D.myTasks = st.role === 'staff' ? D.tasks.filter((t) => t.area === myArea || t.area === 'all') : D.tasks;
    const due = D.tasks.filter((t) => t.due <= now);
    D.taskRate = due.length ? due.filter((t) => t.done).length / due.length : 1;

    // 門市健康度
    const covered = D.hours.filter((x) => x.sched >= x.need).length / D.hours.length;
    const stockOk = D.inv.filter((i) => i.status === 'ok' || i.status === 'watch').length / D.inv.length;
    D.health = [
      { k: '營收進度', v: clamp(D.pace, 0, 1) * 100, note: `達成預估進度 ${OS.pct(D.pace)}` },
      { k: '人力覆蓋', v: covered * 100 - D.late.length * 8, note: `${D.hours.filter((x) => x.sched >= x.need).length}/10 個時段人力足夠` },
      { k: '庫存健康', v: stockOk * 100, note: `${D.inv.filter((i) => i.status !== 'ok' && i.status !== 'watch').length} 項需處理` },
      { k: '任務執行', v: D.taskRate * 100, note: `到期任務完成 ${OS.pct(D.taskRate)}` },
      { k: '顧客評價', v: (R.avg / 5) * 100, note: `近 30 天 ${R.avg.toFixed(1)}★` },
    ].map((x) => ({ ...x, v: clamp(Math.round(x.v), 0, 100) }));
    D.healthScore = Math.round(sum(D.health, (x) => x.v) / D.health.length);

    D.pendingSwaps = st.swaps.filter((s) => s.st === 'pending');
    D.pendingLeaves = st.leaves.filter((s) => s.st === 'pending');
    D.countLoss = sum(st.counts, (c) => -c.cost);
    D.msgs = OS.msgFor(st, st.role, st.me);
    D.alerts = alerts(st, D);
    return D;
  };

  function alerts(st, D) {
    const A = [];
    const all = ['staff', 'manager', 'owner'];
    const mgr = ['manager', 'owner'];
    D.late.forEach((sh) => A.push({ lvl: 'high', roles: mgr, view: 'ops', text: `${staffOf(st, sh.sid).name} ${OS.hm(sh.s)} 的班還沒打卡`, sub: `現在在班 ${D.onDuty.length} 人，需要 ${D.needNow} 人` }));
    D.inv.forEach((i) => {
      if (i.status === 'out') A.push({ lvl: 'high', roles: all, view: 'ops', text: `${i.name} 已用完`, sub: '相關品項已停售' });
      else if (i.status === 'low') A.push({ lvl: 'high', roles: mgr, view: 'ops', text: `${i.name} 低於安全庫存`, sub: `剩 ${OS.qty(i.stock, i.unit)}，安全量 ${OS.qty(i.safety, i.unit)}` });
      else if (i.status === 'risk') A.push({ lvl: 'mid', roles: mgr, view: 'ops', text: `${i.name} 預計 ${OS.hm(i.runout)} 用完`, sub: i.inQty ? `已叫 ${OS.qty(i.inQty, i.unit)}，仍不夠` : '尚未叫貨' });
    });
    D.items.filter((x) => x.out).forEach((x) => A.push({ lvl: 'high', roles: all, view: 'sales', text: `${x.name} 停售中`, sub: `${OS.hm(x.outAt)} 起，已錯失 ${x.lostQty} 份` }));
    D.gaps.forEach((x) => A.push({ lvl: 'mid', roles: mgr, view: 'schedule', text: `${x.h}:00 人力缺 ${x.short} 人`, sub: `預估 ${x.f} 單需 ${x.need} 人，排了 ${x.sched} 人` }));
    const od = D.myTasks.filter((t) => t.overdue);
    if (od.length) A.push({ lvl: 'mid', roles: all, view: 'home', text: `${od.length} 項任務逾時`, sub: od.map((t) => t.title).slice(0, 2).join('、') });
    if (D.rv.unreplied.length) A.push({ lvl: 'mid', roles: mgr, view: 'reviews', text: `${D.rv.unreplied.length} 則評論待回覆`, sub: `負評 24 小時內要回（MKT-01）` });
    D.pendingSwaps.forEach((s) => A.push({ lvl: 'info', roles: all, view: 'schedule', text: `換班申請：${staffOf(st, s.from).name} → ${staffOf(st, s.to).name}`, sub: '等待店長核准' }));
    D.pendingLeaves.forEach((s) => A.push({ lvl: 'info', roles: all, view: 'schedule', text: `請假申請：${staffOf(st, s.sid).name} ${OS.dayName(s)}`, sub: '等待店長核准' }));
    if (OS.sched) OS.sched.law(st, 0).issues.filter((x) => x.lvl === 'bad').slice(0, 2).forEach((x) => A.push({ lvl: 'mid', roles: mgr, view: 'schedule', text: `勞基法：${staffOf(st, x.sid).name} ${x.rule}`, sub: x.text }));
    return A;
  }

  /* ---------- AI 今日建議（規則式，接上 LLM 時把這裡換成模型產生的文字即可） ---------- */
  OS.suggest = function suggest(st, D, view) {
    const role = st.role;
    const L = [];
    const add = (o) => L.push(o);
    const mgr = role !== 'staff';
    const nextGap = D.gaps.find((x) => x.h * 60 > D.now);
    const pickHelper = (x) => {
      const busy = new Set(D.today.map((sh) => sh.sid));
      const cand = st.staff.filter((s) => s.area !== 'manager' && !busy.has(s.id)).sort((a, b) => D.weekHours[a.id] - D.weekHours[b.id])[0]
        || st.staff.filter((s) => s.area !== 'manager' && !D.today.some((sh) => sh.sid === s.id && sh.s < (x.h + 1) * 60 && sh.e > x.h * 60)).sort((a, b) => D.todayHours[a.id] - D.todayHours[b.id])[0];
      return cand;
    };

    D.late.forEach((sh) => {
      if (!mgr) return;
      const name = staffOf(st, sh.sid).name;
      add({ p: 98, views: ['home', 'ops'], lvl: 'high', title: `${name} 未打卡，現在少 1 人`, body: `${OS.hm(sh.s)} 的班已過 ${Math.floor(D.now - sh.s)} 分鐘。近一小時平均出餐 ${Math.round(D.recentWait)} 分鐘，需求 ${D.needNow} 人、在班 ${D.onDuty.length} 人。`, act: { label: '已聯絡，標記到班', type: 'arrive', arg: sh.id } });
    });

    D.inv.filter((i) => ['out', 'low', 'risk'].includes(i.status) && i.sug > 0).sort((a, b) => (a.runout || 0) - (b.runout || 0)).forEach((i, k) => {
      if (!mgr) return;
      const before = i.runout && i.arriveAt < i.runout;
      add({
        p: 95 - k, views: ['home', 'ops', 'overview'], lvl: i.status === 'risk' && before ? 'mid' : 'high',
        title: i.runout ? `${i.name}預計 ${OS.hm(i.runout)} 用完` : `${i.name}低於安全庫存`,
        body: i.nextDay
          ? `剩 ${OS.qty(i.stock, i.unit)}，今天還需約 ${OS.qty(i.need, i.unit)}。${i.sup}隔日到貨，先叫明天的量，今晚把相關品項設定限量。`
          : `剩 ${OS.qty(i.stock, i.unit)}，依剩下 ${Math.round(D.remainOrders)} 單預估還要 ${OS.qty(i.need, i.unit)}。${i.sup}約 ${OS.hm(i.arriveAt)} 可到${before ? '，來得及' : ''}。`,
        act: { label: `一鍵叫貨 ${OS.qty(i.sug, i.unit)}`, type: 'order', arg: i.id },
      });
    });

    if (nextGap && mgr) {
      const helper = pickHelper(nextGap);
      const s = Math.max(Math.ceil(D.now / 30) * 30, nextGap.h * 60 - 30);
      const e = Math.min(OS.END - 60, nextGap.h * 60 + 150);
      const on = nextGap.sched;
      if (helper && e > s) {
        add({ p: 92, views: ['home', 'schedule', 'sales'], lvl: 'high', title: `${nextGap.h}:00 尖峰缺 ${nextGap.short} 人`, body: `預估 ${nextGap.f} 單需 ${nextGap.need} 人，只排了 ${on} 人，出餐會拉長到約 ${Math.round(OS.estWait(nextGap.need, on))} 分鐘。${helper.name}今天${D.todayHours[helper.id] ? '還有空檔' : '休假'}、本週排 ${D.weekHours[helper.id]} 小時。`, act: { label: `請${helper.name}支援 ${OS.hm(s)}–${OS.hm(e)}`, type: 'addShift', arg: { sid: helper.id, s, e } } });
      }
    }

    if (mgr && D.rv.unreplied.length) {
      const w = D.rv.waitRv.length;
      const slots = Object.entries(D.rv.slots).sort((a, b) => b[1] - a[1]).map(([h]) => `${h}:00`).slice(0, 2).join('、');
      add({ p: 85, views: ['home', 'reviews'], lvl: 'mid', title: `${D.rv.unreplied.length} 則評論待回覆`, body: `近 30 天 ${w} 則抱怨等太久，集中在 ${slots}，和今天排班缺口的時段一樣。先回覆，再補人力。`, act: { label: '產生回覆草稿', type: 'draft' } });
    }

    if (D.now < OS.CLOSE && D.paceShare > 0.05) {
      if (D.pace < 0.97 && mgr) {
        add({ p: 80, views: ['home', 'sales', 'overview'], lvl: 'mid', title: `營收進度落後 ${OS.pct(1 - D.pace)}`, body: `到 ${OS.hm(D.now)} 應有 ${OS.money(D.expectedNow)}，實際 ${OS.money(D.revenue)}。晚間點餐時加推「番茄牛肉麵＋冬瓜紅茶」，客單價約多 NT$35。`, act: { label: '交代外場加推', type: 'task', arg: { title: '晚間點餐主動推薦番茄牛肉麵＋冬瓜紅茶', area: 'floor', sop: 'BR-01', due: Math.max(D.now + 30, 17 * 60) } } });
      } else if (mgr) {
        add({ p: 60, views: ['home', 'sales', 'overview'], lvl: 'info', title: D.pace >= 1.03 ? `營收超前 ${OS.pct(D.pace - 1)}` : '營收照進度走', body: `到 ${OS.hm(D.now)} 已有 ${OS.money(D.revenue)}，照這個速度今天約 ${OS.money(D.projRevenue)}，目標 ${OS.money(D.target)}。`, act: { label: '看時段報表', type: 'goto', arg: 'sales' } });
      }
    }

    const od = D.myTasks.filter((t) => t.overdue);
    if (od.length) add({ p: 75, views: ['home'], lvl: 'mid', title: `${od.length} 項任務逾時`, body: `${od[0].title}（應在 ${OS.hm(od[0].due)} 完成）。做法在 ${od[0].sop}。`, act: { label: `打開 ${od[0].sop}`, type: 'sop', arg: od[0].sop } });

    // 員工版的建議：只講跟自己有關的
    if (!mgr) {
      const me = staffOf(st, st.me);
      const mine = D.today.filter((sh) => sh.sid === me.id);
      const nextPeak = D.hours.find((x) => x.h * 60 >= D.now && x.f >= 24);
      if (nextPeak) add({ p: 90, views: ['home', 'knowledge'], lvl: 'mid', title: `${nextPeak.h}:00 尖峰預估 ${nextPeak.f} 單`, body: `今天這個時段人力${nextPeak.short ? `少 ${nextPeak.short} 人` : '剛好'}。先看一次尖峰分工，出餐口照單號出。`, act: { label: '打開 SOP-02', type: 'sop', arg: 'SOP-02' } });
      add({ p: 70, views: ['home', 'schedule'], lvl: 'info', title: `你今天的班 ${mine.map((x) => `${OS.hm(x.s)}–${OS.hm(x.e)}`).join('、') || '休假'}`, body: `本週共 ${D.weekHours[me.id]} 小時。要換班、請假都在排班中心申請，店長核准後班表會自動更新。`, act: { label: '看我的班表', type: 'goto', arg: 'schedule' } });
      const out = D.items.filter((x) => x.out);
      if (out.length) add({ p: 96, views: ['home'], lvl: 'high', title: `${out.map((x) => x.name).join('、')} 已停售`, body: '客人點到時先致歉，推薦番茄以外的湯麵或雞腿便當。', act: { label: '看客訴 SOP', type: 'sop', arg: 'SOP-04' } });
      add({ p: 50, views: ['knowledge', 'home'], lvl: 'info', title: '遇到問題直接問', body: '客訴、設備故障、換班規則都可以打字問，答案附上出處和版本。', act: { label: '去知識中心', type: 'goto', arg: 'knowledge' } });
    }

    // 老闆：成本、價格、趨勢
    if (role === 'owner') {
      const m1 = D.items.find((x) => x.id === 'm1');
      add({ p: 88, views: ['overview', 'trends'], lvl: m1.fc > 0.35 ? 'mid' : 'info', title: `紅燒牛肉麵食材成本率 ${OS.pct(m1.fc, 1)}`, body: `牛腱 12 月漲 6% 後，每碗食材 ${OS.money(m1.cost)}。售價加 NT$10 可回到 ${OS.pct(m1.cost / (m1.price + 10), 1)}；照今天的速度全天約 ${Math.round(m1.q / Math.max(0.05, D.paceShare))} 碗，每天毛利多 ${OS.money((m1.q / Math.max(0.05, D.paceShare)) * 10)}。`, act: { label: `試算調價到 NT$${m1.price + 10}`, type: 'reprice', arg: { id: 'm1', delta: 10 } } });
      const lp = D.month.labor / Math.max(1, D.month.revenue);
      const slack = D.hours.filter((x) => x.extra >= 2);
      add({ p: 70, views: ['overview'], lvl: lp > 0.27 ? 'mid' : 'info', title: `本月人力成本 ${OS.pct(lp, 1)}`, body: slack.length ? `${slack.map((x) => `${x.h}:00`).join('、')} 多排了 ${slack[0].extra} 人，單量只有 ${slack[0].f} 單。午後班縮短 1 小時，每月約省 ${OS.money(196 * 22)}。` : '各時段人力和單量相符，維持現在的排法。', act: { label: '看排班', type: 'goto', arg: 'schedule' } });
      const tomato = D.items.find((x) => x.id === 'm2');
      add({ p: 78, views: ['trends', 'overview'], lvl: 'info', title: '湯麵搜尋 4 週 +38%', body: `番茄牛肉麵今天只占營收 ${OS.pct(D.revenue ? tomato.rev / D.revenue : 0)}。做成外送一人套餐（麵＋冬瓜紅茶 NT$209），排進下週的行銷檔期。`, act: { label: '建立外送套餐檔期', type: 'campaign', arg: { title: '番茄牛肉麵一人套餐上架外送', d: 3 } } });
      add({ p: 55, views: ['trends'], lvl: 'info', title: '「一人小火鍋」熱度持平', body: '冬季新品酸菜白肉鍋上市前，先在 Google 商家放預告，觀察點擊再決定備料量。', act: { label: '交代店長發預告', type: 'task', arg: { title: 'Google 商家發布酸菜白肉鍋上市預告', area: 'manager', sop: 'MKT-01', due: D.now + 120 } } });
    }

    if (mgr) {
      const deliv = D.ch[2];
      add({ p: 40, views: ['sales'], lvl: 'info', title: `外送占營收 ${OS.pct(D.revenue ? deliv.rev / D.revenue : 0)}`, body: `平台抽成 30%，今天已付約 ${OS.money(deliv.rev * 0.3)}。外帶自取比外送多賺 NT$${Math.round(205 * 0.3)}／單，可在外帶袋放自取優惠卡。`, act: { label: '交代外場放優惠卡', type: 'task', arg: { title: '外帶袋放入「下次自取折 20 元」卡', area: 'floor', sop: 'BR-01', due: D.now + 60 } } });
      add({ p: 30, views: ['reviews'], lvl: 'info', title: `好評最常提到「牛腱軟嫩」`, body: '把這句話放進 Google 商家介紹和菜單照片說明，搜尋「牛肉麵 推薦」時更容易被點。', act: { label: '交代店長更新商家介紹', type: 'task', arg: { title: 'Google 商家介紹加入「牛腱軟嫩、湯可續」', area: 'manager', sop: 'MKT-01', due: D.now + 180 } } });
      add({ p: 20, views: ['schedule', 'home'], lvl: 'info', title: `今天人力成本 ${OS.money(D.laborToday)}`, body: `排了 ${D.today.length} 個班（有薪工時已扣休息）。調整班表時，工作台、營運總覽的人力成本和出餐預估會一起更新。`, act: { label: '看排班', type: 'goto', arg: 'schedule' } });
      add({ p: 15, views: ['knowledge'], lvl: 'info', title: `今天被問了 ${st.asked} 次`, body: '查不到答案的問題會變成「補充 SOP」任務交給店長，知識庫越用越完整。', act: { label: '看文件', type: 'goto', arg: 'knowledge' } });
    }
    if (mgr) {
      const top = st.staff.slice().sort((a, b) => D.weekHours[b.id] - D.weekHours[a.id])[0];
      add({ p: 18, views: ['schedule'], lvl: D.weekHours[top.id] > 48 ? 'mid' : 'info', title: `本週工時最多：${top.name} ${D.weekHours[top.id]} 小時`, body: `班表時數含休息。正常工時每週 40 小時，加班每月上限 46 小時；超過的班改排給兼職，系統會同步算人力成本。`, act: { label: '看排班規則', type: 'sop', arg: 'HR-01' } });
    }
    add({ p: 12, views: ['knowledge', 'home'], lvl: 'info', title: '總部更新：開店 SOP v3.2', body: '新增開店前朝會與冷藏溫度一天記錄兩次，5 天後稽核以新版為準。', act: { label: '打開 SOP-01', type: 'sop', arg: 'SOP-01' } });
    if (!mgr) add({ p: 40, views: ['schedule'], lvl: 'info', title: '要換班先找好代班', body: '在你的班上按「申請換班」，選代班同事；店長核准後兩個人的班表會一起更新（HR-01）。', act: { label: '看換班規則', type: 'sop', arg: 'HR-01' } });
    add({ p: 5, views: ['flow'], lvl: 'info', title: '按「+1 小時」看聯動', body: '模擬營業會產生訂單、扣庫存、算出餐時間，必要時跳出評論；右上角的聯動紀錄會寫下每一步。', act: { label: '模擬 1 小時', type: 'advance', arg: 60 } });
    add({ p: 4, views: ['flow'], lvl: 'info', title: '切換角色看權限', body: '員工、店長、老闆看到的選單和數字不一樣，同一份資料。', act: { label: '切到員工', type: 'role', arg: 'staff' } });
    add({ p: 3, views: ['flow', 'knowledge', 'ops'], lvl: 'info', title: '每個任務都連到 SOP', body: '任務右邊的文件代號點下去就是做法，新人不用翻資料夾。', act: { label: '看工作台', type: 'goto', arg: 'home' } });
    add({ p: 2, views: ['reviews', 'sales', 'overview', 'trends'], lvl: 'info', title: '資料是示範情境', body: '接上 POS、外送平台與 Google 商家後，這些建議會依真實資料產生。', act: { label: '看營運流程', type: 'goto', arg: 'flow' } });

    if (OS.sched) OS.sched.suggest(st, D, add, mgr);
    // 門市營運頁：盤點
    const lastBeef = st.counts.filter((c) => c.iid === 'beef').slice(-1)[0];
    if (mgr && !st.counts.length && D.now >= 14 * 60) add({ p: 35, views: ['ops'], lvl: 'info', title: '高價食材還沒盤點', body: '牛腱、滷肉、雞腿每天打烊要盤。系統庫存是用配方算的，實盤才看得出份量和浪費。', act: { label: '去盤點', type: 'goto', arg: 'ops' } });
    if (lastBeef && lastBeef.rate > 0.05) add({ p: 76, views: ['ops', 'overview', 'home'], lvl: 'mid', title: `牛腱耗損 ${OS.pct(lastBeef.rate, 1)}`, body: `實盤比系統少 ${OS.qty(-lastBeef.diff, 'kg')}（${OS.money(-lastBeef.cost)}），等於每碗多放約 ${Math.round(120 * lastBeef.rate)}g。依 SOP-05 每碗秤重 120g，一個月可省約 ${OS.money(-lastBeef.cost * 26)}。`, act: { label: '打開 SOP-05', type: 'sop', arg: 'SOP-05' } });
    if (mgr) add({ p: 25, views: ['home', 'sales'], lvl: 'info', title: `今日情境：${S.weather[st.factors.weather].name}・${S.promo[st.factors.promo].name}`, body: '下雨外送變多、寒流湯麵變多、活動散場晚上變忙。改情境，預估單量、需要人數、叫貨建議會一起重算。', act: { label: st.factors.weather === 'cold' ? '改回晴天' : '改成寒流試試', type: 'factor', arg: { k: 'weather', v: st.factors.weather === 'cold' ? 'sun' : 'cold' } } });
    return L.filter((x) => x.views.includes(view)).sort((a, b) => b.p - a.p).slice(0, 3);
  };

  /* ---------- 動作：每一個都會寫進聯動紀錄 ---------- */
  OS.actions = {
    advance(st, mins) {
      if (st.clock >= OS.END) return '今天已經打烊了，可以按「重新開始」';
      OS.advance(st, mins);
      return st.clock >= OS.END ? '打烊了，看看今天的日結' : `模擬到 ${OS.hm(st.clock)}`;
    },
    order(st, iid, qtyArg) {
      const D = OS.derive(st);
      const i = D.inv.find((x) => x.id === iid);
      const qty = qtyArg || i.sug || i.step;
      st.seq.po += 1;
      const id = `PO-${String(st.seq.po).padStart(3, '0')}`;
      const eta = st.clock + i.lead;
      st.pos.push({ id, iid, qty, cost: qty * i.cost, at: Math.floor(st.clock), eta, st: 'sent', sup: i.sup });
      st.seq.task += 1;
      if (eta < OS.END) st.tasks.push({ id: `t${st.seq.task}`, phase: 'mid', title: `驗收入庫：${i.name} ${OS.qty(qty, i.unit)}（${id}）`, due: eta + 15, area: 'kitchen', sop: 'OPS-01', done: false, src: 'ai' });
      const after = OS.derive(st).inv.find((x) => x.id === iid);
      log(st, 'po', `${OS.actor(st)}送出叫貨 ${id}：${i.name} ${OS.qty(qty, i.unit)}`, [
        `${i.sup} ${eta < OS.END ? `預計 ${OS.hm(eta)} 到貨` : '明天到貨'}`,
        after.runout ? `仍會在 ${OS.hm(after.runout)} 用完` : (i.runout ? `原本 ${OS.hm(i.runout)} 用完 → 今天不會斷貨` : '庫存回到安全量以上'),
        `本月食材進貨 +${OS.money(qty * i.cost)}`,
        eta < OS.END ? '廚房任務：驗收入庫（OPS-01）' : '明日開店任務：驗收',
      ]);
      return `已送出 ${id}，${i.name} ${OS.qty(qty, i.unit)}`;
    },
    addShift(st, a) {
      const s = staffOf(st, a.sid);
      const D0 = OS.derive(st);
      st.seq.shift += 1;
      const sh = { id: `sh${st.seq.shift}`, sid: a.sid, w: a.w || 0, d: a.d == null ? st.dow : a.d, s: a.s, e: a.e, late: 0 };
      if (sh.w && !st.pub) sh.draft = true;
      st.shifts.push(sh);
      const isToday = !sh.w && sh.d === st.dow;
      if (isToday && sh.s <= st.clock) st.att[sh.id] = Math.floor(st.clock);
      const D1 = OS.derive(st);
      const chain = [`${s.name} ${OS.dayName(sh)} ${OS.hm(sh.s)}–${OS.hm(sh.e)}`];
      if (isToday) {
        D1.hours.forEach((x, k) => { if (x.sched !== D0.hours[k].sched && x.h * 60 + 60 > st.clock) chain.push(`${x.h}:00 人力 ${D0.hours[k].sched} → ${x.sched} 人（需要 ${x.need}）`); });
        const g = D1.hours.find((x, k) => D0.hours[k].short > 0 && x.short < D0.hours[k].short);
        if (g) chain.push(`預估出餐 ${Math.round(OS.estWait(g.need, g.sched - 1))} → ${Math.round(OS.estWait(g.need, g.sched))} 分鐘`);
      }
      chain.push(`人力成本 +${OS.money(OS.workH(sh) * s.wage)}`);
      const issues = OS.sched ? OS.sched.law(st, sh.w).issues.filter((x) => x.sid === sh.sid && x.lvl === 'bad') : [];
      if (issues.length) chain.push(`勞基法檢查：${issues[0].rule}`);
      if (!sh.draft) { chain.push(`LINE 通知 ${s.name}`); notify(st, sh.sid, `【排班】${OS.actor(st)}幫你加了 ${OS.dayName(sh)} ${OS.hm(sh.s)}–${OS.hm(sh.e)} 的班`); }
      log(st, 'shift', `${OS.actor(st)}加排班：${s.name}`, chain.slice(0, 7));
      return `已排 ${s.name} ${OS.hm(sh.s)}–${OS.hm(sh.e)}`;
    },
    editShift(st, a) {
      const sh = st.shifts.find((x) => x.id === a.id);
      const s = staffOf(st, sh.sid);
      const old = `${OS.hm(sh.s)}–${OS.hm(sh.e)}`;
      if (a.remove) {
        st.shifts = st.shifts.filter((x) => x.id !== a.id);
        if (!sh.draft) notify(st, sh.sid, `【排班】${OS.dayName(sh)} ${old} 的班已取消`);
        log(st, 'shift', `${OS.actor(st)}刪除班：${s.name} ${OS.dayName(sh)} ${old}`, [`人力成本 -${OS.money(OS.workH(sh) * s.wage)}`, '各時段人力與出餐預估已重算']);
        return `已刪除 ${s.name} 的班`;
      }
      const before = OS.workH(sh);
      sh.s = a.s; sh.e = a.e;
      const diff = OS.workH(sh) - before;
      if (!sh.draft) notify(st, sh.sid, `【排班】${OS.dayName(sh)} 的班改為 ${OS.hm(sh.s)}–${OS.hm(sh.e)}`);
      log(st, 'shift', `${OS.actor(st)}調整班：${s.name} ${OS.dayName(sh)}`, [`${old} → ${OS.hm(sh.s)}–${OS.hm(sh.e)}`, `人力成本 ${diff >= 0 ? '+' : '-'}${OS.money(Math.abs(diff) * s.wage)}`, '各時段人力與出餐預估已重算']);
      return `已更新 ${s.name} 的班`;
    },
    arrive(st, shId) {
      const sh = st.shifts.find((x) => x.id === shId);
      st.att[shId] = Math.floor(st.clock);
      const D = OS.derive(st);
      log(st, 'att', `${staffOf(st, sh.sid).name} ${OS.hm(st.clock)} 到班`, [`遲到 ${Math.floor(st.clock - sh.s)} 分鐘（HR-01 記錄）`, `在班 ${D.onDuty.length} 人，需要 ${D.needNow} 人`, `預估出餐回到約 ${Math.round(OS.estWait(D.needNow, D.onDuty.length))} 分鐘`]);
      return `${staffOf(st, sh.sid).name} 已到班`;
    },
    toggleTask(st, id) {
      const t = st.tasks.find((x) => x.id === id);
      t.done = !t.done;
      t.doneBy = t.done ? OS.actor(st) : null;
      t.doneAt = t.done ? Math.floor(st.clock) : null;
      if (t.done) {
        const D = OS.derive(st);
        log(st, 'task', `${OS.actor(st)}完成：${t.title}`, [`${OS.hm(st.clock)} 打勾${t.due < st.clock ? `（逾時 ${Math.floor(st.clock - t.due)} 分）` : ''}`, `到期任務完成率 ${OS.pct(D.taskRate)}`, `門市健康度 ${D.healthScore}`]);
      }
      return t.done ? '已完成' : '已取消勾選';
    },
    task(st, a) {
      st.seq.task += 1;
      st.tasks.push({ id: `t${st.seq.task}`, phase: 'mid', title: a.title, due: Math.min(OS.END, Math.floor(a.due)), area: a.area, sop: a.sop, done: false, src: 'ai' });
      notify(st, a.area, `【任務】${a.title}（${OS.hm(a.due)} 前，做法 ${a.sop}）`);
      log(st, 'task', `${OS.actor(st)}交代任務`, [a.title, `指派給${S.areas[a.area]}，${OS.hm(a.due)} 前`, `附上做法 ${a.sop}`, 'LINE 通知']);
      return `已交代：${a.title}`;
    },
    reply(st, a) {
      const r = st.reviews.find((x) => x.id === a.id);
      r.replied = true;
      r.reply = a.text;
      const left = st.reviews.filter((x) => !x.replied && x.star <= 3).length;
      log(st, 'review', `${OS.actor(st)}回覆 ${r.star}★ 評論`, [`「${r.text.slice(0, 16)}…」`, `待回覆 ${left + 1} → ${left} 則`, r.cat === '出餐速度' ? `已連到排班：${r.slot}:00 時段` : '已記錄改善事項']);
      return '已回覆評論';
    },
    swapReq(st, a) {
      st.seq.swap += 1;
      const sh = st.shifts.find((x) => x.id === a.shift);
      st.swaps.push({ id: `sw${st.seq.swap}`, shift: a.shift, from: sh.sid, to: a.to, why: a.why || '', st: 'pending', at: Math.floor(st.clock) });
      notify(st, 'manager', `【換班】${staffOf(st, sh.sid).name} 申請 ${OS.dayName(sh)} ${OS.hm(sh.s)}–${OS.hm(sh.e)} 由 ${staffOf(st, a.to).name} 代班`);
      log(st, 'shift', `${staffOf(st, sh.sid).name} 申請換班`, [`${OS.dayName(sh)} ${OS.hm(sh.s)}–${OS.hm(sh.e)} → ${staffOf(st, a.to).name} 代班`, '店長工作台：待核准 +1', 'LINE 通知店長']);
      return '已送出換班申請';
    },
    swapDecide(st, a) {
      const sw = st.swaps.find((x) => x.id === a.id);
      const sh = st.shifts.find((x) => x.id === sw.shift);
      sw.st = a.ok ? 'ok' : 'no';
      if (a.ok) {
        const from = staffOf(st, sw.from);
        const to = staffOf(st, sw.to);
        sh.sid = sw.to;
        delete st.att[sh.id];
        const diff = OS.workH(sh) * (to.wage - from.wage);
        notify(st, sw.from, `【換班】已核准：${OS.dayName(sh)} ${OS.hm(sh.s)}–${OS.hm(sh.e)} 由 ${to.name} 代班`);
        notify(st, sw.to, `【換班】你接下 ${OS.dayName(sh)} ${OS.hm(sh.s)}–${OS.hm(sh.e)}（代 ${from.name}）`);
        log(st, 'shift', `${OS.actor(st)}核准換班`, [`${OS.dayName(sh)} ${OS.hm(sh.s)}–${OS.hm(sh.e)}：${from.name} → ${to.name}`, `人力成本 ${diff >= 0 ? '+' : '-'}${OS.money(Math.abs(diff))}`, `${to.name} 的班表已更新`, 'LINE 通知兩人']);
      } else { notify(st, sw.from, '【換班】申請被退回，原班表不變'); log(st, 'shift', `${OS.actor(st)}退回換班申請`, ['原班表不變']); }
      return a.ok ? '已核准，班表更新' : '已退回';
    },
    reprice(st, a) {
      const m = st.menu.find((x) => x.id === a.id);
      const c = bomCost(st, m);
      const old = m.price;
      m.price += a.delta;
      st.priceLog.push({ id: m.id, from: old, to: m.price, t: Math.floor(st.clock) });
      notify(st, 'manager', `【總部】${m.name} 售價調整為 NT$${m.price}，請更新 POS 與外送平台菜單`);
      log(st, 'price', `${OS.actor(st)}調整售價：${m.name}`, [`NT$${old} → NT$${m.price}`, `食材成本率 ${OS.pct(c / old, 1)} → ${OS.pct(c / m.price, 1)}`, '之後的訂單用新價格計算', 'LINE 通知店長更新 POS、外送平台菜單']);
      return `${m.name} 調整為 NT$${m.price}`;
    },
    campaign(st, a) {
      st.events.push({ d: a.d, title: a.title, type: 'promo' });
      st.seq.task += 1;
      st.tasks.push({ id: `t${st.seq.task}`, phase: 'mid', title: `準備檔期：${a.title}`, due: Math.min(OS.END, st.clock + 180), area: 'manager', sop: 'MKT-01', done: false, src: 'ai' });
      log(st, 'campaign', `${OS.actor(st)}建立行銷檔期`, [a.title, `排進行事曆 ${a.d} 天後`, '店長任務：準備菜單照片與平台上架', '檔期後回看番茄牛肉麵銷售占比']);
      return '已排進行事曆';
    },
    setFactor(st, a) {
      const D0 = OS.derive(st);
      st.factors[a.k] = a.v;
      const D1 = OS.derive(st);
      const tot = (D) => sum(D.hours, (x) => x.f);
      const chain = [`今日預估 ${tot(D0)} → ${tot(D1)} 單`];
      const mx0 = D0.hours.map((x) => x.need);
      D1.hours.forEach((x, k) => { if (x.need !== mx0[k] && x.h * 60 + 60 > st.clock && chain.length < 4) chain.push(`${x.h}:00 需要 ${mx0[k]} → ${x.need} 人`); });
      const b0 = D0.inv.find((i) => i.id === 'beef');
      const b1 = D1.inv.find((i) => i.id === 'beef');
      chain.push(`牛腱 ${b0.runout ? `${OS.hm(b0.runout)} 用完` : '撐得到打烊'} → ${b1.runout ? `${OS.hm(b1.runout)} 用完` : '撐得到打烊'}`);
      const mx = OS.mix(st);
      chain.push(`外送占比 ${OS.pct(mx[2])}，叫貨建議與 AI 建議已重算`);
      const name = a.k === 'weather' ? S.weather[a.v].name : S.promo[a.v].name;
      notify(st, 'all', `【今日情境】${S.weather[st.factors.weather].name}・${S.promo[st.factors.promo].name}：預估 ${tot(D1)} 單${st.factors.weather === 'cold' ? '，湯麵會多賣，備料多煮一鍋' : ''}${st.factors.promo === 'deliv' ? '，外送單會變多，打包區多一人' : ''}`);
      chain.push('LINE 通知全店');
      log(st, 'ai', `${OS.actor(st)}更新今日情境：${name}`, chain);
      return `今日情境：${name}`;
    },
    count(st, vals) {
      const chain = [];
      let loss = 0;
      Object.entries(vals).forEach(([iid, v]) => {
        const i = ingOf(st, iid);
        const theo = i.stock;
        const diff = v - theo;
        const used = st.used[iid] || 0;
        const rate = used ? -diff / used : 0;
        st.counts.push({ iid, theo, act: v, diff, cost: diff * i.cost, rate, t: Math.floor(st.clock), who: OS.actor(st) });
        i.stock = v;
        st.actual[iid] = v;
        if (v >= i.safety) delete st.lowLogged[iid];
        loss += -diff * i.cost;
        if (Math.abs(diff) >= 0.05) chain.push(`${i.name} 系統 ${OS.qty(theo, i.unit)}／實盤 ${OS.qty(v, i.unit)}（耗損 ${OS.pct(rate, 1)}）`);
      });
      const beef = st.counts.filter((c) => c.iid === 'beef').slice(-1)[0];
      if (beef && beef.rate > 0.05 && !st.tasks.some((t) => t.key === 'portion')) {
        st.seq.task += 1;
        st.tasks.push({ id: `t${st.seq.task}`, key: 'portion', phase: 'close', title: '牛肉麵份量抽查：每碗牛腱秤重 120g', due: Math.min(OS.END, st.clock + 60), area: 'kitchen', sop: 'SOP-05', done: false, src: 'ai' });
        notify(st, 'kitchen', '【份量】牛腱耗損偏高，請每碗秤重 120g（SOP-05）');
        chain.push('牛腱耗損超過 5% → 廚房任務：份量抽查');
      }
      const t13 = st.tasks.find((t) => t.id === 't13');
      if (t13 && !t13.done) { t13.done = true; t13.doneBy = OS.actor(st); t13.doneAt = Math.floor(st.clock); }
      chain.push(`耗損金額 ${OS.money(loss)}，庫存已校正、斷貨預估重算`);
      log(st, 'stock', `${OS.actor(st)}完成盤點`, chain.slice(0, 7));
      return `盤點完成，耗損 ${OS.money(loss)}`;
    },
    leaveReq(st, a) {
      st.seq.leave += 1;
      st.leaves.push({ id: `lv${st.seq.leave}`, sid: a.sid, w: a.w, d: a.d, why: a.why || '', st: 'pending', at: Math.floor(st.clock) });
      const sh = st.shifts.filter((x) => x.sid === a.sid && (x.w || 0) === a.w && x.d === a.d);
      notify(st, 'manager', `【請假】${staffOf(st, a.sid).name} 申請 ${OS.dayName(a)} 請假${a.why ? `（${a.why}）` : ''}`);
      log(st, 'shift', `${staffOf(st, a.sid).name} 申請請假`, [`${OS.dayName(a)}${sh.length ? `，原本有 ${sh.map((x) => `${OS.hm(x.s)}–${OS.hm(x.e)}`).join('、')} 的班` : '（當天沒有班）'}`, '店長排班中心：待核准 +1', 'LINE 通知店長']);
      return '已送出請假申請';
    },
    leaveDecide(st, a) {
      const lv = st.leaves.find((x) => x.id === a.id);
      lv.st = a.ok ? 'ok' : 'no';
      const s = staffOf(st, lv.sid);
      if (!a.ok) { notify(st, lv.sid, `【請假】${OS.dayName(lv)} 的請假未核准`); log(st, 'shift', `${OS.actor(st)}退回請假`, [`${s.name} ${OS.dayName(lv)}`]); return '已退回'; }
      const gone = st.shifts.filter((x) => x.sid === lv.sid && (x.w || 0) === lv.w && x.d === lv.d);
      st.shifts = st.shifts.filter((x) => !gone.includes(x));
      const cov = OS.sched ? OS.sched.coverage(st, lv.w)[lv.d] : [];
      const short = cov.filter((x) => x.short > 0).map((x) => `${x.h}:00`);
      notify(st, lv.sid, `【請假】${OS.dayName(lv)} 請假已核准`);
      log(st, 'shift', `${OS.actor(st)}核准請假：${s.name}`, [gone.length ? `${OS.dayName(lv)} 移除 ${gone.length} 個班，人力成本 -${OS.money(sum(gone, (x) => OS.workH(x) * s.wage))}` : `${OS.dayName(lv)} 原本就沒有排班`, short.length ? `當天缺人時段：${short.join('、')} → 排班中心會建議代班` : '當天人力仍足夠', 'LINE 通知']);
      return '已核准請假';
    },
    setAvail(st, a) {
      st.avail[a.sid] = (st.avail[a.sid] || ['all', 'all', 'all', 'all', 'all', 'all', 'all']).slice();
      st.avail[a.sid][a.d] = a.v;
      const chain = [`週${OS.WEEK[a.d]}：${S.availName[a.v]}`, 'AI 排下週班表時會照這個排'];
      const clash = st.shifts.filter((x) => x.sid === a.sid && x.d === a.d && (x.w || (x.d > st.dow)) && !OS.availOk(st.avail, a.sid, x.d, x.s, x.e));
      if (clash.length) {
        chain.push(`${clash.map((x) => `${OS.dayName(x)} ${OS.hm(x.s)}–${OS.hm(x.e)}`).join('、')} 已排的班不在新時段內 → 店長排班中心出現提醒`);
        notify(st, 'manager', `【排班】${staffOf(st, a.sid).name} 改了週${OS.WEEK[a.d]}的可上班時段（${S.availName[a.v]}），和已排的班衝突`);
      }
      log(st, 'shift', `${staffOf(st, a.sid).name} 更新可上班時段`, chain);
      return `週${OS.WEEK[a.d]}：${S.availName[a.v]}`;
    },
    readNote(st, id) {
      const n = st.notes.find((x) => x.id === id);
      if (!n.read.includes(st.role)) n.read.push(st.role);
      return '已讀';
    },
    ask(st, q) {
      const res = OS.answer(q);
      st.asked += 1;
      st.qa.unshift({ q, doc: res.doc ? res.doc.id : null, t: Math.floor(st.clock), who: OS.actor(st) });
      if (st.qa.length > 20) st.qa.length = 20;
      if (!res.doc) {
        st.seq.task += 1;
        st.tasks.push({ id: `t${st.seq.task}`, phase: 'mid', title: `補充 SOP：「${q.slice(0, 20)}」`, due: Math.min(OS.END, st.clock + 240), area: 'manager', sop: 'HR-02', done: false, src: 'ai' });
        log(st, 'kb', `知識中心查不到：「${q.slice(0, 20)}」`, ['已轉成店長任務：補充 SOP', '補完後同一個問題就查得到']);
      }
      return res;
    },
  };

  /* ---------- 知識中心問答（關鍵字比對；正式版換成向量搜尋＋LLM） ---------- */
  OS.answer = function answer(q, docs) {
    const text = String(q || '').toLowerCase().trim();
    if (!text) return { doc: null, steps: [] };
    let best = null;
    let bestScore = 0;
    (docs || S.docs).forEach((d) => {
      let score = 0;
      d.kw.forEach((k) => { if (text.includes(k.toLowerCase())) score += k.length + 1; });
      if (text.includes(d.title)) score += 6;
      if (text.includes(d.id.toLowerCase())) score += 10;
      if (score > bestScore) { bestScore = score; best = d; }
    });
    if (!best) return { doc: null, steps: [] };
    const hits = best.steps.map((s, i) => ({ s, i, hit: best.kw.some((k) => text.includes(k.toLowerCase()) && s.includes(k)) }));
    const picked = hits.filter((h) => h.hit);
    return { doc: best, steps: picked.length ? picked : hits.slice(0, 3), all: hits };
  };
})(typeof window !== 'undefined' ? window : globalThis);
