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
        at.offIn || at.offOut ? `${L.offTxt(L.offOf(at))}：沒網路時按的，用按下去的時間算（8 小時內補傳才收）` : '',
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

  /* ================= 對外 ================= */
  L.whyRank = (k) => RANK[k] || 3;
  // 其他檔案（live-plus-why.js）也用同一套登記說明
  L.whyDef = def;
  L.whyRef = ref;
  // 拆出去的說明檔（live-why-hr.js 人事與請假、live-why-sched.js 排班、live-why-law.js 法規）共用的小工具
  L.whyKit = { def, ref, clean, name, wd, h1, hm, money, pct, qty, sum, Sch, holTag, wkPayTxt, REST_WHY, HOLI_WHY, BREAK, mon, fm, mName, ma };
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
