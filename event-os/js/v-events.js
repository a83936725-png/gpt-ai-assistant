/* 活動企劃營運系統：活動列表、新增活動、活動頁（概要、需求單、報價成本、物資清單、廠商人力、流程表、跟期、照片）、列印工作單。 */
(function init(root) {
  const EOS = root.EOS;
  const { S, UI } = EOS;
  const {
    esc, nt, pct, dateW, dday,
  } = UI;
  const F = {
    month: '', status: '', type: '', q: '',
  };

  /* ---------- 列表 ---------- */
  UI.views.events = () => {
    const money = S.money();
    let list = S.list('events').slice().sort((a, b) => (a.date < b.date ? 1 : -1));
    const months = [...new Set(list.map((e) => EOS.ym(e.date)))].sort().reverse();
    if (F.month) list = list.filter((e) => EOS.ym(e.date) === F.month);
    if (F.status) list = list.filter((e) => e.status === F.status);
    if (F.type) list = list.filter((e) => e.type === F.type);
    if (F.q) { const q = F.q.toLowerCase(); list = list.filter((e) => `${e.title} ${UI.clientName(e.clientId)} ${(e.form && e.form.contact) || ''} ${e.venue}`.toLowerCase().includes(q)); }
    const rows = list.map((e) => ({ e, m: money ? EOS.money(e, S.db) : null }));
    const live = rows.filter((r) => EOS.counted(r.e));
    const tot = money ? { r: EOS.sum(live, (x) => x.m.revenue), p: EOS.sum(live, (x) => x.m.profit) } : null;
    return `<div class="page-head"><div><h2>活動</h2><p class="muted">每一場活動的需求單、報價成本、物資清單、廠商、流程表、跟期和照片</p></div>
      <div class="actions">${S.can('events', 2) ? '<button class="primary" data-act="newEvent">＋ 新增活動</button>' : ''}<button class="ghost" data-act="evCsv">匯出 CSV</button></div></div>
      <div class="filters">
        <select data-act-change="evF" data-k="month"><option value="">全部月份</option>${months.map((m) => `<option value="${m}"${F.month === m ? ' selected' : ''}>${UI.monthName(m)}</option>`).join('')}</select>
        <select data-act-change="evF" data-k="type"><option value="">全部類型</option>${EOS.TYPES.map((t) => `<option${F.type === t.k ? ' selected' : ''}>${t.k}</option>`).join('')}</select>
        <input type="search" placeholder="搜尋活動、客戶、地點" value="${esc(F.q)}" data-act-input="evF" data-k="q">
      </div>
      <div class="chips-row"><button class="chipbtn${!F.status ? ' on' : ''}" data-act="evStatus" data-k="">全部</button>${EOS.STATUS.map((s) => `<button class="chipbtn${F.status === s.k ? ' on' : ''}" data-act="evStatus" data-k="${s.k}" style="--c:${s.color}">${s.name} ${S.list('events').filter((e) => e.status === s.k).length}</button>`).join('')}</div>
      ${tot ? `<p class="muted sum">篩選結果 ${list.length} 場，算進營收的 ${live.length} 場：營收 <b>${nt(tot.r)}</b>、毛利 <b>${nt(tot.p)}</b>（${pct(tot.r ? tot.p / tot.r : 0)}）</p>` : ''}
      ${rows.length ? `<div class="table-wrap"><table class="tbl click"><thead><tr><th>日期</th><th>活動</th><th>客戶</th><th>狀態</th><th>跟期</th>${money ? '<th class="r">營收</th><th class="r">成本</th><th class="r">毛利</th>' : ''}</tr></thead><tbody>
        ${rows.map(({ e, m }) => { const ts = EOS.taskStats(e); return `<tr data-go="#/event/${esc(e.id)}"><td>${esc(dateW(e.date))}<br>${dday(e.date)}</td><td><b>${esc(e.title)}</b>${UI.demoTag(e)}<br>${UI.typeChip(e.type)} <small class="muted">${esc(e.venue || '')}</small></td>
          <td>${esc(UI.clientName(e.clientId) || (e.form && e.form.contact) || '')}</td><td>${UI.statusChip(e.status)}<br><small class="muted">${esc(EOS.phaseNow(e).name)}</small></td><td style="min-width:90px">${ts.done}/${ts.total}${ts.late ? ` <span class="late">逾期${ts.late}</span>` : ''}${UI.bar(ts.pct)}</td>
          ${m ? `<td class="r">${nt(m.revenue)}</td><td class="r">${nt(m.cost)}</td><td class="r ${m.profit < 0 ? 'neg' : ''}"><b>${nt(m.profit)}</b><br><small>${pct(m.margin)}</small></td>` : ''}</tr>`; }).join('')}
      </tbody></table></div>` : UI.empty('沒有符合的活動', S.can('events', 2) ? '<button class="primary" data-act="newEvent">＋ 新增活動</button>' : '')}`;
  };
  UI.acts.evStatus = (el) => { F.status = el.dataset.k; UI.render(); };
  document.addEventListener('change', (e) => { const el = e.target; if (el.dataset.actChange === 'evF') { F[el.dataset.k] = el.value; UI.render(); } });
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (el.dataset.actInput === 'evF') {
      F[el.dataset.k] = el.value;
      clearTimeout(UI.qT);
      UI.qT = setTimeout(() => { UI.render(); const i = document.querySelector('[data-act-input="evF"]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 250);
    }
  });
  UI.acts.evCsv = () => {
    const money = S.money();
    const rows = [['日期', '活動', '類型', '狀態', '客戶', '地點', '大人', '小孩', ...(money ? ['營收', '成本', '毛利', '毛利率', '已收', '未收'] : [])]];
    S.list('events').slice().sort((a, b) => (a.date < b.date ? -1 : 1)).forEach((e) => {
      const m = money ? EOS.money(e, S.db) : null;
      rows.push([e.date, e.title, e.type, EOS.statusOf(e.status).name, UI.clientName(e.clientId), e.venue, e.adults, e.kids,
        ...(m ? [m.revenue, m.cost, m.profit, `${(m.margin * 100).toFixed(1)}%`, m.paid, m.unpaid] : [])]);
    });
    UI.csv(`活動列表-${EOS.today()}.csv`, rows);
  };

  /* ---------- 新增活動 ---------- */
  UI.acts.newEvent = (el) => {
    const tpls = S.list('templates');
    const clients = S.list('clients').slice().sort((a, b) => (a.name < b.name ? -1 : 1));
    const staff = S.list('staff').filter((s) => s.active !== false);
    const pre = el.dataset.client || '';
    const pc = pre ? S.get('clients', pre) : null; // 從客戶頁來：帶入他想辦的活動、日期、人數
    const preTpl = (pc && pc.wantType && tpls.find((t) => t.type === pc.wantType)) || tpls[0] || {};
    const tplOpts = tpls.map((t) => {
      const total = S.money() && t.fin ? EOS.sum(t.fin.quote, (x) => x.qty * x.price) : 0;
      return { v: t.id, l: `${t.name}${total ? `（${nt(total)}）` : ''}` };
    });
    UI.modal('新增活動', `<div class="grid2">
      <div class="full">${UI.mf('tpl', '從哪個方案開始', {
    t: 'select', opts: [...tplOpts, { v: '', l: '空白活動（自己填）' }], v: preTpl.id || '', noBlank: true, hint: '會自動帶入需求單欄位、物資清單、流程表、報價、成本和 8 階段跟期工作',
  })}</div>
      ${UI.mf('title', '活動名稱', { req: true, ph: '例如：林小恩 抓周派對', v: pc ? `${pc.name} ${pc.wantType || ''}`.trim() : '' })}
      ${UI.mf('date', '活動日期', { t: 'date', v: el.dataset.date || (pc && pc.wantDate) || EOS.addDays(EOS.today(), 30), req: true })}
      ${UI.mf('client', '客戶', { t: 'select', v: pre, opts: [{ v: '__new', l: '＋ 新客戶（填下面兩格）' }, ...clients.map((c) => ({ v: c.id, l: c.name }))], ph: '（之後再選）' })}
      ${UI.mf('status', '狀態', { t: 'select', v: 'inquiry', opts: EOS.STATUS.map((s) => ({ v: s.k, l: s.name })), noBlank: true })}
      ${UI.mf('newName', '新客戶名稱', { ph: '選「＋ 新客戶」才要填' })}${UI.mf('newPhone', '新客戶電話', { t: 'tel' })}
      ${UI.mf('venue', '地點', { v: (pc && pc.wantVenue) || '本館', ph: '本館／外場地點' })}${UI.mf('pmId', '負責 PM', { t: 'select', v: S.me.id, opts: staff.map((s) => ({ v: s.id, l: s.name })) })}
      ${UI.mf('adults', '大人', { t: 'number', v: (pc && pc.wantAdults) || '' })}${UI.mf('kids', '小孩', { t: 'number', v: (pc && pc.wantKids) || '' })}
    </div>${pc && EOS.needsText(pc) ? `<p class="muted small">會一起帶入他要的設備與服務：${esc(EOS.needsText(pc))}</p>` : ''}`, {
      ok: '建立活動',
      wide: true,
      onSubmit: async (f) => {
        UI.need(f.title, '請填活動名稱'); UI.need(f.date, '請選活動日期');
        let clientId = f.client === '__new' ? '' : f.client;
        if (f.client === '__new') {
          UI.need(f.newName, '請填新客戶名稱');
          const c = await S.save('clients', {
            id: EOS.uid('c'), name: f.newName, phone: f.newPhone, kind: '個人', contact: f.newName, source: '',
          });
          clientId = c.id;
        }
        const saved = await UI.makeEvent({
          tplId: f.tpl, title: f.title, date: f.date, clientId, status: f.status, venue: f.venue, pmId: f.pmId, adults: f.adults, kids: f.kids,
        });
        UI.toast('活動已建立，跟期工作已經排好');
        UI.go(`#/event/${saved.id}`);
      },
    });
  };

  // 從方案建立一場活動：帶入客戶的聯絡人、電話、來源、要的設備與服務
  UI.makeEvent = async (o) => {
    const tpl = S.get('templates', o.tplId) || {
      id: '', name: o.title, type: o.type || '其他', lead: 30, form: EOS.BASE_FORM, supplies: [], rundown: [], crewRoles: [], fin: { quote: [], costs: [] },
    };
    const ev = EOS.fromTemplate(tpl, {
      title: o.title, date: o.date, clientId: o.clientId || '', status: o.status || 'inquiry', venue: o.venue, pmId: o.pmId || S.me.id, adults: EOS.num(o.adults), kids: EOS.num(o.kids),
    });
    const cl = S.get('clients', o.clientId);
    if (cl) {
      Object.assign(ev.form, { contact: cl.contact || cl.name, phone: cl.phone || '', source: cl.source || '' });
      Object.assign(ev, EOS.needsCopy(cl));
      if (cl.fin && cl.fin.budget && ev.fin) ev.fin.budget = EOS.num(cl.fin.budget);
    }
    if (o.notes) ev.notes = o.notes;
    if (!S.money()) delete ev.fin;
    UI.draft = null;
    return S.save('events', ev);
  };

  /* ---------- 活動頁 ---------- */
  const TABS = [
    ['info', '概要'], ['form', '需求單'], ['money', '報價成本'], ['supplies', '物資清單'], ['crew', '廠商人力'], ['rundown', '流程表'], ['tasks', '跟期'], ['photos', '照片'],
  ];
  UI.views.event = (id, tab = 'info') => {
    const ev0 = S.get('events', id);
    if (!ev0) return UI.empty('找不到這場活動（可能被刪除了）', '<a class="btn" href="#/events">回活動列表</a>');
    const ro = !S.can('events', 2);
    const ev = UI.edit('events', ev0);
    const money = S.money();
    const tabs = TABS.filter(([k]) => k !== 'money' || money);
    if (!tabs.some(([k]) => k === tab)) tab = 'info';
    const m = money ? EOS.money(ev, S.db) : null;
    const ts = EOS.taskStats(ev);
    const ph = EOS.phaseNow(ev);
    const body = {
      info: tabInfo, form: tabForm, money: tabMoney, supplies: tabSupplies, crew: tabCrew, rundown: tabRundown, tasks: tabTasks, photos: tabPhotos,
    }[tab](ev, ro);
    const steps = EOS.PHASES.map((p) => `<li class="${ph.n > p.n ? 'done' : ph.n === p.n ? 'cur' : ''}" title="${esc(p.name)}：要填 ${esc(p.fill)}"><b>${p.n}</b><span>${esc(p.name)}</span></li>`).join('');
    return `<div class="page-head ev-head" style="--c:${EOS.typeLine(ev.type).color}"><div>
        <p class="crumbs"><a href="#/events">活動</a> ›</p>
        <h2>${esc(ev.title || '（未命名活動）')}</h2>
        <p>${UI.typeChip(ev.type)} ${UI.statusChip(ev.status)} <span class="muted">${esc(dateW(ev.date))} ${esc(ev.start || '')}${ev.end ? `–${esc(ev.end)}` : ''}・${esc(ev.venue || '')}</span> ${dday(ev.date)}
        ${ev.clientId ? `・<a href="#/client/${esc(ev.clientId)}">${esc(UI.clientName(ev.clientId))}</a>` : ''}</p>${UI.srcFrom(ev)}</div>
        <div class="actions">${exportMenu(ev, ro)}<button class="ghost" data-act="lineCopy">複製到 LINE</button></div></div>
      <ol class="steps">${steps}</ol>
      <div class="kpis small">${m ? `${UI.kpi('營收', nt(m.revenue), m.discount ? `折扣 ${nt(m.discount)}` : '')}${UI.kpi('成本', nt(m.cost), `物資 ${nt(m.supply)}`)}${UI.kpi('毛利', nt(m.profit), pct(m.margin), m.profit >= 0 ? 'good' : 'bad')}${UI.kpi('收款', nt(m.paid), m.unpaid ? `未收 ${nt(m.unpaid)}` : '已收齊')}` : ''}
        ${UI.kpi('跟期進度', `${ts.done}/${ts.total}`, ts.late ? `<span class="late">逾期 ${ts.late} 件</span>` : `現在：${esc(ph.name)}`)}${UI.kpi('人數', `${EOS.num(ev.adults) + EOS.num(ev.kids)} 人`, `大人 ${EOS.num(ev.adults)}・小孩 ${EOS.num(ev.kids)}`)}</div>
      <nav class="tabs">${tabs.map(([k, l]) => `<a href="#/event/${esc(ev.id)}/${k}" class="${k === tab ? 'on' : ''}">${l}${k === 'photos' && (ev.photos || []).length ? ` <small>${ev.photos.length}</small>` : ''}${k === 'tasks' && ts.late ? ' <small class="late">!</small>' : ''}</a>`).join('')}</nav>
      ${ro ? '<p class="note">你的角色只能檢視活動，不能修改。</p>' : ''}
      <div class="tabbody">${body}</div>`;
  };

  // 活動頁上方的「匯出／分享」：報價單、合約、線上確認、作品集、方案頁、工作單、複製成新活動
  function exportMenu(ev, ro) {
    const id = esc(ev.id);
    const has = S.money() && EOS.hasQuote(ev);
    const it = [];
    if (S.money()) {
      it.push(has ? `<a href="#/contract/${id}/quote">報價單 PDF</a><a href="#/contract/${id}">合約書 PDF</a>`
        : `<a class="off" href="#/event/${id}/money">報價單 PDF <small>先到「報價成本」加項目</small></a>`);
      if (has && !ro && S.mode === 'cloud' && EOS.signOpen(ev)) it.push(`<button type="button" data-act="signLink" data-id="${id}">傳報價給客人線上確認</button>`);
      it.push('<hr>');
    }
    if (S.can('gallery')) it.push(`<button type="button" data-act="evFolio" data-id="${id}">傳作品集給客人看</button>`);
    if (!ro) it.push('<button type="button" data-act="planLink">給客人的方案頁</button>');
    it.push(`<a href="#/print/${id}" target="_blank" rel="noopener">列印工作單</a>`);
    if (!ro) it.push('<hr><button type="button" data-act="dupEvent">複製成新活動 <small>同樣內容，改日期就好</small></button>');
    return `<details class="menu-dd"><summary class="btn primary">匯出／分享 ▾</summary><div class="dd" role="menu">${it.join('')}</div></details>`;
  }
  // 選單：點了裡面的項目、或點外面，就收起來
  document.addEventListener('click', (e) => {
    document.querySelectorAll('details.menu-dd[open]').forEach((d) => {
      if (!d.contains(e.target) || e.target.closest('.dd a, .dd button')) d.removeAttribute('open');
    });
  });
  // 傳作品集給客人：同類型、客人同意公開的照片先挑好（這場的排前面），可以直接產生連結、存 PDF，或到作品集增減
  UI.acts.evFolio = (el) => {
    const ev = S.get('events', el.dataset.id);
    if (!ev || !UI.folioForEvent) return;
    const r = UI.folioForEvent(ev);
    if (!r.n) {
      UI.modal('傳作品集給客人看', `<p>還沒有「${esc(ev.type)}」可以公開的照片（客人同意公開的活動照，或不露臉的佈置、場勘照）。</p><p class="muted small">可以到作品集挑其他類型的照片給他看。</p>
        <p class="row-actions"><a class="btn primary" href="#/portfolio" data-close>到作品集挑照片</a></p>`, { cancel: '關閉' });
      return;
    }
    const { form, close } = UI.modal('傳作品集給客人看', `<p>已經幫你挑好 <b>${r.n}</b> 張「${esc(ev.type)}」的照片${r.mine ? `（這場 ${r.mine} 張排前面）` : ''}，只放客人同意公開的${r.to ? `，給：<b>${esc(r.to)}</b>` : ''}。</p>
      ${r.online < r.n ? `<p class="note small">其中 ${r.n - r.online} 張只存在這台裝置，線上連結放不了，存成 PDF 可以。</p>` : ''}
      ${r.demo ? `<p class="note warn small">裡面有 ${r.demo} 張是示範圖（畫出來的示意圖）：可以先傳給自己看看效果，正式給客人之前換成真的活動照片。</p>` : ''}
      <div class="row-actions"><button type="button" class="primary" data-fx="link">產生連結傳給客人</button><button type="button" data-fx="pdf">存成 PDF</button><button type="button" class="ghost" data-fx="edit">到作品集增減照片</button></div>
      <p class="muted small">連結：客人不用登入，點愛心挑喜歡的，挑好會用 LINE 傳給我們。PDF：排好版，印表機選「另存為 PDF」。</p>`, { cancel: '關閉' });
    const err = form.querySelector('.err');
    form.querySelector('[data-fx=link]').addEventListener('click', async () => {
      try { await UI.acts.folioLink(); } catch (ex) { err.hidden = false; err.textContent = ex.message; }
    });
    form.querySelector('[data-fx=pdf]').addEventListener('click', () => { close(); UI.go('#/folioprint'); });
    form.querySelector('[data-fx=edit]').addEventListener('click', () => { close(); UI.go('#/portfolio'); });
  };

  // 肖像權：客人同不同意照片公開（照片牆、方案頁只放可以公開的）
  const consentField = (ev, ro, w = '') => UI.ff(ev, 'consent', '照片能不能公開（肖像權）', {
    t: 'select', opts: EOS.CONSENT.filter((c) => c.k).map((c) => ({ v: c.k, l: c.name })), ph: '還沒問客人', ro, rr: 1, w,
  });

  function tabInfo(ev, ro) {
    const staff = S.list('staff').filter((s) => s.active !== false).map((s) => ({ v: s.id, l: s.name }));
    const clients = S.list('clients').map((c) => ({ v: c.id, l: c.name }));
    return `<section class="card"><div class="grid3">
      ${UI.ff(ev, 'title', '活動名稱', { ro, w: 'span2' })}${UI.ff(ev, 'status', '狀態', { t: 'select', opts: EOS.STATUS.map((s) => ({ v: s.k, l: s.name })), ro })}
      ${UI.ff(ev, 'type', '活動類型', { t: 'select', opts: EOS.TYPES.map((t) => t.k), ro })}${UI.ff(ev, 'date', '日期', { t: 'date', ro })}
      ${UI.ff(ev, 'start', '開始', { t: 'time', ro })}${UI.ff(ev, 'end', '結束', { t: 'time', ro })}
      ${UI.ff(ev, 'clientId', '客戶', { t: 'select', opts: clients, ro, ph: '（未選）' })}${UI.ff(ev, 'venue', '地點', { ro, ph: '本館／外場' })}
      ${UI.ff(ev, 'address', '地址', { ro, w: 'span2' })}${UI.ff(ev, 'adults', '大人', { t: 'number', ro, rr: 1 })}${UI.ff(ev, 'kids', '小孩', { t: 'number', ro, rr: 1 })}
      ${UI.ff(ev, 'pmId', '負責 PM', { t: 'select', opts: staff, ro })}${consentField(ev, ro)}
      <div class="full">${UI.ff(ev, 'staffIds', '工作人員', { t: 'multi', opts: staff, ro })}</div>
      <div class="full">${UI.ff(ev, 'notes', '備註', { t: 'textarea', ro })}</div></div>
      <p class="small">設備與服務：${EOS.needsText(ev) ? `<b>${esc(EOS.needsText(ev))}</b>` : '<span class="muted">還沒填</span>'} <a href="#/event/${esc(ev.id)}/form">${ro ? '看' : '勾選、注記'} →</a></p>
      ${ro ? '' : `<p class="row-actions"><button class="ghost" data-act="dupEvent">複製成新活動</button>${S.canDelete('events') ? '<button class="danger ghost" data-act="delEvent">刪除活動</button>' : ''}</p>`}
      <p class="muted small">日期改了以後，到「跟期」按「依新日期重排」就會重新排期限。</p></section>
      ${UI.surveyBlock ? UI.surveyBlock(ev, ro) : ''}`;
  }

  let formEdit = false; // 需求單：調整欄位模式
  function tabForm(ev, ro) {
    const def = ev.formDef && ev.formDef.length ? ev.formDef : EOS.BASE_FORM;
    if (UI.formSeen) UI.formSeen(ev);
    const tpl = ev.templateId ? S.get('templates', ev.templateId) : null;
    if (formEdit && !ro) {
      if (!(ev.formDef && ev.formDef.length)) ev.formDef = JSON.parse(JSON.stringify(EOS.BASE_FORM)); // 草稿裡先複製一份再改
      return `<section class="card"><h3>調整需求單欄位 <small class="muted">（改名稱、換類型、上下移、刪掉不用的；選項用「、」隔開）</small></h3>
        ${UI.formEditor('formDef', ev.formDef, ro)}
        <p class="row-actions"><button class="primary" data-act="formEditDone">改好了</button>${tpl && S.can('templates', 2) ? `<button class="ghost" data-act="formToTpl">也存回範本「${esc(tpl.name)}」</button>` : ''}</p>
        <p class="muted small">只會改這場活動的需求單。按「也存回範本」，之後用這個範本開的活動都會是這份欄位。刪掉的欄位，已經填的內容不會印出來。</p></section>`;
    }
    return `<section class="card"><h3>客戶需求單 <small class="muted">（接洽時跟客戶確認、填這裡；列印工作單、複製到 LINE 都會帶出來）</small></h3>
      <div class="grid2">${def.map((fd) => UI.formField(ev, fd, ro)).join('')}
      ${S.money() ? UI.ff(ev, 'fin.budget', '客戶預算（元）', { t: 'number', ro }) : ''}</div>
      ${ev.formBy === 'client' ? `<p class="note small">客人在 ${esc(UI.stamp(ev.formAt))} 用問卷連結填過。這裡改的答案會蓋掉客人填的。</p>` : ''}
      ${ro ? '' : `<p class="row-actions"><button class="ghost" data-act="formEdit">調整欄位</button>${S.mode === 'cloud' && EOS.formOpen(ev) ? `<button class="ghost" data-act="formLink" data-id="${esc(ev.id)}">傳問卷給客人填</button>` : ''}</p>`}</section>
      <section class="card"><h3>設備與服務需求 <small class="muted">（勾要的，旁邊寫數量、規格；列印工作單、複製到 LINE 都會帶出來）</small></h3>${UI.needsField(ev, ro)}</section>`;
  }
  UI.acts.formEdit = () => { formEdit = true; UI.render(); };
  UI.acts.formEditDone = () => {
    const d = UI.draft.rec;
    d.formDef = (d.formDef || []).filter((fd) => String(fd.label || '').trim());
    d.formDef.forEach((fd) => { if (!fd.k) fd.k = EOS.uid('x'); });
    formEdit = false; UI.render();
  };
  window.addEventListener('hashchange', () => { formEdit = false; });
  UI.acts.formToTpl = async () => {
    const d = UI.draft.rec;
    const t = S.get('templates', d.templateId);
    if (!t) throw new Error('找不到原本的範本');
    const fields = (d.formDef || []).filter((fd) => String(fd.label || '').trim());
    if (!(await UI.confirm('存回範本', `「${esc(t.name)}」的需求單會換成這 ${fields.length} 個欄位，之後用這個範本開的活動都會照這份。已經開好的活動不受影響。`, '存回範本'))) return;
    await S.save('templates', { ...JSON.parse(JSON.stringify(t)), form: JSON.parse(JSON.stringify(fields)) });
    UI.toast('已存回範本');
  };

  function tabMoney(ev, ro) {
    const m = EOS.money(ev, S.db);
    const f = ev.fin || {};
    const vendors = S.list('vendors').map((v) => ({ v: v.id, l: `${EOS.vcat(v.cat).name}｜${v.name}` }));
    const quote = (f.quote || []).map((q, i) => `<tr><td>${UI.field({ f: `fin.quote.${i}.name`, v: q.name, ro, label: '' })}</td><td class="n">${UI.field({
      f: `fin.quote.${i}.qty`, v: q.qty, t: 'number', ro, rr: 1, label: '',
    })}</td><td class="n">${UI.field({
      f: `fin.quote.${i}.price`, v: q.price, t: 'number', ro, rr: 1, label: '',
    })}</td><td class="r">${nt(EOS.num(q.qty || 1) * EOS.num(q.price))}</td><td>${ro ? '' : `<button class="icon" data-act="del" data-path="fin.quote" data-i="${i}" title="刪除">✕</button>`}</td></tr>`).join('');
    const costs = (f.costs || []).map((c, i) => `<tr><td>${UI.field({
      f: `fin.costs.${i}.cat`, v: c.cat, t: 'select', opts: EOS.COST_CATS, ro, label: '',
    })}</td><td>${UI.field({ f: `fin.costs.${i}.name`, v: c.name, ro, label: '' })}</td><td>${UI.field({
      f: `fin.costs.${i}.vendorId`, v: c.vendorId, t: 'select', opts: vendors, ro, label: '', ph: '（不是廠商）',
    })}</td><td class="n">${UI.field({
      f: `fin.costs.${i}.amount`, v: c.amount, t: 'number', ro, rr: 1, label: '',
    })}</td><td>${ro ? '' : `<button class="icon" data-act="del" data-path="fin.costs" data-i="${i}">✕</button>`}</td></tr>`).join('');
    const pays = (f.pays || []).map((p, i) => `<tr><td>${UI.field({
      f: `fin.pays.${i}.date`, v: p.date, t: 'date', ro, label: '',
    })}</td><td>${UI.field({
      f: `fin.pays.${i}.kind`, v: p.kind, t: 'select', opts: EOS.PAY_KINDS, ro, label: '',
    })}</td><td class="n">${UI.field({
      f: `fin.pays.${i}.amount`, v: p.amount, t: 'number', ro, rr: 1, label: '',
    })}</td><td>${UI.field({ f: `fin.pays.${i}.note`, v: p.note, ro, label: '' })}</td><td>${ro ? '' : `<button class="icon" data-act="del" data-path="fin.pays" data-i="${i}">✕</button>`}</td></tr>`).join('');
    const catRows = Object.entries(m.byCat).filter(([, v]) => v).map(([k, v]) => `<li><span>${esc(k)}</span>${UI.bar(m.cost ? (v / m.cost) * 100 : 0)}<b>${nt(v)}</b></li>`).join('');
    const budget = EOS.num(f.budget);
    return `<div class="cols money-cols"><div>
      <section class="card"><h3>報價單（賣給客戶的）</h3><div class="table-wrap"><table class="tbl edit"><thead><tr><th>項目</th><th>數量</th><th>單價</th><th class="r">小計</th><th></th></tr></thead><tbody>${quote}</tbody>
        <tfoot><tr><td colspan="3" class="r">小計</td><td class="r">${nt(m.gross)}</td><td></td></tr><tr><td colspan="2" class="r">折扣</td><td class="n">${UI.field({
    f: 'fin.discount', v: f.discount, t: 'number', ro, rr: 1, label: '',
  })}</td><td class="r">−${nt(m.discount)}</td><td></td></tr>
        <tr class="tot"><td colspan="3" class="r">營收</td><td class="r">${nt(m.revenue)}</td><td></td></tr></tfoot></table></div>
        ${ro ? '' : '<button class="ghost small" data-act="add" data-path="fin.quote" data-row=\'{"name":"","qty":1,"price":0}\'>＋ 報價項目</button>'}</section>
      <section class="card"><h3>成本（我們付出去的）</h3><div class="table-wrap"><table class="tbl edit"><thead><tr><th>類別</th><th>項目</th><th>廠商</th><th>金額</th><th></th></tr></thead><tbody>${costs}
        <tr class="sub"><td>物資</td><td colspan="2">消耗品 ${m.supplyLines.filter((l) => !l.reuse).length} 項（<a href="#/event/${esc(ev.id)}/supplies">看物資清單</a>，重複使用的道具不算）</td><td class="r">${nt(m.supply)}</td><td></td></tr></tbody>
        <tfoot><tr class="tot"><td colspan="3" class="r">總成本</td><td class="r">${nt(m.cost)}</td><td></td></tr></tfoot></table></div>
        ${ro ? '' : '<button class="ghost small" data-act="add" data-path="fin.costs" data-row=\'{"cat":"廠商外包","name":"","amount":0,"vendorId":""}\'>＋ 成本項目</button>'}</section>
      <section class="card"><h3>收款紀錄</h3><div class="table-wrap"><table class="tbl edit"><thead><tr><th>日期</th><th>類型</th><th>金額</th><th>備註</th><th></th></tr></thead><tbody>${pays}</tbody>
        <tfoot><tr class="tot"><td colspan="2" class="r">已收</td><td class="r">${nt(m.paid)}</td><td>${m.unpaid ? `<span class="late">未收 ${nt(m.unpaid)}</span>` : '✓ 已收齊'}</td><td></td></tr></tfoot></table></div>
        ${ro ? '' : `<button class="ghost small" data-act="add" data-path="fin.pays" data-row='${esc(JSON.stringify((f.pays || []).length ? {
          date: EOS.today(), kind: '尾款', amount: m.unpaid, note: '',
        } : {
          date: EOS.today(), kind: '訂金', amount: Math.min(EOS.payRule(S.db.settings).deposit, m.revenue || EOS.payRule(S.db.settings).deposit), note: '轉帳',
        }))}'>＋ 收款</button>`}
        <p class="muted small">收款方式：簽約收訂金 ${nt(EOS.payRule(S.db.settings).deposit)}，尾款${esc(EOS.payRule(S.db.settings).balanceNote)}（在「設定」改）。按「＋ 收款」會自動帶入金額。</p></section>
    </div><div>
      ${UI.contractCard ? UI.contractCard(ev) : ''}
      <section class="card sticky"><h3>這場賺多少</h3>
        <dl class="pl"><dt>營收</dt><dd>${nt(m.revenue)}</dd><dt>− 成本</dt><dd>${nt(m.cost)}</dd><dt class="big">= 毛利</dt><dd class="big ${m.profit < 0 ? 'neg' : 'pos'}">${nt(m.profit)}</dd><dt>毛利率</dt><dd>${pct(m.margin)}</dd>
        ${budget ? `<dt>客戶預算</dt><dd>${nt(budget)}${m.revenue > budget ? ` <small class="late">超出 ${nt(m.revenue - budget)}</small>` : ''}</dd>` : ''}</dl>
        <h4>成本結構</h4><ul class="catbars">${catRows || '<li class="muted">還沒有成本</li>'}</ul>
        ${ev.stockDone ? '<p class="muted small">✓ 已結算物資（單價已鎖定）</p>' : ''}</section></div></div>`;
  }

  function tabSupplies(ev, ro) {
    const money = S.money();
    const m = money ? EOS.money(ev, S.db) : null;
    const lines = ev.supplies || [];
    const byCat = {};
    S.list('supplies').forEach((s) => { (byCat[s.cat] = byCat[s.cat] || []).push(s); });
    const rows = lines.map((l, i) => {
      const s = UI.supply(l.sid) || { name: l.name || '（已刪除的物資）', unit: '', kind: '消耗', stock: 0 };
      const short = EOS.num(s.stock) < EOS.num(l.qty) && !ev.stockDone;
      const ml = m ? m.supplyLines[i] : null;
      return `<tr class="${l.packed ? 'packed' : ''}"><td><a href="#/supply/${esc(l.sid)}">${esc(s.name)}</a><br><small class="muted">${esc(s.cat || '')}・${esc(s.kind)}</small></td>
        <td class="n">${UI.field({
    f: `supplies.${i}.qty`, v: l.qty, t: 'number', ro, rr: 1, label: '',
  })}</td><td>${esc(s.unit)}</td>
        <td class="${short ? 'neg' : ''}">${EOS.num(s.stock)}${short ? '<br><small>不夠</small>' : ''}</td>
        ${money ? `<td class="r">${UI.ntu(ml.unitCost)}</td><td class="r">${ml.reuse ? '<small class="muted">道具</small>' : nt(ml.cost)}</td>` : ''}
        <td class="c">${UI.field({
    f: `supplies.${i}.packed`, v: l.packed, t: 'check', ro, label: '',
  })}</td><td class="c">${s.kind === '重複使用' ? UI.field({
    f: `supplies.${i}.back`, v: l.back, t: 'check', ro, label: '',
  }) : '<small class="muted">—</small>'}</td>
        <td>${ro ? '' : `<button class="icon" data-act="del" data-path="supplies" data-i="${i}">✕</button>`}</td></tr>`;
    }).join('');
    const packed = lines.filter((l) => l.packed).length;
    const reuse = lines.filter((l) => (UI.supply(l.sid) || {}).kind === '重複使用');
    const back = reuse.filter((l) => l.back).length;
    const picker = `<select id="addSupply"><option value="">＋ 加一樣物資…</option>${Object.keys(byCat).map((c) => `<optgroup label="${esc(c)}">${byCat[c].map((s) => `<option value="${esc(s.id)}">${esc(s.name)}（庫存 ${EOS.num(s.stock)} ${esc(s.unit)}）</option>`).join('')}</optgroup>`).join('')}</select>`;
    return `<section class="card"><h3>物資清單 <small class="muted">（這場要帶什麼、帶幾個：打包勾「已打包」，活動後重複使用的道具勾「已歸還」）</small></h3>
      <p>打包 ${packed}/${lines.length}　道具歸還 ${back}/${reuse.length}${m ? `　消耗品成本 <b>${nt(m.supply)}</b>` : ''}</p>
      <div class="table-wrap"><table class="tbl edit"><thead><tr><th>物資</th><th>數量</th><th>單位</th><th>庫存</th>${money ? '<th class="r">單價</th><th class="r">小計</th>' : ''}<th>已打包</th><th>已歸還</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
      ${ro ? '' : `<div class="row-actions">${picker}<button class="ghost" data-act="packAll">全部打包好了</button>${ev.templateId ? '<button class="ghost" data-act="reloadSupplies">從範本重新帶入</button>' : ''}</div>`}
      <div class="stockbox">${ev.stockDone
    ? `<p>✓ 已經從庫存扣掉這場的消耗品。${ro ? '' : '<button class="ghost small" data-act="unstock">復原（把庫存加回去）</button>'}</p>`
    : `<p>活動結束後按這個：消耗品（原子筆、氣球、紙杯…）會從庫存扣掉，單價也會鎖定，月報才算得準。</p>${ro ? '' : '<button class="primary" data-act="stockOut">活動結束：扣除消耗品庫存</button>'}`}</div></section>`;
  }
  document.addEventListener('change', (e) => {
    if (e.target.id !== 'addSupply' || !e.target.value || !UI.draft) return;
    const sid = e.target.value;
    const d = UI.draft.rec;
    d.supplies = d.supplies || [];
    const have = d.supplies.find((l) => l.sid === sid);
    if (have) have.qty = EOS.num(have.qty) + 1; else d.supplies.push({ sid, qty: 1, packed: false, back: false });
    UI.dirty(); UI.render();
  });
  UI.acts.packAll = () => { (UI.draft.rec.supplies || []).forEach((l) => { l.packed = true; }); UI.dirty(); UI.render(); };
  UI.acts.reloadSupplies = async () => {
    const t = S.get('templates', UI.draft.rec.templateId);
    if (!t) throw new Error('找不到原本的範本');
    if (!(await UI.confirm('從範本重新帶入', `會換成「${esc(t.name)}」的物資清單（${t.supplies.length} 項），目前的清單會被取代。`))) return;
    UI.draft.rec.supplies = JSON.parse(JSON.stringify(t.supplies)).map((l) => ({ ...l, packed: false, back: false }));
    UI.dirty(); UI.render();
  };
  async function stockMove(sign) {
    if (UI.draft.dirty) { const ok = await UI.saveDraft(); if (!ok) return; }
    const ev = JSON.parse(JSON.stringify(S.get('events', UI.draft.rec.id)));
    const moves = (ev.supplies || []).filter((l) => (UI.supply(l.sid) || {}).kind !== '重複使用' && EOS.num(l.qty)).map((l) => ({ sid: l.sid, delta: -sign * EOS.num(l.qty) }));
    if (sign > 0 && !(await UI.confirm('扣除消耗品庫存', `會從庫存扣掉 ${moves.length} 樣消耗品，並鎖定這場的物資單價。`, '扣庫存'))) return;
    await S.stock(moves);
    ev.stockDone = sign > 0;
    if (ev.fin) {
      ev.fin.supplyCosts = {};
      if (sign > 0) (ev.supplies || []).forEach((l) => { const s = UI.supply(l.sid); if (s && s.fin) ev.fin.supplyCosts[l.sid] = EOS.num(s.fin.unitCost); });
    }
    UI.draft = null;
    await S.save('events', ev);
    UI.toast(sign > 0 ? '已扣庫存，單價已鎖定' : '已把庫存加回去');
  }
  UI.acts.stockOut = () => stockMove(1);
  UI.acts.unstock = () => stockMove(-1);

  function tabCrew(ev, ro) {
    const money = S.money();
    const vendors = S.list('vendors').filter((v) => v.active !== false);
    const vOpts = EOS.VENDOR_CATS.map((c) => ({ c, list: vendors.filter((v) => v.cat === c.k) })).filter((g) => g.list.length);
    const rows = (ev.crew || []).map((c, i) => {
      const v = S.get('vendors', c.vendorId);
      const sel = `<select data-f="crew.${i}.vendorId"${ro ? ' disabled' : ''} data-rr="1"><option value="">（還沒找）</option>${vOpts.map((g) => `<optgroup label="${esc(g.c.name)}">${g.list.map((x) => `<option value="${esc(x.id)}"${x.id === c.vendorId ? ' selected' : ''}>${esc(x.name)}${money && x.fin ? `（${nt(x.fin.cost)}）` : ''}</option>`).join('')}</optgroup>`).join('')}</select>`;
      return `<tr><td>${UI.field({ f: `crew.${i}.role`, v: c.role, ro, label: '' })}</td><td>${sel}${v ? `<small class="muted">${esc(v.phone || '')} ${esc(v.line ? `LINE ${v.line}` : '')}${v.backupId ? `・備援：${esc(UI.vendorName(v.backupId))}` : ''}</small>` : ''}</td>
        <td>${UI.field({
    f: `crew.${i}.status`, v: c.status, t: 'select', opts: EOS.CREW_STATUS, ro, label: '',
  })}</td><td>${UI.field({ f: `crew.${i}.note`, v: c.note, ro, label: '' })}</td><td>${ro ? '' : `<button class="icon" data-act="del" data-path="crew" data-i="${i}">✕</button>`}</td></tr>`;
    }).join('');
    const team = [ev.pmId, ...(ev.staffIds || [])].filter((x, i, a) => x && a.indexOf(x) === i).map((sid) => S.get('staff', sid)).filter(Boolean);
    return `<section class="card"><h3>外部廠商 <small class="muted">（從外部資源庫挑；狀態：洽詢中 → 已預訂 → 已確認 → 已付款）</small></h3>
      <div class="table-wrap"><table class="tbl edit"><thead><tr><th>服務</th><th>廠商</th><th>狀態</th><th>備註</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
      ${ro ? '' : '<button class="ghost small" data-act="add" data-path="crew" data-row=\'{"role":"","vendorId":"","status":"洽詢中","note":""}\'>＋ 廠商</button>'}
      ${money ? '<p class="muted small">廠商的費用請記在「報價成本」的成本裡，選同一家廠商就能對得起來。</p>' : ''}</section>
      ${UI.vrateCard ? UI.vrateCard(ev) : ''}
      <section class="card"><h3>我們的人 <small class="muted">（在「概要」選負責 PM 和工作人員）</small></h3>
      ${team.length ? `<div class="people">${team.map((s) => `<a class="person" href="#/staff/${esc(s.id)}"><span class="avatar">${esc(s.name.slice(0, 1))}</span><span><b>${esc(s.name)}</b>${s.id === ev.pmId ? ' <small class="chip solid" style="--c:#2E4C6D">PM</small>' : ''}<small>${esc(s.title || '')}・${esc(s.phone || '')}</small></span></a>`).join('')}</div>` : UI.empty('還沒有指派工作人員')}</section>`;
  }

  function tabRundown(ev, ro) {
    const rows = (ev.rundown || []).map((r, i) => `<tr><td class="t">${UI.field({
      f: `rundown.${i}.t`, v: r.t, t: 'time', ro, label: '',
    })}</td><td>${UI.field({ f: `rundown.${i}.what`, v: r.what, ro, label: '' })}</td><td>${UI.field({ f: `rundown.${i}.who`, v: r.who, ro, label: '' })}</td><td>${UI.field({ f: `rundown.${i}.note`, v: r.note, ro, label: '' })}</td>
      <td class="nowrap">${ro ? '' : `<button class="icon" data-act="move" data-path="rundown" data-i="${i}" data-d="-1" title="上移">↑</button><button class="icon" data-act="move" data-path="rundown" data-i="${i}" data-d="1" title="下移">↓</button><button class="icon" data-act="del" data-path="rundown" data-i="${i}">✕</button>`}</td></tr>`).join('');
    return `<section class="card"><h3>活動當天流程表 <small class="muted">（幾點做什麼、誰負責；場控照這張走）</small></h3>
      <div class="table-wrap"><table class="tbl edit rundown"><thead><tr><th>時間</th><th>內容</th><th>負責</th><th>備註</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
      ${ro ? '' : `<div class="row-actions"><button class="ghost small" data-act="add" data-path="rundown" data-row='{"t":"","what":"","who":"","note":""}'>＋ 一列</button><button class="ghost small" data-act="sortRundown">照時間排序</button></div>`}</section>`;
  }
  UI.acts.sortRundown = () => { UI.draft.rec.rundown.sort((a, b) => (a.t || '99') < (b.t || '99') ? -1 : 1); UI.dirty(); UI.render(); };

  function tabTasks(ev, ro) {
    const d = EOS.today();
    const groups = EOS.PHASES.map((p) => {
      const list = (ev.tasks || []).map((t, i) => ({ t, i })).filter((x) => x.t.phase === p.n);
      if (!list.length) return '';
      const done = list.filter((x) => x.t.done).length;
      const dues = list.map((x) => x.t.due).sort();
      return `<section class="card phase${done === list.length ? ' alldone' : ''}"><h3><b class="pn">${p.n}</b>${esc(p.name)} <small class="muted">${esc(UI.md(dues[0]))}${dues[0] !== dues[dues.length - 1] ? `–${esc(UI.md(dues[dues.length - 1]))}` : ''}・要填：${esc(p.fill)}</small><span class="cnt">${done}/${list.length}</span></h3>
        <ul class="tasks">${list.map(({ t, i }) => `<li class="${t.done ? 'done' : t.due < d ? 'late' : ''}">${UI.field({
    f: `tasks.${i}.done`, v: t.done, t: 'check', ro, label: t.title,
  })}
          <span class="due">${UI.field({
    f: `tasks.${i}.due`, v: t.due, t: 'date', ro, label: '',
  })}</span>${t.done && t.by ? `<small class="muted">✓ ${esc(UI.staffName(t.by))}</small>` : ''}${t.tab && t.tab !== 'tasks' ? `<a class="go" href="#/event/${esc(ev.id)}/${esc(t.tab)}">去填 →</a>` : ''}
          ${ro ? '' : `<button class="icon" data-act="del" data-path="tasks" data-i="${i}" title="刪除">✕</button>`}</li>`).join('')}</ul></section>`;
    }).join('');
    return `<p class="muted">8 個階段從接洽到結案，期限依活動日期自動排好（小型活動會壓縮）。勾完記得按下面的「儲存」。</p>
      ${ro ? '' : `<div class="row-actions"><button class="ghost" data-act="addTask">＋ 自訂工作</button><button class="ghost" data-act="retime">依新日期重排期限</button></div>`}
      ${groups || UI.empty('沒有跟期工作')}`;
  }
  // 勾選工作時記下是誰做的
  document.addEventListener('change', (e) => {
    const p = e.target.dataset && e.target.dataset.f;
    const m = p && /^tasks\.(\d+)\.done$/.exec(p);
    if (m && UI.draft && UI.draft.rec.tasks) {
      const t = UI.draft.rec.tasks[Number(m[1])];
      if (t) { t.by = e.target.checked ? S.me.id : ''; t.doneAt = e.target.checked ? EOS.today() : ''; }
    }
  }, true);
  UI.acts.addTask = () => {
    UI.modal('加一件跟期工作', `${UI.mf('title', '要做什麼', { req: true })}${UI.mf('phase', '哪個階段', { t: 'select', noBlank: true, v: 4, opts: EOS.PHASES.map((p) => ({ v: p.n, l: `${p.n} ${p.name}` })) })}${UI.mf('due', '期限', { t: 'date', v: EOS.today() })}`, {
      onSubmit: (f) => {
        UI.need(f.title, '請填要做什麼');
        UI.draft.rec.tasks.push({
          id: EOS.uid('t'), phase: Number(f.phase), title: f.title, due: f.due || UI.draft.rec.date, done: false, tab: '',
        });
        UI.draft.rec.tasks.sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : a.phase - b.phase));
        UI.dirty(); UI.render();
      },
    });
  };
  UI.acts.retime = async () => {
    const d = UI.draft.rec;
    const t = S.get('templates', d.templateId);
    if (!(await UI.confirm('依新日期重排期限', `會依活動日期 ${esc(d.date)} 重新排每件工作的期限（已勾完成的保留）。`))) return;
    const fresh = EOS.makeTasks(d.date, t ? t.lead : 30);
    d.tasks.forEach((x) => { const f = fresh.find((y) => y.title === x.title && y.phase === x.phase); if (f) x.due = f.due; });
    d.tasks.sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : a.phase - b.phase));
    UI.dirty(); UI.render();
  };

  function tabPhotos(ev, ro) {
    const canUp = S.can('events', 2) || S.can('gallery', 2);
    const list = ev.photos || [];
    const c = EOS.consentOf(ev.consent);
    const pub = list.filter((p) => EOS.photoPublic(ev, p)).length;
    return `<section class="card"><h3>照片 <small class="muted">（佈置照、活動照、參考圖、場勘照，會自動放進照片牆）</small></h3>
      <div class="consent" style="--c:${c.color}"><div class="grid2">${consentField(ev, ro)}<p class="small">${{
    '': '還沒問客人：照片只給同事看，不會出現在「可以給客人看」的照片牆和方案頁。簽約時記得問。',
    public: '客人同意公開：這場的照片都可以給其他客人看、放在方案頁當風格參考。',
    noface: '可以公開但不能拍到臉：佈置照、參考圖、場勘照可以公開；「活動」照片（可能有人）不公開。',
    private: '不公開：照片只給這位客人自己和同事看，不放照片牆、不給其他客人。',
  }[c.k]}${list.length ? `<br><b>這場可以公開 ${pub}／${list.length} 張</b>` : ''}</p></div></div>
      ${canUp ? `<div class="upload"><label class="btn primary">上傳照片<input type="file" id="photoIn" accept="image/*" multiple hidden></label>
        <select id="photoKind">${EOS.PHOTO_KINDS.map((k) => `<option>${k}</option>`).join('')}</select><span class="muted small">可以一次選很多張，手機會自動縮小再上傳</span></div>` : ''}
      ${list.length ? `<div class="photos">${list.map((p, i) => `<figure class="${EOS.photoPublic(ev, p) ? '' : 'priv'}">${UI.img(p.url, p.cap)}${EOS.photoPublic(ev, p) ? '' : '<span class="lock" title="不公開">不公開</span>'}<figcaption>
        ${UI.field({
    f: `photos.${i}.cap`, v: p.cap, ro, label: '', ph: '說明',
  })}${UI.field({
    f: `photos.${i}.kind`, v: p.kind, t: 'select', opts: EOS.PHOTO_KINDS, ro, label: '',
  })}${ro ? '' : `<button class="icon" data-act="del" data-path="photos" data-i="${i}" title="刪除">✕</button>`}</figcaption></figure>`).join('')}</div>` : UI.empty('還沒有照片')}</section>`;
  }
  document.addEventListener('change', async (e) => {
    if (e.target.id !== 'photoIn' || !UI.draft) return;
    const files = [...e.target.files].slice(0, 30);
    const kind = (document.getElementById('photoKind') || {}).value || '活動';
    const key = UI.draft.key;
    UI.toast(`上傳中…（${files.length} 張）`);
    let ok = 0;
    for (const f of files) { // eslint-disable-line no-restricted-syntax -- 一張一張傳，手機才不會卡
      try {
        const url = await S.uploadPhoto(f); // eslint-disable-line no-await-in-loop
        if (!UI.draft || UI.draft.key !== key) break;
        UI.draft.rec.photos = UI.draft.rec.photos || [];
        UI.draft.rec.photos.push({
          id: EOS.uid('p'), url, cap: f.name.replace(/\.[^.]+$/, '').slice(0, 40), kind, at: EOS.today(), by: S.me.id,
        });
        ok += 1;
      } catch (ex) { UI.toast(ex.message, 'err'); }
    }
    if (ok) { UI.dirty(); await UI.saveDraft(); UI.toast(`已上傳 ${ok} 張照片`); }
  });

  UI.acts.delEvent = async () => {
    const d = UI.draft.rec;
    if (!(await UI.confirm('刪除活動', `確定要刪除「${esc(d.title)}」？刪除後找不回來（照片也會從照片牆消失）。`, '刪除', true))) return;
    await S.remove('events', d.id);
    UI.draft = null;
    UI.toast('已刪除');
    UI.go('#/events');
  };
  UI.acts.dupEvent = async () => {
    const d = JSON.parse(JSON.stringify(UI.draft.rec));
    const copy = {
      ...d, id: EOS.uid('e'), title: `${d.title}（複製）`, status: 'inquiry', photos: [], stockDone: false, rev: undefined, demo: undefined,
    };
    copy.tasks = EOS.makeTasks(copy.date, (S.get('templates', d.templateId) || {}).lead || 30);
    copy.supplies = (copy.supplies || []).map((l) => ({ ...l, packed: false, back: false }));
    copy.crew = (copy.crew || []).map((c) => ({ ...c, status: '洽詢中' }));
    if (copy.fin) { copy.fin.pays = []; copy.fin.supplyCosts = {}; }
    UI.draft = null;
    const saved = await S.save('events', copy);
    UI.toast('已複製，記得改日期');
    UI.go(`#/event/${saved.id}`);
  };

  /* ---------- 複製到 LINE 交接群組 ---------- */
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* 舊瀏覽器改用選取複製 */ }
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  }
  UI.copyText = copyText;
  UI.acts.lineCopy = () => {
    const ev = UI.draft && UI.draft.col === 'events' ? UI.draft.rec : null;
    if (!ev) return;
    const parts = { supplies: false };
    const build = () => EOS.handoverText(ev, S.db, parts);
    const { form } = UI.modal('複製到 LINE 交接群組', `<p class="muted small">需求單、流程、廠商整理成一段文字，貼到店裡的 LINE 群組；不含任何金額。下面的文字可以直接改。</p>
      <div class="multi">${EOS.HANDOVER_PARTS.map(([k, l]) => `<label class="pill"><input type="checkbox" data-part="${k}"${k !== 'supplies' ? ' checked' : ''}><span>${l}</span></label>`).join('')}</div>
      <textarea name="txt" rows="14" class="mono">${esc(build())}</textarea>
      <p class="row-actions"><a class="btn line" data-line-share target="_blank" rel="noopener" href="${esc(EOS.lineShareUrl(build()))}">用 LINE 傳送</a><span class="muted small">手機會打開 LINE 讓你選群組</span></p>${UI.draft.dirty ? '<p class="note small">這場活動有修改還沒儲存；文字用的是畫面上目前的內容。</p>' : ''}`, {
      ok: '複製文字',
      wide: true,
      onSubmit: async (f) => {
        if (!(await copyText(f.txt))) throw new Error('這個瀏覽器不能自動複製，請長按文字框全選後複製');
        UI.toast('已複製，到 LINE 群組貼上就好');
      },
    });
    const ta = form.querySelector('textarea');
    const share = form.querySelector('[data-line-share]');
    const sync = () => { share.href = EOS.lineShareUrl(ta.value); };
    ta.addEventListener('input', sync);
    form.querySelectorAll('[data-part]').forEach((cb) => cb.addEventListener('change', () => {
      parts[cb.dataset.part] = cb.checked; ta.value = build(); sync();
    }));
  };

  /* ---------- 給客人的方案頁 ---------- */
  UI.acts.planLink = () => {
    const ev = UI.draft && UI.draft.col === 'events' ? UI.draft.rec : null;
    if (!ev) return;
    const money = S.money() && !!ev.fin;
    const own = (ev.photos || []).filter((p) => EOS.photoRef(p.url) && EOS.photoPublic(ev, p));
    const wall = [];
    S.list('events').filter((e) => e.id !== ev.id && e.type === ev.type).forEach((e) => (e.photos || []).forEach((p) => { if (EOS.photoRef(p.url) && p.kind === '佈置' && EOS.photoPublic(e, p)) wall.push(p); }));
    const pm = S.get('staff', ev.pmId);
    const settings = S.db.settings || {};
    const photoNote = own.length + wall.length ? `這場可以公開的 ${own.length} 張，加上同類型活動可以公開的佈置照 ${wall.length} 張（最多放 12 張）` : '沒有可以放的照片：照片要先接上資料庫（存在雲端）、而且客人同意公開，才能給別人看';
    UI.modal('給客人的方案頁', `<p class="muted small">產生一個連結傳給客人（建議付訂金後傳）：方案內容、活動前要一起確認的事、當天流程。內容存在連結裡，客人不用登入，也看不到其他活動。資料改了要重新產生一次。</p>
      <div class="grid2">${money ? UI.mf('prices', '顯示價格與付款', { t: 'check', v: true }) : ''}${UI.mf('rundown', '附上當天流程', { t: 'check', v: true })}
      ${UI.mf('form', '附上「我們記下的需求」讓客人核對', { t: 'check', v: true })}${UI.mf('photos', `附上風格參考照片（${own.length + wall.length} 張可以用）`, { t: 'check', v: own.length + wall.length > 0 })}
      <div class="full"><small class="muted">${esc(photoNote)}</small></div>
      ${money ? UI.mf('payNote', '尾款怎麼付', { v: EOS.payRule(settings).balanceNote, ph: '例如：活動當天付清（現金或刷卡）' }) : ''}${UI.mf('phone', '給客人的聯絡電話', { v: (pm && pm.phone) || settings.phone || '' })}
      <div class="full">${UI.mf('note', '想對客人說的話', { t: 'textarea', v: '有任何想調整的地方，直接在 LINE 告訴我們就好。' })}</div></div>`, {
      ok: '產生連結',
      wide: true,
      onSubmit: async (f) => {
        const photos = f.photos ? [...own, ...wall].slice(0, 12).map((p) => ({ url: p.url, cap: p.cap })) : [];
        const data = EOS.planData(ev, S.db, {
          prices: money && f.prices, rundown: f.rundown, form: f.form, photos, note: f.note, phone: f.phone, payNote: f.payNote,
        });
        const url = `${location.origin}${location.pathname.replace(/[^/]*$/, '')}plan/#d=${await EOS.planEncode(data)}`;
        const msg = `${ev.title} 的方案內容和活動前時程整理在這裡：\n${url}`;
        setTimeout(() => showPlanLink(url, msg), 0);
      },
    });
  };
  function showPlanLink(url, msg) {
    const { form } = UI.modal('方案頁連結', `<p>連結已經產生，傳給客人就好。</p>${url.length > 4500 ? '<p class="note warn small">這個連結很長，LINE 可能傳不完整。可以回上一步少附一些照片或需求。</p>' : ''}
      <input name="url" value="${esc(url)}" readonly class="mono" onfocus="this.select()">
      <p class="row-actions"><a class="btn" href="${esc(url)}" target="_blank" rel="noopener">先預覽</a><a class="btn line" target="_blank" rel="noopener" href="${esc(EOS.lineShareUrl(msg))}">用 LINE 傳給客人</a></p>`, {
      ok: '複製連結',
      cancel: '關閉',
      onSubmit: async () => {
        if (!(await copyText(url))) throw new Error('這個瀏覽器不能自動複製，請長按連結全選後複製');
        UI.toast('已複製連結');
      },
    });
    return form;
  }

  /* ---------- 列印工作單 ---------- */
  UI.views.print = (id) => {
    const ev = S.get('events', id);
    if (!ev) return UI.empty('找不到這場活動');
    const def = ev.formDef && ev.formDef.length ? ev.formDef : EOS.BASE_FORM;
    const team = [ev.pmId, ...(ev.staffIds || [])].filter((x, i, a) => x && a.indexOf(x) === i).map((sid) => S.get('staff', sid)).filter(Boolean);
    UI.after = () => document.body.classList.add('printing');
    return `<div class="printdoc"><p class="noprint"><button class="primary" data-act="print">列印／存成 PDF</button> <a href="#/event/${esc(ev.id)}">← 回活動</a></p>
      <h1>${esc(ev.title)}</h1><p>${esc(dateW(ev.date))} ${esc(ev.start || '')}${ev.end ? `–${esc(ev.end)}` : ''}｜${esc(ev.venue || '')} ${esc(ev.address || '')}｜${esc(ev.type)}｜大人 ${EOS.num(ev.adults)}、小孩 ${EOS.num(ev.kids)}｜客戶：${esc(UI.clientName(ev.clientId) || (ev.form && ev.form.contact) || '')} ${esc((ev.form && ev.form.phone) || '')}</p>
      <p>PM：${esc(UI.staffName(ev.pmId))}｜工作人員：${team.map((s) => `${esc(s.name)} ${esc(s.phone || '')}`).join('、')}｜照片：${esc(EOS.consentOf(ev.consent).name)}</p>
      <h2>需求單</h2><table class="tbl">${def.map((fd) => `<tr><th>${esc(fd.label)}</th><td>${esc(UI.formValue((ev.form || {})[fd.k]))}</td></tr>`).join('')}
      <tr><th>設備與服務</th><td>${esc(EOS.needsText(ev) || '—')}</td></tr></table>
      <h2>流程表</h2><table class="tbl"><tr><th>時間</th><th>內容</th><th>負責</th><th>備註</th></tr>${(ev.rundown || []).map((r) => `<tr><td>${esc(r.t)}</td><td>${esc(r.what)}</td><td>${esc(r.who)}</td><td>${esc(r.note)}</td></tr>`).join('')}</table>
      <h2>廠商</h2><table class="tbl"><tr><th>服務</th><th>廠商</th><th>電話</th><th>狀態</th><th>備註</th></tr>${(ev.crew || []).map((c) => { const v = S.get('vendors', c.vendorId) || {}; return `<tr><td>${esc(c.role)}</td><td>${esc(v.name || '')}</td><td>${esc(v.phone || '')}</td><td>${esc(c.status)}</td><td>${esc(c.note)}</td></tr>`; }).join('')}</table>
      <h2>物資打包清單</h2><table class="tbl"><tr><th>☐</th><th>物資</th><th>數量</th><th>類型</th><th>歸還</th></tr>${(ev.supplies || []).map((l) => { const s = UI.supply(l.sid) || {}; return `<tr><td>${l.packed ? '☑' : '☐'}</td><td>${esc(s.name || '')}</td><td>${EOS.num(l.qty)} ${esc(s.unit || '')}</td><td>${esc(s.kind || '')}</td><td>${s.kind === '重複使用' ? '☐' : ''}</td></tr>`; }).join('')}</table>
      ${ev.notes ? `<h2>備註</h2><p>${esc(ev.notes)}</p>` : ''}</div>`;
  };
  window.addEventListener('hashchange', () => { if (!/^#\/print\//.test(location.hash)) document.body.classList.remove('printing'); });
}(typeof globalThis !== 'undefined' ? globalThis : this));
