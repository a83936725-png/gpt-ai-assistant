/* 正式營運版的畫面：每個頁面都是 (st, D) → HTML。互動用 data-act，由 live-app.js 處理。 */
(function () {
  const OS = window.OS;
  const S = OS.SEED;
  const L = OS.live;
  const Sch = OS.sched;
  const V = (OS.lv = {});
  const ui = (OS.lui = { week: 0, ans: null, stockTab: 'list' });
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  OS.esc = esc;
  const { hm, money, pct, qty, sum } = OS;
  const nm = (st, id) => { if (id === 'hq') return '總部'; const s = L.staffOf(st, id); return s ? esc(s.name) : '（已離職）'; };
  // why = [key, arg]：整張卡片變成按鈕，點開看這個數字怎麼算、跟哪些數字相連（live-why.js）
  const whyAttr = (k, a) => `data-act="why" data-k="${k}" data-a="${esc(a == null ? '' : a)}"`;
  const kpi = (l, v, d, meter, why) => {
    const body = `<span class="l">${l}${why ? '<span class="hint">怎麼算 ›</span>' : ''}</span><span class="v">${v}</span>${d ? `<span class="d">${d}</span>` : ''}${meter != null ? `<div class="meter ${meter >= 1 ? 'g' : ''}"><i style="width:${Math.min(100, Math.max(0, meter) * 100).toFixed(1)}%"></i></div>` : ''}`;
    return why ? `<button class="kpi lnk" ${whyAttr(why[0], why[1])}>${body}</button>` : `<div class="kpi">${body}</div>`;
  };
  V.whyAttr = whyAttr;
  const sopBtn = (st, id) => (id && st.docs.some((d) => d.id === id) ? `<button class="code" data-act="doc" data-id="${esc(id)}">${esc(id)}</button>` : '');
  const times = (from, to, sel) => { let h = ''; for (let m = from; m <= to; m += 30) h += `<option value="${m}" ${m === sel ? 'selected' : ''}>${hm(m)}</option>`; return h; };
  const phaseOf = (min) => S.phases.find((p) => min >= p.s && min < p.e) || (min < S.phases[0].s ? { name: '還沒開店' } : { name: '打烊後' });
  const dot = { high: 'high', mid: 'mid', info: 'info' };

  V.NAV = {
    staff: ['today', 'schedule', 'cal', 'stock', 'cmp', 'law', 'sop', 'guide'],
    manager: ['today', 'schedule', 'cal', 'stock', 'sales', 'finance', 'advice', 'mkt', 'cmp', 'rev', 'team', 'law', 'sop', 'settings', 'guide'],
    owner: ['today', 'cal', 'sales', 'finance', 'advice', 'mkt', 'cmp', 'rev', 'schedule', 'stock', 'team', 'law', 'sop', 'settings', 'guide'],
  };
  V.NAME = { today: '今天', schedule: '排班', cal: '行事曆', stock: '庫存叫貨', sales: '報表', finance: '財務', advice: '建議', mkt: '行銷', cmp: '客訴', rev: '評論', team: '人員', law: '法規', sop: '知識中心', settings: '設定', guide: '教學' };
  // 員工被設成客服同事，才多一頁「評論」（在客訴後面）
  V.navFor = (st, D) => {
    const v = V.NAV[D.me.role].slice();
    if (D.me.role === 'staff' && D.rev && D.rev.isCs) v.splice(v.indexOf('cmp') + 1, 0, 'rev');
    return v;
  };

  // 溫度任務：打勾前先填冷藏、冷凍溫度（食品良好衛生規範準則：作成紀錄、保存 5 年）
  const tempIn = (t) => (L.isTempTask && L.isTempTask(t) && !t.done ? `<span class="tmpin" data-nowhy><label>冷藏<input id="tc-${t.id}" type="number" inputmode="decimal" step="0.1" min="-10" max="30" placeholder="°C" aria-label="${esc(t.title)}：冷藏溫度（°C）"></label><label>冷凍<input id="tf-${t.id}" type="number" inputmode="decimal" step="0.1" min="-45" max="15" placeholder="°C" aria-label="${esc(t.title)}：冷凍溫度（°C）"></label></span>` : '');
  function head(st, D, title, sub, right) {
    return `<div class="head"><div><h1>${title}</h1><p>${L.dayLabel(D.now.date)}・${esc(st.store.name)}・${esc(phaseOf(D.now.min).name)}${sub ? `・${sub}` : ''}</p></div>${right ? `<div class="r">${right}</div>` : ''}</div>`;
  }
  function alertList(D, view, id) {
    const al = D.alerts.filter((a) => !view || a.view === view);
    if (!al.length) return '';
    const W = (a) => (a.why && D.rank >= L.whyRank(a.why[0]) ? whyAttr(a.why[0], a.why[1]) : `data-act="go" data-v="${a.view}"`);
    return `<section class="pn mt"${id ? ` id="${id}"` : ''}><h2>需要處理<span class="r"><button class="lnk" ${whyAttr('alerts', '')}>${al.length} 項</button></span></h2><div class="list">${al.map((a) => `<div class="li"><span class="dot ${dot[a.lvl]}"></span><button class="m" ${W(a)}><b>${esc(a.text)}</b><p>${esc(a.sub)}</p></button>${a.why ? `<button class="btn sm go" data-act="go" data-v="${a.view}" data-nowhy>處理<span class="vh">：${esc(a.text)}</span> ›</button>` : ''}</div>`).join('')}</div></section>`;
  }

  // 今天頁：前 3 個還沒處理的建議（店長、老闆）
  const advTop = (D) => {
    const open = (D.advice || []).filter((x) => !x.mark);
    if (!open.length) return '';
    const imp = (x) => (x.kind === 'gain' ? `每月約 +${money(x.imp)}` : x.kind === 'cost' ? `每月約多花 ${money(x.imp)}` : L.ADV_AREA[x.area]);
    return `<section class="pn" id="advtop"><h2>建議<span class="r"><button class="lnk" data-act="go" data-v="advice" data-nowhy>全部 ${open.length} 項 ›</button></span></h2><div class="list">${open.slice(0, 3).map((x) => `<div class="li"><span class="dot ${x.lvl === 'high' ? 'high' : x.lvl === 'mid' ? 'mid' : 'info'}"></span><button class="m" ${whyAttr('adv', x.id)}><b>${esc(x.title)}</b><p>${imp(x)}</p></button></div>`).join('')}</div></section>`;
  };

  // 甘特圖：今天每個人的班（淺色＝排的班，藍色＝實際打卡到下班或到現在），直線是現在
  function gantt(st, D) {
    const extra = D.attToday.filter((a) => !D.today.some((sh) => sh.sid === a.sid));
    if (!D.today.length && !extra.length) return '<p class="empty">今天還沒有排班。到「排班」用 AI 排一版。</p>';
    const now = D.now.min;
    const rows = [
      ...D.today.map((sh) => {
        const a = D.attOf(sh);
        const chip = a ? (a.out != null ? `<span class="chip">已下班 ${hm(a.out)}</span>` : `<span class="chip green">${hm(a.in)} 上班${a.late > 5 ? `・遲 ${a.late} 分` : ''}</span>`) : sh.s + 5 < now && sh.e > now ? `<span class="chip red">未打卡・已過 ${now - sh.s} 分</span>` : sh.e <= now ? '<span class="chip red">沒來</span>' : '<span class="chip">還沒上班</span>';
        return { why: ['shift', sh.id], sid: sh.sid, plan: [sh.s, sh.e], work: a ? [a.in, a.out != null ? a.out : Math.max(a.in, now)] : null, open: a && a.out == null, sub: `${hm(sh.s)}–${hm(sh.e)}`, chip, miss: !a && sh.s + 5 < now };
      }),
      ...extra.map((a) => ({ why: ['attRec', a.id], sid: a.sid, plan: null, work: [a.in, a.out != null ? a.out : Math.max(a.in, now)], open: a.out == null, sub: '沒有排班，臨時打卡', chip: `<span class="chip amber">${a.out != null ? `已下班 ${hm(a.out)}` : '上班中'}</span>` })),
    ];
    const all = rows.flatMap((r) => [...(r.plan || []), ...(r.work || [])]);
    const t0 = Math.floor(Math.min(...all) / 60) * 60;
    const t1 = Math.max(t0 + 240, Math.ceil(Math.max(...all) / 60) * 60);
    const x = (m) => ((Math.min(t1, Math.max(t0, m)) - t0) / (t1 - t0)) * 100;
    const seg = (cls, [a, b]) => `<i class="${cls}" style="left:${x(a).toFixed(2)}%;width:${Math.max(0.6, x(b) - x(a)).toFixed(2)}%"></i>`;
    const nowIn = now > t0 && now < t1;
    const edge = (p) => (p < 4 ? 'l' : p > 92 ? 'r' : ''); // 靠邊的刻度字往內靠，不要超出去
    const nowL = nowIn ? `<b class="now" style="left:${x(now).toFixed(2)}%"></b>` : '';
    const step = t1 - t0 > 600 ? 120 : 60;
    const ticks = [];
    for (let t = t0; t <= t1; t += step) ticks.push(t);
    return `<div class="gt" role="table" aria-label="今天的班表和打卡（甘特圖）">
      <div class="gr gh" role="row" aria-hidden="true" data-nowhy><span></span><span class="ax">${ticks.filter((t) => !nowIn || Math.abs(x(t) - x(now)) > 8).map((t) => `<em class="${edge(x(t))}" style="left:${x(t).toFixed(2)}%">${t / 60}</em>`).join('')}${nowIn ? `<em class="nw ${edge(x(now))}" style="left:${x(now).toFixed(2)}%">現在</em>` : ''}</span><span></span></div>
      ${rows.map((r) => `<div class="gr${r.miss ? ' miss' : ''}" role="row" ${whyAttr(r.why[0], r.why[1])}><span class="nm" role="cell"><button class="gb" ${whyAttr(r.why[0], r.why[1])}><b>${nm(st, r.sid)}</b><small>${r.sub}</small></button></span><span class="tk" role="cell"><span aria-hidden="true">${ticks.map((t) => `<u style="left:${x(t).toFixed(2)}%"></u>`).join('')}${r.plan ? seg('gp', r.plan) : ''}${r.work ? seg('gw', r.work) : ''}${nowL}</span></span><span class="st" role="cell">${r.chip}</span></div>`).join('')}
    </div>
    <p class="note gtk" data-nowhy><span class="k1"></span>排的班<span class="k2"></span>實際打卡（上班中的畫到現在）<span class="k3"></span>現在${rows.some((r) => r.miss) ? '<span class="k4"></span>該上班還沒打卡' : ''}</p>`;
  }

  /* ================= 今天 ================= */
  /* 接下來 3 週的國定假日：提早排班（要本人同意、工資加倍）和備料 */
  const holiUp = (st, D) => {
    const h = L.holiNext ? L.holiNext(D.now.date, L.HOLI_AHEAD).find((x) => x.pay) : null;
    if (!h) return '';
    const n = Math.round((Date.parse(h.date) - Date.parse(D.now.date)) / 864e5);
    const C = L.holiCost(st, h.date, D.mgr ? null : D.me.id);
    const when = n === 0 ? '今天' : n === 1 ? '明天' : `還有 ${n} 天`;
    const tail = D.mgr ? (C.ppl.length ? `排了 ${C.ppl.length} 人，工資加倍多付 ${money(C.extra)}` : '還沒排班：要上班的人先問本人同意，工資加倍')
      : (C.ppl.length ? '你這天有班：工資加倍' : '你這天沒有班');
    return `<div class="autoline" id="holiUp"><button class="lnk" ${whyAttr('holi', h.date)}><b>國定假日</b> ${L.dayLabel(h.date)} ${esc(h.name)}（${when}）・${tail}</button></div>`;
  };
  V.today = function today(st, D) {
    const me = D.me;
    const groups = S.phases.map((p) => {
      const ts = D.myTasks.filter((t) => (p.id === S.phases[S.phases.length - 1].id ? t.due >= p.s : t.due >= p.s && t.due < p.e) || (p.id === S.phases[0].id && t.due < p.s));
      if (!ts.length) return '';
      return `<div class="mt"><div class="phs"><b>${p.name}</b><span class="note">${hm(p.s)}–${hm(p.e)}</span>${D.now.min >= p.s && D.now.min < p.e ? '<span class="chip red">進行中</span>' : ''}</div>${ts.map((t) => `<div class="chk ${t.done ? 'done' : ''} ${t.overdue ? 'late' : ''}"><input type="checkbox" id="tk-${t.id}" data-task="${t.id}" ${t.done ? 'checked' : ''}><label for="tk-${t.id}" data-nowhy>${esc(t.title)}</label>${tempIn(t)}<span class="cm">${t.date ? '<span class="chip amber">今天</span>' : ''}${t.done ? `<span class="note${t.done.c != null && L.tempBad(t.done.c, t.done.f).length ? ' dn' : ''}" ${whyAttr('task', t.id)}>${nm(st, t.done.by)} ${hm(t.done.at)}${t.done.c != null ? `・冷藏 ${t.done.c}°C、冷凍 ${t.done.f}°C` : ''}</span>` : ''}<span class="chip">${S.areas[t.area] || '全員'}</span>${sopBtn(st, t.sop)}</span><button class="tm" ${whyAttr('task', t.id)}>${hm(t.due)}<span class="vh">：${esc(t.title)}，看標準時間和誰完成</span></button></div>`).join('')}</div>`;
    }).join('');
    const doneN = D.myTasks.filter((t) => t.done).length;
    const floor = D.mgr ? `<section class="pn" id="floor"><h2>現場出勤<span class="r"><button class="lnk" ${whyAttr('onDuty', '')}>在班 ${D.onDuty.length} 人 ›</button></span></h2>
      ${gantt(st, D)}
      <h3 class="mt" style="font-size:15px;margin-bottom:6px">今天各時段人力（排了／需要）</h3>
      <div class="cov c5">${D.cov.map((c) => `<button class="${c.short ? 'short' : ''} ${D.now.min >= c.h * 60 && D.now.min < c.h * 60 + 60 ? 'cur' : ''}" ${whyAttr('cov', `${D.now.date}|${c.h}`)}><small>${c.h}:00</small>${c.sched}／${c.need}<span class="vh">：排了 ${c.sched} 人，需要 ${c.need} 人，看怎麼算</span></button>`).join('')}</div></section>` : '';
    const unread = st.notes.filter((n) => !n.read.includes(me.id)).slice(0, 3);
    return `${head(st, D, `${D.now.min < 11 * 60 ? '早安' : D.now.min < 17 * 60 ? '午安' : '晚安'}，${esc(me.name)}`, L.ROLE[me.role])}
    ${st.demo ? '<p class="banner" data-nowhy>試用模式：範例店和 4 週的範例資料，只存在這台裝置，不會動到正式資料。用上方的試用列切換角色和時間，照「今天的流程」一步一步按就能走完一天；第一次用，先看「教學」頁。</p>' : ''}
    <section class="kpis">
      ${kpi('現在在班', `${D.onDuty.length}`, D.mgr && D.late.length ? `<b class="dn">${D.late.length} 人未打卡</b>` : `今天排了 ${new Set(D.today.map((x) => x.sid)).size} 人`, null, ['onDuty'])}
      ${kpi('今日預估', `${D.fc.n} 單`, `${esc(D.fc.src)}・排班、備料、叫貨都用這個`, null, ['fc', D.now.date])}
      ${D.mgr ? (D.closed ? kpi('今天日結', money(st.sales[D.now.date].rev), `${st.sales[D.now.date].orders} 單`, null, ['sale', D.now.date]) : kpi('今天日結', '還沒做', '打烊三步的第 2 步', null, ['closeDue'])) : ''}
    </section>
    ${V.guideTop ? V.guideTop(st, D) : ''}
    ${V.flow(st, D)}
    ${holiUp(st, D)}
    ${OS.hqStore ? OS.hqStore.today(st, D) : ''}
    ${unread.length ? `<section class="pn" data-nowhy><h2>新公告</h2><div class="list">${unread.map((n) => `<div class="li"><div class="m"><b>${esc(n.title)}</b><p>${esc(n.body)}</p><p>${L.md(n.date)}・${nm(st, n.by)}</p></div><button class="btn sm" data-act="readNote" data-id="${n.id}">已讀</button></div>`).join('')}</div></section>` : ''}
    <div class="g g21 mt">
      <section class="pn" id="tasks"><h2>今天的任務<span class="r">${D.mgr ? '全店' : esc(L.AREA[me.area] || '')}</span></h2>
        <div style="display:flex;gap:14px;align-items:center"><button class="ring" ${whyAttr('tasks', '')} aria-label="完成 ${doneN}/${D.myTasks.length}，看怎麼算" style="--p:${D.myTasks.length ? (doneN / D.myTasks.length) * 100 : 0}"><span>${doneN}/${D.myTasks.length}</span></button><p class="note" data-nowhy>打勾記錄誰、幾點完成；代號點下去是做法。${D.myTasks.some((t) => t.overdue) ? `<br><button class="lnk dn" ${whyAttr('tasks', '')}>${D.myTasks.filter((t) => t.overdue).length} 項逾時</button>` : ''}</p></div>
        ${groups || '<p class="empty">沒有任務。店長可以在「設定」新增每日任務。</p>'}
      </section>
      <div class="g">
        ${floor}
        ${alertList(D, null, 'alerts')}
        ${advTop(D)}
      </div>
    </div>`;
  };

  /* ================= 今天的流程 ================= */
  const flowBtn = (b, cls) => {
    if (!b) return '';
    const attrs = b.act === 'why' ? whyAttr(b.id, b.v) : `data-act="${esc(b.act)}"${b.id != null ? ` data-id="${esc(b.id)}"` : ''}${b.v ? ` data-v="${esc(b.v)}"` : ''}${b.w != null ? ` data-w="${b.w}"` : ''}`;
    return `<button class="btn sm ${cls}" ${attrs}>${esc(b.text)}</button>`;
  };
  const stateName = { done: '已完成', now: '該做了', todo: '還沒到' };
  // 流程的每一步點開，看這一步背後的數字
  const stepWhy = (st, D, x) => {
    const today = D.now.date;
    const mine = D.myToday.find((sh) => sh.e > D.now.min) || D.myToday[D.myToday.length - 1];
    const att = D.attToday.filter((a) => a.sid === D.me.id).pop();
    const y = L.addDays(today, -1);
    const W = {
      in: mine ? ['shift', mine.id] : att ? ['attRec', att.id] : ['myWeek', 0],
      out: att ? ['attRec', att.id] : mine ? ['shift', mine.id] : ['myWeek', 0],
      tasks: ['tasks'], recv: ['inbound'], count: ['lastCount'], fc: ['fc', today], yday: st.sales[y] ? ['sale', y] : ['mRev'],
      month: ['mProj'], alerts: ['alerts'], crew: ['onDuty'], stock: ['inbound'], req: ['reqs'], pub: ['pubDue'], close: ['closeDue'],
    }[x.k];
    return W && D.rank >= L.whyRank(W[0]) ? whyAttr(W[0], W[1]) : whyAttr('flow', '');
  };
  V.flow = function flow(st, D) {
    const steps = L.flow(st, D);
    if (!steps.length) return '';
    const nx = steps.find((x) => x.state === 'now') || steps.find((x) => x.state === 'todo');
    const doneN = steps.filter((x) => x.state === 'done').length;
    return `<section class="pn flow" id="flow"><h2>今天的流程<span class="r"><button class="lnk" ${whyAttr('flow', '')}>${doneN}/${steps.length} 完成${nx ? `・下一步：${esc(nx.title)}` : '・今天都做完了'}</button></span></h2>
      <ol class="steps">${steps.map((x, i) => `<li class="${x.state}${x === nx ? ' next' : ''}"><span class="no" aria-hidden="true" data-nowhy>${x.state === 'done' ? '✓' : i + 1}</span><div class="m"><button class="mw" ${stepWhy(st, D, x)}><b>${esc(x.title)}<span class="vh">（${stateName[x.state]}）</span>${x.state === 'now' ? '<span class="chip red" aria-hidden="true">該做了</span>' : ''}</b><p>${esc(x.sub)}</p></button>${x.parts ? `<div class="parts">${x.parts.map((p) => `<span class="pt${p.done ? ' done' : ''}">${p.done ? '✓ ' : ''}${esc(p.text)}</span>`).join('<span class="sep" aria-hidden="true">→</span>')}</div>` : ''}</div>${flowBtn(x.btn, x === nx ? 'p' : '')}</li>`).join('')}</ol></section>`;
  };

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

  /* ================= 庫存叫貨 ================= */
  const stName = { out: ['red', '沒了'], low: ['red', '低於安全量'], watch: ['amber', '偏低'], ok: ['green', '足夠'] };
  V.stock = function stock(st, D) {
    const mgr = D.mgr;
    const inv = D.inv.slice().sort((a, b) => ['out', 'low', 'watch', 'ok'].indexOf(a.status) - ['out', 'low', 'watch', 'ok'].indexOf(b.status));
    const sent = st.pos.filter((p) => p.st === 'sent');
    const lastCount = st.counts[st.counts.length - 1];
    const sugN = inv.filter((i) => i.sug > 0).length;
    return `${head(st, D, '庫存叫貨', '庫存、叫貨、驗收、盤點', `${inv.length ? '<button class="btn sm p" data-act="countOpen">盤點</button>' : ''}${mgr && sugN ? `<button class="btn sm p" data-act="orderOpen">照建議叫貨（${sugN} 項）</button>` : ''}${mgr ? '<button class="btn sm" data-act="impOpen">匯入</button>' : ''}${mgr ? '<button class="btn sm" data-act="ingNew">新增食材</button>' : ''}`)}
    <section class="kpis">
      ${kpi('要處理的食材', `${inv.filter((i) => i.status === 'out' || i.status === 'low').length} 項`, '沒了或低於安全量', null, ['invLow'])}
      ${kpi('上次盤點', lastCount ? L.md(lastCount.date) : '還沒盤', lastCount ? `${hm(lastCount.at)}・${nm(st, lastCount.by)}` : '每天打烊盤高價食材', null, ['lastCount'])}
      ${kpi('用量異常', `${inv.filter((i) => i.odd).length} 項`, '比過去平均多 25% 以上', null, ['oddN'])}
    </section>
    ${mgr && V.planSection ? V.planSection(st, D) : ''}
    ${sent.length ? `<section class="pn mt" id="recv"><h2>等待驗收<span class="r"><button class="lnk" ${whyAttr('inbound', '')}>${sent.length} 張在途</button></span></h2><div class="list">${sent.map((p) => { const i = st.ing.find((x) => x.id === p.iid); return i ? `<div class="li"><span class="tm" ${whyAttr('po', p.id)}>${esc(p.id.slice(3))}</span><button class="m" ${whyAttr('po', p.id)}><b>${esc(i.name)} ${qty(p.qty, i.unit)}</b><p>${esc(p.sup)}・${L.md(p.date)} ${hm(p.at)} 叫貨・${p.ship ? `<span class="chip green">總部 ${L.md(p.ship.date)} ${hm(p.ship.at)} 已出貨</span>・` : st.hq && p.sup === '中央廚房' ? '總部還沒出貨・' : ''}${L.dueText(p, D.now)}</p></button><button class="btn sm p" data-act="receive" data-id="${p.id}">驗收</button></div>` : ''; }).join('')}</div></section>` : ''}
    <section class="pn mt" id="inv"><h2>原物料庫存<span class="r">黑線＝安全量</span></h2>
      ${inv.length ? `<div class="rows">${inv.map((i) => `<div><div class="row"><span class="t">${esc(i.name)}</span><span class="bar"><i style="width:${Math.min(100, (Math.max(0, i.stock) / Math.max(0.01, i.par)) * 100).toFixed(1)}%;background:${i.status === 'ok' ? 'var(--green)' : i.status === 'watch' ? 'var(--s3)' : 'var(--s1)'}"></i><span class="safety" style="left:${Math.min(100, (i.safety / Math.max(0.01, i.par)) * 100).toFixed(1)}%"></span></span><button class="v lnk" ${whyAttr('ing', i.id)} aria-label="${esc(i.name)} ${qty(Math.max(0, i.stock), i.unit)}，看怎麼算">${qty(Math.max(0, i.stock), i.unit)}</button></div>
        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:4px 0 8px;font-size:13px"><span class="ib" ${whyAttr('ing', i.id)}><span class="chip ${stName[i.status][0]}">${stName[i.status][1]}</span>${i.inQty ? `<span class="chip">在途 ${qty(i.inQty, i.unit)}</span>` : ''}${i.last != null ? `<span class="note">上次用 ${qty(i.last, i.unit)}${i.avg != null ? `・平均 ${qty(i.avg, i.unit)}` : ''}</span>` : ''}${i.odd ? '<span class="chip amber">用量偏多</span>' : ''}</span>${mgr ? `<span style="margin-left:auto;display:flex;gap:6px">${i.sug ? `<button class="btn sm ${i.status === 'out' || i.status === 'low' ? 'p' : ''}" data-act="order" data-id="${i.id}">叫貨 ${qty(i.sug, i.unit)}</button>` : ''}<button class="btn sm" data-act="ingEdit" data-id="${i.id}">編輯</button></span>` : ''}</div></div>`).join('')}</div>` : `<p class="empty">還沒有食材。${mgr ? '按右上角「新增食材」。' : ''}</p>`}
      </section>
    ${mgr && st.pos.length ? `<section class="pn mt" id="pos"><h2>叫貨紀錄<span class="r" data-nowhy>最近 20 張</span></h2><div class="scroll"><table><thead><tr><th>單號</th><th>品項</th><th class="n">數量</th><th class="n">金額</th><th>供應商</th><th class="n">日期</th><th>狀態</th></tr></thead><tbody>${st.pos.slice(-20).reverse().map((p) => { const i = st.ing.find((x) => x.id === p.iid) || { name: '（已刪除）', unit: '' }; return `<tr ${whyAttr('po', p.id)}><td><button class="lnk" ${whyAttr('po', p.id)}>${esc(p.id)}</button></td><td>${esc(i.name)}</td><td class="n">${qty(p.qty, i.unit)}</td><td class="n">${money(p.cost)}</td><td>${esc(p.sup)}</td><td class="n">${L.md(p.date)}</td><td>${p.st === 'arrived' ? `<span class="chip green">已驗收${p.got != null && p.got !== p.qty ? `（到 ${qty(p.got, i.unit)}）` : ''}</span>` : '<span class="chip amber">在途</span>'}</td></tr>`; }).join('')}</tbody></table></div></section>` : ''}
    ${V.menuSection ? V.menuSection(st, D) : ''}`;
  };

  /* ================= 報表（日結＋數字地圖） ================= */
  function monthChart(st, M) {
    const W = 720;
    const H = 220;
    const pl = 46;
    const pb = 26;
    const max = Math.max(st.store.target * 1.3, ...M.perDay.map((x) => x.rev || 0)) || 1;
    const bw = (W - pl - 8) / M.perDay.length;
    const y = (v) => H - pb - (v / max) * (H - pb - 10);
    const ticks = [0, 0.5, 1].map((k) => Math.round((max * k) / 1000) * 1000);
    let g = ticks.map((t) => `<line x1="${pl}" x2="${W - 4}" y1="${y(t)}" y2="${y(t)}" stroke="var(--line)"/><text x="${pl - 6}" y="${y(t) + 4}" text-anchor="end">${t >= 10000 ? `${(t / 10000).toFixed(t % 10000 ? 1 : 0)}萬` : t}</text>`).join('');
    M.perDay.forEach((d, k) => {
      const x = pl + k * bw;
      if (d.rev != null) g += `<rect ${whyAttr('sale', d.date)} x="${(x + bw * 0.15).toFixed(1)}" y="${y(d.rev).toFixed(1)}" width="${(bw * 0.7).toFixed(1)}" height="${(H - pb - y(d.rev)).toFixed(1)}" rx="2" fill="${d.rev >= st.store.target ? 'var(--fc)' : 'var(--s1)'}"><title>${L.md(d.date)} ${money(d.rev)}</title></rect>`;
      else if (!d.future) g += `<rect x="${(x + bw * 0.3).toFixed(1)}" y="${H - pb - 2}" width="${(bw * 0.4).toFixed(1)}" height="2" fill="var(--mute)"/>`;
      if ((k + 1) % 5 === 0 || k === 0) g += `<text x="${(x + bw / 2).toFixed(1)}" y="${H - 8}" text-anchor="middle">${k + 1}</text>`;
    });
    g += `<line x1="${pl}" x2="${W - 4}" y1="${y(st.store.target)}" y2="${y(st.store.target)}" stroke="var(--ink)" stroke-dasharray="4 4"/><text x="${W - 6}" y="${y(st.store.target) - 6}" text-anchor="end">日目標 ${money(st.store.target)}</text>`;
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="本月每日營收" data-nowhy style="width:100%;height:auto;display:block">${g}</svg>`;
  }
  V.sales = function sales(st, D) {
    const M = D.month;
    const today = st.sales[D.now.date];
    const sel = ui.closeDate || D.now.date;
    const cur = st.sales[sel] || null;
    const recent = Object.keys(st.sales).sort().reverse().slice(0, 14);
    return `${head(st, D, '報表', `本月第 ${+D.now.date.slice(8)} 天・日結・每個數字怎麼連在一起`, V.impModal ? '<button class="btn sm" data-act="impOpen">匯入檔案</button>' : '')}
    <div class="g g12">
      <section class="pn" id="dayclose"><h2>日結<span class="r">${today ? '今天已完成' : '打烊後填'}</span></h2>
        <label class="field">日期<select id="dc-date">${Array.from({ length: 8 }, (_, k) => L.addDays(D.now.date, -k)).map((d) => `<option value="${d}" ${d === sel ? 'selected' : ''}>${L.dayLabel(d)}${st.sales[d] ? '・已登記' : ''}</option>`).join('')}</select></label>
        <div class="two"><label class="field">營收（元）<input id="dc-rev" type="number" inputmode="numeric" min="0" value="${cur ? cur.rev : ''}" placeholder="例如 48200"></label><label class="field">單數<input id="dc-orders" type="number" inputmode="numeric" min="0" value="${cur ? cur.orders : ''}" placeholder="例如 231"></label></div>
        <div class="three"><label class="field">內用（元）<input id="dc-dine" type="number" inputmode="numeric" min="0" value="${cur ? cur.ch[0] || '' : ''}" placeholder="選填"></label><label class="field">外帶（元）<input id="dc-take" type="number" inputmode="numeric" min="0" value="${cur ? cur.ch[1] || '' : ''}" placeholder="選填"></label><label class="field">外送（元）<input id="dc-deliv" type="number" inputmode="numeric" min="0" value="${cur ? cur.ch[2] || '' : ''}" placeholder="選填"></label></div>
        <label class="field">備註<input id="dc-note" maxlength="80" value="${cur ? esc(cur.note) : ''}" placeholder="例如：下雨、附近有活動"></label>
        <div class="mt"><button class="btn p" data-act="dayClose">${cur ? '更新日結' : '完成日結'}</button></div>
        <p class="note mt">照抄 POS 日結表；單數會讓預估、排班和叫貨越來越準。</p></section>
      <section class="pn" id="daily"><h2>本月每日營收<span class="r">紅＝未達日目標・灰線＝還沒日結</span></h2>${monthChart(st, M)}
        <div class="scroll mt"><table><thead><tr><th>日期</th><th class="n">營收</th><th class="n">單數</th><th class="n">客單價</th><th class="n">達成</th><th class="n">當天預估</th><th>備註</th></tr></thead><tbody>${recent.length ? recent.map((d) => { const x = st.sales[d]; const f = L.dayForecast(st, d).n; return `<tr ${whyAttr('sale', d)}><td>${L.dayLabel(d)}</td><td class="n"><button class="lnk" ${whyAttr('sale', d)}>${money(x.rev)}</button></td><td class="n">${x.orders}</td><td class="n">${money(x.orders ? x.rev / x.orders : 0)}</td><td class="n" style="color:${x.rev >= st.store.target ? 'var(--green)' : 'var(--red)'}">${pct(x.rev / Math.max(1, st.store.target))}</td><td class="n"><button class="lnk" ${whyAttr('fc', d)}>${f} 單</button>${x.orders ? `<span class="note">（${x.orders >= f ? '+' : ''}${pct((x.orders - f) / Math.max(1, f))}）</span>` : ''}</td><td>${esc(x.note)}</td></tr>`; }).join('') : '<tr><td colspan="7" class="empty">還沒有日結紀錄。</td></tr>'}</tbody></table></div></section>
    </div>
    ${V.dishSection ? V.dishSection(st, D) : ''}
    ${V.mixSection ? V.mixSection(st, D) : ''}
    ${V.mapSection(st, D)}
    ${V.impSection ? V.impSection(st) : ''}`;
  };

  /* ================= 財務（損益、支出、固定成本） ================= */
  // 每一列：金額、占營收、跟常見範圍比；點下去看怎麼算
  // 瀑布圖：每一列的長條從上一列剩下的地方開始，一段一段扣到最後剩下的；span＝[起點, 終點]（元），x 把金額換成 %
  const plRow = (o) => {
    const r = o.rev ? o.v / o.rev : 0;
    const [a0, b0] = o.span ? [Math.min(...o.span), Math.max(...o.span)] : [0, Math.abs(o.v)];
    const left = o.x ? o.x(a0) : 0;
    const w = o.x ? Math.max(0.4, o.x(b0) - o.x(a0)) : Math.min(100, Math.abs(r) * 100);
    const flag = o.lo != null && o.rev && o.wait ? '<span class="chip">月底再看</span>' : o.lo != null && o.rev ? (o.up ? (r > o.hi ? '<span class="chip green">很好</span>' : r < o.lo ? `<span class="chip ${r < 0 ? 'red' : 'amber'}">${r < 0 ? '虧損' : '偏薄'}</span>` : '<span class="chip green">正常</span>') : r > o.hi ? '<span class="chip amber">偏高</span>' : r < o.lo ? '<span class="chip">偏低</span>' : '<span class="chip green">正常</span>') : '';
    return `<button class="plr${o.cls ? ` ${o.cls}` : ''}" ${whyAttr(o.k, o.a)}><span class="t">${o.label}${o.sub ? `<small>${o.sub}</small>` : ''}</span><span class="bar" aria-hidden="true"><i class="${o.neg ? 'neg' : ''}" style="left:${left.toFixed(1)}%;width:${w.toFixed(1)}%"></i></span><span class="p">${o.rev ? pct(r, 1) : '—'}</span><span class="v">${o.minus ? '−' : ''}${money(o.v)}</span><span class="f">${o.lo != null ? `<small>常見 ${Math.round(o.lo * 100)}–${Math.round(o.hi * 100)}%</small>${flag}` : ''}</span></button>`;
  };
  function netChart(F, M, own) {
    const W = 720;
    const H = 170;
    const pl = 46;
    const pb = 24;
    const vals = F.days.filter((d) => d.rev != null).map((d) => ({ date: d.date, v: own ? d.net : d.rev - d.food - d.labor - d.fee - d.other }));
    const pos = Math.max(1000, ...vals.map((x) => x.v));
    const neg = Math.max(0, ...vals.map((x) => -x.v));
    const top = 10;
    const sc = (H - pb - top) / (pos + neg);
    const zero = top + pos * sc;
    const bw = (W - pl - 8) / M.dim;
    const lab = (t) => (Math.abs(t) >= 10000 ? `${(t / 10000).toFixed(t % 10000 ? 1 : 0)}萬` : `${t}`);
    const step = (v) => Math.max(1000, Math.floor(v / 1000) * 1000);
    let g = [step(pos), 0, ...(neg * sc > 28 ? [-step(neg)] : [])].map((t) => `<line x1="${pl}" x2="${W - 4}" y1="${(zero - t * sc).toFixed(1)}" y2="${(zero - t * sc).toFixed(1)}" stroke="var(--line)"/><text x="${pl - 6}" y="${(zero - t * sc + 4).toFixed(1)}" text-anchor="end">${lab(t)}</text>`).join('');
    for (let k = 0; k < M.dim; k += 1) {
      const date = `${M.pre}-${String(k + 1).padStart(2, '0')}`;
      const x = pl + k * bw;
      const d = vals.find((y) => y.date === date);
      if (d) {
        const h = Math.max(1, Math.abs(d.v) * sc);
        g += `<rect ${whyAttr('finDay', date)} x="${(x + bw * 0.15).toFixed(1)}" y="${(d.v >= 0 ? zero - h : zero).toFixed(1)}" width="${(bw * 0.7).toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="${d.v >= 0 ? 'var(--s2)' : 'var(--s1)'}"><title>${L.md(date)} ${d.v >= 0 ? '賺' : '虧'} ${money(Math.abs(d.v))}</title></rect>`;
      }
      if ((k + 1) % 5 === 0 || k === 0) g += `<text x="${(x + bw / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle">${k + 1}</text>`;
    }
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="每日${own ? '淨利' : '扣掉變動成本後'}，藍色賺、紅色虧" data-nowhy style="width:100%;height:auto;display:block">${g}</svg>`;
  }
  V.finance = function finance(st, D) {
    const prev = ui.finPrev ? L.prevMonth(D.now.date) : null;
    const { M, F, past } = prev ? L.finOf(st, D.now, prev) : { M: D.month, F: D.fin, past: false };
    const own = D.rank >= 3 && !F.hidden;
    const a = past ? M.pre : '';
    const mn = past ? `${+M.pre.slice(5)} 月` : '本月';
    const avg = F.n ? M.rev / F.n : 0;
    const left = M.rev - F.varCost;
    const seg = `<div class="filters" role="group" aria-label="切換月份" style="margin:0"><button data-act="finMonth" data-v="cur" aria-pressed="${!past}">本月</button><button data-act="finMonth" data-v="prev" aria-pressed="${past}">上個月</button></div>`;
    const kp = own ? `
      ${kpi(`${mn}營收`, money(M.rev), `已日結 ${F.n} 天・平均每天 ${money(avg)}`, null, ['mRev', a])}
      ${kpi(`${mn}淨利${past ? '' : '（到目前）'}`, `${F.net < 0 ? '−' : ''}${money(Math.abs(F.net))}`, M.rev ? `${F.net < 0 ? '<b class="dn">虧損</b>・' : ''}淨利率 ${pct(F.net / M.rev, 1)}` : '還沒有日結', null, ['pl', a])}
      ${past ? kpi('每收 100 元剩', M.rev ? `${Math.round((F.net / M.rev) * 100)} 元` : '—', '扣掉所有成本之後', null, ['pl', a]) : kpi('月底預估淨利', F.projNet == null ? '—' : `${F.projNet < 0 ? '−' : ''}${money(Math.abs(F.projNet))}`, F.projNet == null ? '做了日結才會算' : F.projNet < 0 ? '<b class="dn">照這個速度會虧</b>' : `預估營收 ${money(M.proj)}`, null, ['plProj'])}
      ${kpi('損益兩平', F.beDay == null ? '—' : `${money(F.beDay)}／天`, F.beDay == null ? '做了日結才會算' : avg >= F.beDay ? `現在平均高 ${pct((avg - F.beDay) / Math.max(1, avg))}` : `<b class="dn">現在平均少 ${money(F.beDay - avg)}</b>`, F.beDay ? avg / F.beDay : null, ['breakEven', a])}`
      : `
      ${kpi(`${mn}營收`, money(M.rev), `已日結 ${F.n} 天・平均每天 ${money(avg)}`, null, ['mRev', a])}
      ${kpi('主要成本率', M.rev ? pct((M.food + M.labor) / M.rev, 1) : '—', '食材＋人力，常見 65% 以內', null, past ? ['mFood', a] : ['prime'])}
      ${kpi('扣掉變動成本後', money(left), M.rev ? `每收 100 元剩 ${Math.round((left / M.rev) * 100)} 元` : '還沒有日結', null, ['contrib', a])}
      ${kpi(`${mn}其他支出`, money(F.other), `${F.exp.filter((e) => e.cat !== 'food').length} 筆・水電、耗材、維修…`, null, ['expM', a])}`;
    // 瀑布圖的每一段：營收 → 扣食材 → 扣人力 → 扣抽成 → 扣其他 → 剩下（→ 扣固定 → 淨利）
    const run = [M.rev, M.rev - M.food, M.rev - M.food - M.labor, M.rev - M.food - M.labor - F.fee, left, own ? F.net : left];
    const lo = Math.min(0, ...run);
    const hi = Math.max(1, M.rev);
    const x = (v) => ((v - lo) / (hi - lo)) * 100;
    const rows = [
      plRow({ label: '營收', sub: `${F.n} 天日結`, v: M.rev, rev: M.rev, k: 'mRev', a, cls: 'top', span: [0, run[0]], x }),
      plRow({ label: '食材', sub: `叫貨 ${money(M.po)}・臨時採購 ${money(M.buy)}`, v: M.food, rev: M.rev, k: 'mFood', a, minus: 1, lo: 0.28, hi: 0.35, span: [run[1], run[0]], x }),
      plRow({ label: '人力', sub: '打卡工時 × 時薪', v: M.labor, rev: M.rev, k: 'mLabor', a, minus: 1, lo: 0.25, hi: 0.35, span: [run[2], run[1]], x }),
      plRow({ label: L.feeName(F), sub: F.royalty ? `外送 ${money(F.delivFee)}＋權利金 ${money(F.royalty)}` : `外送 ${money(F.delivRev)} × ${pct(F.rate)}`, v: F.fee, rev: M.rev, k: 'fee', a, minus: 1, span: [run[3], run[2]], x }),
      plRow({ label: '其他支出', sub: '水電、耗材、維修、行銷', v: F.other, rev: M.rev, k: 'expM', a, minus: 1, lo: 0.03, hi: 0.1, wait: !past, span: [run[4], run[3]], x }),
      plRow({ label: '扣掉變動成本後', sub: '現場能控制的部分', v: left, rev: M.rev, k: 'contrib', a, cls: 'sub', neg: left < 0, span: [0, left], x }),
      ...(own ? [
        plRow({ label: '固定成本', sub: `每月 ${money(F.fixedM)} × ${F.n}/${M.dim} 天`, v: F.fixed, rev: M.rev, k: 'fixedM', a, minus: 1, span: [run[5], run[4]], x }),
        plRow({ label: '淨利', sub: past ? '整個月' : '到目前為止', v: F.net, rev: M.rev, k: 'pl', a, cls: `tot ${F.net < 0 ? 'neg' : ''}`, neg: F.net < 0, lo: 0.08, hi: 0.2, up: 1, span: [0, F.net], x }),
      ] : []),
    ].join('');
    const p100 = (x) => (M.rev ? Math.round((x / M.rev) * 100) : 0);
    const coins = M.rev ? [['食材', M.food], ['人力', M.labor], ['抽成', F.fee], ['其他', F.other], ...(own ? [['固定', F.fixed]] : [])] : [];
    const cats = Object.keys(L.EXP).filter((c) => F.byCat[c]).sort((x, y) => F.byCat[y] - F.byCat[x]);
    const catMax = Math.max(1, ...cats.map((c) => F.byCat[c]));
    const canDel = (e) => D.rank >= 3 || e.by === D.me.id;
    const expRows = F.exp.slice(0, 40);
    const sup = Object.entries(F.sup).sort((x, y) => y[1].cost - x[1].cost);
    const items = F.items || [];
    const slots = Array.from({ length: 12 }, (_, i) => items[i] || { name: '', amt: '' });
    const dayCols = own ? '<th class="n">固定</th><th class="n">淨利</th>' : '<th class="n">扣掉後</th>';
    // 加盟店：總部對帳單（只有加盟主看得到）
    const hqb = !past && own && OS.hqStore ? OS.hqStore.finance(st, D) : '';
    return `${head(st, D, '財務', `${M.pre.slice(0, 4)} 年 ${+M.pre.slice(5)} 月・${past ? '整個月' : `已日結 ${F.n} 天`}`, seg)}
    <section class="kpis">${kp}</section>
    ${past || !own ? '' : alertList(D, 'finance')}
    ${hqb}
    <div class="g g21${(past || !own || !D.alerts.some((x) => x.view === 'finance')) && !hqb ? '' : ' mt'}">
      <section class="pn"><h2>${mn}損益<span class="r">點任何一列看怎麼算</span></h2>
        ${M.rev ? `<div class="plh"><span>項目</span><span>瀑布圖：一段段扣到${own ? '淨利' : '剩下的'}</span><span class="p">占營收</span><span class="v">金額</span><span class="f">常見範圍</span></div><div class="pl wf${lo < 0 ? ' hasneg' : ''}" style="--z:${x(0).toFixed(1)}%">${rows}</div>
        <p class="note wfk"><span class="k1"></span>營收<span class="k2"></span>每一項成本（從上一列剩下的地方扣）<span class="k3"></span>剩下的${lo < 0 ? '（左邊超過直線的部分是虧損）' : ''}</p>
        <p class="per100"><button class="lnk" ${whyAttr('per100', a)}><b>每收 100 元：</b>${coins.map(([l, v]) => `${l} ${p100(v)} 元`).join('・')}・<b class="${(own ? F.net : left) < 0 ? 'dn' : ''}">${own ? '最後剩' : '扣掉後剩'} ${p100(own ? F.net : left)} 元</b></button></p>
        ${!past && own && F.projNet != null ? `<div class="proj" ${whyAttr('plProj', '')}><b>照目前速度，月底</b><span>營收 ${money(M.proj)}</span><span>淨利 <b class="${F.projNet < 0 ? 'dn' : ''}">${F.projNet < 0 ? '−' : ''}${money(Math.abs(F.projNet))}</b></span><button class="lnk" ${whyAttr('plProj', '')}>怎麼估 ›</button></div>` : ''}
        ${F.pend ? `<p class="note mt" ${whyAttr('finDay', F.pend.dates[0])}>${F.pend.dates.includes(D.now.date) && F.pend.n === 1 ? '今天還沒日結' : `${F.pend.dates.map((x) => L.md(x)).join('、')} 還沒日結`}：食材 ${money(F.pend.food)}、人力 ${money(F.pend.labor)}${F.pend.other ? `、其他 ${money(F.pend.other)}` : ''} 已經算進成本，營收要等日結後才加進來，所以${own ? '淨利' : '上面的數字'}暫時偏低。</p>` : ''}
        ${own ? '' : '<p class="note mt" data-nowhy>房租、老闆薪資這類固定成本和淨利，只有老闆看得到。</p>'}`
    : `<p class="empty">${mn}還沒有日結，損益要有營收才算得出來。</p>`}
      </section>
      <section class="pn" id="expform"><h2>登記支出<span class="r">店長、老闆</span></h2>
        <label class="field">類別<select id="ex-cat">${Object.entries(L.EXP).map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></label>
        <div class="two"><label class="field">金額（元）<input id="ex-amt" type="number" inputmode="numeric" min="1" placeholder="例如 3200"></label><label class="field">日期<input id="ex-date" type="date" value="${D.now.date}" min="${L.prevMonth(D.now.date)}-01" max="${D.now.date}"></label></div>
        <label class="field">說明<input id="ex-note" maxlength="40" placeholder="例如：市場補青蔥、十一月電費"></label>
        <div class="mt"><button class="btn p" data-act="expAdd">登記</button></div>
        <p class="note mt" data-nowhy>臨時採購算進食材成本；其他類別算進其他支出。房租這類每月固定的，${own ? '在下方「固定成本」設定' : '由老闆設定'}。${D.rank < 3 ? '3,000 元以上會通知老闆。' : ''}</p>
        <h3 class="mt" style="font-size:15px;margin-bottom:8px">${mn}支出分類</h3>
        ${cats.length ? `<div class="rows">${cats.map((c) => `<button class="row lnk" ${whyAttr('expCat', `${c}|${a}`)}><span class="t">${L.EXP[c]}</span><span class="bar"><i style="width:${((F.byCat[c] / catMax) * 100).toFixed(1)}%;background:${c === 'food' ? 'var(--s3)' : 'var(--s2)'}"></i></span><span class="v">${money(F.byCat[c])}</span></button>`).join('')}</div><p class="note mt"><span class="sw" style="background:var(--s3)"></span>算進食材　<span class="sw" style="background:var(--s2)"></span>算進其他支出</p>` : '<p class="empty">還沒有支出紀錄。</p>'}
      </section>
    </div>
    <section class="pn mt" id="exps"><h2>支出紀錄<span class="r"><button class="lnk" ${whyAttr('exp', '')}>${F.exp.length} 筆・${money(sum(F.exp, (e) => e.amt))}</button></span></h2>
      ${F.exp.length ? `<div class="list exl">${expRows.map((e) => `<div class="li"><span class="tm" ${whyAttr('exp', e.id)}>${L.md(e.date)}</span><button class="m" ${whyAttr('exp', e.id)}><b>${esc(e.note) || L.EXP[e.cat] || esc(e.cat)}</b><p><span class="chip ${e.cat === 'food' ? 'amber' : ''}">${L.EXP[e.cat] || esc(e.cat)}</span> ${nm(st, e.by)} ${hm(e.at || 0)} 登記</p></button><b class="amt" ${whyAttr('exp', e.id)}>${money(e.amt)}</b>${canDel(e) ? `<button class="btn sm" data-act="expDel" data-id="${esc(e.id)}" aria-label="刪除 ${L.md(e.date)} ${money(e.amt)}">刪除</button>` : '<span class="del-sp"></span>'}</div>`).join('')}</div>${F.exp.length > expRows.length ? `<p class="note mt" data-nowhy>只列最近 ${expRows.length} 筆，其他 ${F.exp.length - expRows.length} 筆都有算進合計。</p>` : ''}` : `<p class="empty">${mn}還沒有支出紀錄。用上方「登記支出」記下市場採購、水電、耗材。</p>`}
    </section>
    ${F.days.length ? `<section class="pn mt"><h2>每日損益<span class="r"><span class="sw" style="background:var(--s2)"></span>賺　<span class="sw" style="background:var(--s1)"></span>虧</span></h2>
      ${netChart(F, M, own)}
      <div class="scroll mt"><table><thead><tr><th>日期</th><th class="n">營收</th><th class="n">食材</th><th class="n">人力</th><th class="n">抽成</th><th class="n">其他</th>${dayCols}</tr></thead><tbody>${F.days.map((d) => { if (d.rev == null) return `<tr ${whyAttr('finDay', d.date)}><td><button class="lnk" ${whyAttr('finDay', d.date)}>${L.dayLabel(d.date)}</button></td><td class="n"><span class="chip amber">還沒日結</span></td><td class="n">${money(d.food)}</td><td class="n">${money(d.labor)}</td><td class="n">—</td><td class="n">${d.other ? money(d.other) : '—'}</td>${own ? '<td class="n">—</td>' : ''}<td class="n"><span class="note">日結後算</span></td></tr>`; const v = own ? d.net : d.rev - d.food - d.labor - d.fee - d.other; return `<tr ${whyAttr('finDay', d.date)}><td><button class="lnk" ${whyAttr('finDay', d.date)}>${L.dayLabel(d.date)}</button></td><td class="n">${money(d.rev)}</td><td class="n">${money(d.food)}</td><td class="n">${money(d.labor)}</td><td class="n">${money(d.fee)}</td><td class="n">${d.other ? money(d.other) : '—'}</td>${own ? `<td class="n">${money(d.fixed)}</td>` : ''}<td class="n" style="color:${v < 0 ? 'var(--red)' : 'var(--green)'}"><b>${v < 0 ? '−' : ''}${money(Math.abs(v))}</b></td></tr>`; }).join('')}</tbody></table></div>
      <p class="note mt" data-nowhy>食材算在叫貨那天，不是用掉那天：叫貨多的日子看起來會比較差，看整個月比較準。</p></section>` : ''}
    <div class="g g2 mt">
      <section class="pn"><h2>供應商<span class="r">${mn}叫貨</span></h2>
        ${sup.length ? `<div class="scroll"><table><thead><tr><th>供應商</th><th class="n">張數</th><th class="n">金額</th><th class="n">占叫貨</th></tr></thead><tbody>${sup.map(([n, x]) => `<tr ${whyAttr('sup', `${n}|${a}`)}><td><button class="lnk" ${whyAttr('sup', `${n}|${a}`)}>${esc(n)}</button></td><td class="n">${x.n}</td><td class="n">${money(x.cost)}</td><td class="n">${pct(x.cost / Math.max(1, M.po))}</td></tr>`).join('')}</tbody><tfoot><tr ${whyAttr('mFood', a)}><td><b>合計</b></td><td class="n">${sum(sup, (x) => x[1].n)}</td><td class="n"><button class="lnk" ${whyAttr('mFood', a)}><b>${money(M.po)}</b></button></td><td></td></tr></tfoot></table></div>` : '<p class="empty">這個月還沒有叫貨。</p>'}
      </section>
      ${own ? `<section class="pn" id="fixed"><h2>固定成本<span class="r">每月 <button class="lnk" ${whyAttr('fixedM', a)}><b>${money(F.fixedM)}</b></button></span></h2>
        <p class="note" data-nowhy>不管生意好壞每個月都要付的錢：房租、老闆薪資、設備攤提、勞健保雇主負擔、保險。淨利會照已日結的天數攤提。</p>
        <div class="fx mt">${slots.map((f, i) => `<div class="fxr" data-fx ${i >= Math.max(3, items.length + 1) ? 'hidden' : ''}><input class="fx-n" maxlength="12" value="${esc(f.name)}" placeholder="${['房租', '老闆薪資', '設備攤提'][i] || '項目'}" aria-label="第 ${i + 1} 項名稱"><input class="fx-a" type="number" inputmode="numeric" min="0" value="${f.amt}" placeholder="每月金額" aria-label="第 ${i + 1} 項每月金額"></div>`).join('')}</div>
        <p class="mt"><button class="btn sm" data-act="finRow">＋ 再加一項</button></p>
        <label class="field">外送平台抽成（%）<input id="fx-deliv" type="number" inputmode="decimal" min="0" max="60" step="0.5" value="${Math.round(F.rate * 1000) / 10}"></label>
        <div class="mt"><button class="btn p" data-act="finSave">儲存固定成本</button></div></section>`
    : '<section class="pn"><h2>固定成本</h2><p class="note">房租、老闆薪資這類固定成本和淨利由老闆設定，只有老闆看得到。這裡看到的「扣掉變動成本後」，是現場可以控制的部分：食材份量、排班、耗材。</p></section>'}
    </div>`;
  };

  /* ================= 建議（live-advice.js 算好的） ================= */
  const impText = (x) => (x.kind === 'gain' ? `每月約 +${money(x.imp)}` : x.kind === 'cost' ? `每月約多花 ${money(x.imp)}` : '');
  const goBtn = (g) => {
    if (!g) return '';
    const attrs = g.act === 'why' ? whyAttr(g.k, g.a) : g.act ? `data-act="${esc(g.act)}"${g.w != null ? ` data-w="${g.w}"` : ''}` : `data-act="go" data-v="${esc(g.view)}"`;
    return `<button class="btn sm p" ${attrs}>${esc(g.text)}</button>`;
  };
  const lvlChip = { high: 'red', mid: 'amber', low: '' };
  // 四象限矩陣：上下＝急不急（先處理／其他），左右＝每月影響金額（1 萬以上／以下）；點一項跳到那張卡
  const ADV_BIG = 10000;
  function advQuad(open) {
    if (open.length < 2) return '';
    const no = new Map(open.map((x, i) => [x.id, i + 1]));
    const q = [
      ['q-hot', '馬上處理', '急，但金額不大', (x) => x.lvl === 'high' && x.imp < ADV_BIG],
      ['q-top', '先做', '急，又每月 1 萬以上', (x) => x.lvl === 'high' && x.imp >= ADV_BIG],
      ['q-low', '有空再做', '不急、金額不大', (x) => x.lvl !== 'high' && x.imp < ADV_BIG],
      ['q-plan', '排進計畫', '不急，但每月 1 萬以上', (x) => x.lvl !== 'high' && x.imp >= ADV_BIG],
    ].map(([k, t, d, f]) => {
      const xs = open.filter(f).sort((a, b) => b.imp - a.imp);
      return `<div class="qd ${k}${xs.length ? '' : ' none'}"><h3><button class="lnk" ${whyAttr('advQ', k.slice(2))}>${t}<span class="n">${xs.length}</span></button></h3><small data-nowhy>${d}</small>${xs.slice(0, 4).map((x) => `<button class="qi" data-act="advGo" data-id="${esc(x.id)}"><span class="no">${no.get(x.id)}</span><span class="tt">${esc(x.title)}</span></button>`).join('')}${xs.length > 4 ? `<small ${whyAttr('advQ', k.slice(2))}>還有 ${xs.length - 4} 項，在下面的清單</small>` : ''}</div>`;
    }).join('');
    return `<section class="pn mt" id="advq"><h2>四象限：先做哪一個<span class="r" data-nowhy>上＝急，右＝每月影響 1 萬以上</span></h2>
      <div class="quad"><span class="qy" aria-hidden="true">↑ 急</span><div class="qg">${q}</div><span class="qx" aria-hidden="true">每月影響金額 →</span></div></section>`;
  }
  const advCard = (x, i) => `<article class="adv ${x.lvl}" id="adv-${i + 1}" data-adv="${esc(x.id)}">
    <div class="ah"><span class="no" data-nowhy>${i + 1}</span><span class="chip ${lvlChip[x.lvl]}">${L.ADV_LVL[x.lvl]}</span><span class="chip">${L.ADV_AREA[x.area]}</span>${x.kind !== 'none' ? `<button class="imp ${x.kind}" ${whyAttr('adv', x.id)}>${impText(x)}<small>怎麼算 ›</small></button>` : ''}</div>
    <h3 ${whyAttr('adv', x.id)}>${esc(x.title)}</h3><p class="tx" ${whyAttr('adv', x.id)}>${esc(x.text)}</p>
    <h4>怎麼做</h4><ol class="how" data-nowhy>${x.how.map((h) => `<li>${esc(h)}</li>`).join('')}</ol>
    <div class="acts2">${goBtn(x.go)}${x.why ? `<button class="btn sm" ${whyAttr(x.why[0], x.why[1])}>看依據的數字</button>` : ''}${x.kind === 'none' ? `<button class="btn sm" ${whyAttr('adv', x.id)}>怎麼判斷的</button>` : ''}<span class="mk"><button class="btn sm" data-act="advMark" data-id="${esc(x.id)}" data-st="done" data-t="${esc(x.title)}">✓ 採用</button><button class="btn sm" data-act="advMark" data-id="${esc(x.id)}" data-st="skip" data-t="${esc(x.title)}">略過</button></span></div>
  </article>`;
  V.advice = function advice(st, D) {
    const all = D.advice || [];
    const open = all.filter((x) => !x.mark);
    const done = all.filter((x) => x.mark);
    const f = ui.advArea && (ui.advArea === 'all' || open.some((x) => x.area === ui.advArea)) ? ui.advArea : 'all';
    const list = open.filter((x) => f === 'all' || x.area === f);
    const gains = open.filter((x) => x.kind === 'gain');
    const cost = sum(open.filter((x) => x.kind === 'cost'), (x) => x.imp);
    const high = open.filter((x) => x.lvl === 'high');
    const areas = Object.keys(L.ADV_AREA).filter((k) => open.some((x) => x.area === k));
    return `${head(st, D, '建議', '依這家店自己的資料算出來・先急的、再照金額排')}
    <section class="kpis">
      ${kpi('全部做到，每月約多', money(sum(gains, (x) => x.imp)), `${gains.length} 項可以多賺或省下`, null, ['advSum', 'gain'])}
      ${kpi('要先處理', `${high.length} 項`, high.length ? esc(high[0].title) : '目前沒有急的', null, ['advSum', 'high'])}
      ${cost ? kpi('補上缺口要多花', money(cost), '每月；換到尖峰不缺人、出餐不慢', null, ['advSum', 'cost']) : ''}
      ${kpi('已處理', `${done.length} 項`, done.length ? '採用或略過的在最下面' : '按「採用」或「略過」會移到下面', null, ['advSum', 'done'])}
    </section>
    <p class="note" data-nowhy>金額都是估計，用保守的比例（例如 10%）算；按金額旁的「怎麼算」看每一步帶入的數字。採用或略過，全店的店長和老闆都看得到；下週或下個月資料變了，會重新出現。</p>
    ${advQuad(open)}
    ${open.length ? `<div class="filters mt" role="group" aria-label="建議分類">${[['all', '全部', open.length], ...areas.map((k) => [k, L.ADV_AREA[k], open.filter((x) => x.area === k).length])].map(([k, n, c]) => `<button data-act="advArea" data-v="${k}" aria-pressed="${f === k}">${n} ${c}</button>`).join('')}</div>
    <div class="advs">${list.map(advCard).join('')}</div>` : '<section class="pn mt"><p class="empty">目前沒有新的建議。資料每天都在變，日結、打卡、盤點做得越完整，建議越準。</p></section>'}
    ${done.length ? `<section class="pn mt"><h2>已處理<span class="r"><button class="lnk" ${whyAttr('advSum', 'done')}>${done.length} 項</button></span></h2><div class="list">${done.map((x) => `<div class="li"><span class="chip ${x.mark.st === 'done' ? 'green' : ''}">${x.mark.st === 'done' ? '採用' : '略過'}</span><button class="m" ${whyAttr('adv', x.id)}><b>${esc(x.title)}</b><p>${nm(st, x.mark.by)}・${L.md(x.mark.date)}${x.kind !== 'none' ? `・${impText(x)}` : ''}</p></button><button class="btn sm" data-act="advMark" data-id="${esc(x.id)}" data-st="undo" data-t="${esc(x.title)}">放回</button></div>`).join('')}</div></section>` : ''}
    ${V.mktTop ? V.mktTop(st, D) : ''}`;
  };

  /* ================= 客訴 ================= */
  const cmpDue = (c) => (c.st === 'done' ? '<span class="chip green">已結案</span>' : `<span class="chip ${c.over ? 'red' : c.left < 120 ? 'amber' : ''}">${c.over ? '逾時・' : ''}${L.leftText(c.left)}</span>`);
  const cmpCard = (st, D, c) => {
    const me = D.me.id;
    const canNote = c.st !== 'done' && (D.mgr || c.by === me || c.to === me);
    const f = c.fix;
    return `<article class="cmp ${c.lvl} ${c.st === 'done' ? 'done' : ''}" id="cmp-${esc(c.id)}">
    <div class="ah"><span class="chip ${lvlChip[c.lvl]}">${L.CMP_LVL[c.lvl]}</span><span class="chip">${L.CMP_CAT[c.cat]}</span><span class="chip">${L.CMP_CH[c.ch]}</span><button class="due" ${whyAttr('cmpItem', c.id)}>${cmpDue(c)}<span class="vh">：看期限怎麼算</span></button></div>
    <h3 ${whyAttr('cmpItem', c.id)}>${esc(c.text)}</h3>
    <p class="meta" ${whyAttr('cmpItem', c.id)}>${L.dayLabel(c.date)} ${hm(c.t)}${c.ref ? `・${esc(c.ref)}` : ''}・${nm(st, c.by)}登記・負責 <b>${nm(st, c.to)}</b>${c.sid ? `・相關同事 ${nm(st, c.sid)}` : ''}</p>
    ${c.cust ? `<p class="meta" data-nowhy>顧客：${esc([c.cust.name, c.cust.tel].filter(Boolean).join('・'))}</p>` : ''}
    ${c.notes.length ? `<ol class="tl" ${whyAttr('cmpItem', c.id)}>${c.notes.map((n) => `<li><span class="tm">${L.md(n.date)} ${hm(n.t)}</span>${nm(st, n.by)}：${esc(n.text)}</li>`).join('')}</ol>` : ''}
    ${f ? `<div class="fix" ${whyAttr('cmpItem', c.id)}><b>${L.CMP_FIX[f.how]}${f.amt ? ` ${money(f.amt)}` : ''}</b>・原因：${L.CMP_CAUSE[f.cause]}${f.note ? `（${esc(f.note)}）` : ''}${f.prevent ? `<br>預防：${esc(f.prevent)}` : ''}${sopBtn(st, f.doc)}<span class="note">${nm(st, f.by)}・${L.md(f.date)} ${hm(f.t)}${f.eid && D.mgr ? '・記到支出' : ''}</span></div>` : ''}
    ${canNote ? `<div class="nt"><input id="cn-${esc(c.id)}" maxlength="100" placeholder="進度：例如已打電話道歉" aria-label="備註"><button class="btn sm" data-act="cmpNote" data-id="${esc(c.id)}">加備註</button></div>` : ''}
    ${D.mgr && c.st !== 'done' ? `<div class="acts2"><select id="ct-${esc(c.id)}" class="mini" aria-label="交給誰">${L.active(st).map((s) => `<option value="${s.id}" ${s.id === c.to ? 'selected' : ''}>${esc(s.name)}（${L.ROLE[s.role]}）</option>`).join('')}</select><button class="btn sm" data-act="cmpAssign" data-id="${esc(c.id)}">交給這位</button><span class="mk"><button class="btn sm p" data-act="cmpCloseOpen" data-id="${esc(c.id)}">結案</button></span></div>` : ''}
    ${D.mgr && c.st === 'done' ? `<div class="acts2"><span class="mk"><button class="btn sm" data-act="cmpReopen" data-id="${esc(c.id)}">重新打開</button></span></div>` : ''}
  </article>`;
  };
  // 魚骨圖：選一類客訴（預設近 30 天最多的），把結案時找到的原因分成人／流程／食材／外部，魚頭是問題本身
  const FISH = [['人', ['staff', 'care']], ['流程', ['flow']], ['食材', ['food']], ['外部', ['platform', 'cust']], ['其他', ['other']]];
  function fishbone(st, C) {
    const cnt = {};
    C.r30.forEach((c) => { cnt[c.cat] = (cnt[c.cat] || 0) + 1; });
    const cats = Object.keys(L.CMP_CAT).filter((k) => cnt[k]);
    if (!cats.length) return '';
    const top = cats.slice().sort((a, b) => cnt[b] - cnt[a])[0];
    const cat = cats.includes(ui.fishCat) ? ui.fishCat : (C.repeat[0] ? C.repeat[0].cat : top);
    const list = C.r30.filter((c) => c.cat === cat);
    const hrs = {};
    list.forEach((c) => { const h = Math.floor(c.t / 60); hrs[h] = (hrs[h] || 0) + 1; });
    const peak = Object.entries(hrs).sort((a, b) => b[1] - a[1])[0];
    const bones = FISH.map(([t, ks]) => {
      const xs = list.filter((c) => c.fix && ks.includes(c.fix.cause));
      return { t, n: xs.length, parts: ks.filter((k) => xs.some((c) => c.fix.cause === k)).map((k) => `${L.CMP_CAUSE[k]} ${xs.filter((c) => c.fix.cause === k).length}`), ex: xs.slice(0, 2) };
    }).filter((b) => b.n || b.t !== '其他');
    const openN = list.filter((c) => !c.fix);
    if (openN.length) bones.push({ t: '還沒結案', n: openN.length, parts: ['原因還沒找到'], ex: openN.slice(0, 2), wait: 1 });
    const max = Math.max(...bones.map((b) => b.n));
    const bone = (b) => `<div class="bn${b.n && b.n === max && !b.wait ? ' big' : ''}${b.n ? '' : ' zero'}${b.wait ? ' wait' : ''}" ${whyAttr('cmpCat', cat)}><h4>${b.t}<span class="n">${b.n} 件</span></h4>${b.parts.length ? `<small>${b.parts.join('・')}</small>` : '<small>這 30 天沒有</small>'}${b.ex.map((c) => `<p ${whyAttr('cmpItem', c.id)}>${L.md(c.date)}「${esc(L.cmpCut(c.text, 16))}」</p>`).join('')}</div>`;
    const half = Math.ceil(bones.length / 2);
    return `<div class="fishw mt"><h3 class="sub">為什麼會發生（魚骨圖）</h3>
      ${cats.length > 1 ? `<div class="filters" role="group" aria-label="選一類客訴">${cats.map((k) => `<button data-act="fishCat" data-v="${k}" aria-pressed="${k === cat}">${L.CMP_CAT[k]} ${cnt[k]}</button>`).join('')}</div>` : ''}
      <div class="fish"><div class="fb"><div class="frow fu">${bones.slice(0, half).map(bone).join('')}</div><div class="spine" aria-hidden="true"></div><div class="frow fd">${bones.slice(half).map(bone).join('')}</div></div>
      <button class="fh" ${whyAttr('cmpCat', cat)}><b>${L.CMP_CAT[cat]}</b><span>近 30 天 ${list.length} 件</span>${peak ? `<small>最多在 ${peak[0]}:00（${peak[1]} 件）</small>` : ''}<small>看怎麼算 ›</small></button></div>
      <p class="note" ${whyAttr('cmpCat', cat)}>原因是結案時選的；最粗的那根（藍色）先改。${openN.length ? `還有 ${openN.length} 件沒結案，結案選了原因就會長到對的骨頭上。` : ''}</p></div>`;
  }
  V.cmp = function cmp(st, D) {
    const C = D.cmp;
    const f = ['open', 'done', 'all'].includes(ui.cmpF) ? ui.cmpF : 'open';
    const withLeft = (c) => C.open.find((o) => o.id === c.id) || c;
    const done = C.all.filter((c) => c.st === 'done');
    const base = f === 'open' ? C.open : f === 'done' ? done : C.all.map(withLeft);
    const cats = Object.keys(L.CMP_CAT).filter((k) => base.some((c) => c.cat === k));
    const cf = ui.cmpCat && cats.includes(ui.cmpCat) ? ui.cmpCat : '';
    const list = base.filter((c) => !cf || c.cat === cf);
    const kpis = D.mgr ? `
      ${kpi('待處理', `${C.open.length} 件`, C.over.length ? `${C.over.length} 件超過期限` : C.open.length ? `最近的期限：${L.leftText(C.open[0].left)}` : '都處理完了', null, ['cmpOpen', ''])}
      ${kpi('本月客訴', `${C.n} 件`, `${C.per1k != null ? `每千單 ${C.per1k.toFixed(1)} 件・` : ''}上個月 ${C.pn} 件`, null, ['cmpM', ''])}
      ${kpi('平均結案', C.avgH != null ? `${C.avgH.toFixed(1)} 小時` : '—', `本月結案 ${C.closed.length} 件・準時 ${C.onTime} 件`, null, ['cmpTime', ''])}
      ${kpi('本月補償', money(C.comp), C.refund ? `含退款 ${money(C.refund)}（POS 已扣）` : '重做、招待、折價券記到支出', null, ['cmpComp', ''])}` : `
      ${kpi('指派給我', `${C.toMe.length} 件`, C.toMe.length ? `最近的期限：${L.leftText(C.toMe[0].left)}` : '沒有要處理的', null, ['cmpOpen', ''])}
      ${kpi('我登記的', `${C.mine.length} 件`, `${C.mine.filter((c) => c.st === 'done').length} 件已結案`, null, ['cmpMine', ''])}`;
    const catMax = Math.max(1, ...Object.values(C.byCat), ...Object.values(C.pByCat));
    const catRows = Object.keys(L.CMP_CAT).filter((k) => C.byCat[k] || C.pByCat[k]).sort((x, y) => (C.byCat[y] || 0) - (C.byCat[x] || 0));
    const hrs = OS.HOURS;
    const hMax = Math.max(1, ...hrs.map((h) => C.byHour[h] || 0));
    const stats = D.mgr && (C.n || C.pn || C.r30.length) ? `<section class="pn mt"><h2>客訴分析<span class="r">本月和上個月比</span></h2>
      <div class="g g2 cmpa"><div><h3 class="sub">類別（本月件數）</h3><div class="rows">${catRows.map((k) => `<button class="row lnk" ${whyAttr('cmpCat', k)}><span class="t">${L.CMP_CAT[k]}</span><span class="bar"><i style="width:${(((C.byCat[k] || 0) / catMax) * 100).toFixed(1)}%;background:var(--s2)"></i></span><span class="v">${C.byCat[k] || 0} 件<small>上月 ${C.pByCat[k] || 0}</small></span></button>`).join('')}</div></div>
      <div><h3 class="sub" ${whyAttr('cmpM', '')}>幾點發生（近 30 天 ${C.r30.length} 件）</h3><div class="hb">${hrs.map((h) => `<button ${whyAttr('cmpHour', h)}><i style="height:${(((C.byHour[h] || 0) / hMax) * 100).toFixed(0)}%"></i><b>${C.byHour[h] ? `${C.byHour[h]}<span class="vh"> 件，</span>` : '<span class="vh">0 件，</span>'}</b><span>${h}<span class="vh"> 點，看怎麼算</span></span></button>`).join('')}</div>
      ${C.repeat.length ? `<p class="note mt" ${whyAttr('cmpCat', C.repeat[0].cat)}>近 30 天重複的：${C.repeat.map((r) => `${L.CMP_CAT[r.cat]} ${r.n} 件`).join('、')}，已經列進「建議」。<button class="lnk" data-act="go" data-v="advice" data-nowhy>看建議 ›</button></p>` : ''}</div></div>
      ${fishbone(st, C)}</section>` : '';
    return `${head(st, D, '客訴', D.mgr ? '登記、指派、期限內結案；補償記到支出' : '客人反映的事，先登記，店長會處理', '<button class="btn sm p" data-act="cmpNew">登記客訴</button>')}
    <section class="kpis">${kpis}</section>
    <p class="note" data-nowhy>誰都可以登記：嚴重（例如異物、吃了不舒服）12 小時、一般 24 小時、輕微 72 小時內要結案，超過會出現在「需要處理」。${D.mgr ? '顧客的姓名電話只有店長和老闆看得到，結案 90 天後自動刪除。' : '你看得到自己登記的和指派給你的。'}處理步驟${sopBtn(st, 'SOP-04')}・網路評論${sopBtn(st, 'MKT-01')}</p>
    <div class="filters mt" role="group" aria-label="客訴狀態">${[['open', '待處理', C.open.length], ['done', '已結案', done.length], ['all', '全部', C.all.length]].map(([k, n, c]) => `<button data-act="cmpF" data-v="${k}" aria-pressed="${f === k}">${n} ${c}</button>`).join('')}${cats.length > 1 ? `<span class="sep"></span>${cats.map((k) => `<button data-act="cmpCat" data-v="${cf === k ? '' : k}" aria-pressed="${cf === k}">${L.CMP_CAT[k]}</button>`).join('')}` : ''}</div>
    ${list.length ? `<div class="cmps">${list.slice(0, 30).map((c) => cmpCard(st, D, c)).join('')}</div>${list.length > 30 ? `<p class="note mt" data-nowhy>只列最近 30 件，共 ${list.length} 件。</p>` : ''}` : `<section class="pn mt"><p class="empty">${f === 'open' ? '目前沒有待處理的客訴。' : '沒有符合的客訴。'}</p></section>`}
    ${stats}`;
  };
  V.cmpModal = function cmpModal(st, D) {
    const days = Array.from({ length: 8 }, (_, k) => L.addDays(D.now.date, -k));
    const t0 = Math.floor(D.now.min / 15) * 15;
    const tOpts = (sel) => { let h = ''; for (let m = 0; m <= 23 * 60 + 45; m += 15) h += `<option value="${m}" ${m === sel ? 'selected' : ''}>${hm(m)}</option>`; return h; };
    const mgrTo = L.active(st).filter((s) => s.role !== 'staff');
    return `<h2>登記客訴</h2><p class="note">先照客人的話記下來；處理和補償由店長決定。</p>
      <div class="two"><label class="field">從哪裡反映<select id="cp-ch">${Object.entries(L.CMP_CH).map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></label><label class="field">類別<select id="cp-cat">${Object.entries(L.CMP_CAT).map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></label></div>
      <div class="two"><label class="field">發生日期<select id="cp-date">${days.map((d) => `<option value="${d}">${L.dayLabel(d)}</option>`).join('')}</select></label><label class="field">大約幾點<select id="cp-t">${tOpts(t0)}</select></label></div>
      <fieldset class="field"><legend>嚴重程度</legend><div class="filters">${Object.entries(L.CMP_LVL).map(([k, n]) => `<label class="radio"><input type="radio" name="cp-lvl" value="${k}" ${k === 'mid' ? 'checked' : ''}><span><b>${n}</b><small>${k === 'high' ? '異物、吃了不舒服、受傷' : k === 'mid' ? '一般不滿意' : '小建議'}・${L.CMP_DUE[k] / 60} 小時內結案</small></span></label>`).join('')}</div></fieldset>
      <label class="field">客人反映什麼<textarea id="cp-text" rows="3" maxlength="200" placeholder="例如：等了 25 分鐘還沒上餐，催了兩次"></textarea></label>
      <label class="field">桌號／訂單號（選填）<input id="cp-ref" maxlength="20" placeholder="例如：A3、外送單 #2041"></label>
      <div class="two"><label class="field">顧客稱呼（選填）<input id="cp-cn" maxlength="12" placeholder="例如：王先生"></label><label class="field">聯絡電話（選填）<input id="cp-tel" maxlength="20" inputmode="tel" placeholder="要回電才填"></label></div>
      <p class="note">顧客的姓名電話只有店長和老闆看得到，結案 90 天後自動刪除。</p>
      ${D.mgr ? `<div class="two"><label class="field">交給誰處理<select id="cp-to">${mgrTo.map((s) => `<option value="${s.id}" ${s.id === D.me.id ? 'selected' : ''}>${esc(s.name)}（${L.ROLE[s.role]}）</option>`).join('')}</select></label><label class="field">相關同事（選填）<select id="cp-sid"><option value="">不指定</option>${L.crew(st).map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></label></div>` : ''}
      <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="cmpAdd">登記</button></div>`;
  };
  V.cmpCloseModal = function cmpCloseModal(st, D, id) {
    const c = (st.cmp || []).find((x) => x.id === id);
    if (!c) return '<h2>找不到這筆客訴</h2><div class="acts"><button class="btn" data-act="close">關閉</button></div>';
    const defDoc = c.ch === 'review' ? 'MKT-01' : c.cat === 'slow' ? 'SOP-02' : c.cat === 'food' ? 'SOP-05' : c.cat === 'service' || c.cat === 'order' ? 'SOP-06' : 'SOP-04';
    return `<h2>結案：${L.CMP_CAT[c.cat]}</h2><p class="note">${L.dayLabel(c.date)} ${hm(c.t)}・${esc(L.cmpCut(c.text, 30))}</p>
      <div class="two"><label class="field">怎麼處理<select id="cc-how">${Object.entries(L.CMP_FIX).map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></label><label class="field">補償金額（元）<input id="cc-amt" type="number" inputmode="numeric" min="0" max="50000" placeholder="沒有就留空"></label></div>
      <p class="note">退款請在 POS 做（日結營收會扣掉，不另記支出）；重做、招待、折價券的成本會記到財務的「客訴補償」。</p>
      <div class="two"><label class="field">原因<select id="cc-cause"><option value="">請選原因</option>${Object.entries(L.CMP_CAUSE).map(([k, n]) => `<option value="${k}" ${c.cat === 'slow' && k === 'staff' ? 'selected' : ''}>${n}</option>`).join('')}</select></label><label class="field">原因說明（選填）<input id="cc-note" maxlength="100" placeholder="例如：午餐只有 2 人出餐"></label></div>
      <label class="field">之後怎麼預防（選填）<input id="cc-prev" maxlength="100" placeholder="例如：尖峰前先把湯和配料備好"></label>
      <label class="field">相關 SOP（選填）<select id="cc-doc"><option value="">不指定</option>${st.docs.map((d) => `<option value="${esc(d.id)}" ${d.id === defDoc ? 'selected' : ''}>${esc(d.id)} ${esc(d.title)}</option>`).join('')}</select></label>
      <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="cmpClose" data-id="${esc(c.id)}">結案</button></div>`;
  };

  /* ================= Google 評論 ================= */
  const stars = (n) => `<span class="stars" aria-hidden="true">${'★'.repeat(n)}<i>${'★'.repeat(5 - n)}</i></span><span class="vh">${n} 星</span>`;
  const revDue = (x) => (x.st === 'replied' ? '<span class="chip green">已回覆</span>' : x.st === 'skip' ? '<span class="chip">不需回覆</span>' : x.st === 'old' ? '<span class="chip">舊評論</span>'
    : `<span class="chip ${x.over ? 'red' : x.left < 120 ? 'amber' : ''}">${x.st === 'check' ? '待店長確認・' : ''}${x.over ? '逾時・' : ''}${L.leftText(x.left)}</span>`);
  const revCard = (st, D, x) => {
    const R = D.rev;
    const open = L.revOpen(x);
    const mine = D.mgr || x.to === D.me.id;
    const top = x.rk.reasons.filter((r) => r.pts > 0).sort((a, b) => b.pts - a.pts).slice(0, 3);
    const rp = x.reply;
    return `<article class="cmp rv ${x.rk.lvl} ${open ? '' : 'done'}" id="rv-${esc(x.id)}">
    <div class="ah">${stars(x.stars)}<button class="chip rk ${lvlChip[x.rk.lvl]}" ${whyAttr('revRisk', x.id)}>${L.REV_LVL[x.rk.lvl]}風險・${x.rk.score} 分</button><span class="chip">${L.REV_ST[x.st]}</span><button class="due" ${whyAttr('revItem', x.id)}>${revDue(x)}<span class="vh">：看期限怎麼算</span></button></div>
    <h3 ${whyAttr('revItem', x.id)}>${x.text ? esc(x.text) : '<span class="mute">（只給星等，沒有留文字）</span>'}</h3>
    <p class="meta" ${whyAttr('revItem', x.id)}>${esc(x.author)}・${L.dayLabel(x.date)} ${hm(x.t)} 發表${x.at ? `・${L.md(x.at.date)} ${hm(x.at.t)} 同步進來` : ''}${x.to ? `・交給 <b>${nm(st, x.to)}</b>` : ''}${x.edits ? '・客人改過' : ''}</p>
    ${top.length && x.stars <= 3 ? `<ul class="rsn" ${whyAttr('revRisk', x.id)}>${top.map((r) => `<li><b>+${r.pts}</b>${esc(r.text.split('：')[0])}</li>`).join('')}</ul>` : ''}
    ${x.cmp ? `<p class="meta"><button class="lnk" ${whyAttr('cmpItem', x.cmp)}>已轉成客訴 ›</button></p>` : ''}
    ${x.st === 'check' && x.draft ? `<div class="fix drf" ${whyAttr('revItem', x.id)}><b>${nm(st, x.draft.by)}寫的回覆，等店長確認</b><br>${esc(x.draft.text)}</div>` : ''}
    ${rp ? `<div class="fix" ${whyAttr('revItem', x.id)}><b>回覆</b>・${nm(st, rp.by)}${rp.ok ? '（店長確認）' : ''}・${L.md(rp.date)} ${hm(rp.t)}<br>${esc(rp.text)}</div>` : ''}
    ${x.skip ? `<div class="fix" ${whyAttr('revItem', x.id)}><b>不需回覆</b>・${esc(x.skip.why)}・${nm(st, x.skip.by)}</div>` : ''}
    <div class="acts2">
      ${open && mine ? `<button class="btn sm p" data-act="revReplyOpen" data-id="${esc(x.id)}">${x.st === 'check' && D.mgr ? '確認回覆' : '回覆'}</button>` : ''}
      ${open && mine && !x.cmp ? `<button class="btn sm" data-act="revCmpOpen" data-id="${esc(x.id)}">轉成客訴</button>` : ''}
      ${open && mine && (D.mgr || x.rk.lvl === 'low') ? `<button class="btn sm" data-act="revSkip" data-id="${esc(x.id)}">不需回覆</button>` : ''}
      ${x.url ? `<a class="btn sm" href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">在 Google 看</a>` : ''}
      ${D.mgr && open ? `<span class="mk"><select id="rt-${esc(x.id)}" class="mini" aria-label="交給誰">${L.active(st).filter((s) => s.role !== 'owner').map((s) => `<option value="${s.id}" ${s.id === x.to ? 'selected' : ''}>${esc(s.name)}${R.cfg.cs.includes(s.id) ? '（客服）' : ''}</option>`).join('')}</select><button class="btn sm" data-act="revAssign" data-id="${esc(x.id)}">交給這位</button></span>` : ''}
      ${D.mgr && !open && x.st !== 'old' ? `<span class="mk"><button class="btn sm" data-act="revReopen" data-id="${esc(x.id)}">重新打開</button></span>` : ''}
    </div>
  </article>`;
  };
  // 連線狀況：試用（虛構）、還沒連結、已連結（上次同步幾點、抓到幾則）
  const revSrc = (st, D) => {
    const R = D.rev;
    const y = R.sync;
    const last = y ? `上次同步 ${L.md(y.date)} ${hm(y.t)}（新的 ${y.n} 則）` : '還沒同步過';
    if (st.demo) return `<p class="banner" ${whyAttr('revSync', '')}>試用版：評論是虛構的，照時間大約每 30 分鐘「同步」一次・${last}</p>`;
    if (!R.cfg.place) return `<p class="banner bad" ${whyAttr('revSync', '')}>還沒連結 Google 店家${D.mgr ? '：到下面的「評論設定」找你的店' : '：請店長到「評論」頁設定'}</p>`;
    return `<p class="banner" ${whyAttr('revSync', '')}>已連結 Google：${esc(R.meta && R.meta.name ? R.meta.name : R.cfg.name || '你的店')}・${last}</p>`;
  };
  V.rev = function rev(st, D) {
    const R = D.rev;
    const f = ['open', 'done', 'all'].includes(ui.revF) ? ui.revF : 'open';
    const done = R.all.filter((x) => !L.revOpen(x));
    const base = f === 'open' ? R.open : f === 'done' ? done : R.all;
    const lf = ['high', 'mid', 'low'].includes(ui.revL) ? ui.revL : '';
    const list = base.filter((x) => !lf || x.rk.lvl === lf);
    const lvN = (k) => base.filter((x) => x.rk.lvl === k).length;
    const kpis = D.mgr ? `
      ${kpi('Google 評分', R.rating != null ? `${R.rating.toFixed(1)} ★` : '—', R.count != null ? `${OS.group(R.count)} 則・近 30 天平均 ${R.avg30 != null ? R.avg30.toFixed(1) : '—'}` : '還沒同步', null, ['revRating', ''])}
      ${kpi('待回覆', `${R.open.length} 則`, R.over.length ? `${R.over.length} 則超過期限` : R.open.length ? `最近的期限：${L.leftText(R.open[0].left)}` : '都回覆了', null, ['revOpen', ''])}
      ${kpi('公關風險高', `${R.high.length} 則`, R.high.length ? `最急的：${L.leftText(R.high[0].left)}` : '目前沒有', null, ['revHigh', ''])}
      ${kpi('平均回覆', R.avgH != null ? `${R.avgH.toFixed(1)} 小時` : '—', `本月回覆 ${R.rep.length} 則・準時 ${R.onTime} 則`, null, ['revTime', ''])}` : `
      ${kpi('交給我的', `${R.mine.length} 則`, R.mine.length ? `最近的期限：${L.leftText(R.mine[0].left)}` : '沒有要回覆的', null, ['revOpen', ''])}
      ${kpi('我回覆的', `${R.myDone.length} 則`, R.myDone.length ? `最近一則 ${L.md(R.myDone[0].reply.date)}` : '還沒有', null, ['revMine', ''])}`;
    const grp = L.REV_KW.filter((g) => R.grp[g.k]).sort((a, b) => R.grp[b.k] - R.grp[a.k]);
    const dMax = Math.max(1, ...R.dist);
    const gMax = Math.max(1, ...grp.map((g) => R.grp[g.k]));
    const ana = D.mgr && R.r30.length ? `<section class="pn mt"><h2>公關風險分析<span class="r"><button class="lnk" ${whyAttr('revRating', '')}>近 30 天 ${R.r30.length} 則</button></span></h2>
      <div class="g g2 cmpa"><div><h3 class="sub">星等分布</h3><div class="rows">${[5, 4, 3, 2, 1].map((s) => `<button class="row lnk" ${whyAttr('revStars', s)}><span class="t">${s} 星</span><span class="bar"><i style="width:${((R.dist[s - 1] / dMax) * 100).toFixed(1)}%;background:${s <= 2 ? 'var(--red)' : s === 3 ? 'var(--s3)' : 'var(--s2)'}"></i></span><span class="v">${R.dist[s - 1]} 則</span></button>`).join('')}</div></div>
      <div><h3 class="sub"><button class="lnk" ${whyAttr('revNeg', '')}>負評在抱怨什麼（3 星以下 ${R.neg30.length} 則）</button></h3>${grp.length ? `<div class="rows">${grp.map((g) => `<button class="row lnk" ${whyAttr('revGrp', g.k)}><span class="t">${g.name}</span><span class="bar"><i style="width:${((R.grp[g.k] / gMax) * 100).toFixed(1)}%;background:${g.sev ? 'var(--red)' : 'var(--s2)'}"></i></span><span class="v">${R.grp[g.k]} 則</span></button>`).join('')}</div>` : '<p class="empty">負評沒有提到特定的問題。</p>'}</div></div>
      <p class="note mt" ${whyAttr('revRule', '')}>風險分數＝星等＋內容提到的事（吃了不舒服、衛生、受傷最重，提到要爆料、檢舉也加分）＋同一類近 30 天重複＋拖太久沒回；60 分以上，或 3 星以下又提到健康、衛生、受傷，就是高風險。看完整規則 ›</p></section>` : '';
    const csIds = R.cfg.cs;
    // 已經是客服同事的照順位排前面，存的時候順位不變
    const people = [...csIds.map((id) => L.staffOf(st, id)).filter((s) => s && s.active), ...L.active(st).filter((s) => s.role !== 'owner' && !csIds.includes(s.id))];
    const setCard = D.mgr ? `<section class="pn mt" id="revset"><h2>評論設定<span class="r">${st.demo ? '試用版不會連到 Google' : OS.lcfg && OS.lcfg.google ? '伺服器已設定 Google 金鑰' : '伺服器還沒設定 Google 金鑰'}</span></h2>
      <div class="two"><label class="field">Google 店家（Place ID，或含 place_id 的 Google 地圖網址）<input id="rv-place" maxlength="400" value="${esc(R.cfg.place)}" placeholder="ChIJ 開頭的一串字"></label>
      <div class="field"><span>用店名找</span><div class="nt"><input id="rv-q" maxlength="60" placeholder="例如：日日麵飯館 信義" aria-label="用店名找 Google 店家"><button class="btn sm" data-act="revFind">找我的店</button></div><div id="rv-found"></div></div></div>
      <fieldset class="field"><legend>客服同事（評論會自動交給勾選的人；勾選的人裡排最前面的是第一順位，高風險的優先交給這位）</legend><div class="filters">${people.map((s) => `<label class="radio"><input type="checkbox" name="rv-cs" value="${s.id}" ${csIds.includes(s.id) ? 'checked' : ''}><span><b>${esc(s.name)}</b><small>${esc(s.title || L.ROLE[s.role])}${csIds[0] === s.id ? '・第一順位' : ''}</small></span></label>`).join('')}</div></fieldset>
      <p class="note" data-nowhy>怎麼分：高風險給第一順位（在班的優先）；其他的給手上待回覆最少、這 30 天分到最少的人。沒有勾任何人就交給店長。<br>限制：Google 每次最多給 5 則「最相關」的評論，看不到店家已經回覆了哪些；要從系統直接回覆到 Google，需要再申請 Google 商家檔案（Business Profile）授權，現在是複製回覆、到 Google 貼上。</p>
      <div class="acts"><button class="btn p" data-act="revSet">儲存設定</button></div></section>` : '';
    return `${head(st, D, '評論', D.mgr ? 'Google 評論自動交給客服同事；公關風險高的立刻通知' : '交給你的 Google 評論：照草稿改一改，貼到 Google', D.mgr || R.isCs ? '<button class="btn sm p" data-act="revSync">立即同步</button>' : '')}
    ${revSrc(st, D)}
    <section class="kpis">${kpis}</section>
    ${alertList(D, 'rev')}
    <div class="filters mt" role="group" aria-label="評論狀態">${[['open', '待回覆', R.open.length], ['done', '已處理', done.length], ['all', '全部', R.all.length]].map(([k, n, c]) => `<button data-act="revF" data-v="${k}" aria-pressed="${f === k}">${n} ${c}</button>`).join('')}<span class="sep"></span>${['high', 'mid', 'low'].filter((k) => lvN(k)).map((k) => `<button data-act="revL" data-v="${lf === k ? '' : k}" aria-pressed="${lf === k}">${L.REV_LVL[k]}風險 ${lvN(k)}</button>`).join('')}</div>
    ${list.length ? `<div class="cmps">${list.slice(0, 30).map((x) => revCard(st, D, x)).join('')}</div>${list.length > 30 ? `<p class="note mt" data-nowhy>只列最近 30 則，共 ${list.length} 則。</p>` : ''}` : `<section class="pn mt"><p class="empty">${f === 'open' ? '沒有要回覆的評論。' : '沒有符合的評論。'}</p></section>`}
    ${ana}
    ${setCard}`;
  };
  V.revReplyModal = function revReplyModal(st, D, id) {
    const x = D.rev.all.find((y) => y.id === id);
    if (!x) return '<h2>找不到這則評論</h2><div class="acts"><button class="btn" data-act="close">關閉</button></div>';
    const text = x.draft ? x.draft.text : L.revDraft(x, st, x.rk);
    const hi = x.rk.lvl === 'high';
    const send = hi && !D.mgr ? '送店長確認' : x.st === 'check' ? '確認，記為已回覆' : '記為已回覆';
    return `<h2>回覆 Google 評論</h2>
      <div class="cmp rv ${x.rk.lvl}"><div class="ah">${stars(x.stars)}<span class="chip ${lvlChip[x.rk.lvl]}">${L.REV_LVL[x.rk.lvl]}風險・${x.rk.score} 分</span></div><h3>${x.text ? esc(x.text) : '（只給星等，沒有留文字）'}</h3><p class="meta">${esc(x.author)}・${L.dayLabel(x.date)} ${hm(x.t)}</p></div>
      ${x.rk.acts.length ? `<h3 class="sub mt">建議做法</h3><ul class="acts-l">${x.rk.acts.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>` : ''}
      <label class="field">回覆內容（草稿是系統照評論內容組的，請改成自己的話）<textarea id="rv-text" rows="7" maxlength="600">${esc(text)}</textarea></label>
      <p class="note">${hi && !D.mgr ? '高風險的回覆要店長確認：按「送店長確認」，店長確認後再貼到 Google。' : '系統還不能直接回到 Google：按「複製」，到 Google 地圖或商家檔案貼上，再按「記為已回覆」。'}不要在回覆裡寫客人的電話、訂單內容，也不要和客人爭論。</p>
      <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn" data-act="revCopy">複製</button><button class="btn" data-act="revDraft" data-id="${esc(x.id)}">存草稿</button>${x.url ? `<a class="btn" href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">打開 Google</a>` : ''}<button class="btn p" data-act="revReply" data-id="${esc(x.id)}">${send}</button></div>`;
  };
  V.revCmpModal = function revCmpModal(st, D, id) {
    const x = D.rev.all.find((y) => y.id === id);
    if (!x) return '<h2>找不到這則評論</h2><div class="acts"><button class="btn" data-act="close">關閉</button></div>';
    const cat = x.rk.cat || 'other';
    return `<h2>轉成客訴</h2><p class="note">用評論的內容和發表時間登記一筆「網路評論」客訴，交給店長追蹤到結案；兩邊會互相連結。</p>
      <p class="note">${stars(x.stars)}「${esc(L.cmpCut(x.text || '（沒有留文字）', 40))}」</p>
      <div class="two"><label class="field">類別<select id="rc-cat">${Object.entries(L.CMP_CAT).map(([k, n]) => `<option value="${k}" ${k === cat ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <label class="field">嚴重程度<select id="rc-lvl">${Object.entries(L.CMP_LVL).map(([k, n]) => `<option value="${k}" ${k === x.rk.lvl ? 'selected' : ''}>${n}・${L.CMP_DUE[k] / 60} 小時內結案</option>`).join('')}</select></label></div>
      <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="revToCmp" data-id="${esc(x.id)}">登記客訴</button></div>`;
  };

  /* ================= 人員 ================= */
  // 組織圖：老闆 → 店長 → 廚房／外場（誰向誰報告、每組幾個人、全職兼職）
  function orgChart(st, D, people) {
    const node = (s) => `<div class="on${s.id === D.me.id ? ' me' : ''}" ${whyAttr('staffM', s.id)}><b>${esc(s.name)}</b><small>${esc(s.title || L.ROLE[s.role])}</small>${s.role === 'staff' ? `<span class="chip">${s.ft ? '全職' : `兼職 ≤${s.cap}h`}</span>` : ''}${s.id === D.me.id ? '<span class="chip green">我</span>' : ''}</div>`;
    const top = people.filter((s) => s.role === 'owner');
    const mid = people.filter((s) => s.role === 'manager');
    const crew = people.filter((s) => s.role === 'staff');
    const cols = ['kitchen', 'floor', 'manager', 'owner'].map((k) => [k, crew.filter((s) => s.area === k)]).filter(([, xs]) => xs.length);
    if (!crew.length && !mid.length) return '';
    const lv = (xs) => (xs.length ? `<div class="olv">${xs.map(node).join('')}</div>` : '');
    return `<section class="pn mt" id="org"><h2>組織圖<span class="r">誰向誰報告・各組幾個人</span></h2>
      <div class="org">${lv(top)}${lv(mid)}${cols.length ? `<div class="ocols" style="--n:${cols.length}">${cols.map(([k, xs]) => `<div class="ocol"><h3><button class="lnk" ${whyAttr('org', k)}>${k === 'kitchen' ? '廚房' : k === 'floor' ? '外場' : L.AREA[k]}<span class="n">${xs.length} 人・全職 ${xs.filter((s) => s.ft).length}</span></button></h3><div class="ol">${xs.map(node).join('')}</div></div>`).join('')}</div>` : ''}</div></section>`;
  }
  // 勞健保、勞退（雇主負擔）：每個人每月估多少；最低工資要調的人（live-staffing.js 的 L.insEst／L.minWageChk）
  function insPanel(st, D) {
    if (!L.insEst) return '';
    const E = L.insEst(st, D.now);
    if (!E.rows.length) return '';
    const W = L.minWageChk(st, D.now);
    const Nx = L.insNext(st, D.now);
    const n = W.next;
    const mw = W.below.length
      ? `<div class="warnbox bad"><button class="lnk" ${whyAttr('minWage', '')}><b>時薪低於最低工資 ${money(W.cur.h)}</b>：${W.below.map((x) => `${esc(x.name)} ${money(x.wage)}`).join('、')}，請按「編輯」調整</button></div>`
      : n && n.rows.length ? `<div class="warnbox"><button class="lnk" ${whyAttr('minWage', '')}><b>${L.md(n.date)} 起最低工資時薪 ${money(n.h)}</b>：${n.rows.map((x) => `${esc(x.name)} ${money(x.wage)}`).join('、')}要調，每月約多 ${money(n.extra)}（含勞健保）</button></div>` : '';
    const c = (r, k) => money(k.reduce((t, x) => t + r.ins.er[x], 0));
    return `<section class="pn mt" id="ins"><h2>勞健保、勞退（雇主負擔）<span class="r"><button class="lnk" ${whyAttr('insM', '')}>每月約 ${money(E.total)}・月薪的 ${OS.pct(E.rate, 1)}</button></span></h2>
      ${mw}
      <div class="scroll"><table><thead><tr><th>員工</th><th class="n">每週工時</th><th class="n">月薪（估）</th><th class="n">勞保＋就保</th><th class="n">職災＋墊償</th><th class="n">健保</th><th class="n">勞退</th><th class="n">合計</th></tr></thead><tbody>${E.rows.map((r) => `<tr ${whyAttr('insP', r.sid)}><td><button class="lnk" ${whyAttr('insP', r.sid)}><b>${esc(r.name)}</b></button><br><span class="note">${r.ft ? '全職' : '兼職'}${r.ins.part ? '・部分工時級距' : ''}</span></td><td class="n">${r.wkH}</td><td class="n">${money(r.monthly)}</td><td class="n">${c(r, ['li', 'ei'])}</td><td class="n">${c(r, ['occ', 'fund'])}</td><td class="n">${r.ins.nhiOn ? money(r.ins.er.nhi) : '不在店裡加保'}</td><td class="n">${money(r.ins.er.pen)}</td><td class="n"><b>${money(r.ins.total)}</b></td></tr>`).join('')}</tbody>
      <tfoot><tr ${whyAttr('insM', '')}><td colspan="2"><b>每月合計</b></td><td class="n">${money(E.pay)}</td><td class="n">${money(E.er.li + E.er.ei)}</td><td class="n">${money(E.er.occ + E.er.fund)}</td><td class="n">${money(E.er.nhi)}</td><td class="n">${money(E.er.pen)}</td><td class="n"><button class="lnk" ${whyAttr('insM', '')}><b>${money(E.total)}</b></button></td></tr></tfoot></table></div>
      ${Nx ? `<p class="note mt"><button class="lnk" ${whyAttr('insM', Nx.date)}>${+Nx.date.slice(0, 4)} 年 1 月 1 日起勞保費率、最低工資調整：同樣的時薪和工時，每月約 ${money(Nx.next.total)}（${Nx.diff >= 0 ? '多' : '少'} ${money(Math.abs(Nx.diff))}）</button></p>` : ''}
      <p class="note mt" data-nowhy><span class="ins-m">手機只列合計，點名字看勞保、健保、勞退每一項。</span>月薪照近 4 週的班估；費率、級距照勞保局、健保署 ${E.year} 年公告的分級表（職災用餐飲業的費率）。這些錢不在上面的人力成本裡，請放在財務的「固定成本」；老闆自己的勞健保不在這裡。實際以繳款單為準。</p></section>`;
  }
  V.team = function team(st, D) {
    const owner = D.rank >= 3;
    const M = D.month;
    const people = st.staff.filter((s) => s.active);
    const off = st.staff.filter((s) => !s.active);
    const weekAtt = st.att.filter((a) => a.date >= D.mon0).slice().sort((a, b) => (b.date + String(b.in).padStart(4, '0')).localeCompare(a.date + String(a.in).padStart(4, '0')));
    const editable = (s) => s.id !== D.me.id && (owner || L.RANK[s.role] < D.rank);
    return `${head(st, D, '人員', '帳號、本月工時與薪資、可上班時段、打卡', '<button class="btn sm p" data-act="staffNew">新增員工</button>')}
    ${D.forgot.length ? `<section class="pn"><h2>忘記打卡下班<span class="r">補登後薪資才會算對</span></h2><div class="list">${D.forgot.map((a) => `<div class="li"><span class="tm" ${whyAttr('attRec', a.id)}>${L.md(a.date)}</span><button class="m" ${whyAttr('attRec', a.id)}><b>${nm(st, a.sid)}</b><p>${hm(a.in)} 上班，沒有下班紀錄</p></button><select id="fx-${a.id}" aria-label="下班時間">${times(Math.ceil((a.in + 30) / 30) * 30, 23 * 60 + 30, Math.min(23 * 60 + 30, Math.ceil((a.in + 8 * 60) / 30) * 30))}</select><button class="btn sm p" data-act="fixAtt" data-id="${a.id}">補登</button></div>`).join('')}</div></section>` : ''}
    <section class="pn ${D.forgot.length ? 'mt' : ''}" id="people"><h2>人員與本月工時<span class="r"><button class="lnk" ${whyAttr('lateM', '')}>${people.length} 位・遲到 ${M.lateN} 次</button></span></h2>
      <div class="scroll"><table><thead><tr><th>姓名</th><th>角色・組別</th><th>類型</th><th class="n">時薪</th><th class="n">本月工時</th><th class="n">薪資（估）</th><th><span class="vh">編輯</span></th></tr></thead><tbody>${people.map((s) => `<tr class="${s.id === D.me.id ? 'cur' : ''}" ${whyAttr('staffM', s.id)}><td><button class="lnk" ${whyAttr('staffM', s.id)}><b>${esc(s.name)}</b></button><br><span class="note">${esc(s.title)}${s.pinTemp ? '・還沒改 PIN' : ''}</span></td><td>${L.ROLE[s.role]}・${L.AREA[s.area]}</td><td>${s.area === 'owner' ? '—' : s.ft ? '全職' : `兼職 ≤${s.cap}h`}</td><td class="n">${s.wage ? money(s.wage) : '—'}</td><td class="n">${(M.hours[s.id] || 0).toFixed(1)}</td><td class="n">${s.wage ? money((M.hours[s.id] || 0) * s.wage) : '—'}</td><td>${editable(s) ? `<button class="btn sm" data-act="staffEdit" data-id="${s.id}">編輯</button>` : s.id === D.me.id ? '<button class="btn sm" data-act="pin">改我的 PIN</button>' : ''}</td></tr>`).join('')}</tbody><tfoot><tr><td colspan="5"><b>本月人力成本（打卡）</b></td><td class="n"><button class="lnk" ${whyAttr('mLabor', '')}><b>${money(M.labor)}</b></button></td><td></td></tr></tfoot></table></div>
      <p class="note mt" data-nowhy>有薪工時：超過 4 小時扣 30 分鐘休息、超過 8.5 小時扣 1 小時；加班費、勞健保另計。${owner ? '' : '店長與老闆的帳號由老闆設定。'}</p>
      ${off.length ? `<p class="note mt" data-nowhy>已停用：${off.map((s) => esc(s.name)).join('、')}（打卡與薪資紀錄保留）</p>` : ''}</section>
    ${insPanel(st, D)}
    ${annualPanel(st, D)}
    ${orgChart(st, D, people)}
    <section class="pn mt" id="avail"><h2>可上班時段<span class="r">員工自己登記，店長也可以幫忙改</span></h2>
      <div class="scroll"><table class="sched"><thead><tr><th>員工</th>${OS.WEEK.map((w) => `<th>週${w}</th>`).join('')}</tr></thead><tbody>${L.crew(st).map((s) => `<tr><td><b>${esc(s.name)}</b></td>${OS.WEEK.map((w, d) => { const v = (st.avail[s.id] || [])[d] || 'all'; return `<td><select class="mini" data-avail="${d}" data-sid="${s.id}" aria-label="${esc(s.name)} 週${w}">${Object.entries(S.availName).map(([k, n]) => `<option value="${k}" ${v === k ? 'selected' : ''}>${n}</option>`).join('')}</select></td>`; }).join('')}</tr>`).join('')}</tbody></table></div></section>
    <section class="pn mt" id="att"><h2>本週打卡紀錄<span class="r" data-nowhy>${weekAtt.length} 筆</span></h2>
      ${weekAtt.length ? `<div class="scroll"><table><thead><tr><th>日期</th><th>員工</th><th class="n">上班</th><th class="n">下班</th><th class="n">有薪工時</th><th>狀態</th></tr></thead><tbody>${weekAtt.map((a) => { const sh = st.shifts.find((x) => x.id === a.shift); return `<tr ${whyAttr('attRec', a.id)}><td><button class="lnk" ${whyAttr('attRec', a.id)}>${L.dayLabel(a.date)}</button></td><td>${nm(st, a.sid)}</td><td class="n">${hm(a.in)}</td><td class="n">${a.out != null ? hm(a.out) : '—'}</td><td class="n">${L.attH(a, D.now).toFixed(1)}</td><td>${a.late > 5 ? `<span class="chip red">遲到 ${a.late} 分</span>` : ''}${!sh ? '<span class="chip amber">沒有排班</span>' : ''}${a.fixedBy ? '<span class="chip">補登</span>' : ''}${a.nb ? '<span class="chip amber">沒休到</span>' : ''}${a.out == null && a.date === D.now.date ? '<span class="chip green">上班中</span>' : ''}</td></tr>`; }).join('')}</tbody></table></div>` : '<p class="empty">本週還沒有打卡紀錄。</p>'}</section>`;
  };

  /* ================= 知識中心 ================= */
  V.sop = function sop(st, D) {
    const a = ui.ans;
    return `${head(st, D, '知識中心', 'SOP 問答與文件', D.mgr ? '<button class="btn sm" data-act="docNew">新增 SOP</button>' : '')}
    <section class="pn"><h2>今天想找什麼答案？</h2>
      <form class="ask" data-form="ask"><input id="q" name="q" type="search" placeholder="例如：客人說湯太鹹怎麼辦？" autocomplete="off" value="${a ? esc(a.q) : ''}"><button class="btn p" type="submit">問</button></form>
      <div class="filters mt">${S.quickAsks.map((q) => `<button data-act="qa" data-q="${esc(q)}" aria-pressed="false">${esc(q)}</button>`).join('')}</div>
      ${a ? (a.doc ? `<div class="ans"><p class="note">出自 ${esc(a.doc.id)}《${esc(a.doc.title)}》${esc(a.doc.ver)}</p><ol>${a.all.map((s) => `<li class="${a.steps.some((x) => x.i === s.i) ? 'hit' : ''}">${esc(s.s)}</li>`).join('')}</ol><p class="mt"><button class="btn sm" data-act="doc" data-id="${esc(a.doc.id)}">打開完整文件</button></p></div>` : '<div class="ans"><b>知識庫還沒有這個答案。</b><p class="note">已轉成店長任務「補充 SOP」。現在先問店長或組長。</p></div>') : ''}
    </section>
    <section class="pn mt"><h2>文件<span class="r" data-nowhy>${st.docs.length} 份</span></h2>
      <div class="docs">${st.docs.map((d) => `<button class="doc" data-act="doc" data-id="${esc(d.id)}"><div class="meta"><span class="code">${esc(d.id)}</span><span>${esc(S.docCats[d.cat] || d.cat)}</span>${d.hq ? '<span class="chip">總部</span>' : ''}${d.upd && !d.upd.ack.includes(D.me.id) ? '<span class="chip amber">新版・請閱讀</span>' : ''}</div><h3>${esc(d.title)}</h3><div class="meta">${esc(d.ver)}・${d.steps.length} 個步驟</div></button>`).join('')}</div>
      ${st.docs.some((d) => d.hq) ? '<p class="note mt">標「總部」的是總部統一的 SOP，門市不能改；店長自己寫的 SOP 可以照常新增和修改。</p>' : ''}</section>
    ${OS.hqStore ? OS.hqStore.menu(st, D) : ''}
    ${st.qa.length ? `<section class="pn mt" data-nowhy><h2>${D.mgr ? '大家最近問了什麼' : '我最近問過'}</h2><div class="list">${st.qa.slice(0, 10).map((q) => `<div class="li"><span class="tm">${L.md(q.date)}</span><div class="m"><b>${esc(q.q)}</b><p>${nm(st, q.who)}・${q.doc ? `找到 ${esc(q.doc)}` : '<span class="dn">查不到 → 補充 SOP</span>'}</p></div></div>`).join('')}</div></section>` : ''}`;
  };

  /* ================= 設定 ================= */
  V.settings = function settings(st, D) {
    const s = st.store;
    const owner = D.rank >= 3;
    const tasks = st.tasks.filter((t) => !t.date).slice().sort((a, b) => a.due - b.due);
    return `${head(st, D, '設定', '門市、每日任務、備份')}
    <div class="g g2">
      <section class="pn"><h2>門市</h2>
        <label class="field">門市名稱<input id="set-name" maxlength="24" value="${esc(s.name)}"></label>
        <div class="two"><label class="field">每日營收目標（元）<input id="set-target" type="number" min="0" value="${s.target}"></label><label class="field">平常一天幾單<input id="set-base" type="number" min="0" value="${s.base}"></label></div>
        <label class="field">每人每小時可處理幾單（算需要人數）<input id="set-cap" type="number" min="3" max="40" step="1" value="${s.capacity}"></label>
        <div class="mt"><button class="btn p" data-act="settings">儲存</button></div>
        <p class="note mt" data-nowhy>「平常一天幾單」只在還沒有日結資料時用；有了日結之後，預估會改用近 4 週同星期的平均。</p></section>
      <section class="pn"><h2>資料<span class="r">${esc(OS.lapp ? OS.lapp.where() : '')}</span></h2>
        ${st.demo ? '<p class="note">試用模式：範例資料只存在這台裝置，不會影響正式資料。要從頭再來，按上方試用列的「重設」。</p><div class="mt" style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-act="export">下載範例資料</button><button class="btn" data-act="demoExit">離開試用</button></div>'
    : `<p class="note">${OS.lapp && OS.lapp.mode === 'server' ? '資料存在伺服器，全店的手機看到的是同一份。' : '單機模式：資料只存在這台裝置的瀏覽器。要讓全店手機共用，請部署到伺服器（見說明文件）。'}</p>
        <div class="mt" style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-act="export">下載備份</button>${owner ? '<label class="btn">還原備份<input type="file" id="restore" accept="application/json" hidden></label>' : ''}<a class="btn" href="?demo=1">開啟試用模式（範例店）</a></div>
        ${owner ? '<p class="mt"><button class="btn" data-act="wipe">清除全部資料、重新開始</button></p>' : ''}`}</section>
    </div>
    ${OS.hq ? OS.hq.modeCard(st, D, OS.lapp && OS.lapp.chain, !!st.demo || !!(OS.lapp && OS.lapp.mode === 'demo')) : ''}
    <section class="pn mt"><h2>每日任務<span class="r"><button class="btn sm p" data-act="taskNew">新增任務</button></span></h2>
      <div class="list">${tasks.map((t) => `<div class="li"><span class="tm" ${whyAttr('task', t.id)}>${hm(t.due)}</span><button class="m" ${whyAttr('task', t.id)}><b>${esc(t.title)}</b><p>${S.areas[t.area] || '全員'}${t.sop ? `・${esc(t.sop)}` : ''}</p></button><button class="btn sm" data-act="taskEdit" data-id="${t.id}">編輯</button></div>`).join('') || '<p class="empty">還沒有每日任務。</p>'}</div></section>`;
  };

  /* ================= 對話框 ================= */
  // 備選人力：能接這個班的人（勞基法、可上班時段、請假都過了），分數高的在前；第一位備選、第二位備用
  const BK_TAG = ['備選', '備用', '第三位', '第四位'];
  const whyNo = (st, list) => {
    const g = {};
    list.forEach((b) => { g[b.why] = (g[b.why] || 0) + 1; });
    return Object.entries(g).sort((a, b) => b[1] - a[1]).map(([w, n]) => `${n} 位${w}`).join('、');
  };
  V.backupList = (st, D, sh, act) => {
    const bk = L.backups(st, D.now, D.me.id, sh);
    const btn = act || ((b) => `<button class="btn sm" data-act="shiftTo" data-id="${sh.id}" data-to="${b.sid}">改給這位</button>`);
    return `<h3 class="mt" style="font-size:15px">備選人力<span class="note">　能接這個班的人</span></h3>
      ${bk.ok.length ? `<div class="list">${bk.ok.slice(0, 4).map((b, i) => `<div class="li"><span class="chip ${i ? '' : 'green'}">${BK_TAG[i]}</span><button class="m" ${whyAttr('bk', `${sh.id || ''}|${b.sid}|${sh.date}|${sh.s}|${sh.e}|${sh.sid || ''}`)}><b>${nm(st, b.sid)}</b><p>${b.score} 分・適合度 ${Math.round(b.fit * 100)}・這週還可以 ${b.left} 小時${b.same ? '・同組別' : ''}</p></button>${btn(b)}</div>`).join('')}</div>` : '<p class="empty">沒有人能接這個班。</p>'}
      ${bk.blocked.length ? `<p class="note"><button class="lnk" ${whyAttr('bk', `${sh.id || ''}||${sh.date}|${sh.s}|${sh.e}|${sh.sid || ''}`)}>不能接的：${whyNo(st, bk.blocked)}</button></p>` : ''}`;
  };
  V.shiftModal = function shiftModal(st, D, a) {
    const sh = a.id ? st.shifts.find((x) => x.id === a.id) : null;
    const sid = sh ? sh.sid : a.sid;
    const date = sh ? sh.date : a.date;
    const s = L.staffOf(st, sid);
    const d = L.dowOf(date);
    const av = L.avOn(st, sid, date);
    const span = OS.availSpan(av);
    const s0 = sh ? sh.s : span ? span[0] : av === 'am' ? 10 * 60 + 30 : 17 * 60;
    const e0 = sh ? sh.e : span ? Math.min(span[1], span[0] + 8 * 60) : av === 'am' ? 14 * 60 + 30 : 21 * 60;
    const p = D.v.shifts.find((x) => x.id === (sh && sh.id));
    const iss = p ? Sch.law(D.v, p.w).issues.filter((i) => i.id === sh.id) : [];
    const lv = st.leaves.find((l) => l.sid === sid && l.date === date && l.st === 'pending');
    const live = sh && L.backups && (sh.date > D.now.date || (sh.date === D.now.date && sh.s > D.now.min));
    return `<h2>${sh ? '調整班別' : '加班'}：${esc(s.name)}</h2><p class="note">${L.dayLabel(date)}・時薪 ${money(s.wage)}・可上班：${OS.availLabel(av)}${sh && sh.draft ? '・草稿' : ''}</p>
      ${iss.map((i) => `<p class="warnbox ${i.lvl}">${esc(i.rule)}：${esc(i.text)}</p>`).join('')}${lv ? `<p class="warnbox">這天有待核准的請假${lv.why ? `（${esc(lv.why)}）` : ''}</p>` : ''}
      <div class="two"><label class="field">上班<select id="sh-s">${times(7 * 60, 22 * 60, s0)}</select></label><label class="field">下班<select id="sh-e">${times(8 * 60, 23 * 60 + 30, e0)}</select></label></div>
      <div class="filters mt">${S.templates.map((t) => `<button data-act="tpl" data-s="${t.s}" data-e="${t.e}" aria-pressed="false">${t.k} ${hm(t.s)}–${hm(t.e)}</button>`).join('')}</div>
      <p class="note">存檔時會做勞基法檢查；${sh && !sh.draft ? '已發布的班修改後會通知當事人。' : '草稿發布前員工看不到。'}</p>
      ${live && !sh.draft && L.openCall ? `<p class="mt"><button class="btn sm p" data-act="callShift" data-id="${sh.id}">${esc(s.name)}臨時不能來：問備用名單</button><span class="note">　同時問能接的人，先回的人接手</span></p>` : ''}
      ${live ? V.backupList(st, D, sh) : ''}
      <div class="acts">${sh ? `<button class="btn" data-act="shiftDel" data-id="${sh.id}">刪除這個班</button>` : ''}<button class="btn" data-act="close">取消</button><button class="btn p" data-act="shiftSave" data-id="${sh ? sh.id : ''}" data-sid="${sid}" data-date="${date}">存檔</button></div>`;
  };
  V.swapModal = function swapModal(st, D, id) {
    const sh = st.shifts.find((x) => x.id === id);
    const d = L.dowOf(sh.date);
    // 時間重疊、當天請假、勞基法不過的同事也列出來，但選不了，寫原因（店長核准時會再檢查一次）
    const all = L.crew(st).filter((s) => s.id !== sh.sid && s.area !== 'manager')
      .map((s) => ({ s, why: L.canTake ? L.canTake(st, D.now, D.me.id, sh, s.id, { anyTime: true }) : '' }));
    const mates = all.filter((x) => !x.why).concat(all.filter((x) => x.why));
    const okN = mates.filter((x) => !x.why).length;
    return `<h2>申請換班</h2><p class="note">${L.dayLabel(sh.date)} ${hm(sh.s)}–${hm(sh.e)}・依 HR-01，先找好代班同事</p>
      <label class="field">代班同事<select id="sw-to">${okN ? '' : '<option value="" selected disabled>沒有同事能代這個班</option>'}${mates.map(({ s, why }) => `<option value="${s.id}"${why ? ' disabled' : ''}>${esc(s.name)}（${esc(s.title)}・${why ? `不能接：${esc(why)}` : S.availName[(st.avail[s.id] || [])[d] || 'all']}）</option>`).join('')}</select></label>
      <p class="note">${okN ? '時間重疊、當天請假、超過勞基法工時的同事不能代，選不了。' : `目前沒有同事能代這個班，請直接找店長：${mates.map(({ s, why }) => `${esc(s.name)}${esc(why)}`).join('、')}。`}</p>
      <label class="field">原因<input id="sw-why" maxlength="40" placeholder="例如：學校考試"></label>
      <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="swapSend" data-id="${id}" ${okN ? '' : 'disabled'}>送出申請</button></div>`;
  };
  V.staffModal = function staffModal(st, D, id, pre) {
    const h = pre && L.HIRE ? L.HIRE.find((x) => x.k === pre.k) : null; // 新增人力試算 → 新增並套用
    const s = id ? L.staffOf(st, id) : h ? { name: '', title: h.name.split('・')[0], role: 'staff', area: h.area, wage: L.hireWage(st, D.now.date), ft: false, cap: h.cap } : { name: '', title: '', role: 'staff', area: 'floor', wage: L.hireWage(st, D.now.date), ft: false, cap: 24 };
    const mw = OS.minWage(D.now.date);
    const mwN = L.minWageChk(st, D.now).next;
    const hs = h ? L.hireSim(st, D.now, D.me.id, pre.w).list.find((x) => x.k === h.k) : null;
    const owner = D.rank >= 3;
    const roles = owner ? ['staff', 'manager', 'owner'] : ['staff'];
    return `<h2>${id ? '編輯' : '新增'}人員</h2>
      <div class="two"><label class="field">姓名<input id="sf-name" maxlength="12" value="${esc(s.name)}"></label><label class="field">職稱<input id="sf-title" maxlength="10" value="${esc(s.title)}" placeholder="例如：外場兼職"></label></div>
      <div class="two"><label class="field">角色<select id="sf-role">${roles.map((r) => `<option value="${r}" ${s.role === r ? 'selected' : ''}>${L.ROLE[r]}</option>`).join('')}</select></label><label class="field">組別<select id="sf-area">${['floor', 'kitchen', 'manager'].map((k) => `<option value="${k}" ${s.area === k ? 'selected' : ''}>${L.AREA[k]}</option>`).join('')}</select></label></div>
      <div class="two"><label class="field">時薪（元）<input id="sf-wage" type="number" min="0" value="${s.wage}" aria-describedby="sf-mw"><span class="note" id="sf-mw" data-nowhy>最低工資時薪 ${mw.h} 元${mwN ? `；${L.md(mwN.date)} 起 ${mwN.h} 元` : ''}</span></label><label class="field">類型<select id="sf-ft"><option value="1" ${s.ft ? 'selected' : ''}>全職（每週 40 小時）</option><option value="0" ${s.ft ? '' : 'selected'}>兼職</option></select></label></div>
      <label class="field">兼職每週最多幾小時<input id="sf-cap" type="number" min="0" max="60" value="${s.cap || 24}"></label>
      <label class="field">${id ? '重設 PIN（不改就留空）' : '登入 PIN（4–8 位數字）'}<input id="sf-pin" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password" placeholder="${id ? '留空＝不改' : '例如 2580'}"></label>
      <label class="field">信箱（選填：發布班表時寄給本人）<input id="sf-email" type="email" maxlength="120" autocomplete="off" value="${esc(s.email || '')}" placeholder="例如 name@example.com"></label>
      ${s.role !== 'owner' ? `<label class="field">到職日（算年資、特休）<input id="sf-hire" type="date" max="${L.addDays(D.now.date, 60)}" value="${esc(s.hire || (id ? '' : D.now.date))}"></label>
      <details class="mt sflaw"${id && L.staffLaw && (L.staffLaw(st, D.now, id) || { items: [] }).items.length ? ' open' : ''}><summary>法定資料（勞工名卡、健康檢查、加保、薪資扣繳）</summary>
        <div class="two"><label class="field">出生日期<input id="sf-birth" type="date" max="${L.addDays(D.now.date, -365 * 13)}" value="${esc(s.birth || '')}"></label><label class="field">加保日（勞保、就保、職災）<input id="sf-insIn" type="date" value="${esc(s.insIn || '')}"></label></div>
        <div class="two"><label class="field">食品從業人員健康檢查日<input id="sf-hc" type="date" max="${D.now.date}" value="${esc(s.hc || '')}"></label><label class="field">勞工一般體格（健康）檢查日<input id="sf-pe" type="date" max="${D.now.date}" value="${esc(s.pe || '')}"></label></div>
        <div class="two"><label class="field" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" id="sf-cert"${s.cert ? ' checked' : ''}> 有中餐烹調技術士證</label><label class="field" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" id="sf-guard"${s.guard ? ' checked' : ''}> 未滿 18 歲：已收法定代理人同意書、年齡證明</label></div>
        <div class="three"><label class="field">月薪（全職，選填）<input id="sf-salary" type="number" min="0" value="${s.salary || ''}" placeholder="不填＝照時薪"></label><label class="field">健保眷屬人數<input id="sf-dep" type="number" min="0" max="3" value="${s.dep || 0}"></label><label class="field">勞退自提 %<input id="sf-pen6" type="number" min="0" max="6" value="${s.pen6 || 0}"></label></div>
        <p class="note" data-nowhy>只有老闆、店長和本人看得到。健康檢查：新進要先合格才能上工，之後每年一次；勞保、就保、職災保險要在到職當天加保（健保 3 天、勞退 7 天內）。月薪的人工資清冊用月薪算，每小時工資＝月薪 ÷ 240。</p>
      </details>` : ''}
      ${hs ? `<p class="warnbox info"><button class="lnk" ${whyAttr('hire', `${h.k}|${pre.w}`)}>存檔後照「${esc(h.name)}」設定可上班時段，一鍵配對${pre.w ? '下週' : '本週'}的缺口：試算可以排 ${hs.n} 個班、${hs.hrs} 小時，缺的人時少 ${hs.gain}</button></p>` : ''}
      <p class="note">${owner ? '' : '店長只能新增或修改員工。'}PIN 交給本人，第一次登入會請本人改成自己的。</p>
      <div class="acts">${id ? `<button class="btn" data-act="staffOff" data-id="${id}">停用</button>` : ''}<button class="btn" data-act="close">取消</button><button class="btn p" data-act="staffSave" data-id="${id || ''}"${h ? ` data-apply="${h.k}" data-w="${pre.w}"` : ''}>${h ? '新增並套用' : '存檔'}</button></div>`;
  };
  V.ingModal = function ingModal(st, D, id) {
    const i = id ? st.ing.find((x) => x.id === id) : { name: '', unit: 'kg', stock: '', safety: '', par: '', cost: '', sup: '', lead: 240, step: 1 };
    return `<h2>${id ? '編輯' : '新增'}食材</h2>
      <div class="two"><label class="field">名稱<input id="ig-name" maxlength="16" value="${esc(i.name)}"></label><label class="field">單位<input id="ig-unit" maxlength="4" value="${esc(i.unit)}" placeholder="kg、包、顆"></label></div>
      <div class="three"><label class="field">安全量<input id="ig-safety" type="number" min="0" step="any" value="${i.safety}"></label><label class="field">標準量<input id="ig-par" type="number" min="0" step="any" value="${i.par}"></label><label class="field">叫貨單位<input id="ig-step" type="number" min="0.1" step="any" value="${i.step}"></label></div>
      <div class="three"><label class="field">單價（元）<input id="ig-cost" type="number" min="0" step="any" value="${i.cost}"></label><label class="field">供應商<input id="ig-sup" maxlength="16" value="${esc(i.sup)}"></label><label class="field">到貨要幾分鐘<input id="ig-lead" type="number" min="0" value="${i.lead}"></label></div>
      ${id ? '' : '<label class="field">目前庫存<input id="ig-stock" type="number" min="0" step="any" placeholder="0"></label>'}
      <div class="three"><label class="field">肉品（要標原產地）<select id="ig-meat"><option value="">不是豬肉、牛肉</option>${Object.entries(L.MEAT || {}).map(([k, n]) => `<option value="${k}" ${i.meat === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label><label class="field">原產地（屠宰國）<input id="ig-orig" maxlength="20" value="${esc(i.orig || '')}" placeholder="例如：台灣、澳洲"></label><label class="field">基因改造原料<select id="ig-gmo"><option value="">不是黃豆、玉米製品</option><option value="n" ${i.gmo === 'n' ? 'selected' : ''}>非基改</option><option value="y" ${i.gmo === 'y' ? 'selected' : ''}>基改</option></select></label></div>
      <p class="note">低於安全量會提醒；叫貨建議會補到標準量。之後的庫存請用「盤點」更新。豬肉、牛肉要在菜單或店內明顯處標示原產地；用基因改造黃豆、玉米做的要標示（食品安全衛生管理法第 22、25 條），法規頁會整理出要貼的文字。</p>
      <div class="acts">${id ? `<button class="btn" data-act="ingDel" data-id="${id}">刪除</button>` : ''}<button class="btn" data-act="close">取消</button><button class="btn p" data-act="ingSave" data-id="${id || ''}">存檔</button></div>`;
  };
  V.orderModal = function orderModal(st, D, id) {
    const i = D.inv.find((x) => x.id === id);
    return `<h2>叫貨：${esc(i.name)}</h2><p class="note">${esc(i.sup)}・${money(i.cost)}/${esc(i.unit)}・目前 ${qty(Math.max(0, i.stock), i.unit)}${i.inQty ? `，在途 ${qty(i.inQty, i.unit)}` : ''}・標準量 ${qty(i.par, i.unit)}</p>
      <label class="field">數量（${esc(i.unit)}）<input id="po-qty" type="number" min="0" step="any" value="${i.sug || i.step}"></label>
      <p class="note">送出後通知廚房，到貨時在「等待驗收」按驗收入庫。</p>
      <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="orderSend" data-id="${id}">送出叫貨</button></div>`;
  };
  V.receiveModal = function receiveModal(st, D, id) {
    const p = st.pos.find((x) => x.id === id);
    const i = st.ing.find((x) => x.id === p.iid);
    return `<h2>驗收 ${esc(p.id)}</h2><p class="note">${esc(i.name)}・叫了 ${qty(p.qty, i.unit)}・${esc(p.sup)}</p>
      <label class="field">實際到貨（${esc(i.unit)}）<input id="rc-qty" type="number" min="0" step="any" value="${p.qty}"></label>
      <p class="note">數量不符會通知店長。冷藏品請同時量溫度（OPS-01）。</p>
      <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="receiveOk" data-id="${id}">驗收入庫</button></div>`;
  };
  V.taskModal = function taskModal(st, D, id) {
    const t = id ? st.tasks.find((x) => x.id === id) : { title: '', due: 15 * 60, area: 'all', sop: '' };
    return `<h2>${id ? '編輯' : '新增'}任務</h2>
      <label class="field">要做什麼<input id="tk-title" maxlength="40" value="${esc(t.title)}" placeholder="例如：冷藏溫度記錄"></label>
      <div class="three"><label class="field">幾點前<select id="tk-due">${times(8 * 60, 23 * 60 + 30, Math.round(t.due / 30) * 30)}</select></label><label class="field">誰做<select id="tk-area">${['all', 'kitchen', 'floor', 'manager'].map((k) => `<option value="${k}" ${t.area === k ? 'selected' : ''}>${S.areas[k]}</option>`).join('')}</select></label><label class="field">對應 SOP<select id="tk-sop"><option value="">—</option>${st.docs.map((d) => `<option value="${esc(d.id)}" ${t.sop === d.id ? 'selected' : ''}>${esc(d.id)} ${esc(d.title)}</option>`).join('')}</select></label></div>
      ${id ? '' : '<label class="field" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" id="tk-today"> 只有今天（不勾＝每天）</label>'}
      <div class="acts">${id ? `<button class="btn" data-act="taskDel" data-id="${id}">刪除</button>` : ''}<button class="btn" data-act="close">取消</button><button class="btn p" data-act="taskSave" data-id="${id || ''}">存檔</button></div>`;
  };
  V.docModal = function docModal(st, D, id, edit) {
    const d = id ? st.docs.find((x) => x.id === id) : { cat: 'SOP', title: '', steps: [], kw: [] };
    if (!d) return '<h2>找不到文件</h2><div class="acts"><button class="btn" data-act="close">關閉</button></div>';
    if (!edit) {
      const ts = D.tasks.filter((t) => t.sop === id);
      const unread = d.upd && !d.upd.ack.includes(D.me.id);
      return `<h2>${esc(d.title)}</h2><p class="note">${esc(d.id)}・${esc(S.docCats[d.cat] || d.cat)}・${esc(d.ver)}${d.hq ? '・總部統一' : ''}</p>${d.upd ? `<p class="note">總部 ${L.md(d.upd.date)} 更新：${esc(d.upd.chg)}</p>` : ''}<ol class="mt">${d.steps.map((s) => `<li style="margin:6px 0">${esc(s)}</li>`).join('')}</ol>${ts.length ? `<h3 class="mt" style="font-size:15px">今天用到這份文件的任務</h3><div class="list">${ts.map((t) => `<div class="li"><span class="tm">${hm(t.due)}</span><div class="m"><b>${esc(t.title)}</b><p>${t.done ? `已完成・${nm(st, t.done.by)}` : t.overdue ? '逾時' : '待辦'}</p></div></div>`).join('')}</div>` : ''}<div class="acts">${D.mgr && !d.hq ? `<button class="btn" data-act="docEdit" data-id="${esc(d.id)}">編輯</button>` : ''}${unread ? `<button class="btn" data-act="close">關閉</button><button class="btn p" data-act="docAck" data-id="${esc(d.id)}">看完了，已讀</button>` : '<button class="btn p" data-act="close">關閉</button>'}</div>`;
    }
    return `<h2>${id ? `編輯 ${esc(d.id)}` : '新增 SOP'}</h2>
      <div class="two"><label class="field">標題<input id="dc-title" maxlength="30" value="${esc(d.title)}"></label><label class="field">分類<select id="dc-cat">${Object.entries(S.docCats).map(([k, n]) => `<option value="${k}" ${d.cat === k ? 'selected' : ''}>${k} ${n}</option>`).join('')}</select></label></div>
      <label class="field">步驟（一行一個）<textarea id="dc-steps" rows="7">${esc(d.steps.join('\n'))}</textarea></label>
      <label class="field">關鍵字（用逗號分開，問答會用）<input id="dc-kw" value="${esc((d.kw || []).filter((k) => k !== d.title).join('、'))}"></label>
      <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="docSave" data-id="${id ? esc(id) : ''}">存檔並通知</button></div>`;
  };
  V.noteModal = () => `<h2>發布公告</h2><label class="field">標題<input id="nt-title" maxlength="30" placeholder="例如：週末加推酸辣湯餃"></label><label class="field">內容<textarea id="nt-body" rows="4" maxlength="300"></textarea></label><p class="note">發布後通知全店，並看得到誰已讀。</p><div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="noteSend">發布</button></div>`;
  V.pinModal = (st, D, forced, act = 'pinSave') => `<h2>${forced ? '請設定你自己的 PIN' : '更改我的 PIN'}</h2><p class="note">${forced ? `現在用的是${act === 'hqPinSave' ? '總部給的臨時' : '別人給的預設'} PIN，改成只有你知道的 4–8 位數字。` : '改了之後，其他裝置需要重新登入。'}</p>
    <div class="two"><label class="field">新 PIN<input id="pn-1" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password"></label><label class="field">再輸入一次<input id="pn-2" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password"></label></div>
    <div class="acts"><button class="btn" data-act="close">${forced ? '下次再說' : '取消'}</button><button class="btn p" data-act="${act}">儲存</button></div>`;
  V.inbox = (st, D) => `<h2>通知<span class="r">${D.mgr ? '<button class="btn sm" data-act="noteNew">發布公告</button>' : ''}</span></h2>
    ${st.notes.length ? `<h3 class="mt" style="font-size:15px">公告</h3><div class="list">${st.notes.slice(0, 5).map((n) => { const read = n.read.includes(D.me.id); return `<div class="li"><span class="chip ${read ? '' : 'red'}">${read ? '已讀' : '新'}</span><div class="m"><b>${esc(n.title)}</b><p>${esc(n.body)}</p><p>${L.md(n.date)}・${nm(st, n.by)}${D.mgr ? `・${n.read.length}/${L.active(st).length} 人已讀` : ''}</p></div>${read ? '' : `<button class="btn sm" data-act="readNote" data-id="${n.id}">已讀</button>`}</div>`; }).join('')}</div><h3 class="mt" style="font-size:15px">訊息</h3>` : ''}<div class="list">${D.msgs.filter((m) => !(st.notes.length && /^【(總部)?公告】/.test(m.text))).slice(0, 60).map((m) => `<div class="msg"><div class="h"><span class="to">給 ${esc(({ all: '全體', manager: '店長', owner: '老闆', kitchen: '廚房組', floor: '外場組' })[m.to] || (m.to === D.me.id ? '你' : (L.staffOf(st, m.to) || { name: '' }).name))}</span><span class="tm">${L.md(m.date)} ${hm(m.t)}</span></div><p>${esc(m.text)}</p></div>`).join('') || '<p class="empty">目前沒有通知。</p>'}</div>
    ${D.mgr && st.log.length ? `<h3 class="mt" style="font-size:15px">操作紀錄</h3><div>${st.log.slice(0, 40).map((l) => `<div class="lg"><div class="h"><span class="tm">${L.md(l.date)} ${hm(l.t)}</span><b>${esc(l.text)}</b></div>${l.chain.length ? `<ol>${l.chain.map((c) => `<li>${esc(c)}</li>`).join('')}</ol>` : ''}</div>`).join('')}</div>` : ''}
    <div class="acts"><button class="btn p" data-act="close">關閉</button></div>`;

  /* ================= 數字說明（點任何數字） ================= */
  const chip = (r) => `<button class="lk" ${whyAttr(r.k, r.a)}><span>${esc(r.label)}</span>${r.value ? `<b>${esc(r.value)}</b>` : ''}</button>`;
  // path＝一路點過來的數字（標題），最上面顯示成「說明路徑」，點任何一個回到那裡
  const crumbs = (path) => (path && path.length ? `<nav class="crumbs" aria-label="說明路徑">${path.map((t, i) => `<button data-act="whyJump" data-i="${i}">${esc(t)}</button><span aria-hidden="true">›</span>`).join('')}<b aria-current="page">這裡</b></nav>` : '');
  V.crumbs = crumbs;
  V.why = (st, D, n, path, home) => `<div class="why">
    ${crumbs(path)}<p class="note">數字說明</p><h2>${esc(n.title)}</h2><p class="whyv">${esc(n.value)}</p>
    <h3>怎麼算</h3><ol class="calc">${n.calc.map((x, i) => `<li style="--i:${i}">${esc(x)}</li>`).join('')}</ol>
    ${n.why.length ? `<h3>為什麼／代表什麼</h3><ul class="reason">${n.why.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    <div class="links">
      <div><h3>從這些數字來</h3>${n.from.length ? `<div class="lks">${n.from.map(chip).join('')}</div>` : '<p class="note">這是輸入的資料（打卡、日結、盤點、設定），不是算出來的。</p>'}</div>
      <div><h3>會影響這些數字</h3>${n.to.length ? `<div class="lks">${n.to.map(chip).join('')}</div>` : '<p class="note">這是最後的結果。</p>'}</div>
    </div>
    <div class="acts">${path && path.length ? '<button class="btn" data-act="whyBack">‹ 上一個</button>' : home ? `<button class="btn" data-act="whyHome">‹ ${esc(home)}</button>` : ''}${n.todo.map((t) => (t.act ? `<button class="btn p" data-act="${esc(t.act)}" data-id="${esc(t.id)}">${esc(t.text)}</button>` : `<button class="btn p" data-act="go" data-v="${esc(t.view)}">${esc(t.text)}</button>`)).join('')}<button class="btn" data-act="close">關閉</button></div></div>`;

  /* ================= 數字地圖 ================= */
  V.mapSection = function mapSection(st, D) {
    const rows = L.map(st, D);
    const arrow = '<svg class="arr" viewBox="0 0 18 18" aria-hidden="true"><path d="M3 9h11M10 5l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    return `<section class="pn mt map"><h2>數字地圖<span class="r">點任何數字看怎麼算、從哪來、影響什麼・紅框＝要注意</span></h2>
    ${rows.map((r) => `<h3 title="${esc(r.note)}">${esc(r.title)}</h3>
      <div class="chain">${r.nodes.map((x) => `<button class="node${x.bad ? ' bad' : ''}" ${whyAttr(x.k, x.a)}><small>${esc(x.label)}</small><b>${esc(x.value || '—')}</b></button>`).join(arrow)}</div>`).join('')}</section>`;
  };
  V.countModal = (st, D) => {
    const est = D.inv.some((i) => i.est != null);
    return `<h2>盤點<span class="r note">只填有盤的項目</span></h2>
    ${V.sayBlock ? V.sayBlock() : ''}
    ${est ? '<p class="note">「預估剩」＝帳上 − 平常一天的用量。可以先一鍵帶入，再把實際不一樣的改掉。</p><p class="mt"><button class="btn sm" data-act="countFill">帶入預估剩量</button></p>' : ''}
    <div class="scroll mt"><table><thead><tr><th>食材</th><th class="n">帳上</th>${est ? '<th class="n">預估剩</th>' : ''}<th class="n">實盤</th></tr></thead><tbody>${D.inv.map((i) => `<tr><td>${esc(i.name)}</td><td class="n">${qty(Math.max(0, i.stock), i.unit)}</td>${est ? `<td class="n">${i.est != null ? qty(i.est, i.unit) : '—'}</td>` : ''}<td class="n"><input class="num" type="number" inputmode="decimal" step="any" min="0" data-count="${i.id}" ${i.est != null ? `data-est="${i.est}"` : ''} placeholder="${i.est != null ? i.est : '—'}" aria-label="${esc(i.name)} 實盤（${esc(i.unit)}）"> ${esc(i.unit)}</td></tr>`).join('')}</tbody></table></div>
    <p class="note mt">用量比平均多 25% 以上會提醒店長；低於安全量會更新叫貨建議。</p>
    <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="count">送出盤點</button></div>`;
  };
  // 打烊流程用的日結（和「報表」頁的日結同一個動作）
  V.closeModal = (st, D) => {
    const cur = st.sales[D.now.date];
    const fill = !cur && st.demo && st.demo.fill ? st.demo.fill[D.now.date] : null;
    const v = cur ? { rev: cur.rev, orders: cur.orders, dine: cur.ch[0], take: cur.ch[1], deliv: cur.ch[2], note: cur.note } : fill || {};
    const f = (id, label, x, ph) => `<label class="field">${label}<input id="cm-${id}" type="number" inputmode="numeric" min="0" value="${x == null || x === 0 ? '' : x}" placeholder="${ph}"></label>`;
    return `<h2>日結：${L.dayLabel(D.now.date)}</h2><p class="note">照抄 POS 日結表。今天預估 ${D.fc.n} 單${fill ? '・試用模式先帶入範例數字，可以直接送出' : ''}。</p>
      <div class="two">${f('rev', '營收（元）', v.rev, '例如 48200')}${f('orders', '單數', v.orders, `例如 ${D.fc.n}`)}</div>
      <div class="three">${f('dine', '內用（元）', v.dine, '選填')}${f('take', '外帶（元）', v.take, '選填')}${f('deliv', '外送（元）', v.deliv, '選填')}</div>
      <label class="field">備註<input id="cm-note" maxlength="80" value="${esc(v.note || '')}" placeholder="例如：下雨、附近有活動"></label>
      <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="closeSend">${cur ? '更新日結' : '完成日結'}</button></div>`;
  };
  // 照建議叫貨：每項補到標準量（已扣在途），勾選後一次送出
  V.orderAllModal = (st, D, ids) => {
    const list = D.inv.filter((i) => i.sug > 0);
    if (!list.length) return '<h2>照建議叫貨</h2><p class="note">每項都已經在標準量（含在途），現在不用叫貨。</p><div class="acts"><button class="btn p" data-act="close">關閉</button></div>';
    const pick = ids ? String(ids).split(',') : null;
    const on = (i) => !pick || pick.includes(i.id);
    const eta = (i) => { const e = D.now.min + (i.lead || 0); return e < 24 * 60 ? `${hm(e)} 到` : '明天到'; };
    return `<h2>照建議叫貨<span class="r note">每項補到標準量（已扣在途）</span></h2>
      <div class="scroll"><table><thead><tr><th><span class="vh">要叫</span></th><th>食材</th><th class="n">現有</th><th class="n">叫</th><th class="n">金額</th><th>供應商</th></tr></thead><tbody>${list.map((i) => `<tr><td><input type="checkbox" data-oa="${i.id}" data-cost="${i.sug * i.cost}" ${on(i) ? 'checked' : ''} aria-label="叫 ${esc(i.name)}"></td><td>${esc(i.name)}${i.status === 'low' || i.status === 'out' ? ' <span class="chip red">低</span>' : ''}</td><td class="n">${qty(Math.max(0, i.stock), i.unit)}${i.inQty ? `<br><span class="note">在途 ${qty(i.inQty, i.unit)}</span>` : ''}</td><td class="n">${qty(i.sug, i.unit)}</td><td class="n">${money(i.sug * i.cost)}</td><td>${esc(i.sup)}<br><span class="note">${eta(i)}</span></td></tr>`).join('')}</tbody></table></div>
      <p class="note mt">勾選的一次送出（每項一張叫貨單），並通知廚房驗收。合計 <b id="oa-sum">${money(list.filter(on).reduce((n, i) => n + i.sug * i.cost, 0))}</b></p>
      <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="orderAllSend">送出叫貨</button></div>`;
  };
})();
