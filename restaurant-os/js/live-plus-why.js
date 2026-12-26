/* 數字說明（第二十二輪）：問卷、匯入、每道菜銷售、叫貨建議、行銷活動與推薦。
   用 live-why.js 同一套：怎麼算（帶入真的數字）、從哪些數字來、會影響哪些、為什麼、下一步。 */
(function (root) {
  const OS = root.OS;
  const L = OS.live;
  const Sch = OS.sched;
  const { money, pct, qty, hm, sum } = OS;
  const def = L.whyDef;
  const ref = L.whyRef;
  const name = (st, id) => { const s = L.staffOf(st, id); return s ? s.name : '（已離職）'; };
  const wk = (mon) => `${L.md(mon)}–${L.md(L.addDays(mon, 6))}`;
  const ansText = (a) => a.d.map((x, i) => `週${OS.WEEK[i]} ${OS.availLabel(x)}`).join('、');
  const r1 = (x) => Math.round(x * 10) / 10;
  const per100 = (x, unit) => (x == null ? '—' : qty(r1(x * 100), unit));

  /* ---------- 問卷 ---------- */
  def('svDone', 2, (st, D, a) => {
    const k = L.svStat(st, D.now, a);
    if (!k) return null;
    const sv = k.sv;
    return {
      title: `${wk(a)} 可上班時間問卷`,
      value: `已填 ${k.done.length}/${k.crew.length} 人`,
      calc: [`${L.dayLabel(sv.at.date)} ${hm(sv.at.t)} ${name(st, sv.by)}發出，${L.dayLabel(sv.due)} 截止`,
        `要填的人：會排班的同事 ${k.crew.length} 位（發問卷的人自己不用填）`,
        `已填 ${k.done.length} 位：${k.done.map((s) => `${s.name}（${L.md(sv.ans[s.id].at.date)} ${hm(sv.ans[s.id].at.t)}）`).join('、') || '還沒有'}`,
        `還沒填 ${k.left.length} 位：${k.left.map((s) => s.name).join('、') || '沒有'}${k.left.length ? '，排班時照他們平常登記的時段' : ''}`,
        sv.rems && sv.rems.length ? `店長提醒過 ${sv.rems.length} 次（最近 ${L.md(sv.rems[sv.rems.length - 1].date)} ${hm(sv.rems[sv.rems.length - 1].t)}）` : '',
        sv.rem ? `截止那天 ${hm(sv.rem.t)} 系統提醒了 ${sv.rem.n} 位` : `截止那天 10:00 系統會提醒還沒填的人`].filter(Boolean),
      from: k.done.map((s) => ref('svAns', `${a}|${s.id}`, `${s.name}填的`, '')),
      to: [ref('svRun', a, '照問卷排班', sv.run ? `${sv.run.n} 個班` : '還沒排'), ref('wkSlots', 1, '下週時段足夠', ''), ...(k.clash.length ? [ref('svClash', a, '和已排的班衝突', `${k.clash.length} 個`)] : [])],
      why: ['先問大家下週能上的時間再排，比排好再一個一個喬時間省事；填的時段和「這週最多幾小時」都會變成排班的規則（勞基法照樣檢查）。',
        `截止那天晚上（${L.CRON_H}:00 的排程）下週如果還沒排，系統會照問卷排好草稿，還缺人的時段通知店長。`],
      todo: [k.left.length && k.open ? { text: `提醒沒填的（${k.left.length}）`, act: 'svRemind', id: a, rank: 2 } : null, k.open && !(st.pub || {})[a] ? { text: '照問卷排班', act: 'svRun', id: a, rank: 2 } : null].filter(Boolean),
    };
  });
  def('svAns', 1, (st, D, a) => {
    const [mon, sid] = String(a).split('|');
    const sv = L.svOf(st, mon);
    const x = sv && sv.ans[sid];
    if (!x) return null;
    if (!D.mgr && sid !== D.me.id) return null;
    const base = (st.avail[sid] || []).map((c) => c || 'all');
    const diff = x.d.map((c, i) => (c !== (base[i] || 'all') ? `週${OS.WEEK[i]}：平常「${OS.availLabel(base[i] || 'all')}」→ 這週「${OS.availLabel(c)}」` : '')).filter(Boolean);
    return {
      title: `${name(st, sid)}：${wk(mon)} 可以上班的時間`,
      value: x.max ? `最多 ${x.max} 小時` : '時數不限',
      calc: [ansText(x), x.max ? `這週最多 ${x.max} 小時：排班不會超過` : '沒有填最多幾小時：照平常的工時上限', x.want > 0 ? `這週想多排一點：排班時每小時多加 ${OS.sched.WANT_PTS} 分（和全職補滿工時一樣重），同樣補得到缺口時先排` : x.want < 0 ? `這週想少排一點：${x.max ? '照填的最多時數' : `工時上限抓平常的 ${Math.round(OS.sched.LESS * 100)}%`}，同樣補得到缺口時後排` : '', x.note ? `備註：${x.note}` : '',
        `${L.dayLabel(x.at.date)} ${hm(x.at.t)} 填的${x.by ? `（${name(st, x.by)}代填）` : ''}`, ...(diff.length ? diff : ['和平常登記的一樣'])].filter(Boolean),
      from: [],
      to: [ref('svDone', mon, '問卷進度', ''), ref('svRun', mon, '照問卷排班', '')],
      why: ['只能早＝15:00 前下班；只能晚＝14:00 後上班；自訂時間＝班要整個落在裡面。', '只改這一週，不會動到平常登記的時段。'],
      todo: sid === D.me.id && mon > D.now.date ? [{ text: '修改', act: 'svFillOpen', id: mon, rank: 1 }] : [],
    };
  });
  def('svMe', 1, (st, D, a) => {
    const sv = L.svOf(st, a);
    if (!sv) return null;
    const mine = sv.ans[D.me.id];
    return {
      title: `${wk(a)} 可上班時間問卷`,
      value: mine ? '已填' : '還沒填',
      calc: [`${name(st, sv.by)}在 ${L.dayLabel(sv.at.date)} 發的，${L.dayLabel(sv.due)} 截止`, mine ? ansText(mine) : '每天選：全天、只能早、只能晚、不行，或自訂幾點到幾點', '沒填的話，照你平常登記的可上班時段排'],
      from: [],
      to: [],
      why: ['店長照大家填的時間排班，排好會通知你確認。', '填了之後到截止前都可以改；之後要改請直接跟店長說。'],
      todo: a > D.now.date ? [{ text: mine ? '修改' : '填問卷', act: 'svFillOpen', id: a, rank: 1 }] : [],
    };
  });
  def('svRun', 2, (st, D, a) => {
    const sv = L.svOf(st, a);
    if (!sv) return null;
    const r = sv.run;
    if (!r) {
      return {
        title: `照問卷排班：${wk(a)}`, value: '還沒排',
        calc: ['按「照問卷排班」：問卷填的時段和時數優先，沒填的照平常登記的時段', sv.skip ? `截止那天的排程沒有自動排：${sv.skip.why}` : `截止那天（${L.dayLabel(sv.due)}）晚上，下週還沒排的話系統會自動排`],
        from: [ref('svDone', a, '問卷進度', '')], to: [], why: ['排出來是草稿，員工看不到；確認後再發布。'],
        todo: a > D.now.date && !(st.pub || {})[a] ? [{ text: '照問卷排班', act: 'svRun', id: a, rank: 2 }] : [],
      };
    }
    const byDay = {};
    r.short.forEach(([d, h, n]) => { (byDay[d] = byDay[d] || []).push(`${h}:00 缺 ${n}`); });
    return {
      title: `照問卷排班：${wk(a)}`,
      value: r.short.length ? `還缺 ${r.short.length} 個時段` : '每個時段都夠',
      calc: [`${L.dayLabel(r.date)} ${hm(r.t)} ${r.sys ? '系統（截止那天的排程）' : r.by}排的`, `問卷 ${r.ans}/${r.of || r.ans + r.left.length} 人填了${r.left.length ? `；沒填：${r.left.map((x) => name(st, x)).join('、')}（照平常登記的時段）` : ''}`,
        `排了 ${r.n} 個班、${r.hours} 小時`, ...(r.short.length ? Object.keys(byDay).map((d) => `週${OS.WEEK[d]}：${byDay[d].join('、')}`) : ['每個小時排的人數都夠']),
        r.short.length ? `缺的人次合計 ${r.shortH}` : '', r.bad ? `勞基法違規 ${r.bad} 項，發布前要調整` : '勞基法沒有違規'].filter(Boolean),
      from: [ref('svDone', a, '問卷進度', ''), ref('fc', a, `${L.md(a)} 預估`, '')],
      to: [ref('wkSlots', 1, '下週時段足夠', ''), ref('wkCost', 1, '下週人力成本', '')],
      why: [r.short.length ? '缺人代表那些時段能上班的人不夠：可以請員工放寬時段、問備用人力，或招一位那個時段的兼職。' : '問卷的時段夠用，確認班表沒問題就可以發布。', '缺人的時段已經通知店長；之後改了班表，這裡的數字是當時排的結果。'],
      todo: [{ text: '看下週排班', act: 'svWeek', id: '1', rank: 2 }],
    };
  });
  def('svClash', 2, (st, D, a) => {
    const k = L.svStat(st, D.now, a);
    if (!k) return null;
    return {
      title: `已排的班和問卷衝突：${wk(a)}`,
      value: `${k.clash.length} 個班`,
      calc: k.clash.length ? k.clash.map((x) => `${name(st, x.sid)} ${L.dayLabel(x.date)} ${hm(x.s)}–${hm(x.e)}：問卷填「${OS.availLabel(k.sv.ans[x.sid].d[L.dowOf(x.date)])}」`) : ['沒有衝突'],
      from: [ref('svDone', a, '問卷進度', '')],
      to: [ref('wkLaw', 1, '下週勞基法檢查', '')],
      why: ['班排在問卷填的時間以外，員工很可能來不了：改時間、換人，或先問本人。'],
      todo: [{ text: '看下週排班', act: 'svWeek', id: '1', rank: 2 }],
    };
  });

  /* ---------- 匯入 ---------- */
  def('imp', 2, (st, D, a) => {
    const x = (st.imports || []).find((y) => y.id === a);
    if (!x) return null;
    const kind = L.IMP[x.kind].name;
    const to = { shifts: [ref('wkSlots', 1, '下週時段足夠', '')], days: [ref('mRev', '', '本月營收', ''), ref('fc', D.now.date, '今日預估', '')], sales: [ref('dishAll', '', '每道菜銷售', '')], recipes: [ref('dishAll', '', '每道菜銷售', '')], counts: [ref('lastCount', '', '上次盤點', '')] }[x.kind];
    return {
      title: `匯入${kind}${x.file ? `：${x.file}` : ''}`,
      value: x.undone ? '已復原' : `${x.n} 列`,
      calc: [`${L.dayLabel(x.date)} ${hm(x.t)} ${name(st, x.by)}匯入`, x.sum, `匯入 ${x.n} 列${x.skip ? `，略過 ${x.skip} 列` : ''}`, ...(x.why || []).map(([w, n]) => `略過：${w} ${n} 列`),
        x.unknown && x.unknown.length ? `對不到的名字：${x.unknown.join('、')}（先在員工／食材新增，再匯入一次）` : '', x.add && x.add.length ? `菜單新增：${x.add.join('、')}（配方還要補）` : '',
        x.undone ? `${L.dayLabel(x.undone.date)} ${hm(x.undone.t)} ${name(st, x.undone.by)}復原，拿掉 ${x.undone.n} 筆` : ''].filter(Boolean),
      from: [],
      to,
      why: ['表頭照常見的寫法自動對欄位（POS 匯出的報表、自己用 Excel 做的都可以）；每一列都檢查過才匯入，看不懂的列不會進來。', '匯錯了可以按「復原」，資料回到匯入前。'],
      todo: x.undo && !x.undone ? [{ text: '復原這次匯入', act: 'impUndo', id: x.id, rank: 2 }] : [],
    };
  });

  /* ---------- 每道菜銷售 ---------- */
  def('dishAll', 1, (st, D) => {
    const X = L.dishStats(st, D.now, 7);
    return {
      title: `每道菜銷售（近 ${X.n} 天）`,
      value: `${X.all} 份`,
      calc: X.days.length ? [`有每道菜資料的日子：${X.days.slice().reverse().map((d) => L.md(d)).join('、')}（${X.days.length} 天）`, ...X.list.filter((m) => m.qty).map((m) => `${m.name}：${m.qty} 份（${pct(m.share)}）`), `合計 ${X.all} 份`]
        : ['還沒有每道菜的銷售：打烊後從 POS 匯出「商品銷售報表」，拖進「報表」頁匯入'],
      from: (st.imports || []).filter((x) => x.kind === 'sales').slice(0, 3).map((x) => ref('imp', x.id, `匯入 ${L.md(x.date)}`, '')),
      to: X.list.slice(0, 4).map((m) => ref('dish', m.id, m.name, `${m.qty} 份`)),
      why: ['知道每道菜賣幾份，乘上配方就是「照銷售算的食材用量」，可以和盤點的實際用量比，看出份量和報廢；也能看出招牌菜和賣不好的菜。'],
      todo: [],
    };
  });
  def('dish', 1, (st, D, a) => {
    const X = L.dishStats(st, D.now, 7);
    const m = X.list.find((x) => x.id === a);
    if (!m) return null;
    const rec = Object.entries(m.rec || {});
    return {
      title: `${m.name}（近 ${X.n} 天）`,
      value: `${m.qty} 份`,
      calc: [`${X.days.length} 天共 ${m.qty} 份，每天平均 ${r1(m.perDay)} 份`, `占全部 ${X.all} 份的 ${pct(m.share, 1)}`,
        m.chg != null ? `前 ${X.prevDays.length} 天每天平均 ${r1(m.prev / X.prevDays.length)} 份 → ${m.chg >= 0 ? '多' : '少'} ${pct(Math.abs(m.chg))}` : '前一段時間沒有資料可以比',
        rec.length ? `配方（一份）：${rec.map(([iid, q]) => { const i = st.ing.find((y) => y.id === iid); return i ? `${i.name} ${q} ${i.unit}` : ''; }).filter(Boolean).join('、')}` : '還沒有配方：到「庫存叫貨」的菜單與配方補上，叫貨建議才算得到這道菜',
        D.mgr ? `售價 ${money(m.price)}` : ''].filter(Boolean),
      from: [ref('dishAll', '', '每道菜銷售', `${X.all} 份`)],
      to: rec.map(([iid]) => { const i = st.ing.find((y) => y.id === iid); return i ? ref('plan', iid, `${i.name}叫貨建議`, '') : null; }).filter(Boolean),
      why: [m.share >= 0.15 ? '賣最多的幾道之一：備料、叫貨要先顧好這道的食材。' : m.share < 0.03 ? '占比很低：可以搭進套餐試試，還是賣不好就考慮下架，省備料和報廢。' : '一般的份數。', '配方乘上份數，就是這道菜吃掉的食材；全部加起來和盤點比，差很多代表份量或報廢有問題。'],
      todo: D.mgr ? [{ text: '改配方', act: 'menuOpen', id: m.id, rank: 2 }] : [],
    };
  });

  /* ---------- 菜單分析（第二十三輪） ---------- */
  const mixOf = (st, D) => L.menuMix(st, D.now);
  const m1 = (v) => `NT$${(Math.round(v * 10) / 10).toLocaleString('en-US')}`; // 小數一位：每份成本常常是幾塊幾毛
  const costLines = (x) => (x.c ? x.c.parts.map((p) => `${p.name} ${p.q} ${p.unit} × ${money(p.price)}／${p.unit} ＝ ${m1(p.cost)}`) : []);
  def('mix', 2, (st, D, a) => {
    const X = mixOf(st, D);
    const x = X.list.find((y) => y.id === a);
    if (!x) return null;
    const g = X.cats[x.cat];
    const C = x.cls ? L.MIX[x.cls] : null;
    return {
      title: `${x.name}：賣幾份 × 每份賺多少`,
      value: x.c ? `每份賺 ${money(Math.round(x.margin))}` : '還沒有配方',
      calc: x.c ? [
        '每份成本＝配方每項用量 × 食材單價（叫貨的價格）：', ...costLines(x),
        `合計 ${m1(x.cost)}；售價 ${money(x.price)} − 成本 ＝ 每份賺 ${money(Math.round(x.margin))}（${pct(x.rate)}）`,
        `近 ${X.n} 天賣 ${x.qty} 份（每天 ${r1(x.perDay)} 份），占${g.name} ${pct(x.share || 0, 1)}`,
        `近 ${X.n} 天這道菜賺 ${money(Math.round(x.profit))}（每份賺的 × 份數，還沒扣人力、房租）`,
        C ? `${g.name}共 ${g.n} 道：賣得多＝占比 ≥ ${pct(g.pop, 1)}（平均 ${pct(1 / g.n, 1)} 的 70%）、賺得多＝每份 ≥ ${money(Math.round(g.avgM))}（照份數加權的平均）→ ${C.name}（${C.desc}）` : `${g.name}只有 ${g.n} 道有賣、有配方，不分類`,
      ] : ['這道菜還沒有配方，算不出每份成本；到「庫存叫貨」的菜單與配方補上', `近 ${X.n} 天賣 ${x.qty} 份、售價 ${money(x.price)}`],
      from: [ref('dish', x.id, `${x.name}銷售`, ''), ...(x.c ? x.c.parts.map((p) => ref('plan', p.iid, `${p.name}叫貨建議`, '')) : [])],
      to: [ref('mixAll', '', '照配方算的食材成本率', ''), ...(x.cls ? [ref('mixCls', x.cat, `${g.name}怎麼分`, '')] : [])],
      why: [C ? `${C.name}：${C.todo}` : '有配方、有每道菜銷售，才算得出每份賺多少。',
        '食材單價用叫貨的價格；價格變了到「庫存叫貨」改食材的單價，這裡會跟著重算。'],
      todo: [{ text: x.c ? '改配方或售價' : '補配方', act: 'menuOpen', id: x.id, rank: 2 }],
    };
  });
  def('mixAll', 2, (st, D) => {
    const X = mixOf(st, D);
    if (!X.has.length) return null;
    const top = X.has.slice().sort((p, q) => q.cost * q.qty - p.cost * p.qty).slice(0, 5);
    return {
      title: `照配方算的食材成本率（近 ${X.n} 天）`,
      value: pct(X.rate, 1),
      calc: [`每道菜：份數 × 每份成本，加起來 ＝ ${money(Math.round(X.cost))}`,
        ...top.map((x) => `${x.name} ${x.qty.toLocaleString('en-US')} 份 × ${m1(x.cost)} ＝ ${money(Math.round(x.cost * x.qty))}`), X.has.length > 5 ? `…共 ${X.has.length} 道` : '',
        `每道菜：份數 × 售價，加起來 ＝ ${money(X.rev)}`,
        `${money(Math.round(X.cost))} ÷ ${money(X.rev)} ＝ ${pct(X.rate, 1)}`,
        X.actual != null ? `財務頁本月實際食材成本率（叫貨＋臨時採購 ÷ 營收）${pct(X.actual, 1)}，${X.actual > X.rate ? `多 ${r1((X.actual - X.rate) * 100)} 個百分點` : '沒有比較高'}` : '',
        X.noRec.length ? `沒配方、沒算進來：${X.noRec.map((x) => x.name).join('、')}` : ''].filter(Boolean),
      from: [ref('dishAll', '', '每道菜銷售', ''), ...(X.actual != null ? [ref('mFood', '', '本月食材成本', '')] : [])],
      to: [],
      why: ['照配方算的是「理想上」該花多少食材；實際（叫貨的金額）比它高很多，代表份量給太多、報廢、或叫了還沒用完。',
        '實際是用本月叫貨的金額算，月初庫存變化大時會不準，看趨勢就好；每項食材的差異在叫貨建議的「差異」欄。'],
      todo: [],
    };
  });
  def('mixCls', 2, (st, D, a) => {
    const X = mixOf(st, D);
    const g = X.cats[a];
    if (!g || !g.ok) return null;
    return {
      title: `${g.name}怎麼分（近 ${X.n} 天）`,
      value: `${g.n} 道`,
      calc: [`${g.name} ${g.n} 道共賣 ${g.qty} 份；平均每道占 ${pct(1 / g.n, 1)}，70% 是 ${pct(g.pop, 1)} → 占比到這裡算「賣得多」`,
        `每份平均賺 ${money(Math.round(g.avgM))}（每道每份賺的 × 份數加起來 ÷ 總份數）→ 到這裡算「賺得多」`,
        ...g.list.map((x) => `${x.name}：占 ${pct(x.share, 1)}、每份賺 ${money(Math.round(x.margin))} → ${L.MIX[x.cls].name}`)],
      from: g.list.slice(0, 4).map((x) => ref('mix', x.id, x.name, '')),
      to: [],
      why: ['主餐、小菜、飲料分開比：飲料一杯本來就賺得少、點的人多，和主餐一起比會不公平。',
        '「賣得多」用平均占比的 70% 當門檻，是菜單分析常用的做法：每道都一樣多的話，每道都算賣得多。'],
      todo: [],
    };
  });
  def('mixIdea', 2, (st, D, a) => {
    const X = mixOf(st, D);
    const d = X.ideas.find((y) => y.x.id === a);
    if (!d) return null;
    const { x } = d;
    return {
      title: d.kind === 'up' ? `${x.name}：每份漲 10 元` : `${x.name}：每天多賣 3 份`,
      value: `一個月約多 ${money(d.amt)}`,
      calc: d.kind === 'up'
        ? [`近 ${X.n} 天每天 ${r1(x.perDay)} 份 × 30 天 × 10 元 ＝ ${money(d.amt)}`, `售價 ${money(x.price)} → ${money(x.price + 10)}，每份賺 ${money(Math.round(x.margin))} → ${money(Math.round(x.margin + 10))}`]
        : [`每份賺 ${money(Math.round(x.margin))} × 每天多 3 份 × 30 天 ＝ ${money(d.amt)}`, `現在每天 ${r1(x.perDay)} 份`],
      from: [ref('mix', x.id, x.name, '')],
      to: [],
      why: [d.kind === 'up' ? '賣得好代表客人接受度高，小漲價通常影響不大；這是份數不變的估計，客人如果變少就要打折扣，先試兩週看每天份數。' : '這道每份賺得多，點的人多一點就很有感；請店員推薦、放菜單前面，兩週後看每天份數有沒有變多。'],
      todo: [{ text: '改售價或配方', act: 'menuOpen', id: x.id, rank: 2 }],
    };
  });

  /* ---------- 叫貨建議 ---------- */
  const planOf = (st, D, iid) => L.orderPlan(st, D.now).find((p) => p.iid === iid);
  def('plan', 2, (st, D, a) => {
    const p = planOf(st, D, a);
    if (!p) return null;
    const u = p.unit;
    const days = p.days.map((d, j) => `${L.md(d)} ${p.fc[j]} 單`).join('、');
    const rateLine = p.by === 'count' ? `每單實際用量：近 ${p.cnt.n} 次盤點用掉 ${qty(r1(p.cnt.use), u)} ÷ 那幾天 ${p.cnt.orders} 單 ＝ 每 100 單 ${per100(p.cnt.per, u)}`
      : p.by === 'sales' ? `每單用量（照銷售算）：近 ${p.sal.n} 天每道菜份數 × 配方 ＝ ${qty(r1(p.sal.use), u)} ÷ ${p.sal.orders} 單 ＝ 每 100 單 ${per100(p.sal.per, u)}（還沒有足夠的盤點）`
        : '還沒有盤點和每道菜的銷售，先照「補到標準量」';
    const calc = p.by === 'par'
      ? [rateLine, `標準量 ${qty(p.i.par, u)} − 庫存 ${qty(p.stock, u)} − 在途 ${qty(p.inQty, u)} ＝ ${qty(r1(p.need), u)}`]
      : [rateLine, `要撐 ${p.cover} 天（${(p.i.lead || 0) >= 720 ? '隔天才到的食材多撐一天' : '下次到貨前'}）：${days}，共 ${p.fcN} 單`,
        `會用掉 ${per100(p.rate, u)} ÷ 100 × ${p.fcN} 單 ＝ ${qty(r1(p.use), u)}`,
        `＋ 安全量 ${qty(p.i.safety, u)} − 庫存 ${qty(p.stock, u)} − 在途 ${qty(p.inQty, u)} ＝ ${qty(r1(p.need), u)}`];
    if (p.kBy === 'set') calc.push(`老手調整：固定${p.i.adj >= 0 ? '多' : '少'}叫 ${Math.abs(p.i.adj)}% → × ${p.k.toFixed(2)}`);
    else if (p.kBy === 'hab') calc.push(`老手的習慣：過去 ${p.i.hab.length} 次實際叫的是建議的 ${p.i.hab.map((x) => x.toFixed(2)).join('、')} 倍，取中間值 × ${p.k.toFixed(2)}`);
    calc.push(p.need <= 0 ? '庫存加在途已經夠，這次不用叫' : `照叫貨單位 ${p.step} ${u} 進位 ＝ 建議叫 ${qty(p.sug, u)}${p.sug ? `（約 ${money(p.cost)}）` : ''}`);
    if (p.left != null) calc.push(`現在庫存＋在途大約可以撐 ${r1(p.left)} 天`);
    return {
      title: `${p.name}叫貨建議`,
      value: p.sug ? `叫 ${qty(p.sug, u)}` : '不用叫',
      calc,
      from: [ref('fc', p.days[0], `${L.md(p.days[0])} 預估`, `${p.fc[0]} 單`), ref('ing', p.iid, `${p.name}庫存`, qty(p.stock, u)), ...(p.gap != null ? [ref('planGap', p.iid, '實際和照銷售算的差異', pct(p.gap))] : [])],
      to: [ref('inbound', '', '叫貨在途', ''), ref('mFood', '', '本月食材成本', '')],
      why: ['比「補到標準量」多看了接下來幾天的預估單量：週末前會多叫、平日少叫，比較不會缺貨也不會放到壞。',
        '每單用量用盤點的實際用量（含損耗），算出來比較不會不夠；照銷售算的理論用量拿來對照份量和報廢。',
        p.i.tip ? `老手備註：${p.i.tip}` : '老手的經驗（多叫／少叫幾 %、為什麼）可以記在「叫貨經驗」，之後的建議都會照這個調整。'],
      todo: [{ text: '記叫貨經驗', act: 'tipOpen', id: p.iid, rank: 2 }],
    };
  });
  def('planGap', 2, (st, D, a) => {
    const p = planOf(st, D, a);
    if (!p || p.gap == null) return null;
    const u = p.unit;
    const top = (st.menu || []).filter((m) => m.rec && m.rec[a]).map((m) => m.name);
    return {
      title: `${p.name}：實際用量和照銷售算的差多少`,
      value: `${p.gap >= 0 ? '多' : '少'} ${pct(Math.abs(p.gap))}`,
      calc: [`實際（盤點）：每 100 單 ${per100(p.cnt.per, u)}（${p.cnt.n} 次盤點）`, `照銷售算（份數 × 配方）：每 100 單 ${per100(p.sal.per, u)}（${p.sal.n} 天）`,
        `${per100(p.cnt.per, u)} ÷ ${per100(p.sal.per, u)} − 1 ＝ ${p.gap >= 0 ? '+' : ''}${pct(p.gap, 1)}`, `用到這項食材的菜：${top.join('、') || '還沒有配方'}`],
      from: [ref('plan', a, `${p.name}叫貨建議`, ''), ref('dishAll', '', '每道菜銷售', '')],
      to: [ref('mFood', '', '本月食材成本', '')],
      why: [p.gap > L.GAP_WARN ? `實際比理論多 ${pct(p.gap)}：可能份量給太多、報廢、員工餐，或配方寫少了。抽幾碗秤一下份量最快。` : p.gap < -L.GAP_WARN ? '實際比理論少很多：可能配方寫多了、有盤點漏記，或有到貨沒驗收。' : '差不多，份量和配方大致對得上。',
        `差 ${pct(L.GAP_WARN)} 以上才提醒：一般損耗（切修、試味）本來就會多一點。`],
      todo: [{ text: '看菜單與配方', act: 'menuGo', id: 'menu', rank: 2 }],
    };
  });

  /* ---------- 行銷 ---------- */
  def('camp', 2, (st, D, a) => {
    const cp = L.campOf(st, a);
    if (!cp) return null;
    const E = L.campEffect(st, cp, D.now);
    const mk = L.mktOf(cp.mk);
    const sign = (x) => (x >= 0 ? '+' : '');
    return {
      title: `活動成效：${cp.name}`,
      value: E.n ? `單數 ${sign(E.lift)}${pct(E.liftPct, 1)}` : '還算不出來',
      calc: E.n ? [`${L.md(cp.from)}–${cp.to ? L.md(cp.to) : '進行中'}，有日結的 ${E.n} 天（到 ${L.md(E.end)}）`,
        '每一天和「開始前 4 週的同一個星期幾」平均比：',
        ...E.days.slice(0, 7).map((x) => `${L.dayLabel(x.date)}：${x.o} 單（平常 ${Math.round(x.bo)}）`), E.days.length > 7 ? `…共 ${E.days.length} 天` : '',
        `單數 ${E.o} − 平常 ${E.bo} ＝ ${sign(E.lift)}${E.lift} 單（${sign(E.liftPct)}${pct(E.liftPct, 1)}）`,
        `營收 ${money(E.r)} − 平常 ${money(E.br)} ＝ ${sign(E.revLift)}${money(E.revLift)}`,
        `多出來的毛利 ≈ ${money(E.revLift)} × (1 − 食材成本率 ${pct(E.food)}) ＝ ${money(E.gross)}`,
        `− 花費 ${money(cp.cost || 0)} ＝ ${E.net >= 0 ? '賺' : '虧'} ${money(Math.abs(E.net))}`,
        E.roi != null ? `每花 1 元多賺 ${E.roi.toFixed(1)} 元（多出來的毛利 ${money(E.gross)} ÷ 花費 ${money(cp.cost)}）${E.roi < 1 ? '：還沒回本' : ''}` : ''].filter(Boolean)
        : [`${L.md(cp.from)} 開始，還沒有活動期間的日結`, '有日結之後，每天和開始前 4 週的同一個星期幾比'],
      from: E.days.slice(0, 3).map((x) => ref('sale', x.date, `${L.md(x.date)} 日結`, `${x.o} 單`)),
      to: [ref('mRev', '', '本月營收', '')],
      why: ['只看「同一個星期幾」是因為週末和平日差很多；天氣、節日、同時進行的其他活動也會影響，看趨勢就好，不要只看一兩天。',
        E.other.length ? `同一段時間還有：${E.other.map((x) => x.name).join('、')}，成效會混在一起。` : '同一段時間沒有其他活動。',
        mk ? `看的數字：${mk.kpi}` : ''].filter(Boolean),
      todo: E.running && cp.to == null ? [{ text: '結束這個活動', act: 'campEnd', id: cp.id, rank: 2 }] : [],
    };
  });
  def('mktCost', 2, (st, D, a) => {
    const x = L.mktOf(a);
    if (!x) return null;
    const c = L.mktCost(st, D.now, x);
    const ch = L.mktCheaper(st, D.now, x.id);
    return {
      title: `${x.name}：要花多少`,
      value: c.text,
      calc: [`花的是：${c.kindName}`, c.what, x.stamp ? (() => { const M = L.month(st, D.now); const o = M.days.length ? Math.round((M.orders / M.days.length) * 30) : 0; const h = L.stampBowl(st); return `每月約 ${o.toLocaleString('en-US')} 單 × 參加 ${pct(x.stamp[0])}–${pct(x.stamp[1])} ÷ 8 點 × 送的${h.name}食材 ${money(Math.round(h.cost))} ＝ ${money(c.lo)}–${money(c.hi)}`; })() : `${c.once ? '一次的花費' : '每月大約'}：${c.hi ? `${money(c.lo)}–${money(c.hi)}` : '不用錢'}（一般小店的估計，實際照你填的花費算成效）`,
        `成本等級：${c.tierName}（免費／千元內／五千內／要預算）`,
        ch.length ? `同樣是要「${L.MKT_GOAL[x.goal]}」，更便宜的：${ch.slice(0, 3).map((y) => `${y.x.name}（${y.c.text}）`).join('、')}` : `同樣是要「${L.MKT_GOAL[x.goal]}」，沒有更便宜的了`].filter(Boolean),
      from: x.stamp ? [ref('mRev', '', '本月營收', '')] : [],
      to: [],
      why: ['先做成本低的：免費的做 2 週看單數有沒有變多，有效再花錢加碼；一次只開一個，才看得出是哪個有效。', `看成效：${x.kpi}`],
      todo: [{ text: '開始這個活動', act: 'campOpen', id: x.id, rank: 2 }],
    };
  });
  def('mktRecAll', 2, (st, D) => {
    const R = L.mktRecs(st, D.now);
    return {
      title: '行銷推薦',
      value: `${R.length} 個`,
      calc: R.length ? R.map((x) => `${x.title}：需要 ${r1(x.need)} 分 × ${L.MKT_K[x.cost.tier]}（${x.cost.tierName}）＝ ${r1(x.score)} 分`) : ['資料還不夠（要 2 週以上的日結），或推薦的活動都在進行中'],
      from: [ref('mRev', '', '本月營收', ''), ref('dishAll', '', '每道菜銷售', '')],
      to: [],
      why: ['照近 4 週的日結（最冷的星期幾、外送占比、下雨天）、每道菜銷售和菜單分析、Google 評分找出可以做的活動；成本越低排越前面。'],
      todo: [],
    };
  });
  def('guide', 1, (st, D) => {
    const all = L.guide(st, D);
    const ph = D.mgr ? 'set' : 'me';
    const list = all.filter((x) => x.ph === ph);
    const req = list.filter((x) => !x.opt);
    const done = req.filter((x) => x.done).length;
    const next = req.find((x) => !x.done);
    return {
      title: D.mgr ? '開店設定進度' : '第一次登入',
      value: `${done}/${req.length} 步`,
      calc: list.map((x) => `${x.done ? '✓' : '○'} ${x.title}${x.opt ? '（選填，不算）' : ''}：${x.sub}`),
      from: [],
      to: [],
      why: [D.mgr ? '照店裡實際的資料判斷：有 2 位以上員工、每個人登記了可上班時段（或用問卷）、每項食材都有進價、每道菜都有配方、有 7 天以上的日結……就算做好。前面的資料後面會用到，所以照順序填最快。' : '用的是預設 PIN、還沒填下週問卷，系統都看得出來；做好了會自動打勾。'],
      todo: next ? [`下一步：${next.title}（${next.where}）`] : ['都做好了：每天照「今天」頁的流程做就好'],
    };
  });
  def('mktSpent', 2, (st, D) => {
    const pre = D.now.date.slice(0, 7);
    const list = (st.camps || []).filter((x) => x.from.slice(0, 7) === pre);
    const M = L.month(st, D.now);
    const spent = sum(list, (x) => x.cost || 0);
    return {
      title: '本月行銷花費',
      value: money(spent),
      calc: [...list.map((x) => `${x.name}（${L.md(x.from)} 開始）：${money(x.cost || 0)}`), `合計 ${money(spent)} ÷ 本月營收 ${money(M.rev)} ＝ ${pct(M.rev ? spent / M.rev : 0, 1)}`],
      from: [ref('mRev', '', '本月營收', '')],
      to: [ref('expCat', 'mkt', '本月行銷廣告支出', '')],
      why: ['算本月開始的活動填的花費；有勾「記到支出」的會在財務頁的行銷廣告。小店的行銷花費一般抓營收的 1–3%，先用免費的做出成效再加。'],
      todo: [],
    };
  });
  def('mktRec', 2, (st, D, a) => {
    const x = L.mktRecs(st, D.now).find((y) => y.id === a);
    if (!x) return null;
    const mk = L.mktOf(x.mk);
    return {
      title: `行銷建議：${x.title}`,
      value: mk ? mk.name : '',
      calc: [...x.why, ...(mk ? [`做法：${mk.how.join('；')}`, `成本：${x.cost.text}（${mk.costWhat}）`, x.alt ? `同樣是要「${L.MKT_GOAL[mk.goal]}」，更便宜的：${x.alt.x.name}（${x.alt.c.text}）` : '', `排序：需要的程度 ${r1(x.need)} 分 × 成本係數 ${L.MKT_K[x.cost.tier]}（${x.cost.tierName}）＝ ${r1(x.score)} 分`, `看成效：${mk.kpi}（開始後記錄活動，系統會跟開始前比）`].filter(Boolean) : [])],
      from: [ref('mRev', '', '本月營收', ''), ...(x.mk === 'hero' || x.mk === 'combo' ? [ref('dishAll', '', '每道菜銷售', '')] : []), ...(x.mk === 'review' && D.rev ? [ref('revRating', '', 'Google 評分', '')] : [])],
      to: [],
      why: [x.warn || '照這家店近 4 週的日結、每道菜銷售、Google 評論算出來的；正在進行的同一種活動不會再推薦。', '成本越低排越前面（免費 ×1、千元內 ×0.85、五千內 ×0.6、要預算 ×0.4）：先做便宜的，有效再加碼。'],
      todo: [{ text: '開始這個活動', act: 'campOpen', id: x.mk, rank: 2 }],
    };
  });
}(typeof window !== 'undefined' ? window : globalThis));
