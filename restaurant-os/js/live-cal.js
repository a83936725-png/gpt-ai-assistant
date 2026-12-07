/* 行事曆：把系統裡有日期的事排成月曆，加上餐廳老闆、店長每週／每月／每季／每年固定要做的事。
   系統裡的事：班、請假、問卷截止、班表自動發布、叫貨到貨、客訴期限、行銷活動、總部對帳單、巡店改善。
   固定事項：報稅、勞健保、消防檢修、衛生講習、盤點、看報表……（L.CAL_RT；遇假日順延的照主管機關公告）。
   L.cal(st, D, ym) → 這個月每一天的事；L.ics(st, D) → 手機行事曆檔（.ics）；動作 calDone 把固定事項打勾。
   每一件事都點得開（數字說明 'cal'）：日期怎麼來的、要做什麼、到哪一頁做。 */
(function (root) {
  const OS = root.OS;
  const L = OS.live;
  const { hm, money } = OS;
  const pad = (n) => String(n).padStart(2, '0');
  const no = (msg) => { throw new L.Oops(msg); };

  // 類別：[名稱, 分組]；分組用在篩選和顏色
  L.CAL_KIND = {
    shift: ['班', 'sched'], leave: ['請假', 'sched'], sv: ['問卷截止', 'sched'], pub: ['班表發布', 'sched'],
    po: ['到貨', 'ops'], cmp: ['客訴期限', 'ops'], fix: ['巡店改善', 'ops'],
    mkt: ['行銷活動', 'mkt'], bill: ['總部對帳單', 'rt'], rt: ['固定事項', 'rt'],
  };
  L.CAL_GROUP = { sched: '排班', ops: '營運', mkt: '行銷', rt: '固定事項' };
  L.CAL_AREA = { money: '錢和稅', law: '法規安全', people: '人', ops: '營運', plan: '計畫' };
  L.CAL_WHO = { o: '老闆', m: '店長', om: '老闆或店長' };

  /* 固定事項。r：w 每週（wd 0＝週一）｜m 每月（d：幾號，-1＝月底；ms：只有這些月份）｜y 每年（m 月 d 日）
     who：o 老闆、m 店長、om 兩個都看得到（誰做都可以）；go：到哪一頁做 */
  L.CAL_RT = [
    // 每週
    { id: 'wk-num', t: '看上週營收、單數、客單價', who: 'om', area: 'money', go: 'sales', r: { k: 'w', wd: 0 },
      why: '一週看一次，比月底才發現少賺好調整。', how: ['報表頁看上週每天的單數和營收', '和前一週比，差超過一成的那天找原因（天氣、活動、缺人、缺貨）', '原因寫在日結備註，月底看報表時用得到'] },
    { id: 'wk-cmp', t: '這週的客訴和評論都回了', who: 'm', area: 'ops', go: 'cmp', r: { k: 'w', wd: 4 },
      why: '客訴和負評放著不回，影響的是之後的客人。', how: ['客訴頁看還沒結案的，期限快到的先處理', '評論頁看還沒回的 Google 評論', '同樣的問題出現兩次以上，補進 SOP（知識中心）'] },
    // 每月
    { id: 'mo-pay', t: '結上個月工時、算薪資', who: 'om', area: 'people', go: 'team', r: { k: 'm', d: 1 },
      why: '打卡、請假、加班都在系統裡，月初結一次，發薪才不會漏算。', how: ['人員頁看每個人上個月的工時和薪資', '打卡有漏的先補登，再對一次', '加班和國定假日上班照勞基法加給'] },
    { id: 'mo-pl', t: '看上個月損益', who: 'o', area: 'money', go: 'finance', r: { k: 'm', d: 5 },
      why: '每月看一次營收、食材、人事、房租和淨利，知道錢花到哪裡。', how: ['財務頁切到上個月', '看食材成本率、人力成本率有沒有比上上個月高', '變最多的一項找原因，寫下這個月要調整的一件事'] },
    { id: 'mo-wht', t: '繳扣繳稅款（上個月有扣繳才要）', who: 'o', area: 'law', r: { k: 'm', d: 10 },
      why: '上個月付薪資、租金、勞務報酬有扣繳稅款，要在每月 10 日前繳。逾期有滯納金和罰鍰。', how: ['和記帳士確認上個月有沒有扣繳', '有的話照繳款書繳', '繳款證明存檔'] },
    { id: 'mo-sup', t: '和廠商對帳', who: 'm', area: 'money', go: 'stock', r: { k: 'm', d: 25 },
      why: '付款前先對帳，避免付錯或重複付。', how: ['收齊廠商的對帳單', '和叫貨單、驗收的實收數量逐筆比對', '單價變了要問清楚，退貨和短少要扣'] },
    { id: 'mo-count', t: '月底盤點庫存', who: 'm', area: 'ops', go: 'stock', r: { k: 'm', d: -1 },
      why: '帳上庫存和實際對不上，食材成本和損益就不準。', how: ['打烊後到庫存頁按「盤點」', '兩人一組，一人點一人記', '差異大的品項複查，原因寫在備註'] },
    { id: 'mo-ins', t: '繳勞保、健保、勞退（上個月的）', who: 'o', area: 'law', r: { k: 'm', d: -1 },
      why: '勞保局、健保署每月寄繳款單，月底前要繳上個月的保費。逾期有滯納金，建議辦自動扣繳。', how: ['核對繳款單的人數和投保薪資', '繳款，或確認自動扣繳有扣到', '繳費證明存檔'] },
    // 單月（每兩個月一期）
    { id: 'bi-blank', t: '上傳空白未使用的發票字軌（用電子發票的店）', who: 'om', area: 'law', r: { k: 'm', d: 10, ms: [1, 3, 5, 7, 9, 11] },
      why: '電子發票每兩個月一期，沒用完的空白號碼要在次期開始 10 日內上傳到財政部電子發票平台。', how: ['到電子發票整合服務平台', '上傳上一期沒用完的空白字軌號碼', '截圖存檔'] },
    { id: 'bi-vat', t: '營業稅申報（用統一發票的店）', who: 'o', area: 'law', r: { k: 'm', d: 15, ms: [1, 3, 5, 7, 9, 11] },
      why: '每兩個月一期，單月 15 日前申報前兩個月的營業稅。免用統一發票的小店由國稅局查定，不用自己申報。', how: ['記帳士整理前兩個月的銷項、進項', '確認應納稅額後繳款', '申報書和繳款書存檔'] },
    // 每季
    { id: 'q-equip', t: '設備保養：冰箱、冷凍庫、製冰機、排油煙機', who: 'm', area: 'ops', r: { k: 'm', d: 15, ms: [3, 6, 9, 12] },
      why: '設備壞在尖峰時損失最大；排油煙機和管道積油也是火災的主因。', how: ['量冰箱 7°C 以下、冷凍庫 -18°C 以下', '排油煙機濾網、管道請廠商清洗', '保養紀錄留著，壞掉時比較好求償'] },
    { id: 'q-due', t: '檢查合約、保險、證照到期日', who: 'o', area: 'law', r: { k: 'm', d: 20, ms: [1, 4, 7, 10] },
      why: '房租約、保險、證照過期才發現，會影響營業，也來不及談條件。', how: ['整理一張到期表：項目、到期日', '三個月內到期的提早聯絡', '房租約至少提前三個月談'] },
    { id: 'q-price', t: '價格與成本檢查（菜單分析）', who: 'o', area: 'money', go: 'sales', r: { k: 'm', d: 28, ms: [3, 6, 9, 12] },
      why: '食材和人力成本一直在變，售價太久沒調，毛利會慢慢被吃掉。', how: ['報表頁看菜單分析：每道菜的成本和毛利', '進價變了先改食材進價，毛利會重算', '決定調價、換規格或換廠商'] },
    // 每半年
    { id: 'h-fire', t: '消防安全設備檢修申報', who: 'o', area: 'law', r: { k: 'm', d: -1, ms: [5, 11] },
      why: '餐廳屬於甲類場所，每半年要請消防設備師檢修並申報一次，期限是 5 月底和 11 月底。', how: ['提早一個月約消防設備師', '檢修後向消防局申報', '逃生通道不能堆貨，滅火器看壓力和期限'] },
    // 每年
    { id: 'y-wage', t: '新年度基本工資生效：檢查時薪和投保薪資', who: 'o', area: 'law', go: 'team', r: { k: 'y', m: 1, d: 1 },
      why: '基本工資通常 1 月 1 日調整。時薪、月薪和勞健保投保薪資低於新標準的都要調。', how: ['人員頁看每個人的時薪', '低於新標準的改掉', '投保薪資一起調整'] },
    { id: 'y-bonus', t: '決定年終獎金和尾牙', who: 'o', area: 'people', r: { k: 'y', m: 1, d: 10 },
      why: '年終和尾牙要提早決定，現金才有時間準備。', how: ['看全年淨利和現金', '決定發放方式和總額', '年終金額記進這個月的支出'] },
    { id: 'y-wh', t: '扣繳憑單申報', who: 'o', area: 'law', r: { k: 'y', m: 1, d: 31 },
      why: '每年 1 月申報前一年發給員工、房東的所得和扣繳。逾期或漏報會被罰。', how: ['記帳士整理全年薪資、租金', '核對名單和金額', '1 月底前申報'] },
    { id: 'y-whs', t: '寄扣繳憑單給員工', who: 'o', area: 'law', r: { k: 'y', m: 2, d: 10 },
      why: '員工報個人所得稅要用，2 月 10 日前要給。', how: ['下載扣繳憑單', '寄給每位員工（電子的也可以）', '記下寄出日期'] },
    { id: 'y-labor', t: '勞動條件自我檢查', who: 'o', area: 'law', go: 'schedule', r: { k: 'y', m: 3, d: 31 },
      why: '先用勞動部的自主檢查表看一次，勞檢來時不慌。', how: ['對照契約、工時、加班費、例休假、特休、工資清冊', '排班頁的勞基法檢查有沒有紅框', '不符合的列出來改'] },
    { id: 'y-health', t: '安排員工年度健康檢查', who: 'm', area: 'law', go: 'team', r: { k: 'y', m: 4, d: 30 },
      why: '餐飲從業人員每年要健康檢查一次；新進人員要先檢查合格才能上工。', how: ['列出今年還沒檢查的人', '約醫院或診所', '報告影本存檔'] },
    { id: 'y-cit', t: '營利事業所得稅結算申報', who: 'o', area: 'law', go: 'finance', r: { k: 'y', m: 5, d: 31 },
      why: '每年 5 月申報去年的營所稅，是一年最大的一筆稅。', how: ['4 月先和記帳士看去年損益', '確認稅額，放進 5 月的現金', '5 月底前申報繳納'] },
    { id: 'y-food', t: '確認食品業者登錄資料（非登不可）', who: 'o', area: 'law', r: { k: 'y', m: 7, d: 31 },
      why: '完成食品業者登錄的店，每年要確認一次登錄內容；月份照衛生局通知。', how: ['登入食品藥物業者登錄平台', '地址、負責人、營業項目有變的更新', '確認後截圖存檔'] },
    { id: 'y-prepay', t: '營所稅暫繳', who: 'o', area: 'law', r: { k: 'y', m: 9, d: 30 },
      why: '9 月要先暫繳今年一部分的營所稅，8 月就要預留現金。', how: ['記帳士試算暫繳金額', '確認後繳納', '繳款書存檔'] },
    { id: 'y-train', t: '持證廚師衛生講習（每年 8 小時）', who: 'm', area: 'law', r: { k: 'y', m: 10, d: 31 },
      why: '持有烹調技術士證的人，每年至少要上 8 小時衛生講習。', how: ['列出持證的人和今年已上的時數', '不夠的報名衛生局認可的講習', '證明影本存檔'] },
    { id: 'y-cover', t: '年度保險續保：火險、公共意外責任險', who: 'o', area: 'law', r: { k: 'y', m: 10, d: 31 },
      why: '有客人進出的店，公共意外責任險特別重要；裝潢、設備變多了保額要跟著調。', how: ['列出所有保單、保額、到期日', '請業務報價或比價', '續保後更新到期表'] },
    { id: 'y-plan', t: '排明年檔期、連假、尾牙', who: 'o', area: 'plan', go: 'mkt', r: { k: 'y', m: 11, d: 30 },
      why: '明年的活動、連假、旺季淡季先排好，人力和預算才好安排。', how: ['標出國定假日和連假', '決定要做的節慶活動', '大事排進行事曆，告訴店長'] },
    { id: 'y-budget', t: '明年營收目標和預算', who: 'o', area: 'plan', go: 'finance', r: { k: 'y', m: 12, d: 20 },
      why: '有目標和預算，明年每個月才知道做得好不好。', how: ['看今年每月營收、食材、人事', '訂明年每月的營收目標', '主要費用訂預算'] },
    { id: 'y-stock', t: '年度盤點', who: 'm', area: 'ops', go: 'stock', r: { k: 'y', m: 12, d: 31 },
      why: '年底盤點是報稅和算成本的依據。', how: ['公告盤點時間', '全部食材、物料、設備清點', '過期和報廢的另外列，結果給記帳士'] },
  ];
  L.calRtOf = (id) => L.CAL_RT.find((x) => x.id === id) || null;

  const lastDay = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
  L.calLast = lastDay;
  // 規則用說的
  L.calRule = (r) => {
    const dd = (d) => (d === -1 ? '月底' : `${d} 日`);
    if (r.k === 'w') return `每週${OS.WEEK[r.wd]}`;
    if (r.k === 'y') return `每年 ${r.m}/${r.d}`;
    if (!r.ms) return `每月 ${dd(r.d)}`;
    const ms = r.ms.join('、');
    if (r.ms.length === 6) return `單月（${ms} 月）${dd(r.d)}`;
    if (r.ms.length === 4) return `每季（${ms} 月）${dd(r.d)}`;
    return `每半年（${ms} 月）${dd(r.d)}`;
  };
  // 這一天是不是這個固定事項的日子
  L.calRtOn = (r, date) => {
    const m = +date.slice(5, 7);
    const d = +date.slice(8, 10);
    if (r.k === 'w') return L.dowOf(date) === r.wd;
    if (r.k === 'y') return m === r.m && d === r.d;
    if (r.ms && !r.ms.includes(m)) return false;
    return r.d === -1 ? d === lastDay(date.slice(0, 7)) : d === r.d;
  };
  // 某一天以後（含）下一次的日子
  L.calRtNext = (r, date) => {
    for (let k = 0; k < 400; k += 1) { const x = L.addDays(date, k); if (L.calRtOn(r, x)) return x; }
    return null;
  };
  // 這個角色看得到的固定事項
  // 店裡沒有在職的店長時，店長的事也排給老闆
  L.calHasMgr = (st) => L.active(st).some((s) => s.role === 'manager');
  L.calRtFor = (st, role) => {
    if (role === 'manager') return L.CAL_RT.filter((x) => x.who.includes('m'));
    if (role !== 'owner') return [];
    return L.calHasMgr(st) ? L.CAL_RT.filter((x) => x.who.includes('o')) : L.CAL_RT.slice();
  };

  // 打勾紀錄：st.calDone['固定事項id|日期'] = { by, date, t }
  const doneKey = (id, date) => `${id}|${date}`;
  L.calDoneOf = (st, id, date) => (st.calDone && st.calDone[doneKey(id, date)]) || null;

  /* ---------- 一段日期裡的事 ---------- */
  const nameOf = (st, id) => { const s = L.staffOf(st, id); return s ? s.name : '（已離職）'; };
  const ev = (kind, date, ref, o) => ({ id: `${kind}|${date}|${ref}`, kind, grp: L.CAL_KIND[kind][1], date, t: null, ...o });
  L.calRange = function calRange(st, D, from, to) {
    const me = D.me;
    const mgr = D.mgr;
    const now = D.now;
    const out = [];
    const inR = (d) => d >= from && d <= to;
    // 班：員工看自己的；店長、老闆每天一筆（幾個人、幾小時）
    const shifts = st.shifts.filter((x) => inR(x.date) && (mgr || (!x.draft && x.sid === me.id)));
    if (mgr) {
      const by = {};
      shifts.forEach((x) => { (by[x.date] = by[x.date] || []).push(x); });
      Object.keys(by).forEach((date) => {
        const list = by[date].sort((a, b) => a.s - b.s);
        const ppl = new Set(list.map((x) => x.sid)).size;
        const hrs = Math.round(OS.sum(list, (x) => OS.workH(x)) * 10) / 10;
        const draft = list.some((x) => x.draft);
        const mine = list.filter((x) => x.sid === me.id && !x.draft);
        out.push(ev('shift', date, '', {
          t: list[0].s, title: `${ppl} 人上班`, short: `班 ${ppl} 人`, sub: `共 ${hrs} 小時${draft ? '・有草稿' : ''}${mine.length ? `・你 ${mine.map((x) => `${hm(x.s)}–${hm(x.e)}`).join('、')}` : ''}`,
          go: 'schedule', list: list.map((x) => x.id), ppl, hrs, draft, mine: mine.length > 0,
        }));
      });
    } else {
      shifts.sort((a, b) => a.date.localeCompare(b.date) || a.s - b.s).forEach((x) => out.push(ev('shift', x.date, x.id, {
        t: x.s, t2: x.e, title: `${hm(x.s)}–${hm(x.e)} 上班`, short: `${hm(x.s)} 班`, sub: OS.workH(x) ? `有薪 ${OS.workH(x)} 小時` : '', go: 'schedule', sid: x.sid, mine: true,
      })));
    }
    // 請假：員工看自己的；店長看全部（沒准的不放）
    st.leaves.filter((l) => inR(l.date) && l.st !== 'no' && (mgr || l.sid === me.id)).forEach((l) => out.push(ev('leave', l.date, l.id, {
      title: `${nameOf(st, l.sid)} 請假${l.st === 'pending' ? '（待核准）' : ''}`, short: `${nameOf(st, l.sid)} 假`, sub: l.why || '', go: 'schedule', lvl: l.st === 'pending' && mgr ? 'mid' : '', mine: l.sid === me.id,
    })));
    // 問卷截止：有發的問卷
    Object.keys(st.survey || {}).forEach((mon) => {
      const sv = st.survey[mon];
      if (!sv || !inR(sv.due)) return;
      const k = L.svStat(st, now, mon);
      const mine = !mgr && k && k.crew.some((s) => s.id === me.id);
      if (!mgr && !mine) return;
      const doneMe = mine && sv.ans[me.id];
      out.push(ev('sv', sv.due, mon, {
        title: `下週可上班時間問卷截止（${L.md(mon)} 那週）`, short: '問卷截止',
        sub: mgr ? `已填 ${k.done.length}/${k.crew.length} 人` : doneMe ? '你已經填了' : '你還沒填', go: 'schedule', mon,
        lvl: (mgr ? k.left.length : !doneMe) && sv.due >= now.date ? 'mid' : '', mine: !!mine,
      }));
    });
    // 班表自動發布：下一次
    const nx = L.schedNext ? L.schedNext(st, now) : null;
    if (nx && inR(nx.date)) {
      out.push(ev('pub', nx.date, '', { t: nx.t, title: '下週班表自動發布', short: '班表發布', sub: `${hm(nx.t)}・通知全員${mgr ? '；有勞基法違規就不發布，先通知店長' : ''}`, go: 'schedule' }));
    }
    if (mgr) {
      // 叫貨：還沒到的，照預計到貨時間；同一天的合成一筆
      const pos = {};
      st.pos.filter((p) => p.st === 'sent').forEach((p) => {
        const at = L.fromAbs(L.absMin(p.date, p.eta == null ? p.at : p.eta));
        if (inR(at.date)) (pos[at.date] = pos[at.date] || []).push({ p, at });
      });
      Object.keys(pos).forEach((date) => {
        const list = pos[date].sort((x, y) => x.at.t - y.at.t);
        const nameOfIng = (p) => (st.ing.find((x) => x.id === p.iid) || { name: '（已刪除的食材）' }).name;
        const late = list.filter((x) => L.absMin(date, x.at.t) < L.absMin(now.date, now.min));
        // 跨過半夜才到的（例如打烊叫的貨）不寫幾點，跟庫存頁「預計明天到」一樣
        const timed = list.filter((x) => x.at.date === x.p.date);
        out.push(ev('po', date, '', {
          t: timed.length ? timed[0].at.t : null, title: `${list.length} 張叫貨單到貨`, short: `到貨 ${list.length}`,
          sub: `${list.slice(0, 4).map((x) => nameOfIng(x.p)).join('、')}${list.length > 4 ? ` 等 ${list.length} 樣` : ''}${late.length ? `・${late.length} 張已過預計時間` : ''}`,
          go: 'stock', lvl: late.length ? 'mid' : '', pos: list.map((x) => x.p.id),
        }));
      });
      // 行銷活動：開始、結束
      (st.camps || []).forEach((cp) => {
        if (inR(cp.from)) out.push(ev('mkt', cp.from, `${cp.id}:a`, { title: `活動開始：${cp.name}`, short: cp.name, sub: `${cp.to ? `到 ${L.md(cp.to)}` : '還沒設結束日'}${cp.cost ? `・花費 ${money(cp.cost)}` : ''}`, go: 'mkt', camp: cp.id }));
        if (cp.to && cp.to !== cp.from && inR(cp.to)) out.push(ev('mkt', cp.to, `${cp.id}:z`, { title: `活動結束：${cp.name}`, short: `${cp.name}結束`, sub: `${L.md(cp.from)} 起`, go: 'mkt', camp: cp.id }));
      });
    }
    // 客訴期限：還沒結案的（員工只看自己登記和交給自己的）
    ((D.cmp && D.cmp.open) || []).forEach((c) => {
      const due = L.fromAbs(c.dueAt);
      if (!inR(due.date) || (!mgr && c.to !== me.id)) return;
      out.push(ev('cmp', due.date, c.id, {
        t: due.t, title: `客訴要結案：${L.CMP_CAT[c.cat] || ''}`, short: '客訴期限', sub: `${L.CMP_LVL[c.lvl] || ''}・負責 ${nameOf(st, c.to)}${c.over ? '・已逾期' : ''}`, go: 'cmp', lvl: c.over ? 'high' : 'mid', mine: c.to === me.id,
      }));
    });
    // 加盟店：對帳單付款期限（老闆）、巡店改善期限（店長以上）
    if (D.hq) {
      D.hq.bills.filter((b) => b.st !== 'paid' && inR(b.due)).forEach((b) => out.push(ev('bill', b.due, b.id, {
        title: `付總部 ${+b.mon.slice(5)} 月對帳單`, short: '付對帳單', sub: `還要付 ${money(b.left)}・${b.label}`, go: 'finance', lvl: b.over ? 'high' : 'mid',
      })));
      if (D.rank >= 2) D.hq.fixes.filter((f) => inR(f.due)).forEach((f) => out.push(ev('fix', f.due, `${f.aid}:${f.item}`, {
        title: `巡店改善回報：${f.text}`, short: '巡店改善', sub: `${L.md(f.adate)} 巡店・${f.by}${f.over ? '・已逾期' : ''}`, go: 'today', lvl: f.over ? 'high' : 'mid', fixRef: `${f.aid}|${f.item}`,
      })));
    }
    // 固定事項
    const rts = L.calRtFor(st, me.role);
    if (rts.length) {
      for (let d = from; d <= to; d = L.addDays(d, 1)) {
        rts.forEach((x) => {
          if (!L.calRtOn(x.r, d)) return;
          const done = L.calDoneOf(st, x.id, d);
          out.push(ev('rt', d, x.id, {
            title: x.t, short: x.t, sub: `${L.calRule(x.r)}・${L.CAL_AREA[x.area]}・${L.CAL_WHO[x.who]}${done ? `・${nameOf(st, done.by)} ${L.md(done.date)} 完成` : ''}`,
            go: x.go || '', rt: x.id, done: !!done, lvl: !done && d < now.date && d >= L.addDays(now.date, -30) ? 'mid' : '',
          }));
        });
      }
    }
    const ord = Object.keys(L.CAL_KIND);
    return out.sort((a, b) => a.date.localeCompare(b.date) || (a.t == null ? 1e4 : a.t) - (b.t == null ? 1e4 : b.t) || ord.indexOf(a.kind) - ord.indexOf(b.kind));
  };

  /* ---------- 一個月（月曆用：週一開始，前後補滿一週） ---------- */
  L.cal = function cal(st, D, ym) {
    const first = `${ym}-01`;
    const last = `${ym}-${pad(lastDay(ym))}`;
    const g0 = L.monday(first);
    const g1 = L.addDays(L.monday(last), 6);
    const all = L.calRange(st, D, g0, g1);
    const days = [];
    for (let d = g0; d <= g1; d = L.addDays(d, 1)) days.push({ date: d, out: d.slice(0, 7) !== ym, today: d === D.now.date, ev: all.filter((x) => x.date === d) });
    const ev = all.filter((x) => x.date.slice(0, 7) === ym);
    return { ym, first, last, days, ev };
  };
  L.calMonAdd = (ym, n) => { const [y, m] = ym.split('-').map(Number); const k = y * 12 + (m - 1) + n; return `${Math.floor(k / 12)}-${pad((k % 12) + 1)}`; };
  // 用 id 找回一件事（id ＝ 類別|日期|編號）
  L.calFind = (st, D, id) => {
    const [, date] = String(id).split('|');
    if (!L.isDate(date)) return null;
    return L.calRange(st, D, date, date).find((x) => x.id === id) || null;
  };
  // 摘要：今天、接下來 7 天、這個月；逾期還沒打勾的固定事項（30 天內）
  L.calSum = (st, D, ym) => {
    const today = D.now.date;
    const wk = L.calRange(st, D, today, L.addDays(today, 6));
    const late = L.calRange(st, D, L.addDays(today, -30), L.addDays(today, -1)).filter((x) => x.kind === 'rt' && !x.done);
    const M = L.cal(st, D, ym || today.slice(0, 7));
    return { today: wk.filter((x) => x.date === today), week: wk, late, mon: M.ev, ym: M.ym };
  };

  /* ---------- 打勾：固定事項做完了 ---------- */
  L.def('calDone', 'manager', (st, a, c) => {
    const x = L.calRtOf(a.id) || no('找不到這個固定事項');
    const date = a.date;
    if (!L.isDate(date) || !L.calRtOn(x.r, date)) no('這一天沒有這件事');
    const role = (L.staffOf(st, c.me) || {}).role;
    if (!L.calRtFor(st, role).includes(x)) no(`這件事是${L.CAL_WHO[x.who]}的`);
    if (date > L.addDays(c.now.date, 31) || date < L.addDays(c.now.date, -400)) no('只能勾一個月內到一年前的');
    st.calDone = st.calDone || {};
    const k = doneKey(x.id, date);
    if (a.undo) {
      if (!st.calDone[k]) return '本來就還沒完成';
      delete st.calDone[k];
      L.logIt(st, c.now, c.who.name, `${c.who.name} 把「${x.t}」改回還沒完成`, [`${L.dayLabel(date)}`]);
      return `「${x.t}」改回還沒完成`;
    }
    if (st.calDone[k]) return `「${x.t}」已經完成了`;
    st.calDone[k] = { by: c.me, date: c.now.date, t: c.now.min };
    // 只留一年多的紀錄
    const cut = L.addDays(c.now.date, -400);
    Object.keys(st.calDone).forEach((y) => { if (y.split('|')[1] < cut) delete st.calDone[y]; });
    L.logIt(st, c.now, c.who.name, `${c.who.name} 完成「${x.t}」`, [`${L.dayLabel(date)}（${L.calRule(x.r)}）`]);
    return `「${x.t}」完成，已打勾`;
  });

  /* ---------- 手機行事曆檔（.ics，iPhone、Android、Google 日曆都能匯入） ----------
     接下來 62 天系統裡的事（班只放自己的）＋固定事項（重複的行程，手機會一直往後排）。
     時間一律換成 UTC（台灣沒有夏令時間，-8 小時）；同一件事的 UID 固定，重新匯入會更新而不是多一筆。 */
  const icsEsc = (s) => String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  const bytes = (ch) => { const c = ch.codePointAt(0); return c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4; };
  // 每行最多 75 個位元組（中文一個字 3 個），超過的折到下一行、開頭空一格
  const fold = (line) => {
    const out = [];
    let cur = '';
    let n = 0;
    Array.from(line).forEach((ch) => {
      const b = bytes(ch);
      if (n + b > (out.length ? 74 : 75)) { out.push(cur); cur = ''; n = 0; }
      cur += ch;
      n += b;
    });
    out.push(cur);
    return out.join('\r\n ');
  };
  L.icsFold = fold;
  const ymd = (date) => date.replace(/-/g, '');
  const utc = (date, t) => { const x = L.fromAbs(L.absMin(date, t) - 8 * 60); return `${ymd(x.date)}T${pad(Math.floor(x.t / 60))}${pad(x.t % 60)}00Z`; };
  const BYDAY = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
  L.icsRule = (r) => {
    if (r.k === 'w') return `FREQ=WEEKLY;BYDAY=${BYDAY[r.wd]}`;
    if (r.k === 'y') return `FREQ=YEARLY;BYMONTH=${r.m};BYMONTHDAY=${r.d}`;
    if (r.ms) return `FREQ=YEARLY;BYMONTH=${r.ms.join(',')};BYMONTHDAY=${r.d}`;
    return `FREQ=MONTHLY;BYMONTHDAY=${r.d}`;
  };
  L.ICS_DAYS = 62;
  L.ics = function ics(st, D) {
    const now = D.now;
    const stamp = utc(now.date, now.min);
    const uidOf = (s) => `${String(s).replace(/[^0-9A-Za-z-]/g, '-')}@restaurant-os`;
    const store = st.store.name;
    const L0 = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//restaurant-os//calendar//ZH-TW', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
      `X-WR-CALNAME:${icsEsc(`${store}・${D.me.name}`)}`, 'X-WR-TIMEZONE:Asia/Taipei'];
    const body = [];
    let n = 0;
    const add = (o) => {
      if (!o.rule) n += 1;
      body.push('BEGIN:VEVENT', `UID:${uidOf(o.uid)}`, `DTSTAMP:${stamp}`, ...o.when, `SUMMARY:${icsEsc(o.sum)}`);
      if (o.desc) body.push(`DESCRIPTION:${icsEsc(o.desc)}`);
      if (o.rule) body.push(`RRULE:${o.rule}`);
      body.push('END:VEVENT');
    };
    const allDay = (date) => [`DTSTART;VALUE=DATE:${ymd(date)}`, `DTEND;VALUE=DATE:${ymd(L.addDays(date, 1))}`];
    const list = L.calRange(st, D, now.date, L.addDays(now.date, L.ICS_DAYS)).filter((x) => x.kind !== 'rt' && x.kind !== 'po' && (x.kind !== 'shift' || x.mine));
    list.forEach((x) => {
      if (x.kind === 'shift' && x.t2 != null) {
        add({ uid: `shift-${x.id.split('|')[2]}`, when: [`DTSTART:${utc(x.date, x.t)}`, `DTEND:${utc(x.date, x.t2)}`], sum: `${store} 上班`, desc: x.sub });
      } else if (x.kind === 'shift') {
        // 店長、老闆自己的班：從那天的班裡找出自己的
        st.shifts.filter((s) => x.list.includes(s.id) && s.sid === D.me.id && !s.draft).forEach((s) => add({ uid: `shift-${s.id}`, when: [`DTSTART:${utc(s.date, s.s)}`, `DTEND:${utc(s.date, s.e)}`], sum: `${store} 上班`, desc: `有薪 ${OS.workH(s)} 小時` }));
      } else {
        add({ uid: x.id.replace(/\|/g, '-'), when: x.t != null ? [`DTSTART:${utc(x.date, x.t)}`, `DTEND:${utc(x.date, Math.min(x.t + 30, 24 * 60 - 1))}`] : allDay(x.date), sum: `${L.CAL_KIND[x.kind][0]}：${x.title}`, desc: x.sub });
      }
    });
    const rts = L.calRtFor(st, D.me.role);
    rts.forEach((x) => {
      const d0 = L.calRtNext(x.r, now.date);
      add({ uid: `rt-${x.id}`, when: allDay(d0), sum: x.t, desc: `${L.calRule(x.r)}・${L.CAL_WHO[x.who]}\n${x.why}\n${x.how.map((s, i) => `${i + 1}. ${s}`).join('\n')}`, rule: L.icsRule(x.r) });
    });
    const text = [...L0, ...body, 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
    // 檔名用英文和數字：有些手機和瀏覽器遇到中文檔名會變成「download」
    return { text, n, rt: rts.length, name: `${D.mgr ? 'calendar' : 'my-shifts'}-${ymd(now.date)}.ics` };
  };

  /* ---------- 數字說明（瀏覽器才有；伺服器只載入上面的引擎） ---------- */
  if (!L.whyDef) return;
  const def = L.whyDef;
  const ref = L.whyRef;
  const kindWhy = {
    shift: '班表發布後才會出現在員工的行事曆；店長看得到草稿。',
    leave: '核准後當天的班會自動移除；待核准的店長要記得處理。',
    sv: '截止那天 10:00 系統提醒還沒填的人，晚上照問卷排好下週草稿。',
    pub: '時間到了（之後第一次有人打開系統時）就發布下週班表、通知全員。',
    po: '照叫貨時填的廠商送貨時間算；到了要在庫存頁驗收，實收數量會進庫存。',
    cmp: () => `客訴期限照嚴重程度：${Object.entries(L.CMP_DUE).map(([k, m]) => `${L.CMP_LVL[k]} ${m / 60} 小時`).join('、')}內要結案。`,
    mkt: '活動成效跟開始前 4 週同一個星期幾比單數和營收。',
    bill: () => `總部每月 1 日開立上個月的對帳單，次月 ${L.chain.BILL_DUE} 日前付款。`,
    fix: () => `巡店不合格的項目，店長要在 ${L.chain.AUDIT_FIX_DAYS} 天內回報改善。`,
  };
  def('cal', 1, (st, D, a) => {
    const [kind, date, id] = String(a).split('|');
    // 固定事項一覽：rt||id（沒有日期）→ 看下一次
    if (kind === 'rt' && !date) {
      const x = L.calRtOf(id);
      if (!x || !L.calRtFor(st, D.me.role).includes(x)) return null;
      const nx = L.calRtNext(x.r, D.now.date);
      const done = L.calDoneOf(st, x.id, nx);
      return {
        title: x.t, value: L.calRule(x.r),
        calc: [`${L.calRule(x.r)}・${L.CAL_AREA[x.area]}・${L.CAL_WHO[x.who]}`, `下一次：${L.dayLabel(nx)}${done ? '（已完成）' : ''}`, ...x.how.map((s, i) => `${i + 1}. ${s}`)],
        from: [], to: [], why: [x.why, '遇到假日，期限照主管機關公告順延；各縣市的規定以主管機關最新公告為準。'], todo: [],
      };
    }
    const e = L.calFind(st, D, a);
    if (!e) return null;
    const head = `${L.dayLabel(e.date)}${e.t != null ? ` ${hm(e.t)}${e.t2 != null ? `–${hm(e.t2)}` : ''}` : ''}`;
    if (e.kind === 'rt') {
      const x = L.calRtOf(e.rt);
      const done = L.calDoneOf(st, x.id, e.date);
      return {
        title: x.t, value: L.dayLabel(e.date),
        calc: [`${L.calRule(x.r)} → ${L.dayLabel(e.date)}`, `${L.CAL_AREA[x.area]}・${L.CAL_WHO[x.who]}`, done ? `${nameOf(st, done.by)} ${L.md(done.date)} ${hm(done.t)} 打勾完成` : e.date < D.now.date ? '日子過了，還沒打勾' : '還沒到／還沒做', ...x.how.map((s, i) => `${i + 1}. ${s}`)],
        from: [], to: [], why: [x.why, '遇到假日，期限照主管機關公告順延；各縣市的規定以主管機關最新公告為準。'], todo: [],
      };
    }
    const from = [];
    if (e.kind === 'shift' && e.sid) from.push(ref('shift', e.id.split('|')[2], `${L.md(e.date)} 的班`, ''));
    if (e.kind === 'shift' && e.list) st.shifts.filter((s) => e.list.includes(s.id)).sort((p, q) => p.s - q.s).forEach((s) => from.push(ref('shift', s.id, `${nameOf(st, s.sid)} ${hm(s.s)}–${hm(s.e)}${s.draft ? '（草稿）' : ''}`, '')));
    if (e.kind === 'leave') from.push(ref('leave', e.id.split('|')[2], '請假', ''));
    if (e.kind === 'sv') from.push(ref(D.mgr ? 'svDone' : 'svMe', e.mon, '問卷填了沒', ''));
    if (e.kind === 'pub') from.push(ref('schedAuto', '', '每週自動發布', ''));
    if (e.kind === 'po') e.pos.forEach((id) => { const p = st.pos.find((x) => x.id === id); const i = st.ing.find((x) => x.id === p.iid); from.push(ref('po', id, `${id} ${i ? i.name : ''}`, '')); });
    if (e.kind === 'cmp') from.push(ref('cmpItem', e.id.split('|')[2], '這筆客訴', ''));
    if (e.kind === 'mkt') from.push(ref('camp', e.camp, '活動成效', ''));
    if (e.kind === 'bill') from.push(ref('bill', e.id.split('|')[2], '對帳單', ''));
    if (e.kind === 'fix') from.push(ref('fix', e.fixRef, '改善事項', ''));
    return {
      title: `${L.CAL_KIND[e.kind][0]}：${e.title}`, value: head,
      calc: [head, e.sub].filter(Boolean),
      from, to: [], why: [typeof kindWhy[e.kind] === 'function' ? kindWhy[e.kind]() : kindWhy[e.kind]].filter(Boolean), todo: [],
    };
  });
  // 摘要（行事曆頁上方）：today 今天｜week 接下來 7 天｜late 過了還沒打勾｜mon:YYYY-MM 這個月
  def('calSum', 1, (st, D, a) => {
    const ym = /^mon:\d{4}-\d{2}$/.test(a) ? a.slice(4) : null;
    const S = L.calSum(st, D, ym);
    const pick = a === 'today' ? S.today : a === 'week' ? S.week : a === 'late' ? S.late : S.mon;
    const label = a === 'today' ? '今天的事' : a === 'week' ? '接下來 7 天' : a === 'late' ? '過了還沒打勾的固定事項' : `${+S.ym.slice(5)} 月的事`;
    const cnt = {};
    pick.forEach((x) => { cnt[x.kind] = (cnt[x.kind] || 0) + 1; });
    return {
      title: label, value: `${pick.length} 件`,
      calc: [Object.keys(cnt).length ? Object.entries(cnt).map(([k, n]) => `${L.CAL_KIND[k][0]} ${n}`).join('・') : '沒有事', ...pick.slice(0, 12).map((x) => `${L.dayLabel(x.date)}${x.t != null ? ` ${hm(x.t)}` : ''}：${x.title}`), pick.length > 12 ? `還有 ${pick.length - 12} 件` : ''].filter(Boolean),
      from: pick.slice(0, 8).map((x) => ref('cal', x.id, `${L.md(x.date)} ${x.short}`, '')), to: [],
      why: [D.mgr ? '把系統裡有日期的事（班、請假、問卷、到貨、客訴、活動）和每月、每年固定要做的事（報稅、勞健保、消防、盤點）放在一起看。' : '你的班、請假、問卷截止和交給你的客訴，都排在這裡。',
        a === 'late' ? '做完了到那一天按「完成」打勾；不用做的（例如沒有扣繳）也可以打勾。' : ''].filter(Boolean),
      todo: [],
    };
  });
}(typeof window !== 'undefined' ? window : globalThis));
