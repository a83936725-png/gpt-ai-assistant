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
  const { hm, money, pct, qty } = OS;
  const nm = (st, id) => { const s = L.staffOf(st, id); return s ? esc(s.name) : '（已離職）'; };
  // why = [key, arg]：整張卡片變成按鈕，點開看這個數字怎麼算、跟哪些數字相連（live-why.js）
  const whyAttr = (k, a) => `data-act="why" data-k="${k}" data-a="${esc(a == null ? '' : a)}"`;
  const kpi = (l, v, d, meter, why) => {
    const body = `<span class="l">${l}${why ? '<span class="hint">怎麼算 ›</span>' : ''}</span><span class="v">${v}</span>${d ? `<span class="d">${d}</span>` : ''}${meter != null ? `<div class="meter ${meter >= 1 ? 'g' : ''}"><i style="width:${Math.min(100, Math.max(0, meter) * 100).toFixed(1)}%"></i></div>` : ''}`;
    return why ? `<button class="kpi lnk" ${whyAttr(why[0], why[1])}>${body}</button>` : `<div class="kpi">${body}</div>`;
  };
  V.whyAttr = whyAttr;
  const sopBtn = (st, id) => (id && st.docs.some((d) => d.id === id) ? `<button class="code" data-act="doc" data-id="${esc(id)}">${esc(id)}</button>` : '');
  // 時間選單：過了午夜（≥ 1440）的寫「隔天 02:00」
  const times = (from, to, sel) => { let h = ''; for (let m = from; m <= to; m += 30) h += `<option value="${m}" ${m === sel ? 'selected' : ''}>${OS.hmd(m)}</option>`; return h; };
  const phaseOf = (min) => S.phases.find((p) => min >= p.s && min < p.e) || (min < S.phases[0].s ? { name: '還沒開店' } : { name: '打烊後' });
  const dot = { high: 'high', mid: 'mid', info: 'info' };

  V.NAV = {
    staff: ['today', 'schedule', 'stock', 'sop'],
    manager: ['today', 'schedule', 'stock', 'sales', 'team', 'sop', 'settings'],
    owner: ['today', 'sales', 'schedule', 'stock', 'team', 'sop', 'settings'],
  };
  V.NAME = { today: '今天', schedule: '排班', stock: '庫存叫貨', sales: '報表', team: '人員', sop: '知識中心', settings: '設定' };

  function head(st, D, title, sub, right) {
    return `<div class="head"><div><h1>${title}</h1><p>${L.dayLabel(D.now.date)}${D.now.min >= 1440 ? `（過了午夜，${hm(D.now.cut)} 前都算這天）` : ''}・${esc(st.store.name)}・${esc(phaseOf(D.now.min).name)}${sub ? `・${sub}` : ''}</p></div>${right ? `<div class="r">${right}</div>` : ''}</div>`;
  }
  function alertList(D, view, id) {
    const al = D.alerts.filter((a) => !view || a.view === view);
    if (!al.length) return '';
    return `<section class="pn mt"${id ? ` id="${id}"` : ''}><h2>需要處理<span class="r">${al.length} 項</span></h2><div class="list">${al.map((a) => `<div class="li"><span class="dot ${dot[a.lvl]}"></span><button class="m" data-act="go" data-v="${a.view}"><b>${esc(a.text)}</b><p>${esc(a.sub)}</p></button></div>`).join('')}</div></section>`;
  }

  /* ================= 今天 ================= */
  V.today = function today(st, D) {
    const me = D.me;
    const mine = D.myToday;
    const open = D.myOpen;
    const att = D.attToday.filter((a) => a.sid === me.id);
    const crewDay = me.area !== 'owner';
    const clock = crewDay || mine.length ? `<section class="pn myday">
      <div><span class="note">我的今天</span><h2>${mine.length ? mine.map((x) => `${hm(x.s)}–${hm(x.e)}`).join('、') : '今天沒有排班'}</h2>
      <p class="note">${att.length ? att.map((a) => `上班 ${hm(a.in)}${a.late > 5 ? `（遲到 ${a.late} 分）` : ''}${a.out != null ? `・下班 ${hm(a.out)}` : '・上班中'}`).join('；') : mine.length ? '還沒打卡' : '臨時來支援也可以打卡'}</p></div>
      <div class="clockbtn">${open ? '<button class="btn p big" data-act="clockOut">下班打卡</button>' : `<button class="btn ${mine.length ? 'p' : ''} big" data-act="clockIn">${mine.length ? '上班打卡' : '臨時上班打卡'}</button>`}</div></section>` : '';
    const groups = S.phases.map((p) => {
      const ts = D.myTasks.filter((t) => (p.id === S.phases[S.phases.length - 1].id ? t.due >= p.s : t.due >= p.s && t.due < p.e) || (p.id === S.phases[0].id && t.due < p.s));
      if (!ts.length) return '';
      return `<div class="mt"><div class="phs"><b>${p.name}</b><span class="note">${hm(p.s)}–${hm(p.e)}</span>${D.now.min >= p.s && D.now.min < p.e ? '<span class="chip red">進行中</span>' : ''}</div>${ts.map((t) => `<div class="chk ${t.done ? 'done' : ''} ${t.overdue ? 'late' : ''}"><input type="checkbox" id="tk-${t.id}" data-task="${t.id}" ${t.done ? 'checked' : ''}><label for="tk-${t.id}">${esc(t.title)}</label><span class="cm">${t.date ? '<span class="chip amber">今天</span>' : ''}${t.done ? `<span class="note">${nm(st, t.done.by)} ${hm(t.done.at)}</span>` : ''}<span class="chip">${S.areas[t.area] || '全員'}</span>${sopBtn(st, t.sop)}</span><span class="tm">${hm(t.due)}</span></div>`).join('')}</div>`;
    }).join('');
    const doneN = D.myTasks.filter((t) => t.done).length;
    const floor = D.mgr ? `<section class="pn" id="floor"><h2>現場出勤<span class="r">在班 ${D.onDuty.length} 人</span></h2>
      <div class="list">${D.today.length ? D.today.map((sh) => {
        const a = D.attOf(sh);
        const s = a ? (a.out != null ? `<span class="chip">已下班 ${hm(a.out)}</span>` : `<span class="chip green">${hm(a.in)} 上班${a.late > 5 ? `・遲 ${a.late} 分` : ''}</span>`) : sh.s + 5 < D.now.min && sh.e > D.now.min ? `<span class="chip red">未打卡・已過 ${D.now.min - sh.s} 分</span>` : sh.e <= D.now.min ? '<span class="chip red">沒來</span>' : '<span class="chip">還沒上班</span>';
        return `<div class="li"><span class="tm">${hm(sh.s)}</span><div class="m"><b>${nm(st, sh.sid)}</b><p>${hm(sh.s)}–${hm(sh.e)}</p></div>${s}</div>`;
      }).join('') : '<p class="empty">今天還沒有排班。到「排班」用 AI 排一版。</p>'}
      ${D.attToday.filter((a) => !D.today.some((sh) => sh.sid === a.sid)).map((a) => `<div class="li"><span class="tm">${hm(a.in)}</span><div class="m"><b>${nm(st, a.sid)}</b><p>沒有排班，臨時打卡</p></div><span class="chip amber">${a.out != null ? `已下班 ${hm(a.out)}` : '上班中'}</span></div>`).join('')}</div>
      <h3 class="mt" style="font-size:15px;margin-bottom:6px">今天各時段人力（排了／需要）</h3>
      <div class="cov c5">${D.cov.map((c) => `<button class="${c.short ? 'short' : ''} ${D.now.min >= c.h * 60 && D.now.min < c.h * 60 + 60 ? 'cur' : ''}" ${whyAttr('cov', `${D.now.date}|${c.h}`)} aria-label="${c.h}:00 排了 ${c.sched} 人，需要 ${c.need} 人，看怎麼算"><small>${c.h}:00</small>${c.sched}／${c.need}</button>`).join('')}</div></section>` : '';
    const unread = st.notes.filter((n) => !n.read.includes(me.id)).slice(0, 3);
    return `${head(st, D, `${D.now.min < 11 * 60 ? '早安' : D.now.min < 17 * 60 ? '午安' : '晚安'}，${esc(me.name)}`, L.ROLE[me.role])}
    ${st.demo ? '<p class="banner">試用模式：範例店和 4 週的範例資料，只存在這台裝置，不會動到正式資料。用上方的試用列切換角色和時間，照「今天的流程」一步一步按就能走完一天。</p>' : ''}
    <section class="kpis">
      ${kpi('現在在班', `${D.onDuty.length}`, D.late.length ? `<b class="dn">${D.late.length} 人未打卡</b>` : `今天排了 ${new Set(D.today.map((x) => x.sid)).size} 人`, null, ['onDuty'])}
      ${kpi('今日預估', `${D.fc.n} 單`, esc(D.fc.src), null, ['fc', D.now.date])}
      ${D.mgr ? (D.closed ? kpi('今天日結', D.mgr ? money(st.sales[D.now.date].rev) : '已完成', `${st.sales[D.now.date].orders} 單`, null, ['sale', D.now.date]) : kpi('今天日結', '還沒做', D.mgr ? '<button class="btn sm" data-act="go" data-v="sales">去日結</button>' : '打烊後由店長登記')) : ''}
    </section>
    ${V.flow(st, D)}
    ${unread.length ? `<section class="pn"><h2>新公告</h2><div class="list">${unread.map((n) => `<div class="li"><div class="m"><b>${esc(n.title)}</b><p>${esc(n.body)}</p><p>${L.md(n.date)}・${nm(st, n.by)}</p></div><button class="btn sm" data-act="readNote" data-id="${n.id}">已讀</button></div>`).join('')}</div></section>` : ''}
    ${clock}
    <div class="g g21 mt">
      <section class="pn" id="tasks"><h2>今天的任務<span class="r">${D.mgr ? '全店' : esc(L.AREA[me.area] || '')}</span></h2>
        <div style="display:flex;gap:14px;align-items:center"><button class="ring" ${whyAttr('tasks', '')} aria-label="完成 ${doneN}／${D.myTasks.length}，看怎麼算" style="--p:${D.myTasks.length ? (doneN / D.myTasks.length) * 100 : 0}"><span>${doneN}/${D.myTasks.length}</span></button><p class="note">打勾記錄誰、幾點完成；代號點下去是做法。${D.myTasks.some((t) => t.overdue) ? `<br><b class="dn">${D.myTasks.filter((t) => t.overdue).length} 項逾時</b>` : ''}</p></div>
        ${groups || '<p class="empty">沒有任務。店長可以在「設定」新增每日任務。</p>'}
      </section>
      <div class="g">
        ${floor}
        ${alertList(D, null, 'alerts')}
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
  V.flow = function flow(st, D) {
    const steps = L.flow(st, D);
    if (!steps.length) return '';
    const nx = steps.find((x) => x.state === 'now') || steps.find((x) => x.state === 'todo');
    const doneN = steps.filter((x) => x.state === 'done').length;
    return `<section class="pn flow" id="flow"><h2>今天的流程<span class="r">${doneN}/${steps.length} 完成${nx ? `・下一步：${esc(nx.title)}` : '・今天都做完了'}</span></h2>
      <ol class="steps">${steps.map((x, i) => `<li class="${x.state}${x === nx ? ' next' : ''}"><span class="no" aria-hidden="true">${x.state === 'done' ? '✓' : i + 1}</span><div class="m"><b>${esc(x.title)}<span class="vh">（${stateName[x.state]}）</span>${x.state === 'now' ? '<span class="chip red" aria-hidden="true">該做了</span>' : ''}</b><p>${esc(x.sub)}</p>${x.parts ? `<div class="parts">${x.parts.map((p) => `<span class="pt${p.done ? ' done' : ''}">${p.done ? '✓ ' : ''}${esc(p.text)}</span>`).join('<span class="sep" aria-hidden="true">→</span>')}</div>` : ''}</div>${flowBtn(x.btn, x === nx ? 'p' : '')}</li>`).join('')}</ol></section>`;
  };

  /* ================= 排班 ================= */
  const availShort = { all: '', am: '只能早', pm: '只能晚', off: '不行' };
  function requests(st, D, mineOnly) {
    const me = D.me.id;
    const lv = st.leaves.filter((l) => !mineOnly || l.sid === me).slice().reverse().slice(0, 12);
    const sw = st.swaps.filter((s) => !mineOnly || s.from === me || s.to === me).slice().reverse().slice(0, 12);
    const status = (o, kind) => (o.st === 'pending'
      ? (mineOnly ? '<span class="chip amber">待核准</span>' : `<button class="btn sm p" data-act="${kind}" data-id="${o.id}" data-ok="1">核准</button><button class="btn sm" data-act="${kind}" data-id="${o.id}" data-ok="0">退回</button>`)
      : `<span class="chip ${o.st === 'ok' ? 'green' : ''}">${o.st === 'ok' ? '已核准' : '已退回'}</span>`);
    const rows = lv.map((l) => `<div class="li"><span class="chip">請假</span><div class="m"><b>${nm(st, l.sid)}・${L.dayLabel(l.date)}</b><p>${l.why ? esc(l.why) : '未填原因'}・${L.md(l.at)} 申請</p></div>${status(l, 'leave')}</div>`)
      .concat(sw.map((w) => { const sh = st.shifts.find((x) => x.id === w.shift); const clash = w.st === 'pending' && sh && !OS.availOk(st.avail, w.to, L.dowOf(sh.date), sh.s, sh.e); return `<div class="li"><span class="chip">換班</span><div class="m"><b>${nm(st, w.from)} → ${nm(st, w.to)}</b><p>${sh ? `${L.dayLabel(sh.date)} ${hm(sh.s)}–${hm(sh.e)}` : '班已調整'}${w.why ? `・${esc(w.why)}` : ''}</p>${clash ? `<p><span class="chip amber">${nm(st, w.to)}這天登記「${S.availName[st.avail[w.to][L.dowOf(sh.date)]]}」</span></p>` : ''}</div>${status(w, 'swap')}</div>`; }));
    return rows.length ? `<div class="list">${rows.join('')}</div>` : '<p class="empty">目前沒有請假或換班申請。</p>';
  }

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
        const av = (st.avail[s.id] || [])[d] || 'all';
        const own = s.id === me.id;
        const btns = mine.map((x) => {
          const started = past(d) || (isToday(d) && x.s <= D.now.min);
          const clickable = mgr ? !past(d) : own && !started && !x.draft;
          const f = mgr && flag[x.id];
          return `<button class="shift ${own && !mgr ? 'me' : ''} ${x.draft ? 'draft' : ''} ${f ? f.lvl : ''}" ${clickable ? `data-act="shift" data-id="${x.id}"` : 'disabled'} title="${esc(s.name)} ${hm(x.s)}–${hm(x.e)}${f ? `・${esc(f.rule)}` : ''}">${hm(x.s)}–${hm(x.e)}</button>`;
        }).join('');
        const tag = lv ? `<span class="chip ${lv.st === 'ok' ? '' : 'amber'}">${lv.st === 'ok' ? '請假' : '請假待核'}</span>` : (!mine.length && !past(d) && availShort[av] ? `<span class="av">${availShort[av]}</span>` : '');
        const add = mgr && !past(d) && !(lv && lv.st === 'ok') ? `<button class="add" data-act="addshift" data-sid="${s.id}" data-date="${dates[d]}" aria-label="幫${esc(s.name)}加 ${L.dayLabel(dates[d])} 的班">+</button>` : '';
        return `<td class="${isToday(d) ? 'td' : ''}">${btns}${tag}${!btns && !tag && !mgr ? '<span class="note">休</span>' : ''}${add}</td>`;
      }).join('');
      const info = mgr || s.id === me.id ? `<br><span class="note">${p.hours}h${mgr && p.pay ? `・${money(p.pay)}` : ''}${p.ot ? `・<b class="dn">加班 ${p.ot}h</b>` : ''}</span>` : '';
      return `<tr class="${!mgr && s.id === me.id ? 'cur' : ''}"><td><b>${esc(s.name)}</b><br><span class="note">${esc(s.title)}</span>${info}</td>${cells}</tr>`;
    }).join('');
    const grid = hidden
      ? `<section class="pn mt"><h2>${w ? '下週' : '本週'}班表</h2><p class="empty">店長還在排班，公布後會通知你。想先避開的日子，在下面登記可上班時段或申請請假。</p></section>`
      : `<section class="pn mt"><h2>${w ? '下週' : '本週'}班表<span class="r">${mgr ? `點班別調整或刪除，＋ 加班${!pubW && list.length ? '・虛線框是草稿' : ''}` : '點自己未來的班可以申請換班'}</span></h2>
        ${crew.length ? `<div class="scroll"><table class="sched"><thead><tr><th>員工</th>${OS.WEEK.map((wd, d) => `<th class="${isToday(d) ? 'td' : ''}">週${wd}<br><span class="note">${L.md(dates[d])}</span></th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="empty">還沒有員工。先到「人員」新增。</p>'}
        <p class="note mt">${mgr ? '紅框＝違反勞基法、黃框＝提醒；空格裡的「只能早／只能晚／不行」是員工登記的可上班時段。' : '紅色是你的班。'}</p></section>`;

    if (!mgr) {
      const myAv = st.avail[me.id] || ['all', 'all', 'all', 'all', 'all', 'all', 'all'];
      const opts = [];
      for (let k = 1; k <= 21; k += 1) opts.push(L.addDays(D.now.date, k));
      const free = opts.filter((d) => !st.leaves.some((l) => l.sid === me.id && l.date === d && l.st !== 'no'));
      const p = Lw.per[me.id] || { hours: 0, worked: 0, pay: 0, ot: 0 };
      return `${head(st, D, '班表', '我的班、請假、換班', tabs)}
      <section class="kpis">
        ${kpi(w ? '我下週' : '我本週', hidden ? '—' : `${p.hours} h`, hidden ? '還沒公布' : `${p.worked} 天・預估 ${money(p.pay)}${p.ot ? `・含加班 ${p.ot}h` : ''}`, null, hidden ? null : ['myWeek', w])}
        ${kpi('下週班表', v.pubW[1] ? `${Sch.shifts(v, 1).filter((x) => x.sid === me.id).length} 個班` : '未公布', v.pubW[1] ? '已公布' : '店長每週四公布')}
        ${kpi('我的申請', `${st.leaves.filter((l) => l.sid === me.id && l.st === 'pending').length + st.swaps.filter((s) => s.from === me.id && s.st === 'pending').length}`, '件待核准')}
      </section>
      ${grid}
      <div class="g g2 mt">
        <section class="pn"><h2>我的可上班時段<span class="r">AI 排班會照這個排</span></h2>
          <div class="avail">${OS.WEEK.map((wd, d) => `<label class="field">週${wd}<select data-avail="${d}">${Object.entries(S.availName).map(([k, n]) => `<option value="${k}" ${myAv[d] === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`).join('')}</div>
          <p class="note mt">只能早＝15:00 前下班；只能晚＝14:00 後上班。改了店長馬上看得到。</p></section>
        <section class="pn"><h2>申請請假</h2>
          <div class="two"><label class="field">日期<select id="lv-day">${free.map((d) => { const has = st.shifts.filter((x) => x.sid === me.id && x.date === d && !x.draft); return `<option value="${d}">${L.dayLabel(d)}${has.length ? `（有班 ${has.map((x) => hm(x.s)).join('、')}）` : ''}</option>`; }).join('')}</select></label><label class="field">原因<input id="lv-why" maxlength="30" placeholder="例如：期末考"></label></div>
          <div class="mt" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><button class="btn p" data-act="leaveSend">送出申請</button>${sopBtn(st, 'HR-01')}</div>
          <p class="note mt">核准後當天的班會自動移除。臨時請假請直接打給店長。</p>
          <h3 class="mt" style="font-size:15px">我的申請</h3>${requests(st, D, true)}</section>
      </div>`;
    }

    const heat = `<div class="scroll"><table class="heat"><thead><tr><th></th>${OS.HOURS.map((h) => `<th>${h}:00</th>`).join('')}</tr></thead><tbody>${cov.map((row, d) => `<tr class="${isToday(d) ? 'td' : ''} ${past(d) ? 'past' : ''}"><th>週${OS.WEEK[d]} <span class="note">${L.md(dates[d])}</span></th>${row.map((c) => `<td class="${c.short >= 2 ? 's2' : c.short ? 's1' : c.extra >= 2 ? 'x' : ''}"><button ${whyAttr('cov', `${dates[d]}|${c.h}`)} title="週${OS.WEEK[d]} ${c.h}:00：預估 ${c.f} 單，需要 ${c.need} 人（廚房 ${c.kNeed}），排了 ${c.sched} 人（廚房 ${c.k}）。點開看怎麼算">${c.sched}/${c.need}</button></td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    const fut = X.short.filter((c) => !past(c.d));
    const shortPH = OS.sum(fut, (c) => c.short);
    const top = fut.slice().sort((a, b) => b.short - a.short || b.f - a.f).slice(0, 4).map((c) => `週${OS.WEEK[c.d]} ${c.h}:00`);
    const insight = fut.length ? `還有 ${fut.length} 個時段缺人（共 ${shortPH} 人時），最缺 ${top.join('、')}。${list.length ? `如果 AI 排完還是缺，代表現有人力的可上班時段或工時上限不夠，建議招募 ${Math.max(1, Math.ceil(shortPH / 24))} 位兼職，或請員工放寬可上班時段。` : '按「AI 排班」先排一版。'}` : '接下來每個時段的人力都夠。';
    const lawList = Lw.issues.length ? `<div class="list">${Lw.issues.map((i) => `<div class="li"><span class="dot ${i.lvl === 'bad' ? 'high' : 'mid'}"></span><div class="m"><b>${nm(st, i.sid)}：${esc(i.rule)}</b><p>${esc(i.text)}</p></div>${i.id ? `<button class="btn sm" data-act="shift" data-id="${i.id}">調整</button>` : ''}</div>`).join('')}</div>` : '<p class="empty">沒有違規，也沒有加班。</p>';
    const canAuto = w === 1 || D.now.dow < 6 || D.now.min < 9 * 60;
    return `${head(st, D, '排班', '人力需求、班表、勞基法', tabs)}
    <section class="kpis">
      ${kpi('人力成本（預估）', money(X.cost), `${X.shifts} 班・${X.hours} 小時・每單 ${money(X.cost / Math.max(1, OS.sum(D.dates[w], (date) => L.dayForecast(st, date).n)))}`, null, ['wkCost', w])}
      ${kpi('時段人力足夠', `${X.okSlots}/${X.slots}`, X.short.length ? `<b class="dn">${X.short.length} 個時段缺人</b>` : '每個時段都夠', X.okSlots / X.slots, ['wkSlots', w])}
      ${kpi('勞基法檢查', X.bad ? `${X.bad} 項違規` : '沒有違規', X.bad ? '<b class="dn">請先調整再發布</b>' : X.warn ? `${X.warn} 項提醒` : '工時、間隔、例假都符合', null, ['wkLaw', w])}
    </section>
    <section class="pn"><h2>AI 排班<span class="r">${w ? '下週' : '本週剩下的日子'}</span></h2>
      <p class="note">照預估單量、可上班時段、請假與勞基法排出草稿；員工看不到，發布後才通知。</p>
      <div class="mt" style="display:flex;gap:8px;flex-wrap:wrap">${canAuto ? `<button class="btn ${list.length ? '' : 'p'}" data-act="auto">${list.length ? '重新產生草稿' : 'AI 排班'}</button>` : ''}<button class="btn ${list.length && !pubW ? 'p' : ''}" data-act="publish" ${list.length && !pubW ? '' : 'disabled'}>${pubW ? '已發布' : '發布並通知員工'}</button>${list.length ? '<button class="btn" data-act="clearWeek">清除</button>' : ''}</div>
      <p class="mt">${insight}</p></section>
    <section class="pn mt"><h2>人力需求：排了／需要<span class="r">點格子看怎麼算</span></h2>
      <div class="legend"><span><i style="background:var(--redbg);outline:1px solid var(--red)"></i>缺 1 人</span><span><i style="background:color-mix(in srgb,var(--red) 38%,var(--bg))"></i>缺 2 人以上</span><span><i style="background:var(--sf)"></i>剛好</span><span><i style="background:var(--amberbg)"></i>多 2 人以上</span></div>
      ${heat}</section>
    ${grid}
    <div class="g g2 mt">
      <section class="pn"><h2>請假與換班<span class="r">${D.pendingLeaves.length + D.pendingSwaps.length} 件待核准</span></h2>${requests(st, D, false)}</section>
      <section class="pn"><h2>勞基法檢查<span class="r">${X.bad} 項違規・${X.warn} 項提醒</span></h2>${lawList}
        <p class="note mt">簡化版規則（每日 ≤ 12 小時、兩班間隔 ≥ 11 小時、最多連續上班 6 天（跨週也算）、每天 8 小時／每週 40 小時以上算加班，加班費每天前 2 小時 ×1.34、第 3–4 小時 ×1.67），正式使用請依最新法規確認。</p></section>
    </div>`;
  };

  /* ================= 庫存叫貨 ================= */
  const stName = { out: ['red', '沒了'], low: ['red', '低於安全量'], watch: ['amber', '偏低'], ok: ['green', '足夠'] };
  V.stock = function stock(st, D) {
    const mgr = D.mgr;
    const inv = D.inv.slice().sort((a, b) => ['out', 'low', 'watch', 'ok'].indexOf(a.status) - ['out', 'low', 'watch', 'ok'].indexOf(b.status));
    const sent = st.pos.filter((p) => p.st === 'sent');
    const lastCount = st.counts[st.counts.length - 1];
    const sugN = inv.filter((i) => i.sug > 0).length;
    return `${head(st, D, '庫存叫貨', '庫存、叫貨、驗收、盤點', `${inv.length ? '<button class="btn sm p" data-act="countOpen">盤點</button>' : ''}${mgr && sugN ? `<button class="btn sm p" data-act="orderOpen">照建議叫貨（${sugN} 項）</button>` : ''}${mgr ? '<button class="btn sm" data-act="ingNew">新增食材</button>' : ''}`)}
    <section class="kpis">
      ${kpi('要處理的食材', `${inv.filter((i) => i.status === 'out' || i.status === 'low').length} 項`, '沒了或低於安全量', null, ['invLow'])}
      ${kpi('上次盤點', lastCount ? L.md(lastCount.date) : '還沒盤', lastCount ? `${hm(lastCount.at)}・${nm(st, lastCount.by)}` : '每天打烊盤高價食材', null, ['lastCount'])}
      ${kpi('用量異常', `${inv.filter((i) => i.odd).length} 項`, '比過去平均多 25% 以上', null, ['oddN'])}
    </section>
    ${sent.length ? `<section class="pn"><h2>等待驗收<span class="r"><button class="lnk" ${whyAttr('inbound', '')}>${sent.length} 張在途</button></span></h2><div class="list">${sent.map((p) => { const i = st.ing.find((x) => x.id === p.iid); return i ? `<div class="li"><span class="tm">${esc(p.id.slice(3))}</span><div class="m"><b>${esc(i.name)} ${qty(p.qty, i.unit)}</b><p>${esc(p.sup)}・${L.md(p.date)} ${hm(p.at)} 叫貨・${L.dueText(p, D.now)}</p></div><button class="btn sm p" data-act="receive" data-id="${p.id}">驗收</button></div>` : ''; }).join('')}</div></section>` : ''}
    <section class="pn ${sent.length ? 'mt' : ''}"><h2>原物料庫存<span class="r">黑線＝安全量</span></h2>
      ${inv.length ? `<div class="rows">${inv.map((i) => `<div><div class="row"><span class="t">${esc(i.name)}</span><span class="bar"><i style="width:${Math.min(100, (Math.max(0, i.stock) / Math.max(0.01, i.par)) * 100).toFixed(1)}%;background:${i.status === 'ok' ? 'var(--green)' : i.status === 'watch' ? 'var(--s3)' : 'var(--s1)'}"></i><span class="safety" style="left:${Math.min(100, (i.safety / Math.max(0.01, i.par)) * 100).toFixed(1)}%"></span></span><button class="v lnk" ${whyAttr('ing', i.id)} aria-label="${esc(i.name)} ${qty(Math.max(0, i.stock), i.unit)}，看怎麼算">${qty(Math.max(0, i.stock), i.unit)}</button></div>
        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:4px 0 8px;font-size:13px"><span class="chip ${stName[i.status][0]}">${stName[i.status][1]}</span>${i.inQty ? `<span class="chip">在途 ${qty(i.inQty, i.unit)}</span>` : ''}${i.last != null ? `<span class="note">上次用 ${qty(i.last, i.unit)}${i.avg != null ? `・平均 ${qty(i.avg, i.unit)}` : ''}</span>` : ''}${i.odd ? '<span class="chip amber">用量偏多</span>' : ''}${mgr ? `<span style="margin-left:auto;display:flex;gap:6px">${i.sug ? `<button class="btn sm ${i.status === 'out' || i.status === 'low' ? 'p' : ''}" data-act="order" data-id="${i.id}">叫貨 ${qty(i.sug, i.unit)}</button>` : ''}<button class="btn sm" data-act="ingEdit" data-id="${i.id}">編輯</button></span>` : ''}</div></div>`).join('')}</div>` : `<p class="empty">還沒有食材。${mgr ? '按右上角「新增食材」。' : ''}</p>`}
      </section>
    ${mgr && st.pos.length ? `<section class="pn mt"><h2>叫貨紀錄<span class="r">最近 20 張</span></h2><div class="scroll"><table><thead><tr><th>單號</th><th>品項</th><th class="n">數量</th><th class="n">金額</th><th>供應商</th><th class="n">日期</th><th>狀態</th></tr></thead><tbody>${st.pos.slice(-20).reverse().map((p) => { const i = st.ing.find((x) => x.id === p.iid) || { name: '（已刪除）', unit: '' }; return `<tr><td>${esc(p.id)}</td><td>${esc(i.name)}</td><td class="n">${qty(p.qty, i.unit)}</td><td class="n">${money(p.cost)}</td><td>${esc(p.sup)}</td><td class="n">${L.md(p.date)}</td><td>${p.st === 'arrived' ? `<span class="chip green">已驗收${p.got != null && p.got !== p.qty ? `（到 ${qty(p.got, i.unit)}）` : ''}</span>` : '<span class="chip amber">在途</span>'}</td></tr>`; }).join('')}</tbody></table></div></section>` : ''}`;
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
      if (d.rev != null) g += `<rect x="${(x + bw * 0.15).toFixed(1)}" y="${y(d.rev).toFixed(1)}" width="${(bw * 0.7).toFixed(1)}" height="${(H - pb - y(d.rev)).toFixed(1)}" rx="2" fill="${d.rev >= st.store.target ? 'var(--fc)' : 'var(--s1)'}"><title>${L.md(d.date)} ${money(d.rev)}</title></rect>`;
      else if (!d.future) g += `<rect x="${(x + bw * 0.3).toFixed(1)}" y="${H - pb - 2}" width="${(bw * 0.4).toFixed(1)}" height="2" fill="var(--mute)"/>`;
      if ((k + 1) % 5 === 0 || k === 0) g += `<text x="${(x + bw / 2).toFixed(1)}" y="${H - 8}" text-anchor="middle">${k + 1}</text>`;
    });
    g += `<line x1="${pl}" x2="${W - 4}" y1="${y(st.store.target)}" y2="${y(st.store.target)}" stroke="var(--ink)" stroke-dasharray="4 4"/><text x="${W - 6}" y="${y(st.store.target) - 6}" text-anchor="end">日目標 ${money(st.store.target)}</text>`;
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="本月每日營收" style="width:100%;height:auto;display:block">${g}</svg>`;
  }
  V.sales = function sales(st, D) {
    const M = D.month;
    const today = st.sales[D.now.date];
    const sel = ui.closeDate || D.now.date;
    const cur = st.sales[sel] || null;
    const recent = Object.keys(st.sales).sort().reverse().slice(0, 14);
    return `${head(st, D, '報表', `本月第 ${+D.now.date.slice(8)} 天・日結・每個數字怎麼連在一起`)}
    <div class="g g12">
      <section class="pn"><h2>日結<span class="r">${today ? '今天已完成' : '打烊後填'}</span></h2>
        <label class="field">日期<select id="dc-date">${Array.from({ length: 8 }, (_, k) => L.addDays(D.now.date, -k)).map((d) => `<option value="${d}" ${d === sel ? 'selected' : ''}>${L.dayLabel(d)}${st.sales[d] ? '・已登記' : ''}</option>`).join('')}</select></label>
        <div class="two"><label class="field">營收（元）<input id="dc-rev" type="number" inputmode="numeric" min="0" value="${cur ? cur.rev : ''}" placeholder="例如 48200"></label><label class="field">單數<input id="dc-orders" type="number" inputmode="numeric" min="0" value="${cur ? cur.orders : ''}" placeholder="例如 231"></label></div>
        <div class="three"><label class="field">內用<input id="dc-dine" type="number" inputmode="numeric" min="0" value="${cur ? cur.ch[0] || '' : ''}" placeholder="選填"></label><label class="field">外帶<input id="dc-take" type="number" inputmode="numeric" min="0" value="${cur ? cur.ch[1] || '' : ''}" placeholder="選填"></label><label class="field">外送<input id="dc-deliv" type="number" inputmode="numeric" min="0" value="${cur ? cur.ch[2] || '' : ''}" placeholder="選填"></label></div>
        <label class="field">備註<input id="dc-note" maxlength="80" value="${cur ? esc(cur.note) : ''}" placeholder="例如：下雨、附近有活動"></label>
        <div class="mt"><button class="btn p" data-act="dayClose">${cur ? '更新日結' : '完成日結'}</button></div>
        <p class="note mt">照抄 POS 日結表；單數會讓預估、排班和叫貨越來越準。</p></section>
      <section class="pn"><h2>本月每日營收<span class="r">紅＝未達日目標・灰線＝還沒日結</span></h2>${monthChart(st, M)}
        <div class="scroll mt"><table><thead><tr><th>日期</th><th class="n">營收</th><th class="n">單數</th><th class="n">客單價</th><th class="n">達成</th><th class="n">當天預估</th><th>備註</th></tr></thead><tbody>${recent.length ? recent.map((d) => { const x = st.sales[d]; const f = L.dayForecast(st, d).n; return `<tr><td>${L.dayLabel(d)}</td><td class="n"><button class="lnk" ${whyAttr('sale', d)}>${money(x.rev)}</button></td><td class="n">${x.orders}</td><td class="n">${money(x.orders ? x.rev / x.orders : 0)}</td><td class="n" style="color:${x.rev >= st.store.target ? 'var(--green)' : 'var(--red)'}">${pct(x.rev / Math.max(1, st.store.target))}</td><td class="n"><button class="lnk" ${whyAttr('fc', d)}>${f} 單</button>${x.orders ? `<span class="note">（${x.orders >= f ? '+' : ''}${pct((x.orders - f) / Math.max(1, f))}）</span>` : ''}</td><td>${esc(x.note)}</td></tr>`; }).join('') : '<tr><td colspan="7" class="empty">還沒有日結紀錄。</td></tr>'}</tbody></table></div></section>
    </div>
    ${V.mapSection(st, D)}`;
  };

  /* ================= 人員 ================= */
  V.team = function team(st, D) {
    const owner = D.rank >= 3;
    const M = D.month;
    const people = st.staff.filter((s) => s.active);
    const off = st.staff.filter((s) => !s.active);
    const weekAtt = st.att.filter((a) => a.date >= D.mon0).slice().sort((a, b) => (b.date + String(b.in).padStart(4, '0')).localeCompare(a.date + String(a.in).padStart(4, '0')));
    const editable = (s) => s.id !== D.me.id && (owner || L.RANK[s.role] < D.rank);
    return `${head(st, D, '人員', '帳號、本月工時與薪資、可上班時段、打卡', '<button class="btn sm p" data-act="staffNew">新增員工</button>')}
    ${D.forgot.length ? `<section class="pn"><h2>忘記打卡下班<span class="r">補登後薪資才會算對</span></h2><div class="list">${D.forgot.map((a) => `<div class="li"><span class="tm">${L.md(a.date)}</span><div class="m"><b>${nm(st, a.sid)}</b><p>${hm(a.in)} 上班，沒有下班紀錄</p></div><select id="fx-${a.id}" aria-label="下班時間">${times(Math.ceil((a.in + 30) / 30) * 30, Math.floor((a.in + 1440) / 30) * 30, Math.min(Math.floor((a.in + 1440) / 30) * 30, Math.ceil((a.in + 8 * 60) / 30) * 30))}</select><button class="btn sm p" data-act="fixAtt" data-id="${a.id}">補登</button></div>`).join('')}</div></section>` : ''}
    <section class="pn ${D.forgot.length ? 'mt' : ''}"><h2>人員與本月工時<span class="r">${people.length} 位・遲到 ${M.lateN} 次</span></h2>
      <div class="scroll"><table><thead><tr><th>姓名</th><th>角色・組別</th><th>類型</th><th class="n">時薪</th><th class="n">本月工時</th><th class="n">薪資（估）</th><th></th></tr></thead><tbody>${people.map((s) => `<tr class="${s.id === D.me.id ? 'cur' : ''}"><td><b>${esc(s.name)}</b><br><span class="note">${esc(s.title)}${s.pinTemp ? '・還沒改 PIN' : ''}</span></td><td>${L.ROLE[s.role]}・${L.AREA[s.area]}</td><td>${s.area === 'owner' ? '—' : s.ft ? '全職' : `兼職 ≤${s.cap}h`}</td><td class="n">${s.wage ? money(s.wage) : '—'}${D.mgr && L.lowWage(s) ? '<br><b class="dn">低於基本工資</b>' : ''}</td><td class="n">${(M.hours[s.id] || 0).toFixed(1)}</td><td class="n">${s.wage ? money((M.hours[s.id] || 0) * s.wage) : '—'}</td><td>${editable(s) ? `<button class="btn sm" data-act="staffEdit" data-id="${s.id}">編輯</button>` : s.id === D.me.id ? '<button class="btn sm" data-act="pin">改我的 PIN</button>' : ''}</td></tr>`).join('')}</tbody><tfoot><tr><td colspan="5"><b>本月人力成本（打卡）</b></td><td class="n"><button class="lnk" ${whyAttr('mLabor', '')}><b>${money(M.labor)}</b></button></td><td></td></tr></tfoot></table></div>
      <p class="note mt">有薪工時：超過 4 小時扣 30 分鐘休息、超過 8.5 小時扣 1 小時；加班費、勞健保另計。${owner ? '' : '店長與老闆的帳號由老闆設定。'}</p>
      ${off.length ? `<p class="note mt">已停用：${off.map((s) => esc(s.name)).join('、')}（打卡與薪資紀錄保留）</p>` : ''}</section>
    <section class="pn mt"><h2>可上班時段<span class="r">員工自己登記，店長也可以幫忙改</span></h2>
      <div class="scroll"><table class="sched"><thead><tr><th>員工</th>${OS.WEEK.map((w) => `<th>週${w}</th>`).join('')}</tr></thead><tbody>${L.crew(st).map((s) => `<tr><td><b>${esc(s.name)}</b></td>${OS.WEEK.map((w, d) => { const v = (st.avail[s.id] || [])[d] || 'all'; return `<td><select class="mini" data-avail="${d}" data-sid="${s.id}" aria-label="${esc(s.name)} 週${w}">${Object.entries(S.availName).map(([k, n]) => `<option value="${k}" ${v === k ? 'selected' : ''}>${n}</option>`).join('')}</select></td>`; }).join('')}</tr>`).join('')}</tbody></table></div></section>
    <section class="pn mt"><h2>本週打卡紀錄<span class="r">${weekAtt.length} 筆</span></h2>
      ${weekAtt.length ? `<div class="scroll"><table><thead><tr><th>日期</th><th>員工</th><th class="n">上班</th><th class="n">下班</th><th class="n">有薪工時</th><th>狀態</th></tr></thead><tbody>${weekAtt.map((a) => { const sh = st.shifts.find((x) => x.id === a.shift); return `<tr><td>${L.dayLabel(a.date)}</td><td>${nm(st, a.sid)}</td><td class="n">${hm(a.in)}</td><td class="n">${a.out != null ? hm(a.out) : '—'}</td><td class="n">${OS.workH({ s: 0, e: L.workMin(a, D.now) }).toFixed(1)}</td><td>${a.late > 5 ? `<span class="chip red">遲到 ${a.late} 分</span>` : ''}${!sh ? '<span class="chip amber">沒有排班</span>' : ''}${a.fixedBy ? '<span class="chip">補登</span>' : ''}${a.out == null && a.date === D.now.date ? '<span class="chip green">上班中</span>' : ''}</td></tr>`; }).join('')}</tbody></table></div>` : '<p class="empty">本週還沒有打卡紀錄。</p>'}</section>`;
  };

  /* ================= 知識中心 ================= */
  V.sop = function sop(st, D) {
    const a = ui.ans;
    // 店長：大家問了、知識庫查不到的問題（同一題問幾次、誰問的），寫成 SOP 後會自動從清單拿掉
    const sq = D.mgr ? L.sopq(st) : null;
    const pend = sq && sq.qs && sq.qs.length ? `<section class="pn mt"><h2>還沒有答案的問題<span class="r">${sq.qs.length} 題</span></h2><div class="list">${sq.qs.map((x) => `<div class="li"><div class="m"><b>${esc(x.q)}</b><p>${x.who.length ? x.who.map((id) => nm(st, id)).join('、') : '之前問的'}・問了 ${x.n} 次・${L.md(x.date)}</p></div><button class="btn sm" data-act="docNew" data-q="${esc(x.q)}">寫成 SOP</button></div>`).join('')}</div><p class="note mt">寫好的 SOP 查得到這題，就會從清單拿掉；全部補齊後「補充 SOP」任務也會消失。</p></section>` : '';
    return `${head(st, D, '知識中心', 'SOP 問答與文件', D.mgr ? '<button class="btn sm" data-act="docNew">新增 SOP</button>' : '')}
    <section class="pn"><h2>今天想找什麼答案？</h2>
      <form class="ask" data-form="ask"><input id="q" name="q" type="search" placeholder="例如：客人說湯太鹹怎麼辦？" autocomplete="off" value="${a ? esc(a.q) : ''}"><button class="btn p" type="submit">問</button></form>
      <div class="filters mt">${S.quickAsks.map((q) => `<button data-act="qa" data-q="${esc(q)}" aria-pressed="false">${esc(q)}</button>`).join('')}</div>
      ${a ? (a.doc ? `<div class="ans"><p class="note">出自 ${esc(a.doc.id)}《${esc(a.doc.title)}》${esc(a.doc.ver)}</p><ol>${a.all.map((s) => `<li class="${a.steps.some((x) => x.i === s.i) ? 'hit' : ''}">${esc(s.s)}</li>`).join('')}</ol><p class="mt"><button class="btn sm" data-act="doc" data-id="${esc(a.doc.id)}">打開完整文件</button></p></div>` : '<div class="ans"><b>知識庫還沒有這個答案。</b><p class="note">已轉成店長任務「補充 SOP」。現在先問店長或組長。</p></div>') : ''}
    </section>${pend}
    <section class="pn mt"><h2>文件<span class="r">${st.docs.length} 份</span></h2>
      <div class="docs">${st.docs.map((d) => `<button class="doc" data-act="doc" data-id="${esc(d.id)}"><div class="meta"><span class="code">${esc(d.id)}</span><span>${esc(S.docCats[d.cat] || d.cat)}</span></div><h3>${esc(d.title)}</h3><div class="meta">${esc(d.ver)}・${d.steps.length} 個步驟</div></button>`).join('')}</div></section>
    ${st.qa.length ? `<section class="pn mt"><h2>${D.mgr ? '大家最近問了什麼' : '我最近問過'}</h2><div class="list">${st.qa.slice(0, 10).map((q) => `<div class="li"><span class="tm">${L.md(q.date)}</span><div class="m"><b>${esc(q.q)}</b><p>${nm(st, q.who)}・${q.doc ? `找到 ${esc(q.doc)}` : '<span class="dn">查不到 → 補充 SOP</span>'}</p></div></div>`).join('')}</div></section>` : ''}`;
  };

  /* ================= 設定 ================= */
  V.settings = function settings(st, D) {
    const s = st.store;
    const owner = D.rank >= 3;
    const tasks = st.tasks.filter((t) => !t.date).slice().sort((a, b) => L.dayMin(a.due, D.now.cut) - L.dayMin(b.due, D.now.cut));
    return `${head(st, D, '設定', '門市、每日任務、備份')}
    <div class="g g2">
      <section class="pn"><h2>門市</h2>
        <label class="field">門市名稱<input id="set-name" maxlength="24" value="${esc(s.name)}"></label>
        <div class="two"><label class="field">每日營收目標（元）<input id="set-target" type="number" min="0" value="${s.target}"></label><label class="field">平常一天幾單<input id="set-base" type="number" min="0" value="${s.base}"></label></div>
        <label class="field">每人每小時可處理幾單（算需要人數）<input id="set-cap" type="number" min="3" max="40" step="1" value="${s.capacity}"></label>
        <label class="field">幾點換日（過了這個時間才算新的一天）<select id="set-day">${[0, 1, 2, 3, 4, 5, 6].map((h) => `<option value="${h * 60}" ${L.cutOf(st) === h * 60 ? 'selected' : ''}>凌晨 ${hm(h * 60)}${h === 4 ? '（預設）' : ''}</option>`).join('')}</select></label>
        <p class="note">例如 4:00 換日：週五的班做到週六 01:30、週六 00:20 才日結，都算週五。</p>
        <div class="mt"><button class="btn p" data-act="settings">儲存</button></div>
        <p class="note mt">「平常一天幾單」只在還沒有日結資料時用；有了日結之後，預估會改用近 4 週同星期的平均。</p></section>
      <section class="pn"><h2>資料<span class="r">${esc(OS.lapp ? OS.lapp.where() : '')}</span></h2>
        ${st.demo ? '<p class="note">試用模式：範例資料只存在這台裝置，不會影響正式資料。要從頭再來，按上方試用列的「重設」。</p><div class="mt" style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-act="export">下載範例資料</button><button class="btn" data-act="demoExit">離開試用</button></div>'
    : `<p class="note">${OS.lapp && OS.lapp.mode === 'server' ? '資料存在伺服器，全店的手機看到的是同一份。' : '單機模式：資料只存在這台裝置的瀏覽器。要讓全店手機共用，請部署到伺服器（見說明文件）。'}</p>
        <div class="mt" style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-act="export">下載備份</button>${owner ? '<label class="btn">還原備份<input type="file" id="restore" accept="application/json" hidden></label>' : ''}<a class="btn" href="?demo=1">開啟試用模式（範例店）</a></div>
        ${owner ? '<p class="mt"><button class="btn" data-act="wipe">清除全部資料、重新開始</button></p>' : ''}`}</section>
    </div>
    <section class="pn mt"><h2>每日任務<span class="r"><button class="btn sm p" data-act="taskNew">新增任務</button></span></h2>
      <div class="list">${tasks.map((t) => `<div class="li"><span class="tm">${hm(t.due)}</span><div class="m"><b>${esc(t.title)}</b><p>${S.areas[t.area] || '全員'}${t.sop ? `・${esc(t.sop)}` : ''}</p></div><button class="btn sm" data-act="taskEdit" data-id="${t.id}">編輯</button></div>`).join('') || '<p class="empty">還沒有每日任務。</p>'}</div></section>`;
  };

  /* ================= 對話框 ================= */
  V.shiftModal = function shiftModal(st, D, a) {
    const sh = a.id ? st.shifts.find((x) => x.id === a.id) : null;
    const sid = sh ? sh.sid : a.sid;
    const date = sh ? sh.date : a.date;
    const s = L.staffOf(st, sid);
    const d = L.dowOf(date);
    const av = (st.avail[sid] || [])[d] || 'all';
    const s0 = sh ? sh.s : av === 'am' ? 10 * 60 + 30 : 17 * 60;
    const e0 = sh ? sh.e : av === 'am' ? 14 * 60 + 30 : 21 * 60;
    const p = D.v.shifts.find((x) => x.id === (sh && sh.id));
    const iss = p ? Sch.law(D.v, p.w).issues.filter((i) => i.id === sh.id) : [];
    const lv = st.leaves.find((l) => l.sid === sid && l.date === date && l.st === 'pending');
    return `<h2>${sh ? '調整班別' : '加班'}：${esc(s.name)}</h2><p class="note">${L.dayLabel(date)}・時薪 ${money(s.wage)}・可上班：${S.availName[av]}${sh && sh.draft ? '・草稿' : ''}</p>
      ${iss.map((i) => `<p class="warnbox ${i.lvl}">${esc(i.rule)}：${esc(i.text)}</p>`).join('')}${lv ? `<p class="warnbox">這天有待核准的請假${lv.why ? `（${esc(lv.why)}）` : ''}</p>` : ''}
      <div class="two"><label class="field">上班<select id="sh-s">${times(7 * 60, 1440 + D.now.cut - 30, s0)}</select></label><label class="field">下班<select id="sh-e">${times(8 * 60, Math.max(1440 + D.now.cut, e0), e0)}</select></label></div>
      <div class="filters mt">${S.templates.map((t) => `<button data-act="tpl" data-s="${t.s}" data-e="${t.e}" aria-pressed="false">${t.k} ${hm(t.s)}–${hm(t.e)}</button>`).join('')}</div>
      <p class="note">存檔時會做勞基法檢查；${sh && !sh.draft ? '已發布的班修改後會通知當事人。' : '草稿發布前員工看不到。'}</p>
      <div class="acts">${sh ? `<button class="btn" data-act="shiftDel" data-id="${sh.id}">刪除這個班</button>` : ''}<button class="btn" data-act="close">取消</button><button class="btn p" data-act="shiftSave" data-id="${sh ? sh.id : ''}" data-sid="${sid}" data-date="${date}">存檔</button></div>`;
  };
  V.swapModal = function swapModal(st, D, id) {
    const sh = st.shifts.find((x) => x.id === id);
    const d = L.dowOf(sh.date);
    const mates = L.crew(st).filter((s) => s.id !== sh.sid && s.area !== 'manager'
      && !st.shifts.some((x) => x.sid === s.id && x.date === sh.date && x.s < sh.e && x.e > sh.s)
      && !st.leaves.some((l) => l.sid === s.id && l.date === sh.date && l.st !== 'no'));
    return `<h2>申請換班</h2><p class="note">${L.dayLabel(sh.date)} ${hm(sh.s)}–${hm(sh.e)}・依 HR-01，先找好代班同事</p>
      <label class="field">代班同事<select id="sw-to">${mates.map((s) => `<option value="${s.id}">${esc(s.name)}（${esc(s.title)}・${S.availName[(st.avail[s.id] || [])[d] || 'all']}）</option>`).join('')}</select></label>
      <label class="field">原因<input id="sw-why" maxlength="40" placeholder="例如：學校考試"></label>
      <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="swapSend" data-id="${id}" ${mates.length ? '' : 'disabled'}>送出申請</button></div>`;
  };
  V.staffModal = function staffModal(st, D, id) {
    const s = id ? L.staffOf(st, id) : { name: '', title: '', role: 'staff', area: 'floor', wage: 196, ft: false, cap: 24 };
    const owner = D.rank >= 3;
    const roles = owner ? ['staff', 'manager', 'owner'] : ['staff'];
    return `<h2>${id ? '編輯' : '新增'}人員</h2>
      <div class="two"><label class="field">姓名<input id="sf-name" maxlength="12" value="${esc(s.name)}"></label><label class="field">職稱<input id="sf-title" maxlength="10" value="${esc(s.title)}" placeholder="例如：外場兼職"></label></div>
      <div class="two"><label class="field">角色<select id="sf-role">${roles.map((r) => `<option value="${r}" ${s.role === r ? 'selected' : ''}>${L.ROLE[r]}</option>`).join('')}</select></label><label class="field">組別<select id="sf-area">${['floor', 'kitchen', 'manager'].map((k) => `<option value="${k}" ${s.area === k ? 'selected' : ''}>${L.AREA[k]}</option>`).join('')}</select></label></div>
      <div class="two"><label class="field">時薪（元，2026 年基本工資 ${L.MIN_WAGE}）<input id="sf-wage" type="number" min="0" value="${s.wage}"></label><label class="field">類型<select id="sf-ft"><option value="1" ${s.ft ? 'selected' : ''}>全職（每週 40 小時）</option><option value="0" ${s.ft ? '' : 'selected'}>兼職</option></select></label></div>
      <label class="field">兼職每週最多幾小時<input id="sf-cap" type="number" min="0" max="60" value="${s.cap || 24}"></label>
      <label class="field">${id ? '重設 PIN（6–8 位數字，不改就留空）' : '登入 PIN（6–8 位數字）'}<input id="sf-pin" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password" placeholder="${id ? '留空＝不改' : '例如 482915'}"></label>
      <p class="note">${owner ? '' : '店長只能新增或修改員工。'}PIN 交給本人，第一次登入會請他改成自己的。</p>
      <div class="acts">${id ? `<button class="btn" data-act="staffOff" data-id="${id}">停用</button>` : ''}<button class="btn" data-act="close">取消</button><button class="btn p" data-act="staffSave" data-id="${id || ''}">存檔</button></div>`;
  };
  V.ingModal = function ingModal(st, D, id) {
    const i = id ? st.ing.find((x) => x.id === id) : { name: '', unit: 'kg', stock: '', safety: '', par: '', cost: '', sup: '', lead: 240, step: 1 };
    return `<h2>${id ? '編輯' : '新增'}食材</h2>
      <div class="two"><label class="field">名稱<input id="ig-name" maxlength="16" value="${esc(i.name)}"></label><label class="field">單位<input id="ig-unit" maxlength="4" value="${esc(i.unit)}" placeholder="kg、包、顆"></label></div>
      <div class="three"><label class="field">安全量<input id="ig-safety" type="number" min="0" step="any" value="${i.safety}"></label><label class="field">標準量<input id="ig-par" type="number" min="0" step="any" value="${i.par}"></label><label class="field">叫貨單位<input id="ig-step" type="number" min="0.1" step="any" value="${i.step}"></label></div>
      <div class="three"><label class="field">單價（元）<input id="ig-cost" type="number" min="0" step="any" value="${i.cost}"></label><label class="field">供應商<input id="ig-sup" maxlength="16" value="${esc(i.sup)}"></label><label class="field">到貨要幾分鐘<input id="ig-lead" type="number" min="0" value="${i.lead}"></label></div>
      ${id ? '' : '<label class="field">目前庫存<input id="ig-stock" type="number" min="0" step="any" placeholder="0"></label>'}
      <p class="note">低於安全量會提醒；叫貨建議會補到標準量。之後的庫存請用「盤點」更新。</p>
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
      <div class="three"><label class="field">幾點前<select id="tk-due">${times(8 * 60, 1440 + D.now.cut - 30, Math.round(L.dayMin(t.due, D.now.cut) / 30) * 30)}</select></label><label class="field">誰做<select id="tk-area">${['all', 'kitchen', 'floor', 'manager'].map((k) => `<option value="${k}" ${t.area === k ? 'selected' : ''}>${S.areas[k]}</option>`).join('')}</select></label><label class="field">對應 SOP<select id="tk-sop"><option value="">—</option>${st.docs.map((d) => `<option value="${esc(d.id)}" ${t.sop === d.id ? 'selected' : ''}>${esc(d.id)} ${esc(d.title)}</option>`).join('')}</select></label></div>
      ${id ? '' : '<label class="field" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" id="tk-today"> 只有今天（不勾＝每天）</label>'}
      <div class="acts">${id ? `<button class="btn" data-act="taskDel" data-id="${id}">刪除</button>` : ''}<button class="btn" data-act="close">取消</button><button class="btn p" data-act="taskSave" data-id="${id || ''}">存檔</button></div>`;
  };
  V.docModal = function docModal(st, D, id, edit, seed) {
    const d = id ? st.docs.find((x) => x.id === id) : { cat: 'SOP', title: seed ? String(seed).slice(0, 30) : '', steps: [], kw: [] }; // seed：從「還沒有答案的問題」按進來
    if (!d) return '<h2>找不到文件</h2><div class="acts"><button class="btn" data-act="close">關閉</button></div>';
    if (!edit) {
      const ts = D.tasks.filter((t) => t.sop === id);
      return `<h2>${esc(d.title)}</h2><p class="note">${esc(d.id)}・${esc(S.docCats[d.cat] || d.cat)}・${esc(d.ver)}</p><ol class="mt">${d.steps.map((s) => `<li style="margin:6px 0">${esc(s)}</li>`).join('')}</ol>${ts.length ? `<h3 class="mt" style="font-size:15px">今天用到這份文件的任務</h3><div class="list">${ts.map((t) => `<div class="li"><span class="tm">${hm(t.due)}</span><div class="m"><b>${esc(t.title)}</b><p>${t.done ? `已完成・${nm(st, t.done.by)}` : t.overdue ? '逾時' : '待辦'}</p></div></div>`).join('')}</div>` : ''}<div class="acts">${D.mgr ? `<button class="btn" data-act="docEdit" data-id="${esc(d.id)}">編輯</button>` : ''}<button class="btn p" data-act="close">關閉</button></div>`;
    }
    return `<h2>${id ? `編輯 ${esc(d.id)}` : '新增 SOP'}</h2>
      <div class="two"><label class="field">標題<input id="dc-title" maxlength="30" value="${esc(d.title)}"></label><label class="field">分類<select id="dc-cat">${Object.entries(S.docCats).map(([k, n]) => `<option value="${k}" ${d.cat === k ? 'selected' : ''}>${k} ${n}</option>`).join('')}</select></label></div>
      <label class="field">步驟（一行一個）<textarea id="dc-steps" rows="7">${esc(d.steps.join('\n'))}</textarea></label>
      <label class="field">關鍵字（用逗號分開，問答會用）<input id="dc-kw" value="${esc((d.kw || []).filter((k) => k !== d.title).join('、'))}"></label>
      <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="docSave" data-id="${id ? esc(id) : ''}">存檔並通知</button></div>`;
  };
  V.noteModal = () => `<h2>發布公告</h2><label class="field">標題<input id="nt-title" maxlength="30" placeholder="例如：週末加推酸辣湯餃"></label><label class="field">內容<textarea id="nt-body" rows="4" maxlength="300"></textarea></label><p class="note">發布後通知全店，並看得到誰已讀。</p><div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="noteSend">發布</button></div>`;
  V.pinModal = () => `<h2>更改我的 PIN</h2><p class="note">新 PIN 要 6–8 位數字。改了之後，其他裝置需要重新登入。</p>
    <div class="two"><label class="field">新 PIN<input id="pn-1" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password"></label><label class="field">再輸入一次<input id="pn-2" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password"></label></div>
    <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="pinSave">儲存</button></div>`;
  // 臨時 PIN 清單：伺服器只存雜湊，這是唯一一次看得到明碼
  V.tempPins = (list, why) => `<h2>臨時 PIN（只顯示這一次）</h2><p class="note">${esc(why)}請抄下來私下交給本人；第一次登入時系統會要他先改成自己的 PIN，改之前什麼都不能做。關掉之後就看不到了，忘了的話到「人員」→ 編輯 → 重設 PIN。</p>
    <div class="scroll"><table id="temp-pins"><thead><tr><th>姓名</th><th>職稱</th><th class="n">臨時 PIN</th></tr></thead><tbody>${list.map((p) => `<tr><td><b>${esc(p.name)}</b></td><td>${esc(p.title || '')}</td><td class="n"><b data-pin="${esc(p.name)}">${esc(p.pin)}</b></td></tr>`).join('')}</tbody></table></div>
    <div class="acts"><button class="btn p" data-act="close">我抄好了</button></div>`;
  V.inbox = (st, D) => `<h2>通知<span class="r">${D.mgr ? '<button class="btn sm" data-act="noteNew">發布公告</button>' : ''}</span></h2>
    ${st.notes.length ? `<h3 class="mt" style="font-size:15px">公告</h3><div class="list">${st.notes.slice(0, 5).map((n) => { const read = n.read.includes(D.me.id); return `<div class="li"><span class="chip ${read ? '' : 'red'}">${read ? '已讀' : '新'}</span><div class="m"><b>${esc(n.title)}</b><p>${esc(n.body)}</p><p>${L.md(n.date)}・${nm(st, n.by)}${D.mgr ? `・${n.read.length}/${L.active(st).length} 人已讀` : ''}</p></div>${read ? '' : `<button class="btn sm" data-act="readNote" data-id="${n.id}">已讀</button>`}</div>`; }).join('')}</div><h3 class="mt" style="font-size:15px">訊息</h3>` : ''}<div class="list">${D.msgs.filter((m) => !(st.notes.length && /^【公告】/.test(m.text))).slice(0, 60).map((m) => `<div class="msg"><div class="h"><span class="to">給 ${esc(({ all: '全體', manager: '店長', owner: '老闆', kitchen: '廚房組', floor: '外場組' })[m.to] || (m.to === D.me.id ? '你' : (L.staffOf(st, m.to) || { name: '' }).name))}</span><span class="tm">${L.stamp(m.date, m.t)}</span></div><p>${esc(m.text)}</p></div>`).join('') || '<p class="empty">目前沒有通知。</p>'}</div>
    ${D.mgr && st.log.length ? `<h3 class="mt" style="font-size:15px">操作紀錄</h3><div>${st.log.slice(0, 40).map((l) => `<div class="lg"><div class="h"><span class="tm">${L.stamp(l.date, l.t)}</span><b>${esc(l.text)}</b></div>${l.chain.length ? `<ol>${l.chain.map((c) => `<li>${esc(c)}</li>`).join('')}</ol>` : ''}</div>`).join('')}</div>` : ''}
    <div class="acts"><button class="btn p" data-act="close">關閉</button></div>`;

  /* ================= 數字說明（點任何數字） ================= */
  const chip = (r) => `<button class="lk" ${whyAttr(r.k, r.a)}><span>${esc(r.label)}</span>${r.value ? `<b>${esc(r.value)}</b>` : ''}</button>`;
  V.why = (st, D, n, canBack) => `<div class="why">
    <p class="note">數字說明</p><h2>${esc(n.title)}</h2><p class="whyv">${esc(n.value)}</p>
    <h3>怎麼算</h3><ol class="calc">${n.calc.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>
    ${n.why.length ? `<h3>為什麼／代表什麼</h3><ul class="reason">${n.why.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    <div class="links">
      <div><h3>從這些數字來</h3>${n.from.length ? `<div class="lks">${n.from.map(chip).join('')}</div>` : '<p class="note">這是輸入的資料（打卡、日結、盤點、設定），不是算出來的。</p>'}</div>
      <div><h3>會影響這些數字</h3>${n.to.length ? `<div class="lks">${n.to.map(chip).join('')}</div>` : '<p class="note">這是最後的結果。</p>'}</div>
    </div>
    <div class="acts">${canBack ? '<button class="btn" data-act="whyBack">‹ 上一個</button>' : ''}${n.todo.map((t) => (t.act ? `<button class="btn p" data-act="${esc(t.act)}" data-id="${esc(t.id)}">${esc(t.text)}</button>` : `<button class="btn p" data-act="go" data-v="${esc(t.view)}">${esc(t.text)}</button>`)).join('')}<button class="btn" data-act="close">關閉</button></div></div>`;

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
      <div class="three">${f('dine', '內用', v.dine, '選填')}${f('take', '外帶', v.take, '選填')}${f('deliv', '外送', v.deliv, '選填')}</div>
      <label class="field">備註<input id="cm-note" maxlength="80" value="${esc(v.note || '')}" placeholder="例如：下雨、附近有活動"></label>
      <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="closeSend">${cur ? '更新日結' : '完成日結'}</button></div>`;
  };
  // 照建議叫貨：每項補到標準量（已扣在途），勾選後一次送出
  V.orderAllModal = (st, D, ids) => {
    const list = D.inv.filter((i) => i.sug > 0);
    if (!list.length) return '<h2>照建議叫貨</h2><p class="note">每項都已經在標準量（含在途），現在不用叫貨。</p><div class="acts"><button class="btn p" data-act="close">關閉</button></div>';
    const pick = ids ? String(ids).split(',') : null;
    const on = (i) => !pick || pick.includes(i.id);
    const eta = (i) => { const e = D.now.min + (i.lead || 0); return e < 1440 + D.now.cut ? `${OS.hmd(e)} 到` : '明天到'; };
    return `<h2>照建議叫貨<span class="r note">每項補到標準量（已扣在途）</span></h2>
      <div class="scroll"><table><thead><tr><th><span class="vh">要叫</span></th><th>食材</th><th class="n">現有</th><th class="n">叫</th><th class="n">金額</th><th>供應商</th></tr></thead><tbody>${list.map((i) => `<tr><td><input type="checkbox" data-oa="${i.id}" data-cost="${i.sug * i.cost}" ${on(i) ? 'checked' : ''} aria-label="叫 ${esc(i.name)}"></td><td>${esc(i.name)}${i.status === 'low' || i.status === 'out' ? ' <span class="chip red">低</span>' : ''}</td><td class="n">${qty(Math.max(0, i.stock), i.unit)}${i.inQty ? `<br><span class="note">在途 ${qty(i.inQty, i.unit)}</span>` : ''}</td><td class="n">${qty(i.sug, i.unit)}</td><td class="n">${money(i.sug * i.cost)}</td><td>${esc(i.sup)}<br><span class="note">${eta(i)}</span></td></tr>`).join('')}</tbody></table></div>
      <p class="note mt">勾選的一次送出（每項一張叫貨單），並通知廚房驗收。合計 <b id="oa-sum">${money(list.filter(on).reduce((n, i) => n + i.sug * i.cost, 0))}</b></p>
      <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="orderAllSend">送出叫貨</button></div>`;
  };
})();
