/* 數字說明：排班升級（時段分析、備選、一鍵配對、新增人力、自動發布、寄信）、員工排班習慣、一鍵排班分析、確認班表與臨時徵人。
   從 live-why.js 拆出來，用同一套 L.whyDef 登記、L.whyKit 的小工具；要在 live-why.js 之後載入。 */
(function (root) {
  const OS = root.OS;
  const L = OS.live;
  const { def, ref, clean, name, wd, h1, hm, money, pct, sum, Sch, mon } = L.whyKit;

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
}(typeof window !== 'undefined' ? window : globalThis));
