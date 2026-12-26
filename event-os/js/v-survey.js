/* 活動企劃營運系統：活動後的滿意度問卷。
 * 活動那天以後，從活動頁、客戶頁或這一頁傳連結給客人（雲端模式）；客人用手機點星星、寫意見，答案記在那場活動上。
 * 這一頁：整體平均、推薦分數、各項平均、要關心的回覆、可以用的好評、客人想再辦什麼、該傳還沒傳的活動。 */
(function init(root) {
  const EOS = root.EOS;
  const { S, UI } = EOS;
  const { esc, dateW } = UI;

  const F = { range: '180', type: '' };
  const LS_SEEN = 'eos:surveySeen';
  const seenMap = () => { try { return JSON.parse(localStorage.getItem(LS_SEEN) || '{}') || {}; } catch (e) { return {}; } };
  UI.surveySeen = (ev) => {
    if (!ev || !ev.surveyAt) return;
    const m = seenMap();
    if (m[ev.id] === ev.surveyAt) return;
    m[ev.id] = ev.surveyAt;
    try { localStorage.setItem(LS_SEEN, JSON.stringify(m)); } catch (e) { /* 存不了就算了 */ }
  };
  // 客人三天內填的、這台裝置還沒看過的
  UI.freshSurveys = () => {
    const m = seenMap();
    const since = Date.now() - 3 * 86400e3;
    return S.list('events').filter((e) => EOS.surveyOf(e) && e.surveyAt > since && m[e.id] !== e.surveyAt);
  };

  const NPS = {
    pro: ['會推薦', '#4E7254'], mid: ['中立', '#A57F2C'], low: ['不太會推薦', '#A8342F'],
  };
  const starHtml = (n) => (EOS.starsText(n) ? `<span class="starline" title="${n} 顆星，${esc(EOS.STAR_WORDS[n])}" aria-label="${n} 顆星">${EOS.starsText(n)}</span>` : '<small class="muted">—</small>');
  const npsChip = (n) => { const g = EOS.npsGroup(n); return g ? UI.chip(`推薦 ${n} 分・${NPS[g][0]}`, NPS[g][1]) : ''; };
  const who = (ev) => UI.clientName(ev.clientId) || (ev.form && ev.form.contact) || '';
  const wants = (a) => (a.next || []).filter((x) => x !== '暫時沒有');
  UI.starHtml = starHtml;

  // 一份回覆
  UI.surveyCard = (ev, o = {}) => {
    const a = EOS.surveyOf(ev);
    if (!a) return '';
    const canEdit = S.can('events', 2);
    const dims = EOS.SURVEY_DIMS.filter((d) => d.k !== 'overall' && typeof a[d.k] === 'number');
    const consent = EOS.surveyConsent(ev);
    const cTxt = consent ? EOS.consentOf(consent).short : '';
    const differs = consent && consent !== (ev.consent || '');
    const next = wants(a);
    return `<article class="sv${EOS.surveyLow(ev) ? ' low' : ''}">
      ${o.head === false ? '' : `<header><a href="#/event/${esc(ev.id)}"><b>${esc(ev.title)}</b></a> <small class="muted">${esc(UI.md(ev.date))}</small> ${UI.typeChip(ev.type)}
        ${ev.clientId ? `<a class="muted small" href="#/client/${esc(ev.clientId)}">${esc(who(ev))}</a>` : ''}<small class="muted right">${esc(UI.stamp(ev.surveyAt))} 填</small></header>`}
      <div class="sv-score">${starHtml(a.overall)} <b>${esc(EOS.STAR_WORDS[a.overall] || '')}</b> ${npsChip(a.nps)}${EOS.surveyLow(ev) ? UI.chip('要關心', '#A8342F', 'solid') : ''}</div>
      ${dims.length ? `<p class="sv-dims">${dims.map((d) => `<span>${esc(d.name)} ${EOS.starsText(a[d.k])}</span>`).join('')}</p>` : ''}
      ${a.like ? `<blockquote class="good"><small>最喜歡</small>${esc(a.like)}</blockquote>` : ''}
      ${a.better ? `<blockquote class="better"><small>可以更好</small>${esc(a.better)}</blockquote>` : ''}
      <p class="sv-tags">${a.share === '是' ? UI.chip('意見可以分享', '#2F6E7A') : a.share === '否' ? UI.chip('意見不要分享', '#857E74') : ''}
        ${cTxt ? UI.chip(`照片：${cTxt}`, EOS.consentOf(consent).color) : ''}${differs && canEdit ? ` <button class="ghost small" data-act="surveyConsent" data-id="${esc(ev.id)}">照片設定改成客人選的</button>` : ''}
        ${next.length ? UI.chip(`想再辦：${next.join('、')}${a.nextWhen ? `（${a.nextWhen}）` : ''}`, '#B9533A') : ''}</p>
      ${o.acts === false ? '' : `<p class="sv-acts">${ev.clientId && S.can('clients', 2) && (EOS.surveyLow(ev) || next.length) ? `<button class="ghost small" data-act="clientLog" data-client="${esc(ev.clientId)}">記一筆聯絡</button>` : ''}
        ${a.share === '是' && a.like ? `<button class="ghost small" data-act="surveyQuote" data-id="${esc(ev.id)}">複製好評</button>` : ''}</p>`}
    </article>`;
  };

  // 活動頁「概要」下面：活動那天以後才出現
  UI.surveyBlock = (ev) => {
    if (!EOS.surveyOpen(ev) || !S.can('events')) return '';
    UI.surveySeen(ev);
    const canSend = S.can('events', 2) && S.mode === 'cloud';
    const a = EOS.surveyOf(ev);
    const send = (label) => (canSend ? `<button class="ghost small" data-act="surveyLink" data-id="${esc(ev.id)}">${label}</button>` : '');
    let body;
    if (a) body = UI.surveyCard(ev, { head: false });
    else if (ev.sk) body = `<p>已經傳給客人（${esc(UI.stamp(ev.surveySent) || '')}），還沒填。${send('再傳一次')}</p>`;
    else body = `<p class="muted">活動結束後傳給客人，請他點星星、寫意見，順便問照片能不能公開。${send('傳滿意度問卷')}${S.mode === 'cloud' ? '' : '（要接上資料庫才能傳連結）'}</p>`;
    return `<section class="card"><h3>滿意度 ${a ? `<small class="muted">${esc(UI.stamp(ev.surveyAt))} 客人填的</small>${send('問卷連結')}` : ''}<a class="more" href="#/survey">全部滿意度 →</a></h3>${body}</section>`;
  };

  // 客戶頁：這位客人辦完的活動
  UI.surveyClient = (c) => {
    if (!S.can('events')) return '';
    const evs = S.list('events').filter((e) => e.clientId === c.id && EOS.surveyOpen(e)).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 8);
    if (!evs.length) return '';
    const canSend = S.can('events', 2) && S.mode === 'cloud';
    return `<section class="card"><h3>滿意度 <small class="muted">辦完的活動</small><a class="more" href="#/survey">全部滿意度 →</a></h3><ul class="plain qlist">${evs.map((e) => {
      const a = EOS.surveyOf(e);
      return `<li><a href="#/event/${esc(e.id)}"><b>${esc(e.title)}</b></a> <small class="muted">${esc(UI.md(e.date))}</small>
        ${a ? `${starHtml(a.overall)} ${npsChip(a.nps)}${EOS.surveyLow(e) ? UI.chip('要關心', '#A8342F', 'solid') : ''}${a.like ? `<br><small class="muted">「${esc(String(a.like).slice(0, 60))}」</small>` : ''}`
    : e.sk ? `${UI.chip('已傳，還沒填', '#2F6E7A')}${canSend ? `<button class="ghost small" data-act="surveyLink" data-id="${esc(e.id)}">再傳一次</button>` : ''}`
      : canSend ? `<button class="ghost small" data-act="surveyLink" data-id="${esc(e.id)}">傳滿意度問卷</button>` : '<small class="muted">還沒傳</small>'}</li>`;
    }).join('')}</ul></section>`;
  };

  UI.views.survey = () => {
    const today = EOS.today();
    const canSend = S.can('events', 2) && S.mode === 'cloud';
    const from = F.range === 'all' ? '' : F.range === 'year' ? `${today.slice(0, 4)}-01-01` : EOS.addDays(today, -Number(F.range));
    const all = S.list('events').filter((e) => e.status !== 'cancel');
    const evs = all.filter((e) => (!F.type || e.type === F.type) && (!from || e.date >= from) && e.date <= today);
    const st = EOS.surveyStats(evs);
    const done = evs.filter(EOS.surveyOf).sort((a, b) => b.surveyAt - a.surveyAt);
    const low = done.filter(EOS.surveyLow);
    const quotes = done.filter((e) => EOS.surveyOf(e).share === '是' && String(EOS.surveyOf(e).like || '').trim());
    const again = done.filter((e) => wants(EOS.surveyOf(e)).length);
    const due = EOS.surveyDue(all, today).filter((e) => !F.type || e.type === F.type).sort((a, b) => (a.date < b.date ? 1 : -1));
    const waiting = evs.filter((e) => e.sk && !e.surveyAt).sort((a, b) => (a.date < b.date ? 1 : -1));
    const types = [...new Set(all.filter((e) => e.date <= today).map((e) => e.type).filter(Boolean))];
    const ov = st.avg.overall;
    const sign = st.nps.score > 0 ? '+' : '';
    const sel = (k, opts) => `<select data-sv="${k}">${opts.map(([v, l]) => `<option value="${esc(v)}"${F[k] === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    // 依活動類型
    const byType = types.map((t) => ({ t, s: EOS.surveyStats(evs.filter((e) => e.type === t)) })).filter((x) => x.s.n).sort((a, b) => b.s.n - a.s.n);
    UI.after = () => UI.freshSurveys().forEach((e) => UI.surveySeen(e)); // 看過這頁，總覽就不再提醒
    const evRow = (e, btn) => `<li><a href="#/event/${esc(e.id)}"><b>${esc(e.title)}</b></a> <small class="muted">${esc(dateW(e.date))}・${esc(who(e))}</small>${btn}</li>`;
    return `<div class="page-head"><div><h2>滿意度</h2><p class="muted">活動結束後傳問卷給客人：點星星打分數、推不推薦、最喜歡和可以更好的地方，順便問照片能不能公開、之後還想辦什麼。</p></div></div>
      <section class="kpis">${UI.kpi('回覆', `${st.n} 份`, st.sent ? `傳了 ${st.sent} 份・回覆率 ${st.rate}%` : '還沒傳過')}
        ${UI.kpi('整體滿意度', ov.n ? `★ ${ov.avg}` : '—', ov.n ? `${ov.n} 份平均（滿分 5）` : '', ov.n ? (ov.avg >= 4.5 ? 'good' : ov.avg < 4 ? 'bad' : '') : '')}
        ${UI.kpi('推薦分數', st.nps.n ? `${sign}${st.nps.score}` : '—', st.nps.n ? `會推薦 ${st.nps.pro}・中立 ${st.nps.mid}・不太會 ${st.nps.low}` : '', st.nps.n ? (st.nps.score >= 50 ? 'good' : st.nps.score < 0 ? 'bad' : '') : '')}
        ${UI.kpi('要關心', `${st.low} 份`, '整體 3 顆星以下或不太會推薦', st.low ? 'bad' : '')}</section>
      <div class="filters">${sel('range', [['90', '近 3 個月'], ['180', '近半年'], ['year', '今年'], ['all', '全部']])}${sel('type', [['', '全部類型'], ...types.map((t) => [t, t])])}<span class="muted">${evs.length} 場辦完的活動</span></div>
      ${due.length ? `<section class="card warn"><h3>該傳滿意度問卷了 <small class="muted">活動結束 30 天內、還沒傳的 ${due.length} 場</small></h3><ul class="plain qlist">${due.map((e) => evRow(e, canSend ? `<button class="ghost small" data-act="surveyLink" data-id="${esc(e.id)}">傳滿意度問卷</button>` : '')).join('')}</ul>
        ${S.mode === 'cloud' ? '' : '<p class="muted small">要接上資料庫（雲端模式）才能傳連結給客人。</p>'}</section>` : ''}
      ${low.length ? `<section class="card"><h3>要關心的回覆 <small class="muted">打個電話問問發生什麼事，記一筆聯絡</small></h3>${low.map((e) => UI.surveyCard(e)).join('')}</section>` : ''}
      <div class="grid2 tight"><section class="card"><h3>各項平均 <small class="muted">滿分 5 顆星</small></h3>
        ${st.n ? `<table class="tbl sv-avg"><tbody>${EOS.SURVEY_DIMS.map((d) => { const x = st.avg[d.k]; return `<tr><th>${esc(d.name)}</th><td>${x.n ? UI.bar(Math.round((x.avg / 5) * 100), x.avg >= 4.5 ? '#4E7254' : x.avg >= 4 ? '#C29A3C' : '#A8342F') : ''}</td><td class="r"><b>${x.n ? x.avg : '—'}</b></td><td class="r"><small class="muted">${x.n} 份</small></td></tr>`; }).join('')}</tbody></table>` : '<p class="muted">還沒有回覆。</p>'}</section>
        <section class="card"><h3>依活動類型</h3>${byType.length ? `<table class="tbl"><thead><tr><th>類型</th><th class="r">回覆</th><th class="r">整體</th><th class="r">推薦分數</th></tr></thead><tbody>${byType.map(({ t, s }) => `<tr><td>${UI.typeChip(t)}</td><td class="r">${s.n}</td><td class="r">${s.avg.overall.n ? `★ ${s.avg.overall.avg}` : '—'}</td><td class="r">${s.nps.n ? `${s.nps.score > 0 ? '+' : ''}${s.nps.score}` : '—'}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">還沒有回覆。</p>'}
        <p class="muted small">推薦分數：會推薦（9–10 分）的比例減掉不太會推薦（0–6 分）的比例，-100 到 +100。</p></section></div>
      ${quotes.length ? `<section class="card"><h3>可以用的好評 <small class="muted">客人同意分享的（不寫全名），可以放社群、官網</small></h3><ul class="plain quotes">${quotes.map((e) => `<li><blockquote>${esc(EOS.surveyOf(e).like)}</blockquote><small class="muted">${esc(e.type)}・${esc(UI.md(e.date))}・${starHtml(EOS.surveyOf(e).overall)}</small> <button class="ghost small" data-act="surveyQuote" data-id="${esc(e.id)}">複製</button></li>`).join('')}</ul></section>` : ''}
      ${again.length ? `<section class="card"><h3>客人說還想再辦 <small class="muted">記得跟進</small></h3><ul class="plain qlist">${again.map((e) => { const a = EOS.surveyOf(e); return evRow(e, ` ${UI.chip(`${wants(a).join('、')}${a.nextWhen ? `（${a.nextWhen}）` : ''}`, '#B9533A')}${e.clientId && S.can('clients', 2) ? `<button class="ghost small" data-act="clientLog" data-client="${esc(e.clientId)}">記一筆聯絡</button>` : ''}`); }).join('')}</ul></section>` : ''}
      <section class="card"><h3>全部回覆 <small class="muted">${done.length} 份</small></h3>${done.length ? done.slice(0, 60).map((e) => UI.surveyCard(e)).join('') : UI.empty('還沒有回覆', '活動結束後，從這裡、活動頁或客戶頁傳滿意度問卷給客人。')}</section>
      ${waiting.length ? `<section class="card"><h3>已傳、還沒填 <small class="muted">${waiting.length} 場</small></h3><ul class="plain qlist">${waiting.map((e) => evRow(e, `<small class="muted">傳於 ${esc(UI.stamp(e.surveySent) || '')}</small>${canSend ? `<button class="ghost small" data-act="surveyLink" data-id="${esc(e.id)}">再傳一次</button>` : ''}`)).join('')}</ul></section>` : ''}
      <p class="muted small">滿意度問卷的題目：整體、佈置、流程主持、服務、價格（各 1–5 顆星），推薦意願（0–10 分），最喜歡的地方、可以更好的地方，意見能不能分享、照片能不能公開，之後想辦什麼。客人填完如果有在「設定 → 公司資料」填 Google 評論連結，會請客人留評論（每位客人都會看到，不分分數）。</p>`;
  };
  document.addEventListener('change', (e) => {
    const k = e.target.dataset && e.target.dataset.sv;
    if (!k) return;
    F[k] = e.target.value;
    UI.render();
  });

  UI.acts.surveyQuote = async (el) => {
    const ev = S.get('events', el.dataset.id);
    const a = EOS.surveyOf(ev);
    if (!a || !a.like) return;
    UI.toast(await UI.copyText(`「${a.like}」\n— ${ev.type || '活動'}的客人`) ? '已複製好評' : '複製不了，請手動選取');
  };
  UI.acts.surveyConsent = async (el) => {
    const ev = S.get('events', el.dataset.id);
    const c = EOS.surveyConsent(ev);
    if (!ev || !c) return;
    if (UI.draft && UI.draft.key === `events:${ev.id}` && UI.draft.dirty) throw new Error('這場活動有還沒儲存的修改，請先按「儲存」');
    if (!(await UI.confirm('照片設定改成客人選的', `「${ev.title}」的照片能不能公開，改成「${EOS.consentOf(c).name}」？照片牆、作品集會跟著變。`, '改'))) return;
    await S.save('events', { ...ev, consent: c });
    UI.toast('已改好照片設定');
  };
}(typeof globalThis !== 'undefined' ? globalThis : this));
