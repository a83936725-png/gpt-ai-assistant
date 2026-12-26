/* 加盟連鎖：總部的畫面。每個頁面都是 (h) → HTML，h＝C.view() 算好的資料（試用在瀏覽器算，正式版由伺服器算好照角色給）。
   這個檔案：總覽、門市、總部標準、加盟策略；第二階段的對帳、巡店、中央採購、菜單和 SOP、總部人員在 live-hq-ops.js。
   點數字看怎麼算（C.why）。 */
(function () {
  const OS = window.OS;
  const L = OS.live;
  const C = L.chain;
  const H = (OS.hq = {});
  const esc = OS.esc;
  const money = (n) => OS.money(n);
  const pc = (x) => (x == null ? '—' : `${(x * 100).toFixed(1)}%`);
  const dot = { high: 'high', mid: 'mid', info: 'info' };

  H.NAME = { hq: '總部總覽', hqStores: '門市', hqBills: '對帳', hqAudit: '巡店', hqSupply: '中央採購', hqLib: '菜單和 SOP', hqStd: '總部標準', hqTeam: '總部人員', hqPlan: '加盟策略' };
  H.badge = (h, v) => {
    if (v === 'hq') return h.dash ? h.dash.flags.filter((f) => f.lvl === 'high').length : 0;
    if (v === 'hqBills' && h.bills) return [...h.bills.rows.map((r) => r.bill), ...h.bills.old.map((r) => r.bill)].filter((b) => b && (b.st === 'ask' || b.over)).length;
    if (v === 'hqAudit' && h.audits) return h.audits.fixes.filter((f) => f.st === 'done' || f.over).length;
    if (v === 'hqSupply' && h.supply) return h.supply.stores;
    return 0;
  };
  H.demo = (h) => !!h.meta.demo;

  const whyAttr = (k, id) => `data-act="hqWhy" data-k="${k}" data-id="${esc(id || '')}"`;
  function head(h, title, sub, right) {
    return `<div class="head"><div><h1>${title}</h1><p>${L.dayLabel(h.now.date)}・${esc(h.meta.brand)} 總部${sub ? `・${sub}` : ''}</p></div>${right ? `<div class="r">${right}</div>` : ''}</div>`;
  }
  H.head = head;
  const kpi = (l, v, d, why) => `<button class="kpi lnk" ${whyAttr(why[0], why[1])}><span class="l">${l}<span class="hint">怎麼算 ›</span></span><span class="v">${v}</span>${d ? `<span class="d">${d}</span>` : ''}</button>`;
  const dd = (k, id, v) => `<dd><button class="lnk" ${whyAttr(k, id)}>${v}</button></dd>`; // 卡片裡的一格，點開看怎麼算
  const typeChip = (t) => `<span class="chip ${t === 'fr' ? 'amber' : ''}">${C.TYPE[t]}</span>`;
  const ownerOf = (s) => `${s.type === 'fr' ? '加盟主' : '負責人'} ${esc(s.owner)}`;
  const mn = (h) => `${+h.dash.mon.slice(5)} 月`;
  const shareText = (p) => {
    const on = Object.keys(C.SHARE).filter((k) => p.share[k]).map((k) => C.SHARE[k]);
    const off = Object.keys(C.SHARE).filter((k) => !p.share[k]).map((k) => C.SHARE[k]);
    return `營收與單數${on.length ? `、${on.join('、')}` : ''}${off.length ? `（不分享：${off.join('、')}）` : ''}`;
  };
  // 表格的一格：看得到→數字（超過總部標準變紅）；沒分享→「未分享」
  const TAG = { food: 'cost', labor: 'cost', prime: 'cost', cmpRate: 'cmp', netR: 'net' };
  const WK = { cmpRate: 'cmp', netR: 'net' }; // 表格欄位 → 說明／門檻用的 key
  function cell(h, k, key, text) {
    const wk = WK[key] || key;
    if (k.hid.includes(TAG[key])) return `<td class="n"><button class="chip lnk" ${whyAttr(wk, k.id)}>未分享<span class="vh">，看說明</span></button></td>`;
    if (k[key] == null) return '<td class="n">—</td>';
    const over = C.over(h.meta, k, wk);
    return `<td class="n${over ? ' over' : ''}"><button class="lnk" ${whyAttr(wk, k.id)}>${text}${over ? '<span class="vh">（超過總部標準）</span>' : ''}</button></td>`;
  }

  // 「需要總部處理」的按鈕：第二階段的事 → 去那一頁處理；各店數字 → 試用切到那家店看，正式版到巡店頁
  const flagBtn = (h, f) => {
    if (f.go && h.pages.includes(f.go)) return `<button class="btn sm" data-act="go" data-v="${f.go}">去處理<span class="vh">：${esc(f.title)}</span></button>`;
    if (!f.id) return '';
    if (H.demo(h)) return `<button class="btn sm" data-act="hqStore" data-id="${esc(f.id)}">看這家店<span class="vh">：${esc(f.title)}</span></button>`;
    return h.pages.includes('hqAudit') ? `<button class="btn sm" data-act="go" data-v="hqAudit">安排巡店<span class="vh">：${esc(f.title)}</span></button>` : '';
  };
  H.flagList = (h, flags, empty) => (flags.length ? `<div class="list">${flags.map((f, i) => `<div class="li"><span class="dot ${dot[f.lvl]}"></span><button class="m" ${whyAttr('flag', i)}><b>${esc(f.title)}</b><p>${esc(f.text)}</p></button>${flagBtn(h, f)}</div>`).join('')}</div>` : `<p class="empty">${empty}</p>`);

  /* ================= 總部總覽 ================= */
  H.hq = function hq(h) {
    const { dash, meta } = h;
    const t = dash.tot;
    const flags = dash.flags;
    const showRoy = t.royAll != null;
    return `${head(h, '總部總覽', `${t.stores} 家門市（直營 ${t.direct}・加盟 ${t.fr}）・${mn(h)}到目前`)}
    ${H.demo(h) ? `<p class="banner" data-nowhy>加盟連鎖試用：總部＋${t.stores} 家範例店。總部只看各店打烊日結後的數字；加盟店照「總部標準 → 分享設定」決定總部看得到哪些。用上方試用列切換總部的角色（總監、督導、中央廚房）或任一家店，用那個人的帳號操作看看。</p>` : ''}
    ${h.role === 'sup' ? `<p class="note" data-nowhy>你是督導：只看得到負責的 ${t.stores} 家門市；對帳和收款由總部管理處理。</p>` : ''}
    <section class="kpis">
      ${kpi('品牌本月營收', money(t.rev), `${t.stores} 家合計・${t.orders.toLocaleString('en-US')} 單`, ['totRev'])}
      ${showRoy ? kpi('權利金＋行銷基金', money(t.royAll), `加盟 ${t.fr} 家・本月應收`, ['totRoy']) : ''}
      ${kpi('平均食材成本率', pc(t.food), `${t.costN} 家有分享・標準 ${meta.policy.th.food}% 以內`, ['totFood'])}
      ${kpi('客訴超過期限', `${t.cmpOver} 件`, `近 30 天客訴 ${t.cmpN} 件（${t.cmpStores} 家有分享）`, ['totCmp'])}
    </section>
    <section class="pn"><h2>需要總部處理<span class="r"><button class="lnk" ${whyAttr('flags', '')}>${flags.length ? `${flags.length} 項` : '目前沒有'}</button></span></h2>
      ${H.flagList(h, flags, '各店都在總部標準以內，也沒有待處理的對帳、巡店改善和出貨。')}
      ${H.demo(h) ? '<p class="note mt" data-nowhy>「看這家店」會切換到那家店的老闆／加盟主畫面（試用）；「去處理」到總部的那一頁。</p>' : ''}</section>
    <section class="pn mt"><h2>各店比較<span class="r">紅字＝超過總部標準・點數字看怎麼算</span></h2>
      <div class="scroll"><table class="hqt"><thead><tr><th>門市</th><th class="n">營收</th><th class="n">客單價</th><th class="n">食材</th><th class="n">人力</th><th class="n">主要成本</th><th class="n">客訴／千單</th><th class="n">逾期</th><th class="n">淨利率</th>${showRoy ? '<th class="n">權利金＋基金</th>' : ''}</tr></thead>
      <tbody>${dash.rows.map((k) => `<tr><th scope="row"><b>${esc(k.short)}</b> ${typeChip(k.type)}<small ${whyAttr('store', k.id)}>${ownerOf(k)}・${k.days ? `已日結 ${k.days} 天` : '還沒日結'}</small></th>
        <td class="n"><button class="lnk" ${whyAttr('rev', k.id)}>${money(k.rev)}</button></td>
        <td class="n">${k.avg ? `<button class="lnk" ${whyAttr('avg', k.id)}>${money(k.avg)}</button>` : '—'}</td>
        ${cell(h, k, 'food', pc(k.food))}${cell(h, k, 'labor', pc(k.labor))}${cell(h, k, 'prime', pc(k.prime))}
        ${cell(h, k, 'cmpRate', k.cmpRate != null ? k.cmpRate.toFixed(1) : '—')}
        <td class="n${k.cmpOver ? ' over' : ''}">${k.cmpOver == null ? '—' : `<button class="lnk" ${whyAttr('cmp', k.id)}>${k.cmpOver} 件</button>`}</td>
        ${cell(h, k, 'netR', pc(k.netR))}
        ${showRoy ? `<td class="n"><button class="lnk" ${whyAttr('roy', k.id)}>${k.type === 'fr' ? money(k.royAll) : '不收'}</button></td>` : ''}</tr>`).join('')}</tbody></table></div>
      <p class="note mt" data-nowhy>本月日結少於 ${C.MINDAYS} 天的店，成本率和淨利率先不提醒（一兩天的叫貨會讓比率失真）。客訴用每千單比較，生意好的店才不會吃虧。</p></section>
    ${H.rank(h)}`;
  };
  // 跨店排名：行銷活動、每道菜、菜單毛利率（照分享設定：加盟店沒分享成本就不排毛利率、沒分享淨利就不寫花費）
  H.rank = (h) => {
    const R = h.dash.rank;
    if (!R || (!R.camps.length && !R.dishes.length && !R.gp.length)) return '';
    const sign = (x) => `${x >= 0 ? '+' : ''}${pc(x)}`;
    const ch = (c) => (c.ch === 'online' ? '線上' : c.ch === 'offline' ? '線下' : '');
    return `<section class="pn mt" id="hqRank"><h2>跨店排名<span class="r" data-nowhy>近 4 週・行銷看近 90 天・照分享設定</span></h2>
      <div class="rk3">
        <div><h3 class="sub">行銷活動成效</h3>${R.camps.length ? `<ol class="rk">${R.camps.slice(0, 6).map((c) => `<li><button class="lnk" ${whyAttr('rkCamp', `${c.sid}|${c.id}`)}><b>${esc(c.short)}・${esc(c.name)}</b><span class="rv ${c.liftPct > 0 ? 'up' : ''}">單數 ${sign(c.liftPct)}</span><small>${ch(c)}${c.roi != null ? `・每花 1 元多賺 ${c.roi.toFixed(1)} 元` : c.cost == null ? '・花費未分享' : c.cost ? '' : '・免費'}</small></button></li>`).join('')}</ol>` : '<p class="empty" data-nowhy>近 90 天各店都沒有記錄行銷活動。</p>'}</div>
        <div><h3 class="sub">每道菜：每天賣幾份</h3>${R.dishes.length ? `<ol class="rk">${R.dishes.slice(0, 6).map((d) => `<li><button class="lnk" ${whyAttr('rkDish', d.name)}><b>${esc(d.name)}</b><span class="rv">${esc(d.stores[0].short)} 最多 ${d.stores[0].perDay} 份</span><small>${d.stores.map((x) => `${esc(x.short)} ${x.perDay}`).join('・')}</small></button></li>`).join('')}</ol>` : '<p class="empty" data-nowhy>各店還沒有每道菜的銷售：門市匯入 POS 的商品銷售報表就會有。</p>'}</div>
        <div><h3 class="sub">菜單毛利率（照配方）</h3>${R.gp.length ? `<ol class="rk">${R.gp.map((g) => `<li><button class="lnk" ${whyAttr('rkGp', g.sid)}><b>${esc(g.short)}</b><span class="rv">${g.gp == null ? '未分享' : pc(g.gp)}</span><small>${g.gp == null ? '加盟店沒有分享成本' : `營收 ${money(g.rev)}・食材 ${money(g.cost)}`}</small></button></li>`).join('')}</ol>` : '<p class="empty" data-nowhy>各店還沒有配方和每道菜的銷售。</p>'}</div>
      </div>
      <p class="note mt" data-nowhy>行銷用單數比開始前 4 週的同一個星期幾；效果好的活動，可以請其他店也做。同一道菜各店差很多，看賣得好的那家怎麼推。</p></section>`;
  };

  /* ================= 門市 ================= */
  H.hqStores = function hqStores(h) {
    const { dash, meta } = h;
    const admin = h.role === 'admin';
    return `${head(h, '門市', `${dash.tot.stores} 家・直營 ${dash.tot.direct}・加盟 ${dash.tot.fr}`, admin ? '<button class="btn p" data-act="hqOpen">＋ 開加盟店</button>' : '')}
    <div class="stores">${dash.rows.map((k) => {
      const s = meta.stores.find((x) => x.id === k.id) || {};
      const fresh = !k.days && !k.orders30;
      const au = h.audits ? h.audits.rows.find((x) => x.id === k.id) : null;
      const br = h.bills ? h.bills.rows.find((x) => x.id === k.id) : null;
      return `<article class="pn store"><h2>${esc(k.short)} ${typeChip(k.type)}${s.sample ? '' : ' <span class="chip green">新開幕</span>'}</h2>
        <p class="note" ${whyAttr('store', k.id)}>${ownerOf(k)}・${esc(String(k.opened || '').replace(/-/g, '/'))} 開幕</p>
        <dl class="sx"><div><dt>本月營收</dt>${dd('rev', k.id, money(k.rev))}</div><div><dt>已日結</dt>${dd('rev', k.id, `${k.days} 天`)}</div><div><dt>員工</dt>${dd('crew', k.id, `${k.crew} 人`)}</div>${k.royAll != null ? `<div><dt>權利金＋基金</dt>${dd('roy', k.id, k.type === 'fr' ? money(k.royAll) : '不收')}</div>` : `<div><dt>經營方式</dt>${dd('store', k.id, C.TYPE[k.type])}</div>`}
          ${au ? `<div><dt>上次巡店</dt>${dd('auditS', k.id, au.last ? `${au.last.score} 分` : '還沒巡')}</div><div><dt>改善中</dt>${dd('auditS', k.id, `${au.open + au.wait} 項${au.over ? `<span class="vh">，逾期 ${au.over} 項</span>` : ''}`)}</div>` : ''}</dl>
        ${br && br.bill ? `<p class="note" ${whyAttr('bill', `${k.id}|${h.bills.mon}`)}>${+h.bills.mon.slice(5)} 月對帳單：<span class="chip ${billChip(br.bill)}">${esc(br.bill.label)}</span> ${money(br.bill.total)}</p>` : ''}
        ${k.type === 'fr' ? `<p class="note" ${whyAttr('policy', '')}>分享給總部：${esc(shareText(meta.policy))}</p>` : '<p class="note" data-nowhy>直營店：總部看得到全部數字。</p>'}
        ${fresh ? '<ol class="steps" data-nowhy><li>到「人員」新增員工和 PIN</li><li>到「財務」設定房租等固定成本</li><li>每天打烊日結：數字就會回到總部</li></ol>' : ''}
        <div class="mt" style="display:flex;gap:8px;flex-wrap:wrap">${H.demo(h) ? `<button class="btn" data-act="hqStore" data-id="${esc(k.id)}">切換到這家店（試用）</button>` : ''}${h.pages.includes('hqAudit') ? `<button class="btn" data-act="hqAuditOpen" data-id="${esc(k.id)}">巡店<span class="vh">：${esc(k.short)}</span></button>` : ''}</div></article>`;
    }).join('')}</div>
    <p class="note mt" data-nowhy>${H.demo(h) ? '試用版最多 12 家。' : '最多 12 家。'}開店後總部標準（每日任務、SOP、菜單、標準食材與指定供應商、權利金）會自動套用；新店沒有歷史資料，要從日結開始累積。</p>`;
  };
  const billChip = (b) => (b.over || b.st === 'ask' ? 'red' : b.st === 'paid' ? 'green' : 'amber');
  H.billChip = billChip;
  H.openModal = (h) => {
    const sd = h.std;
    const demo = H.demo(h);
    return `<h2>開加盟店</h2><p class="note">開一家新的門市${demo ? '（試用：資料只在這台裝置）' : ''}。總部標準會自動套用。</p>
    <label class="field">門市名稱<input id="ho-name" maxlength="12" placeholder="例如：新竹店" autocomplete="off"></label>
    <fieldset class="field"><legend>經營方式</legend><div class="filters">
      <label class="radio"><input type="radio" name="ho-type" value="fr" checked><span><b>加盟</b><small>加盟主出資經營；收權利金 ${h.meta.policy.roy}%＋行銷基金 ${h.meta.policy.mkt}%</small></span></label>
      <label class="radio"><input type="radio" name="ho-type" value="direct"><span><b>直營</b><small>總部自己的店；不收權利金，數字全部看得到</small></span></label></div></fieldset>
    <label class="field">加盟主／負責人名字<input id="ho-owner" maxlength="12" placeholder="例如：陳先生" autocomplete="off"></label>
    ${demo ? '' : '<label class="field">臨時 PIN（4–8 位數字，告訴加盟主；第一次登入要改）<input id="ho-pin" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password"></label>'}
    <fieldset class="field"><legend>加盟資訊揭露（加盟店）</legend><div class="two"><label class="field">書面提供加盟資訊的日期<input id="ho-disc" type="date"></label><label class="field">簽約日<input id="ho-sign" type="date"></label></div>
      <label class="field" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" id="ho-rev5"> 合約給加盟主審閱至少 5 天</label>
      <p class="note" data-nowhy>締約 10 天前要以書面提供開業前後的費用、商標、訓練與協助、經營限制、契約終止等資訊；合約審閱期至少 5 天，簽約後 30 天內交付合約書（公平會「對於加盟業主經營行為之規範說明」第 3、4 點）。</p></fieldset>
    <h3 class="mt" style="font-size:15px">開店時自動套用</h3>
    <ul class="reason"><li>每日任務 ${sd.tasks} 項（開店到打烊）</li><li>總部版本的 SOP ${sd.docs} 份、菜單 ${sd.menu} 項（門市不能改）</li><li>標準食材 ${sd.ing} 項與指定供應商（${esc(sd.sups.join('、'))}）</li><li>加盟店分享給總部：${esc(shareText(h.meta.policy))}</li></ul>
    <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="hqOpenSend">開店</button></div>`;
  };

  /* ================= 總部標準 ================= */
  H.hqStd = function hqStd(h) {
    const p = h.meta.policy;
    const sd = h.std;
    const box = (k) => `<label class="field chkrow"><input type="checkbox" id="hp-${k}" ${p.share[k] ? 'checked' : ''}> ${C.SHARE[k]}</label>`;
    return `${head(h, '總部標準', '權利金、分享設定、門檻、統一的內容、總部公告')}
    <div class="g g2">
      <section class="pn"><h2>權利金與分享設定<span class="r"><button class="lnk" ${whyAttr('policy', '')}>${h.dash.tot.fr} 家加盟店</button></span></h2>
        <div class="two"><label class="field">權利金（營收 %）<input id="hp-roy" type="number" inputmode="decimal" min="0" max="15" step="0.5" value="${p.roy}"></label><label class="field">行銷基金（營收 %）<input id="hp-mkt" type="number" inputmode="decimal" min="0" max="5" step="0.5" value="${p.mkt}"></label></div>
        <p class="note">照營收收，進加盟店財務頁的「抽成＋權利金」；直營店不收。改了之後，這個月的數字會重算。</p>
        <h3 class="mt" style="font-size:15px">加盟店分享給總部的數字</h3>
        <label class="field chkrow"><input type="checkbox" checked disabled> 營收與單數（一定分享：權利金照營收算）</label>
        ${Object.keys(C.SHARE).map(box).join('')}
        <p class="note">要跟加盟合約寫的一樣。沒分享的數字，總部的畫面裡就沒有（不是藏起來）；加盟主自己還是看得到。</p></section>
      <section class="pn"><h2>門檻<span class="r">超過就提醒總部</span></h2>
        ${Object.entries(C.TH).map(([k, x]) => `<label class="field">${x.label}${x.hi ? '上限' : '下限'}（${k === 'cmp' ? '每千單幾件' : '%'}）<input id="hp-th-${k}" type="number" inputmode="decimal" min="${x.lo}" max="${x.max}" step="${k === 'cmp' ? 0.5 : 1}" value="${p.th[k]}"></label>`).join('')}
        <p class="note">人力成本＝打卡工時 × 時薪（不含勞健保與獎金），所以比一般說的人事成本低。</p></section>
    </div>
    <div class="mt"><button class="btn p" data-act="hqPolicySave">儲存總部標準</button></div>
    <div class="g g2 mt">
      <section class="pn"><h2>總部統一的內容</h2>
        <div class="list"><div class="li"><button class="m" ${whyAttr('std', 'tasks')}><b>每日任務 ${sd.tasks} 項</b><p>開店、備料、尖峰、打烊，每項有標準時間</p></button></div><div class="li"><button class="m" ${whyAttr('std', 'docs')}><b>SOP ${sd.docs} 份、菜單 ${sd.menu} 項</b><p>總部改一次，同步到每一家；門市不能改，員工按「已讀」</p></button><button class="btn sm" data-act="go" data-v="hqLib">看菜單和 SOP</button></div><div class="li"><button class="m" ${whyAttr('std', 'ing')}><b>標準食材 ${sd.ing} 項</b><p>安全量、標準量、叫貨單位</p></button></div><div class="li"><button class="m" ${whyAttr('std', 'sups')}><b>指定供應商 ${sd.sups.length} 家</b><p>${esc(sd.sups.join('、'))}；中央廚房的叫貨彙總到「中央採購」</p></button></div></div></section>
      <section class="pn"><h2>總部公告<span class="r">發到每一家門市</span></h2>
        <label class="field">標題<input id="hn-title" maxlength="30" placeholder="例如：冬季新品 12/15 上市"></label>
        <label class="field">內容<textarea id="hn-body" rows="3" maxlength="300" placeholder="例如：牛肉湯麵改用新配方，SOP 已更新，請各店 12/14 前完成試做"></textarea></label>
        <div class="mt"><button class="btn p" data-act="hqNoteSend">發布到 ${h.dash.tot.stores} 家門市</button></div>
        <p class="note mt">每家店的全體員工都會收到通知，公告也會出現在他們的「今天」頁。</p>
        ${h.meta.log.length ? `<h3 class="mt" style="font-size:15px">總部紀錄</h3><div data-nowhy>${h.meta.log.slice(0, 12).map((l) => `<div class="lg"><div class="h"><span class="tm">${L.md(l.date)} ${OS.hm(l.t)}</span><b>${esc(l.text)}</b>${l.who ? `<span class="note">${esc(l.who)}</span>` : ''}</div>${l.more.length ? `<ol>${l.more.map((c) => `<li>${esc(c)}</li>`).join('')}</ol>` : ''}</div>`).join('')}</div>` : ''}</section>
    </div>`;
  };

  /* ================= 加盟策略：因素彙整 ================= */
  H.factors = () => `<div class="scroll"><table class="fac"><thead><tr><th scope="col">因素</th><th scope="col">單店</th><th scope="col">加盟連鎖</th></tr></thead><tbody>${C.FACTORS.map((f) => `<tr><th scope="row">${esc(f.k)}</th><td data-l="單店">${esc(f.single)}</td><td data-l="加盟連鎖">${esc(f.chain)}</td></tr>`).join('')}</tbody></table></div>`;
  // at(r)：點開看這一項怎麼算的屬性（門市用 live-why.js，總部用 C.why）
  H.readyList = (items, at) => `<div class="list">${items.map((r) => `<div class="li"><span class="chip ${r.ok == null ? '' : r.ok ? 'green' : 'red'}">${r.ok == null ? '—' : r.ok ? '達成' : '還沒'}</span><button class="m" ${at(r)}><b>${esc(r.label)}：${esc(r.value)}</b><p>要：${esc(r.need)}</p></button></div>`).join('')}</div>`;
  H.hqPlan = function hqPlan(h) {
    const p = h.meta.policy;
    const t = h.dash.tot;
    const ok = h.ready.filter((r) => r.ok).length;
    return `${head(h, '加盟策略', '單店 vs 加盟連鎖・要考慮的因素')}
    <section class="pn"><h2>單店 vs 加盟連鎖：要考慮的因素<span class="r" data-nowhy>${C.FACTORS.length} 項</span></h2>${H.factors()}</section>
    <div class="g g2 mt">
      <section class="pn"><h2>開放加盟前的準備度<span class="r"><button class="lnk" ${whyAttr('readyAll', '')}>${ok}／${h.ready.length} 項・用${esc(h.readyStore)}（直營）的數字</button></span></h2>${H.readyList(h.ready, (r) => whyAttr('ready', r.k))}
        <p class="note mt" data-nowhy>第一家直營店的數字穩定、流程寫成 SOP、味道靠中央廚房一致，加盟店才複製得起來。</p></section>
      <section class="pn"><h2>${H.demo(h) ? '這個試用版的設定' : '目前的設定'}</h2>
        <div class="list">
          <div class="li"><button class="m" ${whyAttr('totRoy', '')}><b>權利金 ${p.roy}%＋行銷基金 ${p.mkt}%（照營收）</b><p>本月應收 ${money(t.royAll)}：加盟 ${t.fr} 家，營收合計 ${money(h.dash.rows.filter((k) => k.type === 'fr').reduce((n, k) => n + k.rev, 0))}</p></button></div>
          <div class="li"><button class="m" ${whyAttr('policy', '')}><b>分享給總部</b><p>${esc(shareText(p))}</p></button></div>
          <div class="li"><button class="m" ${whyAttr('policy', '')}><b>門檻</b><p>食材 ${p.th.food}%・人力 ${p.th.labor}%・主要成本 ${p.th.prime}%・客訴每千單 ${p.th.cmp} 件・淨利率 ${p.th.net}%</p></button></div>
          <div class="li"><button class="m" ${whyAttr('std', 'tasks')}><b>新店開幕自動套用</b><p>每日任務 ${h.std.tasks} 項、SOP ${h.std.docs} 份、標準食材 ${h.std.ing} 項與指定供應商</p></button></div>
          <div class="li"><button class="m" ${whyAttr('totRev', '')}><b>直營 ${t.direct} 家・加盟 ${t.fr} 家</b><p>到「門市」可以開新的加盟店或直營店</p></button></div>
        </div>
        <div class="mt"><button class="btn" data-act="go" data-v="hqStd">改總部標準</button></div></section>
    </div>
    <section class="pn mt"><h2>正式開放加盟前還要準備</h2>
      <div class="g g2"><div><h3 style="font-size:15px">經營與法律</h3><ul class="reason"><li>商標註冊、加盟合約（權利金、分享哪些數字、退場與違約處理）</li><li>加盟前資訊揭露：公平會對加盟業主有資訊揭露的規範，請律師看過</li><li>教育訓練課程、開店手冊、督導巡店表</li><li>中央廚房或指定供應商的供貨、定價與物流</li></ul></div>
      <div><h3 style="font-size:15px">系統</h3><ul class="reason"><li>已經有：多店帳號與權限（總部管理、督導、中央廚房、加盟主、店長、員工）、每月對帳單與收款、中央採購與出貨、巡店評分與改善追蹤、菜單和 SOP 同步</li><li>之後可以加：巡店拍照、POS 自動帶入營收、線上收款、會計匯出、加盟合約到期提醒</li></ul></div></div>
      <p class="note mt">以上是試用版的模擬與整理，不是法律、稅務或財務建議。</p></section>`;
  };

  /* ================= 總部的數字說明 ================= */
  // rel：相關的數字，點下去看那一個（「上一個」回來）
  H.why = (n, id, path) => `<div class="why">
    ${OS.lv.crumbs(path)}<p class="note">總部數字說明</p><h2>${esc(n.title)}</h2><p class="whyv">${esc(n.value)}</p>
    <h3>怎麼算</h3><ol class="calc">${n.calc.map((x, i) => `<li style="--i:${i}">${esc(x)}</li>`).join('')}</ol>
    ${n.why.length ? `<h3>為什麼／代表什麼</h3><ul class="reason">${n.why.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    ${n.rel && n.rel.length ? `<div class="links"><div><h3>相關的數字</h3><div class="lks">${n.rel.map((r) => `<button class="lk" ${whyAttr(r.k, r.id)}><span>${esc(r.label)}</span></button>`).join('')}</div></div></div>` : ''}
    <div class="acts">${path && path.length ? '<button class="btn" data-act="hqWhyBack">‹ 上一個</button>' : ''}${id ? `<button class="btn" data-act="hqStore" data-id="${esc(id)}">看這家店</button>` : ''}<button class="btn p" data-act="close">關閉</button></div></div>`;

  /* ================= 門市的「設定」頁：經營方式（單店 → 開加盟店；加盟店 → 看總部的設定） ================= */
  H.modeCard = function modeCard(st, D, chain, isDemo) {
    if (chain && chain.at !== 'hq') {
      const s = chain.stores.find((x) => x.id === chain.at) || {};
      const p = chain.policy;
      const fr = s.type === 'fr';
      return `<section class="pn mt"><h2>經營方式<span class="r">${esc(chain.brand)}・${C.TYPE[s.type] || ''}店</span></h2>
        <div class="list">
          <div class="li"><div class="m" ${fr && D.rank >= L.whyRank('fee') ? OS.lv.whyAttr('fee', '') : 'data-nowhy'}><b>${fr ? `加盟店（加盟主 ${esc(s.owner)}）` : '直營店（總部自己的店）'}</b><p>${fr ? `權利金 ${p.roy}%＋行銷基金 ${p.mkt}%，照營收算，在「財務」的「抽成＋權利金」裡` : '不收權利金'}</p></div></div>
          <div class="li"><div class="m"><b>總部看得到</b><p>${fr ? esc(shareText(p)) : '全部數字'}</p></div></div>
          <div class="li"><div class="m"><b>總部統一</b><p>每日任務、SOP、標準食材與指定供應商；總部公告會出現在通知和「今天」頁</p></div></div>
        </div>
        ${isDemo ? '<div class="mt"><button class="btn" data-act="demoStore" data-id="hq">回總部（試用）</button></div>' : ''}</section>`;
    }
    const items = C.ready(st, D);
    const ok = items.filter((r) => r.ok).length;
    const go = isDemo ? '<button class="btn p" data-act="demoMode" data-v="chain">開加盟店（試用加盟連鎖）</button>' : '<a class="btn" href="?demo=1&amp;chain=1">試用加盟連鎖</a>';
    // 正式版（伺服器）的老闆：可以把這家店改成加盟連鎖
    const real = !isDemo && OS.lapp && OS.lapp.mode === 'server' && D.me && D.me.role === 'owner';
    return `<section class="pn mt"><h2>經營方式<span class="r">目前：單店</span></h2>
      <p class="note" data-nowhy>想開分店或開放加盟？先看這家店的準備度（${ok}／${items.length} 項達成），再試用加盟連鎖：總部＋3 家範例店，不會動到這家店的資料。${real ? '準備好了，就可以把這家店改成加盟連鎖。' : ''}</p>
      ${H.readyList(items, (r) => OS.lv.whyAttr('ready', r.k))}
      <div class="mt" style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-act="factors">單店 vs 加盟：要考慮的因素</button>${go}${real ? '<button class="btn p" data-act="upgradeOpen">改成加盟連鎖</button>' : ''}</div></section>`;
  };
  H.upgradeModal = (st, D) => `<h2>改成加盟連鎖</h2>
    <ul class="reason"><li>這家店變成第一家<b>直營店</b>，員工、班表、日結、食材全部保留，大家照原本的 PIN 登入。</li>
    <li>你同時是<b>總部管理</b>：登入時選「總部」，PIN 跟現在一樣。可以開加盟店、新增督導和中央廚房人員。</li>
    <li>這家店現在的 ${st.docs.length} 份 SOP 變成<b>總部版本</b>，之後由總部更新、同步到每一家店。</li>
    <li>每日任務、食材和供應商會當成新店開幕的標準。</li></ul>
    <p class="note">目前不能改回單店；改之前建議先「下載備份」。</p>
    <div class="two"><label class="field">品牌名稱<input id="ug-brand" maxlength="16" placeholder="例如：日日麵飯館"></label><label class="field">這家店的簡稱<input id="ug-short" maxlength="12" placeholder="例如：信義店"></label></div>
    <label class="field">你的 PIN（確認是老闆本人）<input id="ug-pin" type="password" inputmode="numeric" maxlength="8" autocomplete="current-password"></label>
    <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="upgradeSend">改成加盟連鎖</button></div>`;
  H.factorsModal = (isDemo) => `<h2>單店 vs 加盟連鎖：要考慮的因素</h2>${H.factors()}<p class="note mt">以上是整理，不是法律、稅務或財務建議。</p>
    <div class="acts"><button class="btn" data-act="close">關閉</button>${isDemo ? '<button class="btn p" data-act="demoMode" data-v="chain">試用加盟連鎖</button>' : '<a class="btn p" href="?demo=1&amp;chain=1">試用加盟連鎖</a>'}</div>`;
})();
