/* 畫面：每個 view 都是 (st, D) → HTML 字串。互動用 data-act，由 app.js 統一處理。 */
(function () {
  const OS = window.OS;
  const S = OS.SEED;
  const V = (OS.views = {});
  const ui = (OS.ui = OS.ui || { rvf: 'all', docf: 'all', replying: null, answer: null, sugs: [], week: 0, dtab: 'log' });
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  OS.esc = esc;
  const { hm, money, pct, qty } = OS;
  const I = {
    spark: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5l1.6 4.2 4.4 1.3-4.4 1.3L8 12.5 6.4 8.3 2 7l4.4-1.3z" fill="currentColor"/><circle cx="13" cy="13" r="1.6" fill="currentColor"/></svg>',
    arr: '<svg class="arr" viewBox="0 0 18 18" aria-hidden="true"><path d="M3 9h11m-4-4 4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  };
  const lvlName = { high: '馬上處理', mid: '今天要做', info: '參考' };
  const can = (st, view) => OS.ROLES[st.role].views.includes(view);
  const mgr = (st) => st.role !== 'staff';

  function head(st, D, view, right) {
    const v = OS.VIEWS[view];
    return `<div class="head"><div><h1>${v.name}</h1><p>${OS.dateLabel(D.day.date)}・${S.store.name}・${esc(D.phase.name)}・${v.sub}</p></div>${right ? `<div class="r">${right}</div>` : ''}</div>`;
  }
  function ai(st, D, view) {
    const L = OS.suggest(st, D, view);
    ui.sugs = L;
    if (!L.length) return '';
    return `<section class="ai" aria-label="AI 今日建議">${L.map((s, i) => `<article class="aic ${s.lvl}"><div class="k">${I.spark}AI 今日建議・${lvlName[s.lvl]}</div><h3>${esc(s.title)}</h3><p>${esc(s.body)}</p><button class="btn ${s.lvl === 'high' ? 'p' : ''} sm" data-act="sug" data-i="${i}">${esc(s.act.label)}</button></article>`).join('')}</section>`;
  }
  const kpi = (l, v, d, meter) => `<div class="kpi"><span class="l">${l}</span><span class="v">${v}</span>${d ? `<span class="d">${d}</span>` : ''}${meter != null ? `<div class="meter ${meter >= 1 ? 'g' : ''}"><i style="width:${Math.min(100, meter * 100).toFixed(1)}%"></i></div>` : ''}</div>`;
  const delta = (x, good) => `<b class="${(good ? x >= 0 : x < 0) ? 'up' : 'dn'}">${x >= 0 ? '+' : '−'}${pct(Math.abs(x))}</b>`;
  const sopBtn = (id) => (id ? `<button class="code" data-act="sop" data-id="${esc(id)}" title="打開 ${esc(id)}">${esc(id)}</button>` : '');
  const lock = (st, view) => `<div class="lock"><h2>${OS.VIEWS[view].name}需要更高權限</h2><p>目前是「${OS.ROLES[st.role].name}」。${view === 'overview' || view === 'trends' ? '財務與市場資料只開給老闆／總部。' : '這一頁給店長以上使用。'}</p><p class="mt"><button class="btn" data-act="go" data-v="home">回工作台</button></p></div>`;

  /* ================= 門市工作台 ================= */
  V.home = function home(st, D) {
    const staff = !mgr(st);
    const me = OS.staffOf(st, st.me);
    const kp = staff
      ? [kpi('今日單數', `${D.orders}`, `全日預估 ${Math.round(D.orders + D.remainOrders)} 單`),
        kpi('目標達成率', pct(D.ach), `照進度應有 ${pct(D.paceShare * 1.0)}`, D.ach),
        kpi('近一小時出餐', `${Math.round(D.recentWait)} 分`, D.recentWait > 15 ? '<b class="dn">超過 15 分鐘標準</b>' : '標準 15 分鐘內'),
        kpi('我的任務', `${D.myTasks.filter((t) => t.done).length}/${D.myTasks.length}`, `${D.myTasks.filter((t) => t.overdue).length} 項逾時`)]
      : [kpi('今日營收', money(D.revenue), `${delta(D.pace - 1, true)} 對照時段預估`),
        kpi('成交單數', `${D.orders}`, `全日預估 ${Math.round(D.orders + D.remainOrders)} 單`),
        kpi('平均客單價', money(D.avgTicket), `內用 ${D.ch[0].n}・外帶 ${D.ch[1].n}・外送 ${D.ch[2].n}`),
        kpi('目標達成率', pct(D.ach), `目標 ${money(D.target)}`, D.ach)];
    const shortH = D.hours.filter((x) => x.short);
    const mine = D.today.filter((sh) => sh.sid === me.id);
    const phases = S.phases.map((p) => {
      const ts = D.myTasks.filter((t) => t.phase === p.id);
      if (!ts.length) return '';
      return `<div class="mt"><div class="phs"><b>${p.name}</b><span class="note">${hm(p.s)}–${hm(p.e)}</span>${p.id === D.phase.id ? '<span class="chip red">進行中</span>' : ''}</div>${ts.map((t) => `<div class="chk ${t.done ? 'done' : ''} ${t.overdue ? 'late' : ''}"><input type="checkbox" id="tk-${t.id}" data-task="${t.id}" ${t.done ? 'checked' : ''}><label for="tk-${t.id}">${esc(t.title)}</label><span class="cm">${t.src === 'ai' ? '<span class="chip amber">系統派發</span>' : ''}${t.done && t.doneBy ? `<span class="note">${esc(t.doneBy)} ${t.doneAt != null ? hm(t.doneAt) : ''}</span>` : ''}<span class="chip">${S.areas[t.area]}</span>${sopBtn(t.sop)}</span><span class="tm">${hm(t.due)}</span></div>`).join('')}</div>`;
    }).join('');
    const doneN = D.myTasks.filter((t) => t.done).length;
    const al = D.alerts.filter((a) => a.roles.includes(st.role));
    const mods = OS.ROLES[st.role].views.filter((v) => v !== 'home');
    const F = st.factors;
    const fcTot = OS.sum(OS.HOURS, (h) => OS.fc(st, h));
    const base = OS.sum(OS.HOURS, (h) => S.forecast[h]);
    const pick = (k, M) => `<select data-factor="${k}" aria-label="${k === 'weather' ? '天氣' : '活動'}">${Object.entries(M).map(([id, x]) => `<option value="${id}" ${F[k] === id ? 'selected' : ''}>${x.name}</option>`).join('')}</select>`;
    const ctx = `<section class="pn flat ctx" aria-label="今日情境"><b>今日情境</b>${staff ? `<span class="chip">${S.weather[F.weather].name}</span><span class="chip">${S.promo[F.promo].name}</span>` : `<label>天氣${pick('weather', S.weather)}</label><label>活動${pick('promo', S.promo)}</label>`}<span class="note">全日預估 <b>${fcTot}</b> 單${fcTot !== base ? `（平常 ${base} 單）` : ''}・外送占比 ${pct(OS.mix(st)[2])}${staff ? '' : '・改了會重算人力需求、備料與 AI 建議'}</span></section>`;
    return `${head(st, D, 'home')}${ctx}${ai(st, D, 'home')}
    <section class="kpis">${kp.join('')}</section>
    <section class="pn" aria-label="今日營運線">
      <h2>今日營運線：${shortH.length ? `${shortH.map((x) => `${x.h}:00`).join('、')} 人力不足，${D.inv.some((i) => i.runout) ? `牛腱撐不到打烊` : '其他時段剛好'}` : '各時段人力足夠'}<span class="r">單量（左）與人力（下）用同一條時間軸</span></h2>
      <div class="legend"><span><i style="background:var(--fc)"></i>預估單量</span><span><i style="background:var(--s1)"></i>實際單量</span><span><i style="background:var(--redbg);outline:1px solid var(--red)"></i>排班少於需要</span></div>
      <div class="fig" data-c="day" style="min-height:330px"><svg role="img" aria-label="今日各時段預估與實際單量、需要與排班人數"></svg></div>
    </section>
    <div class="g g21 mt">
      <section class="pn" id="tasks"><h2>每日例行任務<span class="r">${staff ? `${esc(me.name)}・${S.areas[me.area]}` : '全店'}</span></h2>
        <div style="display:flex;gap:14px;align-items:center"><div class="ring" style="--p:${D.myTasks.length ? (doneN / D.myTasks.length) * 100 : 0}"><span>${doneN}/${D.myTasks.length}</span></div><p class="note">打勾就記錄是誰、幾點完成。逾時的任務會跳到異常提醒，也會影響門市健康度。每項任務右邊的代號點下去就是做法。</p></div>
        ${phases}
      </section>
      <div class="g">
        ${staff ? `<section class="pn"><h2>我的今天</h2><div class="list">${mine.length ? mine.map((sh) => `<div class="li"><span class="tm">${hm(sh.s)}</span><div class="m"><b>${hm(sh.s)}–${hm(sh.e)}</b><p>${st.att[sh.id] != null ? `已打卡 ${hm(st.att[sh.id])}` : sh.s > D.now ? '尚未上班' : '未打卡'}</p></div>${sh.s > D.now ? `<button class="btn sm" data-act="shift" data-id="${sh.id}">申請換班</button>` : ''}</div>`).join('') : '<p class="empty">今天休假</p>'}</div><p class="note mt">本週 ${D.weekHours[me.id]} 小時・時薪 ${money(me.wage)}</p></section>
        <section class="pn"><h2>我的通知<span class="r"><button class="btn sm" data-act="line">全部</button></span></h2><div class="list">${D.msgs.slice(0, 4).map((m) => `<div class="li"><span class="tm">${hm(m.t)}</span><div class="m"><b>${esc(m.text)}</b></div></div>`).join('') || '<p class="empty">目前沒有通知。</p>'}</div></section>` : ''}
        <section class="pn"><h2>異常提醒<span class="r">${al.length} 項</span></h2><div class="list">${al.length ? al.map((a) => `<div class="li"><span class="dot ${a.lvl}"></span><button class="m" data-act="go" data-v="${can(st, a.view) ? a.view : 'home'}"><b>${esc(a.text)}</b><p>${esc(a.sub)}</p></button></div>`).join('') : '<p class="empty">目前沒有異常。</p>'}</div></section>
        <section class="pn"><h2>聯動紀錄<span class="r"><button class="btn sm" data-act="log">全部</button></span></h2><div class="list">${st.log.slice(0, 4).map((l) => `<div class="li"><span class="tm">${hm(l.t)}</span><div class="m"><b>${esc(l.text)}</b><p>${l.chain.map(esc).join(' → ')}</p></div></div>`).join('')}</div></section>
      </div>
    </div>
    <div class="g g2 mt">
      <section class="pn"><h2>營運月曆<span class="r">${D.day.date.getFullYear()} 年 ${D.day.date.getMonth() + 1} 月</span></h2>${calendar(st, D)}</section>
      <section class="pn"><h2>總部公告</h2><div class="list">${st.notes.map((n) => { const dt = new Date(D.day.date); dt.setDate(dt.getDate() + n.d); const read = n.read.includes(st.role); return `<div class="li"><span class="chip ${read ? '' : 'red'}">${esc(n.tag)}</span><div class="m"><b>${esc(n.title)}</b><p>${esc(n.body)}</p><p>${dt.getMonth() + 1}/${dt.getDate()} ${n.sop ? `・相關文件 ${sopBtn(n.sop)}` : ''}</p></div>${read ? '<span class="note">已讀</span>' : `<button class="btn sm" data-act="note" data-id="${n.id}">已讀</button>`}</div>`; }).join('')}</div>
      <div class="list mt">${st.events.filter((e) => e.d >= 0).sort((a, b) => a.d - b.d).slice(0, 4).map((e) => `<div class="li"><span class="tm">${e.d === 0 ? '今天' : `${e.d} 天後`}</span><div class="m"><b>${esc(e.title)}</b></div><span class="chip">${S.eventTypes[e.type]}</span></div>`).join('')}</div></section>
    </div>
    <h2 class="mt" style="font-size:17px;margin:22px 0 10px">模組入口</h2>
    <section class="docs">${mods.map((v) => `<button class="doc" data-act="go" data-v="${v}"><h3>${OS.VIEWS[v].name}</h3><div class="meta">${OS.VIEWS[v].sub}</div><div class="meta">${modBadge(st, D, v)}</div></button>`).join('')}</section>
    ${foot()}`;
  };
  function modBadge(st, D, v) {
    const n = D.alerts.filter((a) => a.view === v && a.roles.includes(st.role)).length;
    const nx = OS.sched.shifts(st, 1).length;
    const txt = { overview: `健康度 ${D.healthScore}`, sales: `今日 ${money(D.revenue)}`, schedule: `下週班表${!nx ? '未排' : st.pub ? '已發布' : '草稿'}`, ops: `在班 ${D.onDuty.length}/${D.needNow} 人`, reviews: `${D.rv.avg.toFixed(1)}★・待回 ${D.rv.unreplied.length}`, knowledge: `${S.docs.length} 份文件`, trends: '湯麵搜尋 +38%', flow: '聯動地圖' }[v];
    return `${txt}${n ? ` <span class="chip red">${n} 項提醒</span>` : ''}`;
  }
  function calendar(st, D) {
    const d0 = D.day.date;
    const first = new Date(d0.getFullYear(), d0.getMonth(), 1);
    const dim = new Date(d0.getFullYear(), d0.getMonth() + 1, 0).getDate();
    const lead = (first.getDay() + 6) % 7;
    const ev = {};
    st.events.forEach((e) => { const dt = new Date(d0); dt.setDate(dt.getDate() + e.d); if (dt.getMonth() === d0.getMonth()) (ev[dt.getDate()] = ev[dt.getDate()] || []).push(e); });
    let h = OS.WEEK.map((w) => `<div class="w">${w}</div>`).join('');
    for (let i = 0; i < lead; i += 1) h += '<div class="c o"></div>';
    for (let d = 1; d <= dim; d += 1) {
      const es = ev[d] || [];
      h += `<div class="c ${d === d0.getDate() ? 'td' : ''}" title="${esc(es.map((e) => e.title).join('、'))}">${d}${es.length ? `<span>${es.map((e) => `<i class="${e.type}"></i>`).join('')}</span>` : ''}</div>`;
    }
    return `<div class="cal">${h}</div><div class="legend mt"><span><i style="background:var(--red)"></i>行銷</span><span><i style="background:var(--s2)"></i>盤點</span><span><i style="background:var(--s3)"></i>稽核</span><span><i style="background:var(--green)"></i>新品</span><span><i style="background:var(--mute)"></i>訓練</span></div>`;
  }
  const foot = () => '<p class="foot"><span>示範資料：品牌、門市、員工、評論與數字都是虛構的情境，用來看各模組怎麼聯動。</span><button class="btn sm" data-act="reset">重設示範資料</button></p>';

  /* ================= 營運總覽（老闆） ================= */
  V.overview = function overview(st, D) {
    if (!can(st, 'overview')) return lock(st, 'overview');
    const M = D.month;
    const gm = M.gross / Math.max(1, M.revenue);
    const nm = M.net / Math.max(1, M.revenue);
    const maxCost = Math.max(...M.costs.map((c) => c.p));
    return `${head(st, D, 'overview', `<span class="chip">本月第 ${M.days} 天・截至 ${hm(D.now)}</span>`)}${ai(st, D, 'overview')}
    <section class="kpis">
      ${kpi('本月營收', money(M.revenue), `月底預估 ${money(M.proj)}`, M.revenue / M.target)}
      ${kpi('毛利率（扣食材）', pct(gm, 1), `毛利 ${money(M.gross)}`)}
      ${kpi('淨利（扣全部成本）', money(M.net), `淨利率 ${pct(nm, 1)}`)}
      ${kpi('門市健康度', `${D.healthScore}`, D.health.slice().sort((a, b) => a.v - b.v)[0].k + ' 最弱')}
    </section>
    <div class="g g21">
      <section class="pn"><h2>近 12 個月營收、毛利與淨利<span class="r">本月為預估（虛線）</span></h2>
        <div class="legend"><span><i class="ln" style="background:var(--s1)"></i>營收</span><span><i class="ln" style="background:var(--s2)"></i>毛利</span><span><i class="ln" style="background:var(--s3)"></i>淨利</span></div>
        <div class="fig" data-c="months"><svg role="img" aria-label="近 12 個月營收、毛利與淨利"></svg></div></section>
      <section class="pn"><h2>本月成本結構<span class="r">占營收</span></h2>
        <div class="rows">${M.costs.map((c) => `<div class="row"><span class="t">${c.name}</span><span class="bar"><i style="width:${((c.p / maxCost) * 100).toFixed(1)}%;background:${c.name === '食材' || c.name === '人力' ? 'var(--s1)' : 'var(--fc)'}"></i></span><span class="v">${pct(c.p, 1)}</span></div>`).join('')}</div>
        <div style="display:flex;gap:14px;align-items:center" class="mt"><div class="ring" style="--p:${(gm * 100).toFixed(1)}"><span>${pct(gm)}</span></div><p class="note">食材＋人力（主要成本）占 ${pct((M.food + M.labor) / Math.max(1, M.revenue), 1)}，餐飲業常見的警戒線是 60%。食材來自每張單的用量，人力來自班表，叫貨與排班一改這裡就跟著變。${st.counts.length ? `今日盤點耗損 ${money(D.countLoss)}，已算進食材成本。` : ''}</p></div>
      </section>
    </div>
    <div class="g g2 mt">
      <section class="pn"><h2>門市健康度 ${D.healthScore}<span class="r">五個面向平均</span></h2><div class="rows">${D.health.map((h) => `<div class="row"><span class="t">${h.k}</span><span class="bar"><i style="width:${h.v}%;background:${h.v < 70 ? 'var(--s1)' : h.v < 85 ? 'var(--s3)' : 'var(--green)'}"></i></span><span class="v">${h.v}</span></div><p class="note" style="margin:-4px 0 2px">${esc(h.note)}</p>`).join('')}</div></section>
      <section class="pn"><h2>多店比較<span class="r">信義店為即時</span></h2><div class="scroll"><table><thead><tr><th>門市</th><th class="n">月達成</th><th class="n">人力%</th><th class="n">食材%</th><th class="n">評價</th><th class="n">健康度</th></tr></thead><tbody>
        <tr class="cur"><td><b>${S.store.name}</b></td><td class="n">${pct(M.revenue / (M.target * (M.days - 1 + D.paceShare) / M.dim))}</td><td class="n">${pct(M.labor / Math.max(1, M.revenue), 1)}</td><td class="n">${pct(M.food / Math.max(1, M.revenue), 1)}</td><td class="n">${D.rv.avg.toFixed(1)}</td><td class="n">${D.healthScore}</td></tr>
        ${S.otherStores.map((o) => `<tr><td>${o.name}</td><td class="n">${pct(o.ach)}</td><td class="n">${pct(o.labor, 1)}</td><td class="n">${pct(o.food, 1)}</td><td class="n">${o.star.toFixed(1)}</td><td class="n">${o.health}</td></tr>`).join('')}
      </tbody></table></div><p class="note mt">月達成＝本月營收 ÷ 依天數換算的目標。</p></section>
    </div>
    <section class="pn mt"><h2>菜單毛利<span class="r">食材成本來自配方用量 × 最新進價</span></h2><div class="scroll"><table><thead><tr><th>品項</th><th class="n">售價</th><th class="n">食材成本</th><th class="n">成本率</th><th class="n">今日份數</th><th class="n">今日毛利</th><th></th></tr></thead><tbody>
      ${D.items.map((m) => `<tr><td>${esc(m.name)}${m.out ? ' <span class="chip red">停售</span>' : ''}</td><td class="n">${money(m.price)}</td><td class="n">${money(m.cost)}</td><td class="n" style="color:${m.fc > 0.35 ? 'var(--red)' : 'inherit'}">${pct(m.fc, 1)}</td><td class="n">${m.q}</td><td class="n">${money(m.q * (m.price - m.cost))}</td><td><button class="btn sm" data-act="reprice" data-id="${m.id}" data-delta="10">+NT$10</button></td></tr>`).join('')}
    </tbody></table></div><p class="note mt">調價會寫進聯動紀錄，之後模擬出的訂單用新價格；正式版會同步到 POS 與外送平台菜單。</p></section>
    ${foot()}`;
  };

  /* ================= 營收與銷售 ================= */
  V.sales = function sales(st, D) {
    if (!can(st, 'sales')) return lock(st, 'sales');
    const maxRev = Math.max(1, ...D.items.map((x) => x.rev));
    const tot = Math.max(1, D.revenue);
    return `${head(st, D, 'sales')}${ai(st, D, 'sales')}
    <section class="kpis">
      ${kpi('今日營收', money(D.revenue), `${delta(D.pace - 1, true)} 對照時段預估`)}
      ${kpi('成交單數', `${D.orders}`, `近一小時 ${st.orders.filter((o) => o.t > D.now - 60).length} 單`)}
      ${kpi('平均客單價', money(D.avgTicket), '每單 1–3 份')}
      ${kpi('目標達成率', pct(D.ach), `打烊預估 ${money(D.projRevenue)}`, D.ach)}
    </section>
    ${D.lost ? `<section class="pn flat" style="margin-bottom:14px"><b class="dn">錯失營收 ${money(D.lost)}</b><span class="note">　${D.items.filter((x) => x.out).map((x) => `${esc(x.name)} ${hm(x.outAt)} 起停售，${x.lostQty} 份沒賣到`).join('；')}。下次叫貨提早到 ${D.inv.find((i) => i.id === 'beef').sup} 的到貨時間前。</span></section>` : ''}
    <div class="g g2">
      <section class="pn"><h2>近 7 日營收<span class="r">虛線為日目標</span></h2><div class="fig s" data-c="week"><svg role="img" aria-label="近 7 日營收"></svg></div></section>
      <section class="pn"><h2>品項銷售占比<span class="r">今日營收</span></h2><div class="rows">${D.items.map((m) => `<div class="row ${m.out ? 'off' : ''}"><span class="t">${esc(m.name)}</span><span class="bar"><i style="width:${((m.rev / maxRev) * 100).toFixed(1)}%"></i></span><span class="v">${pct(m.rev / tot)}</span></div>`).join('')}</div><p class="note mt">紅字是停售中的品項。</p></section>
    </div>
    <div class="g g12 mt">
      <section class="pn"><h2>內用／外帶／外送</h2>
        <div style="display:flex;height:16px;border-radius:5px;overflow:hidden;gap:2px">${D.ch.map((c, i) => `<i style="flex:${c.rev || 0.001};background:var(--s${i + 1})" title="${c.name}"></i>`).join('')}</div>
        <div class="rows mt">${D.ch.map((c, i) => `<div class="row"><span class="t"><i style="display:inline-block;width:10px;height:10px;border-radius:3px;background:var(--s${i + 1});margin-right:6px"></i>${c.name}</span><span class="note">${c.n} 單</span><span class="v">${pct(c.rev / tot)}</span></div>`).join('')}</div>
        <p class="note mt">外送抽成 30%：今天約 ${money(D.ch[2].rev * 0.3)}。</p></section>
      <section class="pn"><h2>時段銷售報表<span class="r">尖峰人力狀態來自班表</span></h2><div class="scroll"><table><thead><tr><th>時段</th><th class="n">預估</th><th class="n">實際</th><th class="n">營收</th><th class="n">平均出餐</th><th>人力（需要／排班）</th></tr></thead><tbody>
        ${D.hours.map((x) => `<tr class="${x.cur ? 'cur' : ''}"><td class="n" style="text-align:left">${x.h}:00</td><td class="n">${x.f}</td><td class="n">${x.past || x.cur ? x.orders : '—'}</td><td class="n">${x.past || x.cur ? money(x.rev) : '—'}</td><td class="n" style="color:${x.wait > 15 ? 'var(--red)' : 'inherit'}">${x.orders ? `${Math.round(x.wait)} 分` : '—'}</td><td>${x.need}／${x.sched} ${x.short ? `<span class="chip red">尖峰缺 ${x.short} 人</span>` : x.extra >= 2 ? `<span class="chip amber">多 ${x.extra} 人</span>` : '<span class="chip green">足夠</span>'}</td></tr>`).join('')}
      </tbody></table></div></section>
    </div>
    ${foot()}`;
  };

  /* ================= 排班中心：人力需求、班表、勞基法、AI 排班、請假與換班 ================= */
  const availShort = { all: '', am: '只能早', pm: '只能晚', off: '不行' };
  const weekDates = (D, w) => OS.WEEK.map((_, d) => { const dt = new Date(D.day.date); dt.setDate(dt.getDate() + d - D.day.dow + 7 * w); return `${dt.getMonth() + 1}/${dt.getDate()}`; });
  const whoTo = (st, to) => ({ all: '全體員工', manager: '店長', owner: '老闆', kitchen: '廚房組', floor: '外場組' }[to] || (to === st.me && st.role === 'staff' ? '你' : OS.staffOf(st, to).name));

  function requests(st, D, staff) {
    const me = st.me;
    const lv = st.leaves.filter((l) => !staff || l.sid === me).slice().reverse();
    const sw = st.swaps.filter((s) => !staff || s.from === me || s.to === me).slice().reverse();
    const status = (o, kind) => (o.st === 'pending'
      ? (staff ? '<span class="chip amber">待核准</span>' : `<button class="btn sm p" data-act="${kind}" data-id="${o.id}" data-ok="1">核准</button><button class="btn sm" data-act="${kind}" data-id="${o.id}" data-ok="0">退回</button>`)
      : `<span class="chip ${o.st === 'ok' ? 'green' : ''}">${o.st === 'ok' ? '已核准' : '已退回'}</span>`);
    const rows = lv.map((l) => `<div class="li"><span class="chip">請假</span><div class="m"><b>${esc(OS.staffOf(st, l.sid).name)}・${OS.dayName(l)}</b><p>${l.why ? esc(l.why) : '未填原因'}・${hm(l.at)} 申請</p></div>${status(l, 'leave')}</div>`)
      .concat(sw.map((w) => { const sh = st.shifts.find((x) => x.id === w.shift); return `<div class="li"><span class="chip">換班</span><div class="m"><b>${esc(OS.staffOf(st, w.from).name)} → ${esc(OS.staffOf(st, w.to).name)}</b><p>${sh ? `${OS.dayName(sh)} ${hm(sh.s)}–${hm(sh.e)}` : '班已調整'}${w.why ? `・${esc(w.why)}` : ''}</p>${w.st === 'pending' && sh && !OS.availOk(st.avail, w.to, sh.d, sh.s, sh.e) ? `<p><span class="chip amber">${esc(OS.staffOf(st, w.to).name)}這天登記「${S.availName[st.avail[w.to][sh.d]]}」</span></p>` : ''}</div>${status(w, 'swap')}</div>`; }));
    return rows.length ? `<div class="list">${rows.join('')}</div>` : '<p class="empty">目前沒有請假或換班申請。</p>';
  }

  V.schedule = function schedule(st, D) {
    const Sch = OS.sched;
    const staff = !mgr(st);
    const me = OS.staffOf(st, st.me);
    const w = ui.week || 0;
    const next = Sch.shifts(st, 1);
    const hidden = staff && w === 1 && !st.pub;
    const list = Sch.shifts(st, w).filter((x) => !(staff && x.draft));
    const cov = Sch.coverage(st, w);
    const L = Sch.law(st, w);
    const X = Sch.stats(st, w);
    const dates = weekDates(D, w);
    const past = (d) => w === 0 && d < D.day.dow;
    const isToday = (d) => w === 0 && d === D.day.dow;
    const flag = {};
    L.issues.forEach((i) => { if (i.id && (!flag[i.id] || i.lvl === 'bad')) flag[i.id] = i; });
    const tabs = `<div class="filters" role="group" aria-label="選擇週次" style="margin:0">${[0, 1].map((k) => { const ds = weekDates(D, k); return `<button data-act="week" data-w="${k}" aria-pressed="${w === k}">${k ? '下週' : '本週'} ${ds[0]}–${ds[6]}${k ? `・${!next.length ? '未排' : st.pub ? '已發布' : '草稿'}` : ''}</button>`; }).join('')}</div>`;
    const weekOrders = OS.sum(cov.flat(), (c) => c.f);
    const mineP = L.per[me.id];
    const myReq = st.leaves.filter((l) => l.sid === me.id).concat(st.swaps.filter((s) => s.from === me.id));
    const kp = staff
      ? [kpi(w ? '我下週工時' : '我本週工時', hidden ? '—' : `${mineP.hours} h`, hidden ? '班表還沒公布' : `${mineP.worked} 天有班`),
        kpi('預估薪資', hidden ? '—' : money(mineP.pay), `時薪 ${money(me.wage)}${mineP.ot ? `・含加班 ${mineP.ot}h` : ''}`),
        kpi('下週班表', st.pub ? `${next.filter((x) => x.sid === me.id).length} 個班` : '未公布', st.pub ? '已 LINE 通知' : '店長每週四公布（HR-01）'),
        kpi('我的申請', `${myReq.length}`, `${myReq.filter((x) => x.st === 'pending').length} 件待核准`)]
      : [kpi('排班', `${X.shifts} 個班`, `${X.hours} 小時・預估 ${weekOrders} 單`),
        kpi('人力成本', money(X.cost), `每單 ${money(X.cost / Math.max(1, weekOrders))}`),
        kpi('時段人力足夠', `${X.okSlots}/${X.slots}`, X.short.length ? `<b class="dn">${X.short.length} 個時段缺人</b>` : '每個時段都夠', X.okSlots / X.slots),
        kpi('勞基法檢查', X.bad ? `${X.bad} 項違規` : '沒有違規', X.bad ? '<b class="dn">請先調整再發布</b>' : X.warn ? `${X.warn} 項提醒（加班等）` : '工時、間隔、例假都符合')];

    const heat = `<div class="scroll"><table class="heat"><thead><tr><th></th>${OS.HOURS.map((h) => `<th>${h}:00</th>`).join('')}</tr></thead><tbody>${cov.map((row, d) => `<tr class="${isToday(d) ? 'td' : ''} ${past(d) ? 'past' : ''}"><th>週${OS.WEEK[d]} <span class="note">${dates[d]}</span></th>${row.map((c) => `<td class="${c.short >= 2 ? 's2' : c.short ? 's1' : c.extra >= 2 ? 'x' : ''}" title="週${OS.WEEK[d]} ${c.h}:00：預估 ${c.f} 單，需要 ${c.need} 人（廚房 ${c.kNeed}），排了 ${c.sched} 人（廚房 ${c.k}）">${c.sched}/${c.need}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    const shortPH = OS.sum(X.short, (c) => c.short);
    const topShort = X.short.slice().sort((a, b) => b.short - a.short || b.f - a.f).slice(0, 4).map((c) => `週${OS.WEEK[c.d]} ${c.h}:00`);
    const insight = X.short.length
      ? `${w ? '照現在的班表' : '這週'}還有 ${X.short.length} 個時段缺人（共 ${shortPH} 人時），最缺的是 ${topShort.join('、')}。${w && next.length ? `AI 已經用完每個人的可上班時段與工時上限，剩下的缺口建議招募 ${Math.max(1, Math.ceil(shortPH / 24))} 位兼職（週末全天或平日晚班），或請員工放寬可上班時段。` : '點下面班表空格的 ＋ 補班，或照上方 AI 建議一鍵補。'}`
      : '每個時段的人力都夠。多出 2 人以上的時段（黃色）可以考慮縮短班別，省人力成本。';

    const rows = st.staff.map((s) => {
      const p = L.per[s.id];
      const cells = OS.WEEK.map((wd, d) => {
        const mine = list.filter((x) => x.sid === s.id && x.d === d).sort((a, b) => a.s - b.s);
        const lv = st.leaves.find((l) => l.sid === s.id && l.w === w && l.d === d && l.st !== 'no');
        const av = (st.avail[s.id] || [])[d] || 'all';
        const own = s.id === st.me;
        const btns = mine.map((x) => {
          const started = past(d) || (isToday(d) && x.s <= D.now);
          const clickable = staff ? own && !started && !x.draft : !past(d);
          const f = !staff && flag[x.id];
          const late = isToday(d) && x.s <= D.now && x.e > D.now && st.att[x.id] == null;
          return `<button class="shift ${own && staff ? 'me' : ''} ${late ? 'late' : ''} ${x.draft ? 'draft' : ''} ${f ? f.lvl : ''}" ${clickable ? `data-act="shift" data-id="${x.id}"` : 'disabled'} title="${esc(s.name)} ${hm(x.s)}–${hm(x.e)}${f ? `・${esc(f.rule)}` : ''}">${hm(x.s)}–${hm(x.e)}</button>`;
        }).join('');
        const tag = lv ? `<span class="chip ${lv.st === 'ok' ? '' : 'amber'}">${lv.st === 'ok' ? '請假' : '請假待核'}</span>` : (!mine.length && !past(d) && availShort[av] ? `<span class="av">${availShort[av]}</span>` : '');
        const add = !staff && !past(d) && !(lv && lv.st === 'ok') ? `<button class="add" data-act="addshift" data-sid="${s.id}" data-d="${d}" data-w="${w}" aria-label="幫${esc(s.name)}加${OS.dayName({ w, d })}的班">+</button>` : '';
        return `<td class="${isToday(d) ? 'td' : ''}">${btns}${tag}${!btns && !tag && staff ? '<span class="note">休</span>' : ''}${add}</td>`;
      }).join('');
      const info = !staff || s.id === st.me ? `<br><span class="note">${p.hours}h${p.ot ? `・<b class="dn">加班 ${p.ot}h</b>` : ''}</span>` : '';
      return `<tr class="${staff && s.id === st.me ? 'cur' : ''}"><td><b>${esc(s.name)}</b><br><span class="note">${esc(s.title)}</span>${info}</td>${cells}</tr>`;
    }).join('');
    const grid = hidden
      ? `<section class="pn mt"><h2>下週班表</h2><p class="empty">店長還在排下週的班，公布後會用 LINE 通知你。想先避開的日子，可以在下面登記可上班時段或申請請假。</p></section>`
      : `<section class="pn mt"><h2>${w ? '下週' : '本週'}班表<span class="r">${staff ? '點自己未來的班可以申請換班' : `點班別調整或刪除，＋ 加班${w && next.length && !st.pub ? '・虛線框是草稿' : ''}`}</span></h2>
      <div class="scroll"><table class="sched"><thead><tr><th>員工</th>${OS.WEEK.map((wd, d) => `<th class="${isToday(d) ? 'td' : ''}">週${wd}<br><span class="note">${dates[d]}</span></th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>
      <p class="note mt">${staff ? '紅色是你的班。' : '紅框＝違反勞基法、黃框＝提醒；空格裡的「只能早／只能晚／不行」是員工登記的可上班時段。'}班表一改，工作台的營運線、AI 建議、人力成本和健康度一起更新。</p></section>`;

    if (staff) {
      const myAv = st.avail[me.id] || ['all', 'all', 'all', 'all', 'all', 'all', 'all'];
      const opts = [];
      for (let d = D.day.dow + 1; d < 7; d += 1) opts.push({ w: 0, d });
      for (let d = 0; d < 7; d += 1) opts.push({ w: 1, d });
      const free = opts.filter((o) => !st.leaves.some((l) => l.sid === me.id && l.w === o.w && l.d === o.d && l.st !== 'no'));
      return `${head(st, D, 'schedule', tabs)}${ai(st, D, 'schedule')}
      <section class="kpis">${kp.join('')}</section>
      ${grid}
      <div class="g g2 mt">
        <section class="pn"><h2>我的可上班時段<span class="r">AI 排班會照這個排</span></h2>
          <div class="avail">${OS.WEEK.map((wd, d) => `<label class="field">週${wd}<select data-avail="${d}">${Object.entries(S.availName).map(([k, n]) => `<option value="${k}" ${myAv[d] === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`).join('')}</div>
          <p class="note mt">只能早＝15:00 前下班；只能晚＝14:00 後上班。改了店長的班表會馬上看到。</p></section>
        <section class="pn"><h2>申請請假</h2>
          ${free.length ? `<div class="two"><label class="field">日期<select id="lv-day">${free.map((o) => { const has = st.shifts.filter((x) => x.sid === me.id && (x.w || 0) === o.w && x.d === o.d && !x.draft); return `<option value="${o.w}-${o.d}">${OS.dayName(o)} ${weekDates(D, o.w)[o.d]}${has.length ? `（有班 ${has.map((x) => hm(x.s)).join('、')}）` : ''}</option>`; }).join('')}</select></label><label class="field">原因<input id="lv-why" maxlength="30" placeholder="例如：期末考"></label></div>
          <div class="mt" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><button class="btn p" data-act="leave-send">送出申請</button>${sopBtn('HR-01')}</div>` : '<p class="empty">這兩週都已經申請過了。</p>'}
          <p class="note mt">核准後當天的班會自動移除，店長會看到缺人時段的代班建議。臨時請假請直接打給店長。</p>
          <h3 class="mt" style="font-size:15px">我的申請</h3>${requests(st, D, true)}</section>
      </div>
      ${foot()}`;
    }

    const lawList = L.issues.length
      ? `<div class="list">${L.issues.map((i) => `<div class="li"><span class="dot ${i.lvl === 'bad' ? 'high' : 'mid'}"></span><div class="m"><b>${esc(OS.staffOf(st, i.sid).name)}：${esc(i.rule)}</b><p>${esc(i.text)}</p></div>${i.id ? `<button class="btn sm" data-act="shift" data-id="${i.id}">調整</button>` : ''}</div>`).join('')}</div>`
      : '<p class="empty">沒有違規，也沒有加班。</p>';
    const autoBox = `<section class="pn"><h2>AI 排下週班表<span class="r">${weekDates(D, 1)[0]}–${weekDates(D, 1)[6]}</span></h2>
      <p class="note">依下週每天每小時的預估單量算需要人數（廚房至少 4 成），照每位員工的可上班時段、請假、工時上限與勞基法，每次挑「補最多缺口、浪費最少、成本最低」的人與班別。店長排預估最高的 5 天全日班，每天早上一位廚房全職備料。</p>
      <div class="mt" style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn ${next.length ? '' : 'p'}" data-act="auto">${next.length ? '重新產生草稿' : 'AI 排下週班表'}</button><button class="btn ${next.length && !st.pub ? 'p' : ''}" data-act="publish" ${next.length && !st.pub ? '' : 'disabled'}>${st.pub ? '已發布' : '發布並 LINE 通知'}</button>${next.length ? '<button class="btn" data-act="clearweek">清除下週</button>' : ''}${w ? '' : '<button class="btn" data-act="week" data-w="1">看下週</button>'}</div>
      ${next.length ? `<p class="note mt">${st.pub ? '已發布：之後的修改會個別 LINE 通知當事人。' : '草稿員工看不到，可以先點班別微調再發布。'}</p>` : ''}</section>`;
    return `${head(st, D, 'schedule', tabs)}${ai(st, D, 'schedule')}
    <section class="kpis">${kp.join('')}</section>
    <section class="pn"><h2>${w ? '下週' : '本週'}人力需求：排了／需要<span class="r">需要人數＝預估單量 ÷ ${S.capacity} ＋ 1，最少 2 人</span></h2>
      <div class="legend"><span><i style="background:var(--redbg);outline:1px solid var(--red)"></i>缺 1 人</span><span><i style="background:color-mix(in srgb,var(--red) 38%,var(--bg))"></i>缺 2 人以上</span><span><i style="background:var(--sf)"></i>剛好</span><span><i style="background:var(--amberbg)"></i>多 2 人以上</span></div>
      ${heat}
      <p class="mt">${insight}</p>
      <p class="note mt">預估依同星期、同時段的歷史單量；今天另外套用天氣與活動情境（工作台上方可改）。</p></section>
    ${grid}
    <div class="g g2 mt">
      <div class="g">${autoBox}
        <section class="pn"><h2>請假與換班<span class="r">${D.pendingLeaves.length + D.pendingSwaps.length} 件待核准</span></h2>${requests(st, D, false)}</section></div>
      <section class="pn"><h2>勞基法檢查<span class="r">${w ? '下週' : '本週'}・${X.bad} 項違規・${X.warn} 項提醒</span></h2>${lawList}
        <p class="note mt">檢查項目：每日工時含加班 ≤ 12 小時、兩班間隔 ≥ 11 小時、每 7 天至少 1 天例假、每週正常工時 40 小時（超過算加班，每月上限 46 小時）、兼職約定時數、可上班時段、請假。這是簡化版規則，正式上線請依最新法規與勞資約定設定。</p>
        <h3 class="mt" style="font-size:15px">每人工時與薪資</h3>
        <div class="scroll"><table><thead><tr><th>員工</th><th class="n">天數</th><th class="n">工時</th><th class="n">加班</th><th class="n">預估薪資</th></tr></thead><tbody>${st.staff.map((s) => { const p = L.per[s.id]; return `<tr><td>${esc(s.name)}<span class="note">・${s.ft ? '全職' : `兼職 ≤${s.cap}h`}</span></td><td class="n">${p.worked}</td><td class="n">${p.hours}</td><td class="n" style="color:${p.ot ? 'var(--red)' : 'inherit'}">${p.ot || '—'}</td><td class="n">${money(p.pay)}</td></tr>`; }).join('')}</tbody><tfoot><tr><td colspan="4"><b>合計</b></td><td class="n"><b>${money(X.cost)}</b></td></tr></tfoot></table></div></section>
    </div>
    ${foot()}`;
  };

  /* ================= 門市營運：出勤、庫存、叫貨、盤點 ================= */
  V.ops = function ops(st, D) {
    const staff = !mgr(st);
    const me = OS.staffOf(st, st.me);
    const nowShifts = D.today.slice().sort((a, b) => a.s - b.s);
    const att = nowShifts.map((sh) => {
      const s = OS.staffOf(st, sh.sid);
      const inAt = st.att[sh.id];
      let stt = '<span class="chip">尚未上班</span>';
      if (inAt != null && sh.e <= D.now) stt = '<span class="chip">已下班</span>';
      else if (inAt != null) stt = `<span class="chip green">已打卡 ${hm(inAt)}</span>`;
      else if (sh.s <= D.now && sh.e > D.now) stt = `<span class="chip red">未打卡・遲 ${Math.floor(D.now - sh.s)} 分</span>${staff ? '' : ` <button class="btn sm" data-act="arrive" data-id="${sh.id}">標記到班</button>`}`;
      else if (sh.e <= D.now) stt = '<span class="chip">已下班</span>';
      return `<tr class="${staff && sh.sid === st.me ? 'cur' : ''}"><td>${esc(s.name)}</td><td class="n">${hm(sh.s)}–${hm(sh.e)}</td><td>${stt}</td>${staff ? '' : `<td class="n">${money(OS.workH(sh) * s.wage)}</td>`}</tr>`;
    }).join('');
    const inv = D.inv.slice().sort((a, b) => ['out', 'low', 'risk', 'watch', 'ok'].indexOf(a.status) - ['out', 'low', 'risk', 'watch', 'ok'].indexOf(b.status));
    const stName = { out: ['red', '用完'], low: ['red', '低於安全量'], risk: ['amber', '會斷貨'], watch: ['amber', '打烊時偏低'], ok: ['green', '足夠'] };
    const last = {};
    st.counts.forEach((c) => { last[c.iid] = c; });
    const lastC = st.counts[st.counts.length - 1];
    const worst = Object.values(last).sort((a, b) => b.rate - a.rate)[0];
    const countRows = S.countItems.map((iid) => {
      const i = D.inv.find((x) => x.id === iid);
      const c = last[iid];
      const a = Math.max(0, st.actual[iid]);
      const v = i.unit === '支' ? Math.round(a) : Math.round(a * 10) / 10;
      return `<tr><td>${esc(i.name)}</td><td class="n">${qty(i.stock, i.unit)}</td><td class="n"><input class="num" type="number" inputmode="decimal" step="${i.unit === '支' ? 1 : 0.1}" min="0" data-count="${iid}" value="${v}" aria-label="${esc(i.name)} 實盤（${i.unit}）"> ${i.unit}</td><td class="n">${c ? `<span class="${c.rate > 0.05 ? 'dn' : ''}">${pct(c.rate, 1)}</span>` : '—'}</td><td class="n">${c ? money(-c.cost) : '—'}</td></tr>`;
    }).join('');
    return `${head(st, D, 'ops')}${ai(st, D, 'ops')}
    <section class="kpis">
      ${kpi('現在在班', `${D.onDuty.length} / ${D.needNow}`, D.late.length ? `<b class="dn">${D.late.length} 人未打卡</b>` : '在班／需要')}
      ${staff ? kpi('我今天', `${D.todayHours[me.id]} h`, `本週 ${D.weekHours[me.id]} h`) : kpi('今日人力成本', money(D.laborToday), `已發生 ${money(D.laborSoFar)}`)}
      ${kpi('叫貨在途', `${st.pos.filter((p) => p.st === 'sent').length} 張`, `${D.inv.filter((i) => ['out', 'low', 'risk'].includes(i.status)).length} 項食材要處理`)}
      ${kpi('今日耗損', lastC ? money(D.countLoss) : '未盤點', worst ? `最高：${esc(D.inv.find((i) => i.id === worst.iid).name)} ${pct(worst.rate, 1)}` : '打烊前盤高價食材')}
    </section>
    <div class="g g2">
      <section class="pn"><h2>今日出勤<span class="r">${D.onDuty.length} 人在班</span></h2><div class="scroll"><table><thead><tr><th>員工</th><th class="n">班別</th><th>狀態</th>${staff ? '' : '<th class="n">人力成本</th>'}</tr></thead><tbody>${att}</tbody>${staff ? '' : `<tfoot><tr><td colspan="3"><b>今日合計</b></td><td class="n"><b>${money(D.laborToday)}</b></td></tr></tfoot>`}</table></div>
        <h3 class="mt" style="font-size:15px;margin-bottom:6px">今天各時段人力（需要／排班）</h3>
        <div class="cov">${D.hours.map((x) => `<div class="${x.short ? 'short' : ''} ${x.cur ? 'cur' : ''}"><small>${x.h}:00</small>${x.need}／${x.sched}</div>`).join('')}</div>
        <p class="mt"><button class="btn sm" data-act="go" data-v="schedule">${staff ? '看班表、換班、請假' : '到排班中心調整'}</button></p>
      </section>
      <section class="pn"><h2>原物料庫存<span class="r">黑線＝安全量</span></h2>
        <div class="rows">${inv.map((i) => `<div><div class="row"><span class="t">${esc(i.name)}</span><span class="bar"><i style="width:${Math.min(100, (i.stock / i.par) * 100).toFixed(1)}%;background:${i.status === 'ok' ? 'var(--green)' : i.status === 'watch' || i.status === 'risk' ? 'var(--s3)' : 'var(--s1)'}"></i><span class="safety" style="left:${((i.safety / i.par) * 100).toFixed(1)}%"></span></span><span class="v">${qty(i.stock, i.unit)}</span></div>
          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:4px 0 6px;font-size:13px"><span class="chip ${stName[i.status][0]}">${stName[i.status][1]}</span>${i.runout ? `<span class="note">約 ${hm(i.runout)} 用完</span>` : `<span class="note">今天還需 ${qty(i.need, i.unit)}</span>`}${i.inQty ? `<span class="chip">在途 ${qty(i.inQty, i.unit)}</span>` : ''}${!staff && i.sug && i.status !== 'ok' ? `<button class="btn sm ${['out', 'low', 'risk'].includes(i.status) ? 'p' : ''}" data-act="order" data-id="${i.id}" style="margin-left:auto">${i.nextDay ? '叫明天的貨' : '一鍵叫貨'} ${qty(i.sug, i.unit)}</button>` : ''}</div></div>`).join('')}</div>
        <p class="note">今天還需要多少＝剩下時段的預估單量 × 菜單配方用量。</p>
      </section>
    </div>
    <section class="pn mt"><h2>盤點與耗損<span class="r">${lastC ? `上次 ${hm(lastC.t)}・${esc(lastC.who)}` : '每天打烊盤高價食材（OPS-03）'}</span></h2>
      <p class="note">系統庫存＝進貨 − 每張單的配方用量。現場會因份量手感、試味、掉落多用一些，實盤和系統的差就是耗損，金額直接算進毛利。</p>
      <div class="scroll"><table><thead><tr><th>食材</th><th class="n">系統庫存</th><th class="n">實盤</th><th class="n">耗損率</th><th class="n">耗損金額</th></tr></thead><tbody>${countRows}</tbody></table></div>
      <div class="mt" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><button class="btn p" data-act="count">送出盤點</button><span class="note">示範：實盤欄已帶入「現場秤重」的數字，可以自己改。耗損超過 5% 會自動派份量抽查任務。</span></div>
    </section>
    ${st.pos.length ? `<section class="pn mt"><h2>叫貨單</h2><div class="scroll"><table><thead><tr><th>單號</th><th>品項</th><th class="n">數量</th><th class="n">金額</th><th>供應商</th><th class="n">送出</th><th>狀態</th></tr></thead><tbody>${st.pos.slice().reverse().map((p) => { const i = st.ing.find((x) => x.id === p.iid); return `<tr><td>${p.id}</td><td>${esc(i.name)}</td><td class="n">${qty(p.qty, i.unit)}</td><td class="n">${money(p.cost)}</td><td>${esc(p.sup)}</td><td class="n">${hm(p.at)}</td><td>${p.st === 'arrived' ? '<span class="chip green">已到貨</span>' : `<span class="chip amber">${p.eta < OS.END ? `預計 ${hm(p.eta)}` : '明天到貨'}</span>`}</td></tr>`; }).join('')}</tbody></table></div></section>` : ''}
    ${foot()}`;
  };

  /* ================= 客服與輿情 ================= */
  function draft(r) {
    if (r.star >= 4) return '謝謝您的好評！牛腱每天早上現滷，湯頭也是當天熬的，很高興您吃得開心。期待下次再為您服務。';
    if (r.cat === '出餐速度') return `您好，讓您久等真的很抱歉。我們檢查了 ${r.slot}:00 的人力安排，已經在這個時段增加一位同仁，並調整出餐分工。歡迎再給我們一次機會，下次來店請告訴現場同仁，招待您一杯冬瓜紅茶。`;
    if (r.cat === '餐點') return '您好，謝謝您的提醒。我們已請廚房依製作標準重新確認鹹度與份量，也歡迎下次直接告訴現場同仁，我們會立刻幫您調整或重做。';
    if (r.cat === '環境') return '您好，謝謝您的回饋。冷氣與座位安排我們已經請人檢查，會持續改善用餐環境，期待再次為您服務。';
    return '您好，謝謝您的回饋。我們已和現場同仁討論改善方式，會讓尖峰時段的點餐更順暢，期待再次為您服務。';
  }
  V.reviews = function reviews(st, D) {
    if (!can(st, 'reviews')) return lock(st, 'reviews');
    const R = D.rv;
    const f = ui.rvf;
    const list = R.list.filter((r) => (f === 'all' ? true : f === 'todo' ? !r.replied && r.star <= 3 : f === 'neg' ? r.star <= 2 : r.cat === f));
    const maxD = Math.max(...R.dist.map((x) => x.n));
    const slots = Object.entries(R.slots).sort((a, b) => b[1] - a[1]);
    const shortNow = D.hours.filter((x) => x.short).map((x) => x.h);
    const match = slots.filter(([h]) => shortNow.includes(+h));
    return `${head(st, D, 'reviews')}${ai(st, D, 'reviews')}
    <section class="kpis">
      ${kpi('平均星等', `${R.avg.toFixed(2)}★`, `近 30 天 ${R.n} 則`)}
      ${kpi('好評（4–5★）', `${R.sent.pos}`, pct(R.sent.pos / R.n))}
      ${kpi('負評（1–2★）', `${R.sent.neg}`, pct(R.sent.neg / R.n))}
      ${kpi('待回覆', `${R.unreplied.length}`, '負評 24 小時內回覆')}
    </section>
    <div class="g g12">
      <div class="g">
        <section class="pn"><h2>星等分佈</h2><div class="rows">${R.dist.map((x) => `<div class="row"><span class="t">${x.s} 星</span><span class="bar"><i style="width:${maxD ? (x.n / maxD) * 100 : 0}%;background:${x.s <= 2 ? 'var(--s1)' : x.s === 3 ? 'var(--s3)' : 'var(--fc)'}"></i></span><span class="v">${x.n}</span></div>`).join('')}</div></section>
        <section class="pn"><h2>自動分類</h2><div class="rows">${R.cats.map((c) => `<div class="row"><span class="t">${c.c}</span><span class="note">${c.n} 則・負評 ${c.neg}</span><span class="v">${c.avg ? `${c.avg.toFixed(1)}★` : '—'}</span></div>`).join('')}</div></section>
        <section class="pn flat"><h2>AI 情緒分析</h2>
          <p>正面 ${R.sent.pos}・中性 ${R.sent.mid}・負面 ${R.sent.neg}。最常見的抱怨是<b>等太久</b>（${R.waitRv.length} 則），時段集中在 ${slots.map(([h, n]) => `${h}:00（${n} 則）`).join('、') || '—'}。</p>
          <p class="mt">${match.length ? `<b class="dn">和今天的排班缺口重疊：${match.map(([h]) => `${h}:00`).join('、')}。</b>補上人力之後，這類評論應該會減少。` : '今天的班表已經補上這些時段的人力。'}</p>
          <p class="mt">好評最常提到：牛腱軟嫩、湯頭、服務親切。</p>
          <div class="mt" style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn sm p" data-act="go" data-v="schedule">去調整排班</button>${sopBtn('SOP-02')}${sopBtn('MKT-01')}</div></section>
      </div>
      <section class="pn"><h2>Google 評論<span class="r">${list.length} 則</span></h2>
        <div class="filters">${[['all', '全部'], ['todo', '待回覆'], ['neg', '負評']].concat(S.reviewCats.map((c) => [c, c])).map(([k, n]) => `<button data-act="rvf" data-f="${esc(k)}" aria-pressed="${f === k}">${n}</button>`).join('')}</div>
        ${list.map((r) => `<div class="rv"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><span class="st ${r.star <= 2 ? 'bad' : ''}" aria-label="${r.star} 星">${'★'.repeat(r.star)}${'☆'.repeat(5 - r.star)}</span><span class="chip">${esc(r.cat)}</span><span class="chip ${r.star >= 4 ? 'green' : r.star === 3 ? 'amber' : 'red'}">${r.star >= 4 ? '正面' : r.star === 3 ? '中性' : '負面'}</span><span class="note">${r.ago ? `${r.ago} 天前` : `今天 ${hm(r.t)}`}・${r.slot}:00 時段</span>${r.fresh ? '<span class="chip red">新</span>' : ''}</div>
          <p>${esc(r.text)}</p>
          ${r.replied ? `<div class="rep">店家回覆：${esc(r.reply || '已於 Google 回覆')}</div>` : ui.replying === r.id ? `<textarea id="rp-${r.id}" aria-label="回覆內容">${esc(draft(r))}</textarea><div style="display:flex;gap:8px;margin-top:6px"><button class="btn sm p" data-act="send" data-id="${r.id}">送出回覆</button><button class="btn sm" data-act="reply" data-id="">取消</button></div>` : `<button class="btn sm" data-act="reply" data-id="${r.id}">AI 回覆草稿</button>`}
        </div>`).join('') || '<p class="empty">沒有符合的評論。</p>'}
      </section>
    </div>
    ${foot()}`;
  };

  /* ================= 知識中心 ================= */
  V.knowledge = function knowledge(st, D) {
    const a = ui.answer;
    const f = ui.docf;
    const docs = S.docs.filter((d) => f === 'all' || d.cat === f);
    const related = (id) => D.tasks.filter((t) => t.sop === id).length;
    return `${head(st, D, 'knowledge')}${ai(st, D, 'knowledge')}
    <section class="pn"><h2>今天想找什麼答案？</h2>
      <form class="ask" data-form="ask"><input id="q" name="q" type="search" placeholder="例如：客人說湯太鹹怎麼辦？" autocomplete="off" value="${a ? esc(a.q) : ''}"><button class="btn p" type="submit">問</button></form>
      <div class="filters mt">${S.quickAsks.map((q) => `<button data-act="qa" data-q="${esc(q)}" aria-pressed="false">${esc(q)}</button>`).join('')}</div>
      ${a ? (a.doc ? `<div class="ans"><p class="note">出自 ${esc(a.doc.id)}《${esc(a.doc.title)}》${esc(a.doc.ver)}・共 ${a.doc.pages} 頁</p><ol>${a.all.map((s) => `<li class="${a.steps.some((x) => x.i === s.i) ? 'hit' : ''}">${esc(s.s)}</li>`).join('')}</ol><p class="mt"><button class="btn sm" data-act="sop" data-id="${esc(a.doc.id)}">打開完整文件</button></p></div>` : `<div class="ans"><b>知識庫還沒有這個答案。</b><p class="note">已轉成店長任務「補充 SOP」，補上之後大家都查得到。現在先問店長或組長。</p></div>`) : ''}
    </section>
    <section class="pn mt"><h2>文件<span class="r">${S.docs.length} 份・括號是今天連到的任務數</span></h2>
      <div class="filters">${[['all', '全部']].concat(Object.entries(S.docCats)).map(([k, n]) => `<button data-act="docf" data-c="${k}" aria-pressed="${f === k}">${k === 'all' ? n : `${k} ${n}`}</button>`).join('')}</div>
      <div class="docs">${docs.map((d) => `<button class="doc" data-act="sop" data-id="${d.id}"><div class="meta"><span class="code">${d.id}</span><span>${S.docCats[d.cat]}</span></div><h3>${esc(d.title)}</h3><div class="meta">${d.ver}・${d.pages} 頁${related(d.id) ? `・今日任務 ${related(d.id)}` : ''}</div></button>`).join('')}</div>
    </section>
    ${st.qa.length ? `<section class="pn mt"><h2>最近的提問<span class="r">今天 ${st.asked} 次</span></h2><div class="list">${st.qa.slice(0, 6).map((q) => `<div class="li"><span class="tm">${hm(q.t)}</span><div class="m"><b>${esc(q.q)}</b><p>${esc(q.who)}・${q.doc ? `找到 ${esc(q.doc)}` : '查不到，已轉為補充 SOP 任務'}</p></div></div>`).join('')}</div></section>` : ''}
    ${foot()}`;
  };

  /* ================= 市場趨勢 ================= */
  V.trends = function trends(st, D) {
    if (!can(st, 'trends')) return lock(st, 'trends');
    const T = S.trends;
    const share = (id) => { const x = D.items.find((m) => m.id === id); return D.revenue ? x.rev / D.revenue : 0; };
    return `${head(st, D, 'trends', '<span class="chip">示範資料・每週更新</span>')}${ai(st, D, 'trends')}
    <section class="g g3">${T.insights.map((x) => `<article class="pn"><span class="chip">${esc(x.tag)}</span><h2 class="mt">${esc(x.title)}</h2><p class="note">${esc(x.body)}</p></article>`).join('')}</section>
    <div class="g g21 mt">
      <section class="pn"><h2>市場熱度：湯麵類一路往上<span class="r">搜尋指數，近 8 週</span></h2>
        <div class="legend">${T.heat.map((s, i) => `<span><i class="ln" style="background:var(--s${i + 1})"></i>${esc(s.name)}</span>`).join('')}</div>
        <div class="fig" data-c="heat"><svg role="img" aria-label="近 8 週搜尋熱度"></svg></div></section>
      <section class="pn"><h2>熱搜關鍵字</h2><div class="rows">${T.keywords.map(([k, v], i) => `<div class="row"><span class="t">${i + 1}. ${esc(k)}</span><span class="bar"><i style="width:${v}%;background:${i < 2 ? 'var(--s1)' : 'var(--fc)'}"></i></span><span class="v">${v}</span></div>`).join('')}</div></section>
    </div>
    <section class="pn mt"><h2>趨勢對照我們的菜單</h2><div class="scroll"><table><thead><tr><th>市場趨勢</th><th>對應品項</th><th class="n">今日營收占比</th><th>下一步</th></tr></thead><tbody>
      <tr><td>牛肉麵搜尋 +48%</td><td>紅燒牛肉麵</td><td class="n">${pct(share('m1'))}</td><td>維持主力；牛腱漲價，先試算調價</td></tr>
      <tr><td>「番茄牛肉麵」熱搜第 2</td><td>番茄牛肉麵</td><td class="n">${pct(share('m2'))}</td><td>占比偏低：做成外送一人套餐</td></tr>
      <tr><td>酸辣湯 +65%</td><td>酸辣湯餃</td><td class="n">${pct(share('m5'))}</td><td>晚間加推，搭配滷味拼盤</td></tr>
      <tr><td>一人小火鍋持平</td><td>酸菜白肉鍋（新品）</td><td class="n">—</td><td>上市前先發預告，看點擊再備料</td></tr>
    </tbody></table></div></section>
    ${foot()}`;
  };

  /* ================= 營運流程：聯動地圖＋一日流程＋顧客動線＋權限 ================= */
  V.flow = function flow(st, D) {
    const beef = D.inv.find((i) => i.id === 'beef');
    const nx = OS.sched.shifts(st, 1).length;
    const nextGap = D.gaps.find((x) => x.h * 60 > D.now) || D.gaps[0];
    const node = (label, value, view, bad) => `<button class="node ${bad ? 'bad' : ''}" data-act="go" data-v="${can(st, view) ? view : 'flow'}"><small>${label}</small><b>${value}</b><small>${OS.VIEWS[view].name}${can(st, view) ? '' : '（無權限）'}</small></button>`;
    const chain = (title, nodes) => `<div class="mt"><h3 style="font-size:15px;margin-bottom:6px">${title}</h3><div class="chain">${nodes.join(I.arr)}</div></div>`;
    const lanes = [
      ['員工', ['打卡、換制服', '開店任務打勾（溫度、備料、清潔）', '看今日主推'], ['照 SOP-02 分工出餐', '等候超過 15 分鐘主動告知', '查知識中心處理客訴'], ['午後清潔、溫度第二次記錄', '驗收到貨（OPS-01）', '申請換班／請假、登記可上班時段'], ['晚間補料', '加推套餐', '外送備餐時間確認'], ['盤點高價食材（OPS-03）', '設備清潔、關瓦斯', '下班打卡']],
      ['店長', ['看工作台：AI 建議、異常提醒', '主持 5 分鐘朝會', '確認到班人數'], ['盯出餐時間與在班人數', '處理遲到、臨時調人', '進廚房支援出餐口'], ['依建議一鍵叫貨', '補晚間人力缺口', '回覆 Google 評論'], ['盯時段營收與停售品項', '處理現場客訴', '交代外場加推'], ['日結對帳、看盤點耗損', '核准換班與請假', '週四：AI 排下週班表→微調→發布']],
      ['老闆／總部', ['看昨日日結與健康度', '發布公告、SOP 更新'], ['（不用在現場）', '異常時收到通知'], ['看成本結構與毛利', '多店比較', '核定調價'], ['看即時營收', '看市場趨勢'], ['看本月預估', '規劃下週行銷檔期']],
      ['系統自動', ['依同星期資料產生預估單量', '套用天氣、活動情境', '算出各時段需要人數'], ['每張單扣庫存、算出餐時間', '缺料時自動停售'], ['預估用完時間、產生叫貨建議', '到貨後自動入庫'], ['人力缺口提醒', '新評論分類與情緒分析'], ['彙整日結、更新月報', '耗損偏高自動派份量抽查', 'LINE 推播班表與異動']],
    ];
    const perm = [['門市工作台', '自己的任務、班、公告', '全店', '全店'], ['營運總覽（財務）', '—', '—', '完整'], ['營收與銷售', '—', '完整', '完整'], ['排班中心', '自己的班、可上班時段、請假／換班申請', '排班、AI 排班、核准、勞基法檢查', '完整＋人力成本'], ['門市營運', '出勤、庫存（唯讀）、盤點', '出勤、叫貨、盤點', '完整＋人力成本'], ['客服與輿情', '—', '回覆評論', '完整'], ['知識中心', '查詢', '查詢＋補充 SOP', '查詢＋發布 SOP'], ['市場趨勢', '—', '—', '完整'], ['營運流程', '看', '看', '看']];
    const pidx = S.phases.findIndex((p) => p.id === D.phase.id);
    return `${head(st, D, 'flow')}${ai(st, D, 'flow')}
    <section class="pn"><h2>聯動地圖：一個動作，四條線一起動<span class="r">數字是即時的，點一下進到該模組</span></h2>
      ${chain('1　銷售 → 庫存 → 叫貨 → 成本', [node('今日已售', `${D.items.reduce((n, x) => n + x.q, 0)} 份`, 'sales'), node('牛腱剩餘', qty(beef.stock, beef.unit), 'ops', beef.status !== 'ok'), node('叫貨在途', `${st.pos.filter((p) => p.st === 'sent').length} 張`, 'ops'), node('本月食材成本率', pct(D.month.food / Math.max(1, D.month.revenue), 1), 'overview')])}
      ${chain('2　預估 → 人力需求 → 排班 → 人力成本', [node('下個尖峰預估', nextGap ? `${nextGap.f} 單` : `${Math.round(D.remainOrders)} 單`, 'sales'), node('需要人數', nextGap ? `${nextGap.need} 人` : '足夠', 'schedule'), node('已排人數', nextGap ? `${nextGap.sched} 人` : '足夠', 'schedule', !!nextGap), node('今日人力成本', money(D.laborToday), 'ops')])}
      ${chain('3　人力 → 出餐速度 → 評論 → 改善', [node('現在在班／需要', `${D.onDuty.length}/${D.needNow}`, 'ops', D.onDuty.length < D.needNow), node('近一小時出餐', `${Math.round(D.recentWait)} 分`, 'sales', D.recentWait > 15), node('等太久的評論', `${D.rv.waitRv.length} 則`, 'reviews', D.rv.unreplied.length > 0), node('AI 建議', '補人力＋回覆', 'home')])}
      ${chain('4　任務 → SOP → 稽核 → 健康度', [node('到期任務完成', pct(D.taskRate), 'home', D.taskRate < 0.9), node('今天查 SOP', `${st.asked} 次`, 'knowledge'), node('稽核倒數', `${(st.events.find((e) => e.type === 'audit') || { d: '—' }).d} 天`, 'home'), node('門市健康度', `${D.healthScore}`, 'overview', D.healthScore < 75)])}
      ${chain('5　情境 → 預估 → 下週班表 → LINE 通知', [node('今日情境', `${S.weather[st.factors.weather].name}・${S.promo[st.factors.promo].name}`, 'home'), node('全日預估', `${OS.sum(OS.HOURS, (h) => OS.fc(st, h))} 單`, 'sales'), node('下週班表', nx ? (st.pub ? '已發布' : `草稿 ${nx} 班`) : '未排', 'schedule', !st.pub), node('LINE 通知', `${st.msgs.length} 則`, 'schedule')])}
      ${chain('6　盤點 → 耗損 → 份量抽查 → 毛利', [node('今日盤點', st.counts.length ? `${new Set(st.counts.map((c) => c.iid)).size} 項` : '未盤點', 'ops', !st.counts.length && D.now >= 20 * 60), node('耗損金額', money(D.countLoss), 'ops', D.countLoss > 500), node('份量抽查任務', st.tasks.some((t) => t.key === 'portion') ? '已派發' : '不需要', 'home'), node('本月毛利率', pct(D.month.gross / Math.max(1, D.month.revenue), 1), 'overview')])}
    </section>
    <section class="pn mt"><h2>一日營運流程：誰在什麼時候做什麼<span class="r">紅底是現在的階段</span></h2>
      <div class="scroll"><table class="lane stack"><thead><tr><th>角色</th>${S.phases.map((p, i) => `<th class="${i === pidx ? 'now' : ''}">${p.name}<br><span class="note">${hm(p.s)}–${hm(p.e)}</span></th>`).join('')}</tr></thead><tbody>
      ${lanes.map(([r, ...cells]) => `<tr><th>${r}</th>${cells.map((c, i) => `<td class="${i === pidx ? 'now' : ''}"><ul>${c.map((x) => `<li>${x}</li>`).join('')}</ul></td>`).join('')}</tr>`).join('')}
      </tbody></table></div></section>
    <section class="pn mt"><h2>顧客動線（人流）與每一站的數據</h2>
      <div class="journey">
        <div class="stn"><b>進店／候位</b><span class="v">${Math.round((D.hours.find((x) => x.cur) || { f: 0 }).f * 1.9)} 人/時</span><small>依預估單量 × 每單人數</small><small>負責：外場・BR-01</small></div>
        <div class="stn"><b>點餐</b><span class="v">${money(D.avgTicket)}</span><small>平均客單價・POS</small><small>負責：櫃台・加推套餐</small></div>
        <div class="stn"><b>廚房製作</b><span class="v">${D.onDuty.filter((sh) => OS.staffOf(st, sh.sid).area === 'kitchen').length} 人</span><small>在班廚房人力</small><small>負責：主廚・SOP-05</small></div>
        <div class="stn"><b>出餐</b><span class="v">${Math.round(D.recentWait)} 分</span><small>近一小時平均</small><small>負責：出餐口・SOP-02</small></div>
        <div class="stn"><b>用餐</b><span class="v">${S.store.seats} 席</span><small>翻桌看尖峰時段</small><small>負責：外場巡桌</small></div>
        <div class="stn"><b>結帳／外帶取餐</b><span class="v">${D.orders} 單</span><small>內用 ${D.ch[0].n}・外帶 ${D.ch[1].n}・外送 ${D.ch[2].n}</small><small>負責：櫃台</small></div>
        <div class="stn"><b>離店評論</b><span class="v">${D.rv.avg.toFixed(1)}★</span><small>待回覆 ${D.rv.unreplied.length} 則</small><small>負責：店長・MKT-01</small></div>
      </div></section>
    <section class="pn mt"><h2>角色權限（RBAC）<span class="r">右上角可切換角色試看</span></h2>
      <div class="scroll"><table class="stack"><thead><tr><th>模組</th><th>員工</th><th>店長</th><th>老闆／總部</th></tr></thead><tbody>${perm.map((p) => `<tr>${p.map((c, i) => `<td>${i ? (c === '—' ? '<span class="note">—</span>' : c) : `<b>${c}</b>`}</td>`).join('')}</tr>`).join('')}</tbody></table></div></section>
    ${foot()}`;
  };

  /* ================= 對話框 ================= */
  V.sopModal = function sopModal(st, D, id) {
    const d = S.docs.find((x) => x.id === id);
    if (!d) return '';
    const ts = D.tasks.filter((t) => t.sop === id);
    return `<h2>${esc(d.title)}</h2><p class="note">${d.id}・${S.docCats[d.cat]}・${d.ver}・${d.pages} 頁</p><ol class="mt">${d.steps.map((s) => `<li style="margin:6px 0">${esc(s)}</li>`).join('')}</ol>${ts.length ? `<h3 class="mt" style="font-size:15px">今天用到這份文件的任務</h3><div class="list">${ts.map((t) => `<div class="li"><span class="tm">${hm(t.due)}</span><div class="m"><b>${esc(t.title)}</b><p>${t.done ? `已完成・${esc(t.doneBy || '')}` : t.overdue ? '逾時' : '待辦'}</p></div></div>`).join('')}</div>` : ''}<div class="acts"><button class="btn" data-act="close">關閉</button></div>`;
  };
  const times = (from, to, sel) => { let h = ''; for (let m = from; m <= to; m += 30) h += `<option value="${m}" ${m === sel ? 'selected' : ''}>${hm(m)}</option>`; return h; };
  V.shiftModal = function shiftModal(st, D, a) {
    const w0 = +(a.w || 0);
    const av0 = ((st.avail[a.sid] || [])[+a.d]) || 'all';
    const sh = a.id ? st.shifts.find((x) => x.id === a.id) : { sid: a.sid, d: +a.d, w: w0, s: av0 === 'am' ? 10 * 60 + 30 : 17 * 60, e: av0 === 'am' ? 14 * 60 + 30 : 21 * 60 };
    if (!sh) return '<h2>這個班已經不在了</h2><div class="acts"><button class="btn" data-act="close">關閉</button></div>';
    const s = OS.staffOf(st, sh.sid);
    const w = sh.w || 0;
    const L = OS.sched.law(st, w);
    const av = (st.avail[s.id] || [])[sh.d] || 'all';
    const lv = st.leaves.find((l) => l.sid === s.id && l.w === w && l.d === sh.d && l.st === 'pending');
    const iss = a.id ? L.issues.filter((i) => i.id === a.id) : [];
    return `<h2>${a.id ? '調整班別' : '加班'}：${esc(s.name)}</h2><p class="note">${OS.dayName(sh)}・時薪 ${money(s.wage)}・這週已排 ${L.per[s.id].hours} 小時・可上班：${S.availName[av]}${sh.draft ? '・草稿' : ''}</p>
      ${iss.map((i) => `<p class="warnbox ${i.lvl}">${esc(i.rule)}：${esc(i.text)}</p>`).join('')}${lv ? `<p class="warnbox">這天有待核准的請假${lv.why ? `（${esc(lv.why)}）` : ''}</p>` : ''}
      <div class="two"><label class="field">上班<select id="sh-s">${times(9 * 60, 21 * 60, sh.s)}</select></label><label class="field">下班<select id="sh-e">${times(10 * 60, 22 * 60, sh.e)}</select></label></div>
      <p class="note mt">存檔時會先做勞基法檢查；人力覆蓋、出餐預估、人力成本和 AI 建議會一起重算。</p>
      <div class="acts">${a.id ? `<button class="btn" data-act="shift-del" data-id="${a.id}">刪除這個班</button>` : ''}<button class="btn" data-act="close">取消</button><button class="btn p" data-act="shift-save" data-id="${a.id || ''}" data-sid="${sh.sid}" data-d="${sh.d}" data-w="${w}">存檔</button></div>`;
  };
  V.swapModal = function swapModal(st, D, id) {
    const sh = st.shifts.find((x) => x.id === id);
    const me = OS.staffOf(st, sh.sid);
    const w = sh.w || 0;
    const L = OS.sched.law(st, w);
    const mates = st.staff.filter((s) => s.id !== me.id && s.area !== 'manager'
      && !st.shifts.some((x) => x.sid === s.id && (x.w || 0) === w && x.d === sh.d && x.s < sh.e && x.e > sh.s)
      && !st.leaves.some((l) => l.sid === s.id && l.w === w && l.d === sh.d && l.st !== 'no'));
    return `<h2>申請換班</h2><p class="note">${OS.dayName(sh)} ${hm(sh.s)}–${hm(sh.e)}・依 HR-01，先找好代班同事</p>
      <label class="field">代班同事<select id="sw-to">${mates.map((s) => `<option value="${s.id}">${esc(s.name)}（${esc(s.title)}・${w ? '下週' : '本週'} ${L.per[s.id].hours}h・${S.availName[(st.avail[s.id] || [])[sh.d] || 'all']}）</option>`).join('')}</select></label>
      <label class="field">原因<input id="sw-why" maxlength="40" placeholder="例如：學校考試"></label>
      <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="swap-send" data-id="${id}" ${mates.length ? '' : 'disabled'}>送出申請</button></div>`;
  };
  V.endModal = function endModal(st, D) {
    const gm = D.revenue ? (D.revenue - D.foodToday) / D.revenue : 0;
    return `<h2>今日日結</h2><p class="note">${OS.dateLabel(D.day.date)}・${S.store.name}</p>
      <div class="kpis mt">${kpi('營收', money(D.revenue), `目標達成 ${pct(D.ach)}`, D.ach)}${kpi('單數', `${D.orders}`, `客單價 ${money(D.avgTicket)}`)}${kpi('毛利率', pct(gm, 1), `食材 ${money(D.foodToday)}`)}${kpi('人力成本', money(D.laborToday), `占營收 ${pct(D.laborToday / Math.max(1, D.revenue), 1)}`)}</div>
      <div class="list">
        <div class="li"><div class="m"><b>錯失營收 ${money(D.lost)}</b><p>${D.lost ? D.items.filter((x) => x.lostQty).map((x) => `${esc(x.name)} ${x.lostQty} 份`).join('、') : '今天沒有斷貨'}</p></div></div>
        <div class="li"><div class="m"><b>平均出餐 ${Math.round(D.avgWait)} 分鐘</b><p>超過 15 分鐘的時段：${D.hours.filter((x) => x.wait > 15).map((x) => `${x.h}:00`).join('、') || '無'}</p></div></div>
        <div class="li"><div class="m"><b>今天新評論 ${st.reviews.filter((r) => r.fresh).length} 則</b><p>${st.reviews.filter((r) => r.fresh).map((r) => `${r.star}★`).join('、') || '—'}</p></div></div>
        <div class="li"><div class="m"><b>任務完成 ${D.tasks.filter((t) => t.done).length}/${D.tasks.length}</b><p>門市健康度 ${D.healthScore}</p></div></div>
        <div class="li"><div class="m"><b>明天要叫的貨</b><p>${D.inv.filter((i) => i.stock < i.par * 0.6).map((i) => `${esc(i.name)} ${qty(Math.ceil((i.par - i.stock) / i.step) * i.step, i.unit)}`).join('、') || '庫存足夠'}</p></div></div>
      </div>
      <div class="acts"><button class="btn" data-act="close">關閉</button><button class="btn p" data-act="reset">重新開始這一天</button></div>`;
  };
  V.drawer = function drawer(st) {
    const t = ui.dtab || 'log';
    const msgs = OS.msgFor(st, st.role, st.me);
    const tabs = `<div class="filters" role="group" aria-label="切換" style="margin-top:10px">${[['log', '聯動紀錄'], ['line', `LINE 通知 ${msgs.length}`]].map(([k, n]) => `<button data-act="dtab" data-t="${k}" aria-pressed="${t === k}">${n}</button>`).join('')}</div>`;
    if (t === 'line') {
      return `${tabs}<p class="note">正式版用 LINE 官方帳號推播；這裡預覽${st.role === 'staff' ? '你' : '全店'}收到的訊息。</p>${msgs.map((m) => `<div class="msg"><div class="h"><span class="to">給 ${esc(whoTo(st, m.to))}</span><span class="tm">${hm(m.t)}</span></div><p>${esc(m.text)}</p></div>`).join('') || '<p class="empty">還沒有通知。</p>'}`;
    }
    const logs = st.log.map((l, i) => `<div class="lg ${i === 0 && OS.ui.fresh ? 'new' : ''}"><div class="h"><span class="tm">${hm(l.t)}</span><b>${esc(l.text)}</b></div>${l.chain.length ? `<ol>${l.chain.map((c) => `<li>${esc(c)}</li>`).join('')}</ol>` : ''}</div>`).join('');
    return `${tabs}<p class="note">每個動作牽動了哪些模組，從上到下依時間排。</p>${logs}`;
  };
})();
