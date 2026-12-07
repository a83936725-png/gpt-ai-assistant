/* 畫面（第二十二輪）：可上班時間問卷、匯入檔案（拖進來／選檔案／貼上；Excel、CSV）、每道菜銷售與匯入紀錄、
   叫貨建議與老手經驗、說的／打字盤點、菜單與配方、行銷（推薦、活動成效、策略庫）。
   動作接在 live-app.js 的點擊事件後面（V.acts），用 X（run、開對話框、提示…）操作。 */
(function () {
  const OS = window.OS;
  const L = OS.live;
  const V = OS.lv;
  const ui = OS.lui;
  const esc = OS.esc;
  const { hm, money, pct, qty, sum } = OS;
  const whyAttr = V.whyAttr;
  const r1 = (x) => Math.round(x * 10) / 10;
  const $ = (s) => document.querySelector(s);
  const nm = (st, id) => { const s = L.staffOf(st, id); return s ? esc(s.name) : '（已離職）'; };
  const wk = (mon) => `${L.md(mon)}–${L.md(L.addDays(mon, 6))}`;
  const AV = [['all', '全天'], ['am', '只能早（15:00 前下班）'], ['pm', '只能晚（14:00 後上班）'], ['off', '不行'], ['custom', '自訂時間']];
  const times = (from, to, sel) => { let h = ''; for (let m = from; m <= to; m += 30) h += `<option value="${m}" ${m === sel ? 'selected' : ''}>${hm(m)}</option>`; return h; };
  const avShort = (c) => (c === 'all' ? '全天' : c === 'off' ? '不行' : c === 'am' ? '只能早' : c === 'pm' ? '只能晚' : OS.availLabel(c));

  /* ================= ① 問卷 ================= */
  // 店長：排班頁「一鍵排班」下面
  V.svSection = (st, D) => {
    const mon = L.svMon(D.now);
    const k = L.svStat(st, D.now, mon);
    if (!k) {
      return `<section class="pn mt" id="survey"><h2>下週可上班時間問卷<span class="r">${wk(mon)}</span></h2>
        <p data-nowhy>排班前先問大家下週能上的時間：員工在手機上填，系統照問卷排班；缺人的時段、和已排的班衝突都會通知你，截止那天會提醒還沒填的人。</p>
        <div class="bt mt"><button class="btn p" data-act="svSendOpen">發問卷</button></div></section>`;
    }
    const sv = k.sv;
    const rows = k.crew.map((s) => {
      const x = sv.ans[s.id];
      const cells = OS.WEEK.map((_, d) => { const c = x ? x.d[d] : null; return `<td class="${c === 'off' ? 'off' : ''}">${c ? esc(avShort(c)) : ''}</td>`; }).join('');
      return `<tr><td>${x ? `<button class="lnk" ${whyAttr('svAns', `${mon}|${s.id}`)}><b>${esc(s.name)}</b></button>` : `<b>${esc(s.name)}</b>`}</td>${x ? cells : `<td colspan="7"><span class="chip amber">還沒填</span> <span class="note">照平常登記的時段排</span> <button class="btn sm" data-act="svFillOpen" data-id="${mon}" data-sid="${s.id}">幫他填</button></td>`}<td class="n" data-nowhy>${x ? (x.max ? `${x.max}h` : '不限') : ''}</td><td class="note">${x ? esc(x.note) : ''}</td></tr>`;
    }).join('');
    const run = sv.run;
    const link = `${location.origin}${location.pathname}${location.search}#survey`;
    return `<section class="pn mt" id="survey"><h2>下週可上班時間問卷<span class="r"><button class="lnk" ${whyAttr('svDone', mon)}>已填 ${k.done.length}/${k.crew.length}・${L.dayLabel(sv.due)} 截止</button></span></h2>
      <div class="bt">${k.left.length ? `<button class="btn" data-act="svRemind" data-id="${mon}">提醒沒填的（${k.left.length}）</button>` : ''}${!(st.pub || {})[mon] ? `<button class="btn ${!k.left.length || k.late ? 'p' : ''}" data-act="svRun" data-id="${mon}">照問卷排班</button>` : ''}<button class="btn" data-act="svCopy" data-v="${esc(link)}">複製問卷連結</button><button class="btn" data-act="svSendOpen">改截止日</button></div>
      ${run ? `<p class="mt"><button class="lnk" ${whyAttr('svRun', mon)}>${run.sys ? '截止那天系統' : esc(run.by)}照問卷排了 ${run.n} 個班${run.short.length ? `，還缺 ${run.short.length} 個時段：${esc(L.svGaps(run.short, 2))}` : '，每個時段都夠'}</button></p>` : ''}
      ${k.clash.length ? `<p class="mt"><button class="lnk dn" ${whyAttr('svClash', mon)}>${k.clash.length} 個已排的班和問卷填的時間衝突</button></p>` : ''}
      <div class="scroll mt"><table class="svt"><thead data-nowhy><tr><th>員工</th>${OS.WEEK.map((w, d) => `<th>週${w}<br><span class="note">${L.md(L.addDays(mon, d))}</span></th>`).join('')}<th class="n">最多</th><th>備註</th></tr></thead><tbody>${rows}</tbody></table></div>
      <p class="note mt" data-nowhy>問卷填的時段和「這週最多幾小時」排班時會照著排（勞基法照樣檢查）；只改這一週，不會動到平常登記的時段。</p></section>`;
  };
  // 員工：排班頁上面
  V.svMine = (st, D) => {
    const list = Object.keys(st.survey || {}).filter((mon) => mon > D.now.date).sort();
    return list.map((mon) => {
      const sv = st.survey[mon];
      const x = sv.ans[D.me.id];
      return `<section class="pn mt sv-me" id="survey"><h2><span data-nowhy>${wk(mon)} 可上班時間問卷</span><span class="r"><button class="lnk" ${whyAttr(x ? 'svAns' : 'svMe', x ? `${mon}|${D.me.id}` : mon)}>${x ? '已填' : `${L.dayLabel(sv.due)} 截止`}</button></span></h2>
        ${x ? `<div class="avchips">${x.d.map((c, d) => `<span class="chip ${c === 'off' ? 'amber' : ''}">週${OS.WEEK[d]} ${esc(avShort(c))}</span>`).join('')}</div>` : `<p data-nowhy>店長要排 ${wk(mon)} 的班，請填這週可以上班的時間；沒填的話照你平常登記的時段排。</p>`}
        <div class="bt mt"><button class="btn ${x ? '' : 'p'}" data-act="svFillOpen" data-id="${mon}">${x ? '修改' : '填問卷'}</button></div></section>`;
    }).join('');
  };
  V.svSendModal = (st, D) => {
    const mon = L.svMon(D.now);
    const sv = L.svOf(st, mon);
    const due = sv ? sv.due : L.svDefDue(D.now, mon);
    const opts = [];
    for (let d = D.now.date; d < mon; d = L.addDays(d, 1)) opts.push(d);
    const crew = L.crew(st).filter((s) => s.id !== D.me.id);
    return `<h2>${sv ? '改截止日' : '發問卷'}：${wk(mon)} 可上班時間</h2>
      <p class="note">${crew.length} 位同事會收到通知${crew.filter((s) => s.email).length ? `、寄信給 ${crew.filter((s) => s.email).length} 位` : ''}${crew.filter((s) => s.line).length ? `、LINE ${crew.filter((s) => s.line).length} 位` : ''}；每天選全天／只能早／只能晚／不行或自訂時間，還可以填這週最多幾小時。</p>
      <label class="field">截止日<select id="sv-due">${opts.map((d) => `<option value="${d}" ${d === due ? 'selected' : ''}>${L.dayLabel(d)}</option>`).join('')}</select></label>
      <p class="note mt">截止那天 10:00 提醒還沒填的人；晚上 ${L.CRON_H}:00 的排程，下週還沒排就照問卷排好草稿，缺人的時段通知你。</p>
      <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="svSend" data-id="${mon}">${sv ? '更新並再通知' : '發出問卷'}</button></div>`;
  };
  V.svModal = (st, D, mon, sid) => {
    const sv = L.svOf(st, mon);
    if (!sv) return '<h2>問卷</h2><p class="note">這週沒有問卷。</p><div class="acts"><button class="btn p" data-act="close">關閉</button></div>';
    const who = sid || D.me.id;
    const x = sv.ans[who];
    const base = x ? x.d : (L.availFor(st, mon)[who] || []).map((c) => c || 'all');
    const row = (d) => {
      const c = base[d] || 'all';
      const sp = OS.availSpan(c);
      const sel = sp ? 'custom' : c;
      return `<div class="svd"><label class="field">週${OS.WEEK[d]} ${L.md(L.addDays(mon, d))}<select data-svd="${d}">${AV.map(([k, n]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        <span class="svc" ${sp ? '' : 'hidden'}><label class="field">從<select data-svs="${d}">${times(6 * 60, 22 * 60, sp ? sp[0] : 10 * 60)}</select></label><label class="field">到<select data-sve="${d}">${times(8 * 60, 24 * 60, sp ? sp[1] : 15 * 60)}</select></label></span></div>`;
    };
    return `<h2>${wk(mon)} 可以上班的時間${who !== D.me.id ? `（幫${nm(st, who)}填）` : ''}</h2>
      <p class="note">${L.dayLabel(sv.due)} 截止。每天選一個；「自訂時間」填幾點到幾點（至少 2 小時）。先帶入${x ? '上次填的' : '平常登記的'}。</p>
      <div class="svgrid">${OS.WEEK.map((_, d) => row(d)).join('')}</div>
      <div class="two"><label class="field">這週最多幾小時（0＝不限）<input id="sv-max" type="number" inputmode="numeric" min="0" max="60" value="${x && x.max ? x.max : ''}" placeholder="例如 20"></label><label class="field">備註<input id="sv-note" maxlength="60" value="${x ? esc(x.note) : ''}" placeholder="例如：週四期末考"></label></div>
      <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="svFillSend" data-id="${mon}" data-sid="${who}">送出</button></div>`;
  };
  const svRead = () => OS.WEEK.map((_, d) => {
    const v = $(`#modal [data-svd="${d}"]`).value;
    if (v !== 'custom') return v;
    return `${$(`#modal [data-svs="${d}"]`).value}-${$(`#modal [data-sve="${d}"]`).value}`;
  });

  /* ================= ② 匯入 ================= */
  // CSV／TSV：引號、逗號、換行；先試 UTF-8，不對就用 Big5（台灣的 Excel 另存 CSV 常是 Big5）
  const decode = (buf) => {
    const b = new Uint8Array(buf);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(b).replace(/^﻿/, ''); } catch (e) { /* 不是 UTF-8 */ }
    try { return new TextDecoder('big5').decode(b); } catch (e) { return new TextDecoder('utf-8').decode(b); }
  };
  V.parseCSV = (text) => {
    const t = String(text || '').replace(/\r\n?/g, '\n');
    const first = t.split('\n')[0] || '';
    const sep = (first.match(/\t/g) || []).length > (first.match(/,/g) || []).length ? '\t' : ',';
    const rows = [];
    let row = [];
    let cell = '';
    let q = false;
    for (let i = 0; i < t.length; i += 1) {
      const ch = t[i];
      if (q) {
        if (ch === '"' && t[i + 1] === '"') { cell += '"'; i += 1; } else if (ch === '"') q = false; else cell += ch;
      } else if (ch === '"' && cell === '') q = true;
      else if (ch === sep) { row.push(cell); cell = ''; } else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.filter((r) => r.some((c) => String(c).trim() !== ''));
  };
  // Excel（.xlsx）：zip 裡的第一張工作表 + 共用字串；用瀏覽器內建的解壓縮，不用外掛
  const inflate = async (data) => {
    const ds = new DecompressionStream('deflate-raw');
    const out = new Response(new Blob([data]).stream().pipeThrough(ds));
    return new Uint8Array(await out.arrayBuffer());
  };
  const unzip = async (buf, want) => {
    const b = new Uint8Array(buf);
    const dv = new DataView(buf);
    let eocd = -1;
    for (let i = b.length - 22; i >= Math.max(0, b.length - 66000); i -= 1) { if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; } }
    if (eocd < 0) throw new Error('不是 Excel 檔（.xlsx）');
    const n = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const files = {};
    const td = new TextDecoder();
    for (let k = 0; k < n; k += 1) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true);
      const size = dv.getUint32(p + 20, true);
      const nl = dv.getUint16(p + 28, true);
      const xl = dv.getUint16(p + 30, true);
      const cl = dv.getUint16(p + 32, true);
      const off = dv.getUint32(p + 42, true);
      const name = td.decode(b.subarray(p + 46, p + 46 + nl));
      p += 46 + nl + xl + cl;
      if (!want(name)) continue;
      const ln = dv.getUint16(off + 26, true);
      const lx = dv.getUint16(off + 28, true);
      const data = b.subarray(off + 30 + ln + lx, off + 30 + ln + lx + size);
      files[name] = td.decode(method === 8 ? await inflate(data) : data);
    }
    return files;
  };
  const colNum = (ref) => { const m = /^([A-Z]+)/.exec(ref || ''); let n = 0; if (m) for (const ch of m[1]) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
  V.parseXLSX = async (buf) => {
    const f = await unzip(buf, (n) => /^xl\/(sharedStrings\.xml|workbook\.xml|_rels\/workbook\.xml\.rels|worksheets\/sheet\d+\.xml)$/.test(n));
    const dp = new DOMParser();
    const xml = (s) => dp.parseFromString(s, 'application/xml');
    const strings = f['xl/sharedStrings.xml'] ? Array.from(xml(f['xl/sharedStrings.xml']).getElementsByTagName('si')).map((si) => Array.from(si.getElementsByTagName('t')).map((t) => t.textContent).join('')) : [];
    // 第一張工作表：照 workbook 的順序找
    let sheet = 'xl/worksheets/sheet1.xml';
    if (f['xl/workbook.xml'] && f['xl/_rels/workbook.xml.rels']) {
      const first = xml(f['xl/workbook.xml']).getElementsByTagName('sheet')[0];
      const rid = first && (first.getAttribute('r:id') || first.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id'));
      const rel = Array.from(xml(f['xl/_rels/workbook.xml.rels']).getElementsByTagName('Relationship')).find((r) => r.getAttribute('Id') === rid);
      if (rel) { const tg = rel.getAttribute('Target').replace(/^\/?(xl\/)?/, ''); if (f[`xl/${tg}`]) sheet = `xl/${tg}`; }
    }
    if (!f[sheet]) sheet = Object.keys(f).filter((n) => /worksheets\/sheet\d+\.xml$/.test(n)).sort()[0];
    if (!sheet) throw new Error('Excel 裡沒有工作表');
    const rows = [];
    Array.from(xml(f[sheet]).getElementsByTagName('row')).forEach((r) => {
      const ri = (+r.getAttribute('r') || rows.length + 1) - 1;
      const out = [];
      Array.from(r.getElementsByTagName('c')).forEach((c, j) => {
        const ci = c.getAttribute('r') ? colNum(c.getAttribute('r')) : j;
        const t = c.getAttribute('t');
        const v = c.getElementsByTagName('v')[0];
        let val = '';
        if (t === 's') val = strings[+(v ? v.textContent : 0)] || '';
        else if (t === 'inlineStr') val = Array.from(c.getElementsByTagName('t')).map((x) => x.textContent).join('');
        else val = v ? v.textContent : '';
        out[ci] = val;
      });
      rows[ri] = Array.from(out, (x) => (x == null ? '' : x));
    });
    return Array.from(rows, (r) => r || []).filter((r) => r.some((c) => String(c).trim() !== ''));
  };
  V.readFile = async (file) => {
    const buf = await file.arrayBuffer();
    const name = file.name || '';
    if (/\.xls$/i.test(name)) throw new Error('舊版 Excel（.xls）讀不了：請在 Excel「另存新檔」成 .xlsx 或 CSV');
    const b = new Uint8Array(buf);
    if (b[0] === 0x50 && b[1] === 0x4b) return V.parseXLSX(buf); // zip（.xlsx）
    return V.parseCSV(decode(buf));
  };
  const IMP_TPL = {
    shifts: [['日期', '員工', '上班', '下班'], ['2026/12/14', '王小美', '10:30', '14:30'], ['2026/12/14', '林志豪', '16:30', '21:30']],
    days: [['日期', '營業額', '單數', '內用', '外帶', '外送'], ['2026/12/01', '48200', '232', '26000', '13500', '8700']],
    sales: [['日期', '品項', '數量', '金額'], ['2026/12/01', '紅燒牛肉麵', '35', '7000'], ['2026/12/01', '滷肉飯套餐', '28', '4200']],
    recipes: [['菜名', '食材', '用量', '售價'], ['紅燒牛肉麵', '牛腱', '0.12', '200'], ['紅燒牛肉麵', '拉麵條', '0.2', '']],
    counts: [['食材', '實盤'], ['牛腱', '6.5'], ['拉麵條', '22']],
  };
  V.impTpl = (kind) => `﻿${IMP_TPL[kind].map((r) => r.join(',')).join('\r\n')}\r\n`;
  const imp = { table: null, file: '', kind: '', date: '' };
  V.impModal = (st, D, kind) => {
    imp.table = null; imp.file = ''; imp.kind = kind || ''; imp.date = L.addDays(D.now.date, -1);
    const kinds = [['', '自動判斷'], ...L.IMP_ORDER.map((k) => [k, L.IMP[k].name])];
    return `<h2>匯入檔案</h2>
      <div class="drop" id="imp-drop"><p><b>把檔案拖進來</b>，或 <label class="btn sm">選檔案<input type="file" id="imp-file" accept=".xlsx,.csv,.tsv,.txt" hidden></label></p><p class="note">Excel（.xlsx）、CSV（UTF-8 或 Big5）。POS 匯出的報表直接放進來就可以。</p></div>
      <label class="field mt">或從 Excel 複製表格貼在這裡<textarea id="imp-paste" rows="3" placeholder="選取表格（含表頭）→ 複製 → 貼上"></textarea></label>
      <div class="filters mt" role="group" aria-label="資料種類">${kinds.map(([k, n]) => `<button data-act="impKind" data-v="${k}" aria-pressed="${imp.kind === k}">${n}</button>`).join('')}</div>
      <p class="note mt">範本：${L.IMP_ORDER.map((k) => `<button class="lnk" data-act="impTpl" data-v="${k}">${L.IMP[k].name}</button>`).join('・')}（第一列是表頭，欄位順序不拘）</p>
      <div id="imp-prev" class="mt"></div>
      <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="impSend" id="imp-go" disabled>匯入</button></div>`;
  };
  const impPreview = (st, D) => {
    const box = $('#imp-prev');
    const go = $('#imp-go');
    if (!box) return;
    if (!imp.table || !imp.table.length) { box.innerHTML = ''; if (go) go.disabled = true; return; }
    const R = L.impRead(st, imp.table, imp.kind || null);
    if (!R) {
      box.innerHTML = `<p class="warnbox">看不出是哪一種資料：第一列要有表頭，例如「日期、品項、數量」。可以先下載範本照著填，或在上面選資料種類。</p>`;
      if (go) go.disabled = true;
      imp.R = null;
      return;
    }
    const needDate = R.kind === 'sales' && R.map.date == null;
    const P = L.impRows(st, R.kind, R.raw, D.now, { date: imp.date });
    imp.R = R;
    const spec = L.IMP[R.kind];
    const fields = Object.keys(spec.cols).filter((f) => R.map[f] != null);
    const FN = { date: '日期', who: '員工', s: '上班', e: '下班', span: '時間', rev: '營業額', orders: '單數', dine: '內用', take: '外帶', deliv: '外送', item: '品項', qty: '數量', amt: '金額', dish: '菜名', ing: '食材', price: '售價' };
    const dates = [];
    for (let k = 0; k <= 14; k += 1) dates.push(L.addDays(D.now.date, -k));
    box.innerHTML = `<p><b>${esc(spec.name)}</b>${imp.file ? `・${esc(imp.file)}` : ''}・表頭在第 ${R.head + 1} 列</p>
      <p class="note">對到的欄位：${fields.map((f) => `${FN[f]}＝「${esc(R.cols[R.map[f]])}」`).join('、')}</p>
      ${needDate ? `<label class="field mt">這份報表是哪一天的<select id="imp-date">${dates.map((d) => `<option value="${d}" ${d === imp.date ? 'selected' : ''}>${L.dayLabel(d)}</option>`).join('')}</select></label>` : ''}
      <div class="kpis mt"><div class="kpi"><span class="l">可以匯入</span><span class="v">${P.rows.length} 列</span><span class="d">${P.rows.length ? esc(L.impSum(P)) : '沒有'}</span></div>
        <div class="kpi"><span class="l">看不懂</span><span class="v">${P.bad.length} 列</span><span class="d">${P.bad.length ? esc(`第 ${P.bad[0].line} 列：${P.bad[0].why}`) : '都看得懂'}</span></div>
        <div class="kpi"><span class="l">略過</span><span class="v">${P.skip.length} 列</span><span class="d">${P.skip.length ? esc(P.skip[0].why) : '沒有'}</span></div></div>
      ${P.unknown.length ? `<p class="warnbox mt">對不到的名字：${esc(P.unknown.slice(0, 8).join('、'))}。先到「${R.kind === 'shifts' ? '人員' : '庫存叫貨'}」新增，或改成系統裡的名字再匯入。</p>` : ''}
      ${P.add.length ? `<p class="note mt">菜單會新增：${esc(P.add.slice(0, 8).join('、'))}${P.add.length > 8 ? ` 等 ${P.add.length} 道` : ''}（之後到「菜單與配方」補配方）</p>` : ''}
      ${R.kind === 'counts' ? '<p class="note mt">匯入盤點＝做一次盤點：庫存改成表上的數字，用量照帳上算。</p>' : ''}
      ${R.kind === 'days' ? '<p class="note mt">已經有日結的日子會略過，不會蓋掉。</p>' : ''}
      ${R.kind === 'sales' ? '<p class="note mt">同一天同一道菜再匯一次會用新的數字（不會重複加）。</p>' : ''}
      <div class="scroll mt"><table><thead><tr><th>列</th>${fields.map((f) => `<th>${FN[f]}</th>`).join('')}<th>結果</th></tr></thead><tbody>${R.raw.slice(0, 8).map((x) => { const bad = P.bad.find((y) => y.line === x.line); const sk = P.skip.find((y) => y.line === x.line); return `<tr><td>${x.line}</td>${fields.map((f) => `<td>${esc(x[f])}</td>`).join('')}<td>${bad ? `<span class="chip red">${esc(bad.why)}</span>` : sk ? `<span class="chip">${esc(sk.why)}</span>` : '<span class="chip green">可以</span>'}</td></tr>`; }).join('')}</tbody></table></div>
      ${R.raw.length > 8 ? `<p class="note">只列前 8 列，共 ${R.raw.length} 列</p>` : ''}`;
    if (go) { go.disabled = !P.rows.length; go.textContent = P.rows.length ? `匯入 ${P.rows.length} 列` : '匯入'; }
  };
  const impTake = async (file, X) => {
    try {
      imp.table = await V.readFile(file);
      imp.file = file.name || '';
      if (imp.table.length > L.IMP_MAX + 10) { X.toast(`一次最多 ${L.IMP_MAX} 列，請分成幾個檔案`); imp.table = imp.table.slice(0, L.IMP_MAX + 10); }
      impPreview(X.st, X.D);
    } catch (e) { X.toast(e.message || '檔案讀不出來'); }
  };

  /* ================= 報表頁：每道菜銷售、匯入紀錄 ================= */
  V.dishSection = (st, D) => {
    const X = L.dishStats(st, D.now, 7);
    if (!X.days.length) {
      return `<section class="pn mt" id="dish"><h2>每道菜銷售<span class="r"><button class="btn sm" data-act="impOpen" data-v="sales">匯入</button></span></h2><p class="empty">還沒有每道菜的銷售。打烊後從 POS 匯出「商品銷售報表」（Excel 或 CSV），拖進這一頁就可以；有了之後能和盤點的實際用量比，看出份量和報廢。</p></section>`;
    }
    const max = Math.max(1, ...X.list.map((m) => m.qty));
    return `<section class="pn mt" id="dish"><h2>每道菜銷售<span class="r"><button class="lnk" ${whyAttr('dishAll', '')}>近 ${X.n} 天 ${X.all} 份</button></span></h2>
      <div class="rows">${X.list.filter((m) => m.qty > 0).map((m) => `<button class="row lnk" ${whyAttr('dish', m.id)}><span class="t">${esc(m.name)}</span><span class="bar"><i style="width:${((m.qty / max) * 100).toFixed(1)}%"></i></span><span class="v">${m.qty} 份<small>${pct(m.share)}${m.chg != null ? `・${m.chg >= 0 ? '↑' : '↓'}${pct(Math.abs(m.chg))}` : ''}</small></span></button>`).join('')}</div>
      <p class="note mt" data-nowhy>↑↓＝每天平均和前 7 天比。份數 × 配方＝照銷售算的食材用量，叫貨建議會拿來和盤點的實際用量對照。</p></section>`;
  };
  V.impSection = (st) => {
    const list = st.imports || [];
    return `<section class="pn mt" id="imports"><h2>匯入紀錄<span class="r"><button class="btn sm" data-act="impOpen">匯入檔案</button></span></h2>
      ${list.length ? `<div class="list">${list.slice(0, 8).map((x) => `<div class="li"><button class="m" ${whyAttr('imp', x.id)}><b>${esc(L.IMP[x.kind].name)}${x.file ? `・${esc(x.file)}` : ''}</b><p>${esc(x.sum)}・${x.undone ? '已復原' : `匯入 ${x.n} 列${x.skip ? `、略過 ${x.skip} 列` : ''}`}・${L.md(x.date)} ${hm(x.t)} ${nm(st, x.by)}</p></button>${x.undo && !x.undone ? `<button class="btn sm" data-act="impUndo" data-id="${x.id}">復原</button>` : ''}</div>`).join('')}</div>`
        : '<p class="empty" data-nowhy>可以匯入：班表、日結、每道菜銷售、配方、盤點。把 Excel 或 CSV 拖進任何一頁就會打開匯入。</p>'}</section>`;
  };

  /* ================= ③ 庫存頁：叫貨建議、菜單與配方 ================= */
  V.planSection = (st, D) => {
    const P = L.orderPlan(st, D.now);
    if (!P.length) return '';
    const sug = P.filter((p) => p.sug > 0);
    const per = (x, u) => (x == null ? '—' : `${r1(x * 100)} ${u}`);
    return `<section class="pn mt" id="plan"><h2>叫貨建議（照預估單量和實際用量）<span class="r">${sug.length ? `<button class="btn sm p" data-act="planOpen">照建議叫貨（${sug.length} 項）</button>` : '<span class="note">現在都夠</span>'}</span></h2>
      <p class="note" data-nowhy>建議量＝接下來幾天的預估單量 × 每單用量 ＋ 安全量 − 庫存 − 在途，再照老手的經驗調整。每 100 單用量：實際＝盤點算的，照銷售＝每道菜份數 × 配方。</p>
      <div class="scroll mt"><table class="plan"><thead data-nowhy><tr><th>食材</th><th class="n">每 100 單：實際</th><th class="n">照銷售</th><th class="n">差異</th><th class="n">可撐</th><th>老手經驗</th><th class="n">建議叫</th></tr></thead><tbody>${P.map((p) => `<tr>
        <td><b>${esc(p.name)}</b></td>
        <td class="n"><button class="lnk" ${whyAttr('plan', p.iid)}>${per(p.cnt && p.cnt.per, p.unit)}</button></td>
        <td class="n">${p.sal ? `<button class="lnk" ${whyAttr('plan', p.iid)}>${per(p.sal.per, p.unit)}</button>` : '<span class="note">沒配方</span>'}</td>
        <td class="n">${p.gap != null ? `<button class="lnk ${Math.abs(p.gap) > L.GAP_WARN ? 'dn' : ''}" ${whyAttr('planGap', p.iid)}>${p.gap >= 0 ? '+' : '−'}${pct(Math.abs(p.gap))}</button>` : '—'}</td>
        <td class="n">${p.left != null ? `<button class="lnk ${p.left < p.cover ? 'dn' : ''}" ${whyAttr('plan', p.iid)}>${r1(p.left)} 天</button>` : '—'}</td>
        <td><button class="lnk note" data-act="tipOpen" data-id="${p.iid}">${p.kBy === 'set' ? `${p.i.adj >= 0 ? '多' : '少'}叫 ${Math.abs(p.i.adj)}%` : p.kBy === 'hab' ? `習慣 ×${p.k.toFixed(2)}` : '記經驗'}${p.i.tip ? `・${esc(p.i.tip.slice(0, 12))}${p.i.tip.length > 12 ? '…' : ''}` : ''}</button></td>
        <td class="n"><button class="lnk" ${whyAttr('plan', p.iid)}>${p.sug ? `<b>${qty(p.sug, p.unit)}</b>` : '不用'}</button></td></tr>`).join('')}</tbody></table></div>
      <p class="note mt" data-nowhy>紅字的差異＝實際比照銷售算的多（或少）${pct(L.GAP_WARN)} 以上，看一下份量和報廢；紅字的可撐天數＝撐不到下次到貨。點「記經驗」把老手多叫／少叫的習慣記下來。</p></section>`;
  };
  V.planModal = (st, D) => {
    const P = L.orderPlan(st, D.now);
    const list = P.filter((p) => p.sug > 0);
    if (!list.length) return '<h2>照建議叫貨</h2><p class="note">庫存加在途都夠，現在不用叫。</p><div class="acts"><button class="btn p" data-act="close">關閉</button></div>';
    return `<h2>照建議叫貨<span class="r note">數量可以改，備註會跟著叫貨單</span></h2>
      <div class="scroll"><table><thead><tr><th>食材</th><th class="n">建議</th><th class="n">叫</th><th>備註</th></tr></thead><tbody>${list.map((p) => `<tr><td>${esc(p.name)}<br><span class="note">${esc(p.i.sup || '')}</span></td><td class="n">${qty(p.sug, p.unit)}</td><td class="n"><input type="number" inputmode="decimal" min="0" step="${p.step}" data-plan="${p.iid}" value="${p.sug}" aria-label="${esc(p.name)}要叫多少" style="width:90px"></td><td><input data-pnote="${p.iid}" maxlength="40" placeholder="${p.i.tip ? esc(p.i.tip.slice(0, 20)) : '例如：週末多叫'}" style="width:100%"></td></tr>`).join('')}</tbody></table></div>
      <p class="note mt">改過的數量會記成「老手的習慣」（實際叫的 ÷ 建議），3 次以上之後的建議會照這個比例調整。</p>
      <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="planSend">送出叫貨</button></div>`;
  };
  V.tipModal = (st, D, iid) => {
    const i = st.ing.find((x) => x.id === iid);
    if (!i) return '';
    const hab = L.habitOf(i);
    return `<h2>叫貨經驗：${esc(i.name)}</h2>
      <p class="note">把老手「這項要多叫一點」的經驗記下來，之後的叫貨建議都會照這個調整。${hab ? `目前照過去 ${i.hab.length} 次叫貨的習慣是建議的 ${hab.toFixed(2)} 倍。` : ''}</p>
      <label class="field">固定多叫／少叫幾 %（空白＝照過去的習慣）<input id="tp-adj" type="number" inputmode="numeric" min="-50" max="100" value="${i.adj != null ? i.adj : ''}" placeholder="例如 10 或 -10"></label>
      <label class="field">為什麼（給接手的人看）<input id="tp-tip" maxlength="60" value="${esc(i.tip || '')}" placeholder="例如：週五、週六前多叫，假日賣比較多"></label>
      <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="tipSend" data-id="${i.id}">儲存</button></div>`;
  };
  V.menuSection = (st, D) => {
    const menu = L.menuOf(st);
    const X = L.dishStats(st, D.now, 7);
    const ing = (iid) => st.ing.find((x) => x.id === iid);
    return `<section class="pn mt" id="menu"><h2>菜單與配方<span class="r">${D.mgr ? '<button class="btn sm" data-act="menuOpen">新增菜色</button><button class="btn sm" data-act="impOpen" data-v="recipes">匯入配方</button>' : ''}</span></h2>
      ${menu.length ? `<div class="scroll"><table><thead data-nowhy><tr><th>菜名</th><th class="n">售價</th><th>一份用的食材</th><th class="n">近 7 天</th>${D.mgr ? '<th></th>' : ''}</tr></thead><tbody>${menu.map((m) => { const s = X.list.find((y) => y.id === m.id); const rec = Object.entries(m.rec || {}); return `<tr><td><b data-nowhy>${esc(m.name)}</b>${st.hq && !m.own ? ' <span class="chip">總部</span>' : ''}</td><td class="n" data-nowhy>${money(m.price || 0)}</td><td data-nowhy>${rec.length ? rec.map(([iid, q]) => { const i = ing(iid); return i ? `${esc(i.name)} ${q}${esc(i.unit)}` : ''; }).filter(Boolean).join('、') : '<span class="chip amber">還沒有配方</span>'}</td><td class="n">${s && s.qty ? `<button class="lnk" ${whyAttr('dish', m.id)}>${s.qty} 份</button>` : '—'}</td>${D.mgr ? `<td><button class="btn sm" data-act="menuOpen" data-id="${m.id}">${rec.length ? '改' : '填配方'}</button></td>` : ''}</tr>`; }).join('')}</tbody></table></div>`
        : '<p class="empty" data-nowhy>還沒有菜單。新增菜色、填一份用多少食材，叫貨建議就能照每道菜的銷售算。</p>'}</section>`;
  };
  V.menuModal = (st, D, id) => {
    const m = id ? L.menuOf(st).find((x) => x.id === id) : null;
    const hqDish = !!(m && st.hq && !m.own);
    const rec = Object.entries((m && m.rec) || {});
    const line = (iid, q) => `<div class="recl"><select data-reci aria-label="食材">${['', ...st.ing.map((i) => i.id)].map((x) => { const i = st.ing.find((y) => y.id === x); return `<option value="${x}" ${x === iid ? 'selected' : ''}>${i ? `${esc(i.name)}（${esc(i.unit)}）` : '選食材'}</option>`; }).join('')}</select><input type="number" inputmode="decimal" min="0" step="0.001" data-recq value="${q == null ? '' : q}" placeholder="用量" aria-label="用量"></div>`;
    return `<h2>${m ? `菜色：${esc(m.name)}` : '新增菜色'}</h2>
      ${hqDish ? '<p class="note">總部的菜：名字和售價照總部，門市可以填配方。</p>' : `<div class="two"><label class="field">菜名<input id="mn-name" maxlength="24" value="${m ? esc(m.name) : ''}" placeholder="例如：紅燒牛肉麵"></label><label class="field">售價<input id="mn-price" type="number" inputmode="numeric" min="0" value="${m ? m.price : ''}" placeholder="例如 200"></label></div>`}
      <h3 class="mt" style="font-size:15px">一份用多少（單位和食材一樣，例如牛腱 0.12 kg＝120 克）</h3>
      <div id="mn-rec">${rec.map(([iid, q]) => line(iid, q)).join('')}${line('', null)}${line('', null)}</div>
      <p class="mt"><button class="lnk" data-act="recAdd">＋ 再加一項</button></p>
      <div class="acts">${m && !hqDish ? `<button class="btn" data-act="menuDel" data-id="${m.id}">刪除</button>` : ''}<button class="btn" data-act="close">取消</button><button class="btn p" data-act="menuSend" data-id="${m ? m.id : ''}">儲存</button></div>`;
  };

  /* ================= ④ 說的或打字盤點（盤點對話框上面） ================= */
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  V.sayBlock = () => `<div class="say"><label class="field">用說的或打字（例如：牛腱三點五公斤、拉麵條二十、雞腿八十支）<textarea id="ct-say" rows="2" placeholder="說完或打完按「帶入」，會填到下面的表"></textarea></label>
    <div class="bt">${SR ? '<button class="btn sm" data-act="sayMic" id="say-mic">🎤 用說的</button>' : ''}<button class="btn sm" data-act="sayFill">帶入</button></div><p class="note" id="say-out" aria-live="polite"></p></div>`;
  let rec = null;
  const sayFill = (st, X) => {
    const t = $('#ct-say');
    if (!t || !t.value.trim()) { X.toast('先說或打要盤點的數量'); return; }
    const P = L.parseCount(t.value, st.ing);
    Object.entries(P.vals).forEach(([iid, v]) => { const el = document.querySelector(`#modal [data-count="${iid}"]`); if (el) { el.value = v; el.classList.add('flash'); } });
    const out = $('#say-out');
    if (out) out.textContent = `帶入 ${P.hits.length} 項：${P.hits.map(([iid]) => { const i = st.ing.find((x) => x.id === iid); return `${i.name} ${P.vals[iid]}${i.unit}`; }).join('、') || '沒有'}${P.miss.length ? `；聽不懂：${P.miss.join('、')}` : ''}`;
  };

  /* ================= ⑤ 行銷（建議頁） ================= */
  V.mktSection = (st, D) => {
    const recs = L.mktRecs(st, D.now);
    const camps = st.camps || [];
    const lib = (ch) => L.MKT.filter((x) => x.ch === ch).map((x) => `<div class="li"><div class="m"><b>${esc(x.name)}</b><p>${esc(x.how.join('；'))}</p><p class="note">花費：${esc(x.cost)}・看：${esc(x.kpi)}</p></div><button class="btn sm" data-act="campOpen" data-id="${x.id}">開始</button></div>`).join('');
    return `<section class="pn mt" id="mkt"><h2>行銷<span class="r"><button class="btn sm" data-act="campOpen">記錄活動</button></span></h2>
      <h3 style="font-size:15px">照店裡的資料推薦</h3>
      ${recs.length ? `${recs[0].warn ? `<button class="warnbox lnk" ${whyAttr('mktRec', recs[0].id)}>${esc(recs[0].warn)}</button>` : ''}<div class="list">${recs.map((x) => `<div class="li"><button class="m" ${whyAttr('mktRec', x.id)}><b>${esc(x.title)}</b><p>${esc(x.why[0])}</p></button><button class="btn sm" data-act="campOpen" data-id="${x.mk}">開始</button></div>`).join('')}</div>` : '<p class="empty" data-nowhy>資料還不夠（要 2 週以上的日結），或推薦的活動都在進行中。</p>'}
      <h3 class="mt" style="font-size:15px">活動成效</h3>
      ${camps.length ? `<div class="list">${camps.slice(0, 8).map((cp) => { const E = L.campEffect(st, cp, D.now); return `<div class="li"><button class="m" ${whyAttr('camp', cp.id)}><b>${esc(cp.name)}</b><p>${L.md(cp.from)}–${cp.to ? L.md(cp.to) : '進行中'}・${E.n ? `單數 ${E.lift >= 0 ? '+' : ''}${pct(E.liftPct, 1)}、營收 ${E.revLift >= 0 ? '+' : '−'}${money(Math.abs(E.revLift))}${cp.cost ? `・花 ${money(cp.cost)}` : ''}` : '還沒有日結可以比'}</p></button>${E.running && !cp.to ? `<button class="btn sm" data-act="campEnd" data-id="${cp.id}">結束</button>` : ''}</div>`; }).join('')}</div>`
        : '<p class="empty" data-nowhy>還沒有活動紀錄。開始一個活動，系統會拿活動期間和開始前 4 週的同一個星期幾比，看單數和營收有沒有變多。</p>'}
      <details class="mt" data-nowhy><summary>策略庫（線上 ${L.MKT.filter((x) => x.ch === 'online').length}・線下 ${L.MKT.filter((x) => x.ch === 'offline').length}）</summary>
        <h3 class="mt" style="font-size:15px">線上</h3><div class="list">${lib('online')}</div>
        <h3 class="mt" style="font-size:15px">線下</h3><div class="list">${lib('offline')}</div></details></section>`;
  };
  V.campModal = (st, D, mk) => {
    const opts = [];
    for (let k = -30; k <= 14; k += 1) opts.push(L.addDays(D.now.date, k));
    return `<h2>記錄行銷活動</h2>
      <label class="field">策略<select id="cp-mk"><option value="">自訂（下面填名稱）</option>${L.MKT.map((x) => `<option value="${x.id}" ${x.id === mk ? 'selected' : ''}>${x.ch === 'online' ? '線上' : '線下'}・${esc(x.name)}</option>`).join('')}</select></label>
      <label class="field">名稱（選填，沒填用策略名稱）<input id="cp-name" maxlength="30" placeholder="例如：12 月 IG 廣告"></label>
      <div class="two"><label class="field">開始<select id="cp-from">${opts.map((d) => `<option value="${d}" ${d === D.now.date ? 'selected' : ''}>${L.dayLabel(d)}</option>`).join('')}</select></label>
        <label class="field">結束（選填）<select id="cp-to"><option value="">還沒決定</option>${opts.concat(Array.from({ length: 30 }, (_, k) => L.addDays(D.now.date, 15 + k))).map((d) => `<option value="${d}">${L.dayLabel(d)}</option>`).join('')}</select></label></div>
      <div class="two"><label class="field">花費（元，沒花錢填 0）<input id="cp-cost" type="number" inputmode="numeric" min="0" value="0"></label>
        <label class="field chk"><input type="checkbox" id="cp-exp" checked> 同時記到支出（行銷廣告）</label></div>
      <label class="field">備註<input id="cp-note" maxlength="60" placeholder="例如：附近 2 公里、午晚餐時段"></label>
      <p class="note mt">成效：活動期間每天和開始前 4 週的同一個星期幾比單數和營收；天氣、節日也會影響，看趨勢就好。</p>
      <div class="acts"><button class="btn" data-act="close">取消</button><button class="btn p" data-act="campSend">開始記錄</button></div>`;
  };

  /* ================= 動作 ================= */
  const download = (name, text) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  };
  V.acts = {
    svSendOpen: (d, b, X) => X.m(V.svSendModal(X.st, X.D)),
    svSend: (d, b, X) => X.run('surveySend', { mon: d.id, due: $('#sv-due').value }),
    svFillOpen: (d, b, X) => X.m(V.svModal(X.st, X.D, d.id || L.svMon(X.D.now), d.sid || null)),
    svFillSend: (d, b, X) => {
      const max = $('#sv-max').value;
      X.run('surveyFill', { mon: d.id, sid: d.sid, d: svRead(), max: max === '' ? 0 : +max, note: $('#sv-note').value });
    },
    svRemind: (d, b, X) => X.run('surveyRemind', { mon: d.id }),
    svRun: (d, b, X) => { if (!X.D.v.shifts.some((x) => x.w === 1) || X.sure('照問卷重新排下週的班？下週現在的草稿會換掉。')) X.run('surveyRun', { mon: d.id }).then((ok) => { if (ok) { ui.week = 1; X.go('schedule'); } }); },
    svWeek: (d, b, X) => { ui.week = 1; X.close(); X.go('schedule'); },
    svCopy: (d, b, X) => { const t = d.v; (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => X.toast('已複製問卷連結，貼到 LINE 群組就可以')).catch(() => window.prompt('複製這個連結', t)); },
    impOpen: (d, b, X) => X.m(V.impModal(X.st, X.D, d.v || '')),
    impKind: (d, b, X) => { imp.kind = d.v; document.querySelectorAll('#modal [data-act="impKind"]').forEach((el) => el.setAttribute('aria-pressed', String(el.dataset.v === d.v))); impPreview(X.st, X.D); },
    impTpl: (d) => download(`restaurant-template-${d.v}.csv`, V.impTpl(d.v)), // 檔名用英文：有些瀏覽器下載 blob 時中文檔名會變成沒有副檔名的 download
    impSend: (d, b, X) => {
      if (!imp.R) return;
      X.run('importData', { kind: imp.R.kind, rows: imp.R.raw, file: imp.file, date: imp.date });
    },
    impUndo: (d, b, X) => { if (X.sure('復原這次匯入？匯入的資料會拿掉。')) X.run('importUndo', { id: d.id }); },
    planOpen: (d, b, X) => X.m(V.planModal(X.st, X.D)),
    planSend: (d, b, X) => {
      const items = Array.from(document.querySelectorAll('#modal [data-plan]')).map((el) => ({ iid: el.dataset.plan, qty: +el.value, note: ($(`#modal [data-pnote="${el.dataset.plan}"]`) || { value: '' }).value }));
      X.run('orderPlan', { items });
    },
    tipOpen: (d, b, X) => X.m(V.tipModal(X.st, X.D, d.id)),
    tipSend: (d, b, X) => X.run('ingTip', { iid: d.id, adj: $('#tp-adj').value, tip: $('#tp-tip').value }),
    menuOpen: (d, b, X) => X.m(V.menuModal(X.st, X.D, d.id || null)),
    menuGo: (d, b, X) => { X.close(); X.go('stock'); setTimeout(() => { const el = document.getElementById('menu'); if (el) el.scrollIntoView({ block: 'start' }); }, 80); },
    recAdd: () => { const box = $('#mn-rec'); const last = box && box.lastElementChild; if (last) { const c = last.cloneNode(true); c.querySelector('select').value = ''; c.querySelector('input').value = ''; box.appendChild(c); } },
    menuSend: (d, b, X) => {
      const rec = Array.from(document.querySelectorAll('#mn-rec .recl')).map((el) => [el.querySelector('[data-reci]').value, el.querySelector('[data-recq]').value]).filter(([iid, q]) => iid && q !== '');
      X.run('menuSave', { id: d.id || null, name: ($('#mn-name') || { value: '' }).value, price: ($('#mn-price') || { value: '' }).value, rec });
    },
    menuDel: (d, b, X) => { if (X.sure('刪除這道菜？過去的銷售紀錄會保留。')) X.run('menuRemove', { id: d.id }); },
    sayMic: (d, b, X) => {
      if (!SR) return;
      if (rec) { rec.stop(); return; }
      rec = new SR();
      rec.lang = 'zh-TW';
      rec.interimResults = false;
      rec.continuous = true;
      const t = $('#ct-say');
      b.textContent = '■ 停止';
      rec.onresult = (e) => { const s = Array.from(e.results).slice(e.resultIndex).map((r) => r[0].transcript).join('、'); if (t) t.value = `${t.value ? `${t.value}、` : ''}${s}`; };
      rec.onerror = (e) => X.toast(e.error === 'not-allowed' ? '要允許使用麥克風才能用說的' : '沒聽清楚，再說一次或用打字');
      rec.onend = () => { rec = null; const m = $('#say-mic'); if (m) m.textContent = '🎤 用說的'; if (t && t.value.trim()) sayFill(X.st, X); };
      try { rec.start(); } catch (e) { rec = null; X.toast('這個瀏覽器不能用說的，請用打字'); }
    },
    sayFill: (d, b, X) => sayFill(X.st, X),
    campOpen: (d, b, X) => X.m(V.campModal(X.st, X.D, d.id || '')),
    campSend: (d, b, X) => X.run('campStart', { mk: $('#cp-mk').value, name: $('#cp-name').value, from: $('#cp-from').value, to: $('#cp-to').value || null, cost: $('#cp-cost').value || 0, exp: $('#cp-exp').checked, note: $('#cp-note').value }),
    campEnd: (d, b, X) => { if (X.sure('結束這個活動？成效算到昨天。')) X.run('campEnd', { id: d.id }); },
  };
  // 下拉選單、檔案、貼上
  V.onChange = (t, X) => {
    if (t.matches('[data-svd]')) { const sp = t.closest('.svd').querySelector('.svc'); if (sp) sp.hidden = t.value !== 'custom'; return true; }
    if (t.id === 'imp-file' && t.files && t.files[0]) { impTake(t.files[0], X); return true; }
    if (t.id === 'imp-date') { imp.date = t.value; impPreview(X.st, X.D); return true; }
    return false;
  };
  V.onInput = (t, X) => {
    if (t.id !== 'imp-paste') return false;
    imp.table = t.value.trim() ? V.parseCSV(t.value) : null;
    imp.file = '';
    impPreview(X.st, X.D);
    return true;
  };
  // 把檔案拖進任何一頁：店長以上打開匯入
  V.dropInit = (X) => {
    let n = 0;
    const ok = (e) => X.D && X.D.mgr && e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
    document.addEventListener('dragenter', (e) => { if (!ok(e)) return; n += 1; document.body.classList.add('dragging'); });
    document.addEventListener('dragleave', () => { n = Math.max(0, n - 1); if (!n) document.body.classList.remove('dragging'); });
    document.addEventListener('dragover', (e) => { if (ok(e)) e.preventDefault(); });
    document.addEventListener('drop', (e) => {
      if (!ok(e)) return;
      e.preventDefault();
      n = 0;
      document.body.classList.remove('dragging');
      const f = e.dataTransfer.files && e.dataTransfer.files[0];
      if (!f) return;
      if (!$('#imp-drop')) X.m(V.impModal(X.st, X.D, ''));
      impTake(f, X);
    });
  };
}());
