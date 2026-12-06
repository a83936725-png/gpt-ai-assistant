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
   - 寄信：員工有填信箱就寄自己的班表。信先放進 st.outbox，由伺服器寄出（RESEND_API_KEY＋MAIL_FROM）；試用版、單機版不會真的寄。 */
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

  /* ---------- 備選／備用 ---------- */
  // sh：{ id?, sid?, date, s, e }。回傳 { ok: 能接的人（分數高的在前）, blocked: 不能接的人和原因 }
  const outside = (st, sid, sh) => {
    if (st.leaves.some((l) => l.sid === sid && l.date === sh.date && l.st !== 'no')) return '當天請假';
    if (!OS.availOk(st.avail, sid, L.dowOf(sh.date), sh.s, sh.e)) return '不在可上班時段';
    if (st.shifts.some((x) => x.sid === sid && x.id !== sh.id && x.date === sh.date && x.s < sh.e && x.e > sh.s)) return '時間重疊';
    return '';
  };
  const ctxOf = (st, now, me, sh) => {
    const v = L.view(st, now, me);
    const p = where(v, sh.date);
    const list = p ? Sch.shifts(v, p.w).filter((x) => x.id !== sh.id) : [];
    const prevSun = p && p.w ? Sch.shifts(v, 0).filter((x) => x.d === 6 && x.id !== sh.id) : [];
    const why = (sid) => (p ? Sch.canWork(v, list, prevSun, sid, p.w, p.d, sh.s, sh.e) : outside(st, sid, sh));
    return { p, list, why };
  };
  L.canTake = (st, now, me, sh, sid) => ctxOf(st, now, me, sh).why(sid) || '';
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
    if (extra) { v.staff = v.staff.concat(extra.s); v.avail = { ...v.avail, [extra.s.id]: extra.av }; }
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
  L.hireWage = (st) => { const pt = L.crew(st).filter((s) => !s.ft && s.wage > 0).map((s) => s.wage); return pt.length ? Math.min(...pt) : 196; };
  L.hireSim = (st, now, me, w) => cached(st, `hs${now.date}|${L.fromDay(now, w)}|${w}`, () => {
    const base = L.fillPreview(st, now, me, w);
    const wage = L.hireWage(st);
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
    if (pub) added.forEach((sh) => notify(st, c.now, sh.sid, `【排班】${c.who.name}幫你加了 ${L.dayLabel(v.dates[w][sh.d])} ${hm(sh.s)}–${hm(sh.e)} 的班`));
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
      Sch.auto(v, 1, 0);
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
    log(st, now, '系統', '每週自動發布：寄出班表', [when, `${x.shifts} 個班、${x.okSlots}/${x.slots} 個時段人力足夠`, n ? `寄信給 ${n} 位（有填信箱的人）` : '沒有人填信箱，只有系統內通知']);
    return '下週班表已自動發布';
  };

  /* ---------- 寄信 ---------- */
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
  L.mail = (st, now, sid, subj, text) => {
    const s = L.staffOf(st, sid);
    if (!s || !s.active || !s.email) return false;
    st.seq.mail = (st.seq.mail || 0) + 1;
    st.outbox = st.outbox || [];
    st.outbox.unshift({
      id: `m${st.seq.mail}`, date: now.date, t: now.min, to: sid, subj, text, st: st.demo ? 'demo' : 'wait',
    });
    if (st.outbox.length > 150) st.outbox.length = 150;
    return true;
  };
  // 發布後寄每個人自己的班表（有填信箱的人）；回傳寄了幾封
  L.mailWeek = (st, now, mon, by) => {
    const end = L.addDays(mon, 6);
    let n = 0;
    L.crew(st).forEach((s) => {
      if (!s.email) return;
      const mine = st.shifts.filter((x) => x.sid === s.id && x.date >= mon && x.date <= end && !x.draft).sort((a, b) => a.date.localeCompare(b.date) || a.s - b.s);
      const lines = [`${s.name} 你好：`, '',
        mine.length ? `${L.md(mon)}–${L.md(end)} 你有 ${mine.length} 個班、${sum(mine, OS.workH)} 小時：` : `${L.md(mon)}–${L.md(end)} 沒有排你的班。`,
        ...mine.map((x) => `・${L.dayLabel(x.date)} ${hm(x.s)}–${hm(x.e)}`), '',
        '請登入營運中樞確認；要請假或換班也在那裡申請。', `${st.store.name}${by ? `・${by}` : ''}`];
      if (L.mail(st, now, s.id, `【${st.store.name}】${L.md(mon)}–${L.md(end)} 班表`, lines.join('\n'))) n += 1;
    });
    return n;
  };
  L.mailMark = (st, to) => { (st.outbox || []).forEach((x) => { if (x.st === 'wait') x.st = to; }); };
  // 寄信紀錄：同一次發布（同一天同一分鐘）的信放一組，新的在前
  L.mailBatches = (st) => {
    const g = [];
    (st.outbox || []).forEach((x) => {
      const k = `${x.date}|${x.t}`;
      let b = g.find((y) => y.k === k);
      if (!b) { b = { k, date: x.date, t: x.t, list: [], n: {} }; g.push(b); }
      b.list.push(x);
      b.n[x.st] = (b.n[x.st] || 0) + 1;
    });
    return g;
  };
  def('setEmail', 'staff', (st, a, c) => {
    const s = L.staffOf(st, c.me);
    s.email = L.emailOk(a.email);
    log(st, c.now, s.name, `${s.name} ${s.email ? '更新' : '刪除'}了收班表的信箱`, [s.email ? '之後發布班表會寄到這個信箱' : '之後只有系統內通知']);
    return s.email ? '信箱已更新，發布班表時會寄給你' : '已刪除信箱';
  });
})(typeof window !== 'undefined' ? window : globalThis);
