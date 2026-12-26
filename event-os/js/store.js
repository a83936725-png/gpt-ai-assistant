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
  const LS_LAST = 'eos:last';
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
      // 登入失效就清掉；但如果這段時間已經換了新的登入（例如剛改完 PIN），新的不能被清掉
      if (r.status === 401 && tok && localStorage.getItem(LS_TOKEN) === tok) { localStorage.removeItem(LS_TOKEN); }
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
    if (local) {
      COLS.forEach((c) => { if (!Array.isArray(local[c])) local[c] = []; });
      markDemoStaff(local);
    }
    return local;
  }
  // 舊版單機開通時，示範員工沒標 demo，清除示範資料會留下來：名字和編號都對得上示範的才補標
  function markDemoStaff(d) {
    const demo = new Map(EOS.demoData().staff.map((s) => [s.id, s.name]));
    d.staff.forEach((s) => { if (s.role !== 'owner' && !s.demo && demo.get(s.id) === s.name) s.demo = true; });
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
      // 示範資料每一筆都標 demo（和雲端一樣），負責人那一筆換成你自己、不算示範
      const d = EOS.demoData();
      COLS.forEach((c) => { if (d[c]) local[c] = d[c].map((r) => ({ ...r, demo: true })); });
      const me = local.staff.find((s) => s.id === 'st-owner');
      delete me.demo;
      if (name) me.name = name;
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

  // 拍照自動填入：照片縮小後交給 AI 讀（收據進貨 mode='buy'、架上盤點 mode='count'）；要接資料庫、登入、而且有設定 AI
  S.canScan = () => S.mode === 'cloud' && !!(S.config && S.config.ai);
  S.scan = async (file, mode) => {
    const blob = await shrink(file, 1600);
    const image = await new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.onerror = () => reject(new Error('這張照片讀不到'));
      fr.readAsDataURL(blob);
    });
    return api('scan', { method: 'POST', body: { mode, image } });
  };

  /* ---------- 總資料庫（只有雲端模式） ---------- */
  async function apiBlob(path) {
    const r = await fetch(`api/${path}`, { headers: { Authorization: `Bearer ${localStorage.getItem(LS_TOKEN) || ''}` }, cache: 'no-store' });
    if (!r.ok) { let d = null; try { d = await r.json(); } catch (e) { d = null; } throw new ApiError(r.status, (d && d.error) || `連線失敗（${r.status}）`, d); }
    return r.blob();
  }
  const toDataUrl = (blob) => new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = () => reject(new Error('讀不到這個檔案'));
    fr.readAsDataURL(blob);
  });
  S.lib = {
    on: () => S.mode === 'cloud' && S.can('library'),
    ai: () => S.mode === 'cloud' && !!(S.config && S.config.ai),
    extract: (body) => api('extract', { method: 'POST', body }),
    // 匯入：伺服器分類、合併，回傳新增或補過的資料，直接放進畫面
    create: async (payload) => {
      const r = await api('sources', { method: 'POST', body: payload });
      Object.entries(r.recs || {}).forEach(([c, list]) => list.forEach((rec) => putView(c, rec)));
      S.db.sources = [r.source, ...(S.db.sources || []).filter((x) => x.id !== r.source.id)];
      emit();
      return r.source;
    },
    // 原始檔案：每段 3MB，依序上傳
    upload: async (id, blob) => {
      const n = Math.ceil(blob.size / (3 * 1024 * 1024));
      for (let i = 0; i < n; i += 1) {
        await api(`source-file/${id}/${i}`, { method: 'POST', raw: blob.slice(i * 3 * 1024 * 1024, (i + 1) * 3 * 1024 * 1024), type: 'application/octet-stream' });
      }
      const src = (S.db.sources || []).find((x) => x.id === id);
      if (src) src.fileSaved = Array.from({ length: n }, (_, i) => i);
    },
    get: (id) => api(`sources/${id}`),
    file: async (src) => {
      const parts = [];
      for (const i of src.fileSaved || []) parts.push(await apiBlob(`source-file/${src.id}/${i}`));
      return new Blob(parts, { type: src.type });
    },
    // 刪掉檔案：伺服器移除從它來的資料，重新讀一次全部資料
    remove: async (id) => {
      const r = await api(`sources/${id}`, { method: 'DELETE' });
      await S.refresh();
      return r;
    },
  };
  S.toDataUrl = toDataUrl;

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

  // 問卷連結（雲端才有：客人要能從自己的手機打開）。mode：''＝沿用現在的連結、'renew'＝換新的（舊的失效）、'off'＝停用
  S.qlink = async (id, mode = '', kind = 'form') => {
    if (S.mode !== 'cloud') throw new Error(kind === 'sign' ? '要接上資料庫（雲端模式）才能傳線上確認連結；單機模式可以先存成 PDF 傳給客人' : '要接上資料庫（雲端模式）才能傳問卷連結給客人；單機模式可以在需求單直接填');
    const r = await api('qlink', { method: 'POST', body: { id, mode, kind } });
    putView('events', r.rec);
    emit();
    return r.token;
  };

  /* ---------- 開機、登入 ---------- */
  S.boot = async () => {
    S.error = '';
    if (/^https?:$/.test(location.protocol)) {
      try {
        const cfg = await api('config');
        // 網站有資料庫就一律用雲端：以前選過「單機試用」的裝置也一樣，單機資料在開通時（或「設定」）一鍵搬上去
        localStorage.removeItem('eos:mode');
        S.mode = 'cloud'; S.config = cfg; S.ready = !!cfg.ready;
        if (S.ready && localStorage.getItem(LS_TOKEN)) await S.refresh();
        return;
      } catch (e) {
        // 沒有伺服器（靜態網站、直接開檔案）或伺服器沒接資料庫 → 單機模式
        S.error = e.status === 503 && e.data && e.data.error === 'no_database' ? 'no_database' : '';
        S.noDb = S.error ? e.data : null;
      }
    }
    S.mode = 'local';
    S.ready = !!loadLocal();
    if (S.ready) buildLocalView();
  };
  S.loggedIn = () => !!(S.me && S.db);
  S.lastLogin = () => { try { return localStorage.getItem(LS_LAST) || ''; } catch (e) { return ''; } };
  S.refresh = async () => {
    if (S.mode === 'local') { buildLocalView(); emit(); return; }
    try {
      const r = await api('data');
      S.db = r.data; S.me = r.me; S.perms = EOS.normPerms(r.perms);
      // 記住這台裝置上次是誰登入：下次登入頁直接選好（還是要輸入 PIN）
      try { localStorage.setItem(LS_LAST, r.me.id); } catch (e) { /* 無痕模式存不了就算了 */ }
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
    // 營運總彙整的通行證也清掉（沒網路就等它 12 小時後自己過期）
    api('guide-pass/clear', { method: 'POST' }).catch(() => {});
    // 登入名單重新抓一次（剛新增的同事才會出現）
    try { S.config = await api('config'); } catch (e) { /* 沒網路就用舊的名單 */ }
    emit();
  };
  // 單機模式是因為網站還沒接資料庫：回到分頁時再問一次，接好了就換成雲端
  S.cloudAvailable = async () => { try { await api('config'); return true; } catch (e) { return false; } };
  // 單機模式：用別的同事的身分看看（看權限設得對不對）
  S.preview = (staffId) => {
    if (S.mode !== 'local') return;
    if (staffId) localStorage.setItem(LS_PREVIEW, staffId); else localStorage.removeItem(LS_PREVIEW);
    buildLocalView(); emit();
  };
  S.isPreview = () => S.mode === 'local' && !!localStorage.getItem(LS_PREVIEW) && S.me && S.me.role !== 'owner';
  S.changePin = (old, pin) => api('pin', { method: 'POST', body: { old, pin } });
  S.setStaffPin = (id, pin) => api('staff-pin', { method: 'POST', body: { id, pin } });
  // 邀請連結：新同事自己註冊（7 天、只能用一次）
  S.invite = async (role, name) => (await api('invite', { method: 'POST', body: { role, name } })).token;
  S.invites = async () => (await api('invites')).invites || [];
  S.inviteOff = (id) => api('invite', { method: 'POST', body: { mode: 'off', id } });
  S.inviteLink = async (id) => (await api('invite', { method: 'POST', body: { mode: 'link', id } })).token;

  // 備份：雲端向伺服器拿完整資料（只有負責人）；單機直接拿
  S.backup = async () => {
    if (S.mode === 'local') return JSON.parse(JSON.stringify(local));
    return (await api('backup')).data;
  };
  // 自動備份（雲端才有）：清單、現在備份一次、拿某一份的內容
  // 開始使用清單：我的 PIN 是不是太好猜、有沒有訂閱行事曆
  S.startInfo = () => api('start');
  // 手機行事曆訂閱：拿連結、開啟／換新／關閉、改「放哪些」
  S.calGet = async () => (await api('cal')).cal;
  S.calSet = async (body) => (await api('cal', { method: 'POST', body })).cal;
  S.backups = async () => (await api('backups')).backups;
  S.backupNow = async () => (await api('backups', { method: 'POST', body: {} })).backup;
  S.backupGet = async (id) => (await api(`backups/${encodeURIComponent(id)}`)).data;
  // 加到主畫面的圖示（負責人的瀏覽器畫好傳上去）
  S.saveIcon = async (key, png) => {
    const r = await api('icon', { method: 'POST', body: { key, png } });
    if (S.config) S.config.icon = r.icon;
    return r.icon;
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

  /* ---------- 單機資料搬上雲端 ----------
   * 網站接上資料庫以前用單機模式記的資料，開通雲端時（或之後在設定）一鍵搬上去：
   * 照片先一張一張上傳換成雲端網址（每傳好一張就記回這台裝置，中斷了再按一次會接著傳），
   * 單機的負責人對到現在登入的負責人，再整份寫進資料庫。搬完這台裝置的單機資料改名保留，不會再問。 */
  const LS_MOVED = `${LS_DB}:moved`;
  const readLocalRaw = () => { try { return JSON.parse(localStorage.getItem(LS_DB) || 'null'); } catch (e) { return null; } };
  const isLocalUrl = (u) => String(u || '').startsWith('local:');
  S.localInfo = () => {
    const d = readLocalRaw();
    if (!d || !d.settings) return null;
    if (Array.isArray(d.staff)) markDemoStaff(d);
    const n = (c) => (Array.isArray(d[c]) ? d[c].length : 0);
    const photos = (d.events || []).reduce((a, e) => a + (e.photos || []).filter((p) => isLocalUrl(p.url)).length, 0);
    // 只有示範資料（加上預設的物資、範本、負責人）的話，就不用預設勾選搬上去
    const own = ['clients', 'events', 'vendors', 'purchases', 'schedule'].some((c) => (d[c] || []).some((r) => !r.demo)) || (d.staff || []).some((s) => !s.demo && s.role !== 'owner');
    return {
      company: d.settings.company || '', owner: ((d.staff || []).find((x) => x.role === 'owner' && !x.demo) || {}).name || '', events: n('events'), clients: n('clients'), vendors: n('vendors'), staff: n('staff'), schedule: n('schedule'), photos, own,
    };
  };
  S.migrateLocal = async ({ company, onStep = () => {} } = {}) => {
    if (S.mode !== 'cloud' || !S.me || S.me.role !== 'owner') throw new Error('要用負責人帳號登入雲端模式才能搬');
    let d = readLocalRaw();
    if (!d || !d.settings) throw new Error('這台裝置上沒有單機模式的資料');
    // 1. 照片：一張一張上傳（伺服器有每小時上限，所以不同時傳）
    const pending = (d.events || []).flatMap((e) => (e.photos || []).filter((p) => isLocalUrl(p.url)).map((p) => [e.id, p.id]));
    await pending.reduce((chain, [eid, pid], i) => chain.then(async () => {
      onStep(`上傳照片 ${i + 1}／${pending.length}`);
      const ev = d.events.find((e) => e.id === eid);
      const ph = ev && (ev.photos || []).find((p) => p.id === pid);
      if (!ph) return;
      const blob = await idbGet(ph.url.slice(6)).catch(() => null);
      if (!blob) { ev.photos = ev.photos.filter((p) => p !== ph); } else {
        const r = await api('photo', { method: 'POST', raw: blob, type: blob.type || 'image/jpeg' });
        ph.url = r.url;
      }
      localStorage.setItem(LS_DB, JSON.stringify(d)); // 傳好一張記一張，斷了可以接著傳
    }), Promise.resolve());
    // 2. 負責人對齊：單機的負責人＝現在登入的我（活動、行程、工作的指派才接得上）
    const mine = (d.staff || []).find((s) => s.id === S.me.id) || (d.staff || []).find((s) => s.role === 'owner');
    if (mine && mine.id !== S.me.id) d = JSON.parse(JSON.stringify(d).split(JSON.stringify(mine.id)).join(JSON.stringify(S.me.id)));
    const data = { ...d };
    COLS.forEach((c) => { data[c] = Array.isArray(d[c]) ? d[c] : []; });
    const cur = S.get('staff', S.me.id) || {};
    const me = data.staff.find((s) => s.id === S.me.id);
    if (me) Object.assign(me, { name: S.me.name || me.name, role: 'owner', active: true });
    else data.staff.unshift({ ...cur, id: S.me.id, name: S.me.name, role: 'owner', active: true });
    data.settings = { ...d.settings, company: company || (S.db && S.db.settings && S.db.settings.company) || d.settings.company };
    // 3. 整份寫進資料庫
    onStep('寫進資料庫');
    await api('restore', { method: 'POST', body: { data } });
    localStorage.setItem(LS_MOVED, localStorage.getItem(LS_DB));
    localStorage.removeItem(LS_DB);
    localStorage.removeItem(LS_PREVIEW);
    await S.refresh();
    return { photos: pending.length, staff: data.staff.filter((s) => s.id !== S.me.id && s.active !== false).length };
  };
  S.hasDemo = () => S.mode === 'local' ? COLS.some((c) => local && local[c].some((r) => r.demo)) : !!(S.db && COLS.some((c) => S.list(c).some((r) => r.demo)));

  EOS.S = S;
  EOS.ApiError = ApiError;
}(typeof globalThis !== 'undefined' ? globalThis : this));
