/* 正式營運版的外殼：登入、資料同步、路由、事件。
   有伺服器（/restaurant-os/api）時全店共用一份資料。只有直接打開檔案或網址加 ?local=1 才存在這台裝置（單機模式）；
   部署的網站連不上伺服器時不會悄悄改成單機模式（那樣登記的資料永遠不會同步），而是顯示「連不上伺服器」和重試。 */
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
  const REVOKEKEY = 'restaurant-os-live-revoke'; // 沒網路時登出的 token，連上後再作廢
  const SEENKEY = 'restaurant-os-live-seen';
  const DKEY = 'restaurant-os-demo-v1';
  const DMEKEY = 'restaurant-os-demo-me';
  const DOFFKEY = 'restaurant-os-demo-offset';
  const DSEENKEY = 'restaurant-os-demo-seen';
  const PINOK = /^\d{6,8}$/; // 新設的 PIN；登入時舊的 4–5 位數也可以，登入後會請他先改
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
  let temp = null; // 還在用臨時 PIN（或舊的 4–5 位 PIN，short）：{ name, title, short }，只能改 PIN 或登出
  let down = null; // 開啟時連不上伺服器：{ status } 或 { noDb, where }（沒接資料庫時伺服器回報是哪個 Vercel 專案、環境、部署）
  let syncedAt = null; // 最後一次成功拿到資料的時間（L.clock()）
  let offline = false; // 最近一次同步失敗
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
  // 臨時 PIN：隨機 6 位數，只顯示一次
  const randomPin = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1e6).padStart(6, '0');
  async function tempPins(n) { const out = []; for (let i = 0; i < n; i += 1) { const pin = randomPin(); out.push({ pin, hash: await hashPin(pin) }); } return out; }
  // 還在用臨時 PIN（或舊的 4–5 位 PIN）的人：只給改 PIN 畫面要的名字
  const sessionOf = (x, sid) => { const s = x.staff.find((y) => y.id === sid); return s.pinTemp ? { me: sid, pinTemp: true, short: !!s.pinShort, who: { name: s.name, title: s.title } } : { me: sid, state: L.visible(x, sid), pinTemp: false }; };
  async function prepPin(arg) {
    const a = { ...arg };
    delete a.pinHash; // 雜湊一律在這裡算，不收外面給的
    if (a.pin != null && a.pin !== '') {
      if (!PINOK.test(a.pin)) throw new Error('PIN 要 6–8 位數字');
      a.pinHash = await hashPin(a.pin);
    }
    delete a.pin;
    return a;
  }

  /* ---------- 這台裝置（單機模式） ---------- */
  const local = {
    mode: 'local',
    where: () => '這台裝置',
    load() { try { return JSON.parse(localStorage.getItem(LKEY)); } catch (e) { return null; } },
    save(x) { localStorage.setItem(LKEY, JSON.stringify(x)); },
    async config() { const x = this.load(); return { ready: !!x, store: x ? x.store.name : '', staff: x ? L.loginList(x) : [], persistent: true }; },
    async setup(o) {
      if (this.load()) throw new Error('這台裝置已經開通過了');
      const sample = o.sample ? await tempPins(OS.SEED.staff.length) : [];
      const x = L.create({ store: o.store, ownerName: o.name, ownerPin: await hashPin(o.pin), sample: o.sample, samplePins: sample.map((t) => t.hash) });
      this.save(x);
      localStorage.setItem(MEKEY, 'u1');
      return { ...(await this.session()), tempPins: x.staff.slice(1).map((s, i) => ({ id: s.id, name: s.name, title: s.title, pin: sample[i].pin })) };
    },
    async login(sid, pin) {
      const x = this.load();
      const s = x && x.staff.find((y) => y.id === sid && y.active);
      if (!s || !s.pin) throw new Error('找不到這個人');
      if ((await hashPin(pin, s.pin.split('$')[1])) !== s.pin) throw new Error('PIN 不對');
      // 舊的 4–5 位 PIN：先改成 6–8 位數才能用
      if (String(pin).length < 6 && !s.pinShort) { s.pinTemp = true; s.pinShort = true; this.save(x); }
      localStorage.setItem(MEKEY, sid);
      return this.session();
    },
    async session() {
      const x = this.load();
      const sid = localStorage.getItem(MEKEY);
      const s = x && x.staff.find((y) => y.id === sid && y.active);
      return s ? sessionOf(x, sid) : null;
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
      const bad = L.checkBackup(obj);
      if (bad) throw new Error(`這不是這個系統的備份檔，或檔案不完整（${bad}），沒有還原`);
      const cur = this.load();
      const fresh = await tempPins(obj.staff.filter((s) => !(cur && cur.staff.some((y) => y.id === s.id))).length);
      const given = [];
      obj.staff.forEach((s) => {
        const old = cur && cur.staff.find((y) => y.id === s.id);
        delete s.hasPin;
        if (old) { Object.assign(s, { pin: old.pin, tv: old.tv || 1, pinTemp: !!old.pinTemp }); return; }
        const t = fresh.shift();
        Object.assign(s, { pin: t.hash, tv: 1, pinTemp: true });
        if (s.active) given.push({ id: s.id, name: s.name, title: s.title, pin: t.pin });
      });
      obj.rev = (cur ? cur.rev : 0) + 1;
      this.save(obj);
      return { ...(await this.session()), tempPins: given };
    },
    async wipe() { localStorage.removeItem(LKEY); localStorage.removeItem(MEKEY); },
    logout() { localStorage.removeItem(MEKEY); },
  };

  /* ---------- 試用模式：範例店和 4 週資料，只在這台裝置；角色和時間可以直接切換 ---------- */
  const preset = (min) => { let k = 0; L.demo.times.forEach((x, i) => { if (min >= x.min) k = i; }); return k; };
  const demo = {
    mode: 'demo',
    where: () => '試用模式（範例資料，只在這台裝置）',
    load() { try { return JSON.parse(localStorage.getItem(DKEY)); } catch (e) { return null; } },
    save(x) { localStorage.setItem(DKEY, JSON.stringify(x)); },
    sid() { return localStorage.getItem(DMEKEY) || 'u2'; },
    clock(ts) { L.offset = ts - Date.now(); localStorage.setItem(DOFFKEY, String(L.offset)); },
    // 重新產生範例店，時間是今天的 min 分（台灣時間）；今天以前的通知當作看過了
    fresh(min) {
      const day = L.clock(Date.now()).date;
      const ts = L.demo.at(day, min);
      const x = L.demo.seed(ts);
      this.save(x);
      this.clock(ts);
      const seenAll = {};
      x.staff.forEach((p) => { const m = L.msgFor(x, p.id).find((y) => y.date < day); seenAll[p.id] = m ? m.id : 0; });
      localStorage.setItem(DSEENKEY, JSON.stringify(seenAll));
      return x;
    },
    async config() { const x = this.load(); return { ready: true, store: x ? x.store.name : '', staff: x ? L.loginList(x) : [], persistent: true, demo: true }; },
    async session() {
      let x = this.load();
      if (!x || !x.demo || x.demo.day !== L.clock().date) x = this.fresh(L.demo.times[L.demo.start].min);
      const sid = this.sid();
      return { me: sid, state: L.visible(x, sid) };
    },
    async act(type, arg) {
      const x = this.load();
      const msg = L.act(x, type, await prepPin(arg), this.sid());
      this.save(x);
      return { msg, ...(await this.session()) };
    },
    async as(sid) { localStorage.setItem(DMEKEY, sid); return this.session(); },
    login(sid) { return this.as(sid); },
    // 換到今天的 min 分：往後＝照每天的行程做到那個時間；往前＝重新產生
    async at(min) {
      const x = this.load();
      const now = L.clock();
      const ts = L.demo.at(now.date, min);
      if (x && x.demo && x.demo.day === now.date && ts >= now.ts) { L.demo.advance(x, now.ts, ts); this.save(x); this.clock(ts); } else this.fresh(min);
      return this.session();
    },
    async reset() { this.fresh(L.demo.times[preset(L.clock().min)].min); return this.session(); },
    async restore() { throw new Error('試用模式不能還原備份'); },
    async wipe() { this.exit(); },
    logout() {},
    exit() { [DKEY, DMEKEY, DOFFKEY, DSEENKEY].forEach((k) => localStorage.removeItem(k)); L.offset = 0; },
  };

  /* ---------- 伺服器（全店共用） ---------- */
  const server = {
    mode: 'server',
    where: () => '伺服器（全店共用）',
    tok: () => localStorage.getItem(TOKKEY),
    async req(path, body, ms) {
      const headers = { 'Content-Type': 'application/json' };
      if (this.tok()) headers.Authorization = `Bearer ${this.tok()}`;
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), ms || 15000);
      let r = null;
      try {
        r = await fetch(`api/${path}`, { method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined, cache: 'no-store', signal: ctl.signal });
      } catch (err) {
        const e = new Error('連不上伺服器，請確認網路後再試一次');
        e.offline = true;
        throw e;
      } finally { clearTimeout(t); }
      const j = await r.json().catch(() => ({}));
      if (r.status === 401) { localStorage.removeItem(TOKKEY); localStorage.removeItem(MEKEY); }
      if (!r.ok) { const e = new Error(j.error || `伺服器沒有回應（${r.status}）`); e.status = r.status; e.code = j.code; throw e; }
      return j;
    },
    keep(j) { if (j.token) localStorage.setItem(TOKKEY, j.token); if (j.me) localStorage.setItem(MEKEY, j.me); return j; },
    async config() { const c = await this.req('config'); this.flushRevoke(); return c; }, // 連得上伺服器：順便作廢沒網路時登出的 token
    // 沒網路時按登出：token 先記在 REVOKEKEY，下次連得上伺服器時再請伺服器讓它失效
    async flushRevoke() {
      const old = localStorage.getItem(REVOKEKEY);
      if (!old) return;
      try {
        const r = await fetch('api/logout', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${old}` }, body: '{}', cache: 'no-store' });
        if (r.ok) localStorage.removeItem(REVOKEKEY);
      } catch (e) { /* 還是連不上：下次再試 */ }
    },
    async setup(o) { return this.keep(await this.req('setup', o)); },
    async login(sid, pin) { return this.keep(await this.req('login', { sid, pin })); },
    async session() { if (!this.tok()) return null; try { return await this.req('state'); } catch (e) { if (e.status === 401) return null; throw e; } },
    async act(type, arg) { return this.keep(await this.req('action', { type, arg })); },
    restore(obj) { return this.req('restore', { state: obj }); },
    wipe(pin) { return this.req('wipe', { pin }); },
    // 先請伺服器讓這個 token 失效，再清掉這台的登入；all＝所有裝置都登出（沒成功就不清，讓他知道其他裝置還登入著）
    async logout(all) {
      if (this.tok()) {
        try { await this.req('logout', all ? { all: true } : {}, 6000); } catch (e) {
          if (all) throw e;
          if (e.offline) localStorage.setItem(REVOKEKEY, this.tok()); // 連不上：先清掉這台的登入，token 等連上再作廢
        }
      }
      localStorage.removeItem(TOKKEY);
      localStorage.removeItem(MEKEY);
    },
  };

  // 單機模式只給直接打開的檔案或明確加了 ?local=1；其他情況一律用伺服器，連不上就記在 down，顯示重試畫面
  async function detect() {
    if (/[?&]demo=1/.test(location.search)) return demo;
    if (location.protocol === 'file:' || /[?&]local=1/.test(location.search)) return local;
    down = null;
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 8000);
      const r = await fetch('api/config', { cache: 'no-store', signal: ctl.signal });
      clearTimeout(t);
      const j = await r.json().catch(() => null);
      if (r.ok && j && j.ok) { cfg = j; server.flushRevoke(); return server; }
      down = j && j.error === 'no_database' ? { noDb: true, where: j } : { status: r.status };
    } catch (e) { down = { status: 0 }; }
    return server;
  }

  /* ---------- 畫面 ---------- */
  const phaseName = (min) => { const p = OS.SEED.phases.find((x) => min >= x.s && min < x.e); return p ? p.name : min < OS.SEED.phases[0].s ? '還沒開店' : '打烊後'; };
  function renderClock() {
    const now = L.clock();
    $('#time').textContent = hm(now.min);
    $('#phase').textContent = phaseName(now.min);
    return now;
  }
  const seenKey = () => (api && api.mode === 'demo' ? DSEENKEY : SEENKEY);
  const seen = () => { try { return JSON.parse(localStorage.getItem(seenKey())) || {}; } catch (e) { return {}; } };
  function storageNote() {
    if (api.mode === 'demo') return '';
    if (api.mode === 'local') return '<p class="banner">單機模式：資料只存在這台裝置的瀏覽器，換手機看不到。要讓全店手機共用，請把網站部署到伺服器（說明在 docs/LIVE.md）。</p>';
    if (cfg.persistent === false) return '<p class="banner bad">伺服器還沒接資料庫（Vercel KV／Upstash）：資料可能在伺服器重啟後消失，請先完成設定再正式使用。</p>';
    return '';
  }
  function renderTop() {
    $('#store').innerHTML = `${esc(st ? st.store.name : cfg.store || '餐廳營運中樞')} <small>營運中樞${api && api.mode === 'demo' ? '・試用模式' : api && api.mode === 'local' ? '・單機模式' : ''}</small>`;
    renderDemo();
    if (!st || !D || !D.me) { $('#who').innerHTML = ''; return; }
    const unseen = D.msgs.filter((m) => m.id > (seen()[me] || 0)).length;
    $('#who').innerHTML = `<button class="tb bell" data-act="inbox" aria-label="通知">通知${unseen ? `<b>${unseen > 99 ? '99+' : unseen}</b>` : ''}</button><button class="tb solid" data-act="account">${esc(D.me.name)}・${L.ROLE[D.me.role]}</button>`;
  }
  // 試用列：直接切換角色和時間，不用登入
  function renderDemo() {
    const el = $('#demo');
    if (!api || api.mode !== 'demo' || !st || !D || !D.me) { el.hidden = true; el.innerHTML = ''; return; }
    const cur = preset(L.clock().min);
    el.hidden = false;
    el.innerHTML = `<span class="tag">試用</span><div class="seg roles" role="group" aria-label="切換角色">${L.demo.people.map((p) => { const s = st.staff.find((x) => x.id === p.sid); return `<button data-act="demoMe" data-id="${p.sid}" aria-pressed="${me === p.sid}">${p.label}<small>${esc(s ? s.name : '')}</small></button>`; }).join('')}</div>`
      + `<div class="seg times" role="group" aria-label="切換時間">${L.demo.times.map((x, i) => `<button data-act="demoTime" data-i="${i}" aria-pressed="${i === cur}"><span>${x.name}</span><small>${hm(x.min)}</small></button>`).join('')}</div>`
      + '<div class="seg tools"><button data-act="demoReset">重設</button><button data-act="demoExit">離開試用</button></div>';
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
    main.innerHTML = `${storageNote()}${V[view](st, D)}<p class="foot" id="foot">${footHtml()}</p>`;
  }
  // 頁尾：最後一次「成功」同步的時間；同步失敗時標示離線（畫面上的資料可能不是最新的）
  function footHtml() {
    const now = L.clock();
    const t = syncedAt ? `${syncedAt.date !== now.date ? `${L.md(syncedAt.date)} ` : ''}${hm(syncedAt.min)}` : '—';
    return `<span>資料在${esc(api.where())}・最後同步 ${t}</span>${offline ? '<b class="off">離線：連不上伺服器，畫面上的資料可能不是最新的，恢復連線後會自動更新</b>' : ''}`;
  }
  function renderFoot() { const f = $('#foot'); if (f) f.innerHTML = footHtml(); }
  function synced(ok) {
    if (ok) { syncedAt = L.clock(); offline = false; } else offline = true;
    renderFoot();
  }
  // 開啟時連不上伺服器（出錯、逾時、沒接資料庫）：不改用單機模式，請他重試
  function downScreen() {
    st = null; D = null; me = null;
    nav.hidden = true;
    renderTop();
    const w = down.where || {};
    const where = w.project ? `<br><small>要接的地方：Vercel 上網域是 <b>${esc(w.project)}</b> 的專案 → Storage → 連 Upstash（KV），環境勾 <b>${esc(w.env === 'production' ? 'Production' : w.env || 'Production')}</b> → 重新部署。目前的部署：${esc(w.deployment || '—')}</small>` : '';
    const body = down.noDb
      ? `<p class="banner bad">伺服器還沒接資料庫（Vercel KV／Upstash），資料存不起來，所以先停用，不讓你在會遺失的地方輸入資料。接好資料庫、重新部署後按「重試」。${where}</p>`
      : `<p class="note">現在連不到門市的伺服器${down.status ? `（${down.status}）` : ''}。為了不讓資料只存在這支手機、之後對不起來，連上之前不能登記；請確認網路後按「重試」。</p>`;
    main.innerHTML = `<section class="login"><h1>${down.noDb ? '伺服器還沒接資料庫' : '連不上伺服器'}</h1>${body}
      <div class="mt"><button class="btn p big" data-act="retry">重試</button></div>
      <p class="note mt">只是想看看？<a href="?demo=1">進入試用模式</a>（範例店，不會動到正式資料）</p></section>`;
  }
  function loginScreen() {
    st = null; D = null; me = null;
    nav.hidden = true;
    renderTop();
    if (!cfg.ready && cfg.noKey) {
      // 正式主機沒設定開通碼：伺服器不讓開通，這裡寫出要去哪裡設
      const envName = cfg.env === 'preview' ? 'Preview' : 'Production';
      main.innerHTML = `<section class="login"><h1>開通你的門市</h1>
        <p class="banner bad">正式主機還沒設定開通碼，為了不讓別人搶先開通，現在還不能開通。<br><small>要設定的地方：Vercel 上${cfg.project ? `網域是 <b>${esc(cfg.project)}</b> 的` : '這個'}專案 → Settings → Environment Variables → 新增 <b>RESTAURANT_SETUP_KEY</b>（值自己訂一組不好猜的開通碼），環境勾 <b>${envName}</b> → 重新部署。開通時輸入這組開通碼。目前的部署：${esc(cfg.deployment || '—')}</small></p>
        <div class="mt"><button class="btn p big" data-act="retry">設定好了，重新檢查</button></div>
        <div class="try mt"><b>還沒準備好？先試用範例店</b><p class="note">4 週的範例資料，可以直接切換老闆／店長／外場／廚房，和一天裡不同的時間，不會動到正式資料。</p><a class="btn big" href="?demo=1">進入試用模式</a></div></section>`;
      return;
    }
    if (!cfg.ready) {
      main.innerHTML = `<section class="login"><h1>開通你的門市</h1><p class="note">第一次使用：建立門市和老闆帳號。之後員工、店長、老闆都用「名字＋PIN」登入。</p>
        ${storageNote()}
        <form data-form="setup" autocomplete="off">
          <label class="field">門市名稱<input id="su-store" maxlength="24" required placeholder="例如：日日麵飯館 信義店"></label>
          <label class="field">你的名字（老闆）<input id="su-name" maxlength="12" required placeholder="例如：林老闆"></label>
          <div class="two"><label class="field">PIN（6–8 位數字）<input id="su-pin" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password" required></label><label class="field">再輸入一次<input id="su-pin2" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password" required></label></div>
          ${cfg.needKey ? '<label class="field">開通碼（部署時設定的 RESTAURANT_SETUP_KEY）<input id="su-key" autocomplete="off" required></label>' : ''}
          <label class="field row"><input type="checkbox" id="su-sample" checked> 先放範例員工、食材與 SOP（之後可以修改或停用；每位範例員工會拿到一組臨時 PIN，開通後只顯示一次）</label>
          <div class="mt"><button class="btn p big" type="submit">開通</button></div>
        </form>
        <div class="try mt"><b>還沒準備好？先試用範例店</b><p class="note">4 週的範例資料，可以直接切換老闆／店長／外場／廚房，和一天裡不同的時間，不會動到正式資料。</p><a class="btn big" href="?demo=1">進入試用模式</a></div></section>`;
      return;
    }
    const p = picked && cfg.staff.find((s) => s.id === picked);
    main.innerHTML = `<section class="login"><h1>${p ? `嗨，${esc(p.name)}` : '誰要登入？'}</h1><p class="note">${p ? '輸入你的 PIN。' : '點你的名字，再輸入 PIN。'}</p>
      ${storageNote()}
      ${p ? `<form data-form="login" class="mt"><input id="pin" class="pin" type="password" inputmode="numeric" maxlength="8" autocomplete="current-password" aria-label="PIN" placeholder="PIN"><div class="mt" style="display:flex;gap:8px"><button class="btn p big" type="submit">登入</button><button class="btn big" type="button" data-act="unpick">換人</button></div></form>`
    : `<div class="people mt">${cfg.staff.map((s) => `<button class="person" data-act="pick" data-id="${esc(s.id)}"><b>${esc(s.name)}</b><span>${esc(s.title)}</span></button>`).join('')}</div>`}
      ${p ? '' : '<p class="note mt">想先看看每個角色的畫面？<a href="?demo=1">進入試用模式</a>（範例店，不會動到正式資料）</p>'}</section>`;
    const pin = $('#pin');
    if (pin) pin.focus();
  }

  // 臨時 PIN（或舊的 4–5 位 PIN）：伺服器只准改 PIN，所以整個畫面就是改 PIN（不是可以關掉的對話框）
  function pinScreen() {
    st = null; D = null;
    nav.hidden = true;
    closeModal();
    renderTop();
    const why = temp.short ? '為了安全，PIN 現在至少要 6 位數字。請先改一組只有你知道的 6–8 位數字，改好就能繼續用。' : '你現在用的是臨時 PIN。請先改成只有你知道的 6–8 位數字，改好就能開始用。';
    main.innerHTML = `<section class="login"><h1>嗨，${esc(temp.name)}</h1><p class="note">${why}</p>
      <form data-form="pin" class="mt" autocomplete="off"><div class="two"><label class="field">新 PIN<input id="pn-1" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password"></label><label class="field">再輸入一次<input id="pn-2" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password"></label></div>
      <div class="mt" style="display:flex;gap:8px"><button class="btn p big" type="submit">儲存新 PIN</button><button class="btn big" type="button" data-act="logout">換人</button></div></form></section>`;
    const f = $('#pn-1');
    if (f) f.focus();
  }
  function take(res) {
    me = res.me || me;
    synced(true);
    if (res.pinTemp && !res.state) { temp = { ...(res.who || { name: '', title: '' }), short: !!res.short }; pinScreen(); return; }
    temp = null;
    st = res.state;
    if (st) L.cut = L.cutOf(st); // 這家店幾點換日：畫面上的時鐘、「今天」都照這個算
  }
  // 開通或還原後，把臨時 PIN 給老闆看這一次
  function showTempPins(res, why) { if (res && res.tempPins && res.tempPins.length) openModal(V.tempPins(res.tempPins, why)); }
  function savePin() {
    const a = val('#pn-1');
    if (!PINOK.test(a)) { toast('PIN 要 6–8 位數字'); return; }
    if (a !== val('#pn-2')) { toast('兩次輸入的 PIN 不一樣'); return; }
    run('setPin', { pin: a });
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
    view = h === 'map' ? 'sales' : V.NAME[h] ? h : 'today'; // 舊的「數字地圖」連結 → 報表
    window.scrollTo(0, 0);
    render();
  }
  function go(v) { if (location.hash.slice(1) === v) route(); else location.hash = v; }
  async function logout(all) {
    if (all) {
      try { await api.logout(true); toast('所有裝置都登出了，每台都要重新登入'); } catch (e) {
        if (e.status !== 401) { toast(`沒有登出其他裝置：${e.message || '請再試一次'}`); return; }
        await api.logout(); // 這個登入本來就失效了：照樣清掉這台的登入
      }
    } else await api.logout();
    picked = null;
    temp = null;
    closeModal();
    await refreshCfg();
    loginScreen();
  }

  // 打烊三步：盤點 → 日結 → 照建議叫貨，做完一步自動打開下一步
  const CLOSE_ACT = { count: 1, dayClose: 1, orderAll: 1 };
  function openClose(k) {
    ui.closing = true;
    openModal(k === 'count' ? V.countModal(st, D) : k === 'close' ? V.closeModal(st, D) : V.orderAllModal(st, D));
  }
  function closeNext(msg) {
    const step = L.flow(st, D).find((x) => x.k === 'close');
    const p = step && step.parts.find((x) => !x.done);
    if (p) { openClose(p.k); return; }
    ui.closing = false;
    toast(`${msg}・打烊三步都完成了`);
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
      if (ui.closing && CLOSE_ACT[type]) closeNext(res.msg); else ui.closing = false;
    } catch (e) {
      toast(e.message || '沒有成功，請再試一次');
      if (e.offline || e.status >= 500) synced(false);
      if (e.status === 401) { await refreshCfg(); loginScreen(); }
      if (e.code === 'pin_temp') { const res = await api.session().catch(() => null); if (res) take(res); }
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
      case 'close': ui.closing = false; closeModal(); break;
      case 'scrollTo': { const el = document.getElementById(d.id); if (el) el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); break; }
      case 'goWeek': ui.week = +d.w; closeModal(); go('schedule'); break;
      case 'closeStep': openClose(d.id); break;
      case 'closeSend': {
        if (!val('#cm-rev') || !val('#cm-orders')) { toast('營收和單數要填'); return; }
        run('dayClose', { date: D.now.date, rev: val('#cm-rev'), orders: val('#cm-orders'), dine: val('#cm-dine'), take: val('#cm-take'), deliv: val('#cm-deliv'), note: val('#cm-note') });
        break;
      }
      case 'orderOpen': m(V.orderAllModal(st, D, d.id || null)); break;
      case 'orderAllSend': {
        const ids = Array.from(document.querySelectorAll('#modal [data-oa]:checked')).map((el) => el.dataset.oa);
        if (!ids.length) { toast('至少勾一項'); return; }
        run('orderAll', { ids });
        break;
      }
      case 'countFill': document.querySelectorAll('#modal [data-count][data-est]').forEach((el) => { if (el.value === '') el.value = el.dataset.est; }); break;
      case 'demoMe': {
        if (busy) return;
        api.as(d.id).then((res) => { take(res); closeModal(); render(); toast(`現在是 ${D.me.name}（${D.me.title === L.ROLE[D.me.role] ? D.me.title : `${L.ROLE[D.me.role]}・${D.me.title}`}）的畫面`); });
        break;
      }
      case 'demoTime': {
        const i = +d.i;
        const cur = preset(L.clock().min);
        if (busy || i === cur) { if (i === cur) toast(`現在就是${L.demo.times[i].name}`); return; }
        if (i < cur && !sure('回到比較早的時間會重新產生範例資料，剛才的操作會不見。確定嗎？')) return;
        demoWork(() => api.at(L.demo.times[i].min), `時間跳到 ${hm(L.demo.times[i].min)}（${L.demo.times[i].name}）`);
        break;
      }
      case 'demoReset': if (sure('重新產生範例資料（角色和時間不變），剛才的操作會不見。確定嗎？')) demoWork(() => api.reset(), '範例資料已重設'); break;
      case 'demoExit': api.exit(); location.replace(location.pathname); break;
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
      case 'logoutAll': if (sure('登出所有裝置：你的每支手機、電腦都要重新輸入 PIN。確定嗎？')) logout(true); break;
      case 'retry': location.reload(); break;
      case 'account': m(api.mode === 'demo' ? `<h2>${esc(D.me.name)}</h2><p class="note">${L.ROLE[D.me.role]}・${esc(D.me.title)}・試用模式</p><p class="note">試用模式不用登入：用上方的試用列直接切換角色和時間。</p><div class="acts"><button class="btn" data-act="demoExit">離開試用</button><button class="btn p" data-act="close">關閉</button></div>` : `<h2>${esc(D.me.name)}</h2><p class="note">${L.ROLE[D.me.role]}・${esc(D.me.title)}・資料在${esc(api.where())}</p><div class="acts" style="justify-content:flex-start"><button class="btn" data-act="pin">改我的 PIN</button><button class="btn p" data-act="logout">登出／換人</button>${api.mode === 'server' ? '<button class="btn" data-act="logoutAll">登出所有裝置</button>' : ''}<button class="btn" data-act="close">關閉</button></div>${api.mode === 'server' ? '<p class="note mt">手機掉了或在別人的裝置登入過，按「登出所有裝置」。</p>' : ''}`); break;
      case 'inbox': {
        const s = seen();
        s[me] = D.msgs.length ? D.msgs[0].id : 0;
        localStorage.setItem(seenKey(), JSON.stringify(s));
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
      case 'countOpen': m(V.countModal(st, D)); break;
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
      case 'dayClose': if (!val('#dc-rev') || !val('#dc-orders')) { toast('營收和單數要填'); return; } run('dayClose', { date: val('#dc-date'), rev: val('#dc-rev'), orders: val('#dc-orders'), dine: val('#dc-dine'), take: val('#dc-take'), deliv: val('#dc-deliv'), note: val('#dc-note') }); break;
      case 'staffNew': m(V.staffModal(st, D, null)); break;
      case 'staffEdit': m(V.staffModal(st, D, d.id)); break;
      case 'staffSave': if (val('#sf-pin') && !PINOK.test(val('#sf-pin'))) { toast('PIN 要 6–8 位數字'); break; } run('staffSave', { id: d.id || null, name: val('#sf-name'), title: val('#sf-title'), role: val('#sf-role'), area: val('#sf-area'), wage: val('#sf-wage'), ft: val('#sf-ft') === '1', cap: val('#sf-cap'), pin: val('#sf-pin') }); break;
      case 'staffOff': if (sure('停用後他就不能登入，之後的班也會移除（打卡紀錄保留）。確定嗎？')) run('staffRemove', { id: d.id }); break;
      case 'pin': m(V.pinModal(st, D)); break;
      case 'pinSave': savePin(); break;
      case 'fixAtt': run('fixAtt', { id: d.id, out: +val(`#fx-${d.id}`) }); break;
      case 'doc': m(V.docModal(st, D, d.id, false)); break;
      case 'docNew': m(V.docModal(st, D, null, true, d.q)); break;
      case 'docEdit': m(V.docModal(st, D, d.id, true)); break;
      case 'docSave': run('docSave', { id: d.id || null, title: val('#dc-title'), cat: val('#dc-cat'), steps: $('#dc-steps').value, kw: val('#dc-kw') }); break;
      case 'qa': ask(d.q); break;
      case 'settings': run('settings', { name: val('#set-name'), target: val('#set-target'), base: val('#set-base'), capacity: val('#set-cap'), dayStart: val('#set-day') }); break;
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
  // 產生範例資料要一點時間：先讓提示畫出來再算
  function demoWork(fn, msg) {
    busy = true;
    toast('產生範例資料中…');
    setTimeout(async () => {
      try { const res = await fn(); take(res); closeModal(); render(); toast(msg); } catch (e) { toast(e.message || '沒有成功'); } finally { busy = false; }
    }, 30);
  }
  function ask(q) {
    const text = String(q || '').trim().slice(0, 60);
    if (!text) return;
    ui.ans = { q: text, ...OS.answer(text, st.docs) };
    run('ask', { q: text });
  }
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches('[data-task]')) run('task', { id: t.dataset.task, done: t.checked });
    else if (t.matches('[data-oa]')) { const n = Array.from(document.querySelectorAll('#modal [data-oa]:checked')).reduce((a, el) => a + Number(el.dataset.cost), 0); const out = $('#oa-sum'); if (out) out.textContent = OS.money(n); }
    else if (t.matches('[data-avail]')) run('setAvail', { d: +t.dataset.avail, v: t.value, sid: t.dataset.sid || null });
    else if (t.id === 'dc-date') { ui.closeDate = t.value; render(); }
    else if (t.id === 'restore' && t.files && t.files[0]) {
      t.files[0].text().then((txt) => {
        let obj = null;
        try { obj = JSON.parse(txt); } catch (err) { toast('檔案讀不出來'); return; }
        if (!sure('還原會用備份檔取代現在的資料，確定嗎？')) return;
        api.restore(obj).then((res) => { if (res && res.state) { take(res); render(); toast('已還原備份'); showTempPins(res, '備份裡有現在沒有的人。'); } else logout(); }).catch((err) => toast(err.message));
      });
    }
  });
  document.addEventListener('submit', async (e) => {
    const f = e.target.closest('[data-form]');
    if (!f) return;
    e.preventDefault();
    if (f.dataset.form === 'ask') { ask(f.querySelector('input').value); return; }
    if (f.dataset.form === 'pin') { savePin(); return; }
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
        if (!PINOK.test(pin)) { toast('PIN 要 6–8 位數字'); return; }
        if (pin !== val('#su-pin2')) { toast('兩次輸入的 PIN 不一樣'); return; }
        res = await api.setup({ store: val('#su-store'), name: val('#su-name'), pin, sample: $('#su-sample').checked, key: val('#su-key') });
        toast('開通完成！先到「人員」把大家的名字和 PIN 設好');
      }
      if (res) { take(res); picked = null; view = 'today'; if (location.hash !== '#today') location.hash = 'today'; route(); showTempPins(res, '這些是範例員工的臨時 PIN。'); }
    } catch (err) {
      toast(err.message || '沒有成功');
      const pin = $('#pin');
      if (pin) { pin.value = ''; pin.focus(); }
    } finally { busy = false; }
  });
  const dismiss = () => { ui.closing = false; closeModal(); };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') dismiss(); });
  scrim.addEventListener('click', dismiss);
  modal.addEventListener('click', (e) => { if (e.target === modal) dismiss(); });
  window.addEventListener('hashchange', () => { if (st) { route(); sync(); } }); // 換頁時順便拿最新資料

  /* ---------- 時鐘與同步 ---------- */
  const typing = () => { const a = document.activeElement; return !!a && main.contains(a) && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName); };
  async function sync() {
    if (!st || busy || document.hidden || !modal.hidden || typing()) return;
    try {
      const res = await api.session();
      if (!res) { await refreshCfg(); loginScreen(); return; }
      if (res.pinTemp && !res.state) { take(res); return; }
      if (res.state.rev !== st.rev) { take(res); render(); } else synced(true);
    } catch (e) { synced(false); } // 離線：頁尾標示，下次再試
  }
  function tick() {
    const now = renderClock();
    if (now.min !== lastMin) { lastMin = now.min; if (st && modal.hidden && !typing()) render(); }
  }
  window.addEventListener('storage', (e) => { if (api && ((api.mode === 'local' && e.key === LKEY) || (api.mode === 'demo' && e.key === DKEY))) sync(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });

  const top = $('#top');
  new ResizeObserver(() => document.documentElement.style.setProperty('--toph', `${top.offsetHeight}px`)).observe(top);

  (async function boot() {
    renderClock();
    api = await detect();
    OS.lapp = { mode: api.mode, where: api.where };
    if (api === demo) { L.offset = Number(localStorage.getItem(DOFFKEY)) || 0; renderClock(); }
    if (api === local || api === demo) cfg = await api.config();
    if (down) downScreen();
    else {
      const res = await api.session().catch(() => null);
      if (res && (res.state || res.pinTemp)) { take(res); route(); } else loginScreen();
    }
    setInterval(tick, 15000);
    setInterval(sync, api.mode === 'server' ? 20000 : 60000);
  }());
})();
