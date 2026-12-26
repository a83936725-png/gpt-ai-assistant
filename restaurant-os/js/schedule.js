/* 排班中心：每週人力需求、勞基法檢查、AI 自動排班。
   規則（台灣勞基法，簡化版）：每日工時含加班不超過 12 小時、兩班間隔至少 11 小時、
   每 7 天至少 1 天例假、每週正常工時 40 小時（超過算加班，每月加班上限 46 小時）。 */
(function (root) {
  const OS = root.OS;
  const S = OS.SEED;
  const sum = OS.sum;
  const WF = [0.86, 0.84, 0.9, 0.95, 1.05, 1.3, 1.2]; // 週一到週日的單量比例（以週五為 1.05）
  const Sch = (OS.sched = {});
  const hm = (m) => OS.hm(m);
  const day = (w, d) => `${w ? '下週' : '週'}${OS.WEEK[d]}`;

  // 預估：有 fcFn 用它，沒有就用基準來客曲線 × 星期比例
  Sch.WF = WF;
  Sch.fc = (st, w, d, h) => {
    if (st.fcFn) return st.fcFn(w, d, h); // 依實際日結學出來的預估（live.js 提供）
    return Math.round(S.forecast[h] * (WF[d] / WF[4]));
  };
  // 發布狀態：每週各一個（st.pubW[w]）
  const setPub = (st, w, v) => { st.pubW[w] = v; };
  const isPub = (st, w) => !!st.pubW[w];
  Sch.isPub = isPub;
  Sch.shifts = (st, w) => st.shifts.filter((sh) => (sh.w || 0) === w);
  // 那一週的可上班時段：有填問卷的週照問卷（live.js 的 availW），沒有就用平常登記的
  Sch.avOf = (st, w) => (st.availW && st.availW[w]) || st.avail;
  Sch.capOf = (st, w, sid) => (st.capW && st.capW[w] && st.capW[w][sid]) || 0; // 問卷填的「這週最多幾小時」
  Sch.wantOf = (st, w, sid) => (st.wantW && st.wantW[w] && st.wantW[w][sid]) || 0; // 問卷填的「想多排（1）／少排一點（-1）」
  Sch.LESS = 0.7; // 「少排一點」：工時上限打 7 折
  Sch.WANT_PTS = 1.5; // 每小時加減幾分：和「全職還沒滿 32 小時」一樣重
  Sch.kNeed = (need) => Math.max(1, Math.ceil(need * 0.4)); // 廚房至少占 4 成
  const isK = (st, sid) => OS.staffOf(st, sid).area === 'kitchen';
  const covers = (sh, h) => sh.s <= h * 60 + 30 && sh.e > h * 60 + 30;
  Sch.covers = covers; // 這個班有沒有涵蓋 h 點（以 h:30 為準）
  // 時段：分析每個人常上、適合哪個時段（live-staffing.js），AI 排班也照這個加分
  Sch.BANDS = [
    { k: 'am', n: '早上', s: 9 * 60, e: 11 * 60 },
    { k: 'noon', n: '中午', s: 11 * 60, e: 14 * 60 },
    { k: 'aft', n: '下午', s: 14 * 60, e: 17 * 60 },
    { k: 'eve', n: '晚上', s: 17 * 60, e: 22 * 60 },
  ];
  Sch.ov = (sh, b) => Math.max(0, Math.min(sh.e, b.e) - Math.max(sh.s, b.s)); // 班和時段重疊幾分鐘
  Sch.bandOf = (sh) => Sch.BANDS.reduce((best, b) => (Sch.ov(sh, b) > Sch.ov(sh, best) ? b : best), Sch.BANDS[0]).k;
  // 這個人排這個班有多適合（0–1）：照班落在各時段的分鐘數，加權平均那個人各時段的適合度
  Sch.fitOf = (fit, sh) => {
    if (!fit) return 0;
    const tot = Sch.BANDS.reduce((n, b) => n + Sch.ov(sh, b), 0);
    return tot ? Sch.BANDS.reduce((n, b) => n + Sch.ov(sh, b) * (fit[b.k] || 0), 0) / tot : 0;
  };
  Sch.PREF_PTS = 4; // 適合度 1 加 4 分（補到一個缺人的小時是 10 分）：同樣能補缺口時，先排常上這個時段的人

  Sch.coverage = function coverage(st, w) {
    const list = Sch.shifts(st, w);
    return OS.WEEK.map((_, d) => OS.HOURS.map((h) => {
      const f = Sch.fc(st, w, d, h);
      const need = OS.need(f);
      const on = list.filter((sh) => sh.d === d && covers(sh, h));
      const k = on.filter((sh) => isK(st, sh.sid)).length;
      const kNeed = Sch.kNeed(need);
      return { d, h, f, need, sched: on.length, short: Math.max(0, need - on.length), extra: Math.max(0, on.length - need), k, kNeed, kShort: Math.max(0, kNeed - k) };
    }));
  };

  // 這個人在這週這天是不是童工（有填出生日期才知道；st.dates 是 L.view 給的兩週日期）
  Sch.young = (st, staff, w, d) => {
    const date = staff && staff.birth && st.dates && st.dates[w] ? st.dates[w][d] : null;
    const age = date ? OS.ageAt(staff.birth, date) : null;
    return age != null && age < 16;
  };

  /* ---------- 這個人這天能不能排這個班 ---------- */
  Sch.canWork = function canWork(st, list, prevSun, sid, w, d, s, e, o) {
    const opt = o || {};
    const staff = OS.staffOf(st, sid);
    if (st.leaves.some((l) => l.sid === sid && l.w === w && l.d === d && l.st !== 'no')) return '當天請假';
    if (!opt.anyTime && (w > 0 || d > st.dow) && !OS.availOk(Sch.avOf(st, w), sid, d, s, e)) return '不在可上班時段'; // anyTime：換班時代班同事自己答應了，可上班時段只提醒
    const mine = list.filter((x) => x.sid === sid);
    const ds = mine.filter((x) => x.d === d);
    if (ds.length >= 2) return '當天已有兩個班';
    if (ds.some((x) => x.s < e + (opt.gap || 0) && x.e + (opt.gap || 0) > s)) return '時間重疊';
    const t = { s, e };
    const dayH = sum(ds, OS.workH) + OS.workH(t);
    if (dayH > (opt.maxDay || 12)) return '單日超過工時上限';
    const weekH = sum(mine, OS.workH) + OS.workH(t);
    const cap = staff.ft ? (opt.ftCap || 46) : (staff.cap || 24);
    if (weekH > cap) return '本週工時已滿';
    const mx = opt.anyTime ? 0 : Sch.capOf(st, w, sid);
    if (mx && weekH > mx) return '超過問卷填的時數';
    // 問卷勾「這週少排一點」：沒填最多幾小時，就抓平常上限的 7 成（全職抓 40 小時的 7 成）
    if (!mx && !opt.anyTime && Sch.wantOf(st, w, sid) < 0 && weekH > Math.round((staff.ft ? 40 : cap) * Sch.LESS)) return '問卷填了這週少排一點';
    // 童工（15 歲以上未滿 16 歲）：每天 ≤ 8 小時、每週 ≤ 40 小時、晚上 8 點到早上 6 點不能上班（勞基法第 47、48 條）
    if (Sch.young(st, staff, w, d)) {
      if (dayH > 8) return '童工每天最多 8 小時';
      if (weekH > 40) return '童工每週最多 40 小時';
      if (e > 20 * 60 || s < 6 * 60) return '童工晚上 8 點到早上 6 點不能上班';
    }
    const days = new Set(mine.map((x) => x.d));
    days.add(d);
    if (days.size > (opt.maxDays || 6)) return '本週要休 1 天';
    // 不能連續上班超過 6 天：跨週也算（下週接著本週看；勞基法第 36 條、施行細則第 22-3 條）
    if (w > 0 && Sch.shifts) {
      const on = [...OS.WEEK.map((_, k) => Sch.shifts(st, w - 1).some((x) => x.sid === sid && x.d === k)), ...OS.WEEK.map((_, k) => days.has(k))];
      let run = 0;
      if (on.some((x) => { run = x ? run + 1 : 0; return run > 6; })) return '連續上班會超過 6 天';
    }
    const first = Math.min(s, ...ds.map((x) => x.s));
    const last = Math.max(e, ...ds.map((x) => x.e));
    const prev = d > 0 ? mine.filter((x) => x.d === d - 1) : prevSun.filter((x) => x.sid === sid);
    const next = mine.filter((x) => x.d === d + 1);
    if (prev.length && (1440 - Math.max(...prev.map((x) => x.e))) + first < 660) return '和前一天間隔不到 11 小時';
    if (next.length && (1440 - last) + Math.min(...next.map((x) => x.s)) < 660) return '和隔天間隔不到 11 小時';
    return '';
  };

  /* ---------- 一個人一週的工時與薪資：每天超過 8 小時或一週超過 40 小時算加班（取多的） ----------
     加班費照勞基法第 24 條第 1 項的級距：每天加班的前 2 小時多給 1/3（以 0.34 估），再 2 小時多給 2/3（以 0.67 估）；
     一週超過 40 小時但每天沒超過 8 小時的部分以 0.34 估。
     休息日：每 7 天要有 1 天例假、1 天休息日（勞基法第 36 條）。這週上了 6 天班，第 6 個上班日就是在休息日上班（照實際時數算）：
     前 2 小時 1⅓（以 1.34 估）、第 3–8 小時 1⅔（以 1.67 估）、第 9 小時起 2⅔（以 2.67 估）（第 24 條第 2 項；勞動部休息日加班費圖示）。
     月薪人員那天的工資已含在月薪裡，這是另外多給的；時薪人員的時薪已含例假、休息日的工資（勞動部問答 7170），這就是當天的全部工資。
     所以兩種人都是：休息日的時數不算一般工資，另外照上面的倍數算。
     休息日的時數不算進每天 8 小時、每週 40 小時，但要算進每月 46 小時的加班上限（第 36 條第 3 項）。
     第 7 個上班日是例假，只有天災、事變、突發事件才可以叫人上班，工資加倍並且事後補假（第 40 條）：時薪人員是工資 × 2，月薪人員多給一倍。
     hol（選填）：這週 7 天哪幾天是國定假日（[週一…週日] 的 true／false）。國定假日上班工資加倍（勞基法第 39 條）：
     8 小時內的工時多給一倍（holH × 時薪）；這些時數不算進一週 40 小時；超過 8 小時的照加班算。 */
  Sch.OT1 = 0.34;
  Sch.OT2 = 0.67;
  Sch.REST1 = 1.34;
  Sch.REST2 = 1.67;
  Sch.REST3 = 2.67;
  Sch.payOf = (s, mine, hol) => {
    const dayH = OS.WEEK.map((_, d) => sum(mine.filter((x) => x.d === d), OS.workH));
    const hours = sum(dayH);
    const on = dayH.map((h, d) => (h > 0 ? d : -1)).filter((d) => d >= 0);
    const restD = on.length >= 6 ? on[5] : -1; // 第 6 個上班日＝休息日
    const offD = on.length >= 7 ? on[6] : -1; // 第 7 個上班日＝例假
    const restH = restD >= 0 ? dayH[restD] : 0;
    const offH = offD >= 0 ? dayH[offD] : 0;
    const rest1 = Math.min(2, restH);
    const rest2 = Math.min(6, restH - rest1);
    const rest3 = restH - rest1 - rest2;
    const restPay = s.wage * (rest1 * Sch.REST1 + rest2 * Sch.REST2 + rest3 * Sch.REST3);
    const special = (d) => d === restD || d === offD;
    const holH = hol ? dayH.reduce((n, h, d) => n + (hol[d] && !special(d) ? Math.min(8, h) : 0), 0) : 0;
    const dx = dayH.map((h, d) => (special(d) ? 0 : Math.max(0, h - 8)));
    const daily = sum(dx);
    const ot = Math.max(daily, hours - holH - restH - offH - 40);
    const ot2 = sum(dx, (x) => Math.max(0, x - 2));
    const ot1 = ot - ot2;
    const otPay = s.wage * (ot1 * Sch.OT1 + ot2 * Sch.OT2);
    const base = (hours - restH - (s.ft ? offH : 0)) * s.wage; // 休息日照倍數另算；月薪人員例假那天的工資已含在月薪裡
    return {
      dayH, hours, ot, ot1, ot2, otPay, holH, restD, restH, rest1, rest2, rest3, restPay, offD, offH, ft: !!s.ft,
      otAll: ot + restH, pay: base + otPay + holH * s.wage + restPay + offH * s.wage,
    };
  };
  // 這週 7 天哪幾天是國定假日（st.dates 是 L.view 給的兩週日期；沒有日期的舊資料當作沒有）
  Sch.holOf = (st, w) => { const ds = st.dates && st.dates[w]; return ds && OS.holiPay ? ds.map((date) => OS.holiPay(date)) : null; };

  /* ---------- 勞基法與排班規則檢查 ---------- */
  Sch.law = function law(st, w) {
    const list = Sch.shifts(st, w);
    const prevSun = w ? Sch.shifts(st, w - 1).filter((x) => x.d === 6) : [];
    const issues = [];
    const per = {};
    const hol = Sch.holOf(st, w);
    st.staff.forEach((s) => {
      const mine = list.filter((x) => x.sid === s.id);
      const days = OS.WEEK.map((_, d) => mine.filter((x) => x.d === d).sort((a, b) => a.s - b.s));
      const p = Sch.payOf(s, mine, hol);
      const { dayH, hours, ot, holH } = p;
      const worked = dayH.filter((h) => h > 0).length;
      const add = (d, lvl, rule, text, id) => issues.push({ sid: s.id, w, d, lvl, rule, text, id });
      dayH.forEach((h, d) => { if (h > 12) add(d, 'bad', '單日工時超過 12 小時', `${day(w, d)} 排了 ${h} 小時`, days[d][0].id); });
      for (let d = 0; d < 7; d += 1) {
        const prev = d > 0 ? days[d - 1] : prevSun.filter((x) => x.sid === s.id);
        if (prev.length && days[d].length) {
          const end = Math.max(...prev.map((x) => x.e));
          const gap = (1440 - end) + days[d][0].s;
          if (gap < 660) add(d, 'bad', '兩班間隔不到 11 小時', `${d > 0 ? day(w, d - 1) : '上週日'} ${hm(end)} 下班、${day(w, d)} ${hm(days[d][0].s)} 上班，只隔 ${(gap / 60).toFixed(1)} 小時`, days[d][0].id);
        }
      }
      if (worked === 7) add(6, 'bad', '7 天都有班', '每 7 天至少要有 1 天例假', days[6][0].id);
      // 童工：每天 ≤ 8 小時、每週 ≤ 40 小時、20:00–06:00 不能上班、例假不能上班（勞基法第 47、48 條）
      const yd = OS.WEEK.map((_, d) => Sch.young(st, s, w, d));
      if (yd.some(Boolean)) {
        dayH.forEach((h, d) => { if (yd[d] && h > 8) add(d, 'bad', '童工單日超過 8 小時', `${day(w, d)} 排了 ${h} 小時`, days[d][0].id); });
        if (hours > 40) add(null, 'bad', '童工每週超過 40 小時', `本週 ${hours} 小時`);
        mine.forEach((x) => { if (yd[x.d] && (x.e > 20 * 60 || x.s < 6 * 60)) add(x.d, 'bad', '童工夜間上班', `${day(w, x.d)} ${hm(x.s)}–${hm(x.e)}：晚上 8 點到早上 6 點不能上班`, x.id); });
      }
      if (p.restD >= 0) add(p.restD, 'warn', '休息日上班', `${day(w, p.restD)} 是這週第 6 個上班日，算休息日上班：要本人同意和勞資會議同意，${p.restH} 小時工資約 ${OS.money(p.restPay)}（1⅓、1⅔ 倍），時數算進每月 46 小時加班上限`, days[p.restD][0].id);
      // 不得連續工作超過 6 天（勞基法第 36 條；施行細則第 22-3 條）：跨週也算（下週接著本週看）
      if (w > 0 && worked < 7) {
        const prevOn = OS.WEEK.map((_, d) => Sch.shifts(st, w - 1).some((x) => x.sid === s.id && x.d === d));
        let run = 0;
        let best = 0;
        let at = null;
        [...prevOn, ...dayH.map((h) => h > 0)].forEach((on, i) => { run = on ? run + 1 : 0; if (run > best) { best = run; at = i - 7; } });
        if (best > 6 && at >= 0) add(at, 'bad', '連續上班超過 6 天', `連上 ${best} 天：每 7 天要有 1 天例假`, days[at][0].id);
      }
      if (p.otAll > 10.5) add(null, 'bad', '加班可能超過每月 46 小時', `本週加班 ${p.otAll} 小時${p.restH ? `（含休息日 ${p.restH} 小時）` : ''}，照這樣一個月會超過 46 小時`);
      else if (ot > 0) add(null, 'warn', '有加班', `本週 ${hours} 小時，加班 ${ot} 小時，加班費約 ${OS.money(p.otPay)}`);
      if (!s.ft && s.cap && hours > s.cap) add(null, 'warn', '超過兼職約定時數', `約定每週最多 ${s.cap} 小時，排了 ${hours} 小時`);
      const mx = Sch.capOf(st, w, s.id);
      if (mx && hours > mx) add(null, 'warn', '超過問卷填的時數', `問卷填這週最多 ${mx} 小時，排了 ${hours} 小時`);
      mine.forEach((x) => {
        if ((w > 0 || x.d > st.dow) && !OS.availOk(Sch.avOf(st, w), s.id, x.d, x.s, x.e)) add(x.d, 'warn', '超出可上班時段', `${day(w, x.d)} 登記「${OS.availLabel(Sch.avOf(st, w)[s.id][x.d])}」，排了 ${hm(x.s)}–${hm(x.e)}`, x.id);
        if (st.leaves.some((l) => l.sid === s.id && l.w === w && l.d === x.d && l.st === 'ok')) add(x.d, 'bad', '請假當天有班', `${day(w, x.d)} 已核准請假`, x.id);
      });
      per[s.id] = { hours, ot, ot1: p.ot1, ot2: p.ot2, otPay: p.otPay, worked, dayH, holH, restD: p.restD, restH: p.restH, rest1: p.rest1, rest2: p.rest2, rest3: p.rest3, restPay: p.restPay, offD: p.offD, offH: p.offH, ft: p.ft, otAll: p.otAll, pay: p.pay };
    });
    return { issues, per };
  };

  Sch.stats = function stats(st, w) {
    const cov = Sch.coverage(st, w).flat();
    const list = Sch.shifts(st, w);
    const L = Sch.law(st, w);
    return {
      shifts: list.length,
      hours: sum(list, OS.workH),
      cost: sum(Object.entries(L.per), ([sid, p]) => p.pay),
      okSlots: cov.filter((x) => x.short === 0).length,
      slots: cov.length,
      short: cov.filter((x) => x.short > 0),
      kShort: cov.filter((x) => x.kShort > 0),
      extra: sum(cov, (x) => x.extra),
      bad: L.issues.filter((x) => x.lvl === 'bad').length,
      warn: L.issues.filter((x) => x.lvl === 'warn').length,
    };
  };

  /* ---------- AI 自動排班（下週） ----------
     o.fill：一鍵配對＝已經排好的班全部保留，只幫缺人的時段補人（已發布的週，補上的班直接生效）
     st.pref（選填）：{ 員工: { 時段: 適合度 0–1 } }，同樣能補缺口時，先排常上這個時段的人
     o.trace（選填）：傳一個陣列進來，會照排的順序記下每個班是哪一步排的、補了幾小時缺口、適合度（給排班過程動畫用；結果不變） */
  Sch.auto = function auto(st, wk, fromDay, o) {
    const w = wk == null ? 1 : wk;
    const from = fromDay || 0;
    const fill = !!(o && o.fill);
    const trace = o && Array.isArray(o.trace) ? o.trace : null;
    const keep = fill ? Sch.shifts(st, w) : Sch.shifts(st, w).filter((x) => x.d < from);
    if (!fill) st.shifts = st.shifts.filter((x) => (x.w || 0) !== w || x.d < from);
    const prevSun = w ? Sch.shifts(st, w - 1).filter((x) => x.d === 6) : [];
    const need = [];
    const kNeed = [];
    const have = [];
    const kHave = [];
    for (let d = 0; d < 7; d += 1) {
      need[d] = OS.HOURS.map((h) => OS.need(Sch.fc(st, w, d, h)));
      kNeed[d] = need[d].map(Sch.kNeed);
      have[d] = OS.HOURS.map(() => 0);
      kHave[d] = OS.HOURS.map(() => 0);
    }
    const plan = [];
    const T = S.templates;
    const opt = (s) => ({ maxDay: 10, ftCap: 40, maxDays: s.ft ? 5 : 6, gap: 60 });
    const ok = (s, d, t) => d >= from && !Sch.canWork(st, plan, prevSun, s.id, w, d, t.s, t.e, opt(s));
    const hrs = {}; // 每個人目前排了幾小時（邊排邊加，不用每次重算）
    const put = (s, d, t, kept, why) => {
      if (trace && !kept) {
        // 排之前算：這個班補到幾個缺人的小時、幾個小時是多的
        let gain = 0;
        let waste = 0;
        let kg = 0;
        OS.HOURS.forEach((h, i) => {
          if (!covers(t, h)) return;
          if (need[d][i] - have[d][i] > 0) gain += 1; else waste += 1;
          if (s.area === 'kitchen' && kNeed[d][i] - kHave[d][i] > 0) kg += 1;
        });
        trace.push({
          ph: why || 3, sid: s.id, d, s: t.s, e: t.e, gain, waste, kg, fit: st.pref ? Sch.fitOf(st.pref[s.id], t) : null, bonus: !!s.ft && (hrs[s.id] || 0) < 32, want: Sch.wantOf(st, w, s.id) || 0,
        });
      }
      plan.push({ sid: s.id, w, d, s: t.s, e: t.e, kept });
      hrs[s.id] = (hrs[s.id] || 0) + OS.workH(t);
      OS.HOURS.forEach((h, i) => { if (covers(t, h)) { have[d][i] += 1; if (s.area === 'kitchen') kHave[d][i] += 1; } });
    };
    keep.forEach((x) => { const s = OS.staffOf(st, x.sid); if (s) put(s, x.d, x, true); });
    const hoursOf = (sid) => hrs[sid] || 0;
    // 1. 店長：從預估最高的一天排起，上收店班（打烊的日結、叫貨要店長做）；排滿 5 天，登記不行的那天跳過
    const dayLoad = OS.WEEK.map((_, d) => ({ d, f: sum(OS.HOURS, (h) => Sch.fc(st, w, d, h)) })).filter((x) => x.d >= from).sort((a, b) => a.f - b.f);
    const full = T.find((t) => t.k === '收店');
    if (!fill) {
      st.staff.filter((s) => s.area === 'manager').forEach((s) => {
        dayLoad.slice().reverse().forEach(({ d }) => { if (ok(s, d, full)) put(s, d, full, false, 1); });
      });
    }
    // 2. 每天 09:30 要有一位廚房全職備料（一鍵配對：那天已經有人備料就不用）
    const early = T.find((t) => t.k === '早班');
    for (let d = from; d < 7; d += 1) {
      if (fill && plan.some((p) => p.d === d && p.s <= early.s && p.e > early.s && OS.staffOf(st, p.sid).area === 'kitchen')) continue; // eslint-disable-line no-continue
      const k = st.staff.filter((s) => s.area === 'kitchen' && s.ft && ok(s, d, early)).sort((a, b) => hoursOf(a.id) - hoursOf(b.id))[0];
      if (k) put(k, d, early, false, 2);
    }
    // 3. 補缺口：每次挑「補到最多缺口、浪費最少、成本最低」的人和班別
    for (let guard = 0; guard < 400; guard += 1) {
      let best = null;
      st.staff.forEach((s) => {
        if (s.area === 'manager') return;
        for (let d = from; d < 7; d += 1) {
          T.forEach((t) => {
            let gain = 0;
            let waste = 0;
            OS.HOURS.forEach((h, i) => {
              if (!covers(t, h)) return;
              if (need[d][i] - have[d][i] > 0) gain += 1; else waste += 1;
              if (s.area === 'kitchen' && kNeed[d][i] - kHave[d][i] > 0) gain += 0.8;
            });
            if (!gain) return;
            const wh = OS.workH(t);
            const base = gain * 10 - waste * 4 - (wh * s.wage) / 200 + (st.pref ? Sch.PREF_PTS * Sch.fitOf(st.pref[s.id], t) : 0) + Sch.WANT_PTS * Sch.wantOf(st, w, s.id) * wh;
            // 先比分數，比目前最好的高才檢查能不能排（勞基法檢查比較花時間；結果和先檢查一樣）
            if (best && base + (s.ft ? wh * 1.5 : 0) <= best.score) return;
            const score = base + (s.ft && hoursOf(s.id) < 32 ? wh * 1.5 : 0);
            if (best && score <= best.score) return;
            if (!ok(s, d, t)) return;
            best = { s, d, t, score };
          });
        }
      });
      if (!best) break;
      put(best.s, best.d, best.t);
    }
    const added = [];
    const pub = fill && isPub(st, w);
    plan.filter((p) => !p.kept).forEach(({ kept, ...p }) => { st.seq.shift += 1; const sh = { id: `sh${st.seq.shift}`, ...p, late: 0 }; if (!pub) sh.draft = true; st.shifts.push(sh); added.push(sh); });
    const x = Sch.stats(st, w);
    const wn = w ? '下週' : '本週';
    if (fill) {
      st.added = added;
      OS.log(st, 'shift', `${OS.actor(st)}一鍵配對${wn}缺人的時段`, [
        added.length ? `補了 ${added.length} 個班、${sum(added, OS.workH)} 小時：${added.slice(0, 4).map((sh) => `${OS.staffOf(st, sh.sid).name} 週${OS.WEEK[sh.d]} ${hm(sh.s)}–${hm(sh.e)}`).join('、')}${added.length > 4 ? '…' : ''}` : '沒有可以補的人（可上班時段、工時上限或勞基法不允許）',
        '已經排好的班都沒動',
        `${x.okSlots}/${x.slots} 個時段人力足夠${x.short.length ? `，還有 ${x.short.length} 個時段沒人可排` : ''}`,
        pub ? '這週已經發布：補上的班直接通知當事人' : '還是草稿，發布後員工才看得到',
      ]);
      return added.length ? `補了 ${added.length} 個班，${x.okSlots}/${x.slots} 時段足夠` : '沒有可以補的人';
    }
    setPub(st, w, false);
    OS.log(st, 'shift', `${OS.actor(st)}用 AI 產生${wn}班表草稿`, [
      `依${wn}${from ? `週${OS.WEEK[from]}起` : ''}預估 ${sum(dayLoad, (y) => y.f)} 單、${st.staff.length} 位員工的可上班時段與請假`,
      ...(st.pref ? ['同樣能補缺口時，先排常上、適合這個時段的人（看近 8 週的班）'] : []),
      `${x.shifts} 個班、${x.hours} 小時、人力成本約 ${OS.money(x.cost)}`,
      `${x.okSlots}/${x.slots} 個時段人力足夠${x.short.length ? `，${x.short.length} 個時段沒人可排` : ''}`,
      `勞基法：${x.bad ? `${x.bad} 項違規` : '沒有違規'}`,
      '草稿還沒發布，員工看不到',
    ]);
    return `${wn}草稿：${x.shifts} 個班，${x.okSlots}/${x.slots} 時段足夠`;
  };

  Sch.publish = function publish(st, wk) {
    const w = wk == null ? 1 : wk;
    const wn = w ? '下週' : '本週';
    Sch.shifts(st, w).forEach((sh) => { delete sh.draft; });
    setPub(st, w, true);
    const x = Sch.stats(st, w);
    OS.notify(st, 'all', `【班表】${wn}班表已公布，請到排班中心確認自己的班`);
    st.staff.forEach((s) => {
      const mine = Sch.shifts(st, w).filter((sh) => sh.sid === s.id);
      if (mine.length) OS.notify(st, s.id, `【班表】你${wn} ${mine.length} 個班、${sum(mine, OS.workH)} 小時：${mine.sort((a, b) => a.d - b.d || a.s - b.s).slice(0, 3).map((sh) => `週${OS.WEEK[sh.d]} ${hm(sh.s)}`).join('、')}${mine.length > 3 ? '…' : ''}`);
    });
    OS.log(st, 'shift', `${OS.actor(st)}發布${wn}班表`, [`${x.shifts} 個班、人力成本約 ${OS.money(x.cost)}`, 'LINE 通知全體員工', '員工的「我的班表」同步更新', '之後的修改會個別通知當事人']);
    return `${wn}班表已發布`;
  };
  Sch.clear = function clear(st, wk, fromDay) {
    const w = wk == null ? 1 : wk;
    const from = fromDay || 0;
    const gone = Sch.shifts(st, w).filter((x) => x.d >= from);
    st.shifts = st.shifts.filter((x) => !gone.includes(x));
    setPub(st, w, false);
    OS.log(st, 'shift', `${OS.actor(st)}清除${w ? '下週' : '本週'}班表`, [`移除 ${gone.length} 個班`]);
    return `已清除${w ? '下週' : '本週'}班表`;
  };
})(typeof window !== 'undefined' ? window : globalThis);
