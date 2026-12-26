/* 員工排班習慣：點一位員工，看他近 8 週大部分怎麼上班——常上的班、星期幾幾點在班、通常幾點到幾點走、
   一週上幾天幾小時、請假換班——就知道他的習慣；店長還看得到這週排的班和習慣比。
   從一鍵排班的分析過程（人力卡、每個人排到的班）、排班頁的員工時段分析、員工自己的「我常上的時段」打開；
   上面一排員工可以直接切換。數字都點得開（live-why.js 的 habit*），算法在 live-staffing.js 的 L.habit。 */
(function () {
  const OS = window.OS;
  const L = OS.live;
  const Sch = OS.sched;
  const V = OS.lv;
  const { hm } = OS;
  const esc = (s) => OS.esc(s);
  const W = (k, a) => V.whyAttr(k, a);
  const P100 = (x) => Math.round(x * 100);
  const wdn = (d) => `週${OS.WEEK[d]}`;
  const areaOf = (s) => OS.SEED.areas[s.area] || s.area;

  // 一鍵排班的人力卡、每個人排到的班用的一行字
  V.habitShort = (st, D, sid) => {
    const H = L.habit(st, D.now, sid);
    if (!H || !H.n) return '還沒有上班紀錄';
    return `${H.top ? `常上 ${hm(H.top.s)}–${hm(H.top.e)}` : ''}${H.usual.length ? `・${L.habDays(H.usual)}` : ''}`;
  };
  V.habitDots = (st, D, sid) => {
    const H = L.habit(st, D.now, sid);
    return `<span class="hb-dots" aria-hidden="true">${OS.WEEK.map((wd, d) => `<i class="${H && H.dowR[d] >= L.HAB_DAY ? 'on' : H && H.dowW[d] ? 'some' : ''}">${wd}</i>`).join('')}</span>`;
  };

  V.habit = function habit(st, D, sid0, o) {
    const opt = o || {};
    const sid = D.mgr ? sid0 : D.me.id;
    const s = L.staffOf(st, sid);
    const H = s ? L.habit(st, D.now, sid) : null;
    if (!H) return '<h2>員工排班習慣</h2><p class="empty">找不到這位員工。</p><div class="acts"><button class="btn" data-act="close">關閉</button></div>';
    const crew = D.mgr ? L.crew(st) : [s];
    const w = opt.w == null || opt.w === '' ? null : +opt.w ? 1 : 0;
    const from = opt.from || '';
    const nav = (id) => `data-act="habit" data-id="${esc(id)}" data-w="${w == null ? '' : w}" data-from="${esc(from)}"`;
    const p = L.prefs(st, D.now)[sid];
    const top = H.top;
    const kb = (l, v, k, a, d) => `<button class="kpi lnk" ${W(k, a)}><span class="l">${l}<span class="hint">怎麼算 ›</span></span><span class="v">${v}</span>${d ? `<span class="d">${d}</span>` : ''}</button>`;

    const foot = () => {
      const i = crew.findIndex((x) => x.id === sid);
      const prev = crew[(i - 1 + crew.length) % crew.length];
      const next = crew[(i + 1) % crew.length];
      return `<div class="acts hb-ft">${from ? `<button class="btn" data-act="habitBack" data-from="${esc(from)}">‹ 回排班過程</button>` : ''}
        ${crew.length > 1 ? `<button class="btn" ${nav(prev.id)}>‹ ${esc(prev.name)}</button><button class="btn" ${nav(next.id)}>${esc(next.name)} ›</button>` : ''}
        <button class="btn" data-act="close">關閉</button></div>`;
    };

    const pick = crew.length > 1 ? `<div class="hb-pp" role="group" aria-label="選一位員工">${crew.map((x) => `<button type="button" class="hb-p${x.id === sid ? ' on' : ''}" ${nav(x.id)} aria-pressed="${x.id === sid}" ${x.id === sid ? 'data-focus' : ''}>${esc(x.name)}<small>${esc(areaOf(x))}</small></button>`).join('')}</div>` : '';
    const head = `<div class="hb-hd"><span class="hb-av" aria-hidden="true">${esc(s.name.slice(0, 1))}</span><div><b>${esc(s.name)}</b><span class="note">${esc([s.title || '', areaOf(s), s.ft ? '全職' : '兼職'].filter((x, i) => x && (i === 0 || !(s.title || '').includes(x))).join('・'))}</span></div></div>
      <p class="hb-sum"><button class="lnk" ${W('habit', sid)} ${crew.length > 1 ? '' : 'data-focus'}>${esc(H.text)}</button></p>`;
    if (!H.n) {
      return `<div class="hbt" data-home="habit|${esc(sid)}|${w == null ? '' : w}|${esc(from)}"><h2>員工排班習慣<span class="r">近 ${L.PREF_DAYS / 7} 週</span></h2>${pick}${head}
        <p class="empty">這段期間還沒有上過班：先照可上班時段排，上幾週之後就看得出習慣。</p>${foot()}</div>`;
    }

    const kpis = `<div class="kpis hb-k">${kb('一週上班', `${H.perW.days} 天`, 'habit', sid, `平均 ${H.perW.h} 小時`)}
      ${kb('最常上的班', top ? `${hm(top.s)}–${hm(top.e)}` : '—', 'habitPat', top ? `${sid}|${top.s}|${top.e}` : sid, top ? `${top.name ? `${top.name}・` : ''}${top.n} 次（${P100(top.share)}%）` : '')}
      ${kb('常上的日子', H.usual.length ? `${H.usual.length} 天` : '不固定', 'habit', sid, H.usual.length ? L.habDays(H.usual) : '每週不一樣')}
      ${kb('打卡', H.early == null ? '—' : H.early >= 0 ? `提早 ${Math.round(H.early)} 分` : `晚到 ${Math.round(-H.early)} 分`, 'habitTime', sid, H.nAtt ? `平均到班・遲到 ${H.lateN} 次` : '沒有打卡紀錄')}</div>`;

    // 一週的習慣：7 列（星期）× 13 格（09–21 點），顏色＝那個星期幾的那個小時，幾成的時候在班
    const heat = `<div class="hb-hm">
        <div class="hb-hh" aria-hidden="true"><span></span>${L.HAB_H.map((h) => `<span>${h % 3 === 0 ? h : ''}</span>`).join('')}<span></span></div>
        ${OS.WEEK.map((wd, d) => {
    const on = L.HAB_H.map((h, j) => ({ h, n: H.heat[d][j] })).filter((y) => y.n);
    const sr = on.length ? `，大多在 ${on[0].h}:00–${on[on.length - 1].h + 1}:00` : '';
    return `<div class="hb-row${H.dowR[d] >= L.HAB_DAY ? ' on' : ''}"><button class="hb-dl lnk" ${W('habitDay', `${sid}|${d}`)}>週${wd}<span class="vh">：${H.dowN[d]} 次裡上了 ${H.dowW[d]} 次${sr}</span></button>
          ${H.heat[d].map((n) => `<i style="--a:${H.dowN[d] ? Math.round((n / H.dowN[d]) * 100) / 100 : 0}"></i>`).join('')}
          <button class="hb-dn lnk" ${W('habitDay', `${sid}|${d}`)}>${H.dowW[d]}/${H.dowN[d]}<span class="vh">：週${wd}有上的次數</span></button></div>`;
  }).join('')}
      </div>
      <div class="legend hb-lg"><span><i style="--a:0"></i>沒上</span><span><i style="--a:.5"></i>一半的時候</span><span><i style="--a:1"></i>每次都上</span><span class="note">右邊：上了幾次／這段期間有幾個那天</span></div>`;

    const rest = H.pats.slice(4);
    const pats = `<ul class="hb-pat">${H.pats.slice(0, 4).map((x) => `<li><button class="lnk" ${W('habitPat', `${sid}|${x.s}|${x.e}`)}>
        <span class="t"><b>${hm(x.s)}–${hm(x.e)}</b><small>${x.name || '手動排的時間'}・${x.h} 小時</small></span>
        <span class="bar"><i style="width:${P100(x.share)}%"></i></span>
        <span class="v">${x.n} 次<small>${P100(x.share)}%</small></span>
        <span class="dd">${x.days.length === 7 ? '每天' : `多在${x.days.map(wdn).join('、')}`}</span></button></li>`).join('')}</ul>
      ${rest.length ? `<p class="note"><button class="lnk" ${W('habit', sid)}>另外 ${rest.length} 種班一共 ${rest.reduce((n, x) => n + x.n, 0)} 次</button></p>` : ''}`;

    const times = `<button class="hb-tm lnk" ${W('habitTime', sid)}>
        <span><small>通常上班</small><b>${hm(H.sTime.x)}</b><small>最早 ${hm(H.first)}</small></span>
        <span><small>通常下班</small><b>${hm(H.eTime.x)}</b><small>最晚 ${hm(H.last)}</small></span>
        <span><small>每班平均</small><b>${H.len} 小時</b><small>有薪工時</small></span>
        <span><small>下班打卡</small><b>${H.stay == null ? '—' : H.stay >= 0 ? `晚 ${Math.round(H.stay)} 分` : `早 ${Math.round(-H.stay)} 分`}</b><small>比班表</small></span>
        <span class="vh">：看怎麼算</span></button>`;

    const mx = Math.max(1, ...H.wk.map((x) => x.h));
    const weeks = `<div class="hb-wk">${H.wk.map((x) => `<button class="hb-w lnk" ${W('habitWk', `${sid}|${x.mon}`)} style="--h:${Math.round((x.h / mx) * 100)}%"><span class="v">${x.h}<small> 小時</small></span><span class="bar"><i></i></span><span class="l">${L.md(x.mon)}${x.part ? '＊' : ''}</span><span class="n">${x.days} 天</span></button>`).join('')}</div>
      <p class="note"><button class="lnk" ${W('habit', sid)}>一週平均 ${H.perW.days} 天、${H.perW.h} 小時</button>${H.wk.some((x) => x.part) ? '・＊不是整週（只算到昨天，或從店裡第一個班開始）' : ''}</p>`;

    const bands = p ? `<div class="rows">${Sch.BANDS.map((b) => { const x = p.band[b.k]; return `<div class="row"><span class="t">${b.n}</span><span class="bar"><i style="width:${P100(x.share)}%;background:${p.best === b.k ? 'var(--s2)' : 'var(--fc2)'}"></i></span><button class="v lnk" ${W('prefCell', `${sid}|${b.k}`)}>${P100(x.share)}%<span class="vh">：${esc(s.name)}${b.n}，看怎麼算</span></button></div>`; }).join('')}</div>
      <p class="note"><button class="lnk" ${W('pref', sid)}>最適合${L.BAND[p.best]}：一鍵排班、一鍵配對同樣能補缺口時先排他</button></p>` : '';

    const other = `<p class="hb-oth"><button class="lnk" ${W('habit', sid)}>請假 ${H.leaves} 天・換班換出 ${H.gave} 次、幫別人代 ${H.took} 次・臨時徵人接了 ${H.calls} 次</button></p>`;

    // 店長：某一週排的班和習慣比
    let cmp = '';
    if (D.mgr && w != null) {
      const X = L.habitWeek(st, D.now, D.me.id, sid, w);
      const wk = w ? '下週' : '本週';
      cmp = `<section class="hb-cmp"><h3 class="sub">${wk}排的班和習慣比<span class="r"><button class="lnk" ${W('habitWeek', `${sid}|${w}`)}>${X.n ? `${X.both}/${X.n} 個和平常一樣` : '沒有排班'}</button></span></h3>
        ${X.n ? `<ul class="hb-cl">${X.list.map((x) => `<li><button class="lnk" ${W('shift', x.id)}><b>${wdn(x.d)} ${L.md(x.date)}</b><span>${hm(x.s)}–${hm(x.e)}${x.name ? `・${x.name}` : ''}</span></button>
          <span class="chip ${x.same ? 'green' : 'amber'}">${x.same ? '常上的班' : x.patN ? `這個班只上過 ${x.patN} 次` : '沒上過這個班'}</span>
          <span class="chip ${x.day ? 'green' : 'amber'}">${x.day ? `常上${wdn(x.d)}` : `${wdn(x.d)}很少上`}</span></li>`).join('')}</ul>` : `<p class="empty">${wk}沒有排${esc(s.name)}的班。</p>`}</section>`;
    }

    return `<div class="hbt" data-home="habit|${esc(sid)}|${w == null ? '' : w}|${esc(from)}">
      <h2>員工排班習慣<span class="r">近 ${H.weeks} 週・${L.md(H.start)}–${L.md(H.end)}</span></h2>
      ${pick}${head}${kpis}
      <section><h3 class="sub">一週的習慣<span class="r note">顏色越深＝越常在班</span></h3>${heat}</section>
      <div class="hb-g">
        <section><h3 class="sub">最常上的班</h3>${pats}</section>
        <section><h3 class="sub">上下班時間</h3>${times}${other}</section>
      </div>
      <div class="hb-g">
        <section><h3 class="sub">每週上班</h3>${weeks}</section>
        <section><h3 class="sub">時段</h3>${bands}</section>
      </div>
      ${cmp}
      ${foot()}
    </div>`;
  };
}());
