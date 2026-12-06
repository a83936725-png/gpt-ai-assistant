/* 加盟連鎖（試用）：總部的畫面。每個頁面都是 (h) → HTML，h＝{ meta, dash, ready, std }（live-app.js 從試用資料算好）。
   數字都來自 live-chain.js：總覽、門市、總部標準、加盟策略；點數字看怎麼算（C.why）。 */
(function () {
  const OS = window.OS;
  const L = OS.live;
  const C = L.chain;
  const H = (OS.hq = {});
  const esc = OS.esc;
  const money = (n) => OS.money(n);
  const pc = (x) => (x == null ? '—' : `${(x * 100).toFixed(1)}%`);
  const dot = { high: 'high', mid: 'mid', info: 'info' };

  H.NAV = ['hq', 'hqStores', 'hqStd', 'hqPlan'];
  H.NAME = { hq: '總部總覽', hqStores: '門市', hqStd: '總部標準', hqPlan: '加盟策略' };
  H.badge = (h, v) => (v === 'hq' ? h.dash.flags.filter((f) => f.lvl === 'high').length : 0);

  const whyAttr = (k, id) => `data-act="hqWhy" data-k="${k}" data-id="${esc(id || '')}"`;
  function head(h, title, sub, right) {
    return `<div class="head"><div><h1>${title}</h1><p>${L.dayLabel(h.dash.now.date)}・${esc(h.meta.brand)} 總部${sub ? `・${sub}` : ''}</p></div>${right ? `<div class="r">${right}</div>` : ''}</div>`;
  }
  const kpi = (l, v, d, why) => `<button class="kpi lnk" ${whyAttr(why[0], why[1])}><span class="l">${l}<span class="hint">怎麼算 ›</span></span><span class="v">${v}</span>${d ? `<span class="d">${d}</span>` : ''}</button>`;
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

  /* ================= 總部總覽 ================= */
  H.hq = function hq(h) {
    const { dash, meta } = h;
    const t = dash.tot;
    const flags = dash.flags;
    return `${head(h, '總部總覽', `${t.stores} 家門市（直營 ${t.direct}・加盟 ${t.fr}）・${mn(h)}到目前`)}
    <p class="banner">加盟連鎖試用：總部＋${t.stores} 家範例店。總部只看各店打烊日結後的數字；加盟店照「總部標準 → 分享設定」決定總部看得到哪些。用上方試用列切換到任一家店，用那家店的角色操作看看。</p>
    <section class="kpis">
      ${kpi('品牌本月營收', money(t.rev), `${t.stores} 家合計・${t.orders.toLocaleString('en-US')} 單`, ['totRev'])}
      ${kpi('權利金＋行銷基金', money(t.royAll), `加盟 ${t.fr} 家・本月應收`, ['totRoy'])}
      ${kpi('平均食材成本率', pc(t.food), `${t.costN} 家有分享・標準 ${meta.policy.th.food}% 以內`, ['totFood'])}
      ${kpi('客訴超過期限', `${t.cmpOver} 件`, `近 30 天客訴 ${t.cmpN} 件（${t.cmpStores} 家有分享）`, ['totCmp'])}
    </section>
    <section class="pn"><h2>需要總部處理<span class="r">${flags.length ? `${flags.length} 項` : '目前沒有'}</span></h2>
      ${flags.length ? `<div class="list">${flags.map((f) => `<div class="li"><span class="dot ${dot[f.lvl]}"></span><div class="m"><b>${esc(f.title)}</b><p>${esc(f.text)}</p></div><button class="btn sm" data-act="hqStore" data-id="${esc(f.id)}">看這家店</button></div>`).join('')}</div>` : '<p class="empty">各店都在總部標準以內。</p>'}
      <p class="note mt">「看這家店」會切換到那家店的老闆／加盟主畫面（試用）。正式版會改成督導巡店、留言給店長。</p></section>
    <section class="pn mt"><h2>各店比較<span class="r">紅字＝超過總部標準・點數字看怎麼算</span></h2>
      <div class="scroll"><table class="hqt"><thead><tr><th>門市</th><th class="n">營收</th><th class="n">客單價</th><th class="n">食材</th><th class="n">人力</th><th class="n">主要成本</th><th class="n">客訴／千單</th><th class="n">逾期</th><th class="n">淨利率</th><th class="n">權利金＋基金</th></tr></thead>
      <tbody>${dash.rows.map((k) => `<tr><th scope="row"><b>${esc(k.short)}</b> ${typeChip(k.type)}<small>${ownerOf(k)}・${k.days ? `已日結 ${k.days} 天` : '還沒日結'}</small></th>
        <td class="n"><button class="lnk" ${whyAttr('rev', k.id)}>${money(k.rev)}</button></td>
        <td class="n">${k.avg ? money(k.avg) : '—'}</td>
        ${cell(h, k, 'food', pc(k.food))}${cell(h, k, 'labor', pc(k.labor))}${cell(h, k, 'prime', pc(k.prime))}
        ${cell(h, k, 'cmpRate', k.cmpRate != null ? k.cmpRate.toFixed(1) : '—')}
        <td class="n${k.cmpOver ? ' over' : ''}">${k.cmpOver == null ? '—' : `${k.cmpOver} 件`}</td>
        ${cell(h, k, 'netR', pc(k.netR))}
        <td class="n"><button class="lnk" ${whyAttr('roy', k.id)}>${k.type === 'fr' ? money(k.royAll) : '不收'}</button></td></tr>`).join('')}</tbody></table></div>
      <p class="note mt">本月日結少於 ${C.MINDAYS} 天的店，成本率和淨利率先不提醒（一兩天的叫貨會讓比率失真）。客訴用每千單比較，生意好的店才不會吃虧。</p></section>`;
  };

  /* ================= 門市 ================= */
  H.hqStores = function hqStores(h) {
    const { dash, meta } = h;
    return `${head(h, '門市', `${dash.tot.stores} 家・直營 ${dash.tot.direct}・加盟 ${dash.tot.fr}`, '<button class="btn p" data-act="hqOpen">＋ 開加盟店</button>')}
    <div class="stores">${dash.rows.map((k) => {
      const s = meta.stores.find((x) => x.id === k.id) || {};
      const fresh = !k.days && !k.orders30;
      return `<article class="pn store"><h2>${esc(k.short)} ${typeChip(k.type)}${s.sample ? '' : ' <span class="chip green">新開幕</span>'}</h2>
        <p class="note">${ownerOf(k)}・${esc(String(k.opened || '').replace(/-/g, '/'))} 開幕</p>
        <dl class="sx"><div><dt>本月營收</dt><dd>${money(k.rev)}</dd></div><div><dt>已日結</dt><dd>${k.days} 天</dd></div><div><dt>員工</dt><dd>${k.crew} 人</dd></div><div><dt>權利金＋基金</dt><dd>${k.type === 'fr' ? money(k.royAll) : '不收'}</dd></div></dl>
        ${k.type === 'fr' ? `<p class="note">分享給總部：${esc(shareText(meta.policy))}</p>` : '<p class="note">直營店：總部看得到全部數字。</p>'}
        ${fresh ? '<ol class="steps"><li>到「人員」新增員工和 PIN</li><li>到「財務」設定房租等固定成本</li><li>每天打烊日結：數字就會回到總部</li></ol>' : ''}
        <div class="mt"><button class="btn" data-act="hqStore" data-id="${esc(k.id)}">切換到這家店（試用）</button></div></article>`;
    }).join('')}</div>
    <p class="note mt">試用版最多 12 家。開店後總部標準（每日任務、SOP、標準食材與指定供應商、權利金）會自動套用；新店沒有歷史資料，要從日結開始累積。</p>`;
  };
  H.openModal = (h) => {
    const sd = h.std;
    return `<h2>開加盟店</h2><p class="note">開一家新的門市（試用：資料只在這台裝置）。總部標準會自動套用。</p>
    <label class="field">門市名稱<input id="ho-name" maxlength="12" placeholder="例如：新竹店" autocomplete="off"></label>
    <fieldset class="field"><legend>經營方式</legend><div class="filters">
      <label class="radio"><input type="radio" name="ho-type" value="fr" checked><span><b>加盟</b><small>加盟主出資經營；收權利金 ${h.meta.policy.roy}%＋行銷基金 ${h.meta.policy.mkt}%</small></span></label>
      <label class="radio"><input type="radio" name="ho-type" value="direct"><span><b>直營</b><small>總部自己的店；不收權利金，數字全部看得到</small></span></label></div></fieldset>
    <label class="field">加盟主／負責人名字<input id="ho-owner" maxlength="12" placeholder="例如：陳先生" autocomplete="off"></label>
    <h3 class="mt" style="font-size:15px">開店時自動套用</h3>
    <ul class="reason"><li>每日任務 ${sd.tasks} 項（開店到打烊）</li><li>SOP ${sd.docs} 份</li><li>標準食材 ${sd.ing} 項與指定供應商（${esc(sd.sups.join('、'))}）</li><li>加盟店：分享給總部 ${esc(shareText(h.meta.policy))}</li></ul>
    <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="hqOpenSend">開店</button></div>`;
  };

  /* ================= 總部標準 ================= */
  H.hqStd = function hqStd(h) {
    const p = h.meta.policy;
    const sd = h.std;
    const box = (k) => `<label class="field chkrow"><input type="checkbox" id="hp-${k}" ${p.share[k] ? 'checked' : ''}> ${C.SHARE[k]}</label>`;
    return `${head(h, '總部標準', '權利金、分享設定、門檻、統一的內容、總部公告')}
    <div class="g g2">
      <section class="pn"><h2>權利金與分享設定<span class="r">${h.dash.tot.fr} 家加盟店</span></h2>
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
        <div class="list"><div class="li"><div class="m"><b>每日任務 ${sd.tasks} 項</b><p>開店、備料、尖峰、打烊，每項有標準時間</p></div></div><div class="li"><div class="m"><b>SOP ${sd.docs} 份</b><p>員工在「知識中心」查得到，也可以直接問</p></div></div><div class="li"><div class="m"><b>標準食材 ${sd.ing} 項</b><p>安全量、標準量、叫貨單位</p></div></div><div class="li"><div class="m"><b>指定供應商 ${sd.sups.length} 家</b><p>${esc(sd.sups.join('、'))}</p></div></div></div>
        <p class="note mt">試用版：新店開幕時複製一份。正式版會改成總部更新後同步到各店，各店只能看、不能改核心配方。</p></section>
      <section class="pn"><h2>總部公告<span class="r">發到每一家門市</span></h2>
        <label class="field">標題<input id="hn-title" maxlength="30" placeholder="例如：冬季新品 12/15 上市"></label>
        <label class="field">內容<textarea id="hn-body" rows="3" maxlength="300" placeholder="例如：牛肉湯麵改用新配方，SOP 已更新，請各店 12/14 前完成試做"></textarea></label>
        <div class="mt"><button class="btn p" data-act="hqNoteSend">發布到 ${h.dash.tot.stores} 家門市</button></div>
        <p class="note mt">每家店的全體員工都會收到通知，公告也會出現在他們的「今天」頁。</p>
        ${h.meta.log.length ? `<h3 class="mt" style="font-size:15px">總部紀錄</h3><div>${h.meta.log.slice(0, 12).map((l) => `<div class="lg"><div class="h"><span class="tm">${L.md(l.date)} ${OS.hm(l.t)}</span><b>${esc(l.text)}</b></div>${l.more.length ? `<ol>${l.more.map((c) => `<li>${esc(c)}</li>`).join('')}</ol>` : ''}</div>`).join('')}</div>` : ''}</section>
    </div>`;
  };

  /* ================= 加盟策略：因素彙整 ================= */
  H.factors = () => `<div class="scroll"><table class="fac"><thead><tr><th scope="col">因素</th><th scope="col">單店</th><th scope="col">加盟連鎖</th></tr></thead><tbody>${C.FACTORS.map((f) => `<tr><th scope="row">${esc(f.k)}</th><td data-l="單店">${esc(f.single)}</td><td data-l="加盟連鎖">${esc(f.chain)}</td></tr>`).join('')}</tbody></table></div>`;
  H.readyList = (items) => `<div class="list">${items.map((r) => `<div class="li"><span class="chip ${r.ok == null ? '' : r.ok ? 'green' : 'red'}">${r.ok == null ? '—' : r.ok ? '達成' : '還沒'}</span><div class="m"><b>${esc(r.label)}：${esc(r.value)}</b><p>要：${esc(r.need)}</p></div></div>`).join('')}</div>`;
  H.hqPlan = function hqPlan(h) {
    const p = h.meta.policy;
    const t = h.dash.tot;
    const ok = h.ready.filter((r) => r.ok).length;
    return `${head(h, '加盟策略', '單店 vs 加盟連鎖・要考慮的因素')}
    <section class="pn"><h2>單店 vs 加盟連鎖：要考慮的因素<span class="r">${C.FACTORS.length} 項</span></h2>${H.factors()}</section>
    <div class="g g2 mt">
      <section class="pn"><h2>開放加盟前的準備度<span class="r">${ok}／${h.ready.length} 項・用${esc(h.readyStore)}（直營）的數字</span></h2>${H.readyList(h.ready)}
        <p class="note mt">第一家直營店的數字穩定、流程寫成 SOP、味道靠中央廚房一致，加盟店才複製得起來。</p></section>
      <section class="pn"><h2>這個試用版的設定</h2>
        <div class="list">
          <div class="li"><div class="m"><b>權利金 ${p.roy}%＋行銷基金 ${p.mkt}%（照營收）</b><p>本月應收 ${money(t.royAll)}：加盟 ${t.fr} 家，營收合計 ${money(h.dash.rows.filter((k) => k.type === 'fr').reduce((n, k) => n + k.rev, 0))}</p></div></div>
          <div class="li"><div class="m"><b>分享給總部</b><p>${esc(shareText(p))}</p></div></div>
          <div class="li"><div class="m"><b>門檻</b><p>食材 ${p.th.food}%・人力 ${p.th.labor}%・主要成本 ${p.th.prime}%・客訴每千單 ${p.th.cmp} 件・淨利率 ${p.th.net}%</p></div></div>
          <div class="li"><div class="m"><b>新店開幕自動套用</b><p>每日任務 ${h.std.tasks} 項、SOP ${h.std.docs} 份、標準食材 ${h.std.ing} 項與指定供應商</p></div></div>
          <div class="li"><div class="m"><b>直營 ${t.direct} 家・加盟 ${t.fr} 家</b><p>到「門市」可以開新的加盟店或直營店</p></div></div>
        </div>
        <div class="mt"><button class="btn" data-act="go" data-v="hqStd">改總部標準</button></div></section>
    </div>
    <section class="pn mt"><h2>正式開放加盟前還要準備</h2>
      <div class="g g2"><div><h3 style="font-size:15px">經營與法律</h3><ul class="reason"><li>商標註冊、加盟合約（權利金、分享哪些數字、退場與違約處理）</li><li>加盟前資訊揭露：公平會對加盟業主有資訊揭露的規範，請律師看過</li><li>教育訓練課程、開店手冊、督導巡店表</li><li>中央廚房或指定供應商的供貨、定價與物流</li></ul></div>
      <div><h3 style="font-size:15px">系統（第二階段）</h3><ul class="reason"><li>多店帳號：總部、督導、加盟主各自登入（目前試用只在這台裝置）</li><li>權利金每月對帳單：加盟主確認、收款紀錄</li><li>中央採購：各店叫貨彙總到總部、配送</li><li>巡店稽核：拍照、評分、改善追蹤</li><li>總部更新 SOP／菜單同步到各店</li></ul></div></div>
      <p class="note mt">以上是試用版的模擬與整理，不是法律、稅務或財務建議。</p></section>`;
  };

  /* ================= 總部的數字說明 ================= */
  H.why = (n, id) => `<div class="why">
    <p class="note">總部數字說明</p><h2>${esc(n.title)}</h2><p class="whyv">${esc(n.value)}</p>
    <h3>怎麼算</h3><ol class="calc">${n.calc.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>
    ${n.why.length ? `<h3>為什麼／代表什麼</h3><ul class="reason">${n.why.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    <div class="acts">${id ? `<button class="btn" data-act="hqStore" data-id="${esc(id)}">看這家店</button>` : ''}<button class="btn p" data-act="close">關閉</button></div></div>`;

  /* ================= 門市的「設定」頁：經營方式（單店 → 開加盟店；加盟店 → 看總部的設定） ================= */
  H.modeCard = function modeCard(st, D, chain, isDemo) {
    if (chain && chain.at !== 'hq') {
      const s = chain.stores.find((x) => x.id === chain.at) || {};
      const p = chain.policy;
      const fr = s.type === 'fr';
      return `<section class="pn mt"><h2>經營方式<span class="r">${esc(chain.brand)}・${C.TYPE[s.type] || ''}店</span></h2>
        <div class="list">
          <div class="li"><div class="m"><b>${fr ? `加盟店（加盟主 ${esc(s.owner)}）` : '直營店（總部自己的店）'}</b><p>${fr ? `權利金 ${p.roy}%＋行銷基金 ${p.mkt}%，照營收算，在「財務」的「抽成＋權利金」裡` : '不收權利金'}</p></div></div>
          <div class="li"><div class="m"><b>總部看得到</b><p>${fr ? esc(shareText(p)) : '全部數字'}</p></div></div>
          <div class="li"><div class="m"><b>總部統一</b><p>每日任務、SOP、標準食材與指定供應商；總部公告會出現在通知和「今天」頁</p></div></div>
        </div>
        ${isDemo ? '<div class="mt"><button class="btn" data-act="demoStore" data-id="hq">回總部（試用）</button></div>' : ''}</section>`;
    }
    const items = C.ready(st, D);
    const ok = items.filter((r) => r.ok).length;
    const go = isDemo ? '<button class="btn p" data-act="demoMode" data-v="chain">開加盟店（試用加盟連鎖）</button>' : '<a class="btn p" href="?demo=1&amp;chain=1">開加盟店（試用加盟連鎖）</a>';
    return `<section class="pn mt"><h2>經營方式<span class="r">目前：單店</span></h2>
      <p class="note">想開分店或開放加盟？先看這家店的準備度（${ok}／${items.length} 項達成），再試用加盟連鎖：總部＋3 家範例店，不會動到這家店的資料。</p>
      ${H.readyList(items)}
      <div class="mt" style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-act="factors">單店 vs 加盟：要考慮的因素</button>${go}</div></section>`;
  };
  H.factorsModal = (isDemo) => `<h2>單店 vs 加盟連鎖：要考慮的因素</h2>${H.factors()}<p class="note mt">以上是整理，不是法律、稅務或財務建議。</p>
    <div class="acts"><button class="btn" data-act="close">關閉</button>${isDemo ? '<button class="btn p" data-act="demoMode" data-v="chain">試用加盟連鎖</button>' : '<a class="btn p" href="?demo=1&amp;chain=1">試用加盟連鎖</a>'}</div>`;
})();
