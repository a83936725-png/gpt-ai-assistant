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
    else if (c.extra >= 2) why.push(D.mgr ? `比需要多 ${c.extra} 人：可以縮短班別或改到更忙的時段，省下約 ${money(c.extra * 200)} 的人力成本（以時薪 200 估）。` : `比需要多 ${c.extra} 人：店長可能會縮短班別或改到更忙的時段。`);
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

  // 加班加成：每天加班前 2 小時 ×0.34（合計 1.34 倍）、第 3 小時起 ×0.67（合計 1.67 倍）
  const otText = (p, wage) => (p.ot ? ` ＋ 加班 ${p.ot1} 小時 × ${money(wage)} × 0.34${p.ot2 ? ` ＋ ${p.ot2} 小時 × ${money(wage)} × 0.67` : ''}` : '');
  def('wkCost', 2, (st, D, a) => {
    const w = +a || 0;
    const per = Sch.law(D.v, w).per;
    const crew = L.crew(st).filter((s) => per[s.id] && per[s.id].hours);
    const cost = sum(crew, (s) => per[s.id].pay);
    const orders = wkFc(st, D, w);
    const lines = crew.sort((x, y) => per[y.id].pay - per[x.id].pay).map((s) => { const p = per[s.id]; return `${s.name}：${p.hours} 小時 × ${money(s.wage)}${otText(p, s.wage)} ＝ ${money(p.pay)}`; });
    const perOrder = cost / Math.max(1, orders);
    const ticket = D.month.avgTicket;
    return {
      title: `${w ? '下週' : '本週'}人力成本（依排班預估）`,
      value: money(cost),
      calc: [...(lines.length ? lines : ['還沒有排班']), `合計 ${money(cost)}`, `÷ ${w ? '下週' : '本週'}預估 ${orders} 單 ＝ 每單 ${money(perOrder)}`,
        '工時已扣休息：一班超過 4 小時扣 30 分鐘、超過 8.5 小時扣 1 小時；加班（每天超過 8 小時、每週超過 40 小時）每天前 2 小時以 1.34 倍、第 3–4 小時以 1.67 倍估。'],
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
      calc: [D.onDuty.length ? `已打上班卡、還沒下班：${D.onDuty.map((x) => (x.duty ? name(st, x.sid) : `${name(st, x.sid)}（${hm(x.in)} 上班${x.late > 5 ? `，遲到 ${x.late} 分` : ''}）`)).join('、')}` : '現在沒有人打卡上班',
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
          x.ch.some(Boolean) ? `內用 ${x.ch[0]}、外帶 ${x.ch[1]}、外送 ${x.ch[2]}` : ''] : []),
        `當天的預估是 ${f.n} 單，實際${diff >= 0 ? '多' : '少'} ${pct(Math.abs(diff))}`].filter(Boolean),
      from: [ref('fc', date, '當天預估', `${f.n} 單`), ...(mgr ? [ref('setTarget', '', '每日營收目標', money(tgt))] : [])],
      to: [...next.filter((d) => d > D.now.date || d === D.now.date).slice(0, 4).map((d) => ref('fc', d, `${L.dayLabel(d)} 預估`, `${L.dayForecast(st, d).n} 單`)),
        ...(mgr && date.startsWith(D.month.pre) ? [ref('mRev', '', '本月營收', money(D.month.rev))] : [])],
      why: [`這天的單數會成為之後 4 週${wd(date)}預估的依據。`, Math.abs(diff) > 0.15 ? `和預估差超過 15%：${x.note ? `備註寫「${x.note}」，` : ''}特殊情況（天氣、活動、公休）可以寫在備註，方便日後判斷。` : '和預估差不多，預估算準了。'],
      todo: [],
    };
  });

  def('mRev', 2, (st, D) => {
    const M = D.month;
    const vals = M.days.map((d) => ({ d, r: st.sales[d].rev }));
    const hi = vals.reduce((b, x) => (!b || x.r > b.r ? x : b), null);
    const lo = vals.reduce((b, x) => (!b || x.r < b.r ? x : b), null);
    return {
      title: '本月營收',
      value: money(M.rev),
      calc: [`本月已日結 ${M.days.length} 天，營收加總 ${money(M.rev)}`, ...(hi ? [`最高 ${L.dayLabel(hi.d)} ${money(hi.r)}、最低 ${L.dayLabel(lo.d)} ${money(lo.r)}`, `平均每天 ${money(M.rev / M.days.length)}、客單價 ${money(M.avgTicket)}`] : []),
        `目標 ＝ 每日 ${money(st.store.target)} × ${M.dim} 天 ＝ ${money(M.target)}，已達成 ${pct(M.rev / Math.max(1, M.target))}`],
      from: M.days.slice(-6).map((d) => ref('sale', d, L.dayLabel(d), money(st.sales[d].rev))),
      to: [ref('mProj', '', '月底預估', M.days.length ? money(M.proj) : '—'), ref('mLabor', '', '人力成本占營收', ''), ref('prime', '', '主要成本率', '')],
      why: ['只算有日結的日子。漏了日結，本月營收就會偏低。'],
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

  def('mLabor', 2, (st, D) => {
    const M = D.month;
    const crew = L.crew(st).filter((s) => M.hours[s.id]).sort((x, y) => M.hours[y.id] * y.wage - M.hours[x.id] * x.wage);
    const r = M.rev ? M.labor / M.rev : null;
    return {
      title: '本月人力成本（打卡）',
      value: money(M.labor),
      calc: [...crew.map((s) => `${s.name}：${h1(M.hours[s.id])} 小時 × ${money(s.wage)} ＝ ${money(M.hours[s.id] * s.wage)}`), `合計 ${money(M.labor)}`,
        r != null ? `占營收 ＝ ${money(M.labor)} ÷ ${money(M.rev)} ＝ ${pct(r, 1)}` : '還沒有營收資料，無法算占比'],
      from: [ref('laborToday', '', '今天人力成本', ''), ref('wkCost', 0, '本週排班預估', ''), ref('mRev', '', '本月營收', money(M.rev))],
      to: [ref('prime', '', '主要成本率', '')],
      why: [r == null ? '依實際上下班時間 × 時薪；休息時間依規則扣除。' : r > 0.35 ? `人力成本占 ${pct(r, 1)}，比常見的 25%–35% 高：看排班的「多 2 人以上」時段能不能縮短，或營收是否偏低。` : r < 0.2 ? `人力成本占 ${pct(r, 1)}，偏低：注意尖峰是否缺人、出餐變慢。` : `人力成本占 ${pct(r, 1)}，在常見的 25%–35% 附近。`],
      todo: [],
    };
  });

  def('mFood', 2, (st, D) => {
    const M = D.month;
    const pos = st.pos.filter((p) => p.date.startsWith(M.pre));
    const byIng = {};
    pos.forEach((p) => { byIng[p.iid] = (byIng[p.iid] || 0) + p.cost; });
    const ing = (id) => st.ing.find((x) => x.id === id) || { name: '?' };
    const r = M.rev ? M.food / M.rev : null;
    return {
      title: '本月進貨成本',
      value: money(M.food),
      calc: [`本月叫貨 ${pos.length} 張，金額加總 ${money(M.food)}`, ...Object.entries(byIng).sort((x, y) => y[1] - x[1]).slice(0, 6).map(([id, c]) => `${ing(id).name}：${money(c)}`),
        r != null ? `占營收 ＝ ${money(M.food)} ÷ ${money(M.rev)} ＝ ${pct(r, 1)}` : '還沒有營收資料，無法算占比', M.loss ? `盤點發現的異常用量約 ${money(M.loss)}` : ''].filter(Boolean),
      from: Object.keys(byIng).slice(0, 6).map((id) => ref('ing', id, ing(id).name, money(byIng[id]))),
      to: [ref('prime', '', '主要成本率', '')],
      why: [r == null ? '以叫貨單的金額計算（叫貨數量 × 單價）。' : r > 0.38 ? `進貨占 ${pct(r, 1)}，比常見的 28%–35% 高：看「用量異常」的食材、份量和報廢。` : `進貨占 ${pct(r, 1)}${r < 0.25 ? '，偏低：可能月初先叫了很多，或有叫貨沒登記' : '，在常見範圍內'}。`],
      todo: [],
    };
  });

  def('prime', 2, (st, D) => {
    const M = D.month;
    const r = M.rev ? (M.labor + M.food) / M.rev : null;
    return {
      title: '主要成本率（人力＋進貨）',
      value: r == null ? '—' : pct(r, 1),
      calc: [`人力 ${money(M.labor)} ＋ 進貨 ${money(M.food)} ＝ ${money(M.labor + M.food)}`, r != null ? `÷ 營收 ${money(M.rev)} ＝ ${pct(r, 1)}` : '還沒有營收資料'],
      from: [ref('mLabor', '', '人力成本', money(M.labor)), ref('mFood', '', '進貨成本', money(M.food)), ref('mRev', '', '本月營收', money(M.rev))],
      to: [],
      why: [r == null ? '有日結之後才會算。' : r > 0.65 ? `超過常見的 60%–65%：扣掉租金和其他費用後，利潤會很薄。先看占比較高的那一項。` : '在常見的 60%–65% 以內，成本控制得不錯。'],
      todo: [],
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
      calc: [...mine.map((x) => `${L.dayLabel(D.dates[w][x.d])} ${hm(x.s)}–${hm(x.e)}：有薪 ${OS.workH(x)} 小時`), `合計 ${p.hours} 小時 × 時薪 ${money(me.wage)}${otText(p, me.wage)} ＝ ${money(p.pay)}`],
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
      { title: '庫存 → 進貨成本', note: '盤點 → 帳上庫存與用量 → 低於安全量 → 叫貨建議 → 在途 → 驗收入庫；叫貨金額 → 進貨成本', nodes: [
        ref('lastCount', '', '上次盤點', lastC ? L.md(lastC.date) : '還沒盤'),
        worst ? bad(ref('ing', worst.id, `${worst.name}（最緊）`, qty(Math.max(0, worst.stock), worst.unit)), worst.status === 'out' || worst.status === 'low') : null,
        bad(ref('invLow', '', '要處理的食材', `${lowN} 項`), lowN > 0),
        bad(ref('oddN', '', '用量異常', `${D.inv.filter((i) => i.odd).length} 項`), D.inv.some((i) => i.odd)),
        ref('inbound', '', '叫貨在途', `${st.pos.filter((x) => x.st === 'sent').length} 張`),
        ref('mFood', '', '本月進貨成本', money(M.food)),
      ] },
      { title: '營收 → 獲利', note: '每天日結 → 本月營收 → 月底預估對目標；人力成本＋進貨成本 ÷ 營收 → 主要成本率', nodes: [
        ref('mRev', '', '本月營收', money(M.rev)),
        bad(ref('mProj', '', '月底預估', M.days.length ? money(M.proj) : '—'), M.days.length && M.proj < M.target),
        ref('mTarget', '', '本月目標', money(M.target)),
        ref('mLabor', '', '人力成本', money(M.labor)),
        bad(ref('prime', '', '主要成本率', M.rev ? pct((M.labor + M.food) / M.rev, 1) : '—'), M.rev && (M.labor + M.food) / M.rev > 0.65),
      ] },
    ];
    return rows.map((r) => ({ ...r, nodes: r.nodes.filter((x) => x && N[x.k] && D.rank >= L.whyRank(x.k)).map((x) => fill(st, D, x)) })).filter((r) => r.nodes.length);
  };
}(typeof window !== 'undefined' ? window : globalThis));
