/* 正式營運版的外殼：登入、資料同步、路由、事件。
   有伺服器（/restaurant-os/api）時全店共用一份資料；直接打開檔案或在預覽裡，就存在這台裝置（單機試用）。 */
(function () {
  const OS = window.OS;
  const L = OS.live;
  const V = OS.lv;
  const ui = OS.lui;
  const esc = OS.esc;
  const { hm } = OS;
  const $ = (s) => document.querySelector(s);
  const val = (s) => { const el = $(s); return el ? el.value.trim() : ''; };
  const main = $('#main');
  const nav = $('#nav');
  const modal = $('#modal');
  const scrim = $('#scrim');
  const LKEY = 'restaurant-os-live-v1';
  const MEKEY = 'restaurant-os-live-me';
  const TOKKEY = 'restaurant-os-live-token';
  const SEENKEY = 'restaurant-os-live-seen';
  const PINOK = /^\d{4,8}$/;
  let api = null;
  let cfg = { ready: false, staff: [] };
  let st = null;
  let me = null;
  let D = null;
  let view = 'today';
  let picked = null;
  let busy = false;
  let toastT = 0;
  let lastFocus = null;
  let lastMin = -1;
  let pinAsked = false;
  let noDb = false;
  let dbWhere = null; // 伺服器回報自己是哪個 Vercel 專案、哪種環境、哪一次部署（沒接資料庫時用來指路）
  let whyStack = []; // 數字說明裡一路點下去的路徑，給「上一個」用
  let whyCur = null;

  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.remove('on'), 3200);
  }

  /* ---------- PIN 雜湊（這台裝置模式用；伺服器模式由伺服器雜湊） ---------- */
  const hex = (buf) => Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  async function hashPin(pin, salt0) {
    const salt = salt0 || hex(crypto.getRandomValues(new Uint8Array(8)));
    const data = new TextEncoder().encode(`${salt}:${pin}`);
    if (window.crypto && crypto.subtle) return `sha256$${salt}$${hex(await crypto.subtle.digest('SHA-256', data))}`;
    let h = 2166136261;
    data.forEach((b) => { h ^= b; h = Math.imul(h, 16777619) >>> 0; });
    return `fnv$${salt}$${h.toString(16)}`;
  }
  async function prepPin(arg) {
    const a = { ...arg };
    if (a.pin != null && a.pin !== '') {
      if (!PINOK.test(a.pin)) throw new Error('PIN 要 4–8 位數字');
      a.pinHash = await hashPin(a.pin);
    }
    delete a.pin;
    return a;
  }

  /* ---------- 這台裝置（單機試用） ---------- */
  const local = {
    mode: 'local',
    where: () => '這台裝置',
    load() { try { return JSON.parse(localStorage.getItem(LKEY)); } catch (e) { return null; } },
    save(x) { localStorage.setItem(LKEY, JSON.stringify(x)); },
    async config() { const x = this.load(); return { ready: !!x, store: x ? x.store.name : '', staff: x ? L.loginList(x) : [], persistent: true, sample: !!x && x.staff.some((s) => s.pinTemp && s.role !== 'owner') }; },
    async setup(o) {
      if (this.load()) throw new Error('這台裝置已經開通過了');
      const x = L.create({ store: o.store, ownerName: o.name, ownerPin: await hashPin(o.pin), sample: o.sample, samplePin: await hashPin('1234') });
      this.save(x);
      localStorage.setItem(MEKEY, 'u1');
      return this.session();
    },
    async login(sid, pin) {
      const x = this.load();
      const s = x && x.staff.find((y) => y.id === sid && y.active);
      if (!s || !s.pin) throw new Error('找不到這個人');
      if ((await hashPin(pin, s.pin.split('$')[1])) !== s.pin) throw new Error('PIN 不對');
      localStorage.setItem(MEKEY, sid);
      return this.session();
    },
    async session() {
      const x = this.load();
      const sid = localStorage.getItem(MEKEY);
      const s = x && x.staff.find((y) => y.id === sid && y.active);
      return s ? { me: sid, state: L.visible(x, sid), pinTemp: !!s.pinTemp } : null;
    },
    async act(type, arg) {
      const x = this.load();
      const sid = localStorage.getItem(MEKEY);
      if (!x || !sid) { const e = new Error('請重新登入'); e.status = 401; throw e; }
      const msg = L.act(x, type, await prepPin(arg), sid);
      this.save(x);
      return { msg, ...(await this.session()) };
    },
    async restore(obj) {
      if (!L.validate(obj)) throw new Error('這不是這個系統的備份檔');
      const cur = this.load();
      const tmp = await hashPin('1234');
      obj.staff.forEach((s) => {
        const old = cur && cur.staff.find((y) => y.id === s.id);
        Object.assign(s, { pin: (old && old.pin) || tmp, tv: (old && old.tv) || 1 });
        if (!old) s.pinTemp = true;
        delete s.hasPin;
      });
      obj.rev = (cur ? cur.rev : 0) + 1;
      this.save(obj);
      return this.session();
    },
    async wipe() { localStorage.removeItem(LKEY); localStorage.removeItem(MEKEY); },
    logout() { localStorage.removeItem(MEKEY); },
  };

  /* ---------- 伺服器（全店共用） ---------- */
  const server = {
    mode: 'server',
    where: () => '伺服器（全店共用）',
    tok: () => localStorage.getItem(TOKKEY),
    async req(path, body) {
      const headers = { 'Content-Type': 'application/json' };
      if (this.tok()) headers.Authorization = `Bearer ${this.tok()}`;
      const r = await fetch(`api/${path}`, { method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
      const j = await r.json().catch(() => ({}));
      if (r.status === 401) { localStorage.removeItem(TOKKEY); localStorage.removeItem(MEKEY); }
      if (!r.ok) { const e = new Error(j.error || `伺服器沒有回應（${r.status}）`); e.status = r.status; throw e; }
      return j;
    },
    keep(j) { if (j.token) localStorage.setItem(TOKKEY, j.token); if (j.me) localStorage.setItem(MEKEY, j.me); return j; },
    config() { return this.req('config'); },
    async setup(o) { return this.keep(await this.req('setup', o)); },
    async login(sid, pin) { return this.keep(await this.req('login', { sid, pin })); },
    async session() { if (!this.tok()) return null; try { return await this.req('state'); } catch (e) { if (e.status === 401) return null; throw e; } },
    async act(type, arg) { return this.keep(await this.req('action', { type, arg })); },
    restore(obj) { return this.req('restore', { state: obj }); },
    wipe(pin) { return this.req('wipe', { pin }); },
    logout() { this.req('logout', {}).catch(() => {}); localStorage.removeItem(TOKKEY); localStorage.removeItem(MEKEY); },
  };

  async function detect() {
    if (location.protocol === 'file:' || /[?&]local=1/.test(location.search)) return local;
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 4000);
      const r = await fetch('api/config', { cache: 'no-store', signal: ctl.signal });
      clearTimeout(t);
      const j = await r.json().catch(() => null);
      if (r.ok && j && j.ok) { cfg = j; return server; }
      if (j && j.error === 'no_database') { noDb = true; dbWhere = j; }
    } catch (e) { /* 沒有伺服器：用這台裝置 */ }
    return local;
  }

  /* ---------- 畫面 ---------- */
  const phaseName = (min) => { const p = OS.SEED.phases.find((x) => min >= x.s && min < x.e); return p ? p.name : min < OS.SEED.phases[0].s ? '還沒開店' : '打烊後'; };
  function renderClock() {
    const now = L.clock();
    $('#time').textContent = hm(now.min);
    $('#phase').textContent = phaseName(now.min);
    return now;
  }
  const seen = () => { try { return JSON.parse(localStorage.getItem(SEENKEY)) || {}; } catch (e) { return {}; } };
  function storageNote() {
    if (api.mode === 'local' && noDb) {
      const w = dbWhere || {};
      const where = w.project ? `<br><small>要接的地方：Vercel 上網域是 <b>${esc(w.project)}</b> 的專案 → Storage → 連 Upstash（KV），環境勾 <b>${esc(w.env === 'production' ? 'Production' : w.env || 'Production')}</b> → 重新部署。目前的部署：${esc(w.deployment || '—')}</small>` : '';
      return `<p class="banner bad">伺服器還沒接資料庫（Vercel KV／Upstash），所以先用單機試用：資料只存在這台裝置。接好資料庫後重新整理，就會變成全店共用。${where}</p>`;
    }
    if (api.mode === 'local') return '<p class="banner">單機試用：資料只存在這台裝置的瀏覽器，換手機看不到。要讓全店手機共用，請把網站部署到伺服器（說明在 docs/LIVE.md）。</p>';
    if (cfg.persistent === false) return '<p class="banner bad">伺服器還沒接資料庫（Vercel KV／Upstash）：資料可能在伺服器重啟後消失，請先完成設定再正式使用。</p>';
    return '';
  }
  function renderTop() {
    $('#store').innerHTML = `${esc(st ? st.store.name : cfg.store || '餐廳營運中樞')} <small>營運中樞${api && api.mode === 'local' ? '・單機試用' : ''}</small>`;
    if (!st || !D || !D.me) { $('#who').innerHTML = ''; return; }
    const unseen = D.msgs.filter((m) => m.id > (seen()[me] || 0)).length;
    $('#who').innerHTML = `<button class="tb bell" data-act="inbox" aria-label="通知">通知${unseen ? `<b>${unseen > 99 ? '99+' : unseen}</b>` : ''}</button><button class="tb solid" data-act="account">${esc(D.me.name)}・${L.ROLE[D.me.role]}</button>`;
  }
  function renderNav(views) {
    nav.hidden = false;
    nav.innerHTML = views.map((v) => {
      const n = D.alerts.filter((a) => a.view === v).length;
      return `<a href="#${v}" ${v === view ? 'aria-current="page"' : ''}>${V.NAME[v]}${n ? `<span class="n">${n}</span>` : ''}</a>`;
    }).join('') + `<div class="who">${esc(D.me.name)}<br>${L.ROLE[D.me.role]}・${esc(D.me.title)}</div>`;
    const cur = nav.querySelector('[aria-current]');
    if (cur && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = cur.offsetLeft - (nav.clientWidth - cur.offsetWidth) / 2;
  }
  function render() {
    if (!st) return;
    D = L.derive(st, me);
    OS.lD = D;
    if (!D.me) { logout(); return; }
    const views = V.NAV[D.me.role];
    if (!views.includes(view)) view = 'today';
    renderClock();
    renderTop();
    renderNav(views);
    main.innerHTML = `${storageNote()}${V[view](st, D)}<p class="foot"><span>資料在${esc(api.where())}・${hm(D.now.min)} 更新</span><a class="btn sm" href="demo.html">看示範（模擬一天）</a></p>`;
  }
  function loginScreen() {
    st = null; D = null; me = null;
    nav.hidden = true;
    renderTop();
    if (!cfg.ready) {
      main.innerHTML = `<section class="login"><h1>開通你的門市</h1><p class="note">第一次使用：建立門市和老闆帳號。之後員工、店長、老闆都用「名字＋PIN」登入。</p>
        ${storageNote()}
        <form data-form="setup" autocomplete="off">
          <label class="field">門市名稱<input id="su-store" maxlength="24" required placeholder="例如：日日麵飯館 信義店"></label>
          <label class="field">你的名字（老闆）<input id="su-name" maxlength="12" required placeholder="例如：林老闆"></label>
          <div class="two"><label class="field">PIN（4–8 位數字）<input id="su-pin" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password" required></label><label class="field">再輸入一次<input id="su-pin2" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password" required></label></div>
          ${cfg.needKey ? '<label class="field">開通碼（部署時設定的 RESTAURANT_SETUP_KEY）<input id="su-key" autocomplete="off"></label>' : ''}
          <label class="field row"><input type="checkbox" id="su-sample" checked> 先放範例員工、食材與 SOP（之後可以修改或停用；範例員工的 PIN 都是 1234）</label>
          <div class="mt"><button class="btn p big" type="submit">開通</button></div>
        </form>
        <p class="note mt">想先看看整套怎麼聯動？<a href="demo.html">看示範（模擬一天）</a></p></section>`;
      return;
    }
    const groups = ['owner', 'manager', 'staff'].map((r) => ({ r, list: cfg.staff.filter((s) => s.role === r) })).filter((g) => g.list.length);
    const p = picked && cfg.staff.find((s) => s.id === picked);
    main.innerHTML = `<section class="login"><h1>${p ? `嗨，${esc(p.name)}` : '誰要登入？'}</h1><p class="note">${p ? '輸入你的 PIN。' : '點你的名字，再輸入 PIN。'}</p>
      ${storageNote()}
      ${p ? `<form data-form="login" class="mt"><input id="pin" class="pin" type="password" inputmode="numeric" maxlength="8" autocomplete="current-password" aria-label="PIN" placeholder="PIN"><div class="mt" style="display:flex;gap:8px"><button class="btn p big" type="submit">登入</button><button class="btn big" type="button" data-act="unpick">換人</button></div></form>`
    : groups.map((g) => `<h2 class="mt" style="font-size:15px">${L.ROLE[g.r]}</h2><div class="people">${g.list.map((s) => `<button class="person" data-act="pick" data-id="${esc(s.id)}"><b>${esc(s.name)}</b><span>${esc(s.title)}</span></button>`).join('')}</div>`).join('')}
      ${cfg.sample && !p ? '<p class="note mt">範例員工的 PIN 都是 1234，第一次登入會請他改成自己的。</p>' : ''}
      <p class="note mt"><a href="demo.html">看示範（模擬一天）</a></p></section>`;
    const pin = $('#pin');
    if (pin) pin.focus();
  }

  function take(res) {
    st = res.state;
    me = res.me || me;
    if (res.pinTemp && !pinAsked) { pinAsked = true; setTimeout(() => openModal(V.pinModal(st, L.derive(st, me), true)), 50); }
  }
  async function refreshCfg() { cfg = await api.config().catch(() => cfg); }

  /* ---------- 對話框與路由 ---------- */
  function openModal(html) {
    if (modal.hidden) lastFocus = document.activeElement; // 對話框裡換內容時，關閉後仍回到原本的按鈕
    modal.innerHTML = `<div class="box" role="dialog" aria-modal="true" tabindex="-1">${html}</div>`;
    modal.hidden = false;
    scrim.hidden = false;
    const box = modal.firstElementChild;
    // 數字說明比較長：焦點放在框本身，從標題和數字開始看（手機上不會一打開就捲到底下的按鈕）
    const f = box.querySelector('.why') ? null : box.querySelector('input,select,textarea,.btn.p,.btn');
    if (f) f.focus(); else box.focus({ preventScroll: true });
    box.scrollTop = 0;
  }
  function closeModal() {
    if (modal.hidden) return;
    modal.hidden = true;
    modal.innerHTML = '';
    scrim.hidden = true;
    if (lastFocus && lastFocus.focus && document.contains(lastFocus)) lastFocus.focus();
  }
  function route() {
    const h = location.hash.slice(1);
    view = V.NAME[h] ? h : 'today';
    window.scrollTo(0, 0);
    render();
  }
  function go(v) { if (location.hash.slice(1) === v) route(); else location.hash = v; }
  async function logout() {
    api.logout();
    picked = null;
    pinAsked = false;
    closeModal();
    await refreshCfg();
    loginScreen();
  }

  async function run(type, arg, keepModal) {
    if (busy) return;
    busy = true;
    try {
      const res = await api.act(type, arg || {});
      take(res);
      if (!keepModal) closeModal();
      render();
      toast(res.msg);
    } catch (e) {
      toast(e.message || '沒有成功，請再試一次');
      if (e.status === 401) { await refreshCfg(); loginScreen(); }
    } finally { busy = false; }
  }
  const sure = (msg) => window.confirm(msg);

  /* ---------- 事件 ---------- */
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    const d = b.dataset;
    const m = (html) => openModal(html);
    switch (d.act) {
      case 'go': closeModal(); go(d.v); break;
      case 'close': closeModal(); break;
      case 'why': {
        const n = L.why(st, D, d.k, d.a);
        if (!n) { toast('這個數字只有店長和老闆看得到'); break; }
        const inside = !modal.hidden && modal.querySelector('.why');
        if (inside && whyCur) whyStack.push(whyCur); else whyStack = [];
        whyCur = [d.k, d.a];
        m(V.why(st, D, n, whyStack.length > 0));
        break;
      }
      case 'whyBack': {
        const prev = whyStack.pop();
        const n = prev && L.why(st, D, prev[0], prev[1]);
        if (n) { whyCur = prev; m(V.why(st, D, n, whyStack.length > 0)); }
        break;
      }
      case 'pick': picked = d.id; loginScreen(); break;
      case 'unpick': picked = null; loginScreen(); break;
      case 'logout': logout(); break;
      case 'account': m(`<h2>${esc(D.me.name)}</h2><p class="note">${L.ROLE[D.me.role]}・${esc(D.me.title)}・資料在${esc(api.where())}</p><div class="acts" style="justify-content:flex-start"><button class="btn" data-act="pin">改我的 PIN</button><button class="btn p" data-act="logout">登出／換人</button><button class="btn" data-act="close">關閉</button></div>`); break;
      case 'inbox': {
        const s = seen();
        s[me] = D.msgs.length ? D.msgs[0].id : 0;
        localStorage.setItem(SEENKEY, JSON.stringify(s));
        renderTop();
        m(V.inbox(st, D));
        break;
      }
      case 'clockIn': run('clockIn'); break;
      case 'clockOut': if (sure('確定要打下班卡嗎？')) run('clockOut'); break;
      case 'readNote': run('readNote', { id: d.id }); break;
      case 'noteNew': m(V.noteModal(st, D)); break;
      case 'noteSend': run('note', { title: val('#nt-title'), body: val('#nt-body') }); break;
      case 'week': ui.week = +d.w; render(); break;
      case 'auto': if (!OS.sched.shifts(D.v, ui.week).length || sure('重新產生會取代目前的草稿與還沒開始的班，確定嗎？')) run('autoSchedule', { w: ui.week }); break;
      case 'publish': run('publish', { w: ui.week }); break;
      case 'clearWeek': if (sure(`確定清除${ui.week ? '下週' : '本週還沒到'}的班嗎？`)) run('clearWeek', { w: ui.week }); break;
      case 'shift': m(D.mgr ? V.shiftModal(st, D, { id: d.id }) : V.swapModal(st, D, d.id)); break;
      case 'addshift': m(V.shiftModal(st, D, { sid: d.sid, date: d.date })); break;
      case 'tpl': $('#sh-s').value = d.s; $('#sh-e').value = d.e; break;
      case 'shiftSave': {
        const s = +$('#sh-s').value;
        const en = +$('#sh-e').value;
        if (en <= s) { toast('下班時間要晚於上班時間'); return; }
        run(d.id ? 'editShift' : 'addShift', d.id ? { id: d.id, s, e: en } : { sid: d.sid, date: d.date, s, e: en });
        break;
      }
      case 'shiftDel': if (sure('確定刪除這個班？')) run('editShift', { id: d.id, remove: true }); break;
      case 'swapSend': run('swapReq', { shift: d.id, to: val('#sw-to'), why: val('#sw-why') }); break;
      case 'leave': run('leaveDecide', { id: d.id, ok: d.ok === '1' }); break;
      case 'swap': run('swapDecide', { id: d.id, ok: d.ok === '1' }); break;
      case 'leaveSend': run('leaveReq', { date: val('#lv-day'), why: val('#lv-why') }); break;
      case 'receive': m(V.receiveModal(st, D, d.id)); break;
      case 'receiveOk': run('receive', { id: d.id, qty: +val('#rc-qty') }); break;
      case 'order': m(V.orderModal(st, D, d.id)); break;
      case 'orderSend': run('order', { iid: d.id, qty: +val('#po-qty') }); break;
      case 'ingNew': m(V.ingModal(st, D, null)); break;
      case 'ingEdit': m(V.ingModal(st, D, d.id)); break;
      case 'ingSave': run('ingSave', { id: d.id || null, name: val('#ig-name'), unit: val('#ig-unit'), safety: val('#ig-safety'), par: val('#ig-par'), step: val('#ig-step'), cost: val('#ig-cost'), sup: val('#ig-sup'), lead: val('#ig-lead'), stock: $('#ig-stock') ? val('#ig-stock') : null }); break;
      case 'ingDel': if (sure('確定刪除這項食材？')) run('ingRemove', { id: d.id }); break;
      case 'count': {
        const vals = {};
        let bad = false;
        document.querySelectorAll('[data-count]').forEach((el) => {
          if (el.value === '') return;
          const v = parseFloat(el.value);
          if (!Number.isFinite(v) || v < 0) bad = true; else vals[el.dataset.count] = v;
        });
        if (bad) { toast('實盤數量要填 0 以上的數字'); return; }
        if (!Object.keys(vals).length) { toast('至少填一項實盤數量'); return; }
        run('count', { vals });
        break;
      }
      case 'dayClose': run('dayClose', { date: val('#dc-date'), rev: val('#dc-rev'), orders: val('#dc-orders'), dine: val('#dc-dine'), take: val('#dc-take'), deliv: val('#dc-deliv'), note: val('#dc-note') }); break;
      case 'staffNew': m(V.staffModal(st, D, null)); break;
      case 'staffEdit': m(V.staffModal(st, D, d.id)); break;
      case 'staffSave': run('staffSave', { id: d.id || null, name: val('#sf-name'), title: val('#sf-title'), role: val('#sf-role'), area: val('#sf-area'), wage: val('#sf-wage'), ft: val('#sf-ft') === '1', cap: val('#sf-cap'), pin: val('#sf-pin') }); break;
      case 'staffOff': if (sure('停用後他就不能登入，之後的班也會移除（打卡紀錄保留）。確定嗎？')) run('staffRemove', { id: d.id }); break;
      case 'pin': m(V.pinModal(st, D, false)); break;
      case 'pinSave': {
        const a = val('#pn-1');
        if (!PINOK.test(a)) { toast('PIN 要 4–8 位數字'); return; }
        if (a !== val('#pn-2')) { toast('兩次輸入的 PIN 不一樣'); return; }
        run('setPin', { pin: a });
        break;
      }
      case 'fixAtt': run('fixAtt', { id: d.id, out: +val(`#fx-${d.id}`) }); break;
      case 'doc': m(V.docModal(st, D, d.id, false)); break;
      case 'docNew': m(V.docModal(st, D, null, true)); break;
      case 'docEdit': m(V.docModal(st, D, d.id, true)); break;
      case 'docSave': run('docSave', { id: d.id || null, title: val('#dc-title'), cat: val('#dc-cat'), steps: $('#dc-steps').value, kw: val('#dc-kw') }); break;
      case 'qa': ask(d.q); break;
      case 'settings': run('settings', { name: val('#set-name'), target: val('#set-target'), base: val('#set-base'), capacity: val('#set-cap') }); break;
      case 'taskNew': m(V.taskModal(st, D, null)); break;
      case 'taskEdit': m(V.taskModal(st, D, d.id)); break;
      case 'taskSave': run('taskSave', { id: d.id || null, title: val('#tk-title'), due: +val('#tk-due'), area: val('#tk-area'), sop: val('#tk-sop'), today: !!($('#tk-today') && $('#tk-today').checked) }); break;
      case 'taskDel': if (sure('確定刪除這個任務？')) run('taskRemove', { id: d.id }); break;
      case 'export': {
        const blob = new Blob([JSON.stringify(st, null, 1)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `restaurant-backup-${D.now.date}.json`;
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
        toast('備份已下載（不含 PIN）');
        break;
      }
      case 'wipe': {
        if (!sure('會刪除這家店的全部資料（員工、班表、打卡、日結），而且不能復原。確定嗎？')) return;
        const pin = api.mode === 'server' ? window.prompt('請輸入你的 PIN 確認') : '';
        if (api.mode === 'server' && !pin) return;
        api.wipe(pin).then(async () => { await logout(); toast('資料已清除'); }).catch((err) => toast(err.message));
        break;
      }
      default: break;
    }
  });
  function ask(q) {
    const text = String(q || '').trim().slice(0, 60);
    if (!text) return;
    ui.ans = { q: text, ...OS.answer(text, st.docs) };
    run('ask', { q: text });
  }
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches('[data-task]')) run('task', { id: t.dataset.task, done: t.checked });
    else if (t.matches('[data-avail]')) run('setAvail', { d: +t.dataset.avail, v: t.value, sid: t.dataset.sid || null });
    else if (t.id === 'dc-date') { ui.closeDate = t.value; render(); }
    else if (t.id === 'restore' && t.files && t.files[0]) {
      t.files[0].text().then((txt) => {
        let obj = null;
        try { obj = JSON.parse(txt); } catch (err) { toast('檔案讀不出來'); return; }
        if (!sure('還原會用備份檔取代現在的資料，確定嗎？')) return;
        api.restore(obj).then((res) => { if (res && res.state) { take(res); render(); toast('已還原備份'); } else logout(); }).catch((err) => toast(err.message));
      });
    }
  });
  document.addEventListener('submit', async (e) => {
    const f = e.target.closest('[data-form]');
    if (!f) return;
    e.preventDefault();
    if (f.dataset.form === 'ask') { ask(f.querySelector('input').value); return; }
    if (busy) return;
    busy = true;
    try {
      let res = null;
      if (f.dataset.form === 'login') {
        const pin = val('#pin');
        if (!pin) { toast('請輸入 PIN'); return; }
        res = await api.login(picked, pin);
      } else if (f.dataset.form === 'setup') {
        const pin = val('#su-pin');
        if (!PINOK.test(pin)) { toast('PIN 要 4–8 位數字'); return; }
        if (pin !== val('#su-pin2')) { toast('兩次輸入的 PIN 不一樣'); return; }
        res = await api.setup({ store: val('#su-store'), name: val('#su-name'), pin, sample: $('#su-sample').checked, key: val('#su-key') });
        toast('開通完成！先到「員工與出勤」把大家的名字和 PIN 設好');
      }
      if (res) { take(res); picked = null; view = 'today'; if (location.hash !== '#today') location.hash = 'today'; route(); }
    } catch (err) {
      toast(err.message || '沒有成功');
      const pin = $('#pin');
      if (pin) { pin.value = ''; pin.focus(); }
    } finally { busy = false; }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });
  scrim.addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
  window.addEventListener('hashchange', () => { if (st) { route(); sync(); } }); // 換頁時順便拿最新資料

  /* ---------- 時鐘與同步 ---------- */
  const typing = () => { const a = document.activeElement; return !!a && main.contains(a) && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName); };
  async function sync() {
    if (!st || busy || document.hidden || !modal.hidden || typing()) return;
    try {
      const res = await api.session();
      if (!res) { await refreshCfg(); loginScreen(); return; }
      if (res.state.rev !== st.rev) { take(res); render(); }
    } catch (e) { /* 離線時下次再試 */ }
  }
  function tick() {
    const now = renderClock();
    if (now.min !== lastMin) { lastMin = now.min; if (st && modal.hidden && !typing()) render(); }
  }
  window.addEventListener('storage', (e) => { if (api && api.mode === 'local' && e.key === LKEY) sync(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });

  const top = $('#top');
  new ResizeObserver(() => document.documentElement.style.setProperty('--toph', `${top.offsetHeight}px`)).observe(top);

  (async function boot() {
    renderClock();
    api = await detect();
    OS.lapp = { mode: api.mode, where: api.where };
    if (api === local) cfg = await local.config();
    const res = await api.session().catch(() => null);
    if (res && res.state) { take(res); route(); } else loginScreen();
    setInterval(tick, 15000);
    setInterval(sync, api.mode === 'server' ? 20000 : 60000);
  }());
})();
