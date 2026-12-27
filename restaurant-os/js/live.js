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
  const pad4 = (m) => String(m || 0).padStart(4, '0');
  const plain = (x) => Array.from(String(x == null ? '' : x)).map((ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? ' ' : ch)).join('').trim();
  const txt = (x, max) => Array.from(plain(x)).slice(0, max || 40).join('');
  class Oops extends Error {}
  L.Oops = Oops;
  L.txt = txt;
  const no = (msg) => { throw new Oops(msg); };

  L.RANK = { staff: 1, manager: 2, owner: 3 };
  L.ROLE = { staff: '員工', manager: '店長', owner: '老闆' };
  L.AREA = { owner: '老闆', manager: '管理', kitchen: '廚房', floor: '外場' };
  // 支出類別：臨時採購算進食材成本，其他算進「其他支出」；房租這類每月固定的在財務頁設定
  L.EXP = { food: '臨時採購（食材）', util: '水電瓦斯', supply: '耗材包材', repair: '維修設備', mkt: '行銷廣告', comp: '客訴補償', wage: '薪資補發（特休折算等）', misc: '雜支' };
  // 客訴：管道、類別、嚴重度、處理方式、原因；期限（分鐘）：嚴重 12 小時、一般 24 小時、輕微 72 小時內結案
  L.CMP_CH = { floor: '現場', phone: '電話', deliv: '外送平台', review: '網路評論', line: 'LINE／訊息', other: '其他' };
  L.CMP_CAT = { food: '餐點品質', slow: '出餐太慢', service: '服務態度', clean: '環境衛生', order: '送錯／漏餐', deliv: '外送包裝', bill: '價格帳務', other: '其他' };
  L.CMP_LVL = { high: '嚴重', mid: '一般', low: '輕微' };
  L.CMP_DUE = { high: 12 * 60, mid: 24 * 60, low: 72 * 60 };
  L.CMP_FIX = { sorry: '道歉說明', remake: '重做／補餐', refund: '退款', coupon: '折價券', treat: '招待', none: '不需補償' };
  L.CMP_CAUSE = { staff: '人手不足', flow: '出餐流程', food: '食材品質', care: '員工疏失', platform: '外送平台', cust: '顧客誤會', other: '其他' };
  L.KEEP_DAYS = 120;

  /* ---------- 時間：一律用台灣時間（UTC+8），伺服器在哪個時區都一樣 ----------
     營業日：到凌晨 4:00（L.CUT）才算新的一天，所以週五晚上的班做到週六 01:30、週六 00:20 才日結，都算週五。
     clock() 回傳 { ts, date 營業日, min 從營業日 0 點算起的分鐘, dow 營業日星期幾 }：
     週六 00:20 → date 週五、min 1460（24×60＋20）；min 的範圍是 240 到 1680。OS.hm 照樣寫成 00:20。 */
  L.CUT = 240;
  // offset：試用模式把「現在」移到別的時間（毫秒）；正式營運一直是 0
  L.offset = 0;
  L.clock = (ts) => {
    const t = ts == null ? Date.now() + L.offset : ts;
    const d = new Date(t + 8 * 3600e3 - L.CUT * 60e3);
    return { ts: t, date: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`, min: d.getUTCHours() * 60 + d.getUTCMinutes() + L.CUT, dow: (d.getUTCDay() + 6) % 7 };
  };
  // 一天裡的時刻（0–1439，例如畫面上選的 02:00）換成營業日的分鐘：換日以前的算這個營業日的尾巴（26:00）
  L.dayMin = (m) => (m < L.CUT ? m + 1440 : m);
  const parts = (date) => date.split('-').map(Number);
  // 日期計算很常用（每個動作、每次畫面都會算幾千次）：算過的記起來，最多留 4,000 筆
  const memo = (fn) => { const m = new Map(); return (a, b) => { const k = b === undefined ? a : `${a}|${b}`; let v = m.get(k); if (v === undefined) { v = fn(a, b); if (m.size >= 4000) m.clear(); m.set(k, v); } return v; }; };
  L.addDays = memo((date, n) => { const [y, m, d] = parts(date); const x = new Date(Date.UTC(y, m - 1, d + n)); return `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}`; });
  L.dowOf = memo((date) => { const [y, m, d] = parts(date); return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; });
  L.monday = (date) => L.addDays(date, -L.dowOf(date));
  L.md = (date) => `${+date.slice(5, 7)}/${+date.slice(8, 10)}`;
  L.dayLabel = (date) => `${L.md(date)}（${OS.WEEK[L.dowOf(date)]}）`;
  L.dim = (date) => { const [y, m] = parts(date); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
  L.isDate = (x) => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x);
  // 叫貨單幾點到：換算成「今天 0 點起算的分鐘」（昨天叫、明天到的都對得上）
  L.due = (p, now) => p.eta - Math.round((Date.parse(now.date) - Date.parse(p.date)) / 864e5) * 1440;
  // 絕對分鐘（跨日比較期限用）
  L.absMin = (date, t) => Math.round(Date.parse(`${date}T00:00:00Z`) / 60000) + t;
  L.fromAbs = (x) => { const d = Math.floor(x / 1440); return { date: L.addDays('1970-01-01', d), t: x - d * 1440 }; };
  L.leftText = (left) => (left < 0 ? `超過 ${left > -60 ? `${-left} 分鐘` : `${Math.round(-left / 60)} 小時`}` : left < 60 ? `剩 ${left} 分鐘` : `剩 ${Math.round(left / 60)} 小時`);
  // 這個營業日內（到凌晨 4:00 換日前）寫幾點到；之後寫明天或日期
  L.dueText = (p, now) => { const m = L.due(p, now); return m <= now.min ? '預計已到' : m < 1440 + L.CUT ? `預計 ${OS.hmd(m)} 到` : m < 2880 + L.CUT ? '預計明天到' : `預計 ${L.md(L.addDays(now.date, Math.floor((m - L.CUT) / 1440)))} 到`; };

  /* ---------- 建立門市 ---------- */
  // o: { store, ownerName, ownerPin（已雜湊）, sample, samplePins（每位範例員工一組，已雜湊；舊的寫法 samplePin 是大家同一組） }
  L.SAMPLE_N = S.staff.length; // 範例員工幾位（伺服器照這個數產生臨時 PIN）
  L.create = function create(o, ts) {
    const now = L.clock(ts);
    const st = {
      v: 1, rev: 1, created: now.date,
      store: { name: txt(o.store, 24) || '我的餐廳', target: 52000, capacity: S.capacity, base: 240, open: OS.OPEN, close: OS.END },
      staff: [{ id: 'u1', name: txt(o.ownerName, 12) || '老闆', title: '老闆', area: 'owner', role: 'owner', wage: 0, ft: true, pin: o.ownerPin, tv: 1, active: true }],
      avail: {}, shifts: [], pub: {}, leaves: [], swaps: [], att: [],
      tasks: S.tasks.map(({ id, phase, title, due, area, sop }) => ({ id, phase, title, due, area, sop })),
      done: {}, ing: [], pos: [], counts: [], sales: {}, notes: [], docs: clone(S.docs), qa: [], msgs: [], log: [],
      exp: [], fin: { fixed: [], deliv: 0.3 }, adv: {}, cmp: [],
      seq: { u: 1, shift: 0, swap: 0, leave: 0, att: 0, po: 0, count: 0, note: 0, msg: 0, log: 0, task: 100, doc: 0, ing: 0, qa: 0, exp: 0, cmp: 0 },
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
      if (S.menu) st.menu = S.menu.map((m) => ({ ...m, rec: { ...m.rec } }));
      st.seq.ing = st.ing.length;
    }
    log(st, now, null, `建立門市「${st.store.name}」`, [o.sample ? `已載入範例員工、食材與 SOP（${o.samplePins ? '每位範例員工一組臨時 PIN' : '範例 PIN 都一樣'}，請每個人登入後改掉）` : '從空白開始：先到「員工」新增人員']);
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
  // 總部公告（加盟連鎖）：發到門市的公告欄，全員通知；by 'hq' 顯示成「總部」
  L.hqNote = (st, ts, title, body) => {
    const now = L.clock(ts);
    const t = txt(title, 30);
    if (!t) throw new L.Oops('請填標題');
    st.seq.note += 1;
    st.notes.unshift({ id: `n${st.seq.note}`, date: now.date, title: t, body: txt(body, 300), by: 'hq', read: [] });
    if (st.notes.length > 50) st.notes.length = 50;
    notify(st, now, 'all', `【總部公告】${t}`);
    log(st, now, '總部', '總部發布公告', [t, '通知全體']);
    st.rev = (st.rev || 0) + 1;
  };
  L.msgFor = (st, sid) => {
    const me = staffOf(st, sid);
    if (!me) return [];
    // 給個人的通知只有本人看得到；給組別的，店長和老闆也看得到；給店長的，老闆也看得到
    const r = rankOf(st, sid);
    return st.msgs.filter((m) => m.to === 'all' || m.to === sid || m.to === me.area
      || (r >= 2 && ['manager', 'kitchen', 'floor'].includes(m.to)) || (r >= 3 && m.to === 'owner'));
  };

  /* ---------- 預估：依同星期的實際日結學習，沒有資料時用基準單量 ----------
     國定假日（含補假）的生意跟平常不一樣：不拿來當平常日子的參考（skip 列出跳過的日子）。
     要估的那天是假日的話，看過去假日（120 天內最近 3 個有日結的）「實際單數 ÷ 那天平常的預估」，平均起來當假日係數乘上去；
     還沒有過去假日的資料就先照平常估（holi.f ＝ null），數字說明會提醒店長自己調。 */
  const P = (() => { const tot = sum(OS.HOURS, (h) => S.forecast[h]); const o = {}; OS.HOURS.forEach((h) => { o[h] = S.forecast[h] / tot; }); return o; })();
  const avgWF = sum(Sch.WF) / 7;
  const normalFc = (st, date) => {
    const d = L.dowOf(date);
    const hist = []; // 用到的日子：{ date, orders }，數字說明會列出來
    const skip = [];
    for (let k = 1; k <= 8 && hist.length < 4; k += 1) {
      const day = L.addDays(date, -7 * k);
      const x = st.sales[day];
      if (x && x.orders) { if (OS.HOLI[day]) skip.push(day); else hist.push({ date: day, orders: x.orders }); }
    }
    if (hist.length) return { n: Math.round(sum(hist, (x) => x.orders) / hist.length), src: `近 ${hist.length} 週同星期平均`, hist, skip };
    const wf = Sch.WF[d] / avgWF;
    return { n: Math.round(st.store.base * wf), src: '基準單量（還沒有日結資料）', hist, skip, base: st.store.base, wf };
  };
  L.HOLI_LOOK = 120;
  L.holiFactor = (st, date) => {
    const past = [];
    for (let k = 1; k <= L.HOLI_LOOK && past.length < 3; k += 1) {
      const day = L.addDays(date, -k);
      const x = OS.HOLI[day] && st.sales[day];
      if (x && x.orders) { const norm = normalFc(st, day); if (norm.hist.length) past.push({ date: day, name: OS.HOLI[day][0], orders: x.orders, norm: norm.n }); }
    }
    if (!past.length) return { f: null, past };
    const f = sum(past, (x) => x.orders / x.norm) / past.length;
    return { f: Math.round(Math.min(1.6, Math.max(0.5, f)) * 100) / 100, past };
  };
  L.dayForecast = (st, date) => {
    const r = normalFc(st, date);
    const h = OS.HOLI[date];
    if (!h) return r;
    const hf = L.holiFactor(st, date);
    const holi = { name: h[0], obs: h[1] || '', f: hf.f, past: hf.past, n0: r.n };
    if (hf.f == null) return { ...r, holi };
    return { ...r, n: Math.round(r.n * hf.f), src: `${r.src} × 國定假日係數 ${hf.f}`, holi };
  };
  L.hourShare = (h) => P[h] || 0; // 這個小時占一天單量的比例（來客曲線）
  L.hourForecast = (st, date, h) => Math.round(L.dayForecast(st, date).n * P[h]);

  /* ---------- 可上班時段：那一週有填問卷（live-plus.js）就照問卷，沒有就用平常登記的 ---------- */
  L.availFor = (st, mon) => {
    const sv = st.survey && st.survey[mon];
    if (!sv) return st.avail;
    const o = { ...st.avail };
    Object.keys(sv.ans || {}).forEach((sid) => { o[sid] = sv.ans[sid].d; });
    return o;
  };
  L.capFor = (st, mon) => {
    const sv = st.survey && st.survey[mon];
    const o = {};
    if (sv) Object.keys(sv.ans || {}).forEach((sid) => { if (sv.ans[sid].max) o[sid] = sv.ans[sid].max; });
    return o;
  };
  // 問卷填的「這週想多排（1）／少排一點（-1）」
  L.wantFor = (st, mon) => {
    const sv = st.survey && st.survey[mon];
    const o = {};
    if (sv) Object.keys(sv.ans || {}).forEach((sid) => { if (sv.ans[sid].want) o[sid] = sv.ans[sid].want; });
    return o;
  };
  L.avOn = (st, sid, date) => (L.availFor(st, L.monday(date))[sid] || [])[L.dowOf(date)] || 'all';
  L.okOn = (st, sid, date, s, e) => OS.availOk(L.availFor(st, L.monday(date)), sid, L.dowOf(date), s, e);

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
    const actor = staffOf(st, me);
    return {
      staff: L.crew(st), avail: st.avail, availW: [L.availFor(st, mon0), L.availFor(st, dates[1][0])], capW: [L.capFor(st, mon0), L.capFor(st, dates[1][0])], wantW: [L.wantFor(st, mon0), L.wantFor(st, dates[1][0])], shifts, leaves, swaps: st.swaps, seq: st.seq, log: [], msgs: [],
      dow: now.dow, clock: now.min, role: 'staff', me, actorName: actor ? actor.name : '',
      pubW: [!!st.pub[mon0], !!st.pub[L.addDays(mon0, 7)]], mon0, dates,
      fcFn: (w, d, h) => L.hourForecast(st, dates[w][d], h),
    };
  };
  // 把 schedule.js 在週視圖上做的改變寫回正式資料
  L.writeBack = (st, v, now) => writeBack(st, v, now); // eslint-disable-line no-use-before-define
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
  /* 一筆打卡的有薪工時：平常照班長扣休息（OS.workH：超過 4 小時扣 30 分鐘、超過 8.5 小時扣 1 小時）；
     員工標「沒休到」（a.nb）的，休息時間沒有真的休，整段都算工時（勞基法第 35 條：休息要實際休到才不算工時） */
  L.attH = (a, now) => (a.nb ? L.workMin(a, now) / 60 : OS.workH({ s: 0, e: L.workMin(a, now) }));
  /* 一筆打卡的薪資：有薪工時 × 時薪。國定假日上班工資加倍（勞基法第 39 條）：8 小時內多給一倍，超過的照加班。
     h 有薪工時、hol 國定假日多給的時數、cost 人力成本 */
  L.attPay = (st, a, now) => {
    const s = staffOf(st, a.sid);
    const h = L.attH(a, now);
    const hol = OS.holiPay(a.date) ? Math.min(8, h) : 0;
    const wage = s ? s.wage : 0;
    return { h, hol, wage, cost: (h + hol) * wage };
  };
  L.attCost = (st, a, now) => L.attPay(st, a, now).cost;

  // 庫存：每項的在途、狀態、建議叫貨量、最近用量和預估剩量（只看資料，不看時間；盤點和照建議叫貨也直接用，不用整份 derive）
  L.invOf = (st) => st.ing.map((i) => {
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

  L.derive = function derive(st, me, ts) {
    const now = L.clock(ts);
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
    // 員工拿到的資料只有自己的打卡，別人只有「今天誰在班」（st.duty）：只有名字，沒有幾點上班、有沒有遲到
    if (st.duty) st.duty.forEach((sid) => { if (!D.onDuty.some((a) => a.sid === sid)) D.onDuty.push({ sid, duty: true }); });
    D.myOpen = D.onDuty.find((a) => a.sid === me && !a.duty) || null;
    D.myToday = D.today.filter((x) => x.sid === me);
    // 這個班的打卡：打卡時對到的班；沒對到班的，看同一個人還在上班的那筆（一天兩個班也分得開）
    D.attOf = (sh) => D.attToday.find((a) => a.shift === sh.id) || D.attToday.find((a) => a.sid === sh.sid && !a.shift && a.in < sh.e);
    // 誰還沒打卡：只有店長和老闆算（員工看不到別人的打卡，算了也不準）
    D.late = rankOf(st, me) < 2 ? [] : D.today.filter((sh) => sh.s + 5 < now.min && sh.e > now.min && !D.attOf(sh) && !D.attToday.some((a) => a.sid === sh.sid && a.out == null));
    D.forgot = st.att.filter((a) => a.out == null && a.date < now.date);
    const dn = st.done[now.date] || {};
    // 「補充 SOP」：還沒做完的每天都在（不管哪天建的）
    D.tasks = st.tasks.filter((t) => !t.date || t.date === now.date || (t.kind === 'sopq' && !taskDone(st, t.id))).map((t) => { const due = L.dayMin(t.due); return { ...t, due, done: dn[t.id] || null, overdue: !dn[t.id] && due < now.min }; }).sort((a, b) => a.due - b.due);
    D.myTasks = D.mgr ? D.tasks : D.tasks.filter((t) => t.area === (D.me && D.me.area) || t.area === 'all');
    D.inv = L.invOf(st);
    D.pendingLeaves = st.leaves.filter((l) => l.st === 'pending');
    D.pendingSwaps = st.swaps.filter((s) => s.st === 'pending');
    D.closed = !!st.sales[now.date];
    D.month = L.month(st, now);
    D.fin = D.mgr ? L.fin(st, now, D.month) : null;
    D.cmp = L.cmpStats(st, now, D);
    D.msgs = L.msgFor(st, me);
    // Google 評論（live-reviews.js）：評分、待回覆、公關風險
    D.rev = L.revStats ? L.revStats(st, now, D) : null;
    D.alerts = alerts(st, D);
    // 建議（live-advice.js，只在網頁和測試載入；伺服器不需要）
    D.advice = L.advice && D.mgr ? L.advice(st, D) : null;
    // 加盟連鎖的門市：總部對帳單、巡店改善、總部更新的 SOP（live-chain-ops.js）
    D.hq = st.hq && L.hqOps ? L.hqOps(st, D) : null;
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
    const po = sum(st.pos.filter((p) => p.date.startsWith(pre)), (p) => p.cost);
    const buy = sum((st.exp || []).filter((e) => e.cat === 'food' && e.date.startsWith(pre)), (e) => e.amt); // 臨時採購
    const food = po + buy;
    const loss = sum(st.counts.filter((c) => c.date.startsWith(pre)), (c) => c.lossCost || 0);
    const target = st.store.target * dim;
    const proj = days.length ? (rev / days.length) * dim : 0;
    const lateN = att.filter((a) => a.late > 5).length;
    const perDay = [];
    for (let i = 1; i <= dim; i += 1) { const d = `${pre}-${pad(i)}`; perDay.push({ date: d, rev: st.sales[d] ? st.sales[d].rev : null, future: d > now.date }); }
    const hours = {};
    att.forEach((a) => { hours[a.sid] = (hours[a.sid] || 0) + L.attH(a, now); });
    return { pre, dim, days, rev, orders, labor, food, po, buy, loss, target, proj, lateN, perDay, hours, avgTicket: orders ? rev / orders : 0 };
  };

  // 某個月（'YYYY-MM'）的月結與損益：本月用現在的時間，過去的月份用那個月的最後一天
  L.finOf = function finOf(st, now, pre) {
    const n = !pre || pre >= now.date.slice(0, 7) ? now : { ...now, date: `${pre}-${pad(L.dim(`${pre}-01`))}`, min: 1440 + L.CUT };
    const M = L.month(st, n);
    return { M, F: L.fin(st, n, M, n !== now), past: n !== now };
  };
  L.feeName = (F) => (F && F.royalty ? '抽成＋權利金' : '外送抽成');
  L.prevMonth = (date) => { const [y, m] = parts(date); return m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`; };
  /* ---------- 財務：本月損益（到目前、月底預估）、損益兩平、每日損益、供應商 ---------- */
  // 營收 − 食材（叫貨＋臨時採購）− 人力（打卡）− 外送平台抽成 − 其他支出 − 固定成本（依已日結天數攤提）＝ 淨利
  L.fin = function fin(st, now, M, past) {
    const F = st.fin || { fixed: [], deliv: 0.3 };
    const exp = (st.exp || []).filter((e) => e.date.startsWith(M.pre)).sort((a, b) => b.date.localeCompare(a.date) || (b.at || 0) - (a.at || 0) || num(String(b.id).slice(1)) - num(String(a.id).slice(1)));
    const byCat = {};
    exp.forEach((e) => { byCat[e.cat] = (byCat[e.cat] || 0) + e.amt; });
    const other = sum(exp.filter((e) => e.cat !== 'food'), (e) => e.amt);
    const rate = Math.min(0.6, Math.max(0, num(F.deliv, 0)));
    const delivRev = sum(M.days, (d) => (st.sales[d].ch || [])[2] || 0);
    // 加盟店：權利金＋行銷基金照營收收（總部設定），跟外送抽成一樣是「跟著營收變動的成本」
    const roy = F.roy ? { pct: Math.max(0, num(F.roy.pct, 0)), mkt: Math.max(0, num(F.roy.mkt, 0)) } : null;
    const royRate = roy ? roy.pct + roy.mkt : 0;
    const royalty = Math.round(M.rev * royRate);
    const delivFee = Math.round(delivRev * rate);
    const fee = delivFee + royalty;
    const fixedM = sum(F.fixed || [], (f) => f.amt);
    const n = M.days.length;
    const fixed = Math.round((fixedM * n) / M.dim);
    const sv = M.food + M.labor + fee; // 跟著營收變動的成本
    const varCost = sv + other;
    const net = M.rev - varCost - fixed;
    const k = n ? M.dim / n : 0;
    // 其他支出（水電、耗材、維修）不跟營收等比例：用上個月的金額估，本月已經超過就用實際
    const prevOther = sum((st.exp || []).filter((e) => e.cat !== 'food' && e.date.startsWith(L.prevMonth(`${M.pre}-01`))), (e) => e.amt);
    const otherM = past ? other : prevOther ? Math.max(other, prevOther) : Math.round(other * k);
    const vr = M.rev ? sv / M.rev : null; // 變動成本率
    const projNet = n ? Math.round(M.proj * (1 - vr) - otherM - fixedM) : null;
    const be = vr != null && vr < 1 ? Math.round((fixedM + otherM) / (1 - vr)) : null; // 一個月要做到多少營收才不虧
    const fx = fixedM / M.dim;
    // 每日損益；有成本、還沒日結的日子（通常是今天）也列出來，營收等日結後才加進來
    const costDays = new Set([...M.days, ...st.pos.filter((p) => p.date.startsWith(M.pre)).map((p) => p.date), ...exp.map((e) => e.date),
      ...st.att.filter((a) => a.date.startsWith(M.pre)).map((a) => a.date)].filter((d) => d <= now.date));
    const days = [...costDays].sort().reverse().map((d) => {
      const s = st.sales[d];
      const food = sum(st.pos.filter((p) => p.date === d), (p) => p.cost) + sum(exp.filter((e) => e.date === d && e.cat === 'food'), (e) => e.amt);
      const labor = sum(st.att.filter((a) => a.date === d), (a) => L.attCost(st, a, now));
      const o = sum(exp.filter((e) => e.date === d && e.cat !== 'food'), (e) => e.amt);
      if (!s) return { date: d, rev: null, food, labor, fee: 0, other: o, fixed: 0, net: null, pend: food + labor + o };
      const f = Math.round(((s.ch || [])[2] || 0) * rate) + Math.round(s.rev * royRate);
      return { date: d, rev: s.rev, food, labor, fee: f, other: o, fixed: fx, net: s.rev - food - labor - f - o - fx };
    });
    const pd = days.filter((d) => d.pend != null);
    const pend = pd.length ? { n: pd.length, dates: pd.map((d) => d.date), food: sum(pd, (d) => d.food), labor: sum(pd, (d) => d.labor), other: sum(pd, (d) => d.other), cost: sum(pd, (d) => d.pend) } : null;
    const sup = {};
    st.pos.filter((p) => p.date.startsWith(M.pre)).forEach((p) => { const x = p.sup || '其他'; sup[x] = sup[x] || { n: 0, cost: 0 }; sup[x].n += 1; sup[x].cost += p.cost; });
    return { exp, byCat, other, prevOther, otherM, rate, delivRev, delivFee, roy, royRate, royalty, fee, fixedM, fixed, sv, varCost, net, projNet, vr, be, beDay: be != null ? be / M.dim : null, days, pend, sup, n, hidden: !!F.hidden, items: F.fixed || [] };
  };

  /* ---------- 客訴：待處理、本月統計、重複的類別 ---------- */
  // 員工只算自己登記的、和指派給自己的（伺服器也只給這些）
  L.cmpStats = function cmpStats(st, now, D) {
    const me = D.me ? D.me.id : null;
    const seqOf = (c) => num(String(c.id).slice(1));
    const all = (st.cmp || []).filter((c) => D.mgr || c.by === me || c.to === me)
      .sort((a, b) => (b.date + pad4(b.t)).localeCompare(a.date + pad4(a.t)) || seqOf(b) - seqOf(a));
    const nowA = L.absMin(now.date, now.min);
    const open = all.filter((c) => c.st !== 'done').map((c) => ({ ...c, left: c.dueAt - nowA, over: c.dueAt < nowA })).sort((a, b) => a.dueAt - b.dueAt);
    const pre = now.date.slice(0, 7);
    const ppre = L.prevMonth(now.date);
    const count = (list, k) => { const o = {}; list.forEach((c) => { o[c[k]] = (o[c[k]] || 0) + 1; }); return o; };
    const ordersOf = (p) => sum(Object.keys(st.sales).filter((d) => d.startsWith(p)), (d) => st.sales[d].orders);
    const m = all.filter((c) => c.date.startsWith(pre));
    const pm = all.filter((c) => c.date.startsWith(ppre));
    // 每千單：只算已經日結的日子（今天的單數還沒進來）
    const orders = ordersOf(pre);
    const pOrders = ordersOf(ppre);
    const mC = m.filter((c) => st.sales[c.date]);
    const closed = all.filter((c) => c.fix && c.fix.date.startsWith(pre));
    const hrs = closed.map((c) => (L.absMin(c.fix.date, c.fix.t) - L.absMin(c.at.date, c.at.t)) / 60);
    const since = L.addDays(now.date, -30);
    const r30 = all.filter((c) => c.date >= since);
    const byHour = {};
    r30.forEach((c) => { const h = Math.floor(c.t / 60); byHour[h] = (byHour[h] || 0) + 1; });
    const compBy = {};
    closed.forEach((c) => { if (c.fix.amt) compBy[c.fix.how] = (compBy[c.fix.how] || 0) + c.fix.amt; });
    return {
      all, open, over: open.filter((c) => c.over), m, pm, n: m.length, pn: pm.length, nC: mC.length,
      orders, pOrders, per1k: orders ? (mC.length / orders) * 1000 : null, pPer1k: pOrders ? (pm.length / pOrders) * 1000 : null,
      byCat: count(m, 'cat'), pByCat: count(pm, 'cat'), byCh: count(m, 'ch'), byHour, r30,
      repeat: Object.entries(count(r30, 'cat')).filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]).map(([cat, n]) => ({ cat, n, list: r30.filter((c) => c.cat === cat) })),
      closed, avgH: hrs.length ? sum(hrs) / hrs.length : null, onTime: closed.filter((c) => L.absMin(c.fix.date, c.fix.t) <= c.dueAt).length,
      comp: sum(closed, (c) => c.fix.amt), compBy, refund: compBy.refund || 0,
      mine: all.filter((c) => c.by === me), toMe: open.filter((c) => c.to === me),
    };
  };
  const cut = (x, n) => (Array.from(x).length > n ? `${Array.from(x).slice(0, n).join('')}…` : x);
  L.cmpCut = cut;

  function alerts(st, D) {
    const A = [];
    // why＝[key, arg]：點開看這一項怎麼來的（live-why.js）
    const add = (lvl, view, text, sub, min, why) => { if (D.rank >= (min || 1)) A.push({ lvl, view, text, sub, why: why || null }); };
    D.late.forEach((sh) => add('high', 'today', `${staffOf(st, sh.sid).name} ${OS.hm(sh.s)} 的班還沒打卡`, `已過 ${D.now.min - sh.s} 分鐘`, 2, ['shift', sh.id]));
    D.forgot.forEach((a) => add('mid', 'team', `${staffOf(st, a.sid).name} ${L.md(a.date)} 忘記打卡下班`, '請店長補登下班時間', 2, ['attRec', a.id]));
    const shortNow = D.cov.filter((c) => c.short > 0 && c.h * 60 + 60 > D.now.min);
    if (shortNow.length) {
      const runs = [];
      shortNow.forEach((c) => { const r = runs[runs.length - 1]; if (r && r[1] === c.h) r[1] = c.h + 1; else runs.push([c.h, c.h + 1]); });
      const none = !D.cov.some((c) => c.sched > 0);
      add('mid', 'schedule', none ? '今天還沒有排班' : `今天 ${runs.map(([a, b]) => `${a}:00–${b}:00`).join('、')} 人力不足`, `預估 ${D.fc.n} 單，缺 ${shortNow.reduce((n, c) => n + c.short, 0)} 人時（${D.fc.src}）`, 2, ['cov', `${D.now.date}|${shortNow[0].h}`]);
    }
    // 低庫存：店長、老闆和廚房看得到（外場不用管叫貨）
    if (D.rank >= 2 || (D.me && D.me.area === 'kitchen')) D.inv.filter((i) => i.status === 'out' || i.status === 'low').forEach((i) => add(i.status === 'out' ? 'high' : 'mid', 'stock', `${i.name} ${i.status === 'out' ? '沒了' : '低於安全量'}`, `剩 ${OS.qty(Math.max(0, i.stock), i.unit)}${i.inQty ? `，在途 ${OS.qty(i.inQty, i.unit)}` : ''}`, 1, ['ing', i.id]));
    D.inv.filter((i) => i.odd).forEach((i) => add('mid', 'stock', `${i.name} 用量比平常多`, `上次 ${OS.qty(i.last, i.unit)}，平均 ${OS.qty(i.avg, i.unit)}`, 2, ['ing', i.id]));
    D.pendingLeaves.forEach((l) => add('info', 'schedule', `${staffOf(st, l.sid).name} 申請 ${L.dayLabel(l.date)} ${l.kind && L.lvName ? L.lvName(l) : '請假'}`, '等待核准', 2, ['leave', l.id]));
    D.pendingSwaps.forEach((s) => { const block = D.rank >= 2 && D.me ? L.swapBlock(st, D.now, D.me.id, s) : ''; add(block ? 'mid' : 'info', 'schedule', `${staffOf(st, s.from).name} 想換班給 ${staffOf(st, s.to).name}`, block ? `${block}，請退回` : '等待核准', 2, ['swap', s.id]); });
    // 客訴：店長看逾時、嚴重、待處理；員工看指派給自己的
    const C = D.cmp;
    if (D.mgr) {
      if (C.over.length) add('high', 'cmp', `${C.over.length} 件客訴超過期限還沒結案`, C.over.slice(0, 2).map((c) => `${L.CMP_CAT[c.cat]}（${L.md(c.date)}，${L.leftText(c.left)}）`).join('、'), 2, ['cmpOpen']);
      const fresh = C.open.filter((c) => !c.over);
      fresh.filter((c) => c.lvl === 'high').forEach((c) => add('high', 'cmp', `嚴重客訴：${L.CMP_CAT[c.cat]}`, `${cut(c.text, 18)}・${L.leftText(c.left)}`, 2, ['cmpItem', c.id]));
      const rest = fresh.filter((c) => c.lvl !== 'high');
      if (rest.length) add('mid', 'cmp', `${rest.length} 件客訴待處理`, `${L.CMP_CAT[rest[0].cat]}：${cut(rest[0].text, 14)}・${L.leftText(rest[0].left)}`, 2, ['cmpOpen']);
    } else C.toMe.forEach((c) => add('mid', 'cmp', `指派給你的客訴：${L.CMP_CAT[c.cat]}`, `${cut(c.text, 18)}・${L.leftText(c.left)}`, 1, ['cmpItem', c.id]));
    if (L.revAlerts) L.revAlerts(st, D, add);
    if (L.staffAlerts) L.staffAlerts(st, D, add);
    const od = D.myTasks.filter((t) => t.overdue);
    if (od.length) add('mid', 'today', `${od.length} 項任務逾時`, od.slice(0, 2).map((t) => t.title).join('、'), 1, ['tasks']);
    if (!D.closed && D.now.min >= (st.store.close || OS.END) - 30) add('mid', 'sales', '今天還沒日結', '打烊後輸入營收與單數，報表與預估才會準', 2, ['closeDue']);
    // 財務（只有老闆）：照目前速度會虧、還沒設定固定成本
    const F = D.fin;
    if (F && D.rank >= 3 && F.projNet != null && F.projNet < 0) add('high', 'finance', `照目前的速度，本月會虧 ${OS.money(-F.projNet)}`, F.beDay ? `每天要做到 ${OS.money(F.beDay)} 才不虧，現在平均 ${OS.money(D.month.rev / F.n)}` : '看財務頁哪一項成本偏高', 3, ['plProj']);
    if (F && D.rank >= 3 && !F.items.length && D.month.days.length >= 3) add('info', 'finance', '還沒設定房租等固定成本', '到「財務」填好，淨利和損益兩平才算得準', 3, ['fixedM']);
    const nextPub = st.pub[L.addDays(D.mon0, 7)];
    if (!nextPub && D.now.dow >= 3) add('mid', 'schedule', '下週班表還沒發布', '依 HR-01，班表每週四公布', 2, ['pubDue']);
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
    // 打卡：一天兩個班就分兩段打；沒排班的員工也可以臨時打卡（老闆沒排班就不顯示）
    const clockSteps = (first) => {
      if (!sh.length && !att.length && (me.role === 'owner' || !first)) return;
      const open = D.myOpen;
      const nextSh = sh.find((x) => x.e > t && !D.attOf(x)); // 還沒打卡、還沒結束的班
      const list = sh.map((x) => `${OS.hm(x.s)}–${OS.hm(x.e)}`).join('、');
      const done = !!open || (att.length > 0 && !nextSh);
      if (first) {
        const sub = open ? `${OS.hm(open.in)} 已打卡${open.late > 5 ? `・遲到 ${open.late} 分` : ''}`
          : nextSh && att.length ? `第二段班 ${OS.hm(nextSh.s)}–${OS.hm(nextSh.e)}`
            : nextSh ? `班表 ${list}`
              : att.length ? `${att.map((a) => OS.hm(a.in)).join('、')} 已打卡`
                : sh.length ? `班表 ${list}・沒有打卡` : '今天沒有排班・臨時來支援也可以打卡';
        add('in', sh.length ? '上班打卡' : '臨時上班打卡', sub, done, nextSh ? t >= nextSh.s - 30 : sh.length > 0, done ? null : { act: 'clockIn', text: sh.length ? '上班打卡' : '臨時上班打卡' });
        return;
      }
      const cur = open && (sh.find((x) => D.attOf(x) === open) || null);
      const ended = att.length && !open && !nextSh;
      const end = (nextSh || sh[sh.length - 1]);
      add('out', '下班打卡', ended ? `${OS.hm(att[att.length - 1].out)} 下班` : open && !cur ? '臨時支援，做完記得打卡' : `${OS.hm((cur || end).e)} 下班`, !!ended, !!open && (!cur || t >= cur.e - 15), open ? { act: 'clockOut', text: '下班打卡' } : null);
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
    const mgrClose = D.today.some((x) => (staffOf(st, x.sid) || {}).role === 'manager' && x.e >= close - 30);
    const who = me.role !== 'owner' ? '' : mgrClose ? '店長收店・' : '今天店長沒排到打烊，由你做・';
    add('close', '打烊三步', np ? `${who}下一步：${np.text}` : '盤點、日結、叫貨都完成了', !np, t >= close - 60 && (me.role !== 'owner' || !mgrClose || t >= close + 30), np ? np.btn : null, parts);
    clockSteps(false);
    // 店長和老闆的打卡放在最前面和最後面
    const inS = steps.findIndex((s) => s.k === 'in');
    if (inS > 0) steps.unshift(steps.splice(inS, 1)[0]);
    return steps;
  };

  /* ---------- 動作：permission 是最低角色；伺服器在呼叫前也會檢查 ---------- */
  const A = {};
  const PERM = {};
  const def = (name, min, fn) => { A[name] = fn; PERM[name] = min; };
  L.PERM = PERM;
  L.A = A; // 評論轉客訴（live-reviews.js）直接用登記客訴的動作
  // 加盟連鎖（live-chain-ops.js）加門市端的動作用：對帳單確認、巡店改善回報、總部 SOP 已讀
  L.def = def;
  L.notify = notify;
  // 系統寫給店長和老闆的通知（例如猜 PIN 的安全提醒），時間照現在
  L.systemNote = (st, text, ts) => { notify(st, L.clock(ts), 'manager', text); st.rev = (st.rev || 0) + 1; };
  L.logIt = log;

  /* 離線補傳的打卡（live-app.js：沒網路時先記下按的時間，連上網路再送）：a.at 是按下去的時間（毫秒）。
     只收 8 小時內、不晚於伺服器現在的時間；紀錄標「離線補傳」，並通知店長按的時間和收到的時間（勞基法第 30 條：出勤要記到分鐘） */
  L.OFF_MAX = 8 * 3600e3;
  const punchAt = (a, c) => {
    if (a.at == null || a.at === '') return { t: c.now, off: false };
    const at = Math.round(Number(a.at));
    if (!Number.isFinite(at) || at > c.now.ts + 5 * 60e3 || at < c.now.ts - L.OFF_MAX) no('離線打卡的時間超過 8 小時或不對，請找店長補登');
    return { t: L.clock(Math.min(at, c.now.ts)), off: true };
  };
  const offNote = (st, c, t, name, what) => notify(st, c.now, 'manager', `【出勤】${name} 離線時 ${OS.hm(t.min)} ${what}，${OS.hm(c.now.min)} 連上網路補傳`);
  def('clockIn', 'staff', (st, a, c) => {
    const { t, off } = punchAt(a, c);
    const open = st.att.find((x) => x.sid === c.me && x.out == null && x.date === t.date);
    // 補傳時已經在上班（網路斷掉前其實已經送到、或手機送了兩次）：當作收到了，不要報錯
    if (open && off) return `${OS.hm(open.in)} 的上班打卡已經收到了`;
    if (open) no('你已經在上班中');
    if (st.att.filter((x) => x.sid === c.me && x.date === t.date).length >= 6) no('今天已經打了 6 次上班卡，再有需要請店長補登');
    if (off && st.att.some((x) => x.sid === c.me && x.date === t.date && x.out != null && t.min < x.out)) no('這個時間已經有打卡紀錄，請找店長補登');
    const sh = st.shifts.filter((x) => x.sid === c.me && x.date === t.date && !x.draft && x.e > t.min - 30).sort((x, y) => Math.abs(x.s - t.min) - Math.abs(y.s - t.min))[0];
    st.seq.att += 1;
    const late = sh ? Math.max(0, t.min - sh.s) : 0;
    st.att.push({ id: `a${st.seq.att}`, sid: c.me, date: t.date, shift: sh ? sh.id : null, in: t.min, out: null, late, ...(off ? { offIn: 1 } : {}) });
    const name = c.who.name;
    const chain = [sh ? `班表 ${OS.hm(sh.s)}–${OS.hm(sh.e)}${late > 5 ? `，遲到 ${late} 分鐘` : late === 0 && sh.s > t.min ? `，提早 ${sh.s - t.min} 分鐘` : ''}` : '今天沒有排班（臨時支援）'];
    if (off) { chain.push(`離線補傳：${OS.hm(t.min)} 按的，${OS.hm(c.now.min)} 送到`); offNote(st, c, t, name, '打卡上班'); }
    if (late > 5) notify(st, c.now, 'manager', `【出勤】${name} ${OS.hm(t.min)} 到班，遲到 ${late} 分鐘`);
    if (!sh) notify(st, c.now, 'manager', `【出勤】${name} 沒有排班，${OS.hm(t.min)} 打卡上班`);
    log(st, c.now, name, `${name} 打卡上班`, chain);
    return `${OS.hm(t.min)} 上班打卡完成${off ? '（離線補傳）' : ''}`;
  });
  def('clockOut', 'staff', (st, a, c) => {
    const { t, off } = punchAt(a, c);
    const x = st.att.filter((y) => y.sid === c.me && y.out == null).sort((p, q) => (p.date + p.in).localeCompare(q.date + q.in)).pop();
    const done = !x && off && st.att.filter((y) => y.sid === c.me && y.date === t.date && y.out != null).sort((p, q) => p.in - q.in).pop();
    if (done) return `${OS.hm(done.out)} 的下班打卡已經收到了`;
    if (!x) no('你還沒打卡上班');
    if (x.date !== t.date) no(`${L.md(x.date)} 的上班沒有打下班卡，請店長補登`);
    if (t.min < x.in) no('下班時間早於上班時間，請找店長補登');
    x.out = t.min;
    if (off) x.offOut = 1;
    const h = OS.workH({ s: x.in, e: x.out });
    log(st, c.now, c.who.name, `${c.who.name} 打卡下班`, [`${OS.hm(x.in)}–${OS.hm(x.out)}，有薪工時 ${h.toFixed(1)} 小時`, ...(off ? [`離線補傳：${OS.hm(t.min)} 按的，${OS.hm(c.now.min)} 送到`] : [])]);
    if (off) offNote(st, c, t, c.who.name, '打卡下班');
    return `下班打卡完成，今天 ${h.toFixed(1)} 小時${off ? '（離線補傳）' : ''}`;
  });
  def('fixAtt', 'manager', (st, a, c) => {
    const x = st.att.find((y) => y.id === a.id) || no('找不到這筆打卡');
    const out = num(a.out, -1);
    if (out <= x.in) no('下班時間要晚於上班時間');
    if (out > 1440 + L.CUT) no('下班時間最晚到隔天凌晨 4:00（換日）');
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
      if (t.kind === 'sopq') t.date = c.now.date; // 前幾天留下來的「補充 SOP」：算今天做完的，照一般任務留 7 天
      const due = L.dayMin(t.due);
      if (due < c.now.min - 10) log(st, c.now, c.who.name, `${c.who.name} 完成：${t.title}`, [`逾時 ${c.now.min - due} 分鐘`]);
      // 溫度要作成紀錄（食品良好衛生規範準則）：冷藏、冷凍都要填
      if (L.isTempTask && L.isTempTask(t)) {
        const tv = (v, lo, hi) => { const x = v === '' || v == null ? NaN : Math.round(Number(v) * 10) / 10; return x >= lo && x <= hi ? x : NaN; };
        const cv = tv(a.c, -10, 30);
        const fv = tv(a.f, -45, 15);
        if (Number.isNaN(cv) || Number.isNaN(fv)) { delete day[t.id]; no('請填冷藏和冷凍溫度（冷藏 -10～30°C、冷凍 -45～15°C）'); }
        Object.assign(day[t.id], { c: cv, f: fv });
        const bad = L.tempBad(cv, fv);
        if (bad.length) {
          log(st, c.now, c.who.name, `${c.who.name} 記錄溫度異常：${bad.join('、')}`, ['高風險食材先移到正常的冰箱，記錄處理方式並找廠商檢修']);
          notify(st, c.now, 'manager', `【溫度異常】${bad.join('、')}（${c.who.name} ${OS.hm(c.now.min)} 記錄）：先移出食材並檢修`);
          return `已記錄；${bad.join('、')}：先把食材移到正常的冰箱，已通知店長`;
        }
        return `已記錄：冷藏 ${cv}°C、冷凍 ${fv}°C`;
      }
    } else delete day[t.id];
    return a.done ? '已完成' : '已取消勾選';
  });

  /* 排班 */
  // 班的時間：上班在這個營業日裡，下班可以過午夜，最晚到隔天凌晨 4:00 換日（22:00–02:00 存成 1320–1560）
  const shiftTimes = (a) => {
    const sv = num(a.s, -1);
    const ev = num(a.e, -1);
    if (sv < 0 || sv >= 1440) no('上班時間不對');
    if (ev <= sv) no('下班時間要晚於上班時間');
    if (ev > 1440 + L.CUT) no('下班時間最晚到隔天凌晨 4:00（換日）');
    return { sv, ev };
  };
  const shiftArg = (st, a, c) => {
    const s = staffOf(st, a.sid);
    if (!s || !s.active || s.area === 'owner') no('找不到這位員工');
    if (!L.isDate(a.date)) no('日期不對');
    if (a.date < c.now.date) no('不能排過去的班');
    return { s, ...shiftTimes(a) };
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
    if (!sh.draft) { notify(st, c.now, s.id, `【排班】${c.who.name}幫你排了 ${L.dayLabel(a.date)} ${OS.hm(sv)}–${OS.hm(ev)}`); chain.push(`通知 ${s.name}`); if (L.unack) L.unack(st, s.id, a.date); }
    log(st, c.now, c.who.name, `${c.who.name} 加排班：${s.name}`, chain);
    return bad.length ? `已排，但注意：${bad[0].rule}` : `已排 ${s.name} ${OS.hm(sv)}–${OS.hm(ev)}`;
  });
  def('editShift', 'manager', (st, a, c) => {
    const sh = st.shifts.find((x) => x.id === a.id) || no('這個班已經不在了');
    const s = staffOf(st, sh.sid);
    const old = `${OS.hm(sh.s)}–${OS.hm(sh.e)}`;
    if (a.to) {
      // 改給備選的人：照勞基法和可上班時段檢查那個人能不能接
      const t = staffOf(st, a.to);
      if (!t || !t.active || t.area === 'owner' || t.id === sh.sid) no('請選要改給誰');
      if (sh.date < c.now.date || (sh.date === c.now.date && sh.s <= c.now.min)) no('已經開始的班不能改給別人');
      const why = L.canTake ? L.canTake(st, c.now, c.me, sh, t.id) : '';
      if (why) no(`${t.name}不能接：${why}`);
      sh.sid = t.id;
      if (!sh.draft) {
        if (L.unack) L.unack(st, t.id, sh.date);
        notify(st, c.now, s.id, `【排班】${L.dayLabel(sh.date)} ${old} 的班改由 ${t.name} 上`);
        notify(st, c.now, t.id, `【排班】${c.who.name}請你上 ${L.dayLabel(sh.date)} ${old}（原本是 ${s.name}）`);
      }
      log(st, c.now, c.who.name, `${c.who.name} 把班改給備選人力：${s.name} → ${t.name}`, [`${L.dayLabel(sh.date)} ${old}`, `人力成本 ${OS.money(OS.workH(sh) * (t.wage - s.wage))}`, sh.draft ? '還是草稿' : '通知兩個人']);
      return `已改給 ${t.name}`;
    }
    if (a.remove) {
      st.shifts = st.shifts.filter((x) => x !== sh);
      st.swaps.forEach((w) => { if (w.shift === sh.id && w.st === 'pending') w.st = 'no'; });
      if (!sh.draft) notify(st, c.now, sh.sid, `【排班】${L.dayLabel(sh.date)} ${old} 的班已取消`);
      log(st, c.now, c.who.name, `${c.who.name} 刪除班：${s.name} ${L.dayLabel(sh.date)} ${old}`, [`人力成本 -${OS.money(OS.workH(sh) * s.wage)}`]);
      return `已刪除 ${s.name} 的班`;
    }
    const { sv, ev } = shiftTimes(a);
    sh.s = sv; sh.e = ev;
    if (!sh.draft) { notify(st, c.now, sh.sid, `【排班】${L.dayLabel(sh.date)} 的班改為 ${OS.hm(sv)}–${OS.hm(ev)}`); if (L.unack) L.unack(st, sh.sid, sh.date); }
    log(st, c.now, c.who.name, `${c.who.name} 調整班：${s.name} ${L.dayLabel(sh.date)}`, [`${old} → ${OS.hm(sv)}–${OS.hm(ev)}`]);
    return `已更新 ${s.name} 的班`;
  });
  const weekOf = (a) => (a.w === 0 ? 0 : 1);
  /* 一鍵排班的過程紀錄（給「看排班過程」動畫和數字說明）：當下的預估、需要人數、每個班是哪一步排的、為什麼挑他、結果和勞基法檢查。
     存當下的數字，之後重播不會因為新的日結或改了時薪而跟當時不一樣；只留最近一次。 */
  function autoRec(st, v, w, from, trace, made, c, sys) {
    const X = Sch.stats(v, w);
    const law = {};
    Sch.law(v, w).issues.forEach((x) => { law[x.rule] = (law[x.rule] || 0) + 1; });
    const H = OS.HOURS;
    const r2 = (x) => Math.round(x * 100) / 100;
    st.autoRun = {
      id: ((st.autoRun && st.autoRun.id) || 0) + 1,
      mon: v.dates[w][0], from, date: c.now.date, t: c.now.min, by: c.who.name, sys: sys ? 1 : 0, pref: !!v.pref, cap: S.capacity,
      fc: OS.WEEK.map((_, d) => H.map((h) => Sch.fc(v, w, d, h))),
      need: OS.WEEK.map((_, d) => H.map((h) => OS.need(Sch.fc(v, w, d, h)))),
      // 員工：[代號, 全職, 時薪, 區域, 這週可以排的天數, 請假天數]
      crew: v.staff.map((s) => [s.id, s.ft ? 1 : 0, s.wage, s.area,
        OS.WEEK.filter((_, d) => d >= from && ((Sch.avOf(v, w)[s.id] || [])[d] || 'all') !== 'off').length,
        new Set(v.leaves.filter((l) => l.sid === s.id && l.w === w && l.d >= from && l.st !== 'no').map((l) => l.d)).size]),
      kept: Sch.shifts(v, w).filter((x) => x.d < from).map((x) => [x.sid, x.d, x.s, x.e]),
      // 每個班：[第幾步 1 店長收店／2 廚房備料／3 補缺口, 員工, 星期, 上班, 下班, 補到幾個缺人的小時, 多出來幾小時, 廚房缺人幾小時, 適合度（-1＝沒有時段資料）, 全職未滿 32 小時, 班的代號]
      steps: trace.map((x, i) => [x.ph, x.sid, x.d, x.s, x.e, x.gain, x.waste, x.kg, x.fit == null ? -1 : r2(x.fit), x.bonus ? 1 : 0, made[i] ? made[i].id : '']),
      res: { shifts: X.shifts, hours: X.hours, cost: X.cost, ok: X.okSlots, slots: X.slots, short: X.short.length, shortH: sum(X.short, (y) => y.short), bad: X.bad, warn: X.warn },
      law,
    };
  }
  L.autoRec = autoRec;
  def('autoSchedule', 'manager', (st, a, c) => {
    const w = weekOf(a);
    const from = w ? 0 : c.now.dow + (c.now.min >= 9 * 60 ? 1 : 0);
    if (from > 6) no('本週已經沒有可以排的日子了，請排下週');
    if (L.crew(st).length < 2) no('先到「員工」新增至少 2 位員工');
    const v = L.view(st, c.now, c.me);
    if (L.prefMap) v.pref = L.prefMap(st, c.now); // 同樣能補缺口時，先排常上這個時段的人
    const trace = [];
    const old = new Set(v.shifts.map((x) => x.id));
    const msg = Sch.auto(v, w, from, { trace });
    autoRec(st, v, w, from, trace, v.shifts.filter((x) => !old.has(x.id)), c);
    writeBack(st, v, c.now);
    return msg;
  });
  def('publish', 'manager', (st, a, c) => {
    const w = weekOf(a);
    const v = L.view(st, c.now, c.me);
    if (!Sch.shifts(v, w).length) no('這週還沒有班可以發布');
    const msg = Sch.publish(v, w);
    writeBack(st, v, c.now);
    const n = L.mailWeek ? L.mailWeek(st, c.now, v.dates[w][0], c.who.name) : null;
    return n && (n.mail || n.line) ? `${msg}，${L.sentText(n)}` : msg;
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
    if (a.date > L.addDays(c.now.date, 366)) no('只能申請一年內的請假');
    if (st.leaves.some((l) => l.sid === c.me && l.date === a.date && l.st !== 'no')) no('這天已經申請過了');
    if (st.leaves.filter((l) => l.sid === c.me && l.st === 'pending').length >= 20) no('你已經有 20 筆請假在等核准，請先等店長處理');
    // 假別（live-leave.js）：特休超過剩下的、這個月已經請過生理假會擋下來；其他上限只提醒
    const kind = a.kind && L.LVK && L.LVK[a.kind] ? a.kind : '';
    if (a.kind && !kind) no('請選假別');
    const h = L.lvHours ? L.lvHours(st, c.now, c.me, a.date) : 0;
    const chk = kind ? L.lvCheck(st, c.now, c.me, kind, a.date, h) : { block: '', warn: [] };
    if (chk.block) no(chk.block);
    st.seq.leave += 1;
    const lv = { id: `lv${st.seq.leave}`, sid: c.me, date: a.date, why: txt(a.why, 30), st: 'pending', at: c.now.date };
    if (kind) Object.assign(lv, { kind, h });
    st.leaves.push(lv);
    const sh = st.shifts.filter((x) => x.sid === c.me && x.date === a.date);
    const kn = kind ? L.lvName(lv) : '請假';
    notify(st, c.now, 'manager', `【請假】${c.who.name} 申請 ${L.dayLabel(a.date)} ${kn}${a.why ? `（${txt(a.why, 30)}）` : ''}`);
    log(st, c.now, c.who.name, `${c.who.name} 申請${kn}`, [`${L.dayLabel(a.date)}${sh.length ? `，原本有 ${sh.map((x) => `${OS.hm(x.s)}–${OS.hm(x.e)}`).join('、')} 的班` : '（當天沒有班）'}`, kind ? `${h} 小時・${L.lvPayName(L.LVK[kind].pay)}` : '', ...chk.warn, '通知店長'].filter(Boolean));
    return `已送出${kn}申請`;
  });
  def('leaveDecide', 'manager', (st, a, c) => {
    const lv = st.leaves.find((x) => x.id === a.id) || no('找不到申請');
    if (lv.st !== 'pending') no('這筆已經處理過了');
    const s = staffOf(st, lv.sid);
    // 店長可以改假別（員工選錯、舊的申請沒有假別）；特休核准前再檢查一次剩下的時數
    if (a.kind) { if (!L.LVK || !L.LVK[a.kind]) no('請選假別'); lv.kind = a.kind; }
    const has = st.shifts.filter((x) => x.sid === lv.sid && x.date === lv.date);
    if (a.ok && lv.kind && L.lvHours) {
      const h = has.length ? L.lvShiftH(st, lv.sid, lv.date) : lv.h || L.lvHours(st, c.now, lv.sid, lv.date);
      const chk = L.lvCheck(st, c.now, lv.sid, lv.kind, lv.date, h, lv.id);
      if (chk.block) no(chk.block);
      lv.h = h;
    }
    lv.st = a.ok ? 'ok' : 'no';
    lv.by = c.me;
    if (!a.ok) { notify(st, c.now, lv.sid, `【請假】${L.dayLabel(lv.date)} 的請假未核准`); log(st, c.now, c.who.name, `${c.who.name} 退回請假：${s.name}`, [L.dayLabel(lv.date)]); return '已退回'; }
    const gone = st.shifts.filter((x) => x.sid === lv.sid && x.date === lv.date);
    st.shifts = st.shifts.filter((x) => !gone.includes(x));
    // 核准並找人代班：每個空出來的班，交給備選第一位（勞基法、可上班時段都檢查過）
    const cover = [];
    if (a.cover && L.backups) {
      gone.forEach((g) => {
        const top = L.backups(st, c.now, c.me, g).ok[0];
        if (!top) return;
        st.seq.shift += 1;
        const sh = { id: `sh${st.seq.shift}`, sid: top.sid, date: g.date, s: g.s, e: g.e };
        if (g.draft) sh.draft = true;
        st.shifts.push(sh);
        cover.push(sh);
        if (!sh.draft) { notify(st, c.now, top.sid, `【排班】${c.who.name}請你代 ${L.dayLabel(g.date)} ${OS.hm(g.s)}–${OS.hm(g.e)}（${s.name}請假）`); if (L.unack) L.unack(st, top.sid, g.date); }
      });
    }
    // 核准並問備用名單：每個空出來的班問能接的人，先回先排
    const calls = [];
    if (a.call && L.openCall) {
      gone.forEach((g) => {
        try { calls.push(L.openCall(st, c, { date: g.date, s: g.s, e: g.e, why: `${s.name}請假` })); } catch (e) { if (!(e instanceof L.Oops)) throw e; }
      });
    }
    const v = L.view(st, c.now, c.me);
    const p = v.leaves.find((x) => x.id === lv.id);
    const short = p ? Sch.coverage(v, p.w)[p.d].filter((x) => x.short > 0).map((x) => `${x.h}:00`) : [];
    notify(st, c.now, lv.sid, `【請假】${L.dayLabel(lv.date)} 請假已核准`);
    const pay = lv.kind && L.lvPay ? L.lvPay(st, lv) : null;
    log(st, c.now, c.who.name, `${c.who.name} 核准請假：${s.name}`, [pay ? `${L.lvName(lv)} ${lv.h} 小時・${L.lvPayText(pay)}${pay.note ? `（${pay.note}）` : ''}` : '', gone.length ? `${L.dayLabel(lv.date)} 移除 ${gone.length} 個班` : `${L.dayLabel(lv.date)} 原本就沒有排班`,
      ...cover.map((sh) => `${OS.hm(sh.s)}–${OS.hm(sh.e)} 改由備選 ${staffOf(st, sh.sid).name} 代班`),
      ...calls.map((x) => `${OS.hm(x.s)}–${OS.hm(x.e)} 問備用名單 ${x.ask.length} 位，先回先排`),
      short.length ? `當天缺人時段：${short.join('、')}，請到排班補人` : '當天人力仍足夠'].filter(Boolean));
    if (a.cover && gone.length) return cover.length ? `已核准，${cover.map((sh) => staffOf(st, sh.sid).name).join('、')} 代班` : '已核准，但找不到能代班的人';
    if (a.call && gone.length) return calls.length ? `已核准，問了 ${calls.reduce((n, x) => n + x.ask.length, 0)} 位，先回的人代班` : '已核准，但沒有人能代班';
    return '已核准請假';
  });
  // 換班：代班同事自己答應了，可上班時段只提醒；時間重疊、當天請假、勞基法（單日 12 小時、每週工時上限、七休一、兩班間隔 11 小時）擋下來
  const SWAP = { anyTime: true };
  // 這筆換班現在能不能核准：回傳擋下來的原因，沒有就是 ''（申請之後班表可能又變了，所以核准時再檢查一次）
  L.swapBlock = (st, now, me, w) => {
    const sh = st.shifts.find((x) => x.id === w.shift);
    if (!sh) return '這個班已經被刪除';
    if (sh.sid !== w.from) return '這個班已經改給別人';
    if (sh.date < now.date || (sh.date === now.date && sh.s <= now.min)) return '這個班已經開始了';
    const to = staffOf(st, w.to);
    if (!to || !to.active) return '代班同事已經不在職';
    const why = L.canTake ? L.canTake(st, now, me, sh, w.to, SWAP) : '';
    return why ? `${to.name}不能接：${why}` : '';
  };
  def('swapReq', 'staff', (st, a, c) => {
    const sh = st.shifts.find((x) => x.id === a.shift) || no('找不到這個班');
    if (sh.sid !== c.me) no('只能換自己的班');
    if (sh.date < c.now.date || (sh.date === c.now.date && sh.s <= c.now.min)) no('已經開始的班不能換');
    const to = staffOf(st, a.to);
    if (!to || !to.active || to.id === c.me) no('請選代班同事');
    if (st.swaps.some((w) => w.shift === sh.id && w.st === 'pending')) no('這個班已經在申請中');
    const why = L.canTake ? L.canTake(st, c.now, c.me, sh, to.id, SWAP) : '';
    if (why) no(`${to.name}不能接：${why}`);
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
    if (a.ok) { const why = L.swapBlock(st, c.now, c.me, sw); if (why) no(`${why}，這筆不能核准，請退回`); }
    sw.st = a.ok ? 'ok' : 'no';
    sw.by = c.me;
    const from = staffOf(st, sw.from);
    const to = staffOf(st, sw.to);
    if (a.ok) {
      sh.sid = sw.to;
      if (L.unack && !sh.draft) L.unack(st, sw.to, sh.date);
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
  const etaText = (po) => (po.eta < 1440 + L.CUT ? `預計 ${OS.hmd(po.eta)} 到` : '明天到'); // 凌晨 4:00 換日前到的都算今天
  def('order', 'manager', (st, a, c) => {
    const i = ingOf(st, a.iid);
    const q = num(a.qty);
    if (q <= 0 || q > 100000) no('數量不對');
    const po = newPO(st, i, q, c);
    notify(st, c.now, 'kitchen', `【叫貨】${po.id} ${i.name} ${OS.qty(q, i.unit)}，${i.sup}${etaText(po)}，到貨請驗收`);
    log(st, c.now, c.who.name, `${c.who.name} 叫貨：${i.name} ${OS.qty(q, i.unit)}`, [`${po.id}・${i.sup}・${OS.money(po.cost)}`, '通知廚房驗收']);
    return `已送出 ${po.id}`;
  });
  // 照建議叫貨：每項補到標準量（扣掉在途），一次送出；ids 可以只挑幾項
  def('orderAll', 'manager', (st, a, c) => {
    const pick = Array.isArray(a.ids) ? a.ids.map(String) : null;
    const list = L.invOf(st).filter((i) => i.sug > 0 && (!pick || pick.includes(i.id)));
    if (!list.length) no('目前沒有建議叫貨的食材');
    const made = list.map((x) => ({ i: ingOf(st, x.id), po: newPO(st, ingOf(st, x.id), x.sug, c) }));
    const total = sum(made, (m) => m.po.cost);
    const sups = [...new Set(made.map((m) => m.i.sup))];
    notify(st, c.now, 'kitchen', `【叫貨】一次送出 ${made.length} 張：${made.map((m) => `${m.i.name} ${OS.qty(m.po.qty, m.i.unit)}（${etaText(m.po)}）`).join('、')}，到貨請驗收`);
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
    const D = { inv: L.invOf(st) };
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
    // 菜單標示（live-law.js）：豬肉、牛肉要標原產地（屠宰國）；基因改造黃豆、玉米要標示
    if (a.meat !== undefined) { if (L.MEAT && L.MEAT[a.meat]) i.meat = a.meat; else delete i.meat; }
    if (a.orig !== undefined) { const o = txt(a.orig, 20); if (o) i.orig = o; else delete i.orig; }
    if (a.gmo !== undefined) { if (a.gmo === 'y' || a.gmo === 'n') i.gmo = a.gmo; else delete i.gmo; }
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
  L.ASK_MAX = 20; // 每人每小時最多記幾題
  L.SOPQ_MAX = 30; // 「補充 SOP」任務最多記幾題（最新的在前）
  // 比對用：去掉空白、標點、大小寫，「湯太鹹怎麼辦？」和「湯 太鹹 怎麼辦」算同一題
  L.qKey = (q) => String(q || '').toLowerCase().replace(/[\s　,.?!:;'"()[\]~\-，。、？！：；「」『』“”‘’（）【】～…．]+/g, '');
  // 還沒做完的「補充 SOP」任務（不管是哪天建的）
  L.sopq = (st) => st.tasks.find((t) => t.kind === 'sopq' && !taskDone(st, t.id)) || null;
  const sopqTitle = (t) => `補充 SOP：「${t.qs[0].q}」${t.qs.length > 1 ? `等 ${t.qs.length} 題` : ''}`;
  const phaseAt = (due) => (S.phases.find((p) => due >= p.s && due < p.e) || S.phases[S.phases.length - 1]).id;
  function sopqTask(st, now) {
    let t = L.sopq(st);
    const due = Math.min(1440 + L.CUT - 1, now.min + 120); // 兩小時內，不超過這個營業日
    if (!t) {
      st.seq.task += 1;
      t = { id: `t${st.seq.task}`, kind: 'sopq', date: now.date, phase: phaseAt(due), title: '', due, area: 'manager', sop: '', qs: [] };
      st.tasks.push(t);
    } else if (t.date !== now.date) Object.assign(t, { date: now.date, due, phase: phaseAt(due) });
    // 改版前一題一個、還沒做的「補充 SOP：「…」」任務：併進來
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
    if (d && d.hq) no('這份是總部統一的 SOP，要修改請聯絡總部');
    const cat = S.docCats[a.cat] ? a.cat : 'SOP';
    if (!d) { st.seq.doc += 1; d = { id: `${cat}-${String(50 + st.seq.doc)}`, cat, ver: 'v1.0', pages: 1 }; st.docs.push(d); } else d.ver = `v${(parseFloat(String(d.ver).slice(1)) + 0.1).toFixed(1)}`;
    Object.assign(d, { cat, title, steps, kw: String(a.kw || '').split(/[,，、\s]+/).map((x) => txt(x, 12)).filter(Boolean).slice(0, 20).concat([title]) });
    notify(st, c.now, 'all', `【SOP】${d.id}《${title}》${a.id ? `更新為 ${d.ver}` : '新增'}，請閱讀`);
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
    log(st, c.now, c.who.name, `${c.who.name} ${a.id ? '更新' : '新增'} ${d.id}`, chain);
    return `已儲存 ${d.id}`;
  });

  /* 員工與設定 */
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
    if (a.pinHash) { s.pin = a.pinHash; s.pinTemp = true; delete s.pinShort; s.tv = (s.tv || 1) + 1; }
    if (a.email !== undefined) s.email = L.emailOk ? L.emailOk(a.email) : '';
    // 到職日：算年資、特休（live-leave.js）；空白就不填
    if (a.hire !== undefined) {
      if (a.hire && (!L.isDate(a.hire) || a.hire < '1950-01-01' || a.hire > L.addDays(c.now.date, 60))) no('到職日格式不對（最晚 60 天後）');
      if (a.hire) s.hire = a.hire; else delete s.hire;
    }
    // 法定資料（live-law.js）：出生日期、健康檢查日、加保日、法定代理人同意書、烹調技術士證、月薪、健保眷屬、勞退自提
    const dateIn = (k, label, lo, hi) => {
      if (a[k] === undefined) return;
      if (a[k] && (!L.isDate(a[k]) || a[k] < lo || a[k] > hi)) no(`${label}格式不對`);
      if (a[k]) s[k] = a[k]; else delete s[k];
    };
    dateIn('birth', '出生日期', '1930-01-01', L.addDays(c.now.date, -365 * 13));
    dateIn('hc', '健康檢查日', '2000-01-01', c.now.date);
    dateIn('insIn', '加保日', '1990-01-01', L.addDays(c.now.date, 60));
    dateIn('pe', '一般體格檢查日', '2000-01-01', c.now.date);
    ['guard', 'cert'].forEach((k) => { if (a[k] !== undefined) { if (a[k]) s[k] = 1; else delete s[k]; } });
    if (a.salary !== undefined) { const v = Math.round(num(a.salary)); if (v > 0 && s.ft && v < OS.minWage(c.now.date).m) no(`月薪不能低於最低工資 ${OS.money(OS.minWage(c.now.date).m)} 元`); if (v > 0 && s.ft) s.salary = Math.min(v, 999999); else delete s.salary; }
    if (a.dep !== undefined) { const v = Math.max(0, Math.min(3, Math.round(num(a.dep)))); if (v) s.dep = v; else delete s.dep; }
    if (a.pen6 !== undefined) { const v = Math.max(0, Math.min(6, Math.round(num(a.pen6)))); if (v) s.pen6 = v; else delete s.pen6; }
    if (isNew) notify(st, c.now, s.id, `【歡迎】${name}，用你的名字和 PIN 登入；第一次登入請改成自己的 PIN`);
    log(st, c.now, c.who.name, `${c.who.name} ${isNew ? '新增' : '修改'}人員：${name}`, [`${L.ROLE[role]}・${L.AREA[s.area]}・${s.ft ? '全職' : `兼職每週 ≤${s.cap}h`}・時薪 ${OS.money(s.wage)}${s.hire ? `・${L.md(s.hire)} 到職` : ''}`, a.pinHash && !isNew ? 'PIN 已重設，舊的登入失效' : ''].filter(Boolean));
    // 新增人力試算 → 「新增並套用」：照試算的可上班時段，直接幫缺人的時段排班
    if (isNew && a.apply && L.hireApply) return L.hireApply(st, c, s, a);
    return `已儲存 ${name}`;
  });
  def('staffRemove', 'manager', (st, a, c) => {
    const s = staffOf(st, a.id) || no('找不到這個人');
    if (s.id === c.me) no('不能停用自己');
    if (L.RANK[s.role] >= rankOf(st, c.me) && rankOf(st, c.me) < 3) no('只有老闆能停用店長');
    if (s.role === 'owner' && st.staff.filter((x) => x.role === 'owner' && x.active).length < 2) no('至少要留一位老闆');
    // 離職：還沒休的特休要折算工資（勞基法第 38 條第 4 項；施行細則第 24-1 條：30 天內發給）
    const T = L.alCalc ? L.alCalc(st, c.now, s.id) : null;
    const owe = T ? [T.cur, T.prev && !T.prev.paid && T.prev.to >= (st.created || '') ? T.prev : null].filter((p) => p && p.left > 0) : [];
    const oweAmt = owe.reduce((n, p) => n + p.pay, 0);
    s.active = false;
    s.left = c.now.date;
    s.tv = (s.tv || 1) + 1;
    const gone = st.shifts.filter((x) => x.sid === s.id && x.date > c.now.date);
    st.shifts = st.shifts.filter((x) => !gone.includes(x));
    log(st, c.now, c.who.name, `${c.who.name} 停用人員：${s.name}`, [`移除之後的 ${gone.length} 個班`, '打卡與薪資紀錄保留',
      ...owe.map((p) => `${L.alSpan(p)} 特休還有 ${p.left} 小時沒休：折算 ${OS.money(p.pay)}`), oweAmt ? `離職要在 30 天內發給特休折算 ${OS.money(oweAmt)}（勞基法第 38 條）` : ''].filter(Boolean));
    return `已停用 ${s.name}${oweAmt ? `；特休沒休完要折算 ${OS.money(oweAmt)}` : ''}`;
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
  /* 財務：支出、固定成本 */
  def('expAdd', 'manager', (st, a, c) => {
    const date = L.isDate(a.date) ? a.date : c.now.date;
    if (date > c.now.date || date < L.addDays(c.now.date, -62)) no('只能登記今天和過去 62 天');
    if (!L.EXP[a.cat]) no('請選支出類別');
    const amt = Math.round(num(a.amt, 0));
    if (amt <= 0 || amt > 1000000) no('金額要在 1 到 1,000,000 元之間');
    st.exp = st.exp || [];
    st.seq.exp = (st.seq.exp || 0) + 1;
    const e = { id: `e${st.seq.exp}`, date, cat: a.cat, amt, note: txt(a.note, 40), by: c.me, at: c.now.min };
    st.exp.push(e);
    const what = `${L.EXP[e.cat]} ${OS.money(amt)}${e.note ? `（${e.note}）` : ''}`;
    if (c.who.role !== 'owner' && amt >= 3000) notify(st, c.now, 'owner', `【支出】${c.who.name}登記 ${L.dayLabel(date)} ${what}`);
    log(st, c.now, c.who.name, `${c.who.name} 登記支出：${what}`, [L.dayLabel(date), e.cat === 'food' ? '算進食材成本（和叫貨單一起）' : '算進其他支出', '本月損益、損益兩平跟著重算', ...(c.who.role !== 'owner' && amt >= 3000 ? ['3,000 元以上通知老闆'] : [])]);
    return `已記下 ${what}`;
  });
  def('expDel', 'manager', (st, a, c) => {
    const e = (st.exp || []).find((x) => x.id === a.id) || no('找不到這筆支出');
    if (rankOf(st, c.me) < 3 && e.by !== c.me) no('只能刪除自己登記的支出');
    st.exp = st.exp.filter((x) => x !== e);
    log(st, c.now, c.who.name, `${c.who.name} 刪除支出：${L.EXP[e.cat] || e.cat} ${OS.money(e.amt)}`, [`${L.dayLabel(e.date)}${e.note ? `・${e.note}` : ''}`]);
    return '已刪除這筆支出';
  });
  def('finSet', 'owner', (st, a, c) => {
    const list = Array.isArray(a.fixed) ? a.fixed : [];
    if (list.length > 12) no('固定成本最多 12 項');
    const fixed = list.map((f) => ({ name: txt(f && f.name, 12), amt: Math.round(num(f && f.amt, 0)) })).filter((f) => f.name && f.amt > 0);
    if (fixed.some((f) => f.amt > 2000000)) no('單項固定成本太大了');
    const old = st.fin || { deliv: 0.3 };
    const has = a.deliv !== '' && a.deliv != null && Number.isFinite(Number(a.deliv));
    const deliv = has ? Math.min(0.6, Math.max(0, Number(a.deliv) / 100)) : num(old.deliv, 0.3);
    st.fin = { ...(old.roy ? { roy: old.roy } : {}), fixed, deliv }; // 加盟店的權利金由總部設定，這裡不改
    log(st, c.now, c.who.name, `${c.who.name} 修改固定成本`, [fixed.length ? `${fixed.map((f) => `${f.name} ${OS.money(f.amt)}`).join('、')}，每月 ${OS.money(sum(fixed, (f) => f.amt))}` : '沒有固定成本', `外送平台抽成 ${Math.round(deliv * 100)}%`]);
    return '固定成本已儲存';
  });
  /* 建議：採用、略過、復原（全店共用一份，店長和老闆都看得到誰處理了） */
  def('adviceMark', 'manager', (st, a, c) => {
    const id = txt(a.id, 60);
    if (!id) no('找不到這個建議');
    st.adv = st.adv || {};
    const title = txt(a.title, 40);
    if (a.st === 'undo') {
      delete st.adv[id];
      log(st, c.now, c.who.name, `${c.who.name} 把建議放回待處理：${title}`, []);
      return '已放回待處理';
    }
    if (a.st !== 'done' && a.st !== 'skip') no('請選採用或略過');
    st.adv[id] = { st: a.st, by: c.me, date: c.now.date, title };
    log(st, c.now, c.who.name, `${c.who.name} ${a.st === 'done' ? '採用' : '略過'}建議：${title}`, [a.st === 'done' ? '移到「已處理」，全店的店長和老闆都看得到' : '先不做，下一週或下個月資料變了會再出現']);
    return a.st === 'done' ? '已標成採用' : '已略過這個建議';
  });
  /* 客訴：誰都能登記；店長指派、結案；負責的人和登記的人可以加備註 */
  const cmpOf = (st, id) => (st.cmp || []).find((x) => x.id === id) || no('找不到這筆客訴');
  const nameOf = (st, id) => (staffOf(st, id) || { name: '（已離職）' }).name;
  const defaultTo = (st) => (L.active(st).find((s) => s.role === 'manager') || L.active(st).find((s) => s.role === 'owner')).id;
  def('cmpAdd', 'staff', (st, a, c) => {
    if (!L.CMP_CH[a.ch]) no('請選客人從哪裡反映');
    if (!L.CMP_CAT[a.cat]) no('請選客訴類別');
    const lvl = L.CMP_LVL[a.lvl] ? a.lvl : 'mid';
    const text = txt(a.text, 200);
    if (Array.from(text).length < 4) no('請寫下客人反映什麼（至少 4 個字）');
    const date = L.isDate(a.date) ? a.date : c.now.date;
    if (date > c.now.date || date < L.addDays(c.now.date, -7)) no('只能登記今天和過去 7 天發生的');
    const raw = a.t === '' || a.t == null ? c.now.min : Math.round(num(a.t, -1));
    if (raw < 0 || raw >= 1440 + L.CUT) no('發生時間不對');
    const t = L.dayMin(raw); // 半夜 01:00 這種：算那個營業日的尾巴
    if (date === c.now.date && t > c.now.min) no('發生時間不能晚於現在');
    const r = rankOf(st, c.me);
    const pick = (id, ok) => { const s = staffOf(st, id); return s && s.active && ok(s) ? s.id : null; };
    const to = (r >= 2 && pick(a.to, () => true)) || defaultTo(st);
    const sid = r >= 2 ? pick(a.sid, (s) => s.area !== 'owner') : null;
    const cn = txt(a.custName, 12);
    const tel = txt(a.custTel, 20).replace(/[^0-9+\-# ]/g, '');
    st.cmp = st.cmp || [];
    st.seq.cmp = (st.seq.cmp || 0) + 1;
    const x = {
      id: `c${st.seq.cmp}`, date, t, ch: a.ch, cat: a.cat, lvl, text, ref: txt(a.ref, 20), cust: cn || tel ? { name: cn, tel } : null, sid: sid || '', ...(L.SICK && L.SICK.test(text) ? { sick: 1, hold: 1 } : {}),
      by: c.me, at: { date: c.now.date, t: c.now.min }, to, dueAt: L.absMin(c.now.date, c.now.min) + L.CMP_DUE[lvl], st: 'open', notes: [], fix: null,
    };
    st.cmp.push(x);
    const what = `${L.CMP_CAT[x.cat]}（${L.CMP_CH[x.ch]}）`;
    const due = L.fromAbs(x.dueAt);
    if (to !== c.me) notify(st, c.now, to, `【客訴】${c.who.name}登記${L.CMP_LVL[lvl]}客訴：${what}「${cut(text, 20)}」，請在 ${L.md(due.date)} ${OS.hm(due.t)} 前處理`);
    if (lvl === 'high' && rankOf(st, to) < 3 && r < 3) notify(st, c.now, 'owner', `【客訴】嚴重客訴：${what}「${cut(text, 20)}」，由 ${nameOf(st, to)} 處理`);
    // 身體不適：可能是食物中毒，立即停止供應可疑餐點並通報衛生局（食品安全衛生管理法第 7 條第 5 項）；聯絡資料保留到處理完
    if (x.sick) notify(st, c.now, 'manager', `【食安】客訴寫到身體不適「${cut(text, 20)}」：可疑的餐點先停賣、留樣品，立即通報衛生局；客人聯絡資料會保留`);
    log(st, c.now, c.who.name, `${c.who.name} 登記客訴：${what}`, [cut(text, 40), `${L.CMP_LVL[lvl]}・${L.md(due.date)} ${OS.hm(due.t)} 前要結案`, `負責：${nameOf(st, to)}`]);
    return `已登記客訴，${to === c.me ? '由你處理' : `交給 ${nameOf(st, to)} 處理`}`;
  });
  def('cmpAssign', 'manager', (st, a, c) => {
    const x = cmpOf(st, a.id);
    if (x.st === 'done') no('這筆已經結案了');
    const s = staffOf(st, a.to);
    if (!s || !s.active) no('請選要交給誰');
    if (x.to === s.id) return `本來就是 ${s.name} 負責`;
    x.to = s.id;
    x.notes.push({ date: c.now.date, t: c.now.min, by: c.me, text: `交給 ${s.name} 處理` });
    if (s.id !== c.me) notify(st, c.now, s.id, `【客訴】${c.who.name}把客訴交給你：${L.CMP_CAT[x.cat]}「${cut(x.text, 20)}」`);
    log(st, c.now, c.who.name, `${c.who.name} 指派客訴給 ${s.name}`, [`${L.CMP_CAT[x.cat]}・${L.md(x.date)}`]);
    return `已交給 ${s.name}`;
  });
  def('cmpNote', 'staff', (st, a, c) => {
    const x = cmpOf(st, a.id);
    if (rankOf(st, c.me) < 2 && x.by !== c.me && x.to !== c.me) no('只有負責的人和店長可以加備註');
    if (x.st === 'done') no('這筆已經結案了；要補充請店長重新打開');
    const text = txt(a.text, 100);
    if (!text) no('請寫備註內容');
    x.notes.push({ date: c.now.date, t: c.now.min, by: c.me, text });
    if (x.st === 'open') x.st = 'doing';
    if (x.to !== c.me) notify(st, c.now, x.to, `【客訴】${c.who.name}補充：${L.CMP_CAT[x.cat]}「${cut(text, 24)}」`);
    log(st, c.now, c.who.name, `${c.who.name} 補充客訴進度`, [`${L.CMP_CAT[x.cat]}・${cut(text, 30)}`]);
    return '已加上備註';
  });
  def('cmpClose', 'manager', (st, a, c) => {
    const x = cmpOf(st, a.id);
    if (x.st === 'done') no('這筆已經結案了');
    if (!L.CMP_FIX[a.how]) no('請選怎麼處理');
    if (!L.CMP_CAUSE[a.cause]) no('請選原因');
    const paid = ['remake', 'refund', 'coupon', 'treat'].includes(a.how);
    const amt = paid ? Math.round(num(a.amt, 0)) : 0;
    if (amt < 0 || amt > 50000) no('補償金額要在 0 到 50,000 元之間');
    const doc = txt(a.doc, 8);
    if (doc && !st.docs.some((d) => d.id === doc)) no('找不到這份 SOP');
    let eid = '';
    // 退款在 POS 做，日結營收已經扣掉；重做、招待、折價券的成本記到支出「客訴補償」
    if (amt > 0 && a.how !== 'refund') {
      st.exp = st.exp || [];
      st.seq.exp = (st.seq.exp || 0) + 1;
      eid = `e${st.seq.exp}`;
      st.exp.push({ id: eid, date: c.now.date, cat: 'comp', amt, note: txt(`客訴${L.CMP_FIX[a.how]}：${L.CMP_CAT[x.cat]}`, 40), by: c.me, at: c.now.min, cmp: x.id });
    }
    x.fix = { how: a.how, amt, cause: a.cause, note: txt(a.note, 100), prevent: txt(a.prevent, 100), doc, date: c.now.date, t: c.now.min, by: c.me, eid };
    x.st = 'done';
    const late = L.absMin(c.now.date, c.now.min) > x.dueAt;
    if (x.by !== c.me) notify(st, c.now, x.by, `【客訴】你登記的「${cut(x.text, 16)}」已結案：${L.CMP_FIX[a.how]}${amt ? ` ${OS.money(amt)}` : ''}`);
    if (amt >= 1000 && rankOf(st, c.me) < 3) notify(st, c.now, 'owner', `【客訴】${c.who.name}結案客訴，補償 ${OS.money(amt)}（${L.CMP_FIX[a.how]}）`);
    log(st, c.now, c.who.name, `${c.who.name} 結案客訴：${L.CMP_CAT[x.cat]}`, [`處理：${L.CMP_FIX[a.how]}${amt ? ` ${OS.money(amt)}` : ''}`, `原因：${L.CMP_CAUSE[a.cause]}${x.fix.note ? `（${x.fix.note}）` : ''}`,
      ...(x.fix.prevent ? [`預防：${x.fix.prevent}`] : []), ...(eid ? ['記到支出「客訴補償」，本月損益跟著重算'] : amt ? ['退款在 POS 做，日結營收已經扣掉，不另記支出'] : []), late ? '超過期限才結案' : '在期限內結案']);
    return `已結案${eid ? `，補償 ${OS.money(amt)} 記到支出` : ''}`;
  });
  def('cmpReopen', 'manager', (st, a, c) => {
    const x = cmpOf(st, a.id);
    if (x.st !== 'done') no('這筆還沒結案');
    const f = x.fix;
    x.notes.push({ date: c.now.date, t: c.now.min, by: c.me, text: `重新打開（上次：${L.CMP_FIX[f.how]}${f.amt ? ` ${OS.money(f.amt)}` : ''}、${L.CMP_CAUSE[f.cause]}）${txt(a.why, 40) ? `：${txt(a.why, 40)}` : ''}` });
    x.fix = null;
    x.st = 'doing';
    x.dueAt = L.absMin(c.now.date, c.now.min) + L.CMP_DUE[x.lvl];
    log(st, c.now, c.who.name, `${c.who.name} 重新打開客訴`, [`${L.CMP_CAT[x.cat]}・${L.md(x.date)}`, '上次的補償還是算在支出裡']);
    return '已重新打開';
  });
  def('settings', 'manager', (st, a, c) => {
    const s = st.store;
    s.name = txt(a.name, 24) || s.name;
    s.target = Math.max(0, Math.round(num(a.target, s.target)));
    s.capacity = Math.min(40, Math.max(3, num(a.capacity, s.capacity)));
    s.base = Math.max(0, Math.round(num(a.base, s.base)));
    log(st, c.now, c.who.name, `${c.who.name} 修改門市設定`, [`每日目標 ${OS.money(s.target)}、每人每小時 ${s.capacity} 單、基準 ${s.base} 單／天`]);
    return '設定已儲存';
  });
  def('taskSave', 'manager', (st, a, c) => {
    const title = txt(a.title, 40);
    if (!title) no('請填任務內容');
    const raw = num(a.due, -1);
    if (raw < 0 || raw >= 1440 + L.CUT) no('時間不對');
    const due = L.dayMin(raw); // 02:00 這種換日前的時間，算這個營業日的尾巴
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
  L.act = function act(st, type, arg, me, ts) {
    if (!A[type]) no('不支援的動作');
    if (!L.can(st, me, type)) no('你的角色不能做這件事');
    const now = L.clock(ts);
    S.capacity = st.store.capacity || S.capacity;
    const msg = A[type](st, arg || {}, { me, now, who: staffOf(st, me) });
    L.prune(st, now);
    st.rev += 1;
    return msg;
  };
  // 清掉太舊的資料。依日期清的部分，同一份資料同一天只做一次（產生試用資料時一天有上百個動作，每次都掃全部很慢）
  L.prune = (st, now) => {
    const cut = L.addDays(now.date, -L.KEEP_DAYS);
    const lcut = L.addDays(now.date, -(L.LV_KEEP || L.KEEP_DAYS)); // 請假：特休要看上一個年度，留久一點
    // 出勤紀錄要保存 5 年（勞基法第 30 條）：舊的打卡和請假整理到每月紀錄（live-law.js），不是刪掉
    if (L.recArchive) { L.recArchive(st, cut, lcut); L.posArchive(st, cut); L.hygArchive(st, L.addDays(now.date, -31)); L.recPrune(st, now); }
    st.shifts = st.shifts.filter((x) => x.date >= cut);
    st.att = st.att.filter((x) => x.date >= cut);
    st.leaves = st.leaves.filter((x) => x.date >= lcut);
    st.pos = st.pos.filter((x) => x.date >= cut);
    const d400 = L.addDays(now.date, -400);
    const d90 = L.addDays(now.date, -90);
    if (st.exp) st.exp = st.exp.filter((x) => x.date >= d400); // 支出留 13 個月，可以和去年同月比
    if (st.adv) Object.keys(st.adv).forEach((k) => { if (st.adv[k].date < d90) delete st.adv[k]; });
    if (st.cmp) {
      st.cmp = st.cmp.filter((x) => x.date >= d400);
      // 顧客的姓名電話：結案 90 天後刪掉，只留內容和處理紀錄
      // 有爭議或身體不適（hold）的保留到店長取消保留（個資法第 11 條：目的消失才刪）；刪了留紀錄
      let gone = 0;
      st.cmp.forEach((x) => { if (x.cust && x.fix && x.fix.date < d90 && !x.hold) { x.cust = null; gone += 1; } });
      if (gone && st.log) log(st, now, '系統', `刪除 ${gone} 件客訴的顧客姓名電話`, ['結案超過 90 天（個人資料保護法第 11 條：目的消失要刪除）']);
    }
    // Google 評論：留 13 個月、最多 500 則（最新的）
    if (st.revs && st.revs.list) {
      st.revs.list = st.revs.list.filter((x) => x.date >= d400);
      if (st.revs.list.length > 500) st.revs.list = st.revs.list.slice(-500);
    }
    const d7 = L.addDays(now.date, -7);
    const d31 = L.addDays(now.date, -31);
    st.tasks = st.tasks.filter((t) => !t.date || t.date >= d7 || (t.kind === 'sopq' && !taskDone(st, t.id)));
    Object.keys(st.done).forEach((d) => { if (d < d31) delete st.done[d]; });
    st.swaps = st.swaps.filter((w) => st.shifts.some((x) => x.id === w.shift) || w.st === 'pending');
    if (st.calls) st.calls = st.calls.filter((x) => x.date >= d31);
    ['ack', 'ackRem'].forEach((k) => { if (st[k]) Object.keys(st[k]).forEach((mon) => { if (mon < d31) delete st[k][mon]; }); });
  };

  // 資料快太大時（伺服器存檔前檢查）：把不重要的舊紀錄砍短。打卡、班表、日結、每月紀錄（要保存 5 年）都不動。
  // 回傳砍了什麼，也記在操作紀錄
  L.compact = (st, now) => {
    const cut = (k, n, keep) => {
      const xs = st[k];
      if (!Array.isArray(xs) || xs.length <= n) return 0;
      const before = xs.length;
      st[k] = keep ? xs.filter((x, i) => i < n || keep(x)) : xs.slice(0, n);
      return before - st[k].length;
    };
    const out = {
      log: cut('log', 100), msgs: cut('msgs', 80), qa: cut('qa', 40), outbox: cut('outbox', 50, (x) => x.st === 'wait'), notes: cut('notes', 30),
    };
    if (st.counts && st.counts.length > 100) { out.counts = st.counts.length - 100; st.counts = st.counts.slice(-100); }
    if (st.revs && st.revs.list && st.revs.list.length > 200) { out.revs = st.revs.list.length - 200; st.revs.list = st.revs.list.slice(-200); }
    const gone = Object.entries(out).filter(([, n]) => n > 0);
    if (gone.length) { log(st, now, '系統', '資料快滿了，系統自動精簡舊紀錄', gone.map(([k, n]) => `${k} 少了 ${n} 筆`)); st.rev += 1; }
    return Object.fromEntries(gone);
  };

  // 傳給前端的資料：去掉 PIN；員工看不到薪資、營收與成本。ts：現在（算「今天誰在班」用）
  L.visible = function visible(st, me, ts) {
    const out = clone(st);
    const r = rankOf(st, me);
    delete out.epoch;
    delete out.arcNs; // 舊月份存放的位置（伺服器內部用）；arcCold（有哪些舊月份）照給，畫面要知道能讀哪些月
    // LINE 綁定：只說有沒有綁，LINE 的使用者代號不給前端
    out.staff.forEach((s) => { s.hasPin = !!s.pin; delete s.pin; delete s.tv; s.line = !!s.line; if (r < 2 && s.id !== me) { s.wage = 0; ['email', 'hire', 'birth', 'hc', 'pe', 'insIn', 'salary', 'dep', 'pen6', 'guard', 'cert', 'left'].forEach((k) => delete s[k]); } });
    // 請假：員工看得到別人哪天請假（排班要用），看不到假別、原因、時數（病假、生理假是個人隱私）
    if (r < 2) {
      out.leaves = out.leaves.map((l) => (l.sid === me ? l : { id: l.id, sid: l.sid, date: l.date, st: l.st, at: l.at }));
      ['alNote', 'alPaid', 'attArc', 'lvArc'].forEach((k) => { if (out[k]) out[k] = out[k][me] ? { [me]: out[k][me] } : {}; });
      // 薪資單：只看得到自己的；訓練紀錄只看得到自己參加的；進貨紀錄（有金額）不給
      if (out.payArc) out.payArc = Object.fromEntries(Object.entries(out.payArc).map(([ym, v]) => [ym, { at: v.at, rows: v.rows.filter((x) => x.sid === me) }]).filter(([, v]) => v.rows.length));
      if (out.train) out.train = out.train.filter((x) => x.sids.includes(me)).map((x) => ({ ...x, sids: [me] }));
      delete out.posArc;
      // 分開存的舊月份：只列有自己紀錄的月份（剛來的人不會看到「還有 44 個月」卻什麼都沒有），也不給大小
      if (out.arcCold) out.arcCold = Object.fromEntries(Object.entries(out.arcCold).filter(([, v]) => v && Array.isArray(v.s) && v.s.includes(me)).map(([ym]) => [ym, 1]));
    } else if (out.arcCold) out.arcCold = Object.fromEntries(Object.entries(out.arcCold).map(([ym, v]) => [ym, { n: (v && v.n) || 0 }])); // 店長以上：不用知道每個月有誰
    // 寄信紀錄：員工只看得到寄給自己的
    if (out.outbox && r < 2) out.outbox = out.outbox.filter((x) => x.to === me);
    if (r < 2) {
      // 徵人：員工只看得到有問到自己的，看不到問了誰、誰說不行；確認班表只看得到自己的
      if (out.calls) out.calls = out.calls.filter((x) => x.ask.some((b) => b.sid === me)).map((x) => ({ ...x, ask: x.ask.filter((b) => b.sid === me), no: x.no.filter((sid) => sid === me), took: x.took === me ? me : x.took ? '?' : '' }));
      const own = (o) => (o ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v && v[me] ? { [me]: v[me] } : {}])) : o);
      out.ack = own(out.ack);
      out.ackRem = own(out.ackRem);
      delete out.autoRun; // 排班過程有時薪、全部人的班，店長以上才看得到
    }
    if (r < 2) {
      // 員工看不到金額，但單數照給：大家的預估、需要人數才會一樣
      out.sales = Object.fromEntries(Object.entries(out.sales).map(([d, x]) => [d, { rev: 0, orders: x.orders, ch: [0, 0, 0], closed: true }]));
      out.pos.forEach((p) => { p.cost = 0; });
      out.ing.forEach((i) => { i.cost = 0; }); // 食材單價
      out.counts.forEach((c) => { delete c.lossCost; }); // 盤點異常用量的金額
      out.store.target = 0; // 每日營收目標
      // 打卡：只給自己的紀錄；別人只給「今天誰在班」的名字（不給幾點上班、有沒有遲到）
      const today = L.clock(ts).date;
      out.duty = [...new Set(st.att.filter((a) => a.date === today && a.out == null && a.sid !== me).map((a) => a.sid))];
      out.att = out.att.filter((a) => a.sid === me);
      out.swaps = out.swaps.filter((w) => w.from === me || w.to === me); // 換班：只給跟自己有關的
      out.tasks.forEach((t) => { if (t.kind === 'sopq') { t.title = '補充 SOP'; delete t.qs; } }); // 別人問了什麼
      out.log = [];
      out.msgs = L.msgFor(st, me);
      out.qa = out.qa.filter((q) => q.who === me);
      if (out.demo) out.demo.fill = {};
      out.exp = [];
      out.fin = { fixed: [], deliv: 0, hidden: true };
      out.adv = {};
      // 客訴：只給自己登記的、指派給自己的；看不到顧客聯絡方式、相關同事和補償金額
      out.cmp = (out.cmp || []).filter((x) => x.by === me || x.to === me).map((x) => ({ ...x, cust: null, sid: '', fix: x.fix ? { ...x.fix, amt: 0 } : null }));
      // Google 評論：只給交給自己的（客服同事）
      if (out.revs) out.revs = { ...out.revs, list: (out.revs.list || []).filter((x) => x.to === me) };
    } else if (r < 3) {
      // 店長：看得到支出和成本，看不到房租這類固定成本與淨利（老闆設定）
      out.fin = { deliv: 0.3, ...(out.fin || {}), fixed: [], hidden: true };
    }
    out.msgs = L.msgFor(st, me);
    // 加盟連鎖：總部對帳單只有加盟主（老闆）看得到；巡店紀錄給店長以上
    if (out.hq) out.hq = { ...out.hq, bills: r >= 3 ? out.hq.bills : [], audits: r >= 2 ? out.hq.audits : [] };
    return out;
  };
  L.loginList = (st) => L.active(st).map((s) => ({ id: s.id, name: s.name, title: s.title, role: s.role }));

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
