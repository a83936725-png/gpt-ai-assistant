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
  // 班表預估薪資的算式（Sch.payOf 的結果）：時數 × 時薪 ＋ 國定假日加倍 ＋ 加班
  // 休息日（這週第 6 個上班日）：前 2 小時 1⅓、第 3–8 小時 1⅔、第 9 小時起 2⅔；時薪已含休息日工資，所以休息日不另算本薪（勞基法第 24 條第 2 項、勞動部問答）
  const wkPayTxt = (p, wage) => {
    const skip = (p.restH || 0) + (p.ft ? p.offH || 0 : 0);
    return `${h1(p.hours - skip)} 小時 × ${money(wage)}${p.holH ? ` ＋ 國定假日加倍 ${h1(p.holH)} 小時 × ${money(wage)}` : ''}${p.ot1 ? ` ＋ 加班 ${p.ot1} 小時 × ${money(wage)} × 0.34` : ''}${p.ot2 ? ` ＋ 加班第 3 小時起 ${p.ot2} 小時 × ${money(wage)} × 0.67` : ''}${p.rest1 ? ` ＋ 休息日前 2 小時 ${h1(p.rest1)} 小時 × ${money(wage)} × 1.34` : ''}${p.rest2 ? ` ＋ 休息日第 3–8 小時 ${h1(p.rest2)} 小時 × ${money(wage)} × 1.67` : ''}${p.rest3 ? ` ＋ 休息日第 9 小時起 ${h1(p.rest3)} 小時 × ${money(wage)} × 2.67` : ''}${p.offH ? ` ＋ 例假加倍 ${h1(p.offH)} 小時 × ${money(wage)}` : ''} ＝ ${money(p.pay)}`;
  };
  const REST_WHY = '每 7 天要有 1 天例假、1 天休息日（勞基法第 36 條），不能連續上班超過 6 天。一週上 6 天班，第 6 天算休息日上班：要本人同意、也要勞資會議同意；照實際時數算，前 2 小時 1⅓ 倍、第 3–8 小時 1⅔ 倍、第 9 小時起 2⅔ 倍（第 24 條第 2 項；勞動部休息日加班費圖示）。月薪人員是月薪以外另外給；時薪人員的時薪已含休息日工資，這就是那天的工資（勞動部問答 7170）。休息日的時數算進每月 46 小時加班上限（第 36 條第 3 項）。';
  // 那一天是國定假日的話，寫在班後面
  const holTag = (date) => { const h = OS.holiOf(date); return h && h.pay ? `（${h.name}，國定假日加倍）` : ''; };
  const HOLI_WHY = '國定假日上班工資加倍（勞基法第 39 條）：8 小時內多給一倍，超過 8 小時的照加班算，這些時數不算進每週 40 小時。國定假日要員工上班須經本人同意；時薪人員那天原本是約定上班的日子，讓員工放假也要照給工資。';
  const weekHasHoli = (D, w) => D.dates[w].some((date) => OS.holiPay(date));
  // 打卡薪資的算式：國定假日上班多一行「加倍」
  const payTxt = (st, a, now) => {
    const p = L.attPay(st, a, now);
    return `${h1(p.h)} 小時 × 時薪 ${money(p.wage)}${p.hol ? ` ＋ 國定假日加倍 ${h1(p.hol)} 小時 × ${money(p.wage)}` : ''} ＝ ${money(p.cost)}`;
  };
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
        `(${f.hist.map((x) => x.orders).join(' + ')}) ÷ ${f.hist.length} ＝ ${f.holi ? f.holi.n0 : f.n} 單`]
      : [`還沒有前幾週${wd(date)}的日結，先用設定的「平常一天幾單」${f.base} 單`,
        `${wd(date)}的比例 ${f.wf.toFixed(2)}（一週平均＝1；週一到週日：${Sch.WF.map((x) => (x / (sum(Sch.WF) / 7)).toFixed(2)).join('、')}）`,
        `${f.base} × ${f.wf.toFixed(2)} ＝ ${f.holi ? f.holi.n0 : f.n} 單`];
    if (f.skip && f.skip.length) calc.push(`跳過國定假日：${f.skip.map((x) => `${L.md(x)} ${OS.HOLI[x][0]}`).join('、')}（假日的生意跟平常不一樣，不拿來平均）`);
    const H = f.holi;
    if (H && H.f != null) {
      calc.push(`${L.md(date)} 是${H.name}：過去的假日 ${H.past.map((x) => `${L.md(x.date)} ${x.name} 實際 ${x.orders} 單 ÷ 平常 ${x.norm} 單`).join('、')}`,
        `假日係數 ${H.f}（平均；${H.f < 1 ? `假日少 ${Math.round((1 - H.f) * 100)}%` : H.f > 1 ? `假日多 ${Math.round((H.f - 1) * 100)}%` : '跟平常差不多'}）`, `${H.n0} × ${H.f} ＝ ${f.n} 單`);
    } else if (H) calc.push(`${L.md(date)} 是${H.name}：${L.HOLI_LOOK} 天內還沒有國定假日的日結，先照平常估`);
    const why = [];
    if (H) why.push(`國定假日的客人跟平常不一樣：商圈、辦公區通常變少，觀光區、住宅區可能變多。${H.f != null ? '係數是從這家店過去假日的日結算出來的，假日越多越準。' : '第一次遇到假日先照平常估，請依經驗調整排班和備料；做了日結，下一個假日就會用這天學到的係數。'}${H.obs ? `這天是${OS.HOLI[H.obs][0]}（${L.md(H.obs)}）的補假，公家機關放假，民間公司不一定放。` : ''}`);
    const dw = L.dowOf(date);
    if (dw >= 5) why.push(`${wd(date)}是週末，客人通常比平日多（週六約平日的 1.4 倍）。`);
    else if (dw <= 1) why.push(`${wd(date)}是一週裡客人最少的日子之一。`);
    why.push(f.hist.length ? `用真的單量來估，比固定的猜測準；只看同一個星期幾，是因為週末和平日的客人差很多。${f.hist.length < 4 ? `目前只有 ${f.hist.length} 週資料，累積到 4 週會更穩。` : ''}` : '還沒有日結資料，所以先用平常值。每天做日結，下週同一天就會改用真的單量。');
    why.push('這個數字拿來做三件事：① 排班——每小時要幾個人；② 備料——早上要先煮幾鍋湯、切多少菜；③ 叫貨——接下來幾天會用掉多少食材（叫貨建議照這個算）。');
    const c = cell(D, date, p);
    return {
      title: `${L.dayLabel(date)} 預估單量`,
      value: `${f.n} 單`,
      calc,
      from: [...(f.hist.length ? f.hist.map((x) => ref('sale', x.date, `${L.md(x.date)} 日結`, `${x.orders} 單`)) : [ref('setBase', '', '平常一天幾單', `${f.base} 單`)]),
        ...(H ? H.past.map((x) => ref('sale', x.date, `${L.md(x.date)} ${x.name}日結`, `${x.orders} 單`)) : [])],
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
    const lines = crew.sort((x, y) => per[y.id].pay - per[x.id].pay).map((s) => `${s.name}：${wkPayTxt(per[s.id], s.wage)}`);
    const perOrder = cost / Math.max(1, orders);
    const ticket = D.month.avgTicket;
    return {
      title: `${w ? '下週' : '本週'}人力成本（依排班預估）`,
      value: money(cost),
      calc: [...(lines.length ? lines : ['還沒有排班']), `合計 ${money(cost)}`, `÷ ${w ? '下週' : '本週'}預估 ${orders} 單 ＝ 每單 ${money(perOrder)}`,
        '工時已扣休息：一班超過 4 小時扣 30 分鐘、超過 8.5 小時扣 1 小時；加班以 1.34 倍估。',
        ...crew.filter((s) => per[s.id].restH).map((s) => `${s.name}${L.dayLabel(D.dates[w][per[s.id].restD])}是這週第 6 個上班日，算休息日上班（照 1.34／1.67／2.67 倍算）`),
        ...D.dates[w].filter((date) => OS.holiPay(date)).map((date) => `${L.dayLabel(date)}是${OS.holiOf(date).name}：這天上班的工時加倍`)],
      from: [ref('wkShifts', w, '排了幾個班', ''), ref('wkFc', w, `${w ? '下週' : '本週'}預估單量`, `${orders} 單`)],
      to: [ref('mLabor', '', '本月人力成本（打卡）', money(D.month.labor))],
      why: [ticket ? `每單人力成本 ${money(perOrder)}，約占客單價 ${money(ticket)} 的 ${pct(perOrder / ticket)}。常見的人力成本是營收的 25%–35%。` : '有了日結之後，可以和客單價比較每單人力成本合不合理（常見 25%–35%）。',
        '這是排班的預估；實際成本以打卡時間計算，在「人員」的本月人力成本。', weekHasHoli(D, w) ? HOLI_WHY : '', crew.some((s) => per[s.id].restH) ? REST_WHY : ''].filter(Boolean),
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
      calc: Lw.issues.length ? Lw.issues.slice(0, 10).map((x) => `${x.sid ? `${name(st, x.sid)}${x.d != null ? ` 週${OS.WEEK[x.d]}` : ''}：` : ''}${x.rule}${x.text ? `（${x.text}）` : ''}`) : ['每日工時、兩班間隔、每 7 天例假和休息日、加班、兼職時數、可上班時段、請假都符合'],
      from: [ref('wkShifts', w, '排班', '')],
      to: [ref('wkCost', w, '人力成本（加班費）', '')],
      why: ['照勞基法檢查：每日含加班 ≤ 12 小時（第 32 條）、兩班間隔 ≥ 11 小時（第 34 條）、每 7 天 1 天例假和 1 天休息日（第 36 條）、每天超過 8 小時或每週超過 40 小時算加班（第 30、24 條）、每月加班含休息日上班 ≤ 46 小時（第 32、36 條）。', REST_WHY],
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
    const lines = D.attToday.map((x) => `${name(st, x.sid)}：${hm(x.in)}–${x.out != null ? hm(x.out) : `現在（${hm(D.now.min)}）`}，有薪 ${payTxt(st, x, D.now)}`);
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
      to: [...(cur ? [ref('prime', '', '主要成本率', '')] : []), ref('pl', ma(D, M), '淨利', ''), ref('contrib', ma(D, M), '扣掉變動成本後', ''), ...(L.insEst ? [ref('insM', '', '勞健保、勞退（雇主負擔）', '')] : [])],
      why: [r == null ? '依實際上下班時間 × 時薪；休息時間依規則扣除。' : r > 0.35 ? `人力成本占 ${pct(r, 1)}，比常見的 25%–35% 高：看排班的「多 2 人以上」時段能不能縮短，或營收是否偏低。` : r < 0.2 ? `人力成本占 ${pct(r, 1)}，偏低：注意尖峰是否缺人、出餐變慢。` : `人力成本占 ${pct(r, 1)}，在常見的 25%–35% 附近。`,
        `這裡只有時薪人員的打卡薪資；老闆自己的薪資、勞健保雇主負擔請放在「固定成本」${L.insEst ? `（照班表估算，勞健保、勞退雇主負擔每月約 ${money(L.insEst(st, D.now).total)}）` : ''}。`],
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
    wage: '打卡薪資以外另外發的工資：例如上一年度沒休完的特休折算（人員頁「特休與請假」按「登記已發」會自動記在這裡）。',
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
      calc: [...(F.items.length ? [...F.items.map((f) => `${f.name}：${money(f.amt)}`), `合計每月 ${money(F.fixedM)}`, `${mName(D, M)}已日結 ${F.n} 天：${money(F.fixedM)} × ${F.n} ÷ ${M.dim} 天 ＝ ${money(F.fixed)}（算進到目前為止的淨利）`] : ['還沒有設定固定成本']),
        L.insEst && L.crew(st).some((s) => s.wage > 0) ? (() => { const E = L.insEst(st, D.now); const set = L.insSet(D); return `勞健保、勞退雇主負擔照班表估算每月約 ${money(E.total)}${set ? `；這裡填 ${money(set)}${Math.abs(E.total - set) >= Math.max(3000, E.total * 0.2) ? `，差 ${money(Math.abs(E.total - set))}，請對一下繳款單` : ''}` : '；這裡還沒有勞健保這一項'}`; })() : ''].filter(Boolean),
      from: L.insEst ? [ref('insM', '', '勞健保、勞退（雇主負擔，估算）', '')] : [],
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
      calc: [...mine.map((x) => `${L.dayLabel(D.dates[w][x.d])} ${hm(x.s)}–${hm(x.e)}：有薪 ${OS.workH(x)} 小時${holTag(D.dates[w][x.d])}`), `合計 ${wkPayTxt(p, me.wage)}`],
      from: [],
      to: [ref('wkCost', w, '全店人力成本', '')],
      why: ['一班超過 4 小時扣 30 分鐘休息、超過 8.5 小時扣 1 小時；這是依班表的預估，實際薪資以打卡時間為準。', p.holH ? HOLI_WHY : ''].filter(Boolean),
      todo: [],
    };
  });

  /* ================= 設定值 ================= */
  def('setBase', 1, (st, D) => ({ title: '平常一天幾單', value: `${st.store.base} 單`, calc: ['在設定填的平常值'], from: [], to: [ref('fc', D.now.date, '今日預估', `${D.fc.n} 單`)], why: ['只在還沒有日結資料時用；有了日結就改用近 4 週同星期的平均。'], todo: [{ text: '去設定', view: 'settings', rank: 2 }] }));
  def('setCap', 1, (st, D) => ({ title: '每人每小時可處理幾單', value: `${st.store.capacity} 單`, calc: ['在設定填的數字'], from: [], to: [ref('need', `${D.now.date}|${peakH(st, D.now.date)}`, '尖峰需要人數', '')], why: ['數字越大，需要的人越少；請依員工實際熟練度調整。'], todo: [{ text: '去設定', view: 'settings', rank: 2 }] }));
  def('setTarget', 2, (st) => ({ title: '每日營收目標', value: money(st.store.target), calc: ['在設定填的目標'], from: [], to: [ref('mTarget', '', '本月目標', ''), ref('mProj', '', '月底預估', '')], why: ['日結的達成率、本月目標都用這個數字。'], todo: [{ text: '去設定', view: 'settings', rank: 2 }] }));

  /* ================= 每一筆資料也都點得開：班、打卡、請假換班、叫貨單、供應商、支出、人員、加盟店的對帳單和巡店 ================= */
  const BREAK = '有薪工時：一班超過 4 小時扣 30 分鐘休息、超過 8.5 小時扣 1 小時。';
  const paidH = (m) => OS.workH({ s: 0, e: m });
  const seeMoney = (D, sid) => D.mgr || (D.me && D.me.id === sid);
  const covRef = (D, date, min) => { const h = Math.floor(min / 60); const c = OS.HOURS.includes(h) && cell(D, date, h); return c ? ref('cov', `${date}|${h}`, `${L.md(date)} ${h}:00 排了／需要`, `${c.c.sched}／${c.c.need} 人`) : null; };
  const mon = (D, pre) => (pre === D.month.pre ? '' : pre); // 財務的月份參數：本月＝''
  const clean = (o) => ({ ...o, calc: o.calc.filter(Boolean), why: o.why.filter(Boolean), from: (o.from || []).filter(Boolean), to: (o.to || []).filter(Boolean), todo: o.todo || [] });

  def('shift', 1, (st, D, a) => {
    const sh = st.shifts.find((x) => x.id === a);
    if (!sh || (!D.mgr && sh.draft)) return null;
    const s = L.staffOf(st, sh.sid);
    const today = sh.date === D.now.date;
    const self = D.mgr || (D.me && D.me.id === sh.sid); // 員工看別人的班：只看班表，不看打卡和薪資
    const at = !self ? null : st.att.find((x) => x.shift === sh.id) || (today ? D.attOf(sh) : null);
    const h = OS.workH(sh);
    const wage = seeMoney(D, sh.sid) && s && s.wage;
    const miss = self && !at && today && sh.s + 5 < D.now.min && sh.e > D.now.min;
    const w = D.dates.findIndex((ds) => ds.includes(sh.date));
    return clean({
      title: `${s ? s.name : '（已離職）'} ${L.md(sh.date)} 的班`,
      value: `${hm(sh.s)}–${hm(sh.e)}`,
      calc: [`${L.dayLabel(sh.date)} ${hm(sh.s)}–${hm(sh.e)}：在店 ${h1((sh.e - sh.s) / 60)} 小時，扣休息後有薪 ${h} 小時${sh.draft ? '（草稿，還沒發布）' : ''}`,
        wage ? `班表預估薪資：${h} 小時 × 時薪 ${money(s.wage)} ＝ ${money(h * s.wage)}` : '',
        at ? `打卡上班 ${hm(at.in)}${at.late > 5 ? `：比班表晚 ${at.late} 分鐘，算遲到` : at.late > 0 ? `：晚 ${at.late} 分鐘（5 分鐘內不算遲到）` : '：準時'}` : '',
        at ? (at.out != null ? `打卡下班 ${hm(at.out)}：實際有薪 ${h1(paidH(L.workMin(at, D.now)))} 小時` : `還在上班：到現在 ${h1(L.workMin(at, D.now) / 60)} 小時`) : '',
        at && wage ? `照打卡算的人力成本 ${money(L.attCost(st, at, D.now))}` : '',
        !at && self ? (miss ? `班 ${hm(sh.s)} 開始，已經過了 ${D.now.min - sh.s} 分鐘還沒打卡` : sh.date < D.now.date || (today && sh.e <= D.now.min) ? '這個班沒有打卡紀錄' : '還沒到上班時間') : ''],
      from: [covRef(D, sh.date, sh.s)],
      to: [today && D.mgr ? ref('laborToday', '', '今天人力成本', '') : null, w >= 0 ? (D.mgr ? ref('wkStaff', `${sh.sid}|${w}`, `${s ? s.name : ''}${w ? '下週' : '本週'}工時`, '') : D.me.id === sh.sid ? ref('myWeek', w, `我${w ? '下週' : '本週'}的工時`, '') : null) : null],
      why: [miss ? '超過 5 分鐘還沒打卡，會出現在店長的「需要處理」：可能遲到、忘了打卡或沒來，請店長先聯絡本人。' : '',
        at && at.late > 5 ? '遲到會算進「人員」的本月遲到次數；常遲到的時段可以考慮調班。' : '',
        BREAK, self ? '薪資和人力成本照打卡時間算；班表是預估。' : '同事的打卡和薪資只有本人和店長看得到。'],
      todo: D.mgr ? [{ text: '看排班', view: 'schedule', rank: 2 }] : [],
    });
  });

  def('attRec', 1, (st, D, a) => {
    const at = st.att.find((x) => x.id === a);
    if (!at || (!D.mgr && at.sid !== D.me.id)) return null;
    const s = L.staffOf(st, at.sid);
    const sh = st.shifts.find((x) => x.id === at.shift);
    const m = L.workMin(at, D.now);
    const forgot = at.out == null && at.date < D.now.date;
    const wage = seeMoney(D, at.sid) && s && s.wage;
    return clean({
      title: `${s ? s.name : '（已離職）'} ${L.md(at.date)} 的打卡`,
      value: forgot ? '沒有下班紀錄' : `有薪 ${h1(L.attH(at, D.now))} 小時`,
      calc: [sh ? `班表 ${hm(sh.s)}–${hm(sh.e)}` : '沒有排班：臨時打卡',
        `上班 ${hm(at.in)}${sh ? (at.late > 5 ? `：晚 ${at.late} 分鐘，算遲到` : '：準時') : ''}`,
        forgot ? '沒有打下班卡：補登之前工時先算 0' : at.out == null ? `還在上班，到現在 ${h1(m / 60)} 小時` : `下班 ${hm(at.out)}${at.fixedBy ? `（${name(st, at.fixedBy)} 補登）` : ''}`,
        forgot ? '' : at.nb ? `在店 ${h1(m / 60)} 小時，標了「沒休到」：休息時間也算工時，有薪 ${h1(m / 60)} 小時` : `在店 ${h1(m / 60)} 小時，扣休息後有薪 ${h1(paidH(m))} 小時`,
        wage && !forgot ? payTxt(st, at, D.now) : ''],
      from: [sh ? ref('shift', sh.id, `${L.md(sh.date)} 的班`, `${hm(sh.s)}–${hm(sh.e)}`) : null],
      to: [D.mgr ? ref('staffM', at.sid, `${s ? s.name : ''}本月工時`, '') : null, D.mgr && at.date.startsWith(D.month.pre) ? ref('mLabor', '', '本月人力成本', '') : null],
      why: [forgot ? '忘記打下班卡：店長在「人員」補登下班時間後，工時和薪資才會算對。' : '', !sh ? '沒有排班的臨時打卡也會算工時；常常臨時支援的時段，代表排班可能少排了。' : '', BREAK],
      // 休息時間沒休到（忙到沒辦法休）：標記後休息時間也算工時（勞基法第 35 條）；員工標自己 7 天內的
      todo: [forgot && D.mgr ? { text: '去補登', view: 'team', rank: 2 } : null,
        at.out != null && (D.mgr || at.date >= L.addDays(D.now.date, -7)) ? { text: at.nb ? '取消「沒休到」' : '標記沒休到', act: 'attNb', id: at.id, rank: 1 } : null].filter(Boolean),
    });
  });

  const reqLine = (st, l) => `${name(st, l.sid)} ${l.kind && L.LVK && L.LVK[l.kind] ? L.LVK[l.kind].n : '請假'} ${L.dayLabel(l.date)}${l.why ? `（${l.why}）` : ''}`;
  const swapLine = (st, w) => { const sh = st.shifts.find((x) => x.id === w.shift); return `${name(st, w.from)} → ${name(st, w.to)} 換班${sh ? ` ${L.dayLabel(sh.date)} ${hm(sh.s)}–${hm(sh.e)}` : ''}`; };
  const ST3 = { pending: '待核准', ok: '已核准', no: '已退回' };
  def('leave', 1, (st, D, a) => {
    const l = st.leaves.find((x) => x.id === a);
    if (!l || (!D.mgr && l.sid !== D.me.id)) return null;
    const has = st.shifts.filter((x) => x.sid === l.sid && x.date === l.date && !x.draft);
    const K = L.LVK ? L.LVK[l.kind] : null;
    const p = K ? L.lvPay(st, l) : null;
    const chk = K && l.st === 'pending' ? L.lvCheck(st, D.now, l.sid, l.kind, l.date, l.h || 0, l.id) : null;
    return clean({
      title: `${K ? K.n : '請假'}：${name(st, l.sid)} ${L.md(l.date)}`,
      value: ST3[l.st] || l.st,
      calc: [`${reqLine(st, l)}・${l.logged ? `${L.md(l.at)} 店長補登` : l.at ? `${L.md(l.at)} 申請` : ''}`,
        has.length ? `這天排了 ${has.map((x) => `${hm(x.s)}–${hm(x.e)}`).join('、')}（有薪 ${sum(has, (x) => OS.workH(x))} 小時）${l.st === 'pending' ? '，核准後會自動移除' : ''}` : '這天沒有排班',
        K ? `假別：${K.n}（${K.law}）・${l.h} 小時${has.length ? '（照當天排班，最多 8 小時）' : '（沒有排班：用平常一天的工時）'}` : '還沒選假別：店長核准時可以補選，工資和天數才算得出來',
        p && (D.mgr || l.sid === D.me.id) && p.wage ? `${p.h} 小時 × 時薪 ${money(p.wage)}${p.rate < 1 ? ` × ${p.rate}` : ''} → ${L.lvPayText(p)}${p.note ? `（${p.note}）` : ''}` : K ? L.lvPayName(p ? p.rate : K.pay) : '',
        ...(chk ? [chk.block ? `核准前檢查：${chk.block}` : '', ...chk.warn] : [])],
      from: K && l.kind === 'annual' ? [ref(D.mgr ? 'al' : 'alMe', l.sid, '特休剩下的', '')] : [],
      to: [has.length ? covRef(D, l.date, has[0].s) : null, K ? ref('lvYear', l.sid, `${name(st, l.sid)}今年的請假`, '') : null],
      why: ['依 HR-01：請假要先申請，店長核准後當天的班自動移除。', K ? K.note : '', l.st === 'pending' && has.length ? '核准前先看那幾個小時會不會變成缺人（排班頁的人力熱圖），缺的話要找人補。' : ''],
      todo: D.mgr && l.st === 'pending' ? [{ text: '去核准', view: 'schedule', rank: 2 }] : [],
    });
  });
  def('swap', 1, (st, D, a) => {
    const w = st.swaps.find((x) => x.id === a);
    if (!w || (!D.mgr && w.from !== D.me.id && w.to !== D.me.id)) return null;
    const sh = st.shifts.find((x) => x.id === w.shift);
    const f = L.staffOf(st, w.from);
    const t = L.staffOf(st, w.to);
    const block = w.st === 'pending' && L.swapBlock ? L.swapBlock(st, D.now, D.me.id, w) : '';
    return clean({
      title: `換班：${name(st, w.from)} → ${name(st, w.to)}`,
      value: ST3[w.st] || w.st,
      calc: [swapLine(st, w), w.why ? `原因：${w.why}` : '',
        sh && D.mgr && f && t ? `人力成本差 ${OS.workH(sh)} 小時 × (${money(t.wage)} − ${money(f.wage)}) ＝ ${money(OS.workH(sh) * (t.wage - f.wage))}` : '',
        w.st === 'pending' && L.swapBlock ? (block ? `核准前檢查：${block}，核准不了` : `核准前檢查：${t ? t.name : '代班同事'}時間不重疊、當天沒請假，單日工時、每週工時、七休一、兩班間隔 11 小時都沒超過`) : ''],
      from: [sh ? ref('shift', sh.id, '這個班', `${hm(sh.s)}–${hm(sh.e)}`) : null],
      to: [],
      why: ['依 HR-01：換班要先找好代班同事再申請，店長核准後班表才會換人，兩個人都會收到通知。',
        w.st === 'pending' ? '代班同事自己答應了，所以可上班時段只提醒；時間重疊、當天請假或超過勞基法工時就核准不了（申請時查一次，核准時再查一次，因為中間班表可能又變了）。' : '',
        !block && sh && t && !L.okOn(st, w.to, sh.date, sh.s, sh.e) ? `${t.name}這天登記的可上班時段不包含這個班，核准前先確認。` : ''],
      todo: D.mgr && w.st === 'pending' ? [{ text: block ? '去退回' : '去核准', view: 'schedule', rank: 2 }] : [],
    });
  });
  def('reqs', 1, (st, D) => {
    const lv = D.mgr ? D.pendingLeaves : st.leaves.filter((l) => l.sid === D.me.id && l.st === 'pending');
    const sw = D.mgr ? D.pendingSwaps : st.swaps.filter((s) => s.from === D.me.id && s.st === 'pending');
    return clean({
      title: D.mgr ? '待核准的請假與換班' : '我的申請（待核准）',
      value: `${lv.length + sw.length} 件`,
      calc: lv.length + sw.length ? [...lv.map((l) => reqLine(st, l)), ...sw.map((w) => swapLine(st, w))] : ['目前沒有待核准的申請'],
      from: [],
      to: [D.mgr && lv.length + sw.length ? ref('alerts', '', '需要處理', '') : null],
      why: [D.mgr ? '待核准的申請會一直留在「需要處理」，越早核准，員工和代班的人越好安排。' : '店長核准或退回後會通知你；臨時請假請直接打給店長。'],
      todo: [{ text: '看申請', view: 'schedule', rank: 1 }],
    });
  });

  def('closeDue', 2, (st, D) => {
    const c = st.sales[D.now.date];
    const close = st.store.close || OS.END;
    const P = D.fin && D.fin.days.find((d) => d.date === D.now.date && d.pend != null);
    return clean({
      title: '今天的日結',
      value: c ? money(c.rev) : '還沒做',
      calc: [c ? `今天已日結：營收 ${money(c.rev)}、${c.orders} 單` : `今天還沒日結；${hm(close)} 打烊，打烊前 30 分鐘還沒做會出現在「需要處理」`,
        '打烊三步：盤點 → 日結 → 照建議叫貨（日結是第 2 步）',
        !c && P ? `今天的成本已經算進財務（食材 ${money(P.food)}、人力 ${money(P.labor)}），營收要等日結後才加進來` : ''],
      from: [],
      to: [ref('mRev', '', '本月營收', ''), ref('fc', L.addDays(D.now.date, 7), '下週同一天的預估', '')],
      why: ['日結的營收和單數是預估、排班、叫貨和財務的源頭：下週同一天的預估就用今天的單數。', '照抄 POS 的日結表：營收和單數必填；外送金額會用來算平台抽成。'],
      todo: c ? [] : [{ act: 'closeStep', id: 'close', text: '填日結', rank: 2 }],
    });
  });
  def('pubDue', 2, (st, D) => {
    const n0 = L.addDays(D.mon0, 7);
    const list = st.shifts.filter((x) => x.date >= n0 && x.date < L.addDays(n0, 7));
    const X = Sch.stats(D.v, 1);
    return clean({
      title: '下週班表',
      value: st.pub[n0] ? '已發布' : list.length ? `草稿 ${list.length} 個班` : '還沒排',
      calc: [`下週 ${L.md(n0)}–${L.md(L.addDays(n0, 6))}`, `已排 ${list.length} 個班、${X.hours} 小時`, `時段人力足夠 ${X.okSlots}／${X.slots}`, X.bad ? `勞基法違規 ${X.bad} 項，要先調整` : '勞基法沒有違規', st.pub[n0] ? '已發布，員工都收到通知' : '還沒發布，員工看不到'],
      from: [ref('wkSlots', 1, '下週時段足夠', ''), ref('wkLaw', 1, '下週勞基法', '')],
      to: [ref('wkCost', 1, '下週人力成本', '')],
      why: ['依 HR-01：班表每週四公布，員工提早知道才好安排，臨時換班也會變少。', '發布前員工看不到草稿；發布後每個人都會收到自己的班。'],
      todo: st.pub[n0] ? [] : [{ text: '去排下週', view: 'schedule', rank: 2 }],
    });
  });

  def('cmpItem', 1, (st, D, a) => {
    const c0 = D.cmp.all.find((x) => x.id === a);
    if (!c0) return null;
    const c = D.cmp.open.find((x) => x.id === a) || c0;
    const due = L.fromAbs(c.dueAt);
    const nowA = L.absMin(D.now.date, D.now.min);
    const end = c.fix ? L.absMin(c.fix.date, c.fix.t) : null;
    const reg = c.at || { date: c.date, t: c.t };
    return clean({
      title: `客訴：${L.CMP_CAT[c.cat]}（${L.md(c.date)}）`,
      value: c.st === 'done' ? '已結案' : L.leftText(c.dueAt - nowA),
      calc: [`發生：${L.dayLabel(c.date)} ${hm(c.t)}（${L.CMP_CH[c.ch]}）`, `${L.dayLabel(reg.date)} ${hm(reg.t)} ${name(st, c.by)} 登記，負責 ${name(st, c.to)}`,
        `${L.CMP_LVL[c.lvl]}：${L.CMP_DUE[c.lvl] / 60} 小時內結案 → 期限 ${L.dayLabel(due.date)} ${hm(due.t)}`,
        c.fix ? `${L.dayLabel(c.fix.date)} ${hm(c.fix.t)} 結案，花了 ${h1((end - L.absMin(reg.date, reg.t)) / 60)} 小時，${end <= c.dueAt ? '準時' : '超過期限'}` : `現在 ${hm(D.now.min)}：${c.dueAt < nowA ? '已經' : ''}${L.leftText(c.dueAt - nowA)}`,
        c.fix && c.fix.amt && D.mgr ? `補償：${L.CMP_FIX[c.fix.how]} ${money(c.fix.amt)}${c.fix.how === 'refund' ? '（POS 已扣，不另記支出）' : '，記到支出「客訴補償」'}` : '',
        c.fix ? `原因：${L.CMP_CAUSE[c.fix.cause]}${c.fix.note ? `（${c.fix.note}）` : ''}` : ''],
      from: [],
      to: [c.st !== 'done' ? ref('cmpOpen', '', D.mgr ? '待處理客訴' : '指派給我的客訴', '') : null, D.mgr ? ref('cmpCat', c.cat, `${L.CMP_CAT[c.cat]}（近 30 天）`, '') : null, D.mgr && c.fix ? ref('cmpTime', '', '平均結案時間', '') : null, D.mgr && c.fix && c.fix.amt ? ref('cmpComp', '', '本月補償', '') : null],
      why: [DUE_WHY, c.lvl === 'high' ? '嚴重客訴（異物、吃了不舒服、受傷）期限最短，登記當下就通知老闆。' : '',
        c.st !== 'done' && c.dueAt < nowA ? '已經超過期限：客人等越久越容易變成網路負評，先打電話或回覆平台。' : ''],
      todo: [],
    });
  });
  def('cmpHour', 2, (st, D, a) => {
    const h = +a;
    const r30 = D.cmp.r30;
    const list = r30.filter((c) => Math.floor(c.t / 60) === h);
    const share = list.length / Math.max(1, r30.length);
    const hs = L.hourShare(h);
    return clean({
      title: `${h}:00–${h + 1}:00 的客訴（近 30 天）`,
      value: `${list.length} 件`,
      calc: [...list.slice(0, 6).map((c) => cmpLine(st, c)), list.length > 6 ? `還有 ${list.length - 6} 件` : '',
        `近 30 天共 ${r30.length} 件，這個小時占 ${pct(share)}`, `這個小時的單量平常占一天的 ${pct(hs)}（來客曲線）`],
      from: [covRef(D, D.now.date, h * 60)],
      to: [ref('cmpM', '', '本月客訴', '')],
      why: [list.length && share > hs * 1.5 ? '客訴的比例比單量的比例高很多：這個時段可能人手不夠或備料來不及，排班和備料先看這裡。' : list.length ? '客訴的比例和單量的比例差不多：單量多的時段客訴本來就會多一點。' : '這個小時近 30 天沒有客訴。'],
      todo: [],
    });
  });
  def('cmpMine', 1, (st, D) => {
    const xs = D.cmp.mine;
    return clean({
      title: '我登記的客訴',
      value: `${xs.length} 件`,
      calc: xs.length ? [...xs.slice(0, 6).map((c) => `${cmpLine(st, c)}・${c.st === 'done' ? '已結案' : '處理中'}`), `已結案 ${xs.filter((c) => c.st === 'done').length} 件`] : ['還沒有登記過'],
      from: [],
      to: [],
      why: ['客人反映的事先照客人的話記下來，店長會指派、處理和決定補償；結案後你也看得到結果。'],
      todo: [],
    });
  });

  /* ================= Google 評論：同步 → 交給客服同事 → 公關風險 → 回覆／轉客訴 ================= */
  const revLine = (x) => `${L.md(x.date)} ${hm(x.t)}・${x.stars} 星：${L.cmpCut(x.text || '（沒有文字）', 18)}`;
  const REV_DUE_WHY = '回覆期限從同步進來的時間開始算：高風險 2 小時、中 24 小時、低 72 小時；超過會出現在「需要處理」。';
  const revOf = (D, a) => D.rev && D.rev.all.find((x) => x.id === a);
  def('revSync', 1, (st, D) => {
    const R = D.rev;
    const y = R.sync;
    const cs = R.cfg.cs.map((id) => name(st, id));
    return clean({
      title: 'Google 評論怎麼進來',
      value: y ? `${L.md(y.date)} ${hm(y.t)}` : '還沒同步',
      calc: [st.demo ? '試用版：評論是虛構的，客人發文後大約 25 分鐘「同步」進來' : R.cfg.place ? `連結的店家：${R.meta && R.meta.name ? R.meta.name : R.cfg.name || R.cfg.place}` : '還沒連結 Google 店家（評論頁的設定）',
        y ? `上次同步：${L.dayLabel(y.date)} ${hm(y.t)}，新的 ${y.n} 則${y.upd ? `、客人改過的 ${y.upd} 則` : ''}` : '還沒同步過',
        `客服同事：${cs.length ? cs.join('、') : '沒有設定（交給店長）'}`,
        `目前 ${R.all.length} 則${D.mgr ? '' : '交給你的'}評論，待回覆 ${R.open.length} 則`],
      from: [],
      to: [ref('revOpen', '', D.mgr ? '待回覆' : '交給我的', ''), D.mgr ? ref('revRating', '', 'Google 評分', '') : null],
      why: ['正式版由伺服器用 Google Places API 抓評論，金鑰只放在伺服器；打開評論頁、上次同步超過 30 分鐘就會自動再抓一次，也可以按「立即同步」。',
        'Google 每次最多給 5 則「最相關」的評論，看不到店家已經回覆了哪些，所以回覆後要在這裡按「記為已回覆」；要從系統直接回覆到 Google，需要再申請 Google 商家檔案授權。',
        '超過 30 天的舊評論（第一次同步會抓到）只留紀錄，不指派、不算期限。'],
      todo: [{ text: '看評論', view: 'rev', rank: 1 }],
    });
  });
  def('revOpen', 1, (st, D) => {
    const R = D.rev;
    const list = D.mgr ? R.open : R.mine;
    return clean({
      title: D.mgr ? '待回覆的評論' : '交給我的評論',
      value: `${list.length} 則`,
      calc: list.length ? [...list.slice(0, 6).map((x) => `${revLine(x)}・${L.REV_LVL[x.rk.lvl]}風險・${x.st === 'check' ? '等店長確認・' : ''}${L.leftText(x.left)}・${name(st, x.to)}`), list.length > 6 ? `還有 ${list.length - 6} 則` : '',
        D.mgr && R.over.length ? `其中 ${R.over.length} 則超過期限` : '', D.mgr && R.check.length ? `其中 ${R.check.length} 則高風險的回覆等店長確認` : ''] : ['目前沒有要回覆的評論'],
      from: [ref('revSync', '', '評論怎麼進來', '')],
      to: [ref('alerts', '', '需要處理', ''), D.mgr ? ref('revTime', '', '平均回覆時間', '') : null, D.mgr ? ref('revHigh', '', '公關風險高', '') : null],
      why: [REV_DUE_WHY, '排序：高風險的排最前面，再照期限。', D.mgr ? '中、高風險的一定要回；低風險（通常是好評）可以標「不需回覆」。' : '高風險的回覆要店長確認；低風險的（通常是好評）可以標「不需回覆」。'],
      todo: [{ text: '看評論', view: 'rev', rank: 1 }],
    });
  });
  def('revHigh', 2, (st, D) => {
    const R = D.rev;
    return clean({
      title: '公關風險高的評論',
      value: `${R.high.length} 則`,
      calc: R.high.length ? R.high.map((x) => `${revLine(x)}・${x.rk.score} 分・${L.leftText(x.left)}・${name(st, x.to)}`) : ['目前沒有'],
      from: R.high.slice(0, 4).map((x) => ref('revRisk', x.id, `${x.stars} 星・${L.md(x.date)}`, `${x.rk.score} 分`)),
      to: [ref('revOpen', '', '待回覆', ''), ref('alerts', '', '需要處理', '')],
      why: ['高風險＝分數 60 以上，或 3 星以下又提到吃了不舒服、衛生、受傷：這種評論最容易被轉傳、上新聞或被檢舉。', '一進來就通知店長和老闆；2 小時內要回，客服同事寫的回覆要店長確認。'],
      todo: [{ text: '看評論', view: 'rev', rank: 1 }],
    });
  });
  def('revRule', 2, (st, D) => ({
    title: '公關風險怎麼算',
    value: '0–100 分',
    calc: ['星等：1 星 +30、2 星 +18、3 星 +6、4 星 0、5 星 −10',
      ...L.REV_KW.map((g) => `提到${g.name}（例如「${g.w.filter((w) => typeof w === 'string').slice(0, 3).join('、')}」）+${g.pts}${g.sev ? '・嚴重' : ''}`),
      '寫了 120 字以上 +5、3 個以上驚嘆號 +4、點名同事 +6',
      '同一類近 30 天已經有 2 件以上客訴或負評 +10、3 星以下抓進來超過 24 小時還沒回 +10',
      '60 分以上，或 3 星以下又提到嚴重的事 → 高；30 分以上、2 星以下、或 3 星有抱怨 → 中；其他 → 低'],
    from: [],
    to: [ref('revHigh', '', '公關風險高', ''), ref('revOpen', '', '待回覆', '')],
    why: ['分數是幫忙排先後，不是判斷客人說的對不對：每一則都要看內容。', '前面有「沒有、不會、無」的字不算（例如「沒有蟑螂」）。', '健康、衛生、受傷的事最容易被轉傳或檢舉，所以就算分數不到 60 也算高風險。'],
    todo: [],
  }));
  def('revRisk', 1, (st, D, a) => {
    const x = revOf(D, a);
    if (!x) return null;
    const pos = x.rk.reasons.filter((r) => r.pts !== 0);
    return clean({
      title: `公關風險：${x.stars} 星評論（${L.md(x.date)}）`,
      value: `${L.REV_LVL[x.rk.lvl]}・${x.rk.score} 分`,
      calc: [...pos.map((r) => `${r.pts > 0 ? '+' : ''}${r.pts}　${r.text}`), pos.length ? `合計 ${pos.reduce((n, r) => n + r.pts, 0)} 分${x.rk.score !== pos.reduce((n, r) => n + r.pts, 0) ? `，限制在 0–100 → ${x.rk.score} 分` : ''}` : '沒有加分的項目：0 分',
        x.rk.lvl === 'high' ? (x.rk.score >= 60 ? '60 分以上 → 高風險' : '3 星以下又提到嚴重的事 → 高風險') : x.rk.lvl === 'mid' ? '30 分以上、2 星以下或 3 星有抱怨 → 中風險' : '→ 低風險'],
      from: [ref('revRule', '', '風險怎麼算', '')],
      to: [ref('revItem', x.id, '這則評論', ''), D.mgr && x.rk.lvl === 'high' ? ref('revHigh', '', '公關風險高', '') : null, x.cmp ? ref('cmpItem', x.cmp, '轉成的客訴', '') : null,
        ...(D.mgr ? x.rk.groups.filter((g) => D.rev.grp[g]).slice(0, 2).map((g) => ref('revGrp', g, `${(L.REV_KW.find((k) => k.k === g) || {}).name}（近 30 天）`, '')) : [])],
      why: [...x.rk.acts, x.stars <= 3 ? '回覆時先道歉、說明改善的做法；不要在留言裡爭論，也不要請客人刪評論。' : '好評也回：謝謝客人，其他人看到店家有在回，會比較放心。'],
      todo: [],
    });
  });
  def('revItem', 1, (st, D, a) => {
    const x = revOf(D, a);
    if (!x) return null;
    const nowA = L.absMin(D.now.date, D.now.min);
    const due = x.dueAt != null ? L.fromAbs(x.dueAt) : null;
    const rp = x.reply;
    const end = rp ? L.absMin(rp.date, rp.t) : null;
    return clean({
      title: `Google ${x.stars} 星評論（${L.md(x.date)}）`,
      value: L.REV_ST[x.st],
      calc: [`發表：${L.dayLabel(x.date)} ${hm(x.t)}・${x.author}`, x.at ? `同步進來：${L.dayLabel(x.at.date)} ${hm(x.at.t)}${x.to ? `，交給 ${name(st, x.to)}${D.rev.cfg.cs.includes(x.to) ? (D.rev.cfg.cs[0] === x.to ? '（客服第一順位）' : '（客服同事）') : ''}` : ''}` : '',
        due ? `${L.REV_LVL[x.lvl]}風險：${L.REV_DUE[x.lvl] / 60} 小時內回覆 → 期限 ${L.dayLabel(due.date)} ${hm(due.t)}` : x.st === 'old' ? '超過 30 天的舊評論：只留紀錄，不算期限' : '',
        rp ? `${L.dayLabel(rp.date)} ${hm(rp.t)} ${name(st, rp.by)}回覆${rp.ok ? '（店長確認）' : ''}，${x.at ? `花了 ${h1((end - L.absMin(x.at.date, x.at.t)) / 60)} 小時，` : ''}${x.dueAt == null || end <= x.dueAt ? '準時' : '超過期限'}`
          : x.skip ? `${name(st, x.skip.by)}標為不需回覆：${x.skip.why}` : due ? `現在 ${hm(D.now.min)}：${x.dueAt < nowA ? '已經' : ''}${L.leftText(x.dueAt - nowA)}` : '',
        x.st === 'check' && x.draft ? `${name(st, x.draft.by)} ${L.md(x.draft.date)} ${hm(x.draft.t)} 寫好回覆，等店長確認` : '',
        x.cmp ? '已經轉成客訴（網路評論），由店長追蹤到結案' : '', x.edits ? `客人改過 ${x.edits} 次評論，風險重新算過` : ''],
      from: [ref('revSync', '', '評論怎麼進來', ''), ref('revRisk', x.id, '公關風險', `${x.rk.score} 分`)],
      to: [L.revOpen(x) ? ref('revOpen', '', D.mgr ? '待回覆' : '交給我的', '') : null, x.cmp ? ref('cmpItem', x.cmp, '轉成的客訴', '') : null, D.mgr && rp ? ref('revTime', '', '平均回覆時間', '') : null, D.mgr ? ref('revStars', x.stars, `${x.stars} 星（近 30 天）`, '') : null],
      why: [REV_DUE_WHY, x.lvl === 'high' ? '高風險：一進來就通知店長和老闆，客服同事寫的回覆要店長確認。' : '',
        L.revOpen(x) && x.dueAt < nowA ? '已經超過期限：負評掛著沒人回，看到的人會覺得店家不在乎，先回一則簡短的道歉。' : ''],
      todo: L.revOpen(x) ? [{ text: '去回覆', view: 'rev', rank: 1 }] : [],
    });
  });
  def('revMine', 1, (st, D) => {
    const xs = D.rev.myDone;
    return clean({
      title: '我回覆的評論',
      value: `${xs.length} 則`,
      calc: xs.length ? xs.slice(0, 6).map((x) => `${revLine(x)}・${L.md(x.reply.date)} 回覆`) : ['還沒有回覆過'],
      from: [],
      to: [ref('revOpen', '', '交給我的', '')],
      why: ['回覆記錄在系統裡，店長看得到誰在什麼時候回了什麼。', '回覆的內容要貼到 Google 才算真的回覆了。'],
      todo: [],
    });
  });
  def('revRating', 2, (st, D) => {
    const R = D.rev;
    const n30 = R.r30.length;
    return clean({
      title: 'Google 評分',
      value: R.rating != null ? `${R.rating.toFixed(1)} ★` : '—',
      calc: [R.rating != null ? `Google 上的評分 ${R.rating.toFixed(1)}，共 ${OS.group(R.count)} 則（Google 給的數字，上次同步時）` : '還沒同步，沒有 Google 的評分',
        n30 ? `近 30 天抓到 ${n30} 則：${[5, 4, 3, 2, 1].map((s) => `${s} 星 ${R.dist[s - 1]}`).join('、')}，平均 ${R.avg30.toFixed(1)}` : '近 30 天沒有新的評論',
        R.count ? `再多一則 1 星，評分大約變成 ${((R.rating * R.count + 1) / (R.count + 1)).toFixed(2)}；多一則 5 星，大約變成 ${((R.rating * R.count + 5) / (R.count + 1)).toFixed(2)}` : ''],
      from: [ref('revSync', '', '評論怎麼進來', '')],
      to: [5, 4, 3, 2, 1].filter((s) => R.dist[s - 1]).map((s) => ref('revStars', s, `${s} 星（近 30 天）`, `${R.dist[s - 1]} 則`)),
      why: ['評分是所有評論的平均，評論越多越難拉動；新開的店或評論少的店，幾則低分就會掉很多。', '近 30 天的平均比總評分低，代表最近有狀況，要看負評在抱怨什麼。'],
      todo: [],
    });
  });
  def('revStars', 2, (st, D, a) => {
    const s = Math.round(+a);
    const R = D.rev;
    const list = R.r30.filter((x) => x.stars === s);
    return clean({
      title: `${s} 星評論（近 30 天）`,
      value: `${list.length} 則`,
      calc: [...list.slice(0, 6).map((x) => `${revLine(x)}・${L.REV_ST[x.st]}`), list.length > 6 ? `還有 ${list.length - 6} 則` : '', `近 30 天共 ${R.r30.length} 則，${s} 星占 ${pct(list.length / Math.max(1, R.r30.length))}`],
      from: [],
      to: [ref('revRating', '', 'Google 評分', '')],
      why: [s <= 2 ? '1、2 星最拉低評分，也最常被轉傳：每一則都要回，有具體事件的轉成客訴追蹤。' : s === 3 ? '3 星通常是「還可以，但有地方不滿意」：回覆時謝謝客人，說明會改善的地方。' : '好評也回：謝謝客人，提到客人喜歡的餐點或服務。'],
      todo: [],
    });
  });
  def('revGrp', 2, (st, D, a) => {
    const g = L.REV_KW.find((k) => k.k === a);
    if (!g) return null;
    const R = D.rev;
    const list = R.neg30.filter((x) => x.rk.groups.includes(g.k));
    return clean({
      title: `負評提到「${g.name}」（近 30 天）`,
      value: `${list.length} 則`,
      calc: [...list.slice(0, 6).map((x) => `${revLine(x)}・提到「${(x.rk.hits.find((h) => h.k === g.k) || { found: [] }).found.join('、')}」`), `每一則 +${g.pts} 分${g.sev ? '；3 星以下提到這類就算高風險' : ''}`],
      from: [ref('revRule', '', '風險怎麼算', '')],
      to: [g.cat ? ref('cmpCat', g.cat, `${L.CMP_CAT[g.cat]}客訴（近 30 天）`, '') : null, ref('revRating', '', 'Google 評分', '')],
      why: [list.length >= 2 ? '同一件事一直被寫進負評，代表不是偶發：看客訴的魚骨圖找原因，從根本改。' : '先看這一則的內容，有具體事件就轉成客訴追蹤。', g.sev ? '健康、衛生、受傷的事最容易被轉傳或檢舉，回覆時不承認也不否認，先請客人私下聯絡。' : ''],
      todo: [],
    });
  });
  def('revNeg', 2, (st, D) => {
    const R = D.rev;
    const grp = L.REV_KW.filter((g) => R.grp[g.k]).sort((a, b) => R.grp[b.k] - R.grp[a.k]);
    return clean({
      title: '負評在抱怨什麼（近 30 天）',
      value: `${R.neg30.length} 則`,
      calc: R.neg30.length ? [...R.neg30.slice(0, 6).map((x) => `${revLine(x)}・${x.rk.groups.map((g) => (L.REV_KW.find((k) => k.k === g) || {}).name).join('、') || '沒有提到特定的事'}`), R.neg30.length > 6 ? `還有 ${R.neg30.length - 6} 則` : '',
        grp.length ? `一則可能提到好幾件事：${grp.map((g) => `${g.name} ${R.grp[g.k]}`).join('、')}` : ''] : ['近 30 天沒有 3 星以下的評論'],
      from: [],
      to: grp.slice(0, 4).map((g) => ref('revGrp', g.k, g.name, `${R.grp[g.k]} 則`)),
      why: ['3 星以下算負評；每一則照內容找出提到的事（同一組關鍵字），前面有「沒有、不會」的不算。', '最多的那一類先改：通常也會出現在客訴的魚骨圖裡。'],
      todo: [],
    });
  });
  def('revTime', 2, (st, D) => {
    const R = D.rev;
    return clean({
      title: '評論平均回覆時間（本月）',
      value: R.avgH != null ? `${R.avgH.toFixed(1)} 小時` : '—',
      calc: R.rep.length ? [...R.rep.slice(0, 6).map((x) => `${revLine(x)}・${h1((L.absMin(x.reply.date, x.reply.t) - L.absMin(x.at.date, x.at.t)) / 60)} 小時・${name(st, x.reply.by)}`), R.rep.length > 6 ? `還有 ${R.rep.length - 6} 則` : '',
        `平均＝從同步進來到記為回覆的時間加起來 ÷ ${R.rep.length} 則`, `準時 ${R.onTime}／${R.rep.length} 則`] : ['本月還沒有回覆過評論'],
      from: [ref('revOpen', '', '待回覆', '')],
      to: [],
      why: ['回得越快，客人和其他看評論的人越覺得店家有在處理；負評最好 24 小時內回。', '時間從同步進來開始算，所以同步越勤，數字越準。'],
      todo: [],
    });
  });

  def('staffM', 2, (st, D, a) => {
    const s = L.staffOf(st, a);
    if (!s) return null;
    const M = D.month;
    const att = st.att.filter((x) => x.sid === a && x.date.startsWith(M.pre)).sort((x, y) => (x.date + String(x.in).padStart(4, '0')).localeCompare(y.date + String(y.in).padStart(4, '0')));
    const hrs = M.hours[a] || 0;
    const late = att.filter((x) => x.late > 5).length;
    return clean({
      title: `${s.name} 本月工時與薪資`,
      value: s.wage ? `${hrs.toFixed(1)} 小時・${money(hrs * s.wage)}` : `${hrs.toFixed(1)} 小時`,
      calc: [`本月打卡 ${att.length} 次`, ...att.slice(-5).map((x) => `${L.md(x.date)} ${hm(x.in)}–${x.out != null ? hm(x.out) : '（還在上班或沒打下班卡）'}：有薪 ${h1(paidH(L.workMin(x, D.now)))} 小時`),
        att.length > 5 ? `…前面還有 ${att.length - 5} 次` : '', s.wage ? `合計 ${hrs.toFixed(1)} 小時 × 時薪 ${money(s.wage)} ＝ ${money(hrs * s.wage)}` : `合計 ${hrs.toFixed(1)} 小時（沒有設定時薪）`,
        `遲到 ${late} 次（晚 5 分鐘以上）`, s.role === 'staff' ? (s.ft ? '全職' : `兼職，每週最多 ${s.cap} 小時`) : L.ROLE[s.role]],
      from: att.length ? [ref('attRec', att[att.length - 1].id, '最近一次打卡', '')] : [],
      to: [ref('mLabor', '', '本月人力成本', money(M.labor)), s.wage > 0 && L.insOne ? ref('insP', s.id, '每月勞健保、勞退（雇主負擔）', money(L.insOne(st, D.now, s.id).ins.total)) : null],
      why: [BREAK, '這是照打卡算的估計；加班費、勞健保、獎金另外算，實際以薪資單為準。', late >= 3 ? '本月遲到 3 次以上：可以了解原因，或調整到比較適合的班。' : ''],
      todo: [],
    });
  });
  /* ---------- 人事成本：勞健保、勞退（雇主負擔）、最低工資（live-staffing.js 的 L.insEst／L.minWageChk） ---------- */
  const pp = (x) => `${+(x * 100).toFixed(3)}%`;
  const INS_RE = /勞健保|勞保|健保|勞退/;
  const insSet = (D) => (D.fin ? sum((D.fin.items || []).filter((f) => INS_RE.test(f.name)), (f) => f.amt) : null);
  L.insSet = insSet;
  const INS_SRC = (Y) => `${Y.year} 年的費率：勞保普通事故 ${pp(Y.li)}＋就業保險 ${pp(Y.ei)}（雇主付 70%）、職災保險 ${pp(Y.occ)}（餐飲業 0.12%＋上下班 0.07%，雇主全付）、工資墊償基金 ${pp(Y.fund)}、健保 ${pp(Y.nhi)}（雇主付 60%，含平均眷口 ${Y.nhiDep} 人）、勞退 ${pp(Y.pen)}。級距照勞保局、健保署公告的分級表。`;
  const INS_NOTE = '月薪照近 4 週排班估；實際要照每個人真的月薪申報投保薪資，薪資調整後要跟著調。金額以勞保局、健保署的繳款單為準。';
  const NHI_DRAFT = '健保 116 年的分級表還是草案（第 1 級 30,900），以健保署公告為準。';
  def('insP', 2, (st, D, a) => {
    const [sid, date] = String(a || '').split('|');
    const r = L.insOne(st, D.now, sid, date || undefined);
    if (!r) return null;
    const I = r.ins;
    const { g, er, Y } = I;
    const yr = date ? `，${+date.slice(0, 4)} 年起` : '';
    const low = (x) => (x > I.monthly ? '（最低一級）' : '');
    return clean({
      title: `${r.name}每月的勞健保、勞退（雇主負擔${yr}）`,
      value: money(I.total),
      calc: [r.n ? `近 ${r.n} 週的班：${r.weeks.map((w) => `${L.md(w.mon)} 那週 ${w.h} 小時`).join('、')}，平均每週 ${r.wkH} 小時` : `還沒有排班紀錄，先用每週 ${r.wkH} 小時估`,
        `月薪（估）＝ ${r.wkH} 小時 × ${money(r.wage)} × 52 ÷ 12 ＝ ${money(r.monthly)}`,
        `勞保：投保薪資 ${money(g.li)}${I.part ? '（部分工時的級距）' : low(g.li)} × ${pp(Y.li)} × 雇主 70% ＝ ${money(er.li)}`,
        `就業保險：${money(g.li)} × ${pp(Y.ei)} × 70% ＝ ${money(er.ei)}`,
        `職災保險：投保薪資 ${money(g.occ)}${low(g.occ)} × ${pp(Y.occ)}，雇主全付 ＝ ${money(er.occ)}`,
        `工資墊償基金：${money(g.li)} × ${pp(Y.fund)} ＝ ${money(er.fund)}`,
        I.nhiOn ? `健保：投保金額 ${money(g.nhi)}${low(g.nhi)} × ${pp(Y.nhi)} × 雇主 60% × ${1 + Y.nhiDep} 人 ＝ ${money(er.nhi)}` : `健保：平均每週 ${r.wkH} 小時，未滿 ${L.NHI_MIN_WK} 小時，可以用其他身分加保（這裡不算）`,
        `勞退：月提繳工資 ${money(g.pen)} × ${pp(Y.pen)} ＝ ${money(er.pen)}`,
        `合計每月 ${money(I.total)}，是月薪的 ${pct(I.total / Math.max(1, I.monthly), 1)}`],
      from: [ref('staffM', sid, `${r.name}本月工時`, '')],
      to: [ref('insM', date || '', date ? `${+date.slice(0, 4)} 年起全店` : '全店每月雇主負擔', '')],
      why: ['這些錢不在時薪裡，是店裡另外要付的：勞保、就保、職災、工資墊償跟勞保一起繳；健保、勞退分開繳。',
        r.ft ? '全職的人投保薪資最低就是最低工資那一級。' : '兼職月薪沒有到最低工資時，勞保可以用部分工時的級距；職災、健保最低還是最低工資那一級。兼職平均每週 12 小時以上（或每個工作日都上班），健保要在店裡加保（衛福部 110 年函釋）。',
        INS_SRC(Y), I.nhiDraft ? NHI_DRAFT : '', INS_NOTE],
      todo: [{ text: '看人員', view: 'team', rank: 2 }],
    });
  });
  def('insM', 2, (st, D, a) => {
    const date = a || '';
    const E = L.insEst(st, D.now, date || undefined);
    const Nx = date ? null : L.insNext(st, D.now);
    const set = D.rank >= 3 ? insSet(D) : null;
    return clean({
      title: date ? `${E.year} 年起每月的勞健保、勞退（雇主負擔）` : '每月的勞健保、勞退（雇主負擔）',
      value: money(E.total),
      calc: [...E.rows.map((r) => `${r.name}：月薪約 ${money(r.monthly)} → ${money(r.ins.total)}`),
        `勞保 ${money(E.er.li)} ＋ 就保 ${money(E.er.ei)} ＋ 職災 ${money(E.er.occ)} ＋ 墊償 ${money(E.er.fund)} ＋ 健保 ${money(E.er.nhi)} ＋ 勞退 ${money(E.er.pen)} ＝ ${money(E.total)}`,
        E.pay ? `是月薪合計 ${money(E.pay)} 的 ${pct(E.rate, 1)}` : '',
        Nx ? `${+Nx.date.slice(0, 4)} 年 1 月 1 日起（費率、級距換新的，時薪和工時不變）：每月約 ${money(Nx.next.total)}，${Nx.diff >= 0 ? '多' : '少'} ${money(Math.abs(Nx.diff))}` : '',
        set == null ? '' : set ? `固定成本填的勞健保 ${money(set)}，${set < E.total ? `少算 ${money(E.total - set)}` : set > E.total ? `比估算多 ${money(set - E.total)}` : '跟估算一樣'}` : '固定成本還沒有勞健保這一項'],
      from: E.rows.map((r) => ref('insP', date ? `${r.sid}|${date}` : r.sid, r.name, money(r.ins.total))),
      to: [D.rank >= 3 ? ref('fixedM', '', '每月固定成本', '') : null, Nx ? ref('insM', Nx.date, `${+Nx.date.slice(0, 4)} 年起`, money(Nx.next.total)) : null],
      why: [INS_SRC(E.Y), E.nhiDraft ? NHI_DRAFT : '', INS_NOTE,
        '人力成本（打卡）只算時薪；這些錢和老闆自己的薪資、勞健保一樣，請放在「固定成本」，淨利和損益兩平才算得準。'],
      todo: [{ text: '看人員', view: 'team', rank: 2 }, D.rank >= 3 ? { text: '去修改固定成本', view: 'finance', rank: 3 } : null].filter(Boolean),
    });
  });
  def('minWage', 2, (st, D) => {
    const W = L.minWageChk(st, D.now);
    const n = W.next;
    return clean({
      title: '最低工資',
      value: n ? `${L.md(n.date)} 起時薪 ${money(n.h)}` : `時薪 ${money(W.cur.h)}`,
      calc: [`${W.cur.year} 年：月薪 ${money(W.cur.m)}、時薪 ${money(W.cur.h)}`,
        W.below.length ? `時薪低於現在最低工資的：${W.below.map((x) => `${x.name} ${money(x.wage)}`).join('、')}` : '現在每個人的時薪都不低於最低工資',
        n ? `${+n.date.slice(0, 4)} 年 1 月 1 日起：月薪 ${money(n.m)}、時薪 ${money(n.h)}（還有 ${n.days} 天）` : '',
        ...(n ? n.rows.map((r) => `${r.name}：時薪 ${money(r.wage)} → ${money(r.to)}，每週約 ${r.wkH} 小時，月薪 ${money(r.m1)} → ${money(r.m2)}（多 ${money(r.pay)}）${r.ins ? `，勞健保勞退多 ${money(r.ins)}` : ''}`) : []),
        n && n.rows.length ? `每月約多付 ${money(n.extra)}` : n ? '每個人的時薪都已經不低於新的最低工資' : ''],
      from: [...W.below, ...(n ? n.rows : [])].map((r) => ref('insP', r.sid, `${r.name}的勞健保`, '')),
      to: [ref('insM', '', '每月雇主負擔', '')],
      why: ['最低工資法：時薪、月薪都不能低於最低工資，由最低工資審議會每年審議，通常 1 月 1 日生效。',
        '2027 年：月薪 30,900 元、時薪 205 元（115 年 9 月 24 日審議通過、行政院核定；勞保局的投保薪資分級表第 1 級也改成 30,900）。',
        '時薪調整後，勞保、健保的投保薪資和勞退提繳工資要跟著申報調整；勞保局會主動調整原本在最低一級的人。',
        n && n.rows.length ? '時薪在「人員」頁按「編輯」修改；排班的人力成本、薪資估算會照新的時薪算。' : ''],
      todo: [{ text: '到人員調整時薪', view: 'team', rank: 2 }],
    });
  });
  /* ---------- 請假與特休（live-leave.js 的 L.alOf／L.lvYear／L.lvPay） ---------- */
  const AL_LAW = '勞基法第 38 條：6 個月以上未滿 1 年 3 天；1 年以上 7 天；2 年以上 10 天；3 年以上每年 14 天；5 年以上每年 15 天；10 年以上每 1 年加 1 天，最多 30 天。';
  const AL_WEEK = '這裡用週年制（施行細則第 24 條）：從到職日起算，滿 6 個月的 3 天在之後 6 個月內休，之後每個到職週年一段。遞延到下一年、曆年制還沒做。';
  const AL_PAY = '年度終結或離職時沒休完的特休：天數 × 一日工資（前一天的正常工作時間工資），在發薪日或年度終結後 30 天內發給（勞基法第 38 條第 4 項、施行細則第 24-1 條）；不能因為沒休完就消失。';
  const AL_PT = (A) => (A.r < 1 ? `兼職照工時比例（勞動部問答）：近 ${A.n || 4} 週平均每週 ${A.wkH} 小時 ÷ 全職 40 小時 ＝ ${A.r}${A.guess ? '（還沒有排班紀錄，先用約定的每週上限估）' : ''}` : '');
  const alCalcLines = (A) => {
    const C = A.cur;
    if (A.noHire) return ['還沒有填到職日：到「人員」按「編輯」填好，才算得出年資和特休'];
    const sen = `到職日 ${L.ymdText(A.hire)}，到今天年資 ${L.senText(A.mo || 0)}`;
    if (!C) return [sen, A.next ? `還沒有特休：${L.ymdText(A.next.from)} 滿 6 個月，開始有 ${A.next.days} 天` : ''];
    return [sen, `這一年（${L.alSpan(C)}）：年資滿 ${C.k ? `${C.k} 年` : '6 個月'} → ${C.days} 天`, AL_PT(A),
      `${C.days} 天 × 8 小時${A.r < 1 ? ` × ${A.r}` : ''} ＝ ${C.hours} 小時`,
      `已休或已核准 ${C.used} 小時（${C.list.filter((l) => l.st === 'ok').length} 次）${C.pend ? `、待核准 ${C.pend} 小時` : ''}`,
      `剩 ${C.hours} − ${C.used} ＝ ${C.left} 小時（約 ${h1(C.left / (8 * A.r))} 天），${L.ymdText(C.to)} 到期，還有 ${C.daysLeft} 天`,
      A.wage ? `沒休完的折算：${C.left} 小時 × 時薪 ${money(A.wage)} ＝ ${money(C.pay)}` : '',
      A.next ? `下一年 ${L.ymdText(A.next.from)} 起：${A.next.days} 天` : ''];
  };
  const alRefs = (st, A) => [A.r < 1 ? ref('insP', A.sid, `${A.name}近 4 週的班`, `每週 ${A.wkH} 小時`) : null, ref('lvYear', A.sid, `${A.name}今年的請假`, '')];
  def('al', 2, (st, D, a) => {
    const A = L.alOf(st, D.now, a);
    if (!A) return null;
    const C = A.cur;
    return clean({
      title: `${A.name}的特休`,
      value: A.noHire ? '還沒填到職日' : C ? `剩 ${C.left} 小時` : '還沒有特休',
      calc: [...alCalcLines(A), C ? (C.noted ? `${L.ymdText(C.noted)} 已告知本人` : `還沒告知本人（${L.ymdText(C.noteBy)} 前）`) : '',
        A.prev ? `上一年（${L.alSpan(A.prev)}）：${A.prev.hours} 小時，休了 ${A.prev.used} 小時${A.prev.paid ? `，${L.ymdText(A.prev.paid.date)} 登記折算 ${money(A.prev.paid.amt)}` : A.prev.left > 0 ? `，沒休 ${A.prev.left} 小時 → 折算 ${money(A.prev.pay)}` : '，都休完了'}` : ''],
      from: alRefs(st, A),
      to: [C ? ref('alNote', a, '告知排休', C.noted ? '已告知' : '') : null, A.prev ? ref('alPayDue', a, '上一年沒休完的折算', '') : null],
      why: [AL_LAW, AL_WEEK, AL_PAY, '特休由員工排定，店裡有急迫需求或員工有個人原因，雙方可以協商調整（第 38 條第 2 項）。'],
      todo: [C && !C.noted ? { text: '告知排休', act: 'alNotice', id: a, rank: 2 } : null, A.prev && !A.prev.paid && A.prev.left > 0 && A.prev.to >= (st.created || '') ? { text: `登記已發 ${money(A.prev.pay)}`, act: 'alPay', id: a, rank: 2 } : null, A.noHire ? { text: '填到職日', act: 'staffEdit', id: a, rank: 2 } : null].filter(Boolean),
    });
  });
  def('alNote', 2, (st, D, a) => {
    const A = L.alOf(st, D.now, a);
    if (!A || !A.cur) return null;
    const C = A.cur;
    const late = !C.noted && D.now.date > C.noteBy;
    return clean({
      title: `告知${A.name}排特休`,
      value: C.noted ? `${L.md(C.noted)} 已告知` : late ? '超過 30 天期限' : `${L.md(C.noteBy)} 前`,
      calc: [`${L.ymdText(C.from)} 起符合特休條件：${C.days} 天（${C.hours} 小時）`, `30 天內要告知：${L.ymdText(C.from)} ＋ 30 天 ＝ ${L.ymdText(C.noteBy)}`,
        C.noted ? `${L.ymdText(C.noted)} 已告知，相隔 ${L.dayGap(C.from, C.noted)} 天` : `今天是第 ${L.dayGap(C.from, D.now.date)} 天${late ? '，已經超過期限，請盡快告知' : ''}`],
      from: [ref('al', a, `${A.name}的特休`, `${C.days} 天`)],
      to: [],
      why: ['勞基法第 38 條第 3 項、施行細則第 24 條第 2 項：勞工符合特休條件的時候，雇主要在 30 天內告知勞工排定特休。',
        '按「告知排休」會傳通知給本人（天數、到期日、怎麼排），並把告知日期記下來；年底對帳或勞檢時看得到。', AL_WEEK],
      todo: C.noted ? [] : [{ text: '告知排休', act: 'alNotice', id: a, rank: 2 }],
    });
  });
  def('alExp', 2, (st, D, a) => {
    const A = L.alOf(st, D.now, a);
    if (!A || !A.cur) return null;
    const C = A.cur;
    return clean({
      title: `${A.name}特休快到期`,
      value: `剩 ${C.left} 小時`,
      calc: [`這一年 ${L.alSpan(C)}，${L.ymdText(C.to)} 到期，還有 ${C.daysLeft} 天`, `${C.hours} 小時，已休或已核准 ${C.used} 小時，剩 ${C.left} 小時`,
        A.wage ? `沒休完的要折算：${C.left} 小時 × ${money(A.wage)} ＝ ${money(C.pay)}` : ''],
      from: [ref('al', a, `${A.name}的特休`, '')],
      to: [],
      why: ['到期前先跟本人確認要不要排休：休假是員工的權利，沒休完也不會消失，到期後要折算工資。', AL_PAY,
        '排休時看排班頁的人力熱圖，先排在離峰的日子，對人力影響最小。'],
      todo: [{ text: '去排班', view: 'schedule', rank: 2 }],
    });
  });
  def('alPayDue', 2, (st, D, a) => {
    const A = L.alOf(st, D.now, a);
    const P = A && A.prev;
    if (!P) return null;
    return clean({
      title: `${A.name}上一年度沒休完的特休`,
      value: P.paid ? `${L.md(P.paid.date)} 已登記 ${money(P.paid.amt)}` : P.left > 0 ? money(P.pay) : '都休完了',
      calc: [`${L.alSpan(P)}：${P.days} 天 × 8 小時${A.r < 1 ? ` × ${A.r}` : ''} ＝ ${P.hours} 小時`, `休了 ${P.used} 小時，沒休 ${P.left} 小時`,
        A.wage ? `${P.left} 小時 × 時薪 ${money(A.wage)} ＝ ${money(P.pay)}` : '', `最晚 ${L.ymdText(P.payBy)}（年度終結後 30 天）跟薪資一起發`],
      from: [ref('al', a, `${A.name}的特休`, '')],
      to: [ref('expCat', 'wage|', '本月薪資補發', '')],
      why: [AL_PAY, '按「登記已發」會記一筆支出「薪資補發（特休折算等）」，本月損益會算進去，也會通知本人。',
        '雙方約定把沒休完的天數遞延到下一年也可以（第 38 條第 4 項但書），下一年度終結還沒休完的再折算；這裡還沒做遞延。'],
      todo: P.paid || !(P.left > 0) ? [] : [{ text: '登記已發', act: 'alPay', id: a, rank: 2 }],
    });
  });
  def('alMe', 1, (st, D) => {
    const A = L.alOf(st, D.now, D.me.id);
    if (!A) return null;
    const C = A.cur;
    return clean({
      title: '我的特休',
      value: A.noHire ? '還沒填到職日' : C ? `剩 ${C.left} 小時` : '還沒有特休',
      calc: [...alCalcLines(A), ...(C ? C.list.map((l) => `${L.dayLabel(l.date)} ${l.h} 小時・${l.st === 'ok' ? '已核准' : '待核准'}`) : [])],
      from: [ref('lvYear', D.me.id, '我今年的請假', '')],
      to: [],
      why: [AL_LAW, '特休由你自己排：到排班頁「申請請假」選「特休」，店長核准後當天的班會移除、照給工資。', AL_PAY],
      todo: [{ text: '去申請', view: 'schedule', rank: 1 }],
    });
  });
  def('alNoHire', 2, (st, D) => {
    const xs = L.alAll(st, D.now).filter((x) => x.noHire);
    return clean({
      title: '還沒填到職日',
      value: `${xs.length} 人`,
      calc: xs.length ? xs.map((x) => `${x.name}：沒有到職日`) : ['每個人都填了到職日'],
      from: [],
      to: xs.map((x) => ref('al', x.sid, `${x.name}的特休`, '')),
      why: ['到職日用來算年資和特休天數；離職結清、勞健保加保日期也會用到。', AL_LAW],
      todo: xs.slice(0, 3).map((x) => ({ text: `填${x.name}的到職日`, act: 'staffEdit', id: x.sid, rank: 2 })),
    });
  });
  def('lvYear', 1, (st, D, a) => {
    const sid = a || D.me.id;
    if (!D.mgr && sid !== D.me.id) return null;
    const s = L.staffOf(st, sid);
    if (!s) return null;
    const yr = D.now.date.slice(0, 4);
    const by = L.lvYear(st, sid, yr);
    const ks = Object.keys(L.LVK).filter((k) => by[k]);
    const xs = st.leaves.filter((l) => l.sid === sid && l.st !== 'no' && l.date.startsWith(yr) && l.kind).sort((x, y) => x.date.localeCompare(y.date));
    const pays = xs.map((l) => ({ l, p: L.lvPay(st, l) })).filter((x) => x.p);
    return clean({
      title: `${s.name} ${yr} 年的請假`,
      value: `${xs.length} 天`,
      calc: [...(ks.length ? ks.map((k) => `${L.LVK[k].n}：${by[k].n} 天、${by[k].h} 小時${L.LVK[k].cap && L.LVK[k].per === 'year' ? `（一年 ${L.LVK[k].cap} 天）` : ''}${by[k].pend ? `，其中 ${by[k].pend} 天待核准` : ''}`) : ['今年還沒有請假']),
        by.period || by.sick ? `病假上限算的天數：病假 ${by.sick ? by.sick.n : 0} ＋ 超過 3 天的生理假 ${Math.max(0, (by.period ? by.period.n : 0) - 3)} ＝ ${L.sickDays(by)} 天（30 天內工資折半）` : '',
        by.personal || by.family ? `事假（含家庭照顧假）：${(by.personal ? by.personal.n : 0) + (by.family ? by.family.n : 0)} 天（一年 14 天）` : '',
        ...(D.mgr && s.wage ? pays.slice(-6).map(({ l, p }) => `${L.md(l.date)} ${L.LVK[l.kind].n} ${p.h} 小時 × ${money(p.wage)}${p.rate < 1 ? ` × ${p.rate}` : ''} → ${L.lvPayText(p)}`) : []),
        D.mgr && s.wage && pays.length ? `今年有薪假的工資合計 ${money(sum(pays, (x) => x.p.amt))}，不給工資的 ${money(sum(pays, (x) => x.p.ded))}` : ''],
      from: [],
      to: [ref(D.mgr ? 'al' : 'alMe', sid, '特休', '')],
      why: ['假別和工資：特休、婚假、喪假、公假、產檢假、陪產檢及陪產假照給；病假一年 30 天內折半；生理假減半；事假、家庭照顧假不給。',
        '婚、喪、公假、家庭照顧假、生理假、產檢假、陪產檢及陪產假不能扣全勤獎金；病假扣全勤要照比例，一年 10 天內不能有不利處分（勞工請假規則第 9、9-1 條，性別平等工作法第 21 條）。',
        '這裡的天數照曆年（1 月 1 日起）算；有薪假的工資不在「人力成本（打卡）」裡，發薪時要另外算。'],
      todo: [],
    });
  });
  def('lateM', 2, (st, D) => {
    const M = D.month;
    const xs = st.att.filter((x) => x.date.startsWith(M.pre) && x.late > 5);
    return clean({
      title: '本月遲到',
      value: `${xs.length} 次`,
      calc: xs.length ? xs.slice(-8).map((x) => `${L.md(x.date)} ${name(st, x.sid)}：${hm(x.in)} 上班，晚 ${x.late} 分鐘`) : ['本月還沒有人遲到'],
      from: [],
      to: [],
      why: ['打卡比班表晚 5 分鐘以上才算遲到。', '同一個人或同一個時段常遲到，可以先了解原因（交通、課表），再調整班表。'],
      todo: [],
    });
  });
  def('wkStaff', 1, (st, D, a) => {
    const [sid, w0] = String(a).split('|');
    const w = +w0 || 0;
    if (!D.mgr && sid !== D.me.id) return null;
    const s = L.staffOf(st, sid);
    if (!s) return null;
    const Lw = Sch.law(D.v, w);
    const p = Lw.per[sid] || { hours: 0, ot: 0, pay: 0 };
    const mine = Sch.shifts(D.v, w).filter((x) => x.sid === sid && (D.mgr || !x.draft)).sort((x, y) => x.d - y.d || x.s - y.s);
    const iss = Lw.issues.filter((i) => i.sid === sid);
    return clean({
      title: `${s.name}${w ? '下週' : '本週'}的工時`,
      value: `${p.hours} 小時${p.ot ? `・加班 ${p.ot} 小時` : ''}${p.restH ? `・休息日 ${p.restH} 小時` : ''}`,
      calc: [...mine.map((x) => `${L.dayLabel(D.dates[w][x.d])} ${hm(x.s)}–${hm(x.e)}：有薪 ${OS.workH(x)} 小時${x.d === p.restD ? '（第 6 個上班日，休息日上班）' : x.d === p.offD ? '（第 7 個上班日，例假上班）' : holTag(D.dates[w][x.d])}${x.draft ? '（草稿）' : ''}`), mine.length ? '' : '這週沒有排班',
        `合計 ${p.hours} 小時${p.ot ? `，加班 ${p.ot} 小時（每天超過 8 小時或一週超過 40 小時，取多的）` : ''}${p.restH ? `，休息日上班 ${p.restH} 小時（算進每月 46 小時加班上限）` : ''}`,
        s.wage ? wkPayTxt(p, s.wage) : '',
        s.role === 'staff' && !s.ft ? `兼職每週最多 ${s.cap} 小時${p.hours > s.cap ? `：多排了 ${h1(p.hours - s.cap)} 小時` : ''}` : '',
        ...iss.map((i) => `${i.lvl === 'bad' ? '違規' : '提醒'}：${i.rule}（${i.text}）`)],
      from: [],
      to: [D.mgr ? ref('wkCost', w, `${w ? '下週' : '本週'}人力成本`, '') : null, iss.length ? ref('wkLaw', w, '勞基法檢查', '') : null],
      why: [iss.some((i) => i.lvl === 'bad') ? '有違反勞基法的班：要先調整再發布。' : '', p.ot ? '加班費照勞基法第 24 條：每天加班的前 2 小時多給 1/3、再 2 小時多給 2/3（這裡用 0.34、0.67 估）。可以把部分時段改給工時還不多的人。' : '', p.restH ? REST_WHY : '', p.holH ? HOLI_WHY : '', BREAK],
      todo: D.mgr ? [{ text: '看排班', view: 'schedule', rank: 2 }] : [],
    });
  });
  def('org', 2, (st, D, a) => {
    const xs = st.staff.filter((s) => s.active && s.role === 'staff' && s.area === a);
    if (!xs.length) return null;
    const cap = sum(xs, (s) => (s.ft ? 40 : s.cap || 0));
    return clean({
      title: `${a === 'kitchen' ? '廚房' : a === 'floor' ? '外場' : L.AREA[a]}的人力`,
      value: `${xs.length} 人`,
      calc: [...xs.map((s) => `${s.name}：${s.ft ? '全職（每週約 40 小時）' : `兼職，每週最多 ${s.cap} 小時`}${D.rank >= 2 ? `・時薪 ${money(s.wage)}` : ''}`), `全職 ${xs.filter((s) => s.ft).length} 人、兼職 ${xs.filter((s) => !s.ft).length} 人，每週最多可排約 ${cap} 小時`],
      from: [],
      to: [ref('wkSlots', 0, '本週時段足夠', '')],
      why: ['每一組能排的時數上限，決定 AI 排班排得出多少時段；尖峰常缺人時，先看是哪一組的人不夠。'],
      todo: [],
    });
  });

  def('po', 1, (st, D, a) => {
    const p = st.pos.find((x) => x.id === a);
    if (!p) return null;
    const i = st.ing.find((x) => x.id === p.iid) || { name: '（已刪除的食材）', unit: '' };
    const arr = p.st === 'arrived' && p.arr;
    const less = arr && p.got != null && p.got !== p.qty;
    return clean({
      title: `叫貨單 ${p.id}`,
      value: `${i.name} ${qty(p.qty, i.unit)}`,
      calc: [`${L.dayLabel(p.date)} ${hm(p.at)}${p.by ? ` ${name(st, p.by)}` : ''} 叫貨：${i.name} ${qty(p.qty, i.unit)}，${p.sup}`,
        D.mgr ? `金額：${qty(p.qty, i.unit)} × 單價 ${money(p.qty ? p.cost / p.qty : 0)} ＝ ${money(p.cost)}` : '',
        p.ship ? `總部 ${L.md(p.ship.date)} ${hm(p.ship.at)} 出貨` : '',
        arr ? `${L.md(arr.date)} ${hm(arr.at)} 驗收 ${qty(p.got != null ? p.got : p.qty, i.unit)}${less ? `（少 ${qty(p.qty - p.got, i.unit)}）` : ''}` : `在途：${L.dueText(p, D.now)}`],
      from: [i.id ? ref('ing', p.iid, i.name, '') : null],
      to: [D.mgr ? ref('mFood', p.date.startsWith(D.month.pre) ? '' : p.date.slice(0, 7), '食材成本', '') : null, !arr ? ref('inbound', '', '叫貨在途', '') : null, D.mgr && st.hq && p.sup === '中央廚房' ? ref('sup', `中央廚房|${mon(D, p.date.slice(0, 7))}`, '供應商：中央廚房', '') : null],
      why: [arr ? '驗收後庫存才會增加；到貨少的照實收量入庫。' : '貨到了請廚房按「驗收」，填實際收到的量，庫存和成本才會對。',
        D.mgr ? '叫貨金額算在叫貨那天的食材成本（不是用掉那天）。' : '',
        st.hq && p.sup === '中央廚房' ? '中央廚房的物料款：加盟店在下個月的總部對帳單一起付；直營店是內部調撥。' : ''],
      todo: arr ? [] : [{ act: 'receive', id: p.id, text: '驗收', rank: 1 }],
    });
  });
  def('sup', 2, (st, D, a) => {
    const [sn, m0] = String(a).split('|');
    const { M, F } = fm(st, D, m0);
    const x = F.sup[sn];
    if (!x) return null;
    const list = st.pos.filter((p) => (p.sup || '其他') === sn && p.date.startsWith(M.pre));
    const by = {};
    list.forEach((p) => { by[p.iid] = (by[p.iid] || 0) + p.cost; });
    const share = x.cost / Math.max(1, M.po);
    return clean({
      title: `供應商：${sn}（${mName(D, M)}）`,
      value: money(x.cost),
      calc: [`${mName(D, M)}叫貨 ${x.n} 張，合計 ${money(x.cost)}`, ...Object.entries(by).sort((p, q) => q[1] - p[1]).slice(0, 5).map(([iid, c]) => `${(st.ing.find((y) => y.id === iid) || { name: '（已刪除）' }).name}：${money(c)}`),
        `占全部叫貨 ${money(M.po)} 的 ${pct(share)}`],
      from: [],
      to: [ref('mFood', ma(D, M), '食材成本', '')],
      why: [share >= 0.4 ? '叫貨集中在這一家：量大有議價空間，但也要有第二家備用，避免缺貨。' : '叫貨分散在幾家：比較不怕單一供應商缺貨。', sn === '中央廚房' && st.hq ? '中央廚房是總部指定的供應商：物料款會進總部對帳單，到貨少的照實收量算。' : ''],
      todo: [],
    });
  });
  def('exp', 2, (st, D, a) => {
    if (!a) {
      const F = D.fin;
      return clean({
        title: '本月支出紀錄',
        value: `${F.exp.length} 筆・${money(sum(F.exp, (e) => e.amt))}`,
        calc: [...Object.keys(F.byCat).sort((p, q) => F.byCat[q] - F.byCat[p]).map((c) => `${L.EXP[c]}：${money(F.byCat[c])}`), `合計 ${money(sum(F.exp, (e) => e.amt))}（臨時採購 ${money(F.byCat.food || 0)} 算食材，其他 ${money(F.other)} 算其他支出）`],
        from: [],
        to: [ref('expM', '', '其他支出', ''), ref('mFood', '', '食材成本', '')],
        why: ['店長和老闆在「財務 → 登記支出」記的每一筆；客訴補償結案時會自動記一筆。'],
        todo: [],
      });
    }
    const e = (st.exp || []).find((x) => x.id === a);
    if (!e) return null;
    const m0 = mon(D, e.date.slice(0, 7));
    return clean({
      title: `支出：${e.note || L.EXP[e.cat]}`,
      value: money(e.amt),
      calc: [`${L.dayLabel(e.date)} ${hm(e.at || 0)} ${name(st, e.by)} 登記`, `類別：${L.EXP[e.cat] || e.cat}`, e.cat === 'food' ? '算進食材成本（臨時採購）' : '算進其他支出',
        e.cmp ? '這筆是客訴補償：結案時自動記的' : '', e.amt >= 3000 ? '3,000 元以上：店長登記時會通知老闆' : ''],
      from: [],
      to: [e.cat === 'food' ? ref('mFood', m0, '食材成本', '') : ref('expM', m0, '其他支出', ''), ref('expCat', `${e.cat}|${m0}`, L.EXP[e.cat], ''), ref('finDay', e.date, `${L.md(e.date)} 的損益`, '')],
      why: ['支出算在登記的那一天：每日損益那一天的「食材」或「其他」就包含這一筆。'],
      todo: [],
    });
  });
  def('per100', 2, (st, D, a) => {
    const { M, F } = fm(st, D, a);
    if (!M.rev) return null;
    const own = D.rank >= 3 && !F.hidden;
    const p = (x) => Math.round((x / M.rev) * 100);
    const left = own ? F.net : M.rev - F.varCost;
    const parts = [['食材', M.food], ['人力', M.labor], [L.feeName(F), F.fee], ['其他支出', F.other], ...(own ? [['固定成本', F.fixed]] : [])];
    return clean({
      title: `${mName(D, M)}每收 100 元`,
      value: `${own ? '最後剩' : '扣掉後剩'} ${p(left)} 元`,
      calc: [...parts.map(([l, v]) => `${l} ${money(v)} ÷ 營收 ${money(M.rev)} × 100 ＝ ${p(v)} 元`), `100 − ${parts.map(([, v]) => p(v)).join(' − ')} ≈ ${p(left)} 元（四捨五入，可能差 1 元）`],
      from: [ref('mFood', ma(D, M), '食材', ''), ref('mLabor', ma(D, M), '人力', ''), ref('fee', ma(D, M), L.feeName(F), ''), ref('expM', ma(D, M), '其他支出', ''), own ? ref('fixedM', ma(D, M), '固定成本', '') : null],
      to: [own ? ref('pl', ma(D, M), '淨利', '') : ref('contrib', ma(D, M), '扣掉變動成本後', '')],
      why: ['把每一塊錢拆開看：哪一項吃掉最多，就從那一項先改。', own ? '一般餐廳每收 100 元最後剩 8–20 元。' : '扣掉變動成本後剩的錢，還要付房租、老闆薪資這些固定成本。'],
      todo: [],
    });
  });
  def('flow', 1, (st, D) => {
    const steps = L.flow(st, D);
    const nm0 = { done: '已完成', now: '該做了', todo: '還沒到' };
    return clean({
      title: '今天的流程',
      value: `${steps.filter((x) => x.state === 'done').length}／${steps.length} 完成`,
      calc: steps.map((x, i) => `${i + 1}. ${x.title}：${x.sub}（${nm0[x.state]}）`),
      from: [],
      to: [],
      why: [`依你的角色（${L.ROLE[D.me.role]}）和現在的時間排出今天要做的事；做完會自動打勾。`, '「該做了」是時間到了，或有東西在等你（例如貨到了、有人還沒打卡）。'],
      todo: [],
    });
  });

  // 加盟連鎖的門市：總部對帳單、巡店改善、總部 SOP、總部菜單、開放加盟前的準備度
  def('bill', 3, (st, D, a) => {
    const C = L.chain;
    const b = D.hq && D.hq.bills.find((x) => x.id === a);
    if (!b) return null;
    const mn = `${+b.mon.slice(5)} 月`;
    return clean({
      title: `${mn}總部對帳單`,
      value: money(b.total),
      calc: [`${mn}日結 ${b.days} 天${b.from ? `（${L.md(b.from)}–${L.md(b.to)}）` : ''}，營收合計 ${money(b.rev)}`,
        `權利金：${money(b.rev)} × ${(b.pct * 100).toFixed(1)}% ＝ ${money(b.roy)}`, `行銷基金：${money(b.rev)} × ${(b.mkt * 100).toFixed(1)}% ＝ ${money(b.mktAmt)}`,
        `中央廚房物料：${b.cenN} 張叫貨單 ＝ ${money(b.cen)}（到貨少的照實收量）`, `合計 ${money(b.roy)} ＋ ${money(b.mktAmt)} ＋ ${money(b.cen)} ＝ ${money(b.total)}`,
        ...(b.pay || []).map((x) => `${L.md(x.date)} 付款 ${money(x.amt)}（${C.PAY_HOW[x.how] || x.how}）`), `已付 ${money(b.paidAmt)}，還要付 ${money(b.left)}，${L.dayLabel(b.due)} 前`, `狀態：${b.label}`],
      from: [ref('mRev', b.mon === D.month.pre ? '' : b.mon, `${mn}營收`, money(b.rev)), ref('fee', b.mon === D.month.pre ? '' : b.mon, `${mn}抽成＋權利金`, ''), ref('sup', `中央廚房|${b.mon === D.month.pre ? '' : b.mon}`, '供應商：中央廚房', '')],
      to: [],
      why: ['權利金和行銷基金照日結的營收算，跟財務頁「抽成＋權利金」裡的是同一筆；物料款可以對「供應商：中央廚房」。',
        b.st === 'sent' ? '金額沒問題就按確認；有疑問寫清楚哪裡，總部回覆後會重開。' : b.st === 'ask' ? '你提出的疑問總部會回覆，重開後再確認一次。' : '',
        b.over ? `已經超過 ${L.md(b.due)} 的付款期限，總部會提醒。` : ''],
      todo: [],
    });
  });
  def('fix', 2, (st, D, a) => {
    const C = L.chain;
    const [aid, item] = String(a).split('|');
    const au = ((st.hq && st.hq.audits) || []).find((x) => x.id === aid);
    const f = au && au.fixes.find((x) => x.item === item);
    if (!f) return null;
    const it = C.AUDIT_ITEMS.find((x) => x.id === item);
    const over = f.st === 'open' && D.now.date > f.due;
    return clean({
      title: '巡店改善事項',
      value: f.st === 'ok' ? '已結案' : f.st === 'done' ? '等總部確認' : over ? '逾期' : `${L.md(f.due)} 前`,
      calc: [`${L.dayLabel(au.date)} ${au.by} 巡店：${au.score} 分（${C.grade(au.score)}）`, it ? `不合格的項目：${it.sec}・${it.t}` : '', `看到的：${f.text}`,
        `要在 ${C.AUDIT_FIX_DAYS} 天內改善 → ${L.dayLabel(f.due)} 前回報`, f.done ? `${L.md(f.done.date)} ${f.done.by} 回報：${f.done.note}` : over ? `已經過了期限 ${Math.round((Date.parse(D.now.date) - Date.parse(f.due)) / 864e5)} 天，還沒回報` : '還沒回報',
        ...(f.hist || []).map((x) => `${L.md(x.date)} ${x.text}`)],
      from: [],
      to: [],
      why: ['巡店不合格的項目會變成改善事項：店長回報怎麼改善，總部督導確認後才結案；不行就退回並寫原因，期限延 2 天。', over ? '逾期會出現在總部的「需要總部處理」，督導會來追。' : ''],
      todo: [],
    });
  });
  def('hqDoc', 1, (st, D, a) => {
    const d = st.docs.find((x) => x.id === a);
    if (!d || !d.upd) return null;
    const act = L.active(st);
    const read = act.filter((s) => d.upd.ack.includes(s.id));
    const me = d.upd.ack.includes(D.me.id);
    return clean({
      title: `${d.id}《${d.title}》${d.ver}`,
      value: D.mgr ? `已讀 ${read.length}／${act.length} 人` : me ? '你已讀' : '你還沒讀',
      calc: [`總部 ${L.dayLabel(d.upd.date)} 更新到 ${d.ver}`, `改了什麼：${d.upd.chg || '內容更新'}`,
        D.mgr ? `已讀：${read.map((s) => s.name).join('、') || '還沒有人'}` : '', D.mgr && read.length < act.length ? `還沒讀：${act.filter((s) => !d.upd.ack.includes(s.id)).map((s) => s.name).join('、')}` : ''],
      from: [],
      to: [],
      why: ['總部的 SOP 門市不能改，每家店同時換成新版；已讀人數總部看得到，太少會請店長在朝會提醒。'],
      todo: me ? [] : [{ act: 'hqDocRead', id: d.id, text: '看內容', rank: 1 }],
    });
  });
  def('menu', 1, (st, D, a) => {
    const C = L.chain;
    const m = (st.menu || []).find((x) => x.id === a);
    if (!m) return null;
    const now = C.priceOn(m, D.now.date);
    return clean({
      title: `${m.name}（${C.MENU_CAT[m.cat] || ''}）`,
      value: money(now),
      calc: [`現在售價 ${money(now)}`, m.next ? (m.next.from > D.now.date ? `總部已設定：${L.dayLabel(m.next.from)} 起改成 ${money(m.next.price)}（${m.next.price >= m.price ? '+' : '−'}${money(Math.abs(m.next.price - m.price))}）` : `${L.md(m.next.from)} 起從 ${money(m.price)} 調成 ${money(m.next.price)}`) : '',
        m.portion ? `標準份量：${m.portion}` : ''],
      from: [],
      to: [],
      why: ['菜單和售價由總部統一，每家店一樣；到了生效日各店的菜單自動換。', '標準份量是出餐和巡店檢查的依據，也是算食材成本的基準。'],
      todo: [],
    });
  });
  def('ready', 2, (st, D, a) => {
    const C = L.chain;
    const r = C.ready(st, D).find((x) => x.k === a);
    if (!r) return null;
    const lines = {
      days: [`已經做了日結的天數：${Object.keys(st.sales).length} 天`],
      net: D.rank >= 3 && D.fin ? [`本月淨利 ${money(D.fin.net)} ÷ 營收 ${money(D.month.rev)}`, `本月已日結 ${D.fin.n} 天（少於 ${C.MINDAYS} 天先不判斷）`] : ['淨利只有老闆看得到'],
      prime: [`（食材 ${money(D.month.food)} ＋ 人力 ${money(D.month.labor)}）÷ 營收 ${money(D.month.rev)}`],
      cmp: ['近 30 天客訴件數 ÷ 近 30 天單數 × 1,000；逾期＝超過期限還沒結案'],
      sop: [`知識中心的文件 ${st.docs.length} 份`],
      tasks: [`設定裡有標準時間的每日任務 ${st.tasks.filter((t) => !t.date).length} 項`],
      central: [`供應商是中央廚房的食材：${st.ing.filter((i) => /中央廚房/.test(i.sup || '')).map((i) => i.name).join('、') || '沒有'}`],
    };
    return clean({
      title: `開放加盟前的準備度：${r.label}`,
      value: r.value,
      calc: [...(lines[a] || []), `標準：${r.need}`, r.ok == null ? '看不到，不判斷' : r.ok ? '已達成' : '還沒達成'],
      from: [a === 'prime' ? ref('prime', '', '主要成本率', '') : a === 'net' ? ref('pl', '', '淨利', '') : a === 'cmp' ? ref('cmpM', '', '本月客訴', '') : null],
      to: [],
      why: ['加盟店照第一家店複製：第一家店的數字穩、流程寫成 SOP 和每日任務、味道靠中央廚房一致，加盟主才做得起來。'],
      todo: [],
    });
  });
  // 建議頁：四象限和總計
  def('advQ', 2, (st, D, a) => {
    const open = (D.advice || []).filter((x) => !x.mark);
    const Q = { hot: ['馬上處理', (x) => x.lvl === 'high' && x.imp < 10000], top: ['先做', (x) => x.lvl === 'high' && x.imp >= 10000], low: ['有空再做', (x) => x.lvl !== 'high' && x.imp < 10000], plan: ['排進計畫', (x) => x.lvl !== 'high' && x.imp >= 10000] };
    const q = Q[a];
    if (!q) return null;
    const xs = open.filter(q[1]).sort((x, y) => y.imp - x.imp);
    return clean({
      title: `四象限：${q[0]}`,
      value: `${xs.length} 項`,
      calc: [`急不急：${a === 'hot' || a === 'top' ? '「先處理」等級' : '不是「先處理」等級'}；金額：每月影響${a === 'top' || a === 'plan' ? ' 1 萬以上' : '不到 1 萬'}`, ...xs.map((x) => `${x.title}${x.kind !== 'none' ? `：${x.kind === 'gain' ? '每月約 +' : '每月約多花 '}${money(x.imp)}` : ''}`)],
      from: xs.slice(0, 4).map((x) => ref('adv', x.id, x.title, '')),
      to: [],
      why: ['先做「急又金額大」的，再做「急但金額小」的；不急的照金額排進計畫。'],
      todo: [],
    });
  });
  def('advSum', 2, (st, D, a) => {
    const all = D.advice || [];
    const open = all.filter((x) => !x.mark);
    const pick = { gain: open.filter((x) => x.kind === 'gain'), cost: open.filter((x) => x.kind === 'cost'), high: open.filter((x) => x.lvl === 'high'), done: all.filter((x) => x.mark) }[a];
    if (!pick) return null;
    const T = { gain: '全部做到，每月約多', cost: '補上缺口要多花', high: '要先處理', done: '已處理' };
    const money0 = a === 'gain' || a === 'cost';
    return clean({
      title: T[a],
      value: money0 ? money(sum(pick, (x) => x.imp)) : `${pick.length} 項`,
      calc: pick.length ? [...pick.map((x) => `${x.title}${money0 ? `：${money(x.imp)}` : x.mark ? `（${x.mark.st === 'done' ? '採用' : '略過'}）` : ''}`), money0 ? `合計 ${money(sum(pick, (x) => x.imp))}` : ''] : ['目前沒有'],
      from: pick.slice(0, 5).map((x) => ref('adv', x.id, x.title, '')),
      to: [],
      why: [a === 'gain' ? '每一項都用保守的比例估（例如 10%），加起來是全部做到的上限，實際要看執行。' : a === 'cost' ? '補人、補時段要多付的人力成本；換到的是尖峰不缺人、出餐不慢、客訴變少。' : a === 'high' ? '「先處理」是會直接影響客人或今天營運的事。' : '採用或略過的建議，資料變了（下週或下個月）會重新出現。'],
      todo: [],
    });
  });

  def('task', 1, (st, D, a) => {
    const t = D.tasks.find((x) => x.id === a);
    if (!t) return null;
    const S0 = OS.SEED;
    const ph = S0 && S0.phases.find((p) => t.due >= p.s && t.due < p.e);
    return clean({
      title: `任務：${t.title}`,
      value: t.done ? `${name(st, t.done.by)} ${hm(t.done.at)} 完成` : t.overdue ? '逾時' : `${hm(t.due)} 前`,
      calc: [`標準時間：${hm(t.due)} 前${ph ? `（${ph.name}）` : ''}`, `負責：${L.AREA[t.area] || '全員'}`, t.date ? '只有今天的任務（店長臨時加的）' : '每天的固定任務',
        t.done ? `${name(st, t.done.by)} ${hm(t.done.at)} 打勾${t.done.at > t.due ? `，比標準晚 ${t.done.at - t.due} 分鐘` : '，在時間內'}` : t.overdue ? `現在 ${hm(D.now.min)}，已經過了 ${D.now.min - t.due} 分鐘還沒勾` : `還有 ${t.due - D.now.min} 分鐘`,
        t.sop ? `做法看 ${t.sop}` : '',
        t.done && t.done.c != null ? `記錄的溫度：冷藏 ${t.done.c}°C（法定 ≤ ${L.T_COLD}°C，店內標準 ≤ ${L.T_COLD_IN}°C）、冷凍 ${t.done.f}°C（法定 ≤ ${L.T_FROZE}°C）${L.tempBad(t.done.c, t.done.f).length ? `：${L.tempBad(t.done.c, t.done.f).join('、')}` : '，合格'}` : ''],
      from: [],
      to: [ref('tasks', '', '今天的任務', '')],
      why: ['每日任務來自設定，每天重新開始；打勾會記錄是誰、幾點完成，店長和總部巡店都看得到。', t.overdue ? '過了標準時間還沒勾，會出現在店長的「需要處理」。' : '',
        L.isTempTask && L.isTempTask(t) ? `溫度任務要填冷藏、冷凍溫度才能打勾：冷藏 7°C 以下、冷凍 -18°C 以下是法定標準（食品良好衛生規範準則），紀錄保存 5 年，可以在法規頁下載。` : ''],
      todo: [],
    });
  });
  /* ================= 對外 ================= */
  /* ================= 排班升級：時段分析、備選、一鍵配對、新增人力、自動發布、寄信 ================= */
  const r100 = (x) => Math.round(x * 100);
  const f2 = (x) => x.toFixed(2);
  def('prefRule', 2, (st, D) => {
    const W = L.PREF_W;
    const P = L.BK_PTS;
    return clean({
      title: '員工時段分析：適合度怎麼算',
      value: `近 ${L.PREF_DAYS / 7} 週`,
      calc: [`看 ${L.md(L.addDays(D.now.date, -L.PREF_DAYS))}–${L.md(L.addDays(D.now.date, -1))} 已發布、已經上過的班（換班、代班後的結果）`,
        `時段：${Sch.BANDS.map((b) => `${b.n} ${hm(b.s)}–${hm(b.e)}`).join('、')}`,
        '每個時段上了幾次：照時段長度換算（下午 3 小時，上滿 3 小時算 1 次、上 1.5 小時算 0.5 次）',
        `適合度＝次數（最常上的時段算 1，其他照比例）× ${r100(W.hist)}% ＋ 可以上這個時段的天數 ÷ 7 × ${r100(W.avail)}% ＋ 這個時段的準時率 × ${r100(W.ontime)}%`,
        `一鍵排班、一鍵配對：同樣能補缺口時，適合度 1 的人多 ${Sch.PREF_PTS} 分（補到一個缺人的小時是 10 分）`,
        `備選人力的分數＝適合度 × ${P.fit} ＋ 同組別 ${P.area} ＋ 這週還有空的時數 × ${P.perH}（最多 ${P.left}）`],
      from: L.crew(st).slice(0, 9).map((s) => ref('pref', s.id, s.name, '')),
      to: [ref('fillPre', 1, '一鍵配對（下週）', '')],
      why: ['常上同一個時段的人比較熟那個時段的流程和客人，班表也比較穩定；可上班時段和準時率一起算，不只看習慣。',
        '適合只是加分：可上班時段、請假、勞基法不允許的，再適合也不會排進去。'],
      todo: [],
    });
  });
  def('pref', 1, (st, D, a) => {
    const sid = D.mgr ? a : D.me.id;
    const p = L.prefs(st, D.now)[sid];
    if (!p) return null;
    return clean({
      title: `${name(st, sid)}的時段分析`,
      value: p.n ? `適合${L.BAND[p.best]}` : '還沒有紀錄',
      calc: [`近 ${L.PREF_DAYS / 7} 週 ${p.n} 個班、${p.h} 小時`,
        ...Sch.BANDS.map((b) => { const x = p.band[b.k]; return `${b.n}：上了 ${x.n} 次（${pct(x.share)}）・可上班 ${x.avDays}/7 天・準時 ${x.seen ? pct(x.on) : '沒有紀錄'} → 適合度 ${r100(x.fit)}`; }),
        p.days.length ? `最常上：${p.days.map((d) => `週${OS.WEEK[d]}（${p.dow[d]} 次）`).join('、')}` : '',
        p.nSeen ? `準時率：${p.nSeen} 次打卡，遲到超過 5 分鐘 ${p.nLate} 次 → ${pct(p.onAll)}` : '還沒有打卡紀錄'],
      from: Sch.BANDS.map((b) => ref('prefCell', `${sid}|${b.k}`, b.n, pct(p.band[b.k].share))),
      to: [ref('prefRule', '', '適合度怎麼算', '')],
      why: [p.n ? `${p.label}。同樣能補缺口時，排班會先把${L.BAND[p.best]}排給${name(st, sid)}。` : '還沒有上班紀錄：先照可上班時段排，上幾週之後就看得出常上的時段。'],
      todo: D.mgr ? [] : [{ text: '改可上班時段', view: 'schedule', rank: 1 }],
    });
  });
  def('prefCell', 1, (st, D, a) => {
    const [sid0, k] = String(a).split('|');
    const sid = D.mgr ? sid0 : D.me.id;
    const p = L.prefs(st, D.now)[sid];
    const b = Sch.BANDS.find((x) => x.k === k);
    if (!p || !b) return null;
    const x = p.band[k];
    const W = L.PREF_W;
    const top = Math.max(...Sch.BANDS.map((y) => p.band[y.k].n));
    return clean({
      title: `${name(st, sid)}・${b.n}（${hm(b.s)}–${hm(b.e)}）`,
      value: `${pct(x.share)}・適合度 ${r100(x.fit)}`,
      calc: [`近 ${L.PREF_DAYS / 7} 週在${b.n}上了 ${x.h} 小時 ÷ 每次 ${(b.e - b.s) / 60} 小時 ＝ ${x.n} 次`,
        `四個時段一共 ${h1(sum(Sch.BANDS, (y) => p.band[y.k].n))} 次 → ${b.n}占 ${pct(x.share)}`,
        `次數：${x.n} ÷ 最常上的時段 ${top} 次 ＝ ${f2(x.rel)}`,
        `可上班：一週有 ${x.avDays} 天可以上${b.n} → ${x.avDays} ÷ 7 ＝ ${f2(x.avDays / 7)}`,
        `準時：${x.seen ? `${x.seen} 次打卡、遲到 ${x.late} 次 → ${f2(x.on)}` : `這個時段沒有打卡紀錄，用整體準時率 ${f2(p.onAll)}`}`,
        `適合度＝${f2(x.rel)} × ${W.hist} ＋ ${f2(x.avDays / 7)} × ${W.avail} ＋ ${f2(x.on)} × ${W.ontime} ＝ ${f2(x.fit)}`],
      from: [ref('pref', sid, `${name(st, sid)}的時段分析`, '')],
      to: [ref('prefRule', '', '適合度怎麼算', '')],
      why: [x.fit >= 0.8 ? `${b.n}是${name(st, sid)}常上、也適合的時段。` : x.fit < 0.4 ? `${name(st, sid)}很少上${b.n}，或可上班時段不包含${b.n}。` : `${name(st, sid)}有時候上${b.n}。`],
      todo: [],
    });
  });
  /* ---------- 員工排班習慣（live-staffing.js 的 L.habit） ---------- */
  const habOf = (st, D, a) => { const sid = D.mgr ? String(a).split('|')[0] : D.me.id; const H = L.habit(st, D.now, sid); return H ? { sid, H, who: name(st, sid) } : null; };
  const habRange = (H) => `${L.md(H.start)}–${L.md(H.end)}（${H.span} 天、${H.weeks} 週）`;
  const mins = (x) => (x == null ? '—' : x >= 0 ? `提早 ${x} 分鐘` : `晚 ${-x} 分鐘`);
  const after = (x) => (x == null ? '—' : x >= 0 ? `晚 ${x} 分鐘` : `早 ${-x} 分鐘`);
  def('habit', 1, (st, D, a) => {
    const o = habOf(st, D, a);
    if (!o) return null;
    const { sid, H, who } = o;
    const p = L.prefs(st, D.now)[sid];
    return clean({
      title: `${who}的排班習慣`,
      value: H.n ? `一週 ${H.perW.days} 天・${H.perW.h} 小時` : '還沒有紀錄',
      calc: [`看 ${habRange(H)} 已發布、已經上過的班：${H.n} 個班、${H.days} 天、${H.h} 小時（有薪工時，扣休息）`,
        H.n ? `一週平均：${H.days} 天 ÷ ${H.weeks} 週 ＝ ${H.perW.days} 天；${H.h} 小時 ÷ ${H.weeks} 週 ＝ ${H.perW.h} 小時` : '',
        H.top ? `最常上的班：${hm(H.top.s)}–${hm(H.top.e)}${H.top.name ? `（${H.top.name}）` : ''} ${H.top.n} 次，占 ${pct(H.top.share)}` : '',
        H.n ? `常上的日子（一半以上的週都有上）：${H.usual.length ? H.usual.map((d) => `週${OS.WEEK[d]}`).join('、') : '沒有固定的'}${H.never.length ? `；從來沒上：${H.never.map((d) => `週${OS.WEEK[d]}`).join('、')}` : ''}` : '',
        H.sTime ? `通常 ${hm(H.sTime.x)} 上班（${H.sTime.n} 次）、${hm(H.eTime.x)} 下班（${H.eTime.n} 次）` : '',
        p && p.n ? `時段：${p.label}` : '',
        H.nAtt ? `打卡 ${H.nAtt} 次：平均${mins(H.early)}到、遲到超過 5 分鐘 ${H.lateN} 次` : '',
        `請假 ${H.leaves} 天・換班換出 ${H.gave} 次、幫別人代 ${H.took} 次・臨時徵人接了 ${H.calls} 次`],
      from: [ref('pref', sid, `${who}的時段分析`, p && p.n ? `適合${L.BAND[p.best]}` : ''), H.top ? ref('habitPat', `${sid}|${H.top.s}|${H.top.e}`, '最常上的班', `${H.top.n} 次`) : null,
        H.n ? ref('habitTime', sid, '上下班時間', hm(H.sTime.x)) : null],
      to: [ref('prefRule', '', '適合度（一鍵排班、一鍵配對、備選）', '')],
      why: [H.n ? `${H.text}。` : '還沒有上班紀錄：先照可上班時段排，上幾週之後就看得出習慣。',
        '店長排班、找人代班時參考：照習慣排，員工比較不會臨時請假或換班；想排不一樣的時段，先問本人。'],
      todo: [],
    });
  });
  def('habitPat', 1, (st, D, a) => {
    const o = habOf(st, D, a);
    if (!o) return null;
    const [, s0, e0] = String(a).split('|');
    const { sid, H, who } = o;
    const p = H.pats.find((y) => y.s === +s0 && y.e === +e0);
    if (!p) return null;
    const fit = L.fitOf(st, D.now, sid, p);
    return clean({
      title: `${who}・${hm(p.s)}–${hm(p.e)} 的班`,
      value: `${p.n} 次・${pct(p.share)}`,
      calc: [`${habRange(H)}一共 ${H.n} 個班，其中 ${hm(p.s)}–${hm(p.e)} 有 ${p.n} 個 → ${p.n} ÷ ${H.n} ＝ ${pct(p.share)}`,
        p.name ? `是排班的「${p.name}」班別` : '不是固定班別（手動排的時間）',
        `有薪工時 ${p.h} 小時，大部分在${L.BAND[p.band]}`,
        `星期幾：${p.dow.map((n, d) => (n ? `週${OS.WEEK[d]} ${n} 次` : '')).filter(Boolean).join('、')}`,
        `日期：${p.dates.map((x) => L.md(x)).join('、')}`,
        `${who}排這個班的適合度 ${Math.round(fit * 100)}（照時段分析）`],
      from: [ref('habit', sid, `${who}的排班習慣`, '')],
      to: [ref('pref', sid, `${who}的時段分析`, '')],
      why: [p.n >= L.HAB_MIN ? `上過 ${L.HAB_MIN} 次以上，算${who}常上的班；之後排到一樣的班，習慣頁會標「常上的班」。` : `只上過 ${p.n} 次，還不算常上的班。`],
      todo: [],
    });
  });
  def('habitDay', 1, (st, D, a) => {
    const o = habOf(st, D, a);
    if (!o) return null;
    const d = +String(a).split('|')[1];
    if (!(d >= 0 && d < 7)) return null;
    const { sid, H, who } = o;
    const list = H.list.filter((x) => L.dowOf(x.date) === d);
    const hrs = L.HAB_H.map((h, j) => ({ h, n: H.heat[d][j] })).filter((y) => y.n);
    return clean({
      title: `${who}・週${OS.WEEK[d]}`,
      value: `${H.dowW[d]}/${H.dowN[d]} 次有上`,
      calc: [`${habRange(H)}有 ${H.dowN[d]} 個週${OS.WEEK[d]}，${who}上了 ${H.dowW[d]} 個 → ${pct(H.dowR[d])}${H.dowR[d] >= L.HAB_DAY ? '，算常上的日子' : ''}`,
        list.length ? `上的班：${list.map((x) => `${L.md(x.date)} ${hm(x.s)}–${hm(x.e)}`).join('、')}` : '這段期間週這天都沒有班',
        hrs.length ? `每個小時（以 h:30 為準）幾次在班：${hrs.map((y) => `${y.h} 點 ${y.n} 次`).join('、')}` : '',
        '一週的習慣表顏色：在班次數 ÷ 這個星期幾出現的次數，越深越常在班'],
      from: [ref('habit', sid, `${who}的排班習慣`, '')],
      to: [],
      why: [H.dowR[d] >= L.HAB_DAY ? `週${OS.WEEK[d]}是${who}常上的日子。` : H.dowW[d] ? `${who}偶爾上週${OS.WEEK[d]}。` : `${who}週${OS.WEEK[d]}通常不上班；要排之前先問本人，也看可上班時段。`],
      todo: [],
    });
  });
  def('habitTime', 1, (st, D, a) => {
    const o = habOf(st, D, a);
    if (!o || !o.H.n) return null;
    const { sid, H, who } = o;
    const dist = (key) => { const c = {}; H.list.forEach((x) => { c[x[key]] = (c[x[key]] || 0) + 1; }); return Object.entries(c).sort((x, y) => y[1] - x[1] || x[0] - y[0]).map(([m, n]) => `${hm(+m)} ${n} 次`).join('、'); };
    return clean({
      title: `${who}的上下班時間`,
      value: `${hm(H.sTime.x)}–${hm(H.eTime.x)}`,
      calc: [`上班時間：${dist('s')} → 最常 ${hm(H.sTime.x)}，最早 ${hm(H.first)}`,
        `下班時間：${dist('e')} → 最常 ${hm(H.eTime.x)}，最晚 ${hm(H.last)}`,
        `平均每班 ${H.h} 小時 ÷ ${H.n} 個班 ＝ ${H.len} 小時（有薪工時）`,
        H.nAtt ? `打卡 ${H.nAtt} 次：上班打卡平均比班表${mins(H.early)}（班表上班時間 − 打卡時間，平均）` : '這段期間沒有打卡紀錄',
        H.stay != null ? `下班打卡平均比班表${after(H.stay)}` : '',
        H.nAtt ? `遲到超過 5 分鐘 ${H.lateN} 次` : ''],
      from: [ref('habit', sid, `${who}的排班習慣`, ''), ref('pref', sid, `${who}的準時率`, '')],
      to: [],
      why: [H.early != null && H.early >= 5 ? `${who}習慣提早到。` : H.early != null && H.early < 0 ? `${who}常常晚到，排早上的班要注意。` : '', '一鍵排班的班別是固定的上下班時間；常上的時間代表他最常排到、也最常上的班。'],
      todo: [],
    });
  });
  def('habitWk', 1, (st, D, a) => {
    const o = habOf(st, D, a);
    if (!o) return null;
    const mon = String(a).split('|')[1];
    const { sid, H, who } = o;
    const x = H.wk.find((y) => y.mon === mon);
    if (!x) return null;
    const list = H.list.filter((y) => y.date >= mon && y.date < L.addDays(mon, 7));
    return clean({
      title: `${who}・${L.md(mon)} 那週`,
      value: `${x.days} 天・${x.h} 小時`,
      calc: [list.length ? `${list.map((y) => `${wd(y.date)} ${hm(y.s)}–${hm(y.e)}（${OS.workH(y)} 小時）`).join('、')}` : '這週沒有班',
        `合計 ${x.n} 個班、${x.days} 天、${x.h} 小時`,
        x.part ? `這週只算到 ${L.md(H.end)}（或從 ${L.md(H.start)} 開始），不是整週` : '',
        `平均一週 ${H.perW.h} 小時：${x.h > H.perW.h + 4 ? '這週比平常多' : x.h < H.perW.h - 4 ? '這週比平常少' : '和平常差不多'}`],
      from: [ref('habit', sid, `${who}的排班習慣`, '')],
      to: [],
      why: [x.h > 40 ? '超過 40 小時的部分算加班。' : ''],
      todo: [],
    });
  });
  def('habitWeek', 2, (st, D, a) => {
    const [sid, ws] = String(a).split('|');
    const w = +ws ? 1 : 0;
    const X = L.habitWeek(st, D.now, D.me.id, sid, w);
    if (!X) return null;
    const who = name(st, sid);
    return clean({
      title: `${who}・${w ? '下週' : '本週'}排的班和習慣比`,
      value: X.n ? `${X.both}/${X.n} 個和平常一樣` : '沒有排班',
      calc: [X.n ? `${w ? '下週' : '本週'} ${L.md(X.mon)} 起排了 ${X.n} 個班、${X.h} 小時` : `${w ? '下週' : '本週'}沒有排${who}的班`,
        ...X.list.map((x) => `${wd(x.date)} ${hm(x.s)}–${hm(x.e)}：這個班上過 ${x.patN} 次${x.same ? '（常上的班）' : ''}；週${OS.WEEK[x.d]}有上的比例 ${pct(x.dayR)}${x.day ? '（常上的日子）' : ''}；適合度 ${Math.round(x.fit * 100)}`),
        `常上的班＝同樣的上下班時間上過 ${L.HAB_MIN} 次以上；常上的日子＝那個星期幾有 ${Math.round(L.HAB_DAY * 100)}% 以上的週有上`,
        X.n ? `兩個都符合 ${X.both} 個、只符合班別 ${X.same - X.both} 個、只符合日子 ${X.day - X.both} 個` : ''],
      from: [ref('habit', sid, `${who}的排班習慣`, '')].concat(X.list.slice(0, 6).map((x) => ref('shift', x.id, `${wd(x.date)} ${hm(x.s)}`, ''))),
      to: [],
      why: [!X.n ? '' : X.both === X.n ? `每個班都是${who}平常上的班、平常上的日子。` : `有 ${X.n - X.both} 個班和平常不一樣：發布前可以先問${who}方便嗎，比較不會臨時換班。`],
      todo: [],
    });
  });
  def('fillPre', 2, (st, D, a) => {
    const w = +a ? 1 : 0;
    const fp = L.fillPreview(st, D.now, D.me.id, w);
    const H = fp.after && fp.has ? L.hireSim(st, D.now, D.me.id, w) : null;
    return clean({
      title: `一鍵配對（${w ? '下週' : '本週'}）`,
      value: fp.list.length ? `補 ${fp.list.length} 個班` : '沒有可以補的',
      calc: [fp.from > 6 ? '本週已經沒有還能排的日子（今天已經開店）' : `缺人的時段（${w ? '下週' : `本週${fp.from ? `週${OS.WEEK[fp.from]}起` : ''}`}）：${fp.slotsBefore} 個、共缺 ${fp.before} 人時`,
        '已經排好的班全部不動，只幫缺人的時段補人：每次挑「補到最多缺口、浪費最少、成本最低、最適合這個時段」的人和班別',
        '每個人都要過：可上班時段、請假、單日 10 小時、每週工時上限（全職 40、兼職照約定）、兩班間隔 11 小時、每週休息',
        fp.list.length ? `會補 ${fp.list.length} 個班、${h1(sum(fp.list, (x) => x.h))} 小時、人力成本約 ${money(fp.cost)}` : !fp.before ? '沒有缺人的時段，不用補' : fp.has ? '沒有人還能排：不是時段不合，就是工時已經滿了' : '這週還沒排班：先一鍵排班',
        `補完還缺 ${fp.after} 人時（${fp.slotsAfter} 個時段）`],
      from: [ref('wkSlots', w, `${w ? '下週' : '本週'}時段人力足夠`, ''), ref('prefRule', '', '適合度', '')],
      to: fp.list.slice(0, 6).map((x, i) => ref('fillRow', `${w}|${i}`, `${wd(x.date)} ${hm(x.s)} ${name(st, x.sid)}`, `適合 ${r100(x.fit)}`))
        .concat(H ? [ref('hire', `${H.best || L.HIRE[0].k}|${w}`, '新增人力試算', '')] : []),
      why: [fp.list.length ? '請假、刪班或改了可上班時段之後，班表會出現缺口；一鍵配對只補缺口，不會打亂大家已經知道的班。' : fp.before ? '現有的人都排不進去了：長期缺人要招募（看新增人力試算），臨時缺人先找備用名單。' : '每個時段都夠了。'],
      todo: [],
    });
  });
  def('fillRow', 2, (st, D, a) => {
    const [ws, is] = String(a).split('|');
    const w = +ws ? 1 : 0;
    const x = L.fillPreview(st, D.now, D.me.id, w).list[+is];
    if (!x) return null;
    const s = L.staffOf(st, x.sid);
    const p = L.prefs(st, D.now)[x.sid];
    const h = OS.HOURS.find((y) => Sch.covers(x, y));
    return clean({
      title: `一鍵配對：${L.dayLabel(x.date)} ${hm(x.s)}–${hm(x.e)}`,
      value: name(st, x.sid),
      calc: [`班別 ${hm(x.s)}–${hm(x.e)}，大部分在${L.BAND[x.band]}`,
        `${name(st, x.sid)}排這個班的適合度 ${r100(x.fit)}（照班落在各時段的分鐘數，平均各時段的適合度）`,
        `有薪工時 ${x.h} 小時 × 時薪 ${money(s.wage)} ＝ ${money(x.h * s.wage)}`,
        p ? `近 ${L.PREF_DAYS / 7} 週：${p.label}` : ''],
      from: [ref('pref', x.sid, `${name(st, x.sid)}的時段分析`, ''), h != null ? ref('cov', `${x.date}|${h}`, `${wd(x.date)} ${h}:00`, '') : null],
      to: [ref('fillPre', w, '一鍵配對', '')],
      why: ['能補到這個缺口的人裡，這位補到的缺人小時最多、浪費最少、成本最低，也比較常上這個時段。'],
      todo: [],
    });
  });
  def('standby', 2, (st, D, a) => {
    const w = D.dates[1].includes(a) ? 1 : 0;
    const x = L.standby(st, D.now, D.me.id, w).find((y) => y.date === a);
    if (!x || x.past) return null;
    return clean({
      title: `${L.dayLabel(a)} 備用名單`,
      value: `${sum(x.slots, (sl) => sl.c.length)} 人次`,
      calc: [...x.slots.map((sl) => `${L.BAND[sl.band]}支援班 ${hm(sl.s)}–${hm(sl.e)}：${sl.c.length ? sl.c.map((c) => `${name(st, c.sid)}（適合 ${r100(c.fit)}）`).join('、') : '沒有人可以'}`),
        '條件：那天沒排班、在可上班時段、排進去也不違反勞基法（單日工時、兩班間隔、每週工時、每週休息）',
        '照適合度排前兩位'],
      from: [ref('prefRule', '', '適合度', '')],
      to: [ref('wkSlots', w, `${w ? '下週' : '本週'}時段人力足夠`, '')],
      why: ['臨時有人請假、或來客比預估多，先找備用名單上的人：那天沒班、排進去也合法。'],
      todo: [],
    });
  });
  def('hire', 2, (st, D, a) => {
    const [k, ws] = String(a).split('|');
    const w = +ws ? 1 : 0;
    const H = L.hireSim(st, D.now, D.me.id, w);
    const h = H.list.find((x) => x.k === k);
    if (!h) return null;
    return clean({
      title: `新增人力試算：${h.name}`,
      value: `可補 ${h.gain} 人時`,
      calc: [`假設多一位${h.name}：時薪 ${money(h.wage)}（店裡最低的兼職時薪）、每週最多 ${h.cap} 小時、每天都是「${OS.SEED.availName[h.av]}」`,
        `現有人力一鍵配對後還缺 ${H.base.after} 人時`,
        `多這一位再一鍵配對：還缺 ${h.after} 人時 → 少 ${H.base.after} − ${h.after} ＝ ${h.gain} 人時`,
        h.n ? `這一位排到 ${h.n} 個班、${h.hrs} 小時：${h.shifts.slice(0, 4).map((x) => `${wd(x.date)} ${hm(x.s)}–${hm(x.e)}`).join('、')}${h.shifts.length > 4 ? '…' : ''}` : '排不到班：可上班時段對不上缺口',
        `人力成本：${h.hrs} 小時 × ${money(h.wage)} ＝ ${money(h.cost)}`],
      from: [ref('fillPre', w, '一鍵配對', '')],
      to: H.list.filter((x) => x.k !== k).map((x) => ref('hire', `${x.k}|${w}`, x.name, `可補 ${x.gain} 人時`)),
      why: [H.best === k ? '四種裡補到的缺口最多（一樣多就選便宜的）。' : h.gain ? '' : '這種人力補不到缺口：時段對不上，或缺口現有的人已經補得到。',
        '試算只看這一週；實際招募還要看能不能長期配合。'],
      todo: [],
    });
  });
  def('mailTo', 2, (st, D) => {
    const crew = L.crew(st);
    const has = crew.filter((s) => s.email);
    const ln = crew.filter((s) => s.line);
    const none = crew.filter((s) => !s.email && !s.line);
    const b = L.mailBatches(st)[0];
    return clean({
      title: '發布班表時通知誰',
      value: `信箱 ${has.length} 位・LINE ${ln.length} 位`,
      calc: [`會排班的人 ${crew.length} 位，全部收到系統內通知`,
        `有填信箱的 ${has.length} 位：${has.map((s) => s.name).join('、') || '沒有'}`,
        `有綁定 LINE 的 ${ln.length} 位：${ln.map((s) => s.name).join('、') || '沒有'}`,
        none.length ? `兩個都沒有的 ${none.length} 位：${none.map((s) => s.name).join('、')}（只有系統內通知）` : '',
        '每個人收到自己那一週的班：日期、時間、幾個班、幾小時',
        st.demo ? '試用版不會真的寄出或傳 LINE' : '正式版由伺服器送出（信：RESEND_API_KEY、MAIL_FROM；LINE：ROS_LINE_TOKEN、ROS_LINE_SECRET）'],
      from: [],
      to: b ? [ref('mailLog', b.k, '上次通知', '')] : [],
      why: ['員工不一定每天打開系統；寄到信箱、傳到 LINE 比較不會漏看。信箱可以在「人員」幫員工填；LINE 要員工自己在排班頁拿綁定碼，傳給店的官方帳號。'],
      todo: [{ text: '去人員', view: 'team', rank: 2 }],
    });
  });
  def('mailLog', 2, (st, D, a) => {
    const b = L.mailBatches(st).find((x) => x.k === a);
    if (!b) return null;
    const C = b.c || { mail: b.n };
    const sumOf = (o) => Object.values(o || {}).reduce((x, y) => x + y, 0);
    return clean({
      title: `通知紀錄：${L.dayLabel(b.date)} ${hm(b.t)}`,
      value: `${b.list.length} 則`,
      calc: [...Object.entries(C).map(([ch, o]) => `${L.CH[ch] || ch} ${sumOf(o)} 則：${Object.entries(o).map(([k, n]) => `${(ch === 'line' ? L.LINE_ST : L.MAIL_ST)[k] || k} ${n}`).join('、')}`),
        ...b.list.slice(0, 10).map((x) => `${name(st, x.to)}（${L.CH[x.ch || 'mail']}）：${x.subj || String(x.text || '').split('\n')[0]}・${L.stName(x)}${x.err ? `（${x.err}）` : ''}`)],
      from: [ref('mailTo', 1, '通知誰', '')],
      to: [],
      why: [b.n.nokey ? '伺服器還沒設定寄信服務或 LINE，沒有送出；員工還是收到系統內通知。' : b.n.fail ? '有送失敗的：檢查信箱有沒有打錯、對方是不是封鎖了官方帳號，或伺服器的設定。' : b.n.demo ? '試用版只是示範，不會真的寄出或傳 LINE。' : ''],
      todo: [],
    });
  });
  /* 一鍵排班的過程（st.autoRun，live.js autoRec 存的當下數字）：
     '' 整次結果、d0–d6 那天的預估和需要人數、s0… 第幾個班為什麼排他、law 勞基法、crew 人力 */
  const AUTO_PH = { 1: '店長排收店', 2: '廚房備料', 3: '補缺口' };
  L.AUTO_PH = AUTO_PH;
  L.AUTO_RULES = [
    { t: '請假的日子不排', k: ['請假當天有班'] },
    { t: '只排在登記的可上班時段', k: ['超出可上班時段'], warn: 1 },
    { t: '兩班之間至少隔 11 小時', k: ['兩班間隔不到 11 小時'] },
    { t: '每 7 天至少休 1 天（全職最多排 5 天、兼職 6 天）', k: ['7 天都有班'] },
    { t: '一天不超過 12 小時（排的時候上限 10 小時）', k: ['單日工時超過 12 小時'] },
    { t: '一週超過 40 小時算加班，每月加班不超過 46 小時', k: ['加班可能超過每月 46 小時', '有加班'], warn: 1 },
    { t: '兼職不超過約定的每週時數', k: ['超過兼職約定時數'], warn: 1 },
  ];
  // 每條規則的結果：0＝符合；有違規算違規，只有提醒算提醒
  L.autoRule = (R, r) => {
    const n = sum(r.k, (k) => R.law[k] || 0);
    const bad = sum(r.k.filter((k) => k !== '有加班' && k !== '超出可上班時段' && k !== '超過兼職約定時數'), (k) => R.law[k] || 0);
    return { n, bad, text: !n ? '符合' : bad ? `${bad} 項違規` : `${n} 項提醒` };
  };
  // 這次排班的週是本週（0）、下週（1），還是已經過了（null）
  L.autoWeek = (R, D) => (R && D.dates ? [0, 1].find((w) => D.dates[w][0] === R.mon) : undefined);
  L.autoScore = (R, x) => {
    const [, sid, , s, e, gain, waste, kg, fit, bonus] = x;
    const c = R.crew.find((y) => y[0] === sid);
    const wh = OS.workH({ s, e });
    const parts = { gain: gain * 10, kg: kg * 8, waste: -waste * 4, cost: -(wh * (c ? c[2] : 0)) / 200, fit: fit >= 0 ? fit * Sch.PREF_PTS : 0, bonus: bonus ? wh * 1.5 : 0 };
    return { ...parts, wh, wage: c ? c[2] : 0, total: sum(Object.values(parts)) };
  };
  L.autoBy = (R) => `${L.dayLabel(R.date)} ${hm(R.t)} ${R.sys ? '每週自動發布前，系統自動排班' : `${R.by}按下一鍵排班`}`;
  const f1 = (x) => (Math.round(x * 10) / 10).toFixed(1).replace(/\.0$/, '').replace('-', '−');
  def('autoRun', 2, (st, D, a) => {
    const R = st.autoRun;
    if (!R) return null;
    const date = (d) => L.addDays(R.mon, d);
    const w = L.autoWeek(R, D);
    const sOf = (x) => ({ sid: x[1], d: x[2], s: x[3], e: x[4] });
    const all = R.kept.map(([sid, d, s, e]) => ({ sid, d, s, e })).concat(R.steps.map(sOf));
    const k = String(a || '');
    const at = L.autoBy(R);
    const now = w == null ? [] : [ref('wkSlots', w, `${w ? '下週' : '本週'}時段人力足夠（現在）`, ''), ref('wkCost', w, '人力成本（現在）', ''), ref('wkLaw', w, '勞基法檢查（現在）', '')];
    const sig = (x) => `${x.sid}|${x.d}|${x.s}|${x.e}`;
    const changed = w != null && Sch.shifts(D.v, w).map(sig).sort().join(',') !== all.map(sig).sort().join(',');
    const note = changed ? '之後有人手動調整過班表：這裡是當時排出來的結果，現在的數字看排班頁。' : '';
    if (/^d[0-6]$/.test(k)) {
      const d = +k.slice(1);
      const fc = R.fc[d];
      const nd = R.need[d];
      const on = R.steps.map((x, i) => [x, i]).filter(([x]) => x[2] === d);
      return clean({
        title: `${L.dayLabel(date(d))} 預估和需要人數（排班當時）`,
        value: `${sum(fc)} 單・${sum(nd)} 人時`,
        calc: [`每小時需要人數＝預估單量 ÷ 每人每小時 ${R.cap} 單 ＋ 1，最少 2 人`,
          ...OS.HOURS.map((h, i) => `${h}:00　預估 ${fc[i]} 單 → 需要 ${nd[i]} 人`),
          `合計 ${sum(fc)} 單、${sum(nd)} 人時`,
          d < R.from ? '這天已經過了，班不動' : `這天排了 ${on.length} 個班：${on.map(([x]) => `${name(st, x[1])} ${hm(x[3])}–${hm(x[4])}`).join('、') || '沒有'}`],
        from: [ref('fc', date(d), `${L.dayLabel(date(d))} 預估（現在）`, '')],
        to: on.slice(0, 6).map(([x, i]) => ref('autoRun', `s${i}`, `${name(st, x[1])} ${hm(x[3])}–${hm(x[4])}`, AUTO_PH[x[0]])),
        why: ['預估越多單的小時需要越多人；一鍵排班先補缺最多人的時段。每小時的預估＝這天的預估單量 × 這個小時平常占一天的比例。'],
        todo: [],
      });
    }
    if (/^s\d+$/.test(k)) {
      const i = +k.slice(1);
      const x = R.steps[i];
      if (!x) return null;
      const [ph, sid, d, s, e, gain, waste, kg, fit] = x;
      const who = name(st, sid);
      const order = R.fc.map((f, dd) => ({ dd, n: sum(f) })).filter((y) => y.dd >= R.from).sort((p, q) => q.n - p.n);
      const sc = L.autoScore(R, x);
      const calc = ph === 1
        ? [`店長上收店班 ${hm(s)}–${hm(e)}：打烊的日結、叫貨要店長做`,
          `${wd(date(d))}預估 ${sum(R.fc[d])} 單，是這次要排的 ${order.length} 天裡第 ${order.findIndex((y) => y.dd === d) + 1} 多的一天`,
          '從預估最多的一天往下排，排到不能再排（全職一週最多 5 天、登記不行或請假的那天跳過）']
        : ph === 2
          ? [`每天 09:30 要有一位廚房全職先備料：${hm(s)}–${hm(e)}`, `挑當時這週排最少小時、這天可以上班的廚房全職：${who}`]
          : [`補到 ${gain} 個缺人的小時 × 10 ＝ ${f1(sc.gain)}`,
            kg ? `其中廚房缺人的小時 ${kg} × 8 ＝ ${f1(sc.kg)}` : '',
            waste ? `多出來的 ${waste} 小時 × −4 ＝ ${f1(sc.waste)}` : '',
            `成本：${f1(sc.wh)} 小時 × 時薪 ${money(sc.wage)} ÷ 200 ＝ ${f1(sc.cost)}`,
            fit >= 0 ? `${who}的時段適合度 ${fit.toFixed(2)} × ${Sch.PREF_PTS} ＝ ${f1(sc.fit)}` : '',
            sc.bonus ? `全職這週還不到 32 小時，優先排滿：${f1(sc.wh)} × 1.5 ＝ ${f1(sc.bonus)}` : '',
            `合計約 ${f1(sc.total)} 分：這一輪所有可以排的人和班別裡最高的`];
      const real = x[10] && st.shifts.find((y) => y.id === x[10]);
      return clean({
        title: `${who} ${L.dayLabel(date(d))} ${hm(s)}–${hm(e)}`,
        value: `第 ${i + 1} 個班・${AUTO_PH[ph]}`,
        calc: [...calc, '每一個人、每一種班別都要先過勞基法和可上班時段的檢查，過不了的不會被挑'],
        from: [ref('autoRun', `d${d}`, `${wd(date(d))}預估和需要人數`, `${sum(R.need[d])} 人時`), R.pref ? ref('pref', sid, `${who}的時段分析`, '') : null, real ? ref('shift', real.id, '這個班現在', '') : null],
        to: [ref('autoRun', '', '這次排班的結果', '')],
        why: [ph === 3 ? '分數高＝補到的缺口多、多出來的少、比較省；同樣能補時，先排常上這個時段的人。' : ph === 1 ? '最忙的日子最需要店長在場。' : '早上備料要有經驗的廚房全職，開店前才準備得好。', note],
        todo: [],
      });
    }
    if (k === 'law') {
      return clean({
        title: '一鍵排班的勞基法檢查（排班當時）',
        value: R.res.bad ? `${R.res.bad} 項違規` : '沒有違規',
        calc: L.AUTO_RULES.map((r) => `${r.t}：${L.autoRule(R, r).text}`),
        from: [ref('autoRun', '', '這次排班的結果', '')],
        to: now.filter((r) => r.k === 'wkLaw'),
        why: ['排的時候每個班都先檢查：請假、可上班時段、一天最多 10 小時、全職一週最多 40 小時、休息天數、兩班間隔 11 小時，過不了就換人；排完再整週檢查一次。簡化版規則，正式使用請依最新法規確認。', note],
        todo: [],
      });
    }
    if (k === 'crew') {
      const n = (sid) => all.filter((y) => y.sid === sid);
      return clean({
        title: '一鍵排班用到的人力（排班當時）',
        value: `${R.crew.length} 人`,
        calc: R.crew.map(([sid, ft, wage, area, days, lv]) => `${name(st, sid)}（${OS.SEED.areas[area] || area}・${ft ? '全職' : '兼職'}・時薪 ${money(wage)}）：可以排 ${days} 天${lv ? `、請假 ${lv} 天` : ''} → 排了 ${n(sid).length} 個班、${h1(sum(n(sid), OS.workH))} 小時`),
        from: R.pref ? R.crew.slice(0, 6).map(([sid]) => ref('pref', sid, `${name(st, sid)}的時段分析`, '')) : [],
        to: [ref('autoRun', '', '這次排班的結果', '')],
        why: ['可以排的天數＝這週還能排的日子扣掉登記「不行」的；請假的那天不排。', note],
        todo: [],
      });
    }
    const ph = [1, 2, 3].map((p) => R.steps.filter((x) => x[0] === p).length);
    const X = R.res;
    return clean({
      title: `一鍵排班：${L.md(R.mon)} 那週`,
      value: `${X.shifts} 個班`,
      calc: [at,
        `預估 ${sum(R.fc.slice(R.from), (f) => sum(f))} 單、需要 ${sum(R.need.slice(R.from), (f) => sum(f))} 人時（${R.from ? `週${OS.WEEK[R.from]}起` : '整週'}）`,
        R.kept.length ? `已經過的日子 ${R.kept.length} 個班不動` : '',
        `① ${AUTO_PH[1]} ${ph[0]} 個班：從預估最忙的一天排起`,
        `② ${AUTO_PH[2]} ${ph[1]} 個班：每天 09:30 一位廚房全職`,
        `③ ${AUTO_PH[3]} ${ph[2]} 個班：每次挑補到最多缺口、浪費最少、成本最低的人和班別${R.pref ? '；同樣能補時，先排常上這個時段的人' : ''}`,
        `結果：${X.shifts} 個班、${h1(X.hours)} 小時、人力成本約 ${money(X.cost)}`,
        `${X.ok}/${X.slots} 個時段人力足夠${X.short ? `，${X.short} 個時段沒人可排（缺 ${X.shortH} 人時）` : ''}`,
        `勞基法：${X.bad ? `${X.bad} 項違規` : '沒有違規'}${X.warn ? `、${X.warn} 項提醒` : ''}`],
      from: [ref('autoRun', 'crew', '用到的人力', `${R.crew.length} 人`), ref('autoRun', 'law', '勞基法檢查', X.bad ? `${X.bad} 項違規` : '沒有違規')],
      to: now,
      why: [X.short ? '還缺的時段代表現有人力的可上班時段或工時上限不夠：看排班頁的備用名單和新增人力試算。' : '每個時段都排夠了。', '同樣的資料再按一次，結果會一樣：每一步都照同一套規則挑。', note],
      todo: w == null ? [] : [{ text: '去排班', view: 'schedule', rank: 2 }],
    });
  });
  def('schedAuto', 2, (st, D) => {
    const c = L.schedCfgOf(st);
    const nx = L.schedNext(st, D.now);
    const X = Sch.stats(D.v, 1);
    const n1 = Sch.shifts(D.v, 1).length;
    return clean({
      title: '每週自動發布班表',
      value: c.on ? `每週${OS.WEEK[c.dow]} ${hm(c.t)}` : '沒有開',
      calc: c.on ? [`每週${OS.WEEK[c.dow]} ${hm(c.t)} 之後，第一次有人打開系統時執行；都沒人打開的話，${c.t <= L.CRON_H * 60 ? '當天' : '隔天'}晚上 ${L.CRON_H} 點多的排程會做（正式版）`,
        `下一次：${L.dayLabel(nx.date)} ${hm(nx.t)}`,
        `下週現在：${n1 ? `${X.shifts} 個班，${D.v.pubW[1] ? '已經發布（到時候不用做）' : '還是草稿'}` : c.make ? '還沒排：到時候先一鍵排班' : '還沒排：到時候通知店長'}`,
        n1 ? `勞基法：${X.bad ? `${X.bad} 項違規 → 到時候不會發布，會通知店長` : '沒有違規 → 會發布'}` : '',
        `發布：通知全員，寄信給有填信箱的 ${L.crew(st).filter((s) => s.email).length} 位、LINE 給有綁定的 ${L.crew(st).filter((s) => s.line).length} 位`] : ['還沒設定：每週要店長手動按「發布並通知員工」'],
      from: [ref('wkLaw', 1, '下週勞基法檢查', ''), ref('wkSlots', 1, '下週時段人力足夠', '')],
      to: [ref('mailTo', 1, '寄信給誰', '')],
      why: ['每週固定同一個時間公布，員工比較好安排自己的時間。有勞基法違規就不發，避免發出去再改。'],
      todo: [],
    });
  });
  def('bk', 2, (st, D, a) => {
    const [id, sid, date, s0, e0, own] = String(a).split('|');
    const real = id ? st.shifts.find((x) => x.id === id) : null;
    const sh = real ? { id: real.id, sid: real.sid, date: real.date, s: real.s, e: real.e } : { sid: own || undefined, date, s: +s0, e: +e0 };
    if (!L.isDate(sh.date) || !(sh.e > sh.s)) return null;
    const bk = L.backups(st, D.now, D.me.id, sh);
    const i = sid ? bk.ok.findIndex((x) => x.sid === sid) : -1;
    const b = i >= 0 ? bk.ok[i] : null;
    const P = L.BK_PTS;
    const what = `${L.dayLabel(sh.date)} ${hm(sh.s)}–${hm(sh.e)}${sh.sid ? `（原本 ${name(st, sh.sid)}）` : ''}`;
    return clean({
      title: b ? `備選人力：${name(st, b.sid)}` : `誰能接 ${what}`,
      value: b ? `${b.score} 分` : `${bk.ok.length} 人能接`,
      calc: b ? [what,
        `適合度 ${r100(b.fit)}（這個班落在${L.BAND[bk.band]}為主）× ${P.fit} ÷ 100 → ${b.pts.fit} 分`,
        `同組別：${b.same ? `是 → ${P.area} 分` : '不是 → 0 分'}`,
        `這週已排 ${h1(b.weekH)} 小時、上限 ${b.cap} 小時，接了還可以 ${h1(b.left)} 小時 × ${P.perH}（最多 ${P.left}）→ ${b.pts.left} 分`,
        `合計 ${b.pts.fit} ＋ ${b.pts.area} ＋ ${b.pts.left} ＝ ${b.score} 分，排第 ${i + 1}（第一位備選、第二位備用）`]
        : [what, ...bk.ok.slice(0, 5).map((x, j) => `${j + 1}. ${name(st, x.sid)}：${x.score} 分（適合 ${r100(x.fit)}・還可以 ${h1(x.left)} 小時）`),
          ...bk.blocked.map((x) => `${name(st, x.sid)}：不能接（${x.why}）`)],
      from: b ? [ref('pref', b.sid, `${name(st, b.sid)}的時段分析`, '')] : [ref('prefRule', '', '適合度怎麼算', '')],
      to: [],
      why: ['能不能接先看請假、可上班時段和勞基法（單日 12 小時、兩班間隔 11 小時、每週工時、7 天休 1 天）；能接的人再照適合度、同組別、這週還有多少時數排順序。'],
      todo: [],
    });
  });

  /* ---------- 確認班表、臨時徵人 ---------- */
  const tm = (o) => (o ? `${L.dayLabel(o.date)} ${hm(o.t)}` : '');
  def('ack', 2, (st, D, a) => {
    const w = Number(a) ? 1 : 0;
    const k = L.ackOf(st, D.now, D.dates[w][0]);
    return clean({
      title: `${w ? '下週' : '本週'}班表：誰確認了`,
      value: k.pub ? `${k.done.length}/${k.list.length} 人` : '還沒發布',
      calc: !k.pub ? ['班表發布後，有排班的員工要按「確認收到」'] : [`有排班的員工 ${k.list.length} 位（店長、老闆不用確認）`,
        ...k.done.map((x) => `${name(st, x.sid)}：${tm(x.ack)} 確認`),
        ...k.left.map((x) => `${name(st, x.sid)}：還沒確認・${x.n} 個班${x.next ? `，下一個 ${L.dayLabel(x.next.date)} ${hm(x.next.s)}` : '，這週的班都開始了'}${x.rem ? '・已提醒' : ''}`)],
      from: [ref('mailTo', w, '通知誰', '')],
      to: [],
      why: ['確認收到＝員工看過自己的班。還沒確認的人，第一個班的前一天 18:00 之後自動提醒一次（系統內通知，有綁 LINE 傳 LINE，沒有就寄信）；店長也可以馬上按「提醒還沒確認的人」。班被店長改過，那個人要重新確認。'],
      todo: k.left.some((x) => x.next) ? [{ text: '提醒還沒確認的人', act: 'ackRemind', id: String(w), rank: 2 }] : [],
    });
  });
  def('ackMe', 1, (st, D, a) => {
    const w = Number(a) ? 1 : 0;
    const k = L.ackOf(st, D.now, D.dates[w][0]);
    const me = k.list.find((x) => x.sid === D.me.id);
    if (!me) return null;
    return clean({
      title: `確認${w ? '下週' : '本週'}班表`,
      value: me.ack ? '已確認' : '還沒確認',
      calc: [`${L.md(k.mon)}–${L.md(L.addDays(k.mon, 6))} 你有 ${me.n} 個班、${h1(me.h)} 小時`,
        me.ack ? `${tm(me.ack)} 按了確認收到` : '還沒按「確認收到」',
        me.ack ? '' : `${me.rem ? '已經提醒過你' : `${me.next ? `${L.dayLabel(L.addDays(me.next.date, -1))} ${hm(L.ACK_AT)} 之後會提醒你` : ''}`}`],
      from: [],
      to: [],
      why: ['按「確認收到」店長就知道你看過班表了。之後店長改了你的班，會通知你，也要再確認一次。'],
      todo: me.ack ? [] : [{ text: '確認收到', act: 'ackWeek', id: String(w), rank: 1 }],
    });
  });
  def('call', 1, (st, D, a) => {
    const c = (st.calls || []).find((x) => x.id === a);
    if (!c) return null;
    const mine = c.ask.find((x) => x.sid === D.me.id);
    if (!D.mgr && !mine) return null;
    const replied = c.no.includes(D.me.id) ? '你回覆了「這次不行」' : c.took === D.me.id ? '你接了這個班' : '';
    const stTxt = c.st === 'done' ? (D.mgr ? `${name(st, c.took)} 接了（${tm(c.tookAt)}）` : c.took === D.me.id ? '你接了' : '已經有人接了') : L.CALL_ST[c.st];
    const P = L.BK_PTS;
    return clean({
      title: `徵人：${L.slotText(c)}`,
      value: stTxt,
      calc: D.mgr ? [`${tm(c.at)} ${name(st, c.by)} 問的：${c.why || '臨時缺人'}`,
        `問了 ${c.ask.length} 位（能接的人照分數排，最多 ${L.CALL_MAX} 位）：${c.ask.map((x) => `${name(st, x.sid)} ${x.score} 分`).join('、')}`,
        `說不行：${c.no.length ? c.no.map((x) => name(st, x)).join('、') : '還沒有'}`,
        c.st === 'open' ? `等 ${c.ask.length - c.no.length} 位回覆；${L.dayLabel(c.date)} ${hm(c.s)} 班開始還沒人接就結束` : '',
        c.from ? `原本是 ${name(st, c.from)} 的班，有人接就改給他` : '新加的班，有人接就排進去']
        : [`${c.why || '臨時缺人'}，店長問你能不能來：${L.slotText(c)}`,
          `你那天這個時段沒排班、在可上班時段裡，勞基法（單日 12 小時、兩班間隔 11 小時、每週工時、7 天休 1 天）也都過了`,
          mine ? `你的分數 ${mine.score}：適合度 ${r100(mine.fit)} × ${P.fit} ÷ 100 ＋ 同組別 ＋ 這週還有空的時數` : '',
          replied || (c.st === 'open' ? '先回「我可以」的人排進去；不行也請按一下，店長才知道' : '')],
      from: c.from ? [ref('shift', c.shift, '原本的班', '')] : [],
      to: [],
      why: ['臨時缺人時不用一個一個打電話：系統先挑出排進去也合法的人（請假、可上班時段、勞基法、時間重疊都檢查過），同時問，先回的人接。接之前會再檢查一次。'],
      todo: D.mgr ? (c.st === 'open' ? [{ text: '取消徵人', act: 'callOff', id: c.id, rank: 2 }] : []) : (c.st === 'open' && !replied ? [{ text: '我可以', act: 'callYes', id: c.id, rank: 1 }] : []),
    });
  });

  /* ---------- 法規與申報（live-law.js） ---------- */
  const LVL = { ok: '符合', warn: '要注意', bad: '要處理', todo: '還沒登記', info: '知道就好', na: '不適用' };
  L.LAW_LVL = LVL;
  const viewName = (v) => (OS.lv && OS.lv.NAME && OS.lv.NAME[v]) || '那一頁';
  const profTxt = (p) => `${(L.KINDS[p.kind] || L.KINDS.other).n}・${p.area ? `${p.area} 平方公尺` : '面積未填'}・${p.seats ? `${p.seats} 座` : '座位未填'}・${p.inv === 'small' ? '小規模營業人（免用統一發票）' : '統一發票'}・${p.reg === 'co' ? '公司' : '行號'}・${L.CITY[p.city] || '縣市未選'}`;
  L.lawProfTxt = profTxt;
  def('law', 1, (st, D, a) => {
    const x = L.lawOf(a);
    if (!x || (!D.mgr && x.ag !== 0)) return null;
    const r = D.mgr ? L.lawStatus(st, D).rows.find((y) => y.id === a) : null;
    if (D.mgr && !r) return null;
    const d = D.mgr ? L.lawDoneOf(st, a) : null;
    const R = r && r.cal && L.calRtOf ? L.calRtOf(r.cal) : null;
    return clean({
      title: x.t,
      value: r ? `${LVL[r.lvl]}${r.v ? `：${r.v}` : ''}` : x.law,
      calc: [`主管機關：${L.LAW_AG[x.ag]}`, `法源：${x.law}`,
        r && r.lvl === 'na' ? `這家店不適用：${r.v}（店家資料：${profTxt(L.lawProf(st))}）` : '',
        R ? `行事曆固定事項「${R.t}」：下一次 ${r.due ? L.dayLabel(r.due) : '—'}` : '',
        x.doc && D.mgr && r.lvl !== 'na' ? (d ? `${L.dayLabel(d.date)} ${name(st, d.by)}登記完成${d.exp ? `，${d.exp} 到期` : ''}${d.note ? `：${d.note}` : ''}` : '系統查不到的事：做完後按「登記完成」，有到期日的到期前 30 天提醒') : '',
        x.chk && D.mgr && r.lvl !== 'na' ? '系統照店裡的資料自動檢查' : '',
        ...(x.how || []).map((h, i) => `做法 ${i + 1}：${h}`)],
      from: [],
      to: D.mgr ? [ref('lawSum', '', '法規總覽', '')] : [],
      why: [x.why, D.mgr ? '' : '這是店家要遵守的勞動法規；有問題可以問店長，或打 1955 勞工諮詢申訴專線。'],
      todo: D.mgr ? [x.doc && r.lvl !== 'na' ? { text: d ? '更新登記' : '登記完成', act: 'lawDoneOpen', id: x.id, rank: 2 } : null,
        x.go && x.go !== 'law' ? { text: `到${viewName(x.go)}`, view: x.go } : null].filter(Boolean) : [],
    });
  });
  def('lawSum', 2, (st, D, a) => {
    const S = L.lawStatus(st, D);
    const k = LVL[a] ? a : '';
    const xs = k ? S.rows.filter((r) => r.lvl === k) : S.rows.filter((r) => ['bad', 'warn', 'todo'].includes(r.lvl));
    return clean({
      title: k ? `法規：${LVL[k]}` : '法規總覽',
      value: k ? `${xs.length} 項` : `${S.rows.length - S.na} 項適用，${S.bad + S.warn + S.todo} 項要處理或注意`,
      calc: [`整理了 ${L.LAW_AG.length} 個機關、${S.rows.length} 項規定：要處理 ${S.bad}、要注意 ${S.warn}、還沒登記 ${S.todo}、符合 ${S.ok}、知道就好 ${S.info}、不適用 ${S.na}`,
        `適不適用看店家資料：${profTxt(S.p)}；員工 ${S.n} 人（不含老闆）`,
        ...xs.slice(0, 12).map((r) => `${LVL[r.lvl]}｜${r.t}${r.v ? `：${r.v}` : ''}`),
        xs.length > 12 ? `還有 ${xs.length - 12} 項，在法規頁看` : ''],
      from: xs.slice(0, 8).map((r) => ref('law', r.id, r.t, LVL[r.lvl])),
      to: [],
      why: ['每一項用三種方式判斷：系統照店裡資料自動檢查（打卡、班表、員工資料、溫度紀錄）、行事曆的法定期限上一次有沒有打勾、系統查不到的事有沒有「登記完成」（到期前 30 天提醒）。',
        '這裡整理的是一般小餐廳常見的規定，實際以主管機關最新公告和各縣市自治條例為準；有疑問請問記帳士、勞工局、衛生局、消防局。'],
      todo: [{ text: '到法規頁', view: 'law' }],
    });
  });
  // 工資：關帳後用存下來的那份；還沒關帳照打卡算（只有店長、老闆看得到還沒關帳的）
  L.payRowOf = (st, D, ym, sid) => {
    const arc = st.payArc && st.payArc[ym];
    const r = arc && (arc.rows || []).find((x) => x.sid === sid);
    if (r) return { ...r, closed: true, at: arc.at };
    return D.mgr && L.payCalc ? L.payCalc(st, sid, ym) : null;
  };
  const hh = (x) => Math.round((x || 0) * 100) / 100;
  const payHow = (r, k) => {
    const m = r.monthly;
    if (k === 'base') return m ? '：月薪（月中到職、離職照在職天數 ÷ 30）' : `：${hh(r.hours - r.rest1 - r.rest2 - r.rest3)} 小時 × ${money(r.rate)}（休息日的時數另外算）`;
    if (k === 'otPay') return `：每次加班的前 2 小時，共 ${hh(r.ot1)} 小時 × ${money(r.rate)} × ${m ? '4/3' : '1/3'}${r.ot2 ? `；第 3 小時起，共 ${hh(r.ot2)} 小時 × ${m ? '5/3' : '2/3'}` : ''}${m ? '' : '（工時的工資已在本薪）'}`;
    if (k === 'restPay') return `：每個休息日的前 2 小時，共 ${hh(r.rest1)} 小時 × 4/3${r.rest2 ? ` ＋ 第 3–8 小時，共 ${hh(r.rest2)} 小時 × 5/3` : ''}${r.rest3 ? ` ＋ 第 9 小時起，共 ${hh(r.rest3)} 小時 × 8/3` : ''}，× 每小時 ${money(r.rate)}`;
    if (k === 'holPay') return `：國定假日上班 ${hh(r.holH)} 小時 × ${money(r.rate)}（多給一倍）`;
    if (k === 'offPay') return `：例假上班 ${hh(r.offH)} 小時 × ${money(r.rate)}（多給一倍，只有天災、事變、突發事件才可以）`;
    if (k === 'lvPay') return `：有薪假 ${hh(r.lvH)} 小時`;
    if (k === 'lvDed') return `：請假 ${hh(r.lvH)} 小時中不給工資或給半薪的部分`;
    if (k === 'dli') return '：勞保普通事故保險費，員工負擔 20%';
    if (k === 'dei') return '：就業保險費，員工負擔 20%';
    if (k === 'dnhi') return `：健保費，員工負擔 30%${r.dep ? ` × （本人＋眷屬 ${r.dep} 人）` : ''}`;
    if (k === 'dpen') return `：勞退自願提繳 ${r.pen6}%（可以從個人所得扣除）`;
    if (k === 'dnhi2') return `：沒有在店裡加健保，單次給付達最低工資扣 ${L.NHI2 * 100}%`;
    if (k === 'tax') return '：薪資所得扣繳';
    return '';
  };
  def('payRow', 1, (st, D, a) => {
    const [ym, sid] = String(a).split('|');
    if (!D.mgr && sid !== D.me.id) return null;
    const r = L.payRowOf(st, D, ym, sid);
    if (!r) return null;
    return clean({
      title: `${r.name} ${+ym.slice(5)} 月工資明細`,
      value: `實發 ${money(r.net)}`,
      calc: [r.monthly ? `月薪 ${money(r.salary)}；每小時工資 ＝ 月薪 ÷ 240 ＝ ${money(r.rate)}` : `時薪 ${money(r.rate)}`,
        `出勤 ${r.days} 天、${hh(r.hours)} 小時（照打卡扣休息；標「沒休到」的那天休息時間也算工時）`,
        ...L.PAY_ITEMS.filter(([k]) => r[k]).map(([k, n]) => `${n} ${money(r[k])}${payHow(r, k)}`),
        `應發合計 ${money(r.gross)}`,
        ...L.PAY_DED.filter(([k]) => r[k]).map(([k, n]) => `− ${n} ${money(r[k])}${payHow(r, k)}`),
        `扣除合計 ${money(r.ded)} → 實發 ${money(r.net)}`,
        r.taxNote || '',
        r.closed ? `${L.dayLabel(r.at)} 關帳：工資清冊保存 5 年` : '還沒關帳：照目前的打卡算；關帳後才發薪資單給本人'],
      from: [],
      to: D.mgr ? [ref('payTotal', ym, `${+ym.slice(5)} 月工資清冊`, '')] : [],
      why: ['工資清冊要記每個人每月工資的各項金額和總額，保存 5 年；發薪時要給工資明細：總額、各項目、扣了什麼、實發多少（勞基法第 23 條、施行細則第 14-1 條）。',
        '每週（一到日）第 6 個上班日算休息日、第 7 個算例假：休息日前 2 小時 1⅓ 倍、第 3–8 小時 1⅔ 倍、第 9 小時起 2⅔ 倍；時薪已含休息日工資，所以休息日的時數不另算本薪（勞動部問答）。',
        '勞健保自付額照當月工資對照投保級距估算，實際以申報的投保薪資為準；所得稅照起扣點粗算，正式扣繳請和記帳士確認。'],
      todo: [],
    });
  });
  def('payTotal', 2, (st, D, a) => {
    const ym = String(a);
    const arc = st.payArc && st.payArc[ym];
    const P = arc ? { rows: arc.rows, er2: arc.er2, closed: true } : L.payroll(st, ym);
    const t = (k) => P.rows.reduce((n, r) => n + (r[k] || 0), 0);
    return clean({
      title: `${ym.slice(0, 4)} 年 ${+ym.slice(5)} 月工資清冊`,
      value: `應發 ${money(t('gross'))}、實發 ${money(t('net'))}`,
      calc: [`${P.rows.length} 人有工資`, ...P.rows.map((r) => `${r.name}：應發 ${money(r.gross)} − 扣除 ${money(r.ded)} ＝ 實發 ${money(r.net)}`),
        `合計：應發 ${money(t('gross'))}、扣除 ${money(t('ded'))}、實發 ${money(t('net'))}`,
        P.er != null ? `店家另外負擔勞保、就保、職災、健保、勞退 ${money(P.er)}（照級距估算）` : '',
        `店家要繳的二代健保補充保費：（薪資總額 − 在店裡加健保的人的投保金額）× ${L.NHI2 * 100}% ＝ ${money(P.er2 || 0)}`,
        P.closed ? `${L.dayLabel(arc.at)} 已關帳，保存 5 年` : '還沒關帳'],
      from: P.rows.map((r) => ref('payRow', `${ym}|${r.sid}`, r.name, money(r.net))),
      to: [],
      why: ['工資清冊保存 5 年（勞基法第 23 條）；勞動檢查會看出勤紀錄和工資清冊對不對得上。', '二代健保補充保費（雇主）：每月薪資總額超過在店裡加健保的人的投保金額總和，差額要繳 2.11%（健保法第 34 條），跟健保費一起繳。'],
      todo: [],
    });
  });
  const LV2 = { bad: '要處理', warn: '要注意', info: '要補資料' };
  def('staffLaw', 1, (st, D, a) => {
    if (!D.mgr && a !== D.me.id) return null;
    const r = L.staffLaw(st, D.now, a);
    if (!r) return null;
    const s = L.staffOf(st, a);
    const y = +D.now.date.slice(0, 4);
    return clean({
      title: `${r.name}的法定資料`,
      value: r.items.length ? `${r.items.length} 項要補或到期` : '都齊了',
      calc: [`出生日期：${s.birth || '還沒填'}${r.age != null ? `（${r.age} 歲）` : ''}`,
        `到職日：${s.hire || '還沒填'}；勞保、就保、職災加保日：${s.insIn || '還沒填'}`,
        `食品從業人員健康檢查：${s.hc ? `${s.hc} 檢查，${L.addMonths(s.hc, L.HC_MONTHS)} 到期` : '沒有紀錄'}`,
        `勞工一般體格（健康）檢查：${s.pe ? `${s.pe}；${r.age != null ? `${r.age} 歲` : ''}每 ${L.peYears(r.age, D.now.date)} 年一次` : '沒有紀錄'}`,
        `${y} 年食品衛生教育訓練 ${L.trainH(st, a, y, ['food', 'cert'])} 小時（每年至少 ${L.TRAIN_H} 小時）`,
        s.cert ? `中餐烹調技術士證：有；${y} 年衛生講習 ${L.trainH(st, a, y, ['cert'])} 小時（每年至少 ${L.CERT_H} 小時）` : '',
        ...r.items.map((x) => `${LV2[x.lvl] || '要注意'}：${x.t}（${x.sub}）`)],
      from: [],
      to: D.mgr ? [ref('lawSum', '', '法規總覽', '')] : [],
      why: ['食品從業人員：新進要先健康檢查合格才能上工，之後每年至少一次；新進至少 3 小時、每年至少 3 小時衛生教育訓練（食品良好衛生規範準則）。',
        '勞工名卡要有出生日期、到職日；未滿 18 歲要有法定代理人同意書，未滿 16 歲是童工，有工時限制（勞基法第 7、45–48 條）。勞保、就保、職災保險到職當天加保。',
        '這些資料只有老闆、店長和本人看得到。'],
      todo: D.mgr ? [{ text: '編輯資料', act: 'staffEdit', id: a, rank: 2 }] : [],
    });
  });
  def('certNeed', 2, (st, D) => {
    const C = L.certNeed(st);
    const ks = st.staff.filter((s) => s.active && s.role !== 'owner' && s.area === 'kitchen');
    return clean({
      title: '烹調技術士證比例',
      value: C.rate ? `要 ${C.need} 人，有 ${C.have} 人` : '這個業別不用',
      calc: [`業別：${C.kind}${C.rate ? `，持證比例 ${Math.round(C.rate * 100)}%` : '，沒有規定比例'}`,
        C.rate ? `廚房人員 ${C.n} 人 × ${Math.round(C.rate * 100)}% ＝ ${hh(C.n * C.rate)}，未滿一人以一人計 → 要 ${C.need} 人` : '',
        `有證的：${ks.filter((s) => s.cert).map((s) => s.name).join('、') || '沒有'}`,
        C.rate && !C.ok ? `還差 ${C.need - C.have} 人` : ''],
      from: [],
      to: [ref('law', 'cert', '持證廚師', '')],
      why: ['餐飲業者要僱用一定比例持有中餐烹調技術士證的廚師：一般餐館 50%、中央廚房式 70%、自助餐 60%；麵店、小吃店、速食、早餐店不在比例範圍（食品業者專門職業或技術證照人員設置及管理辦法第 5 條及公告）。',
        '持證廚師每年要上 8 小時衛生講習，並在食藥署平台登錄（同辦法第 9 條）。業別在法規頁「店家資料」改。'],
      todo: [],
    });
  });
  def('labels', 2, (st) => {
    const B = L.labels(st);
    return clean({
      title: '菜單標示：肉品原產地、基因改造',
      value: B.meat.length || B.gmo ? `${B.meat.length + (B.gmo ? 1 : 0)} 項要標${B.miss ? `，${B.miss} 項食材沒填原產地` : ''}` : '目前菜單沒有要標的',
      calc: [...B.meat.map((x) => `${x.text}（${x.ing.map((i) => i.name).join('、')}；用在 ${x.dishes.map((m) => m.name).join('、')}）`),
        ...B.meat.flatMap((x) => x.miss.map((i) => `${i.name}還沒填原產地`)),
        B.gmo ? `${B.gmo.text}（用在 ${B.gmo.dishes.map((m) => m.name).join('、')}）` : '',
        B.soy.length ? `${B.soy.map((i) => i.name).join('、')}可能是黃豆或玉米製品，請在食材設定填是不是基改` : ''],
      from: [],
      to: [ref('law', 'origin', '豬肉、牛肉原產地', ''), ref('law', 'gmo', '基因改造標示', '')],
      why: ['供應豬肉、牛肉及其可食部位的餐廳，要在菜單、價目表或店內明顯處標示原產地（屠宰國），混用的全部列出（食品安全衛生管理法第 25 條及公告）。',
        '直接用基因改造黃豆、玉米做的食物要標「基因改造」或「含基因改造」（同法第 22、25 條；直接供應飲食場所標示規定）。系統照菜單用到的食材整理，食材在「庫存叫貨」編輯。'],
      todo: [],
    });
  });
  def('tempMon', 2, (st, D, a) => {
    const ym = String(a);
    const rows = L.tempRows(st, `${ym}-01`, L.monthEnd(ym));
    const bad = rows.filter((r) => L.tempBad(r.c, r.f).length);
    const avg = (k) => (rows.length ? hh(rows.reduce((n, r) => n + r[k], 0) / rows.length) : null);
    return clean({
      title: `${+ym.slice(5)} 月溫度紀錄`,
      value: `${rows.length} 筆${bad.length ? `，${bad.length} 筆異常` : ''}`,
      calc: [rows.length ? `冷藏平均 ${avg('c')}°C、冷凍平均 ${avg('f')}°C` : '這個月還沒有紀錄',
        ...bad.slice(0, 8).map((r) => `${L.dayLabel(r.date)} ${hm(r.at)} ${name(st, r.by)}：${L.tempBad(r.c, r.f).join('、')}`),
        `法定：冷藏 ≤ ${L.T_COLD}°C、冷凍 ≤ ${L.T_FROZE}°C；店內標準冷藏 ≤ ${L.T_COLD_IN}°C`],
      from: [],
      to: [ref('law', 'temp', '溫度紀錄', '')],
      why: ['冷藏、冷凍設備要維持溫度並作成紀錄（食品良好衛生規範準則），紀錄保存 5 年。每天開店和中午的溫度任務打勾時填，異常會立刻通知店長。'],
      todo: [],
    });
  });

  L.whyRank = (k) => RANK[k] || 3;
  // 其他檔案（live-plus-why.js）也用同一套登記說明
  L.whyDef = def;
  L.whyRef = ref;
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
      D.mgr && L.fillPreview ? { title: '排班 → 發布', note: '預估 → 需要人數 → 一鍵排班（先排適合的時段）→ 一鍵配對補缺口 → 每週固定時間自動發布、寄信和 LINE → 員工確認收到', nodes: [
        ref('prefRule', '', '員工時段分析', `近 ${L.PREF_DAYS / 7} 週`),
        ref('fillPre', 1, '一鍵配對（下週）', ''),
        ref('schedAuto', '', '每週自動發布', ''),
        ref('mailTo', 1, '通知', ''),
        ref('ack', 1, '下週確認', ''),
      ].map((x) => fill(st, D, x)) } : null,
      D.rev && D.mgr ? { title: 'Google 評論 → 公關', note: '同步進來 → 交給客服同事 → 算公關風險 → 高風險立刻通知 → 期限內回覆 → 有具體事件的轉成客訴', nodes: [
        ref('revSync', '', '上次同步', D.rev.sync ? `${L.md(D.rev.sync.date)} ${hm(D.rev.sync.t)}` : '還沒同步'),
        ref('revRating', '', 'Google 評分', D.rev.rating != null ? `${D.rev.rating.toFixed(1)} ★` : '—'),
        bad(ref('revOpen', '', '待回覆', `${D.rev.open.length} 則`), D.rev.over.length > 0),
        bad(ref('revHigh', '', '公關風險高', `${D.rev.high.length} 則`), D.rev.high.length > 0),
        ref('revTime', '', '平均回覆', D.rev.avgH != null ? `${D.rev.avgH.toFixed(1)} 小時` : '—'),
      ] } : null,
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
    return rows.filter(Boolean).map((r) => ({ ...r, nodes: r.nodes.filter((x) => x && N[x.k] && D.rank >= L.whyRank(x.k)).map((x) => fill(st, D, x)) })).filter((r) => r.nodes.length);
  };
}(typeof window !== 'undefined' ? window : globalThis));
