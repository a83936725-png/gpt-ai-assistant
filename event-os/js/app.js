/* 活動企劃營運系統：開機、登入／開通畫面、選單、換頁。 */
(function init(root) {
  const EOS = root.EOS;
  const { S, UI } = EOS;
  const { esc } = UI;

  // 選單：工作照一場活動的先後分組（活動前 → 活動中 → 活動後），查資料的庫放在「資源庫」，只顯示有權限的
  // 一組：[組名, 項目, 小字說明（選填）, 第幾階段（選填，畫成編號）]
  // 一項：[頁面, 網址, 用哪個模組的權限（預設同頁面）, 名稱（預設模組名稱）]
  const NAV = [
    ['每天', [['dash', '#/'], ['calendar', '#/calendar']]],
    ['活動前', [['clients', '#/clients'], ['bookings', '#/bookings', 'calendar', '預約排程'], ['forms', '#/forms', 'events', '需求問卷'], ['portfolio', '#/portfolio', 'gallery', '作品集']], '接洽・提案・簽約', 1],
    ['活動中', [['events', '#/events']], '籌備・執行', 2],
    ['活動後', [['survey', '#/survey', 'events', '滿意度'], ['gallery', '#/gallery'], ['repeat', '#/repeat', 'clients', '回購提醒']], '回饋・回購', 3],
    ['資源庫', [['vendors', '#/vendors'], ['supplies', '#/supplies'], ['templates', '#/templates'], ['menu', '#/menu', 'templates', '方案價目表'], ['library', '#/library']], '廠商・物資・範本'],
    ['公司', [['reports', '#/reports'], ['blueprint', '#/blueprint'], ['staff', '#/staff'], ['settings', '#/settings']], '經營・團隊'],
  ];
  // 哪一頁需要哪個模組
  const PAGE_MOD = {
    dash: 'dash', calendar: 'calendar', events: 'events', event: 'events', print: 'events', clients: 'clients', client: 'clients', vendors: 'vendors', vendor: 'vendors', supplies: 'supplies', supply: 'supplies', templates: 'templates', template: 'templates', reports: 'reports', gallery: 'gallery', staff: 'staff', me: '', blueprint: 'blueprint', settings: 'settings', perms: 'settings', library: 'library', source: 'library',
    bookings: 'calendar', forms: 'events', survey: 'events', portfolio: 'gallery', folioprint: 'gallery', contract: 'events', repeat: 'clients', menu: 'templates',
  };

  function drawTop() {
    const top = document.getElementById('top');
    if (!S.loggedIn()) { top.innerHTML = ''; return; }
    const me = S.get('staff', S.me.id) || S.me;
    const role = EOS.roleOf(S.me.role);
    const company = (S.db.settings && S.db.settings.company) || '活動企劃公司';
    let preview = '';
    // 只有自己一個人時不用切換身分；預覽中一定要留著，才切得回來
    const others = S.list('staff').filter((s) => s.active !== false);
    if (S.mode === 'local' && (others.length > 1 || S.isPreview())) {
      const opts = others.map((s) => `<option value="${esc(s.id)}"${s.id === S.me.id ? ' selected' : ''}>${esc(s.name)}（${esc(EOS.roleOf(s.role).name)}）</option>`).join('');
      preview = `<label class="preview" title="單機模式可以用不同同事的身分看看，確認權限設得對不對">用誰的身分看<select id="previewSel">${opts}</select></label>`;
    }
    top.innerHTML = `<button class="burger" data-act="nav" aria-label="打開選單"><i></i><i></i><i></i></button>
      <a class="brand" href="#/">${UI.seal(company.slice(0, 1))}<b>${esc(company)}</b><small>活動企劃營運系統</small></a>
      ${S.mode === 'local' ? '<span class="mode" title="資料只存在這台裝置">單機</span>' : ''}
      ${preview}
      <a class="me" href="#/me"><span class="avatar">${esc((me.name || '?').slice(0, 1))}</span><span><b>${esc(me.name)}</b><small>${esc(role.name)}</small></span></a>`;
    const sel = document.getElementById('previewSel');
    if (sel) sel.addEventListener('change', () => { S.preview(sel.value); UI.toast(`現在用「${EOS.roleOf(S.me.role).name}」的權限看`); });
  }
  // 在外部資源庫時，下面展開 12 類廠商（照固定順序，附家數）
  function vendorSub(page, a) {
    const n = {};
    S.list('vendors').forEach((v) => { n[v.cat] = (n[v.cat] || 0) + 1; });
    const on = page === 'vendor' ? (S.get('vendors', a) || {}).cat : a;
    return `<div class="sub">${EOS.VENDOR_CATS.map((c) => `<a href="#/vendors/${c.k}" class="${on === c.k ? 'on' : ''}${n[c.k] ? '' : ' none'}">${esc(c.name)}<small>${n[c.k] || 0}</small></a>`).join('')}</div>`;
  }
  function drawNav(page, a) {
    const nav = document.getElementById('nav');
    if (!S.loggedIn()) { nav.innerHTML = ''; return; }
    const cur = {
      event: 'events', client: 'clients', vendor: 'vendors', supply: 'supplies', template: 'templates', perms: 'settings', print: 'events', source: 'library', folioprint: 'portfolio', contract: 'events',
    }[page] || page;
    const sub = cur === 'vendors' && S.can('vendors') ? vendorSub(page, a) : '';
    // 選了某一類廠商時，亮的是那一類，外部資源庫只加粗
    const subOn = sub.includes('class="on');
    nav.innerHTML = NAV.map(([group, items, hint, step]) => {
      const vis = items.filter(([k, , mod]) => S.can(mod || k));
      if (!vis.length) return '';
      const head = `<h4>${step ? `<i>${step}</i>` : ''}${group}${hint ? `<small>${hint}</small>` : ''}</h4>`;
      return `<div class="grp${step ? ` step s${step}` : ''}">${head}${vis.map(([k, href, , name]) => {
        const m = EOS.MODULES.find((x) => x.k === k);
        const cls = cur === k ? (k === 'vendors' && subOn ? 'open' : 'on') : '';
        return `<a href="${href}" class="${cls}">${name || m.name}</a>${k === 'vendors' ? sub : ''}`;
      }).join('')}</div>`;
    }).join('') + `<div class="grp foot"><a href="#/me" class="${page === 'me' ? 'on' : ''}">我的資料</a><a href="guide/" target="_blank" rel="noopener">營運總彙整 <small>↗</small></a>${S.mode === 'cloud' ? '<a href="#" data-act="logout">登出</a>' : ''}</div>`;
  }

  /* ---------- 開通、登入 ---------- */
  function setupView() {
    const local = S.mode === 'local';
    const nd = S.noDb || {};
    const seen = Array.isArray(nd.seen) && nd.seen.length ? nd.seen.map(esc).join('、') : '沒有';
    const at = nd.deployment ? `<br><small>這次部署：${esc(nd.project || '')} ${esc(nd.deployment)}｜讀到的資料庫設定：${seen}</small>` : '';
    const why = S.error === 'no_database'
      ? `<p class="note warn">網站還沒接上資料庫，所以先用<b>單機模式</b>：資料只存在這台裝置。接上 Vercel 的資料庫（Upstash Redis）並重新部署後，就會變成全公司共用的雲端模式，到時候這台裝置的資料可以一鍵搬上去。${at}</p>`
      : '';
    const li = !local ? S.localInfo() : null;
    const move = li ? `<div class="move full"><p><b>這台裝置上有單機模式的資料</b>：${esc(li.company || '（未命名）')}，活動 ${li.events} 場、客戶 ${li.clients} 位、廠商 ${li.vendors} 家、員工 ${li.staff} 位${li.photos ? `、照片 ${li.photos} 張` : ''}。</p>
      ${UI.mf('migrate', '開通後把這些資料搬上雲端（照片一起上傳）', { t: 'check', v: li.own })}</div>` : '';
    return `<div class="auth"><div class="card">
      <div class="intro">${UI.seal('企')}<p class="eyebrow">EVENT PLANNING OFFICE</p><h1>活動企劃<br>營運系統</h1>
      <p class="lead">活動、客戶、外部資源庫、物資庫存（細到原子筆）、流程表、跟期、行事曆、月報、照片牆、員工與權限，一個地方管。</p></div>
      <div class="side">
      ${why}
      ${local ? '<p class="note">單機模式：資料存在這台裝置的瀏覽器裡，換手機或清除瀏覽器資料會不見，記得到「設定」下載備份。</p>' : '<p class="note">第一次使用：建立公司和負責人帳號。之後同事用「名字＋PIN」登入。</p>'}
      <form id="setupForm" class="grid2">
        ${move}
        ${UI.mf('company', '公司名稱', { v: li ? li.company : '', ph: '例如：小日子活動企劃', req: true })}
        ${UI.mf('name', '負責人名字', { v: li ? li.owner : '', ph: '你的名字', req: true })}
        ${local ? '' : UI.mf('pin', '登入 PIN（4–8 位數字）', { t: 'password', attrs: ' inputmode="numeric" autocomplete="new-password"', req: true })}
        ${!local && S.config && S.config.setupKey ? UI.mf('key', '開通碼', { hint: '部署時設定的 EVENT_SETUP_KEY' }) : ''}
        <div class="full demo-opt"${li && li.own ? ' hidden' : ''}>${UI.mf('demo', '先放示範資料（16 場活動、10 位客戶、22 家廠商、5 位員工），之後可以一鍵清除', { t: 'check', v: !li || !li.own })}</div>
        <p class="err full" hidden></p>
        <button class="primary full big">開始使用</button>
      </form>
      ${!local ? '<p class="small">只是想先看看？勾「先放示範資料」，之後在「設定」一鍵清除。</p>' : ''}
    </div></div></div>`;
  }
  function loginView() {
    // 範例同事排最後；這台裝置上次登入的人先選好
    const all = (S.config && S.config.staff) || [];
    const list = [...all.filter((s) => !s.demo), ...all.filter((s) => s.demo)];
    const last = S.lastLogin();
    const company = (S.config && S.config.company) || '活動企劃營運系統';
    return `<div class="auth"><div class="card">
      <div class="intro">${UI.seal(company.slice(0, 1))}<p class="eyebrow">EVENT PLANNING OFFICE</p><h1>${esc(company)}</h1>
      <p class="lead">活動企劃營運系統</p></div>
      <div class="side"><p class="lead">選你的名字，輸入 PIN 登入。</p>
      <form id="loginForm">
        <label class="field"><span>我是</span><select name="sid">${list.map((s) => `<option value="${esc(s.id)}"${s.id === last ? ' selected' : ''}>${esc(s.name)}　${esc(s.title || '')}${s.demo ? '（範例）' : ''}</option>`).join('')}</select></label>
        ${UI.mf('pin', 'PIN', { t: 'password', attrs: ' inputmode="numeric" autocomplete="current-password"', req: true })}
        <p class="err" hidden></p>
        <button class="primary big">登入</button>
      </form>
      <p class="note first"><b>第一次用、名單上沒有你的名字？</b>這裡是登入頁，還不能註冊。請回到 LINE，點負責人傳給你的「註冊連結」（網址中間有 <code>/join/</code>）。</p>
      <p class="small">忘記 PIN：請負責人或行政會計到「員工資料」幫你重設。</p>
    </div></div></div>`;
  }
  function bindAuth() {
    const sf = document.getElementById('setupForm');
    const lf = document.getElementById('loginForm');
    const form = sf || lf;
    if (!form) return;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const err = form.querySelector('.err');
      const btn = form.querySelector('button');
      btn.disabled = true; err.hidden = true;
      try {
        let moved = null;
        if (sf) {
          const mig = form.querySelector('[name=migrate]');
          const migrate = !!(mig && mig.checked);
          const company = String(fd.get('company') || '').trim();
          await S.setup({
            company, name: String(fd.get('name') || '').trim(), pin: fd.get('pin'), key: fd.get('key') || '', demo: !migrate && !!form.querySelector('[name=demo]').checked,
          });
          if (migrate) moved = await S.migrateLocal({ company, onStep: (t) => { btn.textContent = t; } });
        } else await S.login(fd.get('sid'), fd.get('pin'));
        location.hash = '#/';
        UI.render();
        if (moved) UI.toast(`已開通，單機資料搬上雲端了${moved.photos ? `（含 ${moved.photos} 張照片）` : ''}。${moved.staff ? '請到「員工資料」幫同事設 PIN。' : ''}`);
      } catch (ex) {
        err.hidden = false;
        err.textContent = S.ready && S.loggedIn() ? `已開通，但搬資料時停下來了：${ex.message}。資料還在這台裝置，到「設定」可以再搬一次。` : ex.message;
        if (S.ready && S.loggedIn()) { location.hash = '#/settings'; UI.render(); UI.toast(err.textContent, 'err'); }
      } finally { btn.disabled = false; }
    });
    const mig = form.querySelector('[name=migrate]');
    const demo = form.querySelector('.demo-opt');
    if (mig && demo) mig.addEventListener('change', () => { demo.hidden = mig.checked; });
  }

  /* ---------- 加到手機主畫面：名稱用公司名稱、圖示是公司印章 ---------- */
  function appName() {
    const company = (S.db && S.db.settings && S.db.settings.company) || (S.config && S.config.company) || '';
    if (!company) return;
    const t = `${company}｜營運系統`;
    if (document.title !== t) document.title = t;
    const m = document.querySelector('meta[name="apple-mobile-web-app-title"]');
    if (m && m.content !== company) m.content = company;
    const ic = S.config && S.config.icon;
    const fav = document.querySelector('link[rel="icon"]');
    if (ic && fav && !fav.href.includes(ic.v)) fav.href = `api/icon/192.png?v=${ic.v}`;
  }
  // 公司印章圖示：朱紅底、白字（公司名稱第一個字），和左上角的印章一樣
  function drawSeal(ch, n) {
    const c = document.createElement('canvas');
    c.width = n; c.height = n;
    const g = c.getContext('2d');
    g.fillStyle = '#B9533A';
    g.fillRect(0, 0, n, n);
    const m = Math.round(n * 0.22); // 內框在手機圓形裁切的安全範圍內
    g.strokeStyle = 'rgba(255, 253, 248, .55)';
    g.lineWidth = Math.max(2, Math.round(n * 0.014));
    g.strokeRect(m, m, n - 2 * m, n - 2 * m);
    g.fillStyle = '#FFFDF8';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `600 ${Math.round(n * 0.36)}px "Noto Serif TC", "Source Han Serif TC", "Songti TC", serif`;
    g.fillText(ch, n / 2, n * 0.52);
    return c.toDataURL('image/png');
  }
  let iconTried = '';
  async function syncIcon() {
    if (S.mode !== 'cloud' || !S.me || S.me.role !== 'owner' || !S.config) return;
    const company = (S.db.settings && S.db.settings.company) || S.config.company || '';
    const ch = company.trim().slice(0, 1);
    const key = `seal1:${ch}`;
    if (!ch || (S.config.icon && S.config.icon.key === key) || iconTried === key || !document.fonts) return;
    iconTried = key; // 同一次打開只試一次，失敗了下次打開再試
    try {
      await document.fonts.load(`600 100px "Noto Serif TC"`, ch);
      const png = {};
      [180, 192, 512].forEach((n) => { png[n] = drawSeal(ch, n); });
      await S.saveIcon(key, png);
      appName();
    } catch (e) { /* 沒關係，下次再畫 */ }
  }

  /* ---------- 換頁 ---------- */
  UI.draw = () => {
    const main = document.getElementById('main');
    const { page, a, b } = UI.parse();
    document.body.dataset.page = page;
    appName();
    if (S.loggedIn()) syncIcon();
    if (!S.ready || !S.loggedIn()) {
      drawTop(); drawNav(page, a);
      main.innerHTML = !S.ready ? setupView() : loginView();
      bindAuth();
      return;
    }
    drawTop(); drawNav(page, a);
    const mod = PAGE_MOD[page];
    const view = UI.views[page];
    let html;
    if (!view) html = UI.empty('找不到這一頁', '<a class="btn" href="#/">回總覽</a>');
    else if (mod && !S.can(mod)) html = UI.empty(`你的角色（${EOS.roleOf(S.me.role).name}）看不到「${(EOS.MODULES.find((m) => m.k === mod) || {}).name}」。需要的話請負責人到「設定與權限」調整。`, '<a class="btn" href="#/">回總覽</a>');
    else {
      try { html = view(a, b); } catch (e) { console.error(e); html = UI.empty(`這一頁出了點問題：${esc(e.message)}`); }
    }
    if (S.isPreview()) html = `<div class="note preview-note">你正在用「${esc(S.me.name)}（${esc(EOS.roleOf(S.me.role).name)}）」的身分預覽。<a href="#" data-act="unpreview">回到負責人</a></div>${html}`;
    main.innerHTML = html;
    document.body.classList.toggle('has-save', !!(UI.draft && UI.draft.dirty));
    UI.hydrate();
    if (UI.after) { const f = UI.after; UI.after = null; f(); }
    if (UI.afterDraw) UI.afterDraw(page);
  };
  UI.acts.nav = () => document.body.classList.toggle('nav-open');
  // 手機抽屜：點選單裡的連結（包含現在這一頁）或點旁邊的暗處，都會收起來
  document.addEventListener('click', (e) => {
    if (!document.body.classList.contains('nav-open')) return;
    if (e.target.closest('#nav a') || !e.target.closest('#nav, #top .burger')) document.body.classList.remove('nav-open');
  });
  UI.acts.logout = async () => { UI.draft = null; await S.logout(); location.hash = '#/'; UI.render(); };
  UI.acts.unpreview = () => { S.preview(''); };

  let last = location.hash;
  window.addEventListener('hashchange', () => {
    if (UI.draft && UI.draft.dirty) {
      const nextKey = location.hash;
      // eslint-disable-next-line no-alert -- 離開前提醒還沒存
      if (!window.confirm('有修改還沒儲存，確定要離開嗎？')) { history.replaceState(null, '', last); return; }
      UI.draft = null;
      location.hash = nextKey;
    }
    last = location.hash;
    document.body.classList.remove('nav-open');
    UI.render();
    window.scrollTo(0, 0);
  });
  window.addEventListener('beforeunload', (e) => { if (UI.draft && UI.draft.dirty) { e.preventDefault(); e.returnValue = ''; } });
  // 回到這個分頁時，雲端模式重新抓一次（看到同事剛改的）
  let lastPull = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && S.mode === 'local' && S.error === 'no_database' && !(UI.draft && UI.draft.dirty)) {
      S.cloudAvailable().then((ok) => { if (ok) location.reload(); });
      return;
    }
    if (document.visibilityState !== 'visible' || S.mode !== 'cloud' || !S.loggedIn() || (UI.draft && UI.draft.dirty) || Date.now() - lastPull < 30e3) return;
    lastPull = Date.now();
    S.refresh().then(() => UI.render()).catch(() => {});
  });

  S.onChange(() => { if (!(UI.draft && UI.draft.dirty)) UI.render(); else { drawTop(); } });
  UI.listen();
  S.boot().then(() => UI.render()).catch((e) => {
    document.getElementById('main').innerHTML = UI.empty(`開不起來：${esc(e.message)}`);
  });
}(typeof globalThis !== 'undefined' ? globalThis : this));
