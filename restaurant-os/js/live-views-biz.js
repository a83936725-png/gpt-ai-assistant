/* 畫面：庫存叫貨、報表、財務、建議、客訴、Google 評論。
   從 live-views.js 拆出來，共用 OS.lvKit 的小工具；要在 live-views.js 之後載入。 */
(function () {
  const OS = window.OS;
  const S = OS.SEED;
  const L = OS.live;
  const Sch = OS.sched;
  const V = OS.lv;
  const { hm, money, pct, qty, sum } = OS;
  const { ui, esc, nm, whyAttr, kpi, sopBtn, head, alertList } = OS.lvKit;

  /* ================= 庫存叫貨 ================= */
  const stName = { out: ['red', '沒了'], low: ['red', '低於安全量'], watch: ['amber', '偏低'], ok: ['green', '足夠'] };
  V.stock = function stock(st, D) {
    const mgr = D.mgr;
    const inv = D.inv.slice().sort((a, b) => ['out', 'low', 'watch', 'ok'].indexOf(a.status) - ['out', 'low', 'watch', 'ok'].indexOf(b.status));
    const sent = st.pos.filter((p) => p.st === 'sent');
    const lastCount = st.counts[st.counts.length - 1];
    const sugN = inv.filter((i) => i.sug > 0).length;
    return `${head(st, D, '庫存叫貨', '庫存、叫貨、驗收、盤點', `${inv.length ? '<button class="btn sm p" data-act="countOpen">盤點</button>' : ''}${mgr && sugN ? `<button class="btn sm p" data-act="orderOpen">照建議叫貨（${sugN} 項）</button>` : ''}${mgr ? '<button class="btn sm" data-act="impOpen">匯入</button>' : ''}${mgr ? '<button class="btn sm" data-act="ingNew">新增食材</button>' : ''}`)}
    <section class="kpis">
      ${kpi('要處理的食材', `${inv.filter((i) => i.status === 'out' || i.status === 'low').length} 項`, '沒了或低於安全量', null, ['invLow'])}
      ${kpi('上次盤點', lastCount ? L.md(lastCount.date) : '還沒盤', lastCount ? `${hm(lastCount.at)}・${nm(st, lastCount.by)}` : '每天打烊盤高價食材', null, ['lastCount'])}
      ${kpi('用量異常', `${inv.filter((i) => i.odd).length} 項`, '比過去平均多 25% 以上', null, ['oddN'])}
    </section>
    ${mgr && V.planSection ? V.planSection(st, D) : ''}
    ${sent.length ? `<section class="pn mt" id="recv"><h2>等待驗收<span class="r"><button class="lnk" ${whyAttr('inbound', '')}>${sent.length} 張在途</button></span></h2><div class="list">${sent.map((p) => { const i = st.ing.find((x) => x.id === p.iid); return i ? `<div class="li"><span class="tm" ${whyAttr('po', p.id)}>${esc(p.id.slice(3))}</span><button class="m" ${whyAttr('po', p.id)}><b>${esc(i.name)} ${qty(p.qty, i.unit)}</b><p>${esc(p.sup)}・${L.md(p.date)} ${hm(p.at)} 叫貨・${p.ship ? `<span class="chip green">總部 ${L.md(p.ship.date)} ${hm(p.ship.at)} 已出貨</span>・` : st.hq && p.sup === '中央廚房' ? '總部還沒出貨・' : ''}${L.dueText(p, D.now)}</p></button><button class="btn sm p" data-act="receive" data-id="${p.id}">驗收</button></div>` : ''; }).join('')}</div></section>` : ''}
    <section class="pn mt" id="inv"><h2>原物料庫存<span class="r">黑線＝安全量</span></h2>
      ${inv.length ? `<div class="rows">${inv.map((i) => `<div><div class="row"><span class="t">${esc(i.name)}</span><span class="bar"><i style="width:${Math.min(100, (Math.max(0, i.stock) / Math.max(0.01, i.par)) * 100).toFixed(1)}%;background:${i.status === 'ok' ? 'var(--green)' : i.status === 'watch' ? 'var(--s3)' : 'var(--s1)'}"></i><span class="safety" style="left:${Math.min(100, (i.safety / Math.max(0.01, i.par)) * 100).toFixed(1)}%"></span></span><button class="v lnk" ${whyAttr('ing', i.id)} aria-label="${esc(i.name)} ${qty(Math.max(0, i.stock), i.unit)}，看怎麼算">${qty(Math.max(0, i.stock), i.unit)}</button></div>
        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:4px 0 8px;font-size:13px"><span class="ib" ${whyAttr('ing', i.id)}><span class="chip ${stName[i.status][0]}">${stName[i.status][1]}</span>${i.inQty ? `<span class="chip">在途 ${qty(i.inQty, i.unit)}</span>` : ''}${i.last != null ? `<span class="note">上次用 ${qty(i.last, i.unit)}${i.avg != null ? `・平均 ${qty(i.avg, i.unit)}` : ''}</span>` : ''}${i.odd ? '<span class="chip amber">用量偏多</span>' : ''}</span>${mgr ? `<span style="margin-left:auto;display:flex;gap:6px">${i.sug ? `<button class="btn sm ${i.status === 'out' || i.status === 'low' ? 'p' : ''}" data-act="order" data-id="${i.id}">叫貨 ${qty(i.sug, i.unit)}</button>` : ''}<button class="btn sm" data-act="ingEdit" data-id="${i.id}">編輯</button></span>` : ''}</div></div>`).join('')}</div>` : `<p class="empty">還沒有食材。${mgr ? '按右上角「新增食材」。' : ''}</p>`}
      </section>
    ${mgr && st.pos.length ? `<section class="pn mt" id="pos"><h2>叫貨紀錄<span class="r" data-nowhy>最近 20 張</span></h2><div class="scroll"><table><thead><tr><th>單號</th><th>品項</th><th class="n">數量</th><th class="n">金額</th><th>供應商</th><th class="n">日期</th><th>狀態</th></tr></thead><tbody>${st.pos.slice(-20).reverse().map((p) => { const i = st.ing.find((x) => x.id === p.iid) || { name: '（已刪除）', unit: '' }; return `<tr ${whyAttr('po', p.id)}><td><button class="lnk" ${whyAttr('po', p.id)}>${esc(p.id)}</button></td><td>${esc(i.name)}</td><td class="n">${qty(p.qty, i.unit)}</td><td class="n">${money(p.cost)}</td><td>${esc(p.sup)}</td><td class="n">${L.md(p.date)}</td><td>${p.st === 'arrived' ? `<span class="chip green">已驗收${p.got != null && p.got !== p.qty ? `（到 ${qty(p.got, i.unit)}）` : ''}</span>` : '<span class="chip amber">在途</span>'}</td></tr>`; }).join('')}</tbody></table></div></section>` : ''}
    ${V.menuSection ? V.menuSection(st, D) : ''}`;
  };

  /* ================= 報表（日結＋數字地圖） ================= */
  function monthChart(st, M) {
    const W = 720;
    const H = 220;
    const pl = 46;
    const pb = 26;
    const max = Math.max(st.store.target * 1.3, ...M.perDay.map((x) => x.rev || 0)) || 1;
    const bw = (W - pl - 8) / M.perDay.length;
    const y = (v) => H - pb - (v / max) * (H - pb - 10);
    const ticks = [0, 0.5, 1].map((k) => Math.round((max * k) / 1000) * 1000);
    let g = ticks.map((t) => `<line x1="${pl}" x2="${W - 4}" y1="${y(t)}" y2="${y(t)}" stroke="var(--line)"/><text x="${pl - 6}" y="${y(t) + 4}" text-anchor="end">${t >= 10000 ? `${(t / 10000).toFixed(t % 10000 ? 1 : 0)}萬` : t}</text>`).join('');
    M.perDay.forEach((d, k) => {
      const x = pl + k * bw;
      if (d.rev != null) g += `<rect ${whyAttr('sale', d.date)} x="${(x + bw * 0.15).toFixed(1)}" y="${y(d.rev).toFixed(1)}" width="${(bw * 0.7).toFixed(1)}" height="${(H - pb - y(d.rev)).toFixed(1)}" rx="2" fill="${d.rev >= st.store.target ? 'var(--fc)' : 'var(--s1)'}"><title>${L.md(d.date)} ${money(d.rev)}</title></rect>`;
      else if (!d.future) g += `<rect x="${(x + bw * 0.3).toFixed(1)}" y="${H - pb - 2}" width="${(bw * 0.4).toFixed(1)}" height="2" fill="var(--mute)"/>`;
      if ((k + 1) % 5 === 0 || k === 0) g += `<text x="${(x + bw / 2).toFixed(1)}" y="${H - 8}" text-anchor="middle">${k + 1}</text>`;
    });
    g += `<line x1="${pl}" x2="${W - 4}" y1="${y(st.store.target)}" y2="${y(st.store.target)}" stroke="var(--ink)" stroke-dasharray="4 4"/><text x="${W - 6}" y="${y(st.store.target) - 6}" text-anchor="end">日目標 ${money(st.store.target)}</text>`;
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="本月每日營收" data-nowhy style="width:100%;height:auto;display:block">${g}</svg>`;
  }
  V.sales = function sales(st, D) {
    const M = D.month;
    const today = st.sales[D.now.date];
    const sel = ui.closeDate || D.now.date;
    const cur = st.sales[sel] || null;
    const recent = Object.keys(st.sales).sort().reverse().slice(0, 14);
    return `${head(st, D, '報表', `本月第 ${+D.now.date.slice(8)} 天・日結・每個數字怎麼連在一起`, V.impModal ? '<button class="btn sm" data-act="impOpen">匯入檔案</button>' : '')}
    <div class="g g12">
      <section class="pn" id="dayclose"><h2>日結<span class="r">${today ? '今天已完成' : '打烊後填'}</span></h2>
        <label class="field">日期<select id="dc-date">${Array.from({ length: 8 }, (_, k) => L.addDays(D.now.date, -k)).map((d) => `<option value="${d}" ${d === sel ? 'selected' : ''}>${L.dayLabel(d)}${st.sales[d] ? '・已登記' : ''}</option>`).join('')}</select></label>
        <div class="two"><label class="field">營收（元）<input id="dc-rev" type="number" inputmode="numeric" min="0" value="${cur ? cur.rev : ''}" placeholder="例如 48200"></label><label class="field">單數<input id="dc-orders" type="number" inputmode="numeric" min="0" value="${cur ? cur.orders : ''}" placeholder="例如 231"></label></div>
        <div class="three"><label class="field">內用（元）<input id="dc-dine" type="number" inputmode="numeric" min="0" value="${cur ? cur.ch[0] || '' : ''}" placeholder="選填"></label><label class="field">外帶（元）<input id="dc-take" type="number" inputmode="numeric" min="0" value="${cur ? cur.ch[1] || '' : ''}" placeholder="選填"></label><label class="field">外送（元）<input id="dc-deliv" type="number" inputmode="numeric" min="0" value="${cur ? cur.ch[2] || '' : ''}" placeholder="選填"></label></div>
        <label class="field">備註<input id="dc-note" maxlength="80" value="${cur ? esc(cur.note) : ''}" placeholder="例如：下雨、附近有活動"></label>
        <div class="mt"><button class="btn p" data-act="dayClose">${cur ? '更新日結' : '完成日結'}</button></div>
        <p class="note mt">照抄 POS 日結表；單數會讓預估、排班和叫貨越來越準。</p></section>
      <section class="pn" id="daily"><h2>本月每日營收<span class="r">紅＝未達日目標・灰線＝還沒日結</span></h2>${monthChart(st, M)}
        <div class="scroll mt"><table><thead><tr><th>日期</th><th class="n">營收</th><th class="n">單數</th><th class="n">客單價</th><th class="n">達成</th><th class="n">當天預估</th><th>備註</th></tr></thead><tbody>${recent.length ? recent.map((d) => { const x = st.sales[d]; const f = L.dayForecast(st, d).n; return `<tr ${whyAttr('sale', d)}><td>${L.dayLabel(d)}</td><td class="n"><button class="lnk" ${whyAttr('sale', d)}>${money(x.rev)}</button></td><td class="n">${x.orders}</td><td class="n">${money(x.orders ? x.rev / x.orders : 0)}</td><td class="n" style="color:${x.rev >= st.store.target ? 'var(--green)' : 'var(--red)'}">${pct(x.rev / Math.max(1, st.store.target))}</td><td class="n"><button class="lnk" ${whyAttr('fc', d)}>${f} 單</button>${x.orders ? `<span class="note">（${x.orders >= f ? '+' : ''}${pct((x.orders - f) / Math.max(1, f))}）</span>` : ''}</td><td>${esc(x.note)}</td></tr>`; }).join('') : '<tr><td colspan="7" class="empty">還沒有日結紀錄。</td></tr>'}</tbody></table></div></section>
    </div>
    ${V.dishSection ? V.dishSection(st, D) : ''}
    ${V.mixSection ? V.mixSection(st, D) : ''}
    ${V.mapSection(st, D)}
    ${V.impSection ? V.impSection(st) : ''}`;
  };

  /* ================= 財務（損益、支出、固定成本） ================= */
  // 每一列：金額、占營收、跟常見範圍比；點下去看怎麼算
  // 瀑布圖：每一列的長條從上一列剩下的地方開始，一段一段扣到最後剩下的；span＝[起點, 終點]（元），x 把金額換成 %
  const plRow = (o) => {
    const r = o.rev ? o.v / o.rev : 0;
    const [a0, b0] = o.span ? [Math.min(...o.span), Math.max(...o.span)] : [0, Math.abs(o.v)];
    const left = o.x ? o.x(a0) : 0;
    const w = o.x ? Math.max(0.4, o.x(b0) - o.x(a0)) : Math.min(100, Math.abs(r) * 100);
    const flag = o.lo != null && o.rev && o.wait ? '<span class="chip">月底再看</span>' : o.lo != null && o.rev ? (o.up ? (r > o.hi ? '<span class="chip green">很好</span>' : r < o.lo ? `<span class="chip ${r < 0 ? 'red' : 'amber'}">${r < 0 ? '虧損' : '偏薄'}</span>` : '<span class="chip green">正常</span>') : r > o.hi ? '<span class="chip amber">偏高</span>' : r < o.lo ? '<span class="chip">偏低</span>' : '<span class="chip green">正常</span>') : '';
    return `<button class="plr${o.cls ? ` ${o.cls}` : ''}" ${whyAttr(o.k, o.a)}><span class="t">${o.label}${o.sub ? `<small>${o.sub}</small>` : ''}</span><span class="bar" aria-hidden="true"><i class="${o.neg ? 'neg' : ''}" style="left:${left.toFixed(1)}%;width:${w.toFixed(1)}%"></i></span><span class="p">${o.rev ? pct(r, 1) : '—'}</span><span class="v">${o.minus ? '−' : ''}${money(o.v)}</span><span class="f">${o.lo != null ? `<small>常見 ${Math.round(o.lo * 100)}–${Math.round(o.hi * 100)}%</small>${flag}` : ''}</span></button>`;
  };
  function netChart(F, M, own) {
    const W = 720;
    const H = 170;
    const pl = 46;
    const pb = 24;
    const vals = F.days.filter((d) => d.rev != null).map((d) => ({ date: d.date, v: own ? d.net : d.rev - d.food - d.labor - d.fee - d.other }));
    const pos = Math.max(1000, ...vals.map((x) => x.v));
    const neg = Math.max(0, ...vals.map((x) => -x.v));
    const top = 10;
    const sc = (H - pb - top) / (pos + neg);
    const zero = top + pos * sc;
    const bw = (W - pl - 8) / M.dim;
    const lab = (t) => (Math.abs(t) >= 10000 ? `${(t / 10000).toFixed(t % 10000 ? 1 : 0)}萬` : `${t}`);
    const step = (v) => Math.max(1000, Math.floor(v / 1000) * 1000);
    let g = [step(pos), 0, ...(neg * sc > 28 ? [-step(neg)] : [])].map((t) => `<line x1="${pl}" x2="${W - 4}" y1="${(zero - t * sc).toFixed(1)}" y2="${(zero - t * sc).toFixed(1)}" stroke="var(--line)"/><text x="${pl - 6}" y="${(zero - t * sc + 4).toFixed(1)}" text-anchor="end">${lab(t)}</text>`).join('');
    for (let k = 0; k < M.dim; k += 1) {
      const date = `${M.pre}-${String(k + 1).padStart(2, '0')}`;
      const x = pl + k * bw;
      const d = vals.find((y) => y.date === date);
      if (d) {
        const h = Math.max(1, Math.abs(d.v) * sc);
        g += `<rect ${whyAttr('finDay', date)} x="${(x + bw * 0.15).toFixed(1)}" y="${(d.v >= 0 ? zero - h : zero).toFixed(1)}" width="${(bw * 0.7).toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="${d.v >= 0 ? 'var(--s2)' : 'var(--s1)'}"><title>${L.md(date)} ${d.v >= 0 ? '賺' : '虧'} ${money(Math.abs(d.v))}</title></rect>`;
      }
      if ((k + 1) % 5 === 0 || k === 0) g += `<text x="${(x + bw / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle">${k + 1}</text>`;
    }
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="每日${own ? '淨利' : '扣掉變動成本後'}，藍色賺、紅色虧" data-nowhy style="width:100%;height:auto;display:block">${g}</svg>`;
  }
  V.finance = function finance(st, D) {
    const prev = ui.finPrev ? L.prevMonth(D.now.date) : null;
    const { M, F, past } = prev ? L.finOf(st, D.now, prev) : { M: D.month, F: D.fin, past: false };
    const own = D.rank >= 3 && !F.hidden;
    const a = past ? M.pre : '';
    const mn = past ? `${+M.pre.slice(5)} 月` : '本月';
    const avg = F.n ? M.rev / F.n : 0;
    const left = M.rev - F.varCost;
    const seg = `<div class="filters" role="group" aria-label="切換月份" style="margin:0"><button data-act="finMonth" data-v="cur" aria-pressed="${!past}">本月</button><button data-act="finMonth" data-v="prev" aria-pressed="${past}">上個月</button></div>`;
    const kp = own ? `
      ${kpi(`${mn}營收`, money(M.rev), `已日結 ${F.n} 天・平均每天 ${money(avg)}`, null, ['mRev', a])}
      ${kpi(`${mn}淨利${past ? '' : '（到目前）'}`, `${F.net < 0 ? '−' : ''}${money(Math.abs(F.net))}`, M.rev ? `${F.net < 0 ? '<b class="dn">虧損</b>・' : ''}淨利率 ${pct(F.net / M.rev, 1)}` : '還沒有日結', null, ['pl', a])}
      ${past ? kpi('每收 100 元剩', M.rev ? `${Math.round((F.net / M.rev) * 100)} 元` : '—', '扣掉所有成本之後', null, ['pl', a]) : kpi('月底預估淨利', F.projNet == null ? '—' : `${F.projNet < 0 ? '−' : ''}${money(Math.abs(F.projNet))}`, F.projNet == null ? '做了日結才會算' : F.projNet < 0 ? '<b class="dn">照這個速度會虧</b>' : `預估營收 ${money(M.proj)}`, null, ['plProj'])}
      ${kpi('損益兩平', F.beDay == null ? '—' : `${money(F.beDay)}／天`, F.beDay == null ? '做了日結才會算' : avg >= F.beDay ? `現在平均高 ${pct((avg - F.beDay) / Math.max(1, avg))}` : `<b class="dn">現在平均少 ${money(F.beDay - avg)}</b>`, F.beDay ? avg / F.beDay : null, ['breakEven', a])}`
      : `
      ${kpi(`${mn}營收`, money(M.rev), `已日結 ${F.n} 天・平均每天 ${money(avg)}`, null, ['mRev', a])}
      ${kpi('主要成本率', M.rev ? pct((M.food + M.labor) / M.rev, 1) : '—', '食材＋人力，常見 65% 以內', null, past ? ['mFood', a] : ['prime'])}
      ${kpi('扣掉變動成本後', money(left), M.rev ? `每收 100 元剩 ${Math.round((left / M.rev) * 100)} 元` : '還沒有日結', null, ['contrib', a])}
      ${kpi(`${mn}其他支出`, money(F.other), `${F.exp.filter((e) => e.cat !== 'food').length} 筆・水電、耗材、維修…`, null, ['expM', a])}`;
    // 瀑布圖的每一段：營收 → 扣食材 → 扣人力 → 扣抽成 → 扣其他 → 剩下（→ 扣固定 → 淨利）
    const run = [M.rev, M.rev - M.food, M.rev - M.food - M.labor, M.rev - M.food - M.labor - F.fee, left, own ? F.net : left];
    const lo = Math.min(0, ...run);
    const hi = Math.max(1, M.rev);
    const x = (v) => ((v - lo) / (hi - lo)) * 100;
    const rows = [
      plRow({ label: '營收', sub: `${F.n} 天日結`, v: M.rev, rev: M.rev, k: 'mRev', a, cls: 'top', span: [0, run[0]], x }),
      plRow({ label: '食材', sub: `叫貨 ${money(M.po)}・臨時採購 ${money(M.buy)}`, v: M.food, rev: M.rev, k: 'mFood', a, minus: 1, lo: 0.28, hi: 0.35, span: [run[1], run[0]], x }),
      plRow({ label: '人力', sub: '打卡工時 × 時薪', v: M.labor, rev: M.rev, k: 'mLabor', a, minus: 1, lo: 0.25, hi: 0.35, span: [run[2], run[1]], x }),
      plRow({ label: L.feeName(F), sub: F.royalty ? `外送 ${money(F.delivFee)}＋權利金 ${money(F.royalty)}` : `外送 ${money(F.delivRev)} × ${pct(F.rate)}`, v: F.fee, rev: M.rev, k: 'fee', a, minus: 1, span: [run[3], run[2]], x }),
      plRow({ label: '其他支出', sub: '水電、耗材、維修、行銷', v: F.other, rev: M.rev, k: 'expM', a, minus: 1, lo: 0.03, hi: 0.1, wait: !past, span: [run[4], run[3]], x }),
      plRow({ label: '扣掉變動成本後', sub: '現場能控制的部分', v: left, rev: M.rev, k: 'contrib', a, cls: 'sub', neg: left < 0, span: [0, left], x }),
      ...(own ? [
        plRow({ label: '固定成本', sub: `每月 ${money(F.fixedM)} × ${F.n}/${M.dim} 天`, v: F.fixed, rev: M.rev, k: 'fixedM', a, minus: 1, span: [run[5], run[4]], x }),
        plRow({ label: '淨利', sub: past ? '整個月' : '到目前為止', v: F.net, rev: M.rev, k: 'pl', a, cls: `tot ${F.net < 0 ? 'neg' : ''}`, neg: F.net < 0, lo: 0.08, hi: 0.2, up: 1, span: [0, F.net], x }),
      ] : []),
    ].join('');
    const p100 = (x) => (M.rev ? Math.round((x / M.rev) * 100) : 0);
    const coins = M.rev ? [['食材', M.food], ['人力', M.labor], ['抽成', F.fee], ['其他', F.other], ...(own ? [['固定', F.fixed]] : [])] : [];
    const cats = Object.keys(L.EXP).filter((c) => F.byCat[c]).sort((x, y) => F.byCat[y] - F.byCat[x]);
    const catMax = Math.max(1, ...cats.map((c) => F.byCat[c]));
    const canDel = (e) => D.rank >= 3 || e.by === D.me.id;
    const expRows = F.exp.slice(0, 40);
    const sup = Object.entries(F.sup).sort((x, y) => y[1].cost - x[1].cost);
    const items = F.items || [];
    const slots = Array.from({ length: 12 }, (_, i) => items[i] || { name: '', amt: '' });
    const dayCols = own ? '<th class="n">固定</th><th class="n">淨利</th>' : '<th class="n">扣掉後</th>';
    // 加盟店：總部對帳單（只有加盟主看得到）
    const hqb = !past && own && OS.hqStore ? OS.hqStore.finance(st, D) : '';
    return `${head(st, D, '財務', `${M.pre.slice(0, 4)} 年 ${+M.pre.slice(5)} 月・${past ? '整個月' : `已日結 ${F.n} 天`}`, seg)}
    <section class="kpis">${kp}</section>
    ${past || !own ? '' : alertList(D, 'finance')}
    ${hqb}
    <div class="g g21${(past || !own || !D.alerts.some((x) => x.view === 'finance')) && !hqb ? '' : ' mt'}">
      <section class="pn"><h2>${mn}損益<span class="r">點任何一列看怎麼算</span></h2>
        ${M.rev ? `<div class="plh"><span>項目</span><span>瀑布圖：一段段扣到${own ? '淨利' : '剩下的'}</span><span class="p">占營收</span><span class="v">金額</span><span class="f">常見範圍</span></div><div class="pl wf${lo < 0 ? ' hasneg' : ''}" style="--z:${x(0).toFixed(1)}%">${rows}</div>
        <p class="note wfk"><span class="k1"></span>營收<span class="k2"></span>每一項成本（從上一列剩下的地方扣）<span class="k3"></span>剩下的${lo < 0 ? '（左邊超過直線的部分是虧損）' : ''}</p>
        <p class="per100"><button class="lnk" ${whyAttr('per100', a)}><b>每收 100 元：</b>${coins.map(([l, v]) => `${l} ${p100(v)} 元`).join('・')}・<b class="${(own ? F.net : left) < 0 ? 'dn' : ''}">${own ? '最後剩' : '扣掉後剩'} ${p100(own ? F.net : left)} 元</b></button></p>
        ${!past && own && F.projNet != null ? `<div class="proj" ${whyAttr('plProj', '')}><b>照目前速度，月底</b><span>營收 ${money(M.proj)}</span><span>淨利 <b class="${F.projNet < 0 ? 'dn' : ''}">${F.projNet < 0 ? '−' : ''}${money(Math.abs(F.projNet))}</b></span><button class="lnk" ${whyAttr('plProj', '')}>怎麼估 ›</button></div>` : ''}
        ${F.pend ? `<p class="note mt" ${whyAttr('finDay', F.pend.dates[0])}>${F.pend.dates.includes(D.now.date) && F.pend.n === 1 ? '今天還沒日結' : `${F.pend.dates.map((x) => L.md(x)).join('、')} 還沒日結`}：食材 ${money(F.pend.food)}、人力 ${money(F.pend.labor)}${F.pend.other ? `、其他 ${money(F.pend.other)}` : ''} 已經算進成本，營收要等日結後才加進來，所以${own ? '淨利' : '上面的數字'}暫時偏低。</p>` : ''}
        ${own ? '' : '<p class="note mt" data-nowhy>房租、老闆薪資這類固定成本和淨利，只有老闆看得到。</p>'}`
    : `<p class="empty">${mn}還沒有日結，損益要有營收才算得出來。</p>`}
      </section>
      <section class="pn" id="expform"><h2>登記支出<span class="r">店長、老闆</span></h2>
        <label class="field">類別<select id="ex-cat">${Object.entries(L.EXP).map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></label>
        <div class="two"><label class="field">金額（元）<input id="ex-amt" type="number" inputmode="numeric" min="1" placeholder="例如 3200"></label><label class="field">日期<input id="ex-date" type="date" value="${D.now.date}" min="${L.prevMonth(D.now.date)}-01" max="${D.now.date}"></label></div>
        <label class="field">說明<input id="ex-note" maxlength="40" placeholder="例如：市場補青蔥、十一月電費"></label>
        <div class="mt"><button class="btn p" data-act="expAdd">登記</button></div>
        <p class="note mt" data-nowhy>臨時採購算進食材成本；其他類別算進其他支出。房租這類每月固定的，${own ? '在下方「固定成本」設定' : '由老闆設定'}。${D.rank < 3 ? '3,000 元以上會通知老闆。' : ''}</p>
        <h3 class="mt" style="font-size:15px;margin-bottom:8px">${mn}支出分類</h3>
        ${cats.length ? `<div class="rows">${cats.map((c) => `<button class="row lnk" ${whyAttr('expCat', `${c}|${a}`)}><span class="t">${L.EXP[c]}</span><span class="bar"><i style="width:${((F.byCat[c] / catMax) * 100).toFixed(1)}%;background:${c === 'food' ? 'var(--s3)' : 'var(--s2)'}"></i></span><span class="v">${money(F.byCat[c])}</span></button>`).join('')}</div><p class="note mt"><span class="sw" style="background:var(--s3)"></span>算進食材　<span class="sw" style="background:var(--s2)"></span>算進其他支出</p>` : '<p class="empty">還沒有支出紀錄。</p>'}
      </section>
    </div>
    <section class="pn mt" id="exps"><h2>支出紀錄<span class="r"><button class="lnk" ${whyAttr('exp', '')}>${F.exp.length} 筆・${money(sum(F.exp, (e) => e.amt))}</button></span></h2>
      ${F.exp.length ? `<div class="list exl">${expRows.map((e) => `<div class="li"><span class="tm" ${whyAttr('exp', e.id)}>${L.md(e.date)}</span><button class="m" ${whyAttr('exp', e.id)}><b>${esc(e.note) || L.EXP[e.cat] || esc(e.cat)}</b><p><span class="chip ${e.cat === 'food' ? 'amber' : ''}">${L.EXP[e.cat] || esc(e.cat)}</span> ${nm(st, e.by)} ${hm(e.at || 0)} 登記</p></button><b class="amt" ${whyAttr('exp', e.id)}>${money(e.amt)}</b>${canDel(e) ? `<button class="btn sm" data-act="expDel" data-id="${esc(e.id)}" aria-label="刪除 ${L.md(e.date)} ${money(e.amt)}">刪除</button>` : '<span class="del-sp"></span>'}</div>`).join('')}</div>${F.exp.length > expRows.length ? `<p class="note mt" data-nowhy>只列最近 ${expRows.length} 筆，其他 ${F.exp.length - expRows.length} 筆都有算進合計。</p>` : ''}` : `<p class="empty">${mn}還沒有支出紀錄。用上方「登記支出」記下市場採購、水電、耗材。</p>`}
    </section>
    ${F.days.length ? `<section class="pn mt"><h2>每日損益<span class="r"><span class="sw" style="background:var(--s2)"></span>賺　<span class="sw" style="background:var(--s1)"></span>虧</span></h2>
      ${netChart(F, M, own)}
      <div class="scroll mt"><table><thead><tr><th>日期</th><th class="n">營收</th><th class="n">食材</th><th class="n">人力</th><th class="n">抽成</th><th class="n">其他</th>${dayCols}</tr></thead><tbody>${F.days.map((d) => { if (d.rev == null) return `<tr ${whyAttr('finDay', d.date)}><td><button class="lnk" ${whyAttr('finDay', d.date)}>${L.dayLabel(d.date)}</button></td><td class="n"><span class="chip amber">還沒日結</span></td><td class="n">${money(d.food)}</td><td class="n">${money(d.labor)}</td><td class="n">—</td><td class="n">${d.other ? money(d.other) : '—'}</td>${own ? '<td class="n">—</td>' : ''}<td class="n"><span class="note">日結後算</span></td></tr>`; const v = own ? d.net : d.rev - d.food - d.labor - d.fee - d.other; return `<tr ${whyAttr('finDay', d.date)}><td><button class="lnk" ${whyAttr('finDay', d.date)}>${L.dayLabel(d.date)}</button></td><td class="n">${money(d.rev)}</td><td class="n">${money(d.food)}</td><td class="n">${money(d.labor)}</td><td class="n">${money(d.fee)}</td><td class="n">${d.other ? money(d.other) : '—'}</td>${own ? `<td class="n">${money(d.fixed)}</td>` : ''}<td class="n" style="color:${v < 0 ? 'var(--red)' : 'var(--green)'}"><b>${v < 0 ? '−' : ''}${money(Math.abs(v))}</b></td></tr>`; }).join('')}</tbody></table></div>
      <p class="note mt" data-nowhy>食材算在叫貨那天，不是用掉那天：叫貨多的日子看起來會比較差，看整個月比較準。</p></section>` : ''}
    <div class="g g2 mt">
      <section class="pn"><h2>供應商<span class="r">${mn}叫貨</span></h2>
        ${sup.length ? `<div class="scroll"><table><thead><tr><th>供應商</th><th class="n">張數</th><th class="n">金額</th><th class="n">占叫貨</th></tr></thead><tbody>${sup.map(([n, x]) => `<tr ${whyAttr('sup', `${n}|${a}`)}><td><button class="lnk" ${whyAttr('sup', `${n}|${a}`)}>${esc(n)}</button></td><td class="n">${x.n}</td><td class="n">${money(x.cost)}</td><td class="n">${pct(x.cost / Math.max(1, M.po))}</td></tr>`).join('')}</tbody><tfoot><tr ${whyAttr('mFood', a)}><td><b>合計</b></td><td class="n">${sum(sup, (x) => x[1].n)}</td><td class="n"><button class="lnk" ${whyAttr('mFood', a)}><b>${money(M.po)}</b></button></td><td></td></tr></tfoot></table></div>` : '<p class="empty">這個月還沒有叫貨。</p>'}
      </section>
      ${own ? `<section class="pn" id="fixed"><h2>固定成本<span class="r">每月 <button class="lnk" ${whyAttr('fixedM', a)}><b>${money(F.fixedM)}</b></button></span></h2>
        <p class="note" data-nowhy>不管生意好壞每個月都要付的錢：房租、老闆薪資、設備攤提、勞健保雇主負擔、保險。淨利會照已日結的天數攤提。</p>
        <div class="fx mt">${slots.map((f, i) => `<div class="fxr" data-fx ${i >= Math.max(3, items.length + 1) ? 'hidden' : ''}><input class="fx-n" maxlength="12" value="${esc(f.name)}" placeholder="${['房租', '老闆薪資', '設備攤提'][i] || '項目'}" aria-label="第 ${i + 1} 項名稱"><input class="fx-a" type="number" inputmode="numeric" min="0" value="${f.amt}" placeholder="每月金額" aria-label="第 ${i + 1} 項每月金額"></div>`).join('')}</div>
        <p class="mt"><button class="btn sm" data-act="finRow">＋ 再加一項</button></p>
        <label class="field">外送平台抽成（%）<input id="fx-deliv" type="number" inputmode="decimal" min="0" max="60" step="0.5" value="${Math.round(F.rate * 1000) / 10}"></label>
        <div class="mt"><button class="btn p" data-act="finSave">儲存固定成本</button></div></section>`
    : '<section class="pn"><h2>固定成本</h2><p class="note">房租、老闆薪資這類固定成本和淨利由老闆設定，只有老闆看得到。這裡看到的「扣掉變動成本後」，是現場可以控制的部分：食材份量、排班、耗材。</p></section>'}
    </div>`;
  };

  /* ================= 建議（live-advice.js 算好的） ================= */
  const impText = (x) => (x.kind === 'gain' ? `每月約 +${money(x.imp)}` : x.kind === 'cost' ? `每月約多花 ${money(x.imp)}` : '');
  const goBtn = (g) => {
    if (!g) return '';
    const attrs = g.act === 'why' ? whyAttr(g.k, g.a) : g.act ? `data-act="${esc(g.act)}"${g.w != null ? ` data-w="${g.w}"` : ''}` : `data-act="go" data-v="${esc(g.view)}"`;
    return `<button class="btn sm p" ${attrs}>${esc(g.text)}</button>`;
  };
  const lvlChip = { high: 'red', mid: 'amber', low: '' };
  // 四象限矩陣：上下＝急不急（先處理／其他），左右＝每月影響金額（1 萬以上／以下）；點一項跳到那張卡
  const ADV_BIG = 10000;
  function advQuad(open) {
    if (open.length < 2) return '';
    const no = new Map(open.map((x, i) => [x.id, i + 1]));
    const q = [
      ['q-hot', '馬上處理', '急，但金額不大', (x) => x.lvl === 'high' && x.imp < ADV_BIG],
      ['q-top', '先做', '急，又每月 1 萬以上', (x) => x.lvl === 'high' && x.imp >= ADV_BIG],
      ['q-low', '有空再做', '不急、金額不大', (x) => x.lvl !== 'high' && x.imp < ADV_BIG],
      ['q-plan', '排進計畫', '不急，但每月 1 萬以上', (x) => x.lvl !== 'high' && x.imp >= ADV_BIG],
    ].map(([k, t, d, f]) => {
      const xs = open.filter(f).sort((a, b) => b.imp - a.imp);
      return `<div class="qd ${k}${xs.length ? '' : ' none'}"><h3><button class="lnk" ${whyAttr('advQ', k.slice(2))}>${t}<span class="n">${xs.length}</span></button></h3><small data-nowhy>${d}</small>${xs.slice(0, 4).map((x) => `<button class="qi" data-act="advGo" data-id="${esc(x.id)}"><span class="no">${no.get(x.id)}</span><span class="tt">${esc(x.title)}</span></button>`).join('')}${xs.length > 4 ? `<small ${whyAttr('advQ', k.slice(2))}>還有 ${xs.length - 4} 項，在下面的清單</small>` : ''}</div>`;
    }).join('');
    return `<section class="pn mt" id="advq"><h2>四象限：先做哪一個<span class="r" data-nowhy>上＝急，右＝每月影響 1 萬以上</span></h2>
      <div class="quad"><span class="qy" aria-hidden="true">↑ 急</span><div class="qg">${q}</div><span class="qx" aria-hidden="true">每月影響金額 →</span></div></section>`;
  }
  const advCard = (x, i) => `<article class="adv ${x.lvl}" id="adv-${i + 1}" data-adv="${esc(x.id)}">
    <div class="ah"><span class="no" data-nowhy>${i + 1}</span><span class="chip ${lvlChip[x.lvl]}">${L.ADV_LVL[x.lvl]}</span><span class="chip">${L.ADV_AREA[x.area]}</span>${x.kind !== 'none' ? `<button class="imp ${x.kind}" ${whyAttr('adv', x.id)}>${impText(x)}<small>怎麼算 ›</small></button>` : ''}</div>
    <h3 ${whyAttr('adv', x.id)}>${esc(x.title)}</h3><p class="tx" ${whyAttr('adv', x.id)}>${esc(x.text)}</p>
    <h4>怎麼做</h4><ol class="how" data-nowhy>${x.how.map((h) => `<li>${esc(h)}</li>`).join('')}</ol>
    <div class="acts2">${goBtn(x.go)}${x.why ? `<button class="btn sm" ${whyAttr(x.why[0], x.why[1])}>看依據的數字</button>` : ''}${x.kind === 'none' ? `<button class="btn sm" ${whyAttr('adv', x.id)}>怎麼判斷的</button>` : ''}<span class="mk"><button class="btn sm" data-act="advMark" data-id="${esc(x.id)}" data-st="done" data-t="${esc(x.title)}">✓ 採用</button><button class="btn sm" data-act="advMark" data-id="${esc(x.id)}" data-st="skip" data-t="${esc(x.title)}">略過</button></span></div>
  </article>`;
  V.advice = function advice(st, D) {
    const all = D.advice || [];
    const open = all.filter((x) => !x.mark);
    const done = all.filter((x) => x.mark);
    const f = ui.advArea && (ui.advArea === 'all' || open.some((x) => x.area === ui.advArea)) ? ui.advArea : 'all';
    const list = open.filter((x) => f === 'all' || x.area === f);
    const gains = open.filter((x) => x.kind === 'gain');
    const cost = sum(open.filter((x) => x.kind === 'cost'), (x) => x.imp);
    const high = open.filter((x) => x.lvl === 'high');
    const areas = Object.keys(L.ADV_AREA).filter((k) => open.some((x) => x.area === k));
    return `${head(st, D, '建議', '依這家店自己的資料算出來・先急的、再照金額排')}
    <section class="kpis">
      ${kpi('全部做到，每月約多', money(sum(gains, (x) => x.imp)), `${gains.length} 項可以多賺或省下`, null, ['advSum', 'gain'])}
      ${kpi('要先處理', `${high.length} 項`, high.length ? esc(high[0].title) : '目前沒有急的', null, ['advSum', 'high'])}
      ${cost ? kpi('補上缺口要多花', money(cost), '每月；換到尖峰不缺人、出餐不慢', null, ['advSum', 'cost']) : ''}
      ${kpi('已處理', `${done.length} 項`, done.length ? '採用或略過的在最下面' : '按「採用」或「略過」會移到下面', null, ['advSum', 'done'])}
    </section>
    <p class="note" data-nowhy>金額都是估計，用保守的比例（例如 10%）算；按金額旁的「怎麼算」看每一步帶入的數字。採用或略過，全店的店長和老闆都看得到；下週或下個月資料變了，會重新出現。</p>
    ${advQuad(open)}
    ${open.length ? `<div class="filters mt" role="group" aria-label="建議分類">${[['all', '全部', open.length], ...areas.map((k) => [k, L.ADV_AREA[k], open.filter((x) => x.area === k).length])].map(([k, n, c]) => `<button data-act="advArea" data-v="${k}" aria-pressed="${f === k}">${n} ${c}</button>`).join('')}</div>
    <div class="advs">${list.map(advCard).join('')}</div>` : '<section class="pn mt"><p class="empty">目前沒有新的建議。資料每天都在變，日結、打卡、盤點做得越完整，建議越準。</p></section>'}
    ${done.length ? `<section class="pn mt"><h2>已處理<span class="r"><button class="lnk" ${whyAttr('advSum', 'done')}>${done.length} 項</button></span></h2><div class="list">${done.map((x) => `<div class="li"><span class="chip ${x.mark.st === 'done' ? 'green' : ''}">${x.mark.st === 'done' ? '採用' : '略過'}</span><button class="m" ${whyAttr('adv', x.id)}><b>${esc(x.title)}</b><p>${nm(st, x.mark.by)}・${L.md(x.mark.date)}${x.kind !== 'none' ? `・${impText(x)}` : ''}</p></button><button class="btn sm" data-act="advMark" data-id="${esc(x.id)}" data-st="undo" data-t="${esc(x.title)}">放回</button></div>`).join('')}</div></section>` : ''}
    ${V.mktTop ? V.mktTop(st, D) : ''}`;
  };

  /* ================= 客訴 ================= */
  const cmpDue = (c) => (c.st === 'done' ? '<span class="chip green">已結案</span>' : `<span class="chip ${c.over ? 'red' : c.left < 120 ? 'amber' : ''}">${c.over ? '逾時・' : ''}${L.leftText(c.left)}</span>`);
  const cmpCard = (st, D, c) => {
    const me = D.me.id;
    const canNote = c.st !== 'done' && (D.mgr || c.by === me || c.to === me);
    const f = c.fix;
    return `<article class="cmp ${c.lvl} ${c.st === 'done' ? 'done' : ''}" id="cmp-${esc(c.id)}">
    <div class="ah"><span class="chip ${lvlChip[c.lvl]}">${L.CMP_LVL[c.lvl]}</span><span class="chip">${L.CMP_CAT[c.cat]}</span><span class="chip">${L.CMP_CH[c.ch]}</span><button class="due" ${whyAttr('cmpItem', c.id)}>${cmpDue(c)}<span class="vh">：看期限怎麼算</span></button></div>
    <h3 ${whyAttr('cmpItem', c.id)}>${esc(c.text)}</h3>
    <p class="meta" ${whyAttr('cmpItem', c.id)}>${L.dayLabel(c.date)} ${hm(c.t)}${c.ref ? `・${esc(c.ref)}` : ''}・${nm(st, c.by)}登記・負責 <b>${nm(st, c.to)}</b>${c.sid ? `・相關同事 ${nm(st, c.sid)}` : ''}</p>
    ${c.cust ? `<p class="meta" data-nowhy>顧客：${esc([c.cust.name, c.cust.tel].filter(Boolean).join('・'))}</p>` : ''}
    ${c.notes.length ? `<ol class="tl" ${whyAttr('cmpItem', c.id)}>${c.notes.map((n) => `<li><span class="tm">${L.md(n.date)} ${hm(n.t)}</span>${nm(st, n.by)}：${esc(n.text)}</li>`).join('')}</ol>` : ''}
    ${f ? `<div class="fix" ${whyAttr('cmpItem', c.id)}><b>${L.CMP_FIX[f.how]}${f.amt ? ` ${money(f.amt)}` : ''}</b>・原因：${L.CMP_CAUSE[f.cause]}${f.note ? `（${esc(f.note)}）` : ''}${f.prevent ? `<br>預防：${esc(f.prevent)}` : ''}${sopBtn(st, f.doc)}<span class="note">${nm(st, f.by)}・${L.md(f.date)} ${hm(f.t)}${f.eid && D.mgr ? '・記到支出' : ''}</span></div>` : ''}
    ${canNote ? `<div class="nt"><input id="cn-${esc(c.id)}" maxlength="100" placeholder="進度：例如已打電話道歉" aria-label="備註"><button class="btn sm" data-act="cmpNote" data-id="${esc(c.id)}">加備註</button></div>` : ''}
    ${D.mgr && c.st !== 'done' ? `<div class="acts2"><select id="ct-${esc(c.id)}" class="mini" aria-label="交給誰">${L.active(st).map((s) => `<option value="${s.id}" ${s.id === c.to ? 'selected' : ''}>${esc(s.name)}（${L.ROLE[s.role]}）</option>`).join('')}</select><button class="btn sm" data-act="cmpAssign" data-id="${esc(c.id)}">交給這位</button><span class="mk"><button class="btn sm p" data-act="cmpCloseOpen" data-id="${esc(c.id)}">結案</button></span></div>` : ''}
    ${D.mgr && c.st === 'done' ? `<div class="acts2"><span class="mk"><button class="btn sm" data-act="cmpReopen" data-id="${esc(c.id)}">重新打開</button></span></div>` : ''}
  </article>`;
  };
  // 魚骨圖：選一類客訴（預設近 30 天最多的），把結案時找到的原因分成人／流程／食材／外部，魚頭是問題本身
  const FISH = [['人', ['staff', 'care']], ['流程', ['flow']], ['食材', ['food']], ['外部', ['platform', 'cust']], ['其他', ['other']]];
  function fishbone(st, C) {
    const cnt = {};
    C.r30.forEach((c) => { cnt[c.cat] = (cnt[c.cat] || 0) + 1; });
    const cats = Object.keys(L.CMP_CAT).filter((k) => cnt[k]);
    if (!cats.length) return '';
    const top = cats.slice().sort((a, b) => cnt[b] - cnt[a])[0];
    const cat = cats.includes(ui.fishCat) ? ui.fishCat : (C.repeat[0] ? C.repeat[0].cat : top);
    const list = C.r30.filter((c) => c.cat === cat);
    const hrs = {};
    list.forEach((c) => { const h = Math.floor(c.t / 60); hrs[h] = (hrs[h] || 0) + 1; });
    const peak = Object.entries(hrs).sort((a, b) => b[1] - a[1])[0];
    const bones = FISH.map(([t, ks]) => {
      const xs = list.filter((c) => c.fix && ks.includes(c.fix.cause));
      return { t, n: xs.length, parts: ks.filter((k) => xs.some((c) => c.fix.cause === k)).map((k) => `${L.CMP_CAUSE[k]} ${xs.filter((c) => c.fix.cause === k).length}`), ex: xs.slice(0, 2) };
    }).filter((b) => b.n || b.t !== '其他');
    const openN = list.filter((c) => !c.fix);
    if (openN.length) bones.push({ t: '還沒結案', n: openN.length, parts: ['原因還沒找到'], ex: openN.slice(0, 2), wait: 1 });
    const max = Math.max(...bones.map((b) => b.n));
    const bone = (b) => `<div class="bn${b.n && b.n === max && !b.wait ? ' big' : ''}${b.n ? '' : ' zero'}${b.wait ? ' wait' : ''}" ${whyAttr('cmpCat', cat)}><h4>${b.t}<span class="n">${b.n} 件</span></h4>${b.parts.length ? `<small>${b.parts.join('・')}</small>` : '<small>這 30 天沒有</small>'}${b.ex.map((c) => `<p ${whyAttr('cmpItem', c.id)}>${L.md(c.date)}「${esc(L.cmpCut(c.text, 16))}」</p>`).join('')}</div>`;
    const half = Math.ceil(bones.length / 2);
    return `<div class="fishw mt"><h3 class="sub">為什麼會發生（魚骨圖）</h3>
      ${cats.length > 1 ? `<div class="filters" role="group" aria-label="選一類客訴">${cats.map((k) => `<button data-act="fishCat" data-v="${k}" aria-pressed="${k === cat}">${L.CMP_CAT[k]} ${cnt[k]}</button>`).join('')}</div>` : ''}
      <div class="fish"><div class="fb"><div class="frow fu">${bones.slice(0, half).map(bone).join('')}</div><div class="spine" aria-hidden="true"></div><div class="frow fd">${bones.slice(half).map(bone).join('')}</div></div>
      <button class="fh" ${whyAttr('cmpCat', cat)}><b>${L.CMP_CAT[cat]}</b><span>近 30 天 ${list.length} 件</span>${peak ? `<small>最多在 ${peak[0]}:00（${peak[1]} 件）</small>` : ''}<small>看怎麼算 ›</small></button></div>
      <p class="note" ${whyAttr('cmpCat', cat)}>原因是結案時選的；最粗的那根（藍色）先改。${openN.length ? `還有 ${openN.length} 件沒結案，結案選了原因就會長到對的骨頭上。` : ''}</p></div>`;
  }
  V.cmp = function cmp(st, D) {
    const C = D.cmp;
    const f = ['open', 'done', 'all'].includes(ui.cmpF) ? ui.cmpF : 'open';
    const withLeft = (c) => C.open.find((o) => o.id === c.id) || c;
    const done = C.all.filter((c) => c.st === 'done');
    const base = f === 'open' ? C.open : f === 'done' ? done : C.all.map(withLeft);
    const cats = Object.keys(L.CMP_CAT).filter((k) => base.some((c) => c.cat === k));
    const cf = ui.cmpCat && cats.includes(ui.cmpCat) ? ui.cmpCat : '';
    const list = base.filter((c) => !cf || c.cat === cf);
    const kpis = D.mgr ? `
      ${kpi('待處理', `${C.open.length} 件`, C.over.length ? `${C.over.length} 件超過期限` : C.open.length ? `最近的期限：${L.leftText(C.open[0].left)}` : '都處理完了', null, ['cmpOpen', ''])}
      ${kpi('本月客訴', `${C.n} 件`, `${C.per1k != null ? `每千單 ${C.per1k.toFixed(1)} 件・` : ''}上個月 ${C.pn} 件`, null, ['cmpM', ''])}
      ${kpi('平均結案', C.avgH != null ? `${C.avgH.toFixed(1)} 小時` : '—', `本月結案 ${C.closed.length} 件・準時 ${C.onTime} 件`, null, ['cmpTime', ''])}
      ${kpi('本月補償', money(C.comp), C.refund ? `含退款 ${money(C.refund)}（POS 已扣）` : '重做、招待、折價券記到支出', null, ['cmpComp', ''])}` : `
      ${kpi('指派給我', `${C.toMe.length} 件`, C.toMe.length ? `最近的期限：${L.leftText(C.toMe[0].left)}` : '沒有要處理的', null, ['cmpOpen', ''])}
      ${kpi('我登記的', `${C.mine.length} 件`, `${C.mine.filter((c) => c.st === 'done').length} 件已結案`, null, ['cmpMine', ''])}`;
    const catMax = Math.max(1, ...Object.values(C.byCat), ...Object.values(C.pByCat));
    const catRows = Object.keys(L.CMP_CAT).filter((k) => C.byCat[k] || C.pByCat[k]).sort((x, y) => (C.byCat[y] || 0) - (C.byCat[x] || 0));
    const hrs = OS.HOURS;
    const hMax = Math.max(1, ...hrs.map((h) => C.byHour[h] || 0));
    const stats = D.mgr && (C.n || C.pn || C.r30.length) ? `<section class="pn mt"><h2>客訴分析<span class="r">本月和上個月比</span></h2>
      <div class="g g2 cmpa"><div><h3 class="sub">類別（本月件數）</h3><div class="rows">${catRows.map((k) => `<button class="row lnk" ${whyAttr('cmpCat', k)}><span class="t">${L.CMP_CAT[k]}</span><span class="bar"><i style="width:${(((C.byCat[k] || 0) / catMax) * 100).toFixed(1)}%;background:var(--s2)"></i></span><span class="v">${C.byCat[k] || 0} 件<small>上月 ${C.pByCat[k] || 0}</small></span></button>`).join('')}</div></div>
      <div><h3 class="sub" ${whyAttr('cmpM', '')}>幾點發生（近 30 天 ${C.r30.length} 件）</h3><div class="hb">${hrs.map((h) => `<button ${whyAttr('cmpHour', h)}><i style="height:${(((C.byHour[h] || 0) / hMax) * 100).toFixed(0)}%"></i><b>${C.byHour[h] ? `${C.byHour[h]}<span class="vh"> 件，</span>` : '<span class="vh">0 件，</span>'}</b><span>${h}<span class="vh"> 點，看怎麼算</span></span></button>`).join('')}</div>
      ${C.repeat.length ? `<p class="note mt" ${whyAttr('cmpCat', C.repeat[0].cat)}>近 30 天重複的：${C.repeat.map((r) => `${L.CMP_CAT[r.cat]} ${r.n} 件`).join('、')}，已經列進「建議」。<button class="lnk" data-act="go" data-v="advice" data-nowhy>看建議 ›</button></p>` : ''}</div></div>
      ${fishbone(st, C)}</section>` : '';
    return `${head(st, D, '客訴', D.mgr ? '登記、指派、期限內結案；補償記到支出' : '客人反映的事，先登記，店長會處理', '<button class="btn sm p" data-act="cmpNew">登記客訴</button>')}
    <section class="kpis">${kpis}</section>
    <p class="note" data-nowhy>誰都可以登記：嚴重（例如異物、吃了不舒服）12 小時、一般 24 小時、輕微 72 小時內要結案，超過會出現在「需要處理」。${D.mgr ? '顧客的姓名電話只有店長和老闆看得到，結案 90 天後自動刪除。' : '你看得到自己登記的和指派給你的。'}處理步驟${sopBtn(st, 'SOP-04')}・網路評論${sopBtn(st, 'MKT-01')}</p>
    <div class="filters mt" role="group" aria-label="客訴狀態">${[['open', '待處理', C.open.length], ['done', '已結案', done.length], ['all', '全部', C.all.length]].map(([k, n, c]) => `<button data-act="cmpF" data-v="${k}" aria-pressed="${f === k}">${n} ${c}</button>`).join('')}${cats.length > 1 ? `<span class="sep"></span>${cats.map((k) => `<button data-act="cmpCat" data-v="${cf === k ? '' : k}" aria-pressed="${cf === k}">${L.CMP_CAT[k]}</button>`).join('')}` : ''}</div>
    ${list.length ? `<div class="cmps">${list.slice(0, 30).map((c) => cmpCard(st, D, c)).join('')}</div>${list.length > 30 ? `<p class="note mt" data-nowhy>只列最近 30 件，共 ${list.length} 件。</p>` : ''}` : `<section class="pn mt"><p class="empty">${f === 'open' ? '目前沒有待處理的客訴。' : '沒有符合的客訴。'}</p></section>`}
    ${stats}`;
  };
  V.cmpModal = function cmpModal(st, D) {
    const days = Array.from({ length: 8 }, (_, k) => L.addDays(D.now.date, -k));
    const t0 = Math.floor(D.now.min / 15) * 15;
    // 從凌晨 4:00（換日）排到隔天 03:45；過了午夜的存成營業日的分鐘（≥ 1440）
    const tOpts = (sel) => { let h = ''; for (let m = L.CUT; m < 1440 + L.CUT; m += 15) h += `<option value="${m}" ${m === sel ? 'selected' : ''}>${OS.hmd(m)}</option>`; return h; };
    const mgrTo = L.active(st).filter((s) => s.role !== 'staff');
    return `<h2>登記客訴</h2><p class="note">先照客人的話記下來；處理和補償由店長決定。</p>
      <div class="two"><label class="field">從哪裡反映<select id="cp-ch">${Object.entries(L.CMP_CH).map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></label><label class="field">類別<select id="cp-cat">${Object.entries(L.CMP_CAT).map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></label></div>
      <div class="two"><label class="field">發生日期<select id="cp-date">${days.map((d) => `<option value="${d}">${L.dayLabel(d)}</option>`).join('')}</select></label><label class="field">大約幾點<select id="cp-t">${tOpts(t0)}</select></label></div>
      <fieldset class="field"><legend>嚴重程度</legend><div class="filters">${Object.entries(L.CMP_LVL).map(([k, n]) => `<label class="radio"><input type="radio" name="cp-lvl" value="${k}" ${k === 'mid' ? 'checked' : ''}><span><b>${n}</b><small>${k === 'high' ? '異物、吃了不舒服、受傷' : k === 'mid' ? '一般不滿意' : '小建議'}・${L.CMP_DUE[k] / 60} 小時內結案</small></span></label>`).join('')}</div></fieldset>
      <label class="field">客人反映什麼<textarea id="cp-text" rows="3" maxlength="200" placeholder="例如：等了 25 分鐘還沒上餐，催了兩次"></textarea></label>
      <label class="field">桌號／訂單號（選填）<input id="cp-ref" maxlength="20" placeholder="例如：A3、外送單 #2041"></label>
      <div class="two"><label class="field">顧客稱呼（選填）<input id="cp-cn" maxlength="12" placeholder="例如：王先生"></label><label class="field">聯絡電話（選填）<input id="cp-tel" maxlength="20" inputmode="tel" placeholder="要回電才填"></label></div>
      <p class="note">顧客的姓名電話只有店長和老闆看得到，結案 90 天後自動刪除。</p>
      ${D.mgr ? `<div class="two"><label class="field">交給誰處理<select id="cp-to">${mgrTo.map((s) => `<option value="${s.id}" ${s.id === D.me.id ? 'selected' : ''}>${esc(s.name)}（${L.ROLE[s.role]}）</option>`).join('')}</select></label><label class="field">相關同事（選填）<select id="cp-sid"><option value="">不指定</option>${L.crew(st).map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></label></div>` : ''}
      <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="cmpAdd">登記</button></div>`;
  };
  V.cmpCloseModal = function cmpCloseModal(st, D, id) {
    const c = (st.cmp || []).find((x) => x.id === id);
    if (!c) return '<h2>找不到這筆客訴</h2><div class="acts"><button class="btn" data-act="close">關閉</button></div>';
    const defDoc = c.ch === 'review' ? 'MKT-01' : c.cat === 'slow' ? 'SOP-02' : c.cat === 'food' ? 'SOP-05' : c.cat === 'service' || c.cat === 'order' ? 'SOP-06' : 'SOP-04';
    return `<h2>結案：${L.CMP_CAT[c.cat]}</h2><p class="note">${L.dayLabel(c.date)} ${hm(c.t)}・${esc(L.cmpCut(c.text, 30))}</p>
      <div class="two"><label class="field">怎麼處理<select id="cc-how">${Object.entries(L.CMP_FIX).map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></label><label class="field">補償金額（元）<input id="cc-amt" type="number" inputmode="numeric" min="0" max="50000" placeholder="沒有就留空"></label></div>
      <p class="note">退款請在 POS 做（日結營收會扣掉，不另記支出）；重做、招待、折價券的成本會記到財務的「客訴補償」。</p>
      <div class="two"><label class="field">原因<select id="cc-cause"><option value="">請選原因</option>${Object.entries(L.CMP_CAUSE).map(([k, n]) => `<option value="${k}" ${c.cat === 'slow' && k === 'staff' ? 'selected' : ''}>${n}</option>`).join('')}</select></label><label class="field">原因說明（選填）<input id="cc-note" maxlength="100" placeholder="例如：午餐只有 2 人出餐"></label></div>
      <label class="field">之後怎麼預防（選填）<input id="cc-prev" maxlength="100" placeholder="例如：尖峰前先把湯和配料備好"></label>
      <label class="field">相關 SOP（選填）<select id="cc-doc"><option value="">不指定</option>${st.docs.map((d) => `<option value="${esc(d.id)}" ${d.id === defDoc ? 'selected' : ''}>${esc(d.id)} ${esc(d.title)}</option>`).join('')}</select></label>
      <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="cmpClose" data-id="${esc(c.id)}">結案</button></div>`;
  };

  /* ================= Google 評論 ================= */
  const stars = (n) => `<span class="stars" aria-hidden="true">${'★'.repeat(n)}<i>${'★'.repeat(5 - n)}</i></span><span class="vh">${n} 星</span>`;
  const revDue = (x) => (x.st === 'replied' ? '<span class="chip green">已回覆</span>' : x.st === 'skip' ? '<span class="chip">不需回覆</span>' : x.st === 'old' ? '<span class="chip">舊評論</span>'
    : `<span class="chip ${x.over ? 'red' : x.left < 120 ? 'amber' : ''}">${x.st === 'check' ? '待店長確認・' : ''}${x.over ? '逾時・' : ''}${L.leftText(x.left)}</span>`);
  const revCard = (st, D, x) => {
    const R = D.rev;
    const open = L.revOpen(x);
    const mine = D.mgr || x.to === D.me.id;
    const top = x.rk.reasons.filter((r) => r.pts > 0).sort((a, b) => b.pts - a.pts).slice(0, 3);
    const rp = x.reply;
    return `<article class="cmp rv ${x.rk.lvl} ${open ? '' : 'done'}" id="rv-${esc(x.id)}">
    <div class="ah">${stars(x.stars)}<button class="chip rk ${lvlChip[x.rk.lvl]}" ${whyAttr('revRisk', x.id)}>${L.REV_LVL[x.rk.lvl]}風險・${x.rk.score} 分</button><span class="chip">${L.REV_ST[x.st]}</span><button class="due" ${whyAttr('revItem', x.id)}>${revDue(x)}<span class="vh">：看期限怎麼算</span></button></div>
    <h3 ${whyAttr('revItem', x.id)}>${x.text ? esc(x.text) : '<span class="mute">（只給星等，沒有留文字）</span>'}</h3>
    <p class="meta" ${whyAttr('revItem', x.id)}>${esc(x.author)}・${L.dayLabel(x.date)} ${hm(x.t)} 發表${x.at ? `・${L.md(x.at.date)} ${hm(x.at.t)} 同步進來` : ''}${x.to ? `・交給 <b>${nm(st, x.to)}</b>` : ''}${x.edits ? '・客人改過' : ''}</p>
    ${top.length && x.stars <= 3 ? `<ul class="rsn" ${whyAttr('revRisk', x.id)}>${top.map((r) => `<li><b>+${r.pts}</b>${esc(r.text.split('：')[0])}</li>`).join('')}</ul>` : ''}
    ${x.cmp ? `<p class="meta"><button class="lnk" ${whyAttr('cmpItem', x.cmp)}>已轉成客訴 ›</button></p>` : ''}
    ${x.st === 'check' && x.draft ? `<div class="fix drf" ${whyAttr('revItem', x.id)}><b>${nm(st, x.draft.by)}寫的回覆，等店長確認</b><br>${esc(x.draft.text)}</div>` : ''}
    ${rp ? `<div class="fix" ${whyAttr('revItem', x.id)}><b>回覆</b>・${nm(st, rp.by)}${rp.ok ? '（店長確認）' : ''}・${L.md(rp.date)} ${hm(rp.t)}<br>${esc(rp.text)}</div>` : ''}
    ${x.skip ? `<div class="fix" ${whyAttr('revItem', x.id)}><b>不需回覆</b>・${esc(x.skip.why)}・${nm(st, x.skip.by)}</div>` : ''}
    <div class="acts2">
      ${open && mine ? `<button class="btn sm p" data-act="revReplyOpen" data-id="${esc(x.id)}">${x.st === 'check' && D.mgr ? '確認回覆' : '回覆'}</button>` : ''}
      ${open && mine && !x.cmp ? `<button class="btn sm" data-act="revCmpOpen" data-id="${esc(x.id)}">轉成客訴</button>` : ''}
      ${open && mine && (D.mgr || x.rk.lvl === 'low') ? `<button class="btn sm" data-act="revSkip" data-id="${esc(x.id)}">不需回覆</button>` : ''}
      ${x.url ? `<a class="btn sm" href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">在 Google 看</a>` : ''}
      ${D.mgr && open ? `<span class="mk"><select id="rt-${esc(x.id)}" class="mini" aria-label="交給誰">${L.active(st).filter((s) => s.role !== 'owner').map((s) => `<option value="${s.id}" ${s.id === x.to ? 'selected' : ''}>${esc(s.name)}${R.cfg.cs.includes(s.id) ? '（客服）' : ''}</option>`).join('')}</select><button class="btn sm" data-act="revAssign" data-id="${esc(x.id)}">交給這位</button></span>` : ''}
      ${D.mgr && !open && x.st !== 'old' ? `<span class="mk"><button class="btn sm" data-act="revReopen" data-id="${esc(x.id)}">重新打開</button></span>` : ''}
    </div>
  </article>`;
  };
  // 連線狀況：試用（虛構）、還沒連結、已連結（上次同步幾點、抓到幾則）
  const revSrc = (st, D) => {
    const R = D.rev;
    const y = R.sync;
    const last = y ? `上次同步 ${L.md(y.date)} ${hm(y.t)}（新的 ${y.n} 則）` : '還沒同步過';
    if (st.demo) return `<p class="banner" ${whyAttr('revSync', '')}>試用版：評論是虛構的，照時間大約每 30 分鐘「同步」一次・${last}</p>`;
    if (!R.cfg.place) return `<p class="banner bad" ${whyAttr('revSync', '')}>還沒連結 Google 店家${D.mgr ? '：到下面的「評論設定」找你的店' : '：請店長到「評論」頁設定'}</p>`;
    return `<p class="banner" ${whyAttr('revSync', '')}>已連結 Google：${esc(R.meta && R.meta.name ? R.meta.name : R.cfg.name || '你的店')}・${last}</p>`;
  };
  V.rev = function rev(st, D) {
    const R = D.rev;
    const f = ['open', 'done', 'all'].includes(ui.revF) ? ui.revF : 'open';
    const done = R.all.filter((x) => !L.revOpen(x));
    const base = f === 'open' ? R.open : f === 'done' ? done : R.all;
    const lf = ['high', 'mid', 'low'].includes(ui.revL) ? ui.revL : '';
    const list = base.filter((x) => !lf || x.rk.lvl === lf);
    const lvN = (k) => base.filter((x) => x.rk.lvl === k).length;
    const kpis = D.mgr ? `
      ${kpi('Google 評分', R.rating != null ? `${R.rating.toFixed(1)} ★` : '—', R.count != null ? `${OS.group(R.count)} 則・近 30 天平均 ${R.avg30 != null ? R.avg30.toFixed(1) : '—'}` : '還沒同步', null, ['revRating', ''])}
      ${kpi('待回覆', `${R.open.length} 則`, R.over.length ? `${R.over.length} 則超過期限` : R.open.length ? `最近的期限：${L.leftText(R.open[0].left)}` : '都回覆了', null, ['revOpen', ''])}
      ${kpi('公關風險高', `${R.high.length} 則`, R.high.length ? `最急的：${L.leftText(R.high[0].left)}` : '目前沒有', null, ['revHigh', ''])}
      ${kpi('平均回覆', R.avgH != null ? `${R.avgH.toFixed(1)} 小時` : '—', `本月回覆 ${R.rep.length} 則・準時 ${R.onTime} 則`, null, ['revTime', ''])}` : `
      ${kpi('交給我的', `${R.mine.length} 則`, R.mine.length ? `最近的期限：${L.leftText(R.mine[0].left)}` : '沒有要回覆的', null, ['revOpen', ''])}
      ${kpi('我回覆的', `${R.myDone.length} 則`, R.myDone.length ? `最近一則 ${L.md(R.myDone[0].reply.date)}` : '還沒有', null, ['revMine', ''])}`;
    const grp = L.REV_KW.filter((g) => R.grp[g.k]).sort((a, b) => R.grp[b.k] - R.grp[a.k]);
    const dMax = Math.max(1, ...R.dist);
    const gMax = Math.max(1, ...grp.map((g) => R.grp[g.k]));
    const ana = D.mgr && R.r30.length ? `<section class="pn mt"><h2>公關風險分析<span class="r"><button class="lnk" ${whyAttr('revRating', '')}>近 30 天 ${R.r30.length} 則</button></span></h2>
      <div class="g g2 cmpa"><div><h3 class="sub">星等分布</h3><div class="rows">${[5, 4, 3, 2, 1].map((s) => `<button class="row lnk" ${whyAttr('revStars', s)}><span class="t">${s} 星</span><span class="bar"><i style="width:${((R.dist[s - 1] / dMax) * 100).toFixed(1)}%;background:${s <= 2 ? 'var(--red)' : s === 3 ? 'var(--s3)' : 'var(--s2)'}"></i></span><span class="v">${R.dist[s - 1]} 則</span></button>`).join('')}</div></div>
      <div><h3 class="sub"><button class="lnk" ${whyAttr('revNeg', '')}>負評在抱怨什麼（3 星以下 ${R.neg30.length} 則）</button></h3>${grp.length ? `<div class="rows">${grp.map((g) => `<button class="row lnk" ${whyAttr('revGrp', g.k)}><span class="t">${g.name}</span><span class="bar"><i style="width:${((R.grp[g.k] / gMax) * 100).toFixed(1)}%;background:${g.sev ? 'var(--red)' : 'var(--s2)'}"></i></span><span class="v">${R.grp[g.k]} 則</span></button>`).join('')}</div>` : '<p class="empty">負評沒有提到特定的問題。</p>'}</div></div>
      <p class="note mt" ${whyAttr('revRule', '')}>風險分數＝星等＋內容提到的事（吃了不舒服、衛生、受傷最重，提到要爆料、檢舉也加分）＋同一類近 30 天重複＋拖太久沒回；60 分以上，或 3 星以下又提到健康、衛生、受傷，就是高風險。看完整規則 ›</p></section>` : '';
    const csIds = R.cfg.cs;
    // 已經是客服同事的照順位排前面，存的時候順位不變
    const people = [...csIds.map((id) => L.staffOf(st, id)).filter((s) => s && s.active), ...L.active(st).filter((s) => s.role !== 'owner' && !csIds.includes(s.id))];
    const setCard = D.mgr ? `<section class="pn mt" id="revset"><h2>評論設定<span class="r">${st.demo ? '試用版不會連到 Google' : OS.lcfg && OS.lcfg.google ? '伺服器已設定 Google 金鑰' : '伺服器還沒設定 Google 金鑰'}</span></h2>
      <div class="two"><label class="field">Google 店家（Place ID，或含 place_id 的 Google 地圖網址）<input id="rv-place" maxlength="400" value="${esc(R.cfg.place)}" placeholder="ChIJ 開頭的一串字"></label>
      <div class="field"><span>用店名找</span><div class="nt"><input id="rv-q" maxlength="60" placeholder="例如：日日麵飯館 信義" aria-label="用店名找 Google 店家"><button class="btn sm" data-act="revFind">找我的店</button></div><div id="rv-found"></div></div></div>
      <fieldset class="field"><legend>客服同事（評論會自動交給勾選的人；勾選的人裡排最前面的是第一順位，高風險的優先交給這位）</legend><div class="filters">${people.map((s) => `<label class="radio"><input type="checkbox" name="rv-cs" value="${s.id}" ${csIds.includes(s.id) ? 'checked' : ''}><span><b>${esc(s.name)}</b><small>${esc(s.title || L.ROLE[s.role])}${csIds[0] === s.id ? '・第一順位' : ''}</small></span></label>`).join('')}</div></fieldset>
      <p class="note" data-nowhy>怎麼分：高風險給第一順位（在班的優先）；其他的給手上待回覆最少、這 30 天分到最少的人。沒有勾任何人就交給店長。<br>限制：Google 每次最多給 5 則「最相關」的評論，看不到店家已經回覆了哪些；要從系統直接回覆到 Google，需要再申請 Google 商家檔案（Business Profile）授權，現在是複製回覆、到 Google 貼上。</p>
      <div class="acts"><button class="btn p" data-act="revSet">儲存設定</button></div></section>` : '';
    return `${head(st, D, '評論', D.mgr ? 'Google 評論自動交給客服同事；公關風險高的立刻通知' : '交給你的 Google 評論：照草稿改一改，貼到 Google', D.mgr || R.isCs ? '<button class="btn sm p" data-act="revSync">立即同步</button>' : '')}
    ${revSrc(st, D)}
    <section class="kpis">${kpis}</section>
    ${alertList(D, 'rev')}
    <div class="filters mt" role="group" aria-label="評論狀態">${[['open', '待回覆', R.open.length], ['done', '已處理', done.length], ['all', '全部', R.all.length]].map(([k, n, c]) => `<button data-act="revF" data-v="${k}" aria-pressed="${f === k}">${n} ${c}</button>`).join('')}<span class="sep"></span>${['high', 'mid', 'low'].filter((k) => lvN(k)).map((k) => `<button data-act="revL" data-v="${lf === k ? '' : k}" aria-pressed="${lf === k}">${L.REV_LVL[k]}風險 ${lvN(k)}</button>`).join('')}</div>
    ${list.length ? `<div class="cmps">${list.slice(0, 30).map((x) => revCard(st, D, x)).join('')}</div>${list.length > 30 ? `<p class="note mt" data-nowhy>只列最近 30 則，共 ${list.length} 則。</p>` : ''}` : `<section class="pn mt"><p class="empty">${f === 'open' ? '沒有要回覆的評論。' : '沒有符合的評論。'}</p></section>`}
    ${ana}
    ${setCard}`;
  };
  V.revReplyModal = function revReplyModal(st, D, id) {
    const x = D.rev.all.find((y) => y.id === id);
    if (!x) return '<h2>找不到這則評論</h2><div class="acts"><button class="btn" data-act="close">關閉</button></div>';
    const text = x.draft ? x.draft.text : L.revDraft(x, st, x.rk);
    const hi = x.rk.lvl === 'high';
    const send = hi && !D.mgr ? '送店長確認' : x.st === 'check' ? '確認，記為已回覆' : '記為已回覆';
    return `<h2>回覆 Google 評論</h2>
      <div class="cmp rv ${x.rk.lvl}"><div class="ah">${stars(x.stars)}<span class="chip ${lvlChip[x.rk.lvl]}">${L.REV_LVL[x.rk.lvl]}風險・${x.rk.score} 分</span></div><h3>${x.text ? esc(x.text) : '（只給星等，沒有留文字）'}</h3><p class="meta">${esc(x.author)}・${L.dayLabel(x.date)} ${hm(x.t)}</p></div>
      ${x.rk.acts.length ? `<h3 class="sub mt">建議做法</h3><ul class="acts-l">${x.rk.acts.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>` : ''}
      <label class="field">回覆內容（草稿是系統照評論內容組的，請改成自己的話）<textarea id="rv-text" rows="7" maxlength="600">${esc(text)}</textarea></label>
      <p class="note">${hi && !D.mgr ? '高風險的回覆要店長確認：按「送店長確認」，店長確認後再貼到 Google。' : '系統還不能直接回到 Google：按「複製」，到 Google 地圖或商家檔案貼上，再按「記為已回覆」。'}不要在回覆裡寫客人的電話、訂單內容，也不要和客人爭論。</p>
      <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn" data-act="revCopy">複製</button><button class="btn" data-act="revDraft" data-id="${esc(x.id)}">存草稿</button>${x.url ? `<a class="btn" href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">打開 Google</a>` : ''}<button class="btn p" data-act="revReply" data-id="${esc(x.id)}">${send}</button></div>`;
  };
  V.revCmpModal = function revCmpModal(st, D, id) {
    const x = D.rev.all.find((y) => y.id === id);
    if (!x) return '<h2>找不到這則評論</h2><div class="acts"><button class="btn" data-act="close">關閉</button></div>';
    const cat = x.rk.cat || 'other';
    return `<h2>轉成客訴</h2><p class="note">用評論的內容和發表時間登記一筆「網路評論」客訴，交給店長追蹤到結案；兩邊會互相連結。</p>
      <p class="note">${stars(x.stars)}「${esc(L.cmpCut(x.text || '（沒有留文字）', 40))}」</p>
      <div class="two"><label class="field">類別<select id="rc-cat">${Object.entries(L.CMP_CAT).map(([k, n]) => `<option value="${k}" ${k === cat ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <label class="field">嚴重程度<select id="rc-lvl">${Object.entries(L.CMP_LVL).map(([k, n]) => `<option value="${k}" ${k === x.rk.lvl ? 'selected' : ''}>${n}・${L.CMP_DUE[k] / 60} 小時內結案</option>`).join('')}</select></label></div>
      <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="revToCmp" data-id="${esc(x.id)}">登記客訴</button></div>`;
  };
})();
