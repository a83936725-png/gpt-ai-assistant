/* 數字說明：畫面上每個數字都可以點開，看到
   ① 怎麼算（帶入真的數字） ② 從哪些數字來 ③ 會影響哪些數字 ④ 為什麼是這樣 ⑤ 下一步。
   L.why(st, D, key, arg) → 一個說明；L.map(st, D) → 數字地圖（整條因果鏈）。
   來源、影響也是同樣的 key，所以可以一路點下去。只用 live.js 已經算好的數字，不另外算一套。 */
(function (root) {
  const OS = root.OS;
  const L = OS.live;
  const Sch = OS.sched;
  const { money, pct, qty, hm, sum } = OS;
  const N = {};
  const RANK = {};
  const def = (k, rank, fn) => { N[k] = fn; RANK[k] = rank; };
  const ref = (k, a, label, value) => ({ k, a: a == null ? '' : String(a), label, value });
  const wd = (date) => `週${OS.WEEK[L.dowOf(date)]}`;
  const name = (st, id) => { const s = L.staffOf(st, id); return s ? s.name : '（已離職）'; };
  const h1 = (x) => Math.round(x * 10) / 10;
  const peakH = (st, date) => OS.HOURS.reduce((b, h) => (L.hourForecast(st, date, h) > L.hourForecast(st, date, b) ? h : b), OS.HOURS[0]);

  // 日期在本週或下週的哪一格（排班用週視圖）
  const cell = (D, date, h) => {
    for (let w = 0; w < 2; w += 1) {
      const d = D.dates[w].indexOf(date);
      if (d >= 0) {
        const c = Sch.coverage(D.v, w)[d].find((x) => x.h === h);
        const on = Sch.shifts(D.v, w).filter((sh) => sh.d === d && Sch.covers(sh, h));
        return { w, d, c, on };
      }
    }
    return null;
  };
  const wkFc = (st, D, w) => sum(D.dates[w], (date) => L.dayForecast(st, date).n);
  // 財務：arg 是 'YYYY-MM' 就看那個月，沒給就是本月
  const isMon = (a) => /^\d{4}-\d{2}$/.test(String(a || ''));
  const fm = (st, D, a) => (isMon(a) && a !== D.month.pre ? L.finOf(st, D.now, a) : { M: D.month, F: D.fin || L.fin(st, D.now, D.month), past: false });
  const mName = (D, M) => (M.pre === D.month.pre ? '本月' : `${+M.pre.slice(5)} 月`);
  const ma = (D, M) => (M.pre === D.month.pre ? '' : M.pre);
  const per100 = (x, rev) => (rev ? Math.round((x / rev) * 100) : 0);

  /* ================= 需求：日結 → 預估 → 每小時 → 需要人數 → 排班 ================= */
  def('fc', 1, (st, D, a) => {
    const date = L.isDate(a) ? a : D.now.date;
    const f = L.dayForecast(st, date);
    const p = peakH(st, date);
    const calc = f.hist.length
      ? [`${wd(date)}的預估＝前幾週「同一個星期幾」實際單數的平均`, ...f.hist.map((x) => `${L.dayLabel(x.date)}：${x.orders} 單`),
        `(${f.hist.map((x) => x.orders).join(' + ')}) ÷ ${f.hist.length} ＝ ${f.n} 單`]
      : [`還沒有前幾週${wd(date)}的日結，先用設定的「平常一天幾單」${f.base} 單`,
        `${wd(date)}的比例 ${f.wf.toFixed(2)}（一週平均＝1；週一到週日：${Sch.WF.map((x) => (x / (sum(Sch.WF) / 7)).toFixed(2)).join('、')}）`,
        `${f.base} × ${f.wf.toFixed(2)} ＝ ${f.n} 單`];
    const why = [];
    const dw = L.dowOf(date);
    if (dw >= 5) why.push(`${wd(date)}是週末，客人通常比平日多（週六約平日的 1.4 倍）。`);
    else if (dw <= 1) why.push(`${wd(date)}是一週裡客人最少的日子之一。`);
    why.push(f.hist.length ? `用真的單量來估，比固定的猜測準；只看同一個星期幾，是因為週末和平日的客人差很多。${f.hist.length < 4 ? `目前只有 ${f.hist.length} 週資料，累積到 4 週會更穩。` : ''}` : '還沒有日結資料，所以先用平常值。每天做日結，下週同一天就會改用真的單量。');
    const c = cell(D, date, p);
    return {
      title: `${L.dayLabel(date)} 預估單量`,
      value: `${f.n} 單`,
      calc,
      from: f.hist.length ? f.hist.map((x) => ref('sale', x.date, `${L.md(x.date)} 日結`, `${x.orders} 單`)) : [ref('setBase', '', '平常一天幾單', `${f.base} 單`)],
      to: [ref('fcH', `${date}|${p}`, `${p}:00（最忙）預估`, `${L.hourForecast(st, date, p)} 單`),
        ...(c ? [ref('cov', `${date}|${p}`, `${p}:00 排了／需要`, `${c.c.sched}／${c.c.need} 人`), ref('wkSlots', c.w, `${c.w ? '下週' : '本週'}時段人力足夠`, ''), ref('wkCost', c.w, `${c.w ? '下週' : '本週'}人力成本（排班）`, '')] : [])],
      why,
      todo: f.hist.length ? [] : [{ text: '去做日結', view: 'sales', rank: 2 }],
    };
  });

  def('fcH', 1, (st, D, a) => {
    const [date, hs] = String(a).split('|');
    const h = +hs;
    const f = L.dayForecast(st, date);
    const share = L.hourShare(h);
    const n = L.hourForecast(st, date, h);
    const need = OS.need(n);
    return {
      title: `${L.dayLabel(date)} ${h}:00 預估單量`,
      value: `${n} 單`,
      calc: [`當天預估 ${f.n} 單 × ${h}:00 這個小時占一天的 ${pct(share, 1)} ＝ ${n} 單`,
        `每個小時的比例（來客曲線）：${OS.HOURS.map((x) => `${x} 點 ${pct(L.hourShare(x))}`).join('、')}`],
      from: [ref('fc', date, `${L.md(date)} 預估`, `${f.n} 單`)],
      to: [ref('need', `${date}|${h}`, `${h}:00 需要人數`, `${need} 人`)],
      why: [share >= 0.14 ? `${h} 點是用餐尖峰，一天裡最多客人的時段之一。` : share <= 0.06 ? `${h} 點是離峰，客人少，可以安排備料和清潔。` : `${h} 點是一般時段。`,
        '來客曲線是一般麵飯館的午晚餐分布；之後若接 POS，可以改用自己店每小時的真實單量。'],
      todo: [],
    };
  });

  def('need', 1, (st, D, a) => {
    const [date, hs] = String(a).split('|');
    const h = +hs;
    const n = L.hourForecast(st, date, h);
    const cap = st.store.capacity;
    const raw = Math.ceil(n / cap);
    const need = OS.need(n);
    const c = cell(D, date, h);
    return {
      title: `${L.dayLabel(date)} ${h}:00 需要幾個人`,
      value: `${need} 人`,
      calc: [`預估 ${n} 單 ÷ 每人每小時 ${cap} 單 ＝ ${h1(n / cap)}，進位成 ${raw} 人`, `＋ 1 人（帶位、收銀、補位）＝ ${raw + 1} 人${raw + 1 < 2 ? '，但最少 2 人' : ''}`,
        `其中廚房至少 ${Sch.kNeed(need)} 人（4 成）`],
      from: [ref('fcH', `${date}|${h}`, `${h}:00 預估`, `${n} 單`), ref('setCap', '', '每人每小時可處理幾單', `${cap} 單`)],
      to: c ? [ref('cov', `${date}|${h}`, `${h}:00 排了／需要`, `${c.c.sched}／${need} 人`)] : [],
      why: ['人不夠，出餐變慢、客人等太久；人太多，人力成本變高。這個數字就是兩邊的平衡點。', `「每人每小時可處理幾單」可以在設定調整：員工越熟練，數字可以越大，需要的人就越少。`],
      todo: [{ text: '調整每人每小時幾單', view: 'settings', rank: 2 }],
    };
  });

  def('cov', 1, (st, D, a) => {
    const [date, hs] = String(a).split('|');
    const h = +hs;
    const x = cell(D, date, h);
    if (!x) return null;
    const { c, on, w } = x;
    const names = on.map((sh) => `${name(st, sh.sid)}（${hm(sh.s)}–${hm(sh.e)}${sh.draft ? '，草稿' : ''}）`);
    const why = [];
    if (c.short) why.push(`預估 ${c.f} 單需要 ${c.need} 人，目前只排 ${c.sched} 人，缺 ${c.short} 人：出餐會變慢，客人等候時間拉長。`);
    else if (c.extra >= 2) why.push(`比需要多 ${c.extra} 人：可以縮短班別或改到更忙的時段，省下約 ${money(c.extra * 200)} 的人力成本（以時薪 200 估）。`);
    else why.push('人數剛好。');
    if (c.kShort) why.push(`廚房只有 ${c.k} 人，需要 ${c.kNeed} 人：外場再多也幫不了出餐。`);
    return {
      title: `${L.dayLabel(date)} ${h}:00 人力`,
      value: `排了 ${c.sched}／需要 ${c.need} 人`,
      calc: [`需要 ${c.need} 人（預估 ${c.f} 單，廚房至少 ${c.kNeed} 人）`, names.length ? `排了 ${c.sched} 人：${names.join('、')}` : '這個小時還沒有人排班', `廚房 ${c.k} 人`,
        c.short ? `缺 ${c.short} 人` : c.extra ? `多 ${c.extra} 人` : '剛好'],
      from: [ref('need', `${date}|${h}`, `${h}:00 需要人數`, `${c.need} 人`)],
      to: [ref('wkSlots', w, `${w ? '下週' : '本週'}時段人力足夠`, ''), ref('wkCost', w, `${w ? '下週' : '本週'}人力成本（排班）`, '')],
      why,
      todo: c.short || c.extra >= 2 ? [{ text: '去排班調整', view: 'schedule', rank: 2 }] : [],
    };
  });

  def('wkFc', 2, (st, D, a) => {
    const w = +a || 0;
    const total = wkFc(st, D, w);
    return {
      title: `${w ? '下週' : '本週'}預估單量`,
      value: `${total} 單`,
      calc: [...D.dates[w].map((date) => `${L.dayLabel(date)}：${L.dayForecast(st, date).n} 單`), `合計 ${total} 單`],
      from: D.dates[w].map((date) => ref('fc', date, L.dayLabel(date), `${L.dayForecast(st, date).n} 單`)),
      to: [ref('wkCost', w, '每單人力成本', '')],
      why: ['一週的單量決定一週要排多少人，也決定每一單分攤多少人力成本。'],
      todo: [],
    };
  });

  def('wkCost', 2, (st, D, a) => {
    const w = +a || 0;
    const per = Sch.law(D.v, w).per;
    const crew = L.crew(st).filter((s) => per[s.id] && per[s.id].hours);
    const cost = sum(crew, (s) => per[s.id].pay);
    const orders = wkFc(st, D, w);
    const lines = crew.sort((x, y) => per[y.id].pay - per[x.id].pay).map((s) => { const p = per[s.id]; return `${s.name}：${p.hours} 小時 × ${money(s.wage)}${p.ot ? ` ＋ 加班 ${p.ot} 小時 × ${money(s.wage)} × 0.34` : ''} ＝ ${money(p.pay)}`; });
    const perOrder = cost / Math.max(1, orders);
    const ticket = D.month.avgTicket;
    return {
      title: `${w ? '下週' : '本週'}人力成本（依排班預估）`,
      value: money(cost),
      calc: [...(lines.length ? lines : ['還沒有排班']), `合計 ${money(cost)}`, `÷ ${w ? '下週' : '本週'}預估 ${orders} 單 ＝ 每單 ${money(perOrder)}`,
        '工時已扣休息：一班超過 4 小時扣 30 分鐘、超過 8.5 小時扣 1 小時；加班以 1.34 倍估。'],
      from: [ref('wkShifts', w, '排了幾個班', ''), ref('wkFc', w, `${w ? '下週' : '本週'}預估單量`, `${orders} 單`)],
      to: [ref('mLabor', '', '本月人力成本（打卡）', money(D.month.labor))],
      why: [ticket ? `每單人力成本 ${money(perOrder)}，約占客單價 ${money(ticket)} 的 ${pct(perOrder / ticket)}。常見的人力成本是營收的 25%–35%。` : '有了日結之後，可以和客單價比較每單人力成本合不合理（常見 25%–35%）。',
        '這是排班的預估；實際成本以打卡時間計算，在「人員」的本月人力成本。'],
      todo: [{ text: '去排班', view: 'schedule', rank: 2 }],
    };
  });

  def('wkShifts', 2, (st, D, a) => {
    const w = +a || 0;
    const list = Sch.shifts(D.v, w);
    return {
      title: `${w ? '下週' : '本週'}排班`,
      value: `${list.length} 個班、${h1(sum(list, OS.workH))} 小時`,
      calc: D.dates[w].map((date, d) => { const x = list.filter((sh) => sh.d === d); return `${L.dayLabel(date)}：${x.length} 個班、${h1(sum(x, OS.workH))} 小時${x.some((sh) => sh.draft) ? '（含草稿）' : ''}`; }),
      from: [ref('wkSlots', w, '時段人力足夠', '')],
      to: [ref('wkCost', w, '人力成本（排班）', '')],
      why: [D.v.pubW[w] ? '已發布：員工看得到，也已經收到通知。' : '還沒發布：員工看不到，按「發布並通知員工」才算數。'],
      todo: [{ text: '去排班', view: 'schedule', rank: 2 }],
    };
  });

  def('wkSlots', 2, (st, D, a) => {
    const w = +a || 0;
    const X = Sch.stats(D.v, w);
    const sorted = X.short.slice().sort((x, y) => y.short - x.short).slice(0, 8);
    return {
      title: `${w ? '下週' : '本週'}時段人力足夠`,
      value: `${X.okSlots}／${X.slots}`,
      calc: [`一週 7 天 × 每天 ${OS.HOURS.length} 個營業小時 ＝ ${X.slots} 個時段`, `排了的人數 ≥ 需要人數的時段：${X.okSlots} 個`,
        X.short.length ? `缺人的時段 ${X.short.length} 個，共缺 ${sum(X.short, (c) => c.short)} 人時` : '沒有缺人的時段', X.extra ? `多出來的人時共 ${X.extra}` : ''].filter(Boolean),
      from: sorted.map((c) => ref('cov', `${D.dates[w][c.d]}|${c.h}`, `週${OS.WEEK[c.d]} ${c.h}:00`, `缺 ${c.short} 人`)),
      to: [ref('wkCost', w, '人力成本（排班）', money(X.cost))],
      why: [X.short.length ? '缺人的時段通常是尖峰或可上班的人太少。按「AI 排班」會先補缺最多的時段；補不滿代表需要招募或請員工放寬可上班時段。' : '每個時段都排夠了。'],
      todo: X.short.length ? [{ text: '去排班', view: 'schedule', rank: 2 }] : [],
    };
  });

  def('wkLaw', 2, (st, D, a) => {
    const w = +a || 0;
    const Lw = Sch.law(D.v, w);
    return {
      title: `${w ? '下週' : '本週'}勞基法檢查`,
      value: Lw.issues.length ? `${Lw.issues.filter((x) => x.lvl === 'bad').length} 違規・${Lw.issues.filter((x) => x.lvl === 'warn').length} 提醒` : '沒有問題',
      calc: Lw.issues.length ? Lw.issues.slice(0, 10).map((x) => `${x.sid ? `${name(st, x.sid)}${x.d != null ? ` 週${OS.WEEK[x.d]}` : ''}：` : ''}${x.rule}${x.text ? `（${x.text}）` : ''}`) : ['每日工時、兩班間隔、每 7 天例假、加班、兼職時數、可上班時段、請假都符合'],
      from: [ref('wkShifts', w, '排班', '')],
      to: [ref('wkCost', w, '人力成本（加班費）', '')],
      why: ['簡化版規則：每日含加班 ≤ 12 小時、兩班間隔 ≥ 11 小時、每 7 天至少 1 天例假、每週超過 40 小時算加班。正式使用請依最新法規確認。'],
      todo: [],
    };
  });

  /* ================= 現場：出勤、任務 ================= */
  def('onDuty', 1, (st, D) => {
    const sched = [...new Set(D.today.map((x) => x.sid))];
    const h = Math.min(OS.HOURS[OS.HOURS.length - 1], Math.max(OS.HOURS[0], Math.floor(D.now.min / 60)));
    const c = cell(D, D.now.date, h);
    return {
      title: '現在在班',
      value: `${D.onDuty.length} 人`,
      calc: [D.onDuty.length ? `已打上班卡、還沒下班：${D.onDuty.map((x) => `${name(st, x.sid)}（${hm(x.in)} 上班${x.late > 5 ? `，遲到 ${x.late} 分` : ''}）`).join('、')}` : '現在沒有人打卡上班',
        `今天排班 ${sched.length} 人：${sched.map((id) => name(st, id)).join('、') || '沒有'}`,
        D.late.length ? `班已開始超過 5 分鐘還沒打卡：${D.late.map((x) => `${name(st, x.sid)}（${hm(x.s)} 的班）`).join('、')}` : ''].filter(Boolean),
      from: c ? [ref('cov', `${D.now.date}|${h}`, `${h}:00 排了／需要`, `${c.c.sched}／${c.c.need} 人`)] : [],
      to: [ref('laborToday', '', '今天人力成本（到目前）', ''), ref('mLabor', '', '本月人力成本（打卡）', '')],
      why: [D.late.length ? '有人還沒打卡：會出現在店長的「需要處理」，現場可能少人。' : '在班人數和排班一致時，現場人力才會符合預估。', '打卡時間就是薪資和人力成本的依據。'],
      todo: [],
    };
  });

  def('laborToday', 2, (st, D) => {
    const lines = D.attToday.map((x) => { const s = L.staffOf(st, x.sid); const m = L.workMin(x, D.now); return `${name(st, x.sid)}：${hm(x.in)}–${x.out != null ? hm(x.out) : `現在（${hm(D.now.min)}）`}，有薪 ${h1(OS.workH({ s: 0, e: m }))} 小時 × ${money(s ? s.wage : 0)} ＝ ${money(L.attCost(st, x, D.now))}`; });
    const total = sum(D.attToday, (x) => L.attCost(st, x, D.now));
    return {
      title: '今天人力成本（到目前）',
      value: money(total),
      calc: [...(lines.length ? lines : ['今天還沒有人打卡']), `合計 ${money(total)}`],
      from: [ref('onDuty', '', '現在在班', `${D.onDuty.length} 人`)],
      to: [ref('mLabor', '', '本月人力成本', money(D.month.labor))],
      why: ['上班中的人算到現在；打下班卡後就固定。休息時間依規則扣除。'],
      todo: [],
    };
  });

  def('tasks', 1, (st, D) => {
    const list = D.myTasks; // 店長老闆＝全店；員工＝自己這一組（和「今天的任務」圓圈同一個數字）
    const done = list.filter((t) => t.done);
    const over = list.filter((t) => t.overdue);
    const by = {};
    done.forEach((t) => { by[t.done.by] = (by[t.done.by] || 0) + 1; });
    return {
      title: `今天的任務（${D.mgr ? '全店' : L.AREA[D.me.area] || '我的'}）`,
      value: `${done.length}／${list.length}`,
      calc: [`今天的任務 ${list.length} 項（每天的固定任務 ${list.filter((t) => !t.date).length} 項 ＋ 只有今天的 ${list.filter((t) => t.date).length} 項）`,
        `已完成 ${done.length} 項${Object.keys(by).length ? `：${Object.entries(by).map(([id, n]) => `${name(st, id)} ${n} 項`).join('、')}` : ''}`,
        over.length ? `逾時 ${over.length} 項：${over.map((t) => `${t.title}（${hm(t.due)} 前）`).join('、')}` : '沒有逾時',
        `完成率 ${pct(done.length / Math.max(1, list.length))}`],
      from: [],
      to: over.length ? [ref('alerts', '', '需要處理', `${D.alerts.length} 項`)] : [],
      why: ['任務來自設定裡的「每日任務」，每天重新開始；打勾會記錄是誰、幾點完成。', over.length ? '過了時間還沒勾就算逾時，會跳到店長的「需要處理」。' : '目前都在時間內。'],
      todo: [{ text: '調整每日任務', view: 'settings', rank: 2 }],
    };
  });

  def('alerts', 1, (st, D) => ({
    title: '需要處理',
    value: `${D.alerts.length} 項`,
    calc: D.alerts.length ? D.alerts.map((x) => `${x.text}（${x.sub}）`) : ['目前沒有'],
    from: [ref('onDuty', '', '出勤', ''), ref('tasks', '', '任務', ''), ref('invLow', '', '庫存', '')],
    to: [],
    why: ['系統每分鐘檢查：沒打卡、忘記下班卡、人力不足、任務逾時、庫存低、用量異常、待核准的請假換班。處理完就會消失。'],
    todo: [],
  }));

  /* ================= 庫存：盤點 → 庫存 → 叫貨 → 進貨成本 ================= */
  def('ing', 1, (st, D, a) => {
    const i = D.inv.find((x) => x.id === a);
    if (!i) return null;
    const lastC = st.counts.filter((c) => c.vals[i.id] != null).slice(-1)[0];
    const after = (p) => !lastC || p.arr.date > lastC.date || (p.arr.date === lastC.date && p.arr.at >= lastC.at);
    const got = st.pos.filter((p) => p.iid === i.id && p.st === 'arrived' && p.arr && after(p));
    const stName = { out: '沒了', low: '低於安全量', watch: '接近安全量', ok: '足夠' };
    const raw = Math.max(0, i.par - i.stock - i.inQty);
    const calc = [lastC ? `上次盤點 ${L.dayLabel(lastC.date)} ${hm(lastC.at)}（${name(st, lastC.by)}）：${qty(lastC.vals[i.id], i.unit)}` : '還沒盤點過：從開始時的庫存算起',
      ...got.map((p) => `${L.md(p.arr.date)} 驗收 ${p.id}：＋${qty(p.got, i.unit)}`),
      `帳上庫存 ＝ ${qty(Math.max(0, i.stock), i.unit)}`,
      `安全量 ${qty(i.safety, i.unit)}、標準量 ${qty(i.par, i.unit)} → ${stName[i.status]}${i.status === 'watch' ? '（低於安全量的 1.5 倍）' : ''}`,
      i.inQty ? `在途 ${qty(i.inQty, i.unit)}（已叫貨、還沒驗收）` : '',
      `叫貨建議 ＝ 標準量 ${qty(i.par, i.unit)} − 庫存 ${qty(Math.max(0, i.stock), i.unit)} − 在途 ${qty(i.inQty, i.unit)} ＝ ${qty(raw, i.unit)}，以 ${qty(i.step, i.unit)} 為單位進位 ＝ ${qty(i.sug, i.unit)}`,
      i.last != null ? `上次盤點用掉 ${qty(i.last, i.unit)}（前一次帳上 − 這次實盤）${i.avg != null ? `；過去平均 ${qty(i.avg, i.unit)}` : ''}${i.odd ? `，多了 ${pct(i.last / i.avg - 1)}` : ''}` : ''].filter(Boolean);
    const why = [];
    if (i.status === 'out' || i.status === 'low') why.push(`已經${stName[i.status]}：${i.lead ? `供應商 ${i.sup || ''} 大約 ${i.lead >= 60 ? `${h1(i.lead / 60)} 小時` : `${i.lead} 分鐘`}到貨，` : ''}請盡快叫貨，避免賣到一半沒料。`);
    else why.push(`目前${stName[i.status]}。`);
    if (i.odd) why.push('用量比平常多 25% 以上：可能是份量變大、報廢沒登記、或有到貨沒驗收（帳上就會少）。');
    why.push('庫存只靠盤點和驗收更新：盤點越常做，這個數字越準。');
    return {
      title: i.name,
      value: qty(Math.max(0, i.stock), i.unit),
      calc,
      from: lastC ? [ref('lastCount', '', '上次盤點', L.md(lastC.date))] : [],
      to: [ref('invLow', '', '要處理的食材', ''), ...(i.odd ? [ref('oddN', '', '用量異常', '')] : []), ref('mFood', '', '本月進貨成本', '')],
      why,
      todo: i.sug ? [{ text: `叫貨 ${qty(i.sug, i.unit)}`, act: 'order', id: i.id, rank: 2 }] : [],
    };
  });

  def('invLow', 1, (st, D) => {
    const low = D.inv.filter((i) => i.status === 'out' || i.status === 'low');
    return {
      title: '要處理的食材',
      value: `${low.length} 項`,
      calc: [`庫存 ≤ 0 → 沒了；低於安全量 → 低於安全量`, low.length ? low.map((i) => `${i.name}：${qty(Math.max(0, i.stock), i.unit)}（安全量 ${qty(i.safety, i.unit)}）`).join('、') : '目前沒有'],
      from: low.map((i) => ref('ing', i.id, i.name, qty(Math.max(0, i.stock), i.unit))),
      to: [ref('alerts', '', '需要處理', ''), ref('inbound', '', '叫貨在途', '')],
      why: ['安全量＝撐到下次到貨的最低量；低於它就該叫貨。'],
      todo: low.length ? [{ text: '去叫貨', view: 'stock', rank: 2 }] : [],
    };
  });

  def('inbound', 1, (st, D) => {
    const sent = st.pos.filter((p) => p.st === 'sent');
    const ing = (id) => st.ing.find((x) => x.id === id) || { name: '?', unit: '' };
    return {
      title: '叫貨在途',
      value: `${sent.length} 張`,
      calc: sent.length ? sent.map((p) => `${p.id} ${ing(p.iid).name} ${qty(p.qty, ing(p.iid).unit)}（${L.md(p.date)} ${hm(p.at)} 叫貨・${L.dueText(p, D.now)}${D.mgr ? `，${money(p.cost)}` : ''}）`) : ['目前沒有'],
      from: [ref('invLow', '', '要處理的食材', '')],
      to: [...new Set(sent.map((p) => p.iid))].map((id) => ref('ing', id, ing(id).name, '')),
      why: ['在途的量會從叫貨建議扣掉，避免重複叫；到貨按「驗收」才會加進庫存。'],
      todo: [],
    };
  });

  def('lastCount', 1, (st) => {
    const c = st.counts.slice(-1)[0];
    if (!c) return { title: '上次盤點', value: '還沒盤', calc: ['還沒有盤點紀錄'], from: [], to: [], why: ['每天打烊盤高價食材（牛腱、滷肉…），庫存和用量才準。'], todo: [{ text: '去盤點', view: 'stock' }] };
    const ing = (id) => st.ing.find((x) => x.id === id) || { name: '?', unit: '' };
    return {
      title: '上次盤點',
      value: L.dayLabel(c.date),
      calc: [`${hm(c.at)}・${name(st, c.by)}・${Object.keys(c.vals).length} 項`, ...Object.entries(c.vals).map(([id, v]) => `${ing(id).name}：實盤 ${qty(v, ing(id).unit)}，用掉 ${qty(c.usage[id] || 0, ing(id).unit)}`)],
      from: [],
      to: Object.keys(c.vals).map((id) => ref('ing', id, ing(id).name, '')),
      why: ['用掉＝盤點前的帳上庫存 − 實盤。和過去平均比，多 25% 以上就提醒。'],
      todo: [],
    };
  });

  def('oddN', 1, (st, D) => {
    const odd = D.inv.filter((i) => i.odd);
    return {
      title: '用量異常',
      value: `${odd.length} 項`,
      calc: odd.length ? odd.map((i) => `${i.name}：上次用 ${qty(i.last, i.unit)}，平均 ${qty(i.avg, i.unit)}（多 ${pct(i.last / i.avg - 1)}）`) : ['每項食材的用量都在平均的 1.25 倍以內'],
      from: odd.map((i) => ref('ing', i.id, i.name, '')),
      to: [ref('mFood', '', '本月進貨成本', '')],
      why: ['用量突然變多，代表份量、報廢或漏驗收有狀況；不處理就會變成進貨成本上升、毛利變低。'],
      todo: [],
    };
  });

  /* ================= 錢：日結 → 本月營收 → 月底預估；人力＋進貨 → 主要成本 ================= */
  def('sale', 1, (st, D, a) => {
    const date = L.isDate(a) ? a : D.now.date;
    const x = st.sales[date];
    const mgr = D.mgr;
    const next = [1, 2, 3, 4].map((k) => L.addDays(date, 7 * k));
    const f = L.dayForecast(st, date);
    if (!x) {
      return {
        title: `${L.dayLabel(date)} 日結`, value: '還沒做', calc: ['還沒有登記這天的營收和單數'], from: [],
        to: next.slice(0, 2).map((d) => ref('fc', d, `${L.dayLabel(d)} 預估`, `${L.dayForecast(st, d).n} 單`)),
        why: ['日結的單數是預估的來源：沒有日結，之後的預估、需要人數和 AI 排班就只能用平常值。'],
        todo: [{ text: '去日結', view: 'sales', rank: 2 }],
      };
    }
    const tgt = st.store.target;
    const diff = (x.orders - f.n) / Math.max(1, f.n);
    return {
      title: `${L.dayLabel(date)} 日結`,
      value: mgr ? `${money(x.rev)}・${x.orders} 單` : `${x.orders} 單`,
      calc: [mgr ? `營收 ${money(x.rev)}、${x.orders} 單（${name(st, x.by)} ${hm(x.at)} 登記）` : `${x.orders} 單`,
        ...(mgr ? [`客單價 ＝ 營收 ÷ 單數 ＝ ${money(x.orders ? x.rev / x.orders : 0)}`, `達成率 ＝ 營收 ÷ 每日目標 ${money(tgt)} ＝ ${pct(x.rev / Math.max(1, tgt))}`,
          x.ch.some(Boolean) ? `內用 ${money(x.ch[0])}、外帶 ${money(x.ch[1])}、外送 ${money(x.ch[2])}` : ''] : []),
        `當天的預估是 ${f.n} 單，實際${diff >= 0 ? '多' : '少'} ${pct(Math.abs(diff))}`].filter(Boolean),
      from: [ref('fc', date, '當天預估', `${f.n} 單`), ...(mgr ? [ref('setTarget', '', '每日營收目標', money(tgt))] : [])],
      to: [...next.filter((d) => d > D.now.date || d === D.now.date).slice(0, 4).map((d) => ref('fc', d, `${L.dayLabel(d)} 預估`, `${L.dayForecast(st, d).n} 單`)),
        ...(mgr && date.startsWith(D.month.pre) ? [ref('mRev', '', '本月營收', money(D.month.rev))] : [])],
      why: [`這天的單數會成為之後 4 週${wd(date)}預估的依據。`, Math.abs(diff) > 0.15 ? `和預估差超過 15%：${x.note ? `備註寫「${x.note}」，` : ''}特殊情況（天氣、活動、公休）可以寫在備註，方便日後判斷。` : '和預估差不多，預估算準了。'],
      todo: [],
    };
  });

  def('mRev', 2, (st, D, a) => {
    const { M } = fm(st, D, a);
    const cur = M.pre === D.month.pre;
    const vals = M.days.map((d) => ({ d, r: st.sales[d].rev }));
    const hi = vals.reduce((b, x) => (!b || x.r > b.r ? x : b), null);
    const lo = vals.reduce((b, x) => (!b || x.r < b.r ? x : b), null);
    return {
      title: `${mName(D, M)}營收`,
      value: money(M.rev),
      calc: [`${mName(D, M)}已日結 ${M.days.length} 天，營收加總 ${money(M.rev)}`, ...(hi ? [`最高 ${L.dayLabel(hi.d)} ${money(hi.r)}、最低 ${L.dayLabel(lo.d)} ${money(lo.r)}`, `平均每天 ${money(M.rev / M.days.length)}、客單價 ${money(M.avgTicket)}`] : []),
        `目標 ＝ 每日 ${money(st.store.target)} × ${M.dim} 天 ＝ ${money(M.target)}，已達成 ${pct(M.rev / Math.max(1, M.target))}`],
      from: M.days.slice(-6).map((d) => ref('sale', d, L.dayLabel(d), money(st.sales[d].rev))),
      to: [...(cur ? [ref('mProj', '', '月底預估', M.days.length ? money(M.proj) : '—')] : []), ref('mLabor', ma(D, M), '人力成本占營收', ''), ref('mFood', ma(D, M), '食材成本占營收', ''), ref('fee', ma(D, M), '外送平台抽成', ''), ref('pl', ma(D, M), `${mName(D, M)}淨利`, ''), ref('contrib', ma(D, M), '扣掉變動成本後', '')],
      why: ['只算有日結的日子。漏了日結，營收就會偏低，成本占比會偏高。'],
      todo: [],
    };
  });

  def('mTarget', 2, (st, D) => ({
    title: '本月營收目標',
    value: money(D.month.target),
    calc: [`每日目標 ${money(st.store.target)} × 本月 ${D.month.dim} 天 ＝ ${money(D.month.target)}`],
    from: [ref('setTarget', '', '每日營收目標', money(st.store.target))],
    to: [ref('mProj', '', '月底預估', '')],
    why: ['目標在設定修改。'],
    todo: [],
  }));

  def('mProj', 2, (st, D) => {
    const M = D.month;
    if (!M.days.length) return { title: '月底預估', value: '—', calc: ['本月還沒有日結，無法估'], from: [ref('mRev', '', '本月營收', money(0))], to: [], why: ['做了日結之後才會算。'], todo: [{ text: '去日結', view: 'sales', rank: 2 }] };
    const avg = M.rev / M.days.length;
    const today = +D.now.date.slice(8, 10);
    const rem = Math.max(0, M.dim - today + (D.closed ? 0 : 1));
    const gap = M.target - M.rev;
    return {
      title: '月底預估',
      value: money(M.proj),
      calc: [`平均每天 ${money(avg)}（${money(M.rev)} ÷ ${M.days.length} 天） × 本月 ${M.dim} 天 ＝ ${money(M.proj)}`, `目標 ${money(M.target)}，預估${M.proj >= M.target ? '超過' : '還差'} ${money(Math.abs(M.proj - M.target))}`,
        gap > 0 && rem ? `剩下 ${rem} 天，每天要做到 ${money(gap / rem)} 才會達標（現在平均 ${money(avg)}）` : gap <= 0 ? '已經達到本月目標' : ''].filter(Boolean),
      from: [ref('mRev', '', '本月營收', money(M.rev)), ref('mTarget', '', '本月目標', money(M.target))],
      to: [],
      why: [M.proj >= M.target ? '照目前的速度會達標。' : `照目前的速度會差 ${pct(1 - M.proj / M.target)}：可以看哪幾天特別低（天氣、活動），或在離峰時段推外帶、外送。`],
      todo: [],
    };
  });

  def('mLabor', 2, (st, D, a) => {
    const { M } = fm(st, D, a);
    const crew = L.crew(st).filter((s) => M.hours[s.id]).sort((x, y) => M.hours[y.id] * y.wage - M.hours[x.id] * x.wage);
    const r = M.rev ? M.labor / M.rev : null;
    const cur = M.pre === D.month.pre;
    return {
      title: `${mName(D, M)}人力成本（打卡）`,
      value: money(M.labor),
      calc: [...crew.map((s) => `${s.name}：${h1(M.hours[s.id])} 小時 × ${money(s.wage)} ＝ ${money(M.hours[s.id] * s.wage)}`), `合計 ${money(M.labor)}`,
        r != null ? `占營收 ＝ ${money(M.labor)} ÷ ${money(M.rev)} ＝ ${pct(r, 1)}` : '還沒有營收資料，無法算占比'],
      from: [...(cur ? [ref('laborToday', '', '今天人力成本', ''), ref('wkCost', 0, '本週排班預估', '')] : []), ref('mRev', ma(D, M), `${mName(D, M)}營收`, money(M.rev))],
      to: [...(cur ? [ref('prime', '', '主要成本率', '')] : []), ref('pl', ma(D, M), '淨利', ''), ref('contrib', ma(D, M), '扣掉變動成本後', '')],
      why: [r == null ? '依實際上下班時間 × 時薪；休息時間依規則扣除。' : r > 0.35 ? `人力成本占 ${pct(r, 1)}，比常見的 25%–35% 高：看排班的「多 2 人以上」時段能不能縮短，或營收是否偏低。` : r < 0.2 ? `人力成本占 ${pct(r, 1)}，偏低：注意尖峰是否缺人、出餐變慢。` : `人力成本占 ${pct(r, 1)}，在常見的 25%–35% 附近。`,
        '這裡只有時薪人員的打卡薪資；老闆自己的薪資、勞健保雇主負擔請放在「固定成本」。'],
      todo: [],
    };
  });

  def('mFood', 2, (st, D, a) => {
    const { M, F } = fm(st, D, a);
    const pos = st.pos.filter((p) => p.date.startsWith(M.pre));
    const byIng = {};
    pos.forEach((p) => { byIng[p.iid] = (byIng[p.iid] || 0) + p.cost; });
    const ing = (id) => st.ing.find((x) => x.id === id) || { name: '?' };
    const buys = F.exp.filter((e) => e.cat === 'food');
    const r = M.rev ? M.food / M.rev : null;
    const cur = M.pre === D.month.pre;
    return {
      title: `${mName(D, M)}食材成本`,
      value: money(M.food),
      calc: [`叫貨 ${pos.length} 張 ${money(M.po)} ＋ 臨時採購 ${buys.length} 筆 ${money(M.buy)} ＝ ${money(M.food)}`, ...Object.entries(byIng).sort((x, y) => y[1] - x[1]).slice(0, 6).map(([id, c]) => `${ing(id).name}：${money(c)}`),
        r != null ? `占營收 ＝ ${money(M.food)} ÷ ${money(M.rev)} ＝ ${pct(r, 1)}` : '還沒有營收資料，無法算占比', M.loss ? `盤點發現的異常用量約 ${money(M.loss)}` : ''].filter(Boolean),
      from: [...Object.keys(byIng).sort((x, y) => byIng[y] - byIng[x]).slice(0, 5).map((id) => ref('ing', id, ing(id).name, money(byIng[id]))), ...(buys.length ? [ref('expCat', `food|${ma(D, M)}`, '臨時採購', money(M.buy))] : [])],
      to: [...(cur ? [ref('prime', '', '主要成本率', '')] : []), ref('pl', ma(D, M), '淨利', ''), ref('contrib', ma(D, M), '扣掉變動成本後', '')],
      why: [r == null ? '以叫貨單的金額（叫貨數量 × 單價）加上市場臨時採購計算。' : r > 0.38 ? `食材占 ${pct(r, 1)}，比常見的 28%–35% 高：看「用量異常」的食材、份量和報廢。` : `食材占 ${pct(r, 1)}${r < 0.25 ? '，偏低：可能月初先叫了很多，或有叫貨沒登記' : '，在常見範圍內'}。`,
        M.buy && M.food ? `臨時採購占食材的 ${pct(M.buy / M.food)}：常補的東西改成固定叫貨，通常比較便宜，也會進庫存。` : ''].filter(Boolean),
      todo: [],
    };
  });

  def('prime', 2, (st, D) => {
    const M = D.month;
    const r = M.rev ? (M.labor + M.food) / M.rev : null;
    return {
      title: '主要成本率（人力＋食材）',
      value: r == null ? '—' : pct(r, 1),
      calc: [`人力 ${money(M.labor)} ＋ 食材 ${money(M.food)} ＝ ${money(M.labor + M.food)}`, r != null ? `÷ 營收 ${money(M.rev)} ＝ ${pct(r, 1)}` : '還沒有營收資料'],
      from: [ref('mLabor', '', '人力成本', money(M.labor)), ref('mFood', '', '食材成本', money(M.food)), ref('mRev', '', '本月營收', money(M.rev))],
      to: [ref('contrib', '', '扣掉變動成本後', ''), ref('breakEven', '', '損益兩平', '')],
      why: [r == null ? '有日結之後才會算。' : r > 0.65 ? '超過常見的 60%–65%：扣掉租金和其他費用後，利潤會很薄。先看占比較高的那一項。' : '在常見的 60%–65% 以內，成本控制得不錯。'],
      todo: [],
    };
  });

  /* ================= 財務：抽成、支出、固定成本、淨利、損益兩平 ================= */
  def('fee', 2, (st, D, a) => {
    const { M, F } = fm(st, D, a);
    if (F.royalty) {
      // 加盟店：外送抽成＋權利金＋行銷基金
      return {
        title: `${mName(D, M)}外送抽成＋權利金`,
        value: money(F.fee),
        calc: [`外送營收 ${money(F.delivRev)} × 抽成 ${pct(F.rate)} ＝ ${money(F.delivFee)}`,
          `營收 ${money(M.rev)} × 權利金 ${pct(F.roy.pct, 1)} ＋ 行銷基金 ${pct(F.roy.mkt, 1)} ＝ ${money(F.royalty)}`,
          `合計 ${money(F.delivFee)} ＋ ${money(F.royalty)} ＝ ${money(F.fee)}`,
          M.rev ? `占營收 ${pct(F.fee / M.rev, 1)}（其中權利金與行銷基金 ${pct(F.royRate, 1)}）` : ''].filter(Boolean),
        from: [ref('mRev', ma(D, M), `${mName(D, M)}營收`, money(M.rev))],
        to: [ref('pl', ma(D, M), '淨利', ''), ref('contrib', ma(D, M), '扣掉變動成本後', ''), ref('breakEven', ma(D, M), '損益兩平', '')],
        why: ['權利金和行銷基金照加盟合約、由總部設定，照營收收：營收越高付越多，所以算在「跟著營收變動的成本」。', '外送抽成率由老闆在財務頁設定，要包含平台佣金和金流手續費。'],
        todo: [],
      };
    }
    return {
      title: `${mName(D, M)}外送平台抽成`,
      value: money(F.fee),
      calc: [`外送營收 ${money(F.delivRev)}（日結時填的「外送」金額加總，${M.days.length} 天）`, `× 抽成 ${pct(F.rate)} ＝ ${money(F.fee)}`,
        M.rev ? `外送占營收 ${pct(F.delivRev / M.rev)}；抽成占營收 ${pct(F.fee / M.rev, 1)}` : ''].filter(Boolean),
      from: [ref('mRev', ma(D, M), `${mName(D, M)}營收`, money(M.rev))],
      to: [ref('pl', ma(D, M), '淨利', ''), ref('contrib', ma(D, M), '扣掉變動成本後', ''), ref('breakEven', ma(D, M), '損益兩平', '')],
      why: ['抽成率由老闆在財務頁設定，要包含平台佣金和金流手續費。', F.delivRev ? '外送每賣 100 元要先給平台一部分：外送菜單價格通常會比店內高 10%–15%，或多推自取。' : '日結沒有填外送金額，抽成就算成 0。有做外送的話，日結記得分開填。'],
      todo: [],
    };
  });

  const CAT_WHY = {
    food: '市場臨時補的食材，和叫貨單一起算進食材成本。常常補同一樣，可以改成固定叫貨。',
    util: '水電瓦斯常常月初或隔月才收到帳單，月中看起來偏低是正常的。',
    supply: '外帶盒、餐具、清潔用品。外帶外送越多，這項越高。',
    repair: '設備維修通常是一次性的，不會每個月都有；大筆的可以考慮保養合約。',
    mkt: '廣告、外送平台活動、印刷。可以看投放後那幾天的營收有沒有變化。',
    misc: '其他小額支出。金額大的建議分到正確類別，比較好追。',
  };
  def('expCat', 2, (st, D, a) => {
    const [cat, mon] = String(a || '').split('|');
    const { M, F } = fm(st, D, mon);
    if (!L.EXP[cat]) return null;
    const list = F.exp.filter((e) => e.cat === cat);
    const tot = sum(list, (e) => e.amt);
    return {
      title: `${mName(D, M)}${L.EXP[cat]}`,
      value: money(tot),
      calc: [...list.slice(0, 10).map((e) => `${L.md(e.date)} ${e.note || L.EXP[cat]}：${money(e.amt)}（${name(st, e.by)}）`), ...(list.length > 10 ? [`……還有 ${list.length - 10} 筆`] : []), `${list.length} 筆，合計 ${money(tot)}`,
        M.rev ? `占營收 ${pct(tot / M.rev, 1)}` : ''].filter(Boolean),
      from: [],
      to: cat === 'food' ? [ref('mFood', ma(D, M), '食材成本', money(M.food))] : [ref('expM', ma(D, M), '其他支出', money(F.other))],
      why: [CAT_WHY[cat]],
      todo: [],
    };
  });

  def('expM', 2, (st, D, a) => {
    const { M, F, past } = fm(st, D, a);
    const cats = Object.keys(L.EXP).filter((c) => c !== 'food' && F.byCat[c]).sort((x, y) => F.byCat[y] - F.byCat[x]);
    const r = M.rev ? F.other / M.rev : null;
    return {
      title: `${mName(D, M)}其他支出`,
      value: money(F.other),
      calc: [...cats.map((c) => `${L.EXP[c]}：${money(F.byCat[c])}（${F.exp.filter((e) => e.cat === c).length} 筆）`), `合計 ${money(F.other)}`,
        r != null ? `占營收 ${pct(r, 1)}` : '', M.buy ? `臨時採購（食材）${money(M.buy)} 不算在這裡，算進食材成本` : '',
        !past && F.prevOther ? `上個月其他支出 ${money(F.prevOther)}` : ''].filter(Boolean),
      from: cats.map((c) => ref('expCat', `${c}|${ma(D, M)}`, L.EXP[c], money(F.byCat[c]))),
      to: [ref('pl', ma(D, M), '淨利', ''), ref('contrib', ma(D, M), '扣掉變動成本後', ''), ...(past ? [] : [ref('plProj', '', '月底預估淨利', '')]), ref('breakEven', ma(D, M), '損益兩平', '')],
      why: ['店長和老闆在財務頁登記：水電瓦斯、耗材、維修、行銷、雜支。房租這類每月固定的金額不要在這裡登記，放在「固定成本」。', past ? '' : '帳單不會每天平均出現，所以預估月底時不照天數放大，用上個月的金額估。'].filter(Boolean),
      todo: [{ text: '去登記支出', view: 'finance', rank: 2 }],
    };
  });

  def('contrib', 2, (st, D, a) => {
    const { M, F } = fm(st, D, a);
    const left = M.rev - F.varCost;
    return {
      title: `${mName(D, M)}扣掉變動成本後`,
      value: money(left),
      calc: [`營收 ${money(M.rev)}`, `− 食材 ${money(M.food)} − 人力 ${money(M.labor)} − ${L.feeName(F)} ${money(F.fee)} − 其他支出 ${money(F.other)}`, `＝ ${money(left)}${M.rev ? `（每收 100 元剩 ${per100(left, M.rev)} 元）` : ''}`],
      from: [ref('mRev', ma(D, M), '營收', money(M.rev)), ref('mFood', ma(D, M), '食材', money(M.food)), ref('mLabor', ma(D, M), '人力', money(M.labor)), ref('fee', ma(D, M), L.feeName(F), money(F.fee)), ref('expM', ma(D, M), '其他支出', money(F.other))],
      to: [ref('pl', ma(D, M), '淨利', '')],
      why: ['這是現場可以控制的部分：食材份量、排班、耗材都會影響。', '還要再付房租、老闆薪資這類固定成本，剩下的才是淨利（只有老闆看得到）。'],
      todo: [],
    };
  });

  def('fixedM', 3, (st, D, a) => {
    const { M, F } = fm(st, D, a);
    return {
      title: '每月固定成本',
      value: money(F.fixedM),
      calc: F.items.length ? [...F.items.map((f) => `${f.name}：${money(f.amt)}`), `合計每月 ${money(F.fixedM)}`, `${mName(D, M)}已日結 ${F.n} 天：${money(F.fixedM)} × ${F.n} ÷ ${M.dim} 天 ＝ ${money(F.fixed)}（算進到目前為止的淨利）`] : ['還沒有設定固定成本'],
      from: [],
      to: [ref('pl', ma(D, M), '淨利', ''), ref('breakEven', ma(D, M), '損益兩平', '')],
      why: ['房租、老闆薪資、設備攤提、勞健保雇主負擔這類不管生意好壞都要付的錢。', '照天數攤提：月中看的淨利是「到今天為止」，不會因為月初先付房租就看起來大虧。'],
      todo: [{ text: '去修改固定成本', view: 'finance', rank: 3 }],
    };
  });

  def('pl', 3, (st, D, a) => {
    const { M, F, past } = fm(st, D, a);
    const r = M.rev ? F.net / M.rev : null;
    const rows = [['食材', M.food], ['人力', M.labor], ['抽成', F.fee], ['其他', F.other], ['固定', F.fixed]];
    return {
      title: `${mName(D, M)}淨利${past ? '' : '（到目前）'}`,
      value: money(F.net),
      calc: [`營收 ${money(M.rev)}（已日結 ${F.n} 天）`,
        `− 食材 ${money(M.food)}（叫貨 ${money(M.po)}＋臨時採購 ${money(M.buy)}）`,
        `− 人力 ${money(M.labor)}（打卡工時 × 時薪）`,
        F.royalty ? `− 抽成＋權利金 ${money(F.fee)}（外送抽成 ${money(F.delivFee)}＋權利金與行銷基金 ${money(F.royalty)}）` : `− 外送抽成 ${money(F.fee)}（外送營收 ${money(F.delivRev)} × ${pct(F.rate)}）`,
        `− 其他支出 ${money(F.other)}`,
        `− 固定成本 ${money(F.fixed)}（每月 ${money(F.fixedM)} × ${F.n} ÷ ${M.dim} 天）`,
        `＝ ${money(F.net)}${r != null ? `，淨利率 ${pct(r, 1)}` : ''}`,
        F.pend ? `其中 ${F.pend.dates.map((x) => L.md(x)).join('、')} 還沒日結：成本 ${money(F.pend.cost)} 已經扣了，營收還沒加` : '',
        M.rev ? `每收 100 元：${rows.map(([l, v]) => `${l} ${per100(v, M.rev)}`).join('、')}，剩 ${per100(F.net, M.rev)} 元` : ''].filter(Boolean),
      from: [ref('mRev', ma(D, M), '營收', money(M.rev)), ref('mFood', ma(D, M), '食材', money(M.food)), ref('mLabor', ma(D, M), '人力', money(M.labor)), ref('fee', ma(D, M), L.feeName(F), money(F.fee)), ref('expM', ma(D, M), '其他支出', money(F.other)), ref('fixedM', ma(D, M), '固定成本', money(F.fixed))],
      to: [...(past ? [] : [ref('plProj', '', '月底預估淨利', '')]), ref('breakEven', ma(D, M), '損益兩平', '')],
      why: [r == null ? '還沒有日結，無法算淨利。' : r < 0 ? '目前是虧損：先看「每收 100 元」裡最大的那幾項，跟常見範圍比（食材 28–35、人力 25–35）。' : r < 0.08 ? `淨利率 ${pct(r, 1)}，偏薄：一筆維修或一個雨天就可能變虧損。` : r <= 0.2 ? `淨利率 ${pct(r, 1)}，在小餐廳常見的 8%–20% 之間。` : `淨利率 ${pct(r, 1)}，表現很好；確認固定成本都有填（例如老闆自己的薪資）。`,
        F.items.length ? '' : '還沒設定房租等固定成本，淨利會被高估。'].filter(Boolean),
      todo: F.items.length ? [] : [{ text: '設定固定成本', view: 'finance', rank: 3 }],
    };
  });

  def('plProj', 3, (st, D) => {
    const M = D.month;
    const F = D.fin;
    if (!F || F.projNet == null) return { title: '月底預估淨利', value: '—', calc: ['本月還沒有日結，無法估'], from: [ref('mRev', '', '本月營收', money(0))], to: [], why: ['做了日結之後才會算。'], todo: [{ text: '去日結', view: 'sales', rank: 2 }] };
    const v = Math.round(M.proj * F.vr);
    return {
      title: '月底預估淨利',
      value: money(F.projNet),
      calc: [`月底營收預估 ${money(M.proj)}（平均每天 ${money(M.rev / F.n)} × ${M.dim} 天）`,
        `食材＋人力＋抽成占營收 ${pct(F.vr, 1)} → ${money(v)}`,
        `其他支出估 ${money(F.otherM)}（${F.prevOther ? `上個月 ${money(F.prevOther)}、本月已花 ${money(F.other)}，取比較大的` : `本月已花 ${money(F.other)}，照天數放大`}）`,
        `固定成本整個月 ${money(F.fixedM)}`,
        `${money(M.proj)} − ${money(v)} − ${money(F.otherM)} − ${money(F.fixedM)} ＝ ${money(F.projNet)}`],
      from: [ref('mProj', '', '月底營收預估', money(M.proj)), ref('pl', '', '到目前的淨利', money(F.net)), ref('expM', '', '其他支出', money(F.other)), ref('fixedM', '', '固定成本', money(F.fixedM))],
      to: [ref('breakEven', '', '損益兩平', '')],
      why: [F.projNet < 0 ? `照目前的速度會虧 ${money(-F.projNet)}：每天平均要再多 ${money(Math.max(0, F.beDay - M.rev / F.n))} 營收，或把成本降下來。` : `照目前的速度，月底大約賺 ${money(F.projNet)}（淨利率 ${pct(F.projNet / Math.max(1, M.proj), 1)}）。`,
        '越接近月底越準；月初只有幾天資料，一兩天特別好或特別差都會讓預估跳很多。'],
      todo: [],
    };
  });

  def('breakEven', 3, (st, D, a) => {
    const { M, F } = fm(st, D, a);
    if (F.be == null) return { title: '損益兩平', value: '—', calc: ['還沒有營收資料，無法算'], from: [], to: [], why: ['做了日結之後才會算。'], todo: [{ text: '去日結', view: 'sales', rank: 2 }] };
    const avg = F.n ? M.rev / F.n : 0;
    const keep = 100 - Math.round(F.vr * 100);
    return {
      title: '損益兩平：每天要做到多少',
      value: `${money(F.beDay)}／天`,
      calc: [`每個月一定要付：固定成本 ${money(F.fixedM)} ＋ 其他支出 ${money(F.otherM)} ＝ ${money(F.fixedM + F.otherM)}`,
        `每賣 100 元，食材、人力、抽成用掉 ${100 - keep} 元，剩 ${keep} 元拿去付上面這些`,
        `一個月要做到 ${money(F.fixedM + F.otherM)} ÷ ${pct(1 - F.vr, 1)} ＝ ${money(F.be)}`,
        `÷ ${M.dim} 天 ＝ 每天 ${money(F.beDay)}；現在平均每天 ${money(avg)}`],
      from: [ref('fixedM', ma(D, M), '固定成本', money(F.fixedM)), ref('expM', ma(D, M), '其他支出', money(F.other)), ref('mRev', ma(D, M), '營收', money(M.rev))],
      to: [ref('pl', ma(D, M), '淨利', '')],
      why: [avg >= F.beDay ? `現在平均比損益兩平多 ${pct((avg - F.beDay) / avg)}：營收掉超過這個比例才會虧（安全邊際）。` : `現在平均比損益兩平少 ${money(F.beDay - avg)}／天，照這樣會虧。`,
        '人力其實有一部分是固定的（生意再差也要有人顧店），所以實際的損益兩平會比這裡再高一點。'],
      todo: [],
    };
  });

  def('finDay', 2, (st, D, a) => {
    const date = L.isDate(a) ? a : D.now.date;
    const { F } = fm(st, D, date.slice(0, 7));
    const x = F.days.find((d) => d.date === date);
    if (!x) return null;
    const own = D.rank >= 3 && !F.hidden;
    if (x.rev == null) {
      return {
        title: `${L.dayLabel(date)} 損益`, value: '還沒日結',
        calc: [`已經發生的成本：食材 ${money(x.food)}、人力 ${money(x.labor)}${x.other ? `、其他 ${money(x.other)}` : ''}，共 ${money(x.pend)}`, '營收要等日結後才知道'],
        from: [ref('sale', date, '當天日結', '還沒做')], to: [ref(own ? 'pl' : 'contrib', ma(D, { pre: date.slice(0, 7) }), own ? '當月淨利' : '當月扣掉變動成本後', '')],
        why: ['成本一發生就算進當月，營收要日結才加進來：還沒日結的日子，當月淨利會暫時偏低。'],
        todo: [{ text: '去日結', view: 'sales', rank: 2 }],
      };
    }
    const left = x.rev - x.food - x.labor - x.fee - x.other;
    return {
      title: `${L.dayLabel(date)} 損益`,
      value: money(own ? x.net : left),
      calc: [`營收 ${money(x.rev)}`, `− 食材 ${money(x.food)}（當天叫貨＋臨時採購）`, `− 人力 ${money(x.labor)}（當天打卡）`, `− ${L.feeName(F)} ${money(x.fee)}`, `− 其他支出 ${money(x.other)}`,
        own ? `− 固定成本 ${money(x.fixed)}（每月 ${money(F.fixedM)} ÷ ${L.dim(date)} 天）` : '', `＝ ${money(own ? x.net : left)}${own ? '' : '（還沒扣固定成本）'}`].filter(Boolean),
      from: [ref('sale', date, '當天日結', money(x.rev))],
      to: [ref(own ? 'pl' : 'contrib', ma(D, { pre: date.slice(0, 7) }), own ? '當月淨利' : '當月扣掉變動成本後', '')],
      why: ['食材是「叫貨那天」算進去的，不是用掉那天：叫貨多的日子看起來會比較差，看整個月比較準。'],
      todo: [],
    };
  });

  /* ================= 建議：影響金額怎麼算（live-advice.js） ================= */
  def('adv', 2, (st, D, a) => {
    const x = (D.advice || []).find((y) => y.id === a);
    if (!x) return null;
    const val = x.kind === 'gain' ? `每月約 +${money(x.imp)}` : x.kind === 'cost' ? `每月約多花 ${money(x.imp)}` : L.ADV_LVL[x.lvl];
    const src = x.why ? L.why(st, D, x.why[0], x.why[1]) : null; // 依據的那個數字，用它自己的名字
    return {
      title: `建議：${x.title}`,
      value: val,
      calc: x.calc,
      from: src ? [ref(x.why[0], x.why[1], src.title, src.value)] : [],
      to: [],
      why: [x.text, x.kind === 'gain' ? '這是估計值：用保守的比例（例如 10%）算，實際要看做了之後的數字。' : x.kind === 'cost' ? '這是補上缺口要多花的錢；不補的話，代價是出餐變慢、客人流失。' : '這項不直接是錢，但會影響出餐、預估和人力。'],
      todo: x.go && !x.go.act ? [{ text: x.go.text, view: x.go.view, rank: 2 }] : [],
    };
  });

  /* ================= 客訴：登記 → 期限內結案 → 補償 → 重複的變成建議 ================= */
  const cmpLine = (st, c) => `${L.md(c.date)} ${hm(c.t)}・${L.CMP_CAT[c.cat]}（${L.CMP_CH[c.ch]}）：${L.cmpCut(c.text, 18)}`;
  const DUE_WHY = '期限從登記的時間開始算：嚴重 12 小時、一般 24 小時、輕微 72 小時內要結案；超過會出現在「需要處理」。';
  def('cmpOpen', 1, (st, D) => {
    const C = D.cmp;
    const list = D.mgr ? C.open : C.toMe;
    return {
      title: D.mgr ? '待處理客訴' : '指派給我的客訴',
      value: `${list.length} 件`,
      calc: list.length ? [...list.slice(0, 6).map((c) => `${cmpLine(st, c)}・${c.over ? '逾時' : ''}${L.leftText(c.left)}・負責 ${name(st, c.to)}`), ...(list.length > 6 ? [`還有 ${list.length - 6} 件`] : []),
        ...(D.mgr && C.over.length ? [`其中 ${C.over.length} 件超過期限`] : [])] : ['目前沒有待處理的客訴'],
      from: [],
      to: [ref('alerts', '', '需要處理', ''), ...(D.mgr ? [ref('cmpTime', '', '平均結案時間', '')] : [])],
      why: [DUE_WHY, '嚴重客訴（例如異物、吃了不舒服、受傷）登記當下就通知老闆。', D.mgr ? '加備註會把狀態改成「處理中」，但期限照算，要結案才算處理完。' : '你可以加備註寫進度；結案和補償由店長決定。'],
      todo: [{ text: '看客訴', view: 'cmp', rank: 1 }],
    };
  });
  def('cmpM', 2, (st, D) => {
    const C = D.cmp;
    const cats = Object.keys(L.CMP_CAT).filter((k) => C.byCat[k]).sort((x, y) => C.byCat[y] - C.byCat[x]);
    const chs = Object.keys(L.CMP_CH).filter((k) => C.byCh[k]);
    return {
      title: '本月客訴',
      value: `${C.n} 件`,
      calc: [...cats.map((k) => `${L.CMP_CAT[k]}：${C.byCat[k]} 件（上個月 ${C.pByCat[k] || 0} 件）`),
        C.per1k != null ? `每千單：已日結日子的 ${C.nC} 件 ÷ ${C.orders.toLocaleString('en-US')} 單 × 1,000 ＝ ${C.per1k.toFixed(1)} 件` : '本月還沒有日結，算不出每千單',
        `上個月 ${C.pn} 件${C.pPer1k != null ? `，每千單 ${C.pPer1k.toFixed(1)} 件` : ''}`,
        chs.length ? `管道：${chs.map((k) => `${L.CMP_CH[k]} ${C.byCh[k]}`).join('、')}` : ''].filter(Boolean),
      from: [ref('mRev', '', '本月營收（單數從日結來）', '')],
      to: [...cats.slice(0, 4).map((k) => ref('cmpCat', k, `${L.CMP_CAT[k]}客訴`, `${C.byCat[k]} 件`)), ref('cmpComp', '', '本月補償', '')],
      why: ['看「每千單」比看件數準：生意好的月份件數自然多。', '同一類近 30 天 3 件以上，會列進「建議」。', '登記越完整（包含輕微的），越看得出問題集中在哪個時段、哪一類。'],
      todo: [{ text: '看客訴', view: 'cmp', rank: 1 }],
    };
  });
  def('cmpCat', 2, (st, D, a) => {
    const C = D.cmp;
    const k = L.CMP_CAT[a] ? a : null;
    if (!k) return null;
    const r30 = C.r30.filter((c) => c.cat === k);
    const hrs = {};
    r30.forEach((c) => { const h = Math.floor(c.t / 60); hrs[h] = (hrs[h] || 0) + 1; });
    const top = Object.entries(hrs).sort((x, y) => y[1] - x[1])[0];
    const causes = {};
    r30.filter((c) => c.fix).forEach((c) => { causes[c.fix.cause] = (causes[c.fix.cause] || 0) + 1; });
    const cs = Object.entries(causes).sort((x, y) => y[1] - x[1]);
    const comp = sum(r30.filter((c) => c.fix), (c) => c.fix.amt);
    const to = k === 'slow' ? [ref('wkSlots', 0, '本週時段人力足夠', ''), ref('wkSlots', 1, '下週時段人力足夠', '')] : k === 'food' ? [ref('oddN', '', '用量異常', ''), ref('mFood', '', '本月食材成本', '')] : [];
    return {
      title: `「${L.CMP_CAT[k]}」客訴`,
      value: `本月 ${C.byCat[k] || 0} 件`,
      calc: [`本月 ${C.byCat[k] || 0} 件、上個月 ${C.pByCat[k] || 0} 件、近 30 天 ${r30.length} 件`,
        top ? `最多在 ${top[0]}:00–${+top[0] + 1}:00（${top[1]} 件）` : '',
        cs.length ? `結案的原因：${cs.map(([c, n]) => `${L.CMP_CAUSE[c]} ${n}`).join('、')}` : '',
        comp ? `補償合計 ${money(comp)}` : '',
        ...r30.slice(0, 5).map((c) => cmpLine(st, c))].filter(Boolean),
      from: [ref('cmpM', '', '本月客訴', '')],
      to: [...to, ...(comp ? [ref('cmpComp', '', '本月補償', '')] : [])],
      why: [k === 'slow' ? '出餐慢常和尖峰缺人一起出現：對照排班熱圖的紅色格子。' : k === 'food' ? '餐點品質常和份量、調味、食材有關：對照標準份量（SOP-05）和用量異常。' : '找共同點：同一個時段、同一個人、同一道菜。',
        r30.length >= 3 ? '近 30 天 3 件以上，已經列進「建議」。' : '近 30 天同一類 3 件以上，會列進「建議」。'],
      todo: [{ text: '看客訴', view: 'cmp', rank: 1 }, ...(r30.length >= 3 ? [{ text: '看建議', view: 'advice', rank: 2 }] : []), ...(k === 'slow' ? [{ text: '看排班', view: 'schedule', rank: 2 }] : [])],
    };
  });
  def('cmpTime', 2, (st, D) => {
    const C = D.cmp;
    const hrsOf = (c) => (L.absMin(c.fix.date, c.fix.t) - L.absMin(c.at.date, c.at.t)) / 60;
    return {
      title: '平均結案時間',
      value: C.avgH != null ? `${C.avgH.toFixed(1)} 小時` : '—',
      calc: C.closed.length ? [...C.closed.slice(0, 6).map((c) => `${cmpLine(st, c)}：${hrsOf(c).toFixed(1)} 小時${L.absMin(c.fix.date, c.fix.t) > c.dueAt ? '（超過期限）' : ''}`),
        `本月結案 ${C.closed.length} 件，平均 ${C.avgH.toFixed(1)} 小時，準時 ${C.onTime} 件（${pct(C.onTime / C.closed.length)}）`] : ['本月還沒有結案的客訴'],
      from: [ref('cmpOpen', '', '待處理客訴', '')],
      to: [],
      why: [DUE_WHY, '從登記到結案的時間，不是從發生的時間；客人當場反映、當場處理好的，登記後直接結案就好。'],
      todo: [{ text: '看客訴', view: 'cmp', rank: 1 }],
    };
  });
  def('cmpComp', 2, (st, D) => {
    const C = D.cmp;
    const hows = Object.keys(L.CMP_FIX).filter((k) => C.compBy[k]);
    const toExp = C.comp - C.refund;
    return {
      title: '本月客訴補償',
      value: money(C.comp),
      calc: [...hows.map((k) => `${L.CMP_FIX[k]}：${money(C.compBy[k])}（${C.closed.filter((c) => c.fix.how === k && c.fix.amt).length} 件）`),
        C.refund ? `退款 ${money(C.refund)}：在 POS 退，日結營收已經扣掉，不另記支出` : '',
        `其他 ${money(toExp)} 記到支出「客訴補償」`, C.closed.length ? `平均每件結案 ${money(C.comp / C.closed.length)}` : ''].filter(Boolean),
      from: [ref('cmpM', '', '本月客訴', '')],
      to: [ref('expCat', 'comp|', '客訴補償（支出）', ''), ref('expM', '', '其他支出', ''), ref('pl', '', '淨利', '')],
      why: ['補償是為了留住客人；但同一類一直在補，代表要從源頭改（看「建議」）。', '退款已經反映在營收裡，所以不重複記成支出。'],
      todo: [{ text: '看客訴', view: 'cmp', rank: 1 }],
    };
  });

  /* ================= 我自己：工時、薪資 ================= */
  def('myWeek', 1, (st, D, a) => {
    const w = +a || 0;
    const me = D.me;
    const p = Sch.law(D.v, w).per[me.id] || { hours: 0, ot: 0, pay: 0 };
    const mine = Sch.shifts(D.v, w).filter((x) => x.sid === me.id && !x.draft).sort((x, y) => x.d - y.d || x.s - y.s);
    return {
      title: `我${w ? '下週' : '本週'}的工時與薪資`,
      value: `${p.hours} 小時・${money(p.pay)}`,
      calc: [...mine.map((x) => `${L.dayLabel(D.dates[w][x.d])} ${hm(x.s)}–${hm(x.e)}：有薪 ${OS.workH(x)} 小時`), `合計 ${p.hours} 小時 × 時薪 ${money(me.wage)}${p.ot ? ` ＋ 加班 ${p.ot} 小時 × ${money(me.wage)} × 0.34` : ''} ＝ ${money(p.pay)}`],
      from: [],
      to: [ref('wkCost', w, '全店人力成本', '')],
      why: ['一班超過 4 小時扣 30 分鐘休息、超過 8.5 小時扣 1 小時；這是依班表的預估，實際薪資以打卡時間為準。'],
      todo: [],
    };
  });

  /* ================= 設定值 ================= */
  def('setBase', 1, (st, D) => ({ title: '平常一天幾單', value: `${st.store.base} 單`, calc: ['在設定填的平常值'], from: [], to: [ref('fc', D.now.date, '今日預估', `${D.fc.n} 單`)], why: ['只在還沒有日結資料時用；有了日結就改用近 4 週同星期的平均。'], todo: [{ text: '去設定', view: 'settings', rank: 2 }] }));
  def('setCap', 1, (st, D) => ({ title: '每人每小時可處理幾單', value: `${st.store.capacity} 單`, calc: ['在設定填的數字'], from: [], to: [ref('need', `${D.now.date}|${peakH(st, D.now.date)}`, '尖峰需要人數', '')], why: ['數字越大，需要的人越少；請依員工實際熟練度調整。'], todo: [{ text: '去設定', view: 'settings', rank: 2 }] }));
  def('setTarget', 2, (st) => ({ title: '每日營收目標', value: money(st.store.target), calc: ['在設定填的目標'], from: [], to: [ref('mTarget', '', '本月目標', ''), ref('mProj', '', '月底預估', '')], why: ['日結的達成率、本月目標都用這個數字。'], todo: [{ text: '去設定', view: 'settings', rank: 2 }] }));

  /* ================= 對外 ================= */
  L.whyRank = (k) => RANK[k] || 3;
  // 連結沒寫數字時，補上那個數字現在的值（只算一層，不會互相無限呼叫）
  function fill(st, D, r) {
    if (r.value) return r;
    try { const n = N[r.k](st, D, r.a); return n ? { ...r, value: n.value } : r; } catch (e) { return r; }
  }
  L.why = function why(st, D, k, a) {
    if (!N[k] || D.rank < L.whyRank(k)) return null;
    const node = N[k](st, D, a);
    if (!node) return null;
    const keep = (r) => N[r.k] && D.rank >= L.whyRank(r.k);
    node.from = node.from.filter(keep).map((r) => fill(st, D, r));
    node.to = node.to.filter(keep).map((r) => fill(st, D, r));
    node.todo = (node.todo || []).filter((t) => D.rank >= (t.rank || 1));
    node.k = k;
    node.a = a == null ? '' : String(a);
    return node;
  };

  // 數字地圖：四條因果鏈，每個點都是可以點開的數字
  L.map = function map(st, D) {
    const M = D.month;
    const F = D.fin;
    const today = D.now.date;
    const p = peakH(st, today);
    const c = cell(D, today, p);
    const lastSale = Object.keys(st.sales).filter((d) => d <= today).sort().slice(-1)[0];
    const X0 = Sch.stats(D.v, 0);
    const worst = D.inv.slice().sort((x, y) => (x.stock / Math.max(0.01, x.safety)) - (y.stock / Math.max(0.01, y.safety)))[0];
    const lastC = st.counts.slice(-1)[0];
    const bad = (r, cond) => (r && cond ? { ...r, bad: true } : r); // 紅框：這一格現在有問題
    const lowN = D.inv.filter((i) => i.status === 'out' || i.status === 'low').length;
    const rows = [
      { title: '需求 → 人力', note: '日結的單數 → 下週同一天的預估 → 每小時的預估 → 需要幾個人 → 和排班比 → 缺人就提醒、多人就花錢', nodes: [
        lastSale ? ref('sale', lastSale, `最近日結 ${L.md(lastSale)}`, D.mgr ? money(st.sales[lastSale].rev) : `${st.sales[lastSale].orders} 單`) : ref('sale', today, '最近日結', '還沒有'),
        ref('fc', today, '今日預估', `${D.fc.n} 單`),
        ref('fcH', `${today}|${p}`, `${p}:00 尖峰預估`, `${L.hourForecast(st, today, p)} 單`),
        ref('need', `${today}|${p}`, `${p}:00 需要`, `${OS.need(L.hourForecast(st, today, p))} 人`),
        c ? bad(ref('cov', `${today}|${p}`, `${p}:00 排了`, `${c.c.sched} 人`), c.c.sched < c.c.need) : null,
        bad(ref('wkSlots', 0, '本週時段足夠', `${X0.okSlots}／${X0.slots}`), X0.okSlots < X0.slots),
        ref('wkCost', 0, '本週人力成本', money(X0.cost)),
      ] },
      { title: '現場', note: '排班 → 打卡在班 → 任務完成 → 沒做到的跳到「需要處理」；打卡時間 → 人力成本', nodes: [
        ref('onDuty', '', '現在在班', `${D.onDuty.length} 人`),
        bad(ref('tasks', '', '今日任務', `${D.tasks.filter((t) => t.done).length}／${D.tasks.length}`), D.tasks.some((t) => t.overdue)),
        bad(ref('alerts', '', '需要處理', `${D.alerts.length} 項`), D.alerts.length > 0),
        ref('laborToday', '', '今天人力成本', money(sum(D.attToday, (x) => L.attCost(st, x, D.now)))),
        D.me && D.me.area !== 'owner' ? ref('myWeek', 0, '我本週工時', '') : null,
      ] },
      { title: '庫存 → 食材成本', note: '盤點 → 帳上庫存與用量 → 低於安全量 → 叫貨建議 → 在途 → 驗收入庫；叫貨金額＋臨時採購 → 食材成本', nodes: [
        ref('lastCount', '', '上次盤點', lastC ? L.md(lastC.date) : '還沒盤'),
        worst ? bad(ref('ing', worst.id, `${worst.name}（最緊）`, qty(Math.max(0, worst.stock), worst.unit)), worst.status === 'out' || worst.status === 'low') : null,
        bad(ref('invLow', '', '要處理的食材', `${lowN} 項`), lowN > 0),
        bad(ref('oddN', '', '用量異常', `${D.inv.filter((i) => i.odd).length} 項`), D.inv.some((i) => i.odd)),
        ref('inbound', '', '叫貨在途', `${st.pos.filter((x) => x.st === 'sent').length} 張`),
        ref('mFood', '', '本月食材成本', money(M.food)),
      ] },
      { title: '營收 → 目標', note: '每天日結 → 本月營收 → 月底預估對目標', nodes: [
        ref('mRev', '', '本月營收', money(M.rev)),
        bad(ref('mProj', '', '月底預估', M.days.length ? money(M.proj) : '—'), M.days.length && M.proj < M.target),
        ref('mTarget', '', '本月目標', money(M.target)),
      ] },
      { title: '客訴 → 改善', note: '登記 → 指派 → 期限內結案 → 補償記到支出 → 同一類重複就列進建議', nodes: [
        bad(ref('cmpOpen', '', '待處理客訴', `${(D.mgr ? D.cmp.open : D.cmp.toMe).length} 件`), D.cmp.over.length > 0),
        ref('cmpM', '', '本月客訴', `${D.cmp.n} 件`),
        D.cmp.repeat[0] ? bad(ref('cmpCat', D.cmp.repeat[0].cat, `${L.CMP_CAT[D.cmp.repeat[0].cat]}（近 30 天）`, `${D.cmp.repeat[0].n} 件`), true) : null,
        ref('cmpTime', '', '平均結案', D.cmp.avgH != null ? `${D.cmp.avgH.toFixed(1)} 小時` : '—'),
        ref('cmpComp', '', '本月補償', money(D.cmp.comp)),
      ] },
      { title: '成本 → 淨利', note: '食材（叫貨＋臨時採購）＋人力（打卡）＋外送抽成＋其他支出 → 扣掉之後剩多少 → 再扣固定成本 → 淨利 → 每天要做到多少才不虧', nodes: [
        ref('mFood', '', '食材成本', money(M.food)),
        ref('mLabor', '', '人力成本', money(M.labor)),
        bad(ref('prime', '', '主要成本率', M.rev ? pct((M.labor + M.food) / M.rev, 1) : '—'), M.rev && (M.labor + M.food) / M.rev > 0.65),
        F ? ref('fee', '', L.feeName(F), money(F.fee)) : null,
        F ? ref('expM', '', '其他支出', money(F.other)) : null,
        F && D.rank < 3 ? ref('contrib', '', '扣掉變動成本後', money(M.rev - F.varCost)) : null,
        F ? ref('fixedM', '', '固定成本', money(F.fixedM)) : null,
        F ? bad(ref('pl', '', '淨利（到目前）', money(F.net)), F.net < 0) : null,
        F && F.projNet != null ? bad(ref('plProj', '', '月底預估淨利', money(F.projNet)), F.projNet < 0) : null,
        F && F.be != null ? bad(ref('breakEven', '', '損益兩平', `${money(F.beDay)}／天`), F.n && M.rev / F.n < F.beDay) : null,
      ] },
    ];
    return rows.map((r) => ({ ...r, nodes: r.nodes.filter((x) => x && N[x.k] && D.rank >= L.whyRank(x.k)).map((x) => fill(st, D, x)) })).filter((r) => r.nodes.length);
  };
}(typeof window !== 'undefined' ? window : globalThis));
