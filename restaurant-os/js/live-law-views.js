/* 法規頁：各機關的規定（狀態、期限、登記完成）、店家資料、員工法定資料、教育訓練、工資清冊與薪資單、紀錄下載、菜單標示。
   資料都從 live-law.js 來；每個數字點開是數字說明（law、lawSum、payRow、payTotal、staffLaw、certNeed、labels、tempMon）。
   員工看到的是自己的：法定資料、薪資單、出勤紀錄、訓練紀錄，和勞動權益。 */
(function () {
  const OS = window.OS;
  const L = OS.live;
  const V = OS.lv;
  const ui = OS.lui;
  const esc = OS.esc;
  const { money } = OS;
  const whyAttr = V.whyAttr;
  const CHIP = { ok: 'green', warn: 'amber', bad: 'red', todo: 'amber', info: '', na: '' };
  const DOT = { ok: 'info', warn: 'mid', bad: 'high', todo: 'mid', info: 'info', na: 'info' };
  const hh = (x) => Math.round((x || 0) * 100) / 100;
  const nm = (st, id) => { const s = L.staffOf(st, id); return s ? esc(s.name) : '（已離職）'; };
  const ymTxt = (ym) => `${ym.slice(0, 4)} 年 ${+ym.slice(5)} 月`;
  const ymNow = (D) => D.now.date.slice(0, 7);
  const ymAdd = (ym, k) => L.addMonths(`${ym}-01`, k).slice(0, 7);
  const months = (D, n) => Array.from({ length: n + 1 }, (_, k) => ymAdd(ymNow(D), -k));
  const ymOpts = (list, sel) => list.map((m) => `<option value="${m}" ${m === sel ? 'selected' : ''}>${ymTxt(m)}</option>`).join('');
  const kpiBtn = (k, a, l, v, d) => `<button class="kpi lnk" ${whyAttr(k, a)}><span class="l">${l}<span class="hint">怎麼算 ›</span></span><span class="v">${v}</span>${d ? `<span class="d">${d}</span>` : ''}</button>`;
  const head = (st, D, sub) => `<div class="head"><div><h1>法規</h1><p>${L.dayLabel(D.now.date)}・${esc(st.store.name)}・${sub}</p></div></div>`;
  // 選哪個月：工資清冊看上個月、紀錄下載看這個月
  const payYm = (D) => (months(D, 12).includes(ui.payYm) ? ui.payYm : ymAdd(ymNow(D), -1));
  const recYm = (D) => (months(D, 60).includes(ui.recYm) ? ui.recYm : ymNow(D));
  // 分開存的舊月份（伺服器把 14 個月以前的每月紀錄另外放）：要用時讀回來合併進目前的資料。
  // AC：這個登入的人已經讀回來的月份（資料每 20 秒同步會換掉，換掉後再合併一次，不用重讀）
  const AC = { who: '', m: {} };
  const coldOf = (st, ym) => !!(st && st.arcCold && st.arcCold[ym]) && !(st.arcHave && st.arcHave[ym]);
  V.arcLoad = async (X, yms) => {
    const st = X.st;
    const who = X.me || '';
    if (AC.who !== who) { AC.who = who; AC.m = {}; }
    const want = [...new Set(yms)].filter((ym) => coldOf(st, ym)).sort();
    const need = want.filter((ym) => !AC.m[ym]);
    for (let i = 0; i < need.length; i += 12) { // 一次最多 12 個月
      const part = need.slice(i, i + 12);
      const j = await X.arc(part); // eslint-disable-line no-await-in-loop
      if (!j) break;
      const got = new Set(j.yms || []);
      part.forEach((ym) => { AC.m[ym] = got.has(ym) ? (j.months || {})[ym] || {} : {}; }); // 伺服器說沒有的（超過 5 年刪了）：當成空的，不要一直重讀
    }
    want.forEach((ym) => { if (AC.m[ym]) { L.arcPut(st, ym, AC.m[ym]); st.arcHave = st.arcHave || {}; st.arcHave[ym] = 1; } });
    return want.length;
  };
  // 每 20 秒同步換掉資料後：已經讀回來的舊月份再合併回去（同一個人才用）
  V.arcAgain = (st, who) => {
    if (!st || AC.who !== who) return;
    Object.keys(AC.m).forEach((ym) => { if (coldOf(st, ym)) { L.arcPut(st, ym, AC.m[ym]); st.arcHave = st.arcHave || {}; st.arcHave[ym] = 1; } });
  };
  // 先讀回舊月份再做（下載、看薪資單）；讀不到就說，不要下載一份空的
  const withArc = (X, yms, then) => {
    if (!yms.some((ym) => coldOf(X.st, ym))) { then(); return; }
    X.toast('讀取舊月份的紀錄…');
    V.arcLoad(X, yms).then(then).catch((err) => X.toast(`舊月份讀不到（${err.message}），請連上網路再試一次`));
  };
  const coldHint = (st, ym) => (coldOf(st, ym) ? `<p class="note" data-nowhy>${ymTxt(ym)}的紀錄跟最近的分開存，選這個月或按下載時會讀回來（要連網路）。</p>` : '');

  V.law = function law(st, D) {
    return D.mgr ? mgrView(st, D) : staffView(st, D);
  };

  /* ---------- 店長、老闆 ---------- */
  function mgrView(st, D) {
    const S = L.lawStatus(st, D);
    const LV = L.LAW_LVL;
    const views = V.navFor(st, D);
    const F = ['need', 'all', 'ok', 'na'].includes(ui.lawF) ? ui.lawF : 'need';
    const keep = (r) => (F === 'all' ? r.lvl !== 'na' : F === 'need' ? ['bad', 'warn', 'todo'].includes(r.lvl) : F === 'ok' ? ['ok', 'info'].includes(r.lvl) : r.lvl === 'na');
    const kpis = `<section class="kpis">
      ${kpiBtn('lawSum', 'bad', '要處理', `${S.bad} 項`, S.bad ? '<b class="dn">過了期限或不符合</b>' : '沒有')}
      ${kpiBtn('lawSum', 'warn', '要注意', `${S.warn} 項`, '快到期、資料還沒填')}
      ${kpiBtn('lawSum', 'todo', '還沒登記', `${S.todo} 項`, '做完按「登記完成」')}
      ${kpiBtn('lawSum', 'ok', '符合', `${S.ok} 項`, `不適用 ${S.na} 項`)}
    </section>`;

    const doneBtn = (r) => (!r.doc || r.lvl === 'na' ? '' : `<button class="btn sm${r.done ? '' : ' p'}" data-act="lawDoneOpen" data-id="${r.id}">${r.done ? '更新登記' : '登記完成'}<span class="vh">：${esc(r.t)}</span></button>`);
    const goBtn = (r) => (r.go && r.go !== 'law' && views.includes(r.go) ? `<button class="btn sm" data-act="go" data-v="${r.go}">到${V.NAME[r.go]}<span class="vh">：${esc(r.t)}</span> ›</button>` : '');
    const rows = S.rows.filter(keep);
    const ags = L.LAW_AG.map((n, i) => [n, rows.filter((r) => r.ag === i)]).filter(([, xs]) => xs.length);
    const FL = [['need', '要處理和注意'], ['all', '全部適用的'], ['ok', '符合'], ['na', '不適用']];
    const list = `<section class="pn mt" id="lawlist"><h2>各機關的規定<span class="r"><button class="lnk" ${whyAttr('lawSum', '')}>店家資料：${esc(L.lawProfTxt(S.p))}</button></span></h2>
      <div class="filters" role="group" aria-label="只看哪些">${FL.map(([k, n]) => `<button data-act="lawF" data-v="${k}" aria-pressed="${F === k}">${n}</button>`).join('')}</div>
      ${ags.length ? ags.map(([n, xs]) => `<div class="lawag"><h3>${esc(n)}</h3><div class="list">${xs.map((r) => `<div class="li lawrow"><span class="dot ${DOT[r.lvl]}"></span><button class="m" ${whyAttr('law', r.id)}><b>${esc(r.t)}</b><p>${esc(r.v || L.lawOf(r.id).law)}</p></button><span class="chip ${CHIP[r.lvl]}">${LV[r.lvl]}</span>${doneBtn(r)}${goBtn(r)}</div>`).join('')}</div></div>`).join('')
    : `<p class="note">${F === 'need' ? '沒有要處理或注意的項目。' : '這一類沒有項目。'}</p>`}
      <p class="note" data-nowhy>整理的是一般小餐廳常見的規定，實際以主管機關最新公告和各縣市自治條例為準。系統查不到的事（例如消防申報、保險），做完按「登記完成」；有到期日的，到期前 30 天會提醒。</p></section>`;

    // 店家資料：決定哪些規定適用
    const p = S.p;
    const sel = (id, opts, v) => `<select id="${id}">${opts.map(([k, n]) => `<option value="${k}" ${String(v) === String(k) ? 'selected' : ''}>${n}</option>`).join('')}</select>`;
    const prof = `<section class="pn mt" id="lawprof"><h2>店家資料<span class="r">決定哪些規定適用</span></h2>
      <div class="three"><label class="field">業別${sel('lp-kind', Object.entries(L.KINDS).map(([k, x]) => [k, x.n]), p.kind)}</label><label class="field">縣市${sel('lp-city', [['', '請選'], ...Object.entries(L.CITY)], p.city || '')}</label><label class="field">發票${sel('lp-inv', [['gui', '開統一發票（含電子發票）'], ['small', '小規模營業人（國稅局查定）']], p.inv)}</label></div>
      <div class="three"><label class="field">營業面積（平方公尺）<input id="lp-area" type="number" min="0" value="${p.area || ''}" placeholder="例如 80"></label><label class="field">座位數<input id="lp-seats" type="number" min="0" value="${p.seats || ''}" placeholder="例如 30"></label><label class="field">桶裝瓦斯存量（公斤）<input id="lp-gas" type="number" min="0" value="${p.gas || ''}" placeholder="用天然氣填 0"></label></div>
      <div class="three"><label class="field">組織${sel('lp-reg', [['firm', '行號（獨資、合夥）'], ['co', '公司']], p.reg)}</label><label class="field" data-nowhy style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" id="lp-chain"${p.chain ? ' checked' : ''}> 連鎖（同品牌 2 家以上）</label><label class="field" data-nowhy style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" id="lp-hi"${p.hi ? ' checked' : ''}> 在 11 樓以上或地下室</label></div>
      <div class="bt mt"><button class="btn p" data-act="lawProfSave">儲存店家資料</button></div></section>`;

    // 員工法定資料
    const SL = L.lawStaff(st, D.now);
    const C = L.certNeed(st);
    const y = +D.now.date.slice(0, 4);
    const cert = C.rate ? `烹調技術士證：要 ${C.need} 人、有 ${C.have} 人` : `${esc(C.kind)}：不用設持證廚師`;
    const staffT = `<section class="pn mt" id="lawstaff"><h2>員工法定資料<span class="r"><button class="lnk${C.rate && !C.ok ? ' dn' : ''}" ${whyAttr('certNeed', '')}>${cert}</button></span></h2>
      ${SL.length ? `<div class="scroll"><table class="lawtbl"><thead><tr><th>員工</th><th>年齡</th><th>健康檢查</th><th class="n">今年衛生訓練</th><th>加保日</th><th>要補</th><th><span class="vh">編輯</span></th></tr></thead><tbody>
      ${SL.map((r) => {
    const s = L.staffOf(st, r.sid);
    const W = whyAttr('staffLaw', r.sid);
    const b = (v) => `<button class="lnk" ${W}>${v}</button>`;
    const need = r.bad ? `<span class="chip red">${r.bad} 項要處理</span>` : r.warn ? `<span class="chip amber">${r.warn} 項要注意</span>` : r.items.length ? `<span class="chip">${r.items.length} 項沒填</span>` : '<span class="chip green">齊了</span>';
    return `<tr><td>${b(esc(r.name))}${s.cert ? ' <span class="chip">持證</span>' : ''}</td><td>${b(r.age != null ? `${r.age} 歲` : '沒填')}</td><td>${b(s.hc ? L.md(s.hc) : '沒有')}</td><td class="n">${b(`${L.trainH(st, r.sid, y, ['food', 'cert'])} 小時`)}</td><td>${b(s.insIn ? L.md(s.insIn) : '沒填')}</td><td>${b(need)}</td><td><button class="btn sm" data-act="staffEdit" data-id="${r.sid}">編輯<span class="vh">：${esc(r.name)}</span></button></td></tr>`;
  }).join('')}</tbody></table></div>` : '<p class="note">還沒有員工。</p>'}
      <p class="note" data-nowhy>新進要先做食品從業人員健康檢查，合格才能上工，之後每年一次；勞保、就保、職災保險到職當天加保。在「編輯」的「法定資料」填。</p></section>`;

    // 教育訓練
    const tr = (st.train || []).filter((x) => x.date >= L.addDays(D.now.date, -400)).slice().sort((a, b) => b.date.localeCompare(a.date));
    const crew = L.active(st).filter((s) => s.role !== 'owner');
    const train = `<section class="pn mt" id="lawtrain"><h2>教育訓練紀錄<span class="r" data-nowhy>保存 5 年</span></h2>
      <div class="three"><label class="field">種類<select id="tr-k">${Object.entries(L.TRAIN_K).map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></label><label class="field">日期<input id="tr-date" type="date" max="${D.now.date}" value="${D.now.date}"></label><label class="field">時數<input id="tr-h" type="number" min="0.5" max="40" step="0.5" value="3"></label></div>
      <label class="field">課程名稱（選填）<input id="tr-t" maxlength="30" placeholder="例如：衛生局食品衛生講習"></label>
      <div class="field"><span>參加的人</span><div class="trs">${crew.map((s) => `<label><input type="checkbox" data-trs="${s.id}"> ${esc(s.name)}</label>`).join('')}</div></div>
      <div class="bt mt"><button class="btn p" data-act="trainAdd">登記訓練</button></div>
      ${tr.length ? `<div class="list mt">${tr.map((x) => `<div class="li"><span class="dot info"></span><div class="m"><b>${esc(x.t)}</b><p data-nowhy>${L.dayLabel(x.date)}・${x.h} 小時・${esc(L.TRAIN_K[x.k])}・${x.sids.map((id) => nm(st, id)).join('、')}</p></div><button class="btn sm" data-act="trainDel" data-id="${x.id}">刪除<span class="vh">：${esc(x.t)}</span></button></div>`).join('')}</div>` : '<p class="note mt">一年內還沒有訓練紀錄。</p>'}
      <p class="note" data-nowhy>食品衛生：新進至少 3 小時、在職每年至少 3 小時（衛生局、公會、線上課程都可以，留證明）。安全衛生：新進 3 小時（職業安全衛生教育訓練規則）。持證廚師：每年 8 小時衛生講習，並在食藥署平台登錄。</p></section>`;

    // 工資清冊
    const ym = payYm(D);
    const arc = st.payArc && st.payArc[ym];
    const P = L.payroll(st, ym);
    const pr = arc ? arc.rows : P.rows;
    const t = (k) => pr.reduce((n, r) => n + (r[k] || 0), 0);
    const T = whyAttr('payTotal', ym);
    const payT = pr.length ? `<div class="scroll"><table class="lawtbl"><thead><tr><th>姓名</th><th>計薪</th><th class="n">工時</th><th class="n">應發</th><th class="n">扣除</th><th class="n">實發</th></tr></thead><tbody>${pr.map((r) => {
      const W = whyAttr('payRow', `${ym}|${r.sid}`);
      const b = (v) => `<button class="lnk" ${W}>${v}</button>`;
      return `<tr><td>${b(esc(r.name))}</td><td>${b(r.monthly ? `月薪 ${money(r.salary)}` : `時薪 ${money(r.rate)}`)}</td><td class="n">${b(hh(r.hours))}</td><td class="n">${b(money(r.gross))}</td><td class="n">${b(money(r.ded))}</td><td class="n">${b(money(r.net))}</td></tr>`;
    }).join('')}</tbody><tfoot><tr><th>合計</th><td></td><td class="n"><button class="lnk" ${T}>${hh(t('hours'))}</button></td><td class="n"><button class="lnk" ${T}>${money(t('gross'))}</button></td><td class="n"><button class="lnk" ${T}>${money(t('ded'))}</button></td><td class="n"><button class="lnk" ${T}>${money(t('net'))}</button></td></tr></tfoot></table></div>`
      : '<p class="note">這個月沒有打卡紀錄。</p>';
    const canClose = ym < ymNow(D) && pr.length;
    const pay = `<section class="pn mt" id="lawpay"><h2>工資清冊<span class="r"><select id="pay-ym" aria-label="哪個月" data-nowhy>${ymOpts(months(D, 12), ym)}</select></span></h2>
      <p class="note">${arc ? `<button class="lnk" ${T}>${L.dayLabel(arc.at)} 已關帳，員工收到薪資單；清冊保存 5 年</button>` : ym >= ymNow(D) ? '這個月還沒結束：照目前的打卡算，月底後才能關帳' : `<b class="dn">還沒關帳</b>：核對後按「關帳並發薪資單」`}</p>
      ${payT}
      ${pr.length ? `<p class="note"><button class="lnk" ${T}>店家另外要繳二代健保補充保費 ${money(arc ? arc.er2 || 0 : P.er2)}</button></p>` : ''}
      <div class="bt mt">${pr.length ? `<button class="btn" data-act="payCsv" data-v="${ym}">下載工資清冊</button>` : ''}${canClose ? `<button class="btn p" data-act="payClose" data-v="${ym}">${arc ? '重新關帳（更正）' : '關帳並發薪資單'}</button>` : ''}</div>
      <p class="note" data-nowhy>照打卡算：每週第 6 個上班日算休息日、第 7 個算例假；平日超過 8 小時或每週超過 40 小時算加班；國定假日加倍。勞健保自付額照級距估算，所得稅照起扣點粗算，正式金額請和記帳士確認。</p></section>`;

    // 紀錄下載
    const rym = recYm(D);
    const tn = L.tempRows(st, `${rym}-01`, L.monthEnd(rym));
    const rec = `<section class="pn mt" id="lawrec"><h2>紀錄下載<span class="r" data-nowhy>保存 5 年</span></h2>
      <div class="two"><label class="field">月份<select id="rec-ym" data-nowhy>${ymOpts(months(D, 60), rym)}</select></label><label class="field">出勤紀錄：誰<select id="rec-sid"><option value="">全部的人</option>${st.staff.filter((s) => s.role !== 'owner').map((s) => `<option value="${s.id}">${esc(s.name)}${s.active ? '' : '（已離職）'}</option>`).join('')}</select></label></div>
      <div class="bt mt"><button class="btn" data-act="recCsv" data-v="att">下載出勤紀錄</button><button class="btn" data-act="recCsv" data-v="temp">下載溫度紀錄</button><button class="btn" data-act="recCsv" data-v="pos">下載進貨紀錄</button></div>
      ${coldOf(st, rym) ? coldHint(st, rym) : `<p class="note"><button class="lnk${tn.some((r) => L.tempBad(r.c, r.f).length) ? ' dn' : ''}" ${whyAttr('tempMon', rym)}>${ymTxt(rym)}溫度紀錄 ${tn.length} 筆</button></p>`}
      <p class="note" data-nowhy>出勤紀錄記到分鐘、保存 5 年，員工要副本時要給（勞基法第 30 條）；溫度、進貨（食材來源）紀錄保存 5 年（食品良好衛生規範準則、食品安全衛生管理法第 9 條）。超過 120 天的資料系統整理成每月紀錄，留滿 5 年才刪。</p></section>`;

    // 菜單標示
    const B = L.labels(st);
    const lbl = `<section class="pn mt" id="lawlbl"><h2>菜單標示<span class="r"><button class="lnk${B.miss ? ' dn' : ''}" ${whyAttr('labels', '')}>${B.meat.length || B.gmo ? `${B.meat.length + (B.gmo ? 1 : 0)} 項要標` : '沒有要標的'}${B.miss ? `，${B.miss} 項沒填原產地` : ''}</button></span></h2>
      ${B.meat.length || B.gmo ? `<p class="note">貼在菜單、價目表或點餐處（字要清楚）：</p><div class="lawlbl" data-nowhy>${[...B.meat.map((x) => x.text), B.gmo ? B.gmo.text : ''].filter(Boolean).map(esc).join('\n')}</div>` : '<p class="note">菜單沒有用到豬肉、牛肉或基因改造原料。</p>'}
      ${B.soy.length ? `<p class="note"><button class="lnk" ${whyAttr('labels', '')}>${esc(B.soy.map((i) => i.name).join('、'))}：請在「庫存叫貨」的食材設定填是不是基改</button></p>` : ''}
      <p class="note" data-nowhy>豬肉、牛肉標原產地（屠宰國），混用的全部列出；直接用基因改造黃豆、玉米做的要標「基因改造」。食材在「庫存叫貨」編輯。</p></section>`;

    return `${head(st, D, '勞動、稅務、食安、消防、環保、個資：該做的事和期限')}
      ${kpis}${list}${prof}${staffT}${pay}${train}${rec}${lbl}`;
  }

  /* ---------- 員工：自己的 ---------- */
  function staffView(st, D) {
    const me = D.me.id;
    const r = L.staffLaw(st, D.now, me);
    const LV2 = { bad: 'high', warn: 'mid', info: 'info' };
    const mine = r ? `<section class="pn mt" id="lawme"><h2>我的法定資料</h2>
      ${r.items.length ? `<div class="list">${r.items.map((x) => `<div class="li"><span class="dot ${LV2[x.lvl] || 'info'}"></span><button class="m" ${whyAttr('staffLaw', me)}><b>${esc(x.t)}</b><p>${esc(x.sub)}</p></button></div>`).join('')}</div>` : `<p><button class="lnk" ${whyAttr('staffLaw', me)}>資料都齊了</button></p>`}
      <p class="note" data-nowhy>健康檢查、出生日期、加保日由店長登記；有變動請告訴店長。這些資料只有老闆、店長和你看得到。</p></section>` : '';
    const slips = Object.keys(st.payArc || {}).sort().reverse().map((ym) => [ym, (st.payArc[ym].rows || []).find((x) => x.sid === me)]).filter(([, x]) => x);
    const older = Object.keys(st.arcCold || {}).filter((ym) => coldOf(st, ym));
    const more = older.length ? `<div class="bt mt"><button class="btn" data-act="arcSlips">看更早的薪資單（還有 ${older.length} 個月）</button></div>` : '';
    const pay = `<section class="pn mt" id="lawslip"><h2>我的薪資單</h2>
      ${slips.length ? `<div class="list">${slips.map(([ym, x]) => `<div class="li"><span class="dot info"></span><button class="m" ${whyAttr('payRow', `${ym}|${me}`)}><b>${ymTxt(ym)}</b><p>應發 ${money(x.gross)}・扣除 ${money(x.ded)}・實發 ${money(x.net)}</p></button></div>`).join('')}</div>` : '<p class="note">店長關帳後，薪資單會出現在這裡，也會通知你。</p>'}
      <p class="note" data-nowhy>點開看每一項怎麼算：本薪、加班、休息日、國定假日、請假，和勞健保、所得稅扣了多少。</p>${more}</section>`;
    const rym = recYm(D);
    const att = `<section class="pn mt" id="lawatt"><h2>我的出勤紀錄</h2>
      <div class="two"><label class="field">月份<select id="rec-ym" data-nowhy>${ymOpts(months(D, 12), rym)}</select></label><div class="field"><span>&nbsp;</span><button class="btn" data-act="recCsv" data-v="att">下載出勤紀錄</button></div></div>
      <p class="note" data-nowhy>上下班時間記到分鐘，保存 5 年；你隨時可以下載自己的紀錄（勞基法第 30 條）。忘記打卡請找店長補登；休息時間沒休到，點「今天」的上下班時間，在說明裡按「標記沒休到」。</p></section>`;
    const tr = (st.train || []).slice().sort((a, b) => b.date.localeCompare(a.date));
    const train = `<section class="pn mt" id="lawmytrain"><h2>我的訓練紀錄</h2>
      ${tr.length ? `<div class="list">${tr.map((x) => `<div class="li"><span class="dot info"></span><button class="m" ${whyAttr('staffLaw', me)}><b>${esc(x.t)}</b><p>${L.dayLabel(x.date)}・${x.h} 小時・${esc(L.TRAIN_K[x.k])}</p></button></div>`).join('')}</div>` : '<p class="note">還沒有訓練紀錄。</p>'}</section>`;
    const rights = L.LAW.filter((x) => x.ag === 0 && !x.hide);
    const law = `<section class="pn mt" id="lawrights"><h2>勞動權益</h2><div class="list">${rights.map((x) => `<div class="li"><span class="dot info"></span><button class="m" ${whyAttr('law', x.id)}><b>${esc(x.t)}</b><p>${esc(x.law)}</p></button></div>`).join('')}</div>
      <p class="note" data-nowhy>有問題可以先問店長，或打 1955 勞工諮詢申訴專線（免付費）。</p></section>`;
    return `${head(st, D, '我的資料、薪資單、出勤紀錄和勞動權益')}${mine}${pay}${att}${train}${law}`;
  }

  /* ---------- 對話框 ---------- */
  V.lawDoneModal = (st, D, id) => {
    const x = L.lawOf(id);
    if (!x) return '<h2>找不到這一項</h2><div class="acts"><button class="btn" data-act="close">關閉</button></div>';
    const d = L.lawDoneOf(st, id) || {};
    return `<h2>登記完成</h2><p class="note">${esc(x.t)}</p><p class="note" data-nowhy>${esc(x.law)}</p>
      <div class="two"><label class="field">完成日<input id="ld-date" type="date" max="${D.now.date}" value="${esc(d.date || D.now.date)}"></label><label class="field">到期日${x.exp ? '' : '（選填）'}<input id="ld-exp" type="date" min="${L.addDays(D.now.date, 1)}" value="${esc(d.exp || '')}"></label></div>
      <label class="field">備註（選填，例如：保單號碼、申報編號）<input id="ld-note" maxlength="40" value="${esc(d.note || '')}"></label>
      <p class="note" data-nowhy>有到期日的（例如保險、證書），到期前 30 天會提醒。</p>
      <div class="acts">${d.date ? `<button class="btn" data-act="lawUndo" data-id="${id}">取消登記</button>` : ''}<button class="btn" data-act="close">取消</button><button class="btn p" data-act="lawDoneSave" data-id="${id}">登記完成</button></div>`;
  };

  /* ---------- 動作 ---------- */
  const A = V.acts;
  const $ = (s) => document.querySelector(s);
  const val = (s) => { const el = $(s); return el ? el.value.trim() : ''; };
  const save = (name, text, type) => {
    const blob = new Blob([text], { type: `${type};charset=utf-8` });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  A.lawF = (d, b, X) => { ui.lawF = d.v; X.render(); };
  // 打卡標「沒休到」（從打卡的數字說明按）
  A.attNb = (d, b, X) => { const a = X.st.att.find((x) => x.id === d.id); if (a) X.run('attNoBreak', { id: d.id, nb: !a.nb }); };
  A.lawDoneOpen = (d, b, X) => X.m(V.lawDoneModal(X.st, X.D, d.id));
  A.lawDoneSave = (d, b, X) => X.run('lawDone', { id: d.id, date: val('#ld-date'), exp: val('#ld-exp'), note: val('#ld-note') });
  A.lawUndo = (d, b, X) => { if (X.sure('取消這一項的登記？')) X.run('lawUndo', { id: d.id }); };
  A.lawProfSave = (d, b, X) => X.run('lawProf', {
    kind: val('#lp-kind'), city: val('#lp-city') || undefined, inv: val('#lp-inv'), reg: val('#lp-reg'),
    area: val('#lp-area'), seats: val('#lp-seats'), gas: val('#lp-gas'), chain: $('#lp-chain').checked, hi: $('#lp-hi').checked,
  });
  A.trainAdd = (d, b, X) => {
    const sids = Array.from(document.querySelectorAll('[data-trs]:checked')).map((el) => el.dataset.trs);
    if (!sids.length) { X.toast('請勾參加的人'); return; }
    X.run('trainLog', { k: val('#tr-k'), date: val('#tr-date'), h: val('#tr-h'), t: val('#tr-t'), sids });
  };
  A.trainDel = (d, b, X) => { if (X.sure('刪除這筆訓練紀錄？')) X.run('trainRemove', { id: d.id }); };
  A.payClose = (d, b, X) => {
    const again = X.st.payArc && X.st.payArc[d.v];
    if (X.sure(`${again ? '重新' : ''}關帳 ${ymTxt(d.v)}的薪資？工資清冊存下來保存 5 年，每個人會收到自己的薪資單${again ? '（標「已更正」）' : ''}。`)) X.run('payClose', { ym: d.v });
  };
  A.payCsv = (d, b, X) => {
    const arc = X.st.payArc && X.st.payArc[d.v];
    const rows = arc ? arc.rows : L.payroll(X.st, d.v).rows;
    save(`工資清冊-${d.v}.csv`, L.payCsv(X.st, d.v, rows), 'text/csv');
    X.toast(`已下載 ${ymTxt(d.v)}工資清冊：${rows.length} 人`);
  };
  A.arcSlips = (d, b, X) => withArc(X, Object.keys(X.st.arcCold || {}), () => { X.render(); X.toast('更早的薪資單已列出來'); });
  A.recCsv = (d, b, X) => {
    if (coldOf(X.st, recYm(X.D))) { withArc(X, [recYm(X.D)], () => { X.render(); A.recCsv(d, b, X); }); return; }
    const st = X.st;
    const ym = recYm(X.D);
    const from = `${ym}-01`;
    const to = L.monthEnd(ym);
    if (d.v === 'att') {
      const one = X.D.mgr ? val('#rec-sid') : X.D.me.id;
      const ids = one ? [one] : st.staff.filter((s) => s.role !== 'owner').map((s) => s.id);
      const parts = ids.map((id) => L.attCsv(st, id, from, to).replace(/^﻿/, '').trim().split('\n'));
      const lines = [parts[0][0], ...parts.flatMap((p) => p.slice(1))];
      save(`出勤紀錄-${ym}${one ? `-${(L.staffOf(st, one) || {}).name || one}` : ''}.csv`, `﻿${lines.join('\n')}\n`, 'text/csv');
      X.toast(`已下載 ${ymTxt(ym)}出勤紀錄：${lines.length - 1} 筆`);
    } else if (d.v === 'temp') {
      const n = L.tempRows(st, from, to).length;
      save(`溫度紀錄-${ym}.csv`, L.tempCsv(st, from, to), 'text/csv');
      X.toast(`已下載 ${ymTxt(ym)}溫度紀錄：${n} 筆`);
    } else if (d.v === 'pos') {
      const n = L.posRows(st, from, to).length;
      save(`進貨紀錄-${ym}.csv`, L.posCsv(st, from, to), 'text/csv');
      X.toast(`已下載 ${ymTxt(ym)}進貨紀錄：${n} 筆`);
    }
  };
  // 月份選單
  const prevChange = V.onChange;
  V.onChange = (t, X) => {
    if (t.id === 'pay-ym') { ui.payYm = t.value; X.render(); return true; }
    if (t.id === 'rec-ym') { ui.recYm = t.value; X.render(); if (coldOf(X.st, t.value)) withArc(X, [t.value], () => X.render()); return true; }
    return prevChange ? prevChange(t, X) : false;
  };
}());
