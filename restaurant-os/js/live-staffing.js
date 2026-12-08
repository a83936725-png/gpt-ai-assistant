/* 排班升級：每個人常上、適合哪個時段（時段分析）、備選／備用人力、一鍵配對、新增人力試算、每週固定時間自動發布、寄信給員工。
   - 時段分析：看近 8 週已發布、已經上過的班（換班、代班後的結果）：早上 9–11、中午 11–14、下午 14–17、晚上 17–22 各上了幾次
     （照時段長度換算：下午 3 小時，上滿 3 小時算 1 次、上 1.5 小時算 0.5 次，長的時段不會比較吃香），
     加上登記的可上班時段、那個時段準不準時，算出每個時段的適合度 0–1：
     適合度＝次數（最常上的時段算 1，其他照比例）× 60% ＋ 可以上這個時段的天數 ÷ 7 × 25% ＋ 那個時段的準時率 × 15%
   - 備選：一個班（或請假空出來的班）誰能接：請假、可上班時段、勞基法（單日 12 小時、間隔 11 小時、每週工時、7 休 1）都過了才列；
     分數＝適合度 × 60 ＋ 同組別 20 ＋ 這週還有空的時數（每小時 2.5 分，最多 20）。第一位＝備選、第二位＝備用。
   - 一鍵配對：已經排好的班不動，只幫缺人的時段補人（schedule.js 的補缺口模式），同樣能補時先排適合那個時段的人。
   - 新增人力試算：假設多一位兼職（外場／廚房、只能早／只能晚／全天），一鍵配對後還缺多少人時、多花多少；
     按「新增並套用」直接建立帳號、照試算的時段排班。
   - 每週自動發布：店長設定每週幾、幾點；時間到了（之後第一次有人打開系統時）下週還沒排就先 AI 排一版，
     沒有勞基法違規就發布、通知、寄信；有違規就不發布，通知店長。
   - 寄信、LINE：員工有填信箱就寄、有綁定 LINE 就傳自己的班表。先放進 st.outbox（ch：mail／line），由伺服器送出
     （RESEND_API_KEY＋MAIL_FROM、ROS_LINE_TOKEN＋ROS_LINE_SECRET）；試用版、單機版不會真的送。
   - 確認班表：發布後員工按「確認收到」；班被店長改過就要重新確認。還沒確認的人，第一個班的前一天 18:00 之後提醒一次
     （伺服器每天晚上 8 點多的排程、或有人打開系統時）。
   - 臨時徵人：有人臨時不能來（或請假、或某天要多一個人），問備用名單（能接的人，最多 6 位），先回「我可以」的人排進去；
     接之前再檢查一次勞基法、可上班時段、時間重疊。班開始了還沒人接就結束，通知店長。 */
(function (root) {
  const OS = root.OS;
  const L = OS.live;
  const Sch = OS.sched;
  const S = OS.SEED;
  const sum = OS.sum;
  const { def, notify, logIt: log } = L;
  const no = (m) => { throw new L.Oops(m); };
  const B = Sch.BANDS;
  const hm = (m) => OS.hm(m);
  L.BAND = Object.fromEntries(B.map((b) => [b.k, b.n]));
  L.PREF_W = { hist: 0.6, avail: 0.25, ontime: 0.15 };
  L.PREF_DAYS = 56;
  L.BK_PTS = { fit: 60, area: 20, perH: 2.5, left: 20 };
  const ALL = ['all', 'all', 'all', 'all', 'all', 'all', 'all'];
  const r2 = (x) => Math.round(x * 100) / 100;

  // 算過的記起來：同一份資料（rev 沒變）同一個條件不用重算（排班頁、數字說明會一直用到）
  const memo = new WeakMap();
  const cached = (st, key, fn) => {
    let m = memo.get(st);
    if (!m || m.rev !== st.rev) { m = { rev: st.rev, v: new Map() }; memo.set(st, m); }
    if (!m.v.has(key)) m.v.set(key, fn());
    return m.v.get(key);
  };
  const where = (v, date) => { for (let w = 0; w < 2; w += 1) { const d = v.dates[w].indexOf(date); if (d >= 0) return { w, d }; } return null; };
  const fitMap = (p) => (p ? Object.fromEntries(B.map((b) => [b.k, p.band[b.k].fit])) : null);
  L.fromDay = (now, w) => (w ? 0 : now.dow + (now.min >= 9 * 60 ? 1 : 0)); // 本週從哪一天起還能排（跟 AI 排班一樣）

  /* ---------- 時段分析 ---------- */
  L.prefs = (st, now) => cached(st, `p${now.date}`, () => {
    const from = L.addDays(now.date, -L.PREF_DAYS);
    const past = st.shifts.filter((x) => !x.draft && x.date >= from && x.date < now.date);
    const attBy = new Map();
    st.att.forEach((a) => { if (a.shift && a.date >= from) attBy.set(a.shift, a); });
    const out = {};
    L.crew(st).forEach((s) => {
      const mine = past.filter((x) => x.sid === s.id);
      const min = {};
      const seen = {};
      const late = {};
      B.forEach((b) => { min[b.k] = 0; seen[b.k] = 0; late[b.k] = 0; });
      const dow = [0, 0, 0, 0, 0, 0, 0];
      mine.forEach((x) => {
        B.forEach((b) => { min[b.k] += Sch.ov(x, b); });
        dow[L.dowOf(x.date)] += 1;
        const a = attBy.get(x.id);
        if (a) { const k = Sch.bandOf(x); seen[k] += 1; if (a.late > 5) late[k] += 1; }
      });
      const tot = sum(B, (b) => min[b.k]);
      const cnt = Object.fromEntries(B.map((b) => [b.k, min[b.k] / (b.e - b.s)])); // 上了幾次（照時段長度換算）
      const cTot = sum(B, (b) => cnt[b.k]);
      const mx = Math.max(...B.map((b) => cnt[b.k]));
      const nSeen = sum(B, (b) => seen[b.k]);
      const nLate = sum(B, (b) => late[b.k]);
      const onAll = nSeen ? 1 - nLate / nSeen : 1;
      const av = st.avail[s.id] || ALL;
      const band = {};
      B.forEach((b) => {
        const rel = mx ? cnt[b.k] / mx : 0;
        const avDays = av.filter((_, d) => OS.availOk(st.avail, s.id, d, b.s, b.e)).length;
        const on = seen[b.k] ? 1 - late[b.k] / seen[b.k] : onAll;
        band[b.k] = {
          h: Math.round(min[b.k] / 6) / 10, n: Math.round(cnt[b.k] * 10) / 10, share: cTot ? cnt[b.k] / cTot : 0, rel, avDays, seen: seen[b.k], late: late[b.k], on,
          fit: r2(L.PREF_W.hist * rel + L.PREF_W.avail * (avDays / 7) + L.PREF_W.ontime * on),
        };
      });
      const top = tot ? B.slice().sort((x, y) => cnt[y.k] - cnt[x.k])[0].k : '';
      const best = B.slice().sort((x, y) => band[y.k].fit - band[x.k].fit)[0].k;
      const days = dow.map((n, d) => ({ n, d })).filter((x) => x.n).sort((x, y) => y.n - x.n || x.d - y.d).slice(0, 2).map((x) => x.d);
      const sh = top ? Math.round(band[top].share * 100) : 0;
      const label = !mine.length ? '還沒有上班紀錄' : sh >= 45 ? `大部分在${L.BAND[top]}（${sh}%）` : `${L.BAND[top]}最多（${sh}%）`;
      out[s.id] = {
        sid: s.id, n: mine.length, h: Math.round(tot / 6) / 10, band, top, best, dow, days, onAll, nSeen, nLate, label, from,
      };
    });
    return out;
  });
  L.prefMap = (st, now) => { const P = L.prefs(st, now); return Object.fromEntries(Object.keys(P).map((sid) => [sid, fitMap(P[sid])])); };
  L.fitOf = (st, now, sid, sh) => Sch.fitOf(fitMap(L.prefs(st, now)[sid]), sh);

  /* ---------- 員工排班習慣：一個人近 8 週大部分怎麼上班 ----------
     看的班和時段分析一樣（近 8 週已發布、已經上過的班）；從店裡第一個班那天算起（新店不會把沒資料的週算進去）。
     - 常上的班：同樣上下班時間的班上了幾次（占全部幾成）、多在星期幾
     - 一週的習慣：星期幾的幾點在班（以 h:30 為準）：那個星期幾出現幾次、其中幾次在班
     - 上下班時間：最常幾點上班、幾點下班；打卡平均提早幾分鐘到、晚幾分鐘走
     - 每週上幾天、幾小時（有薪工時，扣休息）；請假、換班、臨時支援
     - 某一週排的班和習慣比：同樣的班上過 2 次以上＝常上的班；那個星期幾一半以上的週都有上＝常上的日子 */
  L.HAB_H = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21]; // 一週的習慣畫 09:00–22:00
  L.HAB_MIN = 2; // 同樣的班上過幾次算「常上的班」
  L.HAB_DAY = 0.5; // 那個星期幾有幾成的週有上算「常上的日子」
  const r1 = (x) => Math.round(x * 10) / 10;
  const mode = (xs) => { const c = new Map(); xs.forEach((x) => c.set(x, (c.get(x) || 0) + 1)); let best = null; c.forEach((n, x) => { if (!best || n > best.n || (n === best.n && x < best.x)) best = { x, n }; }); return best; };
  const tplOf = (s, e) => { const t = S.templates.find((x) => x.s === s && x.e === e); return t ? t.k : ''; };
  L.tplOf = tplOf;
  // 常上的日子怎麼說：上 4 天以上的說哪幾天休，比較短
  L.habDays = (usual) => {
    const wd = (d) => `週${OS.WEEK[d]}`;
    if (usual.length === 7) return '每天都上';
    if (usual.length >= 4) return `${OS.WEEK.map((_, d) => d).filter((d) => !usual.includes(d)).map(wd).join('、')}通常休`;
    return `常上${usual.map(wd).join('、')}`;
  };
  L.habit = (st, now, sid) => cached(st, `h${now.date}|${sid}`, () => {
    const s = L.staffOf(st, sid);
    if (!s) return null;
    const from = L.addDays(now.date, -L.PREF_DAYS);
    const all = st.shifts.filter((x) => !x.draft && x.date >= from && x.date < now.date);
    const first = all.reduce((m, x) => (m && m < x.date ? m : x.date), '');
    const start = first || from;
    const span = Math.max(0, Math.round((Date.parse(now.date) - Date.parse(start)) / 864e5));
    const weeks = span / 7;
    const mine = all.filter((x) => x.sid === sid).sort((a, b) => a.date.localeCompare(b.date) || a.s - b.s);
    // 每個星期幾在這段期間出現幾次、這個人上了幾次
    const dowN = [0, 0, 0, 0, 0, 0, 0];
    for (let i = 0; i < span; i += 1) dowN[L.dowOf(L.addDays(start, i))] += 1;
    const dates = [...new Set(mine.map((x) => x.date))];
    const dowW = [0, 0, 0, 0, 0, 0, 0];
    dates.forEach((d) => { dowW[L.dowOf(d)] += 1; });
    const dowR = dowW.map((n, d) => (dowN[d] ? n / dowN[d] : 0));
    // 幾天在班（同一天重疊的班只算一次）
    const heat = OS.WEEK.map((_, d) => L.HAB_H.map((h) => new Set(mine.filter((x) => L.dowOf(x.date) === d && Sch.covers(x, h)).map((x) => x.date)).size));
    // 常上的班
    const pm = new Map();
    mine.forEach((x) => {
      const k = `${x.s}-${x.e}`;
      if (!pm.has(k)) pm.set(k, { s: x.s, e: x.e, n: 0, dow: [0, 0, 0, 0, 0, 0, 0], dates: [] });
      const p = pm.get(k);
      p.n += 1;
      p.dow[L.dowOf(x.date)] += 1;
      p.dates.push(x.date);
    });
    const pats = [...pm.values()].map((p) => ({
      ...p, share: mine.length ? p.n / mine.length : 0, name: tplOf(p.s, p.e), band: Sch.bandOf(p), h: OS.workH(p),
      // 多在星期幾：那個星期幾一半以上的時候上這個班；都沒有就列最多的兩天
      days: (() => { const k = p.dow.map((n, d) => d).filter((d) => dowN[d] && p.dow[d] >= dowN[d] * L.HAB_DAY); return k.length ? k : p.dow.map((n, d) => ({ n, d })).filter((y) => y.n).sort((a, b) => b.n - a.n || a.d - b.d).slice(0, 2).map((y) => y.d).sort(); })(),
    })).sort((a, b) => b.n - a.n || a.s - b.s);
    // 上下班時間、打卡
    const sM = mode(mine.map((x) => x.s));
    const eM = mode(mine.map((x) => x.e));
    const ids = new Set(mine.map((x) => x.id));
    const byId = new Map(mine.map((x) => [x.id, x]));
    const att = st.att.filter((a) => ids.has(a.shift) && a.in != null);
    const outs = att.filter((a) => a.out != null);
    const early = att.length ? r1(sum(att, (a) => byId.get(a.shift).s - a.in) / att.length) : null;
    const stay = outs.length ? r1(sum(outs, (a) => a.out - byId.get(a.shift).e) / outs.length) : null;
    const lateN = att.filter((a) => a.late > 5).length;
    // 每週（從店裡第一個班的那週起，到昨天）
    const wk = [];
    if (span) {
      for (let m = L.monday(start); m < now.date; m = L.addDays(m, 7)) {
        const xs = mine.filter((x) => x.date >= m && x.date < L.addDays(m, 7));
        wk.push({
          mon: m, n: xs.length, days: new Set(xs.map((x) => x.date)).size, h: r1(sum(xs, OS.workH)), part: m < start || L.addDays(m, 7) > now.date,
        });
      }
    }
    const h = r1(sum(mine, OS.workH));
    const usual = dowR.map((r, d) => ({ r, d })).filter((y) => y.r >= L.HAB_DAY).map((y) => y.d);
    const never = dowR.map((r, d) => ({ r, d })).filter((y) => dowN[y.d] && !y.r).map((y) => y.d);
    const inRange = (date) => date >= start && date < now.date;
    const leaves = st.leaves.filter((l) => l.sid === sid && l.st !== 'no' && inRange(l.date)).length;
    const shiftDate = (id) => { const x = st.shifts.find((y) => y.id === id); return x ? x.date : ''; };
    const okSw = st.swaps.filter((w) => w.st === 'ok' && inRange(shiftDate(w.shift)));
    const gave = okSw.filter((w) => w.from === sid).length;
    const took = okSw.filter((w) => w.to === sid).length;
    const calls = (st.calls || []).filter((c) => c.took === sid && inRange(c.date)).length;
    const top = pats[0] || null;
    const P = L.prefs(st, now)[sid];
    const bits = [];
    if (mine.length) {
      if (P && P.top) bits.push(P.label);
      if (top) bits.push(`最常上 ${hm(top.s)}–${hm(top.e)}${top.name ? `（${top.name}）` : ''}`);
      if (usual.length) bits.push(L.habDays(usual));
      bits.push(`一週平均 ${r1(dates.length / Math.max(1, weeks))} 天、${r1(h / Math.max(1, weeks))} 小時`);
    }
    return {
      sid, from, start, end: L.addDays(now.date, -1), span, weeks: r1(weeks), n: mine.length, days: dates.length, h,
      perW: { days: weeks ? r1(dates.length / weeks) : 0, h: weeks ? r1(h / weeks) : 0 },
      dowN, dowW, dowR, heat, usual, never, pats, top,
      sTime: sM, eTime: eM, first: mine.length ? Math.min(...mine.map((x) => x.s)) : null, last: mine.length ? Math.max(...mine.map((x) => x.e)) : null,
      len: mine.length ? r1(h / mine.length) : 0, nAtt: att.length, early, stay, lateN, wk, leaves, gave, took, calls,
      text: mine.length ? bits.join('・') : '這段期間還沒有上班紀錄', list: mine,
    };
  });
  // 某一週排的班（照現在的班表）和習慣比
  L.habitWeek = (st, now, me, sid, w) => {
    const H = L.habit(st, now, sid);
    if (!H) return null;
    const v = L.view(st, now, me);
    const list = Sch.shifts(v, w).filter((x) => x.sid === sid).sort((a, b) => a.d - b.d || a.s - b.s).map((x) => {
      const p = H.pats.find((y) => y.s === x.s && y.e === x.e);
      const patN = p ? p.n : 0;
      const dayR = H.dowR[x.d];
      return {
        id: x.id, d: x.d, date: v.dates[w][x.d], s: x.s, e: x.e, h: OS.workH(x), patN, dayR, name: tplOf(x.s, x.e),
        same: patN >= L.HAB_MIN, day: dayR >= L.HAB_DAY, fit: L.fitOf(st, now, sid, x),
      };
    });
    return {
      w, mon: v.dates[w][0], list, n: list.length, h: r1(sum(list, (x) => x.h)), same: list.filter((x) => x.same).length, day: list.filter((x) => x.day).length,
      both: list.filter((x) => x.same && x.day).length,
    };
  };

  /* ---------- 備選／備用 ---------- */
  // sh：{ id?, sid?, date, s, e }。回傳 { ok: 能接的人（分數高的在前）, blocked: 不能接的人和原因 }
  const outside = (st, sid, sh, o) => {
    if (st.leaves.some((l) => l.sid === sid && l.date === sh.date && l.st !== 'no')) return '當天請假';
    if (!(o && o.anyTime) && !L.okOn(st, sid, sh.date, sh.s, sh.e)) return '不在可上班時段';
    if (st.shifts.some((x) => x.sid === sid && x.id !== sh.id && x.date === sh.date && x.s < sh.e && x.e > sh.s)) return '時間重疊';
    return '';
  };
  const ctxOf = (st, now, me, sh, o) => {
    const v = L.view(st, now, me);
    const p = where(v, sh.date);
    const list = p ? Sch.shifts(v, p.w).filter((x) => x.id !== sh.id) : [];
    const prevSun = p && p.w ? Sch.shifts(v, 0).filter((x) => x.d === 6 && x.id !== sh.id) : [];
    const why = (sid) => (p ? Sch.canWork(v, list, prevSun, sid, p.w, p.d, sh.s, sh.e, o) : outside(st, sid, sh, o));
    return { p, list, why };
  };
  // o.anyTime：不看可上班時段（換班用：代班同事自己答應了）；時間重疊、當天請假、勞基法照樣擋
  L.canTake = (st, now, me, sh, sid, o) => ctxOf(st, now, me, sh, o).why(sid) || '';
  L.backups = (st, now, me, sh) => cached(st, `b${now.date}|${now.min}|${sh.id || ''}|${sh.sid || ''}|${sh.date}|${sh.s}|${sh.e}`, () => {
    const c = ctxOf(st, now, me, sh);
    const P = L.prefs(st, now);
    const owner = sh.sid ? L.staffOf(st, sh.sid) : null;
    const ok = [];
    const blocked = [];
    L.crew(st).forEach((s) => {
      if (s.id === sh.sid || s.area === 'manager') return;
      const why = c.why(s.id);
      if (why) { blocked.push({ sid: s.id, why }); return; }
      const fit = Sch.fitOf(fitMap(P[s.id]), sh);
      const weekH = sum(c.list.filter((x) => x.sid === s.id), OS.workH);
      const cap = s.ft ? 46 : (s.cap || 24);
      const left = Math.max(0, cap - weekH - OS.workH(sh));
      const same = !!owner && owner.area === s.area;
      const pts = { fit: Math.round(fit * L.BK_PTS.fit), area: same ? L.BK_PTS.area : 0, left: Math.min(L.BK_PTS.left, Math.round(left * L.BK_PTS.perH)) };
      ok.push({
        sid: s.id, fit, weekH, cap, left, same, pts, score: pts.fit + pts.area + pts.left, wage: s.wage,
      });
    });
    ok.sort((a, b) => b.score - a.score || a.wage - b.wage);
    return { ok, blocked, inWin: !!c.p, band: Sch.bandOf(sh) };
  });
  // 備用名單：那天沒排班、臨時可以叫來支援中午或晚上尖峰的人（照適合度排，每個時段 2 位）
  L.standby = (st, now, me, w) => cached(st, `sb${now.date}|${w}`, () => {
    const v = L.view(st, now, me);
    const P = L.prefs(st, now);
    const T = ['午短', '晚短'].map((k) => S.templates.find((t) => t.k === k));
    const list = Sch.shifts(v, w);
    const prevSun = w ? Sch.shifts(v, 0).filter((x) => x.d === 6) : [];
    return v.dates[w].map((date, d) => {
      if (date <= now.date) return { date, d, past: true, slots: [] };
      const slots = T.map((t) => ({
        k: t.k,
        s: t.s,
        e: t.e,
        band: Sch.bandOf(t),
        c: L.crew(st).filter((s) => s.area !== 'manager' && !list.some((x) => x.sid === s.id && x.d === d) && !Sch.canWork(v, list, prevSun, s.id, w, d, t.s, t.e))
          .map((s) => ({ sid: s.id, fit: Sch.fitOf(fitMap(P[s.id]), t) })).sort((a, b) => b.fit - a.fit).slice(0, 2),
      }));
      return { date, d, slots };
    });
  });

  /* ---------- 一鍵配對（預覽）、新增人力試算 ---------- */
  // 在複本上跑一鍵配對，不動正式資料；extra：試算多一個人
  const sim = (st, now, me, w, extra) => {
    const v = L.view(st, now, me);
    v.seq = { ...st.seq };
    v.pref = L.prefMap(st, now);
    if (extra) { v.staff = v.staff.concat(extra.s); v.avail = { ...v.avail, [extra.s.id]: extra.av }; if (v.availW) v.availW = v.availW.map((m) => ({ ...m, [extra.s.id]: extra.av })); }
    const from = L.fromDay(now, w);
    const fut = (cs) => cs.filter((c) => c.d >= from);
    const before = fut(Sch.coverage(v, w).flat());
    if (from <= 6 && Sch.shifts(v, w).length) Sch.auto(v, w, from, { fill: true });
    const after = fut(Sch.coverage(v, w).flat());
    return {
      v, from, added: v.added || [], has: Sch.shifts(v, w).length > 0,
      before: sum(before, (c) => c.short), after: sum(after, (c) => c.short),
      slotsBefore: before.filter((c) => c.short > 0).length, slotsAfter: after.filter((c) => c.short > 0).length,
    };
  };
  L.fillPreview = (st, now, me, w) => cached(st, `fp${now.date}|${L.fromDay(now, w)}|${w}`, () => {
    const r = sim(st, now, me, w);
    const P = L.prefs(st, now);
    const list = r.added.map((sh) => ({
      sid: sh.sid, date: r.v.dates[w][sh.d], d: sh.d, s: sh.s, e: sh.e, band: Sch.bandOf(sh), fit: Sch.fitOf(fitMap(P[sh.sid]), sh), h: OS.workH(sh),
    }));
    const cost = sum(list, (x) => x.h * (L.staffOf(st, x.sid) || { wage: 0 }).wage);
    return {
      w, from: r.from, has: r.has, list, cost, before: r.before, after: r.after, slotsBefore: r.slotsBefore, slotsAfter: r.slotsAfter,
    };
  });
  L.HIRE = [
    { k: 'fpm', area: 'floor', av: 'pm', cap: 24, name: '外場兼職・只能晚' },
    { k: 'kpm', area: 'kitchen', av: 'pm', cap: 24, name: '廚房兼職・只能晚' },
    { k: 'fam', area: 'floor', av: 'am', cap: 20, name: '外場兼職・只能早' },
    { k: 'fall', area: 'floor', av: 'all', cap: 24, name: '外場兼職・全天' },
  ];
  // 新人的時薪：現在兼職裡最低的，但不低於那天的最低工資
  L.hireWage = (st, date) => { const min = OS.minWage(date || '2026-01-01').h; const pt = L.crew(st).filter((s) => !s.ft && s.wage > 0).map((s) => s.wage); return Math.max(min, pt.length ? Math.min(...pt) : min); };
  L.hireSim = (st, now, me, w) => cached(st, `hs${now.date}|${L.fromDay(now, w)}|${w}`, () => {
    const base = L.fillPreview(st, now, me, w);
    const wage = L.hireWage(st, now.date);
    const list = L.HIRE.map((h) => {
      const s = {
        id: 'new', name: '新人', title: h.name, area: h.area, role: 'staff', wage, ft: false, cap: h.cap, active: true,
      };
      const r = sim(st, now, me, w, { s, av: Array(7).fill(h.av) });
      const mine = r.added.filter((x) => x.sid === 'new');
      const hrs = sum(mine, OS.workH);
      return {
        ...h, wage, n: mine.length, hrs, cost: Math.round(hrs * wage), after: r.after, gain: Math.max(0, base.after - r.after), slotsAfter: r.slotsAfter,
        shifts: mine.map((x) => ({ date: r.v.dates[w][x.d], s: x.s, e: x.e })),
      };
    });
    const best = list.filter((x) => x.gain > 0).sort((a, b) => b.gain - a.gain || a.cost - b.cost)[0];
    return {
      w, base, list, best: best ? best.k : '', wage,
    };
  });

  /* ---------- 動作 ---------- */
  const addedText = (st, v, w, added) => added.slice(0, 4).map((sh) => `${L.staffOf(st, sh.sid).name} ${L.dayLabel(v.dates[w][sh.d])} ${hm(sh.s)}`).join('、') + (added.length > 4 ? '…' : '');
  const fillWeek = (st, c, w) => {
    const v = L.view(st, c.now, c.me);
    v.pref = L.prefMap(st, c.now);
    const msg = Sch.auto(v, w, L.fromDay(c.now, w), { fill: true });
    const added = v.added || [];
    const pub = !!v.pubW[w];
    L.writeBack(st, v, c.now);
    if (pub) added.forEach((sh) => { notify(st, c.now, sh.sid, `【排班】${c.who.name}幫你加了 ${L.dayLabel(v.dates[w][sh.d])} ${hm(sh.s)}–${hm(sh.e)} 的班`); L.unack(st, sh.sid, v.dates[w][sh.d]); });
    return { msg, added, v };
  };
  def('fillGaps', 'manager', (st, a, c) => {
    const w = a.w === 0 ? 0 : 1;
    if (L.fromDay(c.now, w) > 6) no('本週已經沒有可以排的日子了，請排下週');
    if (!st.shifts.some((x) => x.date >= L.addDays(L.monday(c.now.date), w * 7) && x.date < L.addDays(L.monday(c.now.date), w * 7 + 7))) no('這週還沒排班：先按「一鍵排班」');
    return fillWeek(st, c, w).msg;
  });
  // staffSave 新增人力時帶 apply（試算的哪一種）：設定可上班時段，再一鍵配對
  L.hireApply = (st, c, s, a) => {
    const h = L.HIRE.find((x) => x.k === a.apply);
    if (!h) return `已儲存 ${s.name}`;
    st.avail[s.id] = Array(7).fill(h.av);
    const w = a.w === 0 ? 0 : 1;
    if (L.fromDay(c.now, w) > 6) return `已新增 ${s.name}`;
    const r = fillWeek(st, c, w);
    const mine = r.added.filter((x) => x.sid === s.id);
    log(st, c.now, c.who.name, `${c.who.name} 新增人力並套用到${w ? '下週' : '本週'}班表：${s.name}`, [`${h.name}・每週最多 ${h.cap} 小時`, mine.length ? `排進 ${mine.length} 個班：${addedText(st, r.v, w, mine)}` : '這週沒有適合的缺口', r.added.length > mine.length ? `一鍵配對另外補了 ${r.added.length - mine.length} 個班` : '其他人的班沒動']);
    return `已新增 ${s.name}，排進 ${mine.length} 個班`;
  };

  /* ---------- 每週自動發布 ---------- */
  L.schedCfgOf = (st) => ({
    on: false, dow: 6, t: 20 * 60, make: true, last: '', ...(st.schedCfg || {}),
  });
  const dueAbs = (date, cfg) => L.absMin(L.addDays(L.monday(date), cfg.dow), cfg.t);
  // 下一次自動發布：{ date, t }（這週的時間過了、或這週做過了，就是下週）
  L.schedNext = (st, now) => {
    const cfg = L.schedCfgOf(st);
    if (!cfg.on) return null;
    const mon = L.monday(now.date);
    const thisWk = dueAbs(now.date, cfg);
    const date = cfg.last === mon || L.absMin(now.date, now.min) >= thisWk ? L.addDays(mon, 7 + cfg.dow) : L.addDays(mon, cfg.dow);
    return { date, t: cfg.t };
  };
  def('schedCfg', 'manager', (st, a, c) => {
    const dow = Math.round(Number(a.dow));
    const t = Math.round(Number(a.t));
    if (!(dow >= 0 && dow <= 6)) no('請選星期幾');
    if (!(t >= 0 && t < 1440) || t % 30) no('時間不對');
    const cfg = L.schedCfgOf(st);
    Object.assign(cfg, { on: !!a.on, dow, t, make: !!a.make });
    // 這週的時間已經過了：從下週開始，不會一存檔就自動發布
    if (cfg.on && L.absMin(c.now.date, c.now.min) >= dueAbs(c.now.date, cfg)) cfg.last = L.monday(c.now.date);
    st.schedCfg = cfg;
    const nx = L.schedNext(st, c.now);
    log(st, c.now, c.who.name, `${c.who.name} ${cfg.on ? '設定' : '關閉'}每週自動發布班表`, cfg.on ? [`每週${OS.WEEK[dow]} ${hm(t)} 發布下週班表`, cfg.make ? '下週還沒排就先用 AI 排一版' : '下週還沒排就通知店長，不自動排', '有勞基法違規就不發布，通知店長', `下一次：${L.dayLabel(nx.date)} ${hm(nx.t)}`] : ['之後要店長手動發布']);
    return cfg.on ? `每週${OS.WEEK[dow]} ${hm(t)} 自動發布下週班表` : '已關閉每週自動發布';
  });
  L.schedDue = (st, ts) => {
    const cfg = st.schedCfg;
    if (!cfg || !cfg.on) return false;
    const now = L.clock(ts);
    return cfg.last !== L.monday(now.date) && L.absMin(now.date, now.min) >= dueAbs(now.date, cfg);
  };
  // 時間到了就做一次（伺服器在同步、每個動作時呼叫；試用版照時間跑）。回傳做了什麼，沒到時間回傳空字串
  L.schedTick = (st, ts) => {
    if (!L.schedDue(st, ts)) return '';
    const now = L.clock(ts);
    const cfg = st.schedCfg;
    cfg.last = L.monday(now.date);
    st.rev = (st.rev || 0) + 1;
    const v = L.view(st, now, null);
    v.actorName = '系統';
    const next = v.dates[1][0];
    const when = `每週${OS.WEEK[cfg.dow]} ${hm(cfg.t)} 自動發布`;
    if (v.pubW[1]) { log(st, now, '系統', '每週自動發布：下週班表已經發布過', [when, `${L.md(next)} 起的班表店長已經發布，這次不用做`]); return '下週班表已經發布過'; }
    if (!Sch.shifts(v, 1).length) {
      if (!cfg.make || L.crew(st).length < 2) {
        notify(st, now, 'manager', `【班表】每週自動發布：下週（${L.md(next)} 起）還沒排班，請排好後發布`);
        log(st, now, '系統', '每週自動發布：下週還沒排班', [when, cfg.make ? '員工不到 2 位，沒辦法自動排' : '設定是「不自動排」', '通知店長']);
        return '下週還沒排班';
      }
      v.pref = L.prefMap(st, now);
      const trace = [];
      Sch.auto(v, 1, 0, { trace });
      L.autoRec(st, v, 1, 0, trace, Sch.shifts(v, 1), { now, who: { name: '系統' } }, true); // 排班過程一樣可以重播
    }
    const x = Sch.stats(v, 1);
    if (x.bad) {
      L.writeBack(st, v, now);
      notify(st, now, 'manager', `【班表】每週自動發布暫停：下週有 ${x.bad} 項勞基法違規，請到排班調整後再發布`);
      log(st, now, '系統', '每週自動發布暫停', [when, `下週 ${x.shifts} 個班，${x.bad} 項勞基法違規`, '有違規不會自動發布', '通知店長']);
      return '有勞基法違規，沒有發布';
    }
    Sch.publish(v, 1);
    L.writeBack(st, v, now);
    const n = L.mailWeek(st, now, next, '');
    log(st, now, '系統', '每週自動發布：寄出班表', [when, `${x.shifts} 個班、${x.okSlots}/${x.slots} 個時段人力足夠`, n.mail || n.line ? `${L.sentText(n)}（有填信箱、綁定 LINE 的人）` : '沒有人填信箱或綁定 LINE，只有系統內通知']);
    return '下週班表已自動發布';
  };

  /* ---------- 寄信、LINE ---------- */
  L.EMAIL = /^[^\s@<>()",;:\\]{1,64}@[A-Za-z0-9-]{1,63}(\.[A-Za-z0-9-]{1,63})*\.[A-Za-z]{2,24}$/;
  L.emailOk = (x) => {
    const e = String(x == null ? '' : x).trim();
    if (!e) return '';
    if (e.length > 120 || !L.EMAIL.test(e)) no('信箱格式不對');
    return e;
  };
  L.MAIL_ST = {
    wait: '等待寄出', sent: '已寄出', fail: '寄送失敗', nokey: '伺服器還沒設定寄信', demo: '試用版不寄出', local: '單機版不寄出', noaddr: '沒有信箱',
  };
  L.LINE_ST = {
    wait: '等待送出', sent: '已送出', fail: '送出失敗', nokey: '伺服器還沒設定 LINE', demo: '試用版不送出', local: '單機版不送出', noaddr: '沒有綁定 LINE',
  };
  L.CH = { mail: '信箱', line: 'LINE' };
  L.OUTBOX_MAX = 200;
  L.stName = (x) => ((x.ch === 'line' ? L.LINE_ST : L.MAIL_ST)[x.st] || x.st);
  const queue = (st, now, sid, ch, subj, text, extra) => {
    st.seq.mail = (st.seq.mail || 0) + 1;
    st.outbox = st.outbox || [];
    st.outbox.unshift({
      id: `m${st.seq.mail}`, ch, date: now.date, t: now.min, to: sid, subj, text, st: st.demo ? 'demo' : 'wait', ...(extra || {}),
    });
    if (st.outbox.length > L.OUTBOX_MAX) st.outbox.length = L.OUTBOX_MAX;
  };
  L.mail = (st, now, sid, subj, text) => {
    const s = L.staffOf(st, sid);
    if (!s || !s.active || !s.email) return false;
    queue(st, now, sid, 'mail', subj, text);
    return true;
  };
  // LINE：有綁定才傳。call：徵人的訊息（伺服器會加上「我可以／這次不行」按鈕）
  L.line = (st, now, sid, text, call) => {
    const s = L.staffOf(st, sid);
    if (!s || !s.active || !s.line) return false;
    queue(st, now, sid, 'line', '', text, call ? { call } : null);
    return true;
  };
  // 兩個管道都送；one：有 LINE 就只傳 LINE（急的事，例如徵人）。回傳 { mail, line }
  L.send = (st, now, sid, subj, text, o) => {
    const line = L.line(st, now, sid, `${subj}\n${text}`, o && o.call);
    const mail = o && o.one && line ? false : L.mail(st, now, sid, subj, text);
    return { mail, line };
  };
  L.sentText = (r) => [r.mail ? `寄信給 ${r.mail} 位` : '', r.line ? `LINE ${r.line} 位` : ''].filter(Boolean).join('、');
  // 發布後寄（傳）每個人自己的班表；回傳 { mail: 寄了幾封, line: 傳了幾則 }
  L.mailWeek = (st, now, mon, by) => {
    const end = L.addDays(mon, 6);
    const r = { mail: 0, line: 0 };
    L.crew(st).forEach((s) => {
      if (!s.email && !s.line) return;
      const mine = st.shifts.filter((x) => x.sid === s.id && x.date >= mon && x.date <= end && !x.draft).sort((a, b) => a.date.localeCompare(b.date) || a.s - b.s);
      const lines = [`${s.name} 你好：`, '',
        mine.length ? `${L.md(mon)}–${L.md(end)} 你有 ${mine.length} 個班、${sum(mine, OS.workH)} 小時：` : `${L.md(mon)}–${L.md(end)} 沒有排你的班。`,
        ...mine.map((x) => `・${L.dayLabel(x.date)} ${hm(x.s)}–${hm(x.e)}`), '',
        mine.length && s.role === 'staff' ? '請登入營運中樞按「確認收到」；要請假或換班也在那裡申請。' : '請登入營運中樞確認；要請假或換班也在那裡申請。', `${st.store.name}${by ? `・${by}` : ''}`];
      const x = L.send(st, now, s.id, `【${st.store.name}】${L.md(mon)}–${L.md(end)} 班表`, lines.join('\n'));
      if (x.mail) r.mail += 1;
      if (x.line) r.line += 1;
    });
    return r;
  };
  L.mailMark = (st, to) => { (st.outbox || []).forEach((x) => { if (x.st === 'wait') x.st = to; }); };
  // 通知紀錄：同一次發布（同一天同一分鐘）的信和 LINE 放一組，新的在前。n：各狀態幾則；c：各管道各狀態幾則
  L.mailBatches = (st) => {
    const g = [];
    (st.outbox || []).forEach((x) => {
      const k = `${x.date}|${x.t}`;
      let b = g.find((y) => y.k === k);
      if (!b) { b = { k, date: x.date, t: x.t, list: [], n: {}, c: {} }; g.push(b); }
      b.list.push(x);
      b.n[x.st] = (b.n[x.st] || 0) + 1;
      const ch = x.ch || 'mail';
      b.c[ch] = b.c[ch] || {};
      b.c[ch][x.st] = (b.c[ch][x.st] || 0) + 1;
    });
    return g;
  };
  def('setEmail', 'staff', (st, a, c) => {
    const s = L.staffOf(st, c.me);
    s.email = L.emailOk(a.email);
    log(st, c.now, s.name, `${s.name} ${s.email ? '更新' : '刪除'}了收班表的信箱`, [s.email ? '之後發布班表會寄到這個信箱' : '之後只有系統內通知']);
    return s.email ? '信箱已更新，發布班表時會寄給你' : '已刪除信箱';
  });

  /* ---------- LINE 綁定（綁定碼由伺服器發、LINE 的 webhook 收；試用版可以模擬） ---------- */
  // 伺服器收到正確的綁定碼時呼叫：同一家店同一個 LINE 帳號只綁一個人
  L.lineBind = (st, sid, uid, ts) => {
    const now = L.clock(ts);
    const s = L.staffOf(st, sid);
    if (!s || !s.active) no('找不到這個人');
    st.staff.forEach((x) => { if (x.line && x.line.id === uid && x.id !== sid) x.line = null; });
    s.line = { id: uid, date: now.date };
    notify(st, now, s.id, '【LINE】綁定完成：之後班表、徵人、提醒也會傳到 LINE');
    log(st, now, s.name, `${s.name} 綁定 LINE 通知`, ['班表、徵人、確認提醒會傳到 LINE']);
    st.rev = (st.rev || 0) + 1;
    return s;
  };
  // 對方封鎖官方帳號（LINE 送來 unfollow）：解除綁定。回傳解除了幾個人
  L.lineUnbind = (st, uid, ts) => {
    const now = L.clock(ts);
    const hit = st.staff.filter((x) => x.line && x.line.id === uid);
    hit.forEach((x) => { x.line = null; log(st, now, '系統', `${x.name} 封鎖了 LINE 官方帳號，解除綁定`, ['之後只有系統內通知和信箱']); });
    if (hit.length) st.rev = (st.rev || 0) + 1;
    return hit.length;
  };
  def('lineOff', 'staff', (st, a, c) => {
    const sid = a.sid && L.rankOf(st, c.me) >= 2 ? a.sid : c.me;
    const s = L.staffOf(st, sid) || no('找不到這個人');
    if (!s.line) no('還沒有綁定 LINE');
    s.line = null;
    log(st, c.now, c.who.name, `${c.who.name} 解除 ${s.name} 的 LINE 通知`, ['之後只有系統內通知和信箱']);
    return '已解除 LINE 通知';
  });
  // 試用版：模擬綁定（正式版要傳綁定碼給官方帳號）
  def('lineDemo', 'staff', (st, a, c) => {
    if (!st.demo) no('正式版要用綁定碼綁定');
    L.lineBind(st, c.me, `demo-${c.me}`, c.now.ts);
    return '已綁定（試用版：不會真的傳到 LINE）';
  });

  /* ---------- 確認班表 ---------- */
  L.ACK_AT = 18 * 60; // 第一個班的前一天幾點之後提醒
  const monOf = (st, now, w) => L.addDays(L.monday(now.date), (w === 0 ? 0 : 1) * 7);
  const started = (now, sh) => sh.date < now.date || (sh.date === now.date && sh.s <= now.min);
  // 這一週要確認的人（員工，有已發布的班）：{ mon, pub, list: [{ sid, n, h, next, ack, rem }], done, left }
  L.ackOf = (st, now, mon) => {
    const end = L.addDays(mon, 6);
    const A = (st.ack && st.ack[mon]) || {};
    const R = (st.ackRem && st.ackRem[mon]) || {};
    const list = L.crew(st).filter((s) => s.role === 'staff').map((s) => {
      const mine = st.shifts.filter((x) => x.sid === s.id && !x.draft && x.date >= mon && x.date <= end).sort((a, b) => a.date.localeCompare(b.date) || a.s - b.s);
      return {
        sid: s.id, n: mine.length, h: sum(mine, OS.workH), next: mine.find((x) => !started(now, x)) || null, ack: A[s.id] || null, rem: R[s.id] || '',
      };
    }).filter((x) => x.n);
    const pub = !!st.pub[mon];
    return {
      mon, pub, list, done: list.filter((x) => x.ack), left: pub ? list.filter((x) => !x.ack) : [],
    };
  };
  // 班被店長改過：這個人要重新確認那一週（提醒也重來）
  L.unack = (st, sid, date) => {
    const mon = L.monday(date);
    if (st.ack && st.ack[mon] && st.ack[mon][sid]) delete st.ack[mon][sid];
    if (st.ackRem && st.ackRem[mon] && st.ackRem[mon][sid]) delete st.ackRem[mon][sid];
  };
  def('ackWeek', 'staff', (st, a, c) => {
    const mon = monOf(st, c.now, a.w);
    if (!st.pub[mon]) no('這週班表還沒發布');
    const me = L.ackOf(st, c.now, mon).list.find((x) => x.sid === c.me);
    if (!me) no('這週沒有排你的班');
    st.ack = st.ack || {};
    st.ack[mon] = st.ack[mon] || {};
    st.ack[mon][c.me] = { date: c.now.date, t: c.now.min };
    return `已確認收到 ${L.md(mon)}–${L.md(L.addDays(mon, 6))} 的班表`;
  });
  const remindText = (st, sh) => `【${st.store.name}】${L.dayLabel(sh.date)} ${hm(sh.s)}–${hm(sh.e)} 有班，你還沒確認這週班表，請打開營運中樞按「確認收到」`;
  const remind = (st, now, mon, x) => {
    notify(st, now, x.sid, remindText(st, x.next));
    L.send(st, now, x.sid, `【${st.store.name}】請確認班表`, remindText(st, x.next), { one: true });
    st.ackRem = st.ackRem || {};
    st.ackRem[mon] = st.ackRem[mon] || {};
    st.ackRem[mon][x.sid] = x.next.id;
  };
  def('ackRemind', 'manager', (st, a, c) => {
    const mon = monOf(st, c.now, a.w);
    const k = L.ackOf(st, c.now, mon);
    if (!k.pub) no('這週班表還沒發布');
    const left = k.left.filter((x) => x.next);
    if (!left.length) no(k.left.length ? '還沒確認的人這週的班都已經開始了' : '大家都確認了');
    left.forEach((x) => remind(st, c.now, mon, x));
    log(st, c.now, c.who.name, `${c.who.name} 提醒還沒確認班表的人`, [`${L.md(mon)} 起的班表`, left.map((x) => L.staffOf(st, x.sid).name).join('、'), '系統內通知＋LINE（沒綁 LINE 的寄信）']);
    return `已提醒 ${left.length} 位`;
  });
  // 自動提醒：第一個還沒開始的班的前一天 18:00 之後、班開始之前，還沒確認的人提醒一次
  const ackDue = (st, now) => {
    const out = [];
    [0, 1].forEach((w) => {
      const mon = monOf(st, now, w);
      if (!st.pub[mon]) return;
      L.ackOf(st, now, mon).left.forEach((x) => {
        if (!x.next || x.rem) return; // 這週提醒過了（班被改過會重來）
        if (L.absMin(now.date, now.min) >= L.absMin(L.addDays(x.next.date, -1), L.ACK_AT)) out.push([mon, x]);
      });
    });
    return out;
  };
  L.ackTick = (st, ts) => {
    const now = L.clock(ts);
    const due = ackDue(st, now);
    if (!due.length) return '';
    due.forEach(([mon, x]) => remind(st, now, mon, x));
    log(st, now, '系統', '提醒還沒確認班表的人', [due.map(([, x]) => `${L.staffOf(st, x.sid).name}（${L.dayLabel(x.next.date)} ${hm(x.next.s)} 有班）`).join('、'), `第一個班的前一天 ${hm(L.ACK_AT)} 之後提醒一次`]);
    st.rev = (st.rev || 0) + 1;
    return `提醒 ${due.length} 位確認班表`;
  };

  /* ---------- 臨時徵人：問備用名單，先回先排 ---------- */
  L.CALL_MAX = 6;
  L.CALL_ST = {
    open: '等回覆', done: '有人接了', off: '已取消', gone: '沒有人接',
  };
  const slotText = (x) => `${L.dayLabel(x.date)} ${hm(x.s)}–${hm(x.e)}`;
  L.slotText = slotText;
  // sl：{ date, s, e, shift?（原本的班，有人接就改給他）, from?（原本是誰）, why }
  L.openCall = (st, c, sl) => {
    if (started(c.now, sl)) no('已經開始的班不能找人');
    if ((st.calls || []).some((x) => x.st === 'open' && x.date === sl.date && x.s === sl.s && x.e === sl.e && x.shift === (sl.shift || ''))) no('這個班已經在問了');
    const bk = L.backups(st, c.now, c.me, {
      id: sl.shift || '', sid: sl.from || '', date: sl.date, s: sl.s, e: sl.e,
    });
    const ask = bk.ok.slice(0, L.CALL_MAX);
    if (!ask.length) no('沒有人能接這個班（請假、可上班時段、勞基法或時間重疊）');
    st.seq.call = (st.seq.call || 0) + 1;
    const call = {
      id: `c${st.seq.call}`, date: sl.date, s: sl.s, e: sl.e, shift: sl.shift || '', from: sl.from || '', why: sl.why || '', by: c.me, at: { date: c.now.date, t: c.now.min },
      ask: ask.map((b) => ({ sid: b.sid, score: b.score, fit: b.fit })), no: [], st: 'open',
    };
    st.calls = st.calls || [];
    st.calls.unshift(call);
    if (st.calls.length > 60) st.calls.length = 60;
    const text = `${slotText(call)} 缺人${call.why ? `（${call.why}）` : ''}，你可以來嗎？先回先排`;
    ask.forEach((b) => {
      notify(st, c.now, b.sid, `【徵人】${text}`);
      L.send(st, c.now, b.sid, `【${st.store.name}】徵人`, `${text}\n請在營運中樞回覆「我可以」或「這次不行」。`, { one: true, call: call.id });
    });
    log(st, c.now, c.who.name, `${c.who.name} 問備用名單：${slotText(call)}`, [call.why || '臨時缺人', `問 ${ask.length} 位：${ask.map((b) => `${L.staffOf(st, b.sid).name}（${b.score} 分）`).join('、')}`, '先回「我可以」的人排進去；班開始了還沒人接就結束']);
    return call;
  };
  def('callOpen', 'manager', (st, a, c) => {
    if (a.shift) {
      const sh = st.shifts.find((x) => x.id === a.shift) || no('這個班已經不在了');
      const s = L.staffOf(st, sh.sid);
      const call = L.openCall(st, c, {
        date: sh.date, s: sh.s, e: sh.e, shift: sh.id, from: sh.sid, why: `${s.name}臨時不能來`,
      });
      return `已問 ${call.ask.length} 位，先回的人接${s.name}的班`;
    }
    const t = S.templates.find((x) => x.k === a.k) || no('請選時段');
    if (!L.isDate(a.date)) no('請選日期');
    const call = L.openCall(st, c, {
      date: a.date, s: t.s, e: t.e, why: `${L.BAND[Sch.bandOf(t)]}加一個人`,
    });
    return `已問 ${call.ask.length} 位，先回的人排進去`;
  });
  const callOf = (st, id) => (st.calls || []).find((x) => x.id === id) || no('找不到這次徵人');
  def('callReply', 'staff', (st, a, c) => {
    const call = callOf(st, a.id);
    if (!call.ask.some((x) => x.sid === c.me)) no('這次沒有問到你');
    if (call.st === 'done') no(call.took === c.me ? '你已經接了這個班' : '已經有人接了，謝謝你');
    if (call.st === 'off') no('店長已經取消了，不用來');
    if (call.st !== 'open' || started(c.now, call)) no('這個班已經開始了');
    const me = L.staffOf(st, c.me);
    if (!a.ok) {
      if (!call.no.includes(c.me)) call.no.push(c.me);
      if (call.no.length >= call.ask.length) {
        notify(st, c.now, call.by, `【徵人】${slotText(call)} 問過的 ${call.ask.length} 位都不行，請另外找人`);
        L.send(st, c.now, call.by, `【${st.store.name}】徵人沒有人能來`, `${slotText(call)} 問過的 ${call.ask.length} 位都不行，請另外找人。`, { one: true });
      }
      log(st, c.now, me.name, `${me.name} 回覆徵人：這次不行`, [slotText(call), `${call.no.length}/${call.ask.length} 位說不行`]);
      return '已回覆：這次不行';
    }
    // 接班：再檢查一次（問了之後班表可能變了）
    const sh0 = call.shift ? st.shifts.find((x) => x.id === call.shift) : null;
    const why = L.canTake(st, c.now, c.me, sh0 || {
      id: '', sid: '', date: call.date, s: call.s, e: call.e,
    }, c.me);
    if (why) no(`你現在不能接：${why}`);
    if (sh0) {
      const old = sh0.sid;
      sh0.sid = c.me;
      if (old !== c.me) notify(st, c.now, old, `【徵人】${slotText(call)} 的班由 ${me.name} 接手`);
    } else {
      st.seq.shift += 1;
      const sh = {
        id: `sh${st.seq.shift}`, sid: c.me, date: call.date, s: call.s, e: call.e,
      };
      const mon = L.monday(call.date);
      if (!st.pub[mon] && mon > L.monday(c.now.date)) sh.draft = true;
      st.shifts.push(sh);
      call.shift = sh.id;
    }
    call.st = 'done';
    call.took = c.me;
    call.tookAt = { date: c.now.date, t: c.now.min };
    notify(st, c.now, call.by, `【徵人】${me.name} 接了 ${slotText(call)}`);
    L.send(st, c.now, call.by, `【${st.store.name}】有人接了`, `${me.name} 接了 ${slotText(call)}。`, { one: true });
    call.ask.filter((x) => x.sid !== c.me && !call.no.includes(x.sid)).forEach((x) => {
      notify(st, c.now, x.sid, `【徵人】${slotText(call)} 已經有人接了，謝謝你`);
      L.line(st, c.now, x.sid, `【${st.store.name}】${slotText(call)} 已經有人接了，謝謝你`);
    });
    const s = L.staffOf(st, c.me);
    log(st, c.now, me.name, `${me.name} 接下徵人的班：${slotText(call)}`, [call.from ? `原本是 ${L.staffOf(st, call.from).name}` : '新加的班', `人力成本 +${OS.money(OS.workH(call) * s.wage)}`, '通知店長；其他被問的人通知已經有人接了']);
    return `已接下 ${slotText(call)}，謝謝你`;
  });
  def('callOff', 'manager', (st, a, c) => {
    const call = callOf(st, a.id);
    if (call.st !== 'open') no('這次徵人已經結束了');
    call.st = 'off';
    call.offAt = { date: c.now.date, t: c.now.min };
    call.ask.filter((x) => !call.no.includes(x.sid)).forEach((x) => {
      notify(st, c.now, x.sid, `【徵人】${slotText(call)} 不用來了，謝謝`);
      L.line(st, c.now, x.sid, `【${st.store.name}】${slotText(call)} 不用來了，謝謝`);
    });
    log(st, c.now, c.who.name, `${c.who.name} 取消徵人：${slotText(call)}`, ['通知被問的人不用來']);
    return '已取消徵人';
  });
  const callDue = (st, now) => (st.calls || []).filter((x) => x.st === 'open' && started(now, x));
  L.callTick = (st, ts) => {
    const now = L.clock(ts);
    const due = callDue(st, now);
    if (!due.length) return '';
    due.forEach((x) => {
      x.st = 'gone';
      notify(st, now, x.by, `【徵人】${slotText(x)} 到開始都沒有人接`);
      log(st, now, '系統', `徵人結束：${slotText(x)} 沒有人接`, [`問了 ${x.ask.length} 位，${x.no.length} 位說不行`, '班開始了，自動結束']);
    });
    st.rev = (st.rev || 0) + 1;
    return `${due.length} 次徵人沒有人接`;
  };

  /* ---------- 時間到了要做的事（伺服器排程、同步、每個動作前都會呼叫） ---------- */
  L.tickDue = (st, ts) => {
    const now = L.clock(ts);
    return L.schedDue(st, ts) || ackDue(st, now).length > 0 || callDue(st, now).length > 0;
  };
  L.tick = (st, ts) => [L.schedTick(st, ts), L.ackTick(st, ts), L.callTick(st, ts)].filter(Boolean).join('；');
  // 排程每天跑一次（台灣時間晚上 8 點多）：自動發布最晚什麼時候會做（沒人打開系統時）
  L.CRON_H = 20;

  /* ---------- 需要處理（今天頁）：被問能不能來、還沒確認的班表；店長看徵人進度 ---------- */
  L.staffAlerts = (st, D, add) => {
    const me = D.me;
    if (!me) return;
    const open = (st.calls || []).filter((x) => x.st === 'open' && !started(D.now, x));
    if (!D.mgr) {
      open.filter((x) => x.ask.some((b) => b.sid === me.id) && !x.no.includes(me.id)).forEach((x) => add('high', 'schedule', `${slotText(x)} 缺人，問你能不能來`, '先回先排：到排班頁回覆', 1, ['call', x.id]));
      [0, 1].forEach((w) => {
        const mon = monOf(st, D.now, w);
        const k = L.ackOf(st, D.now, mon);
        const mine = k.left.find((x) => x.sid === me.id);
        if (mine && mine.next) add('mid', 'schedule', `${w ? '下週' : '本週'}班表還沒確認`, `${mine.n} 個班：到排班頁按「確認收到」`, 1, ['ackMe', w]);
      });
      return;
    }
    open.forEach((x) => add('mid', 'schedule', `徵人中：${slotText(x)}`, `問了 ${x.ask.length} 位，${x.no.length} 位說不行，等其他人回覆`, 2, ['call', x.id]));
    // 最低工資：已經低於的先處理；1 月 1 日要調的，前 45 天開始提醒
    const W = L.minWageChk(st, D.now);
    if (W.below.length) add('high', 'team', `${W.below.length} 人時薪低於最低工資 ${W.cur.h} 元`, `${W.below.map((x) => `${x.name} ${x.wage} 元`).join('、')}：到「人員」調整`, 2, ['minWage', '']);
    if (W.next && W.next.rows.length) add('mid', 'team', `${L.md(W.next.date)} 起最低工資時薪 ${W.next.h} 元`, `${W.next.rows.map((x) => x.name).join('、')}時薪要調・每月約多 ${OS.money(W.next.extra)}`, 2, ['minWage', '']);
  };

  /* ---------- 人事成本：每個人每月雇主要付的勞保、就保、職災、工資墊償、健保、勞退；最低工資檢查 ----------
     費率和級距在 engine.js 的 OS.LAB（照年度）。月薪資總額（估）＝本週以前近 4 週已發布班表的有薪工時，平均每週 × 時薪 × 52 ÷ 12；
     還沒有排班紀錄時，全職用每週 40 小時、兼職用約定的每週上限估。
     部分工時（兼職）月薪未達最低工資，勞保用較低的級距；職災、健保最低就是最低工資。
     健保：兼職平均每週未滿 12 小時，可以用其他身分加保（衛福部 110 年 2 月 20 日函釋），這裡不算。老闆自己的勞健保不算。 */
  L.INS_WEEKS = 4;
  L.NHI_MIN_WK = 12;
  L.WK_MONTH = 52 / 12;
  L.MINW_AHEAD = 45;
  L.payEst = (st, now, sid) => cached(st, `pe${now.date}|${sid}`, () => {
    const s = L.staffOf(st, sid);
    if (!s || !(s.wage > 0)) return null;
    const mon0 = L.addDays(now.date, -now.dow);
    const weeks = [];
    for (let k = L.INS_WEEKS; k >= 1; k -= 1) {
      const a = L.addDays(mon0, -7 * k);
      const b = L.addDays(a, 6);
      const all = st.shifts.filter((x) => !x.draft && x.date >= a && x.date <= b);
      if (all.length) weeks.push({ mon: a, h: Math.round(sum(all.filter((x) => x.sid === sid), OS.workH) * 10) / 10 });
    }
    const n = weeks.length;
    const wkH = n ? Math.round((sum(weeks, (w) => w.h) / n) * 10) / 10 : s.ft ? 40 : (s.cap || 24);
    return { sid, weeks, n, wkH, guess: !n, monthly: Math.round(wkH * s.wage * L.WK_MONTH) };
  });
  // 一個人：照月薪估的雇主負擔（date：用哪一年的費率和級距；monthly：要不要換一個月薪試算）
  L.insOne = (st, now, sid, date, monthly) => {
    const s = L.staffOf(st, sid);
    const p = L.payEst(st, now, sid);
    if (!p) return null;
    const part = !s.ft;
    const nhi = !(part && p.wkH < L.NHI_MIN_WK);
    return { sid, name: s.name, ft: !!s.ft, wage: s.wage, ...p, nhiNeed: nhi, ins: OS.insOf(monthly != null ? monthly : p.monthly, date || now.date, { part, nhi }) };
  };
  L.INS_KEYS = ['li', 'ei', 'occ', 'fund', 'nhi', 'pen'];
  L.insEst = (st, now, date) => cached(st, `ie${now.date}|${date || ''}`, () => {
    const d = date || now.date;
    const rows = L.crew(st).filter((s) => s.wage > 0).map((s) => L.insOne(st, now, s.id, d)).filter(Boolean)
      .sort((a, b) => b.ins.total - a.ins.total || a.name.localeCompare(b.name));
    const er = Object.fromEntries(L.INS_KEYS.map((k) => [k, sum(rows, (r) => r.ins.er[k])]));
    const total = sum(rows, (r) => r.ins.total);
    const pay = sum(rows, (r) => r.monthly);
    const Y = OS.labOf(d);
    return { date: d, year: Y.year, known: Y.known, nhiDraft: Y.nhiDraft, Y, rows, er, total, pay, rate: pay ? total / pay : 0 };
  });
  // 明年 1 月 1 日起（費率、最低工資換新的）：同樣的時薪和工時，雇主負擔變多少；只在新的一年的數字已經公布時給
  L.insNext = (st, now) => {
    const nd = `${+now.date.slice(0, 4) + 1}-01-01`;
    if (!OS.labOf(nd).known) return null;
    const a = L.insEst(st, now);
    const b = L.insEst(st, now, nd);
    return { date: nd, cur: a, next: b, diff: b.total - a.total };
  };
  const dayGap = (a, b) => Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 864e5);
  /* 最低工資：時薪低於現在的最低工資的人；明年 1 月 1 日要調的（前 45 天開始列）：
     每月多付＝（新時薪 − 現在時薪）× 每週工時 × 52 ÷ 12，加上月薪變高後雇主負擔的差（用明年的費率和級距） */
  L.minWageChk = (st, now) => cached(st, `mw${now.date}`, () => {
    const cur = OS.minWage(now.date);
    const crew = L.crew(st).filter((s) => s.wage > 0);
    const below = crew.filter((s) => s.wage < cur.h).map((s) => ({ sid: s.id, name: s.name, wage: s.wage }));
    const nd = `${+now.date.slice(0, 4) + 1}-01-01`;
    const nx = OS.minWage(nd);
    const days = dayGap(now.date, nd);
    let next = null;
    if (nx.known && nx.h > cur.h && days <= L.MINW_AHEAD) {
      const rows = crew.filter((s) => s.wage < nx.h).map((s) => {
        const a = L.insOne(st, now, s.id, nd);
        const m2 = Math.round(a.wkH * nx.h * L.WK_MONTH);
        const b = L.insOne(st, now, s.id, nd, m2);
        return { sid: s.id, name: s.name, wage: s.wage, to: nx.h, wkH: a.wkH, pay: m2 - a.monthly, m1: a.monthly, m2, ins: b.ins.total - a.ins.total, ft: !!s.ft };
      });
      next = { date: nd, h: nx.h, m: nx.m, days, rows, extra: sum(rows, (r) => r.pay + r.ins) };
    }
    return { cur, below, next };
  });
})(typeof window !== 'undefined' ? window : globalThis);
