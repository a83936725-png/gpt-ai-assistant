/* 餐廳營運中樞：問卷排班、匯入檔案、菜單配方與叫貨建議、行銷（瀏覽器與伺服器共用）
   ① 下週可上班時間問卷 → 照問卷一鍵排班 → 還缺人的時段、和已排的班衝突都通知店長；截止那天提醒還沒填的人
   ② 匯入（班表、每道菜銷售、日結、盤點、配方）：表格 → 認欄位 → 逐列檢查 → 匯入，每次都可以復原
   ③ 菜單與配方 → 照每道菜的銷售算理論用量；叫貨建議＝預估單量 × 每單實際用量 ＋ 安全量 − 庫存 − 在途，再照老手的習慣調整
   ④ 說的或打字盤點：「牛腱三點五公斤、拉麵條二十」→ 每項的數量
   ⑤ 行銷：策略庫、活動成效（和開始前 4 週的同一個星期幾比）、照店裡的資料推薦 */
(function (root) {
  const OS = root.OS;
  const S = OS.SEED;
  const Sch = OS.sched;
  const L = OS.live;
  const { def, notify, logIt: log } = L;
  const no = (m) => { throw new L.Oops(m); };
  const { sum, hm } = OS;
  const num = (x, d) => { const v = Number(x); return Number.isFinite(v) ? v : (d == null ? 0 : d); };
  const txt = (x, max) => Array.from(String(x == null ? '' : x).replace(/[\u0000-\u001f\u007f]/g, ' ').trim()).slice(0, max || 40).join('');
  const r1 = (x) => Math.round(x * 10) / 10;
  const r2 = (x) => Math.round(x * 100) / 100;
  const nameOf = (st, id) => (L.staffOf(st, id) || { name: '（已離職）' }).name;
  const stamp = (now) => ({ date: now.date, t: now.min });

  /* ================= ① 下週可上班時間問卷 ================= */
  // 每天一格：全天／只能早／只能晚／不行，或自訂「開始-結束」（分鐘，30 分鐘為單位，至少 2 小時）
  L.svCode = (x) => {
    const v = String(x == null ? '' : x);
    if (S.availName[v]) return v;
    const sp = OS.availSpan(v);
    return sp && sp[0] % 30 === 0 && sp[1] % 30 === 0 && sp[0] >= 6 * 60 && sp[1] <= 24 * 60 && sp[1] - sp[0] >= 120 ? `${sp[0]}-${sp[1]}` : '';
  };
  L.svOf = (st, mon) => (st.survey && st.survey[mon]) || null;
  // 要填的人：會排班的同事，發問卷的人自己不用填（要填也可以）
  L.svCrew = (st, sv) => L.crew(st).filter((s) => s.id !== sv.by || sv.ans[s.id]);
  L.svMon = (now) => L.addDays(L.monday(now.date), 7); // 問卷問的是下週
  // 預設週三截止：週三晚上的排程照問卷排草稿，週四自動發布前店長還有一天可以調
  L.svDefDue = (now, mon) => { const d = L.addDays(mon, -5); return d < now.date ? now.date : d; };
  // 這份問卷：誰填了、誰還沒、哪些已排的班和填的時間衝突
  L.svStat = (st, now, mon) => {
    const sv = L.svOf(st, mon);
    if (!sv) return null;
    const crew = L.svCrew(st, sv);
    const end = L.addDays(mon, 6);
    const done = crew.filter((s) => sv.ans[s.id]);
    const left = crew.filter((s) => !sv.ans[s.id]);
    const clash = st.shifts.filter((x) => x.date >= mon && x.date <= end && x.date >= now.date && sv.ans[x.sid] && !OS.availOk({ [x.sid]: sv.ans[x.sid].d }, x.sid, L.dowOf(x.date), x.s, x.e));
    return { sv, mon, end, crew, done, left, clash, late: now.date > sv.due, open: now.date < mon };
  };
  // 還缺人的時段：[星期, 幾點, 缺幾人] → 「週五 12:00–14:00、週六 18:00–19:00」（缺最多的 3 天）
  L.svGaps = (short, max) => {
    const byDay = {};
    short.forEach(([d, h, n]) => { (byDay[d] = byDay[d] || []).push([h, n]); });
    return Object.keys(byDay).map(Number).sort((a, b) => sum(byDay[b], (x) => x[1]) - sum(byDay[a], (x) => x[1]) || a - b).slice(0, max || 3).sort((a, b) => a - b).map((d) => {
      const runs = [];
      byDay[d].sort((a, b) => a[0] - b[0]).forEach(([h]) => { const r = runs[runs.length - 1]; if (r && r[1] === h) r[1] = h + 1; else runs.push([h, h + 1]); });
      return `週${OS.WEEK[d]} ${runs.map(([a, b]) => `${a}:00–${b}:00`).join('、')}`;
    }).join('；');
  };
  const svText = (mon, due) => `請在 ${L.dayLabel(due)} 前填 ${L.md(mon)}–${L.md(L.addDays(mon, 6))} 可以上班的時間：登入營運中樞 → 排班 →「下週可上班時間問卷」。`;
  const svMail = (st, now, mon, sv, list, by, again) => {
    const r = { mail: 0, line: 0 };
    list.forEach((s) => {
      const x = L.send(st, now, s.id, `【${st.store.name}】${again ? '提醒：' : ''}下週可上班時間問卷`, `${s.name} 你好：\n\n${svText(mon, sv.due)}\n沒填的話，會照你平常登記的時段排。\n\n${st.store.name}${by ? `・${by}` : ''}`);
      if (x.mail) r.mail += 1;
      if (x.line) r.line += 1;
    });
    return r;
  };
  const svMonArg = (st, a, c) => {
    const mon = String(a.mon || '');
    const sv = L.svOf(st, mon) || no('這週沒有問卷');
    if (mon <= c.now.date) no('這週已經開始了，請直接跟店長說');
    return { mon, sv };
  };

  def('surveySend', 'manager', (st, a, c) => {
    const mon = L.isDate(a.mon) && L.dowOf(a.mon) === 0 && a.mon > c.now.date ? a.mon : L.svMon(c.now);
    if (mon > L.addDays(c.now.date, 21)) no('只能發 3 週內的問卷');
    const due = L.isDate(a.due) ? a.due : L.svDefDue(c.now, mon);
    if (due < c.now.date || due >= mon) no(`截止日要在今天到 ${L.dayLabel(L.addDays(mon, -1))} 之間`);
    if (!L.crew(st).length) no('先到「員工」新增員工');
    st.survey = st.survey || {};
    const had = st.survey[mon];
    const sv = had || { at: stamp(c.now), by: c.me, ans: {} };
    sv.due = due;
    st.survey[mon] = sv;
    const list = L.crew(st).filter((s) => !sv.ans[s.id] && s.id !== c.me);
    if (had) list.forEach((s) => notify(st, c.now, s.id, `【問卷】截止日改成 ${L.dayLabel(due)}：${svText(mon, due)}`));
    else notify(st, c.now, 'all', `【問卷】${svText(mon, due)}沒填的話，會照平常登記的時段排`);
    const r = svMail(st, c.now, mon, sv, list, c.who.name, !!had);
    log(st, c.now, c.who.name, `${c.who.name} ${had ? '更新' : '發出'}下週可上班時間問卷（${L.md(mon)} 那週）`, [`${L.dayLabel(due)} 截止`, `${list.length} 人要填${L.sentText(r) ? `；${L.sentText(r)}` : ''}`, '截止那天 10 點提醒還沒填的人；晚上照問卷排草稿，缺人的時段通知店長']);
    return `${had ? '已更新截止日並再通知' : '問卷已發出'}：${list.length} 人要填，${L.dayLabel(due)} 截止${L.sentText(r) ? `；${L.sentText(r)}` : ''}`;
  });

  def('surveyFill', 'staff', (st, a, c) => {
    const { mon, sv } = svMonArg(st, a, c);
    const sid = a.sid && L.rankOf(st, c.me) >= 2 ? a.sid : c.me; // 店長可以幫填（例如紙本交回來的）
    const s = L.staffOf(st, sid);
    if (!s || !s.active || s.area === 'owner') no('找不到這位員工');
    const d = Array.isArray(a.d) && a.d.length === 7 ? a.d.map(L.svCode) : [];
    if (d.length !== 7 || d.some((x) => !x)) no('每天都要選一個時段（自訂時間至少 2 小時）');
    const max = Math.round(num(a.max, 0));
    if (max < 0 || max > 60) no('這週最多幾小時要填 0–60（0＝不限）');
    const want = [1, -1].includes(+a.want) ? +a.want : 0;
    const had = !!sv.ans[sid];
    sv.ans[sid] = { d, max, note: txt(a.note, 60), at: stamp(c.now) };
    if (want) sv.ans[sid].want = want;
    if (sid !== c.me) sv.ans[sid].by = c.me;
    const end = L.addDays(mon, 6);
    const clash = st.shifts.filter((x) => x.sid === sid && x.date >= mon && x.date <= end && !OS.availOk({ [sid]: d }, sid, L.dowOf(x.date), x.s, x.e));
    if (clash.length) notify(st, c.now, 'manager', `【問卷】${s.name} 填的可上班時間和已排的班衝突：${clash.map((x) => `${L.dayLabel(x.date)} ${hm(x.s)}–${hm(x.e)}`).join('、')}，請調整`);
    const left = L.svCrew(st, sv).filter((p) => !sv.ans[p.id]);
    if (!left.length && !sv.all) { sv.all = stamp(c.now); notify(st, c.now, 'manager', `【問卷】${L.md(mon)} 那週的問卷大家都填好了，可以到排班頁「照問卷排班」`); }
    log(st, c.now, c.who.name, `${s.name} ${had ? '修改' : '填了'}可上班時間問卷（${L.md(mon)} 那週）${sid !== c.me ? `・${c.who.name}代填` : ''}`, [d.map((x, i) => `週${OS.WEEK[i]} ${OS.availLabel(x)}`).join('、'), max ? `這週最多 ${max} 小時` : '時數不限', clash.length ? `和已排的 ${clash.length} 個班衝突，已通知店長` : '排班會照這個排']);
    return clash.length ? `已送出；和已排的 ${clash.length} 個班衝突，已通知店長` : '已送出，排班會照填的時間';
  });

  const svRemind = (st, now, mon, by) => {
    const sv = L.svOf(st, mon);
    const left = L.svCrew(st, sv).filter((s) => !sv.ans[s.id]);
    left.forEach((s) => notify(st, now, s.id, `【問卷】提醒：${svText(mon, sv.due)}`));
    return { left, r: svMail(st, now, mon, sv, left, by, true) };
  };
  def('surveyRemind', 'manager', (st, a, c) => {
    const { mon, sv } = svMonArg(st, a, c);
    if (!L.svCrew(st, sv).some((s) => !sv.ans[s.id])) no('大家都填好了');
    const { left, r } = svRemind(st, c.now, mon, c.who.name);
    sv.rems = (sv.rems || []).concat([{ ...stamp(c.now), n: left.length }]).slice(-5);
    log(st, c.now, c.who.name, `${c.who.name} 提醒填問卷（${L.md(mon)} 那週）`, [`還沒填：${left.map((s) => s.name).join('、')}`, L.sentText(r) || '只有系統通知（沒有 email／LINE）']);
    return `已提醒 ${left.length} 人${L.sentText(r) ? `，${L.sentText(r)}` : ''}`;
  });

  // 照問卷排下週的班（草稿）：問卷填的時段和時數優先，沒填的照平常登記；排完把還缺人的時段告訴店長
  L.svRun = (st, now, mon, me, who, sys) => {
    const v = L.view(st, now, me);
    if (v.dates[1][0] !== mon) no('只能照問卷排下週的班');
    if (v.pubW[1]) no('下週班表已經發布，要改請直接調整班表');
    if (L.crew(st).length < 2) no('先到「員工」新增至少 2 位員工');
    v.actorName = who;
    if (L.prefMap) v.pref = L.prefMap(st, now);
    const trace = [];
    const old = new Set(v.shifts.map((x) => x.id));
    Sch.auto(v, 1, 0, { trace });
    L.autoRec(st, v, 1, 0, trace, v.shifts.filter((x) => !old.has(x.id)), { now, who: { name: who } }, sys);
    L.writeBack(st, v, now);
    const X = Sch.stats(v, 1);
    const sv = L.svOf(st, mon);
    const crew = L.svCrew(st, sv);
    const left = crew.filter((s) => !sv.ans[s.id]).map((s) => s.id);
    const short = X.short.map((x) => [x.d, x.h, x.short]);
    sv.run = { ...stamp(now), by: who, sys: sys ? 1 : 0, n: X.shifts, hours: X.hours, short, shortH: sum(short, (x) => x[2]), left, bad: X.bad, warn: X.warn, ans: crew.length - left.length, of: crew.length };
    const gaps = L.svGaps(short);
    notify(st, now, 'manager', `【問卷排班】${L.md(mon)} 那週照問卷排了 ${X.shifts} 個班（草稿）${short.length ? `；還有 ${short.length} 個時段缺人：${gaps}，請找人或請員工放寬時段` : '；每個時段都夠'}${left.length ? `；${left.length} 人沒填，照平常登記的時段排` : ''}${X.bad ? `；${X.bad} 項勞基法違規要先調整` : ''}`);
    log(st, now, who, `照問卷排 ${L.md(mon)} 那週的班`, [`問卷 ${sv.run.ans}/${crew.length} 人填了${left.length ? `；沒填：${left.map((x) => nameOf(st, x)).join('、')}` : ''}`, `排了 ${X.shifts} 個班、${X.hours} 小時`, short.length ? `還缺人：${gaps}` : '每個時段都夠', '草稿，店長確認後發布']);
    return `照問卷排好 ${X.shifts} 個班（草稿）${short.length ? `；還有 ${short.length} 個時段缺人：${gaps}` : '，每個時段都夠'}`;
  };
  def('surveyRun', 'manager', (st, a, c) => {
    const { mon } = svMonArg(st, a, c);
    return L.svRun(st, c.now, mon, c.me, c.who.name, false);
  });

  // 時間到了要做的事：截止那天 10 點提醒還沒填的；截止那天晚上（排程）照問卷排下週草稿（下週還沒排才排）
  const after = (now, sv, h) => now.date > sv.due || (now.date === sv.due && now.min >= h * 60);
  const svDue = (st, now) => Object.keys(st.survey || {}).filter((mon) => {
    const sv = st.survey[mon];
    if (mon <= now.date) return false;
    return (!sv.rem && after(now, sv, 10) && L.svCrew(st, sv).some((s) => !sv.ans[s.id])) || (!sv.run && !sv.skip && after(now, sv, L.CRON_H) && mon === L.svMon(now));
  });
  L.svTick = (st, ts) => {
    const now = L.clock(ts);
    const out = [];
    svDue(st, now).forEach((mon) => {
      const sv = st.survey[mon];
      if (!sv.rem && after(now, sv, 10) && L.svCrew(st, sv).some((s) => !sv.ans[s.id])) {
        const { left, r } = svRemind(st, now, mon, '');
        sv.rem = { ...stamp(now), n: left.length };
        log(st, now, '系統', `問卷截止日提醒：${left.length} 人還沒填`, [left.map((s) => s.name).join('、'), L.sentText(r) || '系統通知']);
        out.push(`提醒 ${left.length} 人填問卷`);
      }
      if (!sv.run && !sv.skip && after(now, sv, L.CRON_H) && mon === L.svMon(now)) {
        const v = L.view(st, now, null);
        if (v.pubW[1] || Sch.shifts(v, 1).length || L.crew(st).length < 2) {
          const k = L.svStat(st, now, mon);
          sv.skip = { ...stamp(now), why: v.pubW[1] ? '下週已經發布' : Sch.shifts(v, 1).length ? '下週已經有班' : '員工不到 2 位' };
          if (k.clash.length) notify(st, now, 'manager', `【問卷】下週已經排的班有 ${k.clash.length} 個和問卷填的時間衝突：${k.clash.slice(0, 4).map((x) => `${nameOf(st, x.sid)} ${L.dayLabel(x.date)}`).join('、')}，請調整`);
          log(st, now, '系統', `問卷截止：${sv.skip.why}，不自動排`, [k.clash.length ? `${k.clash.length} 個班和問卷衝突，已通知店長` : '已排的班都在問卷填的時間內']);
          out.push(`問卷截止：${sv.skip.why}`);
        } else {
          L.svRun(st, now, mon, null, '系統', true);
          out.push('照問卷排好下週草稿');
        }
      }
    });
    if (out.length) st.rev = (st.rev || 0) + 1;
    return out.join('；');
  };
  const baseTick = L.tick;
  const baseDue = L.tickDue;
  L.tick = (st, ts) => [baseTick(st, ts), L.svTick(st, ts)].filter(Boolean).join('；');
  L.tickDue = (st, ts) => baseDue(st, ts) || svDue(st, L.clock(ts)).length > 0;

  // 需要處理：員工還沒填問卷；店長看填了幾個、衝突、照問卷排完還缺人的時段
  const baseAlerts = L.staffAlerts;
  L.staffAlerts = (st, D, add) => {
    if (baseAlerts) baseAlerts(st, D, add);
    const me = D.me;
    if (!me) return;
    Object.keys(st.survey || {}).filter((mon) => mon > D.now.date).forEach((mon) => {
      const k = L.svStat(st, D.now, mon);
      if (!D.mgr) {
        if (k.crew.some((s) => s.id === me.id) && !k.sv.ans[me.id]) add(D.now.date >= k.sv.due ? 'high' : 'mid', 'schedule', `${L.md(mon)} 那週可上班時間問卷還沒填`, `${L.dayLabel(k.sv.due)} 截止：到排班頁填`, 1, ['svMe', mon]);
        return;
      }
      if (k.left.length && D.now.date >= k.sv.due) add('mid', 'schedule', `問卷還有 ${k.left.length} 人沒填`, `${k.left.slice(0, 4).map((s) => s.name).join('、')}：可以按「提醒沒填的」`, 2, ['svDone', mon]);
      if (k.clash.length) add('mid', 'schedule', `${k.clash.length} 個已排的班和問卷衝突`, k.clash.slice(0, 3).map((x) => `${nameOf(st, x.sid)} ${L.dayLabel(x.date)}`).join('、'), 2, ['svClash', mon]);
      if (k.sv.run && k.sv.run.short.length && !(st.pub || {})[mon]) add('mid', 'schedule', `照問卷排班後還有 ${k.sv.run.short.length} 個時段缺人`, L.svGaps(k.sv.run.short, 2), 2, ['svRun', mon]);
    });
  };

  /* ================= ② 匯入檔案 ================= */
  L.IMP_MAX = 2000; // 一次最多幾列
  // 每種資料：要哪些欄（need）、表頭可能怎麼寫（POS 匯出的報表、自己用 Excel 做的都認得；前面的寫法優先）
  L.IMP = {
    shifts: { name: '班表', need: ['date', 'who'], cols: { date: ['日期', 'date'], who: ['員工', '姓名', '名字', '人員', '同事', 'name'], s: ['上班', '開始', 'start'], e: ['下班', '結束', 'end'], span: ['時間', '班別', '時段'] } },
    days: { name: '日結', need: ['date', 'rev', 'orders'], cols: { date: ['日期', '營業日', 'date'], rev: ['營業額', '營收', '總營業', '銷售總額', '總額', '總計', '銷售額', 'revenue'], orders: ['單數', '訂單數', '筆數', '帳單數', '來客數', '訂單', 'orders'], dine: ['內用'], take: ['外帶'], deliv: ['外送'] } },
    sales: { name: '每道菜銷售', need: ['item', 'qty'], cols: { date: ['日期', '營業日', 'date'], item: ['菜名', '商品名稱', '品項', '品名', '商品', '餐點', '菜色', 'item'], qty: ['數量', '份數', '銷量', '售出', 'qty'], amt: ['銷售額', '金額', '小計', '營業額', 'amount'] } },
    recipes: { name: '配方', need: ['dish', 'ing', 'qty'], cols: { dish: ['菜名', '品項', '餐點', '商品', '菜色'], ing: ['食材', '原料', '材料'], qty: ['用量', '份量', '數量'], price: ['售價', '價格', '單價'] } },
    counts: { name: '盤點', need: ['item', 'qty'], cols: { item: ['食材', '品項', '品名', '名稱', '原料'], qty: ['實盤', '盤點', '數量', '剩', '庫存', '存量'] } },
    // 欄位照順序認：「叫貨單位」要比「單位」先認，「安全庫存、標準庫存」要比「庫存」先認
    ings: { name: '食材清單', need: ['name', 'unit'], cols: { name: ['食材', '品名', '名稱', '原料', '品項'], step: ['叫貨單位', '進貨單位', '包裝'], unit: ['單位'], cost: ['進價', '單價', '價格', '成本'], safety: ['安全量', '安全庫存', '最低'], par: ['標準量', '標準庫存', '最高', '備量'], stock: ['目前庫存', '庫存', '存量'], sup: ['供應商', '廠商', '進貨商'] } },
  };
  L.IMP_ORDER = ['shifts', 'days', 'sales', 'recipes', 'counts', 'ings']; // 一樣分數時前面的優先（「食材、單位、實盤」算盤點）
  L.IMP_UI = ['ings', 'recipes', 'days', 'sales', 'shifts', 'counts']; // 畫面上的順序＝建議匯入的順序
  const norm = (x) => String(x == null ? '' : x).replace(/[\s　]+/g, '').toLowerCase();
  const bare = (x) => norm(x).replace(/[（(][^）)]*[）)]/g, '');
  // 名字對起來：完全一樣 → 去掉括號一樣 → 只有一個互相包含的
  L.matchName = (list, name) => {
    const n = norm(name);
    if (!n) return null;
    const b = bare(name);
    const hit = list.find((x) => norm(x.name) === n) || list.find((x) => bare(x.name) === b);
    if (hit) return hit;
    const c = list.filter((x) => { const y = bare(x.name); return y && b && (y.includes(b) || b.includes(y)); });
    return c.length === 1 ? c[0] : null;
  };
  const half = (s) => String(s == null ? '' : s).replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0)).replace(/[．]/g, '.').replace(/[／]/g, '/').replace(/[：]/g, ':').replace(/[－]/g, '-');
  // 數字：去掉千分位、NT$、元
  L.impNum = (x) => {
    const v = half(x).replace(/[,\s$元＄]|NT/gi, '');
    if (!/^-?\d+(\.\d+)?$/.test(v)) return null;
    return Number(v);
  };
  const okDate = (y, m, d) => {
    if (!(y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return '';
    const x = new Date(Date.UTC(y, m - 1, d));
    return x.getUTCMonth() === m - 1 ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : '';
  };
  // 日期：2026-12-01、2026/12/1、115/12/1（民國）、12/1（今年，比今天晚就算去年）、20261201、Excel 日期序號
  L.impDate = (x, now) => {
    let v = half(x).trim();
    if (!v) return '';
    if (/^\d{5}(\.\d+)?$/.test(v)) { const n = Math.floor(+v); return n > 30000 && n < 80000 ? L.addDays('1899-12-30', n) : ''; }
    v = v.split(/[\sT]/)[0].replace(/[年月.-]/g, '/').replace(/日$/, '');
    let m = /^(\d{2,4})\/(\d{1,2})\/(\d{1,2})$/.exec(v);
    if (m) { let y = +m[1]; if (y < 1911) y += 1911; return okDate(y, +m[2], +m[3]); }
    m = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
    if (m) return okDate(+m[1], +m[2], +m[3]);
    m = /^(\d{1,2})\/(\d{1,2})$/.exec(v);
    if (m && now) { const y = +now.date.slice(0, 4); const d = okDate(y, +m[1], +m[2]); return d && d > L.addDays(now.date, 31) ? okDate(y - 1, +m[1], +m[2]) : d; }
    return '';
  };
  // 時間：10:00、10:30:00、1030、10點半、Excel 的時間（0.4375＝10:30）→ 分鐘
  L.impTime = (x) => {
    const v = half(x).trim();
    if (!v) return null;
    if (/^0?\.\d+$/.test(v) || v === '1') return Math.round((+v * 1440) / 5) * 5;
    let m = /^(\d{1,2}):(\d{2})(:\d{2})?$/.exec(v);
    if (!m) m = /^(\d{1,2})(\d{2})$/.exec(v);
    if (m) { const t = +m[1] * 60 + +m[2]; return +m[2] < 60 && t <= 1440 ? t : null; }
    m = /^(\d{1,2})[點时時](半|(\d{1,2})分?)?$/.exec(v);
    if (m) { const t = +m[1] * 60 + (m[2] === '半' ? 30 : +(m[3] || 0)); return t <= 1440 ? t : null; }
    return null;
  };
  L.impSpan = (x) => {
    const p = half(x).split(/\s*[-–~～至到]\s*/);
    if (p.length !== 2) return null;
    const s = L.impTime(p[0]);
    const e = L.impTime(p[1]);
    return s == null || e == null ? null : [s, e];
  };

  // 報表是哪一天的：從表頭上面的標題列（例如「報表期間 2026/12/01 ~ 2026/12/01」）和檔名找日期；
  // 全部找到的日期都是同一天才算（期間跨好幾天的報表不猜）
  L.impGuessDate = (texts, now) => {
    const found = new Set();
    (texts || []).forEach((t) => {
      const s = half(t);
      const re = /(\d{3,4})\s*[/.\-年]\s*(\d{1,2})\s*[/.\-月]\s*(\d{1,2})|(?:^|\D)(20\d{2})(\d{2})(\d{2})(?!\d)/g;
      let m = re.exec(s);
      while (m) {
        const d = m[1] ? L.impDate(`${m[1]}/${m[2]}/${m[3]}`, now) : L.impDate(`${m[4]}${m[5]}${m[6]}`, now);
        if (d) found.add(d);
        m = re.exec(s);
      }
    });
    return found.size === 1 ? [...found][0] : '';
  };

  // 表格 → 哪一列是表頭、是哪種資料、每個欄位在第幾欄。kind 有給就照它
  L.impHead = (table, kind) => {
    let best = null;
    const rows = (table || []).slice(0, 10);
    rows.forEach((row, ri) => {
      const cells = (row || []).map(norm);
      (kind ? [kind] : L.IMP_ORDER).forEach((k) => {
        const spec = L.IMP[k];
        const used = {};
        const map = {};
        Object.keys(spec.cols).forEach((f) => {
          spec.cols[f].some((al) => {
            const i = cells.findIndex((c, j) => !used[j] && c && c.includes(al.toLowerCase()));
            if (i < 0) return false;
            used[i] = 1;
            map[f] = i;
            return true;
          });
        });
        const ok = spec.need.every((f) => map[f] != null);
        const score = ok ? 10 + Object.keys(map).length : 0;
        if (score && (!best || score > best.score)) best = { kind: k, head: ri, map, score };
      });
    });
    return best;
  };
  // 一樣分數時（例如只有「品項、數量」）：名字大多對得到食材就是盤點，不然當每道菜銷售
  const tieBreak = (st, table, h) => {
    if (!h || h.kind !== 'sales' || h.map.date != null || h.map.amt != null) return h;
    const names = table.slice(h.head + 1, h.head + 21).map((r) => (r || [])[h.map.item]).filter(Boolean);
    const ing = names.filter((n) => L.matchName(st.ing, n)).length;
    if (ing > names.length / 2) { const c = L.impHead(table, 'counts'); return c ? { ...c, score: h.score } : h; }
    return h;
  };
  // 表格 → 一列一個物件（欄位名 → 原始文字），給預覽和送到伺服器
  L.impRead = (st, table, kind) => {
    const h = kind ? L.impHead(table, kind) : tieBreak(st, table, L.impHead(table));
    if (!h) return null;
    const raw = [];
    (table || []).slice(h.head + 1).forEach((row, i) => {
      const o = { line: h.head + i + 2 };
      let any = false;
      Object.keys(h.map).forEach((f) => { const v = txt((row || [])[h.map[f]], 60); if (v) any = true; o[f] = v; });
      if (any) raw.push(o);
    });
    return { kind: h.kind, head: h.head, map: h.map, cols: (table[h.head] || []).map((x) => txt(x, 20)), raw };
  };

  // 每一列檢查：回傳 { row } 或 { bad: 原因 }（看不懂）或 { skip: 原因 }（看得懂但不匯入）
  const SUM_ROW = /^(合計|總計|小計|總和|total)$/i;
  const CLEAN = {
    shifts(st, x, now) {
      const date = L.impDate(x.date, now);
      if (!date) return { bad: '日期看不懂' };
      const s = L.matchName(L.crew(st), x.who);
      if (!s) return { unknown: txt(x.who, 12) || '（空白）', bad: `找不到員工「${txt(x.who, 12)}」` };
      const sp = x.span ? L.impSpan(x.span) : null;
      const sv = sp ? sp[0] : L.impTime(x.s);
      const ev = sp ? sp[1] : L.impTime(x.e);
      if (sv == null || ev == null) return { bad: '上下班時間看不懂' };
      if (ev <= sv || ev - sv < 60 || ev - sv > 14 * 60) return { bad: '下班要比上班晚 1–14 小時' };
      if (date < now.date) return { skip: '過去的日子' };
      return { row: { date, sid: s.id, s: sv, e: ev } };
    },
    days(st, x, now) {
      const date = L.impDate(x.date, now);
      if (!date) return { bad: '日期看不懂' };
      const rev = L.impNum(x.rev);
      const orders = L.impNum(x.orders);
      if (rev == null || rev < 0 || orders == null || orders < 0) return { bad: '營業額和單數要是數字' };
      if (date > now.date) return { skip: '還沒到的日子' };
      if (date < L.addDays(now.date, -400)) return { skip: '超過 400 天前' };
      if (st.sales[date]) return { skip: '這天已經有日結' };
      const ch = ['dine', 'take', 'deliv'].map((k) => Math.max(0, Math.round(L.impNum(x[k]) || 0)));
      return { row: { date, rev: Math.round(rev), orders: Math.round(orders), ch } };
    },
    sales(st, x, now, o) {
      const name = txt(x.item, 24);
      if (!name) return { bad: '沒有菜名' };
      if (SUM_ROW.test(norm(name))) return { skip: '合計列' };
      const date = x.date ? L.impDate(x.date, now) : (o && L.isDate(o.date) ? o.date : '');
      if (!date) return { bad: x.date ? '日期看不懂' : '沒有日期（請選這份報表是哪一天）' };
      const qty = L.impNum(x.qty);
      if (qty == null || qty < 0 || qty > 100000) return { bad: '數量要是數字' };
      if (date > now.date) return { skip: '還沒到的日子' };
      if (date < L.addDays(now.date, -L.KEEP_DAYS)) return { skip: `超過 ${L.KEEP_DAYS} 天前` };
      const amt = L.impNum(x.amt);
      return { row: { date, name, qty: r1(qty), amt: amt != null && amt >= 0 ? Math.round(amt) : null } };
    },
    recipes(st, x) {
      const dish = txt(x.dish, 24);
      if (!dish) return { bad: '沒有菜名' };
      const i = L.matchName(st.ing, x.ing);
      if (!i) return { unknown: txt(x.ing, 16) || '（空白）', bad: `找不到食材「${txt(x.ing, 16)}」` };
      const qty = L.impNum(x.qty);
      if (qty == null || qty <= 0 || qty > 1000) return { bad: '用量要是大於 0 的數字' };
      const price = L.impNum(x.price);
      return { row: { dish, iid: i.id, qty: Math.round(qty * 1000) / 1000, price: price != null && price >= 0 && price < 100000 ? Math.round(price) : null } };
    },
    ings(st, x) {
      const name = txt(x.name, 16);
      if (!name) return { bad: '沒有食材名稱' };
      if (SUM_ROW.test(norm(name))) return { skip: '合計列' };
      const i = L.matchName(st.ing, name);
      const unit = txt(x.unit, 4);
      if (!i && !unit) return { bad: '新的食材要填單位' };
      const row = { name: i ? i.name : name, iid: i ? i.id : null };
      if (unit) row.unit = unit;
      if (x.sup) row.sup = txt(x.sup, 16);
      for (const f of ['cost', 'safety', 'par', 'stock', 'step']) {
        if (!x[f]) continue;
        const v = L.impNum(x[f]);
        if (v == null || v < 0 || v > 1e6 || (f === 'step' && v === 0)) return { bad: `${{ cost: '進價', safety: '安全量', par: '標準量', stock: '庫存', step: '叫貨單位' }[f]}要是數字` };
        row[f] = r2(v);
      }
      return { row };
    },
    counts(st, x) {
      const i = L.matchName(st.ing, x.item);
      if (!i) return { unknown: txt(x.item, 16) || '（空白）', bad: `找不到食材「${txt(x.item, 16)}」` };
      const qty = L.impNum(x.qty);
      if (qty == null || qty < 0 || qty > 100000) return { bad: '數量要是數字' };
      return { row: { iid: i.id, qty: r2(qty) } };
    },
  };
  const FIELDS = (kind) => Object.keys(L.IMP[kind].cols);
  // 檢查每一列 → 可以匯入的、看不懂的、略過的、對不到的名字、會新增的菜
  L.impRows = (st, kind, raw, now, o) => {
    const rows = [];
    const bad = [];
    const skip = [];
    const unknown = [];
    (raw || []).forEach((x, i) => {
      const line = num(x.line, i + 2);
      const r = CLEAN[kind](st, x, now, o);
      if (r.unknown && !unknown.includes(r.unknown)) unknown.push(r.unknown);
      if (r.bad) bad.push({ line, why: r.bad });
      else if (r.skip) skip.push({ line, why: r.skip });
      else rows.push({ ...r.row, line });
    });
    const menu = st.menu || [];
    const add = [];
    if (kind === 'sales' || kind === 'recipes') rows.forEach((r) => { const n = kind === 'sales' ? r.name : r.dish; if (!L.matchName(menu, n) && !add.includes(n)) add.push(n); });
    if (kind === 'ings') rows.forEach((r) => { if (!r.iid && !add.some((n) => norm(n) === norm(r.name))) add.push(r.name); });
    return { kind, rows, bad, skip, unknown, add };
  };
  // 匯入預覽的摘要（畫面和說明共用）：幾天、幾個人、合計多少
  L.impSum = (P) => {
    const R = P.rows;
    const dates = [...new Set(R.map((r) => r.date).filter(Boolean))].sort();
    const span = dates.length ? (dates.length > 1 ? `${L.md(dates[0])}–${L.md(dates[dates.length - 1])}（${dates.length} 天）` : L.dayLabel(dates[0])) : '';
    if (P.kind === 'shifts') return `${span}・${new Set(R.map((r) => r.sid)).size} 人・${R.length} 個班`;
    if (P.kind === 'days') return `${span}・營業額合計 ${OS.money(sum(R, (r) => r.rev))}・${sum(R, (r) => r.orders)} 單`;
    if (P.kind === 'sales') return `${span}・${new Set(R.map((r) => r.name)).size} 道菜・共 ${r1(sum(R, (r) => r.qty))} 份`;
    if (P.kind === 'recipes') return `${new Set(R.map((r) => r.dish)).size} 道菜・${R.length} 行配方`;
    if (P.kind === 'ings') { const all = new Set(R.map((r) => norm(r.name))).size; const n = P.add ? P.add.length : 0; return `${all} 項食材${n ? `・新增 ${n} 項` : ''}${all - n > 0 && n ? `・更新 ${all - n} 項` : ''}`; }
    return `${R.length} 項食材`;
  };

  const menuAdd = (st, name, price, impId) => {
    st.menu = st.menu || [];
    st.seq.menu = Math.max(st.seq.menu || 0, st.menu.length) + 1;
    const m = { id: `d${st.seq.menu}`, name, cat: 'main', price: price || 0, rec: {}, own: 1 };
    if (impId) m.imp = impId;
    st.menu.push(m);
    return m;
  };
  const APPLY = {
    shifts(st, P, c) {
      const ids = [];
      const skip = [];
      P.rows.forEach((r) => {
        if (st.leaves.some((l) => l.sid === r.sid && l.date === r.date && l.st === 'ok')) { skip.push({ line: r.line, why: '當天請假' }); return; }
        if (st.shifts.some((x) => x.sid === r.sid && x.date === r.date && x.s < r.e && x.e > r.s)) { skip.push({ line: r.line, why: '和已排的班重疊' }); return; }
        st.seq.shift += 1;
        const sh = { id: `sh${st.seq.shift}`, sid: r.sid, date: r.date, s: r.s, e: r.e };
        const mon = L.monday(r.date);
        if (!st.pub[mon] && mon > L.monday(c.now.date)) sh.draft = true;
        st.shifts.push(sh);
        ids.push(sh.id);
      });
      return { undo: { ids }, n: ids.length, skip };
    },
    days(st, P, c, id) {
      const dates = [];
      const skip = [];
      P.rows.forEach((r) => {
        if (st.sales[r.date] || dates.includes(r.date)) { skip.push({ line: r.line, why: '這天已經有日結' }); return; }
        st.sales[r.date] = { rev: r.rev, orders: r.orders, ch: r.ch, note: '匯入', by: c.me, at: c.now.min, imp: id };
        dates.push(r.date);
      });
      return { undo: { dates }, n: dates.length, skip };
    },
    sales(st, P, c, id) {
      st.items = st.items || {};
      const tot = {};
      const amt = {};
      const menu = [];
      P.rows.forEach((r) => {
        let m = L.matchName(st.menu || [], r.name);
        if (!m) { m = menuAdd(st, r.name, 0, id); menu.push(m.id); }
        const k = `${r.date}|${m.id}`;
        tot[k] = (tot[k] || 0) + r.qty;
        if (r.amt != null) amt[m.id] = (amt[m.id] || [0, 0]).map((v, j) => v + [r.amt, r.qty][j]);
      });
      // 新增的菜：有金額就用「金額 ÷ 數量」當售價
      menu.forEach((mid) => { const m = st.menu.find((x) => x.id === mid); const a = amt[mid]; if (a && a[1] > 0) m.price = Math.round(a[0] / a[1]); });
      const prev = [];
      Object.keys(tot).forEach((k) => {
        const [date, mid] = k.split('|');
        const day = (st.items[date] = st.items[date] || {});
        prev.push([date, mid, day[mid] == null ? null : day[mid]]);
        day[mid] = r1(tot[k]);
      });
      return { undo: { prev, menu }, n: P.rows.length, skip: [] };
    },
    recipes(st, P, c, id) {
      const by = {};
      P.rows.forEach((r) => { (by[r.dish] = by[r.dish] || []).push(r); });
      const prev = [];
      const menu = [];
      Object.keys(by).forEach((dish) => {
        let m = L.matchName(st.menu || [], dish);
        if (!m) { m = menuAdd(st, dish, 0, id); menu.push(m.id); } else prev.push([m.id, { ...(m.rec || {}) }, m.price]);
        m.rec = {};
        by[dish].forEach((r) => { m.rec[r.iid] = r.qty; if (r.price != null && !(st.hq && !m.own)) m.price = r.price; });
      });
      return { undo: { prev, menu }, n: P.rows.length, skip: [] };
    },
    ings(st, P) {
      const prev = [];
      const made = [];
      const F = ['unit', 'cost', 'safety', 'par', 'stock', 'step', 'sup'];
      P.rows.forEach((r) => {
        let i = r.iid ? st.ing.find((x) => x.id === r.iid) : L.matchName(st.ing.filter((x) => made.includes(x.id)), r.name);
        if (!i) {
          st.seq.ing += 1;
          i = { id: `i${st.seq.ing}`, name: r.name, unit: r.unit || 'kg', stock: 0, safety: 0, par: 0, cost: 0, sup: '', lead: 240, step: 1 };
          st.ing.push(i);
          made.push(i.id);
        } else if (!made.includes(i.id) && !prev.some((p) => p[0] === i.id)) {
          const o = {};
          F.forEach((f) => { o[f] = i[f]; });
          prev.push([i.id, o]);
        }
        F.forEach((f) => { if (r[f] != null) i[f] = r[f]; });
        if (r.par == null && r.safety != null && !(i.par > i.safety)) i.par = r2(i.safety * 2); // 沒填標準量：抓安全量的 2 倍
      });
      return { undo: { prev, made }, n: P.rows.length, skip: [] };
    },
    counts(st, P, c) {
      const vals = {};
      const prev = {};
      P.rows.forEach((r) => { vals[r.iid] = r.qty; const i = st.ing.find((x) => x.id === r.iid); prev[r.iid] = i.stock; });
      L.A.count(st, { vals }, c);
      return { undo: { count: st.counts[st.counts.length - 1].id, prev, vals }, n: Object.keys(vals).length, skip: [] };
    },
  };
  const rawOf = (kind, rows) => (Array.isArray(rows) ? rows : []).slice(0, L.IMP_MAX + 1).map((x, i) => {
    const o = { line: Math.round(num(x && x.line, i + 2)) };
    FIELDS(kind).forEach((f) => { o[f] = txt(x && x[f], 60); });
    return o;
  });
  def('importData', 'manager', (st, a, c) => {
    const kind = L.IMP[a.kind] ? a.kind : no('不認得這種資料');
    if (!Array.isArray(a.rows) || !a.rows.length) no('檔案裡沒有資料');
    if (a.rows.length > L.IMP_MAX) no(`一次最多 ${L.IMP_MAX} 列，請分成幾個檔案`);
    const P = L.impRows(st, kind, rawOf(kind, a.rows), c.now, { date: a.date });
    if (!P.rows.length) no(P.bad.length ? `沒有可以匯入的資料：第 ${P.bad[0].line} 列${P.bad[0].why}` : `沒有可以匯入的資料：${(P.skip[0] || { why: '都是空的' }).why}`);
    st.imports = st.imports || [];
    st.seq.imp = (st.seq.imp || 0) + 1;
    const id = `IM-${st.seq.imp}`;
    const sumText = L.impSum(P);
    const r = APPLY[kind](st, P, c, id);
    const skipN = P.skip.length + P.bad.length + r.skip.length;
    const why = {};
    P.skip.concat(P.bad, r.skip).forEach((x) => { why[x.why] = (why[x.why] || 0) + 1; });
    const rec = { id, kind, file: txt(a.file, 60), ...stamp(c.now), by: c.me, n: r.n, skip: skipN, why: Object.entries(why).slice(0, 6), unknown: P.unknown.slice(0, 12), add: P.add.slice(0, 12), sum: sumText, undo: r.undo };
    st.imports.unshift(rec);
    if (st.imports.length > 20) st.imports.length = 20;
    const kindName = L.IMP[kind].name;
    log(st, c.now, c.who.name, `${c.who.name} 匯入${kindName}${rec.file ? `：${rec.file}` : ''}`, [sumText, `匯入 ${r.n} 列${skipN ? `，略過 ${skipN} 列（${rec.why.map(([w, n]) => `${w} ${n}`).join('、')}）` : ''}`, P.unknown.length ? `對不到的名字：${P.unknown.slice(0, 6).join('、')}` : '', P.add.length ? `新增到菜單：${P.add.slice(0, 6).join('、')}` : ''].filter(Boolean));
    if (kind === 'shifts' && r.n) notify(st, c.now, 'manager', `【匯入】${kindName}：${sumText}，${r.undo.ids.some((x) => !(st.shifts.find((y) => y.id === x) || {}).draft) ? '已公布的週直接生效，請通知員工' : '都是草稿，確認後發布'}`);
    return `已匯入${kindName} ${r.n} 列${skipN ? `，略過 ${skipN} 列` : ''}${P.add.length ? (kind === 'ings' ? `，新增 ${P.add.length} 項食材` : `，菜單新增 ${P.add.length} 道`) : ''}`;
  });
  def('importUndo', 'manager', (st, a, c) => {
    const x = (st.imports || []).find((y) => y.id === a.id) || no('找不到這次匯入');
    if (x.undone) no('這次匯入已經復原過了');
    if (!x.undo) no('這次匯入不能復原');
    const u = x.undo;
    let n = 0;
    const dropMenu = () => { st.menu = (st.menu || []).filter((m) => !(m.imp === x.id && u.menu.includes(m.id) && !Object.values(st.items || {}).some((d) => d[m.id] != null))); };
    if (x.kind === 'shifts') {
      const ids = new Set(u.ids);
      const keep = st.shifts.filter((sh) => !(ids.has(sh.id) && sh.date >= c.now.date));
      n = st.shifts.length - keep.length;
      st.shifts = keep;
    } else if (x.kind === 'days') {
      u.dates.forEach((d) => { if (st.sales[d] && st.sales[d].imp === x.id) { delete st.sales[d]; n += 1; } });
    } else if (x.kind === 'sales') {
      u.prev.forEach(([date, mid, v]) => { const day = (st.items || {})[date]; if (!day) return; if (v == null) delete day[mid]; else day[mid] = v; if (!Object.keys(day).length) delete st.items[date]; n += 1; });
      dropMenu();
    } else if (x.kind === 'recipes') {
      u.prev.forEach(([mid, rec, price]) => { const m = (st.menu || []).find((y) => y.id === mid); if (m) { m.rec = rec; m.price = price; n += 1; } });
      n += u.menu.length;
      dropMenu();
    } else if (x.kind === 'ings') {
      u.prev.forEach(([iid, o]) => { const i = st.ing.find((y) => y.id === iid); if (i) { Object.assign(i, o); n += 1; } });
      // 新增的食材：已經用在配方、叫過貨或盤點過的留著
      const used = (iid) => (st.menu || []).some((m) => m.rec && m.rec[iid] != null) || st.pos.some((p) => p.iid === iid) || st.counts.some((k) => k.vals && k.vals[iid] != null);
      const drop = u.made.filter((iid) => !used(iid));
      st.ing = st.ing.filter((i) => !drop.includes(i.id));
      n += drop.length;
    } else if (x.kind === 'counts') {
      const last = st.counts[st.counts.length - 1];
      if (!last || last.id !== u.count) no('之後又盤點過，不能復原這次盤點');
      Object.keys(u.vals).forEach((iid) => { const i = st.ing.find((y) => y.id === iid); if (i) { i.stock = r2(i.stock + (u.prev[iid] - u.vals[iid])); n += 1; } });
      st.counts.pop();
    }
    x.undone = { ...stamp(c.now), by: c.me, n };
    delete x.undo;
    log(st, c.now, c.who.name, `${c.who.name} 復原匯入：${L.IMP[x.kind].name}${x.file ? `（${x.file}）` : ''}`, [`拿掉 ${n} 筆${x.kind === 'shifts' ? '（已經過去的班不動）' : ''}`]);
    return `已復原：拿掉 ${n} 筆`;
  });

  /* ================= ③ 菜單、配方、理論用量、叫貨建議 ================= */
  L.menuOf = (st) => st.menu || [];
  const recArg = (st, rec) => {
    const out = {};
    (Array.isArray(rec) ? rec : Object.entries(rec || {})).forEach(([iid, q]) => {
      const i = st.ing.find((x) => x.id === iid);
      const v = num(q, -1);
      if (i && v > 0 && v <= 1000) out[iid] = Math.round(v * 1000) / 1000;
    });
    return out;
  };
  def('menuSave', 'manager', (st, a, c) => {
    st.menu = st.menu || [];
    let m = a.id ? st.menu.find((x) => x.id === a.id) : null;
    if (a.id && !m) no('找不到這道菜');
    const hqDish = !!(m && st.hq && !m.own); // 加盟店：總部的菜只能改配方，名字和價格照總部
    const name = txt(a.name, 24);
    if (!hqDish && !name) no('請填菜名');
    if (!hqDish && st.menu.some((x) => x !== m && norm(x.name) === norm(name))) no('菜單已經有這道菜');
    const price = Math.round(num(a.price, -1));
    if (!hqDish && (price < 0 || price > 100000)) no('售價要填數字');
    if (!m) m = menuAdd(st, name, price);
    if (!hqDish) { m.name = name; m.price = price; if (['main', 'side', 'drink'].includes(a.cat)) m.cat = a.cat; }
    const before = Object.keys(m.rec || {}).length;
    m.rec = recArg(st, a.rec);
    log(st, c.now, c.who.name, `${c.who.name} ${a.id ? '修改' : '新增'}菜單：${m.name}`, [`售價 ${OS.money(m.price)}`, `配方 ${Object.keys(m.rec).length} 項${before !== Object.keys(m.rec).length ? `（原本 ${before} 項）` : ''}：${Object.entries(m.rec).map(([iid, q]) => { const i = st.ing.find((x) => x.id === iid); return `${i.name} ${q}${i.unit}`; }).join('、') || '還沒填'}`]);
    return `已儲存 ${m.name}`;
  });
  def('menuRemove', 'manager', (st, a, c) => {
    const m = (st.menu || []).find((x) => x.id === a.id) || no('找不到這道菜');
    if (st.hq && !m.own) no('總部的菜不能在門市刪除');
    st.menu = st.menu.filter((x) => x !== m);
    log(st, c.now, c.who.name, `${c.who.name} 刪除菜單：${m.name}`, ['過去的銷售紀錄保留']);
    return `已刪除 ${m.name}`;
  });

  // 那一天照每道菜的銷售算出來的食材用量（理論用量）：{ 食材: 用量 }；沒有每道菜的銷售回傳 null
  L.recUse = (st, date) => {
    const it = (st.items || {})[date];
    if (!it) return null;
    const u = {};
    Object.keys(it).forEach((mid) => {
      const m = (st.menu || []).find((x) => x.id === mid);
      if (!m || !m.rec) return;
      Object.keys(m.rec).forEach((iid) => { u[iid] = (u[iid] || 0) + it[mid] * m.rec[iid]; });
    });
    return u;
  };
  // 每道菜最近 n 天：份數、占比、每天平均、和前 n 天比
  L.dishStats = (st, now, n) => {
    const days = n || 7;
    const it = st.items || {};
    const win = (k) => { const out = []; for (let i = 1 + k * days; i <= days + k * days; i += 1) { const d = L.addDays(now.date, -i); if (it[d]) out.push(d); } return out; };
    const cur = win(0);
    const pre = win(1);
    const tot = (list, mid) => sum(list, (d) => it[d][mid] || 0);
    const all = sum(cur, (d) => sum(Object.values(it[d])));
    const list = (st.menu || []).map((m) => {
      const q = tot(cur, m.id);
      const p = tot(pre, m.id);
      return { ...m, qty: r1(q), share: all ? q / all : 0, perDay: cur.length ? q / cur.length : 0, prev: r1(p), prevDays: pre.length, chg: p && pre.length && cur.length ? (q / cur.length) / (p / pre.length) - 1 : null };
    }).sort((a, b) => b.qty - a.qty);
    return { days: cur, prevDays: pre, all: r1(all), list, n: days };
  };

  // 每單用量：實際（盤點的用量）和理論（每道菜銷售 × 配方），都除以那幾天的單數
  const perOrder = (st, now, iid) => {
    const back = L.addDays(now.date, -15);
    const cs = st.counts.filter((x) => x.date >= back && x.date <= now.date && x.usage && x.usage[iid] != null && x.usage[iid] >= 0 && st.sales[x.date] && st.sales[x.date].orders > 0).slice(-7);
    const cnt = cs.length >= 2 ? { n: cs.length, use: sum(cs, (x) => x.usage[iid]), orders: sum(cs, (x) => st.sales[x.date].orders), dates: cs.map((x) => x.date) } : null;
    const sd = [];
    for (let i = 0; i <= 15 && sd.length < 7; i += 1) { const d = L.addDays(now.date, -i); const u = L.recUse(st, d); if (u && st.sales[d] && st.sales[d].orders > 0) sd.push({ d, u: u[iid] || 0 }); }
    const hasRec = (st.menu || []).some((m) => m.rec && m.rec[iid]);
    const sal = sd.length >= 2 && hasRec ? { n: sd.length, use: sum(sd, (x) => x.u), orders: sum(sd, (x) => st.sales[x.d].orders), dates: sd.map((x) => x.d) } : null;
    if (cnt) cnt.per = cnt.use / cnt.orders;
    if (sal) sal.per = sal.use / sal.orders;
    return { cnt, sal };
  };
  const median = (a) => { const b = a.slice().sort((x, y) => x - y); const m = Math.floor(b.length / 2); return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
  // 老手的習慣：過去照建議叫貨時實際叫的 ÷ 建議（最近 8 次，至少 3 次才用）；店長也可以直接設「多叫／少叫幾 %」
  L.habitOf = (i) => (i.hab && i.hab.length >= 3 ? Math.min(1.5, Math.max(0.7, median(i.hab))) : null);
  L.PLAN_FALLBACK = '補到標準量';
  // 叫貨建議（每項食材）：要撐幾天 × 每天預估單量 × 每單用量 ＋ 安全量 − 庫存 − 在途，再乘上老手的調整，照叫貨單位進位
  L.orderPlan = (st, now) => {
    const counted = st.counts.some((x) => x.date === now.date);
    const start = counted || st.sales[now.date] ? L.addDays(now.date, 1) : now.date; // 今天盤點或日結過了 → 從明天算
    return st.ing.map((i) => {
      const inQty = sum(st.pos.filter((p) => p.iid === i.id && p.st === 'sent'), (p) => p.qty);
      const cover = (i.lead || 0) >= 720 ? 3 : 2; // 隔天才到的食材多撐一天
      const days = Array.from({ length: cover }, (_, k) => L.addDays(start, k));
      const fc = days.map((d) => L.dayForecast(st, d).n);
      const fcN = sum(fc);
      const { cnt, sal } = perOrder(st, now, i.id);
      const rate = cnt ? cnt.per : sal ? sal.per : null;
      const by = cnt ? 'count' : sal ? 'sales' : 'par';
      const use = rate == null ? null : rate * fcN;
      const need = rate == null ? i.par - i.stock - inQty : use + i.safety - i.stock - inQty;
      const hab = L.habitOf(i);
      const k = i.adj != null ? 1 + i.adj / 100 : hab || 1;
      const kBy = i.adj != null ? 'set' : hab ? 'hab' : '';
      const step = i.step || 1;
      const raw = Math.max(0, need) * k;
      const sug = raw > 0 ? r2(Math.ceil(r2(raw / step)) * step) : 0;
      const gap = cnt && sal && sal.per > 0 ? cnt.per / sal.per - 1 : null;
      const lastPO = st.pos.filter((p) => p.iid === i.id && p.note).slice(-1)[0] || null;
      const perDay = rate == null ? null : (rate * fcN) / cover;
      const left = perDay ? (i.stock + inQty) / perDay : null; // 庫存＋在途還可以撐幾天
      return { i, iid: i.id, name: i.name, unit: i.unit, stock: i.stock, inQty, cover, start, days, fc, fcN, cnt, sal, rate, by, use, perDay, left, need, hab, k, kBy, raw, sug, gap, step, cost: sug * i.cost, lastPO };
    });
  };
  L.GAP_WARN = 0.15; // 實際用量比照銷售算的多 15% 以上：份量、報廢或配方要看一下

  /* ================= 菜單分析：每道菜賣幾份 × 每份賺多少（第二十三輪） ================= */
  // 每份成本＝配方每項用量 × 食材單價（叫貨的價格）；毛利＝售價 − 成本。
  // 分類照同一類（主餐、小菜、飲料）裡比：賣得多＝份數占比 ≥ 平均占比的 70%；賺得多＝每份毛利 ≥ 這類的平均（照份數加權）
  L.MIX_POP = 0.7;
  L.MIX_DAYS = 28;
  L.MIX_CAT = { main: '主餐', side: '小菜', drink: '飲料' };
  L.MIX = {
    star: { name: '招牌', desc: '賣得多、每份也賺得多', todo: '保持品質和份量，放在菜單最顯眼的地方、拍照當主視覺。' },
    plow: { name: '人氣但薄利', desc: '賣得多、每份賺得少', todo: '小漲價（5–10 元）、或搭高毛利的小菜飲料做套餐；份量不要再加。' },
    puzzle: { name: '好賺但少人點', desc: '每份賺得多、點的人少', todo: '請店員推薦、菜單放前面、拍照上 IG 或 Google 商家。' },
    dog: { name: '考慮調整', desc: '點得少、每份也賺得少', todo: '改配方降成本、換成別的菜，或只在特定時段賣。' },
  };
  L.dishCost = (st, m) => {
    const rec = m && m.rec ? Object.entries(m.rec) : [];
    if (!rec.length) return null;
    const parts = rec.map(([iid, q]) => { const i = st.ing.find((x) => x.id === iid); return i ? { iid, name: i.name, unit: i.unit, q, price: i.cost || 0, cost: q * (i.cost || 0) } : null; }).filter(Boolean);
    return parts.length ? { parts, cost: sum(parts, (p) => p.cost) } : null;
  };
  L.menuMix = (st, now, n) => {
    const days = [];
    const it = st.items || {};
    for (let k = 1; k <= (n || L.MIX_DAYS); k += 1) { const d = L.addDays(now.date, -k); if (it[d]) days.push(d); }
    const list = (st.menu || []).map((m) => {
      const qty = sum(days, (d) => it[d][m.id] || 0);
      const c = L.dishCost(st, m);
      const cost = c ? c.cost : null;
      const margin = c ? (m.price || 0) - cost : null;
      return { m, id: m.id, name: m.name, cat: L.MIX_CAT[m.cat] ? m.cat : 'main', price: m.price || 0, qty, rev: qty * (m.price || 0), c, cost, margin, rate: c && m.price ? margin / m.price : null, profit: c ? margin * qty : null, perDay: days.length ? qty / days.length : 0 };
    });
    const cats = {};
    Object.keys(L.MIX_CAT).forEach((k) => {
      const g = list.filter((x) => x.cat === k && x.c && x.qty > 0);
      const q = sum(g, (x) => x.qty);
      const pop = g.length ? (1 / g.length) * L.MIX_POP : 0;
      const avgM = q ? sum(g, (x) => x.margin * x.qty) / q : 0;
      cats[k] = { k, name: L.MIX_CAT[k], list: g, n: g.length, qty: q, pop, avgM, ok: g.length >= 2 };
      g.forEach((x) => {
        x.share = q ? x.qty / q : 0;
        if (!cats[k].ok) { x.cls = ''; return; }
        const hiP = x.share >= pop;
        const hiM = x.margin >= avgM;
        x.cls = hiP && hiM ? 'star' : hiP ? 'plow' : hiM ? 'puzzle' : 'dog';
      });
    });
    const has = list.filter((x) => x.c && x.qty > 0);
    const rev = sum(has, (x) => x.rev);
    const cost = sum(has, (x) => x.cost * x.qty);
    const M = L.month(st, now);
    const actual = M.rev > 0 && M.food > 0 ? M.food / M.rev : null;
    const nd = days.length || 1;
    // 每份漲 10 元（人氣但薄利）、每天多賣 3 份（好賺但少人點）：照現在的份數，一個月（30 天）多多少毛利
    const ideas = has.filter((x) => x.cls === 'plow' || x.cls === 'puzzle').map((x) => (x.cls === 'plow'
      ? { x, kind: 'up', amt: Math.round((x.qty / nd) * 30 * 10) }
      : { x, kind: 'push', amt: Math.round(x.margin * 3 * 30) })).sort((a, b) => b.amt - a.amt);
    return { days, n: days.length, list, has, cats, rev, cost, gross: rev - cost, rate: rev ? cost / rev : null, actual, M, noRec: list.filter((x) => !x.c), ideas };
  };
  const tipArg = (a) => {
    if (a.adj === '' || a.adj == null) return null;
    const v = Math.round(num(a.adj, NaN));
    if (!Number.isFinite(v) || v < -50 || v > 100) no('調整要在 -50% 到 +100% 之間');
    return v;
  };
  // 老手備註：這項食材叫貨時要多叫／少叫幾 %、為什麼（例如「週末前多叫 1 成」）。清空就回到照習慣算
  def('ingTip', 'manager', (st, a, c) => {
    const i = st.ing.find((x) => x.id === a.iid) || no('找不到這項食材');
    const adj = tipArg(a);
    i.adj = adj;
    if (adj == null) delete i.adj;
    i.tip = txt(a.tip, 60);
    if (!i.tip) delete i.tip;
    log(st, c.now, c.who.name, `${c.who.name} 更新叫貨經驗：${i.name}`, [adj == null ? '照過去實際叫的習慣調整' : `固定${adj >= 0 ? '多' : '少'}叫 ${Math.abs(adj)}%`, i.tip ? `備註：${i.tip}` : '沒有備註']);
    return `已記下 ${i.name} 的叫貨經驗`;
  });
  // 照叫貨建議下單（數量可以改）：每張單記下當時的建議量和備註；改過的比例累積成「老手的習慣」
  def('orderPlan', 'manager', (st, a, c) => {
    const P = L.orderPlan(st, c.now);
    const out = [];
    (Array.isArray(a.items) ? a.items : []).slice(0, 60).forEach((x) => {
      const p = P.find((y) => y.iid === x.iid);
      const q = r2(num(x.qty, -1));
      if (!p || !(q > 0) || q > 100000) return;
      st.seq.po += 1;
      const po = { id: `PO-${String(st.seq.po).padStart(3, '0')}`, iid: p.iid, qty: q, cost: r2(q * p.i.cost), sup: p.i.sup, date: c.now.date, at: c.now.min, eta: c.now.min + (p.i.lead || 0), st: 'sent', by: c.me, sug: p.sug };
      const note = txt(x.note, 40);
      if (note) po.note = note;
      st.pos.push(po);
      // 習慣：沒有設定固定調整時，記下這次叫的 ÷ 「還沒乘習慣之前」的建議
      const base = p.k && p.sug ? p.raw / p.k : 0;
      if (base > 0 && p.i.adj == null) p.i.hab = (p.i.hab || []).concat([r2(q / base)]).slice(-8);
      out.push(po);
    });
    if (!out.length) no('沒有要叫的品項');
    log(st, c.now, c.who.name, `${c.who.name} 照叫貨建議下單 ${out.length} 項`, out.slice(0, 8).map((p) => { const i = st.ing.find((y) => y.id === p.iid); return `${i.name} ${OS.qty(p.qty, i.unit)}（建議 ${OS.qty(p.sug, i.unit)}）${p.note ? `・${p.note}` : ''}`; }));
    return `已叫 ${out.length} 項，共 ${OS.money(sum(out, (p) => p.cost))}`;
  });

  /* ================= ④ 說的或打字盤點 ================= */
  const CN = { 零: 0, 〇: 0, 一: 1, 壹: 1, 二: 2, 兩: 2, 两: 2, 貳: 2, 三: 3, 參: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  // 中文數字 → 阿拉伯數字：十二、兩百五十、三點五、一千零五
  L.cnNum = (s) => {
    const [ip, dp] = String(s).split('點');
    let total = 0;
    let sec = 0;
    let n = null;
    Array.from(ip).forEach((ch) => {
      if (CN[ch] != null) n = CN[ch];
      else if (ch === '十') { sec += (n == null ? 1 : n) * 10; n = null; } else if (ch === '百') { sec += (n == null ? 1 : n) * 100; n = null; } else if (ch === '千') { sec += (n == null ? 1 : n) * 1000; n = null; } else if (ch === '萬') { total += (sec + (n || 0)) * 10000; sec = 0; n = null; }
    });
    total += sec + (n || 0);
    if (dp) total += Number(`0.${Array.from(dp).map((ch) => CN[ch] != null ? CN[ch] : '').join('')}`) || 0;
    return total;
  };
  const UNIT = '(公斤|kg|斤|台斤|克|g|公克|顆|個|支|隻|包|袋|盒|箱|瓶|罐|條|片|公升|升|l|ml|毫升|份)?';
  // 單位換算：食材用 kg 時「斤」×0.6、「克」÷1000；用 L 時「毫升」÷1000
  const conv = (v, u, unit) => {
    const U = String(unit || '').toLowerCase();
    const w = String(u || '').toLowerCase();
    if (U === 'kg' && /^(斤|台斤)$/.test(w)) return v * 0.6;
    if (U === 'kg' && /^(克|g|公克)$/.test(w)) return v / 1000;
    if (U === 'l' && /^(ml|毫升)$/.test(w)) return v / 1000;
    return v;
  };
  // 「牛腱三點五公斤、拉麵條 二十、雞腿 80 支」→ { vals: { 食材: 數量 }, miss: 沒對到的片段, hits: [[食材, 原文]] }
  L.parseCount = (text, ing) => {
    let t = half(text).replace(/[零〇一壹二兩两貳三參四五六七八九十百千萬]+(點[零〇一二兩三四五六七八九]+)?/g, (m) => {
      if (/^[兩两]$/.test(m)) return '2';
      return String(L.cnNum(m));
    });
    t = t.replace(/(\d+(?:\.\d+)?)\s*(公斤|台斤|斤|個|包|袋|盒|箱|瓶|罐|條|片|顆|支|隻)?半/g, (m, a, u) => `${+a + 0.5}${u && u !== '個' ? u : ''}`).replace(/半/g, '0.5');
    const parts = t.split(/[，,；;。、\n|]+|\s{2,}/).map((x) => x.trim()).filter(Boolean);
    const names = ing.map((i) => ({ i, keys: [i.name, i.name.replace(/[（(][^）)]*[）)]/g, '')].filter((x, k, a) => x && a.indexOf(x) === k) })).sort((a, b) => b.keys[0].length - a.keys[0].length);
    const vals = {};
    const hits = [];
    const miss = [];
    parts.forEach((p) => {
      let left = p;
      let found = false;
      // 一段裡可能有好幾項：「牛腱3.5拉麵條20」
      names.forEach(({ i, keys }) => {
        keys.some((k) => {
          const at = left.indexOf(k);
          if (at < 0) return false;
          const rest = left.slice(at + k.length);
          let m = new RegExp(`^\\s*(?:還有|剩下?|有|是)?\\s*(\\d+(?:\\.\\d+)?)\\s*${UNIT}`, 'i').exec(rest);
          let cut = [at, at + k.length + (m ? m[0].length : 0)];
          if (!m) {
            const before = left.slice(0, at);
            m = new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${UNIT}\\s*$`, 'i').exec(before);
            if (m) cut = [at - m[0].length, at + k.length];
          }
          if (!m) return false;
          vals[i.id] = r2(conv(+m[1], m[2], i.unit));
          hits.push([i.id, left.slice(cut[0], cut[1]).trim()]);
          left = `${left.slice(0, cut[0])} ${left.slice(cut[1])}`;
          found = true;
          return true;
        });
      });
      if (!found || /\d/.test(left)) { const rest = left.trim(); if (rest && /\d|[^\s]{2,}/.test(rest)) miss.push(rest); }
    });
    return { vals, hits, miss: miss.filter((x) => /\S/.test(x)) };
  };

  /* ================= ⑤ 行銷 ================= */
  // 策略庫：線上／線下，每一個都寫做法和看什麼數字
  // 策略庫：線上 10、線下 10。goal＝要解決什麼；cost＝每月大約花多少（[最少, 最多]，一次性的寫 once）；
  // costKind＝花的是哪一種成本：time 時間、print 印刷、food 食材（送的、試吃）、disc 折扣（少收的錢）、cash 現金（廣告費）
  L.MKT_GOAL = { new: '新客', back: '回客', weekday: '平日來客', rating: 'Google 評分', deliv: '外送轉自取', dish: '菜色' };
  L.MKT_COST = { time: '時間', print: '印刷', food: '食材', disc: '折扣（少收的錢）', cash: '現金' };
  L.MKT = [
    { id: 'gbp', ch: 'online', goal: 'new', costKind: 'time', cost: [0, 0], costWhat: '每週約 1 小時（拍照、發文、回評論）', name: 'Google 商家：每週貼文＋招牌菜照片', kpi: '來客數', how: ['每週發 1 篇貼文：新菜、優惠、公休', '上傳 3 張招牌菜照片（白天自然光）', '每一則評論都回（好評也謝謝）'] },
    { id: 'hero', ch: 'online', goal: 'new', costKind: 'time', cost: [0, 0], costWhat: '每週約 1 小時拍片', name: 'IG／Threads：主打招牌菜短影音', kpi: '新客、招牌菜份數', how: ['拍招牌菜出餐 15 秒（煮麵、淋湯）', '每週 2 支，固定時間發', '標記地點和店名'] },
    { id: 'fb', ch: 'online', goal: 'new', costKind: 'time', cost: [0, 0], costWhat: '每週約 30 分鐘', name: 'Facebook 粉專＋在地社團分享', kpi: '新客', how: ['粉專每週 2 篇：今日推薦、出餐照', '在地社團一個月分享 1 次就好（不要洗版）', '置頂營業時間和菜單照片'] },
    { id: 'lineoa', ch: 'online', goal: 'back', costKind: 'food', cost: [300, 800], costWhat: '加好友送的小菜（一個月約 30 位新好友 × 小菜成本）；LINE 輕用量方案免費', name: 'LINE 官方帳號：加好友送小菜、每月推播 2 次', kpi: '回客、平日來客', how: ['結帳時加好友送一份小菜', '每月推播 2 次：新菜、雨天優惠', '推播放在來客少的平日前一天'] },
    { id: 'bday', ch: 'online', goal: 'back', costKind: 'food', cost: [200, 500], costWhat: '生日當月送的小菜或飲料', name: 'LINE 生日禮：生日當月送小菜或飲料', kpi: '回客', how: ['加好友時請客人填生日月份', '每月 1 號推播給當月壽星', '出示訊息就送，記在備註'] },
    { id: 'rain', ch: 'online', goal: 'weekday', costKind: 'food', cost: [300, 1000], costWhat: '雨天外帶、自取送的飲料（一杯成本約 NT$5）', name: '雨天外帶／自取優惠', kpi: '雨天單數', how: ['下雨當天 10 點前推播', '外帶、自取送飲料', '看雨天單數有沒有比平常雨天多'] },
    { id: 'pickup', ch: 'online', goal: 'deliv', costKind: 'disc', cost: [1000, 3000], costWhat: '自取 9 折少收的錢；但每單省下外送抽成約 30%，通常是省錢', name: '自取優惠：電話／LINE 點餐自取 9 折', kpi: '外送占比、淨利', how: ['外送袋裡放「下次自取 9 折」小卡', 'LINE 官方帳號開放點餐', '尖峰前接單，約定取餐時間'] },
    { id: 'kol', ch: 'online', goal: 'new', costKind: 'food', cost: [500, 2000], costWhat: '招待的餐點（2–4 位 × 2–3 道）', name: '在地美食社團／小編邀約', kpi: '新客、評論數', how: ['在地社團發開箱文（不要洗版）', '邀請在地小編試吃', '活動期間記下多了幾單'] },
    { id: 'ads', ch: 'online', goal: 'new', costKind: 'cash', cost: [3000, 9000], costWhat: '廣告費每天約 NT$100–300', name: 'Google 商家廣告（附近的人搜尋時出現）', kpi: '來客數、每單成本', how: ['只投附近 2 公里、用餐時段', '先試 2 週，看多出來的單數 × 毛利有沒有大於廣告費', '評分 4.3 以下先別投（先改評論）'] },
    { id: 'delivpromo', ch: 'online', goal: 'new', costKind: 'disc', cost: [3000, 10000], costWhat: '平台活動的折扣多半店家出，還要再付約 30% 抽成', name: '外送平台店家活動（滿額折、免運）', kpi: '外送單數、外送淨利', how: ['先算清楚：售價 − 抽成 − 折扣 − 食材，還有沒有賺', '只放毛利高的菜進活動', '最後才考慮：容易做越多賠越多'] },
    { id: 'staffpush', ch: 'offline', goal: 'dish', costKind: 'time', cost: [0, 0], costWhat: '不用錢：點餐時多說一句', name: '店員推薦「好賺但少人點」的菜', kpi: '那道菜的份數', how: ['看報表頁的菜單分析，挑 1–2 道「好賺但少人點」', '點餐時推薦：「今天推薦番茄牛肉麵」', '兩週後看那道菜每天份數有沒有變多'] },
    { id: 'combo', ch: 'offline', goal: 'dish', costKind: 'time', cost: [0, 0], costWhat: '不用錢', name: '賣得少的菜：搭進套餐或下架', kpi: '份數、食材報廢', how: ['占比很低的菜，搭進套餐試 2 週', '還是賣不好就下架，省備料和報廢', '下架前看有沒有固定客人在點'] },
    { id: 'group', ch: 'offline', goal: 'weekday', costKind: 'print', cost: [0, 300], costWhat: '團購菜單傳單印刷；主要是業務時間', name: '附近公司／學校團購、外送到辦公室', kpi: '平日午餐單數', how: ['做一張團購菜單（10 份以上）', '附近公司櫃台、學校社團發傳單', '前一天下午截單，好備料'] },
    { id: 'neighbor', ch: 'offline', goal: 'new', costKind: 'print', cost: [0, 300], costWhat: '互換的優惠卡印刷', name: '附近店家互換優惠卡（咖啡店、健身房、補習班）', kpi: '新客', how: ['找 2–3 家客人不重疊的店', '互相放對方的優惠卡在結帳台', '卡上寫店名，收回來就知道從哪家來'] },
    { id: 'review', ch: 'offline', goal: 'rating', costKind: 'print', cost: [300, 500], once: true, costWhat: '桌上 QR 卡印刷（一次）', name: '結帳時請客人留 Google 評論（桌上 QR 卡）', kpi: 'Google 評分、評論數', how: ['桌卡和結帳台放評論 QR code', '結帳時邀請每一位客人，不要只挑說好吃的（Google 禁止只邀請正面評論）', '不要用折扣、贈品換評論，好評負評都一樣（違反 Google 規定；沒說明利益關係也可能違反公平交易法）'] },
    { id: 'sign', ch: 'offline', goal: 'new', costKind: 'print', cost: [300, 800], once: true, costWhat: '門口立牌或黑板（一次）', name: '門口立牌／黑板：今日推薦＋招牌菜照片', kpi: '路過進店、招牌菜份數', how: ['放招牌菜大照片和價格', '每天寫今日推薦（好賺但少人點的菜）', '晚上用燈照亮'] },
    { id: 'taste', ch: 'offline', goal: 'new', costKind: 'food', cost: [300, 800], costWhat: '試吃的食材（小份量）', name: '門口試吃新菜（小份量）', kpi: '新菜份數、新客', how: ['挑來客少的時段（下午）', '一口份量、附菜單', '記下試吃後進來點的桌數'] },
    { id: 'weekday', ch: 'offline', goal: 'weekday', costKind: 'disc', cost: [2000, 5000], costWhat: '套餐比單點便宜的部分（每份約 NT$20）', name: '平日午餐套餐（主餐＋小菜＋飲料）', kpi: '週一～週三單數', how: ['只在來客最少的平日供應', '套餐用現有食材，不增加備料', '門口立牌＋Google 商家貼文'] },
    { id: 'stamp', ch: 'offline', goal: 'back', costKind: 'food', stamp: [0.15, 0.25], cost: [2000, 5000], costWhat: '集滿送的那碗食材：每月單數 × 參加的比例（15–25%）÷ 8 點 × 賣最多那道主餐的食材成本', name: '集點卡：集 8 點送一碗', kpi: '回客', how: ['每消費 1 次蓋 1 點', '集滿送招牌麵（成本約 1 碗食材）', '也可以用 LINE 集點'] },
    { id: 'festival', ch: 'offline', goal: 'new', costKind: 'food', cost: [1000, 3000], costWhat: '試做的食材、海報', name: '節日限定菜（冬至、尾牙、母親節套餐）', kpi: '節日前後單數', how: ['提前 2 週試做、定價', 'Google 商家、IG、門口立牌一起宣傳', '限定期間，結束就下架'] },
  ];
  // 每個策略的成本（照這家店的營收估，「營收的幾 %」那種才會變）→ { lo, hi, tier, kind, what, once }
  L.MKT_TIER = [[0, '免費'], [1000, '千元內'], [5000, '五千內'], [Infinity, '要預算']];
  L.MKT_K = [1, 0.85, 0.6, 0.4];
  L.mktCost = (st, now, mk) => {
    const x = typeof mk === 'string' ? L.mktOf(mk) : mk;
    if (!x) return null;
    let [lo, hi] = x.cost || [0, 0];
    if (x.stamp) {
      const M = L.month(st, now);
      const orders = M.days.length ? (M.orders / M.days.length) * 30 : 0;
      const hero = L.stampBowl(st);
      if (orders > 0) { lo = Math.round((orders * x.stamp[0] / 8) * hero.cost / 100) * 100; hi = Math.round((orders * x.stamp[1] / 8) * hero.cost / 100) * 100; }
    }
    const t = L.MKT_TIER.findIndex(([m]) => hi <= m);
    return { lo, hi, tier: t, tierName: L.MKT_TIER[t][1], kind: x.costKind, kindName: L.MKT_COST[x.costKind], what: x.costWhat, once: !!x.once, text: hi === 0 ? `免費（${L.MKT_COST[x.costKind]}）` : `${L.MKT_COST[x.costKind]}・${x.once ? '一次' : '每月約'} ${lo === hi ? OS.money(hi) : `${OS.money(lo)}–${OS.money(hi)}`}` };
  };
  // 集點卡送的那碗：賣最多、有配方的主餐（算得出食材成本）；沒有就抓 NT$65
  L.stampBowl = (st) => {
    const list = (st.menu || []).filter((m) => m.cat === 'main' && L.dishCost(st, m));
    const it = st.items || {};
    const q = (m) => sum(Object.keys(it), (d) => it[d][m.id] || 0);
    const m = list.sort((a, b) => q(b) - q(a))[0];
    return m ? { name: m.name, cost: L.dishCost(st, m).cost } : { name: '一碗麵', cost: 65 };
  };
  // 同樣的目標，有沒有更便宜、最近 90 天沒做過的
  L.mktCheaper = (st, now, mk) => {
    const x = L.mktOf(mk);
    if (!x) return [];
    const c = L.mktCost(st, now, x);
    const done = new Set((st.camps || []).filter((y) => (y.to || now.date) >= L.addDays(now.date, -90)).map((y) => y.mk));
    return L.MKT.filter((y) => y.id !== x.id && y.goal === x.goal && !done.has(y.id)).map((y) => ({ x: y, c: L.mktCost(st, now, y) })).filter((y) => y.c.hi < c.lo || (c.hi > 0 && y.c.hi === 0)).sort((p, q) => p.c.hi - q.c.hi);
  };
  L.mktOf = (id) => L.MKT.find((x) => x.id === id) || null;
  L.campOf = (st, id) => (st.camps || []).find((x) => x.id === id) || null;
  def('campStart', 'manager', (st, a, c) => {
    const mk = L.mktOf(a.mk);
    const name = txt(a.name, 30) || (mk ? mk.name : '');
    if (!name) no('請選策略或填活動名稱');
    const from = L.isDate(a.from) ? a.from : c.now.date;
    if (from < L.addDays(c.now.date, -60) || from > L.addDays(c.now.date, 30)) no('開始日要在 60 天前到 30 天後之間');
    const to = L.isDate(a.to) ? a.to : null;
    if (to && to < from) no('結束日不能比開始日早');
    const cost = Math.round(num(a.cost, -1));
    if (cost < 0 || cost > 1000000) no('花費要在 0 到 1,000,000 元之間');
    st.camps = st.camps || [];
    st.seq.camp = (st.seq.camp || 0) + 1;
    const cp = { id: `MK-${st.seq.camp}`, mk: mk ? mk.id : '', name, from, to, cost, note: txt(a.note, 60), by: c.me, ...stamp(c.now) };
    st.camps.unshift(cp);
    // 花費同時記到支出（行銷廣告）：財務頁的成本才會對
    if (cost > 0 && a.exp !== false && L.A.expAdd) { L.A.expAdd(st, { cat: 'mkt', amt: cost, note: `活動：${name}`, date: from <= c.now.date ? from : c.now.date }, c); cp.exp = 1; }
    log(st, c.now, c.who.name, `${c.who.name} 開始行銷活動：${name}`, [`${L.md(from)} 起${to ? `到 ${L.md(to)}` : '，還沒設結束日'}`, cost ? `花費 ${OS.money(cost)}${cp.exp ? '（已記到支出）' : ''}` : '沒有花錢', '成效：和開始前 4 週的同一個星期幾比單數和營收']);
    return `已記錄活動「${name}」`;
  });
  def('campEnd', 'manager', (st, a, c) => {
    const cp = L.campOf(st, a.id) || no('找不到這個活動');
    const to = L.isDate(a.date) ? a.date : L.addDays(c.now.date, -1) < cp.from ? cp.from : L.addDays(c.now.date, -1);
    if (to < cp.from) no('結束日不能比開始日早');
    cp.to = to;
    const E = L.campEffect(st, cp, c.now);
    log(st, c.now, c.who.name, `${c.who.name} 結束行銷活動：${cp.name}`, [`${L.md(cp.from)}–${L.md(to)}`, E.n ? `單數 ${E.lift >= 0 ? '+' : ''}${E.lift}（${OS.pct(E.liftPct, 1)}）、營收 ${E.revLift >= 0 ? '+' : ''}${OS.money(E.revLift)}` : '活動期間沒有日結，算不出成效']);
    return `已結束「${cp.name}」`;
  });
  def('campDel', 'manager', (st, a, c) => {
    const cp = L.campOf(st, a.id) || no('找不到這個活動');
    st.camps = st.camps.filter((x) => x !== cp);
    log(st, c.now, c.who.name, `${c.who.name} 刪除行銷活動紀錄：${cp.name}`, [cp.exp ? '支出那筆沒有刪，要的話到財務頁刪' : '']);
    return '已刪除';
  });
  // 活動成效：活動期間每一天，和「開始前 4 週同一個星期幾」的平均比（天氣、節日也會影響，看趨勢就好）
  L.campEffect = (st, cp, now) => {
    const end = cp.to && cp.to < now.date ? cp.to : L.addDays(now.date, -1);
    const base = {};
    for (let w = 0; w < 7; w += 1) {
      const list = [];
      for (let k = 1; k <= 8 && list.length < 4; k += 1) {
        const d = L.addDays(cp.from, -k);
        if (L.dowOf(d) !== w) continue;
        if (st.sales[d]) list.push(d);
      }
      for (let k = 8; k <= 60 && list.length < 4; k += 1) { const d = L.addDays(cp.from, -k); if (L.dowOf(d) === w && st.sales[d] && !list.includes(d)) list.push(d); }
      base[w] = list.length ? { dates: list, o: sum(list, (d) => st.sales[d].orders) / list.length, r: sum(list, (d) => st.sales[d].rev) / list.length } : null;
    }
    const days = [];
    for (let d = cp.from; d <= end; d = L.addDays(d, 1)) {
      const x = st.sales[d];
      const b = base[L.dowOf(d)];
      if (x && b) days.push({ date: d, o: x.orders, r: x.rev, bo: b.o, br: b.r });
      if (days.length > 120) break;
    }
    const o = sum(days, (x) => x.o);
    const bo = sum(days, (x) => x.bo);
    const r = sum(days, (x) => x.r);
    const br = sum(days, (x) => x.br);
    const M = L.month(st, now);
    const food = M.rev > 0 ? Math.min(0.6, M.food / M.rev) : 0.35;
    const gross = (r - br) * (1 - food);
    const other = (st.camps || []).filter((y) => y !== cp && y.from <= end && (!y.to || y.to >= cp.from));
    return { cp, end, days, n: days.length, o, bo: Math.round(bo), lift: Math.round(o - bo), liftPct: bo ? (o - bo) / bo : 0, r, br: Math.round(br), revLift: Math.round(r - br), revPct: br ? (r - br) / br : 0, food, gross: Math.round(gross), net: Math.round(gross - (cp.cost || 0)), roi: cp.cost > 0 ? gross / cp.cost : null, other, base, running: !cp.to || cp.to >= now.date };
  };
  // 照店裡的資料推薦行銷：哪一天最冷、外送占比、Google 評分、賣得少的菜、雨天、出餐慢的客訴
  L.mktRecs = (st, now) => {
    const out = [];
    const dates = [];
    for (let k = 1; k <= 28; k += 1) { const d = L.addDays(now.date, -k); if (st.sales[d]) dates.push(d); }
    const running = new Set((st.camps || []).filter((x) => !x.to || x.to >= now.date).map((x) => x.mk));
    // 成本也算進去：同樣需要，免費的排前面（免費 ×1、千元內 ×0.85、五千內 ×0.6、要預算 ×0.4）
    const add = (id, mk, title, why, score) => {
      if (running.has(mk)) return;
      const cost = L.mktCost(st, now, mk);
      const alt = L.mktCheaper(st, now, mk).filter((y) => !running.has(y.x.id))[0] || null;
      out.push({ id, mk, title, why, need: score, score: score * L.MKT_K[cost.tier], cost, alt });
    };
    if (dates.length >= 14) {
      const avg = sum(dates, (d) => st.sales[d].orders) / dates.length;
      const byW = OS.WEEK.map((_, w) => { const l = dates.filter((d) => L.dowOf(d) === w); return l.length ? sum(l, (d) => st.sales[d].orders) / l.length : null; });
      const low = byW.map((v, w) => [w, v]).filter(([, v]) => v != null).sort((a, b) => a[1] - b[1]);
      const [w0, v0] = low[0];
      if (v0 < avg * 0.88) add('weekday', w0 >= 5 ? 'lineoa' : 'weekday', `週${OS.WEEK[w0]}最冷：試${w0 >= 5 ? ' LINE 推播' : '平日午餐套餐'}`, [`近 4 週週${OS.WEEK[w0]}平均 ${Math.round(v0)} 單，一週平均 ${Math.round(avg)} 單（少 ${OS.pct(1 - v0 / avg)}）`, `補到平均，每週多 ${Math.round(avg - v0)} 單`], (avg - v0) / avg * 100);
      const rev = sum(dates, (d) => st.sales[d].rev);
      const dl = sum(dates, (d) => (st.sales[d].ch || [])[2] || 0);
      const fee = st.fin && st.fin.deliv != null ? st.fin.deliv : 0.3;
      if (rev && dl / rev > 0.2) add('deliv', 'pickup', `外送占 ${OS.pct(dl / rev)}：把一部分轉成自取`, [`近 4 週外送營收 ${OS.money(dl)}，抽成 ${OS.pct(fee)} 約 ${OS.money(dl * fee)}`, `其中 1 成改成自取 9 折，每 4 週約省 ${OS.money(dl * 0.1 * (fee - 0.1))}`], (dl / rev) * 60);
      const rain = dates.filter((d) => /雨/.test(st.sales[d].note || ''));
      if (rain.length >= 1) {
        const ro = sum(rain, (d) => st.sales[d].orders / (byW[L.dowOf(d)] || avg)) / rain.length;
        if (ro < 0.93) add('rain', 'rain', '下雨天單數掉：雨天外帶／自取優惠', [`近 4 週 ${rain.length} 天下雨，單數是平常同星期的 ${OS.pct(ro)}`, '雨天前一晚推播，看有沒有補回來'], (1 - ro) * 100);
      }
    }
    const R = st.revs && st.revs.list && st.revs.list.length ? st.revs : null;
    if (R) {
      const list = R.list.filter((x) => x.date >= L.addDays(now.date, -90));
      const rating = R.meta && R.meta.rating != null ? R.meta.rating : list.length ? sum(list, (x) => x.stars) / list.length : null;
      if (rating != null && rating < 4.5) add('review', 'review', `Google 評分 ${rating.toFixed(1)}：邀請滿意的客人留評論`, [`近 90 天 ${list.length} 則評論，${list.filter((x) => x.stars <= 2).length} 則 1–2 星`, '滿意的客人多留評論，評分才拉得回來；1–2 星的先回覆處理'], (4.6 - rating) * 40);
    }
    const D = L.dishStats(st, now, 14);
    if (D.days.length >= 5 && D.list.length >= 4) {
      const top = D.list.filter((m) => m.cat !== 'drink')[0];
      add('hero', 'hero', `主打招牌：${top.name}`, [`近 ${D.days.length} 天賣 ${top.qty} 份，占 ${OS.pct(top.share)}，是賣最多的`, '拍出餐短影音、Google 商家放這道的照片'], 12);
      // 菜單分析：好賺但少人點的菜 → 店員推薦（不用錢）
      const X = L.menuMix(st, now);
      const pz = X.has.filter((x) => x.cls === 'puzzle').sort((p, q) => q.margin - p.margin)[0];
      if (pz) add('staffpush', 'staffpush', `店員推薦：${pz.name}（好賺但少人點）`, [`每份賺 ${OS.money(Math.round(pz.margin))}，近 ${X.n} 天每天 ${Math.round(pz.perDay * 10) / 10} 份`, `每天多賣 3 份，一個月約多 ${OS.money(Math.round(pz.margin * 90))}`], 11);
      const cold = D.list.filter((m) => m.share < 0.03 && m.qty >= 0);
      if (cold.length) add('combo', 'combo', `賣得少：${cold.slice(0, 2).map((m) => m.name).join('、')}`, cold.slice(0, 2).map((m) => `${m.name} 近 ${D.days.length} 天 ${m.qty} 份，占 ${OS.pct(m.share, 1)}`).concat(['搭進套餐試 2 週，還是賣不好就下架，省備料和報廢']), 10 + cold.length * 3);
    }
    const slow = (st.cmp || []).filter((x) => x.cat === 'slow' && x.date >= L.addDays(now.date, -30)).length;
    if (slow >= 3) out.forEach((x) => { x.warn = `近 30 天 ${slow} 件出餐慢的客訴：先把尖峰人力補上，再做吸客的活動，不然客人來了等太久反而留負評`; });
    return out.sort((a, b) => b.score - a.score);
  };

  /* ---------- 傳給前端：員工看不到別人的問卷備註、匯入紀錄、行銷花費 ---------- */
  const baseVis = L.visible;
  L.visible = function visible(st, me, ts) {
    const out = baseVis(st, me, ts);
    if (L.rankOf(st, me) < 2) {
      if (out.survey) Object.keys(out.survey).forEach((mon) => { const sv = out.survey[mon]; Object.keys(sv.ans || {}).forEach((sid) => { if (sid !== me) sv.ans[sid] = { d: sv.ans[sid].d, max: sv.ans[sid].max }; }); delete sv.run; });
      out.imports = [];
      out.camps = [];
      out.ing.forEach((i) => { delete i.hab; delete i.adj; delete i.tip; });
    }
    return out;
  };
  /* ---------- 教學：先填哪裡、再填哪裡（照店裡實際的資料打勾） ---------- */
  // 每一步：{ ph, k, title, where, why, done, sub, go: { v, id? }, opt }；ph＝set（第一次設定）、week、day、grow
  L.GUIDE_PH = {
    set: ['第一次：開店設定', '照順序填一次就好，之後有變再改'],
    week: ['每週一次', '問卷 → 排班 → 發布，週四前做完'],
    day: ['每天', '開店到打烊，照「今天」頁的流程按'],
    grow: ['有空的時候：看數字、做行銷', '資料越多越準；行銷先從免費、便宜的開始'],
    me: ['第一次登入', '先把自己的帳號弄好'],
    mine: ['每天、每週', '上班要做的事'],
  };
  L.guide = (st, D) => {
    const out = [];
    const add = (ph, k, title, where, why, done, sub, go, opt) => out.push({ ph, k, title, where, why, done: !!done, sub: sub || '', go: go || null, opt: !!opt });
    const me = D.me;
    const nextMon = L.addDays(D.mon0, 7);
    if (!D.mgr) {
      add('me', 'pin', '改成自己的 PIN', '右上角你的名字 › 改我的 PIN', '店長給的臨時 PIN 店長也知道，改成只有自己知道的 6–8 位數，才不會被代打卡', !me.pinTemp, me.pinTemp ? '還在用預設的 PIN' : '已經是你自己的 PIN', { act: 'pin' });
      add('me', 'notify', '填信箱或綁 LINE', '排班 › 班表寄到信箱、LINE', '班表發布、臨時缺人、上班前提醒都會通知你', me.email || me.line, me.line ? '已綁 LINE' : me.email ? '已填信箱' : '還沒填', { v: 'schedule', id: 'notify' }, true);
      const sv = L.svMon ? L.svOf(st, L.svMon(D.now)) : null;
      const svDone = sv && sv.ans && sv.ans[me.id];
      add('me', 'avail', '填下週可以上班的時間', sv ? '排班 › 下週可上班時間問卷' : '人員 › 可上班時段（店長會幫你登記）', '排班只會排在你可以的時間', svDone || (!sv && st.avail[me.id]), sv ? (svDone ? '問卷已填' : `問卷還沒填・${L.md(sv.due || nextMon)} 截止`) : st.avail[me.id] ? '已登記' : '還沒登記，跟店長說', { v: 'schedule', id: sv ? 'survey' : null });
      const att = D.attToday.filter((a) => a.sid === me.id);
      add('mine', 'clock', '上班打卡 → 任務打勾 → 下班打卡', '今天 › 今天的流程', '打卡算工時和薪資；打勾記錄誰、幾點做完', att.length && D.myTasks.every((t) => t.done), att.length ? `今天 ${att.map((a) => hm(a.in)).join('、')} 打卡・任務 ${D.myTasks.filter((t) => t.done).length}/${D.myTasks.length}` : D.myToday.length ? `今天的班 ${D.myToday.map((x) => `${hm(x.s)}–${hm(x.e)}`).join('、')}` : '今天沒有排班', { v: 'today', id: 'flow' });
      add('mine', 'swap', '要請假、換班', '排班 › 請假／換班', '店長核准時會檢查工時和勞基法，核准了才算', false, '隨時都可以申請', { v: 'schedule' }, true);
      add('mine', 'ask', '不會做、忘記怎麼做', '知識中心 › 問問題', '照店裡的 SOP 回答，查不到會告訴店長補', false, `店裡有 ${st.docs.length} 份 SOP`, { v: 'sop' }, true);
      out.slice(-2).forEach((x) => { x.info = true; });
      return out;
    }
    const crew = L.crew(st);
    const tmp = crew.filter((s) => s.pinTemp).length;
    const salesN = Object.keys(st.sales || {}).length;
    const setLog = (st.log || []).some((x) => /修改門市設定/.test(x.text));
    add('set', 'store', '門市資料', '設定 › 門市', '每日目標、平常一天幾單、每人每小時幾單：預估、人力、叫貨都從這裡開始算', setLog || salesN >= 7, `每日目標 ${OS.money(st.store.target)}・平常 ${st.store.base} 單・每人每小時 ${st.store.capacity} 單`, { v: 'settings' });
    add('set', 'staff', '員工帳號和 PIN', '人員 › 新增員工', '有人才能排班、打卡；每個人用「名字＋PIN」登入', crew.length >= 2, `${crew.length} 位員工${tmp ? `・${tmp} 位還在用預設 PIN（請他們登入後改掉）` : ''}`, { v: 'team' });
    const av = crew.filter((s) => st.avail[s.id]).length;
    const anySv = Object.keys(st.survey || {}).length > 0;
    add('set', 'avail', '每個人可以上班的時段', '人員 › 可上班時段（之後每週用問卷）', 'AI 排班只會排在大家可以的時間', crew.length && (av === crew.length || anySv), anySv ? '已經在用問卷' : `${av}/${crew.length} 位登記了`, { v: 'team' });
    const noCost = st.ing.filter((i) => !(i.cost > 0)).length;
    add('set', 'ing', '食材、單位、進價', '庫存叫貨 › 新增食材，或「匯入」食材清單（Excel）', '配方成本、叫貨建議、庫存都要用到；進價要填才算得出每道菜賺多少', st.ing.length && !noCost, st.ing.length ? `${st.ing.length} 項${noCost ? `・${noCost} 項還沒填進價` : ''}` : '還沒有食材', { v: 'stock' });
    const menu = L.menuOf(st);
    const noRec = menu.filter((m) => !m.rec || !Object.keys(m.rec).length).length;
    add('set', 'menu', '菜單和配方', '庫存叫貨 › 菜單與配方（可以匯入配方表）', '一份用多少食材：有配方才算得出每道菜的成本、毛利和該叫多少貨', menu.length && !noRec, menu.length ? `${menu.length} 道${noRec ? `・${noRec} 道還沒填配方` : ''}` : '還沒有菜單', { v: 'stock', id: 'menu' });
    add('set', 'hist', '匯入以前的日結、每道菜銷售（有的話）', '報表 › 匯入檔案（Excel、CSV 都可以，一次放好幾個檔）', '有 4 週的資料，預估、建議、菜單分析才準；沒有的話，每天做日結也會慢慢累積', salesN >= 7, `已有 ${salesN} 天日結・${Object.keys(st.items || {}).length} 天每道菜銷售`, { v: 'sales', id: 'imports' });
    if (D.rank >= 3) {
      const fx = (st.fin && st.fin.fixed) || [];
      add('set', 'fixed', '固定成本：房租、水電、設備', '財務 › 固定成本', '淨利、損益兩平、活動划不划算都要用到', fx.length, fx.length ? `${fx.length} 項` : '還沒填', { v: 'finance', id: 'fixed' });
    }
    add('set', 'tasks', '每日任務和 SOP，改成你店裡的做法', '設定 › 每日任務、知識中心', '員工的「今天」頁照這些任務打勾，不會的事問知識中心', st.tasks.length && st.docs.length, `${st.tasks.filter((t) => !t.date).length} 項每日任務・${st.docs.length} 份 SOP（先放了範本，可以直接改）`, { v: 'settings' });
    const mail = crew.filter((s) => s.email || s.line).length;
    add('set', 'notify', '班表通知：信箱或 LINE（選填）', '排班 › 班表寄到信箱、LINE（每個人自己填）', '發布班表、臨時缺人會自動通知', mail, `${mail}/${crew.length} 位填了`, { v: 'schedule', id: 'notify' }, true);
    const R = st.revs && st.revs.cfg;
    add('set', 'rev', 'Google 評論（選填）', '評論 › 評論設定', '新評論自動進來，差評變成客訴處理', R && R.place, R && R.place ? '已設定' : '還沒設定', { v: 'rev', id: 'revset' }, true);
    const sv = L.svOf(st, nextMon);
    add('week', 'survey', '發下週可上班時間問卷', '排班 › 下週可上班時間問卷', '大家先填，排出來的班比較少要改', sv, sv ? `已填 ${Object.keys(sv.ans || {}).length}/${crew.length}` : '下週的還沒發', { v: 'schedule', id: 'survey' });
    add('week', 'pub', '一鍵排班 → 檢查 → 發布', '排班 › AI 排班', '依 HR-01，班表每週四公布；發布後會通知每個人', st.pub[nextMon], st.pub[nextMon] ? '下週已發布' : '下週還沒發布', { v: 'schedule' });
    const sent = st.pos.filter((p) => p.st === 'sent');
    const arrived = sent.filter((p) => L.due(p, D.now) <= D.now.min);
    add('day', 'open', '開店：打卡、看今天的任務', '今天 › 今天的流程', '誰沒來、哪個時段缺人，今天頁一眼看得到', D.attToday.length, `在班 ${D.onDuty.length} 人`, { v: 'today', id: 'flow' });
    add('day', 'recv', '到貨驗收入庫', '庫存叫貨 › 等待驗收', '驗收了庫存才會加上去', !arrived.length, arrived.length ? `${arrived.length} 張應該到了` : sent.length ? `${sent.length} 張在途` : '沒有在等的貨', { v: 'stock' });
    const counted = st.counts.some((c) => c.date === D.now.date);
    add('day', 'close', '打烊三步：盤點 → 日結 → 照建議叫貨', '今天 › 今天的流程', '盤點算出實際用量，日結記營收，叫貨照明天的預估', counted && D.closed, `盤點${counted ? '✓' : '還沒做'}・日結${D.closed ? '✓' : '還沒做'}`, { v: 'today', id: 'flow' });
    const itemsN = Object.keys(st.items || {}).length;
    add('grow', 'mix', '看菜單分析：哪道菜賺、哪道要調', '報表 › 菜單分析', '每道菜的成本、毛利、賣幾份，分成四種並給建議', itemsN >= 7 && menu.length && !noRec, itemsN >= 7 ? `有 ${itemsN} 天的每道菜銷售` : '要先有一週的每道菜銷售（匯入或日結時填）', { v: 'sales', id: 'mix' });
    const open = (D.advice || []).filter((x) => !x.mark).length;
    add('grow', 'adv', '看建議，一項一項處理', '建議', '每一項都算好每月影響多少錢、怎麼做', D.advice && !open, open ? `${open} 項還沒處理` : '都處理了', { v: 'advice' });
    const camps = (st.camps || []).length;
    add('grow', 'mkt', '做行銷：先從免費、便宜的開始', '行銷 › 推薦（線上／線下活動）', '每個活動都寫了花什麼錢、大概多少；同樣的目的，先做成本低的', camps, camps ? `做過 ${camps} 個活動` : '還沒做過活動', { v: 'mkt', id: 'mkt' });
    return out;
  };
  // 開店設定還差幾步（今天頁的提醒用）
  L.guideLeft = (st, D) => L.guide(st, D).filter((x) => (x.ph === 'set' || x.ph === 'me') && !x.opt && !x.done);
  const basePrune = L.prune;
  L.prune = (st, now) => {
    basePrune(st, now);
    const cut = L.addDays(now.date, -L.KEEP_DAYS);
    if (st.items) Object.keys(st.items).forEach((d) => { if (d < cut) delete st.items[d]; });
    const d31 = L.addDays(now.date, -31);
    if (st.survey) Object.keys(st.survey).forEach((mon) => { if (mon < d31) delete st.survey[mon]; });
    if (st.camps) st.camps = st.camps.filter((x) => (x.to || now.date) >= L.addDays(now.date, -400));
  };
}(typeof window !== 'undefined' ? window : globalThis));
