/* 活動企劃營運系統：方案價目表。
 * 在活動範本勾「放上價目表」、填給客人看的價格和內容，公開的價目表網頁（menu/）就會跟著變，不用另外改網頁。
 * 這一頁：預覽、複製連結傳給客人、改價目表的標題、說明和 LINE 官方帳號連結（負責人）。
 * 價目表只放名稱、價格、內容、加購，不會放成本；網頁要接上資料庫（雲端模式）客人才打得開。 */
(function init(root) {
  const EOS = root.EOS;
  const { S, UI } = EOS;
  const { esc } = UI;
  const nt = (v) => `$${Math.round(EOS.num(v)).toLocaleString('en-US')}`;
  const pageUrl = () => `${location.origin}${location.pathname.replace(/[^/]*$/, '')}menu/`;

  /* ---------- 範本頁的「放上價目表」卡片 ---------- */
  UI.menuCard = (t, ro) => {
    const m = t.menu || {};
    const money = S.money();
    const q = money && t.fin ? EOS.sum(t.fin.quote, (x) => EOS.num(x.qty) * EOS.num(x.price)) : 0;
    // 可以用的照片：同類型活動、可以公開的照片（照肖像權的設定；網址要是雲端圖片或 https）
    const pics = S.list('events').filter((e) => e.type === t.type)
      .flatMap((e) => (e.photos || []).filter((p) => EOS.photoPublic(e, p)).map((p) => ({ url: p.url, cap: `${e.title}・${p.cap || ''}` })))
      .filter((p) => EOS.MENU_PHOTO.test(p.url || '')).slice(0, 8);
    return `<section class="card" id="menu"><h3>放上方案價目表 <small class="muted">（勾了之後，客人看的價目表網頁就會出現這個方案）</small><a class="more" href="#/menu">看價目表 →</a></h3>
      ${UI.ff(t, 'menu.pub', '放上價目表（客人看得到）', { t: 'check', ro })}
      <div class="grid3">${UI.ff(t, 'menu.name', '給客人看的方案名稱', { ro, ph: t.name || '', hint: '空白就用範本名稱' })}
        ${UI.field({
    f: 'menu.price', v: m.price, t: 'number', ro, rr: 1, label: '價格（元）', hint: money && q ? `報價項目合計 ${nt(q)}；填 0 會顯示「價格請洽詢」` : '填 0 會顯示「價格請洽詢」',
  })}
        ${UI.field({
    f: 'menu.from', v: m.from === false || m.from === 'no' ? 'no' : '', t: 'select', opts: [{ v: 'no', l: '固定價（不加「起」）' }], ph: '價格後面加「起」（例如 8,800 起）', ro, label: '價格寫法',
  })}
        ${UI.ff(t, 'menu.tag', '小標籤', { ro, ph: '例如：人氣、新方案、平日優惠' })}${UI.ff(t, 'menu.dur', '活動時間', { ro, ph: EOS.num(t.hours) ? `${EOS.num(t.hours)} 小時` : '例如：3 小時' })}${UI.ff(t, 'menu.ppl', '適合人數', { ro, ph: '例如：大人 20 位以內' })}
        <div class="full">${UI.ff(t, 'menu.desc', '給客人看的介紹（空白就用方案說明）', { t: 'textarea', ro })}</div>
        <div class="full">${UI.field({
    f: 'menu.inc', v: m.inc, t: 'textarea', rows: 5, ro, label: '方案包含（一行一項）', ph: '抓周道具 12 樣\n專業主持人\n主題佈置',
  })}</div>
        <div class="full">${UI.field({
    f: 'menu.add', v: m.add, t: 'textarea', rows: 4, ro, label: '可以加購（一行一個「名稱 價格」，價格後面加「起」也可以）', ph: '攝影 2 小時 6000\n氣球拱門 3500 起',
  })}</div>
        ${UI.ff(t, 'menu.photo', '照片網址', { ro, w: 'span2', ph: 'https://…', hint: '只收 https 開頭的網址，或下面挑一張活動照片' })}${UI.ff(t, 'menu.order', '排序（小的排前面）', { t: 'number', ro })}</div>
      ${!ro && pics.length ? `<p class="muted small">同類型活動、可以公開的照片：</p><div class="mn-pick">${pics.map((p) => `<button type="button" class="${m.photo === p.url ? 'on' : ''}" data-act="menuPhoto" data-url="${esc(p.url)}" title="${esc(p.cap)}">${UI.img(p.url, p.cap)}</button>`).join('')}</div>` : ''}
      ${!ro && !pics.length ? '<p class="muted small">同類型的活動還沒有可以公開的雲端照片可以挑（要客人同意公開，照片上傳到雲端後就會出現在這裡）。</p>' : ''}
      </section>`;
  };
  UI.acts.menuPhoto = (el) => {
    if (!UI.draft || UI.draft.col !== 'templates') return;
    const d = UI.draft.rec;
    d.menu = { ...(d.menu || {}), photo: d.menu && d.menu.photo === el.dataset.url ? '' : el.dataset.url };
    UI.dirty();
    UI.render();
  };

  /* ---------- 方案價目表頁 ---------- */
  UI.views.menu = () => {
    const x = EOS.menuData(S.db);
    const list = S.list('templates').slice().sort((a, b) => EOS.num((a.menu || {}).order) - EOS.num((b.menu || {}).order) || (a.name < b.name ? -1 : 1));
    const canSet = S.can('settings', 2);
    const s = canSet ? UI.edit('settings', S.db.settings) : (S.db.settings || {});
    const mi = s.menu || {};
    const cloud = S.mode === 'cloud';
    const rows = list.map((t) => {
      const it = EOS.menuItem(t);
      const pub = !!(t.menu && t.menu.pub);
      return `<tr data-go="#/template/${esc(t.id)}"><td><b>${esc(it.n)}</b>${it.n !== t.name ? `<br><small class="muted">範本：${esc(t.name)}</small>` : ''}</td><td>${UI.typeChip(t.type)}</td>
        <td class="r">${it.p ? `${nt(it.p)}${it.from ? ' 起' : ''}` : '<small class="muted">請洽詢</small>'}</td><td>${pub ? UI.chip('公開中', '#4E7254', 'solid') : UI.chip('沒放上去', '#8C8780')}</td></tr>`;
    }).join('');
    return `<div class="page-head"><div><h2>方案價目表</h2><p class="muted">在活動範本勾「放上價目表」、填價格和內容，客人看的價目表網頁就會跟著變。網頁只放方案名稱、價格、內容，不會放成本。</p></div>
      <div class="actions">${cloud ? `<a class="btn" href="menu/" target="_blank" rel="noopener">打開客人看的網頁 ↗</a><button class="primary" data-act="menuShare">傳給客人</button>` : ''}</div></div>
      ${cloud ? '' : '<div class="note">單機模式：價目表網頁要接上資料庫（雲端模式）客人才打得開。下面的預覽就是客人會看到的樣子。</div>'}
      <div class="cols"><div>
        <section class="card"><h3>方案 <small class="muted">${x.items.length} 個放上價目表</small><a class="more" href="#/templates">活動範本 →</a></h3>
          ${list.length ? `<div class="table-wrap"><table class="tbl click"><thead><tr><th>方案</th><th>類型</th><th class="r">價格</th><th>價目表</th></tr></thead><tbody>${rows}</tbody></table></div>` : UI.empty('還沒有活動範本')}
          <p class="muted small">點一列到範本頁，最下面「放上方案價目表」可以改價格、內容、照片。</p></section>
        <section class="card"><h3>價目表的標題和說明</h3>
          <div class="grid2">${canSet ? UI.ff(s, 'menu.title', '標題', { ph: '活動方案與價格' }) : `<p><b>標題</b>：${esc(x.title)}</p>`}
          ${canSet ? UI.ff(s, 'menu.line', 'LINE 官方帳號連結（客人按「用 LINE 問」會打開）', { ph: 'https://lin.ee/…', hint: '只收 lin.ee、line.me 的網址' }) : ''}
          <div class="full">${canSet ? UI.ff(s, 'menu.intro', '開頭的介紹', { t: 'textarea', ph: '例如：我們在台中，專門辦抓周、生日派對和企業活動…' }) : ''}</div>
          <div class="full">${canSet ? UI.ff(s, 'menu.note', '預約方式下面的補充', { t: 'textarea', ph: '例如：週末檔期比較滿，建議提早一個月預約' }) : ''}</div></div>
          ${canSet ? '<p class="muted small">改完按畫面下方的「儲存」。訂金和尾款照「設定 → 收款方式」，電話照「設定 → 公司資料」。</p>' : '<p class="muted small">標題和說明由負責人在這裡改。</p>'}
          ${canSet && String(mi.line || '').trim() && !x.line ? '<p class="note warn small">LINE 連結要是 https://lin.ee/… 或 https://line.me/… 開頭的網址，現在這個不會顯示。</p>' : ''}</section>
      </div><div>
        <section class="card"><h3>預覽 <small class="muted">客人看到的樣子</small></h3><div class="mn-doc mn-preview">${EOS.menuHtml(x, { ask: x.line ? (it) => EOS.menuAsk(x, it) : null })}</div></section>
      </div></div>`;
  };
  UI.acts.menuShare = () => {
    const x = EOS.menuData(S.db);
    UI.shareText('傳價目表給客人', `您好，這是${x.co ? `${x.co}的` : '我們的'}活動方案與價格，可以先看看有沒有喜歡的：\n${pageUrl()}\n有任何問題或想約時間聊聊，直接回覆我就可以了！`, {
      intro: '價目表網頁會照活動範本裡的價格自動更新，傳一次連結就好。', done: '已複製，到 LINE 貼給客人', rows: 6,
    });
  };
}(typeof globalThis !== 'undefined' ? globalThis : this));
