/* 活動企劃營運系統：報價單與合約。
 * 活動「報價成本」分頁的「報價單與合約」卡片：預覽／存成 PDF（報價單、合約書），傳連結給客人線上確認（雲端模式）。
 * 客人在 sign/ 頁面看到報價項目、金額、付款方式、合約條款，填姓名、勾同意就完成確認：系統記下姓名、時間和確認的是哪一版內容，
 * 跟期的「簽合約」自動打勾。確認之後報價或內容又改了，卡片會提醒「要請客人再確認一次」。
 * 合約條款、報價有效天數在「設定」改；只有看得到金額的人看得到這些。 */
(function init(root) {
  const EOS = root.EOS;
  const { S, UI } = EOS;
  const { esc } = UI;
  const nt = (v) => `$${Math.round(EOS.num(v)).toLocaleString('en-US')}`;

  const STATE = {
    none: ['還沒傳給客人', '#8C8780'],
    sent: ['已傳連結，等客人確認', '#A57F2C'],
    ok: ['客人已線上確認', '#4E7254'],
    changed: ['確認後內容有改，要請客人再確認', '#A8342F'],
  };
  UI.signStateChip = (ev) => {
    const st = EOS.signState(ev, S.db);
    return UI.chip(STATE[st][0], STATE[st][1], st === 'ok' ? 'solid' : '');
  };

  // 總覽提醒：客人三天內確認、這台裝置還沒看過的
  const LS_SEEN = 'eos:signSeen';
  const seenMap = () => { try { return JSON.parse(localStorage.getItem(LS_SEEN) || '{}') || {}; } catch (e) { return {}; } };
  UI.signSeen = (ev) => {
    if (!ev || !ev.sign || !ev.sign.at) return;
    const m = seenMap();
    if (m[ev.id] === ev.sign.at) return;
    m[ev.id] = ev.sign.at;
    try { localStorage.setItem(LS_SEEN, JSON.stringify(m)); } catch (e) { /* 存不了就算了 */ }
  };
  UI.freshSigns = () => {
    const m = seenMap();
    const since = Date.now() - 3 * 86400e3;
    return S.list('events').filter((e) => e.sign && e.sign.at > since && m[e.id] !== e.sign.at);
  };

  /* ---------- 活動「報價成本」分頁的卡片 ---------- */
  UI.contractCard = (ev) => {
    if (!S.money()) return '';
    const st = EOS.signState(ev, S.db);
    const has = EOS.hasQuote(ev);
    const sg = ev.sign && ev.sign.at ? ev.sign : null;
    if (sg) UI.signSeen(ev);
    const canSend = S.can('events', 2) && EOS.signOpen(ev);
    const log = Array.isArray(ev.signLog) ? ev.signLog : [];
    const id = esc(ev.id);
    let btn = '';
    if (canSend) btn = `<button class="${st === 'ok' ? 'ghost ' : 'primary '}small" data-act="signLink" data-id="${id}">${{ none: '傳給客人線上確認', sent: '再傳一次連結', ok: '確認連結', changed: '請客人再確認' }[st]}</button>`;
    return `<section class="card ct-card"><h3>報價單與合約</h3>
      <p>${UI.signStateChip(ev)}</p>
      ${sg ? `<p class="small">${esc(sg.name)} 在 ${esc(EOS.stampText(sg.at))} 線上確認${sg.total != null ? `（當時總計 ${nt(sg.total)}）` : ''}</p>` : ''}
      ${st === 'changed' ? '<p class="note warn small">客人確認之後，報價項目、金額、日期或條款有改過。請再傳連結給客人確認（打開會看到最新內容）。</p>' : ''}
      ${has ? `<div class="row-actions"><a class="btn small" href="#/contract/${id}/quote">報價單 PDF</a><a class="btn small" href="#/contract/${id}">合約書 PDF</a>${btn}</div>`
    : '<p class="muted small">先在左邊加報價項目，才能出報價單和合約。</p>'}
      ${has && !canSend && S.can('events', 2) && !EOS.formOpen(ev) ? '<p class="muted small">活動取消或結案了，不能再傳確認連結。</p>' : ''}
      ${has && canSend && S.mode !== 'cloud' ? '<p class="muted small">單機模式不能傳線上確認連結（接上資料庫後就可以），可以先存成 PDF 傳給客人。</p>' : ''}
      ${log.length ? `<details class="small"><summary>之前的確認紀錄（${log.length}）</summary><ul class="plain">${log.slice().reverse().map((x) => `<li>${esc(x.name)}｜${esc(EOS.stampText(x.at))}</li>`).join('')}</ul></details>` : ''}
      <p class="muted small">合約條款、報價有效天數在「設定」改。線上確認會記下客人的姓名和時間，是雙方同意內容的紀錄，不是正式的電子簽章。</p></section>`;
  };

  /* ---------- 報價單／合約書（存成 PDF） ---------- */
  let baseTitle = '';
  UI.views.contract = (id, mode) => {
    const ev = S.get('events', id);
    if (!ev) return UI.empty('找不到這場活動');
    if (!S.money()) return UI.empty('看得到金額的人才能看報價單和合約');
    if (!EOS.hasQuote(ev)) return UI.empty('這場活動還沒有報價項目', `<a class="btn" href="#/event/${esc(id)}/money">去加報價項目</a>`);
    const quote = mode === 'quote';
    const st = EOS.signState(ev, S.db);
    const d = st === 'ok' && ev.signDoc ? ev.signDoc : EOS.contractData(ev, S.db);
    const name = `${quote ? '報價單' : '合約書'} ${ev.title || ''} ${ev.date || ''}`;
    UI.after = () => {
      document.body.classList.add('ct-printing');
      if (!baseTitle) baseTitle = document.title;
      document.title = name.replace(/[\\/:*?"<>|]/g, ' ').trim().slice(0, 60);
    };
    const tab = (on, href, text) => `<a class="btn small${on ? '' : ' ghost'}" href="${href}"${on ? ' aria-current="page"' : ''}>${text}</a>`;
    return `<div class="noprint folio-bar"><button class="primary" data-act="print">列印／存成 PDF</button>
      ${tab(quote, `#/contract/${esc(id)}/quote`, '報價單')}${tab(!quote, `#/contract/${esc(id)}`, '合約書')}<a class="btn ghost" href="#/event/${esc(id)}/money">← 回活動</a>
      <span class="muted small">印表機選「另存為 PDF」，紙張 A4。${st === 'changed' && !quote ? '客人確認後內容有改過，這份是最新內容（還沒重新確認）。' : ''}</span></div>
      <article class="ct-doc">${EOS.contractHtml(d, { mode: quote ? 'quote' : 'contract', sign: quote ? null : ev.sign, changed: st === 'changed' })}</article>`;
  };
  window.addEventListener('hashchange', () => {
    if (/^#\/contract\//.test(location.hash)) return;
    document.body.classList.remove('ct-printing');
    if (baseTitle) { document.title = baseTitle; baseTitle = ''; }
  });

  /* ---------- 設定 ---------- */
  UI.contractSettings = (s, ro) => {
    const r = EOS.contractRule(s);
    const own = s.contract && String(s.contract.terms || '').trim();
    return `<section class="card" id="contract"><h3>報價單與合約 <small class="muted">（活動的報價單、合約書、客人線上確認用這個）</small></h3>
      <div class="grid2">${UI.field({
    f: 'contract.valid', v: r.valid, t: 'number', ro, label: '報價有效幾天',
  })}</div>
      ${UI.field({
    f: 'contract.terms', v: own ? s.contract.terms : r.terms.join('\n'), t: 'textarea', rows: 10, ro, label: '合約條款（一行一條；{deposit} 會換成訂金金額、{balance} 會換成尾款怎麼收）',
  })}
      <p class="muted small">預設的是範例條款，請照公司實際的規定修改；重要的條款建議請專業人士看過。統一編號、電話、地址在上面「公司資料」填，會印在報價單抬頭。客人確認過的合約，之後改條款會提醒要請客人再確認。</p></section>`;
  };
}(typeof globalThis !== 'undefined' ? globalThis : this));
