/* 加盟連鎖（第二階段）：總部的日常營運。
   - 總部人員與權限：總部管理（全部）、督導（巡店、只看負責的門市）、中央廚房（出貨）
   - 權利金每月對帳單：總部開立 → 加盟主確認或提出疑問 → 總部登記收款（可以分期）
   - 巡店稽核：14 項檢查、評分；不合格的變成改善事項 → 店長回報已改善 → 督導確認結案
   - 菜單和 SOP：總部改一次，同步到每一家；門市不能改總部的 SOP，員工按「已讀」，總部看得到每家讀了幾人
   - 中央採購：各店叫中央廚房的貨彙總到總部，總部出貨；物料款跟權利金一起進對帳單
   資料放在哪裡：總部自己的東西（人員、總部版本的菜單和 SOP、紀錄）在 meta；
   跟某一家店有關的（對帳單、巡店紀錄、同步過去的 SOP 和菜單、叫貨單）放在那家店的資料裡，
   所以門市的人用原本的動作（L.act）就能確認、回報、已讀，總部讀各店的資料來彙總。 */
(function (root) {
  const OS = root.OS;
  const L = OS.live;
  const C = L.chain;
  const S = OS.SEED;
  const sum = (a, f) => a.reduce((n, x) => n + (f ? f(x) : x), 0);
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const plain = (x, max) => Array.from(String(x == null ? '' : x).replace(/[\u0000-\u001f\u007f<>]/g, ' ').trim()).slice(0, max || 40).join('');
  const no = (m) => { throw new L.Oops(m); };
  const money = (n) => OS.money(n);
  const num = (x, d) => { const v = Number(x); return Number.isFinite(v) ? v : (d || 0); };
  const pad = (n) => String(n).padStart(2, '0');

  /* ================= 總部人員與權限 ================= */
  C.HROLE = { admin: '總部管理', sup: '督導', ck: '中央廚房' };
  // 每個角色看得到的總部頁面
  C.HPAGES = {
    admin: ['hq', 'hqStores', 'hqBills', 'hqAudit', 'hqSupply', 'hqLib', 'hqStd', 'hqTeam', 'hqPlan'],
    sup: ['hq', 'hqStores', 'hqAudit', 'hqLib'],
    ck: ['hqSupply', 'hqLib'],
  };
  // 每個總部動作誰能做
  C.HPERM = {
    hqOpenStore: ['admin'], hqPolicy: ['admin'], hqNote: ['admin', 'sup'],
    hqBill: ['admin'], hqBillPaid: ['admin'],
    hqAudit: ['admin', 'sup'], hqAuditOk: ['admin', 'sup'],
    hqDoc: ['admin'], hqMenu: ['admin'], hqShip: ['admin', 'ck'],
    hqTeam: ['admin'], hqTeamOff: ['admin'], hqOwnerPin: ['admin'], hqMyPin: ['admin', 'sup', 'ck'],
  };
  // 權限一覽（總部人員頁、說明文件用）
  C.PERM_TABLE = [
    { who: '總部管理（營運總監）', can: '全部：總覽、門市、對帳與收款、巡店、中央採購、菜單和 SOP、總部標準、總部人員、開加盟店', not: '不能改加盟店自己的營運資料（排班、叫貨、日結）' },
    { who: '督導', can: '負責門市的總覽、巡店評分、確認改善、發總部公告、看 SOP 讀了幾人', not: '看不到對帳與收款；不能改總部標準、菜單和 SOP、人員' },
    { who: '中央廚房', can: '各店叫中央廚房的貨、出貨；看菜單和 SOP', not: '看不到營收、成本、對帳' },
    { who: '加盟主（門市老闆）', can: '自己這家店的全部，加上：確認總部對帳單、看巡店結果', not: '看不到其他門市；不能改總部的 SOP 和菜單' },
    { who: '門市店長', can: '自己店的排班、叫貨、日結、客訴；回報巡店改善', not: '看不到對帳單、房租和淨利' },
    { who: '門市員工', can: '打卡、任務、班表、問 SOP；總部更新的 SOP 按已讀', not: '看不到金額' },
  ];
  C.TEAM = [
    { id: 'h1', name: '周總監', title: '營運總監', role: 'admin', stores: [] },
    { id: 'h2', name: '吳督導', title: '營運督導', role: 'sup', stores: ['s2', 's3'] },
    { id: 'h3', name: '陳師傅', title: '中央廚房主任', role: 'ck', stores: [] },
  ];
  C.member = (meta, id) => {
    const t = (meta.team || []).filter((m) => m.active !== false);
    return t.find((m) => m.id === id) || t.find((m) => m.role === 'admin') || t[0] || null;
  };
  // 督導只看負責的門市（沒有指定＝全部）；總部管理、中央廚房看全部
  C.scope = (meta, m) => meta.stores.filter((s) => !m || m.role !== 'sup' || !(m.stores || []).length || m.stores.includes(s.id)).map((s) => s.id);
  C.pubMember = (m) => ({ id: m.id, name: m.name, title: m.title, role: m.role, stores: (m.stores || []).slice(), active: m.active !== false, hasPin: !!m.pin, pinTemp: !!m.pinTemp });

  /* ================= 菜單 ================= */
  C.CK = '中央廚房';
  C.MENU_CAT = { main: '主餐', side: '小菜', drink: '飲料' };
  C.MENU = [
    { id: 'm1', name: '紅燒牛肉麵', cat: 'main', price: 200, portion: '牛腱 120g（6 片）、拉麵條 200g、湯 450ml、青菜 50g' },
    { id: 'm2', name: '番茄牛肉麵', cat: 'main', price: 210, portion: '牛腱 120g、牛番茄 120g、拉麵條 200g、湯 450ml' },
    { id: 'm3', name: '滷肉飯套餐', cat: 'main', price: 150, portion: '白米 200g、滷肉 80g、滷蛋 1 顆、燙青菜 80g' },
    { id: 'm4', name: '香酥雞腿飯', cat: 'main', price: 180, portion: '雞腿 1 支、白米 200g、青菜 80g' },
    { id: 'm5', name: '手工水餃（10 顆）', cat: 'side', price: 90, portion: '手工水餃 10 顆、沾醬 1 份' },
    { id: 'm6', name: '燙青菜', cat: 'side', price: 50, portion: '青菜 150g、肉燥 15g' },
    { id: 'm7', name: '滷蛋豆腐拼盤', cat: 'side', price: 60, portion: '滷蛋 1 顆、板豆腐 100g' },
    { id: 'm8', name: '冬瓜紅茶', cat: 'drink', price: 35, portion: '冬瓜紅茶基底 300ml、冰塊半杯' },
  ];
  // 價格：有「幾月幾日起」的新價格，到那天才換
  C.priceOn = (m, date) => (m.next && m.next.from <= date ? m.next.price : m.price);

  /* ================= 巡店稽核表 ================= */
  C.AUDIT = [
    { sec: '食安衛生', items: [{ id: 'a1', t: '冷藏 ≤ 7°C（店內標準 5°C）、冷凍 ≤ -18°C，溫度有記錄' }, { id: 'a2', t: '食材貼開封／效期標籤，先進先出' }, { id: 'a3', t: '生熟食分開存放，砧板刀具分色' }, { id: 'a4', t: '廚房戴帽子口罩，出餐前洗手' }] },
    { sec: '出餐品質', items: [{ id: 'b1', t: '份量照 SOP-05（牛腱 120g、麵 200g、湯 450ml）' }, { id: 'b2', t: '湯溫和味道照標準（出餐前試味）' }, { id: 'b3', t: '尖峰出餐 15 分鐘內' }] },
    { sec: '服務', items: [{ id: 'c1', t: '進門招呼、主動說明點餐方式' }, { id: 'c2', t: '客訴照 SOP-04 五步驟處理、期限內結案', sys: 'cmp' }] },
    { sec: '環境', items: [{ id: 'd1', t: '用餐區、桌面、地面乾淨' }, { id: 'd2', t: '廁所每 2 小時巡檢並記錄' }] },
    { sec: '營運紀律', items: [{ id: 'e1', t: '每日任務照時間完成', sys: 'tasks' }, { id: 'e2', t: '每天打烊盤點、日結', sys: 'close' }, { id: 'e3', t: '招牌、制服、菜單是總部最新版本' }] },
  ];
  C.AUDIT_ITEMS = C.AUDIT.reduce((a, s) => a.concat(s.items.map((x) => ({ ...x, sec: s.sec }))), []);
  C.AUDIT_FIX_DAYS = 3;
  C.grade = (score) => (score >= 90 ? '優良' : score >= 75 ? '合格' : '待改善');
  // 系統帶入的參考（督導還是要自己看現場）：近 7 天任務、盤點、日結；近 30 天客訴逾期
  C.auditHints = function auditHints(st, now) {
    const days = [];
    for (let i = 1; i <= 7; i += 1) days.push(L.addDays(now.date, -i));
    const daily = st.tasks.filter((t) => !t.date);
    const doneN = sum(days, (d) => daily.filter((t) => st.done[d] && st.done[d][t.id]).length);
    const all = daily.length * days.length;
    const closeN = days.filter((d) => st.sales[d]).length;
    const countN = days.filter((d) => st.counts.some((c) => c.date === d)).length;
    const start = L.addDays(now.date, -29);
    const nowAbs = L.absMin(now.date, now.min);
    const cmp = (st.cmp || []).filter((c) => c.date >= start);
    const late = cmp.filter((c) => (c.st === 'done' ? c.fix && L.absMin(c.fix.date, c.fix.t || 0) > c.dueAt : nowAbs > c.dueAt)).length;
    return {
      tasks: all ? `系統：近 7 天每日任務完成 ${Math.round((doneN / all) * 100)}%（${doneN}/${all}）` : '',
      close: `系統：近 7 天日結 ${closeN}/7 天、盤點 ${countN}/7 天`,
      cmp: `系統：近 30 天客訴 ${cmp.length} 件，超過期限才結案或還沒結案 ${late} 件`,
    };
  };

  /* ================= 門市資料的小工具 ================= */
  const ownerOf = (st) => st.staff.find((x) => x.role === 'owner' && x.active) || st.staff[0];
  const bump = (st) => { st.rev = (st.rev || 0) + 1; };
  C.initStore = function initStore(st, meta) {
    st.hq = st.hq || { bills: [], audits: [], seq: { audit: 0 } };
    const ids = new Set(meta.lib.docs.map((d) => d.id));
    // 總部版本的 SOP 換進來（門市自己寫的保留）
    st.docs = [...meta.lib.docs.map((d) => ({ ...clone(d), hq: true })), ...st.docs.filter((d) => !ids.has(d.id) && !d.hq)];
    st.docs.forEach((d) => { delete d.upd; delete d.lib; });
    // 菜單照總部；門市原本填好的配方（同一道菜）留著，菜單分析和叫貨建議要用
    const old = st.menu || [];
    st.menu = clone(meta.lib.menu).map((m) => { const o = old.find((x) => x.id === m.id || x.name === m.name); return o && o.rec && !m.rec ? { ...m, rec: { ...o.rec } } : m; });
  };

  /* ---------- 總部 → 門市：SOP、菜單 ---------- */
  C.pushDoc = function pushDoc(st, doc, ts) {
    const now = L.clock(ts);
    let d = st.docs.find((x) => x.id === doc.id);
    if (!d) { d = { id: doc.id }; st.docs.push(d); }
    const { lib, chg, ...rest } = clone(doc); // eslint-disable-line no-unused-vars
    Object.assign(d, rest, { hq: true, upd: { date: now.date, t: now.min, chg: chg || '', ack: [] } });
    L.notify(st, now, 'all', `【總部 SOP】${d.id}《${d.title}》${d.ver}${doc.chg ? `：${doc.chg}` : ''}。請到「知識中心」閱讀後按「已讀」`);
    L.logIt(st, now, '總部', `總部更新 SOP：${d.id}《${d.title}》${d.ver}`, [doc.chg || '內容更新', '門市不能修改總部的 SOP', '全員通知，請閱讀後按已讀']);
    bump(st);
  };
  C.pushMenu = function pushMenu(st, menu, ts, text) {
    const now = L.clock(ts);
    // 菜名、價格照總部；門市自己填的配方留著（叫貨建議要用），門市自己加的菜（own）也留著
    const old = st.menu || [];
    st.menu = clone(menu).map((m) => { const o = old.find((x) => x.id === m.id); return o && o.rec && !m.rec ? { ...m, rec: o.rec } : m; }).concat(old.filter((x) => x.own));
    L.notify(st, now, 'all', `【總部菜單】${text}`);
    L.logIt(st, now, '總部', '總部更新菜單', [text]);
    bump(st);
  };

  /* ---------- 對帳單 ---------- */
  C.BILL_DUE = 10; // 次月 10 日前付款
  C.BILL_ST = { sent: '待加盟主確認', ok: '已確認，待付款', ask: '加盟主有疑問', part: '部分收款', paid: '已收款' };
  C.PAY_HOW = { transfer: '匯款', cash: '現金', other: '其他' };
  // 某個月的對帳金額：權利金＋行銷基金（照那個月日結的營收）＋中央廚房物料（那個月叫的貨；到貨少的照實收量）
  C.billCalc = function billCalc(st, mon) {
    const days = Object.keys(st.sales).filter((d) => d.startsWith(mon)).sort();
    const rev = sum(days, (d) => st.sales[d].rev);
    const r = (st.fin && st.fin.roy) || { pct: 0, mkt: 0 };
    const all = Math.round(rev * (r.pct + r.mkt)); // 跟加盟店財務頁「抽成＋權利金」裡的同一筆
    const roy = Math.round(rev * r.pct);
    const pos = st.pos.filter((p) => p.sup === C.CK && p.date.startsWith(mon));
    const cen = Math.round(sum(pos, (p) => (p.st === 'arrived' && p.qty ? (p.cost * (p.got == null ? p.qty : p.got)) / p.qty : p.cost)));
    return { mon, days: days.length, from: days[0] || '', to: days[days.length - 1] || '', rev, pct: r.pct, mkt: r.mkt, roy, mktAmt: all - roy, cen, cenN: pos.length, total: all + cen };
  };
  C.billDue = (mon) => { const [y, m] = mon.split('-').map(Number); return m === 12 ? `${y + 1}-01-${pad(C.BILL_DUE)}` : `${y}-${pad(m + 1)}-${pad(C.BILL_DUE)}`; };
  C.billState = function billState(b, now) {
    const paidAmt = sum(b.pay || [], (p) => p.amt);
    const left = Math.max(0, b.total - paidAmt);
    const over = b.st !== 'paid' && now.date > b.due;
    return { ...b, paidAmt, left, over, label: over ? `逾期未收（${C.BILL_ST[b.st]}）` : C.BILL_ST[b.st] };
  };
  const hist = (b, now, text) => { b.hist = b.hist || []; b.hist.push({ date: now.date, t: now.min, text }); };
  C.issueBill = function issueBill(st, mon, ts, note) {
    const now = L.clock(ts);
    const x = C.billCalc(st, mon);
    const mn = `${+mon.slice(5)} 月`;
    let b = st.hq.bills.find((y) => y.mon === mon);
    if (b) {
      if (b.st !== 'ask') no(`${mn}對帳單已經${C.BILL_ST[b.st]}，不用重開`);
      Object.assign(b, x, { st: 'sent', date: now.date });
      delete b.ok;
      hist(b, now, `總部回覆並重開${note ? `：${note}` : ''}`);
      L.notify(st, now, 'owner', `【總部對帳單】${mn}對帳單已更新${note ? `：${note}` : ''}。請到「財務」確認`);
    } else {
      b = { id: `B${mon.replace('-', '')}`, ...x, date: now.date, due: C.billDue(mon), st: 'sent', pay: [], hist: [] };
      if (note) b.note = plain(note, 120);
      hist(b, now, '總部開立');
      st.hq.bills.unshift(b);
      L.notify(st, now, 'owner', `【總部對帳單】${mn}對帳單 ${money(b.total)}（${C.billDue(mon).slice(5).replace('-', '/')} 前付款）。請到「財務」確認金額`);
    }
    L.logIt(st, now, '總部', `總部開立 ${mn}對帳單`, [`權利金 ${money(b.roy)}＋行銷基金 ${money(b.mktAmt)}＋中央廚房物料 ${money(b.cen)} ＝ ${money(b.total)}`, `營收 ${money(b.rev)}（日結 ${b.days} 天）`]);
    bump(st);
    return b;
  };
  C.payBill = function payBill(st, id, a, who, ts) {
    const now = L.clock(ts);
    const b = st.hq.bills.find((y) => y.id === id) || no('找不到這張對帳單');
    if (b.st === 'paid') no('這張已經收齊了');
    const left = b.total - sum(b.pay, (p) => p.amt);
    const amt = Math.round(num(a.amt, -1));
    if (amt <= 0 || amt > left) no(`收款金額要在 1 到 ${money(left)} 之間`);
    const date = L.isDate(a.date) && a.date <= now.date ? a.date : now.date;
    const how = C.PAY_HOW[a.how] ? a.how : 'transfer';
    b.pay.push({ date, amt, how, by: who, note: plain(a.note, 40) });
    b.st = amt === left ? 'paid' : 'part';
    const mn = `${+b.mon.slice(5)} 月`;
    hist(b, now, `收款 ${money(amt)}（${C.PAY_HOW[how]}，${L.md(date)}）${b.st === 'paid' ? '，已收齊' : `，還差 ${money(left - amt)}`}`);
    L.notify(st, now, 'owner', `【總部對帳單】${mn}已收到 ${money(amt)}${b.st === 'paid' ? '，已收齊，謝謝' : `，還差 ${money(left - amt)}`}`);
    L.logIt(st, now, '總部', `總部登記收款：${mn}對帳單`, [`${money(amt)}（${C.PAY_HOW[how]}）`, b.st === 'paid' ? '已收齊' : `還差 ${money(left - amt)}`]);
    bump(st);
    return b;
  };

  /* ---------- 巡店 ---------- */
  C.pushAudit = function pushAudit(st, a, who, ts) {
    const now = L.clock(ts);
    const res = {};
    const notes = {};
    const miss = C.AUDIT_ITEMS.filter((x) => !['ok', 'bad', 'na'].includes((a.res || {})[x.id]));
    if (miss.length) no(`還有 ${miss.length} 項沒有勾（第一項：${miss[0].t}）`);
    C.AUDIT_ITEMS.forEach((x) => { res[x.id] = a.res[x.id]; const n = plain((a.notes || {})[x.id], 60); if (n) notes[x.id] = n; });
    const ok = C.AUDIT_ITEMS.filter((x) => res[x.id] === 'ok').length;
    const bad = C.AUDIT_ITEMS.filter((x) => res[x.id] === 'bad');
    if (!ok && !bad.length) no('至少要有一項不是「不適用」');
    const score = Math.round((ok / (ok + bad.length)) * 100);
    st.hq.seq = st.hq.seq || { audit: 0 };
    st.hq.seq.audit += 1;
    const due = L.addDays(now.date, C.AUDIT_FIX_DAYS);
    const rec = {
      id: `A${st.hq.seq.audit}`, date: now.date, t: now.min, by: who, res, notes, score, sum: plain(a.sum, 120),
      fixes: bad.map((x) => ({ item: x.id, text: notes[x.id] || x.t, due, st: 'open', hist: [] })),
    };
    st.hq.audits.unshift(rec);
    if (st.hq.audits.length > 30) st.hq.audits.length = 30;
    const msg = `【巡店】${who} 巡店 ${score} 分（${C.grade(score)}）${bad.length ? `：${bad.length} 項要改善，${L.md(due)} 前到「今天」回報` : '，全部合格'}`;
    L.notify(st, now, 'manager', msg);
    L.notify(st, now, 'owner', msg);
    L.logIt(st, now, who, `${who} 巡店：${score} 分`, [`合格 ${ok} 項、要改善 ${bad.length} 項`, ...bad.slice(0, 4).map((x) => `改善：${notes[x.id] || x.t}`)]);
    bump(st);
    return rec;
  };
  const fixOf = (st, aid, item) => {
    const au = st.hq.audits.find((x) => x.id === aid) || no('找不到這次巡店');
    const f = au.fixes.find((x) => x.item === item) || no('找不到這個改善事項');
    return { au, f };
  };
  C.auditVerify = function auditVerify(st, aid, item, ok, note, who, ts) {
    const now = L.clock(ts);
    const { f } = fixOf(st, aid, item);
    if (f.st !== 'done') no(f.st === 'ok' ? '這項已經結案了' : '門市還沒回報改善');
    if (ok) {
      f.st = 'ok';
      f.ok = { date: now.date, t: now.min, by: who, note: plain(note, 60) };
      f.hist.push({ date: now.date, t: now.min, text: `${who} 確認改善，結案` });
      L.notify(st, now, 'manager', `【巡店】改善事項已結案：${f.text}`);
    } else {
      const n = plain(note, 60);
      if (!n) no('退回要寫原因，門市才知道還要改什麼');
      f.st = 'open';
      f.due = L.addDays(now.date, 2);
      f.hist.push({ date: now.date, t: now.min, text: `${who} 退回：${n}` });
      L.notify(st, now, 'manager', `【巡店】改善事項被退回：${f.text}（${n}），${L.md(f.due)} 前再回報`);
    }
    L.logIt(st, now, who, `${who} ${ok ? '確認' : '退回'}巡店改善`, [f.text]);
    bump(st);
    return f;
  };

  /* ---------- 中央採購：出貨 ---------- */
  C.cenStatus = (p) => (p.st === 'arrived' ? 'arr' : p.ship ? 'ship' : 'wait');
  C.ship = function ship(st, ids, who, ts) {
    const now = L.clock(ts);
    const list = st.pos.filter((p) => p.sup === C.CK && p.st === 'sent' && !p.ship && (!ids || ids.includes(p.id)));
    if (!list.length) return [];
    list.forEach((p) => { p.ship = { date: now.date, at: now.min, by: who }; });
    const name = (p) => { const i = st.ing.find((x) => x.id === p.iid); return i ? `${i.name} ${OS.qty(p.qty, i.unit)}` : p.id; };
    L.notify(st, now, 'kitchen', `【中央廚房】已出貨 ${list.length} 張：${list.map(name).join('、')}。到貨請驗收`);
    L.logIt(st, now, who, `中央廚房出貨（${list.length} 張）`, [list.map((p) => p.id).join('、'), list.map(name).join('、')]);
    bump(st);
    return list;
  };

  /* ================= 門市端的動作（門市的人用自己的帳號做；權限照門市角色） ================= */
  L.def('billOk', 'owner', (st, a, c) => {
    const b = (st.hq ? st.hq.bills : []).find((x) => x.id === a.id) || no('找不到這張對帳單');
    if (!['sent', 'ask'].includes(b.st)) no('這張已經確認過了');
    b.st = 'ok';
    b.ok = { date: c.now.date, t: c.now.min, by: c.who.name };
    hist(b, c.now, `${c.who.name} 確認金額`);
    L.logIt(st, c.now, c.who.name, `${c.who.name} 確認總部對帳單：${+b.mon.slice(5)} 月`, [`${money(b.total)}，${L.md(b.due)} 前付款`]);
    return `已確認 ${+b.mon.slice(5)} 月對帳單`;
  });
  L.def('billAsk', 'owner', (st, a, c) => {
    const b = (st.hq ? st.hq.bills : []).find((x) => x.id === a.id) || no('找不到這張對帳單');
    if (!['sent', 'ok'].includes(b.st)) no(b.st === 'ask' ? '已經提出疑問，等總部回覆' : '已經收款的不能再提疑問');
    const note = plain(a.note, 120);
    if (!note) no('請寫哪裡有疑問');
    b.st = 'ask';
    b.ask = { date: c.now.date, t: c.now.min, by: c.who.name, note };
    delete b.ok;
    hist(b, c.now, `${c.who.name} 提出疑問：${note}`);
    L.logIt(st, c.now, c.who.name, `${c.who.name} 對總部對帳單提出疑問`, [note, '總部會在總覽看到，回覆後重開對帳單']);
    return '已送出，總部回覆後會通知你';
  });
  L.def('auditFix', 'manager', (st, a, c) => {
    if (!st.hq) no('找不到這次巡店');
    const { f } = fixOf(st, a.aid, a.item);
    if (f.st !== 'open') no(f.st === 'done' ? '已經回報，等總部確認' : '這項已經結案了');
    const note = plain(a.note, 80);
    if (!note) no('請寫怎麼改善的');
    f.st = 'done';
    f.done = { date: c.now.date, t: c.now.min, by: c.who.name, note };
    f.hist.push({ date: c.now.date, t: c.now.min, text: `${c.who.name} 回報已改善：${note}` });
    L.logIt(st, c.now, c.who.name, `${c.who.name} 回報巡店改善`, [f.text, note, '等總部督導確認']);
    return '已回報，等總部確認';
  });
  L.def('docAck', 'staff', (st, a, c) => {
    const d = st.docs.find((x) => x.id === a.id && x.upd) || no('找不到這份總部更新');
    if (!d.upd.ack.includes(c.me)) d.upd.ack.push(c.me);
    return `已讀 ${d.id}《${d.title}》${d.ver}`;
  });

  /* ================= 門市畫面要的：對帳單、改善事項、要讀的 SOP、菜單 ================= */
  L.hqOps = function hqOps(st, D) {
    const now = D.now;
    const me = D.me ? D.me.id : '';
    const bills = D.rank >= 3 ? (st.hq.bills || []).map((b) => C.billState(b, now)) : [];
    const audits = D.rank >= 2 ? st.hq.audits || [] : [];
    const fixes = [];
    audits.forEach((au) => au.fixes.forEach((f) => { if (f.st !== 'ok') fixes.push({ ...f, aid: au.id, adate: au.date, by: au.by, over: f.st === 'open' && now.date > f.due }); }));
    return {
      bills,
      billTodo: bills.filter((b) => b.st === 'sent'),
      billUnpaid: bills.filter((b) => b.st !== 'paid'),
      audits,
      fixes: fixes.filter((f) => f.st === 'open'),
      fixWait: fixes.filter((f) => f.st === 'done'),
      docs: st.docs.filter((d) => d.upd && !d.upd.ack.includes(me)),
      menu: (st.menu || []).map((m) => ({ ...m, now: C.priceOn(m, now.date) })),
    };
  };

  /* ================= 總部彙總 ================= */
  const rowsOf = (meta, states) => meta.stores.map((s) => ({ s, st: states[s.id] })).filter((x) => x.st);
  C.billMon = (date) => L.prevMonth(date); // 每月 1 日開立上個月的
  C.billView = function billView(meta, states, now) {
    const mon = C.billMon(now.date);
    const fr = rowsOf(meta, states).filter((x) => x.s.type === 'fr');
    const rows = fr.map(({ s, st }) => {
      const b = ((st.hq && st.hq.bills) || []).find((y) => y.mon === mon);
      return { id: s.id, short: s.short, owner: s.owner, bill: b ? C.billState(b, now) : null, calc: b ? null : C.billCalc(st, mon) };
    });
    const old = [];
    fr.forEach(({ s, st }) => ((st.hq && st.hq.bills) || []).filter((b) => b.mon !== mon).forEach((b) => old.push({ id: s.id, short: s.short, bill: C.billState(b, now) })));
    const issued = rows.filter((r) => r.bill);
    const all = [...issued.map((r) => r.bill), ...old.map((r) => r.bill)];
    return {
      mon, due: C.billDue(mon), rows, old: old.sort((a, b) => b.bill.mon.localeCompare(a.bill.mon)),
      tot: { n: rows.length, issued: issued.length, total: sum(issued, (r) => r.bill.total), paid: sum(issued, (r) => r.bill.paidAmt), left: sum(issued, (r) => r.bill.left), over: sum(all.filter((b) => b.over), (b) => b.left), overN: all.filter((b) => b.over).length },
    };
  };
  C.auditView = function auditView(meta, states, now) {
    const rows = [];
    const fixes = [];
    const hist2 = [];
    rowsOf(meta, states).forEach(({ s, st }) => {
      const au = (st.hq && st.hq.audits) || [];
      au.forEach((a) => {
        hist2.push({ id: s.id, short: s.short, a: { id: a.id, date: a.date, t: a.t, by: a.by, score: a.score, bad: a.fixes.length, sum: a.sum } });
        a.fixes.forEach((f) => { if (f.st !== 'ok') fixes.push({ id: s.id, short: s.short, aid: a.id, adate: a.date, ...f, over: f.st === 'open' && now.date > f.due }); });
      });
      const last = au[0];
      const open = fixes.filter((f) => f.id === s.id);
      rows.push({
        id: s.id, short: s.short, type: s.type, owner: s.owner,
        last: last ? { id: last.id, date: last.date, by: last.by, score: last.score } : null,
        days: last ? Math.round((Date.parse(now.date) - Date.parse(last.date)) / 864e5) : null,
        open: open.filter((f) => f.st === 'open').length, wait: open.filter((f) => f.st === 'done').length, over: open.filter((f) => f.over).length,
        hints: C.auditHints(st, now),
      });
    });
    const rank = (f) => (f.st === 'done' ? 0 : f.over ? 1 : 2);
    return { rows, fixes: fixes.sort((a, b) => rank(a) - rank(b) || a.due.localeCompare(b.due)), hist: hist2.sort((a, b) => (b.a.date + pad(b.a.t)).localeCompare(a.a.date + pad(a.a.t))).slice(0, 12) };
  };
  C.supply = function supply(meta, states, now) {
    const wait = [];
    const ship = [];
    const arr = [];
    const month = [];
    const mon = now.date.slice(0, 7);
    rowsOf(meta, states).forEach(({ s, st }) => {
      const pos = st.pos.filter((p) => p.sup === C.CK);
      const one = (p) => { const i = st.ing.find((x) => x.id === p.iid) || { name: p.iid, unit: '' }; return { id: s.id, short: s.short, po: p.id, iid: p.iid, name: i.name, unit: i.unit, qty: p.qty, got: p.got, cost: p.cost, date: p.date, at: p.at, ship: p.ship || null, arr: p.arr || null }; };
      pos.filter((p) => C.cenStatus(p) === 'wait').forEach((p) => wait.push(one(p)));
      pos.filter((p) => C.cenStatus(p) === 'ship').forEach((p) => ship.push(one(p)));
      pos.filter((p) => p.st === 'arrived' && p.arr && p.arr.date === now.date).forEach((p) => arr.push(one(p)));
      const mp = pos.filter((p) => p.date.startsWith(mon));
      month.push({ id: s.id, short: s.short, type: s.type, n: mp.length, amt: Math.round(sum(mp, (p) => p.cost)) });
    });
    // 揀貨單：同一項食材各店加總
    const pick = {};
    wait.forEach((x) => {
      const k = x.iid;
      pick[k] = pick[k] || { iid: k, name: x.name, unit: x.unit, qty: 0, by: [] };
      pick[k].qty = Math.round((pick[k].qty + x.qty) * 100) / 100;
      pick[k].by.push({ short: x.short, qty: x.qty });
    });
    return { wait, ship, arr, pick: Object.values(pick), month, mon, stores: [...new Set(wait.map((x) => x.id))].length };
  };
  C.libView = function libView(meta, states, now) {
    const rs = rowsOf(meta, states);
    const docs = meta.lib.docs.map((d) => ({
      id: d.id, cat: d.cat, title: d.title, ver: d.ver, steps: d.steps, kw: d.kw, upd: d.lib || null,
      acks: d.lib ? rs.map(({ s, st }) => { const x = st.docs.find((y) => y.id === d.id); const act = L.active(st); return { id: s.id, short: s.short, n: x && x.upd ? act.filter((p) => x.upd.ack.includes(p.id)).length : 0, of: act.length, ver: x ? x.ver : '' }; }) : [],
    }));
    const menu = meta.lib.menu.map((m) => ({ ...m, now: C.priceOn(m, now.date) }));
    return { docs, menu };
  };
  // 總部要處理的（第二階段）：對帳、巡店改善、出貨、SOP 已讀
  C.opsFlags = function opsFlags(meta, states, now, role) {
    const out = [];
    const pages = C.HPAGES[role] || [];
    if (pages.includes('hqBills')) {
      const bv = C.billView(meta, states, now);
      [...bv.rows.filter((r) => r.bill).map((r) => ({ short: r.short, id: r.id, b: r.bill })), ...bv.old.map((r) => ({ short: r.short, id: r.id, b: r.bill }))].forEach(({ short, id, b }) => {
        const mn = `${+b.mon.slice(5)} 月`;
        if (b.st === 'ask') out.push({ id, k: 'billAsk', lvl: 'high', go: 'hqBills', title: `${short}對 ${mn}對帳單有疑問`, text: `「${b.ask.note}」：回覆後重開對帳單` });
        if (b.over) out.push({ id, k: 'billOver', lvl: 'high', go: 'hqBills', title: `${short} ${mn}對帳單逾期未收 ${money(b.left)}`, text: `${L.md(b.due)} 到期：先聯絡加盟主確認付款時間` });
      });
      const notYet = bv.rows.filter((r) => !r.bill && r.calc.days);
      if (notYet.length && +now.date.slice(8) >= 1) out.push({ id: '', k: 'billNew', lvl: 'mid', go: 'hqBills', title: `${+bv.mon.slice(5)} 月對帳單還沒開立（${notYet.length} 家）`, text: `每月 1 日開立上個月的權利金、行銷基金和中央廚房物料，${L.md(bv.due)} 前付款` });
    }
    if (pages.includes('hqAudit')) {
      const av = C.auditView(meta, states, now);
      const wait = av.fixes.filter((f) => f.st === 'done');
      const over = av.fixes.filter((f) => f.over);
      if (wait.length) out.push({ id: wait[0].id, k: 'fixWait', lvl: 'mid', go: 'hqAudit', title: `${[...new Set(wait.map((f) => f.short))].join('、')}回報 ${wait.length} 項已改善`, text: '等你確認：沒問題就結案，還不行就退回並寫原因' });
      over.forEach((f) => out.push({ id: f.id, k: 'fixOver', lvl: 'high', go: 'hqAudit', title: `${f.short} 巡店改善逾期：${f.text}`, text: `${L.md(f.due)} 前要改善，門市還沒回報` }));
      av.rows.filter((r) => r.days == null || r.days > 30).forEach((r) => out.push({ id: r.id, k: 'auditOld', lvl: 'info', go: 'hqAudit', title: `${r.short} ${r.days == null ? '還沒巡過店' : `${r.days} 天沒巡店`}`, text: '建議每月至少巡一次' }));
    }
    if (pages.includes('hqSupply')) {
      const sv = C.supply(meta, states, now);
      if (sv.wait.length) out.push({ id: '', k: 'ship', lvl: 'mid', go: 'hqSupply', title: `中央廚房待出貨：${sv.stores} 家 ${sv.wait.length} 張`, text: sv.pick.map((p) => `${p.name} ${OS.qty(p.qty, p.unit)}`).join('、') });
    }
    if (pages.includes('hqLib') && role !== 'ck') {
      const lv = C.libView(meta, states, now);
      lv.docs.filter((d) => d.upd).forEach((d) => {
        const age = Math.round((Date.parse(now.date) - Date.parse(d.upd.date)) / 864e5);
        d.acks.filter((x) => x.of && x.n / x.of < 0.6 && age >= 1).forEach((x) => out.push({ id: x.id, k: 'ack', lvl: 'info', go: 'hqLib', title: `${x.short} ${d.id} ${d.ver} 只有 ${x.n}/${x.of} 人讀過`, text: `《${d.title}》${L.md(d.upd.date)} 更新：請店長在朝會提醒大家看` }));
      });
    }
    return out;
  };

  /* ================= 總部畫面要的資料（試用和伺服器共用） ================= */
  C.view = function view(meta, states, ts, mid) {
    const me = C.member(meta, mid);
    const role = me ? me.role : 'admin';
    const ids = C.scope(meta, me);
    const m2 = { ...meta, stores: meta.stores.filter((s) => ids.includes(s.id)) };
    const now = L.clock(ts);
    const pages = C.HPAGES[role];
    const sups = Array.from(new Set(meta.lib.docs ? S.ing.map((i) => i.sup).filter(Boolean) : []));
    const pub = {
      v: meta.v, brand: meta.brand, day: meta.day, demo: !!meta.demo, policy: meta.policy, seq: meta.seq,
      stores: m2.stores, log: role === 'ck' ? [] : meta.log.slice(0, 30),
      team: (meta.team || []).map((m) => (role === 'admin' ? C.pubMember(m) : { id: m.id, name: m.name, title: m.title, role: m.role, active: m.active !== false })),
      lib: { docs: meta.lib.docs, menu: meta.lib.menu },
    };
    const h = { now, role, me: me ? C.pubMember(me) : null, pages, meta: pub, std: { tasks: S.tasks.length, docs: meta.lib.docs.length, ing: S.ing.length, menu: meta.lib.menu.length, sups } };
    if (role !== 'ck') {
      h.dash = C.dashboard(m2, states, ts);
      // 督導看不到權利金和對帳（總部管理才看得到）
      if (role === 'sup') {
        h.dash.rows.forEach((k) => { k.roy = null; k.royAll = null; k.mktFund = null; });
        ['roy', 'royAll', 'mktFund'].forEach((k) => { h.dash.tot[k] = null; });
      }
      h.dash.flags = [...C.opsFlags(m2, states, now, role), ...h.dash.flags];
      const rank = { high: 0, mid: 1, info: 2 };
      h.dash.flags.sort((a, b) => rank[a.lvl] - rank[b.lvl]);
      const first = m2.stores.find((s) => s.type === 'direct');
      if (first && pages.includes('hqPlan')) {
        const fst = states[first.id];
        h.ready = C.ready(fst, L.derive(fst, ownerOf(fst).id, ts), meta.policy.th);
        h.readyStore = first.short;
      }
    } else h.flags = C.opsFlags(m2, states, now, role);
    if (pages.includes('hqBills')) h.bills = C.billView(m2, states, now);
    if (pages.includes('hqAudit')) h.audits = C.auditView(m2, states, now);
    if (pages.includes('hqSupply')) h.supply = C.supply(m2, states, now);
    h.lib = C.libView(m2, states, now);
    h.rev = C.revOf(meta, Object.fromEntries(ids.map((id) => [id, (states[id] || {}).rev])), mid, ts);
    return h;
  };
  // 總部畫面的版本：總部資料、負責門市各自的版本、是誰、現在的時段（逾期這類照時間變的提醒每 30 分鐘重算）
  // 伺服器只要讀總部資料和各店版本號就能判斷「沒有新資料」，不用每次讀每一家店
  C.revOf = (meta, revs, mid, ts) => {
    const me = C.member(meta, mid);
    const now = L.clock(ts);
    return `${meta.rev || 0}|${C.scope(meta, me).map((id) => revs[id] || 0).join('.')}|${me ? me.id : ''}|${now.date}.${Math.floor(now.min / 30)}`;
  };

  /* ================= 總部的動作（第二階段） ================= */
  const logIt = (meta, now, who, text, more) => { meta.log.unshift({ date: now.date, t: now.min, who, text, more: more || [] }); if (meta.log.length > 100) meta.log.length = 100; };
  const storeOf = (meta, states, id, me) => {
    const s = meta.stores.find((x) => x.id === id) || no('找不到這家門市');
    if (!C.scope(meta, me).includes(s.id)) no('這家門市不是你負責的');
    return { s, st: states[s.id] };
  };
  const A = {};
  A.hqBill = (meta, states, a, now, ts, me) => {
    const mon = /^\d{4}-\d{2}$/.test(a.mon || '') ? a.mon : C.billMon(now.date);
    if (mon >= now.date.slice(0, 7)) no('這個月還沒結束，下個月 1 日再開立');
    const list = meta.stores.filter((s) => s.type === 'fr' && (!a.store || s.id === a.store));
    if (a.store && !list.length) no('直營店不用開對帳單');
    const done = [];
    list.forEach((s) => {
      const st = states[s.id];
      const b = st.hq.bills.find((y) => y.mon === mon);
      if (b && !a.store) return; // 一次開立全部：已經開過的跳過
      if (!b && !C.billCalc(st, mon).days && !a.store) return; // 那個月還沒營業
      C.issueBill(st, mon, ts, a.note);
      done.push(s);
    });
    const mn = `${+mon.slice(5)} 月`;
    if (!done.length) no(`${mn}對帳單都已經開立了`);
    logIt(meta, now, me.name, `${a.store ? '重開' : '開立'} ${mn}對帳單`, done.map((s) => { const b = states[s.id].hq.bills.find((y) => y.mon === mon); return `${s.short}：${money(b.total)}`; }).concat(a.note ? [`回覆：${plain(a.note, 120)}`] : []));
    return { msg: `已${a.store ? '重開' : '開立'} ${done.length} 家的 ${mn}對帳單`, changed: done.map((s) => s.id) };
  };
  A.hqBillPaid = (meta, states, a, now, ts, me) => {
    const { s, st } = storeOf(meta, states, a.store, me);
    const b = C.payBill(st, a.id, a, me.name, ts);
    logIt(meta, now, me.name, `登記收款：${s.short} ${+b.mon.slice(5)} 月`, [`${money(b.pay[b.pay.length - 1].amt)}（${C.PAY_HOW[b.pay[b.pay.length - 1].how]}）`, b.st === 'paid' ? '已收齊' : `還差 ${money(b.total - sum(b.pay, (p) => p.amt))}`]);
    return { msg: b.st === 'paid' ? `${s.short}已收齊` : `已登記，${s.short}還差 ${money(b.total - sum(b.pay, (p) => p.amt))}`, changed: [s.id] };
  };
  A.hqAudit = (meta, states, a, now, ts, me) => {
    const { s, st } = storeOf(meta, states, a.store, me);
    const rec = C.pushAudit(st, a, me.name, ts);
    logIt(meta, now, me.name, `巡店：${s.short} ${rec.score} 分`, [`要改善 ${rec.fixes.length} 項`, ...rec.fixes.slice(0, 3).map((f) => f.text)]);
    return { msg: `${s.short} 巡店完成：${rec.score} 分${rec.fixes.length ? `，${rec.fixes.length} 項改善已通知店長` : ''}`, changed: [s.id] };
  };
  A.hqAuditOk = (meta, states, a, now, ts, me) => {
    const { s, st } = storeOf(meta, states, a.store, me);
    const f = C.auditVerify(st, a.aid, a.item, !!a.ok, a.note, me.name, ts);
    logIt(meta, now, me.name, `${a.ok ? '確認' : '退回'}巡店改善：${s.short}`, [f.text]);
    return { msg: a.ok ? '已結案' : `已退回，${L.md(f.due)} 前再回報`, changed: [s.id] };
  };
  A.hqDoc = (meta, states, a, now, ts, me) => {
    const title = plain(a.title, 30);
    const steps = String(a.steps || '').split('\n').map((x) => plain(x, 120)).filter(Boolean).slice(0, 30);
    if (!title || !steps.length) no('請填標題和至少一個步驟');
    const chg = plain(a.chg, 60);
    if (!chg) no('請寫這次改了什麼（會通知每一家店）');
    let d = a.id ? meta.lib.docs.find((x) => x.id === a.id) : null;
    if (a.id && !d) no('找不到這份 SOP');
    const cat = S.docCats[a.cat] ? a.cat : (d ? d.cat : 'SOP');
    if (!d) {
      meta.lib.seq = (meta.lib.seq || 0) + 1;
      d = { id: `${cat}-${pad(10 + meta.lib.seq)}`, cat, ver: 'v1.0', pages: 1 };
      meta.lib.docs.push(d);
    } else d.ver = `v${(parseFloat(String(d.ver).slice(1)) + 0.1).toFixed(1)}`;
    const kw = String(a.kw || (d.kw || []).filter((x) => x !== d.title).join('、')).split(/[,，、\s]+/).map((x) => plain(x, 12)).filter(Boolean).slice(0, 20);
    Object.assign(d, { cat, title, steps, kw: kw.concat([title]), lib: { date: now.date, t: now.min, chg, by: me.name } });
    meta.stores.forEach((s) => C.pushDoc(states[s.id], { ...d, chg }, ts));
    logIt(meta, now, me.name, `${a.id ? '更新' : '新增'} SOP：${d.id}《${title}》${d.ver}`, [chg, `同步到 ${meta.stores.length} 家門市，全員通知`]);
    return { msg: `已同步到 ${meta.stores.length} 家：${d.id} ${d.ver}`, changed: meta.stores.map((s) => s.id) };
  };
  A.hqMenu = (meta, states, a, now, ts, me) => {
    let m = a.id ? meta.lib.menu.find((x) => x.id === a.id) : null;
    if (a.id && !m) no('找不到這個品項');
    let text;
    if (a.off) {
      if (!m) no('找不到這個品項');
      meta.lib.menu = meta.lib.menu.filter((x) => x !== m);
      text = `${m.name} 停售`;
    } else {
      const name = plain(a.name, 16);
      if (!name) no('請填品名');
      const price = Math.round(num(a.price, -1));
      if (price <= 0 || price > 5000) no('售價要在 1 到 5,000 元之間');
      const from = L.isDate(a.from) && a.from > now.date ? a.from : '';
      const cat = C.MENU_CAT[a.cat] ? a.cat : (m ? m.cat : 'main');
      if (!m) { meta.lib.mseq = (meta.lib.mseq || meta.lib.menu.length) + 1; m = { id: `m${meta.lib.mseq}`, price }; meta.lib.menu.push(m); }
      const old = C.priceOn(m, now.date);
      Object.assign(m, { name, cat, portion: plain(a.portion, 80) });
      if (from && price !== old) m.next = { price, from }; else { m.price = price; delete m.next; }
      text = a.id ? `${name}${price !== old ? ` 售價 ${money(old)} → ${money(price)}${from ? `（${L.md(from)} 起）` : '（即日起）'}` : ' 份量／說明更新'}` : `新品 ${name} ${money(price)}${from ? `（${L.md(from)} 起）` : ''}`;
      if (m.portion) text += `；份量：${m.portion}`;
    }
    meta.stores.forEach((s) => C.pushMenu(states[s.id], meta.lib.menu, ts, text));
    logIt(meta, now, me.name, '更新菜單', [text, `同步到 ${meta.stores.length} 家門市`]);
    return { msg: `菜單已同步到 ${meta.stores.length} 家`, changed: meta.stores.map((s) => s.id) };
  };
  A.hqShip = (meta, states, a, now, ts, me) => {
    const list = meta.stores.filter((s) => !a.store || s.id === a.store);
    const done = [];
    let n = 0;
    list.forEach((s) => { const r = C.ship(states[s.id], Array.isArray(a.ids) ? a.ids.map(String) : null, me.name, ts); if (r.length) { done.push(s); n += r.length; } });
    if (!n) no('目前沒有待出貨的叫貨單');
    logIt(meta, now, me.name, `中央廚房出貨：${done.length} 家 ${n} 張`, done.map((s) => s.short));
    return { msg: `已出貨 ${done.length} 家 ${n} 張，門市會收到通知`, changed: done.map((s) => s.id) };
  };
  A.hqTeam = (meta, states, a, now, ts, me) => {
    const name = plain(a.name, 12);
    if (!name) no('請填名字');
    const role = C.HROLE[a.role] ? a.role : no('請選角色');
    let m = a.id ? meta.team.find((x) => x.id === a.id) : null;
    if (a.id && !m) no('找不到這位總部人員');
    if (!m && !a.pinHash && !meta.demo) no('請給這位總部人員一組 PIN（4–8 位數字）');
    if (meta.team.filter((x) => x.active !== false).length >= 20 && !m) no('總部人員最多 20 位');
    const stores = role === 'sup' && Array.isArray(a.stores) ? a.stores.map(String).filter((id) => meta.stores.some((s) => s.id === id)) : [];
    if (m && m.role === 'admin' && role !== 'admin' && meta.team.filter((x) => x.active !== false && x.role === 'admin').length < 2) no('至少要留一位總部管理');
    if (!m) {
      meta.tseq = (meta.tseq || meta.team.length) + 1;
      m = { id: `h${meta.tseq}`, active: true, tv: 1, pin: a.pinHash || 'demo$-$-', pinTemp: !meta.demo };
      meta.team.push(m);
    } else if (m.role !== role || m.active === false) m.tv = (m.tv || 1) + 1; // 角色改了：舊的登入失效，重新登入拿新權限
    Object.assign(m, { name, title: plain(a.title, 12) || C.HROLE[role], role, stores, active: true });
    logIt(meta, now, me.name, `${a.id ? '修改' : '新增'}總部人員：${name}`, [`${C.HROLE[role]}${role === 'sup' ? `・負責 ${stores.length ? stores.map((id) => meta.stores.find((s) => s.id === id).short).join('、') : '全部門市'}` : ''}`, ...(a.id ? [] : ['第一次登入要改 PIN'])]);
    return { msg: `已儲存 ${name}（${C.HROLE[role]}）`, changed: [] };
  };
  A.hqTeamOff = (meta, states, a, now, ts, me) => {
    const m = meta.team.find((x) => x.id === a.id && x.active !== false) || no('找不到這位總部人員');
    if (m.id === me.id) no('不能停用自己');
    if (m.role === 'admin' && meta.team.filter((x) => x.active !== false && x.role === 'admin').length < 2) no('至少要留一位總部管理');
    m.active = false;
    m.tv = (m.tv || 1) + 1;
    logIt(meta, now, me.name, `停用總部人員：${m.name}`, ['所有裝置上的登入都失效']);
    return { msg: `已停用 ${m.name}`, changed: [] };
  };
  A.hqOwnerPin = (meta, states, a, now, ts, me) => {
    if (meta.demo) no('試用模式不用 PIN');
    const { s, st } = storeOf(meta, states, a.store, me);
    if (!a.pinHash) no('請輸入臨時 PIN（4–8 位數字）');
    const o = ownerOf(st);
    Object.assign(o, { pin: a.pinHash, pinTemp: true, tv: (o.tv || 1) + 1 });
    L.logIt(st, now, '總部', `總部重設 ${o.name} 的 PIN`, ['臨時 PIN，第一次登入要改', '舊的登入全部失效']);
    bump(st);
    logIt(meta, now, me.name, `重設 ${s.short} ${o.name} 的 PIN`, ['臨時 PIN，第一次登入要改']);
    return { msg: `已重設 ${o.name} 的 PIN，請把臨時 PIN 告訴本人`, changed: [s.id] };
  };
  A.hqMyPin = (meta, states, a, now, ts, me) => {
    if (!a.pinHash) no('請輸入新 PIN');
    const m = meta.team.find((x) => x.id === me.id);
    Object.assign(m, { pin: a.pinHash, pinTemp: false, tv: (m.tv || 1) + 1 });
    logIt(meta, now, me.name, `${me.name} 更改了自己的 PIN`, ['其他裝置需要重新登入']);
    return { msg: 'PIN 已更新', changed: [] };
  };
  C.OPS = A;

  /* ================= 正式版：單店升級成加盟連鎖 ================= */
  // 原本這家店變成第一家直營店（資料一筆都不動），老闆同時是總部管理（PIN 一樣）；這家店的 SOP 變成總部版本
  C.upgrade = function upgrade(st, a, ts) {
    const now = L.clock(ts);
    const brand = plain(a.brand, 16);
    if (!brand) no('請填品牌名稱（例如：日日麵飯館）');
    const short = plain(a.short, 12) || plain(st.store.name.replace(brand, ''), 12) || '一號店';
    const own = ownerOf(st);
    const meta = {
      v: 2, rev: 0, demo: false, brand, day: now.date, policy: clone(C.POLICY), seq: 1, log: [],
      stores: [{ id: 's1', short, name: st.store.name, type: 'direct', owner: own.name, opened: now.date, sample: false }],
      team: [{ id: 'h1', name: own.name, title: '負責人', role: 'admin', stores: [], active: true, tv: 1, pin: own.pin, pinTemp: false }], tseq: 1,
      lib: { docs: st.docs.filter((d) => !d.hq).map((d) => { const x = clone(d); delete x.upd; delete x.lib; return x; }), menu: [] },
    };
    C.initStore(st, meta);
    L.logIt(st, now, own.name, `改成加盟連鎖：${brand}`, ['這家店是第一家直營店，資料都保留', '這家店的 SOP 變成總部版本，之後由總部更新']);
    bump(st);
    logIt(meta, now, own.name, `開始加盟連鎖：${brand}`, [`${short}（直營）`, `${meta.lib.docs.length} 份 SOP 變成總部版本`, `總部管理：${own.name}`]);
    return meta;
  };

  /* ================= 試用資料：第二階段的故事（都照時間發生，跟門市的範例行程一起跑） ================= */
  // 總部版本 SOP-05 的冬季更新、番茄牛肉麵調價；對帳單、巡店、出貨、SOP 已讀
  C.WINTER = { id: 'SOP-05', chg: '番茄牛肉麵冬季版：牛番茄改 150g、加洋蔥 30g', step0: '牛腱每碗 120g（切 6 片）；番茄牛肉麵（冬季版）加牛番茄 150g、洋蔥 30g。' };
  C.demoLib = function demoLib(day) {
    const docs = clone(S.docs);
    const menu = clone(C.MENU);
    const before = { docs: clone(docs), menu: clone(menu) };
    const d = docs.find((x) => x.id === C.WINTER.id);
    d.steps = [C.WINTER.step0, ...d.steps.slice(1)];
    d.ver = 'v4.1';
    d.lib = { date: L.addDays(day, -2), t: 10 * 60, chg: C.WINTER.chg, by: '周總監' };
    const m2 = menu.find((x) => x.id === 'm2');
    m2.next = { price: 220, from: L.addDays(day, 9) };
    m2.portion = '牛腱 120g、牛番茄 150g、洋蔥 30g、拉麵條 200g、湯 450ml';
    return { before, after: { docs, menu, seq: 0 } };
  };
  // 每家店的時間軸（hooks：{ date, min, fn(st, ts) }，live-demo.js 照時間執行）
  C.demoHooks = function demoHooks(s, day, from, lib) {
    const H = [];
    const at = (k, min, fn) => { const date = typeof k === 'string' ? k : L.addDays(day, k); if (date >= from) H.push({ date, min, fn }); };
    const act = (st, type, arg, sid, ts) => { try { L.act(st, type, arg, sid, ts); } catch (e) { if (!(e instanceof L.Oops)) throw e; } };
    // 開店那天：換成總部版本的 SOP 和菜單
    at(from, 8 * 60 + 30, (st) => C.initStore(st, { lib: lib.before }));
    // 12/4 那種「前天」：總部更新 SOP-05（冬季版），各店陸續已讀
    const doc = lib.after.docs.find((x) => x.id === C.WINTER.id);
    at(-2, 10 * 60, (st, ts) => C.pushDoc(st, { ...doc, chg: C.WINTER.chg }, ts));
    const ACK = { s1: [[-2, 11 * 60, ['u1', 'u2', 'u3', 'u4']], [-2, 18 * 60, ['u5', 'u6', 'u7']], [-1, 12 * 60, ['u8', 'u9']]], s2: [[-1, 12 * 60, ['u2', 'u3']], [0, 11 * 60, ['u4']]], s3: [[-2, 15 * 60, ['u2', 'u3', 'u5']], [-1, 11 * 60 + 30, ['u4', 'u6']]] };
    (ACK[s.id] || []).forEach(([k, min, sids]) => at(k, min, (st, ts) => sids.forEach((sid) => act(st, 'docAck', { id: C.WINTER.id }, sid, ts))));
    // 昨天：番茄牛肉麵 9 天後調價（跟著冬季版份量）
    const m2 = lib.after.menu.find((x) => x.id === 'm2');
    at(-1, 16 * 60, (st, ts) => C.pushMenu(st, lib.after.menu, ts, `番茄牛肉麵 售價 ${money(m2.price)} → ${money(m2.next.price)}（${L.md(m2.next.from)} 起）；份量：${m2.portion}`));
    // 對帳單：每月 1 日 10:00 開立上個月；台中隔天確認、第 5 天付款；板橋第 3 天晚上問能不能分期
    const d1 = `${day.slice(0, 7)}-01`;
    const dk = (n) => L.addDays(d1, n);
    const mon = L.prevMonth(day);
    if (s.type === 'fr') {
      at(d1, 10 * 60, (st, ts) => C.issueBill(st, mon, ts));
      if (s.id === 's3') {
        at(dk(1), 11 * 60, (st, ts) => act(st, 'billOk', { id: `B${mon.replace('-', '')}` }, 'u1', ts));
        at(dk(4), 15 * 60, (st, ts) => { const b = st.hq.bills.find((y) => y.mon === mon); if (b && b.st === 'ok') C.payBill(st, b.id, { amt: b.total, how: 'transfer' }, '周總監', ts); });
      }
      if (s.id === 's2') at(dk(2), 21 * 60 + 40, (st, ts) => act(st, 'billAsk', { id: `B${mon.replace('-', '')}`, note: '這個月還在虧損，權利金和物料款可以分兩期付嗎？' }, 'u1', ts));
    }
    // 巡店：信義（總監，12 天前，廁所紀錄沒填 → 隔天改好、再隔天結案）；
    // 板橋（督導，6 天前：開封標籤、牛腱份量給太多、廁所巡檢 → 一項結案、一項等確認、一項逾期）；台中（督導，前天：出餐慢、客訴回報）
    const all = (bad) => Object.fromEntries(C.AUDIT_ITEMS.map((x) => [x.id, bad[x.id] ? 'bad' : 'ok']));
    const AU = {
      s1: { k: -12, min: 14 * 60, by: '周總監', bad: { d2: '廁所巡檢表 3 天沒填' }, sum: '整體穩定，可以當新店的訓練店', fix: [[-11, 10 * 60, 'd2', '巡檢表改貼在廁所門口，每 2 小時由外場組長簽名']], ok: [[-10, 15 * 60, 'd2']] },
      s2: { k: -6, min: 14 * 60 + 30, by: '吳督導', bad: { a2: '冷藏庫 6 盒食材沒貼開封日期', b1: '牛腱秤 3 碗：135g、140g、128g，超過標準 120g', d2: '廁所巡檢表一週沒填' }, sum: '食材成本偏高：份量給太多、開封沒標示容易報廢', fix: [[-5, 16 * 60, 'a2', '全部補貼開封日期，冰箱門貼標籤表'], [-4, 17 * 60, 'b1', '牛腱改用電子秤，每碗秤 120g，晨會說明']], ok: [[-4, 11 * 60, 'a2']] },
      s3: { k: -2, min: 15 * 60 + 30, by: '吳督導', bad: { b3: '午餐尖峰出餐平均 22 分鐘', c2: '客訴超過期限還沒結案，也沒回報督導' }, sum: '生意好但人手不夠：尖峰要多排一人', fix: [], ok: [] },
    }[s.id];
    if (AU) {
      at(AU.k, AU.min, (st, ts) => C.pushAudit(st, { res: all(AU.bad), notes: AU.bad, sum: AU.sum }, AU.by, ts));
      AU.fix.forEach(([k, min, item, note]) => at(k, min, (st, ts) => act(st, 'auditFix', { aid: 'A1', item, note }, 'u2', ts)));
      AU.ok.forEach(([k, min, item]) => at(k, min, (st, ts) => { try { C.auditVerify(st, 'A1', item, true, '', AU.by, ts); } catch (e) { if (!(e instanceof L.Oops)) throw e; } }));
    }
    return H;
  };
  // 總部紀錄：從各店發生過的事整理出來（新的在前）
  C.demoLog = function demoLog(meta, states, lib, now) {
    const out = [];
    const add = (date, t, who, text, more) => { if (date + pad(t) <= now.date + pad(now.min)) out.push({ date, t, who, text, more }); };
    const doc = lib.after.docs.find((x) => x.id === C.WINTER.id);
    add(doc.lib.date, doc.lib.t, '周總監', `更新 SOP：${doc.id}《${doc.title}》${doc.ver}`, [C.WINTER.chg, `同步到 ${meta.stores.length} 家門市，全員通知`]);
    const m2 = lib.after.menu.find((x) => x.id === 'm2');
    add(L.addDays(now.date, -1), 16 * 60, '周總監', '更新菜單', [`番茄牛肉麵 售價 ${money(m2.price)} → ${money(m2.next.price)}（${L.md(m2.next.from)} 起）`, `同步到 ${meta.stores.length} 家門市`]);
    const bills = {};
    meta.stores.forEach((s) => {
      const st = states[s.id];
      (st.hq.audits || []).forEach((a) => {
        add(a.date, a.t, a.by, `巡店：${s.short} ${a.score} 分`, [`要改善 ${a.fixes.length} 項`, ...a.fixes.slice(0, 3).map((f) => f.text)]);
        a.fixes.filter((f) => f.ok).forEach((f) => add(f.ok.date, f.ok.t, f.ok.by, `確認巡店改善：${s.short}`, [f.text]));
      });
      (st.hq.bills || []).forEach((b) => {
        const h0 = b.hist[0];
        const k = `${h0.date}|${h0.t}|${b.mon}`;
        bills[k] = bills[k] || { date: h0.date, t: h0.t, mon: b.mon, more: [] };
        bills[k].more.push(`${s.short}：${money(b.total)}`);
        b.pay.forEach((p) => add(p.date, 15 * 60, p.by, `登記收款：${s.short} ${+b.mon.slice(5)} 月`, [`${money(p.amt)}（${C.PAY_HOW[p.how]}）`, '已收齊']));
      });
    });
    Object.values(bills).forEach((b) => add(b.date, b.t, '周總監', `開立 ${+b.mon.slice(5)} 月對帳單`, b.more));
    return out.sort((a, b) => (b.date + pad(b.t)).localeCompare(a.date + pad(a.t)));
  };
  // 試用資料做完之後：已經到貨的中央廚房叫貨補上出貨紀錄（當天早上出貨）；昨晚叫的還沒出貨 → 總部今天要出
  C.demoShipped = function demoShipped(st) {
    st.pos.filter((p) => p.sup === C.CK && p.st === 'arrived' && p.arr && !p.ship).forEach((p) => { p.ship = { date: p.arr.date, at: Math.max(0, Math.min(p.arr.at - 60, 8 * 60)), by: '陳師傅' }; });
  };
  /* ================= 總部的數字說明（第二階段）：對帳、巡店、中央採購、SOP 已讀、菜單、標準、提醒 =================
     每一個回傳 { title, value, calc[], why[], rel[] }；rel 是相關的數字，可以一路點下去（h＝C.view() 的結果）。 */
  const W = C.WHY;
  const md = (d) => L.md(d);
  const hmm = (t) => OS.hm(t);
  const mnOf = (mon) => `${+mon.slice(5)} 月`;
  const rel = (k, id, label) => ({ k, id: id == null ? '' : String(id), label });
  const rowOf = (h, id) => (h.dash ? h.dash.rows.find((x) => x.id === id) : null);
  const ok = (o) => ({ ...o, calc: o.calc.filter(Boolean), why: o.why.filter(Boolean), rel: (o.rel || []).filter(Boolean) });
  const allBills = (h) => (h.bills ? [...h.bills.rows.map((r) => ({ id: r.id, short: r.short, b: r.bill, calc: r.calc })), ...h.bills.old.map((r) => ({ id: r.id, short: r.short, b: r.bill }))] : []);
  const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

  W.bill = (h, id) => {
    const [sid, mon] = id.split('|');
    const r = allBills(h).find((x) => x.id === sid && ((x.b && x.b.mon === mon) || (!x.b && x.calc && x.calc.mon === mon)));
    if (!r) return null;
    const b = r.b;
    const x = b || r.calc;
    const mn = mnOf(mon);
    return ok({
      title: `${r.short} ${mn}對帳單`,
      value: money(x.total),
      calc: [`${mn}日結 ${x.days} 天${x.from ? `（${md(x.from)}–${md(x.to)}）` : ''}，營收合計 ${money(x.rev)}`,
        `權利金：${money(x.rev)} × ${(x.pct * 100).toFixed(1)}% ＝ ${money(x.roy)}`, `行銷基金：${money(x.rev)} × ${(x.mkt * 100).toFixed(1)}% ＝ ${money(x.mktAmt)}`,
        `中央廚房物料：${x.cenN} 張叫貨單 ＝ ${money(x.cen)}（到貨少的照實收量）`, `合計 ${money(x.roy)} ＋ ${money(x.mktAmt)} ＋ ${money(x.cen)} ＝ ${money(x.total)}`,
        ...(b ? [...(b.hist || []).map((y) => `${md(y.date)} ${hmm(y.t)} ${y.text}`), `已收 ${money(b.paidAmt)}，還差 ${money(b.left)}；${md(b.due)} 前付款`, `狀態：${b.label}`] : [`還沒開立：開立後 ${md(C.billDue(mon))} 前付款`])],
      why: ['權利金和行銷基金照加盟店每天的日結營收算，跟加盟店財務頁「抽成＋權利金」是同一筆；物料款對得上加盟店的「供應商：中央廚房」。兩邊對得起來，加盟主才放心。',
        !b ? '每月 1 日開立上個月的對帳單；按「開立」之後加盟主會收到通知。' : b.st === 'ask' ? `加盟主的疑問：「${b.ask.note}」。回覆並重開後，金額會照最新的日結和叫貨單重算一次。` : b.st === 'sent' ? '等加盟主在自己的「財務」確認金額。' : '',
        b && b.over ? '已經過了付款期限：先聯絡加盟主確認付款時間；分期就分次登記收款。' : ''],
      rel: [rowOf(h, sid) && rowOf(h, sid).royAll != null ? rel('roy', sid, `${r.short} 本月權利金（到目前）`) : null, h.bills && mon === h.bills.mon ? rel('billTot', 'total', `${mn}應收合計`) : null],
    });
  };
  W.billTot = (h, id) => {
    const bv = h.bills;
    if (!bv) return null;
    const t = bv.tot;
    const mn = mnOf(bv.mon);
    const issued = bv.rows.filter((r) => r.bill);
    const T = {
      total: [`${mn}應收`, money(t.total), [...issued.map((r) => `${r.short}：${money(r.bill.total)}`), ...bv.rows.filter((r) => !r.bill).map((r) => `${r.short}：還沒開立（試算 ${money(r.calc.total)}，不算進應收）`), `已開立 ${t.issued}／${t.n} 家，合計 ${money(t.total)}`], '只算已經開立的對帳單。'],
      paid: ['已收', money(t.paid), [...issued.map((r) => `${r.short}：${money(r.bill.paidAmt)}`), `合計 ${money(t.paid)} ÷ 應收 ${money(t.total)} ＝ ${t.total ? Math.round((t.paid / t.total) * 100) : 0}%`], '登記收款時記的金額；分期就分次登記。'],
      left: ['未收', money(t.left), [...issued.map((r) => `${r.short}：${money(r.bill.total)} − 已收 ${money(r.bill.paidAmt)} ＝ ${money(r.bill.left)}`), `合計 ${money(t.left)}，${md(bv.due)} 到期`], `${mn}的對帳單在次月 ${C.BILL_DUE} 日（${md(bv.due)}）前付款。`],
      over: ['逾期未收', money(t.over), [...allBills(h).filter((x) => x.b && x.b.over).map((x) => `${x.short} ${mnOf(x.b.mon)}：還差 ${money(x.b.left)}（${md(x.b.due)} 到期）`), `合計 ${money(t.over)}（${t.overN} 張）`], '過了付款期限還沒收齊的，包括之前月份的；會出現在總覽的「需要總部處理」。'],
    }[id];
    if (!T) return null;
    return ok({ title: T[0], value: T[1], calc: T[2], why: [T[3], '權利金照日結營收算，物料款照叫貨單算：加盟主在自己的財務頁看得到同樣的數字。'], rel: issued.map((r) => rel('bill', `${r.id}|${bv.mon}`, `${r.short} ${mn}對帳單`)) });
  };
  W.policy = (h) => {
    const p = h.meta.policy;
    const fr = h.meta.stores.filter((s) => s.type === 'fr');
    return ok({
      title: '總部標準：權利金、分享設定、門檻',
      value: `權利金 ${p.roy}%＋行銷基金 ${p.mkt}%`,
      calc: [`權利金＝營收 × ${p.roy}%；行銷基金＝營收 × ${p.mkt}%；直營店不收`, `套用的加盟店 ${fr.length} 家${fr.length ? `：${fr.map((s) => s.short).join('、')}` : ''}`,
        `加盟店分享給總部：營收與單數${Object.keys(C.SHARE).filter((k) => p.share[k]).map((k) => `、${C.SHARE[k]}`).join('')}${Object.keys(C.SHARE).some((k) => !p.share[k]) ? `（不分享：${Object.keys(C.SHARE).filter((k) => !p.share[k]).map((k) => C.SHARE[k]).join('、')}）` : ''}`,
        `門檻：${Object.entries(C.TH).map(([k, x]) => `${x.label} ${x.hi ? '≤' : '≥'} ${p.th[k]}${k === 'cmp' ? ' 件' : '%'}`).join('、')}`],
      why: ['照營收收：營收越好，總部和加盟主一起賺。門檻超過會出現在總覽的「需要總部處理」。', '在「總部標準」修改，要跟加盟合約寫的一致；改了之後這個月的數字會重算。'],
      rel: [h.dash && h.dash.tot.royAll != null ? rel('totRoy', '', '本月權利金＋行銷基金') : null],
    });
  };
  W.std = (h, id) => {
    const sd = h.std;
    const lib = h.meta.lib;
    const T = {
      tasks: [`每日任務 ${sd.tasks} 項`, S.tasks.slice().sort((a, b) => a.due - b.due).map((t) => `${hmm(t.due)} ${t.title}`), '每一項有標準時間，開店到打烊；新店開幕就照這份做，總部巡店也照這份檢查。'],
      docs: [`SOP ${sd.docs} 份、菜單 ${sd.menu} 項`, [...lib.docs.map((d) => `${d.id}《${d.title}》${d.ver}`), `菜單：${lib.menu.map((m) => m.name).join('、')}`], '總部改一次，同步到每一家；門市不能改，員工看完按「已讀」。'],
      ing: [`標準食材 ${sd.ing} 項`, S.ing.map((i) => `${i.name}：安全量 ${OS.qty(i.safety, i.unit)}、標準量 ${OS.qty(i.par, i.unit)}`), '安全量以下會提醒叫貨；標準量是叫貨要補到的量。'],
      sups: [`指定供應商 ${sd.sups.length} 家`, sd.sups.map((x) => `${x}：${S.ing.filter((i) => i.sup === x).map((i) => i.name).join('、')}`), '同一家供應商，品質和價格才一致；中央廚房的叫貨會彙總到「中央採購」。'],
    }[id];
    if (!T) return null;
    return ok({ title: `總部統一的內容：${T[0]}`, value: T[0], calc: T[1], why: [T[2], '開新店時會自動套用。'], rel: [] });
  };
  W.store = (h, id) => {
    const s = h.meta.stores.find((x) => x.id === id);
    if (!s) return null;
    const k = rowOf(h, id);
    const p = h.meta.policy;
    return ok({
      title: `${s.short}（${C.TYPE[s.type]}）`,
      value: `${s.type === 'fr' ? '加盟主' : '負責人'} ${s.owner}`,
      calc: [`${String(s.opened || '').replace(/-/g, '/')} 開幕${s.opened ? `，到今天 ${days(s.opened, h.now.date)} 天` : ''}`, k ? `本月營收 ${money(k.rev)}・已日結 ${k.days} 天・員工 ${k.crew} 人` : '',
        s.type === 'fr' ? `權利金 ${p.roy}%＋行銷基金 ${p.mkt}%，照營收算` : '直營店：總部自己的店，不收權利金',
        s.type === 'fr' ? `分享給總部：營收與單數${Object.keys(C.SHARE).filter((x) => p.share[x]).map((x) => `、${C.SHARE[x]}`).join('')}` : '總部看得到全部數字'],
      why: [s.type === 'fr' ? '加盟店的錢是加盟主的：總部只看分享設定允許的數字，要跟加盟合約一致。' : '直營店是品牌的樣板：新的加盟店照這家店的流程和數字複製。'],
      rel: k ? [rel('rev', id, `${s.short} 本月營收`), k.royAll != null && s.type === 'fr' ? rel('roy', id, `${s.short} 權利金`) : null] : [],
    });
  };
  W.crew = (h, id) => {
    const k = rowOf(h, id);
    if (!k) return null;
    return ok({ title: `${k.short} 員工`, value: `${k.crew} 人`, calc: [`門市「人員」裡在職、會排班的人：${k.crew} 人（不含老闆／加盟主）`], why: ['人數只是參考；人力夠不夠看人力成本率和尖峰有沒有缺人。', '員工的名字、時薪、班表只有門市自己看得到。'], rel: [k.labor != null ? rel('labor', id, `${k.short} 人力成本率`) : null] });
  };
  W.avg = (h, id) => {
    const k = rowOf(h, id);
    if (!k) return null;
    return ok({ title: `${k.short} 客單價（本月）`, value: k.avg ? money(k.avg) : '—', calc: [k.orders ? `營收 ${money(k.rev)} ÷ ${k.orders.toLocaleString('en-US')} 單 ＝ ${money(k.avg)}` : '本月還沒有日結'], why: ['客單價高代表加點、套餐賣得好；跟其他店差很多時，看點餐推薦和菜單有沒有照總部標準。'], rel: [rel('rev', id, `${k.short} 本月營收`)] });
  };
  W.auditS = (h, id) => {
    const r = h.audits && h.audits.rows.find((x) => x.id === id);
    if (!r) return null;
    const fx = h.audits.fixes.filter((f) => f.id === id);
    return ok({
      title: `${r.short} 巡店`,
      value: r.last ? `${r.last.score} 分（${C.grade(r.last.score)}）` : '還沒巡過',
      calc: [r.last ? `上次：${md(r.last.date)} ${r.last.by}，${r.days} 天前` : '還沒有巡店紀錄', r.last ? `分數＝合格項數 ÷（合格＋不合格）× 100，不適用的不算；90 分以上優良、75 分以上合格` : '',
        `改善中 ${r.open} 項、等總部確認 ${r.wait} 項、逾期 ${r.over} 項`, ...fx.map((f) => `${f.text}（${f.st === 'done' ? '門市回報已改善' : f.over ? '逾期' : `${md(f.due)} 前`}）`)],
      why: [r.days == null || r.days > 30 ? '超過 30 天沒巡店：建議每月至少巡一次。' : '建議每月至少巡一次。', r.over ? '有逾期的改善事項：門市還沒回報，督導要追。' : ''],
      rel: r.last ? [rel('auditA', `${id}|${r.last.id}`, '上次巡店的結果')] : [],
    });
  };
  W.auditA = (h, id) => {
    const [sid, aid] = id.split('|');
    const x = h.audits && h.audits.hist.find((y) => y.id === sid && y.a.id === aid);
    if (!x) return null;
    const fx = h.audits.fixes.filter((f) => f.id === sid && f.aid === aid);
    return ok({
      title: `${x.short} ${md(x.a.date)} 巡店`,
      value: `${x.a.score} 分（${C.grade(x.a.score)}）`,
      calc: [`${md(x.a.date)} ${hmm(x.a.t)} ${x.a.by} 巡店，檢查 ${C.AUDIT_ITEMS.length} 項`, `不合格 ${x.a.bad} 項；分數＝合格 ÷（合格＋不合格）× 100，不適用的不算`, '90 分以上優良、75 分以上合格、以下待改善',
        x.a.sum ? `總評：${x.a.sum}` : '', ...fx.map((f) => `還沒結案：${f.text}（${f.st === 'done' ? '門市回報已改善' : `${md(f.due)} 前`}）`)],
      why: [`不合格的項目變成改善事項，店長要在 ${C.AUDIT_FIX_DAYS} 天內回報，督導確認後才結案。`],
      rel: [rel('auditS', sid, `${x.short} 巡店狀況`)],
    });
  };
  W.fixH = (h, id) => {
    const [sid, aid, item] = id.split('|');
    const f = h.audits && h.audits.fixes.find((y) => y.id === sid && y.aid === aid && y.item === item);
    if (!f) return null;
    const it = C.AUDIT_ITEMS.find((y) => y.id === item);
    return ok({
      title: `改善事項：${f.short}`,
      value: f.st === 'done' ? '等總部確認' : f.over ? '逾期' : `${md(f.due)} 前`,
      calc: [`${md(f.adate)} 巡店${it ? `：${it.sec}・${it.t}` : ''}不合格`, `看到的：${f.text}`, `${C.AUDIT_FIX_DAYS} 天內改善 → ${md(f.due)} 前回報`,
        f.done ? `${md(f.done.date)} ${f.done.by} 回報：${f.done.note}` : f.over ? `已經過了期限 ${days(f.due, h.now.date)} 天，門市還沒回報` : '門市還沒回報', ...(f.hist || []).map((y) => `${md(y.date)} ${y.text}`)],
      why: [f.st === 'done' ? '門市回報已改善：沒問題就按「確認結案」；還不行就退回並寫原因，期限延 2 天。' : f.over ? '逾期會出現在「需要總部處理」：請督導聯絡店長。' : '店長在門市的「今天」頁回報怎麼改善。'],
      rel: [rel('auditA', `${sid}|${aid}`, '那次巡店')],
    });
  };
  W.fixes = (h) => {
    const av = h.audits;
    if (!av) return null;
    const wait = av.fixes.filter((f) => f.st === 'done');
    return ok({ title: '還沒結案的改善事項', value: `${av.fixes.length} 項`, calc: av.fixes.length ? [...av.fixes.map((f) => `${f.short}：${f.text}（${f.st === 'done' ? '等你確認' : f.over ? '逾期' : `${md(f.due)} 前`}）`), `等你確認 ${wait.length} 項、逾期 ${av.fixes.filter((f) => f.over).length} 項`] : ['目前沒有'], why: ['先確認門市已經回報的，再追逾期的。'], rel: av.fixes.slice(0, 4).map((f) => rel('fixH', `${f.id}|${f.aid}|${f.item}`, `${f.short}：${f.text}`)) });
  };
  W.pick = (h, id) => {
    const p = h.supply && h.supply.pick.find((x) => x.iid === id);
    if (!p) return null;
    return ok({ title: `揀貨單：${p.name}`, value: OS.qty(p.qty, p.unit), calc: [...p.by.map((b) => `${b.short} ${OS.qty(b.qty, p.unit)}`), `${p.by.map((b) => OS.qty(b.qty, p.unit)).join(' ＋ ')} ＝ ${OS.qty(p.qty, p.unit)}`], why: ['各店叫中央廚房的貨，還沒出貨的加總起來，照這個量備貨。', '出貨後門市照原本的流程驗收；到貨少的照實收量算物料款。'], rel: [rel('supTot', 'wait', '待出貨的叫貨單')] });
  };
  const ST = { wait: ['待出貨', (x) => `${md(x.date)} ${hmm(x.at)} 叫貨`], ship: ['配送中', (x) => `${md(x.ship.date)} ${hmm(x.ship.at)} 出貨`], arr: ['今天已到貨', (x) => `${hmm(x.arr.at)} 驗收`] };
  const poLine = (x) => `${x.po} ${x.name} ${OS.qty(x.qty, x.unit)}${x.got != null && x.got !== x.qty ? `（實收 ${OS.qty(x.got, x.unit)}）` : ''}・${money(x.cost)}`;
  W.poG = (h, id) => {
    const [state, sid, nos] = id.split('|');
    const sv = h.supply;
    if (!sv || !ST[state]) return null;
    const set = (nos || '').split(',');
    const xs = sv[state].filter((x) => x.id === sid && set.includes(x.po));
    if (!xs.length) return null;
    return ok({
      title: `${xs[0].short}・${ST[state][0]}`,
      value: `${xs.length} 張`,
      calc: [`${ST[state][1](xs[0])}`, ...xs.map(poLine), `物料金額合計 ${money(sum(xs, (x) => x.cost))}`],
      why: [state === 'wait' ? '門市叫了中央廚房的貨：照揀貨單備貨後按「出貨」，門市會收到通知。' : state === 'ship' ? '已出貨，等門市驗收入庫。' : '門市已驗收入庫；到貨少的照實收量算物料款。', (h.meta.stores.find((s) => s.id === sid) || {}).type === 'fr' ? '加盟店的物料款下個月 1 日進對帳單。' : '直營店是內部調撥，不收款。'],
      rel: [rel('supTot', state, ST[state][0])],
    });
  };
  W.supTot = (h, id) => {
    const sv = h.supply;
    if (!sv || !ST[id]) return null;
    const xs = sv[id];
    const by = {};
    xs.forEach((x) => { by[x.short] = (by[x.short] || 0) + 1; });
    return ok({ title: `中央採購：${ST[id][0]}`, value: `${xs.length} 張`, calc: xs.length ? [...Object.entries(by).map(([k, n]) => `${k}：${n} 張`), `合計 ${xs.length} 張・物料 ${money(sum(xs, (x) => x.cost))}`] : ['目前沒有'], why: ['門市叫「中央廚房」的貨 → 總部出貨 → 門市驗收入庫，三個狀態各自列出。'], rel: id === 'wait' ? sv.pick.slice(0, 4).map((p) => rel('pick', p.iid, `揀貨：${p.name}`)) : [] });
  };
  W.cenM = (h, id) => {
    const sv = h.supply;
    const m = sv && sv.month.find((x) => x.id === id);
    if (!m) return null;
    return ok({ title: `${m.short} ${mnOf(sv.mon)}中央廚房物料`, value: money(m.amt), calc: [`${mnOf(sv.mon)}到目前叫中央廚房的貨 ${m.n} 張，金額合計 ${money(m.amt)}`, m.type === 'fr' ? `下個月 1 日開立對帳單時，照實收量重算後進對帳單` : '直營店：內部調撥，不收款'], why: ['物料款跟權利金一起進加盟店的對帳單；加盟店財務頁的「供應商：中央廚房」是同一個金額。'], rel: [] });
  };
  W.ack = (h, id) => {
    const [did, sid] = id.split('|');
    const d = h.lib && h.lib.docs.find((x) => x.id === did);
    if (!d || !d.upd) return null;
    const list = sid ? d.acks.filter((a) => a.id === sid) : d.acks;
    if (!list.length) return null;
    const age = days(d.upd.date, h.now.date);
    const n = sum(list, (a) => a.n);
    const of = sum(list, (a) => a.of);
    return ok({
      title: `${d.id}《${d.title}》${d.ver} 已讀${sid ? `：${list[0].short}` : ''}`,
      value: `${n}/${of} 人`,
      calc: [`${md(d.upd.date)} ${d.upd.by || '總部'} 更新：${d.upd.chg}`, `到今天 ${age} 天`, ...list.map((a) => `${a.short}：在職 ${a.of} 人，已讀 ${a.n} 人（${a.of ? Math.round((a.n / a.of) * 100) : 0}%）`)],
      why: ['員工在「知識中心」看完按「已讀」才算；總部只看得到人數。', '更新 1 天後還不到 6 成的店會出現在「需要總部處理」：請店長在朝會提醒。'],
      rel: sid ? [rel('ack', did, '各店已讀')] : d.acks.map((a) => rel('ack', `${did}|${a.id}`, `${a.short} 已讀`)),
    });
  };
  W.doc = (h, id) => {
    const d = h.lib && h.lib.docs.find((x) => x.id === id);
    if (!d) return null;
    return ok({ title: `${d.id}《${d.title}》`, value: d.ver, calc: [`${S.docCats[d.cat] || d.cat}・${d.steps.length} 個步驟`, d.upd ? `${md(d.upd.date)} ${d.upd.by || '總部'} 更新：${d.upd.chg}` : '開店時的版本，還沒更新過'], why: ['總部版本：門市不能改；總部更新後同步到每一家，員工會收到通知。'], rel: d.upd ? [rel('ack', d.id, '各店已讀')] : [] });
  };
  W.menuH = (h, id) => {
    const m = h.lib && h.lib.menu.find((x) => x.id === id);
    if (!m) return null;
    return ok({
      title: `${m.name}（${C.MENU_CAT[m.cat] || ''}）`,
      value: money(m.now),
      calc: [`現在售價 ${money(m.now)}`, m.next ? (m.next.from > h.now.date ? `已設定：${md(m.next.from)} 起 ${money(m.next.price)}（${m.next.price >= m.price ? '+' : '−'}${money(Math.abs(m.next.price - m.price))}），到那天各店自動換` : `${md(m.next.from)} 起從 ${money(m.price)} 調成 ${money(m.next.price)}`) : '', m.portion ? `標準份量：${m.portion}` : ''],
      why: ['菜單和售價由總部統一，每家店一樣；份量是廚房出餐和巡店檢查的標準，也是食材成本率的基準。'],
      rel: [],
    });
  };
  W.ready = (h, id) => {
    const r = (h.ready || []).find((x) => x.k === id);
    if (!r) return null;
    return ok({ title: `開放加盟前的準備度：${r.label}`, value: r.value, calc: [`用${h.readyStore || '直營店'}的數字：${r.value}`, `標準：${r.need}`, r.ok == null ? '看不到，不判斷' : r.ok ? '已達成' : '還沒達成'], why: ['加盟店照第一家直營店複製：數字穩、流程寫成 SOP 和每日任務、味道靠中央廚房一致，加盟主才做得起來。'], rel: [rel('readyAll', '', '全部準備度')] });
  };
  W.readyAll = (h) => {
    const xs = h.ready || [];
    if (!xs.length) return null;
    return ok({ title: '開放加盟前的準備度', value: `${xs.filter((r) => r.ok).length}／${xs.length} 項`, calc: xs.map((r) => `${r.ok == null ? '—' : r.ok ? '✓' : '✗'} ${r.label}：${r.value}（要：${r.need}）`), why: [`用${h.readyStore || '直營店'}（直營）的數字檢查；全部達成再開放加盟比較穩。`], rel: xs.map((r) => rel('ready', r.k, r.label)) });
  };
  // 「需要總部處理」：每一項點開，看背後的數字（id＝第幾項）
  W.flag = (h, id) => {
    const f = h.dash && h.dash.flags[+id];
    if (!f) return null;
    const pick = () => {
      if (['food', 'labor', 'prime', 'cmp', 'net'].includes(f.k)) return C.why(h.meta, h.dash, f.k, f.id, h);
      if (f.k === 'cmpOver') return C.why(h.meta, h.dash, 'cmp', f.id, h);
      if (f.k === 'new') return C.why(h.meta, h.dash, 'rev', f.id, h);
      if (f.k === 'billAsk' || f.k === 'billOver') { const b = allBills(h).find((x) => x.id === f.id && x.b && (f.k === 'billAsk' ? x.b.st === 'ask' : x.b.over)); return b ? W.bill(h, `${b.id}|${b.b.mon}`) : null; }
      if (f.k === 'billNew') return W.billTot(h, 'total');
      if (f.k === 'fixWait') return W.fixes(h);
      if (f.k === 'fixOver') { const x = h.audits && h.audits.fixes.find((y) => y.id === f.id && y.over && f.title.endsWith(y.text)); return x ? W.fixH(h, `${x.id}|${x.aid}|${x.item}`) : null; }
      if (f.k === 'auditOld') return W.auditS(h, f.id);
      if (f.k === 'ship') return W.supTot(h, 'wait');
      if (f.k === 'ack') { const d = h.lib && h.lib.docs.find((y) => y.upd && f.title.includes(` ${y.id} `)); return d ? W.ack(h, `${d.id}|${f.id}`) : null; }
      return null;
    };
    const n = pick();
    const base = n || { title: f.title, value: '', calc: [f.text], why: [] };
    return ok({ ...base, title: f.title, why: [...(base.why || []), f.lvl === 'high' ? '紅點＝要先處理：會影響客人、加盟主或品牌。' : '這一項超過總部標準或有事要總部做。'], rel: base.rel || [] });
  };
  W.flags = (h) => {
    const fs = (h.dash && h.dash.flags) || [];
    return ok({ title: '需要總部處理', value: `${fs.length} 項`, calc: fs.length ? fs.map((f) => `${f.lvl === 'high' ? '●' : '○'} ${f.title}`) : ['目前沒有'], why: ['每次打開都重算：各店數字超過總部標準、對帳單有疑問或逾期、巡店改善逾期或等確認、中央廚房待出貨、SOP 已讀太少。處理完就會消失。'], rel: fs.slice(0, 5).map((f, i) => rel('flag', i, f.title)) });
  };
})(typeof window !== 'undefined' ? window : globalThis);
