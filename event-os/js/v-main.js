/* 活動企劃營運系統：總覽、行事曆。 */
(function init(root) {
  const EOS = root.EOS;
  const { S, UI } = EOS;
  const {
    esc, nt, pct, dateW, dday, monthName,
  } = UI;

  /* ---------- 總覽 ---------- */
  function eventCard(ev) {
    const ph = EOS.phaseNow(ev);
    const ts = EOS.taskStats(ev);
    const m = S.money() ? EOS.money(ev, S.db) : null;
    return `<a class="ecard" href="#/event/${esc(ev.id)}" style="--c:${EOS.typeLine(ev.type).color}">
      <div class="when"><b>${esc(UI.md(ev.date))}</b><small>週${EOS.weekday(ev.date)}</small>${dday(ev.date)}</div>
      <div class="what"><h4>${esc(ev.title)}${UI.demoTag(ev)}</h4><p>${UI.typeChip(ev.type)} ${UI.statusChip(ev.status)} <span class="muted">${esc(UI.clientName(ev.clientId) || (ev.form && ev.form.contact) || '')}</span></p>
      <p class="phase">現在：<b>${esc(ph.name)}</b>　跟期 ${ts.done}/${ts.total}${ts.late ? ` <span class="late">逾期 ${ts.late}</span>` : ''}</p>${UI.bar(ts.pct)}</div>
      ${m ? `<div class="num"><small>報價</small><b>${nt(m.revenue)}</b><small>毛利 ${nt(m.profit)}</small></div>` : ''}
    </a>`;
  }
  UI.eventCard = eventCard;

  UI.views.dash = () => {
    const d = EOS.today();
    const m0 = d.slice(0, 7);
    const evs = S.list('events');
    const me = S.get('staff', S.me.id);
    const comp = me ? EOS.staffCompletion(me) : { pct: 100, missing: [] };
    const hour = new Date().getHours();
    const hi = hour < 11 ? '早安' : hour < 18 ? '午安' : '晚安';
    const upcoming = evs.filter((e) => e.status !== 'cancel' && e.status !== 'closed' && e.date >= d && e.date <= EOS.addDays(d, 30)).sort((a, b) => (a.date < b.date ? -1 : 1));
    // 跟期待辦：7 天內到期或已經逾期，還沒做的
    const todo = [];
    evs.filter((e) => !['cancel', 'closed'].includes(e.status)).forEach((e) => (e.tasks || []).forEach((t, i) => {
      if (!t.done && t.due <= EOS.addDays(d, 7)) todo.push({ e, t, i });
    }));
    todo.sort((a, b) => (a.t.due < b.t.due ? -1 : 1));
    const canEv = S.can('events', 2);
    const need = EOS.supplyNeed(S.db, d, 30);
    const low = S.list('supplies').map((s) => ({ s, need: need[s.id] || 0 })).filter((x) => EOS.num(x.s.stock) < EOS.num(x.s.safety) || x.need > EOS.num(x.s.stock))
      .sort((a, b) => (EOS.num(a.s.stock) - a.need) - (EOS.num(b.s.stock) - b.need));
    const sched = S.list('schedule').filter((x) => x.date >= d && x.date <= EOS.addDays(d, 7) && (!EOS.isBooking(x) || EOS.liveBooking(x))).sort((a, b) => (a.date + a.time < b.date + b.time ? -1 : 1));
    let kpis = '';
    if (S.money() && S.can('reports')) {
      const r = EOS.monthReport(S.db, m0);
      const be = r.fixed ? Math.min(100, Math.round((r.profit / r.fixed) * 100)) : 0;
      kpis = `<section class="kpis">${UI.kpi('本月場次', `${r.count} 場`, `洽談中 ${r.pending} 場`)}${UI.kpi('本月營收', nt(r.revenue), `未收 ${nt(r.unpaid)}`)}${UI.kpi('本月毛利', nt(r.profit), `毛利率 ${pct(r.margin)}`, r.profit >= 0 ? 'good' : 'bad')}
        ${UI.kpi('扣掉固定成本', nt(r.net), `固定成本 ${nt(r.fixed)}／月`, r.net >= 0 ? 'good' : 'bad')}</section>
        <section class="card"><h3>本月損益兩平進度 <a class="more" href="#/reports/${m0}">看月報 →</a></h3>${UI.bar(be, be >= 100 ? '#4E7254' : '#C29A3C')}<p class="muted">毛利 ${nt(r.profit)} ／ 固定成本 ${nt(r.fixed)}（${be}%）${r.net < 0 ? `，還差 ${nt(-r.net)}` : '，本月已經打平'}</p></section>`;
    } else {
      const cnt = evs.filter((e) => EOS.ym(e.date) === m0 && EOS.counted(e)).length;
      kpis = `<section class="kpis">${UI.kpi('本月場次', `${cnt} 場`)}${UI.kpi('30 天內活動', `${upcoming.length} 場`)}${UI.kpi('待辦跟期', `${todo.length} 件`, `逾期 ${todo.filter((x) => x.t.due < d).length} 件`)}</section>`;
    }
    const cov = S.can('vendors') ? EOS.vendorCoverage(S.db) : [];
    const fresh = UI.freshForms && S.can('events') ? UI.freshForms() : [];
    const freshSv = UI.freshSurveys && S.can('events') ? UI.freshSurveys() : [];
    const dueSv = S.can('events', 2) ? EOS.surveyDue(evs, d, 14) : [];
    const freshSg = UI.freshSigns && S.money() && S.can('events') ? UI.freshSigns() : [];
    const rpSoon = UI.repeatSoon ? UI.repeatSoon() : [];
    const rateDue = UI.rateDueList ? UI.rateDueList() : [];
    return `<div class="page-head"><div><h2>${hi}，${esc(S.me.name)}</h2><p class="muted">${esc(dateW(d))}　${esc(EOS.roleOf(S.me.role).name)}</p></div>
      <div class="actions">${canEv ? '<button class="primary" data-act="newEvent">＋ 新增活動</button>' : ''}${S.can('calendar', 2) ? `<button data-act="newSchedule" data-date="${d}">＋ 行程</button>` : ''}</div></div>
      ${UI.startCard ? UI.startCard() : ''}
      ${fresh.length ? `<div class="note">客人剛填好問卷：${fresh.map((e) => `<a href="#" data-act="openForm" data-id="${esc(e.id)}">${esc(e.title)}</a>`).join('、')}　<a href="#/forms">到問卷 →</a></div>` : ''}
      ${freshSv.length ? `<div class="note${freshSv.some(EOS.surveyLow) ? ' warn' : ''}">客人填了滿意度：${freshSv.map((e) => `<a href="#/event/${esc(e.id)}">${esc(e.title)}</a> ${UI.starHtml(EOS.surveyOf(e).overall)}${EOS.surveyLow(e) ? '（要關心）' : ''}`).join('、')}　<a href="#/survey">到滿意度 →</a></div>` : ''}
      ${freshSg.length ? `<div class="note">客人線上確認了報價與合約：${freshSg.map((e) => `<a href="#/event/${esc(e.id)}/money">${esc(e.title)}</a>（${esc(e.sign.name)}）`).join('、')}</div>` : ''}
      ${rpSoon.length ? `<div class="note">該問候老客人了：${rpSoon.slice(0, 3).map((it) => `<a href="#/client/${esc(it.clientId)}">${esc(it.client)}</a>（${esc(it.title)}）`).join('、')}${rpSoon.length > 3 ? ` 等 ${rpSoon.length} 位` : ''}　<a href="#/repeat">到回購提醒 →</a></div>` : ''}
      ${rateDue.length ? `<div class="note">活動結束了，幫廠商打分數：${rateDue.slice(0, 3).map((e) => `<a href="#/event/${esc(e.id)}/crew">${esc(e.title)}</a>`).join('、')}${rateDue.length > 3 ? ` 等 ${rateDue.length} 場` : ''}</div>` : ''}
      ${dueSv.length ? `<div class="note">活動結束了，記得傳滿意度問卷：${dueSv.slice(0, 3).map((e) => `<a href="#/event/${esc(e.id)}">${esc(e.title)}</a>`).join('、')}${dueSv.length > 3 ? ` 等 ${dueSv.length} 場` : ''}　<a href="#/survey">到滿意度 →</a></div>` : ''}
      ${comp.pct < 100 ? `<div class="note warn">你的員工資料填了 ${comp.pct}%，還差：${esc(comp.missing.join('、'))}。<a href="#/me">去填寫 →</a></div>` : ''}
      ${S.mode === 'local' && !S.hasDemo() && !evs.length ? '<div class="note">還沒有資料。可以到「設定」載入示範資料看看，或直接「＋ 新增活動」。</div>' : ''}
      ${S.hasDemo() ? `<div class="note demo-note">現在系統裡有<b>示範資料</b>：標${UI.demoTag({ demo: true })} 的活動、客戶、廠商、員工、行程、進貨都是示範用的，可以隨便點、隨便改，看看系統怎麼運作。正式開始用之前，${S.me.role === 'owner' ? '到<a href="#/settings">設定</a>按「清除示範資料」一次刪光' : '請負責人到「設定」一次清除'}，你自己輸入的資料不會被刪。</div>` : ''}
      ${kpis}
      <div class="cols">
        <div>
          <section class="card"><h3>接下來 30 天的活動 <a class="more" href="#/events">全部 →</a></h3>
            ${upcoming.length ? upcoming.slice(0, 8).map(eventCard).join('') : UI.empty('30 天內沒有活動')}</section>
          ${sched.length ? `<section class="card"><h3>這週行程 <a class="more" href="#/calendar">行事曆 →</a></h3><ul class="plain agenda-mini">${sched.map((x) => `<li><b>${esc(UI.md(x.date))}</b><span class="muted">${esc(x.time || '')}</span>${UI.chip(x.kind, (EOS.SCHEDULE_KINDS.find((k) => k.k === x.kind) || {}).color)}<span>${esc(x.title)}</span>${EOS.isBooking(x) && !x.status ? `<a href="#/bookings/${esc(x.date)}">${UI.chip('待確認', EOS.bookStatusOf('').color, 'solid')}</a>` : ''}</li>`).join('')}</ul></section>` : ''}
          ${cov.length ? `<section class="card"><h3>外部資源庫 <small class="muted">已有／目標</small><a class="more" href="#/vendors">去補 →</a></h3><div class="covmini">${cov.map((c) => `<a href="#/vendors/${c.k}" class="${c.ok ? 'ok' : c.backup ? '' : 'bad'}" title="${esc(c.who)}">${UI.seal(c.mark)}<b>${c.count}<small>／${c.target}</small></b><small>${esc(c.name)}</small></a>`).join('')}</div></section>` : ''}
        </div>
        <div>
          <section class="card"><h3>跟期待辦 <small class="muted">七天內</small><a class="more" href="#/calendar">行事曆 →</a></h3>
            ${todo.length ? `<ul class="todo">${todo.slice(0, 8).map(({ e, t, i }) => `<li class="${t.due < d ? 'late' : ''}">
              <label class="check"><input type="checkbox" data-act="taskDone" data-ev="${esc(e.id)}" data-i="${i}"${canEv ? '' : ' disabled'}> ${esc(t.title)}</label>
              <a href="#/event/${esc(e.id)}/${esc(t.tab || 'tasks')}"><small>${esc(e.title)}・${esc(UI.md(t.due))}${t.due < d ? '（逾期）' : ''}</small></a></li>`).join('')}</ul>
              ${todo.length > 8 ? `<p class="muted small more-line">還有 ${todo.length - 8} 件，<a href="#/calendar">到行事曆看全部 →</a></p>` : ''}` : UI.empty('七天內沒有要趕的工作')}
          </section>
          ${S.can('supplies') ? `<section class="card"><h3>物資要補貨 <a class="more" href="#/supplies">物資庫存 →</a></h3>
            ${low.length ? `<ul class="plain">${low.slice(0, 8).map(({ s, need: n }) => `<li><a href="#/supply/${esc(s.id)}">${esc(s.name)}</a> <span class="muted">庫存 ${EOS.num(s.stock)} ${esc(s.unit)}・安全 ${EOS.num(s.safety)}${n ? `・30 天內要用 ${n}` : ''}</span></li>`).join('')}</ul>` : UI.empty('庫存都夠，不用補貨')}</section>` : ''}
        </div>
      </div>`;
  };
  UI.acts.taskDone = async (el) => {
    const ev = S.get('events', el.dataset.ev);
    if (!ev) return;
    const rec = JSON.parse(JSON.stringify(ev));
    const t = rec.tasks[Number(el.dataset.i)];
    t.done = !t.done; t.by = S.me.id; t.doneAt = EOS.today();
    await S.save('events', rec);
    UI.toast(t.done ? `完成：${t.title}` : '已改回未完成');
  };

  /* ---------- 行事曆 ---------- */
  const SHOW = { ev: true, sc: true, task: false };
  UI.views.calendar = (m, sel) => {
    const d = EOS.today();
    const month = /^\d{4}-\d{2}$/.test(m || '') ? m : d.slice(0, 7);
    const first = `${month}-01`;
    const start = EOS.addDays(first, -new Date(`${first}T00:00:00Z`).getUTCDay());
    const pick = /^\d{4}-\d{2}-\d{2}$/.test(sel || '') ? sel : (d.slice(0, 7) === month ? d : first);
    const items = {};
    const add = (date, it) => { (items[date] = items[date] || []).push(it); };
    if (SHOW.ev) {
      S.list('events').filter((e) => e.status !== 'cancel').forEach((e) => add(e.date, {
        k: 'ev', t: e.start || '', title: e.title, color: EOS.typeLine(e.type).color, href: `#/event/${e.id}`, sub: `${EOS.statusOf(e.status).name}・${UI.staffName(e.pmId) || ''}`, e, demo: e.demo,
      }));
    }
    if (SHOW.sc) {
      S.list('schedule').filter((x) => !EOS.isBooking(x) || EOS.liveBooking(x)).forEach((x) => add(x.date, {
        k: 'sc', t: x.time || '', title: x.title, demo: x.demo, color: (EOS.SCHEDULE_KINDS.find((k) => k.k === x.kind) || {}).color, act: x.id, sub: `${x.kind}${x.place ? `・${x.place}` : ''}・${(x.staffIds || []).map(UI.staffName).filter(Boolean).join('、')}`,
      }));
    }
    if (SHOW.task) {
      S.list('events').filter((e) => !['cancel', 'closed'].includes(e.status)).forEach((e) => (e.tasks || []).filter((t) => !t.done).forEach((t) => add(t.due, {
        k: 'task', t: '', title: `☐ ${t.title}`, color: '#8C8780', href: `#/event/${e.id}/tasks`, sub: e.title,
      })));
    }
    Object.values(items).forEach((l) => l.sort((a, b) => (a.k === 'task') - (b.k === 'task') || (a.t < b.t ? -1 : 1)));
    const cells = [];
    for (let i = 0; i < 42; i += 1) {
      const day = EOS.addDays(start, i);
      if (i >= 35 && day.slice(0, 7) !== month) break;
      const list = items[day] || [];
      cells.push(`<button class="day${day.slice(0, 7) !== month ? ' out' : ''}${day === d ? ' today' : ''}${day === pick ? ' sel' : ''}" data-go="#/calendar/${month}/${day}">
        <span class="n">${Number(day.slice(8))}</span>${list.slice(0, 3).map((x) => `<i class="it ${x.k}" style="--c:${x.color}">${esc(x.title)}</i>`).join('')}${list.length > 3 ? `<i class="more">＋${list.length - 3}</i>` : ''}${list.length ? `<b class="dots">${list.slice(0, 4).map((x) => `<u style="background:${x.color}"></u>`).join('')}</b>` : ''}</button>`);
    }
    const dayList = items[pick] || [];
    const monthEvents = S.list('events').filter((e) => EOS.ym(e.date) === month && e.status !== 'cancel').sort((a, b) => (a.date < b.date ? -1 : 1));
    return `<div class="page-head"><div><h2>行事曆</h2><p class="muted">活動、行程（場勘、會議、拍攝、採購、休假）和跟期工作都在這裡</p></div>
      <div class="actions">${S.can('events', 2) ? `<button data-act="newEvent" data-date="${pick}">＋ 活動</button>` : ''}${S.can('calendar', 2) ? `<button class="primary" data-act="newSchedule" data-date="${pick}">＋ 行程</button>` : ''}</div></div>
      <div class="calbar"><button data-go="#/calendar/${EOS.addMonths(month, -1)}">‹</button><h3>${monthName(month)}</h3><button data-go="#/calendar/${EOS.addMonths(month, 1)}">›</button>
        <button class="ghost" data-go="#/calendar">今天</button>
        <span class="toggles">${[['ev', '活動'], ['sc', '行程'], ['task', '跟期工作']].map(([k, l]) => `<label class="pill"><input type="checkbox" data-act="calShow" data-k="${k}"${SHOW[k] ? ' checked' : ''}><span>${l}</span></label>`).join('')}</span></div>
      <div class="cal"><div class="wk">${EOS.WEEK.map((w) => `<b>${w}</b>`).join('')}</div><div class="grid">${cells.join('')}</div></div>
      <div class="cols">
        <section class="card"><h3>${esc(dateW(pick))}</h3>
          ${dayList.length ? `<ul class="agenda">${dayList.map((x) => `<li style="--c:${x.color}">${x.href ? `<a href="${esc(x.href)}">` : `<a href="#" data-act="editSchedule" data-id="${esc(x.act)}">`}<b>${esc(x.t)}</b> ${esc(x.title)}${UI.demoTag(x)}<small>${esc(x.sub)}</small></a></li>`).join('')}</ul>` : UI.empty('這天沒有安排')}
        </section>
        <section class="card"><h3>${monthName(month)}的活動（${monthEvents.length} 場）</h3>
          ${monthEvents.length ? `<ul class="agenda">${monthEvents.map((e) => `<li style="--c:${EOS.typeLine(e.type).color}"><a href="#/event/${esc(e.id)}"><b>${esc(dateW(e.date))}</b> ${esc(e.title)}${UI.demoTag(e)}<small>${esc(EOS.statusOf(e.status).name)}・${esc(e.start || '')}・${esc(e.venue || '')}</small></a></li>`).join('')}</ul>` : UI.empty('這個月還沒有活動')}
        </section>
      </div>`;
  };
  UI.acts.calShow = (el) => { SHOW[el.dataset.k] = !SHOW[el.dataset.k]; UI.render(); };

  function scheduleForm(x) {
    const staff = S.list('staff').filter((s) => s.active !== false).map((s) => ({ v: s.id, l: s.name }));
    return `<div class="grid2">${UI.mf('title', '行程', { v: x.title, req: true, ph: '例如：晨光牙醫場勘' })}
      ${UI.mf('kind', '類型', { t: 'select', v: x.kind || '會議', opts: EOS.SCHEDULE_KINDS.map((k) => k.k), noBlank: true })}
      ${UI.mf('date', '日期', { t: 'date', v: x.date, req: true })}${UI.mf('time', '時間', { t: 'time', v: x.time })}
      ${UI.mf('place', '地點', { v: x.place })}
      ${UI.mf('eventId', '相關活動', { t: 'select', v: x.eventId, opts: S.list('events').filter((e) => e.status !== 'cancel').sort((a, b) => (a.date < b.date ? 1 : -1)).map((e) => ({ v: e.id, l: `${UI.md(e.date)} ${e.title}` })), ph: '（沒有）' })}
      <div class="full">${UI.mf('staffIds', '參加的人', { t: 'many', v: x.staffIds || [], opts: staff })}</div>
      <div class="full">${UI.mf('note', '備註', { t: 'textarea', v: x.note })}</div></div>`;
  }
  UI.acts.newSchedule = (el) => {
    UI.modal('新增行程', scheduleForm({ date: el.dataset.date || EOS.today(), staffIds: [S.me.id] }), {
      ok: '新增',
      onSubmit: async (f) => {
        UI.need(f.title, '請填行程'); UI.need(f.date, '請選日期');
        await S.save('schedule', { ...f, id: EOS.uid('sc') });
        UI.toast('已加入行事曆');
      },
    });
  };
  UI.acts.editSchedule = (el) => {
    const x = S.get('schedule', el.dataset.id);
    if (!x) return;
    if (EOS.isBooking(x)) { UI.acts.editBooking(el); return; } // 跟客人的預約用預約的畫面改
    const canEdit = S.can('calendar', 2);
    const { form } = UI.modal(canEdit ? '修改行程' : '行程', scheduleForm(x) + (canEdit ? '<p><button type="button" class="danger small" data-delsc>刪除這個行程</button></p>' : ''), {
      ok: '儲存',
      onSubmit: canEdit ? async (f) => { await S.save('schedule', { ...x, ...f }); UI.toast('已儲存'); } : null,
    });
    const del = form.querySelector('[data-delsc]');
    if (del) {
      del.addEventListener('click', async () => {
        await S.remove('schedule', x.id);
        document.getElementById('modal').classList.remove('open');
        UI.toast('已刪除');
      });
    }
    if (!canEdit) form.querySelectorAll('input,select,textarea').forEach((i) => { i.disabled = true; });
  };
}(typeof globalThis !== 'undefined' ? globalThis : this));
