/* 正式營運版的外殼：登入、資料同步、路由、事件。
   有伺服器（/restaurant-os/api）時全店共用一份資料；直接打開檔案或在預覽裡，就存在這台裝置（單機模式）。 */
(function () {
  const OS = window.OS;
  const L = OS.live;
  const V = OS.lv;
  const H = OS.hq;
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
  const REVKEY = 'restaurant-os-live-revoke'; // 沒網路時登出的 token：下次連上伺服器時再送 /logout 讓它失效
  const ATKEY = 'restaurant-os-live-at'; // 加盟連鎖：上次在哪裡登入（總部或哪一家店）
  const SEENKEY = 'restaurant-os-live-seen';
  const SRVKEY = 'restaurant-os-live-srv'; // 這台裝置用過伺服器：連不上時顯示「連不上」，不要變成單機模式
  const OUTKEY = 'restaurant-os-live-outbox'; // 沒網路時先記下的打卡，連上網路再補傳
  const DKEY = 'restaurant-os-demo-v1';
  const DMEKEY = 'restaurant-os-demo-me';
  const DOFFKEY = 'restaurant-os-demo-offset';
  const DSEENKEY = 'restaurant-os-demo-seen';
  // 加盟連鎖試用：模式、總部資料（meta）、每家店一份、現在在總部還是哪一家店
  const CMODE = 'restaurant-os-demo-mode';
  const CKEY = 'restaurant-os-demo-chain';
  const CAT = 'restaurant-os-demo-chain-at';
  const CHQ = 'restaurant-os-demo-chain-hq'; // 在總部時是哪一位（總監、督導、中央廚房）
  const ckey = (id) => `${CKEY}-${id}`;
  const PINOK = /^\d{6,8}$/; // 新設的 PIN；登入時舊的 4–5 位也收（伺服器會要他先改）
  let api = null;
  let cfg = { ready: false, staff: [] };
  let st = null;
  let me = null;
  let D = null;
  let view = 'today';
  let picked = null;
  let pickedAt = null; // 加盟連鎖登入：總部（hq）或哪一家店
  let busy = false;
  let offline = false; // 用過伺服器的裝置現在連不上
  let flushing = false;
  let toastT = 0;
  let lastFocus = null;
  let lastMin = -1;
  let pinAsked = false;
  let noDb = false;
  let dbWhere = null; // 伺服器回報自己是哪個 Vercel 專案、哪種環境、哪一次部署（沒接資料庫時用來指路）
  let whyStack = []; // 數字說明裡一路點下去的路徑，給「上一個」用
  let whyCur = null;
  let whyHome = null; // 從員工習慣、排班過程點進數字說明：{ label, open }，第一層的「‹ 回…」回到那裡
  // 說明路徑：一路點過來的每一個數字的標題
  const whyPath = () => whyStack.map(([k, a]) => { const n = hq ? L.chain.why(hq.meta, hq.dash, k, a, hq) : L.why(st, D, k, a); return n ? n.title : '…'; });
  let swapDir = ''; // 對話框換內容的方向：fwd 往下一個、back 回上一個（淡入的方向）
  // 總部數字說明的「看這家店」：試用版、說明的是某一家店時才有
  const hqStoreBtn = (id) => (api.mode === 'demo' && hq && hq.meta.stores.some((s) => s.id === id) ? id : '');
  let hq = null; // 加盟連鎖試用、在總部時：{ meta, dash, ready, std }（這時 st 是 null）
  let chainInfo = null; // 加盟連鎖試用：品牌、門市清單、現在在哪裡、總部標準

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
  // 臨時 PIN（單機模式開通、還原時用）：隨機 6 位數，只在畫面上給老闆看一次
  const tempPin = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1e6).padStart(6, '0');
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
      const pins = o.sample ? Array.from({ length: L.SAMPLE_N }, tempPin) : [];
      const x = L.create({ store: o.store, ownerName: o.name, ownerPin: await hashPin(o.pin), sample: o.sample, samplePins: await Promise.all(pins.map((p) => hashPin(p))) });
      this.save(x);
      localStorage.setItem(MEKEY, 'u1');
      const tempPins = x.staff.slice(1).map((s, i) => ({ id: s.id, name: s.name, title: s.title, pin: pins[i] })).filter((t) => t.pin);
      return { ...(await this.session()), tempPins };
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
      // 每週自動發布：時間到了，打開時做一次（單機版不會真的寄信）
      if (s && L.tick && L.tick(x)) { L.mailMark(x, 'local'); this.save(x); }
      return s ? { me: sid, state: L.visible(x, sid), pinTemp: !!s.pinTemp } : null;
    },
    async act(type, arg) {
      const x = this.load();
      const sid = localStorage.getItem(MEKEY);
      if (!x || !sid) { const e = new Error('請重新登入'); e.status = 401; throw e; }
      const s = x.staff.find((y) => y.id === sid && y.active);
      if (s && s.pinTemp && type !== 'setPin') { const e = new Error('請先把臨時 PIN 改成你自己的 PIN'); e.status = 403; e.code = 'pin_temp'; throw e; }
      const msg = L.act(x, type, await prepPin(arg), sid);
      if (L.mailMark) L.mailMark(x, 'local');
      this.save(x);
      return { msg, ...(await this.session()) };
    },
    async restore(obj) {
      const bad = L.checkBackup(obj);
      if (bad) throw new Error(`這不是這個系統的備份檔，或檔案不完整（${bad}），沒有還原`);
      delete obj.demo;
      const cur = this.load();
      const tempPins = [];
      await Promise.all(obj.staff.map(async (s) => {
        const old = cur && cur.staff.find((y) => y.id === s.id);
        delete s.hasPin;
        if (old) { Object.assign(s, { pin: old.pin, tv: old.tv || 1, pinTemp: !!old.pinTemp }); return; }
        const pin = tempPin();
        Object.assign(s, { pin: await hashPin(pin), tv: 1, pinTemp: true });
        if (s.active) tempPins.push({ id: s.id, name: s.name, title: s.title, pin });
      }));
      obj.rev = (cur ? cur.rev : 0) + 1;
      this.save(obj);
      return { ...(await this.session()), tempPins };
    },
    async wipe() { localStorage.removeItem(LKEY); localStorage.removeItem(MEKEY); },
    logout() { localStorage.removeItem(MEKEY); },
  };

  /* ---------- 試用模式：範例店和 4 週資料，只在這台裝置；角色和時間可以直接切換 ---------- */
  // 等瀏覽器先畫一次畫面（分頁在背景時 requestAnimationFrame 不會跑，所以最多等 100 毫秒）
  const paint = () => new Promise((r) => { requestAnimationFrame(() => setTimeout(r, 0)); setTimeout(r, 100); });
  const preset = (min) => { let k = 0; L.demo.times.forEach((x, i) => { if (min >= x.min) k = i; }); return k; };
  const chainOn = () => localStorage.getItem(CMODE) === 'chain';
  const jget = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
  const chain = {
    meta: () => jget(CKEY),
    st: (id) => jget(ckey(id)),
    save(meta, states, ids) { localStorage.setItem(CKEY, JSON.stringify(meta)); (ids || Object.keys(states)).forEach((id) => localStorage.setItem(ckey(id), JSON.stringify(states[id]))); },
    at: () => localStorage.getItem(CAT) || 'hq',
    all(meta) { const o = {}; meta.stores.forEach((s) => { o[s.id] = jget(ckey(s.id)); }); return o; },
    ok(meta) { return !!meta && meta.v === 2 && meta.day === L.clock().date && meta.stores.every((s) => localStorage.getItem(ckey(s.id))); },
    hqMe: () => localStorage.getItem(CHQ) || 'h1',
    clear() { const m = jget(CKEY); if (m) m.stores.forEach((s) => localStorage.removeItem(ckey(s.id))); [CKEY, CAT, CHQ].forEach((k) => localStorage.removeItem(k)); Object.keys(localStorage).filter((k) => k.startsWith(`${DSEENKEY}-`)).forEach((k) => localStorage.removeItem(k)); },
  };
  const demo = {
    mode: 'demo',
    where: () => (chainOn() ? '試用模式（加盟連鎖範例，只在這台裝置）' : '試用模式（範例資料，只在這台裝置）'),
    seenKey: () => (chainOn() ? `${DSEENKEY}-${chain.at()}` : DSEENKEY),
    load() { return chainOn() ? (chain.at() === 'hq' ? null : chain.st(chain.at())) : jget(DKEY); },
    save(x) { localStorage.setItem(chainOn() ? ckey(chain.at()) : DKEY, JSON.stringify(x)); },
    // 角色：同一個 id 在每家店都是同一個角色（u1 老闆／加盟主、u2 店長…）；新開的店只有老闆
    sid(x) { const s = localStorage.getItem(DMEKEY) || 'u2'; if (!x || x.staff.some((p) => p.id === s && p.active)) return s; return (x.staff.find((p) => p.role === 'owner' && p.active) || x.staff[0]).id; },
    clock(ts) { L.offset = ts - Date.now(); localStorage.setItem(DOFFKEY, String(L.offset)); },
    // 今天以前的通知當作看過了
    seenAll(x, key) { const day = L.clock().date; const o = {}; x.staff.forEach((p) => { const m = L.msgFor(x, p.id).find((y) => y.date < day); o[p.id] = m ? m.id : 0; }); localStorage.setItem(key, JSON.stringify(o)); },
    // 重新產生範例資料，時間是今天的 min 分（台灣時間）
    fresh(min) {
      const day = L.clock(Date.now()).date;
      const ts = L.demo.at(day, min);
      if (chainOn()) {
        chain.clear();
        const { meta, states } = L.chain.seed(ts);
        meta.day = day;
        chain.save(meta, states);
        this.clock(ts);
        Object.keys(states).forEach((id) => this.seenAll(states[id], `${DSEENKEY}-${id}`));
        return null;
      }
      const x = L.demo.seed(ts);
      this.save(x);
      this.clock(ts);
      this.seenAll(x, DSEENKEY);
      return x;
    },
    async config() { const x = this.load(); return { ready: true, store: x ? x.store.name : '', staff: x ? L.loginList(x) : [], persistent: true, demo: true }; },
    // 總部畫面要的資料：照現在這位總部人員的角色算（跟伺服器同一個 C.view）
    hqView(meta) { return L.chain.view(meta, chain.all(meta), L.clock().ts, chain.hqMe()); },
    info(meta) { return { brand: meta.brand, at: chain.at(), policy: meta.policy, stores: meta.stores.map((s) => ({ id: s.id, short: s.short, type: s.type, owner: s.owner })) }; },
    async session() {
      if (chainOn()) {
        let meta = chain.meta();
        if (!chain.ok(meta)) {
          const m = $('#main');
          if (m && !m.querySelector('.card')) m.innerHTML = '<p class="boot">正在準備總部和 3 家範例店…</p>';
          await paint();
          this.fresh(L.demo.times[L.demo.start].min);
          meta = chain.meta();
        }
        if (chain.at() !== 'hq' && !meta.stores.some((s) => s.id === chain.at())) localStorage.setItem(CAT, 'hq');
        const info = this.info(meta);
        if (info.at === 'hq') return { hq: this.hqView(meta), chain: info };
        const x = chain.st(info.at);
        const sid = this.sid(x);
        return { me: sid, state: L.visible(x, sid), chain: info };
      }
      let x = this.load();
      if (!x || !x.demo || x.demo.day !== L.clock().date) {
        // 產生一整週的範例店要算一下：先讓畫面顯示「準備中」再算，不會一直白畫面
        const m = $('#main');
        if (m && !m.querySelector('.card')) m.innerHTML = '<p class="boot">正在準備範例店…</p>';
        await paint();
        x = this.fresh(L.demo.times[L.demo.start].min);
      }
      const sid = this.sid(x);
      return { me: sid, state: L.visible(x, sid) };
    },
    async act(type, arg) {
      if (chainOn() && /^hq[A-Z]/.test(type)) {
        // 總部的動作：一次改總部資料和受影響的門市
        const meta = chain.meta();
        const states = chain.all(meta);
        const r = L.chain.act(meta, states, type, arg, undefined, chain.hqMe());
        chain.save(meta, states, r.changed);
        return { msg: r.msg, ...(await this.session()) };
      }
      const x = this.load();
      if (!x) throw new Error('總部不能做門市的操作：先切換到一家店');
      const msg = L.act(x, type, await prepPin(arg), this.sid(x));
      this.save(x);
      return { msg, ...(await this.session()) };
    },
    async as(sid) { localStorage.setItem(DMEKEY, sid); return this.session(); },
    login(sid) { return this.as(sid); },
    // 加盟連鎖：到總部或某一家店；role 給了就順便換角色（例如從總部「看這家店」＝老闆／加盟主）
    async store(id, role) { localStorage.setItem(CAT, id); if (role) localStorage.setItem(DMEKEY, role); return this.session(); },
    async hqAs(mid) { localStorage.setItem(CHQ, mid); localStorage.setItem(CAT, 'hq'); return this.session(); },
    async setMode(mode) { if (mode === 'chain') { localStorage.setItem(CMODE, 'chain'); localStorage.setItem(CAT, 'hq'); } else localStorage.removeItem(CMODE); return this.session(); },
    // 換到今天的 min 分：往後＝照每天的行程做到那個時間；往前＝重新產生
    async at(min) {
      const now = L.clock();
      const ts = L.demo.at(now.date, min);
      if (chainOn()) {
        const meta = chain.meta();
        if (chain.ok(meta) && ts >= now.ts) {
          const states = chain.all(meta);
          const ids = meta.stores.filter((s) => states[s.id].demo).map((s) => s.id); // 新開的店沒有範例行程，不用跑
          ids.forEach((id) => L.demo.advance(states[id], now.ts, ts));
          chain.save(meta, states, ids);
          this.clock(ts);
        } else this.fresh(min);
        return this.session();
      }
      const x = this.load();
      if (x && x.demo && x.demo.day === now.date && ts >= now.ts) { L.demo.advance(x, now.ts, ts); this.save(x); this.clock(ts); } else this.fresh(min);
      return this.session();
    },
    async reset() { this.fresh(L.demo.times[preset(L.clock().min)].min); return this.session(); },
    async restore() { throw new Error('試用模式不能還原備份'); },
    async wipe() { this.exit(); },
    logout() {},
    exit() { chain.clear(); [DKEY, DMEKEY, DOFFKEY, DSEENKEY, CMODE].forEach((k) => localStorage.removeItem(k)); L.offset = 0; },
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
      if (!r.ok) { const e = new Error(j.error || `伺服器沒有回應（${r.status}）`); e.status = r.status; e.code = j.code || ''; throw e; }
      return j;
    },
    keep(j) { if (j.token) localStorage.setItem(TOKKEY, j.token); if (j.me) localStorage.setItem(MEKEY, j.me); return j; },
    config() { return this.req('config'); },
    async setup(o) { return this.keep(await this.req('setup', o)); },
    async login(sid, pin, at) { return this.keep(await this.req('login', at ? { sid, pin, at } : { sid, pin })); },
    async upgrade(o) { return this.keep(await this.req('upgrade', o)); },
    async session(rev) { if (!this.tok()) return null; try { return await this.req(rev == null ? 'state' : `state?rev=${encodeURIComponent(rev)}`); } catch (e) { if (e.status === 401) return null; throw e; } },
    async act(type, arg) { return this.keep(await this.req('action', { type, arg })); },
    lineCode() { return this.req('line/code', {}); }, // LINE 綁定碼（10 分鐘內有效）
    restore(obj) { return this.req('restore', { state: obj }); },
    backups() { return this.req('backups'); }, // 伺服器上的自動備份（老闆）
    arc(yms) { return this.req(`arc?m=${encodeURIComponent(yms.join(','))}`); }, // 分開存的舊月份每月紀錄（一次最多 12 個月）
    restoreBak(key, pin) { return this.req('backups/restore', { key, pin }); },
    wipe(pin) { return this.req('wipe', { pin }); },
    // 登出：先清掉這台裝置的登入，再請伺服器讓這個 token 失效；沒網路送不出去就記下來，下次連上時補送
    logout() {
      const t = this.tok();
      localStorage.removeItem(TOKKEY); localStorage.removeItem(MEKEY);
      if (t) this.revoke(t).catch(() => this.revokeLater(t));
    },
    async logoutAll() { await this.req('logout', { all: true }); localStorage.removeItem(TOKKEY); localStorage.removeItem(MEKEY); },
    async revoke(t) {
      const r = await fetch('api/logout', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` }, body: '{}', cache: 'no-store' });
      if (r.status >= 500) throw new Error('伺服器忙線');
    },
    revokeLater(t) {
      let q = [];
      try { q = JSON.parse(localStorage.getItem(REVKEY)) || []; } catch (e) { q = []; }
      if (!q.includes(t)) q.push(t);
      try { localStorage.setItem(REVKEY, JSON.stringify(q.slice(-5))); } catch (e) { /* 存不下就算了：token 30 天後也會過期 */ }
    },
    async flushRevoke() {
      let q = [];
      try { q = JSON.parse(localStorage.getItem(REVKEY)) || []; } catch (e) { q = []; }
      if (!q.length) return;
      const left = [];
      await Promise.all(q.map((t) => this.revoke(t).catch(() => left.push(t))));
      if (left.length) localStorage.setItem(REVKEY, JSON.stringify(left)); else localStorage.removeItem(REVKEY);
    },
  };

  async function detect() {
    if (/[?&]demo=1/.test(location.search)) {
      // ?demo=1&chain=1：直接進加盟連鎖試用（記在這台裝置，網址改回 ?demo=1，之後在試用列切換也不會被網址蓋掉）
      if (/[?&]chain=1/.test(location.search)) { localStorage.setItem(CMODE, 'chain'); localStorage.setItem(CAT, 'hq'); localStorage.removeItem(CHQ); history.replaceState(null, '', `?demo=1${location.hash}`); }
      // ?demo=1&as=u3：操作手冊「去操作」用哪個角色打開（單店試用）
      const as = /[?&]as=(u\d{1,2})(?:&|$)/.exec(location.search);
      if (as) { localStorage.setItem(DMEKEY, as[1]); localStorage.removeItem(CMODE); history.replaceState(null, '', `?demo=1${location.hash}`); }
      return demo;
    }
    if (location.protocol === 'file:' || /[?&]local=1/.test(location.search)) return local;
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 4000);
      const r = await fetch('api/config', { cache: 'no-store', signal: ctl.signal });
      clearTimeout(t);
      const j = await r.json().catch(() => null);
      if (r.ok && j && j.ok) { cfg = j; localStorage.setItem(SRVKEY, '1'); server.flushRevoke().catch(() => {}); return server; }
      if (j && j.error === 'no_database') { noDb = true; dbWhere = j; }
    } catch (e) {
      // 連不上（沒網路、太慢）：這台裝置用過伺服器的，顯示「連不上」並可以先記下打卡；不能悄悄改成單機模式（資料會只存在這支手機）
      if (localStorage.getItem(SRVKEY) || localStorage.getItem(TOKKEY)) { offline = true; return server; }
      // 單機模式的資料本來就在這台裝置：照常用；什麼都還沒有的新裝置沒網路，先說連不上
      if (!localStorage.getItem(LKEY) && navigator.onLine === false) { offline = true; return server; }
    }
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
  const seenKey = () => (api && api.mode === 'demo' ? demo.seenKey() : SEENKEY);
  const seen = () => { try { return JSON.parse(localStorage.getItem(seenKey())) || {}; } catch (e) { return {}; } };
  function storageNote() {
    const q = api.mode === 'server' ? outbox().filter((x) => x.me === me) : [];
    const pend = q.length ? `<p class="banner" data-nowhy>${q.length} 筆打卡等網路補傳：${q.map((x) => `${OFFQ[x.type]} ${hm(L.clock(x.at).min)}`).join('、')}。連上網路會自動送出。</p>` : '';
    if (api.mode === 'demo') return '';
    if (api.mode === 'local' && noDb) {
      const w = dbWhere || {};
      const where = w.project ? `<br><small>要接的地方：Vercel 上網域是 <b>${esc(w.project)}</b> 的專案 → Storage → 連 Upstash（KV），環境勾 <b>${esc(w.env === 'production' ? 'Production' : w.env || 'Production')}</b> → 重新部署。目前的部署：${esc(w.deployment || '—')}</small>` : '';
      return `<p class="banner bad">伺服器還沒接資料庫（Vercel KV／Upstash），所以先用單機模式：資料只存在這台裝置。接好資料庫後重新整理，就會變成全店共用。${where}</p>`;
    }
    if (api.mode === 'local') return '<p class="banner">單機模式：資料只存在這台裝置的瀏覽器，換手機看不到。要讓全店手機共用，請把網站部署到伺服器（說明在 docs/LIVE.md）。</p>';
    if (cfg.persistent === false) return `${pend}<p class="banner bad">伺服器還沒接資料庫（Vercel KV／Upstash）：資料可能在伺服器重啟後消失，請先完成設定再正式使用。</p>`;
    return pend;
  }
  const curStore = () => (chainInfo ? chainInfo.stores.find((x) => x.id === chainInfo.at) : null);
  function renderTop() {
    const cs = curStore();
    $('#store').innerHTML = hq ? `${esc(hq.meta.brand)} 總部 <small>加盟連鎖${api && api.mode === 'demo' ? '・試用模式' : ''}</small>`
      : `${esc(st ? st.store.name : cfg.store || '餐廳營運中樞')} <small>營運中樞${api && api.mode === 'demo' ? `・${cs ? `${L.chain.TYPE[cs.type]}店・` : ''}試用模式` : api && api.mode === 'local' ? '・單機模式' : ''}</small>`;
    renderDemo();
    if (hq) { $('#who').innerHTML = `<button class="tb solid" data-act="account">${esc(hq.me.name)}・${L.chain.HROLE[hq.role]}</button>`; return; }
    if (!st || !D || !D.me) { $('#who').innerHTML = ''; return; }
    const unseen = D.msgs.filter((m) => m.id > (seen()[me] || 0)).length;
    const rl = D.me.role === 'owner' && D.me.title === '加盟主' ? '加盟主' : L.ROLE[D.me.role];
    $('#who').innerHTML = `<button class="tb bell" data-act="inbox">通知${unseen ? `<b>${unseen > 99 ? '99+' : unseen}</b><span class="vh"> 則未讀</span>` : ''}</button><button class="tb solid" data-act="account">${esc(D.me.name)}・${rl}</button>`;
  }
  // 試用列：直接切換角色和時間，不用登入
  function renderDemo() {
    const el = $('#demo');
    if (!api || api.mode !== 'demo' || !((st && D && D.me) || hq)) { el.hidden = true; el.innerHTML = ''; return; }
    const cur = preset(L.clock().min);
    const cs = curStore();
    el.hidden = false;
    // 經營方式和地點合成一列（手機上少一行）：單店時「單店｜加盟連鎖」；加盟連鎖時「單店｜總部｜各家店」
    const where = chainInfo
      ? `<div class="seg sites" role="group" aria-label="經營方式與門市"><button data-act="demoMode" data-v="single" aria-pressed="false">單店</button><button data-act="demoStore" data-id="hq" aria-pressed="${!!hq}">總部</button>${chainInfo.stores.map((x) => `<button data-act="demoStore" data-id="${esc(x.id)}" aria-pressed="${!hq && chainInfo.at === x.id}">${esc(x.short)}</button>`).join('')}</div>`
      : '<div class="seg sites" role="group" aria-label="經營方式"><button data-act="demoMode" data-v="single" aria-pressed="true">單店</button><button data-act="demoMode" data-v="chain" aria-pressed="false">加盟連鎖</button></div>';
    const people = st ? L.demo.people.map((p) => ({ ...p, s: st.staff.find((x) => x.id === p.sid && x.active) })).filter((p) => p.s) : [];
    const hqRoles = hq ? `<div class="seg roles" role="group" aria-label="切換總部角色">${hq.meta.team.filter((x) => x.active).slice(0, 4).map((x) => `<button data-act="demoHq" data-id="${esc(x.id)}" aria-pressed="${hq.me && hq.me.id === x.id}">${esc(L.chain.HROLE[x.role] === '總部管理' ? '總監' : L.chain.HROLE[x.role])}<small>${esc(x.name)}</small></button>`).join('')}</div>` : '';
    const roles = st ? `<div class="seg roles" role="group" aria-label="切換角色">${people.map((p) => `<button data-act="demoMe" data-id="${p.sid}" aria-pressed="${me === p.sid}">${p.sid === 'u1' && cs && cs.type === 'fr' ? '加盟主' : p.label}<small>${esc(p.s.name)}</small></button>`).join('')}</div>` : hqRoles;
    el.innerHTML = `<span class="tag">試用</span>${where}${roles}`
      + `<div class="seg times" role="group" aria-label="切換時間">${L.demo.times.map((x, i) => `<button data-act="demoTime" data-i="${i}" aria-pressed="${i === cur}"><span>${x.name}</span><small>${hm(x.min)}</small></button>`).join('')}</div>`
      + '<div class="seg tools"><button data-act="demoReset">重設</button><button data-act="demoExit">離開試用</button></div>';
  }
  function renderNav(views) {
    nav.hidden = false;
    nav.innerHTML = views.map((v) => {
      const n = D.alerts.filter((a) => a.view === v).length + (v === 'advice' && D.advice ? D.advice.filter((x) => !x.mark && x.lvl === 'high').length : 0);
      return `<a href="#${v}" ${v === view ? 'aria-current="page"' : ''}>${V.NAME[v]}${n ? `<span class="n">${n}</span>` : ''}</a>`;
    }).join('') + `<div class="who">${esc(D.me.name)}<br>${L.ROLE[D.me.role]}・${esc(D.me.title)}</div>`;
    const cur = nav.querySelector('[aria-current]');
    if (cur && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = cur.offsetLeft - (nav.clientWidth - cur.offsetWidth) / 2;
  }
  function renderHQ() {
    OS.lH = hq; // 測試用：檢查每個點得開的總部數字都有說明
    if (!hq.pages.includes(view)) view = hq.pages[0]; // 中央廚房沒有總覽：首頁是中央採購
    renderClock();
    renderTop();
    nav.hidden = false;
    nav.innerHTML = hq.pages.map((v) => { const n = H.badge(hq, v); return `<a href="#${v}" ${v === view ? 'aria-current="page"' : ''}>${H.NAME[v]}${n ? `<span class="n">${n}</span>` : ''}</a>`; }).join('')
      + `<div class="who">${esc(hq.me.name)}<br>${L.chain.HROLE[hq.role]}・${esc(hq.me.title)}</div>`;
    const cur = nav.querySelector('[aria-current]');
    if (cur && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = cur.offsetLeft - (nav.clientWidth - cur.offsetWidth) / 2;
    main.dataset.v = view;
    main.innerHTML = `${H[view](hq)}<p class="foot"><span>資料在${esc(api.where())}・${hm(L.clock().min)} 更新</span></p>`;
  }
  function render() {
    if (hq) { renderHQ(); return; }
    if (!st) return;
    D = L.derive(st, me);
    OS.lD = D;
    OS.lS = st; // 測試用：檢查每個點得開的數字都有說明
    if (!D.me) { logout(); return; }
    const views = V.navFor(st, D);
    if (!views.includes(view)) view = 'today';
    OS.lcfg = cfg;
    OS.lapp.chain = chainInfo;
    renderClock();
    renderTop();
    renderNav(views);
    main.dataset.v = view; // 「去操作」等畫面換好才找按鈕
    main.innerHTML = `${storageNote()}${V[view](st, D)}<p class="foot"><span>資料在${esc(api.where())}・${hm(D.now.min)} 更新</span></p>`;
    if (V.spotAgain) V.spotAgain(); // 「去操作」閃的那一段剛好遇到重畫：補回去
    // 正式版：打開評論頁時，上次同步超過 30 分鐘就自動抓一次（同一台裝置 30 分鐘最多試一次）
    const R = D.rev;
    if (view === 'rev' && api.mode === 'server' && cfg.google && R && R.show && R.cfg.place && (!ui.revAuto || Date.now() - ui.revAuto > 30 * 60e3)) {
      const age = R.sync ? L.absMin(D.now.date, D.now.min) - L.absMin(R.sync.date, R.sync.t) : Infinity;
      if (age > 30) { ui.revAuto = Date.now(); revSync(true); }
    }
  }
  // Google 評論：同步、用店名找 Place ID（只有伺服器模式連得到 Google；金鑰在伺服器）
  async function revSync(auto) {
    if (api.mode === 'demo') { if (!auto) toast('試用版的評論是虛構的，會照時間自動同步：按上方的時間往後撥，就會看到新的評論'); return; }
    if (api.mode !== 'server') { if (!auto) toast('單機模式連不到 Google：要部署到伺服器，並在伺服器設定 Google 金鑰'); return; }
    if (busy) return;
    busy = true;
    try {
      const res = await api.req('reviews/sync', {});
      take(res);
      render();
      if (!auto || /新的/.test(res.msg)) toast(res.msg);
    } catch (e) { if (!auto) toast(e.message || '沒有成功，請再試一次'); } finally { busy = false; }
  }
  async function revFind() {
    if (api.mode !== 'server') { toast('試用版和單機模式不能搜尋 Google；正式版接好伺服器和 Google 金鑰後就能用'); return; }
    const q = val('#rv-q');
    if (Array.from(q).length < 2) { toast('請輸入店名和地區'); $('#rv-q').focus(); return; }
    try {
      const j = await api.req('reviews/find', { q });
      const box = $('#rv-found');
      if (box) box.innerHTML = j.places.length ? `<div class="people mt">${j.places.map((p) => `<button class="person" data-act="revPick" data-id="${esc(p.id)}" data-n="${esc(p.name)}"><b>${esc(p.name)}</b><span>${esc(p.addr)}${p.rating ? `・${p.rating} ★（${OS.group(p.count)} 則）` : ''}</span></button>`).join('')}</div>` : '<p class="note">找不到，換個關鍵字試試（店名＋地區）</p>';
    } catch (e) { toast(e.message || '沒有成功，請再試一次'); }
  }
  /* ---------- 沒網路時的打卡：先記下按的時間，連上網路再補傳（伺服器收 8 小時內的，標「離線補傳」） ---------- */
  const OFFQ = { clockIn: '上班打卡', clockOut: '下班打卡' };
  const outbox = () => { try { return JSON.parse(localStorage.getItem(OUTKEY)) || []; } catch (e) { return []; } };
  const saveOut = (q) => { if (q.length) localStorage.setItem(OUTKEY, JSON.stringify(q)); else localStorage.removeItem(OUTKEY); };
  function queuePunch(type) {
    const who = me || localStorage.getItem(MEKEY);
    if (!who) { toast('沒有網路：連上網路後再登入打卡'); return; }
    const q = outbox();
    const last = q.filter((x) => x.me === who).pop();
    if (last && last.type === type) { toast(`已經記下 ${hm(L.clock(last.at).min)} 的${OFFQ[type]}，連上網路會自動補傳`); return; }
    const at = Date.now();
    q.push({ type, at, me: who });
    saveOut(q);
    toast(`沒有網路：已記下 ${hm(L.clock(at).min)} 的${OFFQ[type]}，連上網路會自動補傳`);
    if (offline) offlineScreen(); else if (st) render();
  }
  async function flushOut() {
    if (!api || api.mode !== 'server' || offline || flushing || !me) return;
    // 同一支手機可能同時有兩個畫面（重新整理的瞬間）：送出前先標「送出中」，15 秒內別的畫面不重送
    const mine = outbox().filter((x) => x.me === me && !(x.lock > Date.now() - 15000));
    if (!mine.length) return;
    flushing = true;
    const lock = (x, v) => saveOut(outbox().map((y) => (y.at === x.at && y.type === x.type && y.me === x.me ? { ...y, lock: v } : y)));
    try {
      for (const x of mine) {
        let done = true;
        lock(x, Date.now());
        try {
          const res = await api.act(x.type, { at: x.at });
          take(res);
          toast(res.msg);
        } catch (e) {
          if (!e.status) { done = false; lock(x, 0); break; } // 還是沒網路：下次再送
          toast(`${OFFQ[x.type]}（${hm(L.clock(x.at).min)}）沒有補傳成功：${e.message}`);
        }
        if (done) saveOut(outbox().filter((y) => !(y.at === x.at && y.type === x.type && y.me === x.me)));
      }
    } finally { flushing = false; }
    if (st) render();
  }
  function offlineScreen() {
    st = null; D = null; hq = null;
    nav.hidden = true;
    renderTop();
    const who = localStorage.getItem(MEKEY);
    const q = outbox().filter((x) => x.me === who);
    main.innerHTML = `<section class="login"><h1>連不上伺服器</h1><p class="note">現在沒有網路，或網路太慢。店裡的資料都在伺服器上，沒有不見；連上網路會自動重新整理。</p>
      ${who && localStorage.getItem(TOKKEY) ? `<p class="note mt">急著打卡：先按下面的按鈕，系統記下現在的時間，連上網路後自動補傳（8 小時內有效，店長會看到「離線補傳」）。</p>
      <div class="mt" style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn p big" data-act="offPunch" data-v="clockIn">上班打卡</button><button class="btn big" data-act="offPunch" data-v="clockOut">下班打卡</button></div>` : ''}
      ${q.length ? `<p class="banner mt" data-nowhy>${q.length} 筆打卡等網路補傳：${q.map((x) => `${OFFQ[x.type]} ${hm(L.clock(x.at).min)}`).join('、')}</p>` : ''}
      <div class="mt"><button class="btn big" data-act="retryNet">重試</button></div></section>`;
    // 網路有了但沒觸發 online 事件（例如伺服器剛恢復）：每 30 秒試一次
    if (!offlineScreen.t) offlineScreen.t = setInterval(() => { fetch('api/config', { cache: 'no-store' }).then((r) => r.json()).then((j) => { if (j && (j.ok || j.error) && !offlineScreen.going) { offlineScreen.going = 1; location.reload(); } }).catch(() => {}); }, 30000);
  }
  window.addEventListener('online', () => { if (!offline) sync(); else if (!offlineScreen.going) { offlineScreen.going = 1; location.reload(); } });

  function loginScreen() {
    st = null; D = null; me = null; hq = null;
    nav.hidden = true;
    renderTop();
    if (!cfg.ready && cfg.noKey) {
      // 正式主機沒設開通碼：不給開通表單（誰先打開網址誰就變老闆），寫出要去哪裡設定
      const w = cfg;
      main.innerHTML = `<section class="login"><h1>還不能開通</h1>
        <p class="banner bad">伺服器還沒設定開通碼，為了不讓別人搶先開通成老闆，暫時不能開通。<br><small>請到 Vercel 上網域是 <b>${esc(w.project || '這個網站')}</b> 的專案 → Settings → Environment Variables，新增 <b>RESTAURANT_SETUP_KEY</b>（自己想一組不容易猜的字），環境勾 <b>${esc(w.env === 'preview' ? 'Preview' : 'Production')}</b>，再重新部署${w.deployment ? `（現在的部署 …${esc(w.deployment)}）` : ''}。開通時輸入這組開通碼。</small></p>
        <div class="mt"><button class="btn p" data-act="reload">設定好了，重新整理</button></div>
        <div class="try mt"><b>先看看？</b><p class="note"><a href="?demo=1">進入試用模式</a>（範例店，不會動到正式資料），或看<a href="manual.html" target="_blank" rel="noopener">操作手冊</a>。</p></div></section>`;
      return;
    }
    if (!cfg.ready) {
      main.innerHTML = `<section class="login"><h1>開通你的門市</h1><p class="note">第一次使用：建立門市和老闆帳號。之後員工、店長、老闆都用「名字＋PIN」登入。</p>
        ${storageNote()}
        <form data-form="setup" autocomplete="off">
          <label class="field">門市名稱<input id="su-store" maxlength="24" required placeholder="例如：日日麵飯館 信義店"></label>
          <label class="field">你的名字（老闆）<input id="su-name" maxlength="12" required placeholder="例如：林老闆"></label>
          <div class="two"><label class="field">PIN（6–8 位數字）<input id="su-pin" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password" required></label><label class="field">再輸入一次<input id="su-pin2" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password" required></label></div>
          ${cfg.needKey ? '<label class="field">開通碼（部署時設定的 RESTAURANT_SETUP_KEY）<input id="su-key" autocomplete="off"></label>' : ''}
          <label class="field row"><input type="checkbox" id="su-sample" checked> 先放範例員工、食材與 SOP（之後可以修改或停用；每位範例員工一組臨時 PIN，開通後只顯示這一次）</label>
          <div class="mt"><button class="btn p big" type="submit">開通</button></div>
        </form>
        <div class="try mt"><b>還沒準備好？先試用範例店，或看<a href="manual.html" target="_blank" rel="noopener">操作手冊</a></b><p class="note">4 週的範例資料，可以直接切換老闆／店長／外場／廚房，和一天裡不同的時間，不會動到正式資料。要開加盟店的，可以試用「總部＋3 家範例店」。</p><div style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn big" href="?demo=1">試用單店</a><a class="btn big" href="?demo=1&amp;chain=1">試用加盟連鎖</a></div></div></section>`;
      return;
    }
    const ch = cfg.chain;
    if (ch && pickedAt == null) pickedAt = localStorage.getItem(ATKEY);
    if (ch && pickedAt !== 'hq' && !ch.stores.some((s) => s.id === pickedAt)) pickedAt = null;
    if (ch && !pickedAt) {
      // 加盟連鎖：先選在哪裡登入
      main.innerHTML = `<section class="login"><h1>${esc(ch.brand)}</h1><p class="note">要登入哪裡？總部人員選「總部」；門市的老闆／加盟主、店長、員工選自己的店。</p>
        ${storageNote()}
        <div class="people mt"><button class="person" data-act="pickAt" data-id="hq"><b>總部</b><span>總部人員 ${ch.hq.length} 位</span></button>${ch.stores.map((s) => `<button class="person" data-act="pickAt" data-id="${esc(s.id)}"><b>${esc(s.short)}</b><span>${L.chain.TYPE[s.type] || ''}店・${s.staff.length} 人</span></button>`).join('')}</div></section>`;
      return;
    }
    const placeOf = () => {
      if (!ch) return { name: '', staff: cfg.staff };
      if (pickedAt === 'hq') return { name: '總部', staff: ch.hq };
      const s = ch.stores.find((x) => x.id === pickedAt);
      return { name: s.short, staff: s.staff, fr: s.type === 'fr' };
    };
    const where = placeOf();
    const roleGroups = pickedAt === 'hq' && ch ? Object.keys(L.chain.HROLE).map((r) => ({ label: L.chain.HROLE[r], list: where.staff.filter((s) => s.role === r) }))
      : ['owner', 'manager', 'staff'].map((r) => ({ label: r === 'owner' && where.fr ? '加盟主' : L.ROLE[r], list: where.staff.filter((s) => s.role === r) }));
    const groups = roleGroups.filter((g) => g.list.length);
    const p = picked && where.staff.find((s) => s.id === picked);
    const place = ch ? `<p class="note">${esc(ch.brand)}・<b>${esc(where.name)}</b> <button class="btn sm" type="button" data-act="unpickAt">換地方</button></p>` : '';
    main.innerHTML = `<section class="login"><h1>${p ? `嗨，${esc(p.name)}` : '誰要登入？'}</h1>${place}<p class="note">${p ? '輸入你的 PIN。' : '點你的名字，再輸入 PIN。'}</p>
      ${storageNote()}
      ${p ? `<form data-form="login" class="mt"><input id="pin" class="pin" type="password" inputmode="numeric" maxlength="8" autocomplete="current-password" aria-label="PIN" placeholder="PIN"><div class="mt" style="display:flex;gap:8px"><button class="btn p big" type="submit">登入</button><button class="btn big" type="button" data-act="unpick">換人</button></div></form>`
    : groups.map((g) => `<h2 class="mt" style="font-size:15px">${g.label}</h2><div class="people">${g.list.map((s) => `<button class="person" data-act="pick" data-id="${esc(s.id)}"><b>${esc(s.name)}</b><span>${esc(s.title)}</span></button>`).join('')}</div>`).join('')}
      ${p ? '' : '<p class="note mt">想先看看每個角色的畫面？<a href="?demo=1">進入試用模式</a>（範例店，不會動到正式資料）；要開加盟店？<a href="?demo=1&amp;chain=1">試用加盟連鎖</a>（總部＋3 家範例店）。第一次用？看<a href="manual.html" target="_blank" rel="noopener">操作手冊</a>：每個角色每天做什麼、遇到狀況怎麼辦。</p>'}</section>`;
    const pin = $('#pin');
    if (pin) pin.focus();
  }

  // 開通、還原後：範例員工／新出現的人的臨時 PIN 只在這時候看得到，請老闆抄下來交給本人
  function tempPinsModal(list) {
    openModal(`<h2>臨時 PIN（只顯示這一次）</h2><p class="note">每個人一組，請抄下來私下交給本人；他第一次登入要改成自己的 PIN。關掉這個視窗後就看不到了，忘記的話到「人員」幫他重設。</p>
      <div class="scroll"><table><thead><tr><th>姓名</th><th>職稱</th><th class="n">臨時 PIN</th></tr></thead><tbody>${list.map((t) => `<tr><td>${esc(t.name)}</td><td>${esc(t.title || '')}</td><td class="n"><b>${esc(t.pin)}</b></td></tr>`).join('')}</tbody></table></div>
      <div class="acts"><button class="btn p" data-act="close">我抄好了</button></div>`);
  }
  // 自動備份清單：時間、為什麼留的、大小；按「還原到這一份」要再輸入 PIN
  const BAKWHY = { daily: '每天', restore: '還原備份檔之前', undo: '從自動備份還原之前', wipe: '清除之前' };
  function bakModal(list) {
    const when = (ts) => { const c = L.clock(ts); return `${L.md(c.date)} ${OS.hm(c.min)}`; };
    const size = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
    openModal(`<h2>自動備份</h2><p class="note">伺服器每天第一次有人操作時自動留一份（留 7 天）；還原、清除之前也會各留一份（留 30 天）。還原到某一份之前，現在的資料也會先留一份，所以還原錯了還能再換回來。</p>
      ${list.length ? `<div class="scroll"><table><thead><tr><th>時間</th><th>為什麼留的</th><th class="n">大小</th><th></th></tr></thead><tbody>${list.map((b) => `<tr><td>${when(b.at)}</td><td>${esc(BAKWHY[b.why] || b.why)}</td><td class="n">${size(b.size || 0)}</td><td><button class="btn sm" data-act="bakRestore" data-key="${esc(b.key)}" data-when="${when(b.at)}">還原到這一份</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">還沒有自動備份：明天第一次有人操作後就會有。</p>'}
      <div class="acts"><button class="btn" data-act="close">關閉</button></div>`);
  }
  function take(res) {
    if (res.tempPins && res.tempPins.length) setTimeout(() => tempPinsModal(res.tempPins), 60);
    chainInfo = res.chain || null;
    if (OS.lapp) OS.lapp.chain = chainInfo;
    if (res.hq) {
      hq = res.hq; st = null; D = null; me = 'hq'; OS.lD = null; OS.lS = null;
      if (res.pinTemp && !pinAsked) { pinAsked = true; setTimeout(() => openModal(V.pinModal(null, null, true, 'hqPinSave')), 50); }
      return;
    }
    hq = null;
    st = res.state;
    me = res.me && res.me !== 'hq' ? res.me : me === 'hq' ? null : me;
    if (V.arcAgain) V.arcAgain(st, me); // 已經讀回來的舊月份（紀錄下載、更早的薪資單）
    if (res.pinTemp && !pinAsked) { pinAsked = true; setTimeout(() => openModal(V.pinModal(st, L.derive(st, me), true)), 50); }
  }
  async function refreshCfg() { cfg = await api.config().catch(() => cfg); }

  /* ---------- 對話框與路由 ---------- */
  function openModal(html) {
    const was = !modal.hidden;
    if (!was) lastFocus = document.activeElement; // 對話框裡換內容時，關閉後仍回到原本的按鈕
    // 第一次打開：整個框彈出；已經開著換內容：只淡入，方向照往下一個／回上一個
    modal.innerHTML = `<div class="box${was ? ` swap${swapDir === 'back' ? ' sb' : ''}` : ''}" role="dialog" aria-modal="true" tabindex="-1">${html}</div>`;
    swapDir = '';
    modal.hidden = false;
    scrim.hidden = false;
    const box = modal.firstElementChild;
    // 對話框的名稱：用裡面的標題（螢幕閱讀器打開時會先念）
    const hd = box.querySelector('h2');
    if (hd) { hd.id = 'mdl-h'; box.setAttribute('aria-labelledby', 'mdl-h'); }
    // 數字說明比較長：焦點放在框本身，從標題和數字開始看（手機上不會一打開就捲到底下的按鈕）
    const f = box.querySelector('.why') ? null : box.querySelector('[data-focus]') || box.querySelector('input,select,textarea,.btn.p,.btn');
    if (f) f.focus(); else box.focus({ preventScroll: true });
    box.scrollTop = 0;
  }
  function closeModal() {
    if (modal.hidden) return;
    if (OS.lanim) OS.lanim.stop();
    whyHome = null;
    modal.hidden = true;
    modal.innerHTML = '';
    scrim.hidden = true;
    if (lastFocus && lastFocus.focus && document.contains(lastFocus)) lastFocus.focus();
  }
  function route() {
    // #頁面/那一段/按鈕（全部功能總表、操作手冊的「去操作」）：畫好後捲到那裡閃一下，網址改回 #頁面
    const [h, id, a] = location.hash.slice(1).split('/');
    view = h === 'map' ? 'sales' : h === 'survey' ? 'schedule' : V.NAME[h] || H.NAME[h] ? h : hq ? 'hq' : 'today'; // 舊的「數字地圖」連結 → 報表
    window.scrollTo(0, 0);
    render();
    if (h === 'survey' && st && D) surveyLink();
    if ((id || a) && view === h) { history.replaceState(null, '', `${location.pathname}${location.search}#${h}`); if (V.spot) V.spot(id || '', a || '', view); }
  }
  // 問卷連結（#survey）：員工直接打開還沒填的問卷，店長捲到問卷那一段
  function surveyLink() {
    const mon = D.mgr ? null : Object.keys(st.survey || {}).filter((x) => x > D.now.date && !st.survey[x].ans[D.me.id]).sort()[0];
    if (mon && V.svModal) { openModal(V.svModal(st, D, mon)); return; }
    const el = document.getElementById('survey');
    if (el) el.scrollIntoView({ block: 'start' });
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
      return true;
    } catch (e) {
      // 打卡時沒網路：先記下按的時間，連上網路再補傳
      if (!e.status && api.mode === 'server' && OFFQ[type]) { busy = false; queuePunch(type); return false; }
      toast(e.message || '沒有成功，請再試一次');
      if (e.status === 401) { await refreshCfg(); loginScreen(); }
      // 還在用臨時 PIN：伺服器只准改 PIN，直接打開改 PIN 的視窗
      if (e.code === 'pin_temp') setTimeout(() => openModal(hq ? V.pinModal(null, null, true, 'hqPinSave') : V.pinModal(st, D, true)), 50);
    } finally { busy = false; }
    return false;
  }
  const sure = (msg) => window.confirm(msg);
  // 第二十二輪的畫面（live-plus-views.js）用的操作
  const X = {
    run, m: (html) => openModal(html), close: () => closeModal(), toast, render, go, sure, get st() { return st; }, get D() { return D; },
    arc: (yms) => (api && api.arc ? api.arc(yms) : Promise.resolve(null)), // 單機、試用模式沒有分開存的月份
    get me() { return me; },
  };
  // 一鍵排班的分析過程動畫（live-autoanim.js）：照這次排班的紀錄一步一步演
  // o.at：從員工習慣、數字說明回來，直接顯示演完的樣子、停在第幾步
  function autoAnim(o) {
    if (!st || !st.autoRun || !OS.lanim) return;
    openModal(V.autoAnim(st, D));
    OS.lanim.play(st, o);
  }
  // 員工排班習慣（live-habit.js）：w＝和哪一週排的班比，from＝從排班過程的第幾步來（回去用）
  function openHabit(sid, w, from) {
    if (!st || !V.habit) return;
    if (OS.lanim) OS.lanim.stop();
    openModal(V.habit(st, D, sid, { w, from }));
  }
  // 現在的對話框是不是點數字之後要回得去的地方
  function homeOf() {
    const h = !modal.hidden && modal.querySelector('[data-home]');
    if (!h) return null;
    const [k, sid, w, from] = h.dataset.home.split('|');
    if (k === 'habit') return { label: `回${(L.staffOf(st, sid) || { name: '員工' }).name}的習慣`, open: () => openHabit(sid, w, from) };
    if (k === 'aa') { const pn = modal.querySelector('.aa [data-pn]:not([hidden])'); const at = pn ? +pn.dataset.pn : 4; return { label: '回排班過程', open: () => autoAnim({ at }) }; }
    return null;
  }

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
      case 'demoMode': {
        const v = d.v === 'chain' ? 'chain' : 'single';
        if (busy || (v === 'chain') === !!chainInfo) return;
        closeModal();
        demoWork(() => api.setMode(v), v === 'chain' ? '加盟連鎖試用：總部＋3 家範例店' : '回到單店試用', () => go(v === 'chain' ? 'hq' : 'today'));
        break;
      }
      case 'demoStore': case 'hqStore': {
        if (busy) return;
        const id = d.id;
        const role = d.act === 'hqStore' ? 'u1' : null; // 從總部「看這家店」＝那家店的老闆／加盟主
        api.store(id, role).then((res) => {
          take(res);
          closeModal();
          // 先畫好（D 才是這家店的），再改網址；總部的頁面在門市沒有 → 今天
          if (id === 'hq' && !H.NAME[view]) view = 'hq';
          if (id !== 'hq' && H.NAME[view]) view = 'today';
          render();
          if (location.hash.slice(1) !== view) location.hash = view;
          toast(hq ? '現在是總部的畫面' : `現在是 ${st.store.name}・${D.me.name}（${D.me.title}）的畫面`);
        }).catch((err) => toast(err.message));
        break;
      }
      case 'hqWhy': {
        const n = hq && L.chain.why(hq.meta, hq.dash, d.k, d.id, hq);
        if (!n) { toast('這個數字現在沒有資料'); break; }
        const inside = !modal.hidden && modal.querySelector('.why');
        if (inside && whyCur) whyStack.push(whyCur); else whyStack = [];
        whyCur = [d.k, d.id];
        swapDir = 'fwd';
        m(H.why(n, hqStoreBtn(d.id), whyPath()));
        break;
      }
      case 'hqWhyBack': {
        const prev = whyStack.pop();
        const n = prev && hq && L.chain.why(hq.meta, hq.dash, prev[0], prev[1], hq);
        if (n) { whyCur = prev; swapDir = 'back'; m(H.why(n, hqStoreBtn(prev[1]), whyPath())); }
        break;
      }
      case 'hqOpen': m(H.openModal(hq)); break;
      case 'hqOpenSend': {
        const t = document.querySelector('#modal input[name="ho-type"]:checked');
        run('hqOpenStore', { short: val('#ho-name'), owner: val('#ho-owner'), type: t ? t.value : 'fr', pin: val('#ho-pin') || undefined, disc: val('#ho-disc') || undefined, sign: val('#ho-sign') || undefined, rev5: !!($('#ho-rev5') && $('#ho-rev5').checked) });
        break;
      }
      case 'hqPolicySave': {
        const th = {};
        Object.keys(L.chain.TH).forEach((k) => { th[k] = val(`#hp-th-${k}`); });
        const on = (id) => !!($(id) && $(id).checked);
        run('hqPolicy', { roy: val('#hp-roy'), mkt: val('#hp-mkt'), share: { cost: on('#hp-cost'), cmp: on('#hp-cmp'), net: on('#hp-net') }, th });
        break;
      }
      case 'hqNoteSend': if (!val('#hn-title')) { toast('請填公告標題'); $('#hn-title').focus(); return; } run('hqNote', { title: val('#hn-title'), body: val('#hn-body') }); break;
      case 'factors': m(H.factorsModal(api.mode === 'demo')); break;
      /* ---------- 總部（第二階段） ---------- */
      case 'demoHq': {
        if (busy) return;
        api.hqAs(d.id).then((res) => { take(res); closeModal(); render(); if (location.hash.slice(1) !== view) location.hash = view; toast(`現在是總部・${L.chain.HROLE[hq.role]} ${hq.me.name} 的畫面`); });
        break;
      }
      case 'hqBillIssue': run('hqBill', { mon: d.v }); break;
      case 'hqPayOpen': m(H.payModal(hq, d.id, d.v)); break;
      case 'hqPaySend': { const t = document.querySelector('#modal input[name="bp-how"]:checked'); run('hqBillPaid', { store: val('#bp-store'), id: val('#bp-id'), amt: val('#bp-amt'), date: val('#bp-date'), how: t ? t.value : 'transfer', note: val('#bp-note') }); break; }
      case 'hqReplyOpen': m(H.replyModal(hq, d.id, d.v)); break;
      case 'hqReplySend': if (!val('#br-note')) { toast('請寫回覆'); $('#br-note').focus(); return; } run('hqBill', { store: val('#br-store'), mon: val('#br-mon'), note: val('#br-note') }); break;
      case 'hqAuditOpen': if (hq && hq.audits) m(H.auditModal(hq, d.id)); break;
      case 'hqAuditSend': {
        const res = {};
        const notes = {};
        L.chain.AUDIT_ITEMS.forEach((x) => { const r = document.querySelector(`#modal input[name="au-${x.id}"]:checked`); res[x.id] = r ? r.value : ''; notes[x.id] = val(`#au-n-${x.id}`); });
        run('hqAudit', { store: val('#au-store'), res, notes, sum: val('#au-sum') });
        break;
      }
      case 'hqFixOk': run('hqAuditOk', { store: d.id, aid: d.a, item: d.v, ok: true }); break;
      case 'hqFixNo': m(H.fixNoModal(hq, d.id, d.a, d.v)); break;
      case 'hqFixNoSend': if (!val('#fx-note')) { toast('退回要寫原因'); $('#fx-note').focus(); return; } run('hqAuditOk', { store: val('#fx-store'), aid: val('#fx-aid'), item: val('#fx-item'), ok: false, note: val('#fx-note') }); break;
      case 'hqShipAll': run('hqShip', {}); break;
      case 'hqShip': run('hqShip', { store: d.id }); break;
      case 'hqDocView': m(H.docView(hq, d.id)); break;
      case 'hqDocEdit': m(H.docEdit(hq, d.id)); break;
      case 'hqDocSend': { const el = $('#hd-steps'); run('hqDoc', { id: val('#hd-id'), title: val('#hd-title'), cat: val('#hd-cat'), steps: el ? el.value : '', kw: val('#hd-kw'), chg: val('#hd-chg') }); break; }
      case 'hqMenuEdit': m(H.menuEdit(hq, d.id)); break;
      case 'hqMenuSend': run('hqMenu', { id: val('#hm-id'), name: val('#hm-name'), cat: val('#hm-cat'), price: val('#hm-price'), from: val('#hm-from'), portion: val('#hm-portion') }); break;
      case 'hqMenuOff': if (sure('確定這個品項停售？每一家店的菜單都會拿掉。')) run('hqMenu', { id: val('#hm-id'), off: true }); break;
      case 'hqTeamEdit': m(H.teamEdit(hq, d.id)); break;
      case 'hqTeamSend': {
        const t = document.querySelector('#modal input[name="ht-role"]:checked');
        const stores = Array.from(document.querySelectorAll('#modal [data-ht-store]:checked')).map((el) => el.dataset.htStore);
        run('hqTeam', { id: val('#ht-id'), name: val('#ht-name'), title: val('#ht-title'), role: t ? t.value : '', stores, pin: val('#ht-pin') || undefined });
        break;
      }
      case 'hqTeamOff': if (sure('確定停用？這個人在所有裝置上的登入都會失效。')) run('hqTeamOff', { id: d.id }); break;
      case 'hqOwnerPinOpen': m(H.ownerPinModal(hq, d.id)); break;
      case 'hqOwnerPinSend': run('hqOwnerPin', { store: val('#op-store'), pin: val('#op-pin') }); break;
      /* ---------- 門市：總部對帳單、巡店改善、總部 SOP ---------- */
      case 'docAck': run('docAck', { id: d.id }); break;
      case 'hqDocRead': m(OS.hqStore.docModal(st, D, d.id)); break;
      case 'billOk': if (sure('確認這張對帳單的金額沒問題？')) run('billOk', { id: d.id }); break;
      case 'billAskOpen': m(OS.hqStore.askModal(st, D, d.id)); break;
      case 'billAskSend': if (!val('#ba-note')) { toast('請寫哪裡有疑問'); $('#ba-note').focus(); return; } run('billAsk', { id: val('#ba-id'), note: val('#ba-note') }); break;
      case 'auditFixOpen': m(OS.hqStore.fixModal(st, D, d.id, d.v)); break;
      case 'auditFixSend': if (!val('#af-note')) { toast('請寫怎麼改善的'); $('#af-note').focus(); return; } run('auditFix', { aid: val('#af-aid'), item: val('#af-item'), note: val('#af-note') }); break;
      case 'why': {
        const n = L.why(st, D, d.k, d.a);
        if (!n) { toast('這個數字只有店長和老闆看得到'); break; }
        const inside = !modal.hidden && modal.querySelector('.why');
        if (inside && whyCur) whyStack.push(whyCur); else { whyStack = []; whyHome = homeOf(); }
        whyCur = [d.k, d.a];
        swapDir = 'fwd';
        m(V.why(st, D, n, whyPath(), whyHome && whyHome.label));
        break;
      }
      case 'whyHome': {
        const h = whyHome;
        whyHome = null;
        whyStack = [];
        whyCur = null;
        swapDir = 'back';
        if (h) h.open();
        break;
      }
      case 'whyBack': case 'whyJump': {
        // 上一個＝路徑的最後一個；點路徑上的某一個＝回到那一層
        const i = d.act === 'whyJump' ? +d.i : whyStack.length - 1;
        const prev = whyStack[i];
        if (!prev) break;
        whyStack = whyStack.slice(0, i);
        whyCur = prev;
        swapDir = 'back';
        if (hq) { const n = L.chain.why(hq.meta, hq.dash, prev[0], prev[1], hq); if (n) m(H.why(n, hqStoreBtn(prev[1]), whyPath())); break; }
        const n = L.why(st, D, prev[0], prev[1]);
        if (n) m(V.why(st, D, n, whyPath(), whyHome && whyHome.label));
        break;
      }
      case 'pick': picked = d.id; loginScreen(); break;
      case 'unpick': picked = null; loginScreen(); break;
      case 'pickAt': pickedAt = d.id; picked = null; localStorage.setItem(ATKEY, d.id); loginScreen(); break;
      case 'unpickAt': pickedAt = null; picked = null; loginScreen(); break;
      case 'upgradeOpen': m(H.upgradeModal(st, D)); break;
      case 'upgradeSend': {
        const brand = val('#ug-brand');
        if (!brand) { toast('請填品牌名稱'); $('#ug-brand').focus(); return; }
        if (!/^\d{4,8}$/.test(val('#ug-pin'))) { toast('請輸入你的 PIN'); $('#ug-pin').focus(); return; }
        if (busy) return;
        busy = true;
        api.upgrade({ brand, short: val('#ug-short'), pin: val('#ug-pin') }).then((res) => { take(res); closeModal(); go(res.hq.pages[0]); toast(res.msg); }).catch((err) => toast(err.message)).finally(() => { busy = false; });
        break;
      }
      case 'hqWipe': {
        if (!sure('會刪除總部和每一家門市的全部資料（員工、班表、打卡、日結、對帳單、巡店紀錄），而且不能復原。確定嗎？')) return;
        const pin = window.prompt('請輸入你的 PIN 確認');
        if (!pin) return;
        api.wipe(pin).then(async () => { await logout(); toast('資料已清除'); }).catch((err) => toast(err.message));
        break;
      }
      case 'logout': logout(); break;
      case 'reload': location.reload(); break;
      case 'logoutAll':
        if (!sure('所有裝置（包括這一台）都要重新登入，確定嗎？')) break;
        api.logoutAll().then(async () => { picked = null; pinAsked = false; closeModal(); await refreshCfg(); loginScreen(); toast('所有裝置都登出了'); }).catch((err) => toast(err.message));
        break;
      case 'account': m(hq ? (api.mode === 'demo' ? `<h2>${esc(hq.me.name)}</h2><p class="note">總部・${L.chain.HROLE[hq.role]}・${esc(hq.me.title)}・加盟連鎖試用</p><p class="note">試用模式不用登入：用上方的試用列切換總部的角色、門市和時間。</p><div class="acts"><button class="btn" data-act="demoExit">離開試用</button><button class="btn p" data-act="close">關閉</button></div>`
        : `<h2>${esc(hq.me.name)}</h2><p class="note">總部・${L.chain.HROLE[hq.role]}・${esc(hq.me.title)}・資料在${esc(api.where())}</p><div class="acts" style="justify-content:flex-start"><button class="btn" data-act="hqPin">改我的 PIN</button>${api.mode === 'server' ? '<button class="btn" data-act="logoutAll">登出所有裝置</button>' : ''}<button class="btn p" data-act="logout">登出／換人</button><button class="btn" data-act="close">關閉</button></div>`) : api.mode === 'demo' ? `<h2>${esc(D.me.name)}</h2><p class="note">${L.ROLE[D.me.role]}・${esc(D.me.title)}・試用模式</p><p class="note">試用模式不用登入：用上方的試用列直接切換角色和時間。</p><div class="acts"><button class="btn" data-act="demoExit">離開試用</button><button class="btn p" data-act="close">關閉</button></div>` : `<h2>${esc(D.me.name)}</h2><p class="note">${L.ROLE[D.me.role]}・${esc(D.me.title)}・資料在${esc(api.where())}</p><div class="acts" style="justify-content:flex-start"><button class="btn" data-act="pin">改我的 PIN</button>${api.mode === 'server' ? '<button class="btn" data-act="logoutAll">登出所有裝置</button>' : ''}<button class="btn p" data-act="logout">登出／換人</button><button class="btn" data-act="close">關閉</button></div>`); break;
      case 'inbox': {
        const s = seen();
        s[me] = D.msgs.length ? D.msgs[0].id : 0;
        localStorage.setItem(seenKey(), JSON.stringify(s));
        renderTop();
        m(V.inbox(st, D));
        break;
      }
      case 'clockIn': run('clockIn'); break;
      case 'offPunch': if (d.v === 'clockIn' || sure('確定要打下班卡嗎？')) queuePunch(d.v); break;
      case 'retryNet': location.reload(); break;
      case 'clockOut': if (sure('確定要打下班卡嗎？')) run('clockOut'); break;
      case 'readNote': run('readNote', { id: d.id }); break;
      case 'noteNew': m(V.noteModal(st, D)); break;
      case 'noteSend': run('note', { title: val('#nt-title'), body: val('#nt-body') }); break;
      case 'week': ui.week = +d.w; render(); break;
      case 'auto': {
        if (OS.sched.shifts(D.v, ui.week).length && !sure('重新產生會取代目前的草稿與還沒開始的班，確定嗎？')) break;
        const was = st.autoRun ? st.autoRun.id : 0;
        // 排好之後直接演一遍：預估 → 人力 → 排班 → 勞基法 → 接下來的操作
        run('autoSchedule', { w: ui.week }).then((ok) => { if (ok && st && st.autoRun && st.autoRun.id !== was) autoAnim(); });
        break;
      }
      case 'autoAnim': autoAnim(); break;
      case 'habit': if (!modal.hidden) swapDir = 'fwd'; openHabit(d.id, d.w, d.from); break;
      case 'habitBack': swapDir = 'back'; autoAnim({ at: d.from === 'aa4' ? 4 : 1 }); break;
      case 'aaSkip': if (OS.lanim) OS.lanim.skip(); break;
      case 'aaStage': if (OS.lanim) OS.lanim.show(+d.i); break;
      case 'publish': run('publish', { w: ui.week }); break;
      case 'fill': run('fillGaps', { w: ui.week }); break;
      case 'schedCfgOpen': m(V.schedCfgModal(st, D)); break;
      case 'schedCfgSave': run('schedCfg', { on: $('#sc-on').checked, dow: Number(val('#sc-dow')), t: Number(val('#sc-t')), make: $('#sc-make').checked }); break;
      case 'hireOpen': m(V.staffModal(st, D, null, { k: d.k, w: Number(d.w) })); break;
      case 'myEmail': run('setEmail', { email: val('#me-email') }); break;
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
      case 'leave': { const k = $(`#lk-${d.id}`); run('leaveDecide', { id: d.id, ok: d.ok === '1', cover: d.cover === '1', call: d.call === '1', ...(k && k.value && d.ok === '1' ? { kind: k.value } : {}) }); break; }
      case 'alNotice': run('alNotice', { sid: d.id }); break;
      case 'alPay': if (sure('登記上一年度沒休完的特休已經折算發給？會記一筆支出「薪資補發」並通知本人。')) run('alPay', { sid: d.id }); break;
      case 'lvLogOpen': m(V.lvLogModal(st, D)); break;
      case 'lvLogSave': run('leaveLog', { sid: val('#ll-sid'), date: val('#ll-date'), kind: val('#ll-kind'), h: val('#ll-h'), why: val('#ll-why') }); break;
      case 'ackWeek': run('ackWeek', { w: Number(d.id) }); break;
      case 'ackRemind': run('ackRemind', { w: d.id != null && d.id !== '' ? Number(d.id) : ui.week }); break;
      case 'callYes': run('callReply', { id: d.id, ok: true }); break;
      case 'callNo': run('callReply', { id: d.id, ok: false }); break;
      case 'callOff': if (sure('確定取消這次徵人？會通知被問的人不用來。')) run('callOff', { id: d.id }); break;
      case 'callShift': run('callOpen', { shift: d.id }); break;
      case 'callSlot': run('callOpen', { date: d.date, k: d.k }); break;
      case 'lineBind':
        if (api.mode === 'demo') m(V.lineModal(st, D, { demo: true }));
        else if (api.mode !== 'server') toast('LINE 通知要用伺服器版（全店共用），並設定店的 LINE 官方帳號');
        else api.lineCode().then((j) => m(V.lineModal(st, D, j))).catch((err) => toast(err.message));
        break;
      case 'lineOff': if (sure('解除後班表、徵人不會再傳到 LINE，確定嗎？')) run('lineOff'); break;
      case 'lineDemo': run('lineDemo'); break;
      case 'shiftTo': run('editShift', { id: d.id, to: d.to }); break;
      case 'swap': run('swapDecide', { id: d.id, ok: d.ok === '1' }); break;
      case 'leaveSend': run('leaveReq', { date: val('#lv-day'), kind: val('#lv-kind') || undefined, why: val('#lv-why') }); break;
      case 'receive': m(V.receiveModal(st, D, d.id)); break;
      case 'receiveOk': run('receive', { id: d.id, qty: +val('#rc-qty') }); break;
      case 'order': m(V.orderModal(st, D, d.id)); break;
      case 'orderSend': run('order', { iid: d.id, qty: +val('#po-qty') }); break;
      case 'ingNew': m(V.ingModal(st, D, null)); break;
      case 'ingEdit': m(V.ingModal(st, D, d.id)); break;
      case 'ingSave': run('ingSave', { id: d.id || null, name: val('#ig-name'), unit: val('#ig-unit'), safety: val('#ig-safety'), par: val('#ig-par'), step: val('#ig-step'), cost: val('#ig-cost'), sup: val('#ig-sup'), lead: val('#ig-lead'), stock: $('#ig-stock') ? val('#ig-stock') : null, ...($('#ig-meat') ? { meat: val('#ig-meat'), orig: val('#ig-orig'), gmo: val('#ig-gmo') } : {}) }); break;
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
      case 'staffSave': run('staffSave', {
        id: d.id || null, name: val('#sf-name'), title: val('#sf-title'), role: val('#sf-role'), area: val('#sf-area'), wage: val('#sf-wage'), ft: val('#sf-ft') === '1', cap: val('#sf-cap'), pin: val('#sf-pin'), email: val('#sf-email'), ...($('#sf-hire') ? { hire: val('#sf-hire') } : {}), ...(d.apply ? { apply: d.apply, w: Number(d.w) } : {}),
        ...($('#sf-birth') ? { birth: val('#sf-birth'), hc: val('#sf-hc'), pe: val('#sf-pe'), insIn: val('#sf-insIn'), cert: $('#sf-cert').checked, guard: $('#sf-guard').checked, salary: val('#sf-salary'), dep: val('#sf-dep'), pen6: val('#sf-pen6') } : {}),
      }); break;
      case 'staffOff': if (sure('停用後這個人就不能登入，之後的班也會移除（打卡紀錄保留）；沒休完的特休要折算工資。確定嗎？')) run('staffRemove', { id: d.id }); break;
      case 'pin': m(V.pinModal(st, D, false)); break;
      case 'hqPin': m(V.pinModal(null, null, false, 'hqPinSave')); break;
      case 'pinSave': case 'hqPinSave': {
        const a = val('#pn-1');
        if (!PINOK.test(a)) { toast('PIN 要 6–8 位數字'); return; }
        if (a !== val('#pn-2')) { toast('兩次輸入的 PIN 不一樣'); return; }
        run(d.act === 'hqPinSave' ? 'hqMyPin' : 'setPin', { pin: a });
        break;
      }
      case 'fixAtt': run('fixAtt', { id: d.id, out: +val(`#fx-${d.id}`) }); break;
      case 'doc': m(V.docModal(st, D, d.id, false)); break;
      case 'docNew': m(V.docModal(st, D, null, true, d.q)); break;
      case 'docEdit': m(V.docModal(st, D, d.id, true)); break;
      case 'docSave': run('docSave', { id: d.id || null, title: val('#dc-title'), cat: val('#dc-cat'), steps: $('#dc-steps').value, kw: val('#dc-kw') }); break;
      case 'qa': ask(d.q); break;
      case 'advArea': ui.advArea = d.v; render(); break;
      case 'advGo': {
        // 四象限點一項：如果分類篩掉了就切回「全部」，再捲到那張卡
        const sel = `[data-adv="${CSS.escape(d.id)}"]`;
        if (!document.querySelector(sel)) { ui.advArea = 'all'; render(); }
        const el = document.querySelector(sel);
        if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1600); const b = el.querySelector('button'); if (b) b.focus({ preventScroll: true }); }
        break;
      }
      case 'cmpF': ui.cmpF = d.v; render(); break;
      case 'cmpCat': ui.cmpCat = d.v; render(); break;
      case 'fishCat': ui.fishCat = d.v; render(); break;
      case 'cmpNew': m(V.cmpModal(st, D)); break;
      case 'cmpAdd': {
        if (Array.from(val('#cp-text')).length < 4) { toast('請寫下客人反映什麼（至少 4 個字）'); $('#cp-text').focus(); return; }
        const lv = $('input[name=cp-lvl]:checked');
        ui.cmpF = 'open';
        run('cmpAdd', { ch: val('#cp-ch'), cat: val('#cp-cat'), date: val('#cp-date'), t: val('#cp-t'), lvl: lv ? lv.value : 'mid', text: val('#cp-text'), ref: val('#cp-ref'), custName: val('#cp-cn'), custTel: val('#cp-tel'), to: val('#cp-to'), sid: val('#cp-sid') });
        break;
      }
      case 'cmpNote': {
        const tx = val(`#cn-${d.id}`);
        if (!tx) { toast('請寫備註內容'); $(`#cn-${d.id}`).focus(); return; }
        run('cmpNote', { id: d.id, text: tx });
        break;
      }
      case 'cmpAssign': run('cmpAssign', { id: d.id, to: val(`#ct-${d.id}`) }); break;
      case 'cmpCloseOpen': m(V.cmpCloseModal(st, D, d.id)); break;
      case 'cmpClose': if (!val('#cc-cause')) { toast('請選原因'); $('#cc-cause').focus(); return; } run('cmpClose', { id: d.id, how: val('#cc-how'), amt: val('#cc-amt'), cause: val('#cc-cause'), note: val('#cc-note'), prevent: val('#cc-prev'), doc: val('#cc-doc') }); break;
      case 'cmpReopen': if (sure('重新打開這筆客訴？上次的補償還是算在支出裡。')) run('cmpReopen', { id: d.id }); break;
      case 'revF': ui.revF = d.v; render(); break;
      case 'revL': ui.revL = d.v; render(); break;
      case 'revSync': revSync(false); break;
      case 'revReplyOpen': m(V.revReplyModal(st, D, d.id)); break;
      case 'revCmpOpen': m(V.revCmpModal(st, D, d.id)); break;
      case 'revCopy': {
        const tx = val('#rv-text');
        const pick = () => { const el = $('#rv-text'); if (el) { el.focus(); el.select(); } toast('已選取回覆，請按複製（Ctrl＋C）'); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(tx).then(() => toast('已複製，到 Google 貼上'), pick); else pick();
        break;
      }
      case 'revDraft': case 'revReply': {
        if (Array.from(val('#rv-text')).length < 4) { toast('回覆至少要 4 個字'); $('#rv-text').focus(); return; }
        run(d.act, { id: d.id, text: val('#rv-text') });
        break;
      }
      case 'revToCmp': run('revToCmp', { id: d.id, cat: val('#rc-cat'), lvl: val('#rc-lvl') }); break;
      case 'revSkip': if (sure('這則評論標為不需回覆？（例如只有星等、沒有內容）')) run('revSkip', { id: d.id, why: '只有星等或不需回覆' }); break;
      case 'revAssign': run('revAssign', { id: d.id, to: val(`#rt-${d.id}`) }); break;
      case 'revReopen': if (sure('重新打開這則評論？會重新算回覆期限。')) run('revReopen', { id: d.id }); break;
      case 'revSet': run('revSet', { place: val('#rv-place'), ...(ui.revName ? { name: ui.revName } : {}), cs: Array.from(document.querySelectorAll('input[name=rv-cs]:checked')).map((e) => e.value) }); break;
      case 'revFind': revFind(); break;
      case 'revPick': { $('#rv-place').value = d.id; ui.revName = d.n; $('#rv-found').innerHTML = `<p class="note">已選：<b>${esc(d.n)}</b>，按「儲存設定」</p>`; break; }
      case 'advMark': run('adviceMark', { id: d.id, st: d.st, title: d.t }); break;
      case 'finMonth': ui.finPrev = d.v === 'prev'; render(); break;
      case 'expAdd': {
        const amt = Number(val('#ex-amt'));
        if (!amt || amt <= 0) { toast('請填金額'); $('#ex-amt').focus(); return; }
        ui.finPrev = val('#ex-date').slice(0, 7) < D.now.date.slice(0, 7);
        run('expAdd', { date: val('#ex-date'), cat: val('#ex-cat'), amt, note: val('#ex-note') });
        break;
      }
      case 'expDel': if (sure('確定刪除這筆支出？')) run('expDel', { id: d.id }); break;
      case 'finRow': {
        const row = document.querySelector('[data-fx][hidden]');
        if (!row) { toast('固定成本最多 12 項'); return; }
        row.hidden = false;
        row.querySelector('input').focus();
        break;
      }
      case 'finSave': run('finSet', { fixed: Array.from(document.querySelectorAll('[data-fx]')).map((r) => ({ name: r.querySelector('.fx-n').value, amt: r.querySelector('.fx-a').value })), deliv: val('#fx-deliv') }); break;
      case 'settings': run('settings', { name: val('#set-name'), target: val('#set-target'), base: val('#set-base'), capacity: val('#set-cap') }); break;
      case 'taskNew': m(V.taskModal(st, D, null)); break;
      case 'taskEdit': m(V.taskModal(st, D, d.id)); break;
      case 'taskSave': run('taskSave', { id: d.id || null, title: val('#tk-title'), due: +val('#tk-due'), area: val('#tk-area'), sop: val('#tk-sop'), today: !!($('#tk-today') && $('#tk-today').checked) }); break;
      case 'taskDel': if (sure('確定刪除這個任務？')) run('taskRemove', { id: d.id }); break;
      case 'export': {
        // 分開存的舊月份（每月紀錄）先讀回來，備份檔才是完整的 5 年
        const cold = Object.keys((st && st.arcCold) || {});
        const go2 = () => {
          const blob = new Blob([JSON.stringify(st, null, 1)], { type: 'application/json' });
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = `restaurant-backup-${D.now.date}.json`;
          document.body.appendChild(a);
          a.click();
          setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
          toast('備份已下載（不含 PIN）');
        };
        // 讀完還有缺的月份：不下載（少了舊月份的備份檔，拿去還原會把那幾個月弄丟）
        const full = () => { const miss = cold.filter((ym) => !(st.arcHave && st.arcHave[ym])); if (miss.length) toast(`還有 ${miss.length} 個月的舊紀錄讀不到，這次沒有下載，請稍後再試`); else go2(); };
        if (cold.length && V.arcLoad) { toast(`讀取舊月份的紀錄（${cold.length} 個月）…`); V.arcLoad(X, cold).then(full).catch((err) => toast(`舊月份讀不到，沒有下載：${err.message}`)); } else go2();
        break;
      }
      case 'baks': api.backups().then((j) => bakModal(j.list || [])).catch((err) => toast(err.message)); break;
      case 'bakRestore': {
        if (!sure(`會把這家店換回 ${d.when} 的資料（之後的打卡、日結、班表都會不見；換之前現在的資料會先留一份）。確定嗎？`)) return;
        const pin = window.prompt('請輸入你的 PIN 確認');
        if (!pin) return;
        api.restoreBak(d.key, pin).then((res) => { closeModal(); take(res); render(); toast(`已換回 ${d.when} 的資料`); }).catch((err) => toast(err.message));
        break;
      }
      case 'wipe': {
        if (!sure(api.mode === 'server' ? '會刪除這家店的全部資料（員工、班表、打卡、日結）。清除前伺服器會留一份備份 30 天，但要找負責系統的人才救得回來。確定嗎？' : '會刪除這家店的全部資料（員工、班表、打卡、日結），而且不能復原。確定嗎？')) return;
        const pin = api.mode === 'server' ? window.prompt('請輸入你的 PIN 確認') : '';
        if (api.mode === 'server' && !pin) return;
        api.wipe(pin).then(async () => { await logout(); toast('資料已清除'); }).catch((err) => toast(err.message));
        break;
      }
      default: if (V.acts && V.acts[d.act]) V.acts[d.act](d, b, X); break;
    }
  });
  // 產生範例資料要一點時間：先讓提示畫出來再算
  function demoWork(fn, msg, after) {
    busy = true;
    toast('產生範例資料中…');
    setTimeout(async () => {
      try { const res = await fn(); take(res); closeModal(); if (after) after(); else render(); toast(msg); } catch (e) { toast(e.message || '沒有成功'); } finally { busy = false; }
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
    if (V.onChange && V.onChange(t, X)) return;
    if (t.matches('[data-task]')) {
      // 溫度任務：要先填冷藏、冷凍溫度才能打勾
      const tc = $(`#tc-${t.dataset.task}`);
      if (t.checked && tc) {
        const tf = $(`#tf-${t.dataset.task}`);
        if (tc.value === '' || !tf || tf.value === '') { t.checked = false; toast('先填冷藏和冷凍溫度再打勾'); (tc.value === '' ? tc : tf).focus(); return; }
        run('task', { id: t.dataset.task, done: true, c: tc.value, f: tf.value });
      } else run('task', { id: t.dataset.task, done: t.checked });
    }
    else if (t.matches('[data-oa]')) { const n = Array.from(document.querySelectorAll('#modal [data-oa]:checked')).reduce((a, el) => a + Number(el.dataset.cost), 0); const out = $('#oa-sum'); if (out) out.textContent = OS.money(n); }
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
  document.addEventListener('input', (e) => { if (V.onInput) V.onInput(e.target, X); });
  if (V.dropInit) V.dropInit(X);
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
        res = await api.login(picked, pin, cfg.chain ? pickedAt : null);
      } else if (f.dataset.form === 'setup') {
        const pin = val('#su-pin');
        if (!PINOK.test(pin)) { toast('PIN 要 6–8 位數字'); return; }
        if (pin !== val('#su-pin2')) { toast('兩次輸入的 PIN 不一樣'); return; }
        res = await api.setup({ store: val('#su-store'), name: val('#su-name'), pin, sample: $('#su-sample').checked, key: val('#su-key') });
        toast('開通完成！先到「人員」把大家的名字和 PIN 設好');
      }
      if (res) { take(res); picked = null; view = res.hq ? res.hq.pages[0] : 'today'; if (location.hash !== `#${view}`) location.hash = view; route(); }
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
  window.addEventListener('hashchange', () => { if (st || hq) { route(); sync(); } }); // 換頁時順便拿最新資料

  /* ---------- 時鐘與同步 ---------- */
  const typing = () => { const a = document.activeElement; return !!a && main.contains(a) && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName); };
  async function sync() {
    if (!(st || hq) || busy || document.hidden || !modal.hidden || typing()) return;
    if (outbox().length) await flushOut();
    try {
      const res = await api.session(st ? st.rev : hq ? hq.rev : null);
      if (!res) { await refreshCfg(); loginScreen(); return; }
      if (res.same) return; // 伺服器說沒有新資料
      const atNow = res.chain ? res.chain.at : null;
      if (atNow !== (chainInfo ? chainInfo.at : null)) { take(res); route(); return; } // 別的分頁換了經營方式、總部或門市
      if (res.hq || hq) { if (!res.hq || !hq || res.hq.rev !== hq.rev) { take(res); route(); } return; } // 別的分頁換了總部／門市，或總部資料有變
      if (res.state.rev !== st.rev) { take(res); render(); }
    } catch (e) { /* 離線時下次再試 */ }
  }
  function tick() {
    const now = renderClock();
    if (now.min !== lastMin) { lastMin = now.min; if ((st || hq) && modal.hidden && !typing()) render(); }
  }
  const demoKey = (k) => !!k && (k === DKEY || k === CMODE || k.startsWith(CKEY));
  window.addEventListener('storage', (e) => { if (api && ((api.mode === 'local' && e.key === LKEY) || (api.mode === 'demo' && demoKey(e.key)))) sync(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });

  const top = $('#top');
  new ResizeObserver(() => document.documentElement.style.setProperty('--toph', `${top.offsetHeight}px`)).observe(top);

  (async function boot() {
    try {
      renderClock();
      api = await detect();
      OS.lapp = { mode: api.mode, where: api.where };
      if (api === demo) { L.offset = Number(localStorage.getItem(DOFFKEY)) || 0; renderClock(); }
      if (api === local || api === demo) cfg = await api.config();
      if (offline) { offlineScreen(); return; }
      const res = await api.session().catch(() => null);
      if (res && (res.state || res.hq)) { take(res); route(); } else loginScreen();
      if (outbox().length) flushOut();
    } finally {
      document.body.classList.remove('booting'); // 就算出錯也要讓畫面顯示出來
      // 離線快取（sw.js，scripts/ros-build.cjs 產生）：第二次打開用手機裡存的程式，沒網路也打得開
      if ('serviceWorker' in navigator && (location.protocol === 'https:' || /^(localhost|127\.0\.0\.1)$/.test(location.hostname))) navigator.serviceWorker.register('sw.js').catch(() => {});
    }
    setInterval(tick, 15000);
    setInterval(sync, api.mode === 'server' ? 20000 : 60000);
  }());
})();
