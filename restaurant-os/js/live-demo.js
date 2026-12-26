/* 試用模式：產生一家範例店（日日麵飯館，虛構）和過去 4 週的營運紀錄，以及「把時間往後撥」。
   所有資料都用正式營運的動作（L.act）一筆一筆做出來：排班、打卡、任務、叫貨、驗收、盤點、日結、請假換班，
   所以畫面上每個數字、每條紀錄都和正式版一樣算法。只在瀏覽器裡用，不會碰伺服器資料。 */
(function (root) {
  const OS = root.OS;
  const L = OS.live;
  const Sch = OS.sched;
  const sum = OS.sum;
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
  // 連鎖試用的其他門市（st.demo.v）：單量、客單價、食材浪費、客訴多寡不同，每天的起伏也不同（salt）
  const vOf = (st) => st.demo.v || {};
  function sales(st, date) {
    const V = vOf(st);
    const R = V.salt ? (...k) => rnd(V.salt, ...k) : rnd;
    const k = Math.max(0, (Date.parse(date) - Date.parse(st.demo.from)) / 864e5);
    let f = (Sch.WF[L.dowOf(date)] / avgWF) * (1 + 0.04 * (k / 28)) * (0.93 + 0.14 * R(date, 'n'));
    let note = '';
    const ev = R(date, 'ev');
    if (ev < 0.07) { f *= 0.84; note = '下雨，來客少'; } else if (ev > 0.95) { f *= 1.12; note = '附近有活動'; }
    // 範例店在商圈：國定假日和補假附近上班族少，單量少一些（預估會從這些日子學出假日係數）
    if (OS.HOLI[date]) { f *= 0.82; note = `${OS.HOLI[date][0]}，附近上班族少${note ? `；${note}` : ''}`; }
    const orders = Math.round(240 * f * (V.demand || 1));
    const rev = Math.round((orders * (202 + 14 * R(date, 't')) * (V.ticket || 1)) / 10) * 10;
    const dine = Math.round(rev * (0.52 + 0.06 * R(date, 'd')));
    const take = Math.round(rev * (0.28 + 0.04 * R(date, 'k')));
    return { rev, orders, dine, take, deliv: rev - dine - take, note };
  }
  const longLead = (i) => (i.lead || 0) >= 720;
  const round = (i, v) => (i.step >= 5 && Number.isInteger(i.par) ? Math.round(v) : Math.round(v * 10) / 10);
  function use(st, i, date, orders) {
    const u = i.par * (longLead(i) ? 0.27 : 0.44) * (1 + 0.35 * (orders / 240 - 1)) * (0.94 + 0.12 * rnd(date, i.id, 'use')) * (vOf(st).waste || 1);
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

  /* ---------- Google 評論（試用）：[發文時間, 星等, 名字, 內容, [回覆是第幾天, 幾點, 店長回?], { 轉客訴的類別, 幾點 }] ---------- */
  const RV = {
    '-27': [[12 * 60 + 50, 5, '張先生', '紅燒牛肉麵湯頭很濃，牛肉燉得很軟，會再來', [-26, 10 * 60 + 30]]],
    '-25': [[19 * 60 + 20, 4, 'Amy Lin', '番茄牛肉麵酸甜剛好，晚上人多要等一下位子', [-24, 15 * 60 + 10]]],
    '-23': [[13 * 60 + 5, 5, '陳小安', '服務很親切，小菜也好吃，午餐 CP 值高', [-22, 16 * 60 + 20]]],
    '-20': [[18 * 60 + 40, 4, 'Kevin', '水餃皮薄餡多，冬瓜紅茶也不錯', [-19, 15 * 60]]],
    '-17': [[20 * 60, 2, '黃先生', '中午等很久，店員很忙沒人理', [-16, 14 * 60 + 55, 'mgr'], { cat: 'slow', at: 21 * 60 + 25 }]],
    '-14': [[12 * 60 + 30, 5, '林小姐', '環境乾淨，出餐很快，上班族午餐的好選擇', [-13, 11 * 60]]],
    '-12': [[19 * 60 + 10, 5, 'Jason Wu', '牛肉麵份量很夠，滷蛋入味', [-11, 15 * 60 + 30]]],
    '-9': [[13 * 60, 4, '小琪', '湯頭好喝，麵條很Q，假日人比較多', [-8, 16 * 60]]],
    '-7': [[12 * 60 + 15, 5, '王大哥', '老闆和店員都很熱情，下次帶家人來', [-6, 15 * 60 + 40]]],
    '-5': [[19 * 60, 3, '吳小姐', '結帳時店員口氣不好', [-4, 10 * 60 + 50, 'mgr'], { cat: 'service', at: 21 * 60 + 30 }]],
    '-3': [[18 * 60 + 30, 5, 'Mia', '酸辣湯餃很好吃，推', [-2, 15 * 60 + 20]]],
    '-2': [[13 * 60, 2, '李先生', '湯太鹹，而且等很久', [-1, 14 * 60 + 55, 'mgr'], { cat: 'food', at: 21 * 60 + 30 }]],
    '-1': [[21 * 60 + 10, 3, '外送客人', '外送的麵有點糊掉，湯倒是還熱的']],
    0: [[10 * 60 + 30, 5, '周同學', '早上來吃很安靜，牛肉很嫩'],
      [11 * 60 + 40, 1, '黃小姐', '昨天晚餐吃完回家就拉肚子，全家三個人都不舒服！！大家小心！已經發到社團了']],
  };
  const RV_MORE = { '-5': [[19 * 60 + 30, 1, '路過的客人', '店員一直滑手機，叫了好幾次', null, { cat: 'service', at: 21 * 60 + 40 }]] };

  /* ---------- 一天的行程：時間到了才做（closure 在做的那一刻才看資料） ---------- */
  function dayPlan(st, date) {
    const day = st.demo.day;
    const k = Math.round((Date.parse(date) - Date.parse(day)) / 864e5); // 0＝今天，-1＝昨天
    const past = k < 0;
    const dow = L.dowOf(date);
    const E = [];
    const ev = (min, fn) => E.push({ min, fn });
    const shifts = st.shifts.filter((x) => x.date === date && !x.draft).sort((a, b) => a.s - b.s || a.sid.localeCompare(b.sid));

    // 排班：週一排下週草稿；週四 15:00 系統自動發布並寄信（HR-01）。萬一有勞基法違規沒發布，店長手動發布
    if (dow === 0) ev(10 * 60, () => { const mon = L.addDays(L.monday(date), 7); if (!st.shifts.some((x) => x.date >= mon && x.date < L.addDays(mon, 7))) run(st, 'autoSchedule', { w: 1 }, MGR, date, 10 * 60); });
    if (dow === 3) {
      ev(15 * 60, () => {
        if (L.schedTick) L.schedTick(st, at(date, 15 * 60));
        if (!st.pub[L.addDays(L.monday(date), 7)]) run(st, 'publish', { w: 1 }, MGR, date, 15 * 60);
      });
      // 收到班表：多數人當天就按「確認收到」
      ev(17 * 60, () => ['u3', 'u4', 'u6', 'u8'].forEach((sid) => run(st, 'ackWeek', { w: 1 }, sid, date, 17 * 60)));
    }
    if (dow === 4) ev(12 * 60, () => run(st, 'ackWeek', { w: 1 }, 'u9', date, 12 * 60));
    // 行事曆的固定事項：老闆、店長當天下午做完打勾（廠商對帳故意沒勾：試用時看得到「過了還沒打勾」）
    if (L.CAL_RT && L.A.calDone) L.CAL_RT.filter((x) => x.id !== 'mo-sup' && L.calRtOn(x.r, date)).forEach((x, i) => ev(16 * 60 + 30 + i, () => run(st, 'calDone', { id: x.id, date }, x.who === 'o' ? OWNER : MGR, date, 16 * 60 + 30 + i)));
    // 每天晚上 8 點的排程：提醒還沒確認班表的人（第一個班的前一天）、徵人到時間沒人接就結束
    if (L.ackTick) ev(20 * 60, () => { L.ackTick(st, at(date, 20 * 60)); L.callTick(st, at(date, 20 * 60)); });
    if (dow === 6) ev(21 * 60, () => run(st, 'ackWeek', { w: 1 }, 'u5', date, 21 * 60)); // 被提醒後才確認

    // 打卡：大多提早幾分鐘到；少數遲到；三天前有人忘了打下班卡；今天昨晚加排的午間支援遲到
    const crew = (x) => !['u2', 'u3', 'u4'].includes(x.sid);
    const lateToday = k === 0 ? shifts.find((x) => crew(x) && x.s === 12 * 60 && x.e === 14 * 60) : null;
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
      const tmp = L.isTempTask && L.isTempTask(t) ? { c: 2 + Math.floor(rnd(date, t.id, 'c') * 4), f: -22 + Math.floor(rnd(date, t.id, 'f') * 4) } : {};
      ev(m, () => run(st, 'task', { id: t.id, done: true, ...tmp }, who(st, date, m, t.area), date, m));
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
    const W = vOf(st).waste || 1;
    spend(13 * 60 + 10, 'food', Math.round((amt(2800, 4600, 'mk') * W) / 10) * 10, '市場補貨：蔥薑蒜、香菜、辣椒、豆芽');
    if (dow === 0) spend(13 * 60 + 20, 'food', Math.round((amt(7000, 9500, 'sauce') * W) / 10) * 10, '醬料、飲料補貨');
    if (dow === 1) spend(13 * 60 + 30, 'supply', amt(3600, 5200, 'box'), '外帶餐盒、提袋、免洗筷');
    if (dow === 4) spend(13 * 60 + 40, 'misc', amt(800, 1500, 'clean'), '清潔用品、垃圾清運');
    if (dom % 10 === 3) spend(14 * 60, 'util', amt(4000, 4600, 'gas'), '瓦斯桶 ×3');
    if (dom === 2) { spend(14 * 60 + 10, 'util', amt(13800, 16200, 'elec'), `${lastM} 月電費`); spend(14 * 60 + 15, 'util', amt(1400, 1900, 'water'), `${lastM} 月水費`); }
    if (dom === 1) spend(14 * 60 + 20, 'mkt', 2000, 'IG 廣告（月）');
    if (k === -18) spend(15 * 60, 'repair', 6500, '冷凍庫壓縮機維修');
    if (k === -9) spend(15 * 60, 'mkt', 3000, 'Google 商家廣告');

    // 換班申請：從最近的班找起，找第一個同事代得了的（時間不重疊、沒請假、勞基法過；代不了 swapReq 會擋，換下一個）。
    // 先找那天登記的時段也可以的同事，都沒有才找只是答應代班的
    const swapAsk = (from, after, to, why, min) => {
      const list = st.shifts.filter((x) => x.sid === from && x.date > after && !x.draft).sort((a, b) => a.date.localeCompare(b.date) || a.s - b.s);
      const fits = (sh, t) => L.okOn(st, t, sh.date, sh.s, sh.e);
      return [true, false].some((strict) => list.some((sh) => to.some((t) => (!strict || fits(sh, t)) && run(st, 'swapReq', { shift: sh.id, to: t, why }, from, date, min))));
    };
    // 一次性的事：請假、換班、公告、問答（都相對於「今天」）
    const once = {
      '-12': [[14 * 60, () => run(st, 'ask', { q: '冷藏溫度要幾度' }, 'u5', date, 14 * 60)]],
      '-8': [[15 * 60, () => run(st, 'leaveReq', { date: L.addDays(day, -5), kind: 'sick', why: '看醫生' }, 'u6', date, 15 * 60)],
        [18 * 60, () => { const lv = st.leaves.find((l) => l.sid === 'u6' && l.st === 'pending'); if (lv) run(st, 'leaveDecide', { id: lv.id, ok: true }, MGR, date, 18 * 60); }]],
      '-7': [[16 * 60, () => swapAsk('u8', date, ['u6', 'u4', 'u7'], '家裡有事', 16 * 60)],
        [19 * 60, () => { const sw = st.swaps.find((x) => x.from === 'u8' && x.st === 'pending'); if (sw) run(st, 'swapDecide', { id: sw.id, ok: true }, MGR, date, 19 * 60); }]],
      '-6': [[16 * 60, () => run(st, 'ask', { q: '客人說湯太鹹怎麼辦？' }, 'u6', date, 16 * 60)]],
      '-4': [[15 * 60 + 20, () => run(st, 'ask', { q: '外送平台備餐時間' }, 'u7', date, 15 * 60 + 20)]],
      '-2': [[16 * 60 + 30, () => run(st, 'leaveReq', { date: L.addDays(L.monday(day), 10), kind: 'annual', why: '回老家' }, 'u4', date, 16 * 60 + 30)],
        [17 * 60, () => { const lv = st.leaves.find((l) => l.sid === 'u4' && l.kind === 'annual' && l.st === 'pending'); if (lv) run(st, 'leaveDecide', { id: lv.id, ok: true }, MGR, date, 17 * 60); }],
        [16 * 60 + 10, () => run(st, 'note', { title: '本週主推：番茄牛肉麵', body: '點餐時主動推薦，加點小菜 9 折；晚班前記得補番茄。' }, MGR, date, 16 * 60 + 10)],
        [19 * 60, () => { // 隔天（昨天）要多一個人：問備用名單，20 分鐘後有人接
          if (!L.A.callOpen) return;
          const now2 = L.clock(at(date, 19 * 60));
          let k2 = '';
          let n2 = 0;
          ['午短', '晚短', '早班', '晚班'].forEach((tk) => { const tp = OS.SEED.templates.find((x) => x.k === tk); const n = L.backups(st, now2, MGR, { date: L.addDays(day, -1), s: tp.s, e: tp.e }).ok.length; if (n > n2) { n2 = n; k2 = tk; } });
          if (k2) run(st, 'callOpen', { date: L.addDays(day, -1), k: k2 }, MGR, date, 19 * 60);
        }],
        [19 * 60 + 10, () => { const c = (st.calls || []).find((x) => x.st === 'open'); if (c && c.ask[1]) run(st, 'callReply', { id: c.id, ok: false }, c.ask[1].sid, date, 19 * 60 + 10); }],
        [19 * 60 + 20, () => { const c = (st.calls || []).find((x) => x.st === 'open'); if (c) run(st, 'callReply', { id: c.id, ok: true }, c.ask[0].sid, date, 19 * 60 + 20); }],
        [18 * 60, () => { const n = st.notes[0]; if (n) ['u5', 'u6', 'u9'].forEach((s) => run(st, 'readNote', { id: n.id }, s, date, 18 * 60)); }]],
      '-1': [[11 * 60, () => { const n = st.notes[0]; if (n) ['u7', 'u8'].forEach((s) => run(st, 'readNote', { id: n.id }, s, date, 11 * 60)); }],
        [18 * 60, () => { // 店長加排明天午間支援 12:00–14:00
          // 挑加了以後這週至少還有 1 天例假、不超過兼職約定時數的人（勞基法第 36 條）
          const wk = (x) => st.shifts.filter((y) => y.sid === x && y.date >= L.monday(day) && y.date <= L.addDays(L.monday(day), 6));
          const sid = ['u7', 'u8', 'u6', 'u9', 'u5'].find((x) => {
            const ys = wk(x);
            const s0 = L.staffOf(st, x);
            return !ys.some((y) => y.date === day && y.s < 14 * 60 && y.e > 12 * 60) && new Set([...ys.map((y) => y.date), day]).size <= 6 && (s0.ft || OS.sum(ys, OS.workH) + 2 <= (s0.cap || 24));
          });
          if (sid) run(st, 'addShift', { sid, date: day, s: 12 * 60, e: 14 * 60 }, MGR, date, 18 * 60);
        }],
        [15 * 60 + 30, () => run(st, 'leaveReq', { date: L.addDays(L.monday(day), 11), kind: 'family', why: '小孩生病要照顧' }, 'u8', date, 15 * 60 + 30)],
        [20 * 60 + 10, () => swapAsk('u7', day, ['u6', 'u4', 'u8'], '學校考試', 20 * 60 + 10)]],
      0: [[10 * 60 + 20, () => run(st, 'ask', { q: '停電怎麼辦' }, 'u3', date, 10 * 60 + 20)],
        [9 * 60 + 40, () => { // 店長問備用名單：這幾天能來的人最多的那個尖峰，多找一個人（試用時可以換成被問的人回覆）
          if (!L.A.callOpen) return;
          const now2 = L.clock(at(date, 9 * 60 + 40));
          let best = null;
          for (let k2 = 1; k2 <= 6; k2 += 1) {
            const d2 = L.addDays(day, k2);
            ['晚短', '午短'].forEach((tk) => {
              const tp = OS.SEED.templates.find((x) => x.k === tk);
              const n = L.backups(st, now2, MGR, { date: d2, s: tp.s, e: tp.e }).ok.length;
              if (n && (!best || n > best.n)) best = { n, date: d2, k: tk };
            });
          }
          if (best) run(st, 'callOpen', { date: best.date, k: best.k }, MGR, date, 9 * 60 + 40);
        }],
        [10 * 60 + 30, () => { const c = (st.calls || []).find((x) => x.st === 'open'); if (c && c.ask.length > 1) run(st, 'callReply', { id: c.id, ok: false }, c.ask[c.ask.length - 1].sid, date, 10 * 60 + 30); }]],
    };
    (once[String(k)] || []).forEach(([m, fn]) => ev(m, fn));

    // 客訴：現場的由在班的外場登記（今天是王小美），評論和電話由店長登記；大多當天由店長結案
    // 故事：午餐「出餐太慢」一直出現（和午間缺人對得上）、湯太鹹、外送漏東西；前天的 Google 負評到今天還沒結案（逾時）
    const by = (who2, min) => (who2 === 'mgr' ? boss(st, date) : k === 0 && onDuty(st, date, min).some((s) => s.id === 'u4') ? 'u4' : who(st, date, min, 'floor'));
    const find = (text) => (st.cmp || []).find((c) => c.text === text && c.st !== 'done');
    const SLOW1 = '等了 30 分鐘還沒上餐，催了兩次';
    const G1 = 'Google 評論 2 星：中午等很久，店員很忙沒人理';
    const HAIR = '客人打電話說外帶的麵吃到頭髮';
    const G2 = 'Google 評論 3 星：結帳時店員口氣不好';
    const G3 = 'Google 評論 2 星：湯太鹹，而且等很久';
    const CMP = {
      '-26': [[12 * 60 + 40, 'add', { ch: 'floor', cat: 'food', text: '牛肉湯太鹹，喝兩口就不想喝了', ref: 'B2' }], [15 * 60, 'close', '牛肉湯太鹹，喝兩口就不想喝了', { how: 'remake', amt: 120, cause: 'care', note: '湯底加水沒照標準', prevent: '每批湯底先試味道再出餐', doc: 'SOP-05' }]],
      '-22': [[12 * 60 + 35, 'add', { ch: 'floor', cat: 'slow', text: SLOW1, ref: 'A5' }], [14 * 60 + 30, 'close', SLOW1, { how: 'treat', amt: 40, cause: 'staff', note: '午餐只有 2 人出餐' }]],
      '-19': [[19 * 60 + 10, 'add', { ch: 'deliv', cat: 'deliv', lvl: 'low', text: '外送少附餐具，湯匙筷子都沒有', ref: '外送單' }]],
      '-18': [[11 * 60, 'close', '外送少附餐具，湯匙筷子都沒有', { how: 'coupon', amt: 50, cause: 'flow', prevent: '外送出餐前檢查餐具、飲料、附餐' }]],
      '-16': [[15 * 60, 'note', G1, '已在 Google 回覆道歉，說明午餐正在加人'], [15 * 60 + 5, 'close', G1, { how: 'sorry', cause: 'staff', prevent: '午餐尖峰多排 1 人', doc: 'MKT-01' }]],
      '-15': [[13 * 60 + 10, 'add', { ch: 'floor', cat: 'order', lvl: 'low', text: '點紅燒牛肉麵，送來番茄牛肉麵', ref: 'C1' }], [13 * 60 + 20, 'close', '點紅燒牛肉麵，送來番茄牛肉麵', { how: 'remake', amt: 150, cause: 'care', prevent: '出餐前對單' }]],
      '-13': [[18 * 60 + 50, 'add', { ch: 'floor', cat: 'food', lvl: 'low', text: '麵煮太軟，沒有彈性', ref: 'A2' }], [20 * 60, 'close', '麵煮太軟，沒有彈性', { how: 'sorry', cause: 'flow', prevent: '煮麵用計時器（3 分 30 秒）', doc: 'SOP-05' }]],
      '-11': [[12 * 60 + 20, 'add', { ch: 'floor', cat: 'slow', text: '等了 20 幾分鐘，隔壁桌比我晚到先上', ref: 'B4' }], [14 * 60 + 40, 'close', '等了 20 幾分鐘，隔壁桌比我晚到先上', { how: 'treat', amt: 40, cause: 'flow', note: '出餐順序亂掉' }]],
      '-10': [[13 * 60 + 30, 'add', { ch: 'floor', cat: 'clean', lvl: 'low', text: '桌面黏黏的，沒擦乾淨', ref: 'A1' }], [13 * 60 + 35, 'close', '桌面黏黏的，沒擦乾淨', { how: 'sorry', cause: 'staff', note: '尖峰收桌來不及' }]],
      '-9': [[14 * 60, 'add', { ch: 'phone', cat: 'food', lvl: 'high', text: HAIR, custName: '陳小姐', custTel: '0928-111-222', t: 13 * 60 + 30 }, 'mgr'],
        [17 * 60, 'note', HAIR, '已回電道歉，客人同意退款'], [17 * 60 + 10, 'close', HAIR, { how: 'refund', amt: 220, cause: 'care', prevent: '廚房一律戴帽，出餐前檢查', doc: 'SOP-04' }]],
      '-8': [[19 * 60 + 40, 'add', { ch: 'deliv', cat: 'deliv', text: '外送的湯灑出來一半，袋子都濕了', ref: '外送單' }]],
      '-7': [[11 * 60 + 30, 'close', '外送的湯灑出來一半，袋子都濕了', { how: 'refund', amt: 180, cause: 'flow', prevent: '湯品加封膜、分裝' }]],
      '-6': [[12 * 60 + 45, 'add', { ch: 'floor', cat: 'slow', text: '午餐等了 25 分鐘，趕著回公司', ref: 'A3' }], [14 * 60 + 30, 'close', '午餐等了 25 分鐘，趕著回公司', { how: 'treat', amt: 40, cause: 'staff' }]],
      '-4': [[11 * 60, 'close', G2, { how: 'sorry', cause: 'care', prevent: '晨會說明結帳的說法', doc: 'MKT-01' }],
        [12 * 60 + 30, 'add', { ch: 'deliv', cat: 'slow', text: '外送超過 50 分鐘才到，麵都糊了', ref: '外送單' }], [15 * 60, 'close', '外送超過 50 分鐘才到，麵都糊了', { how: 'coupon', amt: 60, cause: 'staff' }]],
      '-3': [[20 * 60 + 10, 'add', { ch: 'floor', cat: 'bill', lvl: 'low', text: '多收一份小菜的錢', ref: 'B1' }], [20 * 60 + 15, 'close', '多收一份小菜的錢', { how: 'refund', amt: 40, cause: 'care' }]],
      '-2': [[12 * 60 + 50, 'add', { ch: 'floor', cat: 'slow', text: '等了快 30 分鐘，問了兩次都說快好了', ref: 'C3' }], [14 * 60 + 20, 'close', '等了快 30 分鐘，問了兩次都說快好了', { how: 'treat', amt: 40, cause: 'staff' }]],
      '-1': [[15 * 60, 'note', G3, '已在 Google 回覆道歉，等客人回應']],
      0: [[12 * 60 + 5, 'add', { ch: 'deliv', cat: 'order', text: '外送少了一杯紅茶，客人在平台反映', ref: '外送單 #2041' }], [14 * 60 + 50, 'close', '外送少了一杯紅茶，客人在平台反映', { how: 'coupon', amt: 45, cause: 'flow', prevent: '外送出餐前對單' }],
        [18 * 60 + 20, 'add', { ch: 'floor', cat: 'slow', text: '晚餐等了 25 分鐘還沒上，客人有點生氣', ref: 'A4' }]],
    };
    // 其他門市：客訴少的只留幾件；客訴多的另外加（人手不夠、服務），有兩件到今天還沒結案
    const CV = vOf(st).cmp;
    const MORE = {
      '-20': [[19 * 60 + 30, 'add', { ch: 'floor', cat: 'service', text: '問服務生問題都不太理人', ref: 'D2' }], [20 * 60 + 30, 'close', '問服務生問題都不太理人', { how: 'sorry', cause: 'care', prevent: '晨會練習點餐應對', doc: 'MKT-01' }]],
      '-14': [[19 * 60 + 5, 'add', { ch: 'floor', cat: 'slow', text: '晚餐等了 35 分鐘，隔壁桌先上', ref: 'B6' }], [20 * 60 + 40, 'close', '晚餐等了 35 分鐘，隔壁桌先上', { how: 'treat', amt: 40, cause: 'staff' }]],
      '-12': [[15 * 60 + 40, 'add', { ch: 'floor', cat: 'clean', lvl: 'low', text: '廁所沒有衛生紙', ref: '廁所' }], [16 * 60, 'close', '廁所沒有衛生紙', { how: 'sorry', cause: 'staff', prevent: '每 2 小時巡一次廁所' }]],
      '-8': [[12 * 60 + 30, 'add', { ch: 'phone', cat: 'slow', text: '外帶說 10 分鐘，等了 25 分鐘' }, 'mgr'], [16 * 60, 'close', '外帶說 10 分鐘，等了 25 分鐘', { how: 'coupon', amt: 50, cause: 'flow', prevent: '外帶單另外排序' }]],
      '-3': [[12 * 60 + 40, 'add', { ch: 'floor', cat: 'slow', text: '午餐等 30 分鐘，問誰都說不知道', ref: 'A6' }]],
      '-1': [[18 * 60 + 40, 'add', { ch: 'floor', cat: 'food', lvl: 'low', text: '湯是溫的，不夠熱', ref: 'C2' }], [19 * 60, 'close', '湯是溫的，不夠熱', { how: 'remake', amt: 120, cause: 'care', prevent: '出餐前確認湯溫' }]],
      0: [[12 * 60 + 25, 'add', { ch: 'floor', cat: 'slow', text: '中午等很久，外場只有一個人', ref: 'B3' }]],
    };
    const FEW = ['-26', '-15', '-9', '-3'];
    const today = CV === 'few' ? (FEW.includes(String(k)) ? CMP[String(k)] : []) : [...(CMP[String(k)] || []), ...(CV === 'many' ? MORE[String(k)] || [] : [])];
    (today || []).forEach(([m, type, x, y]) => ev(m, () => {
      if (type === 'add') { run(st, 'cmpAdd', { date, lvl: 'mid', ...x, t: x.t != null ? x.t : m }, by(y, m), date, m); return; }
      const c = find(x);
      if (!c) return;
      if (type === 'note') run(st, 'cmpNote', { id: c.id, text: y }, boss(st, date), date, m);
      else run(st, 'cmpClose', { id: c.id, ...y }, boss(st, date), date, m);
    }));

    // Google 評論：客人發文約 25 分鐘後同步進來，自動交給客服同事（王小美、李佳穎）；
    // 有具體事件的負評由店長一鍵轉成客訴（上面 G1～G3 的客訴就是這樣來的）；今天中午有一則高風險的還沒處理
    const RVS = Object.entries(RV).concat(CV === 'many' ? Object.entries(RV_MORE) : [])
      .map(([d, rows]) => [+d, rows.filter((r) => CV !== 'few' || r[1] >= 4)]);
    const rvBy = (gid) => ((st.revs && st.revs.list) || []).find((x) => x.gid === gid);
    RVS.forEach(([d, rows]) => rows.forEach(([t, stars, author, text, rep, cmp]) => {
      const gid = `demo-${L.addDays(date, d - k)}-${t}`;
      if (d === k) {
        // 店家評分：開店前 212 則平均 4.3，加上這段時間進來的評論
        ev(t + 25, () => {
          const list = (st.revs && st.revs.list) || [];
          const n = 212 + list.length + 1;
          const rating = (4.3 * 212 + sum(list, (x) => x.stars) + stars) / n;
          run(st, 'revImport', { items: [{ gid, stars, text, author, ts: at(date, t) }], meta: { rating, count: n }, src: 'demo' }, boss(st, date), date, t + 25);
        });
        if (cmp) ev(cmp.at, () => { const x = rvBy(gid); if (x) run(st, 'revToCmp', { id: x.id, cat: cmp.cat, lvl: 'mid' }, boss(st, date), date, cmp.at); });
      }
      if (rep && rep[0] === k) {
        ev(rep[1], () => {
          const x = rvBy(gid);
          if (x && L.revOpen(x)) run(st, 'revReply', { id: x.id, text: L.revDraft(x, st) }, rep[2] ? boss(st, date) : x.to, date, rep[1]);
        });
      }
    }));
    plusPlan(st, date, k, ev, S.orders, past);
    return E.sort((a, b) => a.min - b.min);
  }

  /* ---------- 第二十二輪：每道菜的銷售、可上班時間問卷、行銷活動、老手的叫貨經驗（只放在主試用店） ---------- */
  // 每道菜平常一天幾份（一天 240 單時）；週末牛肉麵多賣一成多
  const DISH = { m1: 33, m2: 16, m3: 30, m4: 39, m5: 9, m6: 26, m7: 10, m8: 62, m9: 44, m10: 8 };
  const dishQty = (st, date, orders) => {
    const o = {};
    const we = L.dowOf(date) >= 5;
    const salt = vOf(st).salt;
    (st.menu || []).forEach((m) => {
      if (!DISH[m.id]) return;
      // 連鎖的其他門市：每家店的點菜習慣不一樣（固定的店別係數），每天的起伏也不同
      const mix = salt ? 0.7 + 0.6 * rnd(salt, m.id, 'mix') : 1;
      const r = salt ? rnd(salt, date, m.id, 'dish') : rnd(date, m.id, 'dish');
      o[m.id] = Math.max(0, Math.round(DISH[m.id] * mix * (orders / 240) * (we && (m.id === 'm1' || m.id === 'm2') ? 1.12 : 1) * (0.88 + 0.24 * r)));
    });
    return o;
  };
  // 連鎖試用的加盟店也做行銷（試跨店排名）：板橋店 LINE 官方帳號＋集點卡、台中公益店 KOL＋外送平台活動
  const CHAIN_CAMP = {
    banqiao: [[-20, { mk: 'lineoa', days: 14, cost: 800, note: 'LINE 好友 9 折券' }], [-7, { mk: 'stamp', cost: 1500, note: '集 8 點送一碗牛肉麵' }]],
    taichung: [[-18, { mk: 'kol', days: 7, cost: 6000, note: '在地美食帳號開箱' }], [-6, { mk: 'delivpromo', days: 7, cost: 2500, note: '外送滿 300 折 30' }]],
  };
  function plusPlan(st, date, k, ev, orders, past) {
    const salt = vOf(st).salt;
    if (salt) {
      if (past) { const items = dishQty(st, date, orders); ev(21 * 60 + 12, () => { st.items = st.items || {}; st.items[date] = items; }); }
      (CHAIN_CAMP[salt] || []).filter(([d]) => d === k).forEach(([, c]) => ev(15 * 60, () => run(st, 'campStart', { mk: c.mk, from: date, to: c.days ? L.addDays(date, c.days - 1) : null, cost: c.cost, exp: false, note: c.note }, boss(st, date), date, 15 * 60)));
      return;
    }
    // 每道菜的銷售：打烊後從 POS 匯出；昨天那份是店長把 POS 的「商品銷售報表」Excel 拖進來匯入的
    if (past) {
      const items = dishQty(st, date, orders);
      if (k === -1) {
        ev(21 * 60 + 30, () => run(st, 'importData', {
          kind: 'sales', file: `商品銷售報表_${date.replace(/-/g, '')}.xlsx`,
          rows: Object.keys(items).map((mid, i) => { const m = st.menu.find((x) => x.id === mid); return { line: i + 2, date: date.replace(/-/g, '/'), item: m.name, qty: String(items[mid]), amt: String(items[mid] * m.price) }; }),
        }, boss(st, date), date, 21 * 60 + 30));
      } else ev(21 * 60 + 12, () => { st.items = st.items || {}; st.items[date] = items; });
    }
    // 老手的叫貨經驗：開店第一天記下（牛腱週末前多叫一成；雞腿老手平常都多叫一點）
    if (date === st.demo.from) {
      ev(8 * 60 + 10, () => {
        run(st, 'ingTip', { iid: 'beef', adj: 10, tip: '週五、週六前多叫 1 成：假日牛肉麵賣比較多' }, OWNER, date, 8 * 60 + 10);
        run(st, 'ingTip', { iid: 'veg', tip: '颱風、下大雨前一天多叫，菜價會漲' }, OWNER, date, 8 * 60 + 10);
        const leg = st.ing.find((i) => i.id === 'leg');
        if (leg) leg.hab = [1.1, 1.05, 1.1, 1.15];
      });
    }
    // 行銷活動：Google 商家廣告（和支出那筆 NT$3,000 同一個）、每月的 IG、結帳的評論 QR 卡
    if (k === -14) ev(16 * 60, () => run(st, 'campStart', { mk: 'review', from: date, cost: 0, note: '自己印的桌卡' }, MGR, date, 16 * 60));
    if (k === -9) ev(15 * 60 + 5, () => run(st, 'campStart', { mk: 'ads', from: date, to: L.addDays(date, 6), cost: 3000, exp: false, note: '附近 2 公里、午晚餐時段' }, boss(st, date), date, 15 * 60 + 5));
    if (+date.slice(8) === 1 && k > -28) ev(14 * 60 + 25, () => run(st, 'campStart', { mk: 'hero', name: 'IG 廣告＋招牌菜短影音', from: date, to: L.addDays(date, L.dim(date) - 1), cost: 2000, exp: false, note: '每月 IG 廣告 NT$2,000' }, boss(st, date), date, 14 * 60 + 25));
    // 下週可上班時間問卷：前一週的週五發、週三截止（今天是週一的話，還有兩個人沒填）；截止那天 10 點提醒、晚上的排程照問卷排
    const mon = L.addDays(L.monday(st.demo.day), 7);
    const j = Math.round((Date.parse(date) - Date.parse(mon)) / 864e5); // -10＝前一週的週五
    if (j === -10) ev(15 * 60 + 30, () => run(st, 'surveySend', { mon }, MGR, date, 15 * 60 + 30));
    const fill = (sid, min, ch, max, note) => ev(min, () => {
      const d = (L.availFor(st, mon)[sid] || Array(7).fill('all')).slice();
      Object.keys(ch).forEach((x) => { d[x] = ch[x]; });
      run(st, 'surveyFill', { mon, d, max, note }, sid, date, min);
    });
    if (j === -10) { fill('u3', 17 * 60 + 40, {}, 0, ''); fill('u4', 21 * 60 + 5, { 2: 'pm' }, 0, '週三早上要去銀行'); }
    if (j === -9) { fill('u5', 11 * 60 + 20, { 3: 'off' }, 20, '週四期末考'); fill('u8', 20 * 60 + 30, { 5: '600-1080' }, 0, '週六晚上有家庭聚會'); }
    if (j === -8) fill('u9', 9 * 60 + 15, {}, 0, '');
    if (j >= -6 && j < 0) [10 * 60 + 5, L.CRON_H * 60 + 5].forEach((m) => ev(m, () => L.svTick(st, at(date, m))));
  }

  /* ---------- 時間往後撥：照每天的行程做到 toTs ---------- */
  // hooks（連鎖試用）：總部那邊的事 { date, min, fn(st, ts) }，跟門市的行程一起照時間做
  DEMO.advance = function advance(st, fromTs, toTs, hooks) {
    const a = L.clock(fromTs);
    const b = L.clock(toTs);
    for (let d = a.date; d <= b.date; d = L.addDays(d, 1)) {
      const lo = d === a.date ? a.min : -1;
      const hi = d === b.date ? b.min : 1440 + L.CUT; // 營業日到隔天凌晨 4:00
      const hk = (hooks || []).filter((h) => h.date === d).map((h) => ({ min: h.min, fn: () => h.fn(st, at(d, h.min)) }));
      const plan = dayPlan(st, d);
      (hk.length ? plan.concat(hk).sort((x, y) => x.min - y.min) : plan).forEach((e) => { if (e.min > lo && e.min <= hi) e.fn(); });
    }
    st.demo.at = toTs;
    return st;
  };

  /* ---------- 產生範例店：從 4 週前的週一開始營業，一路做到 targetTs ---------- */
  // opt（連鎖試用的其他門市）：store 店名、owner 老闆、ownerTitle、names 員工名字、rent 房租、roy 權利金、v 差異、hooks 總部的事
  DEMO.seed = function seed(targetTs, opt) {
    const o = opt || {};
    const now = L.clock(targetTs);
    const from = L.addDays(L.monday(now.date), -28);
    const st = L.create({ store: o.store || '日日麵飯館 信義店', ownerName: o.owner || '林老闆', ownerPin: PIN, sample: true, samplePin: PIN }, at(from, 7 * 60));
    st.staff.forEach((s, i) => { s.pinTemp = false; if (i && o.names && o.names[i - 1]) s.name = o.names[i - 1]; });
    if (o.ownerTitle) st.staff[0].title = o.ownerTitle;
    // 範例店守法：時薪不低於今天適用的最低工資（2027 年起 205 元）
    const minH = OS.minWage(now.date).h;
    st.staff.forEach((s) => { if (s.wage > 0 && s.wage < minH) s.wage = minH; });
    st.demo = { from, day: now.date, fill: {}, at: targetTs, ...(o.v ? { v: o.v } : {}) };
    // 店長、外場、廚房三個試用角色固定每週休兩天，避開今天：打開試用時他們都有班
    const today = L.dowOf(now.date);
    Object.entries(OFF).forEach(([sid, days]) => {
      const off = days.filter((d) => d !== today).slice(0, 2);
      st.avail[sid] = OS.WEEK.map((_, d) => (off.includes(d) ? 'off' : 'all'));
    });
    // 到職日（相對於今天）：店長 6 年多、廚房剛滿 3 年（新的一年特休要告知、上一年沒休完的要折算）、
    // 張家豪剛滿 6 個月（第一次有特休）、李佳穎特休 18 天後到期、黃雅婷到職 4 個月還沒有特休
    const HIRE = { u2: [-74, 0], u3: [-36, -12], u4: [-29, 0], u5: [-6, -9], u6: [-24, 18], u7: [-16, 0], u8: [-4, 0], u9: [-38, 0] };
    Object.entries(HIRE).forEach(([sid, [m, d]]) => { const s = L.staffOf(st, sid); if (s) s.hire = L.addDays(L.addMonths(now.date, m), d); });
    // 法規：法定資料（出生日期、健康檢查與體格檢查、加保日、烹調技術士證）。[幾歲, 幾天前檢查, 有證]
    // 王小美的健康檢查 25 天後到期（示範提醒）；黃雅婷 17 歲，已收法定代理人同意書
    const LAWD = { u2: [38, 200], u3: [47, 100, 1], u4: [25, 340], u5: [22, 150, 1], u6: [31, 60], u7: [20, 250], u8: [17, 0], u9: [52, 180] };
    Object.entries(LAWD).forEach(([sid, [age, ago, cert]]) => {
      const s = L.staffOf(st, sid);
      if (!s) return;
      s.birth = L.addDays(L.addMonths(now.date, -12 * age), -40 - age * 7);
      s.hc = sid === 'u8' ? L.addDays(s.hire, -5) : L.addDays(now.date, -ago);
      s.pe = s.hc;
      s.insIn = s.hire;
      if (cert) s.cert = 1;
      if (age < 18) s.guard = 1;
    });
    // 店家資料（決定哪些規定適用）；豬肉、牛肉原產地、豆腐非基改
    st.law = { p: { kind: 'eatery', city: 'tpe', area: 120, seats: 48, gas: 0, inv: 'gui', reg: 'co' } };
    [['beef', 'beef', '澳洲'], ['pork', 'pork', '台灣'], ['dump', 'pork', '台灣']].forEach(([iid, meat, orig]) => { const i = st.ing.find((x) => x.id === iid); if (i) Object.assign(i, { meat, orig }); });
    const tofu = st.ing.find((x) => x.id === 'tofu');
    if (tofu) tofu.gmo = 'n';
    // 用系統之前已經休過的假：店長補登（特休、病假）
    const PAST = [['u2', [3, 12, 20], 'annual'], ['u3', [10, 40, 75, 110, 150, 200, 260], 'annual'], ['u4', [20, 45, 70, 100], 'annual'], ['u6', [30, 150], 'annual'], ['u7', [40], 'annual'],
      ['u5', [55], 'sick'], ['u9', [25], 'sick'], ['u6', [90], 'personal']];
    PAST.forEach(([sid, ds, kind]) => ds.forEach((k) => run(st, 'leaveLog', { sid, date: L.addDays(from, -k), kind, why: '系統啟用前' }, MGR, from, 7 * 60 + 20)));
    // 教育訓練（保存 5 年）：全員食品衛生 3 小時、新進安全衛生 3 小時、持證廚師講習 8 小時
    const crew = st.staff.filter((x) => x.active && x.role !== 'owner').map((x) => x.id);
    run(st, 'trainLog', { k: 'food', date: L.addDays(from, -45), h: 3, t: '食品衛生講習（衛生局線上課程）', sids: crew.filter((x) => x !== 'u8') }, MGR, from, 7 * 60 + 22);
    run(st, 'trainLog', { k: 'food', date: L.addDays(L.staffOf(st, 'u8').hire, 1), h: 3, t: '新進人員食品衛生教育訓練', sids: ['u8'] }, MGR, from, 7 * 60 + 23);
    run(st, 'trainLog', { k: 'safety', date: L.addDays(from, -40), h: 3, t: '安全衛生教育訓練（刀具、燙傷、滑倒）', sids: crew }, MGR, from, 7 * 60 + 24);
    run(st, 'trainLog', { k: 'cert', date: L.addDays(from, -60), h: 8, t: '持證廚師衛生講習', sids: ['u3', 'u5'] }, MGR, from, 7 * 60 + 25);
    // 系統查不到、老闆已經做完登記的事（勞資會議、垃圾清運合約這類還沒登記：示範「登記完成」）
    [['reg', -400, ''], ['fReg', -200, '登錄字號 A-1234567'], ['pli', -60, '產品責任險（每人 300 萬、每事故 1,000 萬）', 305], ['plastic', -300, ''], ['smoking', -300, ''], ['price', -300, '菜單寫不收服務費']]
      .forEach(([id, d, note, exp]) => run(st, 'lawDone', { id, date: L.addDays(from, d), note, ...(exp ? { exp: L.addDays(from, exp) } : {}) }, OWNER, from, 7 * 60 + 26));
    run(st, 'finSet', { fixed: o.rent ? FIXED.map((f) => (f.name === '房租' ? { ...f, amt: o.rent } : f)) : FIXED, deliv: 30 }, OWNER, from, 7 * 60 + 30);
    if (o.roy) st.fin.roy = { ...o.roy };
    run(st, 'revSet', { cs: ['u4', 'u6'] }, MGR, from, 7 * 60 + 35); // Google 評論交給外場組長和櫃台
    // 班表：每週四 15:00 自動發布下週、寄信給有填信箱的人（範例信箱都是 example.com，試用版不會真的寄）
    ['u2', 'u3', 'u4', 'u5', 'u6', 'u8'].forEach((sid) => { const s = L.staffOf(st, sid); if (s) s.email = `${sid}.demo@example.com`; });
    ['u2', 'u4', 'u7', 'u8'].forEach((sid) => { const s = L.staffOf(st, sid); if (s) s.line = { id: `demo-${sid}`, date: from }; }); // 綁定 LINE 的人（試用版不會真的傳）
    if (L.A.schedCfg) run(st, 'schedCfg', { on: true, dow: 3, t: 15 * 60, make: true }, MGR, from, 7 * 60 + 40);
    run(st, 'autoSchedule', { w: 0 }, MGR, from, 8 * 60);
    run(st, 'publish', { w: 0 }, MGR, from, 8 * 60 + 5);
    return DEMO.advance(st, at(from, 8 * 60 + 5), targetTs, o.hooks);
  };
})(typeof window !== 'undefined' ? window : globalThis);
