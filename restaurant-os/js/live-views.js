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
  // 時間選項（營業日的分鐘）：過了午夜的寫「隔天 01:00」
  const times = (from, to, sel) => { let h = ''; for (let m = from; m <= to; m += 30) h += `<option value="${m}" ${m === sel ? 'selected' : ''}>${OS.hmd(m)}</option>`; return h; };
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

  // 拆出去的畫面檔（live-views-sched.js 排班、live-views-biz.js 庫存報表財務建議客訴評論）共用的小工具
  OS.lvKit = { ui, esc, nm, whyAttr, kpi, sopBtn, times, head, alertList };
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
    ${D.forgot.length ? `<section class="pn"><h2>忘記打卡下班<span class="r">補登後薪資才會算對</span></h2><div class="list">${D.forgot.map((a) => `<div class="li"><span class="tm" ${whyAttr('attRec', a.id)}>${L.md(a.date)}</span><button class="m" ${whyAttr('attRec', a.id)}><b>${nm(st, a.sid)}</b><p>${hm(a.in)} 上班，沒有下班紀錄</p></button><select id="fx-${a.id}" aria-label="下班時間">${times(Math.ceil((a.in + 30) / 30) * 30, 1440 + L.CUT, Math.min(1440 + L.CUT, Math.ceil((a.in + 8 * 60) / 30) * 30))}</select><button class="btn sm p" data-act="fixAtt" data-id="${a.id}">補登</button></div>`).join('')}</div></section>` : ''}
    <section class="pn ${D.forgot.length ? 'mt' : ''}" id="people"><h2>人員與本月工時<span class="r"><button class="lnk" ${whyAttr('lateM', '')}>${people.length} 位・遲到 ${M.lateN} 次</button></span></h2>
      <div class="scroll"><table><thead><tr><th>姓名</th><th>角色・組別</th><th>類型</th><th class="n">時薪</th><th class="n">本月工時</th><th class="n">薪資（估）</th><th><span class="vh">編輯</span></th></tr></thead><tbody>${people.map((s) => `<tr class="${s.id === D.me.id ? 'cur' : ''}" ${whyAttr('staffM', s.id)}><td><button class="lnk" ${whyAttr('staffM', s.id)}><b>${esc(s.name)}</b></button><br><span class="note">${esc(s.title)}${s.pinTemp ? '・還沒改 PIN' : ''}</span></td><td>${L.ROLE[s.role]}・${L.AREA[s.area]}</td><td>${s.area === 'owner' ? '—' : s.ft ? '全職' : `兼職 ≤${s.cap}h`}</td><td class="n">${s.wage ? money(s.wage) : '—'}</td><td class="n">${(M.hours[s.id] || 0).toFixed(1)}</td><td class="n">${s.wage ? money((M.hours[s.id] || 0) * s.wage) : '—'}</td><td>${editable(s) ? `<button class="btn sm" data-act="staffEdit" data-id="${s.id}">編輯</button>` : s.id === D.me.id ? '<button class="btn sm" data-act="pin">改我的 PIN</button>' : ''}</td></tr>`).join('')}</tbody><tfoot><tr><td colspan="5"><b>本月人力成本（打卡）</b></td><td class="n"><button class="lnk" ${whyAttr('mLabor', '')}><b>${money(M.labor)}</b></button></td><td></td></tr></tfoot></table></div>
      <p class="note mt" data-nowhy>有薪工時：超過 4 小時扣 30 分鐘休息、超過 8.5 小時扣 1 小時；加班費、勞健保另計。${owner ? '' : '店長與老闆的帳號由老闆設定。'}</p>
      ${off.length ? `<p class="note mt" data-nowhy>已停用：${off.map((s) => esc(s.name)).join('、')}（打卡與薪資紀錄保留）</p>` : ''}</section>
    ${insPanel(st, D)}
    ${V.annualPanel(st, D)}
    ${orgChart(st, D, people)}
    <section class="pn mt" id="avail"><h2>可上班時段<span class="r">員工自己登記，店長也可以幫忙改</span></h2>
      <div class="scroll"><table class="sched"><thead><tr><th>員工</th>${OS.WEEK.map((w) => `<th>週${w}</th>`).join('')}</tr></thead><tbody>${L.crew(st).map((s) => `<tr><td><b>${esc(s.name)}</b></td>${OS.WEEK.map((w, d) => { const v = (st.avail[s.id] || [])[d] || 'all'; return `<td><select class="mini" data-avail="${d}" data-sid="${s.id}" aria-label="${esc(s.name)} 週${w}">${Object.entries(S.availName).map(([k, n]) => `<option value="${k}" ${v === k ? 'selected' : ''}>${n}</option>`).join('')}</select></td>`; }).join('')}</tr>`).join('')}</tbody></table></div></section>
    <section class="pn mt" id="att"><h2>本週打卡紀錄<span class="r" data-nowhy>${weekAtt.length} 筆</span></h2>
      ${weekAtt.length ? `<div class="scroll"><table><thead><tr><th>日期</th><th>員工</th><th class="n">上班</th><th class="n">下班</th><th class="n">有薪工時</th><th>狀態</th></tr></thead><tbody>${weekAtt.map((a) => { const sh = st.shifts.find((x) => x.id === a.shift); return `<tr ${whyAttr('attRec', a.id)}><td><button class="lnk" ${whyAttr('attRec', a.id)}>${L.dayLabel(a.date)}</button></td><td>${nm(st, a.sid)}</td><td class="n">${hm(a.in)}</td><td class="n">${a.out != null ? hm(a.out) : '—'}</td><td class="n">${L.attH(a, D.now).toFixed(1)}</td><td>${a.late > 5 ? `<span class="chip red">遲到 ${a.late} 分</span>` : ''}${!sh ? '<span class="chip amber">沒有排班</span>' : ''}${a.fixedBy ? '<span class="chip">補登</span>' : ''}${a.offIn || a.offOut ? '<span class="chip">離線補傳</span>' : ''}${a.nb ? '<span class="chip amber">沒休到</span>' : ''}${a.out == null && a.date === D.now.date ? '<span class="chip green">上班中</span>' : ''}</td></tr>`; }).join('')}</tbody></table></div>` : '<p class="empty">本週還沒有打卡紀錄。</p>'}</section>`;
  };

  /* ================= 知識中心 ================= */
  V.sop = function sop(st, D) {
    const a = ui.ans;
    // 店長：大家問了、知識庫查不到的問題（同一題問幾次、誰問的），寫成 SOP 後會自動從清單拿掉
    const sq = D.mgr ? L.sopq(st) : null;
    const pend = sq && sq.qs && sq.qs.length ? `<section class="pn mt" data-nowhy><h2>還沒有答案的問題<span class="r">${sq.qs.length} 題</span></h2><div class="list">${sq.qs.map((x) => `<div class="li"><div class="m"><b>${esc(x.q)}</b><p>${x.who.length ? x.who.map((id) => nm(st, id)).join('、') : '之前問的'}・問了 ${x.n} 次・${L.md(x.date)}</p></div><button class="btn sm" data-act="docNew" data-q="${esc(x.q)}">寫成 SOP</button></div>`).join('')}</div><p class="note mt">寫好的 SOP 查得到這題，就會從清單拿掉；全部補齊後「補充 SOP」任務也會消失。</p></section>` : '';
    return `${head(st, D, '知識中心', 'SOP 問答與文件', D.mgr ? '<button class="btn sm" data-act="docNew">新增 SOP</button>' : '')}
    <section class="pn"><h2>今天想找什麼答案？</h2>
      <form class="ask" data-form="ask"><input id="q" name="q" type="search" placeholder="例如：客人說湯太鹹怎麼辦？" autocomplete="off" value="${a ? esc(a.q) : ''}"><button class="btn p" type="submit">問</button></form>
      <div class="filters mt">${S.quickAsks.map((q) => `<button data-act="qa" data-q="${esc(q)}" aria-pressed="false">${esc(q)}</button>`).join('')}</div>
      ${a ? (a.doc ? `<div class="ans"><p class="note">出自 ${esc(a.doc.id)}《${esc(a.doc.title)}》${esc(a.doc.ver)}</p><ol>${a.all.map((s) => `<li class="${a.steps.some((x) => x.i === s.i) ? 'hit' : ''}">${esc(s.s)}</li>`).join('')}</ol><p class="mt"><button class="btn sm" data-act="doc" data-id="${esc(a.doc.id)}">打開完整文件</button></p></div>` : '<div class="ans"><b>知識庫還沒有這個答案。</b><p class="note">已轉成店長任務「補充 SOP」。現在先問店長或組長。</p></div>') : ''}
    </section>
    <section class="pn mt"><h2>文件<span class="r" data-nowhy>${st.docs.length} 份</span></h2>
      <div class="docs">${st.docs.map((d) => `<button class="doc" data-act="doc" data-id="${esc(d.id)}"><div class="meta"><span class="code">${esc(d.id)}</span><span>${esc(S.docCats[d.cat] || d.cat)}</span>${d.hq ? '<span class="chip">總部</span>' : ''}${d.upd && !d.upd.ack.includes(D.me.id) ? '<span class="chip amber">新版・請閱讀</span>' : ''}</div><h3>${esc(d.title)}</h3><div class="meta">${esc(d.ver)}・${d.steps.length} 個步驟</div></button>`).join('')}</div>
      ${st.docs.some((d) => d.hq) ? '<p class="note mt">標「總部」的是總部統一的 SOP，門市不能改；店長自己寫的 SOP 可以照常新增和修改。</p>' : ''}</section>
    ${pend}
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
        <div class="mt" style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-act="export">下載備份</button>${owner ? '<label class="btn">還原備份<input type="file" id="restore" accept="application/json" hidden></label>' : ''}${owner && OS.lapp && OS.lapp.mode === 'server' && !OS.lapp.chain ? '<button class="btn" data-act="baks">自動備份</button>' : ''}<a class="btn" href="?demo=1">開啟試用模式（範例店）</a></div>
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
      <div class="two"><label class="field">上班<select id="sh-s">${times(7 * 60, 23 * 60 + 30, s0)}</select></label><label class="field">下班<select id="sh-e">${times(8 * 60, 1440 + L.CUT, e0)}</select></label></div>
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
      <label class="field">${id ? '重設 PIN（不改就留空）' : '登入 PIN（6–8 位數字）'}<input id="sf-pin" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password" placeholder="${id ? '留空＝不改' : '例如 2580'}"></label>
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
      <div class="three"><label class="field">幾點前<select id="tk-due">${times(8 * 60, 1440 + L.CUT - 30, Math.round(L.dayMin(t.due) / 30) * 30)}</select></label><label class="field">誰做<select id="tk-area">${['all', 'kitchen', 'floor', 'manager'].map((k) => `<option value="${k}" ${t.area === k ? 'selected' : ''}>${S.areas[k]}</option>`).join('')}</select></label><label class="field">對應 SOP<select id="tk-sop"><option value="">—</option>${st.docs.map((d) => `<option value="${esc(d.id)}" ${t.sop === d.id ? 'selected' : ''}>${esc(d.id)} ${esc(d.title)}</option>`).join('')}</select></label></div>
      ${id ? '' : '<label class="field" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" id="tk-today"> 只有今天（不勾＝每天）</label>'}
      <div class="acts">${id ? `<button class="btn" data-act="taskDel" data-id="${id}">刪除</button>` : ''}<button class="btn" data-act="close">取消</button><button class="btn p" data-act="taskSave" data-id="${id || ''}">存檔</button></div>`;
  };
  V.docModal = function docModal(st, D, id, edit, seed) {
    // seed：從「還沒有答案的問題」按進來，標題先填好那一題
    const d = id ? st.docs.find((x) => x.id === id) : { cat: 'SOP', title: seed ? String(seed).slice(0, 30) : '', steps: [], kw: [] };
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
  V.pinModal = (st, D, forced, act = 'pinSave') => `<h2>${forced ? '請設定你自己的 PIN' : '更改我的 PIN'}</h2><p class="note">${forced ? `現在用的是${act === 'hqPinSave' ? '總部給的臨時' : '別人給的臨時'} PIN（或以前的 4–5 位數 PIN），改成只有你知道的 6–8 位數字才能開始用。` : '改了之後，其他裝置需要重新登入。'}</p>
    <div class="two"><label class="field">新 PIN<input id="pn-1" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password"></label><label class="field">再輸入一次<input id="pn-2" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password"></label></div>
    <div class="acts"><button class="btn" data-act="${forced ? 'logout' : 'close'}">${forced ? '登出' : '取消'}</button><button class="btn p" data-act="${act}">儲存</button></div>`;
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
    const eta = (i) => { const e = D.now.min + (i.lead || 0); return e < 1440 + L.CUT ? `${OS.hmd(e)} 到` : '明天到'; };
    return `<h2>照建議叫貨<span class="r note">每項補到標準量（已扣在途）</span></h2>
      <div class="scroll"><table><thead><tr><th><span class="vh">要叫</span></th><th>食材</th><th class="n">現有</th><th class="n">叫</th><th class="n">金額</th><th>供應商</th></tr></thead><tbody>${list.map((i) => `<tr><td><input type="checkbox" data-oa="${i.id}" data-cost="${i.sug * i.cost}" ${on(i) ? 'checked' : ''} aria-label="叫 ${esc(i.name)}"></td><td>${esc(i.name)}${i.status === 'low' || i.status === 'out' ? ' <span class="chip red">低</span>' : ''}</td><td class="n">${qty(Math.max(0, i.stock), i.unit)}${i.inQty ? `<br><span class="note">在途 ${qty(i.inQty, i.unit)}</span>` : ''}</td><td class="n">${qty(i.sug, i.unit)}</td><td class="n">${money(i.sug * i.cost)}</td><td>${esc(i.sup)}<br><span class="note">${eta(i)}</span></td></tr>`).join('')}</tbody></table></div>
      <p class="note mt">勾選的一次送出（每項一張叫貨單），並通知廚房驗收。合計 <b id="oa-sum">${money(list.filter(on).reduce((n, i) => n + i.sug * i.cost, 0))}</b></p>
      <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="orderAllSend">送出叫貨</button></div>`;
  };
})();
