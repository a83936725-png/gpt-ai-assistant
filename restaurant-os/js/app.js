/* 外殼：路由、角色切換、模擬時鐘、對話框、聯動紀錄。 */
(function () {
  const OS = window.OS;
  const $ = (s) => document.querySelector(s);
  const main = $('#main');
  const nav = $('#nav');
  const modal = $('#modal');
  const drawer = $('#drawer');
  const scrim = $('#scrim');
  let st = OS.load();
  let view = 'home';
  let lastFocus = null;
  let toastT = 0;

  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.remove('on'), 2800);
  }

  function renderTop(D) {
    $('#time').textContent = OS.hm(D.now);
    $('#phase').textContent = D.ended ? '已打烊' : D.closed ? '最後收尾' : D.phase.name;
    $('#sim').innerHTML = D.ended
      ? '<button class="tb solid" data-act="dayend">看今日日結</button><button class="tb" data-act="reset">重新開始</button>'
      : '<button class="tb" data-act="adv" data-m="30">+30 分</button><button class="tb solid" data-act="adv" data-m="60">+1 小時</button><button class="tb" data-act="toclose">到打烊</button>';
    document.querySelectorAll('.seg button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.r === st.role)));
    const unseen = st.log.filter((l) => l.id > (st.seenLog || 0)).length;
    $('#logn').textContent = unseen;
    $('#logn').hidden = !unseen;
  }

  function renderNav(D) {
    const R = OS.ROLES[st.role];
    nav.innerHTML = R.views.map((v) => {
      const n = D.alerts.filter((a) => a.view === v && a.roles.includes(st.role)).length;
      return `<a href="#${v}" ${v === view ? 'aria-current="page"' : ''}>${OS.VIEWS[v].name}${n ? `<span class="n">${n}</span>` : ''}</a>`;
    }).join('') + `<div class="who">${OS.esc(R.name)}模式<br>${OS.esc(R.who)}</div>`;
    const cur = nav.querySelector('[aria-current]');
    if (cur && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = cur.offsetLeft - (nav.clientWidth - cur.offsetWidth) / 2;
  }

  function render() {
    const D = OS.derive(st);
    OS.D = D;
    renderTop(D);
    renderNav(D);
    main.innerHTML = OS.views[view](st, D);
    OS.charts.mount(main, D);
    OS.charts.hide();
    if (!drawer.hidden) $('#log').innerHTML = OS.views.drawer(st);
    if (OS.ui.focusReply && view === 'reviews') {
      OS.ui.focusReply = false;
      const t = OS.ui.replying && document.getElementById(`rp-${OS.ui.replying}`);
      if (t) { t.scrollIntoView({ block: 'center' }); t.focus({ preventScroll: true }); }
    }
  }

  function commit(msg) {
    OS.save(st);
    OS.ui.fresh = true;
    render();
    OS.ui.fresh = false;
    if (msg) toast(msg);
  }

  function route() {
    const h = location.hash.slice(1);
    view = OS.VIEWS[h] ? h : 'home';
    window.scrollTo(0, 0);
    render();
  }
  function go(v) { if (location.hash.slice(1) === v) route(); else location.hash = v; }

  function openModal(html) {
    lastFocus = document.activeElement;
    modal.innerHTML = `<div class="box" role="dialog" aria-modal="true">${html}</div>`;
    modal.hidden = false;
    scrim.hidden = false;
    const f = modal.querySelector('select,input,.btn.p,.btn');
    if (f) f.focus();
  }
  function closeModal() {
    modal.hidden = true;
    modal.innerHTML = '';
    if (drawer.hidden) scrim.hidden = true;
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  function openDrawer() {
    drawer.hidden = false;
    scrim.hidden = false;
    st.seenLog = st.log.length ? st.log[0].id : 0;
    OS.save(st);
    $('#log').innerHTML = OS.views.drawer(st);
    renderTop(OS.D);
    drawer.querySelector('button').focus();
  }
  function closeDrawer() { drawer.hidden = true; if (modal.hidden) scrim.hidden = true; }

  function setRole(r) {
    st.role = r;
    OS.ui.answer = null;
    OS.ui.replying = null;
    OS.save(st);
    if (!OS.ROLES[r].views.includes(view)) { view = 'home'; location.hash = 'home'; }
    render();
    toast(`切換為${OS.ROLES[r].name}：${OS.ROLES[r].who}`);
  }

  function ask(q) {
    const text = String(q || '').trim().slice(0, 60);
    if (!text) return;
    const res = OS.actions.ask(st, text);
    OS.ui.answer = { q: text, ...res };
    commit(res.doc ? `找到 ${res.doc.id}` : '查不到，已轉給店長補充');
  }

  function runSug(a) {
    const A = OS.actions;
    switch (a.type) {
      case 'arrive': commit(A.arrive(st, a.arg)); break;
      case 'order': commit(A.order(st, a.arg)); break;
      case 'addShift': commit(A.addShift(st, a.arg)); break;
      case 'task': commit(A.task(st, a.arg)); break;
      case 'reprice': commit(A.reprice(st, a.arg)); break;
      case 'campaign': commit(A.campaign(st, a.arg)); break;
      case 'advance': advance(a.arg); break;
      case 'role': setRole(a.arg); break;
      case 'sop': openModal(OS.views.sopModal(st, OS.D, a.arg)); break;
      case 'goto': go(a.arg); break;
      case 'draft': {
        const r = st.reviews.find((x) => !x.replied && x.star <= 3);
        OS.ui.rvf = 'todo';
        OS.ui.replying = r ? r.id : null;
        OS.ui.focusReply = true;
        if (view === 'reviews') render(); else go('reviews');
        break;
      }
      default: break;
    }
  }

  function advance(m) {
    const msg = OS.actions.advance(st, m);
    commit(msg);
    if (st.clock >= OS.END) openModal(OS.views.endModal(st, OS.D));
  }

  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    const d = b.dataset;
    const A = OS.actions;
    switch (d.act) {
      case 'sug': runSug(OS.ui.sugs[+d.i].act); break;
      case 'go': go(d.v); break;
      case 'sop': openModal(OS.views.sopModal(st, OS.D, d.id)); break;
      case 'close': closeModal(); break;
      case 'order': commit(A.order(st, d.id)); break;
      case 'arrive': commit(A.arrive(st, d.id)); break;
      case 'shift':
        if (st.role === 'staff') openModal(OS.views.swapModal(st, OS.D, d.id));
        else openModal(OS.views.shiftModal(st, OS.D, { id: d.id }));
        break;
      case 'addshift': openModal(OS.views.shiftModal(st, OS.D, { sid: d.sid, d: d.d })); break;
      case 'shift-save': {
        const s = +$('#sh-s').value;
        const en = +$('#sh-e').value;
        if (en <= s) { toast('下班時間要晚於上班時間'); return; }
        closeModal();
        commit(d.id ? A.editShift(st, { id: d.id, s, e: en }) : A.addShift(st, { sid: d.sid, d: +d.d, s, e: en }));
        break;
      }
      case 'shift-del': closeModal(); commit(A.editShift(st, { id: d.id, remove: true })); break;
      case 'swap-send': {
        const to = $('#sw-to').value;
        const why = $('#sw-why').value.trim().slice(0, 40);
        closeModal();
        commit(A.swapReq(st, { shift: d.id, to, why }));
        break;
      }
      case 'swap': commit(A.swapDecide(st, { id: d.id, ok: d.ok === '1' })); break;
      case 'reply': OS.ui.replying = d.id || null; render(); if (d.id) { const t = $(`#rp-${d.id}`); if (t) t.focus(); } break;
      case 'send': {
        const t = $(`#rp-${d.id}`);
        const text = (t && t.value.trim()) || '';
        if (!text) { toast('回覆內容是空的'); return; }
        OS.ui.replying = null;
        commit(A.reply(st, { id: d.id, text: text.slice(0, 400) }));
        break;
      }
      case 'rvf': OS.ui.rvf = d.f; render(); break;
      case 'docf': OS.ui.docf = d.c; render(); break;
      case 'qa': ask(d.q); break;
      case 'reprice': commit(A.reprice(st, { id: d.id, delta: +d.delta })); break;
      case 'note': commit(A.readNote(st, d.id)); break;
      case 'log': openDrawer(); break;
      case 'log-close': closeDrawer(); break;
      case 'adv': advance(+d.m); break;
      case 'toclose': advance(OS.END - st.clock); break;
      case 'dayend': openModal(OS.views.endModal(st, OS.D)); break;
      case 'reset': {
        st = OS.create(st.role);
        OS.ui.answer = null;
        OS.ui.replying = null;
        if (!modal.hidden) closeModal();
        commit('示範資料已重設到 12:30');
        break;
      }
      case 'role': setRole(d.r); break;
      default: break;
    }
  });
  document.addEventListener('change', (e) => {
    if (e.target.matches('[data-task]')) commit(OS.actions.toggleTask(st, e.target.dataset.task));
  });
  document.addEventListener('submit', (e) => {
    const f = e.target.closest('[data-form="ask"]');
    if (!f) return;
    e.preventDefault();
    ask(f.querySelector('input').value);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!modal.hidden) closeModal();
    else if (!drawer.hidden) closeDrawer();
  });
  scrim.addEventListener('click', () => { if (!modal.hidden) closeModal(); else closeDrawer(); });
  modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });

  const top = $('#top');
  const topRO = new ResizeObserver(() => document.documentElement.style.setProperty('--toph', `${top.offsetHeight}px`));
  topRO.observe(top);
  window.addEventListener('hashchange', route);
  route();
})();
