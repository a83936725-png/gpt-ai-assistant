/* 活動企劃營運系統：圖解。
 * 營運流程圖、每個階段誰做什麼（泳道）、系統架構、資料表關係圖、一場活動的錢怎麼算、每張表的上下游。
 * 全部輸出成字串（SVG 或 HTML），系統的公司藍圖、營運總彙整網站和圖文版共用同一份；瀏覽器和 Node 都能跑。
 * 需要 core.js（階段）和 tables.js（資料表）。 */
(function init(root) {
  const EOS = root.EOS || {};
  root.EOS = EOS;

  const C = {
    ink: '#2B2926', ink2: '#4A4640', muted: '#857E74', line: '#E4DED2', line2: '#D3CBBC', paper: '#FFFEFB', soft: '#FAF7F1',
    ai: '#2E4C6D', aiSoft: '#E7ECF1', shu: '#B9533A', shuSoft: '#F5E6E0', matsu: '#4E7254', matsuSoft: '#E5EDE6', kin: '#A57F2C', kinSoft: '#F4ECDA', beni: '#A8342F', gray: '#8C8780',
  };
  const SERIF = "'Noto Serif TC','Hiragino Mincho ProN','Songti TC',serif";
  const SANS = "'Noto Sans TC','PingFang TC','Hiragino Sans','Microsoft JhengHei',sans-serif";
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
  const r1 = (v) => Math.round(v * 10) / 10;
  // 估字寬：全形字約一個字高，英數約 0.56
  const textW = (s, size) => [...String(s)].reduce((w, ch) => w + (/[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF\u3000-\u303F]/.test(ch) ? 1 : 0.56), 0) * size;
  const nt = (v) => { const x = Math.round(Number(v) || 0); return `${x < 0 ? '−' : ''}${Math.abs(x).toLocaleString('en-US')}`; };

  /* ---------- SVG 小零件 ---------- */
  const svg = (w, h, body, cls, label) => `<svg class="dg ${cls || ''}" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(label)}" xmlns="http://www.w3.org/2000/svg" font-family="${SANS}"><title>${esc(label)}</title>${body}</svg>`;
  function T(x, y, s, o = {}) {
    const a = [`x="${r1(x)}"`, `y="${r1(y)}"`, `font-size="${o.size || 13}"`, `fill="${o.fill || C.ink}"`];
    if (o.weight) a.push(`font-weight="${o.weight}"`);
    if (o.anchor) a.push(`text-anchor="${o.anchor}"`);
    if (o.serif) a.push(`font-family="${SERIF}"`);
    if (o.ls) a.push(`letter-spacing="${o.ls}"`);
    return `<text ${a.join(' ')} dominant-baseline="central">${esc(s)}</text>`;
  }
  const R = (x, y, w, h, o = {}) => `<rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}" rx="${o.rx == null ? 3 : o.rx}" fill="${o.fill || C.paper}" stroke="${o.stroke || C.line2}" stroke-width="${o.sw || 1}"${o.dash ? ` stroke-dasharray="${o.dash}"` : ''}/>`;
  // 折線箭頭：箭頭畫成三角形（不用 marker，藏起來的圖也不會互相影響）
  function A(pts, o = {}) {
    const col = o.color || C.muted;
    const [x1, y1] = pts[pts.length - 2];
    const [x2, y2] = pts[pts.length - 1];
    const L = Math.hypot(x2 - x1, y2 - y1) || 1;
    const ux = (x2 - x1) / L;
    const uy = (y2 - y1) / L;
    const hl = o.head || 8;
    const hw = hl * 0.5;
    const bx = x2 - ux * hl;
    const by = y2 - uy * hl;
    const line = o.noHead ? pts : pts.slice(0, -1).concat([[bx, by]]);
    const d = line.map(([x, y], i) => `${i ? 'L' : 'M'}${r1(x)} ${r1(y)}`).join(' ');
    const head = o.noHead ? '' : `<path d="M${r1(x2)} ${r1(y2)} L${r1(bx - uy * hw)} ${r1(by + ux * hw)} L${r1(bx + uy * hw)} ${r1(by - ux * hw)} Z" fill="${col}"/>`;
    return `<path d="${d}" fill="none" stroke="${col}" stroke-width="${o.sw || 1.3}" stroke-linejoin="round"${o.dash ? ` stroke-dasharray="${o.dash}"` : ''}/>${head}`;
  }
  const seal = (x, y, s, size = 22, fill = C.ai) => `<rect x="${r1(x)}" y="${r1(y)}" width="${size}" height="${size}" rx="2" fill="${fill}"/>${T(x + size / 2, y + size / 2 + 0.5, s, {
    size: Math.round(size * 0.58), fill: '#FFFDF8', anchor: 'middle', serif: true, weight: 600,
  })}`;
  const pill = (x, cy, w, s, o = {}) => `${R(x, cy - 17, w, 34, { rx: 17, fill: o.fill || C.ink, stroke: o.fill || C.ink })}${T(x + w / 2, cy, s, {
    size: 13.5, fill: '#FFFDF8', anchor: 'middle', weight: 500, ls: 1,
  })}`;
  function cylinder(x, y, w, h, o = {}) {
    const ry = 9;
    const stroke = o.stroke || C.ink2;
    const dash = o.dash ? ` stroke-dasharray="${o.dash}"` : '';
    return `<path d="M${x} ${y + ry} A${w / 2} ${ry} 0 0 1 ${x + w} ${y + ry} L${x + w} ${y + h - ry} A${w / 2} ${ry} 0 0 1 ${x} ${y + h - ry} Z" fill="${o.fill || C.paper}" stroke="${stroke}" stroke-width="1.2"${dash}/>`
      + `<path d="M${x} ${y + ry} A${w / 2} ${ry} 0 0 0 ${x + w} ${y + ry}" fill="none" stroke="${stroke}" stroke-width="1.2"${dash}/>`;
  }
  function payTag(x, y, s) {
    const w = 30 + textW(s, 12) + 8;
    return `${R(x, y, w, 22, { rx: 2, stroke: C.shu })}${seal(x, y, '收', 22, C.shu)}${T(x + 29, y + 11, s, { size: 12, fill: C.ink2 })}`;
  }

  /* ---------- 1. 營運流程圖 ---------- */
  const PH = () => EOS.PHASES || [];
  const dLabel = (v) => (v === 0 ? 'D' : v > 0 ? `D+${v}` : `D${v}`);
  const dRange = (p) => (p.from === p.to ? (p.from === 0 ? '活動當天（D 日）' : dLabel(p.from)) : `${dLabel(p.from)} ～ ${dLabel(p.to)}`);
  const PAY_AT = { 3: '收訂金 30–50%', 5: '收第二期款', 8: '收尾款' };
  const TRACKS = [['廠商預訂', '廠商人力'], ['物資備貨', '物資清單、進貨'], ['人力排班', '行事曆'], ['流程表初稿', '流程表']];
  const FEEDBACK = ['廠商評分 → 外部資源庫', '佈置照片 → 照片牆', '好賣的方案 → 存成範本'];
  const BW = 172;
  const BH = 74;
  function phaseBox(p, x, y, w = BW) {
    return `<g>${R(x, y, w, BH, { stroke: C.ink2 })}${seal(x + 12, y + 10, p.n)}${T(x + 42, y + 21, p.name, { size: 15.5, serif: true, weight: 600 })}`
      + `${T(x + 12, y + 45, dRange(p), { size: 12, fill: C.muted })}${T(x + 12, y + 62, `要填　${p.fill}`, { size: 12, fill: C.ink2 })}</g>`;
  }
  function diamond(cx, cy, w, h, lines) {
    const pts = `${cx},${cy - h / 2} ${cx + w / 2},${cy} ${cx},${cy + h / 2} ${cx - w / 2},${cy}`;
    return `<polygon points="${pts}" fill="${C.kinSoft}" stroke="${C.kin}" stroke-width="1.2"/>${lines.map((s, i) => T(cx, cy + (i - (lines.length - 1) / 2) * 17, s, {
      size: 13, anchor: 'middle', serif: true, weight: 600,
    })).join('')}`;
  }
  function track([name, sub], x, y, w) {
    return `${R(x, y, w, 34, { rx: 2 })}${T(x + 12, y + 17, name, { size: 13.5, weight: 500 })}${T(x + w - 10, y + 17, sub, { size: 11.5, fill: C.muted, anchor: 'end' })}`;
  }
  const adjustBox = (x, y, w) => `${R(x, y, w, 40, { dash: '4 3', stroke: C.kin, fill: C.soft })}${T(x + w / 2, y + 20, '調整提案', { size: 13, anchor: 'middle', weight: 500 })}`;

  function flowWide() {
    const P = PH();
    if (P.length < 8) return '';
    const o = [];
    const W = 928;
    const y1 = 60;
    const c1 = y1 + BH / 2;
    // 第一排：詢問 → 提案 → 客戶確認？ → 簽約
    o.push(pill(16, c1, 112, '客戶來詢問'));
    o.push(A([[128, c1], [160, c1]]));
    o.push(phaseBox(P[0], 160, y1));
    o.push(A([[332, c1], [370, c1]]));
    o.push(phaseBox(P[1], 370, y1));
    o.push(A([[542, c1], [570, c1]]));
    o.push(diamond(640, c1, 140, 84, ['客戶確認', '報價？']));
    o.push(A([[710, c1], [740, c1]], { color: C.ink2 }));
    o.push(T(725, c1 - 11, '是', { size: 12.5, anchor: 'middle', fill: C.ink2, weight: 600 }));
    o.push(phaseBox(P[2], 740, y1));
    o.push(payTag(740, y1 - 32, PAY_AT[3]));
    // 不確認：調整提案再報一次
    o.push(A([[640, c1 + 42], [640, 186], [584, 186]], { color: C.kin, dash: '4 3' }));
    o.push(T(650, 164, '否', { size: 12.5, fill: C.kin, weight: 600 }));
    o.push(adjustBox(480, 166, 104));
    o.push(A([[480, 186], [456, 186], [456, y1 + BH]], { color: C.kin, dash: '4 3' }));
    // 第二排：籌備（四件事同時進行）→ 定案 → 行前
    o.push(A([[826, y1 + BH], [826, 232], [102, 232], [102, 308]]));
    const ty = [262, 306, 350, 394].map((y) => y + 17);
    const c2 = 345;
    o.push(phaseBox(P[3], 16, c2 - BH / 2));
    o.push(T(344, 248, '四件事同時進行', { size: 12, fill: C.muted, anchor: 'middle', ls: 1 }));
    o.push(A([[188, c2], [222, c2]], { noHead: true }), A([[222, ty[0]], [222, ty[3]]], { noHead: true }));
    TRACKS.forEach((t, i) => { o.push(A([[222, ty[i]], [256, ty[i]]])); o.push(track(t, 256, ty[i] - 17, 176)); o.push(A([[432, ty[i]], [458, ty[i]]], { noHead: true })); });
    o.push(A([[458, ty[0]], [458, ty[3]]], { noHead: true }), A([[458, c2], [490, c2]]));
    o.push(phaseBox(P[4], 490, c2 - BH / 2));
    o.push(payTag(490, c2 - BH / 2 - 30, PAY_AT[5]));
    o.push(A([[662, c2], [700, c2]]));
    o.push(phaseBox(P[5], 700, c2 - BH / 2));
    // 第三排：執行 → 結案 → 月報
    const y3 = 484;
    const c3 = y3 + BH / 2;
    o.push(A([[786, c2 + BH / 2], [786, 446], [102, 446], [102, y3]]));
    o.push(phaseBox(P[6], 16, y3));
    o.push(A([[188, c3], [226, c3]]));
    o.push(phaseBox(P[7], 226, y3));
    o.push(payTag(226, y3 - 28, PAY_AT[8]));
    o.push(A([[398, c3], [436, c3]]));
    o.push(pill(436, c3, 176, '月報：這個月賺多少'));
    o.push(R(650, y3, 262, 86, { dash: '4 3', fill: C.soft }));
    o.push(T(664, y3 + 16, '結案後回到資料庫，下一場更快', { size: 12, fill: C.muted }));
    FEEDBACK.forEach((s, i) => o.push(T(664, y3 + 38 + i * 18, s, { size: 12.5, fill: C.ink2 })));
    return svg(W, 584, o.join(''), 'dg-wide', '營運流程圖：從客戶詢問到結案月報的 8 個階段');
  }

  function flowTall() {
    const P = PH();
    if (P.length < 8) return '';
    const o = [];
    const x = 20;
    const cx = x + 100;
    const W = 360;
    const box = (p, y) => phaseBox(p, x, y, 200);
    const down = (y1, y2) => A([[cx, y1], [cx, y2]]);
    o.push(pill(cx - 70, 29, 140, '客戶來詢問'), down(46, 70));
    o.push(box(P[0], 70), down(144, 168));
    o.push(box(P[1], 168), down(242, 262));
    o.push(diamond(cx, 300, 150, 76, ['客戶確認', '報價？']));
    o.push(A([[cx + 75, 300], [298, 300], [298, 226]], { color: C.kin, dash: '4 3' }));
    o.push(T(cx + 86, 288, '否', { size: 12.5, fill: C.kin, weight: 600 }));
    o.push(adjustBox(250, 186, 96));
    o.push(A([[250, 206], [220, 206]], { color: C.kin, dash: '4 3' }));
    o.push(A([[cx, 338], [cx, 366]], { color: C.ink2 }), T(cx + 9, 351, '是', { size: 12.5, fill: C.ink2, weight: 600 }));
    o.push(box(P[2], 366), payTag(230, 392, '收訂金 30–50%'), down(440, 464));
    o.push(box(P[3], 464), down(538, 562));
    o.push(R(x, 562, 200, 206, { dash: '4 3', fill: C.soft }));
    o.push(T(cx, 578, '四件事同時進行', { size: 12, fill: C.muted, anchor: 'middle', ls: 1 }));
    TRACKS.forEach((t, i) => o.push(track(t, x + 10, 594 + i * 43, 180)));
    o.push(down(768, 792));
    o.push(box(P[4], 792), payTag(230, 818, PAY_AT[5]), down(866, 890));
    o.push(box(P[5], 890), down(964, 988));
    o.push(box(P[6], 988), down(1062, 1086));
    o.push(box(P[7], 1086), payTag(230, 1112, PAY_AT[8]), down(1160, 1184));
    o.push(pill(cx - 90, 1201, 180, '月報：這個月賺多少'));
    o.push(T(x, 1246, '結案後回到資料庫，下一場更快：', { size: 12, fill: C.muted }));
    FEEDBACK.forEach((s, i) => o.push(T(x, 1268 + i * 20, s, { size: 13, fill: C.ink2 })));
    return svg(W, 1320, o.join(''), 'dg-tall', '營運流程圖：從客戶詢問到結案月報的 8 個階段');
  }

  const LEGEND_ICON = {
    box: `<svg width="22" height="14" viewBox="0 0 22 14"><rect x=".5" y=".5" width="21" height="13" rx="2" fill="${C.paper}" stroke="${C.ink2}"/></svg>`,
    dia: `<svg width="20" height="14" viewBox="0 0 20 14"><polygon points="10,1 19,7 10,13 1,7" fill="${C.kinSoft}" stroke="${C.kin}"/></svg>`,
    pay: `<svg width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14" rx="2" fill="${C.shu}"/></svg>`,
    back: `<svg width="26" height="10" viewBox="0 0 26 10"><path d="M1 5H25" stroke="${C.kin}" stroke-width="1.4" stroke-dasharray="4 3"/></svg>`,
    line: `<svg width="26" height="10" viewBox="0 0 26 10"><path d="M1 5H19" stroke="${C.muted}" stroke-width="1.4"/><path d="M25 5L18 1.5V8.5Z" fill="${C.muted}"/></svg>`,
  };
  const legend = (items) => `<div class="dg-legend">${items.map(([k, s]) => `<span>${LEGEND_ICON[k] || k}${esc(s)}</span>`).join('')}</div>`;

  function flow() {
    return `<div class="dg-flow">${flowWide()}${flowTall()}</div>${legend([['box', '階段（D＝活動日）'], ['dia', '要客戶決定'], ['pay', '收款節點'], ['back', '回頭修改'], ['line', '下一步']])}`;
  }

  /* ---------- 2. 每個階段誰做什麼（泳道） ---------- */
  const LANES = [
    {
      n: 1, client: '來訊詢問，說日期、人數、預算', we: '24 小時內回覆、填需求單、場勘', who: '業務', shot: 'ev-form', screen: '新增活動、需求單', tables: ['clients', 'events', 'event_form'],
    },
    {
      n: 2, client: '看提案、選方案', we: '企劃提案、做報價單、檔期保留 3 天', who: '企劃PM', shot: 'ev-money', screen: '報價成本', tables: ['event_quote', 'event_costs'],
    },
    {
      n: 3, client: '簽約、付訂金', we: '收訂金、指派 PM、建立跟期', who: '業務・行政會計', shot: 'ev-tasks', screen: '收款紀錄、跟期', tables: ['event_payments', 'event_tasks'], pay: '訂金 30–50%',
    },
    {
      n: 4, client: '確認主視覺', we: '預訂廠商、採購物資、流程表初稿', who: '企劃PM・執行場控', shot: 'ev-crew', screen: '廠商人力、物資清單、進貨', tables: ['event_crew', 'event_supplies', 'purchases'],
    },
    {
      n: 5, client: '確認當天流程', we: '流程表定稿、排班、廠商二次確認', who: '企劃PM', shot: 'ev-rundown', screen: '流程表、行事曆', tables: ['event_rundown', 'schedule'], pay: '第二期款',
    },
    {
      n: 6, client: '最終確認', we: '物資打包、彩排、前一天佈置', who: '執行場控', shot: 'ev-supplies', screen: '物資清單（打包）、列印工作單', tables: ['event_supplies'],
    },
    {
      n: 7, client: '參加活動', we: '照流程表場控、拍佈置照、撤場清點', who: '執行場控・工讀', shot: 'ev-photos', screen: '照片、物資清單（歸還）', tables: ['event_photos', 'event_supplies'],
    },
    {
      n: 8, client: '付尾款、給回饋', we: '成本結算、廠商評分、照片上牆', who: '企劃PM・行政會計', shot: 'reports', screen: '報價成本、月報、照片牆', tables: ['event_costs', 'event_payments', 'vendors'], pay: '尾款',
    },
  ];
  // 連結：o.href(表代號) 給網址；o.blank 時開新分頁（系統裡連到網站版用）
  const linkAttr = (o, k) => `href="${esc(o.href(k))}"${o.blank ? ' target="_blank" rel="noopener"' : ''}`;
  const tableByKey = (k) => (EOS.TABLES || []).find((t) => t.key === k);
  const tableByName = (n) => (EOS.TABLES || []).find((t) => t.name === n);
  const tChip = (k, o = {}) => {
    const t = tableByKey(k);
    if (!t) return '';
    return o.href ? `<a class="dg-t" ${linkAttr(o, k)}>${esc(t.name)}</a>` : `<span class="dg-t">${esc(t.name)}</span>`;
  };
  const shotSrc = (img, id) => `${img}${id}.webp`;
  const zoomImg = (img, id, alt, cls = '') => `<img class="dg-shot ${cls}" src="${esc(shotSrc(img, id))}" alt="${esc(alt)}" loading="lazy" decoding="async" data-zoom="${esc(shotSrc(img, id))}" data-cap="${esc(alt)}">`;

  function lanes(o = {}) {
    const P = PH();
    const head = '<div class="dl-h"><span>階段</span><span>客戶</span><span>我們（誰負責）</span><span>系統畫面</span><span>寫進哪張表</span><span>收款</span></div>';
    const rows = LANES.map((l) => {
      const p = P[l.n - 1] || {};
      return `<div class="dl-r"><div class="dl-ph"><b class="dl-n">${l.n}</b><b>${esc(p.name)}</b><small>${esc(dRange(p))}</small></div>
        <div data-l="客戶">${esc(l.client)}</div>
        <div data-l="我們">${esc(l.we)}<small>${esc(l.who)}</small></div>
        <div data-l="系統畫面">${o.img ? zoomImg(o.img, `s-${l.shot}`, `${p.name}：${l.screen}`) : ''}<span>${esc(l.screen)}</span></div>
        <div data-l="寫進哪張表">${l.tables.map((k) => tChip(k, o)).join('')}</div>
        <div data-l="收款" class="${l.pay ? 'pay' : 'nopay'}">${l.pay ? `<span class="dl-pay">${esc(l.pay)}</span>` : '—'}</div></div>`;
    }).join('');
    return `<div class="dg-lanes">${head}${rows}</div>`;
  }

  /* ---------- 3. 系統架構 ---------- */
  const ROLE_NAMES = '負責人・企劃PM・業務・執行場控・設計行銷・行政會計・工讀臨時';
  function dbBadge(x, y, db) {
    if (db === 'ok') return `${R(x, y, 64, 20, { rx: 10, fill: C.matsu, stroke: C.matsu })}${T(x + 32, y + 10, '已接上', { size: 11.5, fill: '#fff', anchor: 'middle' })}`;
    if (db === 'none') return `${R(x, y, 64, 20, { rx: 10, fill: C.beni, stroke: C.beni })}${T(x + 32, y + 10, '尚未接上', { size: 11.5, fill: '#fff', anchor: 'middle' })}`;
    return '';
  }
  function layer(x, y, w, h, title, lines, o = {}) {
    const out = [R(x, y, w, h, { stroke: o.stroke || C.ink2, fill: o.fill || C.paper, dash: o.dash })];
    if (o.mark) out.push(seal(x + 12, y + 12, o.mark, 22, o.markColor || C.ai));
    const tx = o.mark ? x + 42 : x + 14;
    out.push(T(tx, y + 23, title, { size: 15, serif: true, weight: 600 }));
    lines.forEach((s, i) => out.push(T(x + 14, y + 48 + i * 19, s, { size: 12.5, fill: i === 0 && o.firstInk ? C.ink2 : C.muted })));
    return out.join('');
  }
  function chips(x, y, list, color, soft) {
    let cx = x;
    return list.map((s) => {
      const w = textW(s, 12.5) + 18;
      const out = `${R(cx, y, w, 24, { rx: 2, fill: soft, stroke: soft })}${T(cx + w / 2, y + 12, s, { size: 12.5, fill: color, anchor: 'middle' })}`;
      cx += w + 8;
      return out;
    }).join('');
  }

  function archWide(db) {
    const o = [];
    const W = 960;
    const H = 462;
    // 中間由上到下：同事 → 網站 → 權限把關 → 資料庫＋照片
    o.push(layer(230, 16, 500, 84, '全公司同事', [ROLE_NAMES, '手機・平板・電腦，用名字＋PIN 登入'], { mark: '人', markColor: C.shu, firstInk: true }));
    o.push(A([[480, 100], [480, 126]]), T(490, 113, '打開網站', { size: 11.5, fill: C.muted }));
    o.push(layer(230, 126, 500, 70, '營運系統（網站）', ['ikigai-tw.vercel.app/event-os　可加到主畫面當 App'], { mark: '網' }));
    o.push(A([[480, 196], [480, 224]]), T(490, 210, '讀寫資料', { size: 11.5, fill: C.muted }));
    o.push(layer(230, 224, 500, 92, '伺服器：權限把關', [], { mark: '關', markColor: C.ink }));
    o.push(chips(244, 258, ['確認是誰（名字＋PIN）', '看金額？', '看個資？', '可改／可看／看不到'], C.ai, C.aiSoft));
    o.push(T(244, 300, '存檔時只改你有權限的欄位，看不到的資料原封不動', { size: 12, fill: C.muted }));
    o.push(A([[360, 316], [360, 350]]), A([[600, 316], [600, 350]]));
    const none = db === 'none';
    o.push(cylinder(250, 350, 220, 96, { stroke: none ? C.beni : C.ink2, dash: none ? '5 4' : '' }));
    o.push(T(360, 384, 'Upstash Redis', { size: 15, serif: true, weight: 600, anchor: 'middle' }), T(360, 406, '全部資料（22 張表）', { size: 12.5, fill: C.muted, anchor: 'middle' }));
    o.push(dbBadge(328, 420, db));
    o.push(cylinder(490, 350, 220, 96));
    o.push(T(600, 384, 'Vercel Blob', { size: 15, serif: true, weight: 600, anchor: 'middle' }), T(600, 406, '活動與佈置照片', { size: 12.5, fill: C.muted, anchor: 'middle' }));
    // 左：單機模式，一鍵搬進資料庫
    o.push(layer(16, 126, 180, 118, '單機模式', ['還沒接資料庫時', '資料存在這台裝置', '照片存在瀏覽器裡'], { dash: '4 3', fill: C.soft, stroke: C.kin }));
    o.push(A([[230, 162], [196, 162]], { color: C.kin }));
    o.push(A([[106, 244], [106, 398], [250, 398]], { color: C.kin, dash: '4 3' }));
    o.push(T(116, 378, '設定 → 一鍵搬進資料庫', { size: 11.5, fill: C.kin }));
    // 右：匯出 → 其他工具
    o.push(layer(764, 126, 180, 92, '資料匯出 ZIP', ['22 張表的 CSV', '＋一份欄位說明'], { mark: '出', markColor: C.matsu }));
    o.push(A([[730, 162], [764, 162]], { color: C.matsu }));
    o.push(A([[854, 218], [854, 252]], { color: C.matsu }));
    o.push(layer(764, 252, 180, 104, '直接匯入', ['Excel・Google 試算表', 'Airtable・Notion', '任何資料庫'], { fill: C.matsuSoft, stroke: C.matsu }));
    return svg(W, H, o.join(''), 'dg-wide', '系統架構：同事、網站、權限把關、資料庫與照片、單機模式與資料匯出');
  }

  function archTall(db) {
    const o = [];
    const W = 360;
    o.push(layer(10, 10, 340, 108, '全公司同事', ['負責人・企劃PM・業務・執行場控', '設計行銷・行政會計・工讀臨時', '手機・平板・電腦，用名字＋PIN 登入'], { mark: '人', markColor: C.shu, firstInk: true }));
    o.push(A([[180, 118], [180, 142]]));
    o.push(layer(10, 142, 340, 70, '營運系統（網站）', ['ikigai-tw.vercel.app/event-os'], { mark: '網' }));
    o.push(A([[180, 212], [180, 236]]));
    o.push(layer(10, 236, 340, 128, '伺服器：權限把關', [], { mark: '關', markColor: C.ink }));
    o.push(chips(24, 270, ['確認是誰', '看金額？', '看個資？'], C.ai, C.aiSoft));
    o.push(chips(24, 302, ['可改／可看／看不到'], C.ai, C.aiSoft));
    o.push(T(24, 344, '只改你有權限的欄位，其他原封不動', { size: 12, fill: C.muted }));
    o.push(A([[95, 364], [95, 392]]), A([[265, 364], [265, 392]]));
    const none = db === 'none';
    o.push(cylinder(10, 392, 165, 84, { stroke: none ? C.beni : C.ink2, dash: none ? '5 4' : '' }));
    o.push(T(92, 424, 'Upstash Redis', { size: 14, serif: true, weight: 600, anchor: 'middle' }), T(92, 446, '全部資料', { size: 12, fill: C.muted, anchor: 'middle' }));
    o.push(dbBadge(60, 458, db));
    o.push(cylinder(185, 392, 165, 84));
    o.push(T(267, 424, 'Vercel Blob', { size: 14, serif: true, weight: 600, anchor: 'middle' }), T(267, 446, '照片', { size: 12, fill: C.muted, anchor: 'middle' }));
    o.push(A([[92, 530], [92, 478]], { color: C.kin, dash: '4 3' }), T(102, 504, '設定 → 一鍵搬進資料庫', { size: 11.5, fill: C.kin }));
    o.push(layer(10, 530, 340, 80, '單機模式（還沒接資料庫時）', ['資料存在這台裝置，照片存在瀏覽器裡'], { dash: '4 3', fill: C.soft, stroke: C.kin }));
    o.push(layer(10, 640, 340, 80, '資料匯出 ZIP', ['22 張表的 CSV＋欄位說明'], { mark: '出', markColor: C.matsu }));
    o.push(A([[180, 720], [180, 746]], { color: C.matsu }));
    o.push(layer(10, 746, 340, 62, '直接匯入', ['Excel・Google 試算表・Airtable・Notion'], { fill: C.matsuSoft, stroke: C.matsu }));
    return svg(W, 820, o.join(''), 'dg-tall', '系統架構：同事、網站、權限把關、資料庫與照片、單機模式與資料匯出');
  }

  function arch(o = {}) {
    return `<div class="dg-flow">${archWide(o.db)}${archTall(o.db)}</div>`;
  }

  /* ---------- 4. 資料表關係圖 ---------- */
  // 「A 表的某欄 → B 表的編號」
  function links() {
    const out = [];
    (EOS.TABLES || []).forEach((t) => t.cols.forEach((c) => {
      const m = /^→\s*([^.]+)\./.exec(c.note || '');
      const to = m && tableByName(m[1]);
      if (to) out.push({ from: t.key, to: to.key, col: c.label });
    }));
    return out;
  }
  const GROUP = {
    events: 'ev', event_form: 'ev', event_quote: 'ev', event_costs: 'ev', event_payments: 'ev', event_supplies: 'ev', event_crew: 'ev', event_rundown: 'ev', event_tasks: 'ev', event_photos: 'ev', schedule: 'ev',
    templates: 'tp', template_supplies: 'tp', template_rundown: 'tp', template_quote: 'tp', template_costs: 'tp',
    vendors: 'rs', supplies: 'rs', purchases: 'rs', clients: 'pp', staff: 'pp', fixed_costs: 'fn',
  };
  const GROUP_COLOR = {
    ev: C.ai, tp: C.kin, rs: C.matsu, pp: C.shu, fn: C.gray,
  };
  const GROUP_NAME = [['ev', '活動'], ['pp', '人（客戶、員工）'], ['rs', '資源'], ['tp', '範本'], ['fn', '財務']];
  // 位置是手排的：活動在中間，10 張明細表排在右邊，範本在左，資源與員工在最右
  const DETAIL = ['event_tasks', 'event_photos', 'schedule', 'event_rundown', 'event_form', 'event_quote', 'event_payments', 'event_costs', 'event_crew', 'event_supplies'];
  function erPos() {
    const P = {
      clients: [24, 24], templates: [24, 150], template_quote: [24, 218], template_costs: [24, 272], template_rundown: [24, 326], template_supplies: [24, 380], fixed_costs: [24, 500],
      events: [270, 110, 170, 120], supplies: [270, 380], purchases: [270, 470],
      staff: [760, 28, 150, 140], vendors: [760, 394, 150, 98],
    };
    DETAIL.forEach((k, i) => { P[k] = [520, 16 + i * 54]; });
    return P;
  }
  const ER_NOTE = { staff: ['同事資料、技能、排班', '個資只有本人與', '負責人、行政看得到'], vendors: ['外部資源庫，12 類'] };
  function erBox(t, [x, y, w = 150, h = 44], o) {
    const g = GROUP[t.key] || 'fn';
    const col = GROUP_COLOR[g];
    const big = t.key === 'events';
    const flags = [];
    if (t.money || t.cols.some((c) => c.money)) flags.push(['金', C.kin]);
    if (t.cols.some((c) => c.priv)) flags.push(['個', C.shu]);
    const out = [R(x, y, w, h, { stroke: t.key === 'fixed_costs' ? C.gray : C.line2, dash: t.key === 'fixed_costs' ? '4 3' : '', rx: 2 })];
    out.push(`<rect x="${x}" y="${y}" width="3" height="${h}" fill="${col}"/>`);
    out.push(T(x + 13, y + (big ? 24 : 16), t.name, { size: big ? 19 : 14, serif: true, weight: 600 }));
    out.push(T(x + 13, y + (big ? 48 : 33), t.key, { size: 11, fill: C.muted }));
    if (ER_NOTE[t.key]) ER_NOTE[t.key].forEach((s, i) => out.push(T(x + 13, y + 60 + i * 18, s, { size: 11.5, fill: C.ink2 })));
    if (big) {
      out.push(T(x + 13, y + 74, '每一場活動的主檔', { size: 12, fill: C.ink2 }));
      out.push(T(x + 13, y + 94, `${t.cols.length} 個欄位`, { size: 11.5, fill: C.muted }));
    } else {
      out.push(T(x + w - 10, y + 33, `${t.cols.length} 欄`, { size: 10.5, fill: C.muted, anchor: 'end' }));
    }
    flags.forEach(([s, c], i) => out.push(`<rect x="${x + w - 22 - i * 20}" y="${y + 6}" width="16" height="16" rx="2" fill="none" stroke="${c}"/>${T(x + w - 14 - i * 20, y + 14.5, s, { size: 10.5, fill: c, anchor: 'middle', serif: true, weight: 600 })}`));
    const g2 = `<g class="dg-er-t">${out.join('')}</g>`;
    return o.href ? `<a ${linkAttr(o, t.key)} aria-label="${esc(t.name)}">${g2}</a>` : g2;
  }
  function erWide(o = {}) {
    const P = erPos();
    const box = (k) => { const [x, y, w = 150, h = 44] = P[k]; return { x, y, w, h, cx: x + w / 2, cy: y + h / 2, r: x + w, b: y + h }; };
    const e = box('events');
    const edges = [];
    const ac = C.muted;
    // 10 張明細 → 活動：一條匯流線
    const busX = 490;
    DETAIL.forEach((k) => { const b = box(k); edges.push(A([[b.x, b.cy], [busX, b.cy]], { noHead: true, color: ac })); });
    edges.push(A([[busX, box(DETAIL[0]).cy], [busX, box(DETAIL[DETAIL.length - 1]).cy]], { noHead: true, color: ac }));
    edges.push(A([[busX, e.cy], [e.r, e.cy]], { color: ac }));
    edges.push(T(busX - 6, box(DETAIL[0]).cy - 2, '活動編號', { size: 10.5, fill: C.muted, anchor: 'end' }));
    // 範本的 4 張明細 → 範本
    const tp = box('templates');
    const tKids = ['template_quote', 'template_costs', 'template_rundown', 'template_supplies'];
    tKids.forEach((k) => { const b = box(k); edges.push(A([[b.x, b.cy], [10, b.cy]], { noHead: true, color: ac })); });
    edges.push(A([[10, box(tKids[3]).cy], [10, tp.cy], [tp.x, tp.cy]], { color: ac }));
    // 活動 → 客戶、範本、員工
    const cl = box('clients');
    edges.push(A([[e.x, e.y + 18], [222, e.y + 18], [222, cl.cy], [cl.r, cl.cy]], { color: ac }));
    edges.push(A([[e.x, tp.cy], [tp.r, tp.cy]], { color: ac }));
    const st = box('staff');
    edges.push(A([[e.x + 130, e.y], [e.x + 130, 8], [st.cx, 8], [st.cx, st.y]], { color: ac }));
    ['event_tasks', 'event_photos', 'schedule'].forEach((k) => { const b = box(k); edges.push(A([[b.r, b.cy], [st.x, b.cy]], { color: ac })); });
    // 成本、廠商人力 → 廠商；廠商的備援廠商 → 廠商自己
    const vd = box('vendors');
    ['event_costs', 'event_crew'].forEach((k) => { const b = box(k); edges.push(A([[b.r, b.cy], [vd.x, b.cy]], { color: ac })); });
    edges.push(A([[vd.r, vd.y + 30], [vd.r + 26, vd.y + 30], [vd.r + 26, vd.y + 68], [vd.r, vd.y + 68]], { color: ac }));
    edges.push(T(vd.r + 32, vd.y + 49, '備援', { size: 11, fill: C.muted }));
    // 物資：活動物資、範本物資、進貨都指向它
    const sp = box('supplies');
    const es = box('event_supplies');
    edges.push(A([[es.cx, es.b], [es.cx, 570], [462, 570], [462, sp.cy], [sp.r, sp.cy]], { color: ac }));
    edges.push(A([[box('template_supplies').r, sp.cy], [sp.x, sp.cy]], { color: ac }));
    const pu = box('purchases');
    edges.push(A([[pu.cx, pu.y], [pu.cx, sp.b]], { color: ac }));
    edges.push(T(24, 556, '獨立的表，月報直接讀', { size: 11, fill: C.muted }));
    const boxes = (EOS.TABLES || []).filter((t) => P[t.key]).map((t) => erBox(t, P[t.key], o));
    return svg(1000, 590, edges.join('') + boxes.join(''), 'dg-er', `資料表關係圖：${(EOS.TABLES || []).length} 張表怎麼用編號串起來`);
  }
  function er(o = {}) {
    const groups = GROUP_NAME.map(([g, s]) => [`<svg width="14" height="14" viewBox="0 0 14 14"><rect width="4" height="14" fill="${GROUP_COLOR[g]}"/><rect x="4" y=".5" width="9.5" height="13" fill="${C.paper}" stroke="${C.line2}"/></svg>`, s]);
    const marks = [
      [`<svg width="16" height="16" viewBox="0 0 16 16"><rect x=".5" y=".5" width="15" height="15" rx="2" fill="none" stroke="${C.kin}"/><text x="8" y="8.5" font-size="10.5" text-anchor="middle" dominant-baseline="central" fill="${C.kin}" font-family="${SERIF}" font-weight="600">金</text></svg>`, '有金額欄位'],
      [`<svg width="16" height="16" viewBox="0 0 16 16"><rect x=".5" y=".5" width="15" height="15" rx="2" fill="none" stroke="${C.shu}"/><text x="8" y="8.5" font-size="10.5" text-anchor="middle" dominant-baseline="central" fill="${C.shu}" font-family="${SERIF}" font-weight="600">個</text></svg>`, '有個資欄位'],
      ['line', 'A → B：A 記著 B 的編號'],
    ];
    return `<p class="dg-hint">圖比較寬，左右滑動看整張 →</p><div class="dg-scroll"><div class="dg-er-w">${erWide(o)}</div></div>${legend(groups.concat(marks))}`;
  }

  /* ---------- 5. 一場活動的錢怎麼算 ---------- */
  function money(o = {}) {
    const m = o.m;
    const v = (x) => (m ? `${nt(x)}` : '');
    const item = (label, val, from, cls = '') => `<div class="dm-i ${cls}"><span>${esc(label)}</span>${val !== '' ? `<b>${esc(val)}</b>` : ''}${from ? `<small>${esc(from)}</small>` : ''}</div>`;
    const op = (s) => `<i class="dm-op">${s}</i>`;
    const rows = [];
    rows.push(['營收', [item('報價明細加總', v(m && m.gross), '活動報價明細'), op('−'), item('折扣', v(m && m.discount), '活動'), op('＝'), item('營收', v(m && m.revenue), '', 'res')]]);
    const cats = m ? Object.entries(m.byCat).filter(([k, x]) => k !== '物資' && x) : [['廠商外包'], ['人力'], ['場地、餐飲、印刷、交通…']];
    const costItems = [];
    cats.forEach(([k, x], i) => { if (i) costItems.push(op('＋')); costItems.push(item(k, m ? nt(x) : '', '活動成本明細')); });
    costItems.push(op('＋'), item('消耗品物資', v(m && m.supply), '活動物資（單價鎖在當時）'), op('＝'), item('成本', v(m && m.cost), '', 'res'));
    rows.push(['成本', costItems]);
    const pct = m && m.revenue ? `（${Math.round((m.profit / m.revenue) * 100)}%）` : '';
    rows.push(['毛利', [item('營收', v(m && m.revenue)), op('−'), item('成本', v(m && m.cost)), op('＝'), item(`毛利${pct}`, v(m && m.profit), '', 'res hot')]]);
    rows.push(['收款', [item('已收', v(m && m.paid), '活動收款：訂金＋期款＋尾款'), op('＋'), item('還沒收', v(m && m.unpaid), '', m && m.unpaid ? 'warn' : ''), op('＝'), item('營收', v(m && m.revenue), '', 'res')]]);
    const mr = o.month;
    rows.push(['每月', [item('這個月每場毛利加總', mr ? nt(mr.profit) : '', '月報'), op('−'), item('每月固定成本', mr ? nt(mr.fixed) : '', '每月固定成本'), op('＝'), item('淨利', mr ? nt(mr.net) : '', '', `res${mr && mr.net < 0 ? ' warn' : ' hot'}`)]]);
    const title = o.title ? `<p class="dm-t">${esc(o.title)}</p>` : '';
    return `<div class="dg-money">${title}${rows.map(([k, items]) => `<div class="dm-r"><b class="dm-k">${k}</b><div class="dm-l">${items.join('')}</div></div>`).join('')}</div>`;
  }

  /* ---------- 6. 每張表的上下游、在系統哪裡、哪個階段用到 ---------- */
  const WHERE = {
    clients: ['clients', '活動 → 客戶'],
    events: ['events', '活動 → 活動列表'],
    event_form: ['ev-form', '活動 → 點一場活動 → 需求單'],
    event_quote: ['ev-money', '活動 → 點一場活動 → 報價成本 → 報價單'],
    event_costs: ['ev-money', '活動 → 點一場活動 → 報價成本 → 成本'],
    event_payments: ['ev-money', '活動 → 點一場活動 → 報價成本 → 收款紀錄'],
    event_supplies: ['ev-supplies', '活動 → 點一場活動 → 物資清單'],
    event_crew: ['ev-crew', '活動 → 點一場活動 → 廠商人力'],
    event_rundown: ['ev-rundown', '活動 → 點一場活動 → 流程表'],
    event_tasks: ['ev-tasks', '活動 → 點一場活動 → 跟期'],
    event_photos: ['ev-photos', '活動 → 點一場活動 → 照片'],
    vendors: ['vendors', '資源 → 外部資源庫'],
    supplies: ['supplies', '資源 → 物資庫存'],
    purchases: ['purchases', '資源 → 物資庫存 → 進貨紀錄'],
    templates: ['templates', '資源 → 活動範本'],
    template_supplies: ['template', '資源 → 活動範本 → 點一個範本 → 物資'],
    template_rundown: ['template', '資源 → 活動範本 → 點一個範本 → 流程表'],
    template_quote: ['template', '資源 → 活動範本 → 點一個範本 → 報價'],
    template_costs: ['template', '資源 → 活動範本 → 點一個範本 → 成本'],
    staff: ['staff', '團隊 → 員工資料'],
    schedule: ['calendar', '每天 → 行事曆 → 新增行程'],
    fixed_costs: ['settings', '團隊 → 設定與權限 → 每月固定成本'],
  };
  const EXTRA_PHASE = {
    events: [1, 2, 3, 4, 5, 6, 7, 8], templates: [1], template_supplies: [1], template_rundown: [1], template_quote: [1], template_costs: [1], staff: [3, 5], supplies: [4, 6, 7], fixed_costs: [8], clients: [1, 8],
  };
  function phasesOf(key) {
    const s = new Set(EXTRA_PHASE[key] || []);
    LANES.forEach((l) => { if (l.tables.includes(key)) s.add(l.n); });
    return [...s].sort((a, b) => a - b);
  }
  function tableLinks(key, o = {}) {
    const all = links();
    const name = (k) => (tableByKey(k) || {}).name || k;
    const uniq = (a) => [...new Map(a.map((x) => [x.k, x])).values()];
    const up = uniq(all.filter((l) => l.from === key && l.to !== key).map((l) => ({ k: l.to, col: l.col })));
    const down = uniq(all.filter((l) => l.to === key && l.from !== key).map((l) => ({ k: l.from, col: l.col })));
    const self = all.filter((l) => l.from === key && l.to === key);
    const chip = (x) => tChip(x.k, o);
    const col = (title, list, empty) => `<div class="tl-c"><small>${title}</small>${list.length ? list.map(chip).join('') : `<em>${empty}</em>`}</div>`;
    return `<div class="dg-tl">${col('這張表記著誰的編號', up, '不需要別的表')}<i class="tl-a">→</i><div class="tl-me"><b>${esc(name(key))}</b>${self.length ? `<small>也記著同一張表的${esc(self.map((l) => l.col).join('、'))}</small>` : ''}</div><i class="tl-a">←</i>${col('誰記著這張表的編號', down, '沒有別的表指向它')}</div>`;
  }
  function tablePhases(key) {
    const P = PH();
    const ps = phasesOf(key);
    return `<div class="dg-tp">${P.map((p) => `<span class="${ps.includes(p.n) ? 'on' : ''}" title="${esc(p.name)}"><b>${p.n}</b>${esc(p.name)}</span>`).join('')}</div>`;
  }

  /* ---------- 系統畫面清單（截圖檔名都在這裡；tools/screens.cjs 照這份截圖） ---------- */
  const SCREENS = [
    { id: 'login', title: '開通與登入', where: '打開系統', desc: '第一次打開輸入開通碼、公司名稱、你的名字和 PIN；之後同事用名字＋PIN 登入。' },
    { id: 'dash', title: '總覽', where: '每天 → 總覽', desc: '這個月的營收毛利、7 天內要做的跟期工作、近期活動、要補貨的物資。' },
    { id: 'new-event', title: '新增活動', where: '活動 → 新增活動', desc: '選範本、客戶和日期，一鍵帶入物資、流程表、人力、報價和 8 階段跟期工作。', phase: 1, tables: ['events', 'clients'] },
    { id: 'ev-info', title: '活動概要', where: '活動 → 點一場活動', desc: '狀態、目前在哪個階段、負責 PM 與工作人員、場地與人數。', phase: 1, tables: ['events'] },
    { id: 'ev-form', title: '需求單', where: '活動 → 需求單', desc: '接洽時跟客戶確認的內容：主題、風格、人數、預算、特殊需求。', phase: 1, tables: ['event_form'] },
    { id: 'ev-money', title: '報價成本', where: '活動 → 報價成本', desc: '報價單、成本、收款紀錄，右邊即時算出這場賺多少。', phase: 2, tables: ['event_quote', 'event_costs', 'event_payments'] },
    { id: 'ev-tasks', title: '跟期', where: '活動 → 跟期', desc: '8 個階段的工作清單和期限，打勾就完成；點工作會帶到要填的那一頁。', phase: 3, tables: ['event_tasks'] },
    { id: 'ev-crew', title: '廠商人力', where: '活動 → 廠商人力', desc: '從外部資源庫挑廠商，追蹤洽詢 → 預訂 → 確認 → 付款。', phase: 4, tables: ['event_crew'] },
    { id: 'ev-supplies', title: '物資清單', where: '活動 → 物資清單', desc: '這場要帶什麼、帶幾個；打包勾「已打包」，重複使用的道具勾「已歸還」。', phase: 6, tables: ['event_supplies'] },
    { id: 'ev-rundown', title: '流程表', where: '活動 → 流程表', desc: '當天幾點做什麼、誰負責，場控照這張走。', phase: 5, tables: ['event_rundown'] },
    { id: 'calendar', title: '行事曆', where: '每天 → 行事曆', desc: '活動、行程、跟期工作放在同一個月曆，可各自開關。', phase: 5, tables: ['schedule'] },
    { id: 'print', title: '列印工作單', where: '活動 → 列印工作單', desc: '需求單、流程表、物資清單、廠商聯絡印成一份，活動前一天發給大家。', phase: 6 },
    { id: 'ev-photos', title: '照片', where: '活動 → 照片', desc: '佈置照、活動照、參考圖、場勘照，會自動放進照片牆。', phase: 7, tables: ['event_photos'] },
    { id: 'reports', title: '月報財務', where: '經營 → 月報財務', desc: '這個月營收、成本、毛利、淨利，還差幾場打平，物資用了多少。', phase: 8, tables: ['fixed_costs'] },
    { id: 'gallery', title: '照片牆', where: '活動 → 照片牆', desc: '所有活動的佈置照，提案時直接給客戶看。', phase: 8 },
    { id: 'events', title: '活動列表', where: '活動', desc: '所有活動依日期排，看得到狀態、階段和負責人。', tables: ['events'] },
    { id: 'clients', title: '客戶', where: '活動 → 客戶', desc: '每位客戶辦過幾場、花了多少、最近一次是什麼時候。', tables: ['clients'] },
    { id: 'vendors', title: '外部資源庫', where: '資源 → 外部資源庫', desc: '12 類合作廠商，每類有幾家、有沒有備援，一眼看出缺哪一類。', tables: ['vendors'] },
    { id: 'supplies', title: '物資庫存', where: '資源 → 物資庫存', desc: '每一樣物資的單價、庫存、安全量，低於安全量會提醒補貨。', tables: ['supplies'] },
    { id: 'purchases', title: '進貨紀錄', where: '資源 → 物資庫存 → 進貨', desc: '買了什麼、多少錢，存檔自動加庫存、更新單價。', tables: ['purchases'] },
    { id: 'templates', title: '活動範本', where: '資源 → 活動範本', desc: '7 個常賣方案，開新活動一鍵帶入。', tables: ['templates'] },
    { id: 'template', title: '範本內容', where: '資源 → 活動範本 → 點一個範本', desc: '範本裡的物資、流程表、報價和成本，改一次以後每場都套用。', tables: ['template_supplies', 'template_rundown', 'template_quote', 'template_costs'] },
    { id: 'staff', title: '員工資料', where: '團隊 → 員工資料', desc: '每位同事的基本資料、技能、可排班時間；個資與薪資只有本人和負責人看得到。', tables: ['staff'] },
    { id: 'perms', title: '權限', where: '團隊 → 設定與權限 → 權限', desc: '7 種角色，每個模組可設可改／可看／看不到，另有看金額、看個資兩個開關。' },
    { id: 'settings', title: '設定與資料匯出', where: '團隊 → 設定與權限', desc: '公司資料、每月固定成本、資料匯出（ZIP／JSON／CSV）、一鍵搬進資料庫。', tables: ['fixed_costs'] },
    { id: 'phone', title: '手機畫面', where: '手機打開', desc: '手機也能用，可加到主畫面當 App；活動當天在現場打勾、拍照上傳。' },
  ];
  // 某張表的截圖：每張表都有自己的 t-<key>.webp
  const tableShot = (img, key) => {
    const t = tableByKey(key);
    return img && t ? zoomImg(img, `t-${key}`, `${t.name}：${(WHERE[key] || [])[1] || ''}`, 'dg-tshot') : '';
  };
  function gallery(o = {}) {
    const img = o.img || '';
    const list = o.only ? SCREENS.filter((s) => o.only.includes(s.id)) : SCREENS;
    return `<ol class="dg-gal">${list.map((s, i) => `<li><figure>${zoomImg(img, `s-${s.id}`, `${s.title}：${s.desc}`)}<figcaption><b><i>${String(i + 1).padStart(2, '0')}</i>${esc(s.title)}</b><small>${esc(s.where)}${s.phase ? `　・　第 ${s.phase} 階段` : ''}</small><span>${esc(s.desc)}</span>${(s.tables || []).length ? `<span class="dg-ts">${s.tables.map((k) => tChip(k, o)).join('')}</span>` : ''}</figcaption></figure></li>`).join('')}</ol>`;
  }

  /* ---------- 點圖放大 ---------- */
  function zoom() {
    const doc = root.document;
    if (!doc || doc.body.dataset.dgZoom) return;
    doc.body.dataset.dgZoom = '1';
    doc.addEventListener('click', (ev) => {
      const el = ev.target.closest && ev.target.closest('[data-zoom]');
      if (!el) return;
      ev.preventDefault();
      let dlg = doc.getElementById('dg-zoom');
      if (!dlg) {
        dlg = doc.createElement('dialog');
        dlg.id = 'dg-zoom';
        dlg.innerHTML = '<form method="dialog"><button aria-label="關閉">×</button></form><img alt=""><p></p>';
        dlg.addEventListener('click', (e) => { if (e.target === dlg || e.target.tagName === 'IMG') dlg.close(); });
        doc.body.appendChild(dlg);
      }
      dlg.querySelector('img').src = el.dataset.zoom;
      dlg.querySelector('img').alt = el.alt || '';
      dlg.querySelector('p').textContent = el.dataset.cap || '';
      if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
    });
  }

  /* ---------- 樣式（三個地方共用，所以跟著程式走） ---------- */
  const CSS = `
.dg{display:block;width:100%;height:auto;max-width:100%}
.dg-flow .dg-tall{display:none;max-width:420px;margin:0 auto}
@media (max-width:700px){.dg-flow .dg-wide{display:none}.dg-flow .dg-tall{display:block}}
.dg-legend{display:flex;flex-wrap:wrap;gap:6px 18px;margin:12px 0 4px;font-size:12.5px;color:${C.muted}}
.dg-legend span{display:inline-flex;align-items:center;gap:6px}
.dg-legend svg{flex:none}
.dg-scroll{overflow-x:auto;-webkit-overflow-scrolling:touch;margin:0 -2px;padding:0 2px}
.dg-er-w{min-width:760px}
.dg-hint{display:none;font-size:12px;color:${C.muted};margin:0 0 6px}
@media (max-width:800px){.dg-hint{display:block}}
.dg-er a .dg-er-t rect:first-child{transition:fill .15s}
.dg-er a:hover .dg-er-t rect:first-child{fill:${C.soft}}
.dg-t{display:inline-block;font-size:12.5px;line-height:20px;padding:0 7px;margin:0 4px 4px 0;border:1px solid ${C.line2};border-radius:2px;color:${C.ai};text-decoration:none;white-space:nowrap;background:${C.paper}}
a.dg-t:hover{border-color:${C.ai}}
.dg-shot{display:block;width:100%;height:auto;border:1px solid ${C.line2};border-radius:2px;background:${C.soft};cursor:zoom-in}
.dg-lanes{border-top:1px solid ${C.ink};font-size:14px;line-height:1.65}
.dl-h,.dl-r{display:grid;grid-template-columns:112px minmax(0,1fr) minmax(0,1.15fr) 150px minmax(0,1fr) 96px;column-gap:14px}
.dl-h{font-size:12px;color:${C.muted};letter-spacing:.1em;padding:10px 0 8px;border-bottom:1px solid ${C.line2}}
.dl-r{padding:14px 0;border-bottom:1px solid ${C.line};align-items:start}
.dl-ph{display:grid;grid-template-columns:24px 1fr;column-gap:8px;align-items:center}
.dl-ph .dl-n{grid-row:span 2;width:24px;height:24px;border-radius:2px;background:${C.ai};color:#FFFDF8;display:grid;place-items:center;font:600 13px/1 ${SERIF}}
.dl-ph b:not(.dl-n){font:600 15px/1.4 ${SERIF};letter-spacing:.04em}
.dl-ph small{grid-column:2;font-size:11.5px;color:${C.muted}}
.dl-r small{display:block;font-size:12px;color:${C.muted}}
.dl-r [data-l="系統畫面"] span{display:block;font-size:12px;color:${C.ink2};margin-top:4px;line-height:1.5}
.dl-pay{display:inline-block;font-size:12px;line-height:20px;padding:0 6px;border:1px solid #E2BFB4;color:#9E4330;border-radius:2px}
.dl-r .nopay{color:${C.line2}}
@media (max-width:760px){
  .dl-h{display:none}
  .dl-r{display:block;padding:16px 0}
  .dl-ph{margin-bottom:8px}
  .dl-r>[data-l]{position:relative;padding-left:76px;margin-top:6px}
  .dl-r>[data-l]::before{content:attr(data-l);position:absolute;left:0;top:1px;font-size:12px;color:${C.muted};letter-spacing:.06em}
  .dl-r>[data-l="我們"] small{display:inline;margin-left:6px}
  .dl-r>.nopay{display:none}
  .dl-r [data-l="系統畫面"] .dg-shot{max-width:260px}
}
.dg-money{border-top:1px solid ${C.ink}}
.dm-t{margin:10px 0 0;font-size:13px;color:${C.muted}}
.dm-r{display:grid;grid-template-columns:52px minmax(0,1fr);gap:12px;padding:12px 0;border-bottom:1px solid ${C.line};align-items:center}
.dm-k{font:600 15px/1 ${SERIF};color:${C.ink};letter-spacing:.1em}
.dm-l{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.dm-i{border:1px solid ${C.line2};border-radius:2px;padding:5px 10px;background:${C.paper};min-width:86px;line-height:1.35}
.dm-i span{display:block;font-size:12px;color:${C.muted}}
.dm-i b{display:block;font:600 16px/1.35 ${SERIF};font-variant-numeric:tabular-nums}
.dm-i small{display:block;font-size:11px;color:${C.ai}}
.dm-i.res{border-color:${C.ink}}
.dm-i.hot b{color:${C.matsu}}
.dm-i.warn b{color:${C.beni}}
.dm-op{font-style:normal;color:${C.muted};font-size:16px;padding:0 2px}
@media (max-width:640px){.dm-r{grid-template-columns:1fr;gap:6px}.dm-i{min-width:0}}
.dg-tl{display:grid;grid-template-columns:minmax(0,1fr) auto auto auto minmax(0,1fr);gap:10px;align-items:center;margin:8px 0}
.tl-c small{display:block;font-size:11.5px;color:${C.muted};margin-bottom:4px}
.tl-c em{font-style:normal;font-size:12.5px;color:${C.line2}}
.tl-c:last-child{text-align:right}
.tl-c:last-child .dg-t{margin:0 0 4px 4px}
.tl-me{border:1.5px solid ${C.ink};border-radius:2px;padding:6px 14px;text-align:center;background:${C.paper}}
.tl-me b{font:600 15px/1.4 ${SERIF};white-space:nowrap}
.tl-me small{display:block;font-size:11px;color:${C.muted}}
.tl-a{font-style:normal;color:${C.muted}}
@media (max-width:640px){.dg-tl{grid-template-columns:1fr;gap:4px}.tl-c:last-child{text-align:left}.tl-c:last-child .dg-t{margin:0 4px 4px 0}.tl-a{display:none}.tl-me{justify-self:start}}
.dg-tp{display:flex;flex-wrap:wrap;gap:4px}
.dg-tp span{font-size:11.5px;line-height:20px;padding:0 6px 0 0;border:1px solid ${C.line};border-radius:2px;color:${C.line2};white-space:nowrap}
.dg-tp span b{display:inline-block;width:18px;text-align:center;margin-right:4px;border-right:1px solid ${C.line};font-weight:500}
.dg-tp span.on{border-color:${C.ai};color:${C.ai}}
.dg-tp span.on b{background:${C.ai};color:#fff;border-color:${C.ai}}
.dg-gal{list-style:none;padding:0;margin:16px 0 0;display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:26px 22px}
.dg-gal figure{margin:0}
.dg-gal figcaption{padding-top:10px;font-size:13px;line-height:1.7;color:${C.ink2}}
.dg-gal figcaption b{display:flex;align-items:baseline;gap:8px;font:600 15.5px/1.5 ${SERIF};color:${C.ink};letter-spacing:.04em}
.dg-gal figcaption b i{font:600 12px/1 ${SERIF};font-style:normal;color:${C.shu};letter-spacing:.08em}
.dg-gal figcaption small{display:block;font-size:11.5px;color:${C.muted};letter-spacing:.04em}
.dg-gal figcaption>span{display:block}
.dg-gal .dg-ts{margin-top:6px}
#dg-zoom{border:0;padding:0;background:transparent;max-width:min(1280px,96vw);max-height:94vh;overflow:visible}
#dg-zoom::backdrop{background:rgba(43,41,38,.82)}
#dg-zoom img{display:block;max-width:100%;max-height:84vh;margin:0 auto;border-radius:2px;background:#fff;cursor:zoom-out}
#dg-zoom p{color:#F5F2EB;font-size:14px;text-align:center;margin:10px 0 0;line-height:1.6}
#dg-zoom form{position:absolute;top:-6px;right:-6px}
#dg-zoom button{width:36px;height:36px;border-radius:50%;border:0;background:#FFFEFB;color:${C.ink};font-size:22px;line-height:1;cursor:pointer;box-shadow:0 1px 4px rgba(0,0,0,.3)}
`;
  if (root.document && root.document.head && !root.document.getElementById('dg-css')) {
    const st = root.document.createElement('style');
    st.id = 'dg-css';
    st.textContent = CSS;
    root.document.head.insertBefore(st, root.document.head.firstChild); // 放最前面：各頁自己的樣式可以蓋過去
  }

  EOS.D = {
    flow, lanes, arch, er, money, tableLinks, tablePhases, tableShot, gallery, zoom, links, phasesOf, LANES, SCREENS, WHERE, textW, CSS,
  };
}(typeof globalThis !== 'undefined' ? globalThis : this));
