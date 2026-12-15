/* 預約成交中樞：畫面。規則和資料在 engine.js（window.BK），範例資料在 demo.js（window.BKDemo）。
 * 試用版把資料存在這個瀏覽器（localStorage）；正式版把 act() 裡的動作改成呼叫伺服器 API，畫面不用大改。 */
(function () {
  const { BK, BKDemo } = window;
  const { MIN, HOUR, DAY } = BK;
  const KEY = 'bk-demo-v1';
  const PREF = 'bk-pref-v1';
  BK.siteUrl = window.location.href.split('#')[0];

  const $ = (s, el) => (el || document).querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
  const S = {
    st: null,
    shift: 0,
    seededAt: 0,
    me: 'kim',
    undo: [],
    drag: '',
    ui: {
      seg: 'all', q: '', stage: '', sort: 'score', range: 30, bf: { when: 'upcoming', svc: '', staff: '' },
      imp: {
        kind: 'leads', text: '', headers: [], rows: [], map: [], report: null,
      },
      drawer: '', dtab: 'journey', present: null, sb: null,
      pb: {
        problem: '', serviceId: 'eve', staffId: '', day: '', at: 0, done: '', quiz: null,
      },
      formDone: '',
      cal: { w: 0, staff: '' },
      ib: { f: 'all', id: '' },
      qz: { i: 0, ans: [] },
      my: { code: '', at: 0 },
      au: { by: '', act: '', n: 30 },
      seen: new Set(),
      fm: {
        kind: 'book', tab: 'edit', filter: '', svc: '',
      },
    },
  };
  const now = () => Date.now() + S.shift;
  const st = () => S.st;

  /* ---------- 存取 ---------- */
  function reseed() {
    S.shift = 0; S.seededAt = Date.now(); S.undo = [];
    S.st = BKDemo.seed(S.seededAt);
  }
  function load() {
    let saved = null;
    try { saved = JSON.parse(window.localStorage.getItem(KEY) || 'null'); } catch (e) { saved = null; }
    if (saved && BK.validate(saved.st)) {
      S.st = BK.migrate(saved.st); S.shift = saved.shift || 0; S.seededAt = saved.seededAt || Date.now();
    } else reseed();
    try {
      const p = JSON.parse(window.localStorage.getItem(PREF) || '{}');
      const id = p.me === 'king' ? 'kim' : p.me;
      if (id && BK.staff(S.st, id)) S.me = id;
    } catch (e) { /* 沒有偏好設定就用老闆 */ }
  }
  function save() {
    try { window.localStorage.setItem(KEY, JSON.stringify({ st: S.st, shift: S.shift, seededAt: S.seededAt })); } catch (e) { /* 存不了就只留在這個分頁 */ }
  }
  function savePref() {
    try { window.localStorage.setItem(PREF, JSON.stringify({ me: S.me })); } catch (e) { /* 忽略 */ }
  }

  // 自動化：跑規則，試用版把要送的 LINE 直接標成已送出
  function run(t) {
    const out = BK.tick(S.st, t);
    S.st.messages.forEach((m) => { if (m.status === 'queued') m.status = 'sent'; });
    return out;
  }
  const autoNote = (out) => {
    const m = out.filter((x) => x.dir).length;
    const k = out.length - m;
    return [m && `自動送出 ${m} 則訊息`, k && `新增 ${k} 件待辦`].filter(Boolean).join('、');
  };
  // 每個動作都走這裡：出錯就還原，成功就跑自動化、存檔、重畫，並且可以復原
  function act(fn, ok, quiet) {
    const snap = JSON.stringify({ st: S.st, shift: S.shift });
    let r;
    try { r = fn(now()); } catch (e) {
      const back = JSON.parse(snap); S.st = back.st;
      if (e instanceof BK.Oops) toast(e.message, 'bad');
      else { console.error(e); toast('發生錯誤，已還原，請再試一次', 'bad'); }
      return false;
    }
    S.undo.push(snap);
    if (S.undo.length > 30) S.undo.shift();
    const out = run(now());
    save();
    render();
    const msg = [typeof ok === 'function' ? ok(r) : ok, quiet ? '' : autoNote(out)].filter(Boolean).join('。');
    if (msg) toast(msg, 'ok', true);
    return true;
  }
  function undo() {
    const s = S.undo.pop();
    if (!s) { toast('沒有可以復原的動作'); return; }
    // 操作紀錄只會增加，復原也不會拿掉
    const keep = S.st.audit; const back = JSON.parse(s); S.st = back.st; S.shift = back.shift; S.st.audit = keep;
    save(); render(); toast('已復原上一步');
  }
  function advance(ms) {
    const snap = JSON.stringify({ st: S.st, shift: S.shift });
    const from = now(); const out = [];
    for (let t = from + 30 * MIN; t <= from + ms; t += 30 * MIN) out.push(...run(t));
    S.shift += ms;
    out.push(...run(now()));
    S.undo.push(snap);
    save(); render();
    toast(`時間快轉到 ${BK.fmt(now())}。${autoNote(out) || '這段時間沒有要自動送出的東西'}`, 'ok', true);
  }

  /* ---------- 身分 ---------- */
  const NAV = [['today', '今日'], ['inbox', 'LINE 收件匣'], ['calendar', '週曆'], ['customers', '客戶'], ['pipeline', '成交看板'], ['bookings', '預約'], ['flows', '自動流程'], ['forms', '問卷'], ['scripts', '話術'], ['import', '匯入建檔'], ['reports', '報表'], ['security', '資安'], ['setup', '設定']];
  const ACCESS = {
    boss: NAV.map(([id]) => id),
    closer: ['today', 'inbox', 'calendar', 'customers', 'pipeline', 'bookings', 'scripts'],
    consultant: ['today', 'inbox', 'calendar', 'customers', 'bookings', 'scripts'],
    cs: ['today', 'inbox', 'calendar', 'customers', 'bookings', 'forms', 'import'],
  };
  const ROLE = {
    boss: '老闆', closer: '成交師', consultant: '顧問', cs: '客服',
  };
  const me = () => BK.staff(S.st, S.me) || S.st.settings.staff[0];
  const role = () => (ACCESS[me().role] ? me().role : 'cs');
  const can = (v) => ACCESS[role()].includes(v);
  const sees = (b) => role() === 'boss' || role() === 'cs' || b.staffId === S.me;
  const taskFor = (x) => role() === 'boss' || (x.staffId ? x.staffId === S.me : x.role === role());

  /* ---------- 小工具 ---------- */
  const SHORT = {
    eve: 'EVE 1 對 1', seminar: '說明會', coach: '陪跑', advisor: '付費顧問',
  };
  const svname = (id) => (BK.svc(S.st, id) || {}).name || id;
  const short = (id) => SHORT[id] || svname(id);
  const sname = (id) => (BK.staff(S.st, id) || {}).name || '未指定';
  const opts = (list, val) => list.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(val) ? ' selected' : ''}>${esc(l)}</option>`).join('');
  const pct = (x) => `${Math.round((x || 0) * 100)}%`;
  const hiVars = (t) => esc(t).replace(/\{([^{}]{1,8})\}/g, '<em class="var">{$1}</em>');
  const linkify = (t) => esc(t).replace(/(https?:\/\/[^\s<]+|[\w:/.?=&;%~+-]*#(?:(?:form|my)-[A-Z0-9]{6}|book|quiz)(?![\w-]))/g, (u) => {
    const m = /#((?:form|my)-[A-Z0-9]{6}|book|quiz)$/.exec(u);
    return m ? `<a href="#${m[1]}">${u}</a>` : `<a href="${u}" target="_blank" rel="noopener">${u}</a>`;
  }).replace(/\n/g, '<br>');
  const fmtPhone = (p) => (p && p.length === 10 ? `${p.slice(0, 4)}-${p.slice(4, 7)}-${p.slice(7)}` : p || '');
  // 資安：設定裡勾選的身分只看得到遮住的電話和 Email，按「顯示」才看得到完整的（會留紀錄）
  const masked = (c) => BK.masked(S.st, role()) && !(c && S.ui.seen.has(c.id));
  const showPhone = (p, c) => (!p ? '' : masked(c) ? `${p.slice(0, 4)}-***-${p.slice(-3)}` : fmtPhone(p));
  const showEmail = (e, c) => (!e ? '' : masked(c) ? e.replace(/^(.).*(@.*)$/, '$1***$2') : e);
  const canExport = () => BK.canExport(S.st, role());
  const audit = (x, t = now()) => BK.log(S.st, { by: S.me, ...x }, t);
  const hotChip = (c) => (c && c.hot ? ` ${chip('高意願', 'hot')}` : '');
  const when = (t) => (BK.dayKey(t) === BK.dayKey(now()) ? `今天 ${BK.fmtTime(t)}` : BK.fmt(t));
  const span = (ms) => {
    const d = Math.floor(ms / DAY); const h = Math.round((ms % DAY) / HOUR);
    return [d && `${d} 天`, h && `${h} 小時`].filter(Boolean).join(' ') || '不到 1 小時';
  };
  const CLIP = [];
  const cp = (text, label = '複製', exp = '', n = 0) => { CLIP.push(String(text)); if (CLIP.length > 3000) CLIP.splice(0, 1000); return `<button type="button" class="ghost sm" data-act="copy" data-k="${CLIP.length - 1}"${exp ? ` data-exp="${esc(exp)}" data-n="${n}"` : ''}>${label}</button>`; };
  const clipText = (k) => CLIP[Number(k)] || '';
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); toast('已複製'); } catch (e) {
      modal('請手動複製', `<p class="mute">這個瀏覽器不讓網頁直接複製，請全選下面的文字再複製。</p><textarea rows="10" id="copy-box" readonly>${esc(text)}</textarea>`);
      const box = $('#copy-box'); if (box) { box.focus(); box.select(); }
    }
  }
  // 刪除、清空這種動作要按兩次
  function armed(el, label = '再按一次確定') {
    if (el.dataset.armed) return true;
    el.dataset.armed = '1'; const old = el.textContent; el.textContent = label; el.classList.add('danger');
    setTimeout(() => { if (el.isConnected) { delete el.dataset.armed; el.textContent = old; el.classList.remove('danger'); } }, 4000);
    return false;
  }

  /* ---------- 問卷欄位（預約頁、課前問卷、後台預覽共用） ---------- */
  const reqMark = (q) => (q.required ? ' <b class="req" title="必填">＊</b>' : '');
  function qField(q, v, i) {
    const n = `q_${q.id}`; const num = i != null ? `${i + 1}. ` : '';
    if (q.type === 'single' || q.type === 'multi') {
      const multi = q.type === 'multi'; const vals = Array.isArray(v) ? v : v ? [v] : [];
      return `<fieldset class="pick qf"><legend>${num}${esc(q.q)}${reqMark(q)}${multi ? ' <small>可複選</small>' : ''}</legend>${BK.qOpts(q).map((o, j) => `<label><input type="${multi ? 'checkbox' : 'radio'}" name="${n}" value="${esc(o)}"${vals.includes(o) ? ' checked' : ''}${!multi && q.required && j === 0 ? ' required' : ''}><span>${esc(o)}</span></label>`).join('')}</fieldset>`;
    }
    if (q.type === 'area') return `<label>${num}${esc(q.q)}${reqMark(q)}<textarea name="${n}" rows="3"${q.required ? ' required' : ''}>${esc(v || '')}</textarea></label>`;
    return `<label>${num}${esc(q.q)}${reqMark(q)}<input name="${n}" value="${esc(v || '')}"${q.required ? ' required' : ''}></label>`;
  }
  const collect = (fd, qs) => Object.fromEntries(qs.map((q) => [q.id, q.type === 'multi' ? fd.getAll(`q_${q.id}`) : fd.get(`q_${q.id}`) || '']));
  // 回答列表；題目後來被刪掉的，舊答案也照樣顯示
  function answersHtml(kind, answers) {
    const qs = BK.questions(S.st, kind);
    const rows = qs.filter((q) => answers[q.id] != null && answers[q.id] !== '').map((q) => [q.q, BK.answerText(answers[q.id])]);
    Object.keys(answers).filter((k) => !qs.some((q) => q.id === k)).forEach((k) => rows.push([`（已刪除的題目）${k}`, BK.answerText(answers[k])]));
    return rows.length ? `<dl class="sum">${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${linkify(v)}</dd></div>`).join('')}</dl>` : '<p class="empty">沒有回答。</p>';
  }
  // 重畫表單時，保留客戶已經填的東西
  function keepForm(sel, fn) {
    const f0 = $(sel); const keep = f0 ? [...new FormData(f0)] : [];
    fn();
    const f = $(sel);
    if (!f || !keep.length) return;
    [...f.elements].forEach((el) => {
      if (!el.name || el.type === 'file') return;
      if (el.type === 'radio' || el.type === 'checkbox') el.checked = keep.some(([k, v]) => k === el.name && v === el.value);
      else { const e = keep.find(([k]) => k === el.name); if (e) el.value = e[1]; }
    });
  }

  /* ---------- 小元件 ---------- */
  const chip = (text, kind = '') => `<span class="chip ${kind}">${esc(text)}</span>`;
  const lineChip = (c) => (c.blocked ? chip('LINE 已封鎖', 'bad') : c.lineUid ? chip('LINE 已綁定', 'ok') : chip('沒有 LINE', 'warn'));
  const formChip = (b) => {
    const sv = BK.svc(S.st, b.serviceId);
    if (!sv || !sv.form || b.status === 'cancelled') return '';
    return b.form && b.form.doneAt ? chip('問卷已填', 'ok') : chip('問卷未填', 'warn');
  };
  // 確認出席：提醒訊息附了按鈕（asked）之後，客戶按「確認出席」或客服打電話確認
  const asked = (b) => S.st.messages.some((m) => m.bookingId === b.id && m.quick);
  const confirmChip = (b) => {
    if (b.status !== 'booked' || b.startAt < now()) return '';
    if (b.confirmedAt) return chip('已確認出席', 'ok');
    return asked(b) ? chip('還沒確認出席', 'warn') : '';
  };
  const RESULT = { won: ['成交', 'ok'], lost: ['還沒成交', 'bad'], thinking: ['考慮中', 'warn'] };
  const statusChip = (b) => {
    if (b.status === 'booked') return b.startAt < now() ? chip('待標記出席', 'warn') : '';
    if (b.status === 'noshow') return chip('沒出席', 'bad');
    if (b.status === 'cancelled') return chip('已取消');
    if (RESULT[b.result]) return chip(...RESULT[b.result]);
    return chip('已出席', 'ok');
  };
  const scoreBar = (n) => `<span class="score" title="成交分數 ${n}"><span class="track"><i style="width:${n}%"></i></span><b>${n}</b></span>`;
  const custLink = (c) => (c ? `<a href="#" data-act="cust" data-id="${c.id}">${esc(c.name)}</a>` : '（已刪除）');
  const summaryHtml = (sum) => {
    const rows = Object.entries(sum.points).filter(([, v]) => v.length);
    return (rows.length ? `<dl class="sum">${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd><ul>${v.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></dd></div>`).join('')}</dl>` : '<p class="mute">沒有整理出重點，可以直接看逐字稿。</p>')
      + (sum.tags.length ? `<p class="chips">${sum.tags.map((x) => chip(x, 'info')).join('')}</p>` : '');
  };
  const tiles = (list) => `<div class="tiles">${list.filter(Boolean).map(([k, v, s]) => `<div class="tile"><span>${esc(k)}</span><b>${esc(v)}</b>${s ? `<small>${esc(s)}</small>` : ''}</div>`).join('')}</div>`;

  /* ---------- 預約列 ---------- */
  const oneOnOne = (b) => b.serviceId === 'eve' || b.serviceId === 'advisor';
  function bookingActions(b) {
    const out = [];
    if (b.status === 'booked') {
      if (oneOnOne(b)) out.push(`<a class="btn${b.startAt - now() < 2 * HOUR ? ' primary' : ''}" href="#consult-${b.id}">開始諮詢</a>`);
      const due = now() >= b.startAt - 30 * MIN;
      const mark = `<button data-act="attend" data-id="${b.id}">出席</button><button data-act="noshow" data-id="${b.id}">沒出席</button>`;
      if (due) out.push(mark);
      out.push(`<details class="more"><summary>更多</summary><div>${due ? '' : mark}
        <button data-act="resched" data-id="${b.id}">改約</button>
        ${b.confirmedAt ? '' : `<button data-act="confirm" data-id="${b.id}">標記已確認出席</button>`}
        ${cp(`${BK.siteUrl}#my-${b.code}`, '複製客戶改約連結')}
        ${BK.svc(S.st, b.serviceId) && BK.svc(S.st, b.serviceId).form ? cp(`${BK.siteUrl}#form-${b.code}`, '複製問卷連結') : ''}
        <button data-act="cancel" data-id="${b.id}">取消預約</button></div></details>`);
    } else if (b.status === 'attended' && !b.result && oneOnOne(b)) {
      out.push(`<a class="btn" href="#consult-${b.id}">補記錄</a>`, `<button class="primary" data-act="outcome" data-id="${b.id}">記錄結果</button>`);
    } else if (b.status === 'attended' && oneOnOne(b)) out.push(`<a class="btn ghost" href="#consult-${b.id}">諮詢紀錄</a>`);
    return out.join('');
  }
  function bookingRow(b, showDay) {
    const c = BK.cust(S.st, b.customerId) || { name: '（已刪除）', brand: '' };
    return `<li class="bk s-${b.status}">
      <div class="when"><b>${BK.fmtTime(b.startAt)}</b>${showDay ? `<span>${BK.fmtDay(b.startAt)}</span>` : ''}</div>
      <div class="who">${custLink(c.id ? c : null)} <span class="mute">${esc(c.brand || '')}</span>
        <div class="meta">${esc(short(b.serviceId))}・${esc(sname(b.staffId))}${b.imported ? '・匯入' : ''}</div>
        <div class="chips">${c.id ? lineChip(c) : ''}${formChip(b)}${confirmChip(b)}${statusChip(b)}</div></div>
      <div class="do">${bookingActions(b)}</div></li>`;
  }
  function groupRow(g, showDay) {
    const b0 = g.list[0];
    const live = g.list.filter((b) => b.status !== 'cancelled');
    return `<li class="bk grp">
      <div class="when"><b>${BK.fmtTime(g.at)}</b>${showDay ? `<span>${BK.fmtDay(g.at)}</span>` : ''}</div>
      <div class="who"><b>${esc(short(g.svc))}${b0.group ? `・${esc(b0.group)}` : ''}</b> <span class="mute">${esc(sname(g.staff))}・${live.length} 人</span>
        <ul class="members">${g.list.map((b) => {
    const c = BK.cust(S.st, b.customerId);
    return `<li>${custLink(c)} ${formChip(b)}${confirmChip(b)}${statusChip(b)}${b.status === 'booked' ? `<span class="mini"><button class="sm" data-act="attend" data-id="${b.id}">出席</button><button class="sm ghost" data-act="noshow" data-id="${b.id}">沒來</button></span>` : ''}</li>`;
  }).join('')}</ul></div>
      <div class="do">${g.svc === 'coach' ? `<button class="primary" data-act="present" data-ids="${live.map((b) => b.id).join(',')}">投影表單</button>` : ''}</div></li>`;
  }
  function schedule(list, showDay) {
    if (!list.length) return '<p class="empty">沒有預約。</p>';
    const groups = [];
    list.forEach((b) => {
      const sv = BK.svc(S.st, b.serviceId);
      if (sv && sv.cap > 1) {
        const g = groups.find((x) => x.multi && x.svc === b.serviceId && x.at === b.startAt && x.staff === b.staffId);
        if (g) { g.list.push(b); return; }
        groups.push({
          multi: true, svc: b.serviceId, at: b.startAt, staff: b.staffId, list: [b],
        });
      } else groups.push({ multi: false, at: b.startAt, list: [b] });
    });
    return `<ol class="sched">${groups.map((g) => (g.multi ? groupRow(g, showDay) : bookingRow(g.list[0], showDay))).join('')}</ol>`;
  }
  function upList(list) {
    if (!list.length) return '<p class="empty">接下來沒有排定要自動送出的東西。</p>';
    return `<ol class="up">${list.map((u) => {
      const c = BK.cust(S.st, u.booking.customerId);
      return `<li><time>${when(u.at)}</time><div><b>${esc(u.rule.name)}</b><span>${custLink(c)}・${esc(BK.TO[u.rule.to])}</span></div></li>`;
    }).join('')}</ol>`;
  }

  /* ---------- 今日 ---------- */
  const V = {};
  V.today = () => {
    const t = now(); const d0 = BK.dayStart(t); const r = role();
    const mine = S.st.bookings.filter((b) => b.status !== 'cancelled' && b.startAt >= d0 && b.startAt < d0 + DAY && sees(b)).sort((a, b) => a.startAt - b.startAt);
    const open = S.st.tasks.filter((x) => !x.done && taskFor(x)).sort((a, b) => b.at - a.at);
    const doneToday = S.st.tasks.filter((x) => x.done && taskFor(x) && x.doneAt >= d0);
    const m0 = new Date(t); m0.setDate(1); m0.setHours(0, 0, 0, 0);
    const sales = S.st.purchases.filter((p) => p.at >= m0.getTime() && (r === 'boss' || p.by === S.me));
    const sum = sales.reduce((s, p) => s + p.amount, 0);
    const next = mine.find((b) => b.startAt > t && b.status === 'booked');
    const up = BK.upcoming(S.st, t).filter((u) => u.at < t + 2 * DAY && sees(u.booking));
    const noLine = S.st.customers.filter((c) => !c.lineUid && BK.nextBooking(S.st, c.id, t));
    const inbox = S.st.messages.filter((m) => m.to === 'staff' && m.staffId === S.me).slice(-5).reverse();
    const stale = S.st.demo && Date.now() - S.seededAt > 2 * DAY;
    const unread = convos().filter((x) => x.n);
    const soon = S.st.bookings.filter((b) => b.status === 'booked' && b.startAt > t && b.startAt < t + 36 * HOUR && sees(b) && asked(b)).sort((a, b) => a.startAt - b.startAt);
    const hotMine = S.st.tasks.filter((x) => x.kind === 'hot' && !x.done && x.staffId === S.me);
    const hotLate = r === 'boss' ? S.st.tasks.filter((x) => x.kind === 'hot' && !x.done && x.staffId !== S.me && x.due < t) : [];
    const hotLine = (x) => { const c = BK.cust(S.st, x.customerId); return c ? `${custLink(c)}（${x.due < t ? '已超過時間' : `${BK.fmtTime(x.due)} 前`}）` : ''; };
    const lead = mine.length
      ? `今天有 ${mine.length} 個預約${next ? `，下一個是 ${BK.fmtTime(next.startAt)} ${esc((BK.cust(S.st, next.customerId) || {}).name || '')}（${esc(short(next.serviceId))}）` : '，都結束了'}。`
      : '今天沒有你的預約。';
    return `<div class="wrap">
      ${stale ? `<p class="banner">範例資料是 ${span(Date.now() - S.seededAt)}前產生的，裡面的「今天」已經過了。<button data-act="reseed">重新產生範例資料</button></p>` : ''}
      <section class="head"><h1>${esc(me().name)}，今天 ${BK.fmtDay(t)}</h1><p>${lead}</p></section>
      ${hotMine.length ? `<div class="banner hot"><b>有 ${hotMine.length} 位高意願名單等你聯絡：</b>${hotMine.map(hotLine).join('、')}。打完電話寫備註、或傳 LINE，待辦就會自動打勾。</div>` : ''}
      ${hotLate.length ? `<div class="banner hot"><b>高意願名單超過時間還沒聯絡：</b>${hotLate.map((x) => `${hotLine(x)}，負責 ${esc(sname(x.staffId))}`).join('、')}</div>` : ''}
      ${tiles([
    ['今天的預約', String(mine.length), `${mine.filter((b) => b.form && b.form.doneAt).length} 位填好課前問卷`],
    ['待辦', String(open.length), `今天完成 ${doneToday.length} 件`],
    r === 'boss' ? ['本月營收', BK.money(sum), `${sales.length} 筆成交`] : r === 'closer' ? ['我本月的成交', String(sales.length), BK.money(sum)] : ['諮詢完待決定', String(S.st.customers.filter((c) => c.stage === 'consulted').length), '等成交師收尾'],
    r === 'cs' ? ['有預約、沒綁 LINE', String(noLine.length), '要用電話或 Email 通知'] : ['48 小時內自動送出', String(up.length), '提醒、問卷、追蹤'],
  ])}
      <div class="cols">
        <div>
          <section class="panel"><h2>今天的時程</h2>${schedule(mine)}</section>
          ${soon.length ? `<section class="panel"><h2>確認出席：${soon.filter((b) => b.confirmedAt).length} / ${soon.length} 位已確認</h2><p class="mute">36 小時內的預約。前一天的提醒附了「確認出席／我要改時間」按鈕；開始前 3 小時還沒確認，客服會收到一件打電話的待辦。</p>
            <ol class="up">${soon.map((b) => `<li><time>${when(b.startAt)}</time><div>${custLink(BK.cust(S.st, b.customerId))} ${confirmChip(b)}<span>${esc(short(b.serviceId))}・${esc(sname(b.staffId))}</span>${b.confirmedAt ? '' : `<button class="sm ghost" data-act="confirm" data-id="${b.id}">已用電話確認</button>`}</div></li>`).join('')}</ol></section>` : ''}
          ${r === 'boss' || r === 'closer' ? `<section class="panel"><h2>先成交這些人</h2><p class="mute">還沒成交的客戶，照成交分數排。分數看營業額、階段、有沒有 LINE、多久沒互動。</p>
            <ol class="prio">${BK.priority(S.st, t, 6).map(({ c, s }) => `<li>${custLink(c)} ${chip(BK.stageName(c.stage))}${scoreBar(s.n)}<p>${esc(BK.nextStep(S.st, c, t))}</p></li>`).join('')}</ol></section>` : ''}
        </div>
        <div>
          ${unread.length ? `<section class="panel"><h2>LINE 未讀 <i class="badge">${unread.length}</i></h2><p class="mute">「確認出席」和「我要改時間」系統會自動回，這裡只剩要人回的。</p>
            <ol class="inbox">${unread.slice(0, 5).map((x) => `<li><time>${when(x.lastIn.at)}</time><p><a href="#" data-act="ib-go" data-id="${x.c.id}">${esc(x.c.name)}</a>：${esc(firstLine(x.lastIn.text))}</p></li>`).join('')}</ol>
            <p><a class="btn sm" href="#inbox">到收件匣回覆</a></p></section>` : ''}
          <section class="panel"><h2>待辦</h2>${taskList(open, doneToday)}
            ${r !== 'consultant' ? `<form data-form="task" class="inline"><input name="title" placeholder="新增待辦，例如：打給洪建宏確認時間" aria-label="新增待辦"><button>新增</button></form>` : ''}</section>
          ${inbox.length ? `<section class="panel"><h2>給你的通知</h2><p class="mute">正式上線後會直接傳到你的 LINE。</p><ol class="inbox">${inbox.map((m) => `<li><time>${when(m.at)}</time><p>${linkify(m.text)}</p></li>`).join('')}</ol></section>` : ''}
          <section class="panel"><h2>接下來會自動送出</h2>${upList(up.slice(0, 8))}</section>
        </div>
      </div></div>`;
  };
  function taskList(open, done) {
    const row = (x) => {
      const c = x.customerId && BK.cust(S.st, x.customerId);
      const due = x.due && !x.done ? ` ${now() > x.due ? chip('超過時間', 'bad') : chip(`${BK.fmtTime(x.due)} 前`, 'warn')}` : '';
      return `<li class="task${x.done ? ' done' : ''}${x.kind === 'hot' && !x.done ? ' hot' : ''}"><label><input type="checkbox" data-on="task" data-id="${x.id}"${x.done ? ' checked' : ''}><span>${esc(x.title)}${due}</span></label>
        <div class="meta">${esc(x.staffId ? sname(x.staffId) : x.role === 'closer' ? '成交師' : x.role === 'cs' ? '客服' : ROLE[x.role] || '')}・${when(x.at)}${c ? `・${custLink(c)}${c.phone ? `・${showPhone(c.phone, c)}` : ''}` : ''}${x.text && x.kind === 'nolink' ? ` ${cp(x.text, '複製要通知的內容')}` : ''}</div></li>`;
    };
    if (!open.length && !done.length) return '<p class="empty">沒有待辦。</p>';
    return `<ul class="tasks">${open.map(row).join('')}${done.map(row).join('')}</ul>`;
  }

  /* ---------- 客戶 ---------- */
  function custList() {
    const seg = BK.SEGMENTS.find((s) => s.id === S.ui.seg) || BK.SEGMENTS[0];
    const q = S.ui.q.trim().toLowerCase();
    const t = now();
    return S.st.customers.filter((c) => !c.erased && seg.test(c)
      && (!S.ui.stage || c.stage === S.ui.stage)
      && (!q || [c.name, c.brand, c.phone, c.email, c.lineName, c.industry].some((v) => v && String(v).toLowerCase().includes(q.replace(/-/g, '')))))
      .map((c) => ({ c, s: BK.score(S.st, c, t) }))
      .sort((a, b) => (S.ui.sort === 'recent' ? (b.c.lastAt || 0) - (a.c.lastAt || 0) : b.s.n - a.s.n));
  }
  function custTable() {
    const list = custList();
    if (!list.length) return '<p class="empty">沒有符合的客戶。</p>';
    const t = now();
    return `<p class="mute">${list.length} 位</p><table class="stack ctab"><thead><tr><th>客戶</th><th>階段</th><th>成交分數</th><th>LINE</th><th>來源</th><th>年營業額</th><th>下一步</th></tr></thead><tbody>
      ${list.map(({ c, s }) => `<tr data-act="cust" data-id="${c.id}"><td><b>${esc(c.name)}</b>${hotChip(c)}<small>${esc(c.brand || '')}</small></td><td>${esc(BK.stageName(c.stage))}</td><td>${scoreBar(s.n)}</td><td>${lineChip(c)}</td><td>${esc(c.source || '')}</td><td>${esc(c.revenue ? BK.revenueName(c.revenue) : '')}</td><td>${esc(BK.nextStep(S.st, c, t))}</td></tr>`).join('')}
    </tbody></table>`;
  }
  V.customers = () => `<div class="wrap">
    <section class="head row"><div><h1>客戶</h1><p>一位客戶一筆資料：LINE、手機或 Email 對得上就合併，預約、問卷、會議紀錄、購買都接在同一條旅程上。</p></div>
      <div class="acts"><button data-act="new-cust">新增客戶</button>${role() !== 'consultant' ? '<button data-act="broadcast">傳 LINE 給這群人</button>' : ''}</div></section>
    <div class="segs scroll" role="group" aria-label="分眾">${BK.SEGMENTS.map((s) => `<button class="seg${S.ui.seg === s.id ? ' on' : ''}" data-act="seg" data-id="${s.id}" aria-pressed="${S.ui.seg === s.id}">${esc(s.name)} <b>${S.st.customers.filter((c) => !c.erased && s.test(c)).length}</b></button>`).join('')}</div>
    <div class="filters"><input type="search" data-in="q" value="${esc(S.ui.q)}" placeholder="搜尋姓名、品牌、手機" aria-label="搜尋客戶">
      <select data-on="cstage" aria-label="階段">${opts([['', '所有階段'], ...BK.STAGES.map((s) => [s.id, s.name])], S.ui.stage)}</select>
      <select data-on="sort" aria-label="排序">${opts([['score', '成交分數高到低'], ['recent', '最近有互動']], S.ui.sort)}</select></div>
    <div id="cust-rows">${custTable()}</div></div>`;

  /* ---------- 客戶抽屜：旅程 ---------- */
  const KIND = {
    created: '第一次接觸', booked: '預約', stage: '階段', msg: 'LINE', 'msg-in': '客戶回覆', line: 'LINE', form: '問卷', meeting: '會議紀錄', attended: '出席', noshow: '沒出席', won: '成交', lost: '還沒成交', thinking: '考慮中', note: '備註', task: '待辦', cancel: '取消', resched: '改約', import: '匯入', confirm: '確認出席', quiz: '卡關診斷', assign: '負責人', intake: '預約問卷', hot: '高意願',
  };
  function journeyRow(x) {
    const rule = x.rule && S.st.rules.find((r) => r.id === x.rule);
    if (x.kind === 'msg' || x.kind === 'msg-in') {
      const [first, ...rest] = x.text.split('\n');
      const head = x.kind === 'msg-in' ? '客戶在 LINE 回覆' : rule ? `LINE 自動送出：${esc(rule.name)}` : x.auto ? 'LINE 自動回覆' : `LINE 訊息${x.staffId ? `（${esc(sname(x.staffId))}）` : ''}`;
      return `<li class="k-${x.kind}"><time>${BK.fmt(x.at)}</time><div><b>${head}</b>
        ${rest.length ? `<details><summary>${linkify(first)}</summary><p>${linkify(rest.join('\n'))}</p></details>` : `<p>${linkify(first)}</p>`}</div></li>`;
    }
    return `<li class="k-${x.kind}${x.done ? ' done' : ''}"><time>${BK.fmt(x.at)}</time><div><b>${esc(KIND[x.kind] || x.kind)}</b><p>${esc(x.text)}</p></div></li>`;
  }
  /* ---------- LINE 對話（收件匣、客戶抽屜、客戶手機示意共用） ---------- */
  const firstLine = (t) => String(t || '').split('\n')[0];
  const lastBooking = (c) => S.st.bookings.filter((b) => b.customerId === c.id && b.status !== 'cancelled').sort((a, b) => b.startAt - a.startAt)[0];
  // cust=true：客戶自己的手機畫面（客戶的訊息在右邊）；否則是後台（客戶在左邊）
  function chatHtml(c, cust = false, since = 0) {
    const t = now();
    const list = S.st.messages.filter((m) => m.customerId === c.id && m.to !== 'staff' && m.at >= since).sort((a, b) => a.at - b.at);
    if (!list.length) return `<div class="chat${cust ? '' : ' staff'}"><p class="empty">${cust ? '傳出預約碼之後，確認訊息會出現在這裡。' : '還沒有對話。'}</p></div>`;
    return `<div class="chat${cust ? '' : ' staff'}" data-chat>${list.map((m) => {
      const mine = (m.dir === 'in') === cust;
      const b = m.quick && m.bookingId && BK.booking(S.st, m.bookingId);
      const live = b && b.status === 'booked' && b.startAt > t && c.lineUid && !c.blocked;
      const who = cust ? BK.fmtTime(m.at) : `${BK.fmt(m.at)}${m.dir === 'in' ? '' : m.auto || m.ruleId ? '・自動' : m.staffId ? `・${esc(sname(m.staffId))}` : ''}`;
      const qr = m.quick ? `<span class="qr">${m.quick.map((q) => `<button type="button" class="sm" ${live ? `data-act="tap" data-id="${c.id}" data-t="${esc(q)}" title="試用：模擬客戶按下「${esc(q)}」"` : 'disabled'}>${esc(q)}</button>`).join('')}</span>` : '';
      return `<div class="bub${mine ? ' me' : ''}${m.dir === 'in' && m.status === 'unread' ? ' new' : ''}"><p>${linkify(m.text)}</p>${qr}<small>${who}</small></div>`;
    }).join('')}</div>`;
  }
  function replyBox(c) {
    if (!c.lineUid || c.blocked) return `<p class="banner">${c.blocked ? '這位客戶封鎖了 LINE，請改用電話。' : '這位客戶還沒綁定 LINE，請先邀請他加入。'}</p>`;
    const t = now();
    const ctx = BK.ctx(S.st, c, BK.nextBooking(S.st, c.id, t) || lastBooking(c), t);
    const edit = role() === 'boss' || role() === 'cs';
    // 帶不出資料的回覆（例如沒有預約就沒有 {時間}）先關掉，免得送出半句話
    const lacks = (text) => (String(text).match(/\{([^{}]{1,8})\}/g) || []).map((x) => x.slice(1, -1)).filter((k) => k in ctx && !ctx[k]);
    return `<form data-form="line" data-id="${c.id}" class="stackform reply">
      <div class="chips" role="group" aria-label="常用回覆">${(S.st.replies || []).map((q) => {
    const miss = lacks(q.text);
    return miss.length ? `<button type="button" class="ghost sm" disabled title="這位客戶沒有預約，帶不出 ${miss.map((k) => `{${k}}`).join('、')}">${esc(q.title)}</button>` : `<button type="button" class="ghost sm" data-act="quick" data-k="${CLIP.push(BK.fill(q.text, ctx)) - 1}">${esc(q.title)}</button>`;
  }).join('')}${edit ? '<button type="button" class="ghost sm" data-act="replies-edit">編輯常用回覆</button>' : ''}</div>
      <textarea name="text" rows="3" placeholder="輸入要傳給 ${esc(c.name)} 的 LINE 訊息" aria-label="LINE 訊息"></textarea>
      <div class="acts"><button class="primary">用 LINE 傳送</button><button type="button" class="ghost" data-act="sim-reply" data-id="${c.id}">試用：當成客戶傳來的訊息</button></div>
      <p class="mute">試用：提醒訊息下面的按鈕可以直接按，模擬客戶在 LINE 按下去。</p></form>`;
  }
  function drawerHtml(c) {
    if (c.erased) {
      return `<aside class="dr" role="dialog" aria-modal="true" aria-label="${esc(c.name)}"><header><div><h2>${esc(c.name)}</h2><p>個資已刪除</p></div><button class="x" data-act="close-dr" aria-label="關閉">×</button></header>
        <div class="dr-body"><p class="banner">${BK.fmt(c.erased.at)} 由 ${esc(sname(c.erased.by))} 刪除（${esc(c.erased.reason)}）。能認出這個人的資料都清掉了，只留下來源「${esc(c.source || '—')}」、階段和成交金額給報表。</p></div></aside>`;
    }
    const t = now(); const sc = BK.score(S.st, c, t); const r = role();
    const bs = S.st.bookings.filter((b) => b.customerId === c.id).sort((a, b) => b.startAt - a.startAt);
    const ms = S.st.meetings.filter((m) => m.customerId === c.id).sort((a, b) => b.at - a.at);
    const forms = bs.filter((b) => b.form && b.form.doneAt);
    const intakes = bs.filter((b) => b.intake);
    const chat = S.st.messages.filter((m) => m.customerId === c.id && m.to !== 'staff');
    const tab = S.ui.dtab;
    const last = bs.find((b) => b.status !== 'cancelled');
    const oa = S.st.settings.oaId;
    const invite = `${c.name} 你好！請加入我們的 LINE 官方帳號${last ? `，並傳送預約碼「${last.code}」` : ''}，之後的預約確認和提醒都會在 LINE 通知你：${oa ? `https://line.me/R/ti/p/${oa}` : '（LINE 官方帳號連結）'}`;
    const facts = [['手機', showPhone(c.phone, c)], ['Email', showEmail(c.email, c)], ['來源', c.source], ['卡關', BK.problemName(c)], ['年營業額', BK.revenueName(c.revenue)], ['第一次接觸', BK.fmtDay(c.createdAt)], ['投資意願', BK.budgetName(c.budget)], ['LINE 負責人', c.owner ? sname(c.owner) : ''], c.quiz && ['卡關診斷', `${BK.problemName({ problem: c.quiz.problem })}（${BK.fmtDay(c.quiz.at)}）`], ...Object.entries(c.fields || {}).slice(0, 8)].filter(Boolean);
    const TABS = [['journey', '旅程'], ['bookings', `預約 ${bs.length}`], ['meetings', `會議紀錄 ${ms.length}`], ['forms', `問卷 ${forms.length + intakes.length}`], ['line', `LINE ${chat.length}`]];
    let body = '';
    if (tab === 'journey') {
      body = `<ol class="tl">${BK.journey(S.st, c.id).map(journeyRow).join('')}</ol>
        <h3>接下來會自動發生</h3>${upList(BK.upcoming(S.st, t, c.id).slice(0, 6))}
        <form data-form="note" data-id="${c.id}" class="inline"><input name="text" placeholder="加備註（只有團隊看得到）" aria-label="備註"><button>加備註</button></form>
        <form data-form="ctask" data-id="${c.id}" class="inline"><input name="title" placeholder="交辦客服，例如：打電話確認時間" aria-label="交辦客服"><button>交給客服</button></form>`;
    } else if (tab === 'bookings') {
      body = bs.length ? `<ol class="sched">${bs.map((b) => bookingRow(b, true)).join('')}</ol>` : '<p class="empty">還沒有預約。</p>';
    } else if (tab === 'meetings') {
      const att = bs.filter((b) => b.status === 'attended');
      body = `${ms.map((m) => `<article class="mt"><header><b>${BK.fmt(m.at)}</b>${chip(m.source)}</header>${summaryHtml(m.summary)}<details><summary>逐字稿全文</summary><pre>${esc(m.text)}</pre></details></article>`).join('') || '<p class="empty">還沒有會議紀錄。</p>'}
        <form data-form="meeting" data-cid="${c.id}" class="stackform"><h3>貼上這位客戶的逐字稿</h3>
          <label>哪一次諮詢<select name="bookingId">${opts([['', '不指定'], ...att.map((b) => [b.id, `${BK.fmt(b.startAt)} ${short(b.serviceId)}`])], att[0] ? att[0].id : '')}</select></label>
          <label>來源<select name="source">${opts(['Google Meet', 'Zoom', '錄音筆', '貼上'].map((x) => [x, x]), 'Google Meet')}</select></label>
          <label>逐字稿<textarea name="text" rows="5" placeholder="客戶：……&#10;顧問：……"></textarea></label><button class="primary">歸檔並整理重點</button></form>`;
    } else if (tab === 'forms') {
      const need = bs.filter((b) => b.status === 'booked' && !(b.form && b.form.doneAt) && (BK.svc(S.st, b.serviceId) || {}).form);
      body = `${need.map((b) => `<p class="banner">${esc(short(b.serviceId))} ${BK.fmt(b.startAt)} 的課前問卷還沒填。${cp(`${BK.siteUrl}#form-${b.code}`, '複製問卷連結')}</p>`).join('')}
        ${[...forms.map((b) => ({ b, kind: 'pre', at: b.form.doneAt, a: b.form.answers })), ...intakes.map((b) => ({ b, kind: 'book', at: b.intake.at, a: b.intake.answers }))].sort((x, y) => y.at - x.at)
    .map((x) => `<article class="mt"><header><b>${x.kind === 'book' ? '預約問卷' : '課前問卷'}｜${esc(short(x.b.serviceId))} ${BK.fmt(x.b.startAt)}</b><span class="mute">填寫：${BK.fmt(x.at)}</span></header>${answersHtml(x.kind, x.a)}</article>`).join('') || (need.length ? '' : '<p class="empty">還沒有問卷。</p>')}`;
    } else {
      if (BK.unread(S.st, c.id)) { BK.readAll(S.st, c.id); save(); }
      body = `${chatHtml(c)}${replyBox(c)}`;
    }
    return `<aside class="dr" role="dialog" aria-modal="true" aria-label="${esc(c.name)}">
      <header><div><h2>${esc(c.name)}${hotChip(c)}${c.lineName && c.lineName !== c.name ? ` <small>LINE：${esc(c.lineName)}</small>` : ''}</h2><p>${[c.brand, c.industry, c.role].filter(Boolean).map(esc).join('・') || '還沒有品牌資料'}</p></div><button class="x" data-act="close-dr" aria-label="關閉">×</button></header>
      <div class="dr-body">
        <div class="dr-top"><div class="big"><b>${sc.n}</b><span>成交分數</span></div>
          <div><label>階段<select data-on="stage" data-id="${c.id}">${opts(BK.STAGES.map((s) => [s.id, s.name]), c.stage)}</select></label><p class="next"><b>下一步：</b>${esc(BK.nextStep(S.st, c, t))}</p></div></div>
        <ul class="why">${sc.why.map(([n, w]) => `<li><b>${n > 0 ? '+' : ''}${n}</b> ${esc(w)}</li>`).join('')}</ul>
        <dl class="facts"><div><dt>LINE</dt><dd>${c.lineUid ? `已綁定${c.boundAt ? `（${BK.fmtDay(c.boundAt)}）` : ''}${c.blocked ? '，已封鎖' : ''}` : '還沒綁定'}</dd></div>${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v || '—')}</dd></div>`).join('')}</dl>
        ${masked(c) && (c.phone || c.email) ? `<p class="mute">資安：你的身分看到的手機和 Email 有遮住。<button class="sm ghost" data-act="reveal" data-id="${c.id}">顯示完整的（會留紀錄）</button></p>` : ''}
        ${c.hot ? `<p class="banner hot"><b>高意願名單</b>（${esc(c.hot.why.join('、'))}）・${BK.fmt(c.hot.at)} 派給 ${esc(sname(c.hot.to))}</p>` : ''}
        ${c.tags && c.tags.length ? `<p class="chips">${c.tags.map((x) => chip(x, 'info')).join('')}</p>` : ''}
        ${c.quiz ? `<details class="tv"><summary>看他做創業卡關診斷的回答</summary><dl class="sum">${c.quiz.answers.map((a) => `<div><dt>${esc(a.q)}</dt><dd>${esc(a.a)}</dd></div>`).join('')}</dl></details>` : ''}
        <div class="acts">${r !== 'consultant' ? `<button data-act="sb-open" data-cid="${c.id}">幫他預約</button>` : ''}
          ${r === 'boss' || r === 'closer' ? `<button data-act="buy" data-id="${c.id}">記錄成交</button>` : ''}
          ${!c.lineUid ? cp(invite, '複製加 LINE 邀請') : ''}
          ${!c.lineUid && last ? `<button class="ghost" data-act="sim-bind" data-code="${last.code}">試用：模擬他傳了預約碼</button>` : ''}
          ${r === 'boss' ? `<button class="ghost" data-act="erase" data-id="${c.id}">刪除個資</button>` : ''}</div>
        <nav class="tabs" aria-label="客戶資料">${TABS.map(([k, l]) => `<button class="tab${tab === k ? ' on' : ''}" data-act="dtab" data-id="${k}" aria-pressed="${tab === k}">${esc(l)}</button>`).join('')}</nav>
        <div class="tabbody">${body}</div>
      </div></aside>`;
  }
  function renderDrawer() {
    const el = $('#drawer');
    const c = S.ui.drawer && BK.cust(S.st, S.ui.drawer);
    if (!c) { el.hidden = true; el.innerHTML = ''; S.ui.drawer = ''; return; }
    const old = $('.dr-body', el); const top = old ? old.scrollTop : 0;
    el.innerHTML = drawerHtml(c);
    el.hidden = false;
    const body = $('.dr-body', el); if (body) body.scrollTop = top;
    const ch = $('[data-chat]', el); if (ch) ch.scrollTop = ch.scrollHeight;
  }
  function openCust(id) {
    if (BK.logView(S.st, S.me, id, now())) save();
    S.ui.drawer = id; S.ui.dtab = 'journey'; renderDrawer(); const b = $('#drawer .dr-body'); if (b) b.scrollTop = 0; const x = $('#drawer .x'); if (x) x.focus(); }

  /* ---------- 成交看板 ---------- */
  V.pipeline = () => {
    const t = now();
    const col = (s) => {
      const list = S.st.customers.filter((c) => c.stage === s.id && !c.blocked && !c.erased).map((c) => ({ c, s: BK.score(S.st, c, t) })).sort((a, b) => b.s.n - a.s.n);
      return `<section class="col" data-drop="stage:${s.id}"><header><b>${esc(s.name)}</b><span>${list.length}</span></header><p class="hint">${esc(s.hint)}</p>
        <div class="cards">${list.slice(0, 40).map(({ c, s: sc }) => {
    const nb = BK.nextBooking(S.st, c.id, t);
    return `<article class="card" draggable="true" data-drag="c:${c.id}">${custLink(c)}${hotChip(c)}<small>${esc(c.brand || c.source || '')}</small>${scoreBar(sc.n)}
            <p>${nb ? `${esc(short(nb.serviceId))} ${when(nb.startAt)}` : `最後互動 ${BK.fmtDay(c.lastAt || c.createdAt)}`}</p>
            <select class="sm" data-on="move" data-id="${c.id}" aria-label="把 ${esc(c.name)} 移到">${opts(BK.STAGES.map((x) => [x.id, x.id === c.stage ? `移到…（現在：${x.name}）` : x.name]), c.stage)}</select></article>`;
  }).join('')}${list.length > 40 ? `<p class="mute">還有 ${list.length - 40} 位，請到「客戶」看。</p>` : ''}</div></section>`;
    };
    return `<div class="wrap"><section class="head"><h1>成交看板</h1><p>把客戶卡片拖到下一個階段（手機上按住卡片一下再拖，或用卡片下面的選單）。拖到「已成交」會問商品和金額，拖到「培育中」會問原因，之後的 LINE 追蹤自動接手。</p></section></div>
      <div class="board scroll">${BK.STAGES.map(col).join('')}</div>`;
  };
  function moveTo(cId, stage) {
    const c = BK.cust(S.st, cId);
    if (!c || c.stage === stage) return;
    if (stage === 'won') { buyModal(cId); return; }
    const open = S.st.bookings.some((b) => b.customerId === c.id && b.status === 'attended' && !b.result && b.serviceId !== 'seminar');
    if (stage === 'nurture' && open) {
      modal(`${c.name}：還沒成交的原因`, `<form data-form="reason" data-id="${c.id}" class="stackform"><p class="mute">選好原因後，隔天、第 3 天、第 7 天的培育 LINE 會自動排好。</p>
        <label>原因<select name="reason">${opts(BK.REASONS.map((x) => [x, x]), '')}</select></label><label>補充<input name="note" placeholder="例如：月底前再聯絡"></label><button class="primary">移到培育中</button></form>`);
      return;
    }
    act((t) => BK.move(S.st, cId, stage, {}, t), `${c.name} 移到「${BK.stageName(stage)}」`);
  }
  function buyModal(cId) {
    const c = BK.cust(S.st, cId);
    modal(`${c.name}：記錄成交`, `<form data-form="buy" data-id="${cId}" class="stackform">
      <label>商品<select name="productId">${opts(S.st.settings.products.map((p) => [p.id, `${p.name}（${BK.money(p.price)}）`]), '')}</select></label>
      <label>實收金額<input name="amount" inputmode="numeric" placeholder="不填就用定價"></label><p class="mute">成交後會自動送歡迎訊息和陪跑預約連結。</p><button class="primary">確認成交</button></form>`);
  }

  /* ---------- 預約列表 ---------- */
  V.bookings = () => {
    const f = S.ui.bf; const t = now(); const d0 = BK.dayStart(t);
    let list = S.st.bookings.filter((b) => sees(b) && (!f.svc || b.serviceId === f.svc) && (!f.staff || b.staffId === f.staff));
    const todo = list.filter((b) => (b.status === 'booked' && b.startAt < t) || (b.status === 'attended' && !b.result && oneOnOne(b)));
    if (f.when === 'upcoming') list = list.filter((b) => b.startAt >= d0 && b.status !== 'cancelled').sort((a, b) => a.startAt - b.startAt);
    else if (f.when === 'todo') list = todo.sort((a, b) => a.startAt - b.startAt);
    else if (f.when === 'past') list = list.filter((b) => b.startAt < d0 && b.startAt >= d0 - 14 * DAY).sort((a, b) => b.startAt - a.startAt);
    else list = list.filter((b) => b.status === 'cancelled').sort((a, b) => b.startAt - a.startAt);
    const days = [];
    list.forEach((b) => { const k = BK.dayKey(b.startAt); const d = days.find((x) => x.k === k); if (d) d.list.push(b); else days.push({ k, at: b.startAt, list: [b] }); });
    const W = [['upcoming', '今天以後'], ['todo', `要處理 ${todo.length}`], ['past', '過去 14 天'], ['cancelled', '已取消']];
    const staffOpts = BK.hosts(S.st, f.svc || 'eve').length ? S.st.settings.staff.filter((s) => s.services.length) : [];
    return `<div class="wrap"><section class="head row"><div><h1>預約</h1><p>${role() === 'boss' || role() === 'cs' ? '所有顧問的預約' : '你負責的預約'}。「要處理」是時間過了還沒標記出席，或出席了還沒記錄結果的。</p></div>
      <div class="acts">${role() !== 'consultant' ? '<button class="primary" data-act="sb-open">新增預約</button>' : ''}<a class="btn ghost" href="#book">打開客戶預約頁</a></div></section>
      <div class="segs scroll" role="group" aria-label="時間">${W.map(([k, l]) => `<button class="seg${f.when === k ? ' on' : ''}" data-act="bf-when" data-id="${k}" aria-pressed="${f.when === k}">${esc(l)}</button>`).join('')}</div>
      <div class="filters"><select data-on="bf-svc" aria-label="服務">${opts([['', '所有服務'], ...S.st.settings.services.map((s) => [s.id, s.name])], f.svc)}</select>
        ${role() === 'boss' || role() === 'cs' ? `<select data-on="bf-staff" aria-label="顧問">${opts([['', '所有顧問'], ...staffOpts.map((s) => [s.id, s.name])], f.staff)}</select>` : ''}</div>
      ${days.map((d) => `<section class="panel"><h2>${BK.dayKey(d.at) === BK.dayKey(t) ? '今天 ' : ''}${BK.fmtDay(d.at)}</h2>${schedule(d.list)}</section>`).join('') || '<p class="empty">沒有符合的預約。</p>'}</div>`;
  };

  /* ---------- 週曆：拖曳改約 ---------- */
  function weekStart(t) { const d = new Date(BK.dayStart(t)); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); }
  function evState(b, t) {
    if (b.status === 'booked') {
      if (b.startAt < t) return '<em class="w">待標記出席</em>';
      if (b.confirmedAt) return '<em class="y">✓ 已確認</em>';
      return asked(b) ? '<em class="w">還沒確認</em>' : '';
    }
    if (b.status === 'noshow') return '<em class="n">沒出席</em>';
    return `<em class="y">${RESULT[b.result] ? RESULT[b.result][0] : '已出席'}</em>`;
  }
  V.calendar = () => {
    const t = now(); const u = S.ui.cal; const r = role();
    const w0 = new Date(weekStart(t)); w0.setDate(w0.getDate() + u.w * 7);
    const days = [...Array(7)].map((x, i) => { const d = new Date(w0); d.setDate(d.getDate() + i); return d.getTime(); });
    const end = new Date(days[6]); end.setDate(end.getDate() + 1);
    const list = S.st.bookings.filter((b) => b.status !== 'cancelled' && b.startAt >= days[0] && b.startAt < end.getTime() && sees(b) && (!u.staff || b.staffId === u.staff));
    const h = S.st.settings.hours;
    const times = [...new Set([...h.slots, ...h.seminar.map(([, x]) => x), ...list.map((b) => BK.fmtTime(b.startAt))])].sort();
    const today = BK.dayKey(t);
    const card = (b) => {
      const c = BK.cust(S.st, b.customerId) || { name: '（已刪除）' };
      const move = b.status === 'booked' && b.startAt > t;
      return `<a href="#" class="ev s-${b.status}${b.confirmedAt ? ' cf' : ''}"${move ? ` draggable="true" data-drag="b:${b.id}"` : ''} data-act="ev" data-id="${b.id}"><b>${esc(c.name)}</b><span>${esc(short(b.serviceId))}・${esc(sname(b.staffId))}</span>${evState(b, t)}</a>`;
    };
    const cell = (day, tm) => {
      const at = BK.at(day, tm);
      const here = list.filter((b) => b.startAt === at);
      const groups = []; const singles = [];
      here.forEach((b) => {
        const sv = BK.svc(S.st, b.serviceId);
        if (sv && sv.cap > 1) { const g = groups.find((x) => x.svc === b.serviceId && x.staff === b.staffId); if (g) g.n += 1; else groups.push({ svc: b.serviceId, staff: b.staffId, n: 1 }); } else singles.push(b);
      });
      const open = h.days.includes(new Date(day).getDay()) && h.slots.includes(tm);
      const add = open && at > t + HOUR && r !== 'consultant';
      return `<div class="cell${at < t ? ' past' : ''}${BK.dayKey(day) === today ? ' now' : ''}${open || here.length ? '' : ' closed'}" data-drop="slot:${at}"${open ? ' data-open="1"' : ''}>
        ${groups.map((g) => `<a href="#" class="ev grp" data-act="ev-grp" data-svc="${g.svc}" data-at="${at}"><b>${esc(short(g.svc))}・${g.n} 人</b><span>${esc(sname(g.staff))}</span></a>`).join('')}${singles.map(card).join('')}
        ${add ? `<button type="button" class="add" data-act="cal-new" data-at="${at}" aria-label="${BK.fmt(at)} 新增預約">＋</button>` : ''}</div>`;
    };
    const n = list.filter((b) => b.serviceId !== 'seminar' && b.serviceId !== 'coach');
    const staffOpts = S.st.settings.staff.filter((x) => x.services.length);
    return `<div class="wrap"><section class="head row"><div><h1>週曆</h1><p>把預約卡片拖到綠色的格子就改好了，客戶會自動收到 LINE 通知，提醒也照新時間重排。手機上按住卡片一下再拖，或點卡片改約；點空格的「＋」直接幫客戶預約。</p></div></section>
      <div class="calbar"><h2>${BK.fmtDay(days[0])} – ${BK.fmtDay(days[6])}</h2>
        <button class="sm" data-act="cal-w" data-d="-1" aria-label="上一週">← 上週</button><button class="sm${u.w ? '' : ' primary'}" data-act="cal-w" data-d="0">本週</button><button class="sm" data-act="cal-w" data-d="1" aria-label="下一週">下週 →</button>
        ${r === 'boss' || r === 'cs' ? `<select data-on="cal-staff" aria-label="顧問">${opts([['', '所有顧問'], ...staffOpts.map((x) => [x.id, x.name])], u.staff)}</select>` : ''}
        <span class="mute">這週有 ${n.length} 個 1 對 1 諮詢，${n.filter((b) => b.confirmedAt).length} 個已確認出席</span></div>
      <div class="calwrap"><div class="cal"><div class="ch corner"></div>${days.map((d) => `<div class="ch${BK.dayKey(d) === today ? ' today' : ''}">${BK.fmtDay(d)}</div>`).join('')}
        ${times.map((tm) => `<div class="tm">${tm}</div>${days.map((d) => cell(d, tm)).join('')}`).join('')}</div></div></div>`;
  };

  /* ---------- LINE 收件匣 ---------- */
  // 每位客戶一個對話；顧問只看自己負責的客戶
  function convos() {
    const r = role(); const by = new Map();
    S.st.messages.forEach((m) => {
      if (m.to === 'staff' || m.channel !== 'line' || !m.customerId) return;
      const x = by.get(m.customerId) || { last: m, lastIn: null, n: 0 };
      if (m.at >= x.last.at) x.last = m;
      if (m.dir === 'in') { if (!x.lastIn || m.at >= x.lastIn.at) x.lastIn = m; if (m.status === 'unread') x.n += 1; }
      by.set(m.customerId, x);
    });
    return [...by.entries()].map(([id, x]) => ({ c: BK.cust(S.st, id), ...x }))
      .filter((x) => x.c && !x.c.erased && (r !== 'consultant' || x.c.owner === S.me))
      .sort((a, b) => b.last.at - a.last.at);
  }
  V.inbox = () => {
    const u = S.ui.ib; const all = convos(); const r = role(); const t = now();
    const cur = u.id && all.find((x) => x.c.id === u.id);
    if (cur && cur.n) { BK.readAll(S.st, cur.c.id); cur.n = 0; save(); }
    const FL = [['all', '全部'], ['unread', `未讀 ${all.filter((x) => x.n).length}`], ['mine', '我負責的'], ['none', '沒有負責人']];
    const list = all.filter((x) => (u.f === 'unread' ? x.n : u.f === 'mine' ? x.c.owner === S.me : u.f === 'none' ? !x.c.owner : true));
    let pane = '<p class="empty">從左邊選一個對話。</p>';
    if (cur) {
      const { c } = cur; const nb = BK.nextBooking(S.st, c.id, t);
      const owners = S.st.settings.staff.filter((x) => x.role !== 'cs');
      pane = `<header class="ib-head"><button class="ghost sm ib-back" data-act="ib-back">← 對話列表</button>
        <div><h2>${custLink(c)}</h2><p class="chips">${chip(BK.stageName(c.stage))}${chip(`成交分數 ${BK.score(S.st, c, t).n}`, 'info')}${nb ? `${chip(`${short(nb.serviceId)} ${when(nb.startAt)}`)}${confirmChip(nb)}` : ''}</p></div>
        <label class="own">負責人<select data-on="assign" data-id="${c.id}"${r === 'consultant' ? ' disabled' : ''}>${opts([['', '還沒指定'], ...owners.map((x) => [x.id, `${x.name}（${ROLE[x.role]}）`])], c.owner || '')}</select></label></header>
        ${chatHtml(c)}${replyBox(c)}`;
    }
    return `<div class="wrap"><section class="head"><h1>LINE 收件匣</h1><p>客戶在 LINE 傳來的訊息都在這裡。回「確認出席」「我要改時間」的，系統已經自動處理；其他的指派給負責人回覆，用常用回覆一鍵帶入連結。${r === 'consultant' ? '你看到的是你負責的客戶。' : ''}</p></section>
      <div class="segs scroll" role="group" aria-label="篩選">${FL.map(([k, l]) => `<button class="seg${u.f === k ? ' on' : ''}" data-act="ib-f" data-id="${k}" aria-pressed="${u.f === k}">${esc(l)}</button>`).join('')}</div>
      <div class="ib${cur ? ' open' : ''}"><ul class="ib-list">${list.map((x) => `<li><a href="#" class="ib-row${cur && x.c.id === cur.c.id ? ' on' : ''}${x.n ? ' new' : ''}" data-act="ib-open" data-id="${x.c.id}">
          <span class="l"><b>${esc(x.c.name)}${hotChip(x.c)}</b><time>${when(x.last.at)}</time></span>
          <span class="l"><span class="prv">${x.last.dir === 'in' ? '' : x.last.auto || x.last.ruleId ? '自動：' : '你們：'}${esc(firstLine(x.last.text))}</span>${x.n ? `<i class="badge">${x.n}</i>` : ''}</span>
          <small>${x.c.owner ? `負責：${esc(sname(x.c.owner))}` : '沒有負責人'}</small></a></li>`).join('') || '<li class="empty">沒有對話。</li>'}</ul>
        <section class="ib-pane" aria-label="對話">${pane}</section></div></div>`;
  };

  /* ---------- 諮詢工作台 ---------- */
  V.consult = (id) => {
    const b = BK.booking(S.st, id);
    if (!b) return '<div class="wrap"><section class="head"><h1>找不到這筆預約</h1><p><a href="#today">回今日</a></p></section></div>';
    const c = BK.cust(S.st, b.customerId); const t = now();
    if (BK.logView(S.st, S.me, c.id, t)) save();
    const ctx = BK.ctx(S.st, c, b, t); const sc = BK.score(S.st, c, t);
    const withForm = S.st.bookings.filter((x) => x.customerId === c.id && x.form && x.form.doneAt).sort((x, y) => y.form.doneAt - x.form.doneAt)[0];
    const form = (b.form && b.form.answers) || (withForm && withForm.form.answers);
    const intakeB = b.intake ? b : S.st.bookings.filter((x) => x.customerId === c.id && x.intake).sort((x, y) => y.intake.at - x.intake.at)[0];
    const ms = S.st.meetings.filter((m) => m.customerId === c.id).sort((x, y) => y.at - x.at);
    const recent = BK.journey(S.st, c.id).filter((x) => !['msg', 'task'].includes(x.kind)).slice(-6).reverse();
    const done = !!b.result;
    return `<div class="wrap"><section class="head row"><div><a href="#today" class="back">← 回今日</a><h1>${esc(c.name)}｜${esc(short(b.serviceId))}</h1>
      <p>${BK.fmt(b.startAt)}・${esc(sname(b.staffId))}・${esc(c.brand || '品牌未填')} <span class="chips">${lineChip(c)}${formChip(b)}${statusChip(b)}</span></p></div>
      <div class="acts"><button class="ghost" data-act="cust" data-id="${c.id}">完整旅程</button>${b.status === 'booked' ? `<button data-act="noshow" data-id="${b.id}">沒出席</button>` : ''}</div></section>
    <div class="work">
      <section class="panel"><h2>客戶簡報</h2>
        <div class="dr-top"><div class="big"><b>${sc.n}</b><span>成交分數</span></div><ul class="why">${sc.why.slice(0, 5).map(([n, w]) => `<li><b>${n > 0 ? '+' : ''}${n}</b> ${esc(w)}</li>`).join('')}</ul></div>
        <dl class="facts"><div><dt>卡關</dt><dd>${esc(BK.problemName(c))}</dd></div><div><dt>年營業額</dt><dd>${esc(BK.revenueName(c.revenue))}</dd></div>${c.budget ? `<div><dt>投資意願</dt><dd>${esc(BK.budgetName(c.budget))}</dd></div>` : ''}<div><dt>身分</dt><dd>${esc(c.role || '—')}</dd></div><div><dt>來源</dt><dd>${esc(c.source || '—')}</dd></div></dl>
        ${c.quiz ? `<h3>創業卡關診斷</h3><dl class="sum">${c.quiz.answers.map((a) => `<div><dt>${esc(a.q)}</dt><dd>${esc(a.a)}</dd></div>`).join('')}</dl>` : ''}
        ${intakeB ? `<h3>預約問卷</h3>${answersHtml('book', intakeB.intake.answers)}` : ''}
        <h3>課前問卷</h3>${form ? answersHtml('pre', form) : '<p class="empty">還沒填。開場先問現況。</p>'}
        ${ms.length ? `<h3>上次會議重點</h3>${summaryHtml(ms[0].summary)}` : ''}
        <h3>最近的旅程</h3><ol class="tl small">${recent.map(journeyRow).join('')}</ol></section>
      <section class="panel"><h2>成交 SOP</h2><p class="mute">已經帶入 ${esc(c.name)} 的資料，照著問，或按複製貼到聊天。</p>
        ${S.st.scripts.map((s, i) => `<details class="sop"${i < 2 ? ' open' : ''}><summary>${esc(s.title)}</summary><ul>${s.lines.map((l) => { const x = BK.fill(l, ctx); return `<li><p>${esc(x)}</p>${cp(x)}</li>`; }).join('')}</ul></details>`).join('')}</section>
      <section class="panel"><h2>${done ? '補充紀錄' : '記錄這次諮詢'}</h2>
        <form data-form="consult" data-id="${b.id}" class="stackform">
          ${done ? `<p class="banner">結果已記錄：${esc(RESULT[b.result][0])}${b.reason ? `（${esc(b.reason)}）` : ''}${b.amount ? `，${BK.money(b.amount)}` : ''}</p>` : `
          <fieldset class="pick"><legend>結果</legend>${[['won', '成交'], ['thinking', '還在考慮'], ['lost', '還沒成交']].map(([v, l], i) => `<label><input type="radio" name="result" value="${v}"${i === 1 ? ' checked' : ''}><span>${l}</span></label>`).join('')}</fieldset>
          <label class="if-won">商品<select name="productId">${opts(S.st.settings.products.map((p) => [p.id, `${p.name}（${BK.money(p.price)}）`]), '')}</select></label>
          <label class="if-won">實收金額<input name="amount" inputmode="numeric" placeholder="不填就用定價"></label>
          <label class="if-lost">沒成交的原因<select name="reason">${opts(BK.REASONS.map((x) => [x, x]), '')}</select></label>`}
          <label>重點筆記<textarea name="note" rows="3" placeholder="客戶在意的事、答應他的事"></textarea></label>
          <label>逐字稿（可以會後再貼）<textarea name="text" rows="4" placeholder="客戶：……&#10;顧問：……"></textarea></label>
          <label>逐字稿來源<select name="source">${opts(['Google Meet', 'Zoom', '錄音筆', '貼上'].map((x) => [x, x]), 'Google Meet')}</select></label>
          <button class="primary">${done ? '存檔' : '完成諮詢'}</button></form>
        <p class="mute">完成後：成交會送歡迎訊息；還沒成交會排好隔天、第 3 天、第 7 天的 LINE；第 7 天交回成交師打電話。</p></section>
    </div></div>`;
  };

  /* ---------- 自動流程 ---------- */
  const ORDER = {
    booked: 0, form: 1, before: 2, attended: 3, noshow: 4, won: 5, lost: 6,
  };
  function sampleCtx(r) {
    const t = now();
    const b = S.st.bookings.find((x) => x.status === 'booked' && (!r || !r.services.length || r.services.includes(x.serviceId)) && x.startAt > t) || S.st.bookings[0];
    const c = b ? BK.cust(S.st, b.customerId) : S.st.customers[0];
    return c ? BK.ctx(S.st, c, b, t) : {};
  }
  const COND = { formMissing: '只在還沒填問卷時', unconfirmed: '只在還沒確認出席時' };
  V.flows = () => {
    const t = now();
    const up = BK.upcoming(S.st, t).filter((u) => u.at < t + 2 * DAY).slice(0, 10);
    const step = (r) => `<li class="rule${r.enabled ? '' : ' off'}"><div class="t"><b>${esc(BK.ruleWhen(r))}</b><span>${esc(BK.TO[r.to])}</span></div>
      <div class="m"><b>${esc(r.name)}</b> ${COND[r.cond] ? chip(COND[r.cond], 'warn') : ''}${r.confirm ? chip('附確認出席按鈕', 'info') : ''}${r.services.length ? chip(r.services.map(short).join('、')) : ''}<p>${hiVars(r.text.split('\n').slice(0, 2).join(' '))}</p></div>
      <div class="do"><label class="sw"><input type="checkbox" data-on="rule-on" data-id="${r.id}"${r.enabled ? ' checked' : ''}><span>${r.enabled ? '開' : '關'}</span></label><button class="sm" data-act="rule-edit" data-id="${r.id}">編輯</button></div></li>`;
    return `<div class="wrap"><section class="head"><h1>自動流程</h1><p>每一步什麼時候送、送給誰、說什麼都可以改。客戶綁定 LINE 後用 LINE 送；沒有 LINE 的人，系統開一件客服待辦，請客服用電話或 Email 通知。</p></section>
      ${routingPanel()}
      <div class="flows">${BK.FLOWS.map((f) => `<section class="panel flow"><header><div><h2>${esc(f.name)}</h2><p class="mute">${esc(f.desc)}</p></div>
        <div class="acts"><button class="sm" data-act="rule-new" data-flow="${f.id}">新增步驟</button><button class="sm ghost" data-act="flow-reset" data-flow="${f.id}">恢復預設</button></div></header>
        <ol class="steps">${S.st.rules.filter((r) => r.flow === f.id).sort((a, b) => (ORDER[a.when] - ORDER[b.when]) || (a.offset - b.offset)).map(step).join('') || '<li class="empty">這個流程沒有步驟。</li>'}</ol></section>`).join('')}</div>
      <section class="panel"><h2>接下來 48 小時會自動送出</h2>${upList(up)}</section></div>`;
  };
  function routingPanel() {
    const R = S.st.settings.routing; const staff = S.st.settings.staff.filter((x) => x.active !== false);
    const n = S.st.customers.filter((c) => !c.erased && BK.hotWhy(S.st, c).length).length;
    const h = BK.report(S.st, now(), 30).hot;
    return `<section class="panel"><div class="phead"><h2>名單自動分配</h2>${chip(R.on ? '開啟中' : '已關閉', R.on ? 'ok' : '')}</div>
      <p class="mute">客戶預約或填問卷後，符合條件的「高意願名單」自動派給成交師，開一件限時待辦，並用 LINE 通知他；超過時間還沒聯絡就通知老闆。傳 LINE 或寫備註就算聯絡過，待辦自動打勾。</p>
      <form data-form="routing" class="stackform">
        <label class="check"><input type="checkbox" name="on"${R.on ? ' checked' : ''}> 開啟自動分配</label>
        <div class="row2"><label>年營業額至少<select name="revenue">${opts([['', '不看營業額'], ...BK.REVENUE.map((x) => [x.id, x.name])], R.revenue)}</select></label>
          <label>投資意願至少<select name="budget">${opts([['', '不看投資意願'], ...BK.BUDGET.filter((x) => x.id !== 'bx').map((x) => [x.id, x.name])], R.budget)}</select></label>
          <label>兩個條件<select name="match">${opts([['any', '符合其中一個就算'], ['all', '兩個都要符合']], R.match)}</select></label></div>
        <div class="row2"><label>派給<select name="to">${opts(staff.filter((x) => x.role !== 'cs').map((x) => [x.id, `${x.name}（${ROLE[x.role]}）`]), R.to)}</select></label>
          <label>幾小時內要聯絡<input name="hours" type="number" min="1" max="72" value="${R.hours}"></label></div>
        <label class="check"><input type="checkbox" name="boss"${R.boss ? ' checked' : ''}> 有新的高意願名單時，也通知老闆</label>
        <fieldset class="pick"><legend>其他名單的 LINE 負責人</legend><label><input type="radio" name="rest" value="host"${R.rest !== 'round' ? ' checked' : ''}><span>約誰就由誰負責</span></label><label><input type="radio" name="rest" value="round"${R.rest === 'round' ? ' checked' : ''}><span>輪流分配</span></label></fieldset>
        <fieldset class="pick"><legend>輪流分配給（選「輪流分配」時才用到）</legend>${staff.map((x) => `<label><input type="checkbox" name="restTo" value="${x.id}"${R.restTo.includes(x.id) ? ' checked' : ''}><span>${esc(x.name)}</span></label>`).join('')}</fieldset>
        <p class="mute">照目前的條件，現有客戶裡有 ${n} 位算高意願。近 30 天派出 ${h.n} 位，${h.done ? `平均 ${h.avgMin} 分鐘聯絡，` : ''}${h.late} 位超過時間。改設定只影響之後的預約和問卷。</p>
        <button class="primary">儲存分配規則</button></form></section>`;
  }
  function ruleModal(r, flow) {
    const x = r || {
      id: '', flow, name: '', when: 'booked', offset: 0, to: 'customer', services: [], cond: '', text: '{姓名} 你好！', enabled: true,
    };
    const o = Math.abs(x.offset || 0);
    const unit = o && o % 1440 === 0 ? 1440 : o && o % 60 === 0 ? 60 : 1;
    modal(r ? `編輯：${x.name}` : '新增步驟', `<form data-form="rule" data-id="${esc(x.id)}" data-flow="${esc(x.flow)}" class="stackform">
      <label>步驟名稱<input name="name" value="${esc(x.name)}" required></label>
      <div class="row2"><label>什麼時候<select name="when">${opts(Object.entries(BK.WHEN), x.when)}</select></label>
        <label>差多久（開始前／之後）<span class="pair"><input name="n" type="number" min="0" value="${o / unit}" aria-label="數字"><select name="unit" aria-label="單位">${opts([[1, '分鐘'], [60, '小時'], [1440, '天']], unit)}</select></span></label></div>
      <div class="row2"><label>送給<select name="to">${opts(Object.entries(BK.TO), x.to)}</select></label>
        <label>條件<select name="cond">${opts([['', '每次都送'], ['formMissing', '只在還沒填課前問卷時'], ['unconfirmed', '只在客戶還沒確認出席時']], x.cond || '')}</select></label></div>
      <label class="check"><input type="checkbox" name="confirm"${x.confirm ? ' checked' : ''}> 訊息下面附「確認出席／我要改時間」按鈕（用在開始前的提醒，客戶一按系統就自動處理）</label>
      <fieldset class="pick"><legend>哪些服務（都不勾＝全部）</legend>${S.st.settings.services.map((s) => `<label><input type="checkbox" name="services" value="${s.id}"${x.services.includes(s.id) ? ' checked' : ''}><span>${esc(short(s.id))}</span></label>`).join('')}</fieldset>
      <label>訊息內容<textarea name="text" id="rule-text" rows="6" data-in="rule-prev">${esc(x.text)}</textarea></label>
      <p class="chips">${BK.VARS.map((v) => `<button type="button" class="ghost sm" data-act="ins" data-v="${v}">{${v}}</button>`).join('')}</p>
      <h3>預覽（用一位範例客戶帶入）</h3><div class="bub out" id="rule-prev"><p>${linkify(BK.fill(x.text, sampleCtx(x)))}</p></div>
      <div class="acts"><button class="primary">儲存</button>${r ? `<button type="button" class="ghost" data-act="rule-del" data-id="${x.id}">刪除這一步</button>` : ''}</div></form>`);
  }

  /* ---------- 問卷 ---------- */
  const FKIND = { book: '預約問卷（預約時填）', pre: '課前問卷（預約後填）' };
  const isChoice = (q) => q.type === 'single' || q.type === 'multi';
  const FM = () => S.st.forms[S.ui.fm.kind];
  const csvCell = (v) => { const t = String(v == null ? '' : v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const toCSV = (rows) => rows.map((r) => r.map(csvCell).join(',')).join('\n');
  V.forms = () => {
    const u = S.ui.fm; const f = FM(); const resp = BK.responses(S.st, u.kind);
    return `<div class="wrap"><section class="head"><h1>問卷</h1><p>預約問卷在客戶預約時一起填，課前問卷在預約後用 LINE 送連結。題目有「寫進客戶的…」的，答案會直接存到客戶資料，分眾和成交分數跟著更新，用來篩出有資源的客戶。</p></section>
      <div class="fmbar"><div class="segs" role="group" aria-label="哪一份問卷">${Object.entries(FKIND).map(([k, l]) => `<button class="seg${u.kind === k ? ' on' : ''}" data-act="fm-kind" data-id="${k}" aria-pressed="${u.kind === k}">${l}</button>`).join('')}</div>
        <div class="segs" role="group" aria-label="看什麼">${[['edit', '題目', f.questions.length], ['resp', '回覆', resp.length]].map(([k, l, n]) => `<button class="seg${u.tab === k ? ' on' : ''}" data-act="fm-tab" data-id="${k}" aria-pressed="${u.tab === k}">${l} <b>${n}</b></button>`).join('')}</div></div>
      ${u.tab === 'resp' ? formResp(u, f.questions, resp) : formEdit(u, f)}</div>`;
  };
  function formEdit(u, f) {
    const qs = f.questions; const n = qs.length;
    const card = (q, i) => `<li class="qcard" draggable="true" data-drag="q:${q.id}" data-drop="q:${q.id}">
      <header><span class="grip" aria-hidden="true">⠿</span><b class="qn">${i + 1}</b><h3>${esc(q.q)}${reqMark(q)}</h3><div class="acts">
        <button class="sm ghost" data-act="fq-move" data-i="${i}" data-d="-1" aria-label="往上"${i === 0 ? ' disabled' : ''}>↑</button>
        <button class="sm ghost" data-act="fq-move" data-i="${i}" data-d="1" aria-label="往下"${i === n - 1 ? ' disabled' : ''}>↓</button>
        <button class="sm ghost" data-act="fq-dup" data-id="${q.id}">複製</button><button class="sm" data-act="fq-edit" data-id="${q.id}">編輯</button></div></header>
      <p class="chips">${chip(BK.QTYPES[q.type])}${q.map ? chip(`寫進客戶的${BK.QMAP[q.map]}`, 'info') : ''}${q.services.length ? chip(`只在預約 ${q.services.map(short).join('、')} 時問`, 'warn') : ''}</p>
      ${isChoice(q) ? `<p class="qo-list">${BK.qOpts(q).map(esc).join('<i>／</i>')}</p>` : ''}</li>`;
    const svs = S.st.settings.services.filter((s) => u.kind === 'book' || s.form);
    const prev = BK.questions(S.st, u.kind, u.svc);
    return `<div class="cols">
      <section class="panel"><form data-form="fm-meta" class="stackform">
        <label>問卷名稱<input name="title" value="${esc(f.title)}" required maxlength="40"></label>
        <label>開頭說明（客戶會看到）<textarea name="intro" rows="2" maxlength="200">${esc(f.intro)}</textarea></label><button class="sm">儲存名稱和說明</button></form>
        <h2>題目</h2><p class="mute">拖曳或用箭頭調整順序。寫進年營業額、投資意願、卡關的題目，選項跟分眾、成交分數連在一起，所以固定不能改。</p>
        <ol class="qlist">${qs.map(card).join('')}</ol>
        <div class="acts"><button class="primary" data-act="fq-new">新增題目</button><button class="ghost" data-act="fm-reset">恢復預設</button></div></section>
      <section class="panel"><div class="phead"><h2>預覽：客戶看到的樣子</h2><select class="sm" data-on="fm-svc" aria-label="用哪個服務預覽">${opts([['', '全部題目'], ...svs.map((s) => [s.id, `預約 ${short(s.id)} 時`])], u.svc)}</select></div>
        <div class="qprev"><h3>${esc(f.title)}</h3>${f.intro ? `<p class="mute">${esc(f.intro)}</p>` : ''}<div class="stackform">${prev.map((q, i) => qField(q, '', i)).join('') || '<p class="empty">這個服務不會問任何題目。</p>'}</div></div></section></div>`;
  }
  function formResp(u, qs, resp) {
    if (!resp.length) return '<section class="panel"><p class="empty">還沒有人填這份問卷。</p></section>';
    const has = (r, id, v) => { const a = r.answers[id]; return Array.isArray(a) ? a.includes(v) : a === v; };
    const answered = (r, id) => BK.answerText(r.answers[id]) !== '';
    const cut = u.filter.indexOf('|'); const fq = cut > 0 ? u.filter.slice(0, cut) : ''; const fv = cut > 0 ? u.filter.slice(cut + 1) : '';
    const list = fq ? resp.filter((r) => has(r, fq, fv)) : resp;
    const choice = qs.filter(isChoice);
    const dist = choice.map((q) => {
      const base = resp.filter((r) => answered(r, q.id)).length;
      const rows = BK.qOpts(q).map((o) => {
        const n = resp.filter((r) => has(r, q.id, o)).length; const p = pct(base ? n / base : 0);
        return {
          name: o, n, label: `${n}（${p}）`, tip: `${o}：${n} 人，回答這題的 ${p}`,
        };
      });
      return `<section class="panel"><h3>${esc(q.q)}</h3><p class="mute">${base} 人回答${q.type === 'multi' ? '・可複選，加起來會超過 100%' : ''}</p>${bars(rows, q.q)}</section>`;
    }).join('');
    const csv = toCSV([['填寫時間', '姓名', '手機', 'Email', '服務', '預約時間', ...qs.map((q) => q.q)],
      ...list.map((r) => [BK.fmt(r.at), r.c.name, fmtPhone(r.c.phone || ''), r.c.email || '', svname(r.b.serviceId), BK.fmt(r.b.startAt), ...qs.map((q) => BK.answerText(r.answers[q.id]))])]);
    return `<div class="fmgrid">${dist}</div>
      <section class="panel"><div class="phead"><h2>${fq ? `篩選後 ${list.length} 份` : `全部 ${resp.length} 份`}</h2>
        <div class="acts"><select class="sm" data-on="fm-filter" aria-label="只看選了某個答案的人">${opts([['', '全部回覆'], ...choice.flatMap((q) => BK.qOpts(q).map((o) => [`${q.id}|${o}`, `${q.q}：${o}`]))], u.filter)}</select>${canExport() ? cp(csv, '複製成 CSV（貼到 Google 試算表）', `${FM().title}回覆 ${list.length} 份`, list.length) : '<span class="mute">匯出要老闆開權限（資安設定）</span>'}</div></div>
        <div class="tscroll"><table class="stack resp"><thead><tr><th>填寫時間</th><th>客戶</th><th>服務</th>${qs.map((q) => `<th>${esc(q.q)}</th>`).join('')}</tr></thead>
        <tbody>${list.slice(0, 200).map((r) => `<tr><td>${BK.fmt(r.at)}</td><td>${custLink(r.c)}</td><td>${esc(short(r.b.serviceId))}</td>${qs.map((q) => `<td>${esc(BK.answerText(r.answers[q.id]))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
        ${list.length > 200 ? `<p class="mute">只列出最新 200 份；CSV 有全部 ${list.length} 份。</p>` : ''}</section>`;
  }
  function qModal(q) {
    const qs = FM().questions;
    const x = q || {
      id: '', q: '', type: 'single', opts: [], required: false, map: '', services: [],
    };
    const used = qs.filter((y) => y.id !== x.id && y.map).map((y) => y.map);
    const lock = BK.LOCKED.includes(x.map);
    const svs = S.st.settings.services.filter((s) => S.ui.fm.kind === 'book' || s.form);
    modal(q ? `編輯第 ${qs.indexOf(q) + 1} 題` : '新增題目', `<form data-form="fq" data-id="${esc(x.id)}" id="fq" class="stackform">
      <label>題目<input name="q" value="${esc(x.q)}" required maxlength="120"></label>
      <div class="row2"><label>題型<select name="type" data-on="fq-sync"${lock ? ' disabled' : ''}>${opts(Object.entries(BK.QTYPES), lock ? 'single' : x.type)}</select></label>
        <label>答案寫進客戶的<select name="map" data-on="fq-sync">${opts(Object.entries(BK.QMAP).map(([k, v]) => [k, used.includes(k) ? `${v}（別題已用）` : v]), x.map)}</select></label></div>
      <p class="banner info" id="fq-lock"${lock ? '' : ' hidden'}>選項固定，跟分眾和成交分數連在一起：<b id="fq-lockopts">${esc(lock ? BK.qOpts(x).join('、') : '')}</b></p>
      <label id="fq-opts"${lock || !isChoice(x) ? ' hidden' : ''}>選項（一行一個，至少 2 個）<textarea name="opts" rows="5">${esc((x.opts || []).join('\n'))}</textarea></label>
      <label class="check"><input type="checkbox" name="required"${x.required ? ' checked' : ''}> 必填</label>
      <fieldset class="pick"><legend>只在預約這些服務時問（都不勾＝全部都問）</legend>${svs.map((s) => `<label><input type="checkbox" name="services" value="${s.id}"${x.services.includes(s.id) ? ' checked' : ''}><span>${esc(short(s.id))}</span></label>`).join('')}</fieldset>
      <div class="acts"><button class="primary">儲存</button>${q ? `<button type="button" class="ghost" data-act="fq-del" data-id="${x.id}">刪除這題</button>` : ''}</div></form>`);
  }

  /* ---------- 話術 ---------- */
  V.scripts = () => `<div class="wrap"><section class="head row"><div><h1>成交 SOP 話術</h1><p>成交師照著步驟走。拖曳或用箭頭調整順序；{姓名}、{卡關} 這些在諮詢工作台會自動換成客戶的資料。</p></div>
    <div class="acts"><button class="primary" data-act="script-new">新增步驟</button></div></section>
    <ol class="scripts">${S.st.scripts.map((s, i) => `<li class="script panel" draggable="true" data-drag="s:${s.id}" data-drop="s:${s.id}">
      <header><span class="grip" aria-hidden="true">⠿</span><h2>${esc(s.title)}</h2><div class="acts">
        <button class="sm ghost" data-act="script-move" data-i="${i}" data-d="-1" aria-label="往上"${i === 0 ? ' disabled' : ''}>↑</button>
        <button class="sm ghost" data-act="script-move" data-i="${i}" data-d="1" aria-label="往下"${i === S.st.scripts.length - 1 ? ' disabled' : ''}>↓</button>
        <button class="sm" data-act="script-edit" data-id="${s.id}">編輯</button></div></header>
      <ul>${s.lines.map((l) => `<li><p>${hiVars(l)}</p>${cp(l)}</li>`).join('')}</ul></li>`).join('')}</ol></div>`;
  function scriptModal(s) {
    const x = s || { id: '', title: '', lines: [] };
    modal(s ? `編輯：${x.title}` : '新增步驟', `<form data-form="script" data-id="${esc(x.id)}" class="stackform">
      <label>步驟名稱<input name="title" value="${esc(x.title)}" required></label>
      <label>話術（一行一句）<textarea name="lines" rows="8">${esc(x.lines.join('\n'))}</textarea></label>
      <p class="mute">可以用 {姓名}、{顧問}、{品牌}、{卡關}、{營業額}。</p>
      <div class="acts"><button class="primary">儲存</button>${s ? `<button type="button" class="ghost" data-act="script-del" data-id="${x.id}">刪除</button>` : ''}</div></form>`);
  }

  /* ---------- 匯入建檔 ---------- */
  V.import = () => {
    const m = S.ui.imp;
    const fields = BK.IMPORT[m.kind].fields;
    const mapping = m.headers.length ? `<h2>3. 確認欄位</h2><p class="mute">系統先猜好了，對錯了再改。沒對到的欄位會放進客戶的「其他欄位」，不會丟掉。</p>
      <table class="stack"><thead><tr><th>你的欄位</th><th>對到</th><th>第一列的內容</th></tr></thead><tbody>${m.headers.map((h, j) => `<tr><td><b>${esc(h)}</b></td><td><select data-on="imp-map" data-j="${j}" aria-label="${esc(h)} 對到">${opts([['', '放進其他欄位'], ...fields.map((f) => [f, BK.FIELD[f][0]])], m.map[j])}</select></td><td>${esc((m.rows[0] || [])[j] || '')}</td></tr>`).join('')}</tbody></table>
      <div class="acts"><button class="primary" data-act="imp-go">匯入 ${m.rows.length} 列</button></div>` : '';
    const rep = m.report ? `<div class="banner ok"><b>匯入完成：</b>新增 ${m.report.created} 位、合併 ${m.report.merged} 位${m.report.byName ? `（其中 ${m.report.byName} 位只靠姓名對上，請檢查）` : ''}、略過 ${m.report.skipped} 列。
      ${m.report.notes.length ? `<ul>${m.report.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''} <a href="#customers">到客戶列表看</a></div>` : '';
    return `<div class="wrap"><section class="head"><h1>匯入建檔</h1><p>把舊的名單、預約紀錄、Google 表單回覆、購買紀錄貼進來。LINE、手機或 Email 相同的人會合併成一筆，旅程接在一起。</p></section>
      <div class="cols">
        <section class="panel"><h2>1. 選資料種類</h2>
          <div class="segs" role="group" aria-label="資料種類">${Object.entries(BK.IMPORT).map(([k, v]) => `<button class="seg${m.kind === k ? ' on' : ''}" data-act="imp-kind" data-id="${k}" aria-pressed="${m.kind === k}">${esc(v.name)}</button>`).join('')}</div>
          <h2>2. 貼上或選檔案</h2><p class="mute">從 Excel、Google 試算表整個表格複製貼上，或另存成 CSV 再選檔案。第一列要是標題。</p>
          <textarea id="imp-text" data-in="imp-text" rows="7" placeholder="姓名,手機,Email,來源,年營業額…" aria-label="貼上資料">${esc(m.text)}</textarea>
          <div class="acts"><label class="btn ghost">選 CSV 檔<input type="file" accept=".csv,.tsv,.txt,text/csv" data-on="imp-file" class="vh"></label><button class="ghost" data-act="imp-sample">放入範例</button><button class="primary" data-act="imp-read">讀取</button></div>
          ${mapping}${rep}</section>
        <section class="panel"><h2>匯入會議逐字稿</h2><p class="mute">Google Meet、Zoom 的逐字稿或錄音轉文字，貼上就會整理出現況、卡關、顧慮、下一步，歸檔到客戶旅程。</p>
          <form data-form="meeting" class="stackform">
            <label>客戶<select name="cid" required>${opts([['', '選擇客戶'], ...S.st.customers.filter((c) => !c.erased).sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant')).map((c) => [c.id, `${c.name}${c.brand ? `（${c.brand}）` : ''}`])], '')}</select></label>
            <label>來源<select name="source">${opts(['Google Meet', 'Zoom', '錄音筆', '貼上'].map((x) => [x, x]), 'Google Meet')}</select></label>
            <label>逐字稿<textarea name="text" rows="9" data-in="tr" placeholder="客戶：目前一個月營收大概……&#10;顧問：……"></textarea></label>
            <div id="tr-prev" class="prev"><p class="mute">貼上後，這裡會即時顯示整理出的重點。</p></div>
            <button class="primary">歸檔</button></form></section>
      </div></div>`;
  };

  /* ---------- 報表 ---------- */
  function bars(rows, label) {
    const top = Math.max(1, ...rows.map((r) => r.n));
    return `<div class="bars" role="list" aria-label="${esc(label)}">${rows.map((r) => `<div class="barrow" role="listitem" title="${esc(r.tip || `${r.name}：${r.n}`)}"><span class="bl">${esc(r.name)}</span><span class="bt"><i style="width:${(r.n / top) * 100}%"></i></span><b>${esc(r.label || r.n)}</b></div>`).join('')}</div>`;
  }
  V.reports = () => {
    const days = S.ui.range; const r = BK.report(S.st, now(), days);
    const f = r.funnel;
    const R = [[7, '7 天'], [30, '30 天'], [90, '90 天'], [0, '全部']];
    const fun = f.map((x, i) => ({
      name: x.name, n: x.n, label: i ? `${x.n}（${pct(f[i - 1].n ? x.n / f[i - 1].n : 0)}）` : String(x.n), tip: i ? `${x.name}：${x.n} 位，上一步的 ${pct(f[i - 1].n ? x.n / f[i - 1].n : 0)}` : `${x.name}：${x.n} 位`,
    }));
    const tbl = (head, rows) => `<details class="tv"><summary>看表格</summary><table class="stack"><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></details>`;
    return `<div class="wrap"><section class="head row"><div><h1>${days ? `近 ${days} 天` : '到目前為止'}成交 ${r.deals} 筆，營收 ${BK.money(r.revenue)}</h1><p>名單到成交 ${pct(f[0].n ? f[4].n / f[0].n : 0)}；${f[0].n} 位新名單裡，${f[1].n} 位加了 LINE。</p></div>
      <div class="segs" role="group" aria-label="期間">${R.map(([k, l]) => `<button class="seg${days === k ? ' on' : ''}" data-act="range" data-id="${k}" aria-pressed="${days === k}">${l}</button>`).join('')}</div></section>
      ${tiles([['營收', BK.money(r.revenue), `${r.deals} 筆成交`], ['名單 → 成交', pct(f[0].n ? f[4].n / f[0].n : 0), `${f[4].n} / ${f[0].n} 位`], ['沒出席率', pct(r.noshow), '1 對 1 諮詢'], ['LINE 綁定率', pct(r.lineRate), '新名單裡加了 LINE 的'], ['自動送出', String(r.autoSent), '則 LINE 給客戶'], ['高意願名單', `${r.hot.n} 位`, r.hot.done ? `平均 ${r.hot.avgMin} 分鐘聯絡・${r.hot.late} 位超時` : '還沒有']])}
      <div class="cols">
        <section class="panel"><h2>成交漏斗</h2><p class="mute">括號是從上一步走到這一步的比例。</p>${bars(fun, '成交漏斗')}${tbl(['步驟', '人數'], f.map((x) => [x.name, x.n]))}</section>
        <section class="panel"><h2>名單來源</h2><p class="mute">每個來源帶進幾位名單、成交幾位。</p>${bars(r.bySource.map((x) => ({ name: x.name, n: x.leads, label: `${x.leads}（成交 ${x.won}）` })), '名單來源')}${tbl(['來源', '名單', '成交'], r.bySource.map((x) => [x.name, x.leads, x.won]))}</section>
      </div>
      <div class="cols">
        <section class="panel"><h2>顧問與成交師</h2><table class="stack"><thead><tr><th>人</th><th>預約</th><th>出席</th><th>成交</th><th>成交率</th><th>營收</th></tr></thead><tbody>${r.byStaff.map((x) => `<tr><td><b>${esc(x.name)}</b><small>${esc(x.title)}</small></td><td>${x.booked}</td><td>${x.attended}</td><td>${x.won}</td><td>${pct(x.rate)}</td><td>${BK.money(x.revenue)}</td></tr>`).join('') || '<tr><td colspan="6">這段期間沒有諮詢。</td></tr>'}</tbody></table></section>
        <section class="panel"><h2>還沒成交的原因</h2>${r.lost.length ? bars(r.lost.map((x) => ({ name: x.reason, n: x.n })), '還沒成交的原因') + tbl(['原因', '人數'], r.lost.map((x) => [x.reason, x.n])) : '<p class="empty">這段期間沒有記錄。</p>'}</section>
      </div></div>`;
  };

  /* ---------- 資安 ---------- */
  V.security = () => {
    const t = now(); const P = S.st.settings.privacy; const u = S.ui.au;
    const log = (S.st.audit || []).slice().reverse();
    const week = log.filter((a) => a.at >= t - 7 * DAY);
    const cnt = (k) => week.filter((a) => a.act === k).length;
    const alerts = BK.alerts(S.st, t);
    const list = log.filter((a) => (!u.by || a.by === u.by) && (!u.act || a.act === u.act));
    const roles = [['closer', '成交師'], ['consultant', '顧問'], ['cs', '客服']];
    const erased = S.st.customers.filter((c) => c.erased).sort((a, b) => b.erased.at - a.erased.at);
    const who = (a) => esc(sname(a.by) || a.by || '—');
    const csv = toCSV([['時間', '誰', '做了什麼', '客戶', '細節', '筆數'], ...list.map((a) => [BK.fmt(a.at), sname(a.by), BK.AUDIT[a.act], a.customerId ? (BK.cust(S.st, a.customerId) || {}).name || '' : '', a.text, a.n || ''])]);
    return `<div class="wrap"><section class="head"><h1>資安</h1><p>誰看了哪位客戶、誰看了完整電話、誰匯出或匯入名單、誰刪了個資，都會留下紀錄，而且復原也拿不掉。有遮蔽的身分要按「顯示」才看得到完整的手機和 Email。</p></section>
      ${tiles([['7 天查看客戶資料', String(cnt('view')), `${new Set(week.filter((a) => a.act === 'view').map((a) => a.customerId)).size} 位客戶`], ['看完整手機／Email', String(cnt('reveal')), '有遮蔽的身分按了顯示'], ['匯出', String(cnt('export')), '7 天內'], ['刪除個資', String(erased.length), '位（全部）']])}
      ${alerts.length ? `<section class="panel alert"><h2>要注意（過去 7 天）</h2><ul class="plain">${alerts.map((a) => `<li>${chip(a.kind === 'burst' ? '大量查看' : '下班時間', 'bad')} ${esc(a.text)} <button class="sm ghost" data-act="au-who" data-id="${esc(a.by)}">看他的紀錄</button></li>`).join('')}</ul></section>` : '<p class="banner ok">過去 7 天沒有異常的查看或匯出。</p>'}
      <div class="cols">
        <section class="panel"><h2>權限</h2><form data-form="privacy" class="stackform">
          <fieldset class="pick"><legend>這些身分看到遮住的手機和 Email（老闆一定看得到）</legend>${roles.map(([k, l]) => `<label><input type="checkbox" name="mask" value="${k}"${P.mask.includes(k) ? ' checked' : ''}><span>${l}</span></label>`).join('')}</fieldset>
          <fieldset class="pick"><legend>這些身分可以匯出名單、問卷回覆（老闆一定可以）</legend>${roles.map(([k, l]) => `<label><input type="checkbox" name="export" value="${k}"${P.export.includes(k) ? ' checked' : ''}><span>${l}</span></label>`).join('')}</fieldset>
          <label>1 小時內看超過幾位客戶就提醒<input name="burst" type="number" min="5" max="500" value="${P.burst || 20}"></label>
          <p class="mute">另外，晚上 11 點到早上 7 點查看或匯出客戶資料也會提醒。</p>
          <button class="primary">儲存</button></form></section>
        <section class="panel"><h2>已刪除個資的客戶</h2><p class="mute">客戶要求刪除個資時，老闆在客戶資料按「刪除個資」：姓名、手機、Email、LINE、問卷、會議紀錄、對話內容都清掉，成交金額和來源留給報表。</p>
          ${erased.length ? `<table class="stack"><thead><tr><th>時間</th><th>誰刪的</th><th>原因</th><th>留下的</th></tr></thead><tbody>${erased.map((c) => `<tr><td>${BK.fmt(c.erased.at)}</td><td>${esc(sname(c.erased.by))}</td><td>${esc(c.erased.reason)}</td><td>${esc(c.name)}</td></tr>`).join('')}</tbody></table>` : '<p class="empty">還沒有。</p>'}</section>
      </div>
      <section class="panel"><div class="phead"><h2>操作紀錄 <small class="mute">${list.length} 筆</small></h2><div class="acts">
        <select class="sm" data-on="au-by" aria-label="誰">${opts([['', '所有人'], ...S.st.settings.staff.map((x) => [x.id, x.name])], u.by)}</select>
        <select class="sm" data-on="au-act" aria-label="做了什麼">${opts([['', '所有操作'], ...Object.entries(BK.AUDIT)], u.act)}</select>
        ${cp(csv, '複製成 CSV', '操作紀錄', list.length)}</div></div>
        <div class="tscroll"><table class="stack audit"><thead><tr><th>時間</th><th>誰</th><th>做了什麼</th><th>客戶</th><th>細節</th></tr></thead><tbody>
        ${list.slice(0, u.n).map((a) => { const c = a.customerId && BK.cust(S.st, a.customerId); return `<tr><td>${BK.fmt(a.at)}</td><td>${who(a)}</td><td>${['export', 'erase', 'reveal'].includes(a.act) ? chip(BK.AUDIT[a.act], a.act === 'erase' ? 'bad' : 'warn') : esc(BK.AUDIT[a.act] || a.act)}</td><td>${c ? custLink(c) : ''}</td><td>${esc(a.text)}${a.n ? `（${a.n}）` : ''}</td></tr>`; }).join('') || '<tr><td colspan="5">沒有紀錄。</td></tr>'}</tbody></table></div>
        ${list.length > u.n ? `<div class="acts more"><button class="ghost" data-act="au-more">顯示更多（還有 ${list.length - u.n} 筆）</button><span class="mute">CSV 有全部 ${list.length} 筆。</span></div>` : ''}</section></div>`;
  };

  /* ---------- 設定 ---------- */
  const WD = ['日', '一', '二', '三', '四', '五', '六'];
  V.setup = () => {
    const s = S.st.settings;
    const svcRows = s.services.map((x, i) => `<tr><td><input name="s${i}-name" value="${esc(x.name)}" aria-label="名稱"></td><td><input name="s${i}-minutes" type="number" min="15" step="15" value="${x.minutes}" aria-label="分鐘"></td><td><input name="s${i}-price" type="number" min="0" value="${x.price}" aria-label="價格"></td><td><input name="s${i}-cap" type="number" min="1" value="${x.cap}" aria-label="名額"></td><td><label class="check"><input type="checkbox" name="s${i}-form"${x.form ? ' checked' : ''}> 要</label></td></tr>`).join('');
    const staffRows = s.staff.map((x, i) => `<tr><td><input name="p${i}-name" value="${esc(x.name)}" aria-label="名字"></td><td><input name="p${i}-title" value="${esc(x.title)}" aria-label="職稱"></td><td><select name="p${i}-role" aria-label="權限">${opts(Object.entries(ROLE), x.role)}</select></td>
      <td>${s.services.map((v) => `<label class="check"><input type="checkbox" name="p${i}-svc" value="${v.id}"${x.services.includes(v.id) ? ' checked' : ''}> ${esc(short(v.id))}</label>`).join(' ')}</td><td><input name="p${i}-uid" value="${esc(x.lineUid || '')}" placeholder="U…" aria-label="LINE UID"></td></tr>`).join('');
    const prodRows = [...s.products, { id: '', name: '', price: '' }].map((x, i) => `<tr><td><input name="g${i}-name" value="${esc(x.name)}" placeholder="${x.id ? '' : '新增商品'}" aria-label="商品名稱"><input type="hidden" name="g${i}-id" value="${esc(x.id)}"></td><td><input name="g${i}-price" type="number" min="0" value="${esc(x.price)}" aria-label="價格"></td></tr>`).join('');
    return `<div class="wrap"><section class="head"><h1>設定</h1><p>改完按各區的「儲存」。試用版的資料只存在這個瀏覽器。</p></section>
      <div class="cols">
        <section class="panel"><h2>基本資料</h2><form data-form="set-basic" class="stackform">
          <label>品牌名稱<input name="brand" value="${esc(s.brand)}"></label>
          <label>LINE 官方帳號 ID<input name="oaId" value="${esc(s.oaId)}" placeholder="@123abcde"></label>
          <label>會議連結（Google Meet、Zoom）<input name="meetUrl" value="${esc(s.meetUrl)}"></label><button class="primary">儲存</button></form></section>
        <section class="panel"><h2>可預約時段</h2><form data-form="set-hours" class="stackform">
          <fieldset class="pick"><legend>開放的日子</legend>${WD.map((d, i) => `<label><input type="checkbox" name="day" value="${i}"${s.hours.days.includes(i) ? ' checked' : ''}><span>${d}</span></label>`).join('')}</fieldset>
          <label>1 對 1 時段<input name="slots" value="${esc(s.hours.slots.join(', '))}"></label>
          <label>說明會場次<input name="seminar" value="${esc(s.hours.seminar.map(([w, t]) => `${WD[w]} ${t}`).join(', '))}" placeholder="三 19:30, 六 14:00"></label><button class="primary">儲存</button></form></section>
      </div>
      <section class="panel"><h2>服務項目</h2><form data-form="set-svc"><div class="scroll"><table><thead><tr><th>名稱</th><th>分鐘</th><th>價格</th><th>名額</th><th>課前問卷</th></tr></thead><tbody>${svcRows}</tbody></table></div><button class="primary">儲存</button></form></section>
      <section class="panel"><h2>團隊與權限</h2><p class="mute">老闆看全部（含營收）；成交師看自己的預約、看板和話術；顧問看自己的預約；客服看全部預約、待辦、問卷和匯入。誰的電話要遮住、誰能匯出，在「資安」設定。填了 LINE UID 的人，通知會直接傳到他的 LINE。</p>
        <form data-form="set-staff"><div class="scroll"><table><thead><tr><th>名字</th><th>職稱</th><th>權限</th><th>負責的服務</th><th>LINE UID</th></tr></thead><tbody>${staffRows}</tbody></table></div><button class="primary">儲存</button></form></section>
      <section class="panel"><h2>商品</h2><form data-form="set-prod"><table class="narrow"><thead><tr><th>名稱</th><th>定價</th></tr></thead><tbody>${prodRows}</tbody></table><button class="primary">儲存</button></form></section>
      <div class="cols">
        <section class="panel"><h2>資料</h2><p class="mute">試用版的資料只在這個瀏覽器。要搬到別台電腦，先複製全部資料，再到那邊貼上還原。</p>
          <div class="acts"><button data-act="export">複製全部資料（JSON）</button><button class="ghost" data-act="reseed">重新產生範例資料</button><button class="ghost" data-act="wipe">清空客戶資料</button></div>
          <form data-form="restore" class="stackform"><label>貼上資料還原<textarea name="json" rows="3" placeholder="{&quot;v&quot;:1,…}"></textarea></label><button>還原</button></form></section>
        <section class="panel"><h2>LINE 串接（給工程師）</h2><ol class="plain">
          <li>LINE Developers 開 Messaging API channel，Webhook 指到伺服器的 <code>/booking-os/api/line</code>，用 Channel secret 驗證 <code>x-line-signature</code>。</li>
          <li>客戶傳來的文字都交給 <code>BK.receive()</code>：有 6 碼預約碼就綁定 LINE UID；「確認出席」自動確認；「我要改時間」自動回改約連結；其他的進 LINE 收件匣。加好友 → <code>BK.follow()</code>；封鎖 → <code>BK.unfollow()</code>。</li>
          <li>每 5 分鐘跑一次 <code>BK.tick()</code>，把 <code>status: queued</code> 的訊息用 Push API 送出；有 <code>quick</code> 的訊息用 Quick Reply 按鈕送。</li>
          <li>客戶改約、取消的頁面是 <code>#my-預約碼</code>，開始前 3 小時鎖住（<code>BK.LOCK</code>）。</li>
          <li>之後可以改成 LIFF 預約頁：打開就拿到 UID，客戶不用傳預約碼。</li></ol></section>
      </div></div>`;
  };

  /* ---------- 客戶看到的：預約頁 ---------- */
  V.book = () => {
    const p = S.ui.pb; const s = S.st.settings;
    if (p.done) return bookDone();
    const sv = BK.svc(S.st, p.serviceId) || s.services[0];
    const days = BK.slots(S.st, sv.id, p.staffId, now(), 12).filter((d) => d.times.length);
    const day = days.find((d) => d.day === p.day) || days[0];
    const res = p.problem ? BK.resources(p.problem) : [];
    const hosts = BK.hosts(S.st, sv.id);
    const bf = S.st.forms.book; const bq = BK.questions(S.st, 'book', sv.id);
    const pre = (q) => (q.map === 'problem' && p.problem ? BK.problemName({ problem: p.problem }) : '');
    return `<section class="hero"><div class="wrap"><p class="kicker">${esc(s.brand)}・免費創業診斷</p><h1>你的創業卡在哪裡？</h1>
      <p>選一個最像你的狀況，先看免費的學習資源；想直接聊，就預約 60 分鐘的 EVE 1 對 1 諮詢。</p>
      <div class="probs" role="group" aria-label="卡關">${BK.PROBLEMS.map((x) => `<button class="prob${p.problem === x.id ? ' on' : ''}" data-act="pb-prob" data-id="${x.id}" aria-pressed="${p.problem === x.id}">${esc(x.name)}</button>`).join('')}</div>
      <p class="hero-act">${p.quiz ? `已帶入你的診斷結果：最卡「${esc(BK.problemName({ problem: p.problem }))}」，顧問會先看過你的回答。<a href="#quiz">重新診斷</a>` : '<a class="btn" href="#quiz">不確定卡在哪？做 1 分鐘診斷</a>'}</p></div></section>
    ${res.length ? `<section class="wrap res"><h2>先看這幾個：「${esc(BK.PROBLEMS.find((x) => x.id === p.problem).name)}」</h2><div class="rescards">${res.map((r) => `<article><span>${esc(r.type)}・${r.mins} 分鐘</span><b>${esc(r.title)}</b></article>`).join('')}</div>
      <p class="mute">學習資源是示意，正式版會連到課程平台。</p><button class="primary" data-act="pb-go">看完還是卡？預約 EVE 1 對 1</button></section>` : ''}
    <section class="wrap pbk" id="pb-form"><h2>預約時間</h2>
      <div class="step"><h3>想預約什麼</h3><div class="opts">${s.services.map((x) => `<button class="opt${x.id === sv.id ? ' on' : ''}" data-act="pb-svc" data-id="${x.id}" aria-pressed="${x.id === sv.id}"><b>${esc(x.name)}</b><span>${x.minutes} 分鐘・${x.price ? BK.money(x.price) : '免費'}${x.id === 'coach' ? '・學員專屬' : ''}</span><small>${esc(x.desc || '')}</small></button>`).join('')}</div></div>
      ${hosts.length > 1 ? `<div class="step"><h3>顧問</h3><div class="chips">${[['', '不指定，最快的時間'], ...hosts.map((h) => [h.id, `${h.name}（${h.title}）`])].map(([id, l]) => `<button class="seg${p.staffId === id ? ' on' : ''}" data-act="pb-staff" data-id="${id}" aria-pressed="${p.staffId === id}">${esc(l)}</button>`).join('')}</div></div>` : ''}
      <div class="step"><h3>日期</h3>${days.length ? `<div class="days scroll">${days.map((d) => `<button class="day${day && d.day === day.day ? ' on' : ''}" data-act="pb-day" data-id="${d.day}" aria-pressed="${day && d.day === day.day}"><b>${esc(d.label)}</b><span>${d.times.length} 個時段</span></button>`).join('')}</div>` : '<p class="empty">最近沒有空的時段，請換一位顧問或服務。</p>'}</div>
      ${day ? `<div class="step"><h3>時間</h3><div class="chips">${day.times.map((x) => `<button class="seg${p.at === x.at ? ' on' : ''}" data-act="pb-time" data-at="${x.at}" aria-pressed="${p.at === x.at}">${x.t}${sv.cap > 1 ? `<small>剩 ${x.left} 位</small>` : ''}</button>`).join('')}</div></div>` : ''}
      <form data-form="pb" class="step stackform"><h3>你的資料</h3>
        <div class="row2"><label>姓名<input name="name" autocomplete="name" required></label><label>手機<input name="phone" type="tel" autocomplete="tel" placeholder="0912-345-678" required></label></div>
        <div class="row2"><label>Email（選填）<input name="email" type="email" autocomplete="email"></label>${bq.some((q) => q.map === 'brand') ? '' : '<label>品牌或公司（選填）<input name="brand"></label>'}</div>
        <label>從哪裡知道我們<select name="source">${opts(BK.SOURCES.filter((x) => x !== '匯入').map((x) => [x, x]), 'IG 廣告')}</select></label>
        ${bq.length ? `<fieldset class="qs"><legend>${esc(bf.title)}</legend>${bf.intro ? `<p class="mute">${esc(bf.intro)}</p>` : ''}${bq.map((q, i) => qField(q, pre(q), i)).join('')}</fieldset>` : ''}
        <button class="primary big"${p.at ? '' : ' disabled'}>${p.at ? `確認預約 ${BK.fmt(p.at)}` : '請先選時間'}</button>
        <p class="mute">送出代表同意我們用 LINE、電話或 Email 通知你預約相關的事。</p></form></section>`;
  };
  function bookDone() {
    const b = BK.booking(S.st, S.ui.pb.done);
    if (!b) { S.ui.pb.done = ''; return V.book(); }
    const c = BK.cust(S.st, b.customerId); const s = S.st.settings;
    const sv = BK.svc(S.st, b.serviceId);
    return `<section class="hero done"><div class="wrap"><p class="kicker">預約成功</p><h1>${esc(c.name)}，我們 ${BK.fmt(b.startAt)} 見！</h1><p>${esc(sv.name)}・${esc(sname(b.staffId))}</p></div></section>
    <section class="wrap pbk"><div class="cols">
      <div class="panel"><h2>最後一步：加入 LINE 收通知</h2><p>把預約碼傳給我們的 LINE 官方帳號，確認、提醒和會議連結都會在 LINE 通知你。</p>
        <p class="code" aria-label="預約碼">${esc(b.code)}</p>
        ${s.oaId && !c.lineUid ? `<p><a class="btn primary big" href="https://line.me/R/oaMessage/${encodeURIComponent(s.oaId)}/?${encodeURIComponent(`預約碼 ${b.code}`)}" target="_blank" rel="noopener">打開 LINE 傳送預約碼</a></p>` : ''}
        ${c.lineUid ? '<p class="banner ok">LINE 綁定好了，之後的通知都會在 LINE 收到。</p>' : `${s.oaId ? '' : '<p class="banner">LINE 官方帳號還沒設定。後台「設定」填好之後，上面會變成一鍵打開 LINE 的按鈕。</p>'}<button class="ghost" data-act="pb-sim">試用：模擬在 LINE 傳出預約碼</button>`}
        ${sv.form ? `<p><a class="btn" href="#form-${b.code}">先填課前問卷（3 分鐘）</a></p>` : ''}
        <p><a class="btn ghost" href="#my-${b.code}">查看、改時間或取消這個預約</a></p>
        <p><button class="ghost sm" data-act="pb-again">再預約一個時段</button></p></div>
      <div><div class="phone" aria-label="LINE 畫面示意"><header>${esc(s.brand)}</header>${chatHtml(c, true, c.lineUid ? (c.boundAt || 0) - MIN : Infinity)}</div>
        ${c.lineUid ? '<p class="mute ph-note">試用：回後台按「+1 天」，前一天的提醒會附「確認出席／我要改時間」按鈕，在這裡可以直接按。</p>' : ''}</div></div></section>`;
  }
  V.form = (code) => {
    const b = BK.byCode(S.st, code);
    if (!b) return '<section class="hero"><div class="wrap"><h1>找不到這筆預約</h1><p>連結可能打錯了，或預約已經取消。</p><p><a class="btn" href="#book">重新預約</a></p></div></section>';
    const c = BK.cust(S.st, b.customerId);
    if (S.ui.formDone === b.code) return `<section class="hero done"><div class="wrap"><p class="kicker">已送出</p><h1>謝謝 ${esc(c.name)}！</h1><p>顧問會在 ${BK.fmt(b.startAt)} 之前先看過你的回答。要修改的話，再打開這個連結就可以。</p><p><button class="btn" data-act="form-again">修改回答</button></p></div></section>`;
    const pf = S.st.forms.pre; const qs = BK.questions(S.st, 'pre', b.serviceId);
    // 已經知道的先帶入（預約問卷填過的營業額、品牌…）
    const known = {
      brand: c.brand, revenue: c.revenue ? BK.revenueName(c.revenue) : '', budget: BK.budgetName(c.budget), problem: c.problem ? BK.problemName(c) : '', role: c.role, industry: c.industry, goal: b.goal,
    };
    const a = (b.form && b.form.answers) || Object.fromEntries(qs.filter((q) => q.map && known[q.map]).map((q) => [q.id, known[q.map]]));
    return `<section class="hero"><div class="wrap"><p class="kicker">${esc(pf.title)}</p><h1>${esc(c.name)} 你好！</h1><p>${esc(svname(b.serviceId))}・${BK.fmt(b.startAt)}・${esc(sname(b.staffId))}。${esc(pf.intro)}</p></div></section>
      <section class="wrap pbk narrow"><form data-form="pre" data-code="${b.code}" class="stackform">${qs.map((q, i) => qField(q, a[q.id], i)).join('')}<button class="primary big">送出</button></form></section>`;
  };

  /* ---------- 客戶看到的：我的預約（確認出席、自己改約、取消） ---------- */
  V.my = (code) => {
    const b = BK.byCode(S.st, code);
    if (!b) return '<section class="hero"><div class="wrap"><h1>找不到這個預約</h1><p>連結可能打錯了。</p><p><a class="btn" href="#book">重新預約</a></p></div></section>';
    const c = BK.cust(S.st, b.customerId); const sv = BK.svc(S.st, b.serviceId); const t = now();
    const head = (h, done) => `<section class="hero${done ? ' done' : ''}"><div class="wrap"><p class="kicker">我的預約・${esc(b.code)}</p><h1>${h}</h1><p>${esc(sv.name)}・${BK.fmt(b.startAt)}・${esc(sname(b.staffId))}</p></div></section>`;
    const again = '<section class="wrap pbk narrow"><p>想再找時間聊，隨時可以重新預約。</p><p><a class="btn primary big" href="#book">重新預約</a></p></section>';
    if (b.status === 'cancelled') return head('這個預約已經取消了') + again;
    if (b.status !== 'booked' || b.startAt < t) return head('這個預約已經結束了') + again;
    const locked = b.startAt - t < BK.LOCK;
    const sel = S.ui.my.code === b.code ? S.ui.my.at : 0;
    const days = locked ? [] : BK.slots(S.st, b.serviceId, b.staffId, t, 6).map((d) => ({ ...d, times: d.times.filter((x) => x.at !== b.startAt) })).filter((d) => d.times.length);
    const form = sv.form ? (b.form && b.form.doneAt ? `<p>課前問卷已經填好了。<a href="#form-${b.code}">修改回答</a></p>` : `<p><a class="btn" href="#form-${b.code}">先填課前問卷（3 分鐘）</a></p>`) : '';
    return `${head(`${esc(c.name)}，${esc(when(b.startAt))} 見`, b.confirmedAt)}<section class="wrap pbk narrow">
      <div class="panel"><h2>會準時出席嗎？</h2>${b.confirmedAt ? '<p class="banner ok">已確認出席，謝謝！開始前 1 小時會再用 LINE 提醒你。</p>' : `<p>按一下讓顧問知道你會到。</p><p><button class="primary big" data-act="my-confirm" data-code="${b.code}">我會出席</button></p>`}${form}</div>
      ${locked ? '<p class="banner">開始前 3 小時內不能線上改時間或取消，請直接在 LINE 告訴我們，顧問會馬上跟你聯絡。</p>' : `
      <div class="panel"><h2>改時間</h2><p class="mute">選一個新的時間，按「改到這個時間」就完成，不用等客服回覆。</p>
        ${days.map((d) => `<div class="myday"><h3>${esc(d.label)}</h3><div class="chips">${d.times.map((x) => `<button class="seg${sel === x.at ? ' on' : ''}" data-act="my-pick" data-code="${b.code}" data-at="${x.at}" aria-pressed="${sel === x.at}">${x.t}</button>`).join('')}</div></div>`).join('') || '<p class="empty">最近沒有其他空的時段，請在 LINE 告訴我們。</p>'}
        <p class="myact"><button class="primary" data-act="my-move" data-code="${b.code}"${sel ? '' : ' disabled'}>${sel ? `改到 ${BK.fmt(sel)}` : '請先選時間'}</button></p></div>
      <details class="panel cancelbox"><summary>沒辦法來了？取消預約</summary>
        <label>原因（選填）<select id="my-reason">${opts([['', '不想說'], ...['時間不方便', '問題已經解決了', '想先看免費資源', '費用考量', '其他'].map((x) => [x, x])], '')}</select></label>
        <p><button class="ghost" data-act="my-cancel" data-code="${b.code}">取消這個預約</button></p></details>`}</section>`;
  };

  /* ---------- 客戶看到的：創業卡關診斷 ---------- */
  V.quiz = () => {
    const q = S.ui.qz; const n = BK.QUIZ.length;
    if (q.i < n) {
      const x = BK.QUIZ[q.i];
      return `<section class="hero quiz"><div class="wrap"><p class="kicker">創業卡關診斷・第 ${q.i + 1} / ${n} 題</p>
        <div class="prog" role="progressbar" aria-label="進度" aria-valuemin="0" aria-valuemax="${n}" aria-valuenow="${q.i}"><i style="width:${(q.i / n) * 100}%"></i></div>
        <h1>${esc(x.q)}</h1>
        <div class="qopts" role="group" aria-label="選項">${x.opts.map(([l], j) => `<button class="qo${q.ans[q.i] === j ? ' on' : ''}" data-act="qz-pick" data-j="${j}">${esc(l)}</button>`).join('')}</div>
        ${q.i ? '<button class="ghost light sm" data-act="qz-back">← 上一題</button>' : '<p>5 題、大約 1 分鐘。做完會告訴你最卡的地方，和接下來可以先看什麼。</p>'}</div></section>`;
    }
    const r = BK.diagnose(q.ans);
    const p = BK.PROBLEMS.find((x) => x.id === r.problem) || BK.PROBLEMS[0];
    return `<section class="hero done"><div class="wrap"><p class="kicker">診斷結果</p><h1>你現在最卡的是「${esc(p.name)}」</h1><p>${esc(p.advice)}</p></div></section>
      <section class="wrap pbk"><div class="cols">
        <div class="panel"><h2>六個方向的分數</h2><p class="mute">分數越高，你的回答越常指向這個問題。</p>
          ${bars(r.scores.slice().sort((a, b) => b.n - a.n).map((x) => ({ name: x.name, n: x.n, label: `${x.n} 分` })), '卡關分數')}
          <details class="tv"><summary>看你的回答</summary><dl class="sum">${r.answers.map((a) => `<div><dt>${esc(a.q)}</dt><dd>${esc(a.a)}</dd></div>`).join('')}</dl></details></div>
        <div class="panel"><h2>先看這幾個</h2><div class="rescards one">${BK.resources(p.id).map((x) => `<article><span>${esc(x.type)}・${x.mins} 分鐘</span><b>${esc(x.title)}</b></article>`).join('')}</div>
          <p>想有人陪你一起拆解？預約 60 分鐘的 EVE 1 對 1，顧問會先看過你的診斷結果。</p>
          <div class="acts"><button class="primary big" data-act="qz-book">預約 EVE 1 對 1</button><button class="ghost" data-act="qz-restart">重新做一次</button></div></div>
      </div></section>`;
  };

  /* ---------- 投影（陪跑當天） ---------- */
  function renderPresent() {
    const el = $('#present'); const p = S.ui.present;
    if (!p) { el.hidden = true; el.innerHTML = ''; return; }
    const bs = p.ids.map((id) => BK.booking(S.st, id)).filter(Boolean);
    const b0 = bs[0];
    if (!b0) { S.ui.present = null; renderPresent(); return; }
    const slides = [`<h2>${esc(short(b0.serviceId))}${b0.group ? `・${esc(b0.group)}` : ''}</h2><p class="lead">${BK.fmt(b0.startAt)}・${esc(sname(b0.staffId))}</p><ul class="who">${bs.map((b) => { const c = BK.cust(S.st, b.customerId); return `<li><b>${esc(c.name)}</b>${esc(c.brand || '')} ${formChip(b)}</li>`; }).join('')}</ul>`,
      ...bs.map((b) => {
        const c = BK.cust(S.st, b.customerId); const a = (b.form && b.form.answers) || {};
        return `<h2>${esc(c.name)}<small>${esc(a.brand || c.brand || '')}</small></h2>${b.form ? `<dl class="pv">
          ${[['階段', a.phase], ['年營業額', a.revenue], ['團隊', a.team && `${a.team} 人`]].filter(([, v]) => v).map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
          <div class="pv-big"><div><dt>目前最大的卡關</dt><dd>${esc(a.pain || '—')}</dd></div><div><dt>這次最想解決的一件事</dt><dd>${esc(a.goal || '—')}</dd></div></div>${a.link ? `<p class="lead">資料：${linkify(a.link)}</p>` : ''}`
    : `<p class="lead">還沒填課前表單。</p><p>先口頭問：卡關「${esc(BK.problemName(c))}」、年營業額「${esc(BK.revenueName(c.revenue))}」。</p>`}`;
      })];
    p.i = Math.max(0, Math.min(slides.length - 1, p.i));
    el.innerHTML = `<div class="pv-wrap" role="dialog" aria-modal="true" aria-label="投影"><header><span>${p.i + 1} / ${slides.length}</span><span><button class="ghost light sm" data-act="pv-full">全螢幕</button><button class="ghost light sm" data-act="pv-close">關閉（Esc）</button></span></header>
      <div class="slide">${slides[p.i]}</div><footer><button class="light" data-act="pv-go" data-d="-1"${p.i === 0 ? ' disabled' : ''}>← 上一位</button><button class="light" data-act="pv-go" data-d="1"${p.i === slides.length - 1 ? ' disabled' : ''}>下一位 →</button></footer></div>`;
    el.hidden = false;
  }

  /* ---------- 新增預約（後台代約）、改約、結果 ---------- */
  function staffBookModal() {
    const x = S.ui.sb;
    const sv = BK.svc(S.st, x.serviceId) || S.st.settings.services[0];
    const days = BK.slots(S.st, sv.id, x.staffId, now(), 21).filter((d) => d.times.length);
    const hosts = BK.hosts(S.st, sv.id);
    const has = x.at && days.some((d) => d.times.some((t) => t.at === x.at));
    modal(x.cId ? `幫 ${x.name} 預約` : '新增預約', `<form data-form="sb" class="stackform">
      ${x.at && !has ? `<p class="banner">${BK.fmt(x.at)} ${x.staffId ? `${esc(sname(x.staffId))}` : '顧問'}沒空或不開放這個服務，請選別的時間。</p>` : ''}
      <div class="row2"><label>姓名<input name="name" value="${esc(x.name)}" required></label><label>手機<input name="phone" type="tel" value="${esc(fmtPhone(x.phone))}"></label></div>
      <div class="row2"><label>服務<select name="serviceId" data-on="sb-refresh">${opts(S.st.settings.services.map((s) => [s.id, s.name]), sv.id)}</select></label>
        <label>顧問<select name="staffId" data-on="sb-refresh">${opts([['', '不指定'], ...hosts.map((h) => [h.id, h.name])], x.staffId)}</select></label></div>
      <label>時間<select name="at" required>${days.map((d) => `<optgroup label="${esc(d.label)}">${d.times.map((t) => `<option value="${t.at}"${t.at === x.at ? ' selected' : ''}>${esc(d.label)} ${t.t}${sv.cap > 1 ? `（剩 ${t.left} 位）` : ''}</option>`).join('')}</optgroup>`).join('') || '<option value="">最近沒有空檔</option>'}</select></label>
      ${x.cId ? '' : `<label>來源<select name="source">${opts(BK.SOURCES.filter((s) => s !== '匯入').map((s) => [s, s]), '官網')}</select></label>`}
      <p class="mute">預約好之後，有 LINE 的客戶會自動收到確認；沒有 LINE 的，客服會收到一件待辦。</p><button class="primary">預約</button></form>`);
  }
  function reschedModal(b) {
    const days = BK.slots(S.st, b.serviceId, b.staffId, now(), 14).map((d) => ({ ...d, times: d.times.filter((t) => t.at !== b.startAt) })).filter((d) => d.times.length);
    const c = BK.cust(S.st, b.customerId);
    modal(`${c.name}：${short(b.serviceId)}`, `<form data-form="resched" data-id="${b.id}" class="stackform"><p>現在：${BK.fmt(b.startAt)}・${esc(sname(b.staffId))} <span class="chips">${lineChip(c)}${formChip(b)}${confirmChip(b)}</span></p>
      <label>改到<select name="at" required>${days.map((d) => `<optgroup label="${esc(d.label)}">${d.times.map((t) => `<option value="${t.at}">${esc(d.label)} ${t.t}</option>`).join('')}</optgroup>`).join('')}</select></label>
      <p class="mute">改好會自動通知客戶（有 LINE 用 LINE，沒有就交給客服）；前一天、前一小時的提醒照新時間重排。</p>
      <div class="acts"><button class="primary">改約</button><button type="button" class="ghost" data-act="modal-cust" data-id="${c.id}">看客戶資料</button>${b.confirmedAt ? '' : `<button type="button" class="ghost" data-act="confirm" data-id="${b.id}">標記已確認出席</button>`}${oneOnOne(b) ? `<a class="btn ghost" href="#consult-${b.id}">諮詢工作台</a>` : ''}</div></form>`);
  }
  function outcomeModal(b) {
    const c = BK.cust(S.st, b.customerId);
    modal(`${c.name}：諮詢結果`, `<form data-form="outcome" data-id="${b.id}" class="stackform">
      <fieldset class="pick"><legend>結果</legend>${[['won', '成交'], ['thinking', '還在考慮'], ['lost', '還沒成交']].map(([v, l], i) => `<label><input type="radio" name="result" value="${v}"${i === 1 ? ' checked' : ''}><span>${l}</span></label>`).join('')}</fieldset>
      <label class="if-won">商品<select name="productId">${opts(S.st.settings.products.map((p) => [p.id, `${p.name}（${BK.money(p.price)}）`]), '')}</select></label>
      <label class="if-won">實收金額<input name="amount" inputmode="numeric" placeholder="不填就用定價"></label>
      <label class="if-lost">原因<select name="reason">${opts(BK.REASONS.map((x) => [x, x]), '')}</select></label>
      <label>補充<input name="note"></label><button class="primary">記錄</button></form>`);
  }

  /* ---------- 外框：頂端、導覽、彈窗、提示 ---------- */
  function modal(title, body) {
    const m = $('#modal');
    m.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}"><header><h2>${esc(title)}</h2><button class="x" data-act="close-modal" aria-label="關閉">×</button></header><div class="sheet-body">${body}</div></div>`;
    m.hidden = false;
    const f = $('input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select, textarea', m);
    if (f) f.focus();
  }
  function closeModal() { const m = $('#modal'); m.hidden = true; m.innerHTML = ''; S.ui.sb = null; }
  let toastTimer = 0;
  function toast(msg, kind = '', withUndo = false) {
    const el = $('#toast');
    el.className = `show ${kind}`;
    el.innerHTML = `<span>${esc(msg)}</span>${withUndo && S.undo.length && !document.body.classList.contains('pub') ? '<button class="sm light" data-act="undo">復原</button>' : ''}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = ''; }, 6000);
  }
  // 頂端：高度固定、只在身分名單或前後台切換時重畫，其他時候只更新時間和選到的人，不會跳動
  function renderTop(pub) {
    const s = S.st.settings; const top = $('#top');
    const key = JSON.stringify([pub, s.brand, s.staff.map((x) => [x.id, x.name, x.role])]);
    if (top.dataset.key !== key) {
      top.dataset.key = key;
      top.innerHTML = pub
        ? `<div class="wrap bar"><div class="id"><b class="logo">${esc(s.brand)}</b><span class="sub">客戶看到的頁面（試用）</span></div><a class="btn light sm" href="#today">回後台</a></div>`
        : `<div class="wrap bar"><a class="id" href="#today"><b class="logo">預約成交中樞</b><span class="sub">${esc(s.brand)}・試用版，範例資料都是虛構的</span></a>
          <div class="ctl"><label class="role"><span>身分</span><select data-on="me" aria-label="切換身分">${s.staff.map((x) => `<option value="${x.id}">${esc(x.name)}（${ROLE[x.role] || x.role}）</option>`).join('')}</select></label>
            <div class="tools" aria-label="試用工具"><span class="clock" aria-live="off"></span><button class="light sm" data-act="adv" data-ms="${HOUR}">+1 小時</button><button class="light sm" data-act="adv" data-ms="${DAY}">+1 天</button><a class="btn light sm" href="#book"><span class="lg">客戶預約頁</span><span class="sh">預約頁</span></a></div></div></div>`;
    }
    const sel = $('select[data-on=me]', top);
    if (sel && sel.value !== S.me) sel.value = S.me;
    tickClock();
  }
  const clockText = () => `<b>${BK.fmtDay(now()).replace(/（.）/, '<span class="wd">$&</span>')} ${BK.fmtTime(now())}</b><small>${S.shift ? `已快轉 ${span(S.shift)}` : '現在時間'}</small>`;
  const tickClock = () => document.querySelectorAll('#top .clock').forEach((c) => { c.innerHTML = clockText(); });
  // 導覽：頁籤只在身分改變時重畫；目前的頁籤不在畫面上才捲過去，未讀數字不改變寬度
  function renderNav(pub, v, unread) {
    const nav = $('#nav');
    if (pub) { nav.innerHTML = ''; nav.dataset.key = ''; return; }
    const items = NAV.filter(([id]) => can(id));
    const key = items.map(([id]) => id).join();
    if (nav.dataset.key !== key) {
      nav.dataset.key = key;
      nav.innerHTML = `<div class="nav-in">${items.map(([id, l]) => `<a href="#${id}" data-nav="${id}"${id === 'inbox' ? ' class="has-badge"' : ''}>${l}${id === 'inbox' ? '<i class="badge" hidden></i>' : ''}</a>`).join('')}</div>`;
      $('.nav-in', nav).addEventListener('scroll', navFade, { passive: true });
    }
    nav.querySelectorAll('a[data-nav]').forEach((a) => { if (a.dataset.nav === v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    const b = $('.badge', nav);
    if (b) { b.hidden = !unread; b.textContent = unread > 99 ? '99+' : String(unread); b.setAttribute('aria-label', `${unread} 則未讀`); }
    const box = $('.nav-in', nav); const cur = $('[aria-current]', nav);
    if (box && cur && box.scrollWidth > box.clientWidth) {
      if (cur.offsetLeft < box.scrollLeft) box.scrollLeft = cur.offsetLeft - 12;
      else if (cur.offsetLeft + cur.offsetWidth > box.scrollLeft + box.clientWidth) box.scrollLeft = cur.offsetLeft + cur.offsetWidth - box.clientWidth + 12;
    }
    navFade();
  }
  // 頁籤還有往左／往右可以滑的，邊緣淡出提示
  function navFade() {
    const box = $('#nav .nav-in'); if (!box) return;
    box.classList.toggle('more-l', box.scrollLeft > 2);
    box.classList.toggle('more-r', box.scrollLeft + box.clientWidth < box.scrollWidth - 2);
  }
  window.addEventListener('resize', navFade);
  function where() {
    let h = window.location.hash.slice(1);
    try { h = decodeURIComponent(h); } catch (e) { h = ''; }
    const m = /^(consult|form|my)-([A-Za-z0-9]+)$/.exec(h);
    if (m) return { v: m[1], arg: m[2] };
    if (h === 'book' || h === 'quiz') return { v: h };
    return { v: NAV.some(([id]) => id === h) ? h : 'today' };
  }
  // 手機版表格變成一張張卡片時，每格前面要有欄位名稱
  function labelTables(root) {
    root.querySelectorAll('table.stack').forEach((t) => {
      const h = [...t.querySelectorAll('thead th')].map((th) => th.textContent.trim());
      t.querySelectorAll('tbody tr').forEach((tr) => [...tr.children].forEach((td, i) => { if (h[i] && !td.dataset.l) td.dataset.l = h[i]; }));
    });
  }
  function render() {
    const w = where();
    const pub = ['book', 'form', 'my', 'quiz'].includes(w.v);
    document.body.classList.toggle('pub', pub);
    renderTop(pub);
    let v = w.v;
    if (!pub && v !== 'consult' && !can(v)) v = 'today';
    // 先畫內容（收件匣打開對話會標成已讀），再畫導覽的未讀數字
    let html = '';
    if (pub) html = v === 'book' ? V.book() : v === 'quiz' ? V.quiz() : v === 'my' ? V.my(w.arg) : V.form(w.arg);
    else html = v === 'consult' ? V.consult(w.arg) : V[v]();
    const unread = pub ? 0 : convos().reduce((n, x) => n + x.n, 0);
    renderNav(pub, v, unread);
    $('#main').innerHTML = html;
    labelTables($('#main'));
    if (!pub) renderDrawer(); else { $('#drawer').hidden = true; }
    renderPresent();
    document.querySelectorAll('[data-chat]').forEach((el) => { el.scrollTop = el.scrollHeight; });
  }

  /* ---------- 事件 ---------- */
  const A = {}; // 點擊
  const C = {}; // 選單、勾選改變
  const I = {}; // 打字
  const F = {}; // 表單送出
  const B = (id) => BK.booking(S.st, id);
  const nm = (b) => (BK.cust(S.st, b.customerId) || {}).name || '';

  A.copy = (d) => {
    if (d.exp) { audit({ act: 'export', text: d.exp, n: d.n }); save(); }
    copy(clipText(d.k));
  };
  A.undo = () => undo();
  A.adv = (d) => advance(Number(d.ms));
  A.reseed = (d, el) => { if (!armed(el, '再按一次：重新產生')) return; reseed(); save(); closeModal(); render(); toast('已重新產生範例資料'); };
  A.wipe = (d, el) => {
    if (!armed(el, '再按一次：清空')) return;
    act((t) => { const x = BK.blank(t); x.settings = S.st.settings; x.rules = S.st.rules; x.scripts = S.st.scripts; S.st = x; }, '已清空客戶資料，設定、流程、話術都保留');
  };
  A.export = () => {
    if (!canExport()) { toast('你的身分不能匯出資料', 'bad'); return; }
    audit({ act: 'export', text: '完整備份（JSON）', n: S.st.customers.length }); save();
    copy(JSON.stringify(S.st));
  };
  A['close-modal'] = closeModal;
  A['close-dr'] = () => { S.ui.drawer = ''; renderDrawer(); };
  A.cust = (d) => openCust(d.id);
  A.dtab = (d) => { S.ui.dtab = d.id; renderDrawer(); };
  A.seg = (d) => { S.ui.seg = d.id; render(); };
  A.range = (d) => { S.ui.range = Number(d.id); render(); };
  A['bf-when'] = (d) => { S.ui.bf.when = d.id; render(); };
  A.attend = (d) => { const b = B(d.id); act((t) => BK.attend(S.st, d.id, t), `${nm(b)} 已出席`); };
  A.noshow = (d) => { const b = B(d.id); act((t) => BK.noshow(S.st, d.id, t), `${nm(b)} 標記沒出席，會自動送改約連結`); };
  A.cancel = (d, el) => { if (!armed(el, '再按一次確定取消')) return; const b = B(d.id); act((t) => BK.cancel(S.st, d.id, t, '後台取消'), `已取消 ${nm(b)} 的預約`); };
  A.resched = (d) => reschedModal(B(d.id));
  A.outcome = (d) => outcomeModal(B(d.id));
  A.buy = (d) => buyModal(d.id);
  A.present = (d) => { S.ui.present = { ids: d.ids.split(','), i: 0 }; renderPresent(); };
  A['pv-go'] = (d) => { S.ui.present.i += Number(d.d); renderPresent(); };
  A['pv-close'] = () => { S.ui.present = null; renderPresent(); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); };
  A['pv-full'] = () => { const el = $('#present'); if (el.requestFullscreen) el.requestFullscreen().catch(() => toast('這個畫面不能全螢幕，請用瀏覽器的全螢幕')); };
  A['new-cust'] = () => modal('新增客戶', `<form data-form="newcust" class="stackform">
      <div class="row2"><label>姓名<input name="name" required></label><label>手機<input name="phone" type="tel"></label></div>
      <div class="row2"><label>Email<input name="email" type="email"></label><label>品牌或公司<input name="brand"></label></div>
      <div class="row2"><label>來源<select name="source">${opts(BK.SOURCES.map((x) => [x, x]), 'FB 廣告')}</select></label><label>年營業額<select name="revenue">${opts([['', '不知道'], ...BK.REVENUE.map((r) => [r.id, r.name])], '')}</select></label></div>
      <div class="row2"><label>卡關<select name="problem">${opts([['', '不知道'], ...BK.PROBLEMS.map((x) => [x.id, x.name])], '')}</select></label><label>身分<select name="role">${opts([['', '不知道'], ...['負責人', '合夥人', '員工', '還沒創業'].map((x) => [x, x])], '')}</select></label></div>
      <p class="mute">手機、Email 和現有客戶一樣的話，會合併到那一筆。</p><button class="primary">新增</button></form>`);
  A.broadcast = () => {
    const list = custList().map((x) => x.c);
    const ok = list.filter((c) => c.lineUid && !c.blocked);
    const seg = (BK.SEGMENTS.find((s) => s.id === S.ui.seg) || {}).name;
    modal(`傳 LINE 給「${seg}」`, `<form data-form="broadcast" class="stackform"><p>符合的 ${list.length} 位裡，有 LINE 的 ${ok.length} 位會收到。${list.length - ok.length ? `另外 ${list.length - ok.length} 位沒有 LINE，不會收到。` : ''}</p>
      <label>訊息<textarea name="text" rows="5" required>{姓名} 你好！下週三晚上有一場開課說明會，會分享更多跟你一樣在「{卡關}」的創業者怎麼突破，想參加的話直接在這裡報名：\n{改約連結}</textarea></label>
      <p class="mute">{姓名}、{卡關} 會換成每個人自己的資料。</p><button class="primary"${ok.length ? '' : ' disabled'}>傳給 ${ok.length} 位</button></form>`);
  };
  // LINE：常用回覆帶進輸入框；試用時可以模擬客戶傳訊息、按提醒下面的按鈕
  const demoUid = () => `Udemo${Math.floor(Math.random() * 1e12).toString(16)}`;
  const heard = (r) => {
    if (!r) return '';
    if (r.kind === 'confirm') return `${r.c.name} 確認出席了，系統已自動回覆`;
    if (r.kind === 'change') return `${r.c.name} 想改時間，系統已自動回改約連結`;
    if (r.kind === 'bind') return 'LINE 綁定成功，之後的通知會自動用 LINE 送';
    if (r.reply) return `${r.c.name} 想改時間，但開始前不到 3 小時，系統請他等顧問聯絡；訊息放進收件匣`;
    return `收到 ${r.c.name} 的訊息，放進 LINE 收件匣`;
  };
  A.quick = (d, el) => { const tx = el.closest('form') && el.closest('form').elements.text; if (tx) { tx.value = clipText(d.k); tx.focus(); } };
  A['sim-reply'] = (d, el) => {
    const tx = el.form && el.form.elements.text; const v = tx ? tx.value.trim() : '';
    if (!v) { toast('先在輸入框打一段客戶會傳的話，例如：確認出席', 'bad'); return; }
    const c = BK.cust(S.st, d.id); let r = null;
    act((t) => { r = BK.receive(S.st, c.lineUid, v, '', t); }, () => heard(r), true);
  };
  A.tap = (d) => {
    const c = BK.cust(S.st, d.id); let r = null;
    act((t) => { r = BK.receive(S.st, c.lineUid, d.t, '', t); }, () => heard(r), true);
  };
  A['sim-bind'] = (d) => act((t) => {
    const r = BK.receive(S.st, demoUid(), `預約碼 ${d.code}`, '', t);
    if (!r || r.kind !== 'bind') throw new BK.Oops('找不到這個預約碼');
    return r;
  }, heard({ kind: 'bind' }));
  A.confirm = (d) => { const b = B(d.id); if (act((t) => BK.confirm(S.st, d.id, t, '後台標記'), `${nm(b)} 已確認出席`, true)) closeModal(); };
  A['modal-cust'] = (d) => { closeModal(); openCust(d.id); };
  A['replies-edit'] = () => modal('常用回覆', `<form data-form="replies" class="stackform"><p class="mute">收件匣和客戶抽屜的回覆按鈕。可以用 ${BK.VARS.map((v) => `{${v}}`).join('、')}，送出前會換成客戶的資料。標題留空就刪掉。</p>
      ${[...(S.st.replies || []), { id: '', title: '', text: '' }, { id: '', title: '', text: '' }].map((q, i) => `<fieldset class="rq"><input type="hidden" name="id" value="${esc(q.id)}"><label>標題<input name="title" value="${esc(q.title)}" placeholder="${q.id ? '' : '新增一個'}" data-i="${i}"></label><label>內容<textarea name="text" rows="2">${esc(q.text)}</textarea></label></fieldset>`).join('')}
      <button class="primary">儲存</button></form>`);
  // 收件匣
  A['ib-open'] = (d) => { if (BK.logView(S.st, S.me, d.id, now())) save(); S.ui.ib.id = d.id; render(); const p = $('.ib-pane'); if (p && window.innerWidth < 820) window.scrollTo(0, 0); };
  A['ib-back'] = () => { S.ui.ib.id = ''; render(); };
  A['ib-f'] = (d) => { S.ui.ib.f = d.id; render(); };
  A['ib-go'] = (d) => { S.ui.ib.id = d.id; S.ui.ib.f = 'all'; if (window.location.hash === '#inbox') render(); else window.location.hash = '#inbox'; };
  // 週曆
  A['cal-w'] = (d) => { S.ui.cal.w = Number(d.d) ? S.ui.cal.w + Number(d.d) : 0; render(); };
  A.ev = (d) => { const b = B(d.id); if (!b) return; if (b.status === 'booked' && b.startAt > now()) reschedModal(b); else openCust(b.customerId); };
  A['ev-grp'] = (d) => { S.ui.bf = { when: Number(d.at) < BK.dayStart(now()) ? 'past' : 'upcoming', svc: d.svc, staff: '' }; window.location.hash = '#bookings'; };
  A['cal-new'] = (d) => {
    const st0 = S.ui.cal.staff || (role() === 'closer' ? S.me : '');
    S.ui.sb = {
      cId: '', name: '', phone: '', email: '', serviceId: 'eve', staffId: BK.hosts(S.st, 'eve').some((h) => h.id === st0) ? st0 : '', at: Number(d.at),
    };
    staffBookModal();
  };
  // 客戶的「我的預約」頁
  A['my-confirm'] = (d) => { const b = BK.byCode(S.st, d.code); act((t) => BK.confirm(S.st, b.id, t, '客戶在預約頁確認'), '謝謝！已確認出席', true); };
  A['my-pick'] = (d) => { S.ui.my = { code: d.code, at: Number(d.at) }; render(); const el = $('.myact'); if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); };
  A['my-move'] = (d) => {
    const at = S.ui.my.code === d.code ? S.ui.my.at : 0;
    if (!at) return;
    if (act((t) => BK.selfReschedule(S.st, d.code, at, t), `改好了！新的時間是 ${BK.fmt(at)}`, true)) { S.ui.my.at = 0; window.scrollTo(0, 0); }
  };
  A['my-cancel'] = (d, el) => {
    if (!armed(el, '再按一次確定取消')) return;
    const why = ($('#my-reason') || {}).value || '';
    act((t) => BK.selfCancel(S.st, d.code, why, t), '已取消預約', true);
  };
  // 診斷測驗
  A['qz-pick'] = (d) => { const q = S.ui.qz; q.ans[q.i] = Number(d.j); q.ans.length = q.i + 1; q.i += 1; render(); window.scrollTo(0, 0); };
  A['qz-back'] = () => { S.ui.qz.i = Math.max(0, S.ui.qz.i - 1); render(); };
  A['qz-restart'] = () => { S.ui.qz = { i: 0, ans: [] }; render(); window.scrollTo(0, 0); };
  A['qz-book'] = () => {
    const r = BK.diagnose(S.ui.qz.ans);
    Object.assign(S.ui.pb, {
      problem: r.problem, quiz: S.ui.qz.ans.slice(), serviceId: 'eve', staffId: '', day: '', at: 0, done: '',
    });
    window.location.hash = '#book';
  };
  A['sb-open'] = (d) => {
    const c = d.cid && BK.cust(S.st, d.cid);
    S.ui.sb = {
      cId: c ? c.id : '', name: c ? c.name : '', phone: c ? c.phone || '' : '', email: c ? c.email || '' : '', serviceId: 'eve', staffId: role() === 'closer' || role() === 'consultant' ? S.me : '',
    };
    if (!BK.hosts(S.st, 'eve').some((h) => h.id === S.ui.sb.staffId)) S.ui.sb.staffId = '';
    staffBookModal();
  };
  A['rule-edit'] = (d) => ruleModal(S.st.rules.find((r) => r.id === d.id));
  A['rule-new'] = (d) => ruleModal(null, d.flow);
  A['rule-del'] = (d, el) => { if (!armed(el)) return; if (act(() => BK.removeRule(S.st, d.id), '已刪除這一步')) closeModal(); };
  A['flow-reset'] = (d, el) => { if (!armed(el, '再按一次：恢復預設')) return; act(() => BK.resetFlow(S.st, d.flow), '已恢復預設步驟'); };
  A.ins = (d) => {
    const tx = $('#rule-text'); if (!tx) return;
    tx.setRangeText(`{${d.v}}`, tx.selectionStart, tx.selectionEnd, 'end'); tx.focus(); I['rule-prev'](tx.value);
  };
  A['script-new'] = () => scriptModal(null);
  A['script-edit'] = (d) => scriptModal(S.st.scripts.find((s) => s.id === d.id));
  A['script-del'] = (d, el) => { if (!armed(el)) return; if (act(() => BK.saveScripts(S.st, S.st.scripts.filter((s) => s.id !== d.id)), '已刪除')) closeModal(); };
  A['script-move'] = (d) => {
    const i = Number(d.i); const j = i + Number(d.d);
    act(() => { const l = S.st.scripts.slice(); [l[i], l[j]] = [l[j], l[i]]; BK.saveScripts(S.st, l); });
  };
  const saveQs = (qs, ok) => act(() => BK.saveForm(S.st, S.ui.fm.kind, { ...FM(), questions: qs }), ok, true);
  F.routing = (fd) => act(() => BK.saveRouting(S.st, {
    on: fd.get('on') === 'on', revenue: fd.get('revenue'), budget: fd.get('budget'), match: fd.get('match'), to: fd.get('to'), hours: fd.get('hours'), boss: fd.get('boss') === 'on', rest: fd.get('rest'), restTo: fd.getAll('restTo'),
  }), '已儲存分配規則', true);
  F.privacy = (fd) => act((t) => {
    const p = BK.savePrivacy(S.st, { mask: fd.getAll('mask'), export: fd.getAll('export'), burst: fd.get('burst') });
    audit({ act: 'perm', text: `遮住電話：${p.mask.map((x) => ROLE[x]).join('、') || '沒有'}；可匯出：老闆${p.export.map((x) => `、${ROLE[x]}`).join('')}；提醒門檻 ${p.burst} 位` }, t);
  }, '已儲存資安設定', true);
  C['au-by'] = (v) => { Object.assign(S.ui.au, { by: v, n: 30 }); render(); };
  C['au-act'] = (v) => { Object.assign(S.ui.au, { act: v, n: 30 }); render(); };
  A['au-more'] = () => { S.ui.au.n += 100; render(); };
  A['au-who'] = (d) => { Object.assign(S.ui.au, { by: d.id, act: '', n: 30 }); render(); const l = $('table.audit'); if (l) l.scrollIntoView({ block: 'start' }); };
  A.reveal = (d) => {
    const c = BK.cust(S.st, d.id); if (!c) return;
    S.ui.seen.add(c.id); audit({ act: 'reveal', customerId: c.id, text: '手機和 Email' }); save(); renderDrawer();
    toast(`已顯示 ${c.name} 的完整資料，這次查看有留紀錄`);
  };
  A.erase = (d) => {
    const c = BK.cust(S.st, d.id); if (!c) return;
    modal(`刪除 ${c.name} 的個資`, `<form data-form="erase" data-id="${c.id}" class="stackform">
      <p>會清掉姓名、手機、Email、LINE、品牌、問卷回答、會議紀錄和 LINE 對話內容；還沒開始的預約會取消。成交金額、來源和階段會留著，報表數字不變。</p>
      <p class="banner"><b>刪除後不能復原。</b>這次操作會記在資安的操作紀錄。</p>
      <label>原因<select name="reason">${opts(BK.ERASE.map((x) => [x, x]), BK.ERASE[0])}</select></label>
      <label>輸入客戶姓名「${esc(c.name)}」確認<input name="confirm" autocomplete="off" required></label>
      <div class="acts"><button class="primary danger">刪除個資</button><button type="button" class="ghost" data-act="close-modal">取消</button></div></form>`);
  };
  F.erase = (fd, f, d) => {
    const c = BK.cust(S.st, d.id); if (!c) return;
    if (String(fd.get('confirm')).trim() !== c.name) { toast('姓名不對，沒有刪除', 'bad'); return; }
    const name = c.name;
    try { BK.erase(S.st, d.id, S.me, fd.get('reason'), now()); } catch (e) { toast(e instanceof BK.Oops ? e.message : '發生錯誤', 'bad'); return; }
    S.undo.length = 0; // 不能復原：連復原用的備份也清掉
    run(now()); save(); closeModal(); S.ui.drawer = ''; render();
    toast(`已刪除 ${name} 的個資，操作已記錄`, 'ok');
  };
  A['fm-kind'] = (d) => { Object.assign(S.ui.fm, { kind: d.id, filter: '', svc: '' }); render(); };
  A['fm-tab'] = (d) => { S.ui.fm.tab = d.id; render(); };
  C['fm-svc'] = (v) => { S.ui.fm.svc = v; render(); };
  C['fm-filter'] = (v) => { S.ui.fm.filter = v; render(); };
  F['fm-meta'] = (fd) => act(() => BK.saveForm(S.st, S.ui.fm.kind, { ...FM(), title: fd.get('title'), intro: fd.get('intro') }), '已儲存', true);
  A['fm-reset'] = (d, el) => { if (!armed(el, '再按一次：恢復預設題目')) return; act(() => BK.resetForm(S.st, S.ui.fm.kind), '已恢復預設題目，可以按復原', true); };
  A['fq-new'] = () => qModal(null);
  A['fq-edit'] = (d) => qModal(FM().questions.find((q) => q.id === d.id));
  A['fq-move'] = (d) => {
    const i = Number(d.i); const j = i + Number(d.d); const l = FM().questions.slice();
    [l[i], l[j]] = [l[j], l[i]]; saveQs(l);
  };
  A['fq-dup'] = (d) => {
    const l = FM().questions.slice(); const i = l.findIndex((q) => q.id === d.id);
    l.splice(i + 1, 0, {
      ...l[i], id: '', q: `${l[i].q}（複製）`, map: '', opts: BK.qOpts(l[i]),
    });
    saveQs(l, '已複製，複製的題目不會寫進客戶資料');
  };
  A['fq-del'] = (d, el) => { if (!armed(el)) return; if (saveQs(FM().questions.filter((q) => q.id !== d.id), '已刪除這題；以前的回答還留著')) closeModal(); };
  C['fq-sync'] = () => {
    const f = $('#fq'); if (!f) return;
    const map = f.elements.map.value; const lock = BK.LOCKED.includes(map);
    if (lock) f.elements.type.value = 'single';
    f.elements.type.disabled = lock;
    $('#fq-lock').hidden = !lock; $('#fq-lockopts').textContent = lock ? BK.qOpts({ map }).join('、') : '';
    $('#fq-opts').hidden = lock || !['single', 'multi'].includes(f.elements.type.value);
  };
  F.fq = (fd, f, d) => {
    const x = {
      id: d.id, q: fd.get('q'), type: fd.get('type') || 'single', map: fd.get('map'), opts: String(fd.get('opts') || '').split('\n'), required: fd.get('required') === 'on', services: fd.getAll('services'),
    };
    const l = FM().questions.slice(); const i = l.findIndex((q) => q.id === d.id);
    if (i >= 0) l[i] = x; else l.push(x);
    if (saveQs(l, i >= 0 ? '已儲存這題' : '已新增題目')) closeModal();
  };
  A['imp-kind'] = (d) => { const m = S.ui.imp; m.kind = d.id; if (m.headers.length) m.map = BK.guessMap(m.headers, m.kind); m.report = null; render(); };
  A['imp-sample'] = () => { const m = S.ui.imp; m.text = BK.SAMPLES[m.kind]; m.report = null; A['imp-read'](); };
  A['imp-read'] = () => {
    const m = S.ui.imp; const rows = BK.parseCSV(m.text);
    if (rows.length < 2) { toast('至少要有標題列和一列資料', 'bad'); return; }
    [m.headers] = rows; m.rows = rows.slice(1); m.map = BK.guessMap(m.headers, m.kind); m.report = null;
    render();
  };
  A['imp-go'] = () => {
    const m = S.ui.imp; let rep = null;
    if (act((t) => {
      rep = BK.importRows(S.st, m.kind, m.headers, m.rows, m.map, t);
      audit({ act: 'import', text: `${BK.IMPORT[m.kind].name} ${m.rows.length} 列（新增 ${rep.created}、合併 ${rep.merged}）`, n: m.rows.length }, t);
    }, null, true)) {
      Object.assign(m, {
        report: rep, text: '', headers: [], rows: [], map: [],
      });
      render();
      toast(`匯入完成：新增 ${rep.created} 位、合併 ${rep.merged} 位`, 'ok', true);
    }
  };
  const PBF = 'form[data-form="pb"]';
  A['pb-prob'] = (d) => keepForm(PBF, () => { S.ui.pb.problem = d.id; render(); });
  A['pb-go'] = () => { const el = $('#pb-form'); if (el) el.scrollIntoView({ behavior: 'smooth' }); };
  A['pb-svc'] = (d) => keepForm(PBF, () => { Object.assign(S.ui.pb, { serviceId: d.id, staffId: '', day: '', at: 0 }); render(); });
  A['pb-staff'] = (d) => keepForm(PBF, () => { Object.assign(S.ui.pb, { staffId: d.id, day: '', at: 0 }); render(); });
  A['pb-day'] = (d) => keepForm(PBF, () => { Object.assign(S.ui.pb, { day: d.id, at: 0 }); render(); });
  A['pb-time'] = (d) => keepForm(PBF, () => { S.ui.pb.at = Number(d.at); S.ui.pb.day = BK.dayKey(S.ui.pb.at); render(); });
  A['pb-sim'] = () => {
    const b = B(S.ui.pb.done); const c = BK.cust(S.st, b.customerId);
    act((t) => BK.receive(S.st, demoUid(), `你好，我的預約碼是 ${b.code}`, c.name, t), null, true);
  };
  A['pb-again'] = () => { Object.assign(S.ui.pb, { done: '', at: 0, day: '' }); render(); window.scrollTo(0, 0); };
  A['form-again'] = () => { S.ui.formDone = ''; render(); };

  C.me = (v) => { S.me = v; savePref(); S.ui.drawer = ''; render(); toast(`現在是 ${me().name}（${ROLE[role()]}）看到的畫面`); };
  C.task = (v, d) => act((t) => BK.doneTask(S.st, d.id, S.me, t), null, true);
  C.stage = (v, d, el) => { el.value = BK.cust(S.st, d.id).stage; moveTo(d.id, v); };
  C.move = (v, d, el) => { el.value = BK.cust(S.st, d.id).stage; moveTo(d.id, v); };
  C.sort = (v) => { S.ui.sort = v; $('#cust-rows').innerHTML = custTable(); };
  C['bf-svc'] = (v) => { S.ui.bf.svc = v; render(); };
  C['bf-staff'] = (v) => { S.ui.bf.staff = v; render(); };
  C['rule-on'] = (v, d, el) => act(() => { const r = S.st.rules.find((x) => x.id === d.id); r.enabled = el.checked; }, el.checked ? '已開啟這一步' : '已關閉這一步', true);
  C['imp-map'] = (v, d) => { S.ui.imp.map[Number(d.j)] = v; };
  C['imp-file'] = (v, d, el) => {
    const file = el.files && el.files[0]; if (!file) return;
    if (file.size > 5e6) { toast('檔案太大，請分批（5 MB 以內）', 'bad'); return; }
    file.text().then((text) => { S.ui.imp.text = text; S.ui.imp.report = null; A['imp-read'](); }).catch(() => toast('讀不到這個檔案', 'bad'));
  };
  C['sb-refresh'] = (v, d, el) => {
    const f = el.form;
    Object.assign(S.ui.sb, {
      name: f.elements.name.value, phone: f.elements.phone.value, serviceId: f.elements.serviceId.value, staffId: el.name === 'serviceId' ? '' : f.elements.staffId.value,
    });
    staffBookModal();
  };
  C.assign = (v, d) => act((t) => BK.assign(S.st, d.id, v, t), v ? `已交給 ${sname(v)} 回覆` : '已取消負責人', true);
  C['cal-staff'] = (v) => { S.ui.cal.staff = v; render(); };
  C.cstage = (v) => { S.ui.stage = v; $('#cust-rows').innerHTML = custTable(); };
  I.q = (v) => { S.ui.q = v; $('#cust-rows').innerHTML = custTable(); };
  I['imp-text'] = (v) => { S.ui.imp.text = v; };
  I['rule-prev'] = (v) => {
    const box = $('#rule-prev'); if (!box) return;
    const f = $('form[data-form="rule"]');
    const services = f ? [...f.querySelectorAll('input[name=services]:checked')].map((x) => x.value) : [];
    box.innerHTML = `<p>${linkify(BK.fill(v, sampleCtx({ services })))}</p>`;
  };
  I.tr = (v) => { const box = $('#tr-prev'); if (box) box.innerHTML = v.trim().length < 10 ? '<p class="mute">貼上後，這裡會即時顯示整理出的重點。</p>' : summaryHtml(BK.summarize(v)); };

  F.task = (fd, f) => { const title = fd.get('title'); if (act((t) => BK.addTask(S.st, { title, role: role() === 'boss' ? 'cs' : role() }, t), '已新增待辦', true)) f.reset(); };
  F.ctask = (fd, f, d) => act((t) => BK.addTask(S.st, { title: `${BK.cust(S.st, d.id).name}：${fd.get('title')}`, customerId: d.id, role: 'cs' }, t), '已交給客服', true);
  F.note = (fd, f, d) => act((t) => BK.note(S.st, d.id, fd.get('text'), S.me, t), '已加備註', true);
  F.line = (fd, f, d) => act((t) => BK.sendLine(S.st, d.id, fd.get('text'), S.me, t), '已用 LINE 傳送', true);
  F.meeting = (fd, f, d) => {
    const cid = d.cid || fd.get('cid');
    if (!cid) { toast('請先選客戶', 'bad'); return; }
    let bid = fd.get('bookingId') || '';
    if (!d.cid) { const b = S.st.bookings.filter((x) => x.customerId === cid && x.status === 'attended').sort((x, y) => y.startAt - x.startAt)[0]; bid = b ? b.id : ''; }
    act((t) => BK.addMeeting(S.st, {
      customerId: cid, bookingId: bid, text: fd.get('text'), source: fd.get('source'),
    }, t), '已歸檔，重點整理到客戶旅程', true);
  };
  F.consult = (fd, f, d) => {
    const b = B(d.id);
    const ok = act((t) => {
      if (fd.get('note')) BK.note(S.st, b.customerId, fd.get('note'), S.me, t);
      if (String(fd.get('text') || '').trim()) BK.addMeeting(S.st, { bookingId: b.id, text: fd.get('text'), source: fd.get('source') }, t);
      if (!b.result) {
        BK.outcome(S.st, b.id, {
          result: fd.get('result'), productId: fd.get('productId'), amount: fd.get('amount'), reason: fd.get('reason'), note: fd.get('note'),
        }, t);
      }
    }, () => (b.result === 'won' ? `成交！${BK.money(b.amount)}` : b.result === 'lost' ? '已記錄，培育訊息排好了' : '已記錄'));
    if (ok) window.scrollTo(0, 0);
  };
  F.outcome = (fd, f, d) => {
    if (act((t) => BK.outcome(S.st, d.id, {
      result: fd.get('result'), productId: fd.get('productId'), amount: fd.get('amount'), reason: fd.get('reason'), note: fd.get('note'),
    }, t), '已記錄結果')) closeModal();
  };
  F.buy = (fd, f, d) => { if (act((t) => BK.buy(S.st, d.id, fd.get('productId'), fd.get('amount'), t), '成交！已送出歡迎訊息')) closeModal(); };
  F.reason = (fd, f, d) => { if (act((t) => BK.move(S.st, d.id, 'nurture', { reason: fd.get('reason'), note: fd.get('note') }, t), '已移到培育中')) closeModal(); };
  F.resched = (fd, f, d) => {
    const c = BK.cust(S.st, B(d.id).customerId);
    if (act((t) => BK.reschedule(S.st, d.id, Number(fd.get('at')), t, 'staff'), `已改約，${c.lineUid && !c.blocked ? '已用 LINE 通知客戶' : '客戶沒有 LINE，已交給客服通知'}`, true)) closeModal();
  };
  F.sb = (fd) => {
    const x = S.ui.sb; const c = x.cId && BK.cust(S.st, x.cId);
    let r = null;
    if (act((t) => {
      r = BK.book(S.st, {
        name: fd.get('name'), phone: fd.get('phone'), email: x.email, lineUid: c ? c.lineUid : '', serviceId: fd.get('serviceId'), staffId: fd.get('staffId'), startAt: Number(fd.get('at')), source: fd.get('source') || '', problem: c ? c.problem : '', revenue: c ? c.revenue : '',
      }, t);
    }, () => `已預約 ${r.c.name}｜${BK.fmt(r.b.startAt)}`)) closeModal();
  };
  F.newcust = (fd) => {
    let r = null;
    const x = Object.fromEntries(fd);
    if (!BK.clean(x.name)) { toast('請填姓名', 'bad'); return; }
    if (act((t) => { r = BK.upsert(S.st, x, t); if (x.revenue) r.c.revenue = x.revenue; }, () => (r.created ? `已新增 ${r.c.name}` : `${r.c.name} 已經在名單裡，資料合併了`), true)) { closeModal(); openCust(r.c.id); }
  };
  F.broadcast = (fd) => {
    const list = custList().map((x) => x.c).filter((c) => c.lineUid && !c.blocked);
    const text = fd.get('text');
    const seg = (BK.SEGMENTS.find((s) => s.id === S.ui.seg) || {}).name;
    if (act((t) => {
      list.forEach((c) => BK.sendLine(S.st, c.id, BK.fill(text, BK.ctx(S.st, c, BK.nextBooking(S.st, c.id, t), t)), S.me, t, true));
      audit({ act: 'broadcast', text: `分眾「${seg}」`, n: list.length }, t);
    }, `已傳給 ${list.length} 位`, true)) closeModal();
  };
  F.rule = (fd, f, d) => {
    const n = Math.max(0, Number(fd.get('n')) || 0) * Number(fd.get('unit'));
    if (act(() => BK.saveRule(S.st, {
      id: d.id, flow: d.flow, name: fd.get('name'), when: fd.get('when'), offset: fd.get('when') === 'before' ? -n : n, to: fd.get('to'), services: fd.getAll('services'), cond: fd.get('cond') || '', confirm: fd.get('confirm') === 'on', text: fd.get('text'), enabled: d.id ? S.st.rules.find((r) => r.id === d.id).enabled : true,
    }), '已儲存這一步', true)) closeModal();
  };
  F.replies = (fd) => {
    const ids = fd.getAll('id'); const texts = fd.getAll('text');
    const list = fd.getAll('title').map((title, i) => ({ id: ids[i], title, text: texts[i] }));
    if (act(() => BK.saveReplies(S.st, list), '已儲存常用回覆', true)) closeModal();
  };
  F.script = (fd, f, d) => {
    const x = { id: d.id, title: fd.get('title'), lines: String(fd.get('lines') || '').split('\n') };
    const list = d.id ? S.st.scripts.map((s) => (s.id === d.id ? x : s)) : [...S.st.scripts, x];
    if (act(() => BK.saveScripts(S.st, list), '已儲存話術', true)) closeModal();
  };
  F.pb = (fd) => {
    const p = S.ui.pb; let r = null;
    if (act((t) => {
      r = BK.book(S.st, {
        ...Object.fromEntries(fd), serviceId: p.serviceId, staffId: p.staffId, startAt: p.at, problem: p.problem, intake: collect(fd, BK.questions(S.st, 'book', p.serviceId)),
        quiz: p.quiz || undefined,
      }, t);
    }, null, true)) { p.done = r.b.id; p.at = 0; p.quiz = null; render(); window.scrollTo(0, 0); }
  };
  F.pre = (fd, f, d) => {
    const b = BK.byCode(S.st, d.code);
    const answers = collect(fd, BK.questions(S.st, 'pre', b ? b.serviceId : ''));
    if (act((t) => BK.submitForm(S.st, d.code, answers, t), null, true)) { S.ui.formDone = d.code; render(); window.scrollTo(0, 0); }
  };
  F['set-basic'] = (fd) => act(() => {
    const s = S.st.settings;
    s.brand = BK.clean(fd.get('brand'), 40) || s.brand;
    const oa = BK.clean(fd.get('oaId'), 30);
    if (oa && !/^@[\w.-]{2,}$/.test(oa)) throw new BK.Oops('LINE 官方帳號 ID 要以 @ 開頭，例如 @123abcde');
    s.oaId = oa;
    const url = BK.clean(fd.get('meetUrl'), 200);
    if (url && !/^https:\/\//.test(url)) throw new BK.Oops('會議連結要是 https:// 開頭的網址');
    s.meetUrl = url;
  }, '已儲存', true);
  F['set-hours'] = (fd) => act(() => {
    const h = S.st.settings.hours;
    const slots = String(fd.get('slots') || '').split(/[,，、\s]+/).filter(Boolean).map((x) => {
      const m = /^(\d{1,2}):(\d{2})$/.exec(x);
      if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw new BK.Oops(`時段「${x}」看不懂，請寫成 14:00`);
      return `${m[1].padStart(2, '0')}:${m[2]}`;
    });
    if (!slots.length) throw new BK.Oops('至少要有一個時段');
    const sem = String(fd.get('seminar') || '').split(/[,，、]+/).map((x) => x.trim()).filter(Boolean).map((x) => {
      const m = /^(?:週|星期)?([日一二三四五六])\s*(\d{1,2}):(\d{2})$/.exec(x);
      if (!m) throw new BK.Oops(`說明會場次「${x}」看不懂，請寫成：三 19:30`);
      return [WD.indexOf(m[1]), `${m[2].padStart(2, '0')}:${m[3]}`];
    });
    h.days = fd.getAll('day').map(Number);
    h.slots = [...new Set(slots)].sort();
    h.seminar = sem;
  }, '已儲存時段', true);
  F['set-svc'] = (fd) => act(() => S.st.settings.services.forEach((x, i) => {
    x.name = BK.clean(fd.get(`s${i}-name`), 30) || x.name;
    x.minutes = Math.max(15, Math.min(480, Number(fd.get(`s${i}-minutes`)) || x.minutes));
    x.price = Math.max(0, Number(fd.get(`s${i}-price`)) || 0);
    x.cap = Math.max(1, Math.min(500, Number(fd.get(`s${i}-cap`)) || 1));
    x.form = fd.get(`s${i}-form`) === 'on';
  }), '已儲存服務', true);
  F['set-staff'] = (fd) => act(() => S.st.settings.staff.forEach((x, i) => {
    x.name = BK.clean(fd.get(`p${i}-name`), 20) || x.name;
    x.title = BK.clean(fd.get(`p${i}-title`), 20);
    x.role = ROLE[fd.get(`p${i}-role`)] ? fd.get(`p${i}-role`) : x.role;
    x.services = fd.getAll(`p${i}-svc`);
    const uid = BK.clean(fd.get(`p${i}-uid`), 64);
    if (uid && !/^U[0-9a-f]{32}$/i.test(uid) && !/^Udemo/.test(uid)) throw new BK.Oops(`${x.name} 的 LINE UID 格式不對（U 開頭、33 碼）`);
    x.lineUid = uid;
  }) || audit({ act: 'perm', text: `團隊與權限：${S.st.settings.staff.map((x) => `${x.name}＝${ROLE[x.role]}`).join('、')}` }), '已儲存團隊', true);
  F['set-prod'] = (fd) => act(() => {
    const s = S.st.settings; const list = [];
    for (let i = 0; i <= s.products.length; i += 1) {
      const name = BK.clean(fd.get(`g${i}-name`), 30);
      if (name) list.push({ id: fd.get(`g${i}-id`) || `p${Date.now().toString(36)}${i}`, name, price: Math.max(0, Number(fd.get(`g${i}-price`)) || 0) });
    }
    if (!list.length) throw new BK.Oops('至少要有一個商品');
    s.products = list;
  }, '已儲存商品', true);
  F.restore = (fd) => {
    let x = null;
    try { x = JSON.parse(fd.get('json')); } catch (e) { x = null; }
    if (!BK.validate(x)) { toast('這不是預約成交中樞的資料', 'bad'); return; }
    act((t) => { const keep = S.st.audit; S.st = BK.migrate(x); S.st.audit = keep; audit({ act: 'restore', text: `${S.st.customers.length} 位客戶` }, t); }, '已還原資料', true);
  };

  /* ---------- 綁事件 ---------- */
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) { if (e.target.id === 'modal') closeModal(); if (e.target.id === 'drawer') A['close-dr'](); return; }
    const f = A[el.dataset.act];
    if (!f) return;
    e.preventDefault();
    f(el.dataset, el, e);
  });
  document.addEventListener('change', (e) => {
    const el = e.target.closest('[data-on]');
    if (el && C[el.dataset.on]) C[el.dataset.on](el.value, el.dataset, el);
  });
  document.addEventListener('input', (e) => {
    const el = e.target.closest('[data-in]');
    if (el && I[el.dataset.in]) I[el.dataset.in](el.value, el.dataset, el);
    if (e.target.name === 'services' && $('#rule-text')) I['rule-prev']($('#rule-text').value);
  });
  document.addEventListener('submit', (e) => {
    const f = e.target.closest('form[data-form]');
    if (!f) return;
    e.preventDefault();
    if (F[f.dataset.form]) F[f.dataset.form](new FormData(f), f, f.dataset);
  });
  document.addEventListener('keydown', (e) => {
    if (S.ui.present) {
      if (e.key === 'Escape') A['pv-close']();
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { S.ui.present.i += e.key === 'ArrowRight' ? 1 : -1; renderPresent(); }
      return;
    }
    if (e.key !== 'Escape') return;
    if (!$('#modal').hidden) closeModal();
    else if (S.ui.drawer) A['close-dr']();
  });
  // 拖曳：成交看板換階段、週曆改約、問卷和話術排順序。滑鼠用瀏覽器內建的拖曳，手機用下面的觸控拖曳，放下後做的事一樣
  const dragBegin = (el) => {
    S.drag = el.dataset.drag;
    el.classList.add('dragging');
    // 週曆：標出這筆預約可以改到的格子
    if (S.drag.startsWith('b:')) {
      const id = S.drag.slice(2); const t = now();
      document.querySelectorAll('[data-drop^="slot:"][data-open]').forEach((z) => { if (BK.canMove(S.st, id, Number(z.dataset.drop.slice(5)), t)) z.classList.add('can'); });
    }
  };
  const dragDone = () => { S.drag = ''; document.querySelectorAll('.dragging,.over,.can').forEach((x) => x.classList.remove('dragging', 'over', 'can')); };
  const zoneFor = (el) => {
    const z = el && el.closest && el.closest('[data-drop]');
    if (!z || !S.drag) return null;
    const [k] = S.drag.split(':'); const [zk] = z.dataset.drop.split(':');
    return (k === 'c' && zk === 'stage') || (k === 's' && zk === 's') || (k === 'q' && zk === 'q') || (k === 'b' && zk === 'slot' && z.classList.contains('can')) ? z : null;
  };
  const dropOn = (z) => {
    z.classList.remove('over');
    const [k, id] = S.drag.split(':'); const [, target] = z.dataset.drop.split(':');
    S.drag = '';
    if (k === 'c') moveTo(id, target);
    else if (k === 'b') {
      const c = BK.cust(S.st, B(id).customerId); const at = Number(target);
      act((t) => BK.reschedule(S.st, id, at, t, 'staff'), `已改到 ${BK.fmt(at)}，${c.lineUid && !c.blocked ? '已用 LINE 通知客戶' : '客戶沒有 LINE，已交給客服通知'}`, true);
    } else if (k === 'q') {
      if (id === target) return;
      const l = FM().questions.slice(); const [x] = l.splice(l.findIndex((q) => q.id === id), 1);
      l.splice(l.findIndex((q) => q.id === target), 0, x);
      saveQs(l, '已調整順序');
    } else if (id !== target) {
      act(() => {
        const l = S.st.scripts.slice(); const from = l.findIndex((s) => s.id === id);
        const [x] = l.splice(from, 1); l.splice(l.findIndex((s) => s.id === target), 0, x);
        BK.saveScripts(S.st, l);
      }, '已調整順序', true);
    }
  };
  document.addEventListener('dragstart', (e) => {
    const el = e.target.closest && e.target.closest('[data-drag]');
    if (!el) return;
    if (TD.el) { e.preventDefault(); return; } // 手機已經在觸控拖曳
    dragBegin(el);
    e.dataTransfer.setData('text/plain', S.drag);
    e.dataTransfer.effectAllowed = 'move';
  });
  document.addEventListener('dragover', (e) => { const z = zoneFor(e.target); if (!z) return; e.preventDefault(); z.classList.add('over'); });
  document.addEventListener('dragleave', (e) => { const z = zoneFor(e.target); if (z && !z.contains(e.relatedTarget)) z.classList.remove('over'); });
  document.addEventListener('drop', (e) => { const z = zoneFor(e.target); if (!z) return; e.preventDefault(); dropOn(z); });
  document.addEventListener('dragend', dragDone);

  // 手機：按住卡片 0.3 秒，卡片浮起來就可以拖；手指一開始就滑動是捲動畫面，不會拖到
  const TD = { el: null, on: false, timer: 0, x0: 0, y0: 0, x: 0, y: 0, dx: 0, dy: 0, ghost: null, zone: null, box: null, raf: 0 };
  const xScroller = (el) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      if (p.scrollWidth > p.clientWidth + 1 && /(auto|scroll)/.test(getComputedStyle(p).overflowX)) return p;
    }
    return null;
  };
  const touchReset = () => {
    clearTimeout(TD.timer); cancelAnimationFrame(TD.raf);
    if (TD.ghost) TD.ghost.remove();
    if (TD.on) { dragDone(); document.body.classList.remove('touch-drag'); }
    Object.assign(TD, { el: null, on: false, ghost: null, zone: null, box: null });
  };
  const touchMoveTo = (x, y) => {
    TD.x = x; TD.y = y;
    TD.ghost.style.transform = `translate(${x - TD.dx}px,${y - TD.dy}px) rotate(1.5deg)`;
    const z = zoneFor(document.elementFromPoint(x, y));
    if (z !== TD.zone) { if (TD.zone) TD.zone.classList.remove('over'); if (z) z.classList.add('over'); TD.zone = z; }
  };
  // 手指靠近畫面上下緣、或橫向捲動區的左右緣，就自動捲過去
  const touchScroll = () => {
    if (!TD.on) return;
    const navB = $('#nav').getBoundingClientRect().bottom; const H = window.innerHeight;
    const vy = TD.y < navB + 56 ? -Math.ceil((navB + 56 - TD.y) / 4) : TD.y > H - 64 ? Math.ceil((TD.y - H + 64) / 4) : 0;
    if (vy) window.scrollBy(0, vy);
    if (TD.box) {
      const r = TD.box.getBoundingClientRect();
      const vx = TD.x < r.left + 48 ? -Math.ceil((r.left + 48 - TD.x) / 3) : TD.x > r.right - 48 ? Math.ceil((TD.x - r.right + 48) / 3) : 0;
      if (vx) TD.box.scrollLeft += vx;
    }
    if (vy || (TD.box && TD.box.scrollLeft)) touchMoveTo(TD.x, TD.y);
    TD.raf = requestAnimationFrame(touchScroll);
  };
  document.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) { touchReset(); return; }
    const el = e.target.closest && e.target.closest('[data-drag]');
    if (!el || e.target.closest('select,input,textarea,button')) return;
    const p = e.touches[0];
    Object.assign(TD, { el, x0: p.clientX, y0: p.clientY, x: p.clientX, y: p.clientY });
    TD.timer = setTimeout(() => {
      const r = el.getBoundingClientRect();
      TD.on = true; TD.dx = TD.x - r.left; TD.dy = TD.y - r.top; TD.box = xScroller(el);
      const g = el.cloneNode(true);
      g.removeAttribute('id'); g.removeAttribute('data-drop'); g.classList.add('drag-ghost');
      g.style.width = `${r.width}px`;
      document.body.appendChild(g); TD.ghost = g;
      dragBegin(el);
      document.body.classList.add('touch-drag');
      if (navigator.vibrate) navigator.vibrate(12);
      touchMoveTo(TD.x, TD.y);
      TD.raf = requestAnimationFrame(touchScroll);
    }, 300);
  }, { passive: true });
  document.addEventListener('touchmove', (e) => {
    if (!TD.el) return;
    const p = e.touches[0];
    if (!TD.on) {
      if (Math.abs(p.clientX - TD.x0) > 8 || Math.abs(p.clientY - TD.y0) > 8) touchReset(); // 在捲動
      else { TD.x = p.clientX; TD.y = p.clientY; }
      return;
    }
    e.preventDefault();
    touchMoveTo(p.clientX, p.clientY);
  }, { passive: false });
  document.addEventListener('touchend', (e) => {
    if (!TD.el) return;
    if (TD.on) {
      e.preventDefault(); // 放開後不要再觸發點擊
      const z = TD.zone; TD.zone = null;
      if (z) dropOn(z);
    }
    touchReset();
  }, { passive: false });
  document.addEventListener('touchcancel', touchReset);
  document.addEventListener('contextmenu', (e) => { if (TD.el) e.preventDefault(); });
  window.addEventListener('hashchange', () => { S.ui.drawer = ''; closeModal(); render(); window.scrollTo(0, 0); });

  // 每分鐘跑一次自動化（真的時間在走）
  setInterval(() => {
    const out = run(now());
    if (out.length) save();
    const typing = /INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || '');
    if (out.length && $('#modal').hidden && !typing) render();
    else tickClock();
  }, 60000);

  load();
  run(now());
  save();
  render();
}());
