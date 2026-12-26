/* 開始使用清單（首頁，負責人看得到）＋ 手機行事曆訂閱（我的資料）。
 * 清單上的事做完會自己打勾，全部做完就不再出現；也可以先收起來。
 * 行事曆：每個人一條私人連結，訂閱後活動、預約、行程自動出現在手機行事曆，還會提醒。 */
(function (root) {
  const { EOS } = root;
  const { UI, S } = EOS;
  const { esc } = UI;

  /* ---------- 伺服器才知道的兩件事：我的 PIN 好不好猜、有沒有訂閱行事曆 ---------- */
  let info = null;
  let infoAt = 0;
  let infoBusy = null;
  async function loadInfo(force) {
    if (S.mode !== 'cloud') return null;
    if (!force && info && Date.now() - infoAt < 20000) return info;
    if (!infoBusy) {
      infoBusy = S.startInfo().then((r) => { info = r; infoAt = Date.now(); return r; }).catch(() => info).finally(() => { infoBusy = null; });
    }
    return infoBusy;
  }
  const redrawStart = () => {
    const box = document.getElementById('startCard');
    if (box) box.outerHTML = UI.startCard();
  };
  // 改了 PIN、開了行事曆：清單馬上重新檢查
  const changePin0 = S.changePin;
  S.changePin = async (...args) => {
    const r = await changePin0(...args);
    // 改了 PIN 舊的登入就失效：先把新的存好，再去問伺服器（不然會用舊的登入去問）
    if (r && r.token) localStorage.setItem('eos:token', r.token);
    loadInfo(true).then(redrawStart);
    return r;
  };

  /* ---------- 加到手機主畫面：從主畫面打開過一次，就算加好了 ---------- */
  const LS_HOME = 'eos:home';
  const standalone = () => (root.matchMedia && root.matchMedia('(display-mode: standalone)').matches) || root.navigator.standalone === true;
  const installed = () => {
    try {
      if (standalone()) localStorage.setItem(LS_HOME, '1');
      return localStorage.getItem(LS_HOME) === '1';
    } catch (e) { return standalone(); }
  };
  UI.acts.homeHow = () => {
    UI.modal('把系統加到手機主畫面', `<ol class="howto">
        <li><b>iPhone</b>：用 <b>Safari</b> 打開系統 → 按下面的「分享」<span class="muted">（方框加向上箭頭）</span> → 往下滑，按「<b>加入主畫面</b>」→「新增」。</li>
        <li><b>Android</b>：用 <b>Chrome</b> 打開系統 → 按右上角「⋮」→「<b>加到主畫面</b>」或「安裝應用程式」。</li>
        <li><b>電腦</b>：Chrome 網址列右邊有「安裝」的小圖示，按下去就可以。</li>
      </ol>
      <p class="muted small">加好之後，主畫面會出現公司的印章圖示，點一下就打開，跟 App 一樣。從主畫面打開過一次，這一項就會自己打勾。</p>`, {
      ok: '我已經加好了',
      onSubmit: () => {
        try { localStorage.setItem(LS_HOME, '1'); } catch (e) { /* 不能存就算了 */ }
        redrawStart();
      },
    });
  };

  /* ---------- 首頁：開始使用清單 ---------- */
  const LS_FOLD = 'eos:start:fold:';
  const folded = () => { try { return localStorage.getItem(LS_FOLD + S.me.id) === '1'; } catch (e) { return false; } };
  function steps() {
    const cloud = S.mode === 'cloud';
    const real = (c) => S.list(c).filter((r) => !r.demo);
    const set = S.db.settings || {};
    return [
      cloud && {
        k: 'pin', t: '把 PIN 改成不好猜的號碼', d: '0000、1234 這種別人一猜就中。改成只有你知道的 4–8 位數字', done: info ? !info.weakPin : null, act: 'myPin', btn: '改 PIN',
      },
      {
        k: 'demo', t: '清除示範資料', d: '標「範例」的活動、客戶、廠商都是示範用的。清除前系統會自動先備份一份', done: !S.hasDemo(), act: 'demoClear', btn: '清除',
      },
      {
        k: 'review', t: '填 Google 評論連結', d: '客人填完滿意度問卷，會看到「到 Google 寫評論」的按鈕', done: !!String(set.reviewUrl || '').trim(), href: '#/settings', btn: '到設定填寫',
      },
      {
        k: 'team', t: '邀請同事加入', d: '每個人用自己的名字和 PIN 登入，看得到什麼照角色決定', done: real('staff').filter((s) => s.active !== false).length >= 2, href: '#/staff', btn: '去邀請',
      },
      {
        k: 'client', t: '新增第一位真的客戶', d: '名字、電話、想辦什麼活動，之後每一場都連得起來', done: real('clients').length > 0, act: 'newClient', btn: '新增客戶',
      },
      {
        k: 'event', t: '建立第一場真的活動', d: '選範本會自動排好跟期工作、物資和流程表', done: real('events').length > 0, act: 'newEvent', btn: '新增活動',
      },
      cloud && {
        k: 'cal', t: '把活動排進手機行事曆', d: '訂閱一次，活動和預約會自己出現在手機行事曆，還會提前提醒', done: info ? !!info.cal : null, href: '#/me', btn: '去開啟',
      },
      {
        k: 'home', t: '把系統加到手機主畫面', d: '主畫面會有公司的印章圖示，點一下就打開', done: installed(), act: 'homeHow', btn: '怎麼加',
      },
    ].filter(Boolean);
  }
  UI.startCard = () => {
    if (!S.me || S.me.role !== 'owner' || S.isPreview()) return '';
    const list = steps();
    const n = list.filter((x) => x.done).length;
    if (n === list.length) return '';
    const pct = Math.round((n / list.length) * 100);
    // 下一步（第一個還沒做的）才顯示說明，其他一行就好，手機上不會太長
    const next = list.find((x) => !x.done);
    if (folded()) {
      return `<section class="card start folded" id="startCard"><div class="start-fold"><b>開始使用</b><span class="muted">完成 ${n}／${list.length}</span>${UI.bar(pct, '#4E7254')}<button type="button" class="ghost small" data-act="startFold" data-v="0">展開</button></div></section>`;
    }
    return `<section class="card start" id="startCard"><h3>開始使用 <small class="muted">完成 ${n}／${list.length}，做完會自己打勾，全部完成這張就不見了</small></h3>
      ${UI.bar(pct, '#4E7254')}
      <ol class="onb">${list.map((x) => `<li class="${x.done ? 'done' : ''}${x === next ? ' next' : ''}" data-k="${x.k}"><span class="ck" aria-hidden="true">${x.done ? '✓' : ''}</span>
        <div class="txt"><b>${esc(x.t)}</b>${x === next ? `<small>${esc(x.d)}${x.done === null ? '（檢查中…）' : ''}</small>` : ''}</div>
        ${x.done ? '<span class="ok small">完成</span>' : (x.href ? `<a class="btn small" href="${x.href}">${esc(x.btn)}</a>` : `<button type="button" class="small" data-act="${x.act}">${esc(x.btn)}</button>`)}</li>`).join('')}</ol>
      <div class="row-actions"><button type="button" class="ghost small" data-act="startFold" data-v="1">先收起來</button></div></section>`;
  };
  UI.startLoad = () => {
    if (!S.me || S.me.role !== 'owner' || S.mode !== 'cloud') return;
    loadInfo(false).then(redrawStart);
  };
  UI.acts.startFold = (el) => {
    try { localStorage.setItem(LS_FOLD + S.me.id, el.dataset.v === '1' ? '1' : '0'); } catch (e) { /* 不能存就算了 */ }
    redrawStart();
  };

  /* ---------- 我的資料：手機行事曆訂閱 ---------- */
  let cal;
  let calAt = 0;
  const feedUrl = (token) => new URL(`api/cal/${token}.ics`, root.location.href).href;
  const calBody = (c) => {
    const scope = (c && c.scope) || (['owner', 'admin'].includes(S.me.role) ? 'all' : 'mine');
    const opts = `<div class="cal-opts"><label class="check"><input type="radio" name="calScope" value="mine"${scope === 'mine' ? ' checked' : ''}> 只放我負責或參加的</label>
      <label class="check"><input type="radio" name="calScope" value="all"${scope === 'all' ? ' checked' : ''}> 放我看得到的全部</label>
      <label class="check"><input type="checkbox" name="calTasks"${c && c.tasks ? ' checked' : ''}> 也放跟期工作（整天的待辦）</label></div>`;
    if (!c) {
      return `<p>開啟後會給你一條<b>私人連結</b>。用手機行事曆訂閱一次，之後新排的活動、預約、行程都會自己出現，活動前一天和開始前兩小時、預約前一小時會提醒你。</p>
        ${opts}<div class="row-actions"><button type="button" class="primary" data-act="calOn">開啟行事曆訂閱</button></div>
        <p class="muted small">範例資料不會放進行事曆。看得到什麼照你的角色決定，跟在系統裡一樣。</p>`;
    }
    const url = feedUrl(c.token);
    const webcal = url.replace(/^https?:/, 'webcal:');
    const google = `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`;
    return `<p class="ok">✓ 已經開啟（${esc(new Date(c.at).toLocaleDateString('zh-TW'))}）。用下面的按鈕加到手機行事曆：</p>
      <div class="row-actions cal-add"><a class="btn primary" href="${esc(webcal)}">加到 iPhone 行事曆</a><a class="btn" href="${esc(google)}" target="_blank" rel="noopener">加到 Google 行事曆</a><button type="button" class="ghost" data-act="calCopy">複製連結</button></div>
      <ul class="plain small cal-help">
        <li><b>iPhone</b>：按「加到 iPhone 行事曆」→「訂閱」→「加入」。之後到「設定 → 行事曆 → 帳號 → 已訂閱的行事曆」可以調整多久更新一次。</li>
        <li><b>Android／Google</b>：按「加到 Google 行事曆」→「新增」。手機的 Google 日曆 App 不能直接加訂閱，按不動的話請用電腦開這一頁再按一次，加好後手機會自動同步。Google 更新比較慢，新排的活動可能要幾個小時才出現。</li>
      </ul>
      ${opts}
      <p class="muted small">這條連結就是鑰匙，拿到的人不用登入就看得到你的行程：不要傳給別人。不小心傳出去了，就按「換新連結」，舊的馬上失效（手機要重新訂閱一次）。</p>
      <div class="row-actions"><button type="button" class="ghost small" data-act="calRenew">換新連結</button><button type="button" class="danger ghost small" data-act="calOff">關閉訂閱</button></div>`;
  };
  const drawCal = () => {
    const box = document.querySelector('#calCard .cal-box');
    if (box) box.innerHTML = calBody(cal);
  };
  async function loadCal() {
    try { cal = await S.calGet(); calAt = Date.now(); } catch (e) {
      const box = document.querySelector('#calCard .cal-box');
      if (box) box.innerHTML = `<p class="late">${esc(e.message || '現在讀不到，請稍後再試')}</p>`;
      return;
    }
    drawCal();
  }
  UI.calCard = () => {
    if (S.mode !== 'cloud') return '';
    return `<section class="card" id="calCard"><h3>手機行事曆訂閱 <small class="muted">（活動、預約、行程自動出現在手機行事曆，還會提醒）</small></h3>
      <div class="cal-box">${cal === undefined ? '<p class="muted">讀取中…</p>' : calBody(cal)}</div></section>`;
  };
  // 同一頁重畫（例如勾了別的欄位）不用每次都問伺服器：一分鐘內用剛剛拿到的
  UI.calLoad = () => { if (S.mode === 'cloud' && (cal === undefined || Date.now() - calAt > 60000)) loadCal(); };
  const calOpts = () => {
    const box = document.getElementById('calCard');
    const r = box && box.querySelector('input[name=calScope]:checked');
    const t = box && box.querySelector('input[name=calTasks]');
    return { scope: r ? r.value : undefined, tasks: t ? t.checked : false };
  };
  const calSave = async (el, body, msg) => {
    if (el) el.disabled = true;
    try {
      cal = await S.calSet(body);
      drawCal();
      info = null;
      if (msg) UI.toast(msg);
    } finally { if (el) el.disabled = false; }
  };
  UI.acts.calOn = (el) => calSave(el, { mode: '', ...calOpts() }, '已開啟，按「加到 iPhone 行事曆」或「加到 Google 行事曆」');
  // 已經開啟時，改「放哪些」馬上存（連結不變）
  document.addEventListener('change', (e) => {
    if (cal && e.target.closest && e.target.closest('#calCard .cal-opts')) {
      calSave(null, calOpts(), '已更新，手機行事曆下次更新時會照新的設定').catch((ex) => UI.toast(ex.message, 'err'));
    }
  });
  UI.acts.calCopy = async () => {
    if (!cal) return;
    if (await UI.copyText(feedUrl(cal.token))) UI.toast('已複製連結');
    else UI.toast('這個瀏覽器不能自動複製，請長按「加到 Google 行事曆」按鈕複製連結');
  };
  UI.acts.calRenew = async (el) => {
    if (!(await UI.confirm('換新連結', '舊的連結會馬上失效，已經訂閱的手機要用新連結重新訂閱一次。', '換新連結', true))) return;
    await calSave(el, { mode: 'renew', ...calOpts() }, '已換新連結，請重新加到手機行事曆');
  };
  UI.acts.calOff = async (el) => {
    if (!(await UI.confirm('關閉行事曆訂閱', '連結會馬上失效，手機行事曆不會再更新（已經訂閱的請在手機上刪掉這個行事曆）。', '關閉', true))) return;
    await calSave(el, { mode: 'off' }, '已關閉');
  };
  // 每次畫完一頁：畫面上有清單或行事曆卡片，就去伺服器拿最新狀態
  UI.afterDraw = () => {
    if (document.getElementById('startCard')) UI.startLoad();
    if (document.getElementById('calCard')) UI.calLoad();
  };
}(typeof globalThis !== 'undefined' ? globalThis : this));
