/* 餐廳營運中樞：共用小工具。
   格式（時間、金額、百分比、數量）、需要人數、有薪工時、國定假日與期限順延、可上班時段、SOP 問答，
   以及 schedule.js 在週視圖上寫通知與紀錄用的 log／notify／actor。瀏覽器與伺服器共用。 */
(function (root) {
  const OS = root.OS;
  const S = OS.SEED;
  const sum = (a, f) => a.reduce((n, x) => n + (f ? f(x) : x), 0);
  const pad = (n) => String(n).padStart(2, '0');

  OS.hm = (m) => { const v = Math.floor(m); return `${pad(Math.floor(v / 60) % 24)}:${pad(v % 60)}`; };
  // 營業日過了午夜的時間（≥ 1440，例如 1560）：需要分清楚的地方寫「隔天 02:00」
  OS.hmd = (m) => (m >= 1440 ? `隔天 ${OS.hm(m)}` : OS.hm(m));
  // 千分位：toLocaleString 每次都要建一個格式器，很慢（產生試用資料時會呼叫上萬次）；結果一樣
  OS.group = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  OS.money = (n) => { const v = Math.round(n); return `NT$${OS.group(v === 0 ? 0 : v)}`; };
  OS.pct = (x, d) => `${(x * 100).toFixed(d || 0)}%`;
  OS.qty = (x, unit) => `${Number(x.toFixed(x >= 100 || Number.isInteger(x) ? 0 : 1))} ${unit}`;
  OS.sum = sum;
  // 需要人數＝這個小時的預估單量 ÷ 每人每小時可處理的單數 ＋ 1，最少 2 人
  OS.need = (f) => Math.max(2, Math.ceil(f / S.capacity) + 1);
  // 有薪工時＝班表時間扣掉休息（超過 4 小時扣 30 分鐘、超過 8.5 小時扣 1 小時）
  OS.workH = (sh) => { const span = (sh.e - sh.s) / 60; return span - (span > 8.5 ? 1 : span > 4 ? 0.5 : 0); };
  /* ---------- 國定假日（勞工放假的日子） ----------
     勞基法第 37 條：內政部「紀念日及節日實施條例」裡放假的紀念日、節日，加上勞動節；2026 年起一年 16 天
     （元旦、小年夜、除夕、春節初一到初三、和平紀念日、兒童節、清明、勞動節、端午、中秋、教師節、國慶日、光復節、行憲紀念日）。
     日期照行政院人事行政總處公布的 2026、2027 年政府行政機關辦公日曆表；這兩年都沒有補班日。
     每一筆 [名稱, 原本那天]：沒有第二項＝當天就是國定假日（員工這天上班，工資加倍）；
     有第二項＝原本那天碰到週六、日，政府機關改在這天補假（民間的補假日由勞資雙方約定，這裡只標示，不自動加倍）。
     人事總處通常年中公布下一年的日曆表，2028 年公布後補上；沒有資料的日子 OS.holiKnown 回 false。 */
  OS.HOLI = {
    '2026-01-01': ['元旦'],
    '2026-02-15': ['小年夜'], '2026-02-16': ['除夕'], '2026-02-17': ['春節（初一）'], '2026-02-18': ['春節（初二）'], '2026-02-19': ['春節（初三）'],
    '2026-02-20': ['小年夜補假', '2026-02-15'],
    '2026-02-27': ['和平紀念日補假', '2026-02-28'], '2026-02-28': ['和平紀念日'],
    '2026-04-03': ['兒童節補假', '2026-04-04'], '2026-04-04': ['兒童節'], '2026-04-05': ['清明節'], '2026-04-06': ['清明節補假', '2026-04-05'],
    '2026-05-01': ['勞動節'], '2026-06-19': ['端午節'], '2026-09-25': ['中秋節'], '2026-09-28': ['教師節'],
    '2026-10-09': ['國慶日補假', '2026-10-10'], '2026-10-10': ['國慶日'],
    '2026-10-25': ['光復節'], '2026-10-26': ['光復節補假', '2026-10-25'], '2026-12-25': ['行憲紀念日'],
    '2027-01-01': ['元旦'],
    '2027-02-04': ['小年夜'], '2027-02-05': ['除夕'], '2027-02-06': ['春節（初一）'], '2027-02-07': ['春節（初二）'], '2027-02-08': ['春節（初三）'],
    '2027-02-09': ['春節補假', '2027-02-06'], '2027-02-10': ['春節補假', '2027-02-07'],
    '2027-02-28': ['和平紀念日'], '2027-03-01': ['和平紀念日補假', '2027-02-28'],
    '2027-04-04': ['兒童節'], '2027-04-05': ['清明節'], '2027-04-06': ['兒童節補假', '2027-04-04'],
    '2027-04-30': ['勞動節補假', '2027-05-01'], '2027-05-01': ['勞動節'], '2027-06-09': ['端午節'], '2027-09-15': ['中秋節'], '2027-09-28': ['教師節'],
    '2027-10-10': ['國慶日'], '2027-10-11': ['國慶日補假', '2027-10-10'], '2027-10-25': ['光復節'],
    '2027-12-24': ['行憲紀念日補假', '2027-12-25'], '2027-12-25': ['行憲紀念日'],
    '2027-12-31': ['元旦補假', '2028-01-01'], '2028-01-01': ['元旦'],
  };
  OS.HOLI_FROM = '2026-01-01';
  OS.HOLI_TO = '2027-12-31';
  const dow = (date) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7; // 0＝週一
  const nextDate = (date) => new Date(Date.parse(`${date}T00:00:00Z`) + 864e5).toISOString().slice(0, 10);
  // 這一天的假日：{ date, name, obs（補假的話是原本那天）, pay（員工上班要加倍） }；不是假日回 null
  OS.holiOf = (date) => { const h = OS.HOLI[date]; return h ? { date, name: h[0], obs: h[1] || '', pay: !h[1] } : null; };
  OS.holiPay = (date) => { const h = OS.HOLI[date]; return !!h && !h[1]; };
  OS.holiKnown = (date) => (date >= OS.HOLI_FROM && date <= OS.HOLI_TO) || !!OS.HOLI[date];
  // 機關不上班的日子：週六、週日、國定假日和補假
  OS.offDay = (date) => dow(date) >= 5 || !!OS.HOLI[date];
  /* 期限遇到假日順延（行政程序法第 48 條）：最後一天是週六、日、國定假日或補假，延到下一個上班日。
     不知道那一年的假日時，只跳過週六、日 */
  // 幾歲（到那一天為止的足歲）：出生日期 'YYYY-MM-DD'；沒填回 null
  OS.ageAt = (birth, date) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(birth || '')) || !date) return null;
    return +date.slice(0, 4) - +birth.slice(0, 4) - (date.slice(5) < birth.slice(5) ? 1 : 0);
  };
  OS.dueShift = (date) => { let d = date; for (let k = 0; k < 15 && OS.offDay(d); k += 1) d = nextDate(d); return d; };

  /* ---------- 最低工資與雇主負擔的勞保、就保、職災、工資墊償、健保、勞退（每年 1 月 1 日換一份） ----------
     來源（2026-12 查證）：勞保局「勞工保險投保薪資分級表」「職災保險投保薪資分級表」「保險費分擔金額表」
     「勞工退休金月提繳分級表」（115、116 年版）、勞動部「勞工職業災害保險適用行業別及費率表」（114 年起，
     餐飲業 0.12%＋上下班 0.07%）、積欠工資墊償基金提繳及墊償管理辦法第 3 條（0.025%）、健保署
     「保險費負擔金額表」（115.1.1，費率 5.17%、雇主 60%、平均眷口 0.56）。116 年健保分級表還是草案（nhiDraft）。
     liPart：部分工時薪資未達最低工資時才能用的勞保級距；職災、健保沒有，最低就是最低工資。 */
  const LAB_PART = [11100, 12540, 13500, 15840, 16500, 17280, 17880, 19047, 20008, 21009, 22000, 23100, 24000, 25250, 26400, 27600, 28590];
  const LAB_PEN = [1500, 3000, 4500, 6000, 7500, 8700, 9900, ...LAB_PART, 29500, 30300, 31800, 33300, 34800, 36300, 38200, 40100, 42000, 43900, 45800,
    48200, 50600, 53000, 55400, 57800, 60800, 63800, 66800, 69800, 72800, 76500, 80200, 83900, 87600, 92100, 96600, 101100, 105600, 110100, 115500,
    120900, 126300, 131700, 137100, 142500, 147900, 150000];
  const labYear = (minM, minH, li, part, draft) => {
    const pen = LAB_PEN.filter((g) => g !== 30300 || minM === 29500).concat(minM === 29500 ? [] : [minM]).sort((a, b) => a - b);
    const full = pen.filter((g) => g >= minM);
    return {
      minM, minH, li, ei: 0.01, occ: 0.0019, fund: 0.00025, pen: 0.06, nhi: 0.0517, nhiEr: 0.6, nhiDep: 0.56, nhiDraft: !!draft,
      liFull: full.filter((g) => g <= 45800), liPart: part, occG: full.filter((g) => g <= 72800), penG: pen, nhiG: full,
    };
  };
  OS.LAB = {
    2026: labYear(29500, 196, 0.115, LAB_PART),
    2027: labYear(30900, 205, 0.12, [...LAB_PART, 29500], true),
  };
  // 那一天適用哪一年的數字；還沒公布的年份先用最近一年的（known: false）
  OS.labOf = (date) => {
    const y = +String(date).slice(0, 4);
    const ys = Object.keys(OS.LAB).map(Number).sort((a, b) => a - b);
    const use = OS.LAB[y] ? y : y > ys[ys.length - 1] ? ys[ys.length - 1] : ys[0];
    return { year: use, known: !!OS.LAB[y], ...OS.LAB[use] };
  };
  OS.minWage = (date) => { const Y = OS.labOf(date); return { m: Y.minM, h: Y.minH, year: Y.year, known: Y.known }; };
  // 照月薪資總額找投保級距：第一個大於等於的；超過最高一級用最高一級
  OS.gradeOf = (list, amt) => list.find((g) => g >= amt) || list[list.length - 1];
  const rnd = (x) => Math.round(x + 1e-7);
  /* 一個人一個月雇主要付多少（整月在職）。monthly：月薪資總額；part：部分工時；nhi：要不要由店裡加健保。
     勞保＋就保照勞保局分擔金額表的算法：普通事故和就保各自四捨五入；健保＝投保金額 × 5.17% × 60% × 1.56。 */
  OS.insOf = (monthly, date, o) => {
    const Y = OS.labOf(date);
    const m = Math.max(0, Math.round(monthly || 0));
    const part = !!(o && o.part) && m < Y.minM;
    const nhiOn = !(o && o.nhi === false);
    const g = {
      li: part ? OS.gradeOf([...Y.liPart, Y.minM], m) : OS.gradeOf(Y.liFull, Math.max(m, Y.minM)),
      occ: OS.gradeOf(Y.occG, Math.max(m, Y.minM)),
      pen: OS.gradeOf(Y.penG, m),
      nhi: OS.gradeOf(Y.nhiG, Math.max(m, Y.minM)),
    };
    const er = {
      li: rnd(g.li * Y.li * 0.7), ei: rnd(g.li * Y.ei * 0.7), occ: rnd(g.occ * Y.occ), fund: rnd(g.li * Y.fund),
      nhi: nhiOn ? rnd(g.nhi * Y.nhi * Y.nhiEr * (1 + Y.nhiDep)) : 0, pen: rnd(g.pen * Y.pen),
    };
    const total = er.li + er.ei + er.occ + er.fund + er.nhi + er.pen;
    return { year: Y.year, known: Y.known, nhiDraft: Y.nhiDraft, monthly: m, part, nhiOn, g, er, total, Y };
  };
  // 可上班時段：全天／只能早（15:00 前下班）／只能晚（14:00 後上班）／不行
  // 問卷也可以填自訂時間「開始-結束」（分鐘，例如 '600-900'＝10:00–15:00）：班要整個落在裡面
  OS.availSpan = (a) => { const m = /^(\d{1,4})-(\d{1,4})$/.exec(a || ''); return m ? [+m[1], +m[2]] : null; };
  OS.availOk = (av, sid, d, s, e) => {
    const a = ((av || {})[sid] || [])[d] || 'all';
    const x = OS.availSpan(a);
    if (x) return s >= x[0] && e <= x[1];
    return a === 'all' || (a === 'am' && e <= 15 * 60) || (a === 'pm' && s >= 14 * 60);
  };
  OS.availLabel = (a) => { const x = OS.availSpan(a); return x ? `${OS.hm(x[0])}–${OS.hm(x[1])}` : S.availName[a || 'all'] || '全天'; };

  const staffOf = (st, id) => st.staff.find((s) => s.id === id);
  OS.staffOf = staffOf;
  OS.actor = (st) => st.actorName || (staffOf(st, st.me) || { name: '' }).name;
  // 週視圖上的紀錄與通知：live.js 的 writeBack() 會把它們寫回正式資料
  OS.log = (st, kind, text, chain) => {
    st.log.unshift({ id: ++st.seq.log, t: Math.floor(st.clock), kind, text, chain: chain || [] });
    if (st.log.length > 120) st.log.length = 120;
  };
  OS.notify = (st, to, text) => {
    st.seq.msg = (st.seq.msg || 0) + 1;
    st.msgs.unshift({ id: st.seq.msg, t: Math.floor(st.clock), to, text });
    if (st.msgs.length > 80) st.msgs.length = 80;
  };

  /* ---------- 知識中心問答（關鍵字比對） ---------- */
  OS.answer = function answer(q, docs) {
    const text = String(q || '').toLowerCase().trim();
    if (!text) return { doc: null, steps: [] };
    let best = null;
    let bestScore = 0;
    (docs || S.docs).forEach((d) => {
      let score = 0;
      d.kw.forEach((k) => { if (text.includes(k.toLowerCase())) score += k.length + 1; });
      if (text.includes(d.title)) score += 6;
      if (text.includes(d.id.toLowerCase())) score += 10;
      if (score > bestScore) { bestScore = score; best = d; }
    });
    if (!best) return { doc: null, steps: [] };
    const hits = best.steps.map((s, i) => ({ s, i, hit: best.kw.some((k) => text.includes(k.toLowerCase()) && s.includes(k)) }));
    const picked = hits.filter((h) => h.hit);
    return { doc: best, steps: picked.length ? picked : hits.slice(0, 3), all: hits };
  };
})(typeof window !== 'undefined' ? window : globalThis);
