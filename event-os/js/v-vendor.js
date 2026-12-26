/* 活動企劃營運系統：廠商合作與評分。
 * 活動結束後幫這場用到的廠商打分數（1–5 顆星、下次還找不找、一句話），記在那場活動上；
 * 廠商頁看得到每次的評分、平均、合作過幾次、付過多少錢、合作價格談到哪裡。
 * 外部資源庫：主持、攝影、佈置、餐飲的合作價格追蹤，和「要注意的廠商」（評分低、說不會再找、沒有備援）。 */
(function init(root) {
  const EOS = root.EOS;
  const { S, UI } = EOS;
  const { esc } = UI;
  const nt = (v) => `$${Math.round(EOS.num(v)).toLocaleString('en-US')}`;
  const starsOf = (n) => UI.stars(Math.round(EOS.num(n)));
  const AGAIN_COLOR = { 會: '#4E7254', 看情況: '#A57F2C', 不會: '#A8342F' };
  const SCORE_WORD = ['', '很差', '不太好', '普通', '不錯', '非常好'];

  /* ---------- 活動「廠商人力」分頁：打分數 ---------- */
  UI.vrateCard = (ev) => {
    const ids = EOS.eventVendors(ev);
    if (!ids.length || !ev.date || ev.date > EOS.today()) return '';
    const can = S.can('events', 2) && ev.status !== 'cancel';
    const left = ids.filter((vid) => !EOS.rated(ev, vid)).length;
    const rows = ids.map((vid) => {
      const r = (ev.vrate || {})[vid];
      const v = S.get('vendors', vid);
      const name = v ? esc(v.name) : '（已刪除的廠商）';
      return `<li><a href="#/vendor/${esc(vid)}"><b>${name}</b></a> <small class="muted">${esc(v ? EOS.vcat(v.cat).name : '')}</small>
        ${EOS.rated(ev, vid) ? `<span class="starline" title="${r.score} 顆星">${starsOf(r.score)}</span>${r.again ? UI.chip(`下次${r.again === '會' ? '還會找' : r.again === '不會' ? '不會再找' : '看情況'}`, AGAIN_COLOR[r.again]) : ''}${r.note ? `<small>${esc(r.note)}</small>` : ''}` : '<small class="muted">還沒打分數</small>'}</li>`;
    }).join('');
    return `<section class="card${left ? ' warn' : ''}"><h3>廠商評分 <small class="muted">${left ? `還有 ${left} 家沒打` : '都打完了'}</small>${can ? `<button class="${left ? 'primary' : 'ghost'} small more" data-act="vrate" data-id="${esc(ev.id)}">${left ? '幫廠商打分數' : '改評分'}</button>` : ''}</h3>
      <ul class="plain qlist vr-list">${rows}</ul><p class="muted small">評分會記在廠商頁，下次排廠商時看得到；評分低或說不會再找的，外部資源庫會提醒。</p></section>`;
  };
  UI.acts.vrate = (el) => {
    const id = el.dataset.id;
    if (UI.draft && UI.draft.key === `events:${id}` && UI.draft.dirty) throw new Error('這場活動有還沒儲存的修改，請先按「儲存」再打分數');
    const ev = S.get('events', id);
    if (!ev) return;
    const ids = EOS.eventVendors(ev);
    const role = (vid) => [...new Set([...(ev.crew || []).filter((c) => c.vendorId === vid).map((c) => c.role), ...(((ev.fin || {}).costs) || []).filter((c) => c.vendorId === vid).map((c) => c.name)].filter(Boolean))].join('、');
    const body = ids.map((vid, i) => {
      const r = (ev.vrate || {})[vid] || {};
      const v = S.get('vendors', vid);
      return `<fieldset class="vr-one"><legend><b>${esc(v ? v.name : '（已刪除的廠商）')}</b> <small class="muted">${esc(role(vid))}</small></legend><div class="grid3">
        ${UI.mf(`s${i}`, '這次的表現', { t: 'select', v: r.score ? String(r.score) : '', opts: [5, 4, 3, 2, 1].map((n) => ({ v: String(n), l: `${'★'.repeat(n)}${'☆'.repeat(5 - n)} ${SCORE_WORD[n]}` })), ph: '（先不評）' })}
        ${UI.mf(`a${i}`, '下次還會找他嗎', { t: 'select', v: r.again || '', opts: EOS.VAGAIN, ph: '（先不填）' })}
        ${UI.mf(`n${i}`, '一句話', { v: r.note || '', ph: '例如：準時、照片交件快、跟客人互動好' })}</div></fieldset>`;
    }).join('');
    UI.modal(`幫廠商打分數：${ev.title}`, `<p class="muted small">只有同事看得到，不會給廠商或客人看。</p>${body}`, {
      ok: '儲存評分',
      wide: true,
      onSubmit: async (f) => {
        const cur = S.get('events', id);
        if (!cur) throw new Error('找不到這場活動');
        const vrate = { ...(cur.vrate || {}) };
        let n = 0;
        ids.forEach((vid, i) => {
          const score = Number(f[`s${i}`]) || 0;
          if (!score) {
            if (f[`a${i}`] || f[`n${i}`]) throw new Error(`「${UI.vendorName(vid) || '廠商'}」要先選星星`);
            return;
          }
          const old = vrate[vid] || {};
          const same = old.score === score && (old.again || '') === f[`a${i}`] && (old.note || '') === f[`n${i}`];
          vrate[vid] = same ? old : {
            score, again: f[`a${i}`] || '', note: String(f[`n${i}`] || '').slice(0, 200), by: S.me.id, at: Date.now(),
          };
          n += 1;
        });
        if (!n) throw new Error('至少幫一家廠商選星星');
        const next = { ...cur, vrate };
        // 全部打完：跟期的「廠商評分」打勾
        if (ids.every((vid) => vrate[vid] && vrate[vid].score)) {
          next.tasks = (cur.tasks || []).map((t) => (t.title === '廠商評分' && !t.done ? {
            ...t, done: true, by: S.me.id, doneAt: EOS.today(),
          } : t));
        }
        await S.save('events', next);
        UI.toast('已儲存評分');
      },
    });
  };
  // 總覽：30 天內結束、還沒打完分數的活動
  UI.rateDueList = () => {
    if (!S.can('events', 2)) return [];
    const d = EOS.today();
    const from = EOS.addDays(d, -30);
    return S.list('events').filter((e) => e.date >= from && EOS.rateDue(e, d)).sort((a, b) => (a.date < b.date ? 1 : -1));
  };

  /* ---------- 廠商頁 ---------- */
  UI.vendorHead = (v) => {
    const s = EOS.vendorScore(S.db, v.id);
    return `${s.n ? `<span class="stars" title="${s.n} 場活動評分的平均">${starsOf(s.avg)}</span> ${s.avg}（${s.n} 場評分）` : `<span class="stars" title="還沒有活動評分，先用印象分數">${UI.stars(v.rating)}</span>`}　合作 ${s.uses} 次${s.warn ? ` ${UI.chip(s.warn, '#A8342F', 'solid')}` : ''}`;
  };
  UI.vendorScoreCard = (v) => {
    const s = EOS.vendorScore(S.db, v.id);
    const money = S.money();
    const again = EOS.VAGAIN.filter((k) => s.again[k]).map((k) => UI.chip(`${k === '會' ? '還會找' : k === '不會' ? '不會再找' : '看情況'} ${s.again[k]}`, AGAIN_COLOR[k])).join(' ');
    const rows = s.rows.slice(0, 20).map((r) => `<li><time>${esc(UI.md(r.ev.date))}</time><div><a href="#/event/${esc(r.ev.id)}">${esc(r.ev.title)}</a> <span class="starline">${starsOf(r.score)}</span>${r.again ? UI.chip(r.again === '會' ? '還會找' : r.again === '不會' ? '不會再找' : '看情況', AGAIN_COLOR[r.again]) : ''}
      ${r.note ? `<br><span>${esc(r.note)}</span>` : ''}<small class="muted"> ${esc(UI.staffName(r.by) || '')}</small></div></li>`).join('');
    const pays = money && s.pays.length ? `<h4>付過的錢 <small class="muted">（從活動成本來的，看價格有沒有變）</small></h4><div class="table-wrap"><table class="tbl"><thead><tr><th>日期</th><th>活動</th><th>項目</th><th class="r">金額</th></tr></thead><tbody>
      ${s.pays.slice(0, 12).map((p) => `<tr><td>${esc(UI.md(p.d))}</td><td><a href="#/event/${esc(p.evId)}">${esc(p.title)}</a></td><td>${esc(p.name)}</td><td class="r">${nt(p.amount)}</td></tr>`).join('')}</tbody>
      <tfoot><tr class="tot"><td colspan="3" class="r">${s.pays.length} 筆，平均 ${nt(s.avgPaid)}</td><td class="r">${nt(s.paid)}</td></tr></tfoot></table></div>` : '';
    return `<section class="card"><h3>合作紀錄與評分</h3>
      ${s.warn ? `<p class="note warn">要注意：${esc(s.warn)}。下次排這類廠商時，先考慮${v.backupId ? `備援「${esc(UI.vendorName(v.backupId))}」` : '其他家（還沒設備援廠商）'}。</p>` : ''}
      <section class="kpis">${UI.kpi('活動評分', s.n ? `★ ${s.avg}` : '—', s.n ? `${s.n} 場平均` : '還沒有活動評分', s.n ? (s.avg >= 4.5 ? 'good' : s.avg < 3 ? 'bad' : '') : '')}${UI.kpi('合作', `${s.uses} 次`, s.last ? `最近 ${UI.md(s.last)}` : '')}
        ${money ? UI.kpi('付過', nt(s.paid), s.pays.length ? `平均每次 ${nt(s.avgPaid)}` : '還沒有成本紀錄') : ''}</section>
      ${again ? `<p>${again}</p>` : ''}
      ${rows ? `<ul class="timeline">${rows}</ul>` : '<p class="muted">還沒有活動評分。活動結束後到活動的「廠商人力」打分數，就會記在這裡。</p>'}
      ${pays}</section>`;
  };
  UI.vendorDealFields = (v, ro) => `<h3>合作價格談到哪裡</h3><div class="grid3">${UI.ff(v, 'deal', '進度', {
    t: 'select', opts: EOS.DEALS.filter((d) => d.k).map((d) => ({ v: d.k, l: d.name })), ph: '還沒問', ro,
  })}${UI.ff(v, 'dealAt', '最後更新', { t: 'date', ro })}${UI.ff(v, 'dealNote', '談到的條件', { ro, ph: '例如：一年 10 場以上給 9 折、平日場次另計' })}</div>`;

  /* ---------- 外部資源庫：合作價格追蹤、要注意的廠商 ---------- */
  UI.vendorTrack = () => {
    const money = S.money();
    const vs = S.list('vendors').filter((v) => v.active !== false);
    const d = EOS.today();
    const soon = S.list('events').filter((e) => e.status !== 'cancel' && e.date >= d && e.date <= EOS.addDays(d, 60));
    // 要注意：評分低／說不會再找、重要類別沒有備援、接下來的活動用到但沒設備援
    const warns = [];
    vs.forEach((v) => { const s = EOS.vendorScore(S.db, v.id); if (s.warn) warns.push(`<li><a href="#/vendor/${esc(v.id)}"><b>${esc(v.name)}</b></a> ${UI.chip(s.warn, '#A8342F')}</li>`); });
    EOS.vendorCoverage(S.db).filter((c) => EOS.DEAL_CATS.includes(c.k) && !c.backup).forEach((c) => warns.push(`<li><a href="#/vendors/${esc(c.k)}"><b>${esc(c.name)}</b></a> ${UI.chip(c.count ? `只有 ${c.count} 家，沒有備援` : '一家都還沒有', '#A57F2C')}</li>`));
    const noBackup = new Map();
    soon.forEach((e) => EOS.eventVendors(e).forEach((vid) => {
      const v = S.get('vendors', vid);
      if (v && !v.backupId && EOS.DEAL_CATS.includes(v.cat)) noBackup.set(vid, [...(noBackup.get(vid) || []), e]);
    }));
    noBackup.forEach((evs, vid) => warns.push(`<li><a href="#/vendor/${esc(vid)}"><b>${esc(UI.vendorName(vid))}</b></a> ${UI.chip('還沒設備援廠商', '#A57F2C')}<small class="muted">接下來 ${evs.length} 場會用到：${evs.slice(0, 2).map((e) => `${esc(UI.md(e.date))} ${esc(e.title)}`).join('、')}</small></li>`));
    const cats = EOS.DEAL_CATS.map((k) => ({ c: EOS.vcat(k), list: vs.filter((v) => v.cat === k) }));
    const done = vs.filter((v) => EOS.DEAL_CATS.includes(v.cat) && v.deal === 'set').length;
    const all = vs.filter((v) => EOS.DEAL_CATS.includes(v.cat)).length;
    const track = `<section class="card"><h3>合作價格追蹤 <small class="muted">主持、攝影、佈置、餐飲：已談定 ${done}/${all} 家</small></h3>${UI.bar(all ? (done / all) * 100 : 0, '#4E7254')}
      <div class="deal-grid">${cats.map(({ c, list }) => `<div><h4><a href="#/vendors/${esc(c.k)}">${esc(c.name)}</a> <small class="muted">${list.filter((v) => v.deal === 'set').length}/${list.length}</small></h4>
        ${list.length ? `<ul class="plain">${list.map((v) => { const dl = EOS.dealOf(v.deal); const r = EOS.vendorRating(S.db, v); return `<li><a href="#/vendor/${esc(v.id)}">${esc(v.name)}</a> ${UI.chip(dl.name, dl.color, v.deal === 'set' ? 'solid' : '')}
          <small class="muted">${r ? `★${Math.round(r * 10) / 10}` : ''}${money && v.fin && EOS.num(v.fin.cost) ? `・${nt(v.fin.cost)}` : ''}${v.dealAt ? `・${esc(UI.md(v.dealAt))}` : ''}</small></li>`; }).join('')}</ul>` : '<p class="muted small">還沒有廠商</p>'}</div>`).join('')}</div>
      <p class="muted small">到廠商頁「合作價格談到哪裡」更新進度和談到的條件。</p></section>`;
    return `${warns.length ? `<section class="card warn"><h3>要注意的廠商 <small class="muted">${warns.length} 項</small></h3><ul class="plain qlist">${warns.join('')}</ul></section>` : ''}${track}`;
  };
}(typeof globalThis !== 'undefined' ? globalThis : this));
