/* 加盟連鎖（試用第一階段）：總部、門市、分享設定、權利金、總部標準（門檻）、總部公告、開加盟店、經營策略的因素彙整。
   每家門市還是一份完整的店資料（live.js 那一份），總部不改門市的營運資料，只讀各店算好的數字（derive），
   再照「分享設定」決定看得到哪些：加盟店的淨利預設不給總部看；營收一定看得到（權利金照營收算）。 */
(function (root) {
  const OS = root.OS;
  const L = OS.live;
  const C = (L.chain = {});
  const sum = (a, f) => a.reduce((n, x) => n + (f ? f(x) : x), 0);
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const plain = (x, max) => Array.from(String(x == null ? '' : x).replace(/[\u0000-\u001f\u007f<>]/g, '').trim()).slice(0, max || 40).join('');
  const no = (m) => { throw new L.Oops(m); };
  const money = (n) => OS.money(n);
  const pct = (x, d) => (x == null ? '—' : `${(x * 100).toFixed(d == null ? 1 : d)}%`);

  C.BRAND = '日日麵飯館';
  C.TYPE = { direct: '直營', fr: '加盟' };
  // 總部標準（試用預設）：權利金與行銷基金（營收 %）、分享設定、各項門檻
  C.POLICY = { roy: 5, mkt: 2, share: { cost: true, cmp: true, net: false }, th: { food: 35, labor: 25, prime: 60, cmp: 3, net: 8 } };
  C.TH = {
    food: { label: '食材成本率', unit: '%', hi: true, lo: 15, max: 60 },
    labor: { label: '人力成本率', unit: '%', hi: true, lo: 5, max: 60 },
    prime: { label: '主要成本率', unit: '%', hi: true, lo: 20, max: 90 },
    cmp: { label: '客訴（每千單）', unit: '件', hi: true, lo: 0, max: 50 },
    net: { label: '淨利率', unit: '%', hi: false, lo: -20, max: 50 },
  };
  C.SHARE = { cost: '食材、人力成本率', cmp: '客訴件數與逾期', net: '淨利與淨利率' };
  // 範例的 3 家：信義店（直營，第一家）、板橋店（加盟：營收偏低、食材浪費多）、台中公益店（加盟：生意好但人手不夠、客訴多）
  C.SAMPLE = [
    { id: 's1', short: '信義店', type: 'direct', owner: '林老闆', opened: '2019-03-15', seed: {} },
    { id: 's2', short: '板橋店', type: 'fr', owner: '黃志明', opened: '2024-06-01', seed: { rent: 118000, names: ['許雅雯', '鄭家銘', '周佩君', '謝承恩', '郭怡婷', '洪子翔', '曾詩涵', '廖冠宇'], v: { salt: 'banqiao', demand: 0.86, ticket: 0.97, waste: 1.42, cmp: 'few' } } },
    { id: 's3', short: '台中公益店', type: 'fr', owner: '張美玲', opened: '2025-09-20', seed: { rent: 108000, names: ['劉建宏', '蘇志偉', '江雅琪', '何俊廷', '羅心怡', '葉柏翰', '潘宜蓁', '簡志明'], v: { salt: 'taichung', demand: 1.14, ticket: 1.03, waste: 1, cmp: 'many' } } },
  ];
  C.royOf = (p) => ({ pct: p.roy / 100, mkt: p.mkt / 100 });

  /* ---------- 產生連鎖試用資料：總部＋3 家門市（每家都是完整的 4 週營運紀錄） ---------- */
  // v2（第二階段）：總部人員與角色、總部版本的菜單和 SOP；每家店照時間跑對帳單、巡店、SOP 更新（live-chain-ops.js）
  C.seed = function seed(ts) {
    const now = L.clock(ts);
    const from = L.addDays(L.monday(now.date), -28); // 跟 L.demo.seed 一樣：4 週前的週一開始營業
    const lib = C.demoLib(now.date);
    const meta = {
      v: 2, rev: 0, demo: true, brand: C.BRAND, day: now.date, policy: clone(C.POLICY), seq: C.SAMPLE.length, stores: [], log: [],
      team: C.TEAM.map((m) => ({ ...clone(m), active: true, tv: 1, pin: 'demo$-$-' })), tseq: C.TEAM.length,
      lib: lib.after,
    };
    const states = {};
    C.SAMPLE.forEach((s) => {
      const name = `${C.BRAND} ${s.short}`;
      states[s.id] = L.demo.seed(ts, { ...s.seed, store: name, owner: s.owner, ownerTitle: s.type === 'fr' ? '加盟主' : '', roy: s.type === 'fr' ? C.royOf(meta.policy) : null, hooks: C.demoHooks(s, now.date, from, lib) });
      C.demoShipped(states[s.id]);
      meta.stores.push({ id: s.id, short: s.short, name, type: s.type, owner: s.owner, opened: s.opened, sample: true });
    });
    meta.log = C.demoLog(meta, states, lib, now);
    return { meta, states };
  };

  /* ---------- 一家店給總部的數字（還沒套分享設定） ---------- */
  C.kpi = function kpi(meta, s, st, ts) {
    const own = st.staff.find((x) => x.role === 'owner' && x.active) || st.staff[0];
    const D = L.derive(st, own.id, ts);
    const M = D.month;
    const F = D.fin;
    const end = D.now.date;
    const start = L.addDays(end, -29);
    const list = (st.cmp || []).filter((c) => c.date >= start && c.date <= end);
    const nowAbs = L.absMin(D.now.date, D.now.min);
    const open = list.filter((c) => c.st !== 'done');
    const over = open.filter((c) => nowAbs > c.dueAt);
    const orders30 = sum(Object.keys(st.sales).filter((d) => d >= start && d <= end), (d) => st.sales[d].orders || 0);
    const r = (v) => (M.rev ? v / M.rev : null);
    // 權利金：跟加盟店自己財務頁「抽成＋權利金」裡的同一筆（L.fin 算的），拆成權利金和行銷基金
    const royAll = s.type === 'fr' ? F.royalty || 0 : 0;
    // 跨店排名：每道菜（近 4 週每天賣幾份、照配方的毛利率）、行銷活動（近 90 天開始的，至少 3 天可以比）
    const mix = L.menuMix ? L.menuMix(st, D.now) : null;
    const dishes = mix && mix.n ? mix.list.filter((x) => x.qty > 0).map((x) => ({ name: x.name, cat: x.cat, qty: x.qty, perDay: Math.round(x.perDay * 10) / 10, price: x.price, cost: x.c ? Math.round(x.cost * 10) / 10 : null, rate: x.c ? x.rate : null })) : [];
    const camps = L.campEffect ? (st.camps || []).filter((c) => c.from >= L.addDays(end, -90) && c.from < end).map((c) => {
      const e = L.campEffect(st, c, D.now);
      const x = L.mktOf ? L.mktOf(c.mk) : null;
      return { id: c.id, name: c.name, mk: c.mk, ch: x ? x.ch : '', from: c.from, to: c.to || null, n: e.n, o: e.o, bo: e.bo, liftPct: e.liftPct, cost: c.cost || 0, gross: e.gross, roi: e.roi == null ? null : e.roi };
    }).filter((c) => c.n >= 3) : [];
    const roy = s.type === 'fr' && F.roy && F.royRate ? Math.round((royAll * F.roy.pct) / F.royRate) : 0;
    return {
      id: s.id, short: s.short, name: s.name, type: s.type, owner: s.owner, opened: s.opened,
      now: D.now, mon: M.pre, dim: M.dim, days: F.n, rev: M.rev, orders: M.orders, avg: M.orders ? M.rev / M.orders : null, proj: M.proj,
      food: r(M.food), labor: r(M.labor), prime: r(M.food + M.labor), foodAmt: M.food, laborAmt: M.labor,
      net: F.n ? F.net : null, netR: F.n ? r(F.net) : null,
      royAll, roy, mktFund: royAll - roy, royRate: s.type === 'fr' && F.roy ? F.roy : null,
      cmpN: list.length, cmpOpen: open.length, cmpOver: over.length, orders30, cmpRate: orders30 ? (list.length / orders30) * 1000 : null,
      crew: L.crew(st).length,
      mixN: mix ? mix.n : 0, mixRev: mix ? mix.rev : 0, mixCost: mix ? mix.cost : 0, gp: mix && mix.rate != null ? 1 - mix.rate : null, dishes, camps,
    };
  };

  // 分享設定：直營店總部全部看得到；加盟店照設定把看不到的數字拿掉（不是藏起來：資料裡就沒有）
  C.shared = function shared(meta, k) {
    const out = { ...k, hid: [] };
    if (k.type === 'direct') return out;
    const sh = meta.policy.share;
    const hide = (keys, tag) => { keys.forEach((x) => { out[x] = null; }); out.hid.push(tag); };
    if (!sh.cost) { hide(['food', 'labor', 'prime', 'foodAmt', 'laborAmt', 'gp', 'mixCost'], 'cost'); out.dishes = (k.dishes || []).map((d) => ({ ...d, cost: null, rate: null })); }
    if (!sh.net) out.camps = (k.camps || []).map((c) => ({ ...c, cost: null, gross: null, roi: null })); // 花了多少、划不划算＝淨利的一部分
    if (!sh.cmp) hide(['cmpN', 'cmpOpen', 'cmpOver', 'cmpRate'], 'cmp');
    if (!sh.net) hide(['net', 'netR'], 'net');
    return out;
  };

  // 跟總部標準比：超標的變成提醒（只用看得到的數字）
  // 本月日結少於 3 天時，成本率和淨利率只是參考（一兩天的叫貨就會讓比率很難看），先不提醒；客訴看近 30 天，照常比
  C.MINDAYS = 3;
  C.over = (meta, k, key) => {
    const t = meta.policy.th[key];
    if (key === 'cmp') return k.cmpRate != null && k.cmpRate > t;
    const v = k[key === 'net' ? 'netR' : key];
    if (v == null || k.days < C.MINDAYS) return false;
    return C.TH[key].hi ? v * 100 > t : v * 100 < t;
  };
  C.flags = function flags(meta, rows) {
    const th = meta.policy.th;
    const out = [];
    rows.forEach((k) => {
      if (!k.days) { out.push({ id: k.id, k: 'new', lvl: 'info', title: `${k.short}：本月還沒有日結`, text: k.rev || k.orders30 ? '每天打烊日結之後，這家店的數字就會進來' : '新開幕：先到「人員」新增員工和 PIN、到「財務」設定固定成本，之後每天打烊日結，數字就會回到總部' }); }
      if (C.over(meta, k, 'food')) out.push({ id: k.id, k: 'food', lvl: 'high', title: `${k.short} 食材成本率 ${pct(k.food)}`, text: `超過總部標準 ${th.food}%（多 ${(k.food * 100 - th.food).toFixed(1)} 個百分點，本月約多花 ${money(k.foodAmt - (k.rev * th.food) / 100)}）：先查份量、報廢和叫貨量` });
      if (C.over(meta, k, 'labor')) out.push({ id: k.id, k: 'labor', lvl: 'mid', title: `${k.short} 人力成本率 ${pct(k.labor)}`, text: `超過總部標準 ${th.labor}%：離峰時段排太多人，或營收還沒跟上` });
      if (C.over(meta, k, 'prime')) out.push({ id: k.id, k: 'prime', lvl: 'high', title: `${k.short} 主要成本率 ${pct(k.prime)}`, text: `食材＋人力超過總部標準 ${th.prime}%：扣完這兩項，付房租和權利金之後很難有利潤` });
      if (k.cmpOver) out.push({ id: k.id, k: 'cmpOver', lvl: 'high', title: `${k.short} ${k.cmpOver} 件客訴超過期限`, text: '還沒結案：請督導聯絡店長，今天內處理' });
      if (C.over(meta, k, 'cmp')) out.push({ id: k.id, k: 'cmp', lvl: 'mid', title: `${k.short} 每千單 ${k.cmpRate.toFixed(1)} 件客訴`, text: `高於總部標準 ${th.cmp} 件：近 30 天 ${k.cmpN} 件，看客訴類別是不是集中在同一件事` });
      if (C.over(meta, k, 'net')) out.push({ id: k.id, k: 'net', lvl: 'mid', title: `${k.short} 淨利率 ${pct(k.netR)}`, text: `低於總部標準 ${th.net}%` });
    });
    const rank = { high: 0, mid: 1, info: 2 };
    return out.sort((a, b) => rank[a.lvl] - rank[b.lvl]);
  };

  /* ---------- 總部總覽 ---------- */
  C.dashboard = function dashboard(meta, states, ts) {
    const raw = meta.stores.map((s) => C.kpi(meta, s, states[s.id], ts));
    const rows = raw.map((k) => C.shared(meta, k));
    const vis = (f) => rows.filter((k) => k[f] != null && k.rev);
    const costRows = vis('food');
    const cmpRows = rows.filter((k) => k.cmpN != null);
    const tot = {
      stores: rows.length,
      direct: rows.filter((k) => k.type === 'direct').length,
      fr: rows.filter((k) => k.type === 'fr').length,
      rev: sum(rows, (k) => k.rev),
      orders: sum(rows, (k) => k.orders),
      roy: sum(rows, (k) => k.roy),
      mktFund: sum(rows, (k) => k.mktFund),
      royAll: sum(rows, (k) => k.royAll),
      costN: costRows.length,
      food: sum(costRows, (k) => k.rev) ? sum(costRows, (k) => k.foodAmt) / sum(costRows, (k) => k.rev) : null,
      labor: sum(costRows, (k) => k.rev) ? sum(costRows, (k) => k.laborAmt) / sum(costRows, (k) => k.rev) : null,
      cmpN: sum(cmpRows, (k) => k.cmpN),
      cmpOver: sum(cmpRows, (k) => k.cmpOver),
      cmpStores: cmpRows.length,
    };
    const now = raw.length ? raw[0].now : L.clock(ts);
    return { now, mon: raw.length ? raw[0].mon : now.date.slice(0, 7), rows, flags: C.flags(meta, rows), tot, rank: C.rank(rows) };
  };
  // 跨店排名：行銷活動（單數比開始前多幾 %）、每道菜（每天賣幾份，哪家賣最好）、菜單毛利率（照配方；沒分享成本的店不排）
  C.rank = (rows) => {
    const camps = [];
    rows.forEach((k) => (k.camps || []).forEach((c) => camps.push({ ...c, sid: k.id, short: k.short })));
    camps.sort((a, b) => b.liftPct - a.liftPct);
    const by = {};
    rows.forEach((k) => (k.dishes || []).forEach((d) => { (by[d.name] = by[d.name] || []).push({ sid: k.id, short: k.short, perDay: d.perDay, rate: d.rate }); }));
    const dishes = Object.keys(by).map((name) => ({ name, stores: by[name].sort((a, b) => b.perDay - a.perDay), tot: Math.round(sum(by[name], (x) => x.perDay) * 10) / 10 })).sort((a, b) => b.tot - a.tot);
    const gp = rows.filter((k) => k.mixN).map((k) => ({ sid: k.id, short: k.short, gp: k.gp, rev: k.mixRev, cost: k.mixCost })).sort((a, b) => (b.gp == null ? -1 : b.gp) - (a.gp == null ? -1 : a.gp));
    return { camps, dishes, gp };
  };

  /* ---------- 總部的數字說明：每一格都講得出怎麼算 ---------- */
  // 第二階段的數字（對帳、巡店、中央採購、SOP 已讀…）在 live-chain-ops.js 登記到 C.WHY；h＝C.view() 的結果
  C.WHY = {};
  // 相關的數字：品牌合計 ↔ 各店、同一家店的營收 ↔ 成本 ↔ 淨利 ↔ 權利金（點下去看那一個，「上一個」回來）
  const RELS = {
    totRev: (d) => d.rows.map((x) => ['rev', x.id, `${x.short} 營收`]),
    totRoy: (d) => d.rows.filter((x) => x.type === 'fr').map((x) => ['roy', x.id, `${x.short} 權利金`]),
    totFood: (d) => d.rows.filter((x) => x.food != null && x.rev).map((x) => ['food', x.id, `${x.short} 食材成本率`]),
    totCmp: (d) => d.rows.filter((x) => x.cmpN != null).map((x) => ['cmp', x.id, `${x.short} 客訴`]),
    rev: (d, k) => [['totRev', '', '品牌營收合計'], k.type === 'fr' ? ['roy', k.id, '這家的權利金'] : null, ['net', k.id, '這家的淨利']],
    food: (d, k) => [['labor', k.id, '人力成本率'], ['prime', k.id, '主要成本率'], ['totFood', '', '品牌平均食材成本率']],
    labor: (d, k) => [['food', k.id, '食材成本率'], ['prime', k.id, '主要成本率']],
    prime: (d, k) => [['food', k.id, '食材成本率'], ['labor', k.id, '人力成本率'], ['net', k.id, '這家的淨利']],
    cmp: () => [['totCmp', '', '各店客訴超過期限']],
    net: (d, k) => [['rev', k.id, '這家的營收'], k.food != null ? ['prime', k.id, '主要成本率'] : null, k.type === 'fr' ? ['roy', k.id, '這家的權利金'] : null],
    roy: (d, k) => (k.type === 'fr' ? [['rev', k.id, '這家的營收'], ['totRoy', '', '品牌權利金合計']] : []),
  };
  C.why = function why(meta, dash, key, id, h) {
    if (C.WHY[key]) return h ? C.WHY[key](h, id == null ? '' : String(id)) : null;
    if (!dash) return null;
    const n = baseWhy(meta, dash, key, id);
    if (n && !n.rel && RELS[key] && n.value !== '未分享') {
      const k = dash.rows.find((x) => x.id === id);
      if (k || key.startsWith('tot')) n.rel = RELS[key](dash, k).filter(Boolean).map(([rk, rid, label]) => ({ k: rk, id: rid, label }));
    }
    return n;
  };
  function baseWhy(meta, dash, key, id) {
    const k = dash.rows.find((x) => x.id === id);
    const th = meta.policy.th;
    const mn = `${+dash.mon.slice(5)} 月`;
    const hidden = (tag) => ({ title: `${k.short}：${C.SHARE[tag]}`, value: '未分享', calc: [`${k.owner}（加盟主）沒有分享${C.SHARE[tag]}給總部`], why: ['分享設定在「總部標準 → 分享設定」，要和加盟合約寫的一致。', '加盟主在自己的財務頁還是看得到完整數字。'] });
    if (key === 'totRev') {
      return { title: `品牌${mn}營收（${dash.tot.stores} 家）`, value: money(dash.tot.rev), calc: [...dash.rows.map((x) => `${x.short}（${C.TYPE[x.type]}）${money(x.rev)}${x.days ? `・已日結 ${x.days} 天` : '・還沒日結'}`), `合計 ${money(dash.tot.rev)}`], why: ['各店每天打烊日結的營收加總；還沒日結的今天不算。', '營收每家都看得到：權利金照營收算。'] };
    }
    if (key === 'totRoy') {
      const fr = dash.rows.filter((x) => x.type === 'fr');
      return { title: `${mn}權利金＋行銷基金（應收）`, value: money(dash.tot.royAll), calc: [...fr.map((x) => `${x.short}：營收 ${money(x.rev)} × ${meta.policy.roy + meta.policy.mkt}% ＝ ${money(x.royAll)}（權利金 ${money(x.roy)}＋行銷基金 ${money(x.mktFund)}）`), `合計 ${money(dash.tot.royAll)}`], why: [`總部標準：權利金 ${meta.policy.roy}%、行銷基金 ${meta.policy.mkt}%，照營收收；直營店不收。`, '每家加盟店財務頁的「抽成＋權利金」裡面就是這一筆，兩邊數字一樣。'] };
    }
    if (key === 'totFood') {
      const rows = dash.rows.filter((x) => x.food != null && x.rev);
      return { title: '品牌平均食材成本率', value: pct(dash.tot.food), calc: [...rows.map((x) => `${x.short}：食材 ${money(x.foodAmt)} ÷ 營收 ${money(x.rev)} ＝ ${pct(x.food)}`), `合計食材 ${money(sum(rows, (x) => x.foodAmt))} ÷ 合計營收 ${money(sum(rows, (x) => x.rev))} ＝ ${pct(dash.tot.food)}`], why: ['用金額加總再除，不是把各店的比率平均：營收大的店影響比較大。', `總部標準 ${th.food}% 以內；沒分享成本的加盟店不算在裡面。`] };
    }
    if (key === 'totCmp') {
      const rows = dash.rows.filter((x) => x.cmpN != null);
      return { title: '客訴超過期限（各店）', value: `${dash.tot.cmpOver} 件`, calc: [...rows.map((x) => `${x.short}：近 30 天 ${x.cmpN} 件，還沒結案 ${x.cmpOpen} 件，超過期限 ${x.cmpOver} 件`), `合計超過期限 ${dash.tot.cmpOver} 件`], why: ['期限照嚴重程度：異物或吃了不舒服最短。', '逾期的客訴最容易變成網路負評，總部先追這個；沒分享客訴的加盟店不算在裡面。'] };
    }
    if (key === 'rkCamp') {
      const [sid, cid] = String(id).split('|');
      const c = (dash.rank.camps || []).find((x) => x.sid === sid && x.id === cid);
      if (!c) return null;
      const all = dash.rank.camps;
      const pos = all.indexOf(c) + 1;
      return {
        title: `${c.short}：${c.name}`,
        value: `單數 ${c.liftPct >= 0 ? '+' : ''}${pct(c.liftPct)}`,
        calc: [`${L.md(c.from)}${c.to ? `–${L.md(c.to)}` : ' 起'}，可以比的 ${c.n} 天：實際 ${c.o.toLocaleString('en-US')} 單，開始前 4 週同一個星期幾平均 ${c.bo.toLocaleString('en-US')} 單`,
          `(${c.o.toLocaleString('en-US')} − ${c.bo.toLocaleString('en-US')}) ÷ ${c.bo.toLocaleString('en-US')} ＝ ${pct(c.liftPct)}`,
          c.roi != null ? `花費 ${money(c.cost)}，多出來的毛利約 ${money(c.gross)}：每花 1 元多賺 ${c.roi.toFixed(1)} 元` : c.cost == null ? '花費和划不划算：這家加盟店沒有分享淨利（分享設定）' : '沒有花錢（只花時間）',
          `跨店排第 ${pos}／${all.length}（照單數增加的 %）`],
        why: ['用單數比，不用營收：活動常有折扣，營收會失真；開始前 4 週同一個星期幾當基準，扣掉平日、假日的差別。', '天氣、節日、同時進行的其他活動也會影響，看趨勢就好；效果好的活動，可以請其他店也做做看。'],
      };
    }
    if (key === 'rkDish') {
      const d = (dash.rank.dishes || []).find((x) => x.name === id);
      if (!d) return null;
      const best = d.stores[0];
      return {
        title: `${d.name}：各店每天賣幾份`,
        value: `${best.short} ${best.perDay} 份／天`,
        calc: [...d.stores.map((x, i) => `${i + 1}. ${x.short}：每天 ${x.perDay} 份${x.rate != null ? `・照配方毛利率 ${pct(x.rate)}` : ''}`), `合計每天 ${d.tot} 份`],
        why: ['近 4 週每道菜的銷售（匯入的 POS 報表或日結填的）÷ 有資料的天數。', '同一道菜各店差很多時：看賣得好的那家怎麼推（店員推薦、擺在菜單哪裡、套餐搭配），差的那家可以照做。'],
      };
    }
    if (key === 'rkGp') {
      const g = (dash.rank.gp || []).find((x) => x.sid === id);
      const kk = dash.rows.find((x) => x.id === id);
      if (!g || !kk) return null;
      if (g.gp == null) return { title: `${kk.short}：菜單毛利率`, value: '未分享', calc: [`${kk.owner}（加盟主）沒有分享${C.SHARE.cost}給總部`], why: ['毛利率會看出食材成本，照「總部標準 → 分享設定」的「食材、人力成本率」。'] };
      const list = dash.rank.gp.filter((x) => x.gp != null);
      return {
        title: `${kk.short}：菜單毛利率（照配方）`,
        value: pct(g.gp),
        calc: [`近 4 週有配方的菜：營收 ${money(g.rev)}，照配方的食材成本 ${money(g.cost)}`, `1 − ${money(g.cost)} ÷ ${money(g.rev)} ＝ ${pct(g.gp)}`, `跨店排第 ${list.indexOf(g) + 1}／${list.length}`],
        why: ['照配方算的「應該」毛利率；和實際的食材成本率差很多，就是份量、報廢或叫貨有問題。', '各店菜單一樣、價格一樣時，毛利率不同代表點菜的組合不同：好賺的菜賣得多，毛利率就高。'],
      };
    }
    if (!k) return null;
    const days = k.days ? `已日結 ${k.days} 天` : '還沒日結';
    if (key === 'rev') return { title: `${k.short} ${mn}營收`, value: money(k.rev), calc: [`每天打烊日結的營收加總（${days}）`, k.days ? `平均每天 ${money(k.rev / k.days)}；${OS.group(k.orders)} 單、客單價 ${money(k.avg || 0)}` : '', k.days ? `照目前速度，月底約 ${money(k.proj)}` : ''].filter(Boolean), why: ['營收每家都看得到：權利金照營收算。'] };
    if (key === 'food' || key === 'labor' || key === 'prime') {
      if (k.food == null) return hidden('cost');
      const amt = key === 'food' ? k.foodAmt : key === 'labor' ? k.laborAmt : k.foodAmt + k.laborAmt;
      const v = k[key];
      const t = th[key];
      const diff = v * 100 - t;
      return {
        title: `${k.short} ${C.TH[key].label}`,
        value: pct(v),
        calc: [`${key === 'food' ? '食材（叫貨＋臨時採購）' : key === 'labor' ? '人力（打卡工時 × 時薪）' : `食材 ${money(k.foodAmt)}＋人力 ${money(k.laborAmt)}`} ${money(amt)} ÷ 營收 ${money(k.rev)} ＝ ${pct(v)}`, `總部標準 ${t}% 以內`, diff > 0 ? `超過 ${diff.toFixed(1)} 個百分點：以這個月的營收算，等於多花約 ${money(amt - (k.rev * t) / 100)}` : `比標準低 ${(-diff).toFixed(1)} 個百分點`],
        why: [key === 'food' ? '超標常見原因：份量不一致、報廢沒記、叫太多放壞、臨時採購太多。' : key === 'labor' ? '超標常見原因：離峰排太多人、營收還沒跟上；太低則要注意尖峰缺人和客訴。' : '主要成本是餐廳最大的兩筆錢，加盟店還要付權利金，所以標準比單店嚴。', '加盟主在自己的「庫存叫貨」「排班」「財務」看得到細項；總部只拿到比率和金額。'],
      };
    }
    if (key === 'cmp') {
      if (k.cmpN == null) return hidden('cmp');
      return { title: `${k.short} 客訴（近 30 天）`, value: k.cmpRate != null ? `每千單 ${k.cmpRate.toFixed(1)} 件` : `${k.cmpN} 件`, calc: [`${k.cmpN} 件 ÷ ${k.orders30} 單 × 1,000 ＝ 每千單 ${k.cmpRate != null ? k.cmpRate.toFixed(1) : '—'} 件`, `還沒結案 ${k.cmpOpen} 件，其中超過期限 ${k.cmpOver} 件`, `總部標準：每千單 ${th.cmp} 件以內、逾期 0 件`], why: ['用每千單比，生意好的店客訴本來就會多一點，這樣比才公平。', '逾期的客訴最容易變成網路負評：總部要先追這個。'] };
    }
    if (key === 'net') {
      if (k.net == null && k.hid.includes('net')) return hidden('net');
      if (k.net == null) return { title: `${k.short} 淨利`, value: '—', calc: ['還沒日結'], why: ['淨利要有日結的營收才算得出來：門市每天打烊日結之後就會出現。'] };
      return { title: `${k.short} 淨利（到目前）`, value: money(k.net), calc: [`營收 − 食材 − 人力 − 抽成${k.type === 'fr' ? '＋權利金' : ''} − 其他支出 − 固定成本 ＝ ${money(k.net)}`, `淨利率 ${money(k.net)} ÷ ${money(k.rev)} ＝ ${pct(k.netR)}`, `總部標準 ${th.net}% 以上`], why: [k.type === 'direct' ? '直營店是總部自己的店，數字全部看得到。' : '這家加盟店有分享淨利給總部。'] };
    }
    if (key === 'roy') {
      if (k.type !== 'fr') return { title: `${k.short} 權利金`, value: '不收', calc: ['直營店是總部自己的店，不收權利金'], why: ['直營店的利潤本來就是總部的，不另外收權利金和行銷基金；直營店也不開對帳單。'] };
      return { title: `${k.short} ${mn}權利金＋行銷基金`, value: money(k.royAll), calc: [`營收 ${money(k.rev)} × 權利金 ${meta.policy.roy}% ＝ ${money(k.roy)}`, `營收 ${money(k.rev)} × 行銷基金 ${meta.policy.mkt}% ＝ ${money(k.mktFund)}`, `合計 ${money(k.royAll)}`], why: ['加盟店財務頁「抽成＋權利金」裡面就是這筆，兩邊數字一樣。', '這是本月到目前的應收；下個月 1 日開立對帳單（加上中央廚房物料），加盟主確認後登記收款，在「對帳」頁。'] };
    }
    return null;
  }

  /* ---------- 經營方式：單店 vs 加盟連鎖，要考慮的因素 ---------- */
  C.FACTORS = [
    { k: '開店資金', single: '自己出全部的錢（裝潢、設備、押金、周轉金）', chain: '加盟店由加盟主出錢；總部出品牌、教育訓練、系統和供應鏈' },
    { k: '展店速度', single: '一家一家開，慢，但每家都自己顧得到', chain: '可以同時開好幾家，快；總部的督導和訓練要跟得上' },
    { k: '收入來源', single: '賣餐的利潤', chain: '直營店的利潤，加上權利金、行銷基金、加盟金、中央廚房物料' },
    { k: '控制力', single: '自己天天在店裡，看得到就改得到', chain: '人不在現場：靠標準、門檻、數字和巡店管理' },
    { k: '品牌一致', single: '容易：同一批人、同一個廚房', chain: '最難也最重要：菜單、份量、SOP、服務每家一樣，一家出事整個品牌受影響' },
    { k: '風險', single: '一家虧損自己承擔', chain: '加盟主虧損容易有糾紛；總部要負責訓練、輔導，也要能退場處理' },
    { k: '管理重點', single: '排班、食材成本、客訴、現金流', chain: '再加：總部儀表板、各店比較、權利金對帳、中央採購、巡店稽核' },
    { k: '人力', single: '老闆、店長和員工', chain: '總部還要營運督導、教育訓練、採購物流、加盟開發' },
    { k: '數字透明', single: '數字都是自己的', chain: '要先講好總部看得到哪些（營收、成本率、客訴、淨利），寫進合約' },
    { k: '法規與合約', single: '營業登記、食品業者登錄、消防與衛生', chain: '另外要商標、加盟合約、加盟前資訊揭露（公平會有相關規範，建議請律師看）' },
    { k: '什麼時候適合', single: '產品和流程還在調整；只有一家店的獲利紀錄', chain: '直營店穩定獲利一段時間、SOP 可以複製、中央廚房或物流能支援多家' },
  ];

  // 開放加盟前的準備度：用直營店（或單店）自己的數字檢查
  C.ready = function ready(st, D, th0) {
    const th = th0 || C.POLICY.th;
    const M = D.month;
    const F = D.fin;
    const end = D.now.date;
    const start = L.addDays(end, -29);
    const list = (st.cmp || []).filter((c) => c.date >= start && c.date <= end);
    const orders30 = sum(Object.keys(st.sales).filter((d) => d >= start && d <= end), (d) => st.sales[d].orders || 0);
    const rate = orders30 ? (list.length / orders30) * 1000 : null;
    const nowAbs = L.absMin(D.now.date, D.now.min);
    const over = list.filter((c) => c.st !== 'done' && nowAbs > c.dueAt).length;
    const hid = !F || !!(st.fin && st.fin.hidden); // 店長看不到固定成本，淨利只有老闆看得到
    const netR = !hid && M.rev && F.n ? F.net / M.rev : null;
    const prime = M.rev ? (M.food + M.labor) / M.rev : null;
    const central = st.ing.filter((i) => /中央廚房/.test(i.sup || '')).length;
    const dayN = Object.keys(st.sales).length;
    return [
      { k: 'days', label: '營運紀錄', value: `已日結 ${dayN} 天`, need: '至少 28 天', ok: dayN >= 28 },
      { k: 'net', label: '穩定獲利', value: hid ? '只有老闆看得到' : netR == null || F.n < C.MINDAYS ? '本月日結還太少' : `本月淨利率 ${pct(netR)}`, need: `${th.net}% 以上`, ok: hid ? null : netR != null && F.n >= C.MINDAYS && netR * 100 >= th.net },
      { k: 'prime', label: '成本控制', value: prime == null ? '—' : `主要成本率 ${pct(prime)}`, need: `${th.prime}% 以內`, ok: prime != null && prime * 100 <= th.prime },
      { k: 'cmp', label: '客訴', value: rate == null ? '—' : `每千單 ${rate.toFixed(1)} 件、逾期 ${over} 件`, need: `每千單 ${th.cmp} 件以內、逾期 0 件`, ok: rate != null && rate <= th.cmp && !over },
      { k: 'sop', label: 'SOP', value: `${st.docs.length} 份`, need: '至少 10 份（新店照著做）', ok: st.docs.length >= 10 },
      { k: 'tasks', label: '每日任務', value: `${st.tasks.filter((t) => !t.date).length} 項有標準時間`, need: '至少 10 項（開店到打烊）', ok: st.tasks.filter((t) => !t.date).length >= 10 },
      { k: 'central', label: '中央供應', value: `${central} 項由中央廚房供應`, need: '至少 3 項（味道一致）', ok: central >= 3 },
    ];
  };

  /* ---------- 總部的動作 ---------- */
  const logIt = (meta, now, text, more, who) => { meta.log.unshift({ date: now.date, t: now.min, who: who || '', text, more: more || [] }); if (meta.log.length > 100) meta.log.length = 100; };

  function openStore(meta, states, a, now, ts, me) {
    const short = plain(a.short, 12);
    if (!short) no('請填門市名稱（例如：新竹店）');
    if (meta.stores.some((s) => s.short === short)) no('已經有這個名稱的門市');
    const type = a.type === 'direct' ? 'direct' : 'fr';
    const owner = plain(a.owner, 12);
    if (!owner) no(type === 'fr' ? '請填加盟主名字' : '請填這家店的負責人');
    if (meta.stores.length >= 12) no(meta.demo ? '試用版最多 12 家門市' : '最多 12 家門市');
    if (!meta.demo && !a.pinHash) no(`請給${type === 'fr' ? '加盟主' : '負責人'}一組臨時 PIN（4–8 位數字），第一次登入要改`);
    // 加盟資訊揭露（公平會「對於加盟業主經營行為之規範說明」第 3、4 點）：締約 10 天前書面提供加盟重要資訊、合約審閱至少 5 天
    const disc = type === 'fr' && L.isDate(a.disc) ? a.disc : '';
    const sign = type === 'fr' && L.isDate(a.sign) ? a.sign : '';
    if (disc && sign && L.daysBetween(disc, sign) < 10) no('簽約日要在提供加盟資訊揭露的 10 天以後（公平會規範說明第 3 點）');
    if (sign && sign > now.date) no('簽約日不能是未來');
    const name = `${meta.brand} ${short}`;
    const st = L.create({ store: name, ownerName: owner, ownerPin: a.pinHash || 'demo$-$-', sample: false }, ts);
    st.staff[0].title = type === 'fr' ? '加盟主' : '老闆';
    if (!meta.demo) st.staff[0].pinTemp = true;
    // 總部標準：每日任務和 SOP（L.create 已經放好）、標準食材和指定供應商（開幕備貨到標準量）、外送抽成
    // 正式版：照第一家直營店的食材和供應商（總部的標準）；試用照範例
    const base = meta.demo ? null : meta.stores.find((x) => x.type === 'direct' && states[x.id]);
    st.ing = (base ? states[base.id].ing : OS.SEED.ing).map((i) => ({ ...clone(i), stock: i.par }));
    st.seq.ing = base ? Math.max(st.ing.length, states[base.id].seq.ing || 0) : st.ing.length;
    if (base) {
      st.tasks = states[base.id].tasks.filter((t) => !t.date).map((t) => clone(t));
      st.seq.task = Math.max(st.seq.task || 0, states[base.id].seq.task || 0);
    }
    if (type === 'fr') st.fin.roy = C.royOf(meta.policy);
    if (meta.lib) C.initStore(st, meta); // 總部版本的 SOP 和菜單
    L.hqNote(st, ts, `歡迎加入${meta.brand}`, '總部標準的每日任務、SOP、食材和指定供應商已經放好了。第一步：到「人員」新增員工和 PIN；第二步：到「財務」設定固定成本；第三步：每天打烊日結，數字就會回到總部。');
    meta.seq += 1;
    const id = `s${meta.seq}`;
    meta.stores.push({ id, short, name, type, owner, opened: now.date, sample: false, ...(disc ? { disc } : {}), ...(sign ? { sign } : {}), ...(type === 'fr' && a.rev5 ? { rev5: 1 } : {}) });
    states[id] = st;
    logIt(meta, now, `開設${C.TYPE[type]}店：${name}`, [`${type === 'fr' ? '加盟主' : '負責人'} ${owner}`, type === 'fr' ? (disc ? `${disc} 書面揭露加盟資訊${sign ? `、${sign} 簽約` : ''}${a.rev5 ? '、審閱期至少 5 天' : ''}` : '加盟資訊揭露日期沒登記：締約 10 天前要書面提供') : '', type === 'fr' ? `權利金 ${meta.policy.roy}%＋行銷基金 ${meta.policy.mkt}%` : '直營，不收權利金', '已套用總部標準：每日任務、SOP、菜單、標準食材與供應商'], me.name);
    return { msg: `已開設 ${short}（${C.TYPE[type]}），總部標準已套用`, changed: [id], id };
  }

  function setPolicy(meta, states, a, now, ts, me) {
    const n = (x, lo, hi, label) => { const v = Number(x); if (x === '' || x == null || !Number.isFinite(v) || v < lo || v > hi) no(`${label}要在 ${lo}–${hi} 之間`); return Math.round(v * 10) / 10; };
    const sh = a.share || {};
    const t = a.th || {};
    const p = {
      roy: n(a.roy, 0, 15, '權利金（%）'),
      mkt: n(a.mkt, 0, 5, '行銷基金（%）'),
      share: { cost: !!sh.cost, cmp: !!sh.cmp, net: !!sh.net },
      th: Object.fromEntries(Object.entries(C.TH).map(([k, x]) => [k, n(t[k], x.lo, x.max, `${x.label}標準`)])),
    };
    meta.policy = p;
    const fr = meta.stores.filter((s) => s.type === 'fr');
    fr.forEach((s) => { const st = states[s.id]; st.fin.roy = C.royOf(p); st.rev = (st.rev || 0) + 1; });
    logIt(meta, now, '修改總部標準', [`權利金 ${p.roy}%、行銷基金 ${p.mkt}%（${fr.length} 家加盟店從這個月起算）`, `分享：${Object.keys(C.SHARE).filter((k) => p.share[k]).map((k) => C.SHARE[k]).join('、') || '只有營收'}`], me.name);
    return { msg: '總部標準已儲存', changed: fr.map((s) => s.id) };
  }

  // 督導發的公告只到他負責的門市
  function hqNote(meta, states, a, now, ts, me) {
    const title = plain(a.title, 30);
    if (!title) no('請填公告標題');
    const ids = C.scope(meta, me);
    const list = meta.stores.filter((s) => ids.includes(s.id));
    list.forEach((s) => L.hqNote(states[s.id], ts, title, a.body));
    logIt(meta, now, '發布總部公告', [title, list.length === meta.stores.length ? `${list.length} 家門市全體` : list.map((s) => s.short).join('、')], me.name);
    return { msg: `已發布到 ${list.length} 家門市`, changed: list.map((s) => s.id) };
  }

  const ACTS = { hqOpenStore: openStore, hqPolicy: setPolicy, hqNote };
  // mid：哪一位總部人員在做（試用預設總部管理）；權限照角色（C.HPERM）
  C.act = function act(meta, states, type, arg, ts, mid) {
    const fn = ACTS[type] || (C.OPS && C.OPS[type]);
    if (!fn) no('總部沒有這個動作');
    const me = C.member(meta, mid);
    if (!me) no('請重新登入');
    const perm = C.HPERM[type];
    if (perm && !perm.includes(me.role)) no(`${C.HROLE[me.role]}不能做這件事`);
    const now = L.clock(ts);
    const r = fn(meta, states, arg || {}, now, ts, me);
    meta.rev = (meta.rev || 0) + 1;
    return r;
  };
})(typeof window !== 'undefined' ? window : globalThis);
