/* 活動企劃營運系統：回購提醒（老客人什麼時候該再聯絡）。
 * 三種：寶寶／孩子快生日（辦過抓周、收涎、生日派對的）、客人在滿意度問卷說還想再辦、每年都會辦的活動（尾牙、家庭日、週年…）快到了。
 * 每一筆可以：複製照情況寫好的 LINE 訊息、記一筆聯絡（記在客戶的聯絡紀錄，就算聯絡過了）、這次跳過。
 * 已經排了下一場活動的客人不會出現；客戶資料勾了「不要提醒回購」的也不會。 */
(function init(root) {
  const EOS = root.EOS;
  const { S, UI } = EOS;
  const { esc } = UI;

  const F = { kind: '', show: 'open' };
  const kindOf = (k) => EOS.REPEAT_KINDS[k] || { name: k, color: '#888' };
  const leftText = (n) => (n > 0 ? `還有 ${n} 天` : n === 0 ? '就是今天' : `已過 ${-n} 天`);
  const find = (key) => EOS.repeatList(S.db).all.find((x) => x.key === key);
  // 總覽用：30 天內到、還沒聯絡的
  UI.repeatSoon = () => (S.can('clients') ? EOS.repeatList(S.db).open.filter((x) => x.left <= 30) : []);
  // 客戶頁用：這位客人的提醒
  UI.repeatFor = (clientId) => (S.can('clients') ? EOS.repeatList(S.db).all.filter((x) => x.clientId === clientId) : []);

  function row(it, canEdit) {
    const k = kindOf(it.kind);
    const ev = S.get('events', it.evId);
    const from = ev ? `<a href="#/event/${esc(ev.id)}">${esc(UI.md(ev.date))}的${esc(ev.type || '活動')}</a>` : esc(it.type || '');
    const done = it.done ? `<p class="small">${UI.chip('已聯絡', '#4E7254', 'solid')} ${esc(UI.md(it.done.d))} ${esc(it.done.how || '')}：${esc(it.done.note || '')}</p>` : '';
    const acts = [
      `<button class="${it.done ? 'ghost ' : 'primary '}small" data-act="repeatMsg" data-key="${esc(it.key)}">LINE 訊息</button>`,
      canEdit ? `<button class="small" data-act="clientLog" data-client="${esc(it.clientId)}" data-how="LINE" data-note="${esc(`回購提醒：${it.title}`)}">記一筆聯絡</button>` : '',
      canEdit && !it.done ? `<button class="ghost small" data-act="repeatSkip" data-key="${esc(it.key)}">這次跳過</button>` : '',
    ].filter(Boolean).join('');
    return `<li class="rp-row${it.done ? ' ok' : ''}"><div class="rp-main">
        <p class="rp-who"><a href="#/client/${esc(it.clientId)}"><b>${esc(it.client)}</b></a> ${UI.chip(k.name, k.color)}</p>
        <p class="rp-what">${esc(it.title)}</p>
        <p class="muted small">${it.kind === 'again' ? `客人 ${esc(UI.md(it.from))} 填問卷時說的` : `${esc(UI.md(it.due))}（${leftText(it.left)}）`}・來自 ${from}${it.suggest ? `・可以推：${esc(it.suggest)}` : ''}</p>${done}</div>
      <div class="rp-acts">${acts}</div></li>`;
  }

  UI.views.repeat = () => {
    const r = EOS.repeatList(S.db);
    const rate = EOS.repeatRate(S.db);
    const canEdit = S.can('clients', 2);
    const pick = (list) => list.filter((x) => !F.kind || x.kind === F.kind);
    const list = pick(F.show === 'done' ? r.done : F.show === 'all' ? r.all : r.open);
    const soon = r.open.filter((x) => x.left <= 30).length;
    const sel = (k, opts) => `<select data-rp="${k}" aria-label="${k === 'kind' ? '提醒種類' : '顯示'}">${opts.map(([v, l]) => `<option value="${esc(v)}"${F[k] === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    const groups = Object.keys(EOS.REPEAT_KINDS).map((k) => ({ k, items: list.filter((x) => x.kind === k) })).filter((g) => g.items.length);
    return `<div class="page-head"><div><h2>回購提醒</h2><p class="muted">老客人什麼時候該再聯絡：寶寶快生日、客人說還想再辦、每年都會辦的活動快到了。傳個 LINE 問候，記一筆聯絡就完成。</p></div></div>
      <section class="kpis">${UI.kpi('要聯絡', `${r.open.length} 位`, soon ? `30 天內到的 ${soon} 位` : '', r.open.length ? 'bad' : 'good')}
        ${UI.kpi('已經聯絡', `${r.done.length} 位`, '提醒期間內有記聯絡紀錄的')}
        ${UI.kpi('老客人回購率', `${rate.rate}%`, rate.clients ? `辦過活動的 ${rate.clients} 位客人，${rate.again} 位辦過兩場以上` : '還沒有辦過的活動')}</section>
      <div class="filters">${sel('show', [['open', '還沒聯絡'], ['done', '已經聯絡'], ['all', '全部']])}${sel('kind', [['', '全部種類'], ...Object.entries(EOS.REPEAT_KINDS).map(([k, v]) => [k, v.name])])}<span class="muted">${list.length} 筆</span></div>
      ${groups.length ? groups.map((g) => `<section class="card"><h3>${esc(kindOf(g.k).name)} <small class="muted">${g.items.length} 筆</small></h3><ul class="plain rp-list">${g.items.map((it) => row(it, canEdit)).join('')}</ul></section>`).join('')
    : UI.empty(F.show === 'done' ? '還沒有聯絡過的提醒' : '目前沒有要聯絡的老客人', '辦過抓周、收涎、生日派對、尾牙這類每年都會辦的活動，或客人在滿意度問卷說還想再辦，時間快到時就會出現在這裡。')}
      <p class="muted small">怎麼算：寶寶的生日用需求單的「寶寶生日」，沒填就用活動日期推（抓周約 1 歲、收涎約 4 個月），生日前 ${EOS.REPEAT_LEAD} 天開始提醒；每年辦的活動在週年前 45–90 天提醒；滿意度問卷說想再辦的，一年內都會提醒。已經排了下一場活動的客人不會出現。不想再提醒的客人，到客戶資料勾「不要提醒回購」。</p>`;
  };
  document.addEventListener('change', (e) => {
    const k = e.target.dataset && e.target.dataset.rp;
    if (!k) return;
    F[k] = e.target.value;
    UI.render();
  });

  UI.acts.repeatMsg = (el) => {
    const it = find(el.dataset.key);
    if (!it) throw new Error('這筆提醒已經不在了，請重新整理');
    const c = S.get('clients', it.clientId) || {};
    const { form } = UI.shareText(`傳給 ${it.client}`, EOS.repeatText(it, S.db), {
      intro: `${esc(it.title)}。可以先改成你習慣的口氣，複製後到 LINE 貼給客人；傳完記得「記一筆聯絡」。`, done: '已複製，到 LINE 貼給客人', rows: 7,
    });
    const tel = String(c.phone || '').replace(/[^\d+]/g, '');
    const bits = [
      tel ? `<a class="btn ghost small" href="tel:${esc(tel)}">打電話</a>` : '',
      S.can('clients', 2) ? `<button type="button" class="ghost small" data-log>記一筆聯絡</button>` : '',
    ].join('');
    if (bits) form.querySelector('.row-actions').insertAdjacentHTML('beforeend', bits);
    const lg = form.querySelector('[data-log]');
    if (lg) {
      lg.addEventListener('click', () => {
        UI.acts.clientLog({ dataset: { client: it.clientId, how: 'LINE', note: `回購提醒：${it.title}` } });
      });
    }
  };
  UI.acts.repeatSkip = async (el) => {
    const it = find(el.dataset.key);
    if (!it) return;
    if (UI.draft && UI.draft.key === `clients:${it.clientId}` && UI.draft.dirty) throw new Error('客戶資料有還沒儲存的修改，請先按「儲存」');
    if (!(await UI.confirm('這次跳過', `「${esc(it.client)}」的「${esc(it.title)}」這次不提醒了（明年或下一次還是會提醒）。`, '跳過'))) return;
    const c = S.get('clients', it.clientId);
    if (!c) return;
    const skip = { ...(c.skip || {}) };
    // 只留一年內的，免得越存越多
    const old = EOS.addDays(EOS.today(), -400);
    Object.keys(skip).forEach((k) => { if (!(skip[k] >= old)) delete skip[k]; });
    skip[it.key] = EOS.today();
    await S.save('clients', { ...c, skip });
    UI.toast('這次跳過');
  };
}(typeof globalThis !== 'undefined' ? globalThis : this));
