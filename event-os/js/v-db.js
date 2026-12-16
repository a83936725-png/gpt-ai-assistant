/* 活動企劃營運系統：客戶、外部資源庫、物資庫存（進貨、盤點、每月耗用）、活動範本。 */
(function init(root) {
  const EOS = root.EOS;
  const { S, UI } = EOS;
  const {
    esc, nt, pct, dateW,
  } = UI;
  const Q = { clients: '', vendors: '', supplies: '', scat: '' };
  const searchBox = (k, ph) => `<input type="search" class="q" placeholder="${esc(ph)}" value="${esc(Q[k])}" data-q="${k}">`;
  document.addEventListener('input', (e) => {
    const k = e.target.dataset && e.target.dataset.q;
    if (!k) return;
    Q[k] = e.target.value;
    clearTimeout(UI.qT2);
    UI.qT2 = setTimeout(() => { UI.render(); const i = document.querySelector(`[data-q="${k}"]`); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 250);
  });
  const hit = (k, text) => !Q[k] || String(text).toLowerCase().includes(Q[k].toLowerCase());
  const saveBtn = (ro) => (ro ? '' : '<p class="muted small">改完按畫面下方的「儲存」。</p>');

  /* ---------- 客戶 ---------- */
  UI.views.clients = () => {
    const money = S.money();
    const rows = S.list('clients').filter((c) => hit('clients', `${c.name} ${c.contact} ${c.phone} ${c.source} ${c.note}`))
      .map((c) => ({ c, st: EOS.clientStats(S.db, c.id) }))
      .sort((a, b) => (money ? b.st.spend - a.st.spend : 0) || (a.st.last < b.st.last ? 1 : -1));
    const all = S.list('clients').map((c) => EOS.clientStats(S.db, c.id));
    const repeat = all.filter((s) => s.count >= 2).length;
    return `<div class="page-head"><div><h2>👨‍👩‍👧 客戶</h2><p class="muted">每位客戶辦過什麼活動、花了多少、幫我們賺了多少</p></div>
      <div class="actions">${S.can('clients', 2) ? '<button class="primary" data-act="newClient">＋ 新增客戶</button>' : ''}<button class="ghost" data-act="clientCsv">匯出 CSV</button></div></div>
      <section class="kpis">${UI.kpi('客戶數', `${S.list('clients').length} 位`)}${UI.kpi('回頭客', `${repeat} 位`, '辦過 2 場以上')}
      ${money ? `${UI.kpi('客戶總消費', nt(EOS.sum(all, (s) => s.spend)))}${UI.kpi('未收款', nt(EOS.sum(all, (s) => s.unpaid)))}` : ''}</section>
      <div class="filters">${searchBox('clients', '搜尋名字、電話、來源')}</div>
      ${rows.length ? `<div class="table-wrap"><table class="tbl click"><thead><tr><th>客戶</th><th>聯絡人／電話</th><th>來源</th><th class="r">場次</th>${money ? '<th class="r">總消費</th><th class="r">幫我們賺</th>' : ''}<th>最近一場</th></tr></thead><tbody>
      ${rows.map(({ c, st }) => `<tr data-go="#/client/${esc(c.id)}"><td><b>${esc(c.name)}</b><br><small class="muted">${esc(c.kind || '')}</small></td><td>${esc(c.contact || '')}<br><small>${esc(c.phone || '')}</small></td><td>${esc(c.source || '')}</td>
        <td class="r">${st.count}</td>${money ? `<td class="r"><b>${nt(st.spend)}</b>${st.unpaid ? `<br><small class="late">未收 ${nt(st.unpaid)}</small>` : ''}</td><td class="r">${nt(st.profit)}</td>` : ''}<td>${esc(UI.md(st.last))}</td></tr>`).join('')}
      </tbody></table></div>` : UI.empty('還沒有客戶')}`;
  };
  const clientFields = (c, ro) => `<div class="grid3">${UI.ff(c, 'name', '客戶名稱', { ro, req: true })}${UI.ff(c, 'kind', '類型', { t: 'select', opts: ['個人', '企業', '團體'], ro })}${UI.ff(c, 'source', '從哪裡來', { t: 'select', opts: EOS.SOURCES, ro })}
    ${UI.ff(c, 'contact', '聯絡人', { ro })}${UI.ff(c, 'phone', '電話', { t: 'tel', ro })}${UI.ff(c, 'line', 'LINE', { ro })}
    ${UI.ff(c, 'email', 'Email', { t: 'email', ro })}${UI.ff(c, 'taxId', '統一編號', { ro })}${UI.ff(c, 'address', '地址', { ro })}
    <div class="full">${UI.ff(c, 'note', '備註（家庭成員、喜好、注意事項）', { t: 'textarea', ro })}</div></div>`;
  UI.acts.newClient = () => {
    UI.modal('新增客戶', `<div class="grid2">${UI.mf('name', '客戶名稱', { req: true })}${UI.mf('kind', '類型', { t: 'select', opts: ['個人', '企業', '團體'], v: '個人', noBlank: true })}
      ${UI.mf('contact', '聯絡人')}${UI.mf('phone', '電話', { t: 'tel' })}${UI.mf('source', '從哪裡來', { t: 'select', opts: EOS.SOURCES })}${UI.mf('line', 'LINE')}<div class="full">${UI.mf('note', '備註', { t: 'textarea' })}</div></div>`, {
      ok: '新增',
      onSubmit: async (f) => {
        UI.need(f.name, '請填客戶名稱');
        const c = await S.save('clients', { ...f, id: EOS.uid('c') });
        UI.go(`#/client/${c.id}`);
      },
    });
  };
  UI.views.client = (id) => {
    const c0 = S.get('clients', id);
    if (!c0) return UI.empty('找不到這位客戶', '<a class="btn" href="#/clients">回客戶列表</a>');
    const ro = !S.can('clients', 2);
    const c = UI.edit('clients', c0);
    const st = EOS.clientStats(S.db, id);
    const money = S.money();
    return `<div class="page-head"><div><p class="crumbs"><a href="#/clients">客戶</a> ›</p><h2>${esc(c.name)}</h2></div>
      <div class="actions">${S.can('events', 2) ? `<button class="primary" data-act="newEvent" data-client="${esc(id)}">＋ 幫他開新活動</button>` : ''}</div></div>
      <section class="kpis">${UI.kpi('辦過', `${st.count} 場`, st.last ? `最近 ${UI.md(st.last)}` : '')}${money ? `${UI.kpi('總消費', nt(st.spend), st.count ? `平均每場 ${nt(st.spend / st.count)}` : '')}${UI.kpi('幫我們賺', nt(st.profit), st.spend ? `毛利率 ${pct(st.profit / st.spend)}` : '')}${UI.kpi('未收款', nt(st.unpaid))}` : ''}</section>
      <section class="card"><h3>客戶資料</h3>${clientFields(c, ro)}${saveBtn(ro)}
      ${ro || !S.canDelete('clients') ? '' : '<p class="row-actions"><button class="danger ghost" data-act="delClient">刪除客戶</button></p>'}</section>
      <section class="card"><h3>活動紀錄</h3>${st.events.length ? `<div class="table-wrap"><table class="tbl click"><thead><tr><th>日期</th><th>活動</th><th>狀態</th>${money ? '<th class="r">花了</th><th class="r">我們賺</th>' : ''}</tr></thead><tbody>
        ${st.events.map((e) => { const m = money ? EOS.money(e, S.db) : null; return `<tr data-go="#/event/${esc(e.id)}"><td>${esc(dateW(e.date))}</td><td>${esc(e.title)} ${UI.typeChip(e.type)}</td><td>${UI.statusChip(e.status)}</td>${m ? `<td class="r">${nt(m.revenue)}</td><td class="r">${nt(m.profit)}</td>` : ''}</tr>`; }).join('')}
      </tbody></table></div>` : UI.empty('還沒有活動')}</section>`;
  };
  UI.acts.delClient = async () => {
    const c = UI.draft.rec;
    const st = EOS.clientStats(S.db, c.id);
    if (!(await UI.confirm('刪除客戶', `確定要刪除「${esc(c.name)}」？${st.events.length ? `他的 ${st.events.length} 場活動會保留，但不會再連到這位客戶。` : ''}`, '刪除', true))) return;
    await S.remove('clients', c.id); UI.draft = null; UI.go('#/clients');
  };
  UI.acts.clientCsv = () => {
    const money = S.money();
    UI.csv(`客戶-${EOS.today()}.csv`, [['客戶', '類型', '聯絡人', '電話', 'LINE', '來源', '場次', ...(money ? ['總消費', '毛利', '未收'] : []), '最近一場', '備註'],
      ...S.list('clients').map((c) => { const st = EOS.clientStats(S.db, c.id); return [c.name, c.kind, c.contact, c.phone, c.line, c.source, st.count, ...(money ? [st.spend, st.profit, st.unpaid] : []), st.last, c.note]; })]);
  };

  /* ---------- 外部資源庫 ---------- */
  UI.views.vendors = (cat) => {
    const money = S.money();
    const cov = EOS.vendorCoverage(S.db);
    const total = EOS.sum(cov, (c) => c.count);
    const target = EOS.sum(cov, (c) => c.target);
    const c0 = EOS.VENDOR_CATS.find((c) => c.k === cat);
    const list = S.list('vendors').filter((v) => (!c0 || v.cat === c0.k) && hit('vendors', `${v.name} ${v.contact} ${v.area} ${v.note} ${EOS.vcat(v.cat).name}`))
      .sort((a, b) => EOS.VENDOR_CATS.findIndex((c) => c.k === a.cat) - EOS.VENDOR_CATS.findIndex((c) => c.k === b.cat) || EOS.num(b.rating) - EOS.num(a.rating));
    const refs = EOS.PRICE_REF.filter((r) => !c0 || r.cat === c0.k);
    return `<div class="page-head"><div><h2>🤝 外部資源庫</h2><p class="muted">12 類合作廠商，目標 ${target} 組。每個重要類別至少 2 家能互相替代，才不會被單一廠商綁住。</p></div>
      <div class="actions">${S.can('vendors', 2) ? `<button class="primary" data-act="newVendor" data-cat="${esc(cat || '')}">＋ 新增廠商</button>` : ''}<button class="ghost" data-act="vendorCsv">匯出 CSV</button></div></div>
      <section class="card"><h3>建置進度 ${total}/${target}</h3>${UI.bar((total / target) * 100)}
      <div class="covgrid">${cov.map((c) => `<a href="#/vendors/${c.k === cat ? '' : c.k}" class="cov${c.k === cat ? ' on' : ''}${c.ok ? ' ok' : ''}">
        <span class="ic">${c.icon}</span><b>${esc(c.name)}</b><small>${esc(c.who)}</small>${UI.bar(c.pct, c.ok ? '#1F8A5B' : c.backup ? '#E5B04B' : '#E8735A')}
        <span class="cnt">${c.count}/${c.target} ${esc(c.unit)}</span><span class="flag">${c.ok ? '✓ 達標' : c.backup ? '有備援' : '⚠ 缺備援'}</span></a>`).join('')}</div></section>
      <div class="filters">${searchBox('vendors', '搜尋廠商、地區')}${c0 ? `<span class="chip solid" style="--c:#1F5F5B">${esc(c0.name)}</span> <a href="#/vendors">看全部</a>` : ''}</div>
      ${list.length ? `<div class="table-wrap"><table class="tbl click"><thead><tr><th>廠商</th><th>類別</th><th>服務區域</th>${money ? '<th class="r">合作價（成本）</th><th class="r">對外售價</th><th class="r">我們賺</th>' : ''}<th>評分</th><th class="r">合作</th><th>付款</th></tr></thead><tbody>
      ${list.map((v) => { const f = v.fin || {}; return `<tr data-go="#/vendor/${esc(v.id)}" class="${v.active === false ? 'off' : ''}"><td><b>${esc(v.name)}</b>${v.backupId ? `<br><small class="muted">備援：${esc(UI.vendorName(v.backupId))}</small>` : ''}</td><td>${EOS.vcat(v.cat).icon} ${esc(EOS.vcat(v.cat).name)}</td><td>${esc(v.area || '')}</td>
        ${money ? `<td class="r">${nt(f.cost)}<small>${esc(f.unit ? `／${f.unit.replace('每', '')}` : '')}</small></td><td class="r">${f.price ? nt(f.price) : '—'}</td><td class="r">${f.price ? nt(EOS.num(f.price) - EOS.num(f.cost)) : '—'}</td>` : ''}
        <td class="stars">${UI.stars(v.rating)}</td><td class="r">${EOS.vendorUses(S.db, v.id)} 次</td><td><small>${esc(v.payTerms || '')}</small></td></tr>`; }).join('')}
      </tbody></table></div>` : UI.empty(c0 ? `「${esc(c0.name)}」還沒有廠商` : '還沒有廠商')}
      <section class="card"><h3>外包費用參考${c0 ? `（${esc(c0.name)}）` : ''} <small class="muted">單次預估，非正式報價，談價時參考</small></h3>
      ${refs.length ? `<table class="tbl"><tbody>${refs.map((r) => `<tr><td>${esc(EOS.vcat(r.cat).icon)} ${esc(r.item)}</td><td class="r">${esc(r.range)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">這一類還沒有參考價</p>'}
      <p class="muted small">每家廠商要記：合作價格、對外售價、作品集、服務區域、付款方式、取消條款、備援廠商。</p></section>`;
  };
  UI.acts.newVendor = (el) => {
    UI.modal('新增廠商', `<div class="grid2">${UI.mf('name', '廠商名稱', { req: true })}${UI.mf('cat', '類別', { t: 'select', v: el.dataset.cat || 'photo', noBlank: true, opts: EOS.VENDOR_CATS.map((c) => ({ v: c.k, l: `${c.icon} ${c.name}（${c.who}）` })) })}
      ${UI.mf('contact', '聯絡人')}${UI.mf('phone', '電話', { t: 'tel' })}${UI.mf('area', '服務區域', { ph: '台中、中部、全台' })}${UI.mf('line', 'LINE')}
      ${S.money() ? `${UI.mf('cost', '合作價格（我們付的）', { t: 'number' })}${UI.mf('price', '對外售價（賣客戶的）', { t: 'number' })}` : ''}</div>`, {
      ok: '新增',
      onSubmit: async (f) => {
        UI.need(f.name, '請填廠商名稱');
        const rec = {
          id: EOS.uid('v'), name: f.name, cat: f.cat, contact: f.contact, phone: f.phone, area: f.area, line: f.line, rating: 3, active: true,
        };
        if (S.money()) rec.fin = { cost: EOS.num(f.cost), price: EOS.num(f.price), unit: '每場' };
        const v = await S.save('vendors', rec);
        UI.go(`#/vendor/${v.id}`);
      },
    });
  };
  UI.views.vendor = (id) => {
    const v0 = S.get('vendors', id);
    if (!v0) return UI.empty('找不到這家廠商', '<a class="btn" href="#/vendors">回外部資源庫</a>');
    const ro = !S.can('vendors', 2);
    const v = UI.edit('vendors', v0);
    const money = S.money();
    const same = S.list('vendors').filter((x) => x.cat === v.cat && x.id !== v.id).map((x) => ({ v: x.id, l: x.name }));
    const evs = S.list('events').filter((e) => (e.crew || []).some((c) => c.vendorId === id)).sort((a, b) => (a.date < b.date ? 1 : -1));
    const ref = EOS.PRICE_REF.filter((r) => r.cat === v.cat);
    return `<div class="page-head"><div><p class="crumbs"><a href="#/vendors">外部資源庫</a> › <a href="#/vendors/${esc(v.cat)}">${esc(EOS.vcat(v.cat).name)}</a> ›</p><h2>${EOS.vcat(v.cat).icon} ${esc(v.name)}</h2><p class="stars">${UI.stars(v.rating)}　合作 ${evs.length} 次</p></div></div>
      <section class="card"><h3>廠商資料</h3><div class="grid3">
        ${UI.ff(v, 'name', '廠商名稱', { ro, req: true })}${UI.ff(v, 'cat', '類別', { t: 'select', opts: EOS.VENDOR_CATS.map((c) => ({ v: c.k, l: c.name })), ro })}${UI.ff(v, 'rating', '評分', { t: 'select', opts: [5, 4, 3, 2, 1].map((n) => ({ v: n, l: `${'★'.repeat(n)} ${n}` })), ro })}
        ${UI.ff(v, 'contact', '聯絡人', { ro })}${UI.ff(v, 'phone', '電話', { t: 'tel', ro })}${UI.ff(v, 'line', 'LINE', { ro })}
        ${UI.ff(v, 'email', 'Email', { t: 'email', ro })}${UI.ff(v, 'area', '服務區域', { ro })}${UI.ff(v, 'portfolio', '作品集連結', { t: 'url', ro, hint: v.portfolio && /^https?:\/\//.test(v.portfolio) ? `<a href="${esc(v.portfolio)}" target="_blank" rel="noopener noreferrer">打開作品集 ↗</a>` : '' })}
        ${UI.ff(v, 'payTerms', '付款方式', { ro, ph: '訂金 30%、月結、當天現金…' })}${UI.ff(v, 'cancelTerms', '取消條款', { ro, w: 'span2' })}
        ${UI.ff(v, 'backupId', '備援廠商（同類別）', { t: 'select', opts: same, ro, ph: '（還沒有）' })}${UI.ff(v, 'active', '合作中', { t: 'check', ro })}
        <div class="full">${UI.ff(v, 'note', '備註（優缺點、合作心得）', { t: 'textarea', ro })}</div></div>
        ${money ? `<h3>價格</h3><div class="grid3">${UI.ff(v, 'fin.cost', '合作價格（成本）', { t: 'number', ro, rr: 1 })}${UI.ff(v, 'fin.price', '對外售價', { t: 'number', ro, rr: 1 })}${UI.ff(v, 'fin.unit', '計價單位', { t: 'select', opts: ['每場', '每小時', '每天', '每人', '每月'], ro })}</div>
        <p>我們每${esc(((v.fin || {}).unit || '每場').replace('每', ''))}賺 <b>${nt(EOS.num((v.fin || {}).price) - EOS.num((v.fin || {}).cost))}</b>${ref.length ? `　<span class="muted">市場參考：${ref.map((r) => `${esc(r.item)} ${esc(r.range)}`).join('；')}</span>` : ''}</p>` : ''}
        ${saveBtn(ro)}${ro || !S.canDelete('vendors') ? '' : '<p class="row-actions"><button class="danger ghost" data-act="delVendor">刪除廠商</button></p>'}</section>
      <section class="card"><h3>合作過的活動</h3>${evs.length ? `<ul class="plain">${evs.map((e) => `<li><a href="#/event/${esc(e.id)}">${esc(dateW(e.date))} ${esc(e.title)}</a> ${esc((e.crew.find((c) => c.vendorId === id) || {}).role || '')}</li>`).join('')}</ul>` : UI.empty('還沒合作過')}</section>`;
  };
  UI.acts.delVendor = async () => {
    const v = UI.draft.rec;
    if (!(await UI.confirm('刪除廠商', `確定要刪除「${esc(v.name)}」？不想再合作可以改成「合作中」不勾，資料會留著。`, '刪除', true))) return;
    await S.remove('vendors', v.id); UI.draft = null; UI.go('#/vendors');
  };
  UI.acts.vendorCsv = () => {
    const money = S.money();
    UI.csv(`外部資源庫-${EOS.today()}.csv`, [['類別', '廠商', '聯絡人', '電話', 'LINE', 'Email', '服務區域', ...(money ? ['合作價格', '對外售價', '計價'] : []), '評分', '付款方式', '取消條款', '備援廠商', '作品集', '合作中', '備註'],
      ...S.list('vendors').map((v) => [EOS.vcat(v.cat).name, v.name, v.contact, v.phone, v.line, v.email, v.area, ...(money ? [(v.fin || {}).cost, (v.fin || {}).price, (v.fin || {}).unit] : []), v.rating, v.payTerms, v.cancelTerms, UI.vendorName(v.backupId), v.portfolio, v.active === false ? '否' : '是', v.note])]);
  };

  /* ---------- 物資庫存 ---------- */
  UI.views.supplies = (tab = 'stock', m) => {
    const tabs = [['stock', '庫存'], ['use', '每月耗用'], ...(S.money() ? [['buy', '進貨紀錄']] : [])];
    if (!tabs.some(([k]) => k === tab)) tab = 'stock';
    const body = tab === 'use' ? supplyUse(m) : tab === 'buy' ? supplyBuy() : supplyStock();
    return `<div class="page-head"><div><h2>📦 物資庫存</h2><p class="muted">文具、氣球、餐具、道具…每一樣有多少、放哪裡、每場用掉多少，細到原子筆</p></div>
      <div class="actions">${S.can('supplies', 2) ? '<button class="primary" data-act="newSupply">＋ 新增物資</button>' : ''}${S.can('supplies', 2) && S.money() ? '<button data-act="buySupply">＋ 進貨</button>' : ''}</div></div>
      <nav class="tabs">${tabs.map(([k, l]) => `<a href="#/supplies/${k}" class="${k === tab ? 'on' : ''}">${l}</a>`).join('')}</nav>${body}`;
  };
  function supplyStock() {
    const money = S.money();
    const ed = S.can('supplies', 2);
    const need = EOS.supplyNeed(S.db, EOS.today(), 30);
    const list = S.list('supplies').filter((s) => (!Q.scat || s.cat === Q.scat) && hit('supplies', `${s.name} ${s.cat} ${s.place}`));
    const cats = EOS.SUPPLY_CATS.filter((c) => list.some((s) => s.cat === c)).concat([...new Set(list.map((s) => s.cat))].filter((c) => !EOS.SUPPLY_CATS.includes(c)));
    const value = EOS.sum(S.list('supplies'), (s) => EOS.num(s.stock) * EOS.num((s.fin || {}).unitCost));
    const lowN = S.list('supplies').filter((s) => EOS.num(s.stock) < EOS.num(s.safety) || (need[s.id] || 0) > EOS.num(s.stock)).length;
    return `<section class="kpis">${UI.kpi('物資品項', `${S.list('supplies').length} 項`)}${UI.kpi('要補貨', `${lowN} 項`, '低於安全庫存或不夠下個月用', lowN ? 'bad' : 'good')}${money ? UI.kpi('庫存價值', nt(value)) : ''}</section>
      <div class="filters">${searchBox('supplies', '搜尋物資、放置位置')}<select data-scat>${['', ...EOS.SUPPLY_CATS].map((c) => `<option value="${esc(c)}"${Q.scat === c ? ' selected' : ''}>${c || '全部類別'}</option>`).join('')}</select></div>
      ${cats.map((c) => `<section class="card"><h3>${esc(c)}</h3><div class="table-wrap"><table class="tbl click"><thead><tr><th>物資</th><th>類型</th><th class="r">庫存</th><th class="r">安全庫存</th><th class="r">30 天內要用</th><th>狀態</th>${money ? '<th class="r">單價</th>' : ''}<th>放哪裡</th>${ed ? '<th></th>' : ''}</tr></thead><tbody>
        ${list.filter((s) => s.cat === c).map((s) => {
    const n = need[s.id] || 0; const st = EOS.num(s.stock);
    const state = n > st ? '<span class="chip solid" style="--c:#B3261E">不夠用</span>' : st < EOS.num(s.safety) ? '<span class="chip solid" style="--c:#C9962E">要補貨</span>' : '<span class="chip" style="--c:#1F8A5B">足夠</span>';
    return `<tr data-go="#/supply/${esc(s.id)}"><td><b>${esc(s.name)}</b></td><td><small>${esc(s.kind)}</small></td><td class="r"><b>${st}</b> ${esc(s.unit)}</td><td class="r">${EOS.num(s.safety)}</td><td class="r">${n || ''}</td><td>${state}</td>
      ${money ? `<td class="r">${UI.ntu((s.fin || {}).unitCost)}</td>` : ''}<td><small>${esc(s.place || '')}</small></td>${ed ? `<td class="nowrap"><button class="small ghost" data-act="countSupply" data-id="${esc(s.id)}">盤點</button>${money ? `<button class="small ghost" data-act="buySupply" data-id="${esc(s.id)}">進貨</button>` : ''}</td>` : ''}</tr>`;
  }).join('')}</tbody></table></div></section>`).join('') || UI.empty('沒有符合的物資')}`;
  }
  document.addEventListener('change', (e) => { if (e.target.matches && e.target.matches('[data-scat]')) { Q.scat = e.target.value; UI.render(); } });
  function supplyUse(m) {
    const month = /^\d{4}-\d{2}$/.test(m || '') ? m : EOS.today().slice(0, 7);
    const money = S.money();
    const r = EOS.monthReport(S.db, month);
    return `<div class="calbar"><button data-go="#/supplies/use/${EOS.addMonths(month, -1)}">‹</button><h3>${UI.monthName(month)}</h3><button data-go="#/supplies/use/${EOS.addMonths(month, 1)}">›</button>
      <span class="muted">${r.count} 場活動（簽約以後）的物資清單加總</span>${money ? `<button class="ghost" data-act="useCsv" data-m="${month}">匯出 CSV</button>` : ''}</div>
      ${r.use.length ? `<section class="card"><div class="table-wrap"><table class="tbl"><thead><tr><th>物資</th><th class="r">用量</th><th class="r">幾場用到</th>${money ? '<th class="r">金額</th>' : ''}</tr></thead><tbody>
      ${r.use.map((u) => `<tr class="${u.reuse ? 'muted' : ''}"><td>${esc(u.name)}${u.reuse ? ' <small>（重複使用，不算成本）</small>' : ''}</td><td class="r"><b>${u.qty}</b> ${esc(u.unit)}</td><td class="r">${u.events}</td>${money ? `<td class="r">${u.reuse ? '—' : nt(u.cost)}</td>` : ''}</tr>`).join('')}
      </tbody>${money ? `<tfoot><tr class="tot"><td colspan="3" class="r">消耗品合計</td><td class="r">${nt(r.byCat.物資)}</td></tr></tfoot>` : ''}</table></div></section>` : UI.empty('這個月沒有活動用到物資')}`;
  }
  UI.acts.useCsv = (el) => {
    const r = EOS.monthReport(S.db, el.dataset.m);
    UI.csv(`物資耗用-${el.dataset.m}.csv`, [['物資', '用量', '單位', '幾場', '金額', '類型'], ...r.use.map((u) => [u.name, u.qty, u.unit, u.events, u.reuse ? 0 : u.cost, u.reuse ? '重複使用' : '消耗'])]);
  };
  function supplyBuy() {
    const list = S.list('purchases').slice().sort((a, b) => (a.date < b.date ? 1 : -1));
    return list.length ? `<section class="card"><div class="table-wrap"><table class="tbl"><thead><tr><th>日期</th><th>物資</th><th class="r">數量</th><th class="r">單價</th><th class="r">金額</th><th>跟誰買</th><th></th></tr></thead><tbody>
      ${list.map((p) => { const s = UI.supply(p.sid) || {}; const u = EOS.num((p.fin || {}).unitCost); return `<tr><td>${esc(dateW(p.date))}</td><td>${esc(s.name || '（已刪除）')}</td><td class="r">${EOS.num(p.qty)} ${esc(s.unit || '')}</td><td class="r">${UI.ntu(u)}</td><td class="r">${nt(u * EOS.num(p.qty))}</td><td>${esc(p.from || '')}</td>
        <td>${S.canDelete('purchases') ? `<button class="icon" data-act="delPurchase" data-id="${esc(p.id)}" title="刪除（庫存會扣回來）">✕</button>` : ''}</td></tr>`; }).join('')}</tbody></table></div></section>` : UI.empty('還沒有進貨紀錄');
  }
  UI.acts.delPurchase = async (el) => {
    const p = S.get('purchases', el.dataset.id);
    if (!p || !(await UI.confirm('刪除進貨紀錄', '刪除後，這次進貨的數量會從庫存扣回來。', '刪除', true))) return;
    await S.stock([{ sid: p.sid, delta: -EOS.num(p.qty) }]);
    await S.remove('purchases', p.id);
    UI.toast('已刪除');
  };
  UI.acts.buySupply = (el) => {
    const supplies = S.list('supplies');
    const s0 = S.get('supplies', el.dataset.id);
    UI.modal('進貨', `<div class="grid2">${UI.mf('sid', '物資', { t: 'select', v: s0 ? s0.id : '', opts: supplies.map((s) => ({ v: s.id, l: `${s.cat}｜${s.name}（庫存 ${EOS.num(s.stock)} ${s.unit}）` })), req: true })}
      ${UI.mf('date', '日期', { t: 'date', v: EOS.today() })}${UI.mf('qty', '數量', { t: 'number', req: true })}${UI.mf('unitCost', '單價（元）', { t: 'number', v: s0 && s0.fin ? s0.fin.unitCost : '', hint: '不填就用物資原本的單價' })}
      ${UI.mf('from', '跟誰買', { ph: '大賣場、文具行、廠商名稱' })}${UI.mf('updatePrice', '把這個單價存成物資的新單價', { t: 'check', v: false })}</div>`, {
      ok: '進貨',
      onSubmit: async (f) => {
        const s = UI.need(S.get('supplies', f.sid), '請選物資');
        const qty = EOS.num(f.qty);
        if (qty <= 0) throw new Error('數量要大於 0');
        const unitCost = f.unitCost === '' ? EOS.num((s.fin || {}).unitCost) : EOS.num(f.unitCost);
        await S.save('purchases', {
          id: EOS.uid('pu'), date: f.date || EOS.today(), sid: s.id, qty, from: f.from, fin: { unitCost },
        });
        await S.stock([{ sid: s.id, delta: qty }]);
        if (f.updatePrice) { const fresh = S.get('supplies', s.id); await S.save('supplies', { ...fresh, fin: { ...(fresh.fin || {}), unitCost } }); }
        UI.toast(`${s.name} 進貨 ${qty} ${s.unit}`);
      },
    });
  };
  UI.acts.countSupply = (el) => {
    const s = S.get('supplies', el.dataset.id);
    if (!s) return;
    UI.modal(`盤點：${s.name}`, `${UI.mf('real', `實際數到幾${s.unit}？`, { t: 'number', v: EOS.num(s.stock), req: true })}<p class="muted">系統記錄是 ${EOS.num(s.stock)} ${esc(s.unit)}，會改成你數到的數量。</p>`, {
      ok: '更新庫存',
      onSubmit: async (f) => {
        if (f.real === '') throw new Error('請填數量');
        const fresh = S.get('supplies', s.id);
        await S.stock([{ sid: s.id, delta: EOS.num(f.real) - EOS.num(fresh.stock) }]);
        UI.toast(`${s.name} 庫存改成 ${EOS.num(f.real)}`);
      },
    });
  };
  UI.acts.newSupply = () => {
    UI.modal('新增物資', `<div class="grid2">${UI.mf('name', '名稱', { req: true, ph: '例如：原子筆' })}${UI.mf('cat', '類別', { t: 'select', opts: EOS.SUPPLY_CATS, v: '文具', noBlank: true })}
      ${UI.mf('unit', '單位', { v: '個', ph: '支、個、包、捲' })}${UI.mf('kind', '類型', {
  t: 'select', opts: ['消耗', '重複使用'], v: '消耗', noBlank: true, hint: '消耗：用完就沒了（算進每場成本）；重複使用：道具、設備',
})}
      ${UI.mf('stock', '目前庫存', { t: 'number', v: 0 })}${UI.mf('safety', '安全庫存（低於就提醒）', { t: 'number', v: 0 })}
      ${S.money() ? UI.mf('unitCost', '單價（元）', { t: 'number' }) : ''}${UI.mf('place', '放哪裡')}</div>`, {
      ok: '新增',
      onSubmit: async (f) => {
        UI.need(f.name, '請填名稱');
        const rec = {
          id: EOS.uid('s'), name: f.name, cat: f.cat, unit: f.unit || '個', kind: f.kind, stock: EOS.num(f.stock), safety: EOS.num(f.safety), place: f.place,
        };
        if (S.money()) rec.fin = { unitCost: EOS.num(f.unitCost) };
        await S.save('supplies', rec);
        UI.toast('已新增');
      },
    });
  };
  UI.views.supply = (id) => {
    const s0 = S.get('supplies', id);
    if (!s0) return UI.empty('找不到這樣物資', '<a class="btn" href="#/supplies">回物資庫存</a>');
    const ro = !S.can('supplies', 2);
    const s = UI.edit('supplies', s0);
    const evs = S.list('events').filter((e) => (e.supplies || []).some((l) => l.sid === id)).sort((a, b) => (a.date < b.date ? 1 : -1));
    const buys = S.list('purchases').filter((p) => p.sid === id).sort((a, b) => (a.date < b.date ? 1 : -1));
    return `<div class="page-head"><div><p class="crumbs"><a href="#/supplies">物資庫存</a> ›</p><h2>${esc(s.name)}</h2><p class="muted">庫存 <b>${EOS.num(s0.stock)}</b> ${esc(s.unit)}・${esc(s.kind)}</p></div>
      <div class="actions">${ro ? '' : `<button class="ghost" data-act="countSupply" data-id="${esc(id)}">盤點</button>${S.money() ? `<button class="ghost" data-act="buySupply" data-id="${esc(id)}">進貨</button>` : ''}`}</div></div>
      <section class="card"><div class="grid3">${UI.ff(s, 'name', '名稱', { ro })}${UI.ff(s, 'cat', '類別', { t: 'select', opts: EOS.SUPPLY_CATS, ro })}${UI.ff(s, 'unit', '單位', { ro })}
        ${UI.ff(s, 'kind', '類型', { t: 'select', opts: ['消耗', '重複使用'], ro })}${UI.ff(s, 'safety', '安全庫存', { t: 'number', ro })}${UI.ff(s, 'place', '放哪裡', { ro })}
        ${S.money() ? UI.ff(s, 'fin.unitCost', '單價（元）', { t: 'number', ro }) : ''}<div class="full">${UI.ff(s, 'note', '備註（品牌、規格、哪裡買）', { t: 'textarea', ro })}</div></div>
        <p class="muted small">庫存數量請用「盤點」或「進貨」調整，才不會跟同事同時改到。</p>${saveBtn(ro)}${ro || !S.canDelete('supplies') ? '' : '<p class="row-actions"><button class="danger ghost" data-act="delSupply">刪除物資</button></p>'}</section>
      <div class="cols"><section class="card"><h3>哪些活動用到（${evs.length}）</h3>${evs.length ? `<ul class="plain">${evs.slice(0, 30).map((e) => `<li><a href="#/event/${esc(e.id)}">${esc(dateW(e.date))} ${esc(e.title)}</a> × ${EOS.num((e.supplies.find((l) => l.sid === id) || {}).qty)}</li>`).join('')}</ul>` : UI.empty('還沒有活動用到')}</section>
      ${S.money() ? `<section class="card"><h3>進貨紀錄</h3>${buys.length ? `<ul class="plain">${buys.map((p) => `<li>${esc(dateW(p.date))} ＋${EOS.num(p.qty)} ${esc(s.unit)} × ${nt((p.fin || {}).unitCost)} <small class="muted">${esc(p.from || '')}</small></li>`).join('')}</ul>` : UI.empty('還沒有進貨紀錄')}</section>` : ''}</div>`;
  };
  UI.acts.delSupply = async () => {
    const s = UI.draft.rec;
    if (!(await UI.confirm('刪除物資', `確定要刪除「${esc(s.name)}」？活動物資清單裡的這一項會變成「已刪除的物資」。`, '刪除', true))) return;
    await S.remove('supplies', s.id); UI.draft = null; UI.go('#/supplies');
  };

  /* ---------- 活動範本 ---------- */
  UI.views.templates = () => {
    const money = S.money();
    const list = S.list('templates');
    return `<div class="page-head"><div><h2>🧩 活動範本</h2><p class="muted">把常賣的方案存成範本：新增活動時自動帶入需求單、物資清單、流程表、報價、成本和跟期工作</p></div>
      <div class="actions">${S.can('templates', 2) ? '<button class="primary" data-act="newTemplate">＋ 新增範本</button>' : ''}</div></div>
      <div class="tplgrid">${list.map((t) => {
    const q = money && t.fin ? EOS.sum(t.fin.quote, (x) => EOS.num(x.qty) * EOS.num(x.price)) : 0;
    const c = money && t.fin ? EOS.sum(t.fin.costs, (x) => x.amount) : 0;
    return `<a class="tpl" href="#/template/${esc(t.id)}" style="--c:${EOS.typeLine(t.type).color}"><h3>${esc(t.name)}</h3><p>${UI.typeChip(t.type)} <small class="muted">提前 ${EOS.num(t.lead)} 天・${EOS.num(t.hours)} 小時</small></p><p class="muted">${esc(t.desc || '')}</p>
      <p class="meta">物資 ${(t.supplies || []).length} 項・流程 ${(t.rundown || []).length} 段・廠商 ${(t.crewRoles || []).length} 類</p>${money ? `<p class="price"><b>${nt(q)}</b><small>外包＋人力成本 ${nt(c)}（不含物資）</small></p>` : ''}</a>`;
  }).join('')}</div>`;
  };
  UI.acts.newTemplate = () => {
    const list = S.list('templates');
    UI.modal('新增範本', `${UI.mf('name', '範本名稱', { req: true, ph: '例如：收涎派對・基本方案' })}${UI.mf('type', '活動類型', { t: 'select', opts: EOS.TYPES.map((t) => t.k), v: '抓周', noBlank: true })}
      ${UI.mf('from', '從哪個範本複製', { t: 'select', opts: list.map((t) => ({ v: t.id, l: t.name })), ph: '（空白開始）' })}`, {
      ok: '建立',
      onSubmit: async (f) => {
        UI.need(f.name, '請填名稱');
        const src = S.get('templates', f.from);
        const base = src ? JSON.parse(JSON.stringify(src)) : {
          lead: 30, hours: 3, crewRoles: [], form: EOS.BASE_FORM, supplies: [], rundown: [], fin: { quote: [], costs: [] }, desc: '',
        };
        delete base.rev; delete base.demo;
        if (!S.money()) delete base.fin;
        const t = await S.save('templates', {
          ...base, id: EOS.uid('tpl'), name: f.name, type: f.type,
        });
        UI.go(`#/template/${t.id}`);
      },
    });
  };
  UI.views.template = (id) => {
    const t0 = S.get('templates', id);
    if (!t0) return UI.empty('找不到這個範本', '<a class="btn" href="#/templates">回活動範本</a>');
    const ro = !S.can('templates', 2);
    const t = UI.edit('templates', t0);
    const money = S.money();
    const byCat = {};
    S.list('supplies').forEach((s) => { (byCat[s.cat] = byCat[s.cat] || []).push(s); });
    const rowsTable = (path, cols, rows, add) => `<div class="table-wrap"><table class="tbl edit"><thead><tr>${cols.map((c) => `<th>${c[1]}</th>`).join('')}<th></th></tr></thead><tbody>
      ${rows.map((r, i) => `<tr>${cols.map(([k, , o = {}]) => `<td${o.t === 'number' ? ' class="n"' : ''}>${UI.field({
    f: `${path}.${i}.${k}`, v: r[k], ro, label: '', ...o,
  })}</td>`).join('')}<td>${ro ? '' : `<button class="icon" data-act="del" data-path="${path}" data-i="${i}">✕</button>`}</td></tr>`).join('')}</tbody></table></div>
      ${ro ? '' : `<button class="ghost small" data-act="add" data-path="${path}" data-row='${esc(JSON.stringify(add))}'>＋ 一列</button>`}`;
    const supplyRows = (t.supplies || []).map((l, i) => { const s = UI.supply(l.sid) || { name: '（已刪除）', unit: '' }; return `<tr><td>${esc(s.name)}</td><td class="n">${UI.field({
      f: `supplies.${i}.qty`, v: l.qty, t: 'number', ro, label: '',
    })}</td><td>${esc(s.unit)}</td><td>${ro ? '' : `<button class="icon" data-act="del" data-path="supplies" data-i="${i}">✕</button>`}</td></tr>`; }).join('');
    const q = money && t.fin ? EOS.sum(t.fin.quote, (x) => EOS.num(x.qty) * EOS.num(x.price)) : 0;
    const c = money && t.fin ? EOS.sum(t.fin.costs, (x) => x.amount) : 0;
    return `<div class="page-head"><div><p class="crumbs"><a href="#/templates">活動範本</a> ›</p><h2>${esc(t.name)}</h2></div>
      <div class="actions">${S.can('events', 2) ? '<button class="primary" data-act="newEvent">＋ 用範本開活動</button>' : ''}</div></div>
      <section class="card"><div class="grid3">${UI.ff(t, 'name', '範本名稱', { ro, w: 'span2' })}${UI.ff(t, 'type', '活動類型', { t: 'select', opts: EOS.TYPES.map((x) => x.k), ro })}
        ${UI.ff(t, 'lead', '提前幾天開始籌備', { t: 'number', ro, hint: '跟期 8 階段會照這個天數壓縮' })}${UI.ff(t, 'hours', '活動幾小時', { t: 'number', ro })}
        <label class="field"><span>需要哪些廠商（用、隔開）</span><input data-tpl-crew value="${esc((t.crewRoles || []).join('、'))}"${ro ? ' disabled' : ''}></label>
        <div class="full">${UI.ff(t, 'desc', '方案說明', { t: 'textarea', ro })}</div></div>${saveBtn(ro)}</section>
      ${money ? `<div class="cols"><section class="card"><h3>報價項目（${nt(q)}）</h3>${rowsTable('fin.quote', [['name', '項目'], ['qty', '數量', { t: 'number', rr: 1 }], ['price', '單價', { t: 'number', rr: 1 }]], (t.fin || {}).quote || [], { name: '', qty: 1, price: 0 })}</section>
        <section class="card"><h3>預估成本（${nt(c)}，不含物資）</h3>${rowsTable('fin.costs', [['cat', '類別', { t: 'select', opts: EOS.COST_CATS }], ['name', '項目'], ['amount', '金額', { t: 'number', rr: 1 }]], (t.fin || {}).costs || [], { cat: '廠商外包', name: '', amount: 0 })}</section></div>` : ''}
      <div class="cols"><section class="card"><h3>物資清單（${(t.supplies || []).length} 項）</h3><div class="table-wrap"><table class="tbl edit"><thead><tr><th>物資</th><th>數量</th><th>單位</th><th></th></tr></thead><tbody>${supplyRows}</tbody></table></div>
        ${ro ? '' : `<select id="tplAddSupply"><option value="">＋ 加一樣物資…</option>${Object.keys(byCat).map((k) => `<optgroup label="${esc(k)}">${byCat[k].map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}</optgroup>`).join('')}</select>`}</section>
        <section class="card"><h3>流程表</h3>${rowsTable('rundown', [['t', '時間', { t: 'time' }], ['what', '內容'], ['who', '負責']], t.rundown || [], { t: '', what: '', who: '', note: '' })}</section></div>
      <section class="card"><h3>需求單欄位</h3>${rowsTable('form', [['label', '欄位名稱'], ['t', '類型', { t: 'select', opts: [{ v: 'text', l: '一行文字' }, { v: 'textarea', l: '多行文字' }, { v: 'number', l: '數字' }, { v: 'date', l: '日期' }, { v: 'tel', l: '電話' }, { v: 'select', l: '選項' }] }]], t.form || [], { k: EOS.uid('x'), label: '', t: 'text' })}
        <p class="muted small">「選項」類型的選項內容沿用原本的設定；新加的欄位建議用文字。</p></section>
      ${ro || !S.canDelete('templates') ? '' : '<p class="row-actions"><button class="danger ghost" data-act="delTemplate">刪除範本</button></p>'}`;
  };
  document.addEventListener('input', (e) => {
    if (e.target.matches && e.target.matches('[data-tpl-crew]') && UI.draft) {
      UI.draft.rec.crewRoles = e.target.value.split(/[、,，\s]+/).map((x) => x.trim()).filter(Boolean);
      UI.dirty();
    }
  });
  document.addEventListener('change', (e) => {
    if (e.target.id !== 'tplAddSupply' || !e.target.value || !UI.draft) return;
    const d = UI.draft.rec;
    d.supplies = d.supplies || [];
    if (!d.supplies.some((l) => l.sid === e.target.value)) d.supplies.push({ sid: e.target.value, qty: 1 });
    UI.dirty(); UI.render();
  });
  UI.acts.delTemplate = async () => {
    const t = UI.draft.rec;
    if (!(await UI.confirm('刪除範本', `確定要刪除「${esc(t.name)}」？已經開好的活動不受影響。`, '刪除', true))) return;
    await S.remove('templates', t.id); UI.draft = null; UI.go('#/templates');
  };
  // 範本頁的「用範本開活動」：預先選好這個範本
  const origNew = UI.acts.newEvent;
  UI.acts.newEvent = (el) => {
    origNew(el);
    const { page, a } = UI.parse();
    if (page === 'template') { const sel = document.querySelector('#modal select[name=tpl]'); if (sel) sel.value = a; }
  };
}(typeof globalThis !== 'undefined' ? globalThis : this));
