/* 一鍵排班的分析過程：按下一鍵排班之後，照這次真的排班紀錄（st.autoRun，live.js 存的）一步一步演出來：
   ① 預估：每天幾單、要幾人時 → ② 人力：誰可以排 → ③ 排班：每個班照排的順序落進週表，缺人的格子一格一格補起來
   → ④ 勞基法檢查 → ⑤ 結果和接下來的操作（一鍵配對、發布並通知）。
   數字全部來自紀錄，和數字說明（live-why.js 的 autoRun）同一份；只動畫面，不動資料。
   系統設定「減少動態效果」時直接顯示最後結果；隨時可以按「略過動畫」。 */
(function () {
  const OS = window.OS;
  const L = OS.live;
  const Sch = OS.sched;
  const V = OS.lv;
  const { hm, money, sum } = OS;
  const esc = (s) => OS.esc(s);
  const W = (k, a) => V.whyAttr(k, a);
  const calm = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const STAGES = ['預估', '人力', '排班', '勞基法', '完成'];
  const PHX = {
    1: '從預估最忙的一天排起：打烊的日結、叫貨要店長做',
    2: '每天 09:30 要有一位廚房全職先備料',
    3: '每次挑「補到最多缺人的小時、多出來最少、最省」的人和班別',
  };
  const nm = (st, sid) => { const s = L.staffOf(st, sid); return s ? s.name : '（已離職）'; };
  // 週表從 09:00 畫到 22:00，營業的每個小時一格
  const T0 = 9 * 60;
  const T1 = 22 * 60;
  const pos = (m) => Math.round(((Math.min(T1, Math.max(T0, m)) - T0) / (T1 - T0)) * 1000) / 10;
  const cls = (short) => (short >= 2 ? 's2' : short === 1 ? 's1' : short <= -2 ? 'x' : ''); // 和排班頁的人力需求表同一套顏色
  const h1 = (x) => Math.round(x * 10) / 10;

  // 所有班（已經過的日子留下來的＋這次排的），每天重疊的班並排成幾條
  function model(R) {
    const list = R.kept.map(([sid, d, s, e]) => ({ sid, d, s, e, kept: true })).concat(R.steps.map((x, i) => ({ sid: x[1], d: x[2], s: x[3], e: x[4], ph: x[0], i, x })));
    const lanes = OS.WEEK.map((_, d) => {
      const ends = [];
      list.filter((y) => y.d === d).sort((a, b) => a.s - b.s || a.e - b.e).forEach((y) => {
        let k = ends.findIndex((t) => t <= y.s);
        if (k < 0) { k = ends.length; ends.push(0); }
        ends[k] = y.e;
        y.lane = k; // eslint-disable-line no-param-reassign
      });
      return Math.max(1, ends.length);
    });
    return { list, lanes };
  }

  const stepText = (st, R, x) => {
    const [ph, sid, d, s, e, gain, waste, kg, fit] = x;
    const who = nm(st, sid);
    const when = `週${OS.WEEK[d]} ${hm(s)}–${hm(e)}`;
    if (ph === 1) return `${when} ${who}：店長收店`;
    if (ph === 2) return `${when} ${who}：廚房備料`;
    const bits = [`補 ${gain} 小時缺口`];
    if (kg) bits.push(`廚房 ${kg} 小時`);
    if (waste) bits.push(`多 ${waste} 小時`);
    if (fit >= 0) bits.push(`適合度 ${Math.round(fit * 100)}%`);
    return `${when} ${who}：${bits.join('、')}`;
  };

  /* ---------- 畫面：五個階段一次產生，播放時切換 ---------- */
  V.autoAnim = function autoAnim(st, D) {
    const R = st.autoRun;
    if (!R) return '<p class="empty">還沒有一鍵排班的紀錄</p>';
    const w = L.autoWeek(R, D);
    const M = model(R);
    const H = OS.HOURS;
    const dayN = R.fc.map((f) => sum(f));
    const needN = R.need.map((f) => sum(f));
    const live = R.fc.map((_, d) => d).filter((d) => d >= R.from);
    const maxN = Math.max(1, ...live.map((d) => dayN[d]));
    const top = live.slice().sort((a, b) => dayN[b] - dayN[a])[0];
    const date = (d) => L.addDays(R.mon, d);
    const wk = w == null ? `${L.md(R.mon)} 那週` : w ? '下週' : '本週';
    const byArea = {};
    R.crew.forEach((c) => { byArea[c[3]] = (byArea[c[3]] || 0) + 1; });
    const X = R.res;

    const fc = `<div class="aa-fc">${OS.WEEK.map((wd, d) => `<button class="aa-fd${d < R.from ? ' past' : ''}${d === top ? ' top' : ''}" ${W('autoRun', `d${d}`)} style="--h:${Math.round((dayN[d] / maxN) * 100)}%;--i:${d}">
        <span class="v">${d < R.from ? '已過' : `${dayN[d]} 單`}</span><span class="bar"><i></i></span><span class="l">週${wd}<small>${L.md(date(d))}</small></span><span class="n">${d < R.from ? '班不動' : `需 ${needN[d]} 人時`}</span><em>${d === top ? '最忙' : ''}</em><span class="vh">：看怎麼算</span></button>`).join('')}</div>
      <p class="aa-cap"><button class="lnk" ${W('autoRun', '')}>${R.from ? `週${OS.WEEK[R.from]}起` : '整週'}預估 ${sum(live, (d) => dayN[d])} 單、需要 ${sum(live, (d) => needN[d])} 人時</button>：每小時需要人數＝預估單量 ÷ 每人每小時 ${R.cap} 單 ＋ 1，最少 2 人</p>`;

    // 每個人一張卡：可以排幾天、請假，加上平常的習慣；點了看這個人的排班習慣
    const hab = !!(V.habit && L.habit);
    const ww = w == null ? '' : w;
    const pp = (sid, i, body, from) => (hab && L.staffOf(st, sid)
      ? `<button type="button" class="aa-pp" style="--i:${i}" data-act="habit" data-id="${esc(sid)}" data-w="${ww}" data-from="${from}">${body}<span class="aa-hb">${esc(V.habitShort(st, D, sid))}</span>${V.habitDots(st, D, sid)}<span class="aa-go">看習慣 ›</span></button>`
      : `<div class="aa-pp" style="--i:${i}">${body}</div>`);
    const crew = `<div class="aa-crew">${R.crew.map(([sid, ft, , area, days, lv], i) => pp(sid, i, `<b>${esc(nm(st, sid))}</b><span>${esc(OS.SEED.areas[area] || area)}・${ft ? '全職' : '兼職'}</span><span>可排 ${days} 天${lv ? `・<b class="dn">請假 ${lv} 天</b>` : ''}</span>`, 'aa1')).join('')}</div>
      <p class="aa-cap"><button class="lnk" ${W('autoRun', 'crew')}>${R.crew.length} 人：${Object.entries(byArea).map(([a, n]) => `${OS.SEED.areas[a] || a} ${n}`).join('、')}</button>；照可上班時段、請假和工時上限排${R.pref ? '，同樣能補時先排常上這個時段的人' : ''}${hab ? '。點一個人看他平常大部分怎麼上班' : ''}</p>`;

    const axis = [9, 12, 15, 18, 21].map((h) => `<span style="top:${pos(h * 60)}%">${h}</span>`).join('');
    const cols = OS.WEEK.map((wd, d) => `<div class="aa-col${d < R.from ? ' past' : ''}"><div class="aa-dh">週${wd}</div><div class="aa-tl">
        ${H.map((h, i) => `<i class="aa-c ${cls(R.need[d][i])}" data-c="${d}-${i}" style="top:${pos(h * 60)}%;height:${pos(T0 + 60)}%"></i>`).join('')}
        ${M.list.filter((y) => y.d === d).map((y) => `<b class="aa-b${y.kept ? ' on kept' : ''}" ${y.kept ? '' : `data-b="${y.i}"`} style="top:${pos(y.s)}%;height:${h1(pos(y.e) - pos(y.s))}%;left:${h1((y.lane / M.lanes[d]) * 100)}%;width:${h1(100 / M.lanes[d])}%"></b>`).join('')}
      </div></div>`).join('');
    const grid = `<div class="aa-ph" data-ph></div>
      <div class="aa-wk"><div class="aa-ax" aria-hidden="true">${axis}</div><div class="aa-cols">${cols}</div></div>
      <div class="legend aa-lg"><span><i style="background:var(--redbg);outline:1px solid var(--red)"></i>缺 1 人</span><span><i style="background:color-mix(in srgb,var(--red) 38%,var(--bg))"></i>缺 2 人以上</span><span><i style="background:var(--sf)"></i>剛好</span><span><i style="background:var(--amberbg)"></i>多 2 人以上</span><span><i class="aa-lb"></i>排好的班</span></div>
      <div class="aa-ct"><span><b data-n="n">0</b> 個班</span><span><b data-n="h">0</b> 小時</span><span>時段足夠 <b data-n="ok">0</b>/${X.slots}</span><span>成本 <b data-n="cost">${money(0)}</b></span></div>
      <div class="meter aa-m"><i data-n="okm" style="width:0%"></i></div>
      <p class="aa-log" data-log>&nbsp;</p>`;

    const law = `<ul class="aa-law">${L.AUTO_RULES.map((r, i) => { const x = L.autoRule(R, r); return `<li style="--i:${i}" class="${x.bad ? 'bad' : x.n ? 'warn' : 'ok'}"><span class="ic" aria-hidden="true">${x.n ? '!' : '✓'}</span><span class="t">${esc(r.t)}</span><span class="r">${x.text}</span></li>`; }).join('')}</ul>
      <p class="aa-cap"><button class="lnk" ${W('autoRun', 'law')}>勞基法：${X.bad ? `${X.bad} 項違規` : '沒有違規'}${X.warn ? `・${X.warn} 項提醒` : ''}</button>；排的時候每個班都先檢查，過不了就換人，排完再整週檢查一次</p>`;

    // 接下來的操作：照現在的資料（一鍵配對預覽、發布狀態、通知管道）
    let ops = '<p class="note">這週已經過了，不能再調整。</p>';
    if (w != null) {
      const fp = L.fillPreview ? L.fillPreview(st, D.now, D.me.id, w) : null;
      const pub = !!D.v.pubW[w];
      const n = Sch.shifts(D.v, w).length;
      const crewNow = L.crew(st);
      const mailN = crewNow.filter((s) => s.email).length;
      const lineN = crewNow.filter((s) => s.line).length;
      const fillTxt = !fp || !fp.has ? '先一鍵排班，再補缺人的時段。' : fp.list.length ? `<button class="lnk" ${W('fillPre', w)}>從備選人力補 ${fp.list.length} 個班：缺的人時 ${fp.before} → ${fp.after}</button>` : fp.before ? `<button class="lnk" ${W('fillPre', w)}>還缺 ${fp.before} 人時，現有人力都排滿了</button>：排班頁有備用名單和新增人力試算` : '每個時段人力都夠，不用補。';
      ops = `<ol class="aa-flow">
        <li class="ok"><b><span class="no" aria-hidden="true">✓</span>一鍵排班</b><p>${pub ? '已經發布' : '草稿完成，員工還看不到'}</p></li>
        <li><b><span class="no" data-nowhy>2</span>一鍵配對</b><p>${fillTxt}</p><button class="btn ${fp && fp.list.length ? 'p' : ''}" data-act="fill" ${fp && fp.list.length ? '' : 'disabled'}>一鍵配對</button></li>
        <li><b><span class="no" data-nowhy>3</span>發布並通知</b><p><button class="lnk" ${W('mailTo', w)}>通知全員；寄信給 ${mailN} 位、LINE ${lineN} 位</button></p><button class="btn ${n && !pub ? 'p' : ''}" data-act="publish" ${n && !pub ? '' : 'disabled'}>${pub ? '已發布' : '發布並通知員工'}</button></li>
      </ol>`;
    }
    const sig = (y) => `${y.sid}|${y.d}|${y.s}|${y.e}`;
    const changed = w != null && Sch.shifts(D.v, w).map(sig).sort().join(',') !== M.list.map(sig).sort().join(',');
    // 每個人排到的班：照現在的班表，和這個人的習慣比（店長按了看細節）
    const mine = (sid) => M.list.filter((y) => y.sid === sid);
    const people = hab ? `<h3 class="sub">每個人排到的班<span class="r note">點名字看他的習慣</span></h3><div class="aa-pl">${R.crew.filter(([sid]) => L.staffOf(st, sid)).map(([sid], i) => {
      const X = w != null ? L.habitWeek(st, D.now, D.me.id, sid, w) : null;
      const n = X ? X.n : mine(sid).length;
      const hh = X ? X.h : h1(sum(mine(sid), OS.workH));
      return `<button type="button" class="aa-pc" style="--i:${i}" data-act="habit" data-id="${esc(sid)}" data-w="${ww}" data-from="aa4"><b>${esc(nm(st, sid))}</b><span>${n} 個班・${hh} 小時</span>${X && X.n ? `<span class="${X.both === X.n ? 'ok' : 'df'}">${X.both === X.n ? '都和平常一樣' : `${X.n - X.both} 個和平常不一樣`}</span>` : ''}</button>`;
    }).join('')}</div>` : '';
    const kb = (l, v, a) => `<button class="kpi lnk" ${W('autoRun', a)}><span class="l">${l}<span class="hint">怎麼算 ›</span></span><span class="v">${v}</span></button>`;
    const done = `<div class="kpis aa-k">${kb('排了', `${X.shifts} 個班`, '')}${kb('工時', `${h1(X.hours)} 小時`, '')}${kb('人力成本', money(X.cost), '')}${kb('時段足夠', `${X.ok}/${X.slots}`, '')}${kb('勞基法', X.bad ? `${X.bad} 項違規` : '沒有違規', 'law')}</div>
      <p class="aa-cap">${X.short ? `<button class="lnk" ${W('autoRun', '')}>還有 ${X.short} 個時段缺人（共 ${X.shortH} 人時）</button>：現有人力的可上班時段或工時上限不夠。` : '每個時段都排夠了。'}${changed ? '<br><b>之後有人手動調整過班表</b>：這裡是當時排出來的結果，現在的數字看排班頁。' : ''}</p>
      ${people}<h3 class="sub">接下來</h3>${ops}`;

    const panel = (i, body) => `<section class="aa-pn" data-pn="${i}" ${i ? 'hidden' : ''}>${body}</section>`;
    return `<div class="aa" data-run="${R.id}" data-home="aa">
      <h2>一鍵排班・分析過程<span class="r">${wk} ${L.md(date(0))}–${L.md(date(6))}</span></h2>
      <p class="note aa-by">${esc(L.autoBy(R))}，照下面的順序排出 ${X.shifts} 個班</p>
      <ol class="aa-st">${STAGES.map((s, i) => `<li data-st="${i}" class="${i ? '' : 'on'}"><button type="button" data-act="aaStage" data-i="${i}" aria-current="${i ? 'false' : 'step'}"><span data-nowhy>${i + 1}</span>${s}</button></li>`).join('')}</ol>
      <div class="aa-bar" aria-hidden="true"><i data-bar></i></div>
      ${panel(0, `<h3 class="sub">先看每天預估幾單、要幾個人</h3>${fc}`)}
      ${panel(1, `<h3 class="sub">誰可以排</h3>${crew}`)}
      ${panel(2, grid)}
      ${panel(3, `<h3 class="sub">勞基法檢查</h3>${law}`)}
      ${panel(4, done)}
      <p class="vh" aria-live="polite" data-say></p>
      <div class="aa-ft"><button class="btn" data-act="aaSkip">略過動畫</button><button class="btn" data-act="autoAnim" hidden>重播</button><button class="btn" data-act="close">關閉</button></div>
    </div>`;
  };

  /* ---------- 播放 ---------- */
  const P = (OS.lanim = {});
  let cur = null; // 正在播的：{ timers, root, finish }
  P.stop = () => { if (cur) { cur.timers.forEach(clearTimeout); cur = null; } };
  P.skip = () => { if (cur) cur.finish(); };
  // 演完之後點上面的步驟，回去看那一步（還在演就先跳到最後）
  P.show = (i) => {
    if (cur) cur.finish();
    const root = document.querySelector('#modal .aa.end');
    if (!root) return;
    root.querySelectorAll('[data-pn]').forEach((el) => { el.hidden = +el.dataset.pn !== i; });
    root.querySelectorAll('[data-st]').forEach((el) => { el.className = +el.dataset.st === i ? 'on ok' : 'ok'; el.firstElementChild.setAttribute('aria-current', +el.dataset.st === i ? 'step' : 'false'); });
  };
  P.playing = () => !!cur;
  P.play = function play(st, o) {
    P.stop();
    const root = document.querySelector('#modal .aa');
    const R = st.autoRun;
    if (!root || !R) return;
    const H = OS.HOURS;
    const q = (s) => root.querySelector(s);
    const qa = (s) => root.querySelectorAll(s);
    const me = { timers: [], root };
    cur = me;
    const alive = () => cur === me && document.contains(root);
    const at = (ms, fn) => { me.timers.push(setTimeout(() => { if (alive()) fn(); else if (cur === me) P.stop(); }, ms)); };
    const say = (t) => { q('[data-say]').textContent = t; };
    const bar = (p) => { q('[data-bar]').style.width = `${Math.round(p * 100)}%`; };
    const stage = (i) => {
      qa('[data-pn]').forEach((el) => { el.hidden = +el.dataset.pn !== i; });
      qa('[data-st]').forEach((el) => { const k = +el.dataset.st; el.className = k === i ? 'on' : k < i ? 'ok' : ''; el.firstElementChild.setAttribute('aria-current', k === i ? 'step' : 'false'); });
      if (i < 4) say(`第 ${i + 1} 步：${STAGES[i]}`);
    };

    // 排班階段的狀態：每格排了幾人、每個人的班（算成本）
    const have = OS.WEEK.map(() => H.map(() => 0));
    const per = {};
    const hol = OS.WEEK.map((_, d) => OS.holiPay(L.addDays(R.mon, d))); // 國定假日加倍，和排班頁的人力成本一樣
    let n = 0;
    let hours = 0;
    const cells = {};
    qa('[data-c]').forEach((el) => { cells[el.dataset.c] = el; });
    const add = (y, flash) => {
      H.forEach((h, i) => {
        if (!Sch.covers(y, h)) return;
        have[y.d][i] += 1;
        const el = cells[`${y.d}-${i}`];
        if (el) el.className = `aa-c ${cls(R.need[y.d][i] - have[y.d][i])}${flash ? ' fl' : ''}`;
      });
      (per[y.sid] = per[y.sid] || []).push(y);
      n += 1;
      hours += OS.workH(y);
    };
    const count = () => {
      let ok = 0;
      R.need.forEach((row, d) => row.forEach((x, i) => { if (have[d][i] >= x) ok += 1; }));
      const cost = sum(R.crew, (c) => (per[c[0]] ? Sch.payOf({ wage: c[2], ft: !!c[1] }, per[c[0]], hol).pay : 0));
      q('[data-n=n]').textContent = n;
      q('[data-n=h]').textContent = h1(hours);
      q('[data-n=ok]').textContent = ok;
      q('[data-n=cost]').textContent = money(cost);
      q('[data-n=okm]').style.width = `${Math.round((ok / Math.max(1, R.res.slots)) * 100)}%`;
    };
    R.kept.forEach(([sid, d, s, e]) => add({ sid, d, s, e }, false));
    count();
    let placed = 0; // 已經演到第幾個班
    const place = (i) => {
      const x = R.steps[i];
      const b = q(`[data-b="${i}"]`);
      qa('.aa-b.now').forEach((el) => el.classList.remove('now'));
      if (b) b.classList.add('on', 'now');
      add({ sid: x[1], d: x[2], s: x[3], e: x[4] }, true);
      placed = i + 1;
    };
    const phase = (ph) => {
      const el = q('[data-ph]');
      const k = R.steps.filter((x) => x[0] === ph).length;
      el.innerHTML = `<b><span data-nowhy>${'①②③'[ph - 1]}</span> ${L.AUTO_PH[ph]}</b>（${k} 個班）<span>${PHX[ph]}</span>`;
    };

    let ended = false;
    me.finish = () => {
      if (ended) return;
      ended = true;
      const had = root.contains(document.activeElement);
      me.timers.forEach(clearTimeout);
      me.timers = [];
      for (let i = placed; i < R.steps.length; i += 1) place(i);
      qa('.aa-b').forEach((el) => el.classList.add('on'));
      qa('.aa-b.now').forEach((el) => el.classList.remove('now'));
      qa('.aa-c.fl').forEach((el) => el.classList.remove('fl'));
      count();
      qa('.aa-fd, .aa-pp, .aa-law li').forEach((el) => el.classList.add('in'));
      setTimeout(() => qa('.aa-pc').forEach((el) => el.classList.add('in')), 30); // 每個人排到的班一個一個跳出來
      q('[data-ph]').innerHTML = [1, 2, 3].map((ph) => `<b><span data-nowhy>${'①②③'[ph - 1]}</span> ${L.AUTO_PH[ph]} ${R.steps.filter((x) => x[0] === ph).length} 個班</b>`).join('・');
      q('[data-log]').textContent = '點上面的「1 預估」到「4 勞基法」回去看每一步；點數字看怎麼算';
      root.classList.add('end');
      stage(4);
      bar(1);
      q('[data-act=aaSkip]').hidden = true;
      q('[data-act=autoAnim]').hidden = false;
      const X = R.res;
      say(`排好了：${X.shifts} 個班、${h1(X.hours)} 小時、人力成本 ${money(X.cost)}，${X.ok}/${X.slots} 個時段人力足夠，勞基法${X.bad ? `${X.bad} 項違規` : '沒有違規'}`);
      // 焦點原本在「略過動畫」（已經藏起來）：移到下一步可以按的按鈕
      if (had && !root.contains(document.activeElement)) {
        const next = q('[data-pn="4"] .btn.p:not([disabled])') || q('[data-act=autoAnim]');
        if (next) next.focus();
      }
      if (cur === me) cur = null;
    };

    // 從員工習慣、數字說明回來：直接是演完的樣子，停在原本那一步
    if (o && o.at != null) {
      me.finish();
      P.show(o.at);
      const b = q(`[data-act=aaStage][data-i="${o.at}"]`);
      if (b) b.focus({ preventScroll: true });
      return;
    }
    if (calm()) { me.finish(); return; }
    const skipBtn = q('[data-act=aaSkip]');
    if (skipBtn) skipBtn.focus({ preventScroll: true });
    // 時間軸：預估 1.9 秒、人力 1.7 秒、排班最多約 6 秒、勞基法 1.9 秒
    const steps = R.steps;
    const dt = Math.max(70, Math.min(240, Math.round(5600 / Math.max(1, steps.length))));
    let t = 0;
    stage(0);
    at(40, () => qa('.aa-fd').forEach((el) => el.classList.add('in')));
    t += 1900;
    at(t, () => { stage(1); bar(0.2); qa('.aa-pp').forEach((el) => el.classList.add('in')); });
    t += 1700;
    at(t, () => { stage(2); bar(0.35); });
    t += 350;
    let last = 0;
    steps.forEach((x, i) => {
      if (x[0] !== last) {
        const ph = x[0];
        at(t, () => phase(ph));
        t += 500;
        last = ph;
      }
      const ti = t;
      at(ti, () => {
        place(i);
        count();
        q('[data-log]').textContent = stepText(st, R, x);
        bar(0.35 + 0.45 * ((i + 1) / steps.length));
      });
      t += dt;
    });
    t += 500;
    at(t, () => { stage(3); bar(0.85); qa('.aa-law li').forEach((el) => el.classList.add('in')); });
    t += 1900;
    at(t, () => me.finish());
  };
}());
