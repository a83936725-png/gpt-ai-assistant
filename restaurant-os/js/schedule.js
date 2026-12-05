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

  // 預估：今天用今日情境，其他天依同星期比例
  Sch.WF = WF;
  Sch.fc = (st, w, d, h) => {
    if (st.fcFn) return st.fcFn(w, d, h); // 正式營運：依實際日結學出來的預估
    return !w && d === st.dow ? OS.fc(st, h) : Math.round(S.forecast[h] * (WF[d] / WF[4]));
  };
  // 發布狀態：示範版只有下週一個旗標，正式版每週各一個（st.pubW[w]）
  const setPub = (st, w, v) => { if (st.pubW) st.pubW[w] = v; else if (w === 1) st.pub = v; };
  const isPub = (st, w) => (st.pubW ? !!st.pubW[w] : w === 1 ? !!st.pub : true);
  Sch.isPub = isPub;
  Sch.shifts = (st, w) => st.shifts.filter((sh) => (sh.w || 0) === w);
  Sch.kNeed = (need) => Math.max(1, Math.ceil(need * 0.4)); // 廚房至少占 4 成
  const isK = (st, sid) => OS.staffOf(st, sid).area === 'kitchen';
  const covers = (sh, h) => sh.s <= h * 60 + 30 && sh.e > h * 60 + 30;
  Sch.covers = covers; // 這個班有沒有涵蓋 h 點（以 h:30 為準）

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

  /* ---------- 這個人這天能不能排這個班 ---------- */
  Sch.canWork = function canWork(st, list, prevSun, sid, w, d, s, e, o) {
    const opt = o || {};
    const staff = OS.staffOf(st, sid);
    if (st.leaves.some((l) => l.sid === sid && l.w === w && l.d === d && l.st !== 'no')) return '當天請假';
    if ((w > 0 || d > st.dow) && !OS.availOk(st.avail, sid, d, s, e)) return '不在可上班時段';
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
    const days = new Set(mine.map((x) => x.d));
    days.add(d);
    if (days.size > (opt.maxDays || 6)) return '本週要休 1 天';
    const first = Math.min(s, ...ds.map((x) => x.s));
    const last = Math.max(e, ...ds.map((x) => x.e));
    const prev = d > 0 ? mine.filter((x) => x.d === d - 1) : prevSun.filter((x) => x.sid === sid);
    const next = mine.filter((x) => x.d === d + 1);
    if (prev.length && (1440 - Math.max(...prev.map((x) => x.e))) + first < 660) return '和前一天間隔不到 11 小時';
    if (next.length && (1440 - last) + Math.min(...next.map((x) => x.s)) < 660) return '和隔天間隔不到 11 小時';
    return '';
  };

  /* ---------- 勞基法與排班規則檢查 ---------- */
  Sch.law = function law(st, w) {
    const list = Sch.shifts(st, w);
    const prevSun = w ? Sch.shifts(st, w - 1).filter((x) => x.d === 6) : [];
    const issues = [];
    const per = {};
    st.staff.forEach((s) => {
      const mine = list.filter((x) => x.sid === s.id);
      const days = OS.WEEK.map((_, d) => mine.filter((x) => x.d === d).sort((a, b) => a.s - b.s));
      const dayH = days.map((ds) => sum(ds, OS.workH));
      const hours = sum(dayH);
      const ot = Math.max(sum(dayH, (h) => Math.max(0, h - 8)), hours - 40);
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
      if (ot > 10.5) add(null, 'bad', '加班可能超過每月 46 小時', `本週加班 ${ot} 小時`);
      else if (ot > 0) add(null, 'warn', '有加班', `本週 ${hours} 小時，加班 ${ot} 小時，加班費約 ${OS.money(ot * s.wage * 0.34)}`);
      if (!s.ft && s.cap && hours > s.cap) add(null, 'warn', '超過兼職約定時數', `約定每週最多 ${s.cap} 小時，排了 ${hours} 小時`);
      mine.forEach((x) => {
        if ((w > 0 || x.d > st.dow) && !OS.availOk(st.avail, s.id, x.d, x.s, x.e)) add(x.d, 'warn', '超出可上班時段', `${day(w, x.d)} 登記「${S.availName[st.avail[s.id][x.d]]}」，排了 ${hm(x.s)}–${hm(x.e)}`, x.id);
        if (st.leaves.some((l) => l.sid === s.id && l.w === w && l.d === x.d && l.st === 'ok')) add(x.d, 'bad', '請假當天有班', `${day(w, x.d)} 已核准請假`, x.id);
      });
      per[s.id] = { hours, ot, worked, dayH, pay: hours * s.wage + ot * s.wage * 0.34 };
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

  /* ---------- AI 自動排班（下週） ---------- */
  Sch.auto = function auto(st, wk, fromDay) {
    const w = wk == null ? 1 : wk;
    const from = fromDay || 0;
    const keep = Sch.shifts(st, w).filter((x) => x.d < from);
    st.shifts = st.shifts.filter((x) => (x.w || 0) !== w || x.d < from);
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
    const put = (s, d, t, kept) => {
      plan.push({ sid: s.id, w, d, s: t.s, e: t.e, kept });
      OS.HOURS.forEach((h, i) => { if (covers(t, h)) { have[d][i] += 1; if (s.area === 'kitchen') kHave[d][i] += 1; } });
    };
    keep.forEach((x) => { const s = OS.staffOf(st, x.sid); if (s) put(s, x.d, x, true); });
    const hoursOf = (sid) => sum(plan.filter((p) => p.sid === sid), OS.workH);
    // 1. 店長：預估最低的兩天休，其他天上全日班
    const dayLoad = OS.WEEK.map((_, d) => ({ d, f: sum(OS.HOURS, (h) => Sch.fc(st, w, d, h)) })).filter((x) => x.d >= from).sort((a, b) => a.f - b.f);
    const full = T.find((t) => t.k === '全日');
    st.staff.filter((s) => s.area === 'manager').forEach((s) => {
      dayLoad.slice(Math.max(0, dayLoad.length - 5)).forEach(({ d }) => { if (ok(s, d, full)) put(s, d, full); });
    });
    // 2. 每天 09:30 要有一位廚房全職備料
    const early = T.find((t) => t.k === '早班');
    for (let d = from; d < 7; d += 1) {
      const k = st.staff.filter((s) => s.area === 'kitchen' && s.ft && ok(s, d, early)).sort((a, b) => hoursOf(a.id) - hoursOf(b.id))[0];
      if (k) put(k, d, early);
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
            if (!gain || !ok(s, d, t)) return;
            const wh = OS.workH(t);
            const score = gain * 10 - waste * 4 - (wh * s.wage) / 200 + (s.ft && hoursOf(s.id) < 32 ? wh * 1.5 : 0);
            if (!best || score > best.score) best = { s, d, t, score };
          });
        }
      });
      if (!best) break;
      put(best.s, best.d, best.t);
    }
    plan.filter((p) => !p.kept).forEach(({ kept, ...p }) => { st.seq.shift += 1; st.shifts.push({ id: `sh${st.seq.shift}`, ...p, late: 0, draft: true }); });
    setPub(st, w, false);
    const x = Sch.stats(st, w);
    const wn = w ? '下週' : '本週';
    OS.log(st, 'shift', `${OS.actor(st)}用 AI 產生${wn}班表草稿`, [
      `依${wn}${from ? `週${OS.WEEK[from]}起` : ''}預估 ${sum(dayLoad, (y) => y.f)} 單、${st.staff.length} 位員工的可上班時段與請假`,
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
  OS.actions.autoSchedule = Sch.auto;
  OS.actions.publish = Sch.publish;
  OS.actions.clearWeek = Sch.clear;

  /* ---------- 排班中心的 AI 建議 ---------- */
  Sch.firstGap = function firstGap(st, w, fromDay) {
    const cov = Sch.coverage(st, w);
    const list = Sch.shifts(st, w);
    const prevSun = w ? Sch.shifts(st, w - 1).filter((x) => x.d === 6) : [];
    for (let d = fromDay; d < 7; d += 1) {
      const gap = cov[d].find((x) => x.short > 0);
      if (!gap) continue;
      for (const t of S.templates.filter((tt) => covers(tt, gap.h)).sort((a, b) => OS.workH(a) - OS.workH(b))) {
        const s = st.staff.filter((x) => x.area !== 'manager')
          .filter((x) => !Sch.canWork(st, list, prevSun, x.id, w, d, t.s, t.e, { ftCap: 40 }))
          .sort((a, b) => (gap.kShort ? (b.area === 'kitchen') - (a.area === 'kitchen') : 0) || sum(list.filter((y) => y.sid === a.id), OS.workH) - sum(list.filter((y) => y.sid === b.id), OS.workH))[0];
        if (s) return { gap, s, t, d, w };
      }
      return { gap, d, w };
    }
    return null;
  };

  Sch.suggest = function suggest(st, D, add, mgr) {
    const next = Sch.shifts(st, 1);
    if (mgr) {
      D.pendingLeaves.forEach((l) => add({ p: 67, views: ['schedule', 'home'], lvl: 'mid', title: `${OS.staffOf(st, l.sid).name}申請${OS.dayName(l)}請假`, body: `${l.why ? `原因：${l.why}。` : ''}核准後當天的班會移除，缺人的時段會跳出代班建議。`, act: { label: '核准請假', type: 'leave', arg: { id: l.id, ok: true } } }));
      D.pendingSwaps.forEach((sw) => add({ p: 66, views: ['schedule'], lvl: 'mid', title: `${OS.staffOf(st, sw.from).name}想換班給${OS.staffOf(st, sw.to).name}`, body: '核准後兩個人的班表、人力成本與勞基法檢查會一起更新。', act: { label: '核准換班', type: 'swap', arg: { id: sw.id, ok: true } } }));
      const g = st.dow < 6 ? Sch.firstGap(st, 0, st.dow + 1) : null;
      if (g && g.s) add({ p: 64, views: ['schedule'], lvl: 'mid', title: `${day(0, g.d)} ${g.gap.h}:00 缺 ${g.gap.short} 人`, body: `預估 ${g.gap.f} 單需 ${g.gap.need} 人，排了 ${g.gap.sched} 人。${g.s.name}可上、排了不違反工時規則。`, act: { label: `排${g.s.name} ${hm(g.t.s)}–${hm(g.t.e)}`, type: 'addShift', arg: { sid: g.s.id, w: 0, d: g.d, s: g.t.s, e: g.t.e } } });
      const bad = Sch.law(st, 0).issues.filter((x) => x.lvl === 'bad')[0] || Sch.law(st, 1).issues.filter((x) => x.lvl === 'bad')[0];
      if (bad) add({ p: 68, views: ['schedule', 'home'], lvl: 'high', title: `${OS.staffOf(st, bad.sid).name}：${bad.rule}`, body: `${bad.text}。違反勞基法可能被罰款，請調整這個班。`, act: bad.id ? { label: '調整這個班', type: 'editShift', arg: bad.id } : { label: '看排班', type: 'goto', arg: 'schedule' } });
      if (!next.length) {
        const tot = sum(OS.WEEK.map((_, d) => sum(OS.HOURS, (h) => Sch.fc(st, 1, d, h))));
        add({ p: 62, views: ['schedule', 'home'], lvl: st.dow >= 3 ? 'mid' : 'info', title: '下週班表還沒排', body: `依下週預估 ${tot} 單、每個時段的人力需求、員工可上班時段與請假，AI 先排一版不違反工時規則的草稿，你再微調。班表每週四公布（HR-01）。`, act: { label: 'AI 排下週班表', type: 'auto' } });
      } else if (!st.pub) {
        const x = Sch.stats(st, 1);
        add({ p: 61, views: ['schedule', 'home'], lvl: 'mid', title: '下週班表草稿待發布', body: `${x.shifts} 個班、${x.hours} 小時、約 ${OS.money(x.cost)}；${x.okSlots}/${x.slots} 個時段人力足夠，勞基法 ${x.bad ? `${x.bad} 項違規` : '沒有違規'}。發布後 LINE 通知每位員工。`, act: { label: '發布下週班表', type: 'publish' } });
      }
    } else {
      const me = OS.staffOf(st, st.me);
      const mine = next.filter((x) => x.sid === me.id && !x.draft);
      if (st.pub && mine.length) add({ p: 60, views: ['schedule', 'home'], lvl: 'info', title: `下週班表公布了：${mine.length} 個班`, body: `共 ${sum(mine, OS.workH)} 小時，預估薪資 ${OS.money(sum(mine, OS.workH) * me.wage)}。有問題可以申請換班或請假。`, act: { label: '看下週班表', type: 'week', arg: 1 } });
      add({ p: 45, views: ['schedule'], lvl: 'info', title: '登記你的可上班時段', body: 'AI 排下週班表時只會排在你登記可以的時段；有考試或私事，先在這裡改，或直接申請請假。', act: { label: '看可上班時段', type: 'goto', arg: 'schedule' } });
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
