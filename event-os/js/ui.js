/* 活動企劃營運系統：畫面共用的小工具（路由、表單、編輯中的草稿、對話框、提示）。 */
(function init(root) {
  const EOS = root.EOS;
  const { S } = EOS;
  const UI = { views: {}, acts: {}, draft: null };
  EOS.UI = UI;

  /* ---------- 文字、數字、日期 ---------- */
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
  const nt = (v) => { const n = Math.round(EOS.num(v)); return `${n < 0 ? '−' : ''}$${Math.abs(n).toLocaleString('en-US')}`; };
  // 單價：不是整數就留一位小數（紙杯 1.5 元、A4 0.5 元）
  const ntu = (v) => { const n = EOS.num(v); return Number.isInteger(n) ? nt(n) : `$${n.toFixed(n < 1 ? 2 : 1).replace(/0$/, '')}`; };
  const pct = (v) => `${(EOS.num(v) * 100).toFixed(1)}%`;
  const md = (d) => (d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}` : '');
  const dateW = (d) => (d ? `${md(d)}（${EOS.weekday(d)}）` : '');
  const monthName = (m) => `${m.slice(0, 4)} 年 ${Number(m.slice(5, 7))} 月`;
  const dday = (d) => {
    const n = EOS.diffDays(d, EOS.today());
    if (n === 0) return '<b class="dd now">今天</b>';
    return n > 0 ? `<b class="dd">D-${n}</b>` : `<b class="dd past">${-n} 天前</b>`;
  };
  Object.assign(UI, {
    esc, nt, ntu, pct, md, dateW, monthName, dday,
  });

  /* ---------- 小元件 ---------- */
  // 時間戳記（毫秒）→ 台北時間「12/18 14:30」
  UI.stamp = (t) => {
    if (!t) return '';
    const d = new Date(Number(t) + 8 * 3600e3);
    return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
  };
  UI.chip = (text, color, cls = '') => `<span class="chip ${cls}" style="--c:${color || '#888'}">${esc(text)}</span>`;
  // 設備與服務需求：勾選＋每一項的注記
  //   UI.needsField：資料頁（客戶、活動需求單），改了要按「儲存」
  //   UI.needsPick／UI.needsFrom：對話框（新增客戶）
  const needKeys = (rec) => [...new Set([...EOS.NEEDS, ...EOS.needsOf(rec).map((x) => x.k)])];
  const needPh = (k) => (k === '其他' ? '寫下其他需求' : '注記：數量、規格（例如 2 支無線）');
  UI.needsField = (rec, ro) => {
    const on = new Set(Array.isArray(rec.needs) ? rec.needs : []);
    const note = (rec.needNote && typeof rec.needNote === 'object') ? rec.needNote : {};
    return `<div class="needs">${needKeys(rec).map((k) => `<div class="need"><label class="check"><input type="checkbox" data-multi="needs" value="${esc(k)}"${on.has(k) ? ' checked' : ''}${ro ? ' disabled' : ''}> ${esc(k)}</label>
      <input type="text" data-f="needNote.${esc(k)}" value="${esc(note[k] || '')}" placeholder="${esc(needPh(k))}" aria-label="${esc(k)} 注記" maxlength="100"${ro ? ' disabled' : ''}></div>`).join('')}</div>`;
  };
  UI.needsPick = (rec = {}) => {
    const on = new Set(Array.isArray(rec.needs) ? rec.needs : []);
    const note = rec.needNote || {};
    return `<div class="needs">${EOS.NEEDS.map((k, i) => `<div class="need"><label class="check"><input type="checkbox" name="needs" data-many="1" value="${esc(k)}"${on.has(k) ? ' checked' : ''}> ${esc(k)}</label>
      <input type="text" name="nn${i}" value="${esc(note[k] || '')}" placeholder="${esc(needPh(k))}" aria-label="${esc(k)} 注記" maxlength="100"></div>`).join('')}</div>`;
  };
  UI.needsFrom = (f) => {
    const needNote = {};
    EOS.NEEDS.forEach((k, i) => { const n = String(f[`nn${i}`] || '').trim(); if (n) needNote[k] = n; });
    return EOS.needsCopy({ needs: f.needs || [], needNote });
  };
  // 示範資料的「範例」標籤（設定裡可以一鍵清除）
  UI.demoTag = (r) => (r && r.demo ? ' <span class="chip demo-tag" title="示範資料：負責人可以在「設定」一鍵清除">範例</span>' : '');
  // 印章風的小方塊（一個字），代替圖示
  UI.seal = (t, color) => `<span class="seal"${color ? ` style="--c:${color}"` : ''} aria-hidden="true">${esc(String(t || '').slice(0, 1))}</span>`;
  UI.typeChip = (t) => UI.chip(t || '其他', EOS.typeLine(t).color);
  UI.statusChip = (k) => { const s = EOS.statusOf(k); return UI.chip(s.name, s.color, 'solid'); };
  UI.bar = (p, color) => `<div class="bar"><i style="width:${Math.max(0, Math.min(100, p))}%;${color ? `background:${color}` : ''}"></i></div>`;
  UI.empty = (text, btn = '') => `<div class="empty"><p>${text}</p>${btn}</div>`;
  UI.kpi = (label, value, sub = '', cls = '') => `<div class="kpi ${cls}"><span>${label}</span><b>${value}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
  UI.stars = (n) => '★★★★★'.slice(0, EOS.num(n)) + '☆☆☆☆☆'.slice(0, 5 - EOS.num(n));
  UI.staffName = (id) => { const s = S.get('staff', id); return s ? s.name : ''; };
  UI.clientName = (id) => { const c = S.get('clients', id); return c ? c.name : ''; };
  UI.vendorName = (id) => { const v = S.get('vendors', id); return v ? v.name : ''; };
  UI.supply = (id) => S.get('supplies', id);
  // 照片：單機模式的 local:xxx 之後再換成真正的圖
  UI.img = (url, alt = '', cls = '') => (url && url.startsWith('local:') ? `<img class="${cls}" data-src="${esc(url)}" alt="${esc(alt)}" loading="lazy">` : `<img class="${cls}" src="${esc(url)}" alt="${esc(alt)}" loading="lazy">`);
  UI.hydrate = () => {
    document.querySelectorAll('img[data-src]').forEach(async (im) => {
      const u = im.getAttribute('data-src'); im.removeAttribute('data-src');
      im.src = await S.photoSrc(u);
    });
  };

  /* ---------- 物件路徑（a.b.0.c） ---------- */
  UI.getPath = (o, p) => p.split('.').reduce((x, k) => (x == null ? undefined : x[k]), o);
  UI.setPath = (o, p, v) => {
    const ks = p.split('.');
    let x = o;
    ks.slice(0, -1).forEach((k, i) => {
      if (x[k] == null || typeof x[k] !== 'object') x[k] = /^\d+$/.test(ks[i + 1]) ? [] : {};
      x = x[k];
    });
    x[ks[ks.length - 1]] = v;
  };

  /* ---------- 編輯草稿：改了還沒存，底下會出現「儲存」 ---------- */
  // 同一筆資料重畫時保留還沒存的修改
  UI.edit = (col, rec) => {
    const key = `${col}:${rec.id || 'new'}`;
    if (!UI.draft || UI.draft.key !== key || (!UI.draft.dirty && UI.draft.rev !== rec.rev)) {
      UI.draft = {
        key, col, rec: JSON.parse(JSON.stringify(rec)), dirty: false, rev: rec.rev,
      };
    }
    return UI.draft.rec;
  };
  UI.dirty = () => {
    if (!UI.draft) return;
    UI.draft.dirty = true;
    document.body.classList.add('has-save');
  };
  UI.saveDraft = async () => {
    const d = UI.draft;
    if (!d) return null;
    const btn = document.querySelector('#savebar .primary');
    if (btn) btn.disabled = true;
    try {
      const saved = await S.save(d.col, d.rec);
      UI.draft = {
        key: `${d.col}:${saved.id}`, col: d.col, rec: JSON.parse(JSON.stringify(saved)), dirty: false, rev: saved.rev,
      };
      document.body.classList.remove('has-save');
      UI.toast('已儲存');
      UI.render();
      return saved;
    } catch (e) {
      UI.toast(e.message, 'err');
      if (/最新的版本/.test(e.message)) { UI.draft = null; document.body.classList.remove('has-save'); UI.render(); }
      return null;
    } finally { if (btn) btn.disabled = false; }
  };
  UI.discard = () => { UI.draft = null; document.body.classList.remove('has-save'); UI.render(); };

  // 表單欄位：f 是草稿裡的路徑；ro 唯讀
  UI.field = (o) => {
    const {
      label, f, v, t = 'text', opts = [], ro, req, ph = '', w = '', hint = '', rr, rows = 3,
    } = o;
    const id = `f_${String(f).replace(/\W/g, '_')}`;
    const common = `id="${id}" data-f="${esc(f)}"${t === 'number' ? ' data-t="n"' : ''}${rr ? ' data-rr="1"' : ''}${ro ? ' disabled' : ''}`;
    let input;
    if (t === 'select') {
      const list = opts.map((x) => (typeof x === 'object' ? x : { v: x, l: x }));
      input = `<select ${common}><option value="">${ph || '請選擇'}</option>${list.map((x) => `<option value="${esc(x.v)}"${String(x.v) === String(v == null ? '' : v) ? ' selected' : ''}>${esc(x.l)}</option>`).join('')}</select>`;
    } else if (t === 'textarea') {
      input = `<textarea ${common} rows="${Number(rows) || 3}" placeholder="${esc(ph)}">${esc(v)}</textarea>`;
    } else if (t === 'multi') {
      const cur = Array.isArray(v) ? v : [];
      const list = opts.map((x) => (typeof x === 'object' ? x : { v: x, l: x }));
      input = `<div class="multi">${list.map((x) => `<label class="pill"><input type="checkbox" data-multi="${esc(f)}" value="${esc(x.v)}"${cur.includes(x.v) ? ' checked' : ''}${ro ? ' disabled' : ''}><span>${esc(x.l)}</span></label>`).join('')}</div>`;
    } else if (t === 'check') {
      return `<label class="check"><input type="checkbox" ${common} data-t="b"${v ? ' checked' : ''}> ${esc(label)}</label>`;
    } else {
      input = `<input ${common} type="${t === 'tel' ? 'tel' : t}" value="${esc(v)}" placeholder="${esc(ph)}"${t === 'number' ? ' inputmode="decimal" step="any"' : ''}>`;
    }
    return `<label class="field ${w}" for="${id}"><span>${esc(label)}${req ? ' <em>*</em>' : ''}</span>${input}${hint ? `<small>${hint}</small>` : ''}</label>`;
  };
  // 草稿裡的欄位（自動帶入目前的值）
  UI.ff = (rec, f, label, o = {}) => UI.field({
    ...o, label, f, v: UI.getPath(rec, f),
  });

  /* ---------- 對話框、提示 ---------- */
  UI.toast = (msg, kind = '') => {
    const t = document.getElementById('toast');
    t.textContent = msg; t.className = `show ${kind}`;
    clearTimeout(UI.toastT);
    UI.toastT = setTimeout(() => { t.className = ''; }, kind === 'err' ? 5000 : 2200);
  };
  // 表單對話框：onSubmit(資料) 回傳 false 就不關
  UI.modal = (title, body, { onSubmit, ok = '確定', wide, cancel = '取消', danger } = {}) => {
    const m = document.getElementById('modal');
    m.innerHTML = `<form class="dialog${wide ? ' wide' : ''}" novalidate><header><h3>${esc(title)}</h3><button type="button" class="x" data-close aria-label="關閉">×</button></header>
      <div class="body">${body}</div><p class="err" hidden></p>
      <footer>${cancel ? `<button type="button" class="ghost" data-close>${cancel}</button>` : ''}${onSubmit ? `<button class="${danger ? 'danger' : 'primary'}">${ok}</button>` : ''}</footer></form>`;
    m.classList.add('open');
    const form = m.querySelector('form');
    const close = () => { m.classList.remove('open'); m.innerHTML = ''; };
    m.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
    const first = form.querySelector('input:not([type=checkbox]),select,textarea');
    if (first) setTimeout(() => first.focus(), 30);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = {};
      form.querySelectorAll('[name]').forEach((el) => {
        if (el.type === 'checkbox') {
          if (el.dataset.many) { data[el.name] = data[el.name] || []; if (el.checked) data[el.name].push(el.value); } else data[el.name] = el.checked;
        } else if (el.type === 'file') data[el.name] = el.files;
        else data[el.name] = el.type === 'number' ? (el.value === '' ? '' : Number(el.value)) : el.value.trim();
      });
      const err = form.querySelector('.err');
      const btn = form.querySelector('footer button:last-child');
      btn.disabled = true;
      try {
        const r = await onSubmit(data, form);
        if (r !== false) close();
      } catch (ex) { err.hidden = false; err.textContent = ex.message; } finally { btn.disabled = false; }
    });
    return { close, form };
  };
  // 電腦上按 Esc：先關照片大圖，再關對話框（和按「×」一樣，確認視窗就當作取消）
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.isComposing) return;
    const lb = document.getElementById('lightbox');
    if (lb && !lb.hidden) { lb.hidden = true; e.preventDefault(); return; }
    const x = document.querySelector('#modal.open [data-close]');
    if (x) { e.preventDefault(); x.click(); }
  });
  UI.confirm = (title, text, ok = '確定', danger = false) => new Promise((resolve) => {
    let done = false;
    const { form } = UI.modal(title, `<p>${text}</p>`, { ok, danger, onSubmit: () => { done = true; resolve(true); } });
    form.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => { if (!done) resolve(false); }));
  });
  // 對話框裡的欄位（用 name）
  UI.mf = (name, label, o = {}) => {
    const {
      t = 'text', v = '', opts = [], req, ph = '', w = '', hint = '',
    } = o;
    let input;
    if (t === 'select') {
      const list = opts.map((x) => (typeof x === 'object' ? x : { v: x, l: x }));
      input = `<select name="${name}">${o.noBlank ? '' : `<option value="">${ph || '請選擇'}</option>`}${list.map((x) => `<option value="${esc(x.v)}"${String(x.v) === String(v) ? ' selected' : ''}>${esc(x.l)}</option>`).join('')}</select>`;
    } else if (t === 'textarea') input = `<textarea name="${name}" rows="3" placeholder="${esc(ph)}">${esc(v)}</textarea>`;
    else if (t === 'check') return `<label class="check"><input type="checkbox" name="${name}"${v ? ' checked' : ''}> ${esc(label)}</label>`;
    else if (t === 'many') {
      const cur = Array.isArray(v) ? v : [];
      input = `<div class="multi">${opts.map((x) => (typeof x === 'object' ? x : { v: x, l: x })).map((x) => `<label class="pill"><input type="checkbox" name="${name}" data-many="1" value="${esc(x.v)}"${cur.includes(x.v) ? ' checked' : ''}><span>${esc(x.l)}</span></label>`).join('')}</div>`;
    } else input = `<input name="${name}" type="${t}" value="${esc(v)}" placeholder="${esc(ph)}"${req ? ' required' : ''}${t === 'number' ? ' step="any" inputmode="decimal"' : ''}${o.attrs || ''}>`;
    return `<label class="field ${w}"><span>${esc(label)}${req ? ' <em>*</em>' : ''}</span>${input}${hint ? `<small>${hint}</small>` : ''}</label>`;
  };
  // 一段要傳給別人的文字：可以先改、一鍵複製、或用 LINE 傳（預約提醒、空檔、問卷和作品集連結）
  UI.shareText = (title, text, { intro = '', done = '已複製', rows = 10 } = {}) => {
    const { form } = UI.modal(title, `${intro ? `<p class="muted small">${intro}</p>` : ''}<textarea name="txt" rows="${rows}" class="mono">${esc(text)}</textarea>
      <p class="row-actions"><a class="btn line" data-line-share target="_blank" rel="noopener" href="${esc(EOS.lineShareUrl(text))}">用 LINE 傳送</a><span class="muted small">手機會打開 LINE，選要傳給誰</span></p>`, {
      ok: '複製文字',
      cancel: '關閉',
      wide: true,
      onSubmit: async (f) => {
        if (!(await UI.copyText(f.txt))) throw new Error('這個瀏覽器不能自動複製，請長按文字框全選後複製');
        UI.toast(done);
      },
    });
    const ta = form.querySelector('textarea');
    const share = form.querySelector('[data-line-share]');
    ta.addEventListener('input', () => { share.href = EOS.lineShareUrl(ta.value); });
    return { form, ta, share };
  };
  UI.need = (v, msg) => { if (v === undefined || v === null || String(v).trim() === '') throw new Error(msg); return v; };

  /* ---------- 匯出 ---------- */
  UI.download = (name, text, type = 'text/plain') => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  // Excel 打開不會亂碼（前面加 BOM）
  UI.csv = (name, rows) => {
    UI.download(name, EOS.toCsv(rows), 'text/csv;charset=utf-8');
  };

  /* ---------- 路由 ---------- */
  UI.parse = () => {
    const h = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
    const [page = '', a = '', b = ''] = h.split('/');
    return { page: page || 'dash', a, b };
  };
  UI.go = (hash) => { if (location.hash === hash) UI.render(); else location.hash = hash; };
  UI.render = () => { if (UI.draw) UI.draw(); };

  // 草稿欄位的輸入
  function onInput(e) {
    const el = e.target;
    if (!UI.draft) return;
    if (el.dataset.multi) {
      const p = el.dataset.multi;
      const cur = new Set(UI.getPath(UI.draft.rec, p) || []);
      if (el.checked) cur.add(el.value); else cur.delete(el.value);
      UI.setPath(UI.draft.rec, p, [...cur]);
      UI.dirty();
      return;
    }
    const p = el.dataset.f;
    if (!p) return;
    let v = el.value;
    if (el.dataset.t === 'n') v = v === '' ? '' : Number(v);
    if (el.dataset.t === 'b') v = el.checked;
    UI.setPath(UI.draft.rec, p, v);
    UI.dirty();
    if (e.type === 'change' && (el.dataset.rr || el.tagName === 'SELECT' || el.type === 'checkbox')) UI.render();
  }
  /* ---------- 手機上表格變卡片 ---------- */
  // 可以編輯的表格（報價、成本、收款、物資、廠商、流程表、範本……）在手機上一列變一張卡片，
  // 每一格上面要顯示欄位名稱：從表頭抄到每一格的 data-l，CSS 在窄螢幕用它當小標題
  UI.cardLabels = (root) => {
    (root || document).querySelectorAll('table.tbl.edit').forEach((t) => {
      const heads = [...t.querySelectorAll('thead th')].map((th) => th.textContent.replace(/\s+/g, ' ').trim());
      t.querySelectorAll('tbody > tr, tfoot > tr').forEach((tr) => {
        const foot = tr.parentNode.tagName === 'TFOOT';
        let c = 0;
        [...tr.children].forEach((td) => {
          if (!td.hasAttribute('data-l')) td.setAttribute('data-l', foot ? '' : heads[c] || '');
          c += td.colSpan || 1;
        });
      });
    });
  };
  UI.listen = () => {
    // 換頁、加一列、跳出視窗都會改畫面：有新的表格列就補上欄位名稱
    if (typeof MutationObserver !== 'undefined') {
      new MutationObserver(() => UI.cardLabels(document)).observe(document.body, { childList: true, subtree: true });
    }
    document.addEventListener('input', (e) => { if (e.target.closest('#main')) onInput(e); });
    document.addEventListener('change', (e) => { if (e.target.closest('#main') && (e.target.dataset.rr || e.target.tagName === 'SELECT' || e.target.type === 'checkbox')) onInput(e); });
    document.addEventListener('click', (e) => {
      const a = e.target.closest('[data-act]');
      if (a) {
        e.preventDefault();
        const fn = UI.acts[a.dataset.act];
        if (fn) Promise.resolve(fn(a, e)).catch((ex) => UI.toast(ex.message, 'err'));
        return;
      }
      const g = e.target.closest('[data-go]');
      if (g && !e.target.closest('input,select,textarea,label.check')) { e.preventDefault(); UI.go(g.dataset.go); }
    });
  };
  // 陣列裡加一列、刪一列、上下移
  UI.acts.add = (el) => {
    const p = el.dataset.path;
    const list = UI.getPath(UI.draft.rec, p) || [];
    list.push(JSON.parse(el.dataset.row || '{}'));
    UI.setPath(UI.draft.rec, p, list); UI.dirty(); UI.render();
  };
  UI.acts.del = (el) => {
    const list = UI.getPath(UI.draft.rec, el.dataset.path) || [];
    list.splice(Number(el.dataset.i), 1); UI.dirty(); UI.render();
  };
  UI.acts.move = (el) => {
    const list = UI.getPath(UI.draft.rec, el.dataset.path) || [];
    const i = Number(el.dataset.i); const j = i + Number(el.dataset.d);
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]]; UI.dirty(); UI.render();
  };
  /* ---------- 需求單欄位編輯（範本和每場活動共用） ---------- */
  // path：草稿裡欄位清單的路徑（活動是 formDef、範本是 form）
  const optsText = (o) => (Array.isArray(o) ? o.join('、') : '');
  UI.formEditor = (path, def, ro) => {
    const hasOpts = (t) => t === 'select' || t === 'multi';
    const rows = (def || []).map((fd, i) => `<tr><td>${UI.field({
      f: `${path}.${i}.label`, v: fd.label, ro, label: '', ph: '欄位名稱',
    })}</td><td>${UI.field({
      f: `${path}.${i}.t`, v: fd.t || 'text', t: 'select', opts: EOS.FORM_TYPES, ro, label: '', rr: 1,
    })}</td><td>${hasOpts(fd.t) ? `<input data-opts="${esc(`${path}.${i}`)}" value="${esc(optsText(fd.opts))}" placeholder="用、隔開，例如：要、不要"${ro ? ' disabled' : ''}>` : '<small class="muted">—</small>'}</td>
      <td class="nowrap">${ro ? '' : `<button class="icon" data-act="move" data-path="${esc(path)}" data-i="${i}" data-d="-1" title="上移">↑</button><button class="icon" data-act="move" data-path="${esc(path)}" data-i="${i}" data-d="1" title="下移">↓</button><button class="icon" data-act="del" data-path="${esc(path)}" data-i="${i}" title="刪除這個欄位">✕</button>`}</td></tr>`).join('');
    return `<div class="table-wrap"><table class="tbl edit formdef"><thead><tr><th>欄位名稱</th><th>類型</th><th>選項</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
      ${ro ? '' : `<button class="ghost small" data-act="addFormRow" data-path="${esc(path)}">＋ 加一個欄位</button>`}`;
  };
  UI.acts.addFormRow = (el) => {
    const list = UI.getPath(UI.draft.rec, el.dataset.path) || [];
    list.push({ k: EOS.uid('x'), label: '', t: 'text' });
    UI.setPath(UI.draft.rec, el.dataset.path, list); UI.dirty(); UI.render();
    const inputs = document.querySelectorAll(`[data-f^="${el.dataset.path}."][data-f$=".label"]`);
    if (inputs.length) inputs[inputs.length - 1].focus();
  };
  document.addEventListener('input', (e) => {
    const p = e.target.dataset && e.target.dataset.opts;
    if (!p || !UI.draft) return;
    const fd = UI.getPath(UI.draft.rec, p);
    if (!fd) return;
    fd.opts = e.target.value.split(/[、,，\n]+/).map((x) => x.trim()).filter(Boolean).slice(0, 40);
    UI.dirty();
  });
  // 需求單上的一個欄位（依類型換成對的輸入方式）
  UI.formField = (rec, fd, ro) => {
    const f = `form.${fd.k}`;
    if (fd.t === 'yesno') return UI.ff(rec, f, fd.label, { t: 'select', opts: ['是', '否'], ro });
    if (fd.t === 'multi') return `<div class="full">${UI.ff(rec, f, fd.label, { t: 'multi', opts: fd.opts || [], ro })}</div>`;
    return UI.ff(rec, f, fd.label, {
      t: fd.t === 'tel' ? 'tel' : fd.t, opts: fd.opts || [], ro, w: fd.t === 'textarea' ? 'full' : '',
    });
  };
  // 需求單的值變成一行字（複選是陣列）
  UI.formValue = (v) => (Array.isArray(v) ? v.join('、') : String(v == null ? '' : v));

  UI.acts.save = () => UI.saveDraft();
  UI.acts.discard = () => UI.discard();
  UI.acts.print = () => window.print();
}(typeof globalThis !== 'undefined' ? globalThis : this));
