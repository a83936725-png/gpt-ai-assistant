/* 活動企劃營運系統：問卷（每場活動的需求單）。
 * 查詢：所有活動的需求單放在一起，看哪些還沒填完、客人填了什麼，可以搜尋答案。
 * 修改：直接在這裡改答案；題目到活動的「需求單 → 調整欄位」改。
 * 傳給客人：產生問卷連結，客人用手機打開自己填（雲端模式），填好會記下時間。 */
(function init(root) {
  const EOS = root.EOS;
  const { S, UI } = EOS;
  const { esc, dateW } = UI;

  const F = {
    q: '', st: '', type: '', all: false,
  };
  const LS_SEEN = 'eos:formSeen';
  const seenMap = () => { try { return JSON.parse(localStorage.getItem(LS_SEEN) || '{}') || {}; } catch (e) { return {}; } };
  UI.formSeen = (ev) => {
    if (!ev || !ev.formAt) return;
    const m = seenMap();
    m[ev.id] = ev.formAt;
    try { localStorage.setItem(LS_SEEN, JSON.stringify(m)); } catch (e) { /* 存不了就算了 */ }
  };
  // 客人剛填好、這台裝置還沒看過的問卷（三天內）
  UI.freshForms = () => {
    const m = seenMap();
    const since = Date.now() - 3 * 86400e3;
    return S.list('events').filter((e) => e.formBy === 'client' && e.formAt > since && m[e.id] !== e.formAt);
  };
  const { stamp } = UI;
  const answersText = (ev) => EOS.formDefOf(ev).map((fd) => `${fd.label} ${UI.formValue((ev.form || {})[fd.k])}`).join(' ');
  const who = (ev) => UI.clientName(ev.clientId) || (ev.form && ev.form.contact) || '';

  UI.views.forms = () => {
    const today = EOS.today();
    const canEdit = S.can('events', 2);
    const live = S.list('events').filter((e) => F.all || !['cancel', 'closed'].includes(e.status));
    const rows = live.map((e) => ({ e, p: EOS.formProgress(e) }));
    const q = F.q.trim().toLowerCase();
    let list = rows;
    if (F.type) list = list.filter((x) => x.e.type === F.type);
    if (F.st === 'todo') list = list.filter((x) => x.p.filled < x.p.total);
    if (F.st === 'done') list = list.filter((x) => x.p.filled === x.p.total);
    if (F.st === 'client') list = list.filter((x) => x.e.formBy === 'client');
    if (F.st === 'sent') list = list.filter((x) => x.e.qk && x.e.formBy !== 'client');
    if (q) list = list.filter((x) => `${x.e.title} ${who(x.e)} ${x.e.type} ${answersText(x.e)}`.toLowerCase().includes(q));
    // 客人七天內填的排最前面（新的先），再來是接下來的活動（近的先），最後是過去的（近的先）
    const week = Date.now() - 7 * 86400e3;
    const rank = (e) => (e.formBy === 'client' && e.formAt > week ? 0 : e.date >= today ? 1 : 2);
    const cmp = (x, y) => (x < y ? -1 : x > y ? 1 : 0);
    list.sort((a, b) => {
      const r = rank(a.e) - rank(b.e);
      if (r) return r;
      if (rank(a.e) === 0) return b.e.formAt - a.e.formAt;
      return rank(a.e) === 1 ? cmp(a.e.date, b.e.date) : cmp(b.e.date, a.e.date);
    });
    const fresh = UI.freshForms();
    const types = [...new Set(live.map((e) => e.type).filter(Boolean))];
    const todo = rows.filter((x) => x.p.filled < x.p.total).length;
    const byClient = rows.filter((x) => x.e.formBy === 'client').length;
    const sel = (k, opts) => `<select data-fq="${k}">${opts.map(([v, l]) => `<option value="${esc(v)}"${String(F[k]) === String(v) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    return `<div class="page-head"><div><h2>需求問卷</h2><p class="muted">每場活動的客戶需求單都在這裡：查誰還沒填完、搜尋客人寫了什麼、直接改答案，或傳連結讓客人自己用手機填。</p></div></div>
      <section class="kpis">${UI.kpi('進行中的活動', `${rows.length} 場`)}${UI.kpi('還沒填完', `${todo} 份`, '', todo ? 'bad' : 'good')}${UI.kpi('客人自己填過', `${byClient} 份`, fresh.length ? `新的 ${fresh.length} 份` : '')}</section>
      ${fresh.length ? `<div class="note">客人剛填好問卷：${fresh.map((e) => `<a href="#" data-act="openForm" data-id="${esc(e.id)}">${esc(e.title)}</a>（${esc(stamp(e.formAt))}）`).join('、')}</div>` : ''}
      <div class="filters"><input type="search" class="q" placeholder="搜尋活動、客人、答案（例如：過敏、粉色）" value="${esc(F.q)}" data-fq="q">
        ${sel('st', [['', '全部'], ['todo', '還沒填完'], ['done', '填完了'], ['client', '客人自己填過'], ['sent', '傳了還沒填']])}
        ${sel('type', [['', '全部類型'], ...types.map((t) => [t, t])])}
        <label class="check"><input type="checkbox" data-fq="all"${F.all ? ' checked' : ''}> 含取消、結案的</label><span class="muted">${list.length} 份</span></div>
      ${list.length ? `<div class="table-wrap"><table class="tbl click forms"><thead><tr><th>活動</th><th>客人</th><th>填了幾題</th><th>客人填寫</th><th></th></tr></thead><tbody>
      ${list.map(({ e, p }) => `<tr data-act="openForm" data-id="${esc(e.id)}"><td><b>${esc(e.title)}</b><br><small>${esc(dateW(e.date))} ${UI.typeChip(e.type)} ${UI.statusChip(e.status)}</small></td>
        <td>${esc(who(e))}</td>
        <td class="fprog"><b>${p.filled}/${p.total}</b>${UI.bar(p.pct, p.pct === 100 ? '#4E7254' : '#C29A3C')}${p.missing.length ? `<small class="muted">還缺：${esc(p.missing.slice(0, 3).join('、'))}${p.missing.length > 3 ? '…' : ''}</small>` : ''}</td>
        <td>${e.formBy === 'client' ? `${UI.chip('客人填好了', '#4E7254', 'solid')}<br><small class="muted">${esc(stamp(e.formAt))}</small>` : e.qk ? UI.chip('連結已傳', '#2F6E7A') : '<small class="muted">—</small>'}</td>
        <td class="nowrap acts"><button class="ghost small" data-act="openForm" data-id="${esc(e.id)}">${canEdit ? '看／改' : '看'}</button>${canEdit && S.mode === 'cloud' && EOS.formOpen(e) ? `<button class="ghost small" data-act="formLink" data-id="${esc(e.id)}">傳給客人</button>` : ''}</td></tr>`).join('')}
      </tbody></table></div>` : UI.empty(q || F.st || F.type ? '找不到符合的問卷' : '還沒有活動。開一場活動，需求單就會出現在這裡。')}
      <p class="muted small">題目要改：打開活動 →「需求單」→「調整欄位」（可以存回範本，之後同類活動都用這份）。${S.mode === 'cloud' ? '傳給客人的連結 30 天有效；客人填的會直接寫進需求單。' : '單機模式不能傳連結給客人，接上資料庫後就可以。'}</p>`;
  };
  document.addEventListener('change', (e) => {
    const k = e.target.dataset && e.target.dataset.fq;
    if (!k || k === 'q') return;
    F[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    UI.render();
  });
  document.addEventListener('input', (e) => {
    if (!(e.target.dataset && e.target.dataset.fq === 'q')) return;
    F.q = e.target.value;
    clearTimeout(UI.qTf);
    UI.qTf = setTimeout(() => { UI.render(); const i = document.querySelector('[data-fq="q"]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 250);
  });

  // 一份問卷：看答案、直接改
  const fieldOf = (fd, v) => {
    const name = `a_${fd.k}`;
    if (fd.t === 'yesno') return UI.mf(name, fd.label, { t: 'select', v: v || '', opts: ['是', '否'] });
    if (fd.t === 'select') return UI.mf(name, fd.label, { t: 'select', v: v || '', opts: fd.opts || [] });
    if (fd.t === 'multi') return `<div class="full">${UI.mf(name, fd.label, { t: 'many', v: Array.isArray(v) ? v : [], opts: fd.opts || [] })}</div>`;
    if (fd.t === 'textarea') return `<div class="full">${UI.mf(name, fd.label, { t: 'textarea', v: v || '' })}</div>`;
    return UI.mf(name, fd.label, { t: ['number', 'date', 'tel'].includes(fd.t) ? fd.t : 'text', v: v == null ? '' : v });
  };
  UI.acts.openForm = (el) => {
    const ev = S.get('events', el.dataset.id);
    if (!ev) return;
    UI.formSeen(ev);
    const canEdit = S.can('events', 2) && S.canWrite('events', ev.id);
    const def = EOS.formDefOf(ev);
    const p = EOS.formProgress(ev);
    const head = `<p class="muted small">${esc(dateW(ev.date))}・${esc(ev.type || '')}・${esc(who(ev) || '還沒選客戶')}・填了 ${p.filled}/${p.total} 題
      ${ev.formBy === 'client' ? `・<b>客人在 ${esc(stamp(ev.formAt))} 填過</b>` : ''}　<a href="#/event/${esc(ev.id)}/form">到活動的需求單（改題目）→</a></p>`;
    const { form } = UI.modal(`問卷：${ev.title}`, `${head}<div class="grid2">${def.map((fd) => fieldOf(fd, (ev.form || {})[fd.k])).join('')}</div>
      <p class="row-actions"><button type="button" class="ghost small" data-qtext>複製成文字</button>${canEdit && S.mode === 'cloud' && EOS.formOpen(ev) ? '<button type="button" class="ghost small" data-qlink>傳給客人填</button>' : ''}</p>`, {
      ok: '儲存答案',
      wide: true,
      onSubmit: canEdit ? async (f) => {
        const cur = S.get('events', ev.id) || ev;
        const next = { ...(cur.form || {}) };
        def.forEach((fd) => { if (Object.prototype.hasOwnProperty.call(f, `a_${fd.k}`)) next[fd.k] = f[`a_${fd.k}`]; });
        if (UI.draft && UI.draft.key === `events:${ev.id}` && UI.draft.dirty) throw new Error('這場活動有還沒儲存的修改，請先到活動頁按「儲存」或「放棄修改」');
        await S.save('events', { ...cur, form: next });
        UI.toast('答案已儲存');
      } : null,
    });
    if (!canEdit) form.querySelectorAll('input,select,textarea').forEach((i) => { i.disabled = true; });
    form.querySelector('[data-qtext]').addEventListener('click', () => {
      const txt = [`【${ev.title} 需求問卷】${dateW(ev.date)}`, ...def.map((fd) => `${fd.label}：${UI.formValue((ev.form || {})[fd.k]) || '（沒填）'}`)].join('\n');
      UI.shareText('問卷內容', txt, { intro: '整理成一段文字，可以貼給同事或客人核對。', rows: 14 });
    });
    const ql = form.querySelector('[data-qlink]');
    if (ql) ql.addEventListener('click', () => UI.acts.formLink({ dataset: { id: ev.id } }));
  };

  // 傳問卷連結給客人：活動前的需求問卷（form）、活動後的滿意度問卷（survey）
  const LINK = {
    form: {
      title: '傳問卷給客人',
      what: '問卷',
      intro: '客人打開連結就能填這場活動的需求單（看不到金額和其他活動），填好的答案會直接寫進系統。連結 30 天有效。',
      msg: (hi, ev, url) => `${hi}麻煩幫我們填一下「${ev.title}」的需求問卷（大約 3 分鐘，手機就可以填）：\n${url}\n填好我們會再跟您確認細節，之後想改也可以再打開這個連結。謝謝！`,
    },
    survey: {
      title: '傳滿意度問卷給客人',
      what: '滿意度問卷',
      intro: '客人點星星打分數、推不推薦、最喜歡和可以更好的地方、照片能不能公開。填好會記在這場活動和客戶頁，「滿意度」頁看得到全部。連結 30 天有效。',
      msg: (hi, ev, url) => `${hi}謝謝您讓我們參與「${ev.title}」！想請您花 1 分鐘幫我們填一下滿意度問卷（點星星就可以）：\n${url}\n每一則意見我們都會認真看，謝謝您！`,
    },
    sign: {
      title: '傳報價與合約給客人確認',
      what: '合約確認',
      page: 'sign/',
      intro: '客人打開連結會看到這場活動的報價項目、金額、付款方式和合約條款，填姓名、勾「同意」就完成確認（系統記下姓名和時間），跟期的「簽合約」會自動打勾。之後改了報價，客人打開會看到最新內容、要再確認一次。連結 30 天有效。',
      msg: (hi, ev, url) => `${hi}這是「${ev.title}」的報價與合約，麻煩您看一下內容，沒問題的話在最下面填姓名、按「確認」就完成了：\n${url}\n有想調整的地方直接跟我說，我們再幫您修改。謝謝！`,
    },
  };
  async function sendLink(el, kind) {
    const L = LINK[kind];
    const id = el.dataset.id || (UI.draft && UI.draft.col === 'events' ? UI.draft.rec.id : '');
    const ev = S.get('events', id);
    if (!ev) return;
    if (UI.draft && UI.draft.key === `events:${id}` && UI.draft.dirty) throw new Error(`這場活動有還沒儲存的修改，請先按「儲存」再傳${L.what}`);
    const base = `${location.origin}${location.pathname.replace(/[^/]*$/, '')}${L.page || 'q/'}`;
    const show = (token) => {
      const url = `${base}#t=${token}`;
      const c = S.get('clients', ev.clientId);
      const name = (ev.form && ev.form.contact) || (c && (c.contact || c.name)) || '';
      const { form } = UI.shareText(L.title, L.msg(name ? `${name} 您好，` : '您好，', ev, url), { intro: L.intro, done: '已複製，到 LINE 貼給客人', rows: 8 });
      form.querySelector('.row-actions').insertAdjacentHTML('beforeend', `<a class="btn ghost small" href="${esc(url)}" target="_blank" rel="noopener">先預覽</a>
        <button type="button" class="ghost small" data-renew>換新連結（舊的失效）</button><button type="button" class="danger ghost small" data-off>停用連結</button>`);
      form.querySelector('[data-renew]').addEventListener('click', async () => {
        if (!(await UI.confirm('換新連結', `之前傳出去的${L.what}連結會失效，確定嗎？`, '換新連結'))) return;
        show(await S.qlink(id, 'renew', kind));
      });
      form.querySelector('[data-off]').addEventListener('click', async () => {
        if (!(await UI.confirm(`停用${L.what}連結`, `客人就打不開這份${L.what}了（已經填的答案會留著）。之後要再傳，重新產生一個就好。`, '停用', true))) return;
        await S.qlink(id, 'off', kind);
        UI.toast(`已停用${L.what}連結`);
      });
    };
    show(await S.qlink(id, '', kind));
  }
  UI.acts.formLink = (el) => sendLink(el, 'form');
  UI.acts.surveyLink = (el) => sendLink(el, 'survey');
  UI.acts.signLink = (el) => sendLink(el, 'sign');
}(typeof globalThis !== 'undefined' ? globalThis : this));
