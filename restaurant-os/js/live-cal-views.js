/* 行事曆頁：月曆（週一開始）＋點日子看那天的事＋固定事項一覽＋下載到手機行事曆。
   資料都從 L.cal / L.calSum / L.ics 來（live-cal.js）；每一件事點開是數字說明 'cal'。 */
(function () {
  const OS = window.OS;
  const L = OS.live;
  const V = OS.lv;
  const ui = OS.lui;
  const esc = OS.esc;
  const { hm } = OS;
  const whyAttr = V.whyAttr;

  const curYm = (D) => {
    const now = D.now.date.slice(0, 7);
    const ym = ui.calYm || now;
    // 只看前後 12 個月
    return ym < L.calMonAdd(now, -12) || ym > L.calMonAdd(now, 12) ? now : ym;
  };
  const kpiBtn = (k, a, l, v, d) => `<button class="kpi lnk" ${whyAttr(k, a)}><span class="l">${l}<span class="hint">怎麼算 ›</span></span><span class="v">${v}</span>${d ? `<span class="d">${d}</span>` : ''}</button>`;
  const when = (x) => (x.t != null ? `${hm(x.t)}${x.t2 != null ? `–${hm(x.t2)}` : ''} ` : '');

  V.cal = function cal(st, D) {
    const ym = curYm(D);
    const M = L.cal(st, D, ym);
    const S = L.calSum(st, D, ym);
    const mgr = D.mgr;
    const F = mgr && L.CAL_GROUP[ui.calF] ? ui.calF : 'all';
    const keep = (x) => F === 'all' || x.grp === F;
    const today = D.now.date;
    const sel = ui.calDay && ui.calDay.slice(0, 7) === ym ? ui.calDay : today.slice(0, 7) === ym ? today : (M.ev.find(keep) || { date: M.first }).date;
    const views = V.navFor(st, D);
    const m = +ym.slice(5);
    const y = +ym.slice(0, 4);
    const thisYm = today.slice(0, 7);

    const nav = `<div class="calnav" role="group" aria-label="切換月份"><button class="btn sm" data-act="calMon" data-v="-1" aria-label="上個月">‹</button><b data-nowhy>${y} 年 ${m} 月</b><button class="btn sm" data-act="calMon" data-v="1" aria-label="下個月">›</button>${ym !== thisYm ? '<button class="btn sm" data-act="calMon" data-v="0">回到這個月</button>' : ''}</div>`;

    const hi = S.week.filter((x) => x.lvl === 'high').length;
    const kpis = `<section class="kpis">
      ${kpiBtn('calSum', 'today', '今天', `${S.today.length} 件`, S.today.length ? esc(S.today.slice(0, 2).map((x) => x.short).join('、')) : '沒有事')}
      ${kpiBtn('calSum', 'week', '接下來 7 天', `${S.week.length} 件`, hi ? `<b class="dn">${hi} 件已逾期</b>` : mgr ? '班、到貨、期限、固定事項' : '你的班和期限')}
      ${kpiBtn('calSum', `mon:${ym}`, `${m} 月`, `${M.ev.length} 件`, Object.entries(L.CAL_GROUP).map(([g, n]) => [n, M.ev.filter((x) => x.grp === g).length]).filter(([, n]) => n).map(([g, n]) => `${g} ${n}`).join('・') || '沒有事')}
      ${mgr ? kpiBtn('calSum', 'late', '過了還沒打勾', `${S.late.length} 件`, S.late.length ? '固定事項（30 天內）' : '固定事項都打勾了') : ''}
    </section>`;

    const filters = mgr ? `<div class="filters" role="group" aria-label="只看哪一類">${[['all', '全部'], ...Object.entries(L.CAL_GROUP)].map(([g, n]) => `<button data-act="calF" data-v="${g}" aria-pressed="${F === g}"><i class="cg g-${g}" aria-hidden="true"></i>${n}</button>`).join('')}</div>` : '';

    const cells = M.days.map((d) => {
      const ev = d.ev.filter(keep);
      const more = ev.length - 3;
      // 名稱由格子內容組成（日期數字＋只給螢幕閱讀器的字），不用 aria-label：畫面上的字一定在名稱裡
      const sr = `${ev.length ? `${ev.length} 件事，${ev.slice(0, 4).map((x) => x.short).join('、')}` : '沒有事'}`;
      // 國定假日：日期紅字、格子裡寫假日名稱（手機只留紅字，名稱給螢幕閱讀器）；補假用灰字
      const ho = d.holi;
      return `<button class="cd${d.out ? ' out' : ''}${d.today ? ' td' : ''}${ho ? (ho.pay ? ' hol' : ' obs') : ''}" data-act="calDay" data-v="${d.date}" aria-pressed="${d.date === sel}"><span class="dn2"><span class="vh">${+d.date.slice(5, 7)} 月 </span>${+d.date.slice(8)}<span class="vh"> 日（${OS.WEEK[L.dowOf(d.date)]}）${d.today ? '，今天' : ''}${ho ? '，' : '：'}</span></span>${ho ? `<span class="hn">${esc(ho.name)}</span><span class="vh">：</span>` : ''}<span class="evs" aria-hidden="true">${ev.slice(0, 3).map((x) => `<i class="e g-${x.grp}${x.lvl ? ` ${x.lvl}` : ''}${x.done ? ' ok' : ''}"><span>${esc(x.short)}</span></i>`).join('')}${more > 0 ? `<i class="more">+${more}</i>` : ''}</span><span class="vh">${esc(sr)}</span></button>`;
    }).join('');
    // 這個月的國定假日（點開看那天排了誰、多付多少、期限順延）；人事總處還沒公布的年份先不標
    const holi = M.holi.length ? `<p class="holis">${M.holi.map((h) => `<button class="lnk${h.pay ? '' : ' obs'}" ${whyAttr('holi', h.date)}>${L.dayLabel(h.date)} ${esc(h.name)}${h.pay ? '' : '（公家機關）'}</button>`).join('')}</p>`
      : !M.known ? `<p class="note" data-nowhy>${y} 年的國定假日人事行政總處還沒公布（通常前一年年中公布），這個月先不標假日、期限也只跳過週六日。</p>` : '';
    const grid = `<section class="pn mt" id="calgrid"><h2>月曆<span class="r">點日子看那天的事</span></h2>
      ${filters}${holi}
      <div class="calg" role="group" aria-label="月曆">${OS.WEEK.map((w, i) => `<span class="cw${i > 4 ? ' we' : ''}" aria-hidden="true">${w}</span>`).join('')}${cells}</div>
      <p class="note calk" data-nowhy>${Object.entries(L.CAL_GROUP).map(([g, n]) => `<i class="cg g-${g}"></i>${n}`).join('')}<i class="cg high"></i>逾期<i class="cg hol"></i>國定假日</p></section>`;

    const dayEv = L.calRange(st, D, sel, sel).filter(keep);
    const goBtn = (x) => (x.go && views.includes(x.go) ? `<button class="btn sm" data-act="go" data-v="${x.go}" data-nowhy>到${V.NAME[x.go]}<span class="vh">：${esc(x.title)}</span> ›</button>` : '');
    const doneBtn = (x) => {
      if (x.kind !== 'rt' || !mgr || sel > L.addDays(today, 31)) return '';
      return x.done ? `<button class="btn sm" data-act="calDone" data-id="${x.rt}" data-v="${x.date}" data-undo="1">改回還沒做<span class="vh">：${esc(x.title)}</span></button>`
        : `<button class="btn sm p" data-act="calDone" data-id="${x.rt}" data-v="${x.date}">完成<span class="vh">：${esc(x.title)}</span></button>`;
    };
    const sh = OS.holiOf(sel);
    const shC = sh && sh.pay ? L.holiCost(st, sel, mgr ? null : D.me.id) : null;
    const holiLi = sh ? `<div class="list"><div class="li"><span class="dot ${sh.pay ? 'high' : 'cgd g-hol'}"></span><button class="m" ${whyAttr('holi', sel)}><b>${sh.pay ? '國定假日' : '補假'}：${esc(sh.name)}</b><p>${sh.pay
      ? (mgr ? (shC.ppl.length ? `排了 ${shC.ppl.length} 人，上班工資加倍，多付 ${OS.money(shC.extra)}` : '還沒有人排班；上班的人工資加倍') : (shC.ppl.length ? '你這天有班：工資加倍' : '你這天沒有班'))
      : '公家機關、銀行放假，期限順延；民間的補假日照約定'}</p></button></div></div>` : '';
    const dayList = `<section class="pn mt" id="calday"><h2>${L.dayLabel(sel)}${sel === today ? ' <span class="chip red">今天</span>' : ''}${sh && sh.pay ? ' <span class="chip red">國定假日</span>' : ''}</h2>
      ${holiLi}${dayEv.length ? `<div class="list">${dayEv.map((x) => `<div class="li"><span class="dot ${x.lvl === 'high' ? 'high' : x.lvl === 'mid' ? 'mid' : `cgd g-${x.grp}`}"></span><button class="m" ${whyAttr('cal', x.id)}><b>${when(x)}${esc(x.title)}${x.done ? ' <span class="chip green">已完成</span>' : ''}</b><p>${esc(L.CAL_KIND[x.kind][0])}${x.sub ? `・${esc(x.sub)}` : ''}</p></button><span class="acts2">${doneBtn(x)}${goBtn(x)}</span></div>`).join('')}</div>` : `<p class="empty">這天沒有${F === 'all' ? '' : `「${L.CAL_GROUP[F]}」的`}事。</p>`}</section>`;

    const rts = L.calRtFor(st, D.me.role);
    const FREQ = [['每週', (r) => r.k === 'w'], ['每月', (r) => r.k === 'm' && !r.ms], ['單月', (r) => r.ms && r.ms.length === 6], ['每季', (r) => r.ms && r.ms.length === 4], ['每半年', (r) => r.ms && r.ms.length === 2], ['每年', (r) => r.k === 'y']];
    const rtList = rts.length ? `<section class="pn mt" id="calrt"><h2>固定事項<span class="r">${D.me.role === 'owner' ? (L.calHasMgr(st) ? '老闆和「老闆或店長」的事' : '店裡沒有店長：店長的事也排給你') : '店長和「老闆或店長」的事'}</span></h2>
      <p class="note" data-nowhy>餐廳每週、每月、每年固定要做的事：報稅、勞健保、消防、衛生、盤點、看報表。到了那天會出現在月曆上，做完按「完成」打勾。報稅、繳費這類法定期限碰到週六、日或國定假日，月曆上會寫順延到哪天（行政程序法第 48 條）；稅務期限以財政部公告為準。</p>
      <div class="rtg mt">${FREQ.map(([n, f]) => { const xs = rts.filter((x) => f(x.r)); return xs.length ? `<div><h3>${n}</h3><div class="list">${xs.map((x) => `<div class="li"><span class="dot cgd g-rt"></span><button class="m" ${whyAttr('cal', `rt||${x.id}`)}><b>${esc(x.t)}</b><p>${esc(L.calRule(x.r))}・${esc(L.CAL_WHO[x.who])}</p></button></div>`).join('')}</div></div>` : ''; }).join('')}</div></section>` : '';

    const icsN = rts.length;
    const ics = `<section class="pn mt" id="calics"><h2>加到手機行事曆</h2>
      <p data-nowhy>下載一個行事曆檔（.ics）：iPhone 點開按「加入全部」；Android 或電腦用 Google 日曆的「匯入」。裡面有接下來兩個月${mgr ? '你自己的班、問卷截止、客訴和到期的事，加上 ' + icsN + ' 項固定事項（每月、每年自動重複）' : '你的班、問卷截止和交給你的客訴'}。班表改了，再下載一次匯入，同一個班會更新，不會多一筆。</p>
      <div class="bt mt"><button class="btn p" data-act="calIcs">下載行事曆檔</button></div></section>`;

    return `<div class="head"><div><h1>行事曆</h1><p>${L.dayLabel(today)}・${esc(st.store.name)}・${mgr ? '班表、到貨、期限、每月每年固定要做的事' : '我的班、請假、問卷和期限'}</p></div><div class="r">${nav}</div></div>
      ${kpis}
      <div class="g calwrap">${grid}${dayList}</div>
      ${rtList}
      ${ics}`;
  };

  /* 動作 */
  const A = V.acts;
  A.calMon = (d, b, X) => {
    const now = X.D.now.date.slice(0, 7);
    const v = +d.v;
    ui.calYm = v ? L.calMonAdd(curYm(X.D), v) : now;
    if (ui.calYm < L.calMonAdd(now, -12) || ui.calYm > L.calMonAdd(now, 12)) { ui.calYm = curYm(X.D); X.toast('只看得到前後 12 個月'); return; }
    ui.calDay = null;
    X.render();
  };
  A.calF = (d, b, X) => { ui.calF = d.v; X.render(); };
  A.calDay = (d, b, X) => {
    ui.calDay = d.v;
    X.render();
    const el = document.querySelector(`[data-act=calDay][data-v="${d.v}"]`);
    if (el) el.focus({ preventScroll: true });
    const list = document.getElementById('calday');
    if (list && window.innerWidth < 1080) { const r = list.getBoundingClientRect(); if (r.top > window.innerHeight - 80) list.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  };
  A.calDone = (d, b, X) => X.run('calDone', { id: d.id, date: d.v, undo: !!d.undo });
  A.calIcs = (d, b, X) => {
    const r = L.ics(X.st, X.D);
    const blob = new Blob([r.text], { type: 'text/calendar;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = r.name;
    document.body.appendChild(a);
    a.click();
    a.remove(); // 按完就拿掉，不留沒有文字的連結
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    X.toast(`已下載 ${r.name}：${r.n} 件事${r.rt ? `＋${r.rt} 項固定事項` : ''}`);
  };
}());
