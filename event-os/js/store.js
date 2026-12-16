/* 活動企劃營運系統：資料存哪裡。
 *   雲端模式：網站有接資料庫時，大家共用一份（/event-os/api），用「名字＋PIN」登入，權限在伺服器判斷。
 *   單機模式：沒有伺服器（直接打開檔案、試用）或伺服器沒接資料庫時，資料存在這台裝置（localStorage），
 *            照片存在 IndexedDB。單機模式可以「切換身分預覽」，看每個角色會看到什麼。
 * 畫面只跟這個檔案講話：S.db（看得到的資料）、S.me（我是誰）、S.perms（權限表）、save / remove / stock / uploadPhoto。 */
(function init(root) {
  const EOS = root.EOS;
  const LS_DB = 'eos:db:v1';
  const LS_TOKEN = 'eos:token';
  const LS_PREVIEW = 'eos:preview';
  const COLS = ['clients', 'events', 'vendors', 'supplies', 'purchases', 'templates', 'staff', 'schedule'];

  const S = {
    mode: '', // 'cloud' | 'local'
    ready: false, // 開通了沒
    config: null,
    db: null, // 畫面看到的資料（已經照權限拿掉看不到的部分）
    me: null, // { id, name, role }
    perms: EOS.defaultPerms(),
    error: '',
    listeners: [],
  };
  const emit = () => S.listeners.forEach((f) => f());
  S.onChange = (f) => S.listeners.push(f);

  class ApiError extends Error {
    constructor(status, message, data) { super(message); this.status = status; this.data = data; }
  }
  async function api(path, { method = 'GET', body, raw, type } = {}) {
    const headers = {};
    const tok = localStorage.getItem(LS_TOKEN);
    if (tok) headers.Authorization = `Bearer ${tok}`;
    let payload;
    if (raw) { payload = raw; headers['Content-Type'] = type || 'application/octet-stream'; } else if (body !== undefined) { payload = JSON.stringify(body); headers['Content-Type'] = 'application/json'; }
    const r = await fetch(`api/${path}`, { method, headers, body: payload, cache: 'no-store' });
    let data = null;
    try { data = await r.json(); } catch (e) { data = null; }
    if (!r.ok) {
      if (r.status === 401 && tok) { localStorage.removeItem(LS_TOKEN); }
      throw new ApiError(r.status, (data && data.error) || `連線失敗（${r.status}）`, data);
    }
    return data;
  }

  /* ---------- 單機模式 ---------- */
  let local = null; // 完整資料（沒有拿掉任何東西）
  const blank = () => ({
    clients: [], events: [], vendors: [], supplies: [], purchases: [], templates: [], staff: [], schedule: [], settings: null,
  });
  function loadLocal() {
    try { local = JSON.parse(localStorage.getItem(LS_DB) || 'null'); } catch (e) { local = null; }
    if (local) COLS.forEach((c) => { if (!Array.isArray(local[c])) local[c] = []; });
    return local;
  }
  function saveLocal() {
    try { localStorage.setItem(LS_DB, JSON.stringify(local)); } catch (e) {
      throw new Error('這台裝置的儲存空間滿了：請到「設定」下載備份，或改用雲端模式');
    }
  }
  // 單機模式也照權限算一次，「切換身分預覽」才看得出差別
  function localViewer() {
    const id = localStorage.getItem(LS_PREVIEW);
    const st = local.staff.find((s) => s.id === id) || local.staff.find((s) => s.role === 'owner') || local.staff[0];
    return st ? { id: st.id, name: st.name, role: st.role } : { id: 'owner', name: '負責人', role: 'owner' };
  }
  function buildLocalView() {
    S.perms = EOS.normPerms(local.settings && local.settings.perms);
    S.me = localViewer();
    const db = {};
    COLS.forEach((c) => {
      db[c] = EOS.canRead(S.perms, S.me, c) ? local[c].map((r) => EOS.redact(c, r, S.perms, S.me)) : [];
    });
    db.settings = EOS.redact('settings', local.settings, S.perms, S.me);
    S.db = db;
  }
  function localSetup({ company, name, demo }) {
    local = blank();
    local.settings = EOS.defaultSettings(company || '活動企劃公司');
    local.supplies = EOS.seedSupplies();
    local.templates = EOS.seedTemplates();
    if (demo) {
      const d = EOS.demoData();
      COLS.forEach((c) => { if (d[c]) local[c] = d[c]; });
      if (name) local.staff[0].name = name;
    } else {
      local.staff = [{
        id: 'st-owner', name: name || '負責人', title: '負責人', dept: '經營管理', role: 'owner', empType: '正職', active: true, skills: [], avail: [], priv: {},
      }];
    }
    localStorage.removeItem(LS_PREVIEW);
    saveLocal();
    S.mode = 'local'; S.ready = true;
    buildLocalView();
  }

  /* ---------- 照片：單機存 IndexedDB ---------- */
  let idb = null;
  function openIdb() {
    if (idb) return idb;
    idb = new Promise((resolve, reject) => {
      const req = indexedDB.open('eos-photos', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('p');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return idb;
  }
  async function idbPut(key, blob) {
    const db = await openIdb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('p', 'readwrite'); tx.objectStore('p').put(blob, key);
      tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
    });
  }
  async function idbGet(key) {
    const db = await openIdb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('p', 'readonly'); const r = tx.objectStore('p').get(key);
      r.onsuccess = () => resolve(r.result || null); r.onerror = () => reject(r.error);
    });
  }
  const urlCache = new Map();
  // 照片網址：單機的 local:xxx 換成這台裝置上的圖；其他直接用
  S.photoSrc = async (url) => {
    if (!url || !url.startsWith('local:')) return url;
    if (urlCache.has(url)) return urlCache.get(url);
    const blob = await idbGet(url.slice(6)).catch(() => null);
    const out = blob ? URL.createObjectURL(blob) : '';
    urlCache.set(url, out);
    return out;
  };

  // 上傳前先縮圖：長邊 1600px、JPEG 品質 0.82（手機照片 4–8MB → 約 200–400KB）
  async function shrink(file, max = 1600) {
    if (!/^image\//.test(file.type)) throw new Error('只能上傳圖片');
    const bmp = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('這張圖片打不開'));
      img.src = URL.createObjectURL(file);
    });
    const k = Math.min(1, max / Math.max(bmp.naturalWidth, bmp.naturalHeight));
    const cv = document.createElement('canvas');
    cv.width = Math.round(bmp.naturalWidth * k); cv.height = Math.round(bmp.naturalHeight * k);
    cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
    URL.revokeObjectURL(bmp.src);
    return new Promise((resolve) => { cv.toBlob((b) => resolve(b), 'image/jpeg', 0.82); });
  }
  S.uploadPhoto = async (file) => {
    const blob = await shrink(file);
    if (S.mode === 'local') {
      const id = EOS.uid('ph');
      await idbPut(id, blob);
      return `local:${id}`;
    }
    const r = await api('photo', { method: 'POST', raw: blob, type: 'image/jpeg' });
    return r.url;
  };

  /* ---------- 共用的讀寫 ---------- */
  S.list = (col) => (S.db && S.db[col]) || [];
  S.get = (col, id) => S.list(col).find((r) => r.id === id) || null;
  S.can = (mod, lv = 1) => EOS.can(S.perms, S.me, mod, lv);
  S.money = () => EOS.seesMoney(S.perms, S.me);
  S.priv = () => EOS.seesPriv(S.perms, S.me);
  S.canWrite = (col, id) => EOS.canWrite(S.perms, S.me, col, id);
  S.canDelete = (col) => EOS.canDelete(S.perms, S.me, col);

  function putView(col, rec) {
    if (col === 'settings') { S.db.settings = rec; return; }
    const list = S.db[col];
    const i = list.findIndex((r) => r.id === rec.id);
    if (i >= 0) list[i] = rec; else list.push(rec);
  }
  // 存一筆（新的或改過的）；回傳存好的那筆
  S.save = async (col, rec) => {
    const id = col === 'settings' ? 'main' : (rec.id || EOS.uid(col.slice(0, 2)));
    if (!S.canWrite(col, id)) throw new Error('你沒有修改這裡的權限');
    if (S.mode === 'local') {
      const list = col === 'settings' ? null : local[col];
      const old = col === 'settings' ? local.settings : list.find((r) => r.id === id);
      const merged = EOS.mergeWrite(col, old, EOS.clean(col, { ...rec, id }, id), S.perms, S.me);
      merged.rev = ((old && old.rev) || 0) + 1;
      merged.updatedAt = Date.now(); merged.updatedBy = S.me.id;
      if (!old) merged.createdAt = Date.now();
      if (col === 'settings') local.settings = merged;
      else if (old) list[list.indexOf(old)] = merged; else list.push(merged);
      saveLocal();
      buildLocalView();
      emit();
      return col === 'settings' ? S.db.settings : S.get(col, id);
    }
    try {
      const r = await api(`rec/${col}/${encodeURIComponent(id)}`, { method: 'PUT', body: { rec: { ...rec, id } } });
      putView(col, r.rec);
      if (col === 'settings') S.perms = EOS.normPerms(r.rec.perms);
      emit();
      return r.rec;
    } catch (e) {
      if (e.status === 409 && e.data && e.data.current) {
        putView(col, e.data.current); emit();
        throw new Error('剛剛有同事改過這筆資料，已經換成最新的版本，請再改一次');
      }
      throw e;
    }
  };
  S.remove = async (col, id) => {
    if (!S.canDelete(col)) throw new Error('你沒有刪除這筆的權限（有金額或個資的資料，請負責人或會計刪除）');
    if (S.mode === 'local') {
      local[col] = local[col].filter((r) => r.id !== id);
      saveLocal(); buildLocalView(); emit();
      return;
    }
    await api(`rec/${col}/${encodeURIComponent(id)}`, { method: 'DELETE' });
    S.db[col] = S.db[col].filter((r) => r.id !== id);
    emit();
  };
  // 庫存加減：[{ sid, delta }]（活動扣消耗品、進貨、盤點）。雲端在伺服器一次做完，不怕兩個人同時改
  S.stock = async (moves) => {
    if (S.mode === 'local') {
      moves.forEach((m) => {
        const s = local.supplies.find((x) => x.id === m.sid);
        if (s) { s.stock = Math.round((EOS.num(s.stock) + EOS.num(m.delta)) * 100) / 100; s.rev = (s.rev || 0) + 1; }
      });
      saveLocal(); buildLocalView(); emit();
      return;
    }
    const r = await api('stock', { method: 'POST', body: { moves } });
    r.supplies.forEach((s) => putView('supplies', s));
    emit();
  };

  /* ---------- 開機、登入 ---------- */
  S.boot = async () => {
    S.error = '';
    const forced = localStorage.getItem('eos:mode') === 'local';
    if (!forced && /^https?:$/.test(location.protocol)) {
      try {
        const cfg = await api('config');
        S.mode = 'cloud'; S.config = cfg; S.ready = !!cfg.ready;
        if (S.ready && localStorage.getItem(LS_TOKEN)) await S.refresh();
        return;
      } catch (e) {
        // 沒有伺服器（靜態網站、直接開檔案）或伺服器沒接資料庫 → 單機模式
        S.error = e.status === 503 && e.data && e.data.error === 'no_database' ? 'no_database' : '';
      }
    }
    S.mode = 'local';
    S.ready = !!loadLocal();
    if (S.ready) buildLocalView();
  };
  S.loggedIn = () => !!(S.me && S.db);
  S.refresh = async () => {
    if (S.mode === 'local') { buildLocalView(); emit(); return; }
    try {
      const r = await api('data');
      S.db = r.data; S.me = r.me; S.perms = EOS.normPerms(r.perms);
      emit();
    } catch (e) {
      if (e.status === 401) { S.me = null; S.db = null; emit(); }
      throw e;
    }
  };
  S.setup = async (o) => {
    if (S.mode === 'local') { localSetup(o); emit(); return; }
    const r = await api('setup', { method: 'POST', body: o });
    localStorage.setItem(LS_TOKEN, r.token);
    S.ready = true;
    await S.refresh();
  };
  S.login = async (sid, pin) => {
    const r = await api('login', { method: 'POST', body: { sid, pin } });
    localStorage.setItem(LS_TOKEN, r.token);
    await S.refresh();
  };
  S.logout = async () => {
    localStorage.removeItem(LS_TOKEN);
    if (S.mode === 'local') { localStorage.removeItem(LS_PREVIEW); emit(); return; }
    S.me = null; S.db = null;
    // 登入名單重新抓一次（剛新增的同事才會出現）
    try { S.config = await api('config'); } catch (e) { /* 沒網路就用舊的名單 */ }
    emit();
  };
  S.useLocal = (on) => { if (on) localStorage.setItem('eos:mode', 'local'); else localStorage.removeItem('eos:mode'); };
  // 單機模式：用別的同事的身分看看（看權限設得對不對）
  S.preview = (staffId) => {
    if (S.mode !== 'local') return;
    if (staffId) localStorage.setItem(LS_PREVIEW, staffId); else localStorage.removeItem(LS_PREVIEW);
    buildLocalView(); emit();
  };
  S.isPreview = () => S.mode === 'local' && !!localStorage.getItem(LS_PREVIEW) && S.me && S.me.role !== 'owner';
  S.changePin = (old, pin) => api('pin', { method: 'POST', body: { old, pin } });
  S.setStaffPin = (id, pin) => api('staff-pin', { method: 'POST', body: { id, pin } });

  // 備份：雲端向伺服器拿完整資料（只有負責人）；單機直接拿
  S.backup = async () => {
    if (S.mode === 'local') return JSON.parse(JSON.stringify(local));
    return (await api('backup')).data;
  };
  S.restore = async (data) => {
    if (!data || !data.settings || !Array.isArray(data.events)) throw new Error('這不是這個系統的備份檔');
    if (S.mode === 'local') {
      local = blank(); COLS.forEach((c) => { local[c] = Array.isArray(data[c]) ? data[c] : []; }); local.settings = data.settings;
      saveLocal(); buildLocalView(); emit();
      return;
    }
    await api('restore', { method: 'POST', body: { data } });
    await S.refresh();
  };
  // 示範資料：載入（資料還空的時候）或清掉（demo: true 的全部刪掉）
  S.demo = async (action) => {
    if (S.mode === 'local') {
      if (action === 'clear') {
        COLS.forEach((c) => { local[c] = local[c].filter((r) => !r.demo); });
        if (!local.staff.some((s) => s.role === 'owner')) {
          local.staff.unshift({
            id: 'st-owner', name: '負責人', title: '負責人', dept: '經營管理', role: 'owner', empType: '正職', active: true, skills: [], avail: [], priv: {},
          });
        }
        localStorage.removeItem(LS_PREVIEW);
      } else {
        const d = EOS.demoData();
        COLS.forEach((c) => {
          if (!d[c]) return;
          const have = new Set(local[c].map((r) => r.id));
          d[c].forEach((r) => { if (!have.has(r.id)) local[c].push({ ...r, demo: true }); });
        });
      }
      saveLocal(); buildLocalView(); emit();
      return;
    }
    await api('demo', { method: 'POST', body: { action } });
    await S.refresh();
  };
  S.wipeLocal = () => { localStorage.removeItem(LS_DB); localStorage.removeItem(LS_PREVIEW); local = null; S.ready = false; S.db = null; S.me = null; emit(); };
  S.hasDemo = () => S.mode === 'local' ? COLS.some((c) => local && local[c].some((r) => r.demo)) : !!(S.db && COLS.some((c) => S.list(c).some((r) => r.demo)));

  EOS.S = S;
  EOS.ApiError = ApiError;
}(typeof globalThis !== 'undefined' ? globalThis : this));
