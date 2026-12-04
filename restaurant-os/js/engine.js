/* 餐廳營運中樞：聯動引擎。
   所有模組共用同一份 state；畫面上看到的數字都由 derive() 從 state 算出來，
   所以叫貨、排班、打卡、回覆評論、模擬營業，任何一個動作都會同時改到其他模組。 */
(function (root) {
  const OS = root.OS;
  const S = OS.SEED;
  const KEY = 'restaurant-os-demo-v2';
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const sum = (a, f) => a.reduce((n, x) => n + (f ? f(x) : x), 0);
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const pad = (n) => String(n).padStart(2, '0');

  OS.hm = (m) => { const v = Math.floor(m); return `${pad(Math.floor(v / 60) % 24)}:${pad(v % 60)}`; };
  OS.money = (n) => `NT$${Math.round(n).toLocaleString('en-US')}`;
  OS.pct = (x, d) => `${(x * 100).toFixed(d || 0)}%`;
  OS.qty = (x, unit) => `${Number(x.toFixed(x >= 100 || Number.isInteger(x) ? 0 : 1))} ${unit}`;
  OS.need = (f) => Math.max(2, Math.ceil(f / S.capacity) + 1);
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
  const todayShifts = (st) => st.shifts.filter((sh) => sh.d === st.dow);
  OS.staffOf = staffOf;
  OS.todayShifts = todayShifts;
  OS.actor = (st) => ({ staff: staffOf(st, st.me).name, manager: '陳店長', owner: '老闆' }[st.role]);

  function log(st, kind, text, chain) {
    st.log.unshift({ id: ++st.seq.log, t: Math.floor(st.clock), kind, text, chain: chain || [] });
    if (st.log.length > 120) st.log.length = 120;
  }
  OS.log = log;

  function buildShifts(todayDow) {
    const out = [];
    let n = 0;
    for (let d = 0; d < 7; d += 1) {
      const rel = (d - todayDow + 7) % 7;
      const list = d === todayDow ? S.todayShifts : (d >= 5 ? S.weekendShifts : S.weekdayShifts).filter((r) => !(S.daysOff[r[0]] || []).includes(rel));
      list.forEach((r) => { n += 1; out.push({ id: `sh${n}`, sid: r[0], d, s: r[1], e: r[2], late: r[3] || 0 }); });
    }
    return out;
  }

  // 每一張單平均會用掉多少食材（依點單熱度）
  const ITEMS_PER_ORDER = 0.6 * 2 + 0.25 * 1.5 + 0.15 * 2.5;
  function perOrderUse(st) {
    const W = sum(st.menu, (m) => m.w);
    const use = {};
    st.menu.forEach((m) => Object.entries(m.bom).forEach(([k, v]) => { use[k] = (use[k] || 0) + (m.w / W) * v * ITEMS_PER_ORDER; }));
    return use;
  }
  const bomCost = (st, m) => sum(Object.entries(m.bom), ([k, v]) => v * ingOf(st, k).cost);
  OS.bomCost = bomCost;

  /* ---------- 模擬營業 ---------- */
  function onDutyAt(st, t) { return todayShifts(st).filter((sh) => sh.s <= t && sh.e > t && st.att[sh.id] != null && st.att[sh.id] <= t).length; }

  function pickItem(st) {
    const tot = sum(st.menu, (m) => m.w);
    let r = rng(st) * tot;
    for (const m of st.menu) { r -= m.w; if (r <= 0) return m; }
    return st.menu[0];
  }
  const canMake = (st, m) => Object.entries(m.bom).every(([k, v]) => ingOf(st, k).stock >= v - 1e-9);

  function makeOrder(st, t, quiet) {
    const r = rng(st);
    const ch = r < 0.6 ? 'dine' : r < 0.85 ? 'take' : 'deliv';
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
          if (!quiet) log(st, 'stock', `${m.name} 停售`, [`${miss.join('、')} 用完`, `POS 自動標示「${m.name}」售完`, '之後點這道菜的客人算進「錯失營收」']);
        }
        continue;
      }
      Object.entries(m.bom).forEach(([k, v]) => {
        const ing = ingOf(st, k);
        ing.stock = Math.max(0, ing.stock - v);
        st.used[k] = (st.used[k] || 0) + v;
        if (ing.stock < ing.safety && !st.lowLogged[k]) {
          st.lowLogged[k] = Math.floor(t);
          if (!quiet) log(st, 'stock', `${ing.name} 低於安全庫存`, [`剩 ${OS.qty(ing.stock, ing.unit)}（安全量 ${OS.qty(ing.safety, ing.unit)}）`, '門市營運：叫貨建議已更新', '工作台：異常提醒 +1']);
        }
      });
      items[m.id] = (items[m.id] || 0) + 1;
      amt += m.price;
    }
    if (!amt) return;
    const h = Math.floor(t / 60);
    const need = OS.need(S.forecast[h] || 0);
    const base = { dine: 10, take: 8, deliv: 13 }[ch];
    const wait = Math.round(base * Math.max(1, need / Math.max(1, onDutyAt(st, t))) ** 2 * (0.85 + rng(st) * 0.3));
    st.seq.order += 1;
    st.orders.push({ id: st.seq.order, t: Math.floor(t), ch, items, amt, wait });
  }

  function hourEnd(st, h, quiet) {
    const os = st.orders.filter((o) => Math.floor(o.t / 60) === h);
    if (!os.length) return;
    const w = Math.round(sum(os, (o) => o.wait) / os.length);
    const x = { f: S.forecast[h], need: OS.need(S.forecast[h]) };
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
      const exp = S.forecast[h] * ((b - a) / 60) * (0.9 + rng(st) * 0.2);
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
    });
    st.pos.forEach((po) => { if (po.st === 'sent' && po.eta >= t0 && po.eta < t1) evs.push({ t: po.eta, k: 'po', po }); });
    // 員工照表操課：到期的廚房／外場任務大多會被完成，少數漏掉的會變成逾時
    st.tasks.forEach((tk) => { if (!tk.done && !tk.hold && tk.area !== 'manager' && tk.due >= t0 && tk.due < t1) evs.push({ t: tk.due - 1, k: 'task', tk }); });
    evs.sort((x, y) => x.t - y.t);
    evs.forEach((ev) => {
      st.clock = ev.t;
      if (ev.k === 'order') makeOrder(st, ev.t, quiet);
      else if (ev.k === 'hour') hourEnd(st, ev.h, quiet);
      else if (ev.k === 'task') {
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
        ev.po.st = 'arrived';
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
      v: 2, seed: 20261204, dateKey: day.key, dow: day.dow, clock: OS.OPEN, role: role || 'manager', me: 's3',
      menu: clone(S.menu), ing: clone(S.ing), staff: clone(S.staff), shifts: buildShifts(day.dow), att: {},
      orders: [], pos: [], used: {}, out: {}, lost: 0, lostQty: {}, lowLogged: {},
      reviews: S.reviews.map((r, i) => ({ id: `r${i + 1}`, replied: false, reply: '', t: 0, ...r })),
      tasks: clone(S.tasks).map((t) => ({ ...t, src: 'routine', doneBy: t.done ? '早班' : null })),
      swaps: [], events: clone(S.events), notes: S.notes.map((n) => ({ ...n, read: [] })), qa: [], asked: 0, priceLog: [],
      seq: { order: 1000, log: 0, po: 0, task: 100, shift: 900, swap: 0, review: 100 },
      log: [],
    };
    todayShifts(st).forEach((sh) => { if (sh.s < OS.OPEN) st.att[sh.id] = sh.s - 3; });
    OS.advance(st, 90, true);
    log(st, 'sim', '載入示範情境：午間尖峰 12:30', [`11:00 開門到現在 ${st.orders.length} 單`, '吳俊傑 12:00 的班還沒打卡', '牛腱用得比平常快']);
    return st;
  };

  OS.load = function load() {
    try {
      const raw = root.localStorage && root.localStorage.getItem(KEY);
      if (raw) {
        const st = JSON.parse(raw);
        if (st.v === 2 && st.dateKey === OS.dayInfo().key) return st;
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
      const labor = sum(st.shifts.filter((sh) => sh.d === dow), (sh) => ((sh.e - sh.s) / 60) * staffOf(st, sh.sid).wage);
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
      const f = S.forecast[h];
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
    D.needNow = D.closed ? 2 : OS.need(S.forecast[D.hourNow]);
    D.gaps = D.hours.filter((x) => !x.past && x.short > 0);
    const wage = (sid) => staffOf(st, sid).wage;
    D.laborToday = sum(today, (sh) => ((sh.e - sh.s) / 60) * wage(sh.sid));
    D.laborSoFar = sum(today, (sh) => (st.att[sh.id] == null ? 0 : Math.max(0, Math.min(now, sh.e) - st.att[sh.id]) / 60) * wage(sh.sid));
    D.laborWeek = sum(st.shifts, (sh) => ((sh.e - sh.s) / 60) * wage(sh.sid));
    D.weekHours = {};
    st.staff.forEach((s) => { D.weekHours[s.id] = sum(st.shifts.filter((x) => x.sid === s.id), (x) => (x.e - x.s) / 60); });
    D.todayHours = {};
    st.staff.forEach((s) => { D.todayHours[s.id] = sum(today.filter((x) => x.sid === s.id), (x) => (x.e - x.s) / 60); });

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
    D.gaps.forEach((x) => A.push({ lvl: 'mid', roles: mgr, view: 'ops', text: `${x.h}:00 人力缺 ${x.short} 人`, sub: `預估 ${x.f} 單需 ${x.need} 人，排了 ${x.sched} 人` }));
    const od = D.myTasks.filter((t) => t.overdue);
    if (od.length) A.push({ lvl: 'mid', roles: all, view: 'home', text: `${od.length} 項任務逾時`, sub: od.map((t) => t.title).slice(0, 2).join('、') });
    if (D.rv.unreplied.length) A.push({ lvl: 'mid', roles: mgr, view: 'reviews', text: `${D.rv.unreplied.length} 則評論待回覆`, sub: `負評 24 小時內要回（MKT-01）` });
    D.pendingSwaps.forEach((s) => A.push({ lvl: 'info', roles: all, view: 'ops', text: `換班申請：${staffOf(st, s.from).name} → ${staffOf(st, s.to).name}`, sub: '等待店長核准' }));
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
        add({ p: 92, views: ['home', 'ops', 'sales'], lvl: 'high', title: `${nextGap.h}:00 尖峰缺 ${nextGap.short} 人`, body: `預估 ${nextGap.f} 單需 ${nextGap.need} 人，只排了 ${on} 人，出餐會拉長到約 ${Math.round(OS.estWait(nextGap.need, on))} 分鐘。${helper.name}今天${D.todayHours[helper.id] ? '還有空檔' : '休假'}、本週排 ${D.weekHours[helper.id]} 小時。`, act: { label: `請${helper.name}支援 ${OS.hm(s)}–${OS.hm(e)}`, type: 'addShift', arg: { sid: helper.id, s, e } } });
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
      add({ p: 70, views: ['home', 'ops'], lvl: 'info', title: `你今天的班 ${mine.map((x) => `${OS.hm(x.s)}–${OS.hm(x.e)}`).join('、') || '休假'}`, body: `本週共 ${D.weekHours[me.id]} 小時。要換班可以在門市營運申請，店長核准後班表會自動更新。`, act: { label: '看我的班表', type: 'goto', arg: 'ops' } });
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
      add({ p: 70, views: ['overview'], lvl: lp > 0.27 ? 'mid' : 'info', title: `本月人力成本 ${OS.pct(lp, 1)}`, body: slack.length ? `${slack.map((x) => `${x.h}:00`).join('、')} 多排了 ${slack[0].extra} 人，單量只有 ${slack[0].f} 單。午後班縮短 1 小時，每月約省 ${OS.money(196 * 22)}。` : '各時段人力和單量相符，維持現在的排法。', act: { label: '看排班', type: 'goto', arg: 'ops' } });
      const tomato = D.items.find((x) => x.id === 'm2');
      add({ p: 78, views: ['trends', 'overview'], lvl: 'info', title: '湯麵搜尋 4 週 +38%', body: `番茄牛肉麵今天只占營收 ${OS.pct(D.revenue ? tomato.rev / D.revenue : 0)}。做成外送一人套餐（麵＋冬瓜紅茶 NT$209），排進下週的行銷檔期。`, act: { label: '建立外送套餐檔期', type: 'campaign', arg: { title: '番茄牛肉麵一人套餐上架外送', d: 3 } } });
      add({ p: 55, views: ['trends'], lvl: 'info', title: '「一人小火鍋」熱度持平', body: '冬季新品酸菜白肉鍋上市前，先在 Google 商家放預告，觀察點擊再決定備料量。', act: { label: '交代店長發預告', type: 'task', arg: { title: 'Google 商家發布酸菜白肉鍋上市預告', area: 'manager', sop: 'MKT-01', due: D.now + 120 } } });
    }

    if (mgr) {
      const deliv = D.ch[2];
      add({ p: 40, views: ['sales'], lvl: 'info', title: `外送占營收 ${OS.pct(D.revenue ? deliv.rev / D.revenue : 0)}`, body: `平台抽成 30%，今天已付約 ${OS.money(deliv.rev * 0.3)}。外帶自取比外送多賺 NT$${Math.round(205 * 0.3)}／單，可在外帶袋放自取優惠卡。`, act: { label: '交代外場放優惠卡', type: 'task', arg: { title: '外帶袋放入「下次自取折 20 元」卡', area: 'floor', sop: 'BR-01', due: D.now + 60 } } });
      add({ p: 30, views: ['reviews'], lvl: 'info', title: `好評最常提到「牛腱軟嫩」`, body: '把這句話放進 Google 商家介紹和菜單照片說明，搜尋「牛肉麵 推薦」時更容易被點。', act: { label: '交代店長更新商家介紹', type: 'task', arg: { title: 'Google 商家介紹加入「牛腱軟嫩、湯可續」', area: 'manager', sop: 'MKT-01', due: D.now + 180 } } });
      add({ p: 20, views: ['ops', 'home'], lvl: 'info', title: `今天人力成本 ${OS.money(D.laborToday)}`, body: `排了 ${D.today.length} 個班。調整班表時，工作台、營運總覽的人力成本和出餐預估會一起更新。`, act: { label: '看排班', type: 'goto', arg: 'ops' } });
      add({ p: 15, views: ['knowledge'], lvl: 'info', title: `今天被問了 ${st.asked} 次`, body: '查不到答案的問題會變成「補充 SOP」任務交給店長，知識庫越用越完整。', act: { label: '看文件', type: 'goto', arg: 'knowledge' } });
    }
    if (mgr) {
      const top = st.staff.slice().sort((a, b) => D.weekHours[b.id] - D.weekHours[a.id])[0];
      add({ p: 18, views: ['ops'], lvl: D.weekHours[top.id] > 48 ? 'mid' : 'info', title: `本週工時最多：${top.name} ${D.weekHours[top.id]} 小時`, body: `班表時數含休息。正常工時每週 40 小時，加班每月上限 46 小時；超過的班改排給兼職，系統會同步算人力成本。`, act: { label: '看排班規則', type: 'sop', arg: 'HR-01' } });
    }
    add({ p: 12, views: ['knowledge', 'home'], lvl: 'info', title: '總部更新：開店 SOP v3.2', body: '新增開店前朝會與冷藏溫度一天記錄兩次，5 天後稽核以新版為準。', act: { label: '打開 SOP-01', type: 'sop', arg: 'SOP-01' } });
    if (!mgr) add({ p: 40, views: ['ops'], lvl: 'info', title: '要換班先找好代班', body: '在你的班上按「申請換班」，選代班同事；店長核准後兩個人的班表會一起更新（HR-01）。', act: { label: '看換班規則', type: 'sop', arg: 'HR-01' } });
    add({ p: 5, views: ['flow'], lvl: 'info', title: '按「+1 小時」看聯動', body: '模擬營業會產生訂單、扣庫存、算出餐時間，必要時跳出評論；右上角的聯動紀錄會寫下每一步。', act: { label: '模擬 1 小時', type: 'advance', arg: 60 } });
    add({ p: 4, views: ['flow'], lvl: 'info', title: '切換角色看權限', body: '員工、店長、老闆看到的選單和數字不一樣，同一份資料。', act: { label: '切到員工', type: 'role', arg: 'staff' } });
    add({ p: 3, views: ['flow', 'knowledge', 'ops'], lvl: 'info', title: '每個任務都連到 SOP', body: '任務右邊的文件代號點下去就是做法，新人不用翻資料夾。', act: { label: '看工作台', type: 'goto', arg: 'home' } });
    add({ p: 2, views: ['reviews', 'sales', 'overview', 'trends'], lvl: 'info', title: '資料是示範情境', body: '接上 POS、外送平台與 Google 商家後，這些建議會依真實資料產生。', act: { label: '看營運流程', type: 'goto', arg: 'flow' } });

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
      const sh = { id: `sh${st.seq.shift}`, sid: a.sid, d: a.d == null ? st.dow : a.d, s: a.s, e: a.e, late: 0 };
      st.shifts.push(sh);
      if (sh.d === st.dow && sh.s <= st.clock) st.att[sh.id] = Math.floor(st.clock);
      const D1 = OS.derive(st);
      const chain = [`${s.name} 週${OS.WEEK[sh.d]} ${OS.hm(sh.s)}–${OS.hm(sh.e)}`];
      if (sh.d === st.dow) {
        D1.hours.forEach((x, k) => { if (x.sched !== D0.hours[k].sched && x.h * 60 + 60 > st.clock) chain.push(`${x.h}:00 人力 ${D0.hours[k].sched} → ${x.sched} 人（需要 ${x.need}）`); });
        const g = D1.hours.find((x, k) => D0.hours[k].short > 0 && x.short < D0.hours[k].short);
        if (g) chain.push(`預估出餐 ${Math.round(OS.estWait(g.need, g.sched - 1))} → ${Math.round(OS.estWait(g.need, g.sched))} 分鐘`);
      }
      chain.push(`人力成本 +${OS.money(((sh.e - sh.s) / 60) * s.wage)}`);
      log(st, 'shift', `${OS.actor(st)}加排班：${s.name}`, chain.slice(0, 6));
      return `已排 ${s.name} ${OS.hm(sh.s)}–${OS.hm(sh.e)}`;
    },
    editShift(st, a) {
      const sh = st.shifts.find((x) => x.id === a.id);
      const s = staffOf(st, sh.sid);
      const old = `${OS.hm(sh.s)}–${OS.hm(sh.e)}`;
      if (a.remove) {
        st.shifts = st.shifts.filter((x) => x.id !== a.id);
        log(st, 'shift', `${OS.actor(st)}刪除班：${s.name} 週${OS.WEEK[sh.d]} ${old}`, [`人力成本 -${OS.money(((sh.e - sh.s) / 60) * s.wage)}`, '各時段人力與出餐預估已重算']);
        return `已刪除 ${s.name} 的班`;
      }
      const diff = ((a.e - a.s) - (sh.e - sh.s)) / 60;
      sh.s = a.s; sh.e = a.e;
      log(st, 'shift', `${OS.actor(st)}調整班：${s.name} 週${OS.WEEK[sh.d]}`, [`${old} → ${OS.hm(sh.s)}–${OS.hm(sh.e)}`, `人力成本 ${diff >= 0 ? '+' : '-'}${OS.money(Math.abs(diff) * s.wage)}`, '各時段人力與出餐預估已重算']);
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
      log(st, 'task', `${OS.actor(st)}交代任務`, [a.title, `指派給${S.areas[a.area]}，${OS.hm(a.due)} 前`, `附上做法 ${a.sop}`]);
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
      log(st, 'shift', `${staffOf(st, sh.sid).name} 申請換班`, [`週${OS.WEEK[sh.d]} ${OS.hm(sh.s)}–${OS.hm(sh.e)} → ${staffOf(st, a.to).name} 代班`, '店長工作台：待核准 +1']);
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
        const diff = ((sh.e - sh.s) / 60) * (to.wage - from.wage);
        log(st, 'shift', `${OS.actor(st)}核准換班`, [`週${OS.WEEK[sh.d]} ${OS.hm(sh.s)}–${OS.hm(sh.e)}：${from.name} → ${to.name}`, `人力成本 ${diff >= 0 ? '+' : '-'}${OS.money(Math.abs(diff))}`, `${to.name} 的班表已更新`]);
      } else log(st, 'shift', `${OS.actor(st)}退回換班申請`, ['原班表不變']);
      return a.ok ? '已核准，班表更新' : '已退回';
    },
    reprice(st, a) {
      const m = st.menu.find((x) => x.id === a.id);
      const c = bomCost(st, m);
      const old = m.price;
      m.price += a.delta;
      st.priceLog.push({ id: m.id, from: old, to: m.price, t: Math.floor(st.clock) });
      log(st, 'price', `${OS.actor(st)}調整售價：${m.name}`, [`NT$${old} → NT$${m.price}`, `食材成本率 ${OS.pct(c / old, 1)} → ${OS.pct(c / m.price, 1)}`, '之後的訂單用新價格計算', 'POS、外送平台菜單需同步更新']);
      return `${m.name} 調整為 NT$${m.price}`;
    },
    campaign(st, a) {
      st.events.push({ d: a.d, title: a.title, type: 'promo' });
      st.seq.task += 1;
      st.tasks.push({ id: `t${st.seq.task}`, phase: 'mid', title: `準備檔期：${a.title}`, due: Math.min(OS.END, st.clock + 180), area: 'manager', sop: 'MKT-01', done: false, src: 'ai' });
      log(st, 'campaign', `${OS.actor(st)}建立行銷檔期`, [a.title, `排進行事曆 ${a.d} 天後`, '店長任務：準備菜單照片與平台上架', '檔期後回看番茄牛肉麵銷售占比']);
      return '已排進行事曆';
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
  OS.answer = function answer(q) {
    const text = String(q || '').toLowerCase().trim();
    if (!text) return { doc: null, steps: [] };
    let best = null;
    let bestScore = 0;
    S.docs.forEach((d) => {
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
