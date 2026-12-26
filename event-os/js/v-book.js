/* 活動企劃營運系統：預約排程。
 * 跟客人約的諮詢、參觀場地、簽約……都是「有選客戶的行程」，存在行程（schedule）裡，所以也會出現在行事曆。
 * 這一頁：一週的日期條、某一天的安排和還可以約的時間、待確認、接下來、要更新狀態的、最近的紀錄。
 * 新增時會檢查有沒有跟活動、其他預約、或接待同事的行程撞到（只提醒，不會擋）。 */
(function init(root) {
  const EOS = root.EOS;
  const { S, UI } = EOS;
  const { esc, dateW } = UI;

  const B = { q: '' };
  const rule = () => EOS.bookRule(S.db.settings);
  const bookings = () => S.list('schedule').filter(EOS.isBooking);
  // 台北現在幾點（分鐘），今天只列還沒過的時間
  const nowMin = () => { const d = new Date(Date.now() + 8 * 3600e3); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
  const fromNow = (date) => (date === EOS.today() ? nowMin() : 0);
  const kindColor = (k) => (EOS.SCHEDULE_KINDS.find((x) => x.k === k) || {}).color || '#2E4C6D';
  const statusChip = (k) => { const s = EOS.bookStatusOf(k); return UI.chip(s.name, s.color, 'solid'); };
  const when = (x) => `${x.time || '—'}${x.end ? `–${x.end}` : ''}`;
  const sortB = (a, b) => (`${a.date} ${a.time || ''}` < `${b.date} ${b.time || ''}` ? -1 : 1);
  const offDay = (d, r) => r.off.includes(new Date(`${d}T00:00:00Z`).getUTCDay());
  const tel = (p) => String(p || '').replace(/[^\d+]/g, '');
  UI.bookingTitle = (clientId, kind) => `${UI.clientName(clientId) || '客人'}・${kind || '諮詢'}`;

  // 依狀態給的快速按鈕
  function quick(x) {
    const b = (st, label, cls = 'ghost') => `<button class="${cls} small" data-act="bookSet" data-id="${esc(x.id)}" data-st="${st}">${label}</button>`;
    const line = `<button class="ghost small" data-act="bookRemind" data-id="${esc(x.id)}" title="傳提醒給客人">LINE</button>`;
    if (!x.status) return `${b('ok', '確認', 'primary')}${line}`;
    if (x.status === 'ok') return `${b('done', '完成')}${b('noshow', '沒來')}${line}`;
    return '';
  }
  function rows(list, canEdit) {
    return `<div class="table-wrap"><table class="tbl bk"><thead><tr><th>時間</th><th>客人</th><th>內容</th><th>接待</th><th>狀態</th><th></th></tr></thead><tbody>
      ${list.map((x) => {
    const c = S.get('clients', x.clientId);
    const staff = (x.staffIds || []).map(UI.staffName).filter(Boolean).join('、');
    return `<tr><td class="nowrap"><b>${esc(UI.md(x.date))}</b>（${EOS.weekday(x.date)}）<br><small>${esc(when(x))}</small></td>
        <td>${c ? `<a href="#/client/${esc(c.id)}"><b>${esc(c.name)}</b></a>${c.phone ? `<br><small><a href="tel:${esc(tel(c.phone))}">${esc(c.phone)}</a></small>` : ''}` : `<b>${esc(String(x.title || '').split('・')[0])}</b>`}</td>
        <td>${UI.chip(x.kind || '諮詢', kindColor(x.kind))}${UI.demoTag(x)}${x.note ? `<br><small class="muted">${esc(x.note)}</small>` : ''}</td>
        <td><small>${esc(staff || '—')}</small></td><td>${statusChip(x.status)}</td>
        <td class="nowrap acts">${canEdit ? quick(x) : ''}<button class="ghost small" data-act="editBooking" data-id="${esc(x.id)}">${canEdit ? '改' : '看'}</button></td></tr>`;
  }).join('')}</tbody></table></div>`;
  }

  UI.bookingRows = rows; // 客戶頁也用

  // 窄欄用的短清單（待確認）：時間、客人、內容，按鈕放下一行
  function shortList(list, canEdit) {
    return `<ul class="bklist">${list.map((x) => {
      const c = S.get('clients', x.clientId);
      const name = c ? `<a href="#/client/${esc(c.id)}"><b>${esc(c.name)}</b></a>` : `<b>${esc(String(x.title || '').split('・')[0])}</b>`;
      return `<li><div><b>${esc(UI.md(x.date))}</b>（${EOS.weekday(x.date)}）<small>${esc(when(x))}</small></div>
        <div>${name} ${UI.chip(x.kind || '諮詢', kindColor(x.kind))}${UI.demoTag(x)}${c && c.phone ? ` <small><a href="tel:${esc(tel(c.phone))}">${esc(c.phone)}</a></small>` : ''}</div>
        <div class="acts">${canEdit ? quick(x) : ''}<button class="ghost small" data-act="editBooking" data-id="${esc(x.id)}">${canEdit ? '改' : '看'}</button></div></li>`;
    }).join('')}</ul>`;
  }

  UI.views.bookings = (sel) => {
    const today = EOS.today();
    const day = /^\d{4}-\d{2}-\d{2}$/.test(sel || '') ? sel : today;
    const r = rule();
    const canEdit = S.can('calendar', 2);
    const all = bookings();
    const q = B.q.trim().toLowerCase();
    const match = (x) => !q || `${x.title} ${UI.clientName(x.clientId)} ${x.note || ''} ${x.kind || ''}`.toLowerCase().includes(q);
    const upcoming = all.filter((x) => x.date >= today && EOS.liveBooking(x) && match(x)).sort(sortB);
    const pending = upcoming.filter((x) => !x.status);
    const stale = all.filter((x) => x.date < today && ['', 'ok'].includes(x.status || '') && match(x)).sort(sortB);
    const past = all.filter((x) => x.date < today && !['', 'ok'].includes(x.status || '') && match(x)).sort(sortB).reverse().slice(0, 30);
    const week7 = upcoming.filter((x) => x.date <= EOS.addDays(today, 6)).length;
    const todayN = upcoming.filter((x) => x.date === today).length;
    // 一週的日期條（從週一開始）
    const start = EOS.addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
    const strip = Array.from({ length: 7 }, (_, i) => EOS.addDays(start, i)).map((d) => {
      const n = all.filter((x) => x.date === d && EOS.liveBooking(x)).length;
      const ev = S.list('events').filter((e) => e.date === d && e.status !== 'cancel').length;
      const sub = offDay(d, r) ? '公休' : [n ? `約 ${n}` : '', ev ? `活動 ${ev}` : ''].filter(Boolean).join('・') || '空';
      return `<button class="dcell${d === day ? ' sel' : ''}${d === today ? ' today' : ''}${offDay(d, r) ? ' off' : ''}" data-go="#/bookings/${d}"><small>週${EOS.weekday(d)}</small><b>${Number(d.slice(8))}</b><span>${sub}</span></button>`;
    }).join('');
    const busy = EOS.dayBusy(S.db, day, { rule: r });
    const free = day < today ? [] : EOS.freeSlots(S.db, day, r, { from: fromNow(day) });
    const label = { event: '活動', booking: '預約', schedule: '行程' };
    const dayList = busy.length ? `<ul class="agenda">${busy.map((x) => {
      const color = x.kind === 'event' ? EOS.typeLine((S.get('events', x.id) || {}).type).color : kindColor((S.get('schedule', x.id) || {}).kind);
      const link = x.kind === 'event' ? `<a href="#/event/${esc(x.id)}">` : `<a href="#" data-act="${x.kind === 'booking' ? 'editBooking' : 'editSchedule'}" data-id="${esc(x.id)}">`;
      return `<li style="--c:${color}">${link}<b>${x.all ? '整天' : `${EOS.fromMin(x.a)}–${EOS.fromMin(x.b)}`}</b> ${esc(x.title)}<small>${label[x.kind]}${x.kind === 'schedule' ? '（同事自己的行程，不佔場地）' : ''}</small></a></li>`;
    }).join('')}</ul>` : '<p class="muted">這天還沒有安排。</p>';
    let slots = '';
    if (offDay(day, r)) slots = '<p class="muted">這天是公休日。</p>';
    else if (day < today) slots = '';
    else if (free.length) slots = `<p class="small muted">還可以約（每次 ${r.dur} 分鐘）：</p><div class="slots">${free.map((t) => (canEdit ? `<button class="slot" data-act="newBooking" data-date="${day}" data-time="${t}">${t}</button>` : `<span class="slot">${t}</span>`)).join('')}</div>`;
    else slots = '<p class="muted">這天的時段都滿了。</p>';
    const offTxt = r.off.length ? `公休：${r.off.slice().sort().map((d) => `週${EOS.WEEK[d]}`).join('、')}` : '沒有固定公休';
    return `<div class="page-head"><div><h2>預約排程</h2><p class="muted">跟客人約的諮詢、參觀場地、簽約。會一起出現在行事曆；同一個時段有活動或別的預約會提醒你。</p></div>
      <div class="actions">${canEdit ? `<button class="primary" data-act="newBooking" data-date="${day < today ? today : day}">＋ 新增預約</button>` : ''}<button data-act="freeText" data-date="${day < today ? today : day}">傳空檔給客人</button></div></div>
      <section class="kpis">${UI.kpi('今天', `${todayN} 筆`)}${UI.kpi('待確認', `${pending.length} 筆`, pending.length ? '記得跟客人確認' : '', pending.length ? 'warn' : '')}${UI.kpi('接下來 7 天', `${week7} 筆`)}${UI.kpi('要更新狀態', `${stale.length} 筆`, '已經過了，還沒標完成／沒來', stale.length ? 'bad' : '')}</section>
      <div class="calbar"><button data-go="#/bookings/${EOS.addDays(start, -7)}" aria-label="上一週">‹</button><h3>${esc(UI.md(start))}–${esc(UI.md(EOS.addDays(start, 6)))}</h3><button data-go="#/bookings/${EOS.addDays(start, 7)}" aria-label="下一週">›</button>
        <button class="ghost" data-go="#/bookings">今天</button><input type="date" class="jump" value="${day}" data-act-change="bookJump" aria-label="跳到某一天"></div>
      <div class="daystrip">${strip}</div>
      <div class="cols">
        <section class="card"><h3>${esc(dateW(day))}${day === today ? ' <small class="muted">今天</small>' : ''}</h3>${dayList}${slots}
          <p class="muted small">營業時間 ${esc(r.open)}–${esc(r.close)}・每格 ${r.slot} 分鐘・${esc(offTxt)}${S.can('settings', 2) ? '　<a href="#/settings">改營業時間 →</a>' : ''}</p></section>
        <section class="card"><h3>待確認 <small class="muted">${pending.length} 筆</small></h3>${pending.length ? shortList(pending, canEdit) : '<p class="muted">都確認好了。</p>'}</section>
      </div>
      <div class="filters"><input type="search" class="q" placeholder="搜尋客人、內容、備註" value="${esc(B.q)}" data-bq="1"></div>
      ${stale.length ? `<section class="card warn"><h3>要更新狀態 <small class="muted">時間已經過了：客人有來就按「完成」，沒來按「沒來」</small></h3>${rows(stale, canEdit)}</section>` : ''}
      <section class="card"><h3>接下來的預約 <small class="muted">${upcoming.length} 筆</small></h3>${upcoming.length ? rows(upcoming, canEdit) : UI.empty(q ? '找不到符合的預約' : '還沒有預約', canEdit ? `<button class="primary" data-act="newBooking" data-date="${today}">＋ 新增預約</button>` : '')}</section>
      ${past.length ? `<section class="card"><h3>最近的紀錄 <small class="muted">完成、沒來、取消（最近 30 筆）</small></h3>${rows(past, canEdit)}</section>` : ''}`;
  };
  document.addEventListener('input', (e) => {
    if (!(e.target.dataset && e.target.dataset.bq)) return;
    B.q = e.target.value;
    clearTimeout(UI.qTb);
    UI.qTb = setTimeout(() => { UI.render(); const i = document.querySelector('[data-bq]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 250);
  });
  document.addEventListener('change', (e) => {
    if (e.target.dataset && e.target.dataset.actChange === 'bookJump' && /^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) UI.go(`#/bookings/${e.target.value}`);
  });

  /* ---------- 新增、修改 ---------- */
  function bookingForm(x) {
    const r = rule();
    const clients = S.list('clients').slice().sort((a, b) => String(a.name).localeCompare(String(b.name), 'zh-Hant')).map((c) => ({ v: c.id, l: `${c.name}${c.phone ? `　${c.phone}` : ''}` }));
    const staff = S.list('staff').filter((s) => s.active !== false).map((s) => ({ v: s.id, l: s.name }));
    const events = S.list('events').filter((e) => (e.status !== 'cancel' && e.date >= EOS.addDays(EOS.today(), -60)) || e.id === x.eventId)
      .sort((a, b) => (a.date < b.date ? 1 : -1)).map((e) => ({ v: e.id, l: `${UI.md(e.date)} ${e.title}` }));
    const addClient = S.can('clients', 2) && !x.id;
    return `<div class="grid2">
      ${UI.mf('clientId', '客人', { t: 'select', v: x.clientId || '', opts: clients, ph: clients.length ? '選客戶…' : '（還沒有客戶）' })}
      ${addClient ? `<div class="newc">${UI.mf('newName', '還不是客戶？填名字', { ph: '例如：王小姐' })}${UI.mf('newPhone', '電話', { t: 'tel' })}</div>` : '<div></div>'}
      ${UI.mf('kind', '內容', { t: 'select', v: x.kind || '諮詢', opts: EOS.BOOK_KINDS, noBlank: true })}
      ${UI.mf('status', '狀態', { t: 'select', v: x.status || '', opts: EOS.BOOK_STATUS.map((s) => ({ v: s.k, l: s.name })), noBlank: true })}
      ${UI.mf('date', '日期', { t: 'date', v: x.date, req: true })}
      <div class="grid2 tight">${UI.mf('time', '開始', { t: 'time', v: x.time || '', req: true })}${UI.mf('end', '結束', { t: 'time', v: x.end || '' })}</div>
      <div class="full" data-slots></div><div class="full" data-conf></div>
      ${UI.mf('place', '地點', { v: x.place || '', ph: S.db.settings && S.db.settings.address ? S.db.settings.address : '本館' })}
      ${UI.mf('eventId', '相關活動', { t: 'select', v: x.eventId || '', opts: events, ph: '（沒有）' })}
      <div class="full">${UI.mf('staffIds', '接待的同事', { t: 'many', v: x.staffIds || [], opts: staff })}</div>
      <div class="full">${UI.mf('note', '備註', { t: 'textarea', v: x.note || '', ph: '例如：想看抓周室、會帶長輩一起來' })}</div></div>
      <p class="muted small">每次預設 ${r.dur} 分鐘；客人要在 ${esc(r.open)}–${esc(r.close)} 之間。</p>`;
  }
  // 對話框裡：日期、時間、同事一改，就重算還可以約的時間和有沒有撞到
  function wire(form, x) {
    const r = rule();
    const $ = (n) => form.querySelector(`[name="${n}"]`);
    const slotsBox = form.querySelector('[data-slots]');
    const confBox = form.querySelector('[data-conf]');
    const cur = () => ({
      id: x.id, date: $('date').value, time: $('time').value, end: $('end').value, staffIds: [...form.querySelectorAll('[name="staffIds"]:checked')].map((i) => i.value),
    });
    const draw = () => {
      const b = cur();
      delete form.dataset.ack;
      if (b.date) {
        const busyless = { ...S.db, schedule: S.list('schedule').filter((s) => s.id !== x.id) };
        const slots = b.date < EOS.today() ? [] : EOS.freeSlots(busyless, b.date, r, { from: fromNow(b.date) });
        slotsBox.innerHTML = offDay(b.date, r) ? '<p class="note warn small">這天是公休日。</p>'
          : `<p class="small muted">這天還可以約：${slots.length ? '' : '時段都滿了'}</p>${slots.length ? `<div class="slots">${slots.slice(0, 24).map((t) => `<button type="button" class="slot${t === b.time ? ' on' : ''}" data-t="${t}">${t}</button>`).join('')}</div>` : ''}`;
      } else slotsBox.innerHTML = '';
      const conf = b.date && b.time ? EOS.bookConflicts(S.db, b, r) : [];
      confBox.innerHTML = conf.length ? `<p class="note warn small">時間重疊：${conf.map((c) => `${esc(c.title)}（${c.all ? '整天' : `${EOS.fromMin(c.a)}–${EOS.fromMin(c.b)}`}，${esc(c.why)}）`).join('；')}</p>` : '';
    };
    const autoEnd = () => {
      const t = EOS.toMin($('time').value);
      const e = EOS.toMin($('end').value);
      if (t !== null && (e === null || e <= t || $('end').dataset.auto)) { $('end').value = EOS.fromMin(Math.min(23 * 60 + 59, t + r.dur)); $('end').dataset.auto = '1'; }
    };
    $('end').addEventListener('input', () => { delete $('end').dataset.auto; });
    $('time').addEventListener('change', () => { autoEnd(); draw(); });
    ['date', 'end'].forEach((n) => $(n).addEventListener('change', draw));
    form.querySelectorAll('[name="staffIds"]').forEach((i) => i.addEventListener('change', draw));
    slotsBox.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-t]');
      if (!btn) return;
      $('time').value = btn.dataset.t; $('end').dataset.auto = '1'; autoEnd(); draw();
    });
    if (!x.end) autoEnd();
    draw();
    return { conflicts: () => EOS.bookConflicts(S.db, cur(), r) };
  }
  async function submit(x, f, form, w) {
    const clean = { ...f };
    delete clean.newName; delete clean.newPhone;
    if (!clean.clientId && !f.newName) throw new Error('請選客人，或填新客人的名字');
    UI.need(f.date, '請選日期'); UI.need(f.time, '請選開始時間');
    if (f.end && EOS.toMin(f.end) <= EOS.toMin(f.time)) throw new Error('結束時間要比開始晚');
    if (w.conflicts().length && !form.dataset.ack) {
      form.dataset.ack = '1';
      throw new Error('這個時間跟別的安排重疊（上面有寫）。確定還是要約，再按一次「儲存」。');
    }
    if (!clean.clientId) {
      const c = await S.save('clients', {
        id: EOS.uid('c'), name: f.newName, phone: f.newPhone || '', kind: '個人', source: '',
      });
      clean.clientId = c.id;
    }
    const rec = await S.save('schedule', {
      ...x, ...clean, id: x.id || EOS.uid('bk'), title: UI.bookingTitle(clean.clientId, clean.kind), end: clean.end || EOS.fromMin(EOS.toMin(clean.time) + rule().dur),
    });
    return rec;
  }
  UI.acts.newBooking = (el) => {
    const d = el.dataset || {};
    const x = {
      date: d.date || EOS.today(), time: d.time || '', clientId: d.client || '', kind: '諮詢', staffIds: [S.me.id], status: '', eventId: d.ev || '',
    };
    const { form } = UI.modal('新增預約', bookingForm(x), {
      ok: '儲存',
      wide: true,
      onSubmit: async (f, fm) => {
        const rec = await submit(x, f, fm, w);
        UI.toast(`已預約 ${UI.md(rec.date)} ${rec.time}`);
      },
    });
    const w = wire(form, x);
  };
  UI.acts.editBooking = (el) => {
    const x = S.get('schedule', el.dataset.id);
    if (!x) return;
    const canEdit = S.can('calendar', 2);
    const { form } = UI.modal(canEdit ? '修改預約' : '預約', bookingForm(x) + (canEdit ? `<p class="row-actions"><button type="button" class="ghost small" data-remind>傳提醒給客人</button>
      ${x.status !== 'cancel' ? '<button type="button" class="ghost small" data-cancelbk>客人取消了</button>' : ''}<button type="button" class="danger ghost small" data-delbk>刪除這筆</button></p>` : ''), {
      ok: '儲存',
      wide: true,
      onSubmit: canEdit ? async (f, fm) => { await submit(x, f, fm, w); UI.toast('已儲存'); } : null,
    });
    const w = wire(form, x);
    if (!canEdit) { form.querySelectorAll('input,select,textarea').forEach((i) => { i.disabled = true; }); return; }
    const close = () => document.getElementById('modal').classList.remove('open');
    form.querySelector('[data-remind]').addEventListener('click', () => { close(); UI.acts.bookRemind({ dataset: { id: x.id } }); });
    const cancel = form.querySelector('[data-cancelbk]');
    if (cancel) cancel.addEventListener('click', async () => { await S.save('schedule', { ...x, status: 'cancel' }); close(); UI.toast('已標成取消'); });
    form.querySelector('[data-delbk]').addEventListener('click', async () => { await S.remove('schedule', x.id); close(); UI.toast('已刪除'); });
  };
  UI.acts.bookSet = async (el) => {
    const x = S.get('schedule', el.dataset.id);
    if (!x) return;
    await S.save('schedule', { ...x, status: el.dataset.st });
    UI.toast(`已標成「${EOS.bookStatusOf(el.dataset.st).name}」`);
  };
  UI.acts.bookRemind = (el) => {
    const x = S.get('schedule', el.dataset.id);
    if (!x) return;
    UI.shareText('傳提醒給客人', EOS.bookingText(x, S.db), { intro: '確認或提醒預約的訊息，可以先改再傳。', done: '已複製，到 LINE 貼給客人' });
  };
  // 這幾天還能約的時段，整理成一段話傳給客人
  UI.acts.freeText = (el) => {
    const r = rule();
    const company = (S.db.settings && S.db.settings.company) || '';
    const build = (from, days, dur) => EOS.freeText(Array.from({ length: days }, (_, i) => EOS.addDays(from, i)).map((d) => ({
      date: d, ranges: EOS.freeRanges(S.db, d, r, { dur, from: d === EOS.today() ? Math.ceil(nowMin() / r.slot) * r.slot : 0 }),
    })), { company, dur }) || '這幾天的時段都滿了，換個日期看看。';
    const start = el.dataset.date && el.dataset.date >= EOS.today() ? el.dataset.date : EOS.today();
    const { form, ta, share } = UI.shareText('傳空檔給客人', build(start, 7, r.dur), { intro: '照營業時間扣掉活動和已經約好的預約，列出還能約的時段。可以先改再傳。', done: '已複製，到 LINE 貼給客人', rows: 12 });
    ta.insertAdjacentHTML('beforebegin', `<div class="grid3 tight">${UI.mf('from', '從哪天', { t: 'date', v: start })}${UI.mf('days', '列幾天', { t: 'select', v: 7, opts: [3, 7, 14].map((n) => ({ v: n, l: `${n} 天` })), noBlank: true })}
      ${UI.mf('dur', '每次多久', { t: 'select', v: r.dur, opts: [30, 60, 90, 120, 180].map((n) => ({ v: n, l: n % 60 ? `${n} 分鐘` : `${n / 60} 小時` })), noBlank: true })}</div>`);
    const redo = () => {
      const from = form.querySelector('[name=from]').value;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) return;
      ta.value = build(from < EOS.today() ? EOS.today() : from, Number(form.querySelector('[name=days]').value), Number(form.querySelector('[name=dur]').value));
      share.href = EOS.lineShareUrl(ta.value);
    };
    ['from', 'days', 'dur'].forEach((n) => form.querySelector(`[name=${n}]`).addEventListener('change', redo));
  };
}(typeof globalThis !== 'undefined' ? globalThis : this));
