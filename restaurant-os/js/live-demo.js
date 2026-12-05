/* 試用模式：產生一家範例店（日日麵飯館，虛構）和過去 4 週的營運紀錄，以及「把時間往後撥」。
   所有資料都用正式營運的動作（L.act）一筆一筆做出來：排班、打卡、任務、叫貨、驗收、盤點、日結、請假換班，
   所以畫面上每個數字、每條紀錄都和正式版一樣算法。只在瀏覽器裡用，不會碰伺服器資料。 */
(function (root) {
  const OS = root.OS;
  const L = OS.live;
  const Sch = OS.sched;
  const DEMO = (L.demo = {});

  // 試用列上的角色與時間
  DEMO.people = [
    { sid: 'u1', label: '老闆' },
    { sid: 'u2', label: '店長' },
    { sid: 'u4', label: '外場' },
    { sid: 'u3', label: '廚房' },
  ];
  DEMO.times = [
    { name: '開店前', min: 9 * 60 + 35 },
    { name: '午間尖峰', min: 12 * 60 + 15 },
    { name: '下午', min: 15 * 60 },
    { name: '晚間尖峰', min: 18 * 60 + 30 },
    { name: '打烊', min: 21 * 60 + 5 },
  ];
  DEMO.start = 1; // 預設：午間尖峰
  const MGR = 'u2';
  const OWNER = 'u1';
  const PIN = 'demo$-$-'; // 試用模式不用 PIN 登入
  const OFF = { u2: [1, 0, 2], u3: [0, 3, 2], u4: [2, 1, 3] }; // 想休的日子（0＝週一），取前兩個不是今天的
  // 每月固定成本（老闆在財務頁設定）
  const FIXED = [
    { name: '房租', amt: 150000 }, { name: '老闆薪資', amt: 80000 }, { name: '裝潢設備攤提', amt: 45000 }, { name: '勞健保（雇主負擔）', amt: 21000 }, { name: '年終獎金提撥', amt: 20000 },
    { name: '會計記帳', amt: 4000 }, { name: '病媒防治', amt: 3000 }, { name: '店面保險', amt: 2500 }, { name: '網路電話', amt: 1399 }, { name: 'POS 月租', amt: 1200 },
  ];

  // 同一天、同一個人、同一件事 → 同一個亂數：重新產生時資料一樣
  const rnd = (...k) => {
    const s = k.join('|');
    let h = 2166136261;
    for (let i = 0; i < s.length; i += 1) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15;
    return (h >>> 0) / 4294967296;
  };
  const at = (date, min) => Date.parse(`${date}T00:00:00+08:00`) + min * 60000;
  DEMO.at = at;
  const run = (st, type, arg, me, date, min) => {
    try { return L.act(st, type, arg, me, at(date, min)); } catch (e) { if (e instanceof L.Oops) return null; throw e; }
  };

  /* ---------- 每天的單量、營收與食材用量 ---------- */
  const avgWF = Sch.WF.reduce((a, b) => a + b, 0) / 7;
  function sales(st, date) {
    const k = Math.max(0, (Date.parse(date) - Date.parse(st.demo.from)) / 864e5);
    let f = (Sch.WF[L.dowOf(date)] / avgWF) * (1 + 0.04 * (k / 28)) * (0.93 + 0.14 * rnd(date, 'n'));
    let note = '';
    const ev = rnd(date, 'ev');
    if (ev < 0.07) { f *= 0.84; note = '下雨，來客少'; } else if (ev > 0.95) { f *= 1.12; note = '附近有活動'; }
    const orders = Math.round(240 * f);
    const rev = Math.round((orders * (202 + 14 * rnd(date, 't'))) / 10) * 10;
    const dine = Math.round(rev * (0.52 + 0.06 * rnd(date, 'd')));
    const take = Math.round(rev * (0.28 + 0.04 * rnd(date, 'k')));
    return { rev, orders, dine, take, deliv: rev - dine - take, note };
  }
  const longLead = (i) => (i.lead || 0) >= 720;
  const round = (i, v) => (i.step >= 5 && Number.isInteger(i.par) ? Math.round(v) : Math.round(v * 10) / 10);
  function use(st, i, date, orders) {
    const u = i.par * (longLead(i) ? 0.27 : 0.44) * (1 + 0.35 * (orders / 240 - 1)) * (0.94 + 0.12 * rnd(date, i.id, 'use'));
    return u;
  }

  /* ---------- 誰在班 ---------- */
  const onDuty = (st, date, min) => st.att.filter((a) => a.date === date && a.in <= min && (a.out == null || a.out >= min)).map((a) => L.staffOf(st, a.sid));
  function who(st, date, min, area) {
    const on = onDuty(st, date, min);
    const pick = on.find((s) => (area === 'manager' ? s.role === 'manager' : s.area === area)) || (area === 'manager' ? null : on[0]);
    if (pick) return pick.id;
    return st.shifts.some((x) => x.date === date && x.sid === MGR && !x.draft) ? MGR : OWNER;
  }
  const boss = (st, date) => (st.shifts.some((x) => x.date === date && x.sid === MGR && !x.draft) ? MGR : OWNER);

  /* ---------- 一天的行程：時間到了才做（closure 在做的那一刻才看資料） ---------- */
  function dayPlan(st, date) {
    const day = st.demo.day;
    const k = Math.round((Date.parse(date) - Date.parse(day)) / 864e5); // 0＝今天，-1＝昨天
    const past = k < 0;
    const dow = L.dowOf(date);
    const E = [];
    const ev = (min, fn) => E.push({ min, fn });
    const shifts = st.shifts.filter((x) => x.date === date && !x.draft).sort((a, b) => a.s - b.s || a.sid.localeCompare(b.sid));

    // 排班：週一排下週草稿、週四發布（HR-01）
    if (dow === 0) ev(10 * 60, () => { const mon = L.addDays(L.monday(date), 7); if (!st.shifts.some((x) => x.date >= mon && x.date < L.addDays(mon, 7))) run(st, 'autoSchedule', { w: 1 }, MGR, date, 10 * 60); });
    if (dow === 3) ev(15 * 60, () => run(st, 'publish', { w: 1 }, MGR, date, 15 * 60));

    // 打卡：大多提早幾分鐘到；少數遲到；三天前有人忘了打下班卡；今天昨晚加排的午間支援遲到
    const crew = (x) => !['u2', 'u3', 'u4'].includes(x.sid);
    const lateToday = k === 0 ? shifts.find((x) => crew(x) && x.s === 12 * 60 && x.e === 15 * 60) : null;
    const forgot = k === -3 ? shifts.filter((x) => crew(x) && x.e >= 20 * 60).pop() : null;
    shifts.forEach((sh) => {
      let tin = sh.s - 3 - Math.floor(rnd(date, sh.sid, 'in') * 10);
      if (rnd(date, sh.sid, 'late') < 0.06) tin = sh.s + 6 + Math.floor(rnd(date, sh.sid, 'lm') * 14);
      if (sh === lateToday) tin = 12 * 60 + 24;
      ev(tin, () => run(st, 'clockIn', {}, sh.sid, date, tin));
      const tout = sh.e + Math.floor(rnd(date, sh.sid, 'out') * 9);
      if (sh !== forgot) ev(tout, () => run(st, 'clockOut', {}, sh.sid, date, tout));
    });

    // 每日任務：在期限前由在班的人勾掉；偶爾晚一點；今天「外帶區動線」還沒人做（示範逾時）
    st.tasks.filter((t) => !t.date).forEach((t) => {
      if (k === 0 && t.id === 't7') return;
      if (t.id === 't13' && past) return; // 盤點完成會自動勾
      let m = t.due - 2 - Math.floor(rnd(date, t.id, 'd') * 22);
      if (rnd(date, t.id, 'late') < 0.05) m = t.due + 12 + Math.floor(rnd(date, t.id, 'lm') * 20);
      ev(m, () => run(st, 'task', { id: t.id, done: true }, who(st, date, m, t.area), date, m));
    });

    // 到貨驗收：營業時間每 30 分鐘看一次；今天的青菜晚到（13:20 才到）
    const arrive = (p) => (p.iid === 'veg' && p.date === L.addDays(day, -1) ? at(day, 13 * 60 + 20) : at(p.date, p.eta));
    for (let m = 9 * 60 + 45; m <= 21 * 60 + 15; m += 30) {
      ev(m, () => st.pos.filter((p) => p.st === 'sent' && arrive(p) <= at(date, m)).forEach((p) => run(st, 'receive', { id: p.id }, who(st, date, m, 'kitchen'), date, m)));
    }

    // 打烊：盤點 → 日結 → 照建議叫貨（今天留給你做）
    const S = sales(st, date);
    if (past) {
      ev(21 * 60 + 10, () => {
        const vals = {};
        st.ing.forEach((i) => { vals[i.id] = Math.max(0, round(i, i.stock - use(st, i, date, S.orders))); });
        if (k === -1) vals.veg = Math.min(vals.veg, round(st.ing.find((i) => i.id === 'veg'), 4)); // 昨天青菜用量暴增 → 今天低於安全量
        run(st, 'count', { vals }, who(st, date, 21 * 60 + 10, 'kitchen'), date, 21 * 60 + 10);
      });
      ev(21 * 60 + 20, () => run(st, 'dayClose', { date, ...S }, boss(st, date), date, 21 * 60 + 20));
      ev(21 * 60 + 25, () => run(st, 'orderAll', {}, boss(st, date), date, 21 * 60 + 25));
    } else if (k === 0) st.demo.fill[date] = S;

    // 支出（店長登記；店長休假的日子老闆登記）：每天市場補貨、每週醬料和耗材、每 10 天瓦斯、每月水電和廣告、偶爾維修
    const dom = +date.slice(8);
    const amt = (lo, hi, key) => Math.round((lo + (hi - lo) * rnd(date, 'exp', key)) / 10) * 10;
    const spend = (min, cat, v, note) => ev(min, () => run(st, 'expAdd', { date, cat, amt: v, note }, boss(st, date), date, min));
    const lastM = +L.prevMonth(date).slice(5);
    spend(13 * 60 + 10, 'food', amt(2800, 4600, 'mk'), '市場補貨：蔥薑蒜、香菜、辣椒、豆芽');
    if (dow === 0) spend(13 * 60 + 20, 'food', amt(7000, 9500, 'sauce'), '醬料、飲料補貨');
    if (dow === 1) spend(13 * 60 + 30, 'supply', amt(3600, 5200, 'box'), '外帶餐盒、提袋、免洗筷');
    if (dow === 4) spend(13 * 60 + 40, 'misc', amt(800, 1500, 'clean'), '清潔用品、垃圾清運');
    if (dom % 10 === 3) spend(14 * 60, 'util', amt(4000, 4600, 'gas'), '瓦斯桶 ×3');
    if (dom === 2) { spend(14 * 60 + 10, 'util', amt(13800, 16200, 'elec'), `${lastM} 月電費`); spend(14 * 60 + 15, 'util', amt(1400, 1900, 'water'), `${lastM} 月水費`); }
    if (dom === 1) spend(14 * 60 + 20, 'mkt', 2000, 'IG 廣告（月）');
    if (k === -18) spend(15 * 60, 'repair', 6500, '冷凍庫壓縮機維修');
    if (k === -9) spend(15 * 60, 'mkt', 3000, 'Google 商家廣告');

    // 一次性的事：請假、換班、公告、問答（都相對於「今天」）
    const once = {
      '-12': [[14 * 60, () => run(st, 'ask', { q: '冷藏溫度要幾度' }, 'u5', date, 14 * 60)]],
      '-8': [[15 * 60, () => run(st, 'leaveReq', { date: L.addDays(day, -5), why: '看醫生' }, 'u6', date, 15 * 60)],
        [18 * 60, () => { const lv = st.leaves.find((l) => l.sid === 'u6' && l.st === 'pending'); if (lv) run(st, 'leaveDecide', { id: lv.id, ok: true }, MGR, date, 18 * 60); }]],
      '-7': [[16 * 60, () => { const sh = st.shifts.find((x) => x.sid === 'u9' && x.date > date && !x.draft); if (sh) run(st, 'swapReq', { shift: sh.id, to: 'u5', why: '家裡有事' }, 'u9', date, 16 * 60); }],
        [19 * 60, () => { const sw = st.swaps.find((x) => x.from === 'u9' && x.st === 'pending'); if (sw) run(st, 'swapDecide', { id: sw.id, ok: true }, MGR, date, 19 * 60); }]],
      '-6': [[16 * 60, () => run(st, 'ask', { q: '客人說湯太鹹怎麼辦？' }, 'u6', date, 16 * 60)]],
      '-4': [[15 * 60 + 20, () => run(st, 'ask', { q: '外送平台備餐時間' }, 'u7', date, 15 * 60 + 20)]],
      '-2': [[16 * 60 + 10, () => run(st, 'note', { title: '本週主推：番茄牛肉麵', body: '點餐時主動推薦，加點小菜 9 折；晚班前記得補番茄。' }, MGR, date, 16 * 60 + 10)],
        [18 * 60, () => { const n = st.notes[0]; if (n) ['u5', 'u6', 'u9'].forEach((s) => run(st, 'readNote', { id: n.id }, s, date, 18 * 60)); }]],
      '-1': [[11 * 60, () => { const n = st.notes[0]; if (n) ['u7', 'u8'].forEach((s) => run(st, 'readNote', { id: n.id }, s, date, 11 * 60)); }],
        [18 * 60, () => { // 店長加排明天午間支援 12:00–15:00
          const sid = ['u7', 'u8', 'u6', 'u9', 'u5'].find((x) => !st.shifts.some((y) => y.sid === x && y.date === day && y.s < 15 * 60 && y.e > 12 * 60));
          if (sid) run(st, 'addShift', { sid, date: day, s: 12 * 60, e: 15 * 60 }, MGR, date, 18 * 60);
        }],
        [15 * 60 + 30, () => run(st, 'leaveReq', { date: L.addDays(L.monday(day), 12), why: '家裡有事' }, 'u8', date, 15 * 60 + 30)],
        [20 * 60 + 10, () => { const sh = st.shifts.filter((x) => x.sid === 'u7' && x.date > day && !x.draft).sort((a, b) => a.date.localeCompare(b.date))[0]; if (sh) run(st, 'swapReq', { shift: sh.id, to: 'u6', why: '學校考試' }, 'u7', date, 20 * 60 + 10); }]],
      0: [[10 * 60 + 20, () => run(st, 'ask', { q: '停電怎麼辦' }, 'u3', date, 10 * 60 + 20)]],
    };
    (once[String(k)] || []).forEach(([m, fn]) => ev(m, fn));
    return E.sort((a, b) => a.min - b.min);
  }

  /* ---------- 時間往後撥：照每天的行程做到 toTs ---------- */
  DEMO.advance = function advance(st, fromTs, toTs) {
    const a = L.clock(fromTs);
    const b = L.clock(toTs);
    for (let d = a.date; d <= b.date; d = L.addDays(d, 1)) {
      const lo = d === a.date ? a.min : -1;
      const hi = d === b.date ? b.min : 24 * 60;
      dayPlan(st, d).forEach((e) => { if (e.min > lo && e.min <= hi) e.fn(); });
    }
    st.demo.at = toTs;
    return st;
  };

  /* ---------- 產生範例店：從 4 週前的週一開始營業，一路做到 targetTs ---------- */
  DEMO.seed = function seed(targetTs) {
    const now = L.clock(targetTs);
    const from = L.addDays(L.monday(now.date), -28);
    const st = L.create({ store: '日日麵飯館 信義店', ownerName: '林老闆', ownerPin: PIN, sample: true, samplePin: PIN }, at(from, 7 * 60));
    st.staff.forEach((s) => { s.pinTemp = false; });
    st.demo = { from, day: now.date, fill: {}, at: targetTs };
    // 店長、外場、廚房三個試用角色固定每週休兩天，避開今天：打開試用時他們都有班
    const today = L.dowOf(now.date);
    Object.entries(OFF).forEach(([sid, days]) => {
      const off = days.filter((d) => d !== today).slice(0, 2);
      st.avail[sid] = OS.WEEK.map((_, d) => (off.includes(d) ? 'off' : 'all'));
    });
    run(st, 'finSet', { fixed: FIXED, deliv: 30 }, OWNER, from, 7 * 60 + 30);
    run(st, 'autoSchedule', { w: 0 }, MGR, from, 8 * 60);
    run(st, 'publish', { w: 0 }, MGR, from, 8 * 60 + 5);
    return DEMO.advance(st, at(from, 8 * 60 + 5), targetTs);
  };
})(typeof window !== 'undefined' ? window : globalThis);
