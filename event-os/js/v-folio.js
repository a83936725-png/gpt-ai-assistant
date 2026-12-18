/* 活動企劃營運系統：作品集。
 * 從所有活動挑「客人同意公開」的照片，依活動類型分區、編號（A1、A2…），加上方案參考，
 *   - 存成 PDF：#/folioprint 是排好版的頁面（封面、各區照片、方案、挑選單），按「列印／存成 PDF」
 *   - 線上版：內容放在網址 # 後面（跟方案頁一樣），客人打開 /event-os/folio/ 點愛心挑，挑好用 LINE 傳給我們
 *     示範圖也能放（連結只帶編號和字，客人那邊再畫）；還沒挑照片就先問要不要依類型幫忙挑
 * 挑的照片、文字存在這台裝置（下次打開還在）。 */
(function init(root) {
  const EOS = root.EOS;
  const { S, UI } = EOS;
  const { esc } = UI;

  const LS = 'eos:folio';
  const load = () => { try { return JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch (e) { return {}; } };
  const P = {
    title: '', sub: '', to: '', intro: '', note: '', phone: '', line: '', group: 'type', caps: true, prices: false, picks: {}, packs: [], fType: '', fKind: '', ...load(),
  };
  if (!P.picks || typeof P.picks !== 'object' || Array.isArray(P.picks)) P.picks = {};
  if (!Array.isArray(P.packs)) P.packs = [];
  const keep = () => { try { localStorage.setItem(LS, JSON.stringify(P)); } catch (e) { /* 存不了就算了 */ } };
  const company = () => (S.db.settings && S.db.settings.company) || '';
  const key = (e, p) => `${e.id}:${p.id}`;
  const typeIdx = (t) => { const i = EOS.TYPES.findIndex((x) => x.k === t); return i < 0 ? 99 : i; };
  // 可以放進作品集的照片：客人同意公開的（不露臉的只有佈置、參考、場勘照）
  function photos() {
    const out = [];
    S.list('events').forEach((e) => (e.photos || []).forEach((p) => { if (p && p.id && EOS.photoPublic(e, p)) out.push({ e, p, k: key(e, p) }); }));
    return out.sort((a, b) => typeIdx(a.e.type) - typeIdx(b.e.type) || (a.e.date < b.e.date ? 1 : a.e.date > b.e.date ? -1 : 0));
  }
  const hiddenCount = () => S.list('events').reduce((n, e) => n + (e.photos || []).filter((p) => !EOS.photoPublic(e, p)).length, 0);
  const tplPrice = (t) => (t.fin ? EOS.sum(t.fin.quote, (q) => EOS.num(q.qty || 1) * EOS.num(q.price)) : 0);
  // 分區：依活動類型、依活動（只寫類型和月份，不寫客人的名字）、不分區
  function sections(list) {
    const groups = new Map();
    list.forEach((x) => {
      let name = '精選作品';
      if (P.group === 'type') name = x.e.type || '其他';
      if (P.group === 'event') name = `${x.e.type || '活動'}・${Number(x.e.date.slice(0, 4))} 年 ${Number(x.e.date.slice(5, 7))} 月${x.e.form && x.e.form.theme ? `・${x.e.form.theme}` : ''}`;
      const gk = P.group === 'event' ? x.e.id : name;
      if (!groups.has(gk)) groups.set(gk, { name, items: [] });
      groups.get(gk).items.push({ url: x.p.url, cap: P.caps ? (x.p.cap || '') : '' });
    });
    return [...groups.values()];
  }
  function data(forLink) {
    const picked = photos().filter((x) => P.picks[x.k]);
    const packs = P.packs.map((id) => S.get('templates', id)).filter(Boolean).map((t) => ({ n: t.name, d: t.desc || '', p: P.prices && S.money() ? tplPrice(t) : '' }));
    return EOS.folioData({
      co: company(), title: P.title || `${company() || '我們'}的作品集`, sub: P.sub, to: P.to, intro: P.intro, phone: P.phone, line: P.line, note: P.note, sections: sections(picked), packs,
    }, { forLink });
  }
  const pickedN = () => photos().filter((x) => P.picks[x.k]).length;
  const nPhotos = (d) => d.s.reduce((x, s) => x + s.it.length, 0);
  const isDemo = (x) => !!EOS.demoArtRef(x.p.url);

  UI.views.portfolio = () => {
    const settings = S.db.settings || {};
    if (!P.phone && settings.phone) P.phone = settings.phone;
    const all = photos();
    const types = [...new Set(all.map((x) => x.e.type))];
    const list = all.filter((x) => (!P.fType || x.e.type === P.fType) && (!P.fKind || x.p.kind === P.fKind));
    const hidden = hiddenCount();
    const tpls = S.list('templates');
    const clients = S.can('clients') ? S.list('clients').map((c) => ({ v: c.name, l: c.name })) : [];
    const n = pickedN();
    const inp = (k, label, o = {}) => `<label class="field ${o.w || ''}"><span>${esc(label)}</span>${o.t === 'textarea' ? `<textarea data-fp="${k}" rows="3" placeholder="${esc(o.ph || '')}">${esc(P[k])}</textarea>` : `<input data-fp="${k}" value="${esc(P[k])}" placeholder="${esc(o.ph || '')}"${o.list ? ` list="${o.list}"` : ''}>`}</label>`;
    return `<div class="page-head"><div><h2>作品集</h2><p class="muted">挑照片做成作品集給客人看：存成 PDF，或傳線上版讓客人自己點愛心挑。只有客人同意公開的照片能放，每張都有編號（A1、A2…），客人回編號就知道是哪張。</p></div>
      <div class="actions"><a class="btn primary" href="#/folioprint">預覽／存成 PDF</a><button data-act="folioLink">傳線上版給客人</button></div></div>
      <section class="card"><h3>封面和文字</h3><div class="grid2">
        ${inp('title', '標題', { ph: `${company() || '我們'}的作品集` })}${inp('sub', '副標題', { ph: '例如：抓周・生日派對・求婚佈置' })}
        ${inp('to', '給誰（會寫「○○ 您好」）', { ph: '可以空著', list: 'folioClients' })}<datalist id="folioClients">${clients.map((c) => `<option value="${esc(c.v)}">`).join('')}</datalist>
        <div class="grid2 tight">${inp('phone', '聯絡電話')}${inp('line', 'LINE ID')}</div>
        ${inp('intro', '開頭的話', { t: 'textarea', w: 'full', ph: '例如：這是我們最近的佈置作品，喜歡哪一種風格告訴我們，我們幫您配成專屬方案。' })}
        ${inp('note', '最後想說的話', { t: 'textarea', w: 'full', ph: '例如：週末檔期比較滿，建議提早一個月預約。' })}</div></section>
      <section class="card"><h3>挑照片 <small class="muted" data-fcount>已選 ${n} 張（最多 ${EOS.FOLIO_MAX} 張）</small></h3>
        <div class="filters"><select data-fsel="fType"><option value="">全部類型</option>${types.map((t) => `<option${P.fType === t ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>
          <select data-fsel="fKind"><option value="">全部照片</option>${EOS.PHOTO_KINDS.map((k) => `<option${P.fKind === k ? ' selected' : ''}>${k}</option>`).join('')}</select>
          <select data-fsel="group">${[['type', '依活動類型分區'], ['event', '依活動分區（只寫類型和月份）'], ['none', '不分區']].map(([v, l]) => `<option value="${v}"${P.group === v ? ' selected' : ''}>${l}</option>`).join('')}</select>
          <label class="check"><input type="checkbox" data-fchk="caps"${P.caps ? ' checked' : ''}> 放照片說明</label>
          <button class="ghost small" data-act="folioAll" data-on="1">這些全選</button><button class="ghost small" data-act="folioAll" data-on="">這些取消</button></div>
        ${hidden ? `<p class="note small">另外有 ${hidden} 張照片客人沒同意公開（或不能露臉的活動照），不會出現在這裡。要用的話，到那場活動的「概要」改「照片能不能公開」。</p>` : ''}
        ${list.length ? `<div class="pickgrid">${list.map((x) => `<figure class="${P.picks[x.k] ? 'on' : ''}" data-act="folioPick" data-k="${esc(x.k)}" role="button" aria-pressed="${P.picks[x.k] ? 'true' : 'false'}" tabindex="0">${UI.img(x.p.url, x.p.cap)}
          <figcaption><b>${esc(x.p.cap || x.e.type)}</b><small>${esc(x.e.type)}・${esc(UI.md(x.e.date))}・${esc(x.p.kind || '')}</small></figcaption><i class="tick" aria-hidden="true">✓</i></figure>`).join('')}</div>`
    : UI.empty(all.length ? '這個篩選沒有照片' : '還沒有可以公開的照片。到活動頁的「照片」上傳佈置照，並在「概要」記下客人同意公開，就會出現在這裡。')}
      </section>
      <section class="card"><h3>方案參考 <small class="muted">（勾的會放在作品集最後，客人也可以點愛心說想了解）</small></h3>
        ${tpls.length ? `<div class="multi">${tpls.map((t) => `<label class="pill"><input type="checkbox" data-fpack="${esc(t.id)}"${P.packs.includes(t.id) ? ' checked' : ''}><span>${esc(t.name)}${P.prices && S.money() && tplPrice(t) ? `　${UI.nt(tplPrice(t))} 起` : ''}</span></label>`).join('')}</div>
        ${S.money() ? `<p><label class="check"><input type="checkbox" data-fchk="prices"${P.prices ? ' checked' : ''}> 顯示參考價（範本報價的合計，寫「$X 起」）</label></p>` : ''}` : '<p class="muted">還沒有活動範本。</p>'}
      </section>
      <p class="muted small">存成 PDF：按「預覽／存成 PDF」→「列印／存成 PDF」，印表機選「另存為 PDF」（手機是分享 → 列印 → 用兩指放大預覽 → 分享存檔）。線上版的照片要放在雲端（接上資料庫後上傳的照片），只存在這台裝置的照片不會出現；示範圖也可以放，客人那邊會畫出一樣的示意圖，正式給客人前記得換成真的照片。</p>
      <div class="folio-dock"><span data-fcount="short">${n ? `已選 <b>${n}</b> 張` : '還沒挑照片'}</span><a class="btn ghost" href="#/folioprint">預覽／存成 PDF</a><button class="primary" data-act="folioLink">傳線上版給客人</button></div>`;
  };
  document.addEventListener('input', (e) => {
    const k = e.target.dataset && e.target.dataset.fp;
    if (!k) return;
    P[k] = e.target.value; keep();
  });
  document.addEventListener('change', (e) => {
    const d = e.target.dataset || {};
    if (d.fsel) { P[d.fsel] = e.target.value; keep(); UI.render(); }
    if (d.fchk) { P[d.fchk] = e.target.checked; keep(); if (d.fchk === 'prices') UI.render(); }
    if (d.fpack) {
      P.packs = P.packs.filter((x) => x !== d.fpack);
      if (e.target.checked) P.packs.push(d.fpack);
      keep();
    }
  });
  const countText = () => {
    const n = pickedN();
    document.querySelectorAll('[data-fcount]').forEach((c) => {
      if (c.dataset.fcount === 'short') c.innerHTML = n ? `已選 <b>${n}</b> 張` : '還沒挑照片';
      else c.textContent = `已選 ${n} 張（最多 ${EOS.FOLIO_MAX} 張）`;
    });
  };
  UI.acts.folioPick = (el) => {
    const k = el.dataset.k;
    if (!P.picks[k] && pickedN() >= EOS.FOLIO_MAX) throw new Error(`最多放 ${EOS.FOLIO_MAX} 張，先取消幾張`);
    if (P.picks[k]) delete P.picks[k]; else P.picks[k] = true;
    keep();
    el.classList.toggle('on', !!P.picks[k]);
    el.setAttribute('aria-pressed', P.picks[k] ? 'true' : 'false');
    countText();
  };
  document.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset && e.target.dataset.act === 'folioPick') { e.preventDefault(); e.target.click(); }
  });
  UI.acts.folioAll = (el) => {
    const on = !!el.dataset.on;
    const list = photos().filter((x) => (!P.fType || x.e.type === P.fType) && (!P.fKind || x.p.kind === P.fKind));
    list.forEach((x) => { if (on && pickedN() < EOS.FOLIO_MAX) P.picks[x.k] = true; if (!on) delete P.picks[x.k]; });
    keep(); UI.render();
    if (on && pickedN() >= EOS.FOLIO_MAX) UI.toast(`最多放 ${EOS.FOLIO_MAX} 張，多的沒有選進去`);
  };
  // 從活動頁來：同類型、客人同意公開的照片先挑好（這場的排前面，最多 12 張），「給誰」先填好
  UI.folioForEvent = (ev) => {
    const c = S.get('clients', ev.clientId);
    const pool = photos().filter((x) => x.e.type === ev.type);
    const mine = pool.filter((x) => x.e.id === ev.id);
    const pick = [...mine, ...pool.filter((x) => x.e.id !== ev.id)].slice(0, 12);
    P.to = (ev.form && ev.form.contact) || (c && (c.contact || c.name)) || '';
    P.fType = ev.type; P.fKind = ''; P.group = 'type';
    P.picks = Object.fromEntries(pick.map((x) => [x.k, true]));
    keep();
    const online = nPhotos(data(true));
    return {
      n: pick.length, mine: Math.min(mine.length, 12), online, demo: pick.filter(isDemo).length, to: P.to,
    };
  };
  // 從客戶頁來：「給誰」先填好
  UI.acts.folioFor = (el) => {
    const c = S.get('clients', el.dataset.client);
    if (c) { P.to = c.contact || c.name; keep(); }
    UI.go('#/portfolio');
  };

  /* ---------- 排好版的頁面（存成 PDF） ---------- */
  UI.views.folioprint = () => {
    const d = data(false);
    UI.after = () => {
      document.body.classList.add('folio-printing');
      // 存 PDF 時預設檔名用作品集的標題
      if (!baseTitle) baseTitle = document.title;
      document.title = String(d.t || '作品集').replace(/[\\/:*?"<>|]/g, ' ').slice(0, 60);
    };
    const n = d.s.reduce((x, s) => x + s.it.length, 0);
    return `<div class="noprint folio-bar"><button class="primary" data-act="print">列印／存成 PDF</button><a class="btn ghost" href="#/portfolio">← 回去挑照片</a>
      <span class="muted small">${n ? `${n} 張照片、${d.s.length} 區${d.pk.length ? `、${d.pk.length} 個方案` : ''}。印表機選「另存為 PDF」，紙張 A4。` : '還沒有挑照片，回去勾幾張。'}</span></div>
      <article class="folio">${EOS.folioHtml(d, { img: (p) => UI.img(p.url, p.c), sheet: true })}</article>`;
  };
  let baseTitle = '';
  window.addEventListener('hashchange', () => {
    if (/^#\/folioprint/.test(location.hash)) return;
    document.body.classList.remove('folio-printing');
    if (baseTitle) { document.title = baseTitle; baseTitle = ''; }
  });

  /* ---------- 線上版連結 ---------- */
  // 還沒挑照片：依類型幫忙挑（每類最新的 12 張；「給誰」是客戶、填過想辦的活動，就把那一類標出來）
  function quickPick() {
    const all = photos();
    if (!all.length) throw new Error('還沒有可以公開的照片。到活動頁的「照片」上傳佈置照，並在「概要」記下客人同意公開，就能放進作品集。');
    const types = [...new Set(all.map((x) => x.e.type))];
    const who = P.to ? S.list('clients').find((c) => c.name === P.to || c.contact === P.to) : null;
    const want = who && types.includes(who.wantType) ? who.wantType : '';
    const per = (t) => all.filter((x) => x.e.type === t).length;
    const { form, close } = UI.modal('先挑幾張照片', `<p>還沒有挑照片。要不要先幫你挑好？選一個類型，放最新的 12 張；之後在下面可以再加減。</p>
      <div class="qp">${types.map((t) => `<button type="button" class="${t === want ? 'primary' : ''}" data-qp="${esc(t)}">${esc(t)} <small>${per(t)} 張</small></button>`).join('')}
        ${types.length > 1 ? '<button type="button" data-qp="*">每一類各 4 張</button>' : ''}</div>
      ${want ? `<p class="muted small">${esc(P.to)} 想辦「${esc(want)}」，先幫你標出來了。</p>` : ''}
      <p><button type="button" class="ghost" data-qp="">我自己挑</button></p>`, { cancel: '關閉' });
    form.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-qp]');
      if (!b) return;
      const t = b.dataset.qp;
      close();
      if (!t) { UI.render(); setTimeout(() => { const g = document.querySelector('.pickgrid'); if (g) g.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 50); return; }
      const pick = t === '*' ? types.flatMap((x) => all.filter((y) => y.e.type === x).slice(0, 4)) : all.filter((x) => x.e.type === t).slice(0, 12);
      P.picks = Object.fromEntries(pick.map((x) => [x.k, true]));
      if (t !== '*') P.fType = t;
      keep();
      UI.render();
      try { await shareLink(); } catch (err) { UI.toast(err.message); }
    });
  }
  async function shareLink() {
    const all = data(false);
    const d = data(true);
    const total = nPhotos(all);
    const ok = nPhotos(d);
    if (!ok) throw new Error('挑的照片都只存在這台裝置，線上版放不了。接上資料庫後上傳的照片才能用，或是改用「預覽／存成 PDF」。');
    const demoN = photos().filter((x) => P.picks[x.k] && isDemo(x)).length;
    const url = `${location.origin}${location.pathname.replace(/[^/]*$/, '')}folio/#d=${await EOS.planEncode(d)}`;
    const msg = `${P.to ? `${P.to} 您好，` : '您好，'}這是我們整理的作品集「${d.t}」，喜歡的照片點一下 ♡，挑好按「告訴我們」就會用 LINE 傳給我們：\n${url}`;
    const { form } = UI.shareText('傳作品集給客人', msg, {
      intro: `客人不用登入，只看得到這份作品集。照片或文字改了要重新產生一次。${ok < total ? `另外 ${total - ok} 張只存在這台裝置，線上版不會出現（存成 PDF 可以）。` : ''}`, done: '已複製，到 LINE 貼給客人', rows: 5,
    });
    const thumbs = d.s.flatMap((x) => x.it).slice(0, 6).map((p) => `<img src="${esc(EOS.photoSrc(p))}" alt="" loading="lazy">`).join('');
    form.querySelector('textarea').insertAdjacentHTML('beforebegin', `<div class="folio-sum"><div class="thumbs">${thumbs}${ok > 6 ? `<span>＋${ok - 6}</span>` : ''}</div>
      <div class="meta"><b>${esc(d.t)}</b>${d.to ? `<span>給 ${esc(d.to)}</span>` : ''}<small>${ok} 張照片・${d.s.length} 區${d.pk.length ? `・${d.pk.length} 個方案` : ''}</small></div></div>
      ${demoN ? `<p class="note warn small">裡面有 ${demoN} 張是示範圖（畫出來的示意圖）：可以先傳給自己看看效果，正式給客人之前換成真的活動照片。</p>` : ''}`);
    form.querySelector('.row-actions').insertAdjacentHTML('beforeend', `<a class="btn ghost small" href="${esc(url)}" target="_blank" rel="noopener">先預覽</a>`);
    if (url.length > 4500) form.querySelector('textarea').insertAdjacentHTML('beforebegin', '<p class="note warn small">這個連結很長，LINE 可能傳不完整，可以少挑一些照片。</p>');
  }
  UI.acts.folioLink = async () => {
    if (!pickedN()) { quickPick(); return; }
    await shareLink();
  };
}(typeof globalThis !== 'undefined' ? globalThis : this));
