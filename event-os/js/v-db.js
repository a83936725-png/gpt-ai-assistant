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
    const today = EOS.today();
    const follow = S.list('clients').filter((c) => c.next && c.next <= today).length;
    return `<div class="page-head"><div><h2>客戶</h2><p class="muted">每位客戶辦過什麼活動、花了多少、幫我們賺了多少</p></div>
      <div class="actions">${S.can('clients', 2) ? '<button class="primary" data-act="newClient">＋ 新增客戶</button>' : ''}<button class="ghost" data-act="clientCsv">匯出 CSV</button></div></div>
      <section class="kpis">${UI.kpi('客戶數', `${S.list('clients').length} 位`)}${UI.kpi('回頭客', `${repeat} 位`, '辦過 2 場以上')}${UI.kpi('今天要跟進', `${follow} 位`, '聯絡紀錄設的下次跟進', follow ? 'bad' : '')}
      ${money ? `${UI.kpi('客戶總消費', nt(EOS.sum(all, (s) => s.spend)))}${UI.kpi('未收款', nt(EOS.sum(all, (s) => s.unpaid)))}` : ''}</section>
      <div class="filters">${searchBox('clients', '搜尋名字、電話、來源')}</div>
      ${rows.length ? `<div class="table-wrap"><table class="tbl click"><thead><tr><th>客戶</th><th>聯絡人／電話</th><th>來源</th><th class="r">場次</th>${money ? '<th class="r">總消費</th><th class="r">幫我們賺</th>' : ''}<th>最近一場</th></tr></thead><tbody>
      ${rows.map(({ c, st }) => `<tr data-go="#/client/${esc(c.id)}"><td><b>${esc(c.name)}</b>${UI.demoTag(c)}<br><small class="muted">${esc(c.kind || '')}</small>${followChip(c)}</td><td>${esc(c.contact || '')}<br><small>${esc(c.phone || '')}</small></td><td>${esc(c.source || '')}</td>
        <td class="r">${st.count}</td>${money ? `<td class="r"><b>${nt(st.spend)}</b>${st.unpaid ? `<br><small class="late">未收 ${nt(st.unpaid)}</small>` : ''}</td><td class="r">${nt(st.profit)}</td>` : ''}<td>${esc(UI.md(st.last))}</td></tr>`).join('')}
      </tbody></table></div>` : UI.empty('還沒有客戶')}`;
  };
  // 下次跟進：三天內或已經過了才標出來
  const followChip = (c) => {
    if (!c.next || c.next > EOS.addDays(EOS.today(), 3)) return '';
    return ` ${UI.chip(`${c.next < EOS.today() ? '跟進逾期' : '要跟進'} ${UI.md(c.next)}`, c.next <= EOS.today() ? '#A8342F' : '#A57F2C', 'solid')}`;
  };
  const clientFields = (c, ro) => `<div class="grid3">${UI.ff(c, 'name', '客戶名稱', { ro, req: true })}${UI.ff(c, 'kind', '類型', { t: 'select', opts: ['個人', '企業', '團體'], ro })}${UI.ff(c, 'source', '從哪裡來', { t: 'select', opts: EOS.SOURCES, ro })}
    ${UI.ff(c, 'srcNote', '來源注記（誰介紹、哪篇貼文）', { ro, w: 'span2' })}${UI.ff(c, 'contact', '聯絡人', { ro })}${UI.ff(c, 'phone', '電話', { t: 'tel', ro })}${UI.ff(c, 'line', 'LINE', { ro })}
    ${UI.ff(c, 'email', 'Email', { t: 'email', ro })}${UI.ff(c, 'taxId', '統一編號', { ro })}${UI.ff(c, 'address', '地址', { ro })}
    <div class="full">${UI.ff(c, 'note', '備註（家庭成員、喜好、注意事項）', { t: 'textarea', ro })}</div>
    <div class="full">${UI.ff(c, 'noRepeat', '不要提醒回購（客人說不用再聯絡、或不適合再推活動）', { t: 'check', ro })}</div></div>`;
  // 新增客戶：基本資料、從哪裡來、想辦什麼活動、要的設備與服務，可以順便開一筆「洽詢中」的活動
  UI.acts.newClient = () => {
    const canEv = S.can('events', 2);
    const tpls = S.list('templates');
    UI.modal('新增客戶', `<h4 class="mh">基本資料</h4><div class="grid2">${UI.mf('name', '客戶名稱', { req: true, ph: '例如：林小姐、好日子建設' })}${UI.mf('kind', '類型', { t: 'select', opts: ['個人', '企業', '團體'], v: '個人', noBlank: true })}
      ${UI.mf('contact', '聯絡人', { ph: '跟客戶名稱一樣可以不填' })}${UI.mf('phone', '電話', { t: 'tel' })}${UI.mf('line', 'LINE')}${UI.mf('email', 'Email', { t: 'email' })}</div>
      <h4 class="mh">從哪裡來</h4><div class="grid2">${UI.mf('source', '從哪裡知道我們', { t: 'select', opts: EOS.SOURCES })}${UI.mf('srcNote', '來源注記', { ph: '誰介紹的、哪篇貼文、哪一場展' })}</div>
      <h4 class="mh">想辦什麼活動</h4><div class="grid2">${UI.mf('wantType', '活動類型', { t: 'select', opts: EOS.TYPES.map((t) => t.k), ph: '還不確定' })}${UI.mf('wantDate', '預計日期', { t: 'date' })}
      ${UI.mf('wantAdults', '大人（約）', { t: 'number' })}${UI.mf('wantKids', '小孩（約）', { t: 'number' })}
      ${UI.mf('wantVenue', '地點', { ph: '本館／外場（寫地點）' })}${S.money() ? UI.mf('budget', '預算（元）', { t: 'number' }) : ''}</div>
      <h4 class="mh">要的設備與服務 <small class="muted">勾要的，旁邊寫數量、規格</small></h4>${UI.needsPick()}
      ${UI.mf('note', '備註', { t: 'textarea', ph: '其他要記的：風格、忌諱、要注意的事' })}
      ${canEv ? UI.mf('mkEvent', '同時開一筆「洽詢中」的活動（選了活動類型才會開；會出現在活動列表、行事曆，需求和設備一起帶過去）', { t: 'check', v: true }) : ''}`, {
      ok: '新增',
      wide: true,
      onSubmit: async (f) => {
        UI.need(f.name, '請填客戶名稱');
        if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) throw new Error('Email 的格式不對');
        const rec = {
          id: EOS.uid('c'), name: f.name, kind: f.kind, contact: f.contact || f.name, phone: f.phone, line: f.line, email: f.email, source: f.source, srcNote: f.srcNote,
          wantType: f.wantType, wantDate: f.wantDate, wantAdults: f.wantAdults, wantKids: f.wantKids, wantVenue: f.wantVenue, note: f.note, ...UI.needsFrom(f),
        };
        if (S.money() && f.budget !== '') rec.fin = { budget: EOS.num(f.budget) }; // 預算放在 fin：看不到金額的角色看不到
        const c = await S.save('clients', rec);
        if (canEv && f.mkEvent && f.wantType) {
          const tpl = tpls.find((t) => t.type === f.wantType);
          const ev = await UI.makeEvent({
            tplId: tpl ? tpl.id : '', type: f.wantType, title: `${f.name} ${f.wantType}`, date: f.wantDate || EOS.addDays(EOS.today(), 30), clientId: c.id, status: 'inquiry',
            venue: f.wantVenue || '本館', adults: f.wantAdults, kids: f.wantKids, notes: [f.wantDate ? '' : '日期還沒定（先排在 30 天後）', f.note].filter(Boolean).join('\n'),
          });
          UI.toast(`已新增客戶，也開了一筆洽詢中的活動「${ev.title}」`);
        } else UI.toast('已新增客戶');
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
    return `<div class="page-head"><div><p class="crumbs"><a href="#/clients">客戶</a> ›</p><h2>${esc(c.name)}</h2>${UI.srcFrom(c)}</div>
      <div class="actions">${S.can('events', 2) ? `<button class="primary" data-act="newEvent" data-client="${esc(id)}">＋ 幫他開新活動</button>` : ''}${S.can('calendar', 2) ? `<button data-act="newBooking" data-client="${esc(id)}">＋ 預約</button>` : ''}
        ${S.can('clients', 2) ? `<button data-act="clientLog" data-client="${esc(id)}">記一筆聯絡</button>` : ''}${S.can('gallery') ? `<button class="ghost" data-act="folioFor" data-client="${esc(id)}">做作品集給他</button>` : ''}</div></div>
      ${contactBar(c0)}
      <section class="kpis">${UI.kpi('辦過', `${st.count} 場`, st.last ? `最近 ${UI.md(st.last)}` : '')}${money ? `${UI.kpi('總消費', nt(st.spend), st.count ? `平均每場 ${nt(st.spend / st.count)}` : '')}${UI.kpi('幫我們賺', nt(st.profit), st.spend ? `毛利率 ${pct(st.profit / st.spend)}` : '')}${UI.kpi('未收款', nt(st.unpaid))}` : ''}</section>
      ${clientWork(c0, st)}
      <section class="card"><h3>想辦的活動與需求 <small class="muted">（「＋ 幫他開新活動」會帶入這些）</small></h3><div class="grid3">
        ${UI.ff(c, 'wantType', '活動類型', { t: 'select', opts: EOS.TYPES.map((t) => t.k), ph: '還不確定', ro })}${UI.ff(c, 'wantDate', '預計日期', { t: 'date', ro })}${UI.ff(c, 'wantVenue', '地點', { ro, ph: '本館／外場' })}
        ${UI.ff(c, 'wantAdults', '大人（約）', { t: 'number', ro })}${UI.ff(c, 'wantKids', '小孩（約）', { t: 'number', ro })}${money ? UI.ff(c, 'fin.budget', '預算（元）', { t: 'number', ro }) : ''}</div>
        <h4>要的設備與服務</h4>${UI.needsField(c, ro)}${saveBtn(ro)}</section>
      <section class="card"><h3>客戶資料</h3>${clientFields(c, ro)}${saveBtn(ro)}
      ${ro || !S.canDelete('clients') ? '' : '<p class="row-actions"><button class="danger ghost" data-act="delClient">刪除客戶</button></p>'}</section>
      <section class="card"><h3>活動紀錄</h3>${st.events.length ? `<div class="table-wrap"><table class="tbl click"><thead><tr><th>日期</th><th>活動</th><th>狀態</th>${money ? '<th class="r">花了</th><th class="r">我們賺</th>' : ''}</tr></thead><tbody>
        ${st.events.map((e) => { const m = money ? EOS.money(e, S.db) : null; return `<tr data-go="#/event/${esc(e.id)}"><td>${esc(dateW(e.date))}</td><td>${esc(e.title)} ${UI.typeChip(e.type)}</td><td>${UI.statusChip(e.status)}</td>${m ? `<td class="r">${nt(m.revenue)}</td><td class="r">${nt(m.profit)}</td>` : ''}</tr>`; }).join('')}
      </tbody></table></div>` : UI.empty('還沒有活動')}</section>`;
  };
  // 名字下面：打電話、加 LINE、下次跟進
  function contactBar(c) {
    const tel = String(c.phone || '').replace(/[^\d+]/g, '');
    const line = String(c.line || '').trim();
    const bits = [
      tel ? `<a class="btn small ghost" href="tel:${esc(tel)}">打電話 ${esc(c.phone)}</a>` : '',
      line && /^[\w.@-]{2,40}$/.test(line) ? `<a class="btn small ghost" href="https://line.me/ti/p/~${encodeURIComponent(line)}" target="_blank" rel="noopener">加 LINE（${esc(line)}）</a>` : (line ? `<span class="muted small">LINE：${esc(line)}</span>` : ''),
      c.next ? `${UI.chip(`下次跟進 ${UI.md(c.next)}`, c.next <= EOS.today() ? '#A8342F' : '#2F6E7A', 'solid')}` : '',
    ].filter(Boolean);
    return bits.length ? `<p class="contactbar">${bits.join('')}</p>` : '';
  }
  // 客戶頁的工作區：預約、問卷、聯絡紀錄
  function clientWork(c, st) {
    const today = EOS.today();
    const out = [];
    if (S.can('calendar')) {
      const mine = S.list('schedule').filter((x) => x.clientId === c.id).sort((a, b) => (`${a.date} ${a.time || ''}` < `${b.date} ${b.time || ''}` ? -1 : 1));
      const next = mine.filter((x) => x.date >= today && EOS.liveBooking(x));
      const past = mine.filter((x) => !next.includes(x)).reverse().slice(0, 5);
      const list = [...next, ...past];
      out.push(`<section class="card"><h3>預約 <small class="muted">${next.length ? `接下來 ${next.length} 筆` : '沒有接下來的預約'}</small><a class="more" href="#/bookings">預約排程 →</a></h3>
        ${list.length && UI.bookingRows ? UI.bookingRows(list, S.can('calendar', 2)) : '<p class="muted">還沒有預約。</p>'}</section>`);
    }
    const evs = st.events.filter((e) => !['cancel', 'closed'].includes(e.status));
    if (S.can('events') && evs.length) {
      out.push(`<section class="card"><h3>問卷 <small class="muted">進行中的活動需求單</small><a class="more" href="#/forms">全部問卷 →</a></h3><ul class="plain qlist">${evs.map((e) => {
        const p = EOS.formProgress(e);
        return `<li><a href="#" data-act="openForm" data-id="${esc(e.id)}"><b>${esc(e.title)}</b></a> <small class="muted">${esc(UI.md(e.date))}</small>
          <span class="qprog">${UI.bar(p.pct, p.pct === 100 ? '#4E7254' : '#C29A3C')}<small>${p.filled}/${p.total} 題</small></span>
          ${e.formBy === 'client' ? UI.chip(`客人填好了 ${UI.stamp(e.formAt)}`, '#4E7254', 'solid') : e.qk ? UI.chip('連結已傳', '#2F6E7A') : ''}
          ${S.can('events', 2) && S.mode === 'cloud' ? `<button class="ghost small" data-act="formLink" data-id="${esc(e.id)}">傳問卷給他</button>` : ''}</li>`;
      }).join('')}</ul></section>`);
    }
    if (UI.surveyClient) out.push(UI.surveyClient(c));
    const rp = UI.repeatFor ? UI.repeatFor(c.id) : [];
    if (rp.length) {
      out.push(`<section class="card"><h3>回購提醒 <a class="more" href="#/repeat">全部 →</a></h3><ul class="plain qlist">${rp.map((it) => `<li>${UI.chip(EOS.REPEAT_KINDS[it.kind].name, EOS.REPEAT_KINDS[it.kind].color)} <b>${esc(it.title)}</b>
        <small class="muted">${esc(UI.md(it.due))}</small>${it.done ? UI.chip(`${UI.md(it.done.d)} 聯絡過`, '#4E7254', 'solid') : ''}<button class="ghost small" data-act="repeatMsg" data-key="${esc(it.key)}">LINE 訊息</button></li>`).join('')}</ul></section>`);
    }
    const log = (c.log || []).slice().sort((a, b) => (b.d || '').localeCompare(a.d || '') || (b.at || 0) - (a.at || 0));
    const canLog = S.can('clients', 2);
    out.push(`<section class="card"><h3>聯絡紀錄 <small class="muted">${log.length} 筆</small>${canLog ? `<button class="ghost small more" data-act="clientLog" data-client="${esc(c.id)}">＋ 記一筆</button>` : ''}</h3>
      ${log.length ? `<ul class="timeline">${log.slice(0, 30).map((x) => `<li><time>${esc(UI.md(x.d))}</time><div>${UI.chip(x.how || '其他', '#2E4C6D')} ${esc(x.note || '')}
        <small class="muted">${esc(UI.staffName(x.by) || '')}${x.next ? `・下次跟進 ${esc(UI.md(x.next))}` : ''}</small></div>${canLog ? `<button class="icon" data-act="clientLogDel" data-client="${esc(c.id)}" data-id="${esc(x.id)}" title="刪掉這筆" aria-label="刪掉這筆">✕</button>` : ''}</li>`).join('')}</ul>`
    : '<p class="muted">還沒有聯絡紀錄。打過電話、回過 LINE、來店聊過，都可以記一筆，順便設下次什麼時候跟進。</p>'}</section>`);
    return out.join('');
  }
  const LOG_HOW = ['電話', 'LINE', '來店', 'Email', '其他'];
  // 改聯絡紀錄前：客戶資料有還沒存的修改就先存
  const clientNow = (id) => {
    if (UI.draft && UI.draft.key === `clients:${id}` && UI.draft.dirty) throw new Error('客戶資料有還沒儲存的修改，請先按「儲存」');
    const c = S.get('clients', id);
    if (!c) throw new Error('找不到這位客戶');
    return c;
  };
  UI.acts.clientLog = (el) => {
    const c = clientNow(el.dataset.client);
    const pre = el.dataset || {};
    UI.modal(`聯絡紀錄：${c.name}`, `<div class="grid2">${UI.mf('d', '日期', { t: 'date', v: EOS.today(), req: true })}${UI.mf('how', '怎麼聯絡', {
      t: 'select', v: LOG_HOW.includes(pre.how) ? pre.how : '電話', opts: LOG_HOW, noBlank: true,
    })}
      <div class="full">${UI.mf('note', '聊了什麼', { t: 'textarea', v: pre.note || '', ph: '例如：想訂 3 月週末抓周，預算 2 萬，等老公確認日期' })}</div>
      ${UI.mf('next', '下次什麼時候跟進（可以空著）', { t: 'date', v: c.next && c.next >= EOS.today() ? c.next : '' })}</div>`, {
      ok: '記下來',
      onSubmit: async (f) => {
        UI.need(f.d, '請選日期');
        UI.need(f.note, '請寫一下聊了什麼');
        const cur = clientNow(c.id);
        const entry = {
          id: EOS.uid('lg'), d: f.d, how: f.how, note: f.note, next: f.next || '', by: S.me.id, at: Date.now(),
        };
        await S.save('clients', { ...cur, log: [entry, ...(cur.log || [])].slice(0, 200), next: f.next || '' });
        UI.toast(f.next ? `已記下，${UI.md(f.next)} 提醒跟進` : '已記下');
      },
    });
  };
  UI.acts.clientLogDel = async (el) => {
    const c = clientNow(el.dataset.client);
    if (!(await UI.confirm('刪掉這筆聯絡紀錄', '確定要刪掉嗎？', '刪掉', true))) return;
    const cur = clientNow(c.id);
    const log = (cur.log || []).filter((x) => x.id !== el.dataset.id);
    const latest = log.slice().sort((a, b) => (b.d || '').localeCompare(a.d || '') || (b.at || 0) - (a.at || 0))[0];
    await S.save('clients', { ...cur, log, next: latest ? latest.next || '' : '' });
    UI.toast('已刪掉');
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
      .sort((a, b) => EOS.VENDOR_CATS.findIndex((c) => c.k === a.cat) - EOS.VENDOR_CATS.findIndex((c) => c.k === b.cat) || EOS.vendorRating(S.db, b) - EOS.vendorRating(S.db, a));
    const refs = EOS.PRICE_REF.filter((r) => !c0 || r.cat === c0.k);
    return `<div class="page-head"><div><h2>外部資源庫</h2><p class="muted">12 類合作廠商，目標 ${target} 組。每個重要類別至少 2 家能互相替代，才不會被單一廠商綁住。</p></div>
      <div class="actions">${S.can('vendors', 2) ? `<button class="primary" data-act="newVendor" data-cat="${esc(cat || '')}">＋ 新增廠商</button>` : ''}<button class="ghost" data-act="vendorCsv">匯出 CSV</button></div></div>
      <section class="card"><h3>建置進度 ${total}/${target}</h3>${UI.bar((total / target) * 100)}
      <div class="covgrid">${cov.map((c) => `<a href="#/vendors/${c.k === cat ? '' : c.k}" class="cov${c.k === cat ? ' on' : ''}${c.ok ? ' ok' : ''}">
        <span class="ic">${UI.seal(c.mark)}</span><b>${esc(c.name)}</b><small>${esc(c.who)}</small>${UI.bar(c.pct, c.ok ? '#4E7254' : c.backup ? '#C29A3C' : '#B9533A')}
        <span class="cnt">${c.count}/${c.target} ${esc(c.unit)}</span><span class="flag">${c.ok ? '✓ 達標' : c.backup ? '有備援' : '缺備援'}</span></a>`).join('')}</div></section>
      <div class="filters">${searchBox('vendors', '搜尋廠商、地區')}${c0 ? `<span class="chip solid" style="--c:#2E4C6D">${esc(c0.name)}</span> <a href="#/vendors">看全部</a>` : ''}</div>
      ${list.length ? `<div class="table-wrap"><table class="tbl click"><thead><tr><th>廠商</th><th>類別</th><th>服務區域</th>${money ? '<th class="r">合作價（成本）</th><th class="r">對外售價</th><th class="r">我們賺</th>' : ''}<th>評分</th><th class="r">合作</th><th>付款</th></tr></thead><tbody>
      ${list.map((v) => { const f = v.fin || {}; return `<tr data-go="#/vendor/${esc(v.id)}" class="${v.active === false ? 'off' : ''}"><td><b>${esc(v.name)}</b>${UI.demoTag(v)}${v.backupId ? `<br><small class="muted">備援：${esc(UI.vendorName(v.backupId))}</small>` : ''}</td><td class="nowrap">${esc(EOS.vcat(v.cat).name)}</td><td>${esc(v.area || '')}</td>
        ${money ? `<td class="r">${nt(f.cost)}<small>${esc(f.unit ? `／${f.unit.replace('每', '')}` : '')}</small></td><td class="r">${f.price ? nt(f.price) : '—'}</td><td class="r">${f.price ? nt(EOS.num(f.price) - EOS.num(f.cost)) : '—'}</td>` : ''}
        <td class="stars">${vendorStars(v)}</td><td class="r">${EOS.vendorUses(S.db, v.id)} 次</td><td><small>${esc(v.payTerms || '')}</small></td></tr>`; }).join('')}
      </tbody></table></div>` : UI.empty(c0 ? `「${esc(c0.name)}」還沒有廠商` : '還沒有廠商')}
      ${!c0 && UI.vendorTrack ? UI.vendorTrack() : ''}
      <section class="card"><h3>外包費用參考${c0 ? `（${esc(c0.name)}）` : ''} <small class="muted">單次預估，非正式報價，談價時參考</small></h3>
      ${refs.length ? `<table class="tbl"><tbody>${refs.map((r) => `<tr><td>${esc(r.item)}</td><td class="r">${esc(r.range)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">這一類還沒有參考價</p>'}
      <p class="muted small">每家廠商要記：合作價格、對外售價、作品集、服務區域、付款方式、取消條款、備援廠商。</p></section>`;
  };
  // 列表的評分：有活動評分就用平均（滑過去看幾場），沒有就用印象分數；要注意的加紅字
  function vendorStars(v) {
    const s = EOS.vendorScore(S.db, v.id);
    const n = s.n ? s.avg : EOS.num(v.rating);
    return `<span title="${s.n ? `${s.n} 場活動評分平均 ${s.avg}` : '還沒有活動評分（印象分數）'}">${UI.stars(Math.round(n))}${s.n ? `<small> ${s.avg}</small>` : ''}</span>${s.warn ? `<br>${UI.chip(s.warn, '#A8342F')}` : ''}`;
  }
  UI.acts.newVendor = (el) => {
    UI.modal('新增廠商', `<div class="grid2">${UI.mf('name', '廠商名稱', { req: true })}${UI.mf('cat', '類別', { t: 'select', v: el.dataset.cat || 'photo', noBlank: true, opts: EOS.VENDOR_CATS.map((c) => ({ v: c.k, l: `${c.name}（${c.who}）` })) })}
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
    return `<div class="page-head"><div><p class="crumbs"><a href="#/vendors">外部資源庫</a> › <a href="#/vendors/${esc(v.cat)}">${esc(EOS.vcat(v.cat).name)}</a> ›</p><h2>${esc(v.name)}</h2>${UI.srcFrom(v)}<p class="vhead">${UI.vendorHead ? UI.vendorHead(v0) : `<span class="stars">${UI.stars(v.rating)}</span>　合作 ${evs.length} 次`}</p></div></div>
      <section class="card"><h3>廠商資料</h3><div class="grid3">
        ${UI.ff(v, 'name', '廠商名稱', { ro, req: true })}${UI.ff(v, 'cat', '類別', { t: 'select', opts: EOS.VENDOR_CATS.map((c) => ({ v: c.k, l: c.name })), ro })}${UI.ff(v, 'rating', '印象分數（還沒有活動評分時用）', { t: 'select', opts: [5, 4, 3, 2, 1].map((n) => ({ v: n, l: `${'★'.repeat(n)} ${n}` })), ro })}
        ${UI.ff(v, 'contact', '聯絡人', { ro })}${UI.ff(v, 'phone', '電話', { t: 'tel', ro })}${UI.ff(v, 'line', 'LINE', { ro })}
        ${UI.ff(v, 'email', 'Email', { t: 'email', ro })}${UI.ff(v, 'area', '服務區域', { ro })}${UI.ff(v, 'portfolio', '作品集連結', { t: 'url', ro, hint: v.portfolio && /^https?:\/\//.test(v.portfolio) ? `<a href="${esc(v.portfolio)}" target="_blank" rel="noopener noreferrer">打開作品集 ↗</a>` : '' })}
        ${UI.ff(v, 'payTerms', '付款方式', { ro, ph: '訂金 30%、月結、當天現金…' })}${UI.ff(v, 'cancelTerms', '取消條款', { ro, w: 'span2' })}
        ${UI.ff(v, 'backupId', '備援廠商（同類別）', { t: 'select', opts: same, ro, ph: '（還沒有）' })}${UI.ff(v, 'active', '合作中', { t: 'check', ro })}
        <div class="full">${UI.ff(v, 'note', '備註（優缺點、合作心得）', { t: 'textarea', ro })}</div></div>
        ${money ? `<h3>價格</h3><div class="grid3">${UI.ff(v, 'fin.cost', '合作價格（成本）', { t: 'number', ro, rr: 1 })}${UI.ff(v, 'fin.price', '對外售價', { t: 'number', ro, rr: 1 })}${UI.ff(v, 'fin.unit', '計價單位', { t: 'select', opts: ['每場', '每小時', '每天', '每人', '每月'], ro })}</div>
        <p>我們每${esc(((v.fin || {}).unit || '每場').replace('每', ''))}賺 <b>${nt(EOS.num((v.fin || {}).price) - EOS.num((v.fin || {}).cost))}</b>${ref.length ? `　<span class="muted">市場參考：${ref.map((r) => `${esc(r.item)} ${esc(r.range)}`).join('；')}</span>` : ''}</p>` : ''}
        ${UI.vendorDealFields ? UI.vendorDealFields(v, ro) : ''}
        ${saveBtn(ro)}${ro || !S.canDelete('vendors') ? '' : '<p class="row-actions"><button class="danger ghost" data-act="delVendor">刪除廠商</button></p>'}</section>
      ${UI.vendorScoreCard ? UI.vendorScoreCard(v0) : ''}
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
    const ed = S.can('supplies', 2);
    const tabs = [['stock', '庫存'], ...(ed ? [['count', '快速盤點']] : []), ['use', '每月耗用'], ...(S.money() ? [['buy', '進貨紀錄']] : [])];
    if (!tabs.some(([k]) => k === tab)) tab = 'stock';
    const body = tab === 'use' ? supplyUse(m) : tab === 'buy' ? supplyBuy() : tab === 'count' ? supplyCount() : supplyStock();
    return `<div class="page-head"><div><h2>物資庫存</h2><p class="muted">文具、氣球、餐具、道具…每一樣有多少、放哪裡、每場用掉多少，細到原子筆</p></div>
      <div class="actions">${S.can('supplies', 2) ? '<button class="primary" data-act="newSupply">＋ 新增物資</button>' : ''}${ed && S.money() ? '<button data-act="buyReceipt">拍收據進貨</button><button data-act="buySupply">＋ 進貨</button>' : ''}</div></div>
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
    const state = n > st ? '<span class="chip solid" style="--c:#A8342F">不夠用</span>' : st < EOS.num(s.safety) ? '<span class="chip solid" style="--c:#A57F2C">要補貨</span>' : '<span class="chip" style="--c:#4E7254">足夠</span>';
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
      ${list.map((p) => { const s = UI.supply(p.sid) || {}; const u = EOS.num((p.fin || {}).unitCost); return `<tr><td>${esc(dateW(p.date))}</td><td>${esc(s.name || '（已刪除）')}${UI.demoTag(p)}</td><td class="r">${EOS.num(p.qty)} ${esc(s.unit || '')}</td><td class="r">${UI.ntu(u)}</td><td class="r">${nt(u * EOS.num(p.qty))}</td><td>${esc(p.from || '')}${p.receipt ? ` <button class="small ghost" data-act="lightbox" data-url="${esc(p.receipt)}" data-cap="${esc(`收據｜${p.from || ''} ${p.date}`)}">收據</button>` : ''}</td>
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
  /* ---------- 拍收據進貨：一張收據一次登記很多樣；有接資料庫＋AI 會自動讀出品項 ---------- */
  const supplyOpts = (sid) => `<option value="">（選物資）</option>${S.list('supplies').map((s) => `<option value="${esc(s.id)}"${s.id === sid ? ' selected' : ''}>${esc(`${s.cat}｜${s.name}`)}（${esc(s.unit)}）</option>`).join('')}`;
  const buyRow = (r = {}) => `<tr><td><select data-r="sid">${supplyOpts(r.sid)}</select>${r.name && !r.sid ? `<small class="muted">收據上寫「${esc(r.name)}」，對不到物資：請選一樣，或先新增物資</small>` : ''}</td>
    <td><input data-r="qty" type="number" step="any" inputmode="decimal" value="${esc(r.qty || '')}" placeholder="數量"></td>
    <td><input data-r="cost" type="number" step="any" inputmode="decimal" value="${esc(r.unitCost || '')}" placeholder="不填用原價"></td>
    <td><button type="button" class="icon" data-rdel title="刪掉這列">✕</button></td></tr>`;
  UI.acts.buyReceipt = () => {
    const ai = S.canScan();
    const { form } = UI.modal('拍收據進貨', `<div class="receipt"><label class="btn primary">拍收據／選照片<input type="file" accept="image/*" capture="environment" data-rcpt hidden></label>
        <span class="muted small" data-rmsg>${ai ? '拍好後 AI 會自動讀出品項、數量、單價，你再確認一下就好。' : (S.mode === 'local' ? '接上資料庫並登入以後，拍照就會自動讀出品項；現在先拍起來存檔，品項自己填。' : '還沒設定 AI，拍照會存檔，品項自己填。')}</span>
        <img data-rprev alt="" hidden></div>
      <div class="grid2">${UI.mf('from', '跟誰買', { ph: '大賣場、文具行、廠商名稱' })}${UI.mf('date', '日期', { t: 'date', v: EOS.today() })}</div>
      <div class="table-wrap"><table class="tbl edit"><thead><tr><th>物資</th><th>數量</th><th>單價（元）</th><th></th></tr></thead><tbody data-rows>${buyRow()}</tbody></table></div>
      <p class="row-actions"><button type="button" class="ghost small" data-radd>＋ 加一列</button></p>
      ${UI.mf('updatePrice', '把這次的單價存成物資的新單價', { t: 'check', v: false })}`, {
      ok: '全部進貨',
      wide: true,
      onSubmit: async (f, fm) => {
        const rows = [...fm.querySelectorAll('[data-rows] tr')].map((tr) => ({
          sid: tr.querySelector('[data-r="sid"]').value, qty: EOS.num(tr.querySelector('[data-r="qty"]').value), cost: tr.querySelector('[data-r="cost"]').value,
        })).filter((r) => r.sid || r.qty);
        if (!rows.length) throw new Error('至少要有一樣物資');
        if (rows.some((r) => !r.sid)) throw new Error('有一列還沒選物資');
        if (rows.some((r) => r.qty <= 0)) throw new Error('數量要大於 0');
        const file = (fm.querySelector('[data-rcpt]').files || [])[0];
        const receipt = file ? await S.uploadPhoto(file) : '';
        const date = f.date || EOS.today();
        const moves = [];
        for (const r of rows) { // eslint-disable-line no-restricted-syntax -- 一筆一筆存，失敗時知道停在哪
          const s = S.get('supplies', r.sid);
          const unitCost = r.cost === '' ? EOS.num((s.fin || {}).unitCost) : EOS.num(r.cost);
          await S.save('purchases', { // eslint-disable-line no-await-in-loop
            id: EOS.uid('pu'), date, sid: s.id, qty: r.qty, from: f.from, fin: { unitCost }, ...(receipt ? { receipt } : {}),
          });
          moves.push({ sid: s.id, delta: r.qty });
          if (f.updatePrice && r.cost !== '') { const fresh = S.get('supplies', s.id); await S.save('supplies', { ...fresh, fin: { ...(fresh.fin || {}), unitCost } }); } // eslint-disable-line no-await-in-loop
        }
        await S.stock(moves);
        UI.toast(`已進貨 ${rows.length} 樣`);
      },
    });
    const tbody = form.querySelector('[data-rows]');
    const msg = form.querySelector('[data-rmsg]');
    form.querySelector('[data-radd]').addEventListener('click', () => tbody.insertAdjacentHTML('beforeend', buyRow()));
    tbody.addEventListener('click', (e) => { if (e.target.closest('[data-rdel]')) { e.target.closest('tr').remove(); if (!tbody.children.length) tbody.insertAdjacentHTML('beforeend', buyRow()); } });
    form.querySelector('[data-rcpt]').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const prev = form.querySelector('[data-rprev]');
      prev.src = URL.createObjectURL(file); prev.hidden = false;
      if (!ai) { msg.textContent = '照片會跟這次進貨一起存，品項請自己填。'; return; }
      msg.textContent = 'AI 讀取中…（大約 10 秒）';
      try {
        const r = await S.scan(file, 'buy');
        if (!r.items.length) { msg.textContent = '讀不到品項，請自己填（照片還是會存）。'; return; }
        tbody.innerHTML = r.items.map(buyRow).join('');
        if (r.from && !form.elements.from.value) form.elements.from.value = r.from;
        if (r.date) form.elements.date.value = r.date;
        const miss = r.items.filter((x) => !x.sid).length;
        msg.textContent = `讀到 ${r.items.length} 樣${miss ? `，其中 ${miss} 樣對不到物資要自己選` : ''}。請核對數量和單價再按「全部進貨」。`;
      } catch (ex) { msg.textContent = `${ex.message}（照片還是會存，品項請自己填）`; }
    });
  };

  /* ---------- 快速盤點：一次盤很多樣；有接資料庫＋AI 可以拍架上照片幫忙數 ---------- */
  const CNT = {}; // 盤點表上填的數字（重畫時保留）
  const CNT_AI = new Set();
  const cntFilled = () => Object.keys(CNT).filter((id) => CNT[id] !== '' && S.get('supplies', id));
  const cntLabel = () => { const f = cntFilled(); return `更新庫存（${f.length} 樣，${f.filter((id) => EOS.num(CNT[id]) !== EOS.num(S.get('supplies', id).stock)).length} 樣有差）`; };
  const cntDiff = (v, s) => {
    if (v === '' || v === undefined) return '';
    const d = Math.round((EOS.num(v) - EOS.num(s.stock)) * 100) / 100;
    return d === 0 ? '<small class="muted">一樣</small>' : `<b class="${d < 0 ? 'late' : ''}">${d > 0 ? '+' : ''}${d}</b>`;
  };
  function supplyCount() {
    const list = S.list('supplies').filter((s) => (!Q.scat || s.cat === Q.scat) && hit('supplies', `${s.name} ${s.cat} ${s.place}`));
    const filled = cntFilled();
    const ai = S.canScan();
    return `<section class="card"><h3>快速盤點</h3><p class="muted small">到倉庫邊數邊填「實際數量」，只有填了的會更新；沒填的保持原樣。${ai ? '也可以拍架上的照片，讓 AI 先幫你數一遍，再自己核對。' : (S.mode === 'local' ? '接上資料庫並登入以後，可以拍架上照片讓 AI 先幫忙數。' : '')}</p>
      <p class="row-actions">${ai ? '<label class="btn">拍架上照片幫我數<input type="file" accept="image/*" capture="environment" data-cntimg hidden></label>' : ''}
        <button class="primary" data-act="countSave"${filled.length ? '' : ' disabled'}>${cntLabel()}</button><button class="ghost" data-act="countClear">清空重填</button><span class="muted small" data-cntmsg></span></p></section>
      <div class="filters">${searchBox('supplies', '搜尋物資、放置位置')}<select data-scat>${['', ...EOS.SUPPLY_CATS].map((c) => `<option value="${esc(c)}"${Q.scat === c ? ' selected' : ''}>${c || '全部類別'}</option>`).join('')}</select></div>
      <section class="card"><div class="table-wrap"><table class="tbl countsheet"><thead><tr><th>物資</th><th>放哪裡</th><th class="r">系統記錄</th><th>實際數量</th><th class="r">差</th></tr></thead><tbody>
      ${list.map((s) => {
    const v = CNT[s.id] === undefined ? '' : CNT[s.id];
    return `<tr class="${CNT_AI.has(s.id) ? 'ai' : ''}"><td><b>${esc(s.name)}</b> <small class="muted">${esc(s.cat)}</small></td><td><small>${esc(s.place || '')}</small></td><td class="r">${EOS.num(s.stock)} ${esc(s.unit)}</td>
      <td><input type="number" step="any" inputmode="decimal" data-cnt="${esc(s.id)}" value="${esc(v)}" placeholder="${EOS.num(s.stock)}" aria-label="${esc(s.name)} 實際數量"></td><td class="r">${cntDiff(v, s)}</td></tr>`;
  }).join('') || `<tr><td colspan="5">${UI.empty('沒有符合的物資')}</td></tr>`}</tbody></table></div></section>`;
  }
  // 邊打邊更新那一列的「差」和上面的按鈕，不重畫整頁（手機才不會跳掉）
  document.addEventListener('input', (e) => {
    const id = e.target.dataset && e.target.dataset.cnt;
    const s = id && S.get('supplies', id);
    if (!s) return;
    CNT[id] = e.target.value === '' ? '' : EOS.num(e.target.value);
    CNT_AI.delete(id);
    const tr = e.target.closest('tr');
    tr.classList.remove('ai');
    tr.lastElementChild.innerHTML = cntDiff(CNT[id], s);
    const btn = document.querySelector('[data-act="countSave"]');
    if (btn) { btn.textContent = cntLabel(); btn.disabled = !cntFilled().length; }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !(e.target.dataset && e.target.dataset.cnt)) return;
    e.preventDefault();
    const all = [...document.querySelectorAll('[data-cnt]')];
    const nx = all[all.indexOf(e.target) + 1];
    if (nx) nx.focus(); else e.target.blur();
  });
  document.addEventListener('change', async (e) => {
    if (!(e.target.matches && e.target.matches('[data-cntimg]'))) return;
    const file = e.target.files[0];
    if (!file) return;
    const msg = document.querySelector('[data-cntmsg]');
    if (msg) msg.textContent = 'AI 數數中…（大約 10 秒）';
    try {
      const r = await S.scan(file, 'count');
      const got = r.items.filter((x) => x.sid);
      got.forEach((x) => { CNT[x.sid] = x.qty; CNT_AI.add(x.sid); });
      UI.render();
      UI.toast(got.length ? `AI 數到 ${got.length} 樣（黃色底），請核對後再更新庫存` : '照片裡認不出物資，請自己填', got.length ? '' : 'err');
    } catch (ex) { if (msg) msg.textContent = ex.message; UI.toast(ex.message, 'err'); }
  });
  UI.acts.countClear = () => { Object.keys(CNT).forEach((k) => delete CNT[k]); CNT_AI.clear(); UI.render(); };
  UI.acts.countSave = async () => {
    const ids = Object.keys(CNT).filter((id) => CNT[id] !== '' && S.get('supplies', id));
    const moves = ids.map((id) => ({ sid: id, delta: EOS.num(CNT[id]) - EOS.num(S.get('supplies', id).stock) })).filter((m) => m.delta);
    if (!moves.length) { UI.toast('數量都跟系統一樣，不用更新'); UI.acts.countClear(); return; }
    if (!(await UI.confirm('更新庫存', `有 ${moves.length} 樣物資的數量跟系統不一樣，要改成你數到的數量嗎？`, '更新'))) return;
    await S.stock(moves);
    UI.acts.countClear();
    UI.toast(`已更新 ${moves.length} 樣物資的庫存`);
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
    return `<div class="page-head"><div><p class="crumbs"><a href="#/supplies">物資庫存</a> ›</p><h2>${esc(s.name)}</h2>${UI.srcFrom(s)}<p class="muted">庫存 <b>${EOS.num(s0.stock)}</b> ${esc(s.unit)}・${esc(s.kind)}</p></div>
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
    return `<div class="page-head"><div><h2>活動範本</h2><p class="muted">把常賣的方案存成範本：新增活動時自動帶入需求單、物資清單、流程表、報價、成本和跟期工作</p></div>
      <div class="actions"><a class="btn" href="#/menu">方案價目表</a>${S.can('templates', 2) ? '<button class="primary" data-act="newTemplate">＋ 新增範本</button>' : ''}</div></div>
      <div class="tplgrid">${list.map((t) => {
    const q = money && t.fin ? EOS.sum(t.fin.quote, (x) => EOS.num(x.qty) * EOS.num(x.price)) : 0;
    const c = money && t.fin ? EOS.sum(t.fin.costs, (x) => x.amount) : 0;
    return `<a class="tpl" href="#/template/${esc(t.id)}" style="--c:${EOS.typeLine(t.type).color}"><h3>${esc(t.name)}</h3><p>${UI.typeChip(t.type)} <small class="muted">提前 ${EOS.num(t.lead)} 天・${EOS.num(t.hours)} 小時</small></p><p class="muted">${esc(t.desc || '')}</p>
      <p class="meta">物資 ${(t.supplies || []).length} 項・流程 ${(t.rundown || []).length} 段・廠商 ${(t.crewRoles || []).length} 類${t.menu && t.menu.pub ? '・<b class="pubmark">價目表公開中</b>' : ''}</p>${money ? `<p class="price"><b>${nt(q)}</b><small>外包＋人力成本 ${nt(c)}（不含物資）</small></p>` : ''}</a>`;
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
      <section class="card"><h3>需求單欄位 <small class="muted">（用這個範本開的活動，需求單就是這些欄位；選項用「、」隔開）</small></h3>${UI.formEditor('form', t.form || [], ro)}${saveBtn(ro)}</section>
      ${UI.menuCard ? `${UI.menuCard(t, ro)}${saveBtn(ro)}` : ''}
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
