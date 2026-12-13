/* 畫面：排班頁（請假、特休、換班、時段分析、一鍵配對、備用名單、新增人力試算、寄信紀錄、確認班表、臨時徵人）。
   從 live-views.js 拆出來，共用 OS.lvKit 的小工具；要在 live-views.js 之後載入。 */
(function () {
  const OS = window.OS;
  const S = OS.SEED;
  const L = OS.live;
  const Sch = OS.sched;
  const V = OS.lv;
  const { hm, money, pct } = OS;
  const { ui, esc, nm, whyAttr, kpi, sopBtn, times, head } = OS.lvKit;

  /* ================= 排班 ================= */
  const availShort = { all: '', am: '只能早', pm: '只能晚', off: '不行' };
  // 我的特休與今年的請假（員工自己看）
  function myLeave(st, D) {
    const A = L.alOf(st, D.now, D.me.id);
    if (!A) return '';
    const C = A.cur;
    const by = L.lvYear(st, D.me.id, D.now.date.slice(0, 4));
    const n = Object.values(by).reduce((t, x) => t + x.n, 0);
    const t = A.noHire ? '我的特休：店長還沒填到職日' : C ? `我的特休：剩 ${C.left} 小時（約 ${Math.round((C.left / (8 * A.r)) * 10) / 10} 天）・${L.mdY(C.to, D.now.date)} 到期${C.pend ? `・待核准 ${C.pend} 小時` : ''}` : `我的特休：${A.next ? `${L.mdY(A.next.from, D.now.date)} 滿 6 個月開始有 ${A.next.days} 天` : '還沒有'}`;
    return `<p class="note mt" id="myal"><button class="lnk" ${whyAttr('alMe', '')}>${t}</button>・<button class="lnk" ${whyAttr('lvYear', D.me.id)}>今年請假 ${n} 天</button></p>`;
  }
  // 人員頁：每個人的到職日、年資、這一年的特休（天、小時）、已休、剩下、到期、告知、上一年要折算的；補登請假
  function annualPanel(st, D) {
    if (!L.alAll) return '';
    const all = L.alAll(st, D.now);
    if (!all.length) return '';
    const yr = D.now.date.slice(0, 4);
    const owe = all.filter((x) => x.prev && !x.prev.paid && x.prev.left > 0 && x.prev.to >= (st.created || ''));
    const soon = all.filter((x) => x.cur && x.cur.left > 0 && x.cur.daysLeft <= L.AL_SOON);
    const tot = all.reduce((t, x) => t + (x.cur ? x.cur.pay : 0), 0);
    const other = (x) => { const by = L.lvYear(st, x.sid, yr); const ks = Object.keys(L.LVK).filter((k) => k !== 'annual' && by[k]); return ks.length ? ks.map((k) => `${L.LVK[k].n.split('（')[0]} ${by[k].n}`).join('・') : '—'; };
    const row = (x) => {
      const C = x.cur;
      // 用系統之後才開始的這一年：30 天內要告知（需要處理會提醒）；之前就開始的，可以補傳一次通知並記下日期
      const act = C && !C.noted ? (C.from >= (st.created || '') ? `<button class="btn sm p" data-act="alNotice" data-id="${x.sid}">告知排休</button>` : `<button class="btn sm" data-act="alNotice" data-id="${x.sid}">傳特休通知</button>`) : '';
      const pay = owe.includes(x) ? `<button class="btn sm p" data-act="alPay" data-id="${x.sid}">登記已發 ${money(x.prev.pay)}</button>` : '';
      return `<tr ${whyAttr('al', x.sid)}><td><button class="lnk" ${whyAttr('al', x.sid)}><b>${esc(x.name)}</b></button>${x.r < 1 ? `<br><span class="note">兼職 ×${x.r}</span>` : ''}</td>
        <td>${x.hire ? `${L.ymdText(x.hire)}<br><span class="note">${L.senText(x.mo || 0)}</span>` : '<span class="chip amber">未填</span>'}</td>
        <td class="n">${C ? `${C.days} 天<br><span class="note">${C.hours} 小時</span>` : x.next ? `<span class="note">${L.mdY(x.next.from, D.now.date)} 起 ${x.next.days} 天</span>` : '—'}</td>
        <td class="n">${C ? C.used : '—'}</td><td class="n">${C ? `<b>${C.left}</b>` : '—'}</td>
        <td>${C ? `${L.mdY(C.to, D.now.date)}${C.daysLeft <= L.AL_SOON && C.left > 0 ? '<br><span class="chip amber">快到期</span>' : ''}` : '—'}</td>
        <td>${C ? (C.noted ? `<span class="chip green">${L.md(C.noted)} 已告知</span>` : act) : ''}${pay}</td>
        <td><button class="lnk" ${whyAttr('lvYear', x.sid)}>${other(x)}</button></td></tr>`;
    };
    return `<section class="pn mt" id="annual"><h2>特休與請假<span class="r"><button class="btn sm" data-act="lvLogOpen">補登請假</button></span></h2>
      ${owe.length ? `<div class="warnbox bad"><button class="lnk" ${whyAttr('alPayDue', owe[0].sid)}><b>上一年度特休沒休完要折算</b>：${owe.map((x) => `${esc(x.name)} ${x.prev.left} 小時 ${money(x.prev.pay)}（${L.md(x.prev.payBy)} 前）`).join('、')}</button></div>` : ''}
      ${soon.length ? `<div class="warnbox"><button class="lnk" ${whyAttr('alExp', soon[0].sid)}><b>特休 30 天內到期</b>：${soon.map((x) => `${esc(x.name)} 剩 ${x.cur.left} 小時（${L.md(x.cur.to)}）`).join('、')}，先排休</button></div>` : ''}
      <div class="scroll"><table class="altab"><thead><tr><th>員工</th><th>到職日・年資</th><th class="n">這一年特休</th><th class="n">已休（時）</th><th class="n">剩（時）</th><th>到期</th><th>告知・折算</th><th data-nowhy>${yr} 年其他假</th></tr></thead>
      <tbody>${all.map(row).join('')}</tbody></table></div>
      <p class="note mt" data-nowhy><span class="al-m">手機只列重點：點名字看到職日、已休、今年其他假，也在那裡告知排休；要折算的點上面紅色那一行。</span>週年制：從到職日起算，滿 6 個月 3 天、1 年 7 天、2 年 10 天、3 年 14 天、5 年 15 天、10 年起每年加 1 天（最多 30 天）。兼職照近 4 週的每週工時 ÷ 40 的比例。符合條件 30 天內要告知；到期沒休完的要折算工資（勞基法第 38 條）。點名字看怎麼算。</p>
      <p class="note" data-nowhy>到期前沒休完的全部折算約 ${money(tot)}（照現在的時薪）。</p></section>`;
  }
  V.lvLogModal = function lvLogModal(st, D) {
    const crew = L.crew(st).filter((s) => s.role !== 'owner');
    return `<h2>補登請假</h2><p class="note">員工打電話請假、系統開始用之前已經休過的特休，都在這裡登記（直接算已核准）。今天的話，還沒開始的班會移除。</p>
      <div class="two"><label class="field">員工<select id="ll-sid">${crew.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></label>
      <label class="field">日期<input id="ll-date" type="date" max="${D.now.date}" value="${D.now.date}"></label></div>
      <div class="two"><label class="field">假別<select id="ll-kind">${Object.entries(L.LVK).map(([k, K]) => `<option value="${k}">${K.n}・${L.lvPayName(K.pay)}</option>`).join('')}</select></label>
      <label class="field">時數（留空＝照當天排班）<input id="ll-h" type="number" min="0.5" max="12" step="0.5" placeholder="例如 8"></label></div>
      <label class="field">原因<input id="ll-why" maxlength="30" placeholder="例如：感冒"></label>
      <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="lvLogSave">登記</button></div>`;
  };
  function requests(st, D, mineOnly) {
    const me = D.me.id;
    const lv = st.leaves.filter((l) => !mineOnly || l.sid === me).map((l, i) => [l, i]).sort((x, y) => (y[0].at || '').localeCompare(x[0].at || '') || y[0].date.localeCompare(x[0].date) || y[1] - x[1]).map(([l]) => l).slice(0, 12); // 最近申請的在上面
    const sw = st.swaps.filter((s) => !mineOnly || s.from === me || s.to === me).slice().reverse().slice(0, 12);
    // block：換班現在核准不了（代班同事時間重疊、勞基法不過、班已開始……）就只留「退回」
    const status = (o, kind, block) => (o.st === 'pending'
      ? (mineOnly ? '<span class="chip amber">待核准</span>' : `${block ? '' : `<button class="btn sm p" data-act="${kind}" data-id="${o.id}" data-ok="1">核准</button>`}<button class="btn sm${block ? ' p' : ''}" data-act="${kind}" data-id="${o.id}" data-ok="0">退回</button>`)
      : `<span class="chip ${o.st === 'ok' ? 'green' : ''}">${o.st === 'ok' ? '已核准' : '已退回'}</span>`);
    // 待核准的請假：當天的班誰能代（備選、備用），可以「核准並找代班」一次做完
    const cover = (l) => {
      if (mineOnly || l.st !== 'pending' || !L.backups) return { txt: '', btn: '' };
      const sh = st.shifts.find((x) => x.sid === l.sid && x.date === l.date && (x.date > D.now.date || x.s > D.now.min));
      if (!sh) return { txt: '', btn: '' };
      const ok = L.backups(st, D.now, D.me.id, sh).ok;
      return {
        txt: `<p><button class="lnk" ${whyAttr('bk', `${sh.id}|${ok[0] ? ok[0].sid : ''}|${sh.date}|${sh.s}|${sh.e}|${sh.sid}`)}>${hm(sh.s)}–${hm(sh.e)} 的班：${ok.length ? `備選 ${nm(st, ok[0].sid)}${ok[1] ? `、備用 ${nm(st, ok[1].sid)}` : ''}` : '沒有人能代'}</button></p>`,
        btn: ok.length ? `<button class="btn sm p" data-act="leave" data-id="${l.id}" data-ok="1" data-cover="1">核准並找代班</button>${L.openCall && !sh.draft ? `<button class="btn sm" data-act="leave" data-id="${l.id}" data-ok="1" data-call="1">核准並問備用名單</button>` : ''}` : '',
      };
    };
    // 假別、時數、工資（live-leave.js）；舊的申請沒有假別：店長核准前可以補選
    const lvSub = (l) => {
      const K = L.LVK && L.LVK[l.kind];
      const p = K ? L.lvPay(st, l) : null;
      const A = K && l.kind === 'annual' && !mineOnly && l.st === 'pending' ? L.alOf(st, D.now, l.sid) : null;
      return [K ? `${l.h} 小時・${L.lvPayName(p ? p.rate : K.pay)}` : '', A && A.cur ? `特休剩 ${A.cur.left} 小時` : '', l.why ? esc(l.why) : '未填原因', `${L.md(l.at)} ${l.logged ? '店長補登' : '申請'}`].filter(Boolean).join('・');
    };
    const kindSel = (l) => (!mineOnly && l.st === 'pending' && !(L.LVK && L.LVK[l.kind]) && L.LVK ? `<label class="lvk">假別<select class="mini" id="lk-${l.id}"><option value="">不分假別</option>${Object.entries(L.LVK).map(([k, K]) => `<option value="${k}">${K.n}</option>`).join('')}</select></label>` : '');
    const rows = lv.map((l) => { const cv = cover(l); return `<div class="li"><span class="chip">${l.kind && L.LVK && L.LVK[l.kind] ? L.LVK[l.kind].n.split('（')[0] : '請假'}</span><div class="m"><button class="mw" ${whyAttr('leave', l.id)}><b>${nm(st, l.sid)}・${L.dayLabel(l.date)}</b><p>${lvSub(l)}</p></button>${cv.txt}${kindSel(l)}</div>${cv.btn}${status(l, 'leave')}</div>`; })
      .concat(sw.map((w) => {
        const sh = st.shifts.find((x) => x.id === w.shift);
        const block = w.st === 'pending' && L.swapBlock ? L.swapBlock(st, D.now, me, w) : '';
        const clash = !block && w.st === 'pending' && sh && !L.okOn(st, w.to, sh.date, sh.s, sh.e);
        const chip = block ? `<p><span class="chip red">${esc(block)}${mineOnly ? '，店長會退回' : '，核准不了'}</span></p>` : (clash ? `<p><span class="chip amber">${nm(st, w.to)}這天登記「${OS.availLabel(L.avOn(st, w.to, sh.date))}」</span></p>` : '');
        return `<div class="li"><span class="chip">換班</span><button class="m" ${whyAttr('swap', w.id)}><b>${nm(st, w.from)} → ${nm(st, w.to)}</b><p>${sh ? `${L.dayLabel(sh.date)} ${hm(sh.s)}–${hm(sh.e)}` : '班已調整'}${w.why ? `・${esc(w.why)}` : ''}</p>${chip}</button>${status(w, 'swap', block)}</div>`;
      }));
    return rows.length ? `<div class="list">${rows.join('')}</div>` : '<p class="empty">目前沒有請假或換班申請。</p>';
  }

  /* ---------- 排班升級：時段分析、一鍵配對、備用名單、新增人力試算、寄信紀錄 ---------- */
  const P100 = (x) => Math.round(x * 100);
  function mySection(st, D) {
    const p = L.prefs(st, D.now)[D.me.id];
    const me = D.me;
    const bars = p ? `<div class="rows">${Sch.BANDS.map((b) => { const x = p.band[b.k]; return `<div class="row"><span class="t">${b.n}</span><span class="bar"><i style="width:${P100(x.share)}%;background:${p.best === b.k ? 'var(--s2)' : 'var(--fc2)'}"></i></span><button class="v lnk" ${whyAttr('prefCell', `${me.id}|${b.k}`)}>${P100(x.share)}%<span class="vh">：我的${b.n}，看怎麼算</span></button></div>`; }).join('')}</div>
      <p class="mt"><button class="lnk" ${whyAttr('pref', me.id)}>${p.n ? `${esc(p.label)}・最適合${L.BAND[p.best]}` : '還沒有上班紀錄'}</button></p>` : '<p class="empty">還沒有上班紀錄。</p>';
    return `<div class="g g2 mt">
      <section class="pn"><h2>我常上的時段<button class="r lnk" ${whyAttr('pref', me.id)}>近 ${L.PREF_DAYS / 7} 週</button></h2>${bars}${V.habit && p && p.n ? `<div class="mt"><button class="btn sm" data-act="habit" data-id="${esc(me.id)}">看我的排班習慣</button></div>` : ''}<p class="note mt" data-nowhy>店長排班、找人代班時會參考；想多排或少排哪個時段，改上面的可上班時段。</p></section>
      <section class="pn" id="notify"><h2>班表寄到信箱、LINE</h2><label class="field">我的信箱<input id="me-email" type="email" maxlength="120" autocomplete="email" value="${esc(me.email || '')}" placeholder="例如 name@example.com"></label>
        <div class="mt"><button class="btn p" data-act="myEmail">存檔</button></div><p class="note mt" data-nowhy>店長發布班表時，會把你這週的班寄到這個信箱；只有你和店長看得到。留空＝不寄。</p>
        <h3 class="sub lnhd">LINE 通知</h3>
        <div class="lnrow">${me.line ? '<span class="chip green">已綁定</span><span class="note">班表、徵人、確認提醒會傳到 LINE</span><button class="btn sm" data-act="lineOff">解除綁定</button>' : '<span class="chip">還沒綁定</span><span class="note">加店的官方帳號好友，傳綁定碼就好</span><button class="btn sm p" data-act="lineBind">綁定 LINE</button>'}</div></section>
    </div>`;
  }
  /* ---------- 確認班表、臨時徵人 ---------- */
  const tmOf = (o) => (o ? `${L.dayLabel(o.date)} ${hm(o.t)}` : '');
  function ackPanel(st, D) {
    const rows = [0, 1].map((w) => {
      const k = L.ackOf(st, D.now, D.dates[w][0]);
      const x = k.pub && k.list.find((y) => y.sid === D.me.id);
      if (!x) return '';
      return `<div class="li"><button class="m" ${whyAttr('ackMe', w)}><b>${w ? '下週' : '本週'} ${L.md(k.mon)}–${L.md(L.addDays(k.mon, 6))}・${x.n} 個班、${Math.round(x.h * 10) / 10} 小時</b><p>${x.ack ? `${tmOf(x.ack)} 確認收到` : '還沒確認：按右邊的「確認收到」'}</p></button>${x.ack ? '<span class="chip green">已確認</span>' : `<button class="btn sm p" data-act="ackWeek" data-id="${w}">確認收到</button>`}</div>`;
    }).join('');
    return rows ? `<section class="pn mt" id="ack"><h2>確認班表<span class="r">店長看得到你確認了沒</span></h2><div class="list">${rows}</div></section>` : '';
  }
  const callState = (c, me) => {
    if (c.st === 'done') return c.took === me ? '你接了，謝謝' : '已經有人接了';
    if (c.st === 'off') return '店長取消了，不用來';
    if (c.st === 'gone') return '時間到了';
    return c.no.includes(me) ? '你回覆了「這次不行」' : '先回先排';
  };
  function myCalls(st, D) {
    const me = D.me.id;
    const list = (st.calls || []).filter((c) => c.ask.some((b) => b.sid === me) && c.date >= D.now.date).slice(0, 4);
    if (!list.length) return '';
    return `<section class="pn mt" id="calls"><h2>臨時徵人<span class="r">店長問你能不能來</span></h2><div class="list">${list.map((c) => {
      const can = c.st === 'open' && !c.no.includes(me);
      return `<div class="li wr"><span class="chip ${can ? 'red' : c.took === me ? 'green' : ''}">徵人</span><button class="m" ${whyAttr('call', c.id)}><b>${L.slotText(c)}</b><p>${esc(c.why || '臨時缺人')}・${callState(c, me)}</p></button>${can ? `<button class="btn sm p" data-act="callYes" data-id="${c.id}">我可以</button><button class="btn sm" data-act="callNo" data-id="${c.id}">這次不行</button>` : ''}</div>`;
    }).join('')}</div><p class="note mt" data-nowhy>只問排進去也合法的人（可上班時段、勞基法都檢查過），先回「我可以」的人排進去。</p></section>`;
  }
  function callSection(st, D) {
    const list = (st.calls || []).slice(0, 6);
    const chip = { open: 'amber', done: 'green', off: '', gone: 'red' };
    const detail = (c) => {
      if (c.st === 'done') return `${nm(st, c.took)} 接了・${tmOf(c.tookAt)}`;
      if (c.st === 'off') return '已取消，通知被問的人不用來';
      if (c.st === 'gone') return `問了 ${c.ask.length} 位，到開始都沒有人接`;
      return `問了 ${c.ask.length} 位：${c.ask.map((b) => nm(st, b.sid)).join('、')}・${c.no.length} 位說不行`;
    };
    const rows = list.map((c) => {
      const wait = c.st === 'open' ? c.ask.find((b) => !c.no.includes(b.sid)) : null;
      return `<div class="li wr"><span class="chip ${chip[c.st]}">${L.CALL_ST[c.st]}</span><button class="m" ${whyAttr('call', c.id)}><b>${L.slotText(c)}${c.why ? `・${esc(c.why)}` : ''}</b><p>${detail(c)}</p></button>${st.demo && wait ? `<button class="btn sm" data-act="demoMe" data-id="${wait.sid}">試用：換成${nm(st, wait.sid)}回覆</button>` : ''}${c.st === 'open' ? `<button class="btn sm" data-act="callOff" data-id="${c.id}">取消</button>` : ''}</div>`;
    }).join('');
    return `<section class="pn mt" id="calls"><h2>臨時徵人<span class="r">先回先排</span></h2>${rows ? `<div class="list">${rows}</div>` : '<p class="empty">還沒有徵人。</p>'}
      <p class="note mt" data-nowhy>有人臨時不能來：點班表上的班 →「問備用名單」；請假：按「核准並問備用名單」；某天要多一個人：在備用名單按「問中午／問晚上」。只問排進去也合法的人，一起問，先回「我可以」的人排進去；班開始了還沒人接就結束。有綁定 LINE 的人在 LINE 上就能直接回覆。</p></section>`;
  }
  V.lineModal = (st, D, j) => (j.demo
    ? `<h2>綁定 LINE 通知</h2><ol class="howto" data-nowhy><li>用手機加店的 LINE 官方帳號好友</li><li>把綁定碼傳給官方帳號（正式版會在這裡顯示 6 位數，10 分鐘內有效）</li><li>官方帳號回「綁定完成」就好了：之後班表、徵人、確認提醒都會傳到 LINE，徵人可以直接在 LINE 上按「我可以」</li></ol>
      <p class="note">試用版沒有真的官方帳號；按「模擬綁定」看看綁定後的樣子。</p><div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="lineDemo">模擬綁定</button></div>`
    : `<h2>綁定 LINE 通知</h2><ol class="howto" data-nowhy><li>${j.add ? `<a href="${esc(j.add)}" target="_blank" rel="noopener">加「${esc(j.name || '店的官方帳號')}」好友</a>${j.basicId ? `（LINE ID ${esc(j.basicId)}）` : ''}` : '用手機加店的 LINE 官方帳號好友'}</li><li>把這組綁定碼傳給官方帳號：<b class="bigcode">${esc(j.code)}</b>（10 分鐘內有效）</li><li>官方帳號回「綁定完成」就好了；這個頁面幾秒後會顯示「已綁定」</li></ol>
      <div class="acts"><button class="btn p" data-act="close">好</button></div>`);
  function prefSection(st, D, w) {
    const P = L.prefs(st, D.now);
    const hab = !!V.habit;
    const B = Sch.BANDS;
    const rows = L.crew(st).map((s) => {
      const p = P[s.id];
      if (!p) return '';
      return `<tr><th scope="row">${hab ? `<button class="hb-nm" data-act="habit" data-id="${esc(s.id)}" data-w="${w}"><b>${esc(s.name)}</b><span class="note">${esc(s.title)}</span><span class="vh">：看排班習慣</span></button>` : `<b>${esc(s.name)}</b><br><span class="note">${esc(s.title)}</span>`}</th>${B.map((b) => { const x = p.band[b.k]; return `<td class="${p.n && p.best === b.k ? 'best' : ''}"><button class="pc" style="--p:${P100(x.share)}%" ${whyAttr('prefCell', `${s.id}|${b.k}`)}><span>${P100(x.share)}%</span><small>適合 ${P100(x.fit)}</small><span class="vh">：${esc(s.name)}${b.n}，看怎麼算</span></button></td>`; }).join('')}
        <td><button class="lnk" ${whyAttr('pref', s.id)}>${p.n ? `適合${L.BAND[p.best]}` : '還沒有紀錄'}<br><span class="note">${esc(p.label)}</span></button></td><td><button class="lnk" ${whyAttr('pref', s.id)}>${p.days.length ? p.days.map((d) => `週${OS.WEEK[d]}`).join('、') : '—'}<span class="vh">：${esc(s.name)}常上的日子</span></button></td><td class="n"><button class="lnk" ${whyAttr('pref', s.id)}>${p.nSeen ? pct(p.onAll) : '—'}<span class="vh">：${esc(s.name)}準時率</span></button></td></tr>`;
    }).join('');
    return `<section class="pn mt" id="pref"><h2>員工時段分析<span class="r"><button class="lnk" ${whyAttr('prefRule', '')}>近 8 週的班・適合度怎麼算</button></span></h2>
      <div class="scroll"><table class="pref"><thead><tr><th>員工</th>${B.map((b) => `<th>${b.n}<br><span class="note" data-nowhy>${hm(b.s)}–${hm(b.e)}</span></th>`).join('')}<th>最適合</th><th>常上</th><th class="n">準時</th></tr></thead><tbody>${rows}</tbody></table></div>
      <p class="note mt" data-nowhy>${hab ? '點名字看這個人的排班習慣：常上的班、星期幾幾點在班、通常幾點到幾點走、每週上幾天，和這週排的班比一比。' : ''}格子的百分比＝這個時段占這個人上班的比例（照時段長度換算，長的時段不會比較吃香）；框起來的是最適合的時段。一鍵排班、一鍵配對、備選人力都會先排適合的人。</p></section>`;
  }
  function matchSection(st, D, w) {
    const fp = L.fillPreview(st, D.now, D.me.id, w);
    const sb = L.standby(st, D.now, D.me.id, w).filter((x) => !x.past);
    const left = fp.list.length
      ? `<div class="list">${fp.list.map((x, i) => `<div class="li"><span class="chip green">${L.BAND[x.band]}</span><button class="m" ${whyAttr('fillRow', `${w}|${i}`)}><b>${L.dayLabel(x.date)} ${hm(x.s)}–${hm(x.e)}・${nm(st, x.sid)}</b><p>適合度 ${P100(x.fit)}・${x.h} 小時</p></button></div>`).join('')}</div>
        <div class="mt"><button class="btn p" data-act="fill">一鍵配對（補 ${fp.list.length} 個班）</button></div>`
      : `<p class="empty">${!fp.has ? '這週還沒排班：先按上面的「一鍵排班」。' : fp.before ? `<button class="lnk" ${whyAttr('fillPre', w)}>還缺 ${fp.before} 人時（${fp.slotsBefore} 個時段），但現有人力都排滿了：可上班時段、每週工時上限或勞基法不允許。臨時缺人先找右邊的備用名單，長期看下面的新增人力試算。</button>` : '每個時段人力都夠，不用補。'}</p>`;
    const name = (c) => (c.length ? c.map((x) => nm(st, x.sid)).join('、') : '沒有');
    const ask = (x) => (L.openCall ? x.slots.filter((sl) => sl.c.length).map((sl) => `<button class="btn sm" data-act="callSlot" data-date="${x.date}" data-k="${sl.k}">問${L.BAND[sl.band]}<span class="vh">：${L.dayLabel(x.date)}</span></button>`).join('') : '');
    const right = sb.length ? `<div class="list">${sb.map((x) => `<div class="li"><button class="m" ${whyAttr('standby', x.date)}><b>${L.dayLabel(x.date)}</b><p>${x.slots.map((sl) => `${L.BAND[sl.band]}：${name(sl.c)}`).join('　')}</p></button>${ask(x)}</div>`).join('')}</div>` : '<p class="empty">這週已經沒有要排的日子。</p>';
    const note = '<p class="note mt" data-nowhy>中午＝午間尖峰支援班、晚上＝晚間尖峰支援班；照適合度排前兩位，勞基法和可上班時段都檢查過。按「問中午／問晚上」會同時問能來的人，先回的人排進去；點班表上的班可以直接改給備選人力。</p>';
    // 沒有可以補的班：不要留半邊空白，備用名單直接排成一格一天
    if (!fp.list.length && sb.length) {
      return `<section class="pn mt"><h2>一鍵配對與備用名單<span class="r"><button class="lnk" ${whyAttr('fillPre', w)}>缺 ${fp.before} → ${fp.after} 人時</button></span></h2>${left.replace('class="empty"', 'class="empty" style="margin-bottom:12px"').replace('右邊的備用名單', '下面的備用名單')}
        <h3 class="sub">備用名單：那天沒排班、臨時可以支援</h3>
        <div class="sbgrid">${sb.map((x) => `<div class="sbd"><button class="sbw" ${whyAttr('standby', x.date)}><b>${L.dayLabel(x.date)}</b>${x.slots.map((sl) => `<span>${L.BAND[sl.band]}：${name(sl.c)}</span>`).join('')}</button>${ask(x) ? `<div class="sbb">${ask(x)}</div>` : ''}</div>`).join('')}</div>${note}</section>`;
    }
    return `<div class="g g2 mt">
      <section class="pn"><h2>一鍵配對會補這些班<span class="r"><button class="lnk" ${whyAttr('fillPre', w)}>缺 ${fp.before} → ${fp.after} 人時</button></span></h2>${left}</section>
      <section class="pn"><h2>備用名單<span class="r">那天沒排班、臨時可以支援</span></h2>${right}${note}</section>
    </div>`;
  }
  function hireSection(st, D, w) {
    const H = L.hireSim(st, D.now, D.me.id, w);
    if (!H.base.has) return '';
    if (!H.base.after) return `<section class="pn mt"><h2>新增人力試算</h2><p class="empty">一鍵配對後每個時段都夠，不用加人。</p></section>`;
    const cards = H.list.map((h) => `<div class="hire ${H.best === h.k ? 'best' : ''}"><b>${esc(h.name)}${H.best === h.k ? ' <span class="chip green">最有效</span>' : ''}</b>
      <button class="lnk" ${whyAttr('hire', `${h.k}|${w}`)}><span class="big">可補 ${h.gain} 人時</span><br><span class="note">還缺 ${H.base.after} → ${h.after}・排 ${h.n} 個班、${h.hrs} 小時・這週約 +${money(h.cost)}</span></button>
      ${h.gain ? `<button class="btn sm ${H.best === h.k ? 'p' : ''}" data-act="hireOpen" data-k="${h.k}" data-w="${w}">新增並套用</button>` : ''}</div>`).join('');
    return `<section class="pn mt" id="hire"><h2>新增人力試算<span class="r"><button class="lnk" ${whyAttr('fillPre', w)}>一鍵配對後還缺 ${H.base.after} 人時</button></span></h2>
      <div class="hires">${cards}</div>
      <p class="note mt" data-nowhy>假設多一位兼職（時薪照店裡最低的兼職），跑一次一鍵配對，看缺的人時少多少。按「新增並套用」填姓名和 PIN，存檔後直接照這個時段排進${w ? '下週' : '本週'}的缺口。</p></section>`;
  }
  function mailSection(st) {
    const bs = L.mailBatches(st).slice(0, 4);
    // 寄信服務、LINE 有沒有設定（伺服器只回有沒有，不回金鑰）
    const cf = OS.lcfg || {};
    const how = st.demo ? '試用版不會真的寄出或傳 LINE；正式版要在伺服器設定寄信服務（RESEND_API_KEY、MAIL_FROM）和店的 LINE 官方帳號（ROS_LINE_TOKEN、ROS_LINE_SECRET）。'
      : `${cf.mail ? '寄信服務已設定。' : '寄信服務還沒設定（RESEND_API_KEY、MAIL_FROM），信不會寄出。'}${cf.line ? 'LINE 官方帳號已設定。' : 'LINE 官方帳號還沒設定（ROS_LINE_TOKEN、ROS_LINE_SECRET），不會傳 LINE。'}員工一樣收到系統內通知。`;
    const sumOf = (o) => Object.values(o || {}).reduce((a, b) => a + b, 0);
    const line = (b) => Object.entries(b.c || { mail: b.n }).map(([ch, o]) => `${L.CH[ch]} ${sumOf(o)}：${Object.entries(o).map(([k, n]) => `${(ch === 'line' ? L.LINE_ST : L.MAIL_ST)[k] || k} ${n}`).join('・')}`).join('　');
    return `<section class="pn mt" id="mail"><h2>通知紀錄<span class="r">發布班表、徵人、確認提醒寄的信和 LINE</span></h2>${bs.length ? `<div class="list">${bs.map((b) => `<div class="li"><button class="m" ${whyAttr('mailLog', b.k)}><b>${L.dayLabel(b.date)} ${hm(b.t)}・${b.list.length} 則</b><p>${line(b)}</p></button></div>`).join('')}</div>` : '<p class="empty">還沒有寄過信或傳過 LINE。</p>'}
      <p class="note mt" data-nowhy>${how}</p></section>`;
  }
  V.schedCfgModal = (st) => {
    const c = L.schedCfgOf(st);
    return `<h2>每週自動發布班表</h2><p class="note">時間到了（之後第一次有人打開系統時）就發布下週班表、通知全員、寄信給有填信箱的人。</p>
      <label class="field" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" id="sc-on" ${c.on ? 'checked' : ''}> 開啟每週自動發布</label>
      <div class="two"><label class="field">每週<select id="sc-dow">${OS.WEEK.map((wd, d) => `<option value="${d}" ${c.dow === d ? 'selected' : ''}>週${wd}</option>`).join('')}</select></label><label class="field">時間<select id="sc-t">${times(6 * 60, 23 * 60 + 30, c.t)}</select></label></div>
      <label class="field" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" id="sc-make" ${c.make ? 'checked' : ''}> 下週還沒排，就先一鍵排班再發布</label>
      <p class="note">有勞基法違規時不會發布，會通知店長調整；發布前都可以手動改班表。</p>
      <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="schedCfgSave">存檔</button></div>`;
  };

  V.schedule = function schedule(st, D) {
    const v = D.v;
    const w = ui.week;
    const me = D.me;
    const mgr = D.mgr;
    const dates = D.dates[w];
    const pubW = v.pubW[w];
    const hidden = !mgr && !pubW;
    const list = Sch.shifts(v, w).filter((x) => mgr || !x.draft);
    const cov = Sch.coverage(v, w);
    const Lw = Sch.law(v, w);
    const X = Sch.stats(v, w);
    const past = (d) => dates[d] < D.now.date;
    const isToday = (d) => dates[d] === D.now.date;
    const flag = {};
    Lw.issues.forEach((i) => { if (i.id && (!flag[i.id] || i.lvl === 'bad')) flag[i.id] = i; });
    const tabs = `<div class="filters" role="group" aria-label="選擇週次" style="margin:0">${[0, 1].map((k) => { const ds = D.dates[k]; const n = Sch.shifts(v, k).length; return `<button data-act="week" data-w="${k}" aria-pressed="${w === k}">${k ? '下週' : '本週'} ${L.md(ds[0])}–${L.md(ds[6])}${mgr ? `・${!n ? '未排' : v.pubW[k] ? '已發布' : '草稿'}` : ''}</button>`; }).join('')}</div>`;
    const crew = L.crew(st);
    const rows = crew.map((s) => {
      const p = Lw.per[s.id] || { hours: 0, ot: 0 };
      const cells = OS.WEEK.map((wd, d) => {
        const mine = list.filter((x) => x.sid === s.id && x.d === d).sort((a, b) => a.s - b.s);
        const lv = st.leaves.find((l) => l.sid === s.id && l.date === dates[d] && l.st !== 'no');
        const av = (Sch.avOf(v, w)[s.id] || [])[d] || 'all';
        const own = s.id === me.id;
        const btns = mine.map((x) => {
          const started = past(d) || (isToday(d) && x.s <= D.now.min);
          const clickable = mgr ? !past(d) : own && !started && !x.draft;
          const f = mgr && flag[x.id];
          return `<button class="shift ${own && !mgr ? 'me' : ''} ${x.draft ? 'draft' : ''} ${f ? f.lvl : ''}" ${clickable ? `data-act="shift" data-id="${x.id}"` : `${whyAttr('shift', x.id)} data-ro="1"`} title="${esc(s.name)} ${hm(x.s)}–${hm(x.e)}${f ? `・${esc(f.rule)}` : ''}">${hm(x.s)}–${hm(x.e)}</button>`;
        }).join('');
        const tag = lv ? `<span class="chip ${lv.st === 'ok' ? '' : 'amber'}">${lv.st === 'ok' ? '請假' : '請假待核'}</span>` : (!mine.length && !past(d) && (availShort[av] || OS.availSpan(av)) ? `<span class="av" data-nowhy>${availShort[av] || `只能 ${OS.availLabel(av)}`}</span>` : '');
        const add = mgr && !past(d) && !(lv && lv.st === 'ok') ? `<button class="add" data-act="addshift" data-sid="${s.id}" data-date="${dates[d]}" aria-label="幫${esc(s.name)}加 ${L.dayLabel(dates[d])} 的班">+</button>` : '';
        return `<td class="${isToday(d) ? 'td' : ''}">${btns}${tag}${!btns && !tag && !mgr ? '<span class="note">休</span>' : ''}${add}</td>`;
      }).join('');
      const info = mgr || s.id === me.id ? `<br><button class="lnk note" ${whyAttr('wkStaff', `${s.id}|${w}`)}>${p.hours}h${mgr && p.pay ? `・${money(p.pay)}` : ''}${p.ot ? `・<b class="dn">加班 ${p.ot}h</b>` : ''}<span class="vh">：${esc(s.name)}${w ? '下週' : '本週'}工時，看怎麼算</span></button>` : '';
      return `<tr class="${!mgr && s.id === me.id ? 'cur' : ''}"><td><b>${esc(s.name)}</b><br><span class="note">${esc(s.title)}</span>${info}</td>${cells}</tr>`;
    }).join('');
    const grid = hidden
      ? `<section class="pn mt"><h2>${w ? '下週' : '本週'}班表</h2><p class="empty">店長還在排班，公布後會通知你。想先避開的日子，在下面登記可上班時段或申請請假。</p></section>`
      : `<section class="pn mt"><h2>${w ? '下週' : '本週'}班表<span class="r">${mgr ? `點班別調整或刪除，＋ 加班${!pubW && list.length ? '・虛線框是草稿' : ''}` : '點自己未來的班可以申請換班'}</span></h2>
        ${crew.length ? `<div class="scroll"><table class="sched"><thead><tr><th>員工</th>${OS.WEEK.map((wd, d) => { const ho = OS.holiOf(dates[d]); return `<th class="${isToday(d) ? 'td' : ''}">週${wd}<br><span class="note">${L.md(dates[d])}</span>${ho ? `<br><button class="lnk holb${ho.pay ? '' : ' obs'}" ${whyAttr('holi', dates[d])}>${esc(ho.name)}${ho.pay ? ' ×2' : ''}<span class="vh">：${ho.pay ? '國定假日，上班工資加倍' : '公家機關補假'}</span></button>` : ''}</th>`; }).join('')}</tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="empty">還沒有員工。先到「人員」新增。</p>'}
        <p class="note mt" data-nowhy>${mgr ? '紅框＝違反勞基法、黃框＝提醒；空格裡的「只能早／只能晚／不行」是員工登記的可上班時段。' : '紅色是你的班。'}</p></section>`;

    if (!mgr) {
      const myAv = st.avail[me.id] || ['all', 'all', 'all', 'all', 'all', 'all', 'all'];
      const opts = [];
      for (let k = 1; k <= 21; k += 1) opts.push(L.addDays(D.now.date, k));
      const free = opts.filter((d) => !st.leaves.some((l) => l.sid === me.id && l.date === d && l.st !== 'no'));
      const p = Lw.per[me.id] || { hours: 0, worked: 0, pay: 0, ot: 0 };
      return `${head(st, D, '班表', '我的班、請假、換班', tabs)}
      <section class="kpis">
        ${kpi(w ? '我下週' : '我本週', hidden ? '—' : `${p.hours} h`, hidden ? '還沒公布' : `${p.worked} 天・預估 ${money(p.pay)}${p.ot ? `・含加班 ${p.ot}h` : ''}`, null, hidden ? null : ['myWeek', w])}
        ${kpi('下週班表', v.pubW[1] ? `${Sch.shifts(v, 1).filter((x) => x.sid === me.id).length} 個班` : '未公布', v.pubW[1] ? '已公布' : L.schedNext && L.schedNext(st, D.now) ? `<span>${L.dayLabel(L.schedNext(st, D.now).date)} ${hm(L.schedCfgOf(st).t)}</span> 自動公布` : '店長每週四公布', null, v.pubW[1] ? ['myWeek', 1] : null)}
        ${kpi('我的申請', `${st.leaves.filter((l) => l.sid === me.id && l.st === 'pending').length + st.swaps.filter((s) => s.from === me.id && s.st === 'pending').length}`, '件待核准', null, ['reqs'])}
      </section>
      ${V.svMine ? V.svMine(st, D) : ''}
      ${L.ackOf ? `${myCalls(st, D)}${ackPanel(st, D)}` : ''}
      ${grid}
      <div class="g g2 mt">
        <section class="pn" id="myavail"><h2>我的可上班時段<span class="r">AI 排班會照這個排</span></h2>
          <div class="avail">${OS.WEEK.map((wd, d) => `<label class="field">週${wd}<select data-avail="${d}">${Object.entries(S.availName).map(([k, n]) => `<option value="${k}" ${myAv[d] === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`).join('')}</div>
          <p class="note mt" data-nowhy>只能早＝15:00 前下班；只能晚＝14:00 後上班。改了店長馬上看得到。</p></section>
        <section class="pn" id="leavereq"><h2>申請請假</h2>
          <div class="two"><label class="field">日期<select id="lv-day">${free.map((d) => { const has = st.shifts.filter((x) => x.sid === me.id && x.date === d && !x.draft); return `<option value="${d}">${L.dayLabel(d)}${has.length ? `（有班 ${has.map((x) => hm(x.s)).join('、')}）` : ''}</option>`; }).join('')}</select></label><label class="field">假別<select id="lv-kind"><option value="">先不選（店長核准時再選）</option>${L.LVK ? Object.entries(L.LVK).map(([k, K]) => `<option value="${k}">${K.n}・${L.lvPayName(K.pay)}</option>`).join('') : ''}</select></label></div>
          <label class="field">原因<input id="lv-why" maxlength="30" placeholder="例如：期末考"></label>
          ${L.alOf ? myLeave(st, D) : ''}
          <div class="mt" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><button class="btn p" data-act="leaveSend">送出申請</button>${sopBtn(st, 'HR-01')}</div>
          <p class="note mt">核准後當天的班會自動移除。臨時請假請直接打給店長，店長可以幫你補登。</p>
          <h3 class="mt" style="font-size:15px">我的申請</h3>${requests(st, D, true)}</section>
      </div>
      ${L.prefs ? mySection(st, D) : ''}`;
    }

    const heat = `<div class="scroll"><table class="heat"><thead><tr><th></th>${OS.HOURS.map((h) => `<th>${h}:00</th>`).join('')}</tr></thead><tbody>${cov.map((row, d) => `<tr class="${isToday(d) ? 'td' : ''} ${past(d) ? 'past' : ''}"><th>週${OS.WEEK[d]} <span class="note">${L.md(dates[d])}</span></th>${row.map((c) => `<td class="${c.short >= 2 ? 's2' : c.short ? 's1' : c.extra >= 2 ? 'x' : ''}"><button ${whyAttr('cov', `${dates[d]}|${c.h}`)} title="週${OS.WEEK[d]} ${c.h}:00：預估 ${c.f} 單，需要 ${c.need} 人（廚房 ${c.kNeed}），排了 ${c.sched} 人（廚房 ${c.k}）。點開看怎麼算">${c.sched}/${c.need}</button></td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    const fut = X.short.filter((c) => !past(c.d));
    const shortPH = OS.sum(fut, (c) => c.short);
    const top = fut.slice().sort((a, b) => b.short - a.short || b.f - a.f).slice(0, 4).map((c) => `週${OS.WEEK[c.d]} ${c.h}:00`);
    const insight = fut.length ? `還有 ${fut.length} 個時段缺人（共 ${shortPH} 人時），最缺 ${top.join('、')}。${list.length ? `如果 AI 排完還是缺，代表現有人力的可上班時段或工時上限不夠，建議招募 ${Math.max(1, Math.ceil(shortPH / 24))} 位兼職，或請員工放寬可上班時段。` : '按「AI 排班」先排一版。'}` : '接下來每個時段的人力都夠。';
    const lawList = Lw.issues.length ? `<div class="list">${Lw.issues.map((i) => `<div class="li"><span class="dot ${i.lvl === 'bad' ? 'high' : 'mid'}"></span><button class="m" ${whyAttr('wkStaff', `${i.sid}|${w}`)}><b>${nm(st, i.sid)}：${esc(i.rule)}</b><p>${esc(i.text)}</p></button>${i.id ? `<button class="btn sm" data-act="shift" data-id="${i.id}">調整</button>` : ''}</div>`).join('')}</div>` : '<p class="empty">沒有違規，也沒有加班。</p>';
    const canAuto = w === 1 || D.now.dow < 6 || D.now.min < 9 * 60;
    const fp = L.fillPreview ? L.fillPreview(st, D.now, me.id, w) : null;
    const cfg = L.schedCfgOf ? L.schedCfgOf(st) : { on: false };
    const nx = cfg.on ? L.schedNext(st, D.now) : null;
    const mailN = crew.filter((s) => s.email).length;
    const lineN = crew.filter((s) => s.line).length;
    const noneN = crew.filter((s) => !s.email && !s.line).length;
    const ak = L.ackOf ? L.ackOf(st, D.now, dates[0]) : null;
    const ackLine = ak && ak.pub && ak.list.length ? `<div class="autoline mt" id="ackp"><button class="lnk" ${whyAttr('ack', w)}>已確認 ${ak.done.length}/${ak.list.length} 人${ak.left.length ? `・還沒確認：${ak.left.map((x) => nm(st, x.sid)).join('、')}` : '・大家都確認了'}</button>${ak.left.some((x) => x.next) ? `<button class="btn sm" data-act="ackRemind" data-id="${w}">提醒還沒確認的人</button>` : ''}</div>` : '';
    return `${head(st, D, '排班', '人力需求、班表、勞基法', tabs)}
    <section class="kpis">
      ${kpi('人力成本（照班表算的薪資）', money(X.cost), `${X.shifts} 班・${X.hours} 小時・每單 ${money(X.cost / Math.max(1, OS.sum(D.dates[w], (date) => L.dayForecast(st, date).n)))}`, null, ['wkCost', w])}
      ${kpi('時段人力足夠', `${X.okSlots}/${X.slots}`, X.short.length ? `<b class="dn">${X.short.length} 個時段缺人</b>` : '每個時段都夠', X.okSlots / X.slots, ['wkSlots', w])}
      ${kpi('勞基法檢查', X.bad ? `${X.bad} 項違規` : '沒有違規', X.bad ? '<b class="dn">請先調整再發布</b>' : X.warn ? `${X.warn} 項提醒` : '工時、間隔、例假都符合', null, ['wkLaw', w])}
    </section>
    <section class="pn" id="sch1"><h2>一鍵排班<span class="r">${w ? '下週' : '本週剩下的日子'}</span></h2>
      <div class="steps">
        <div class="step"><b><span class="no" data-nowhy>1</span>一鍵排班</b><p>照預估單量、可上班時段、請假、勞基法，加上每個人常上的時段排出草稿；員工看不到。</p><div class="bt">${canAuto ? `<button class="btn ${list.length ? '' : 'p'}" data-act="auto">${list.length ? '重新產生草稿' : '一鍵排班'}</button>` : '<span class="note">本週已經沒有可以排的日子</span>'}${st.autoRun && st.autoRun.mon === dates[0] && OS.lanim ? '<button class="btn" data-act="autoAnim">看排班過程</button>' : ''}</div></div>
        <div class="step"><b><span class="no" data-nowhy>2</span>一鍵配對</b><p>${!fp ? '' : !fp.has ? '先一鍵排班，再補缺人的時段。' : fp.list.length ? `<button class="lnk" ${whyAttr('fillPre', w)}>排好的班不動，從備選人力補 ${fp.list.length} 個班：缺的人時 ${fp.before} → ${fp.after}</button>` : fp.before ? `<button class="lnk" ${whyAttr('fillPre', w)}>還缺 ${fp.before} 人時，現有人力都排滿了：看下面的備用名單和新增人力試算</button>` : '每個時段人力都夠，不用補。'}</p><div class="bt"><button class="btn ${fp && fp.list.length ? 'p' : ''}" data-act="fill" ${fp && fp.list.length ? '' : 'disabled'}>一鍵配對</button></div></div>
        <div class="step"><b><span class="no" data-nowhy>3</span>發布並通知</b><p><button class="lnk" ${whyAttr('mailTo', w)}>通知全員；寄信給 ${mailN} 位、LINE ${lineN} 位${noneN ? `（${noneN} 位兩個都沒有）` : ''}</button></p><div class="bt"><button class="btn ${list.length && !pubW ? 'p' : ''}" data-act="publish" ${list.length && !pubW ? '' : 'disabled'}>${pubW ? '已發布' : '發布並通知員工'}</button>${list.length ? '<button class="btn" data-act="clearWeek">清除</button>' : ''}</div></div>
      </div>
      <p class="mt"><button class="lnk" ${whyAttr('wkSlots', w)}>${insight}</button></p>
      ${ackLine}
      <div class="autoline mt"><button class="lnk" ${whyAttr('schedAuto', '')}>${cfg.on ? `每週${OS.WEEK[cfg.dow]} ${hm(cfg.t)} 自動發布下週班表・下一次 ${L.dayLabel(nx.date)} ${hm(nx.t)}` : '每週自動發布：還沒設定，要店長手動發布'}</button><button class="btn sm" data-act="schedCfgOpen">${cfg.on ? '修改' : '設定'}</button></div></section>
    ${V.svSection ? V.svSection(st, D) : ''}
    <section class="pn mt"><h2>人力需求：排了／需要<span class="r">點格子看怎麼算</span></h2>
      <div class="legend" data-nowhy><span><i style="background:var(--redbg);outline:1px solid var(--red)"></i>缺 1 人</span><span><i style="background:color-mix(in srgb,var(--red) 38%,var(--bg))"></i>缺 2 人以上</span><span><i style="background:var(--sf)"></i>剛好</span><span><i style="background:var(--amberbg)"></i>多 2 人以上</span></div>
      ${heat}</section>
    ${grid}
    <div class="g g2 mt">
      <section class="pn" id="leave"><h2>請假與換班<span class="r"><button class="lnk" ${whyAttr('reqs', '')}>${D.pendingLeaves.length + D.pendingSwaps.length} 件待核准</button></span></h2>${requests(st, D, false)}</section>
      <section class="pn" id="law"><h2>勞基法檢查<span class="r"><button class="lnk" ${whyAttr('wkLaw', w)}>${X.bad} 項違規・${X.warn} 項提醒</button></span></h2>${lawList}
        <p class="note mt" data-nowhy>簡化版規則（每日 ≤ 12 小時、兩班間隔 ≥ 11 小時、每 7 天 1 天例假、週 40 小時以上算加班），正式使用請依最新法規確認。</p></section>
    </div>
    ${L.openCall ? callSection(st, D) : ''}
    ${L.prefs ? `${prefSection(st, D, w)}${L.fromDay(D.now, w) <= 6 ? `${matchSection(st, D, w)}${hireSection(st, D, w)}` : ''}${mailSection(st)}` : ''}`;
  };
  // 人員頁的特休表（live-views.js 的 V.team）也用
  V.annualPanel = annualPanel;
})();
