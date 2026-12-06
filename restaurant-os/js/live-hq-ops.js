/* 加盟連鎖（第二階段）：總部的對帳、巡店、中央採購、菜單和 SOP、總部人員；以及門市那邊看得到的對帳單、巡店改善、總部 SOP。
   資料都來自 live-chain-ops.js（h＝C.view() 的結果；門市端用 D.hq＝L.hqOps()）。 */
(function () {
  const OS = window.OS;
  const L = OS.live;
  const C = L.chain;
  const H = OS.hq;
  const esc = OS.esc;
  const money = (n) => OS.money(n);
  const head = (...a) => H.head(...a);
  const mn = (mon) => `${+mon.slice(5)} 月`;
  const today = (h) => h.now.date;
  const admin = (h) => h.role === 'admin';
  const hw = (k, id) => `data-act="hqWhy" data-k="${k}" data-id="${esc(id == null ? '' : id)}"`; // 點開看怎麼算（C.WHY）
  const hkpi = (l, v, d, k, id, cls) => `<button class="kpi lnk" ${hw(k, id)}><span class="l">${l}<span class="hint">怎麼算 ›</span></span><span class="v${cls || ''}">${v}</span><span class="d">${d}</span></button>`;

  /* ================= 對帳 ================= */
  const billRow = (h, r) => {
    const b = r.bill;
    const x = b || r.calc;
    const st = b ? `<span class="chip ${H.billChip(b)}">${esc(b.label)}</span>` : '<span class="chip">還沒開立</span>';
    let act = '';
    if (b && b.st === 'ask') act = `<button class="btn sm p" data-act="hqReplyOpen" data-id="${esc(r.id)}" data-v="${esc(b.mon)}">回覆並重開<span class="vh">：${esc(r.short)}</span></button>`;
    else if (b && b.st !== 'paid') act = `<button class="btn sm" data-act="hqPayOpen" data-id="${esc(r.id)}" data-v="${esc(b.id)}">登記收款<span class="vh">：${esc(r.short)}</span></button>`;
    const mon = b ? b.mon : r.calc.mon;
    return `<tr${b ? '' : ' class="dim"'} ${hw('bill', `${r.id}|${mon}`)}><th scope="row"><button class="lnk" ${hw('bill', `${r.id}|${mon}`)}><b>${esc(r.short)}</b></button><small>加盟主 ${esc(r.owner || '')}</small></th>
      <td class="n">${money(x.rev)}<small>日結 ${x.days} 天</small></td><td class="n">${money(x.roy)}</td><td class="n">${money(x.mktAmt)}</td><td class="n">${money(x.cen)}<small>${x.cenN} 張</small></td>
      <td class="n"><b>${money(x.total)}</b></td><td class="n">${b ? money(b.paidAmt) : '—'}</td><td>${st}</td><td>${act}</td></tr>`;
  };
  const billHist = (b) => `<ol class="calc">${(b.hist || []).map((x) => `<li>${L.md(x.date)} ${OS.hm(x.t)}　${esc(x.text)}</li>`).join('')}</ol>`;
  H.hqBills = function hqBills(h) {
    const bv = h.bills;
    const t = bv.tot;
    const todo = bv.rows.filter((r) => !r.bill && r.calc.days).length;
    const p = h.meta.policy;
    return `${head(h, '對帳', `${mn(bv.mon)}對帳單・${L.md(bv.due)} 前付款`, todo ? `<button class="btn p" data-act="hqBillIssue" data-v="${esc(bv.mon)}">開立 ${mn(bv.mon)}對帳單（${todo} 家）</button>` : '')}
    <p class="note lead" ${hw('policy', '')}>每月 1 日開立上個月的：權利金 ${p.roy}%＋行銷基金 ${p.mkt}%（照日結營收）＋中央廚房物料（照那個月的叫貨單）。加盟主在自己的「財務」確認金額或提出疑問；有疑問的會出現在總覽。</p>
    <section class="kpis">
      ${hkpi(`${mn(bv.mon)}應收`, money(t.total), `已開立 ${t.issued}／${t.n} 家`, 'billTot', 'total')}
      ${hkpi('已收', money(t.paid), t.total ? `${Math.round((t.paid / t.total) * 100)}%` : '—', 'billTot', 'paid')}
      ${hkpi('未收', money(t.left), `${L.md(bv.due)} 到期`, 'billTot', 'left')}
      ${hkpi('逾期未收', money(t.over), t.overN ? `${t.overN} 張` : '目前沒有', 'billTot', 'over', t.over ? ' dn' : '')}
    </section>
    <section class="pn"><h2><button class="lnk" ${hw('billTot', 'total')}>${mn(bv.mon)}對帳單</button><span class="r" data-nowhy>${bv.rows.length} 家加盟店</span></h2>
      <div class="scroll"><table class="hqt bills"><thead><tr><th>門市</th><th class="n">營收</th><th class="n">權利金</th><th class="n">行銷基金</th><th class="n">中央廚房物料</th><th class="n">合計</th><th class="n">已收</th><th>狀態</th><th><span class="vh">動作</span></th></tr></thead>
      <tbody>${bv.rows.map((r) => billRow(h, r)).join('') || '<tr><td colspan="9" class="empty">還沒有加盟店</td></tr>'}</tbody></table></div>
      <p class="note mt" data-nowhy>權利金＋行銷基金＝加盟店財務頁「抽成＋權利金」裡的同一筆；中央廚房物料＝加盟店財務頁「供應商：中央廚房」那個月的金額（到貨少的照實收量）。兩邊對得起來，加盟主才放心。</p></section>
    ${bv.rows.filter((r) => r.bill).length ? `<div class="stores mt">${bv.rows.filter((r) => r.bill).map((r) => `<section class="pn" ${hw('bill', `${r.id}|${r.bill.mon}`)}><h2><button class="lnk" ${hw('bill', `${r.id}|${r.bill.mon}`)}>${esc(r.short)}・${mn(r.bill.mon)}</button><span class="r"><span class="chip ${H.billChip(r.bill)}">${esc(r.bill.label)}</span></span></h2>
      ${r.bill.st === 'ask' ? `<p class="banner bad">加盟主的疑問：${esc(r.bill.ask.note)}</p>` : ''}
      ${billHist(r.bill)}
      ${r.bill.pay.length ? `<p class="note">收款：${r.bill.pay.map((x) => `${L.md(x.date)} ${money(x.amt)}（${C.PAY_HOW[x.how]}）`).join('、')}${r.bill.left ? `；還差 ${money(r.bill.left)}` : ''}</p>` : ''}</section>`).join('')}</div>` : ''}
    ${bv.old.length ? `<section class="pn mt"><h2>之前的對帳單</h2><div class="list">${bv.old.map((r) => `<div class="li"><span class="chip ${H.billChip(r.bill)}">${esc(r.bill.label)}</span><button class="m" ${hw('bill', `${r.id}|${r.bill.mon}`)}><b>${esc(r.short)} ${mn(r.bill.mon)}：${money(r.bill.total)}</b><p>已收 ${money(r.bill.paidAmt)}${r.bill.left ? `、還差 ${money(r.bill.left)}` : ''}</p></button>${r.bill.st === 'paid' ? '' : r.bill.st === 'ask' ? `<button class="btn sm" data-act="hqReplyOpen" data-id="${esc(r.id)}" data-v="${esc(r.bill.mon)}">回覆並重開</button>` : `<button class="btn sm" data-act="hqPayOpen" data-id="${esc(r.id)}" data-v="${esc(r.bill.id)}">登記收款</button>`}</div>`).join('')}</div></section>` : ''}`;
  };
  const findBill = (h, sid, test) => {
    const all = [...h.bills.rows.filter((r) => r.bill), ...h.bills.old];
    const r = all.find((x) => x.id === sid && test(x.bill));
    return r ? { r, b: r.bill } : null;
  };
  H.payModal = (h, sid, bid) => {
    const x = findBill(h, sid, (b) => b.id === bid);
    if (!x) return '';
    const { r, b } = x;
    return `<h2>登記收款：${esc(r.short)} ${mn(b.mon)}</h2><p class="note">合計 ${money(b.total)}，已收 ${money(b.paidAmt)}，還差 ${money(b.left)}。可以分次登記（分期）。</p>
    <input type="hidden" id="bp-store" value="${esc(sid)}"><input type="hidden" id="bp-id" value="${esc(bid)}">
    <div class="two"><label class="field">金額<input id="bp-amt" type="number" inputmode="numeric" min="1" max="${b.left}" value="${b.left}"></label><label class="field">收款日期<input id="bp-date" type="date" max="${today(h)}" value="${today(h)}"></label></div>
    <fieldset class="field"><legend>方式</legend><div class="filters">${Object.entries(C.PAY_HOW).map(([k, v], i) => `<label class="radio"><input type="radio" name="bp-how" value="${k}" ${i ? '' : 'checked'}><span><b>${v}</b></span></label>`).join('')}</div></fieldset>
    <label class="field">備註（選填）<input id="bp-note" maxlength="40" placeholder="例如：第一期"></label>
    <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="hqPaySend">登記</button></div>`;
  };
  H.replyModal = (h, sid, mon) => {
    const x = findBill(h, sid, (b) => b.mon === mon);
    if (!x) return '';
    const { r, b } = x;
    return `<h2>回覆並重開：${esc(r.short)} ${mn(mon)}</h2>
    <p class="banner bad">${esc(b.ask.by)}：${esc(b.ask.note)}</p>
    <input type="hidden" id="br-store" value="${esc(sid)}"><input type="hidden" id="br-mon" value="${esc(mon)}">
    <label class="field">回覆（會寫進對帳單並通知加盟主）<textarea id="br-note" rows="3" maxlength="120" placeholder="例如：同意分兩期：12/10 前付一半，12/25 前付另一半"></textarea></label>
    <p class="note">重開時金額會照最新的日結和叫貨單重算一次；加盟主確認後就可以登記收款（分期就分次登記）。</p>
    <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="hqReplySend">回覆並重開</button></div>`;
  };

  /* ================= 巡店 ================= */
  const fixSt = (f) => (f.st === 'done' ? '<span class="chip amber">門市回報已改善</span>' : f.over ? '<span class="chip red">逾期</span>' : '<span class="chip">改善中</span>');
  H.hqAudit = function hqAudit(h) {
    const av = h.audits;
    const wait = av.fixes.filter((f) => f.st === 'done');
    return `${head(h, '巡店', `${C.AUDIT_ITEMS.length} 項檢查・不合格的變成改善事項`)}
    ${h.role === 'sup' ? `<p class="note lead" data-nowhy>你負責：${esc(av.rows.map((r) => r.short).join('、'))}。</p>` : ''}
    <section class="pn"><h2>各店<span class="r">建議每月至少巡一次</span></h2>
      <div class="scroll"><table class="hqt"><thead><tr><th>門市</th><th>上次巡店</th><th class="n">分數</th><th class="n">改善中</th><th class="n">等確認</th><th class="n">逾期</th><th><span class="vh">動作</span></th></tr></thead>
      <tbody>${av.rows.map((r) => `<tr ${hw('auditS', r.id)}><th scope="row"><button class="lnk" ${hw('auditS', r.id)}><b>${esc(r.short)}</b></button> <span class="chip ${r.type === 'fr' ? 'amber' : ''}">${C.TYPE[r.type]}</span></th>
        <td>${r.last ? `${L.md(r.last.date)}・${esc(r.last.by)}<small>${r.days} 天前</small>` : '還沒巡過'}</td>
        <td class="n">${r.last ? `${r.last.score} 分<small>${C.grade(r.last.score)}</small>` : '—'}</td><td class="n">${r.open}</td><td class="n">${r.wait}</td><td class="n${r.over ? ' over' : ''}">${r.over}</td>
        <td><button class="btn sm p" data-act="hqAuditOpen" data-id="${esc(r.id)}">開始巡店<span class="vh">：${esc(r.short)}</span></button></td></tr>`).join('')}</tbody></table></div></section>
    <section class="pn mt"><h2>改善事項<span class="r"><button class="lnk" ${hw('fixes', '')}>${wait.length ? `${wait.length} 項等你確認` : `${av.fixes.length} 項還沒結案`}</button></span></h2>
      ${av.fixes.length ? `<div class="list">${av.fixes.map((f) => `<div class="li fix">${fixSt(f)}<button class="m" ${hw('fixH', `${f.id}|${f.aid}|${f.item}`)}><b>${esc(f.short)}：${esc(f.text)}</b>
        <p>${L.md(f.adate)} 巡店・${L.md(f.due)} 前改善</p>${f.done ? `<p>門市回報（${esc(f.done.by)}，${L.md(f.done.date)}）：${esc(f.done.note)}</p>` : ''}${f.hist.filter((x) => /退回/.test(x.text)).map((x) => `<p>${esc(x.text)}</p>`).join('')}</button>
        ${f.st === 'done' ? `<div class="acts2"><button class="btn sm" data-act="hqFixNo" data-id="${esc(f.id)}" data-a="${esc(f.aid)}" data-v="${esc(f.item)}">退回<span class="vh">：${esc(f.text)}</span></button><button class="btn sm p" data-act="hqFixOk" data-id="${esc(f.id)}" data-a="${esc(f.aid)}" data-v="${esc(f.item)}">確認結案<span class="vh">：${esc(f.text)}</span></button></div>` : ''}</div>`).join('')}</div>` : '<p class="empty">目前沒有還沒結案的改善事項。</p>'}
      <p class="note mt" data-nowhy>流程：巡店勾「不合格」→ 店長在門市的「今天」頁回報怎麼改善 → 督導確認結案，還不行就退回並寫原因（延 2 天）。</p></section>
    <section class="pn mt"><h2>巡店紀錄</h2>${av.hist.length ? `<div class="list">${av.hist.map((x) => `<div class="li"><span class="chip ${x.a.score >= 90 ? 'green' : x.a.score >= 75 ? '' : 'red'}" ${hw('auditA', `${x.id}|${x.a.id}`)}>${x.a.score} 分</span><button class="m" ${hw('auditA', `${x.id}|${x.a.id}`)}><b>${esc(x.short)}・${L.md(x.a.date)} ${OS.hm(x.a.t)}・${esc(x.a.by)}</b><p>${x.a.bad ? `${x.a.bad} 項要改善` : '全部合格'}${x.a.sum ? `：${esc(x.a.sum)}` : ''}</p></button></div>`).join('')}</div>` : '<p class="empty">還沒有巡店紀錄。</p>'}</section>`;
  };
  H.auditModal = (h, sid) => {
    const r = h.audits.rows.find((x) => x.id === sid);
    if (!r) return '';
    return `<h2>巡店：${esc(r.short)}</h2><p class="note">${C.AUDIT_ITEMS.length} 項，每項選合格、不合格或不適用。不合格的寫清楚看到什麼，會變成改善事項通知店長（${C.AUDIT_FIX_DAYS} 天內改善）。</p>
    <input type="hidden" id="au-store" value="${esc(sid)}">
    ${C.AUDIT.map((sec) => `<h3 class="mt" style="font-size:15px">${esc(sec.sec)}</h3>${sec.items.map((x) => `<fieldset class="ai"><legend>${esc(x.t)}</legend>${x.sys && r.hints[x.sys] ? `<p class="note">${esc(r.hints[x.sys])}</p>` : ''}
      <div class="seg3">${[['ok', '合格'], ['bad', '不合格'], ['na', '不適用']].map(([v, l]) => `<label><input type="radio" name="au-${x.id}" value="${v}" ${v === 'ok' ? 'checked' : ''}> ${l}</label>`).join('')}</div>
      <label class="field sm">不合格說明<input id="au-n-${x.id}" maxlength="60" placeholder="例如：看到什麼、量到多少"></label></fieldset>`).join('')}`).join('')}
    <label class="field mt">總評（選填）<textarea id="au-sum" rows="2" maxlength="120" placeholder="例如：食材成本偏高，份量要統一"></textarea></label>
    <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="hqAuditSend">送出巡店結果</button></div>`;
  };
  H.fixNoModal = (h, sid, aid, item) => {
    const f = h.audits.fixes.find((x) => x.id === sid && x.aid === aid && x.item === item);
    if (!f) return '';
    return `<h2>退回改善：${esc(f.short)}</h2><p class="note"><b>${esc(f.text)}</b></p>${f.done ? `<p class="note">門市回報：${esc(f.done.note)}</p>` : ''}
    <input type="hidden" id="fx-store" value="${esc(sid)}"><input type="hidden" id="fx-aid" value="${esc(aid)}"><input type="hidden" id="fx-item" value="${esc(item)}">
    <label class="field">還要改什麼（會通知店長，期限延 2 天）<textarea id="fx-note" rows="3" maxlength="60" placeholder="例如：請拍電子秤的照片傳給督導"></textarea></label>
    <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="hqFixNoSend">退回</button></div>`;
  };

  /* ================= 中央採購 ================= */
  // 同一家店、同一批（同時間叫貨／出貨／驗收）的叫貨單併成一行
  const poGroups = (list, key) => {
    const g = [];
    list.forEach((x) => {
      const k = `${x.id}|${key(x)}`;
      let r = g.find((y) => y.k === k);
      if (!r) g.push(r = { k, id: x.id, short: x.short, at: key(x), list: [] });
      r.list.push(x);
    });
    return g;
  };
  const poItems = (g, got) => g.list.map((x) => `${esc(x.name)} ${OS.qty(x.qty, x.unit)}${got && x.got != null && x.got !== x.qty ? `（實收 ${OS.qty(x.got, x.unit)}）` : ''}`).join('、');
  const poNos = (g) => g.list.map((x) => esc(x.po)).join('、');
  const poList = (groups, got, btn, state) => `<div class="list">${groups.map((g) => `<div class="li"><button class="m" ${hw('poG', `${state}|${g.id}|${g.list.map((x) => x.po).join(',')}`)}><b>${esc(g.short)}<span class="note"> ${g.list.length} 張</span></b><p class="items">${poItems(g, got)}</p><p>${g.at}・${poNos(g)}</p></button>${btn ? btn(g) : ''}</div>`).join('')}</div>`;
  H.hqSupply = function hqSupply(h) {
    const sv = h.supply;
    const can = h.pages.includes('hqSupply');
    const wait = poGroups(sv.wait, (x) => `${L.md(x.date)} ${OS.hm(x.at)} 叫貨`);
    const ship = poGroups(sv.ship, (x) => `${L.md(x.ship.date)} ${OS.hm(x.ship.at)} 出貨`);
    const arr = poGroups(sv.arr, (x) => `${OS.hm(x.arr.at)} 驗收`);
    const first = new Set();
    const shipBtn = (g) => (can && !first.has(g.id) && first.add(g.id) ? `<button class="btn sm" data-act="hqShip" data-id="${esc(g.id)}">出貨<span class="vh">：${esc(g.short)}</span></button>` : '');
    return `${head(h, '中央採購', sv.wait.length ? `${sv.stores} 家 ${sv.wait.length} 張待出貨` : '目前沒有待出貨', sv.wait.length && can ? `<button class="btn p" data-act="hqShipAll">全部出貨（${sv.wait.length} 張）</button>` : '')}
    <p class="note lead" data-nowhy>各店叫「${C.CK}」的貨（滷肉、手工水餃、滷蛋、紅茶基底）會彙總到這裡：照揀貨單備貨、出貨，門市照原本的流程驗收入庫。物料款每月進加盟店的對帳單（直營店是內部調撥，不收款）。</p>
    <div class="g g2">
      <section class="pn"><h2>揀貨單<span class="r">待出貨・各店加總</span></h2>
        ${sv.pick.length ? `<div class="scroll"><table class="hqt"><thead><tr><th>品項</th><th class="n">合計</th><th>各店</th></tr></thead><tbody>${sv.pick.map((p) => `<tr ${hw('pick', p.iid)}><th scope="row"><button class="lnk" ${hw('pick', p.iid)}><b>${esc(p.name)}</b></button></th><td class="n"><b>${OS.qty(p.qty, p.unit)}</b></td><td>${p.by.map((b) => `${esc(b.short)} ${OS.qty(b.qty, p.unit)}`).join('、')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">目前沒有待出貨的叫貨單。</p>'}</section>
      <section class="pn"><h2>待出貨<span class="r">照門市</span></h2>
        ${wait.length ? poList(wait, false, shipBtn, 'wait') : '<p class="empty">都出貨了。</p>'}</section>
    </div>
    <div class="g g2 mt">
      <section class="pn"><h2>配送中<span class="r"><button class="lnk" ${hw('supTot', 'ship')}>${sv.ship.length} 張</button></span></h2>${ship.length ? poList(ship, false, null, 'ship') : '<p class="empty">沒有配送中的貨。</p>'}</section>
      <section class="pn"><h2>今天已到貨<span class="r"><button class="lnk" ${hw('supTot', 'arr')}>${sv.arr.length} 張</button></span></h2>${arr.length ? poList(arr, true, null, 'arr') : '<p class="empty">今天還沒有到貨。</p>'}</section>
    </div>
    ${h.role === 'admin' ? `<section class="pn mt"><h2 data-nowhy>${mn(sv.mon)}中央廚房物料<span class="r">到目前</span></h2>
      <div class="scroll"><table class="hqt"><thead><tr><th>門市</th><th class="n">叫貨單</th><th class="n">金額</th><th>怎麼收</th></tr></thead><tbody>${sv.month.map((m) => `<tr ${hw('cenM', m.id)}><th scope="row"><button class="lnk" ${hw('cenM', m.id)}><b>${esc(m.short)}</b></button></th><td class="n">${m.n} 張</td><td class="n">${money(m.amt)}</td><td>${m.type === 'fr' ? '下個月 1 日進對帳單' : '直營：內部調撥，不收款'}</td></tr>`).join('')}</tbody></table></div></section>` : ''}`;
  };

  /* ================= 菜單和 SOP ================= */
  H.hqLib = function hqLib(h) {
    const lv = h.lib;
    const ad = admin(h);
    const latest = lv.docs.filter((d) => d.upd).sort((a, b) => (b.upd.date + b.upd.t).localeCompare(a.upd.date + a.upd.t));
    return `${head(h, '菜單和 SOP', '總部改一次，同步到每一家')}
    <p class="note lead" data-nowhy>門市不能改總部的 SOP 和菜單（門市自己另外寫的 SOP 可以）。總部更新後，每家店全員都會收到通知，員工在「知識中心」看完按「已讀」，這裡看得到每家讀了幾人。</p>
    ${latest.length ? `<section class="pn"><h2>最近的更新<span class="r">已讀人數</span></h2><div class="list">${latest.map((d) => `<div class="li"><div class="m"><button class="lnk" ${hw('ack', d.id)}><b>${esc(d.id)}《${esc(d.title)}》${esc(d.ver)}</b></button><p ${hw('ack', d.id)}>${L.md(d.upd.date)}・${esc(d.upd.by || '')}：${esc(d.upd.chg)}</p>
      <p class="acks">${d.acks.map((a) => `<button class="chip lnk ${a.of && a.n === a.of ? 'green' : a.of && a.n / a.of < 0.6 ? 'red' : 'amber'}" ${hw('ack', `${d.id}|${a.id}`)}>${esc(a.short)} ${a.n}/${a.of}<span class="vh">人已讀，看怎麼算</span></button>`).join(' ')}</p></div></div>`).join('')}</div></section>` : ''}
    <div class="g g2 mt">
      <section class="pn"><h2>總部 SOP<span class="r" data-nowhy>${lv.docs.length} 份</span></h2>${ad ? '<div class="mb"><button class="btn sm" data-act="hqDocEdit">＋ 新增 SOP</button></div>' : ''}
        <div class="list">${lv.docs.map((d) => `<div class="li"><span class="chip">${esc(d.ver)}</span><button class="m" ${hw('doc', d.id)}><b>${esc(d.id)}《${esc(d.title)}》</b><p>${esc(OS.SEED.docCats[d.cat] || d.cat)}・${d.steps.length} 個步驟${d.upd ? `・${L.md(d.upd.date)} 更新` : ''}</p></button>
          <div class="acts2"><button class="btn sm" data-act="hqDocView" data-id="${esc(d.id)}">看內容<span class="vh">：${esc(d.title)}</span></button>${ad ? `<button class="btn sm" data-act="hqDocEdit" data-id="${esc(d.id)}">更新<span class="vh">：${esc(d.title)}</span></button>` : ''}</div></div>`).join('')}</div></section>
      <section class="pn"><h2>總部菜單<span class="r" data-nowhy>${lv.menu.length} 項</span></h2>${ad ? '<div class="mb"><button class="btn sm" data-act="hqMenuEdit">＋ 新增品項</button></div>' : ''}
        <div class="list">${lv.menu.map((m) => `<div class="li"><span class="chip">${esc(C.MENU_CAT[m.cat] || '')}</span><button class="m" ${hw('menuH', m.id)}><b>${esc(m.name)}　${money(m.now)}</b>${m.next && m.next.from > today(h) ? `<p><span class="chip amber">${L.md(m.next.from)} 起 ${money(m.next.price)}</span></p>` : ''}<p>${esc(m.portion || '')}</p></button>${ad ? `<button class="btn sm" data-act="hqMenuEdit" data-id="${esc(m.id)}">修改<span class="vh">：${esc(m.name)}</span></button>` : ''}</div>`).join('')}</div>
        <p class="note mt">售價可以設「幾月幾日起」，到那天各店的菜單自動換；份量是給廚房和稽核用的標準。</p></section>
    </div>`;
  };
  H.docView = (h, id) => {
    const d = h.lib.docs.find((x) => x.id === id);
    if (!d) return '';
    return `<h2>${esc(d.id)}《${esc(d.title)}》${esc(d.ver)}</h2>${d.upd ? `<p class="note">${L.md(d.upd.date)} 更新：${esc(d.upd.chg)}</p>` : ''}<ol class="calc">${d.steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>
    <div class="acts">${admin(h) ? `<button class="btn" data-act="hqDocEdit" data-id="${esc(d.id)}">更新</button>` : ''}<button class="btn p" data-act="close">關閉</button></div>`;
  };
  H.docEdit = (h, id) => {
    const d = id ? h.lib.docs.find((x) => x.id === id) : null;
    return `<h2>${d ? `更新 ${esc(d.id)}` : '新增總部 SOP'}</h2><p class="note">儲存後同步到 ${h.meta.stores.length} 家門市，全員通知；版本號會自動加 0.1。</p>
    <input type="hidden" id="hd-id" value="${esc(d ? d.id : '')}">
    <div class="two"><label class="field">標題<input id="hd-title" maxlength="30" value="${esc(d ? d.title : '')}"></label>
    <label class="field">分類<select id="hd-cat">${Object.entries(OS.SEED.docCats).map(([k, v]) => `<option value="${k}" ${(d ? d.cat : 'SOP') === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label></div>
    <label class="field">步驟（一行一步）<textarea id="hd-steps" rows="7" maxlength="3000">${esc(d ? d.steps.join('\n') : '')}</textarea></label>
    <label class="field">關鍵字（員工問問題時用，用頓號分開）<input id="hd-kw" maxlength="200" value="${esc(d ? (d.kw || []).filter((x) => x !== d.title).join('、') : '')}"></label>
    <label class="field">這次改了什麼（會通知每一家店）<input id="hd-chg" maxlength="60" placeholder="例如：番茄牛肉麵冬季版：牛番茄改 150g"></label>
    <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="hqDocSend">儲存並同步</button></div>`;
  };
  H.menuEdit = (h, id) => {
    const m = id ? h.lib.menu.find((x) => x.id === id) : null;
    return `<h2>${m ? `修改 ${esc(m.name)}` : '新增品項'}</h2><p class="note">儲存後同步到 ${h.meta.stores.length} 家門市的菜單，全員通知。</p>
    <input type="hidden" id="hm-id" value="${esc(m ? m.id : '')}">
    <div class="two"><label class="field">品名<input id="hm-name" maxlength="16" value="${esc(m ? m.name : '')}"></label>
    <label class="field">分類<select id="hm-cat">${Object.entries(C.MENU_CAT).map(([k, v]) => `<option value="${k}" ${(m ? m.cat : 'main') === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label></div>
    <div class="two"><label class="field">售價（元）<input id="hm-price" type="number" inputmode="numeric" min="1" max="5000" value="${m ? (m.next ? m.next.price : m.price) : ''}"></label>
    <label class="field">幾月幾日起（選填，空白＝即日起）<input id="hm-from" type="date" min="${L.addDays(today(h), 1)}" value="${m && m.next ? m.next.from : ''}"></label></div>
    <label class="field">標準份量<input id="hm-portion" maxlength="80" value="${esc(m ? m.portion || '' : '')}" placeholder="例如：牛腱 120g、拉麵條 200g、湯 450ml"></label>
    <div class="acts">${m ? '<button class="btn" data-act="hqMenuOff">停售</button>' : ''}<button class="btn" data-act="close">取消</button><button class="btn p" data-act="hqMenuSend">儲存並同步</button></div>`;
  };

  /* ================= 總部人員 ================= */
  H.hqTeam = function hqTeam(h) {
    const demo = H.demo(h);
    const team = h.meta.team.filter((m) => m.active);
    const storeName = (id) => (h.meta.stores.find((s) => s.id === id) || {}).short || id;
    return `${head(h, '總部人員', `${team.length} 位・角色和權限`, '<button class="btn p" data-act="hqTeamEdit">＋ 新增總部人員</button>')}
    <p class="note lead">${demo ? '試用模式不用登入：用上方試用列切換總監、督導、中央廚房，看每個角色的畫面。' : '總部人員和門市的人一樣用「名字＋PIN」登入；登入時先選「總部」。角色改了或停用，那個人在所有裝置上的登入都會失效。'}</p>
    <section class="pn"><h2>總部人員</h2><div class="list">${team.map((m) => `<div class="li"><span class="chip ${m.role === 'admin' ? 'red' : m.role === 'sup' ? 'amber' : ''}">${C.HROLE[m.role]}</span><div class="m"><b>${esc(m.name)}・${esc(m.title)}${h.me && m.id === h.me.id ? '（你）' : ''}</b>
      <p>${m.role === 'sup' ? `負責：${m.stores.length ? esc(m.stores.map(storeName).join('、')) : '全部門市'}` : m.role === 'admin' ? '全部門市、全部功能' : '中央採購、出貨'}${demo ? '' : `・PIN ${m.hasPin ? (m.pinTemp ? '臨時（第一次登入要改）' : '已設定') : '沒有'}`}</p></div>
      <div class="acts2"><button class="btn sm" data-act="hqTeamEdit" data-id="${esc(m.id)}">修改<span class="vh">：${esc(m.name)}</span></button>${h.me && m.id !== h.me.id ? `<button class="btn sm" data-act="hqTeamOff" data-id="${esc(m.id)}">停用<span class="vh">：${esc(m.name)}</span></button>` : ''}</div></div>`).join('')}</div></section>
    <section class="pn mt"><h2>權限一覽<span class="r">伺服器照角色給資料</span></h2>
      <div class="scroll"><table class="fac perm"><thead><tr><th scope="col">角色</th><th scope="col">能做</th><th scope="col">不能做／看不到</th></tr></thead><tbody>${C.PERM_TABLE.map((r) => `<tr><th scope="row">${esc(r.who)}</th><td data-l="能做">${esc(r.can)}</td><td data-l="不能">${esc(r.not)}</td></tr>`).join('')}</tbody></table></div>
      <p class="note mt">看不到的資料不是藏起來：伺服器根本不會送到那個人的手機。</p></section>
    <section class="pn mt"><h2>門市帳號<span class="r">每家店自己管員工</span></h2>
      <div class="list">${h.meta.stores.map((s) => `<div class="li"><span class="chip ${s.type === 'fr' ? 'amber' : ''}">${C.TYPE[s.type]}</span><div class="m"><b>${esc(s.short)}・${s.type === 'fr' ? '加盟主' : '負責人'} ${esc(s.owner)}</b><p>員工由加盟主／店長在自己店的「人員」新增，總部看不到 PIN</p></div>${demo ? '' : `<button class="btn sm" data-act="hqOwnerPinOpen" data-id="${esc(s.id)}">重設${s.type === 'fr' ? '加盟主' : '負責人'} PIN<span class="vh">：${esc(s.short)}</span></button>`}</div>`).join('')}</div>
      <p class="note mt">加盟主忘記 PIN：總部重設一組臨時 PIN 告訴加盟主，第一次登入要改。</p></section>
    ${!demo && admin(h) ? `<section class="pn mt"><h2>清除全部資料</h2><p class="note">總部和 ${h.meta.stores.length} 家門市的資料會一起刪除（員工、班表、打卡、日結、對帳單、巡店紀錄），不能復原。要先輸入你的 PIN。</p>
      <div class="mt"><button class="btn" data-act="hqWipe">清除全部資料、重新開始</button></div></section>` : ''}`;
  };
  H.teamEdit = (h, id) => {
    const m = id ? h.meta.team.find((x) => x.id === id) : null;
    const demo = H.demo(h);
    const role = m ? m.role : 'sup';
    return `<h2>${m ? `修改 ${esc(m.name)}` : '新增總部人員'}</h2>
    <input type="hidden" id="ht-id" value="${esc(m ? m.id : '')}">
    <div class="two"><label class="field">名字<input id="ht-name" maxlength="12" value="${esc(m ? m.name : '')}"></label><label class="field">職稱<input id="ht-title" maxlength="12" value="${esc(m ? m.title : '')}" placeholder="例如：營運督導"></label></div>
    <fieldset class="field"><legend>角色</legend><div class="filters">${Object.entries(C.HROLE).map(([k, v]) => `<label class="radio"><input type="radio" name="ht-role" value="${k}" ${role === k ? 'checked' : ''}><span><b>${v}</b><small>${esc(C.PERM_TABLE[['admin', 'sup', 'ck'].indexOf(k)].can)}</small></span></label>`).join('')}</div></fieldset>
    <fieldset class="field"><legend>督導負責的門市（不勾＝全部）</legend>${h.meta.stores.map((s) => `<label class="field chkrow"><input type="checkbox" data-ht-store="${esc(s.id)}" ${m && (m.stores || []).includes(s.id) ? 'checked' : ''}> ${esc(s.short)}</label>`).join('')}</fieldset>
    ${demo || m ? '' : '<label class="field">PIN（4–8 位數字，第一次登入要改）<input id="ht-pin" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password"></label>'}
    <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="hqTeamSend">儲存</button></div>`;
  };
  H.ownerPinModal = (h, sid) => {
    const s = h.meta.stores.find((x) => x.id === sid);
    if (!s) return '';
    return `<h2>重設 ${esc(s.short)} ${esc(s.owner)} 的 PIN</h2><p class="note">設一組臨時 PIN，用電話或當面告訴加盟主；第一次登入要改成自己的，原本在其他裝置上的登入會失效。</p>
    <input type="hidden" id="op-store" value="${esc(sid)}">
    <label class="field">臨時 PIN（4–8 位數字）<input id="op-pin" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password"></label>
    <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="hqOwnerPinSend">重設</button></div>`;
  };

  /* ================= 門市那邊：對帳單、巡店改善、總部 SOP、菜單 ================= */
  const S = (OS.hqStore = {});
  const wa = (k, a) => OS.lv.whyAttr(k, a); // 點開看怎麼算（live-why.js）
  // 今天頁：要讀的總部 SOP（每個人）、巡店改善（店長以上）、待確認的對帳單（加盟主）
  S.today = function today2(st, D) {
    const x = D.hq;
    if (!x) return '';
    const parts = [];
    if (x.docs.length) {
      parts.push(`<section class="pn hqs"><h2>總部更新的 SOP<span class="r">請閱讀後按已讀</span></h2><div class="list">${x.docs.map((d) => `<div class="li"><span class="chip amber">${esc(d.ver)}</span><button class="m" ${wa('hqDoc', d.id)}><b>${esc(d.id)}《${esc(d.title)}》</b><p>${L.md(d.upd.date)}：${esc(d.upd.chg)}</p></button>
        <div class="acts2"><button class="btn sm" data-act="hqDocRead" data-id="${esc(d.id)}">看內容<span class="vh">：${esc(d.title)}</span></button><button class="btn sm p" data-act="docAck" data-id="${esc(d.id)}">已讀<span class="vh">：${esc(d.title)}</span></button></div></div>`).join('')}</div></section>`);
    }
    if (x.fixes.length || x.fixWait.length) {
      parts.push(`<section class="pn hqs"><h2>巡店改善<span class="r" data-nowhy>${x.fixes.length ? `${x.fixes.length} 項要回報` : '等總部確認'}</span></h2><div class="list">${[...x.fixes, ...x.fixWait].map((f) => `<div class="li">${f.st === 'done' ? '<span class="chip amber">等總部確認</span>' : f.over ? '<span class="chip red">逾期</span>' : `<span class="chip">${L.md(f.due)} 前</span>`}<button class="m" ${wa('fix', `${f.aid}|${f.item}`)}><b>${esc(f.text)}</b><p>${L.md(f.adate)} ${esc(f.by)} 巡店${f.done ? `・已回報：${esc(f.done.note)}` : ''}${f.hist.filter((y) => /退回/.test(y.text)).map((y) => `・${esc(y.text)}`).join('')}</p></button>
        ${f.st === 'open' ? `<button class="btn sm p" data-act="auditFixOpen" data-id="${esc(f.aid)}" data-v="${esc(f.item)}">回報已改善<span class="vh">：${esc(f.text)}</span></button>` : ''}</div>`).join('')}</div></section>`);
    }
    if (x.billTodo.length) {
      parts.push(`<section class="pn hqs"><h2>總部對帳單<span class="r">請確認金額</span></h2><div class="list">${x.billTodo.map((b) => `<div class="li"><button class="m" ${wa('bill', b.id)}><b>${mn(b.mon)}：${money(b.total)}</b><p>${L.md(b.due)} 前付款</p></button><button class="btn sm p" data-act="go" data-v="finance">到財務確認</button></div>`).join('')}</div></section>`);
    }
    return parts.join('');
  };
  // 財務頁（加盟主）：總部對帳單
  S.finance = function finance2(st, D) {
    const x = D.hq;
    if (!x || !x.bills.length) return '';
    return `<section class="pn mt" id="hqbills"><h2>總部對帳單<span class="r">權利金＋行銷基金＋中央廚房物料</span></h2>
      ${x.bills.map((b) => `<div class="bill" ${wa('bill', b.id)}><div class="phs"><button class="lnk" ${wa('bill', b.id)}><b>${mn(b.mon)}</b></button><span class="chip ${H.billChip(b)}">${esc(b.label)}</span><span class="note">${L.md(b.due)} 前付款</span></div>
        <dl class="sx"><div><dt>營收（日結 ${b.days} 天）</dt><dd>${money(b.rev)}</dd></div><div><dt>權利金 ${(b.pct * 100).toFixed(1)}%</dt><dd>${money(b.roy)}</dd></div><div><dt>行銷基金 ${(b.mkt * 100).toFixed(1)}%</dt><dd>${money(b.mktAmt)}</dd></div><div><dt>中央廚房物料（${b.cenN} 張）</dt><dd>${money(b.cen)}</dd></div><div><dt>合計</dt><dd>${money(b.total)}</dd></div><div><dt>已付</dt><dd>${money(b.paidAmt)}</dd></div></dl>
        <p class="note" data-nowhy>權利金＋行銷基金就是這個月「抽成＋權利金」裡的那一筆；物料款可以對「供應商：中央廚房」。</p>
        ${b.note ? `<p class="note">總部備註：${esc(b.note)}</p>` : ''}
        <ol class="calc">${(b.hist || []).map((y) => `<li>${L.md(y.date)} ${OS.hm(y.t)}　${esc(y.text)}</li>`).join('')}</ol>
        ${['sent', 'ask', 'ok'].includes(b.st) ? `<div class="acts2">${b.st !== 'ask' ? `<button class="btn sm" data-act="billAskOpen" data-id="${esc(b.id)}">有疑問<span class="vh">：${mn(b.mon)}對帳單</span></button>` : ''}${b.st !== 'ok' ? `<button class="btn sm p" data-act="billOk" data-id="${esc(b.id)}">金額沒問題，確認<span class="vh">：${mn(b.mon)}對帳單</span></button>` : ''}</div>` : ''}</div>`).join('')}
    </section>`;
  };
  S.askModal = (st, D, id) => {
    const b = D.hq && D.hq.bills.find((y) => y.id === id);
    if (!b) return '';
    return `<h2>對 ${mn(b.mon)}對帳單有疑問</h2><p class="note">合計 ${money(b.total)}（權利金 ${money(b.roy)}＋行銷基金 ${money(b.mktAmt)}＋中央廚房物料 ${money(b.cen)}）。寫清楚哪裡有疑問，總部回覆後會重開對帳單。</p>
    <input type="hidden" id="ba-id" value="${esc(id)}">
    <label class="field">哪裡有疑問<textarea id="ba-note" rows="3" maxlength="120" placeholder="例如：11/18 的物料到貨少 2 kg；或：可以分兩期付嗎？"></textarea></label>
    <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="billAskSend">送出</button></div>`;
  };
  S.fixModal = (st, D, aid, item) => {
    const f = D.hq && [...D.hq.fixes].find((y) => y.aid === aid && y.item === item);
    if (!f) return '';
    return `<h2>回報已改善</h2><p class="note"><b>${esc(f.text)}</b>（${L.md(f.adate)} ${esc(f.by)} 巡店，${L.md(f.due)} 前）</p>
    <input type="hidden" id="af-aid" value="${esc(aid)}"><input type="hidden" id="af-item" value="${esc(item)}">
    <label class="field">怎麼改善的（總部督導會看這段決定結案）<textarea id="af-note" rows="3" maxlength="80" placeholder="例如：牛腱改用電子秤，每碗秤 120g，晨會說明"></textarea></label>
    <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="auditFixSend">回報</button></div>`;
  };
  S.docModal = (st, D, id) => {
    const d = st.docs.find((x) => x.id === id);
    if (!d) return '';
    const unread = d.upd && !d.upd.ack.includes(D.me.id);
    return `<h2>${esc(d.id)}《${esc(d.title)}》${esc(d.ver)}</h2>${d.upd ? `<p class="note">總部 ${L.md(d.upd.date)} 更新：${esc(d.upd.chg)}</p>` : ''}<ol class="calc">${d.steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>
    <div class="acts"><button class="btn" data-act="close">關閉</button>${unread ? `<button class="btn p" data-act="docAck" data-id="${esc(d.id)}">看完了，已讀</button>` : ''}</div>`;
  };
  // 知識中心：總部菜單
  S.menu = function menu(st, D) {
    if (!D.hq || !D.hq.menu.length) return '';
    return `<section class="pn mt" id="menu"><h2>總部菜單<span class="r">售價與標準份量・總部統一</span></h2>
      <div class="scroll"><table class="hqt menu"><thead><tr><th>品項</th><th class="n">售價</th><th>標準份量</th></tr></thead><tbody>${D.hq.menu.map((m) => `<tr ${wa('menu', m.id)}><th scope="row"><button class="lnk" ${wa('menu', m.id)}><b>${esc(m.name)}</b></button><small>${esc(C.MENU_CAT[m.cat] || '')}</small></th><td class="n">${money(m.now)}${m.next && m.next.from > D.now.date ? `<small>${L.md(m.next.from)} 起 ${money(m.next.price)}</small>` : ''}</td><td>${esc(m.portion || '')}</td></tr>`).join('')}</tbody></table></div>
      <p class="note mt">菜單和售價由總部統一，要調整請聯絡總部。</p></section>`;
  };
})();
