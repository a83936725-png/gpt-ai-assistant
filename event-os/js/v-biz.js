/* 活動企劃營運系統：月報財務、照片牆、公司藍圖、設定（公司資料、每月固定成本、備份還原、示範資料）。 */
(function init(root) {
  const EOS = root.EOS;
  const { S, UI } = EOS;
  const {
    esc, nt, pct, dateW, monthName,
  } = UI;
  // 圖表顏色：驗證過的預設色盤第 1、2 格（營收、毛利），一個系列的長條用第 1 格
  const C1 = '#2E4C6D';
  const C2 = '#B9533A';

  /* ---------- 月報 ---------- */
  UI.views.reports = (m) => {
    const month = /^\d{4}-\d{2}$/.test(m || '') ? m : EOS.today().slice(0, 7);
    const r = EOS.monthReport(S.db, month);
    const be = EOS.breakEven(S.db, month);
    const trend = [];
    for (let i = 11; i >= 0; i -= 1) trend.push(EOS.monthReport(S.db, EOS.addMonths(month, -i)));
    const max = Math.max(1, ...trend.map((t) => Math.max(t.revenue, t.profit)));
    const year = month.slice(0, 4);
    const yearRows = [];
    for (let i = 1; i <= 12; i += 1) yearRows.push(EOS.monthReport(S.db, `${year}-${String(i).padStart(2, '0')}`));
    const yr = { revenue: EOS.sum(yearRows, (x) => x.revenue), profit: EOS.sum(yearRows, (x) => x.profit), count: EOS.sum(yearRows, (x) => x.count) };
    const ranking = S.list('clients').map((c) => {
      const evs = S.list('events').filter((e) => e.clientId === c.id && EOS.counted(e) && e.date.startsWith(year));
      const ms = evs.map((e) => EOS.money(e, S.db));
      return {
        c, n: evs.length, spend: EOS.sum(ms, (x) => x.revenue), profit: EOS.sum(ms, (x) => x.profit),
      };
    }).filter((x) => x.n).sort((a, b) => b.spend - a.spend).slice(0, 10);
    const cats = Object.entries(r.byCat).filter(([, v]) => v).sort((a, b) => b[1] - a[1]);
    const types = Object.entries(r.byType).sort((a, b) => b[1].revenue - a[1].revenue);
    const fixedRows = ((S.db.settings.fin || {}).fixed || []);
    return `<div class="page-head"><div><h2>月報財務</h2><p class="muted">每個月辦了幾場、賺多少、錢花在哪、物資用掉多少；扣掉固定成本才是真的賺</p></div>
      <div class="actions"><button class="ghost" data-act="reportCsv" data-m="${month}">匯出本月明細 CSV</button><button class="ghost" data-act="print">列印</button></div></div>
      <div class="calbar"><button data-go="#/reports/${EOS.addMonths(month, -1)}">‹</button><h3>${monthName(month)}</h3><button data-go="#/reports/${EOS.addMonths(month, 1)}">›</button><button class="ghost" data-go="#/reports">本月</button></div>
      <section class="kpis">${UI.kpi('場次', `${r.count} 場`, `洽談中 ${r.pending}・取消 ${r.cancelled}`)}${UI.kpi('營收', nt(r.revenue), `已收 ${nt(r.paid)}・未收 ${nt(r.unpaid)}`)}
        ${UI.kpi('變動成本', nt(r.cost), `每場平均 ${nt(r.count ? r.cost / r.count : 0)}`)}${UI.kpi('毛利', nt(r.profit), `毛利率 ${pct(r.margin)}`, r.profit >= 0 ? 'good' : 'bad')}
        ${UI.kpi('淨利（扣固定成本）', nt(r.net), `固定成本 ${nt(r.fixed)}`, r.net >= 0 ? 'good' : 'bad')}</section>
      <div class="cols">
        <section class="card"><h3>損益</h3><dl class="pl">
          <dt>營收</dt><dd>${nt(r.revenue)}</dd><dt>− 變動成本（廠商、人力、物資…）</dt><dd>${nt(r.cost)}</dd><dt class="big">= 毛利</dt><dd class="big">${nt(r.profit)}</dd>
          <dt>− 每月固定成本</dt><dd>${nt(r.fixed)}</dd><dt class="big">= 淨利</dt><dd class="big ${r.net < 0 ? 'neg' : 'pos'}">${nt(r.net)}</dd>
          <dt>當月進貨支出（參考）</dt><dd>${nt(r.purchaseTotal)}</dd></dl>
          <h4>損益兩平</h4><p>最近 3 個月每場平均毛利 <b>${nt(be.avg)}</b>（${be.sample} 場），每月固定成本 <b>${nt(be.fixed)}</b> → 每個月要辦 <b>${be.need == null ? '—' : `${be.need} 場`}</b> 才打平。${be.need != null && r.count < be.need ? `這個月 ${r.count} 場，還差 ${be.need - r.count} 場。` : ''}</p>
          <p class="muted small">固定成本：${fixedRows.map((x) => `${esc(x.name)} ${nt(x.amount)}`).join('、')}（在「設定」改）</p></section>
        <section class="card"><h3>成本結構</h3>${cats.length ? `<ul class="catbars">${cats.map(([k, v]) => `<li data-tip="${esc(k)}：${nt(v)}（${pct(r.cost ? v / r.cost : 0)}）"><span>${esc(k)}</span>${UI.bar(r.cost ? (v / r.cost) * 100 : 0, C1)}<b>${nt(v)}</b></li>`).join('')}</ul>` : UI.empty('這個月沒有成本')}
          <h4>各類型活動</h4>${types.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>類型</th><th class="r">場次</th><th class="r">營收</th><th class="r">毛利</th><th class="r">毛利率</th></tr></thead><tbody>${types.map(([t, x]) => `<tr><td>${UI.typeChip(t)}</td><td class="r">${x.n}</td><td class="r">${nt(x.revenue)}</td><td class="r">${nt(x.profit)}</td><td class="r">${pct(x.revenue ? x.profit / x.revenue : 0)}</td></tr>`).join('')}</tbody></table></div>` : UI.empty('這個月沒有活動')}</section>
      </div>
      <section class="card"><h3>每一場賺多少</h3>${r.rows.length ? `<div class="table-wrap"><table class="tbl click"><thead><tr><th>日期</th><th>活動</th><th>客戶</th><th class="r">營收</th><th class="r">廠商外包</th><th class="r">人力</th><th class="r">物資</th><th class="r">場地餐飲等</th><th class="r">毛利</th><th class="r">毛利率</th><th class="r">未收</th></tr></thead><tbody>
        ${r.rows.map(({ ev, m: x }) => `<tr data-go="#/event/${esc(ev.id)}"><td>${esc(dateW(ev.date))}</td><td>${esc(ev.title)}</td><td>${esc(UI.clientName(ev.clientId))}</td><td class="r">${nt(x.revenue)}</td><td class="r">${nt(x.byCat.廠商外包)}</td><td class="r">${nt(x.byCat.人力)}</td><td class="r">${nt(x.supply)}</td>
          <td class="r">${nt(x.cost - x.byCat.廠商外包 - x.byCat.人力 - x.supply)}</td><td class="r ${x.profit < 0 ? 'neg' : ''}"><b>${nt(x.profit)}</b></td><td class="r">${pct(x.margin)}</td><td class="r">${x.unpaid ? `<span class="late">${nt(x.unpaid)}</span>` : '—'}</td></tr>`).join('')}
        </tbody><tfoot><tr class="tot"><td colspan="3">合計 ${r.count} 場</td><td class="r">${nt(r.revenue)}</td><td class="r">${nt(r.byCat.廠商外包)}</td><td class="r">${nt(r.byCat.人力)}</td><td class="r">${nt(r.byCat.物資)}</td><td class="r">${nt(r.cost - r.byCat.廠商外包 - r.byCat.人力 - r.byCat.物資)}</td><td class="r">${nt(r.profit)}</td><td class="r">${pct(r.margin)}</td><td class="r">${nt(r.unpaid)}</td></tr></tfoot></table></div>` : UI.empty('這個月沒有簽約的活動')}</section>
      <section class="card"><h3>物資耗用 <a class="more" href="#/supplies/use/${month}">看全部 →</a></h3>${r.use.filter((u) => !u.reuse).length ? `<div class="usegrid">${r.use.filter((u) => !u.reuse).slice(0, 16).map((u) => `<div><b>${esc(u.name)}</b><span>${u.qty} ${esc(u.unit)}</span><small>${nt(u.cost)}・${u.events} 場</small></div>`).join('')}</div>` : UI.empty('沒有物資耗用')}</section>
      <section class="card"><h3>近 12 個月</h3>
        <div class="legend"><span><i style="background:${C1}"></i>營收</span><span><i style="background:${C2}"></i>毛利</span><span class="muted">虛線：每月固定成本 ${nt(r.fixed)}</span></div>
        <div class="trend" style="--fix:${Math.min(1, r.fixed / max).toFixed(3)}">${trend.map((t) => `<a class="col" href="#/reports/${t.month}" data-tip="${monthName(t.month)}：${t.count} 場，營收 ${nt(t.revenue)}，毛利 ${nt(t.profit)}">
          <span class="bars"><i style="height:${(t.revenue / max) * 100}%;background:${C1}"></i><i style="height:${(Math.max(0, t.profit) / max) * 100}%;background:${C2}"></i></span><small class="${t.month === month ? 'on' : ''}">${Number(t.month.slice(5))}月</small></a>`).join('')}<b class="fixline"></b></div>
        <div class="table-wrap"><table class="tbl small"><thead><tr><th>月份</th>${trend.map((t) => `<th class="r">${Number(t.month.slice(5))}月</th>`).join('')}</tr></thead><tbody>
          <tr><th>場次</th>${trend.map((t) => `<td class="r">${t.count}</td>`).join('')}</tr><tr><th>營收</th>${trend.map((t) => `<td class="r">${(t.revenue / 1000).toFixed(0)}k</td>`).join('')}</tr><tr><th>毛利</th>${trend.map((t) => `<td class="r">${(t.profit / 1000).toFixed(0)}k</td>`).join('')}</tr></tbody></table></div></section>
      <div class="cols"><section class="card"><h3>${year} 年累計</h3><dl class="pl"><dt>場次</dt><dd>${yr.count} 場</dd><dt>營收</dt><dd>${nt(yr.revenue)}</dd><dt>毛利</dt><dd>${nt(yr.profit)}</dd><dt>毛利率</dt><dd>${pct(yr.revenue ? yr.profit / yr.revenue : 0)}</dd></dl></section>
        <section class="card"><h3>${year} 年客戶排行</h3>${ranking.length ? `<div class="table-wrap"><table class="tbl click"><thead><tr><th>客戶</th><th class="r">場次</th><th class="r">消費</th><th class="r">我們賺</th></tr></thead><tbody>${ranking.map((x) => `<tr data-go="#/client/${esc(x.c.id)}"><td>${esc(x.c.name)}</td><td class="r">${x.n}</td><td class="r">${nt(x.spend)}</td><td class="r">${nt(x.profit)}</td></tr>`).join('')}</tbody></table></div>` : UI.empty('還沒有資料')}</section></div>`;
  };
  UI.acts.reportCsv = (el) => {
    const r = EOS.monthReport(S.db, el.dataset.m);
    UI.csv(`月報-${el.dataset.m}.csv`, [['日期', '活動', '類型', '客戶', '營收', '廠商外包', '人力', '場地', '餐飲', '印刷製作', '交通運費', '其他', '物資', '總成本', '毛利', '毛利率', '已收', '未收'],
      ...r.rows.map(({ ev, m }) => [ev.date, ev.title, ev.type, UI.clientName(ev.clientId), m.revenue, ...EOS.COST_CATS.map((c) => m.byCat[c]), m.supply, m.cost, m.profit, `${(m.margin * 100).toFixed(1)}%`, m.paid, m.unpaid]),
      [], ['合計', '', '', '', r.revenue, ...EOS.COST_CATS.map((c) => r.byCat[c]), r.byCat.物資, r.cost, r.profit, `${(r.margin * 100).toFixed(1)}%`, r.paid, r.unpaid],
      ['每月固定成本', '', '', '', '', '', '', '', '', '', '', '', '', r.fixed], ['淨利', '', '', '', '', '', '', '', '', '', '', '', '', '', r.net]]);
  };

  /* ---------- 照片牆 ---------- */
  const G = {
    type: '', kind: '', q: '', pub: 'pub',
  };
  UI.views.gallery = () => {
    let items = [];
    S.list('events').forEach((e) => (e.photos || []).forEach((p) => items.push({ p, e })));
    const types = [...new Set(items.map((x) => x.e.type))];
    const all = items.length;
    if (G.pub === 'pub') items = items.filter((x) => EOS.photoPublic(x.e, x.p));
    const hidden = G.pub === 'pub' ? all - items.length : 0;
    if (G.type) items = items.filter((x) => x.e.type === G.type);
    if (G.kind) items = items.filter((x) => x.p.kind === G.kind);
    if (G.q) items = items.filter((x) => `${x.e.title} ${x.p.cap} ${(x.e.form || {}).theme || ''}`.includes(G.q));
    items.sort((a, b) => (a.e.date < b.e.date ? 1 : -1));
    const badge = (e) => { const c = EOS.consentOf(e.consent); return `<small class="chip" style="--c:${c.color}">${esc(c.short)}</small>`; };
    return `<div class="page-head"><div><h2>照片牆</h2><p class="muted">每一場的佈置長什麼樣子：給客戶挑風格、給同事參考。照片在活動頁的「照片」上傳；客人同意公開的才會出現在「可以給客人看」。</p></div></div>
      <div class="filters"><select data-g="pub"><option value="pub"${G.pub === 'pub' ? ' selected' : ''}>可以給客人看的</option><option value="all"${G.pub === 'all' ? ' selected' : ''}>全部（只給同事參考）</option></select><select data-g="type"><option value="">全部類型</option>${types.map((t) => `<option${G.type === t ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>
        <select data-g="kind"><option value="">全部照片</option>${EOS.PHOTO_KINDS.map((k) => `<option${G.kind === k ? ' selected' : ''}>${k}</option>`).join('')}</select>
        <input type="search" data-g="q" placeholder="搜尋主題、活動" value="${esc(G.q)}"><span class="muted">${items.length} 張</span></div>
      ${hidden ? `<p class="note small">另外有 ${hidden} 張照片客人還沒同意公開（或不公開、不能露臉的活動照），先藏起來了。要看可以切到「全部」；要公開，到那場活動的「概要」改「照片能不能公開」。</p>` : ''}
      ${items.length ? `<div class="gallery">${items.map(({ p, e }) => `<figure data-act="lightbox" data-url="${esc(p.url)}" data-cap="${esc(`${p.cap || ''}｜${e.title}・${e.date}｜${EOS.photoPublic(e, p) ? '可以公開' : '不能公開'}`)}" data-ev="${esc(e.id)}">${UI.img(p.url, p.cap)}
        <figcaption><b>${esc(p.cap || e.title)}</b><small>${UI.typeChip(e.type)} ${esc(UI.md(e.date))}・${esc(p.kind || '')}${G.pub === 'all' ? ` ${badge(e)}` : ''}</small></figcaption></figure>`).join('')}</div>` : UI.empty('還沒有照片。到活動頁的「照片」上傳佈置照，就會出現在這裡。')}`;
  };
  document.addEventListener('change', (e) => { const k = e.target.dataset && e.target.dataset.g; if (k && k !== 'q') { G[k] = e.target.value; UI.render(); } });
  document.addEventListener('input', (e) => {
    if (!(e.target.dataset && e.target.dataset.g === 'q')) return;
    G.q = e.target.value;
    clearTimeout(UI.qT3);
    UI.qT3 = setTimeout(() => { UI.render(); const i = document.querySelector('[data-g="q"]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 250);
  });
  UI.acts.lightbox = async (el) => {
    const lb = document.getElementById('lightbox');
    const src = await S.photoSrc(el.dataset.url);
    lb.innerHTML = `<button class="x" aria-label="關閉">×</button><img src="${esc(src)}" alt=""><p>${esc(el.dataset.cap)}${el.dataset.ev ? ` <a href="#/event/${esc(el.dataset.ev)}/photos">看活動 →</a>` : ''}</p>`;
    lb.hidden = false;
    lb.onclick = (e) => { if (e.target.tagName !== 'A') lb.hidden = true; };
  };

  /* ---------- 公司藍圖 ---------- */
  const LINES = [
    ['親子家庭活動', '抓周、收涎、性別揭曉、生日派對、親子聚會、家庭紀念日、兒童課程', '#B9533A', 'family'],
    ['企業商業活動', '品牌發表會、開幕活動、VIP 客戶活動、企業家庭日、員工團建、尾牙春酒、記者會', '#2E4C6D', 'biz'],
    ['私人客製活動', '求婚、訂婚、婚禮派對、周年紀念、驚喜派對、私人晚宴、主題聚會', '#7D4F68', 'private'],
    ['場地及異業合作', '場地出租、攝影棚出租、講座、手作課程、品牌快閃、產品體驗、媽媽社群／親子品牌合作', '#A57F2C', 'venue'],
  ];
  const DEPT = [
    ['業務開發部', '客戶開發、需求訪談、報價成交', '負責人兼任'], ['活動企劃部', '創意提案、預算、流程、時程', '1 人'],
    ['執行營運部', '場地管理、廠商協調、活動場控', '1 人'], ['品牌行銷部', 'IG、Threads、短影音、廣告、LINE', '兼任或外包'],
    ['設計製作部', '主視覺、背板、氣球、道具', '外包'], ['行政管理部', '合約、收款、記帳、採購', '兼任或外包'],
  ];
  const TEAM = [
    ['營運負責人', '自行設定', '必須'], ['活動企劃／PM', '38,000～45,000', '必須'], ['活動執行／場地管理', '33,000～38,000', '必須'],
    ['業務開發', '35,000～45,000＋獎金', '第二階段'], ['社群行銷', '32,000～40,000', '可外包'], ['平面設計師', '33,000～45,000', '可外包'], ['行政會計', '32,000～36,000', '可外包'],
  ];
  const ONCE = [
    ['公司設立或登記調整', 8000, 20000], ['品牌定位及 LOGO 設計', 10000, 30000], ['官方網站及預約系統', 15000, 50000], ['品牌形象攝影', 10000, 25000],
    ['活動道具及設備補充', 30000, 80000], ['音響、麥克風、燈光', 20000, 60000], ['收納及場地優化', 20000, 60000], ['合約及行政文件', 5000, 15000],
    ['保險初期預算', 5000, 20000], ['初期行銷宣傳', 20000, 50000],
  ];
  const STAGES = [
    ['第 1–3 個月', '站穩基本盤', '抓周＋親子派對做到穩定、建立外部資源庫（每類至少 2 家）、把常賣方案做成範本、累積佈置照片'],
    ['第 4–6 個月', '往外接案', '接企業、品牌的小型活動（家庭日、開幕、團建），補一位業務，用照片牆和案例提案'],
    ['第 7–12 個月', '空間變現', '場地出租、攝影棚、課程講座、異業合作，讓空間在沒有活動的日子也有收入'],
  ];
  if (EOS.D) EOS.D.zoom();
  UI.views.blueprint = () => {
    const money = S.money();
    const settings = S.db.settings || {};
    const fixed = (settings.fin || {}).fixed || [];
    const fixedSum = EOS.sum(fixed, (x) => x.amount);
    const be = money ? EOS.breakEven(S.db, EOS.today().slice(0, 7)) : null;
    const cov = S.can('vendors') ? EOS.vendorCoverage(S.db) : [];
    const staffBy = {};
    S.list('staff').filter((s) => s.active !== false).forEach((s) => { (staffBy[s.dept] = staffBy[s.dept] || []).push(s.name); });
    const zz = S.get('templates', 'tpl-zz');
    const fam = S.get('templates', 'tpl-family-day');
    const per = (t) => (t && t.fin ? EOS.sum(t.fin.quote, (x) => x.qty * x.price) - EOS.sum(t.fin.costs, (x) => x.amount) : 0);
    // 營運流程架構：和營運總彙整網站同一份圖（diagrams.js）；表名連到網站版的資料表說明
    const D = EOS.D;
    const gl = { href: (k) => `guide/#t-${k}`, blank: true, img: 'guide/img/' };
    const sample = money ? S.list('events').filter((e) => EOS.counted(e) && e.fin && (e.fin.quote || []).length).sort((a, b) => (a.date < b.date ? 1 : -1))[0] : null;
    const flowCards = D ? `<section class="card"><h3>營運流程 <small class="muted">（從客戶詢問到結案月報，8 個階段）</small></h3>${D.flow()}</section>
      <section class="card"><h3>每個階段誰做什麼 <small class="muted">（點截圖放大，點表名看資料表說明）</small></h3>${D.lanes(gl)}</section>
      <section class="card"><h3>系統架構</h3>${D.arch({ db: S.mode === 'cloud' ? 'ok' : 'none' })}</section>
      ${sample ? `<section class="card"><h3>一場活動的錢怎麼算</h3>${D.money({ m: EOS.money(sample, S.db), month: EOS.monthReport(S.db, EOS.today().slice(0, 7)), title: `以「${sample.title}」（${sample.date}）為例；最後一列是這個月的加總。` })}</section>` : ''}
      <section class="card"><h3>資料表關係圖 <small class="muted">（${(EOS.TABLES || []).length} 張表，點表名看欄位）</small></h3>${D.er(gl)}</section>` : '';
    return `<div class="page-head"><div><h2>公司藍圖</h2><p class="muted">從抓周空間轉型成活動企劃公司：定位、部門、團隊、資源、費用，一頁看完</p></div>
      <div class="actions"><a class="btn" href="guide/" target="_blank" rel="noopener">營運總彙整（網站版）</a></div></div>
      <section class="card hero"><h3>公司定位</h3><p class="big">活動企劃 × 場地經營 × 資源整合 × 活動執行</p>
        <p>原本的抓周空間當成<b>活動基地、展示場地、客戶入口和營收來源</b>，再逐步拓展到外部活動市場。採「<b>核心團隊＋外部合作廠商</b>」的輕資產模式：訂單還沒進來以前，不先把人事成本拉高。</p></section>
      ${flowCards}
      <section class="card"><h3>四大業務</h3><div class="lines">${LINES.map(([n, d, c, k]) => { const cnt = S.list('events').filter((e) => EOS.counted(e) && EOS.typeLine(e.type).k === k).length; return `<div style="--c:${c}"><b>${n}</b><p>${d}</p>${cnt ? `<small>已辦 ${cnt} 場</small>` : ''}</div>`; }).join('')}</div></section>
      <div class="cols"><section class="card"><h3>六大職能部門 <small class="muted">（不代表要聘六個部門，初期由少數人兼任）</small></h3><div class="table-wrap"><table class="tbl"><thead><tr><th>部門</th><th>負責</th><th>初期配置</th><th>目前</th></tr></thead><tbody>
        ${DEPT.map(([n, d, p]) => `<tr><td><b>${n}</b></td><td>${d}</td><td>${p}</td><td><small>${esc((staffBy[n] || []).join('、'))}</small></td></tr>`).join('')}</tbody></table></div></section>
        <section class="card"><h3>核心團隊 <small class="muted">（台中活動企劃月薪約 32,000～45,000）</small></h3><div class="table-wrap"><table class="tbl"><thead><tr><th>人員</th><th class="r">每月預估薪資</th><th>優先</th></tr></thead><tbody>
        ${TEAM.map(([n, s, p]) => `<tr><td>${n}</td><td class="r">${s}</td><td>${UI.chip(p, p === '必須' ? '#2E4C6D' : p === '第二階段' ? '#A57F2C' : '#8C8780')}</td></tr>`).join('')}</tbody></table></div>
        <p class="note">初期只聘兩位正職，加上老闆共三人，其他依活動規模調配。</p></section></div>
      ${cov.length ? `<section class="card"><h3>外部資源庫 <a class="more" href="#/vendors">管理 →</a></h3><div class="covmini">${cov.map((c) => `<a href="#/vendors/${c.k}" class="${c.ok ? 'ok' : c.backup ? '' : 'bad'}">${UI.seal(c.mark)}<b>${c.count}/${c.target}</b><small>${esc(c.name)}</small></a>`).join('')}</div>
        <p class="muted small">每家都要記：合作價格、對外售價、作品集、服務區域、付款方式、取消條款、備援廠商。每個重要類別至少 2 家能替代。</p></section>` : ''}
      ${money ? `<div class="cols"><section class="card"><h3>一次性投入 <small class="muted">（已有場地與抓周設備，估算區間）</small></h3><table class="tbl"><tbody>
        ${ONCE.map(([n, a, b]) => `<tr><td>${n}</td><td class="r">${nt(a)}～${nt(b)}</td></tr>`).join('')}</tbody><tfoot><tr class="tot"><td>總計</td><td class="r">${nt(EOS.sum(ONCE, (x) => x[1]))}～${nt(EOS.sum(ONCE, (x) => x[2]))}</td></tr></tfoot></table>
        <p class="muted small">政府規費不高：名稱預查 300 元、資本額 400 萬內設立登記費 1,000 元，其餘多是會計師與代辦費。原本已有公司可先評估增加營業項目。</p></section>
        <section class="card"><h3>每月固定成本 <a class="more" href="#/settings">修改 →</a></h3><table class="tbl"><tbody>${fixed.map((x) => `<tr><td>${esc(x.name)}</td><td class="r">${nt(x.amount)}</td></tr>`).join('')}</tbody>
        <tfoot><tr class="tot"><td>合計（不含老闆薪資）</td><td class="r">${nt(fixedSum)}</td></tr></tfoot></table>
        <h4>損益兩平試算</h4><ul class="plain"><li>抓周基本方案每場毛利約 <b>${nt(per(zz))}</b>（未扣物資）→ 每月約 <b>${per(zz) ? Math.ceil(fixedSum / per(zz)) : '—'} 場</b></li>
        <li>企業家庭日每場毛利約 <b>${nt(per(fam))}</b> → 每月約 <b>${per(fam) ? Math.ceil(fixedSum / per(fam)) : '—'} 場</b></li>
        ${be && be.sample ? `<li>照實際資料（近 3 個月 ${be.sample} 場，平均毛利 ${nt(be.avg)}）→ 每月要 <b>${be.need} 場</b></li>` : ''}</ul></section></div>` : ''}
      <section class="card"><h3>成長三階段</h3><div class="stages">${STAGES.map(([w, t, d], i) => `<div><b class="pn">${i + 1}</b><h4>${w}・${t}</h4><p>${d}</p></div>`).join('')}</div></section>
      <section class="card"><h3>圖文彙整</h3><div class="guides">${[['flow.html', '流', '營運流程與系統架構'], ['resources.html', '外', '外部資源庫'], ['timeline.html', '活', '活動企劃跟期'], ['team.html', '團', '團隊、部門與權限'], ['blueprint.html', '公', '公司建置總彙整']].map(([f, i, n]) => `<a href="guide/${f}" target="_blank" rel="noopener">${UI.seal(i)}${n}</a>`).join('')}</div></section>`;
  };

  /* ---------- 設定 ---------- */
  UI.views.settings = () => {
    const ro = !S.can('settings', 2);
    const s = UI.edit('settings', S.db.settings);
    const money = S.money();
    const fixed = (s.fin && s.fin.fixed) || [];
    return `<div class="page-head"><div><h2>設定</h2><p class="muted">${S.mode === 'cloud' ? '雲端模式：全公司共用一份資料' : '單機模式：資料只存在這台裝置'}</p></div>
      <div class="actions"><a class="btn" href="#/perms">權限分配</a></div></div>
      <section class="card"><h3>公司資料</h3><div class="grid2">${UI.ff(s, 'company', '公司名稱', { ro })}${UI.ff(s, 'taxId', '統一編號', { ro })}${UI.ff(s, 'phone', '電話', { ro })}${UI.ff(s, 'address', '地址', { ro })}
        <div class="full">${UI.ff(s, 'reviewUrl', 'Google 評論連結（客人填完滿意度問卷會看到「到 Google 寫評論」）', { ro, ph: 'https://g.page/r/…/review' })}</div></div></section>
      ${money ? `<section class="card"><h3>每月固定成本 <small class="muted">（月報的淨利、損益兩平用這個算）</small></h3><div class="table-wrap"><table class="tbl edit"><thead><tr><th>項目</th><th>每月金額</th><th></th></tr></thead><tbody>
        ${fixed.map((x, i) => `<tr><td>${UI.field({ f: `fin.fixed.${i}.name`, v: x.name, ro, label: '' })}</td><td class="n">${UI.field({
    f: `fin.fixed.${i}.amount`, v: x.amount, t: 'number', ro, rr: 1, label: '',
  })}</td><td>${ro ? '' : `<button class="icon" data-act="del" data-path="fin.fixed" data-i="${i}">✕</button>`}</td></tr>`).join('')}</tbody>
        <tfoot><tr class="tot"><td>合計</td><td class="r">${nt(EOS.sum(fixed, (x) => x.amount))}</td><td></td></tr></tfoot></table></div>
        ${ro ? '' : '<button class="ghost small" data-act="add" data-path="fin.fixed" data-row=\'{"name":"","amount":0}\'>＋ 一項</button>'}</section>
      <section class="card"><h3>收款方式 <small class="muted">（活動「＋ 收款」和給客人的方案頁用這個）</small></h3><div class="grid2">
        ${UI.field({
    f: 'fin.deposit', v: EOS.payRule(s).deposit, t: 'number', ro, label: '訂金（元，簽約時收）',
  })}${UI.field({
    f: 'fin.balanceNote', v: EOS.payRule(s).balanceNote, ro, label: '尾款怎麼收', ph: EOS.BALANCE_NOTE,
  })}</div></section>` : ''}
      ${money && UI.contractSettings ? UI.contractSettings(s, ro) : ''}
      ${bookingCard(s, ro)}
      ${ro ? '' : '<p class="muted small">改完按畫面下方的「儲存」。</p>'}
      ${migrateCard()}
      <section class="card"><h3>資料匯出</h3>
        <p class="muted">「全部資料表」把客戶、活動、報價、成本、收款、物資、流程表、跟期、照片、廠商、員工、行程拆成 22 張表（CSV），表和表之間用編號串起來，附一份欄位說明。要搬進任何資料庫、Google 試算表、Airtable、Notion 都能直接匯入。只會匯出你看得到的部分。</p>
        <div class="row-actions"><button class="primary" data-act="exportAll">下載全部資料表（ZIP）</button>
        ${S.me.role === 'owner' ? '<button data-act="backup">下載完整備份（JSON）</button><label class="btn ghost">從備份還原<input type="file" id="restoreIn" accept="application/json,.json" hidden></label>' : ''}</div>
        <p class="muted small">單張表：<button class="link" data-act="evCsv">活動</button>${S.can('clients') ? '・<button class="link" data-act="clientCsv">客戶</button>' : ''}${S.can('vendors') ? '・<button class="link" data-act="vendorCsv">廠商</button>' : ''}</p></section>
      ${backupCard()}
      ${S.me.role === 'owner' || S.mode === 'local' ? `<section class="card"><h3>資料管理</h3>
        ${S.me.role === 'owner' ? `<h4>示範資料</h4><p class="muted">示範的活動、客戶、廠商、員工都有標記，可以一鍵清掉，不會動到你自己輸入的資料。</p><div class="row-actions">
          ${S.hasDemo() ? '<button class="danger ghost" data-act="demoClear">清除示範資料</button>' : '<button class="ghost" data-act="demoLoad">載入示範資料</button>'}</div>` : ''}
        ${S.mode === 'local' ? `<h4>單機模式</h4><p class="muted">資料存在這台裝置的瀏覽器裡。網站接上資料庫後會自動變成雲端模式，開通時可以一鍵把這台裝置的資料（含照片）搬上去，不用重打。換裝置前記得先下載備份。</p>
          <div class="row-actions"><button class="danger ghost" data-act="wipeLocal">清除這台裝置上的資料</button></div>` : ''}</section>` : ''}
      <section class="card"><h3>關於</h3><p class="muted small">活動企劃營運系統：活動、客戶、外部資源庫、物資庫存、流程表、跟期、行事曆、月報、照片牆、員工與權限。<a href="guide/" target="_blank" rel="noopener">營運總彙整</a></p></section>`;
  };
  /* ---------- 自動備份（雲端、負責人）：每天自動存一份，留 30 天；可以下載或還原到那一份 ---------- */
  const BK_KIND = {
    auto: '每天自動', manual: '手動', 'before-restore': '還原前自動存', 'before-demo': '清除示範資料前自動存',
  };
  let bkCache = null; // 先顯示上次拿到的清單，背景再拿最新的
  const bkWhen = (t) => {
    const d = new Date(t + 8 * 3600 * 1000).toISOString();
    return `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}（${EOS.WEEK[new Date(`${d.slice(0, 10)}T00:00:00Z`).getUTCDay()]}）${d.slice(11, 16)}`;
  };
  function bkRows(list) {
    if (!list) return '<p class="muted small">載入中…</p>';
    if (!list.length) return '<p class="muted small">還沒有備份。按「現在備份一次」先存一份。</p>';
    return `<div class="table-wrap"><table class="tbl bk"><thead><tr><th>時間</th><th>怎麼來的</th><th>內容</th><th></th></tr></thead><tbody>${list.map((x) => {
      const c = x.counts || {};
      return `<tr><td class="nowrap">${esc(bkWhen(x.at))}</td><td>${esc(BK_KIND[x.kind] || x.kind)}</td>
        <td class="small muted">活動 ${EOS.num(c.events)}・客戶 ${EOS.num(c.clients)}・廠商 ${EOS.num(c.vendors)}・員工 ${EOS.num(c.staff)}</td>
        <td class="nowrap acts"><button type="button" class="ghost small" data-act="bkGet" data-id="${esc(x.id)}">下載</button><button type="button" class="ghost small" data-act="bkRestore" data-id="${esc(x.id)}">還原到這一份</button></td></tr>`;
    }).join('')}</tbody></table></div>`;
  }
  async function loadBackups() {
    try { bkCache = await S.backups(); } catch (e) { bkCache = bkCache || []; return; }
    const box = document.querySelector('#bkCard .bk-list');
    if (box) box.innerHTML = bkRows(bkCache);
  }
  function backupCard() {
    if (S.mode !== 'cloud' || S.me.role !== 'owner') return '';
    UI.after = loadBackups;
    return `<section class="card" id="bkCard"><h3>自動備份 <small class="muted">（每天第一次有人打開系統時自動存一份，保留 30 天；還原、清除示範資料前也會先存一份）</small></h3>
      <div class="bk-list">${bkRows(bkCache)}</div>
      <div class="row-actions"><button type="button" data-act="backupNow">現在備份一次</button></div>
      <p class="muted small">改錯、刪錯時：可以「下載」那一份留在電腦裡，或直接「還原到這一份」。還原前會先把現在的資料再存一份，還原錯了也救得回來。</p></section>`;
  }
  UI.acts.backupNow = async (el) => {
    el.disabled = true;
    try { await S.backupNow(); await loadBackups(); UI.toast('已備份'); } finally { el.disabled = false; }
  };
  UI.acts.bkGet = async (el) => {
    const data = await S.backupGet(el.dataset.id);
    const x = (bkCache || []).find((b) => b.id === el.dataset.id);
    const company = (S.db.settings && S.db.settings.company) || '活動企劃系統';
    UI.download(`${company}-備份-${x ? EOS.today(x.at) : el.dataset.id}.json`, JSON.stringify(data, null, 1), 'application/json');
  };
  UI.acts.bkRestore = async (el) => {
    const x = (bkCache || []).find((b) => b.id === el.dataset.id);
    if (!x) return;
    if (!(await UI.confirm('還原到這一份備份', `目前的資料會被 <b>${esc(bkWhen(x.at))}</b> 的備份<b>整個取代</b>（活動 ${EOS.num(x.counts.events)} 場、客戶 ${EOS.num(x.counts.clients)} 位）。<br>還原前會先自動把現在的資料存一份，還原錯了也可以再還原回來。確定嗎？`, '還原', true))) return;
    UI.draft = null;
    await S.restore(await S.backupGet(x.id));
    await loadBackups();
    UI.toast('已還原');
  };

  // 預約排程的營業時間：算「還可以約的時間」、傳空檔給客人用
  function bookingCard(s, ro) {
    const r = EOS.bookRule(s);
    return `<section class="card" id="booking"><h3>預約時段 <small class="muted">（預約排程算「還可以約的時間」、傳空檔給客人用）</small></h3><div class="grid3">
      ${UI.field({
    f: 'booking.open', v: r.open, t: 'time', ro, label: '幾點開始',
  })}${UI.field({
    f: 'booking.close', v: r.close, t: 'time', ro, label: '幾點結束',
  })}${UI.field({
    f: 'booking.slot', v: String(r.slot), t: 'select', opts: [{ v: '15', l: '15 分鐘' }, { v: '30', l: '30 分鐘' }, { v: '60', l: '1 小時' }], ro, label: '時段一格',
  })}${UI.field({
    f: 'booking.dur', v: r.dur, t: 'number', ro, label: '一次預約預設多久（分鐘）',
  })}
      <div class="span2">${UI.field({
    f: 'booking.off', v: r.off.map(String), t: 'multi', opts: EOS.WEEK.map((w, i) => ({ v: String(i), l: `週${w}` })), ro, label: '公休日',
  })}</div></div></section>`;
  }
  // 這台裝置還有單機模式的資料（雲端模式、負責人）→ 可以搬上來
  function migrateCard() {
    if (S.mode !== 'cloud' || S.me.role !== 'owner') return '';
    const li = S.localInfo();
    if (!li) return '';
    return `<section class="card accent"><h3>這台裝置上還有單機模式的資料</h3>
      <p>${esc(li.company || '（未命名）')}：活動 ${li.events} 場、客戶 ${li.clients} 位、廠商 ${li.vendors} 家、員工 ${li.staff} 位、行程 ${li.schedule} 筆${li.photos ? `、照片 ${li.photos} 張` : ''}。</p>
      <p class="muted small">搬上雲端會<b>取代</b>雲端現在的資料（建議先下載完整備份）。照片會一張一張上傳，中斷了再按一次會接著傳。</p>
      <div class="row-actions"><button class="primary" data-act="migrate">搬上雲端</button></div></section>`;
  }
  UI.acts.migrate = async (el) => {
    if (!(await UI.confirm('把這台裝置的資料搬上雲端', '雲端現在的資料會被這台裝置的單機資料<b>整個取代</b>。確定嗎？', '搬上雲端', true))) return;
    UI.draft = null;
    const label = el.textContent;
    el.disabled = true;
    try {
      const r = await S.migrateLocal({ onStep: (t) => { el.textContent = t; } });
      UI.toast(`已搬上雲端${r.photos ? `（含 ${r.photos} 張照片）` : ''}。${r.staff ? '請到「員工資料」幫同事設 PIN，他們才能登入。' : ''}`);
    } catch (ex) { UI.toast(`搬到一半停下來了：${ex.message}。資料還在這台裝置，可以再按一次接著搬。`, 'err'); el.disabled = false; el.textContent = label; }
  };
  UI.acts.exportAll = async () => {
    const backup = S.me.role === 'owner' ? await S.backup() : null;
    const settings = S.db.settings || {};
    const files = EOS.exportFiles(S.db, {
      money: S.money(), priv: S.priv(), origin: location.origin, company: settings.company, date: EOS.today(), backup,
    });
    UI.download(`${settings.company || '活動企劃'}-資料表-${EOS.today()}.zip`, EOS.zip(files), 'application/zip');
  };
  UI.acts.backup = async () => {
    const data = await S.backup();
    UI.download(`活動企劃系統備份-${EOS.today()}.json`, JSON.stringify(data, null, 1), 'application/json');
  };
  document.addEventListener('change', async (e) => {
    if (e.target.id !== 'restoreIn' || !e.target.files[0]) return;
    try {
      const data = JSON.parse(await e.target.files[0].text());
      if (!(await UI.confirm('從備份還原', '目前的資料會被備份檔的內容<b>整個取代</b>。確定嗎？', '還原', true))) return;
      UI.draft = null;
      await S.restore(data);
      UI.toast('已還原');
    } catch (ex) { UI.toast(ex.message.includes('JSON') ? '這不是備份檔' : ex.message, 'err'); }
  });
  UI.acts.demoLoad = async () => { UI.draft = null; await S.demo('load'); UI.toast('已載入示範資料'); };
  UI.acts.demoClear = async () => {
    if (!(await UI.confirm('清除示範資料', '會刪掉所有示範的活動、客戶、廠商、員工、行程和進貨紀錄（物資清單和範本保留）。', '清除', true))) return;
    UI.draft = null; await S.demo('clear'); UI.toast('已清除示範資料');
  };
  UI.acts.wipeLocal = async () => {
    if (!(await UI.confirm('清除這台裝置上的資料', '所有資料和照片都會刪掉，找不回來。建議先下載備份。', '全部清除', true))) return;
    UI.draft = null; S.wipeLocal(); location.hash = '#/';
  };
}(typeof globalThis !== 'undefined' ? globalThis : this));
