/* 法規與申報（瀏覽器和伺服器共用）
   一、紀錄保存：出勤紀錄（打卡、請假）保存 5 年（勞基法第 30 條第 5 項；施行細則第 21 條）。
       系統裡的打卡平常只放最近 L.KEEP_DAYS 天（畫面用）；更舊的整理成每人每月一份（st.attArc、st.lvArc）留 5 年，
       員工可以下載自己的出勤紀錄（勞基法第 30 條第 6 項：勞工申請時雇主不得拒絕）。
   二、食品衛生紀錄：冷藏、冷凍溫度要作成紀錄（食品良好衛生規範準則附件一第三點），進貨來源和衛生管理紀錄保存 5 年（同準則第 11 條）。
   三、員工的法定資料：出生日期（童工、未成年）、健康檢查、衛生教育訓練、加保日、技術士證。
   四、工資清冊與薪資單（勞基法第 23 條、施行細則第 14-1 條），依打卡算，關帳後保存 5 年。
   五、菜單標示：豬肉、牛肉原產地；基因改造黃豆、玉米。
   六、各機關的義務總表（L.LAW），在「法規」頁。 */
(function (root) {
  const OS = root.OS;
  const L = OS.live;

  L.REC_YEARS = 5;
  const ymOf = (date) => date.slice(0, 7);
  const ddOf = (date) => +date.slice(8, 10);
  const pad = (n) => String(n).padStart(2, '0');
  const utc = (d) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
  L.daysBetween = (a, b) => Math.round((utc(b) - utc(a)) / 864e5);

  // 打卡移到每月的出勤紀錄：[日, 上班分鐘, 下班分鐘或 null, 店長補登 1／0]；請假：[日, 假別, 時數, 狀態]
  // 沒網路時打卡、連上網路才補傳的（live.js）：1 上班、2 下班、3 都是
  L.offOf = (x) => (x.offIn ? 1 : 0) + (x.offOut ? 2 : 0);
  L.offTxt = (off) => (off ? `${['', '上班', '下班', '上下班'][off]}離線補傳` : '');
  L.recArchive = (st, cut, lcut) => {
    const old = st.att.filter((x) => x.date < cut);
    if (old.length) {
      st.attArc = st.attArc || {};
      old.forEach((x) => {
        const p = (st.attArc[x.sid] = st.attArc[x.sid] || {});
        const off = L.offOf(x);
        (p[ymOf(x.date)] = p[ymOf(x.date)] || []).push([ddOf(x.date), x.in, x.out == null ? null : x.out, x.fixedBy ? 1 : 0, ...(x.nb || off ? [x.nb ? 1 : 0] : []), ...(off ? [off] : [])]);
      });
    }
    const lold = (st.leaves || []).filter((x) => x.date < lcut);
    if (lold.length) {
      st.lvArc = st.lvArc || {};
      lold.forEach((x) => {
        const p = (st.lvArc[x.sid] = st.lvArc[x.sid] || {});
        (p[ymOf(x.date)] = p[ymOf(x.date)] || []).push([ddOf(x.date), x.kind || '', x.h || 0, x.st]);
      });
    }
  };
  // 進貨紀錄（食品來源）：[日, 食材代號, 名稱, 單位, 叫貨數量, 到貨數量, 金額, 供應商, 狀態]
  L.posArchive = (st, cut) => {
    const old = st.pos.filter((x) => x.date < cut);
    if (!old.length) return;
    st.posArc = st.posArc || {};
    old.forEach((x) => {
      const i = st.ing.find((g) => g.id === x.iid) || {};
      (st.posArc[ymOf(x.date)] = st.posArc[ymOf(x.date)] || []).push([ddOf(x.date), x.iid, i.name || x.iid, i.unit || '', x.qty, x.got == null ? null : x.got, x.cost || 0, x.sup || '', x.st]);
    });
  };
  // 每天的衛生檢查（任務打勾）和溫度：[打勾幾項, [時間, 誰, 冷藏, 冷凍], …]
  L.hygArchive = (st, cut) => {
    Object.keys(st.done || {}).forEach((date) => {
      if (date >= cut) return;
      const day = st.done[date] || {};
      st.hygArc = st.hygArc || {};
      const m = (st.hygArc[ymOf(date)] = st.hygArc[ymOf(date)] || {});
      m[ddOf(date)] = [Object.keys(day).length, ...Object.values(day).filter((x) => x && x.c != null).map((x) => [x.at, x.by, x.c, x.f == null ? null : x.f])];
    });
  };
  // 超過 5 年的月份才刪
  L.recPrune = (st, now) => {
    const keep = ymOf(L.addMonths(now.date, -12 * L.REC_YEARS));
    ['attArc', 'lvArc', 'payArc', 'posArc', 'hygArc'].forEach((k) => {
      const o = st[k];
      if (!o) return;
      if (k === 'attArc' || k === 'lvArc') { Object.values(o).forEach((p) => Object.keys(p).forEach((ym) => { if (ym < keep) delete p[ym]; })); return; }
      Object.keys(o).forEach((ym) => { if (ym < keep) delete o[ym]; });
    });
    if (st.train) st.train = st.train.filter((x) => x.date >= `${keep}-01`);
  };
  /* 每月紀錄分開存（伺服器）：5 年的每月紀錄全放在一家店那一筆資料裡，每次存檔、同步都要整份讀寫，越久越慢，
     最後會超過資料大小上限（存不進去）。伺服器把 L.ARC_HOT 個月以前的月份搬到另外的地方（restaurant-api 的 arcMove），
     主資料只留最近的；要下載舊月份時再讀回來合併（GET /arc → L.arcPut）。下面是兩邊共用的月份工具。
     月份包（一個月的每月紀錄）：{ attArc: {員工: 列}, lvArc: {員工: 列}, payArc: 工資清冊, posArc: 列, hygArc: {日: 值} } */
  L.ARC_KEYS = ['attArc', 'lvArc', 'payArc', 'posArc', 'hygArc'];
  L.ARC_HOT = 14; // 最近 14 個月留在主資料（工資清冊、自己的出勤紀錄選單是最近 12 個月，多留 2 個月）
  L.arcHotFrom = (date) => ymOf(L.addMonths(date, -L.ARC_HOT));
  L.arcKeepFrom = (date) => ymOf(L.addMonths(date, -12 * L.REC_YEARS));
  const PER = { attArc: 1, lvArc: 1 }; // 先分員工、再分月份的
  const jcopy = (x) => JSON.parse(JSON.stringify(x));
  // 主資料裡有哪些月份
  L.arcMonths = (st) => {
    const s = new Set();
    L.ARC_KEYS.forEach((k) => {
      const o = st[k];
      if (!o) return;
      if (PER[k]) Object.values(o).forEach((p) => Object.keys(p || {}).forEach((ym) => s.add(ym)));
      else Object.keys(o).forEach((ym) => s.add(ym));
    });
    return [...s].filter((ym) => /^\d{4}-\d{2}$/.test(ym)).sort();
  };
  // 拿出這些月份的月份包（複製，不改 st）：{ ym: 月份包 }
  L.arcPick = (st, yms) => {
    const out = {};
    yms.forEach((ym) => {
      const pk = {};
      L.ARC_KEYS.forEach((k) => {
        const o = st[k];
        if (!o) return;
        if (PER[k]) {
          const m = {};
          Object.entries(o).forEach(([sid, p]) => { if (p && p[ym]) m[sid] = jcopy(p[ym]); });
          if (Object.keys(m).length) pk[k] = m;
        } else if (o[ym] != null) pk[k] = jcopy(o[ym]);
      });
      out[ym] = pk;
    });
    return out;
  };
  // 從 st 拿掉這些月份
  L.arcDrop = (st, yms) => {
    const set = new Set(yms);
    L.ARC_KEYS.forEach((k) => {
      const o = st[k];
      if (!o) return;
      if (PER[k]) Object.keys(o).forEach((sid) => { Object.keys(o[sid] || {}).forEach((ym) => { if (set.has(ym)) delete o[sid][ym]; }); if (!Object.keys(o[sid] || {}).length) delete o[sid]; });
      else Object.keys(o).forEach((ym) => { if (set.has(ym)) delete o[ym]; });
    });
  };
  // 合併兩份同一個月的資料（重複合併也不會多出來）：
  // 列（打卡、請假、進貨）照「一樣的列各有幾筆」取比較多的那份——同一天兩張一模一樣的進貨單是兩筆，不能併成一筆；
  // 同一份資料合併兩次不會變兩倍。工資清冊留比較新關帳的那份；同一天的溫度留筆數多的
  const rowsUnion = (a, b) => {
    const n = new Map();
    (a || []).forEach((r) => { const j = JSON.stringify(r); n.set(j, (n.get(j) || 0) + 1); });
    const out = (a || []).slice();
    (b || []).forEach((r) => { const j = JSON.stringify(r); const left = n.get(j) || 0; if (left > 0) n.set(j, left - 1); else out.push(r); });
    return out;
  };
  const payNewer = (a, b) => { if (!a) return b; if (!b) return a; const t = (x) => `${x.at || ''}|${String(x.t || 0).padStart(5, '0')}`; return t(b) > t(a) ? b : a; };
  const hygUnion = (a, b) => { const out = { ...(a || {}) }; Object.entries(b || {}).forEach(([d, v]) => { if (!out[d] || (Array.isArray(v) && v.length > out[d].length)) out[d] = v; }); return out; };
  L.arcMergePk = (dst, src) => {
    if (!src) return dst;
    ['attArc', 'lvArc'].forEach((k) => { if (!src[k]) return; dst[k] = dst[k] || {}; Object.entries(src[k]).forEach(([sid, rows]) => { dst[k][sid] = rowsUnion(dst[k][sid], rows); }); });
    if (src.posArc) dst.posArc = rowsUnion(dst.posArc, src.posArc);
    if (src.payArc) dst.payArc = payNewer(dst.payArc, src.payArc);
    if (src.hygArc) dst.hygArc = hygUnion(dst.hygArc, src.hygArc);
    return dst;
  };
  // 這個月份包裡有誰的紀錄（打卡、請假、薪資單）：員工只看得到有自己紀錄的舊月份
  L.arcSids = (pk) => [...new Set([...Object.keys((pk && pk.attArc) || {}), ...Object.keys((pk && pk.lvArc) || {}), ...((pk && pk.payArc && pk.payArc.rows) || []).map((r) => r.sid)])].filter(Boolean).sort();
  // 把一個月的月份包合併回 st（下載舊月份、看更早的薪資單之前）
  L.arcPut = (st, ym, pk) => {
    if (!pk) return;
    const cur = L.arcPick(st, [ym])[ym];
    L.arcMergePk(cur, pk);
    if (cur.attArc || cur.lvArc) ['attArc', 'lvArc'].forEach((k) => { if (!cur[k]) return; st[k] = st[k] || {}; Object.entries(cur[k]).forEach(([sid, rows]) => { st[k][sid] = st[k][sid] || {}; st[k][sid][ym] = rows; }); });
    ['payArc', 'posArc', 'hygArc'].forEach((k) => { if (cur[k] != null) { st[k] = st[k] || {}; st[k][ym] = cur[k]; } });
  };
  const csvQ = (v) => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const csv = (rows) => `\ufeff${rows.map((r) => r.map(csvQ).join(',')).join('\n')}\n`;
  L.csv = csv;

  /* 一個人某段日期的出勤紀錄（舊的從每月紀錄、近的從打卡），照日期排好：
     { date, in, out, h（有薪工時）, fixed, leave: { kind, h, st } } */
  L.attRows = (st, sid, from, to) => {
    const rows = [];
    const arc = (st.attArc || {})[sid] || {};
    Object.keys(arc).forEach((ym) => arc[ym].forEach(([d, i, o, f, nb, off]) => {
      const date = `${ym}-${pad(d)}`;
      if (date >= from && date <= to) rows.push({ date, in: i, out: o, fixed: !!f, nb: !!nb, off: off || 0 });
    }));
    st.att.filter((x) => x.sid === sid && x.date >= from && x.date <= to).forEach((x) => rows.push({ date: x.date, in: x.in, out: x.out, fixed: !!x.fixedBy, nb: !!x.nb, off: L.offOf(x) }));
    const lv = [];
    const larc = (st.lvArc || {})[sid] || {};
    Object.keys(larc).forEach((ym) => larc[ym].forEach(([d, k, h, s]) => { const date = `${ym}-${pad(d)}`; if (date >= from && date <= to) lv.push({ date, kind: k, h, st: s }); }));
    (st.leaves || []).filter((x) => x.sid === sid && x.date >= from && x.date <= to).forEach((x) => lv.push({ date: x.date, kind: x.kind || '', h: x.h || 0, st: x.st }));
    rows.forEach((r) => { r.h = r.out == null ? 0 : r.nb ? (r.out - r.in) / 60 : OS.workH({ s: r.in, e: r.out }); });
    lv.filter((l) => l.st === 'ok').forEach((l) => rows.push({ date: l.date, leave: { kind: l.kind, h: l.h, st: l.st } }));
    const key = (r) => `${r.date}${r.leave ? '9999' : String(r.in).padStart(4, '0')}`;
    return rows.sort((a, b) => key(a).localeCompare(key(b)));
  };
  // 有紀錄的最早月份（下載選單用）
  L.attFirst = (st, sid) => {
    const ms = Object.keys(((st.attArc || {})[sid]) || {}).concat(st.att.filter((x) => x.sid === sid).map((x) => ymOf(x.date)));
    return ms.length ? ms.sort()[0] : null;
  };
  // 出勤紀錄 CSV：日期、上班、下班（到分鐘）、有薪工時、請假、備註
  L.attCsv = (st, sid, from, to) => {
    const s = st.staff.find((x) => x.id === sid);
    const q = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    const lines = [['姓名', '日期', '星期', '上班', '下班', '有薪工時', '請假', '備註'].join(',')];
    L.attRows(st, sid, from, to).forEach((r) => {
      const wd = OS.WEEK[L.dowOf(r.date)];
      if (r.leave) lines.push([s ? s.name : sid, r.date, wd, '', '', '', `${L.lvName ? L.lvName(r.leave) : '請假'} ${r.leave.h || ''} 小時`.trim(), ''].map(q).join(','));
      else lines.push([s ? s.name : sid, r.date, wd, OS.hm(r.in), r.out == null ? '' : OS.hm(r.out), r.h.toFixed(2), '', [r.fixed ? '店長補登' : (r.out == null ? '沒有打下班卡' : ''), r.nb ? '沒休到（休息時間算工時）' : '', L.offTxt(r.off)].filter(Boolean).join('；')].map(q).join(','));
    });
    return `﻿${lines.join('\n')}\n`;
  };

  /* ================= 二、食品衛生紀錄 ================= */
  // 法規：冷藏設備 7°C 以下、冷凍 -18°C 以下（食品良好衛生規範準則附件一第三點）；店內自訂冷藏 5°C 是內控標準
  L.T_COLD = 7;
  L.T_FROZE = -18;
  L.T_COLD_IN = 5;
  L.isTempTask = (t) => !!t && (!!t.temp || /溫度/.test(t.title || ''));
  L.tempBad = (c, f) => [c != null && c > L.T_COLD ? `冷藏 ${c}°C 超過 ${L.T_COLD}°C` : '', f != null && f > L.T_FROZE ? `冷凍 ${f}°C 高於 ${L.T_FROZE}°C` : ''].filter(Boolean);
  // 溫度紀錄（舊的從每月紀錄、近的從任務打勾）：{ date, at, by, c, f, task }
  L.tempRows = (st, from, to) => {
    const rows = [];
    Object.keys(st.hygArc || {}).forEach((ym) => Object.entries(st.hygArc[ym]).forEach(([d, v]) => {
      const date = `${ym}-${pad(d)}`;
      if (date >= from && date <= to) v.slice(1).forEach(([at, by, c, f]) => rows.push({ date, at, by, c, f, task: '' }));
    }));
    Object.keys(st.done || {}).forEach((date) => {
      if (date < from || date > to) return;
      Object.entries(st.done[date]).forEach(([tid, x]) => {
        if (x && x.c != null) { const t = st.tasks.find((y) => y.id === tid); rows.push({ date, at: x.at, by: x.by, c: x.c, f: x.f, task: t ? t.title : '' }); }
      });
    });
    return rows.sort((a, b) => (a.date + pad(a.at)).localeCompare(b.date + pad(b.at)) || a.at - b.at);
  };
  L.tempCsv = (st, from, to) => {
    const nm = (id) => { const s = st.staff.find((x) => x.id === id); return s ? s.name : id; };
    return csv([['日期', '時間', '冷藏（°C）', '冷凍（°C）', '記錄人', '項目', '結果'],
      ...L.tempRows(st, from, to).map((r) => [r.date, OS.hm(r.at), r.c, r.f, nm(r.by), r.task, L.tempBad(r.c, r.f).join('；') || '符合'])]);
  };
  // 進貨紀錄（近的從叫貨單、舊的從每月紀錄）
  L.posRows = (st, from, to) => {
    const rows = [];
    Object.keys(st.posArc || {}).forEach((ym) => st.posArc[ym].forEach(([d, iid, name, unit, qty, got, cost, sup, s]) => {
      const date = `${ym}-${pad(d)}`;
      if (date >= from && date <= to) rows.push({ date, iid, name, unit, qty, got, cost, sup, st: s });
    }));
    st.pos.filter((x) => x.date >= from && x.date <= to).forEach((x) => {
      const i = st.ing.find((g) => g.id === x.iid) || {};
      rows.push({ date: x.date, iid: x.iid, name: i.name || x.iid, unit: i.unit || '', qty: x.qty, got: x.got == null ? null : x.got, cost: x.cost || 0, sup: x.sup || '', st: x.st });
    });
    return rows.sort((a, b) => a.date.localeCompare(b.date));
  };
  const PO_ST = { sent: '已叫貨', arrived: '已到貨', cancel: '已取消' };
  L.posCsv = (st, from, to) => csv([['日期', '品項', '叫貨數量', '到貨數量', '單位', '金額', '供應商', '狀態'],
    ...L.posRows(st, from, to).map((r) => [r.date, r.name, r.qty, r.got, r.unit, Math.round(r.cost), r.sup, PO_ST[r.st] || r.st])]);
  // 最早有紀錄的月份
  L.recFirst = (st, k) => {
    const ms = Object.keys(st[k] || {});
    if (k === 'posArc') st.pos.forEach((x) => ms.push(ymOf(x.date)));
    if (k === 'hygArc') Object.keys(st.done || {}).forEach((d) => ms.push(ymOf(d)));
    return ms.length ? ms.sort()[0] : null;
  };

  /* ================= 三、員工的法定資料 ================= */
  L.HC_MONTHS = 12; // 食品從業人員每年至少健康檢查一次（食品良好衛生規範準則附件二）
  L.TRAIN_H = 3; // 新進至少 3 小時、在職每年至少 3 小時衛生教育訓練（同上）
  L.CERT_H = 8; // 持證廚師每年至少 8 小時衛生講習（食品業者專門職業或技術證照人員設置及管理辦法第 6 條）
  // 業別 → 烹調技術士證要占廚房人員幾成（同辦法第 5 條；107 年公告：一般餐館不含麵店、速食、早餐店、自助火鍋烤肉）
  L.KINDS = {
    eatery: { n: '一般餐館', cert: 0.5 },
    noodle: { n: '麵店、小吃店', cert: 0 },
    central: { n: '中央廚房式餐飲', cert: 0.7 },
    buffet: { n: '自助餐', cert: 0.6 },
    fast: { n: '速食、早餐店', cert: 0 },
    other: { n: '其他（請向衛生局確認）', cert: 0 },
  };
  L.lawProf = (st) => ({ kind: 'eatery', seats: 0, area: 0, floors: 1, gas: 0, inv: 'gui', reg: 'firm', ...((st.law && st.law.p) || {}) });
  L.TRAIN_K = { food: '食品衛生教育訓練', safety: '安全衛生教育訓練', cert: '持證廚師衛生講習' };
  // 今年的訓練時數（ks：算哪幾種；食品衛生 3 小時可以用持證廚師講習抵）
  L.trainH = (st, sid, year, ks) => (st.train || []).filter((x) => x.date.slice(0, 4) === String(year) && x.sids.includes(sid) && (!ks || ks.includes(x.k))).reduce((n, x) => n + x.h, 0);
  L.trainAll = (st, sid) => (st.train || []).filter((x) => x.sids.includes(sid));
  // 一個人：要補的資料和到期的事
  L.staffLaw = (st, now, sid) => {
    const s = L.staffOf(st, sid);
    if (!s || !s.active || s.role === 'owner') return null;
    const out = [];
    const add = (lvl, k, t, sub) => out.push({ lvl, k, t, sub });
    const age = OS.ageAt(s.birth, now.date);
    if (!s.birth) add('info', 'birth', '還沒填出生日期', '勞工名卡要有；未滿 18 歲有工時限制（勞基法第 7、44–48 條）');
    else if (age < 15) add('bad', 'birth', `${age} 歲：未滿 15 歲不得僱用`, '國中畢業或經主管機關認定的例外才可以（勞基法第 45 條）');
    else if (age < 16) add('warn', 'birth', `${age} 歲（童工）`, '每天 ≤ 8 小時、每週 ≤ 40 小時，晚上 8 點到早上 6 點、例假不能上班；排班已自動擋（勞基法第 47、48 條）');
    if (age != null && age >= 15 && age < 18 && !s.guard) add('bad', 'guard', `${age} 歲：要有法定代理人同意書和年齡證明`, '勞基法第 46 條；收到後在「人員」打勾');
    // 健康檢查：新進要先合格才能上工，之後每年一次
    if (!s.hc) add('bad', 'hc', '沒有健康檢查紀錄', '新進要先檢查合格才能上工，之後每年至少一次（A 型肝炎、傷寒、出疹、膿瘡、外傷、手部皮膚病）');
    else {
      const due = L.addMonths(s.hc, L.HC_MONTHS);
      const left = L.daysBetween(now.date, due);
      if (due <= now.date) add('bad', 'hc', `健康檢查過期（${s.hc} 檢查）`, `每年至少一次，${due} 到期`);
      else if (left <= 30) add('warn', 'hc', `健康檢查 ${L.md(due)} 到期`, `上次 ${s.hc}；還有 ${left} 天`);
    }
    // 衛生教育訓練：新進至少 3 小時；在職每年至少 3 小時
    const y = +now.date.slice(0, 4);
    const th = L.trainH(st, sid, y, ['food', 'cert']);
    const ch = L.trainH(st, sid, y, ['cert']);
    const all = L.trainAll(st, sid).filter((x) => x.k !== 'safety');
    if (!all.length) add('warn', 'train', '還沒有食品衛生教育訓練紀錄', `新進至少 ${L.TRAIN_H} 小時，作成紀錄`);
    else if (th < L.TRAIN_H && now.date.slice(5) >= '10-01') add('warn', 'train', `今年衛生教育訓練 ${th} 小時`, `每年至少 ${L.TRAIN_H} 小時，還差 ${L.TRAIN_H - th} 小時`);
    // 持證廚師每年 8 小時衛生講習（業別要設技術證照人員時）
    if (s.cert && (L.KINDS[L.lawProf(st).kind] || {}).cert && ch < L.CERT_H && now.date.slice(5) >= '09-01') add('warn', 'cert', `持證廚師今年講習 ${ch} 小時`, `每年至少 ${L.CERT_H} 小時，還差 ${L.CERT_H - ch} 小時`);
    // 勞工一般體格檢查（新進）、定期健康檢查（照年齡；117 年 1 月 1 日起新制）
    if (!s.pe) add('warn', 'pe', '沒有一般體格檢查紀錄', '新進要做一般體格檢查（勞工健康保護規則第 16 條），可以和食品健康檢查一起做');
    else {
      const yrs = L.peYears(age, now.date);
      const due = L.addMonths(s.pe, 12 * yrs);
      if (due <= now.date) add('warn', 'pe', `一般健康檢查到期（${s.pe} 檢查）`, `${age == null ? '' : `${age} 歲`}每 ${yrs} 年一次`);
    }
    // 加保：勞保、就保、職災保險到職當天；健保 3 天內；勞退 7 天內
    if (s.hire && !s.insIn) add('warn', 'ins', '還沒填加保日', '勞保、就保、職災保險要在到職當天申報加保；健保、勞退也要辦');
    else if (s.hire && s.insIn > s.hire) add('warn', 'ins', `加保日（${s.insIn}）晚於到職日（${s.hire}）`, '應在到職當天加保；中間發生事故由店家賠償');
    return { sid, name: s.name, age, items: out, bad: out.filter((x) => x.lvl === 'bad').length, warn: out.filter((x) => x.lvl === 'warn').length };
  };
  // 在職勞工定期一般健康檢查幾年一次（勞工健康保護規則第 17 條；115 年修正，117 年 1 月 1 日施行）
  L.peYears = (age, date) => {
    const a = age == null ? 30 : age;
    if (date >= '2028-01-01') return a >= 60 ? 1 : a >= 40 ? 2 : 3;
    return a >= 65 ? 1 : a >= 40 ? 3 : 5;
  };
  L.lawStaff = (st, now) => st.staff.filter((s) => s.active && s.role !== 'owner').map((s) => L.staffLaw(st, now, s.id)).filter(Boolean);
  // 烹調技術士證比例：廚房人員（不含老闆）× 業別比例，小數點後未滿一人以一人計
  L.certNeed = (st) => {
    const K = L.KINDS[L.lawProf(st).kind] || L.KINDS.other;
    const ks = st.staff.filter((s) => s.active && s.role !== 'owner' && s.area === 'kitchen');
    const need = Math.max(0, Math.ceil(ks.length * K.cert - 1e-9));
    const have = ks.filter((s) => s.cert).length;
    return { kind: K.n, rate: K.cert, n: ks.length, need, have, ok: have >= need };
  };

  /* ================= 四、工資清冊與薪資單 ================= */
  L.monthEnd = (ym) => { const [y, m] = ym.split('-').map(Number); return `${ym}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`; };
  L.NHI2 = 0.0211; // 二代健保補充保險費率
  const r0 = (x) => Math.round(x + 1e-7);
  /* 一個人一個月的工資（照打卡）：
     月薪人員（全職、有填月薪）：本薪＝月薪；平日每小時工資＝月薪 ÷ 240（÷ 30 天 ÷ 8 小時）；
       延長工時 1⅓／1⅔、休息日另加 1⅓／1⅔／2⅔（第 9 小時起）、國定假日和例假多給一倍；請假扣不給工資的部分。
     時薪人員：本薪＝有薪工時（休息日除外）× 時薪；延長工時多給 1/3、2/3；休息日的工資是時薪 × 1⅓／1⅔／2⅔（時薪已含休息日工資，
       勞動部問答 7170）；國定假日和例假多給一倍；有薪假照給。
     每週（一到日）第 6 個上班日算休息日、第 7 個算例假（勞基法第 24、36、39、40 條）。
     扣除：勞保（普通事故＋就保）員工 20%、健保員工 30% ×（1＋眷屬，最多 3 人）、勞退自提；
     不在店裡加健保的兼職，單次給付達最低工資扣 2.11% 補充保費。投保級距用當月工資總額對照（實際以申報的投保薪資為準）。 */
  L.payCalc = (st, sid, ym) => {
    const s = L.staffOf(st, sid);
    if (!s) return null;
    const from = `${ym}-01`;
    const to = L.monthEnd(ym);
    const wf = L.monday(from);
    const wt = L.addDays(L.monday(to), 6);
    const dayH = {};
    L.attRows(st, sid, wf, wt).filter((r) => !r.leave && r.out != null).forEach((r) => { dayH[r.date] = (dayH[r.date] || 0) + r.h; });
    const monthly = !!s.ft && s.salary > 0;
    const rate = monthly ? s.salary / 240 : (s.wage || 0);
    const R = { sid, name: s.name, ym, ft: !!s.ft, monthly, salary: monthly ? s.salary : 0, rate: Math.round(rate * 100) / 100, hours: 0, days: 0, ot1: 0, ot2: 0, rest1: 0, rest2: 0, rest3: 0, holH: 0, offH: 0, lines: [] };
    for (let mon = wf; mon <= wt; mon = L.addDays(mon, 7)) {
      const ds = [0, 1, 2, 3, 4, 5, 6].map((k) => L.addDays(mon, k));
      const on = ds.filter((d) => dayH[d] > 0);
      const restD = on.length >= 6 ? on[5] : null;
      const offD = on.length >= 7 ? on[6] : null;
      let normal = 0;
      ds.forEach((d) => {
        const h = dayH[d] || 0;
        if (!h) return;
        const x = { date: d, h, kind: d === restD ? 'rest' : d === offD ? 'off' : OS.holiPay(d) ? 'hol' : 'day', o1: 0, o2: 0, r1: 0, r2: 0, r3: 0, hol: 0, off: 0 };
        if (x.kind === 'rest') { x.r1 = Math.min(2, h); x.r2 = Math.min(6, h - x.r1); x.r3 = h - x.r1 - x.r2; } else if (x.kind === 'off') x.off = h;
        else {
          const ot = Math.max(0, h - 8);
          x.o1 = Math.min(2, ot);
          x.o2 = ot - x.o1;
          if (x.kind === 'hol') x.hol = h - ot;
          else { const over = Math.max(0, normal + (h - ot) - 40); x.o1 += over; normal += h - ot - over; }
        }
        if (d < from || d > to) return;
        R.lines.push(x);
        R.hours += h; R.days += 1;
        R.ot1 += x.o1; R.ot2 += x.o2; R.rest1 += x.r1; R.rest2 += x.r2; R.rest3 += x.r3; R.holH += x.hol; R.offH += x.off;
      });
    }
    // 月中到職或離職的月薪人員：月薪 ÷ 30 × 在職天數
    // 時薪人員：休息日的時數另照倍數算（時薪已含休息日工資），不算一般工資
    let base = (R.hours - R.rest1 - R.rest2 - R.rest3) * rate;
    if (monthly) {
      const a = s.hire && s.hire > from ? s.hire : from;
      const b = !s.active && s.left && s.left < to ? s.left : to;
      const days = Math.max(0, L.daysBetween(a, b) + 1);
      base = days >= +to.slice(8) ? s.salary : (s.salary / 30) * days;
    }
    R.base = r0(base);
    R.otPay = r0(rate * (monthly ? R.ot1 * 4 / 3 + R.ot2 * 5 / 3 : R.ot1 / 3 + R.ot2 * 2 / 3));
    R.restPay = r0(rate * (R.rest1 * 4 / 3 + R.rest2 * 5 / 3 + R.rest3 * 8 / 3));
    R.holPay = r0(rate * R.holH);
    R.offPay = r0(rate * R.offH);
    // 請假：時薪人員有薪假照比例給；月薪人員扣不給工資的部分
    const lv = (st.leaves || []).filter((l) => l.sid === sid && l.st === 'ok' && l.date >= from && l.date <= to && L.LVK && L.LVK[l.kind]);
    R.lvH = lv.reduce((n, l) => n + (l.h || 0), 0);
    R.lvPay = monthly ? 0 : r0(lv.reduce((n, l) => n + (l.h || 0) * rate * ((L.lvPay(st, l) || {}).rate || 0), 0));
    R.lvDed = monthly ? r0(lv.reduce((n, l) => n + (l.h || 0) * rate * (1 - ((L.lvPay(st, l) || {}).rate || 0)), 0)) : 0;
    R.gross = Math.max(0, R.base + R.otPay + R.restPay + R.holPay + R.offPay + R.lvPay - R.lvDed);
    // 員工自付
    const Y = OS.labOf(from);
    const nhiOn = !!s.ft || (L.payEst && (L.payEst(st, { date: to, dow: L.dowOf(to) }, sid) || {}).wkH >= L.NHI_MIN_WK);
    const I = OS.insOf(R.gross, from, { part: !s.ft, nhi: nhiOn });
    const dep = Math.max(0, Math.min(3, +s.dep || 0));
    R.ins = { li: I.g.li, nhi: I.g.nhi, pen: I.g.pen };
    R.dli = R.gross ? r0(I.g.li * Y.li * 0.2) : 0;
    R.dei = R.gross ? r0(I.g.li * Y.ei * 0.2) : 0;
    R.dnhi = R.gross && nhiOn ? r0(I.g.nhi * Y.nhi * 0.3) * (1 + dep) : 0;
    R.dep = dep;
    R.pen6 = Math.max(0, Math.min(6, +s.pen6 || 0));
    R.dpen = R.gross ? r0((I.g.pen * R.pen6) / 100) : 0;
    R.nhiOn = nhiOn;
    R.dnhi2 = !nhiOn && R.gross >= Y.minM ? r0(R.gross * L.NHI2) : 0;
    const T = L.taxOf(R, ym);
    R.tax = T.tax;
    R.taxNote = T.note;
    R.ded = R.dli + R.dei + R.dnhi + R.dpen + R.dnhi2 + R.tax;
    R.net = R.gross - R.ded;
    R.er = I.er;
    R.erTotal = I.total;
    return R;
  };
  /* 所得稅扣繳（薪資所得扣繳辦法；115 年度扣繳稅額表起扣點，無配偶及受扶養親屬 90,501 元）：
     兼職（非每月固定）一次給付達起扣點扣 5%；月薪的照扣繳稅額表（未達起扣點不用扣），員工也可以選按 5% 扣（每月應扣 2,000 元以下免扣） */
  L.TAX_START = { 2026: 90501 };
  L.taxOf = (R, ym) => {
    const y = +ym.slice(0, 4);
    const start = L.TAX_START[y] || L.TAX_START[Math.max(...Object.keys(L.TAX_START).map(Number))];
    if (!R.ft) return R.gross >= start ? { tax: r0(R.gross * 0.05), note: `兼職一次給付達 ${OS.money(start)}，扣 5%` } : { tax: 0, note: '' };
    if (R.gross >= start) return { tax: 0, note: `月薪達 ${OS.money(start)}，要查扣繳稅額表扣稅（系統沒有扣，請和記帳士確認）` };
    return { tax: 0, note: R.gross * 0.05 > 2000 ? `員工如果選按 5% 扣繳，要扣 ${OS.money(r0(R.gross * 0.05))}` : '' };
  };
  // 整店一個月：有工資的人
  L.payroll = (st, ym) => {
    const from = `${ym}-01`;
    const to = L.monthEnd(ym);
    const ids = st.staff.filter((s) => s.role !== 'owner').map((s) => s.id);
    const rows = ids.map((sid) => L.payCalc(st, sid, ym)).filter((r) => r && (r.gross > 0 || r.hours > 0));
    const t = (k) => rows.reduce((n, r) => n + (r[k] || 0), 0);
    // 店家的二代健保補充保費：（薪資總額 − 在店裡加健保的人的投保金額）× 2.11%（健保法第 34 條）
    const er2 = Math.max(0, r0((t('gross') - rows.reduce((n, r) => n + (r.nhiOn && r.gross ? r.ins.nhi : 0), 0)) * L.NHI2));
    return { ym, from, to, rows, gross: t('gross'), ded: t('ded'), net: t('net'), er: t('erTotal'), er2, closed: !!(st.payArc && st.payArc[ym]) };
  };
  // 關帳存下來的那份（員工只看得到自己的）
  L.payKeep = ['sid', 'name', 'ft', 'monthly', 'salary', 'rate', 'hours', 'days', 'ot1', 'ot2', 'rest1', 'rest2', 'rest3', 'holH', 'offH', 'base', 'otPay', 'restPay', 'holPay', 'offPay', 'lvH', 'lvPay', 'lvDed', 'gross', 'dli', 'dei', 'dnhi', 'dep', 'pen6', 'dpen', 'dnhi2', 'tax', 'ded', 'net'];
  L.PAY_ITEMS = [['base', '本薪'], ['otPay', '延長工時工資（加班費）'], ['restPay', '休息日上班工資'], ['holPay', '國定假日上班加倍'], ['offPay', '例假上班加倍'], ['lvPay', '有薪假工資']];
  L.PAY_DED = [['lvDed', '請假扣薪'], ['dli', '勞保費（自付）'], ['dei', '就保費（自付）'], ['dnhi', '健保費（自付）'], ['dpen', '勞退自願提繳'], ['dnhi2', '二代健保補充保費'], ['tax', '所得稅扣繳']];
  L.payCsv = (st, ym, rows) => csv([['年月', '姓名', '計薪方式', '出勤天數', '有薪工時', '加班時數', '休息日時數', '國定假日時數', ...L.PAY_ITEMS.map((x) => x[1]), '應發合計', ...L.PAY_DED.map((x) => x[1]), '扣除合計', '實發金額'],
    ...rows.map((r) => [ym, r.name, r.monthly ? `月薪 ${r.salary}` : `時薪 ${r.rate}`, r.days, Math.round(r.hours * 100) / 100, r.ot1 + r.ot2, r.rest1 + r.rest2 + r.rest3, r.holH,
      ...L.PAY_ITEMS.map((x) => r[x[0]] || 0), r.gross, ...L.PAY_DED.map((x) => r[x[0]] || 0), r.ded, r.net])]);

  /* ================= 五、菜單標示：豬肉、牛肉原產地；基因改造原料 ================= */
  L.MEAT = { pork: '豬肉', beef: '牛肉' };
  L.SOY = /豆腐|豆乾|豆干|豆皮|豆漿|豆花|黃豆|玉米|素肉/;
  // 照菜單用到的食材，整理出要標的文字（屠宰國；混用多國全部列出）
  L.labels = (st) => {
    const used = new Set();
    (st.menu || []).filter((m) => !m.off).forEach((m) => Object.keys(m.rec || {}).forEach((k) => used.add(k)));
    const ing = st.ing.filter((i) => used.has(i.id));
    const meat = Object.keys(L.MEAT).map((k) => {
      const xs = ing.filter((i) => i.meat === k);
      const orig = [...new Set(xs.map((i) => i.orig).filter(Boolean))];
      const miss = xs.filter((i) => !i.orig);
      const dishes = (st.menu || []).filter((m) => !m.off && xs.some((i) => m.rec && m.rec[i.id]));
      return { k, n: L.MEAT[k], ing: xs, orig, miss, dishes, text: xs.length ? `${L.MEAT[k]}原產地：${orig.length ? orig.join('、') : '（還沒填）'}` : '' };
    }).filter((x) => x.ing.length);
    const gmoIng = ing.filter((i) => i.gmo === 'y');
    const gmo = gmoIng.length ? { ing: gmoIng, dishes: (st.menu || []).filter((m) => !m.off && gmoIng.some((i) => m.rec && m.rec[i.id])), text: `本店${gmoIng.map((i) => i.name).join('、')}使用基因改造原料` } : null;
    const soy = ing.filter((i) => !i.gmo && L.SOY.test(i.name));
    return { meat, gmo, soy, miss: meat.reduce((n, x) => n + x.miss.length, 0) };
  };

  /* ================= 六、各機關的義務總表 =================
     每一項：ag 機關、t 要做的事、law 法條、why 白話說明、how 怎麼做、go 到哪一頁
     on(p, st, n)：這家店適不適用（p＝店家資料 L.lawProf，n＝員工人數，不含老闆）
     chk(st, D, p)：系統自己檢查（回 { lvl: ok／warn／bad／info, v: 一句話 }）
     doc：要老闆或店長做完後按「登記完成」（可填到期日）；cal：行事曆固定事項（看下一次期限、上一次有沒有勾） */
  L.LAW_AG = ['勞動部（勞工局）', '勞保局、健保署', '財政部（國稅局）', '衛福部食藥署（衛生局）', '消防署（消防局）', '內政部（建管處）', '環境部（環保局）', '國健署（衛生局）', '消保處、公平會', '個資、就業服務'];
  const ok = (v) => ({ lvl: 'ok', v });
  const warn = (v) => ({ lvl: 'warn', v });
  const bad = (v) => ({ lvl: 'bad', v });
  const ymPrev = (date) => L.addMonths(`${date.slice(0, 7)}-01`, -1).slice(0, 7);
  const staffN = (st) => st.staff.filter((s) => s.active && s.role !== 'owner').length;
  const lawIssues = (st, D, rules) => {
    let n = 0;
    // 同一次計算只檢查一次班表（法規總表好幾項都要用）
    if (!D.lawIss) D.lawIss = [0, 1].map((w) => (D.v && D.v.dates && D.v.dates[w] ? OS.sched.law(D.v, w).issues : []));
    D.lawIss.forEach((xs) => { n += xs.filter((x) => rules.includes(x.rule)).length; });
    return n;
  };
  const staffItems = (st, D, k) => L.lawStaff(st, D.now).flatMap((r) => r.items.filter((x) => x.k === k).map((x) => ({ ...x, name: r.name })));
  const fromStaff = (k, none) => (st, D) => {
    const xs = staffItems(st, D, k);
    const b = xs.filter((x) => x.lvl === 'bad');
    const w = xs.filter((x) => x.lvl === 'warn');
    if (b.length) return bad(`${b.length} 人：${b.map((x) => `${x.name}${x.t}`).slice(0, 3).join('、')}`);
    if (w.length) return warn(`${w.length} 人：${w.map((x) => `${x.name}${x.t}`).slice(0, 3).join('、')}`);
    const i = xs.filter((x) => x.lvl === 'info');
    return i.length ? warn(`${i.length} 人還沒填資料`) : ok(none);
  };
  L.LAW = [
    // ---------- 勞動部（勞工局） ----------
    { id: 'att', ag: 0, t: '出勤紀錄逐日記到分鐘、保存 5 年，員工要就給', law: '勞基法第 30 條第 5、6 項；施行細則第 21 條', go: 'law',
      why: '打卡紀錄要記到分鐘、保存 5 年；員工要副本時不能拒絕。沒保存罰 9 萬到 45 萬（第 79 條）。系統把超過 120 天的打卡整理成每月紀錄，留滿 5 年才刪，可以下載 CSV 列印。',
      how: ['忘記打下班卡的，店長在「人員」補登', '員工要紀錄：法規頁「出勤紀錄」選人和月份下載'],
      chk: (st, D) => { const n = (D.forgot || []).length; return n ? warn(`${n} 筆忘記打下班卡要補登`) : ok('系統保存 5 年，可以下載'); } },
    { id: 'pay', ag: 0, t: '工資清冊保存 5 年，發薪給工資明細', law: '勞基法第 23 條；施行細則第 14-1 條', go: 'law',
      why: '每月要記工資清冊（發了多少、各項怎麼算、總額），保存 5 年；發薪時要給每個人工資明細：工資總額、各項金額、扣了哪些、實發多少。',
      how: ['每月初在法規頁「工資清冊」選上個月核對', '按「關帳並發薪資單」：清冊存 5 年，員工收到自己的薪資單'],
      chk: (st, D) => {
        const ym = ymPrev(D.now.date);
        if ((st.created || '') > L.monthEnd(ym)) return ok('還沒有上個月的薪資');
        if (st.payArc && st.payArc[ym]) return ok(`${+ym.slice(5)} 月已關帳、發薪資單`);
        return +D.now.date.slice(8) >= 10 ? bad(`${+ym.slice(5)} 月薪資還沒關帳`) : warn(`${+ym.slice(5)} 月薪資還沒關帳`);
      } },
    { id: 'minw', ag: 0, t: '工資不低於最低工資', law: '最低工資法；勞基法第 21 條', go: 'team',
      why: '2026 年月薪 29,500、時薪 196；2027 年 1 月 1 日起月薪 30,900、時薪 205。試用期也不能低於最低工資；全勤、績效獎金不能算進來湊。',
      how: ['「人員」頁會列出要調的人', '按「編輯」改時薪'],
      chk: (st, D) => { const W = L.minWageChk(st, D.now); return W.below.length ? bad(`${W.below.length} 人低於最低時薪 ${W.cur.h} 元`) : W.next && W.next.rows.length ? warn(`${L.md(W.next.date)} 起 ${W.next.rows.length} 人要調到 ${W.next.h} 元`) : ok(`都不低於 ${W.cur.h} 元`); } },
    { id: 'ot', ag: 0, t: '加班：每天含加班 ≤ 12 小時、每月加班 ≤ 46 小時', law: '勞基法第 32 條；施行細則第 20-1 條', go: 'law',
      why: '每天超過 8 小時、每週超過 40 小時、休息日上班的時數都算加班。每月加班最多 46 小時（勞資會議同意可以到 54 小時、每 3 個月 138 小時）。要員工加班，要先經勞資會議同意。',
      how: ['排班頁的勞基法檢查會擋單日超過 12 小時', '這裡用本月打卡算每個人的加班時數'],
      chk: (st, D) => {
        const P = L.payroll(st, D.now.date.slice(0, 7));
        const top = P.rows.map((r) => ({ n: r.name, h: r.ot1 + r.ot2 + r.rest1 + r.rest2 + r.rest3 })).sort((a, b) => b.h - a.h)[0];
        if (!top || !top.h) return ok('本月沒有加班');
        const h = Math.round(top.h * 10) / 10;
        return top.h > 46 ? bad(`${top.n}本月加班 ${h} 小時，超過 46 小時`) : top.h > 36 ? warn(`${top.n}本月加班 ${h} 小時，快到 46 小時`) : ok(`本月最多 ${top.n} ${h} 小時`);
      } },
    { id: 'rest', ag: 0, t: '每 7 天 1 天例假、1 天休息日，不能連上超過 6 天', law: '勞基法第 36、40 條；施行細則第 22-3 條', go: 'schedule',
      why: '例假只有天災、事變、突發事件才可以叫人上班。休息日上班要本人和勞資會議同意，前 2 小時 1⅓ 倍、第 3–8 小時 1⅔ 倍、第 9 小時起 2⅔ 倍，時數算進每月 46 小時。勞動部檢查餐館最常見的違規之一就是例假、休息日沒排好、休息日工資算錯。',
      how: ['排班頁的勞基法檢查會標出休息日上班和連上超過 6 天', '薪資清冊會自動用休息日倍數算'],
      chk: (st, D) => { const b = lawIssues(st, D, ['7 天都有班', '連續上班超過 6 天']); const w = lawIssues(st, D, ['休息日上班']); return b ? bad(`本週和下週有 ${b} 個例假問題`) : w ? warn(`本週和下週有 ${w} 個休息日上班（要本人同意）`) : ok('本週和下週都有休 2 天'); } },
    { id: 'holi', ag: 0, t: '國定假日上班工資加倍；遇到例假、休息日要補假', law: '勞基法第 37、39 條；施行細則第 23-1 條', go: 'cal',
      why: '國定假日 16 天，上班要本人同意，工資加倍（8 小時內多給一天，超過的照加班算）。國定假日碰到例假或休息日，要和員工約好另外一天補假，補假那天也算國定假日。時薪人員原本排定上班的日子放假，也要照給工資。',
      how: ['行事曆看今年的國定假日', '排班頁上班的那天系統自動算加倍', '碰到週末的國定假日，和員工約好補假日'],
      chk: (st, D) => { const hs = Object.keys(OS.HOLI).filter((d) => d >= D.now.date && d <= L.addDays(D.now.date, 60) && OS.holiPay(d)); const wk = hs.filter((d) => L.dowOf(d) >= 5); return wk.length ? warn(`${wk.map((d) => `${L.md(d)}${OS.holiOf(d).name}`).join('、')}碰到週末，要約好補假日`) : { lvl: 'info', v: hs.length ? `60 天內有 ${hs.length} 天國定假日` : '60 天內沒有國定假日' }; } },
    { id: 'lm', ag: 0, t: '勞資會議至少每 3 個月開一次', law: '勞基法第 83 條；勞資會議實施辦法第 2、18 條', go: 'law', cal: 'q-lm', doc: 1,
      why: '每家店都要開勞資會議。加班、休息日上班、彈性工時都要先經勞資會議同意。勞資雙方代表各 2 到 15 人，勞方代表由全體員工選，選好 15 天內報勞工局備查。',
      how: ['員工選出勞方代表、報勞工局備查後，這裡按「登記完成」', '之後每 3 個月開一次，在行事曆打勾'] },
    // 特休：用系統以前就結束的年度，系統不知道當時有沒有發，只看系統啟用後到期的
    { id: 'al', ag: 0, t: '特別休假：告知、排休、沒休完折算工資', law: '勞基法第 38 條；施行細則第 24、24-1 條', go: 'team',
      why: '照年資給特休，開始有特休 30 天內要告知；年度結束沒休完的要折算工資，每年要用書面告訴員工特休的日數和折算。',
      how: ['「人員」填到職日，系統算特休', '請假選「特休」，年度到期前會提醒'],
      chk: (st, D) => { const xs = L.alAll(st, D.now); const nh = xs.filter((x) => x.noHire).length; const owe = xs.filter((x) => x.prev && !x.prev.paid && x.prev.left > 0 && x.prev.to >= (st.created || '')); const late = owe.filter((x) => x.prev.payBy && D.now.date > x.prev.payBy).length; return late ? bad(`${late} 人上一年度特休折算過了發放期限`) : owe.length ? warn(`${owe.length} 人上一年度特休沒休完，要在期限內折算發給`) : nh ? warn(`${nh} 人沒填到職日，算不出特休`) : ok('都算得出特休'); } },
    { id: 'young', ag: 0, t: '未滿 18 歲：法定代理人同意書；童工工時限制', law: '勞基法第 44–48 條', go: 'team',
      why: '未滿 15 歲原則上不能僱用；15 到 16 歲是童工，每天 ≤ 8 小時、每週 ≤ 40 小時、晚上 8 點到早上 6 點和例假不能上班；未滿 18 歲要有法定代理人同意書和年齡證明，不能做危險工作（職業安全衛生法第 29 條）。',
      how: ['「人員」填出生日期', '未滿 18 歲收到同意書後打勾', '童工的班系統會自動擋'],
      chk: fromStaff('birth', '沒有未成年員工') },
    { id: 'guard', ag: 0, t: '未成年員工的同意書和年齡證明', law: '勞基法第 46 條', go: 'team', hide: 1, chk: fromStaff('guard', '不需要') },
    { id: 'roster', ag: 0, t: '勞工名卡（員工基本資料），離職後保存 5 年', law: '勞基法第 7 條', go: 'team',
      why: '每個員工要有名卡：姓名、性別、出生日期、身分證字號、住址、到職日、工資、勞保加保日、獎懲、傷病。離職後保存 5 年。身分證字號、住址請放在店裡的紙本或加密檔案，系統只記出生日期、到職日、工資和加保日。',
      how: ['「人員」每個人填出生日期、到職日、加保日'],
      chk: (st) => { const xs = st.staff.filter((s) => s.active && s.role !== 'owner' && (!s.birth || !s.hire || !s.insIn)); return xs.length ? warn(`${xs.length} 人資料不完整：${xs.slice(0, 3).map((s) => s.name).join('、')}`) : ok('都填好了'); } },
    { id: 'sh', ag: 0, t: '性騷擾、職場霸凌：10 人以上要訂申訴管道並公開揭示', law: '性別平等工作法第 13 條；職業安全衛生法第 22-1 條（115 年 7 月 1 日施行）', go: 'law', doc: 1, on: (p, st, n) => n >= 10, na: (p, st, n) => `現在 ${n} 人；員工（含兼職）到 10 人就要訂`,
      why: '所有店家都要防治性騷擾，知道有性騷擾要立即處理，接到申訴要通知勞工局。僱用 10 人以上要訂申訴管道（例如專線、信箱、負責人）並貼在店裡；30 人以上要訂防治措施、申訴及懲戒規範。職場霸凌 115 年 7 月起門檻相同。',
      how: ['訂申訴電話或信箱、處理人', '印出來貼在員工休息區', '按「登記完成」'] },
    { id: 'rule', ag: 0, t: '工作規則（30 人以上）', law: '勞基法第 70 條', doc: 1, on: (p, st, n) => n >= 30, na: (p, st, n) => `現在 ${n} 人；30 人以上才要訂並報勞工局核備`,
      why: '僱用 30 人以上要訂工作規則，報勞工局核備後公開揭示。', how: ['參考勞動部範本', '報勞工局核備'] },
    { id: 'osh', ag: 0, t: '職業安全衛生：新進 3 小時安全衛生訓練、業務主管、職災 8 小時通報', law: '職業安全衛生法第 20、32、37 條；教育訓練規則第 17 條；管理辦法第 3 條', go: 'law', doc: 1,
      why: '新進員工上工前要有至少 3 小時一般安全衛生教育訓練。飲食業未滿 30 人要設丙種職業安全衛生業務主管，老闆受訓合格就可以擔任。發生死亡、3 人以上受傷或 1 人住院的職災，8 小時內要通報勞動檢查機構。',
      how: ['老闆或店長上丙種業務主管訓練，完成後按「登記完成」', '新進員工的 3 小時訓練在下面「教育訓練」登記'],
      chk: (st) => { const xs = st.staff.filter((s) => s.active && s.role !== 'owner' && !L.trainAll(st, s.id).some((x) => x.k === 'safety')); return xs.length ? warn(`${xs.length} 人沒有安全衛生訓練紀錄`) : ok('每個人都有訓練紀錄'); } },
    { id: 'pe', ag: 0, t: '勞工一般體格檢查、定期健康檢查', law: '職業安全衛生法第 20 條；勞工健康保護規則第 16、17、20 條', go: 'team',
      why: '新進要做一般體格檢查；在職照年齡定期檢查：現在未滿 40 歲每 5 年、40 到 64 歲每 3 年、65 歲以上每年；117 年 1 月起改成未滿 40 歲每 3 年、40 到 59 歲每 2 年、60 歲以上每年。費用店家付，紀錄保存 7 年。可以和食品從業人員健康檢查一起做。',
      how: ['「人員」填「一般體格檢查日」'],
      chk: fromStaff('pe', '都在期限內') },
    // ---------- 勞保局、健保署 ----------
    { id: 'ins', ag: 1, t: '到職當天加勞保、就保、職保；健保 3 天內、勞退 7 天內；離職一樣退保', law: '勞工保險條例第 6、11 條；就業保險法第 5、6 條；勞工職業災害保險及保護法第 6、12 條；健保法第 15 條；勞工退休金條例第 18 條', go: 'team',
      why: '5 人以上的店勞保強制（含兼職）；就保、職災保險不論幾人都要保；晚加保期間出事由店家賠。勞退雇主提繳至少 6%。兼職每週未滿 12 小時、不是每天上班的，可以不在店裡加健保。',
      how: ['新人到職當天上勞保局、健保署網路申報', '「人員」填加保日'],
      chk: fromStaff('ins', '都填了加保日') },
    { id: 'insPay', ag: 1, t: '每月繳保費：勞保、健保次月底，勞退再次月底', law: '勞工保險條例第 16 條；健保法第 30 條；勞工退休金條例第 19 條', go: 'cal', cal: 'mo-ins',
      why: '勞保、就保、職保、工資墊償基金和健保（含雇主補充保費）次月底前繳；勞退是再次月底前（1 月份的 3 月底前繳），沒有寬限期、每天加 3% 滯納金。', how: ['行事曆月底會提醒', '建議辦自動扣繳'] },
    { id: 'insAdj', ag: 1, t: '調薪要申報調整投保薪資（2 月底、8 月底）', law: '勞工保險條例第 14 條；健保法第 21 條；勞工退休金條例第 15 條', go: 'cal', cal: 'h-insadj',
      why: '2 到 7 月調薪的 8 月底前申報，8 月到隔年 1 月調薪的 2 月底前申報。', how: ['看工資清冊月薪變多的人', '向勞保局、健保署申報'] },
    { id: 'nhi2', ag: 1, t: '二代健保補充保費（2.11%）', law: '健保法第 31、34 條；扣取及繳納補充保險費辦法第 4 條', go: 'law',
      why: '店家每月：薪資總額 − 所有員工健保投保金額，差額 × 2.11%，跟健保費一起繳。不在店裡加健保的兼職，一次領的薪資達最低工資要先扣 2.11%。付給個人房東的租金一次 2 萬元以上也要扣（本輪未查證原文，請和記帳士確認）。',
      how: ['工資清冊會算出要扣的和店家要繳的'],
      chk: (st, D) => { const P = L.payroll(st, ymPrev(D.now.date)); return P.rows.length ? { lvl: 'info', v: `上個月店家補充保費約 ${OS.money(P.er2)}${P.rows.some((r) => r.dnhi2) ? `，兼職扣 ${OS.money(P.rows.reduce((n, r) => n + r.dnhi2, 0))}` : ''}` } : { lvl: 'info', v: '還沒有薪資資料' }; } },
    // ---------- 財政部（國稅局） ----------
    { id: 'vat', ag: 2, t: '營業稅：用發票的單月 15 日申報；小規模每季繳', law: '營業稅法第 13、35、40 條', go: 'cal', cal: (p) => (p.inv === 'small' ? 'q-vat' : 'bi-vat'),
      why: '用統一發票的店每兩個月申報一次，沒有銷售額也要報。每月平均銷售額未達 20 萬元的小規模營業人由國稅局查定 1%，每季繳；連鎖加盟店通常會被核定要用發票。', how: ['在法規頁的店家資料選「用統一發票」或「小規模」', '行事曆會照這個提醒'] },
    { id: 'einv', ag: 2, t: '電子發票：開給客人的 2 天內上傳；空白字軌單月 10 日（不順延）', law: '營業稅法第 32-1、48-2 條；財政部存證資訊範圍及時限表', go: 'cal', cal: 'bi-blank', on: (p) => p.inv !== 'small', na: () => '小規模營業人不用',
      why: '開給一般客人的電子發票，開立後 2 天內要上傳；空白沒用完的字軌號碼單月 10 日前上傳，碰到假日不順延。沒照時限上傳罰 1,500 到 15,000 元。', how: ['確認 POS 有自動上傳', '單月 10 日前上傳空白字軌'] },
    { id: 'wh', ag: 2, t: '薪資扣繳：10 日前繳稅款；1 月申報扣繳憑單（含免扣繳）', law: '所得稅法第 88、89、92 條；薪資所得扣繳辦法', go: 'cal', cal: 'y-wh',
      why: '月薪員工可以選查扣繳稅額表或扣 5%，每月應扣不超過 2,000 元的免扣；兼職一次給付達 90,501 元（115 年起扣點）要扣 5%。有扣稅的次月 10 日前繳；1 月底前申報全年扣繳和免扣繳憑單，2 月 10 日前寄給員工。', how: ['工資清冊會標出要扣稅的人', '全年清冊給記帳士報扣繳憑單'] },
    { id: 'cit', ag: 2, t: '營利事業所得稅：5 月結算、9 月暫繳（公司）', law: '所得稅法第 67、69、71 條', go: 'cal', cal: 'y-cit', on: (p) => p.inv !== 'small', na: () => '小規模營利事業不用申報',
      why: '5 月申報去年的營所稅；公司 9 月要暫繳。獨資、合夥要申報但不用繳營所稅（算進負責人綜所稅），也不用暫繳。', how: ['4 月和記帳士看去年損益', '在店家資料選公司或行號'] },
    { id: 'reg', ag: 2, t: '商業登記、稅籍登記；變更要申報', law: '商業登記法第 5 條；營業稅法第 28、30 條', doc: 1,
      why: '每月銷售額達營業稅起徵點（飲食業 10 萬元）就要辦商業登記和稅籍登記；負責人、地址、營業項目變更要申報變更。', how: ['確認登記資料和實際一樣', '按「登記完成」'] },
    // ---------- 衛福部食藥署（衛生局） ----------
    { id: 'fReg', ag: 3, t: '食品業者登錄（非登不可），每年申報確認', law: '食品安全衛生管理法第 8 條；食品業者登錄辦法第 4、7 條', go: 'cal', cal: 'y-food', doc: 1,
      why: '有商業登記的餐廳要先登錄才能營業，每年申報確認一次，變更 30 天內更新；115 年 7 月起要填產品責任保險資料。沒登錄罰 3 萬到 300 萬。', how: ['登入食品藥物業者登錄平台', '完成後按「登記完成」'] },
    { id: 'pli', ag: 3, t: '產品責任保險（強制）', law: '食品安全衛生管理法第 13、47 條；食品業者投保產品責任保險公告', doc: 1, exp: 1,
      why: '有商業登記的餐廳一定要投保，最低保額：每人身體傷害 100 萬、每次事故身體傷害 400 萬、保險期間累計 1,000 萬。沒保罰 3 萬到 300 萬。', how: ['投保或續保後按「登記完成」，填到期日', '保險資料也要更新到食品業者登錄'] },
    { id: 'hc', ag: 3, t: '從業人員健康檢查：新進先合格，每年一次', law: '食品良好衛生規範準則第 5 條附件二', go: 'team',
      why: '新進要先檢查合格才能上工（A 型肝炎、傷寒、出疹、膿瘡、外傷、手部皮膚病），之後每年至少一次；有這些病的期間不能接觸食品。',
      how: ['「人員」填健康檢查日', '到期前 30 天會提醒'], chk: fromStaff('hc', '都在一年內') },
    { id: 'trainF', ag: 3, t: '食品衛生教育訓練：新進 3 小時、每年 3 小時', law: '食品良好衛生規範準則第 5 條附件二', go: 'law',
      why: '每位員工新進至少 3 小時、在職每年至少 3 小時，要作成紀錄。店裡自己辦的話，講師要有食品衛生相關學經歷。', how: ['在法規頁「教育訓練」登記日期、時數、參加的人'],
      chk: fromStaff('train', '今年都有訓練紀錄') },
    { id: 'cert', ag: 3, t: '烹調技術士證比例；持證廚師每年 8 小時講習', law: '食品業者專門職業或技術證照人員設置及管理辦法第 5、6、9 條', go: 'team', on: (p) => (L.KINDS[p.kind] || {}).cert > 0, na: (p) => `${(L.KINDS[p.kind] || L.KINDS.other).n}不在要設技術證照人員的業別（請向衛生局確認業別）`,
      why: '一般餐館的廚房人員要有一半持有中餐、西餐烹調或食物製備技術士證（中央廚房式 7 成、自助餐 6 成；麵店、速食、早餐店不在內），持證的人每年至少 8 小時衛生講習，並在食藥署平台登錄。',
      how: ['在法規頁的店家資料選業別', '「人員」勾選有烹調技術士證的人'],
      chk: (st, D) => { const C = L.certNeed(st); const tr = staffItems(st, D, 'cert'); return !C.ok ? bad(`廚房 ${C.n} 人要 ${C.need} 人持證，現在 ${C.have} 人`) : tr.length ? warn(`${tr.length} 位持證廚師今年講習不到 8 小時`) : ok(`廚房 ${C.n} 人、${C.have} 人持證`); } },
    { id: 'temp', ag: 3, t: '冷藏 7°C、冷凍 -18°C 以下，溫度作成紀錄', law: '食品良好衛生規範準則第 11 條、附件一第三點', go: 'law',
      why: '冷藏設備 7°C 以下、冷凍 -18°C 以下，要有溫度計並作成紀錄，紀錄保存 5 年。熱藏要 60°C 以上，熟食在室溫下不能放超過 2 小時。店內的冷藏 5°C 是自己訂的內控標準。',
      how: ['今天頁的溫度任務打勾時填冷藏、冷凍溫度', '法規頁可以下載溫度紀錄'],
      chk: (st, D) => {
        const days = [1, 2, 3, 4, 5, 6, 7].map((k) => L.addDays(D.now.date, -k)).filter((d) => d >= (st.created || '') && st.att.some((a) => a.date === d));
        const miss = days.filter((d) => !Object.values(st.done[d] || {}).some((x) => x && x.c != null));
        const off = L.tempRows(st, L.addDays(D.now.date, -30), D.now.date).filter((r) => L.tempBad(r.c, r.f).length);
        return off.length ? bad(`近 30 天 ${off.length} 次溫度超標`) : miss.length ? warn(`近 7 天有 ${miss.length} 天沒記溫度`) : ok('近 7 天每天都有記');
      } },
    { id: 'src', ag: 3, t: '進貨來源紀錄保存 5 年', law: '食品安全衛生管理法第 9 條；食品良好衛生規範準則第 11 條、附件三', go: 'law',
      why: '食材的來源（廠商、日期、數量）要能追溯，紀錄保存 5 年。系統把叫貨和到貨紀錄保存 5 年，可以下載。', how: ['叫貨、到貨都在系統做', '法規頁可以下載進貨紀錄'],
      chk: () => ok('系統保存 5 年，可以下載') },
    { id: 'origin', ag: 3, t: '豬肉、牛肉原產地標示（屠宰國）', law: '直接供應飲食場所供應含牛肉及牛可食部位原料食品之原產地標示規定；豬肉及豬可食部位原料之原產地標示規定（110 年 1 月 1 日起）', go: 'law',
      why: '所有餐廳都要標示豬肉、牛肉（含豬油、內臟）的原產地，以屠宰國為準；用菜單註記（每字至少 0.4 公分）或卡片、標示牌（每字至少 2 公分）。多國混用要全部列出。沒標罰 3 萬到 300 萬。',
      how: ['「庫存叫貨」編輯食材：選豬肉或牛肉、填產地', '法規頁「菜單標示」複製文字印出來'],
      chk: (st) => { const B = L.labels(st); return !B.meat.length ? warn('沒有標記哪些食材是豬肉、牛肉') : B.miss ? bad(`${B.miss} 項豬肉、牛肉食材沒填產地`) : ok(B.meat.map((x) => x.text).join('；')); } },
    { id: 'gmo', ag: 3, t: '基因改造黃豆、玉米原料標示', law: '直接供應飲食場所之食品含基因改造食品原料標示規定（104 年 12 月 31 日施行）', go: 'law',
      why: '有營業登記的餐廳，用到基因改造的黃豆、玉米（含豆腐、豆乾、豆漿、豆花、豆皮）要標「基因改造」或「含基因改造」。',
      how: ['問廠商豆腐、豆乾是不是用基改黃豆', '「庫存叫貨」編輯食材：選基改或非基改'],
      chk: (st) => { const B = L.labels(st); return B.soy.length ? warn(`${B.soy.map((i) => i.name).join('、')}還沒確認是不是基改`) : B.gmo ? ok(B.gmo.text) : ok('沒有用到基改原料'); } },
    { id: 'poison', ag: 3, t: '疑似食物中毒：立即通報衛生局', law: '食品安全衛生管理法第 7 條第 5 項', go: 'cmp',
      why: '發現餐點可能危害健康（例如客人吃完上吐下瀉），要立即停止供應並通報衛生局。客訴寫到身體不適時，系統會提醒並保留聯絡資料。', how: ['停止供應可疑的餐點，留樣品', '打給衛生局', '客訴頁記錄經過'],
      chk: (st, D) => { const xs = (st.cmp || []).filter((c) => c.sick && !c.fix && c.date >= L.addDays(D.now.date, -30)); return xs.length ? bad(`${xs.length} 件疑似身體不適的客訴還沒結案`) : ok('近 30 天沒有'); } },
    { id: 'oil', ag: 3, t: '油炸油：總極性化合物達 25% 就要全部換新', law: '食品良好衛生規範準則附件二第五點', doc: 0,
      why: '油炸油的總極性化合物達 25% 要全部換新油，可以用試紙或測油計檢查，寫在每天的衛生紀錄裡。', how: ['每天收店前檢查炸油', '在今天頁加一個「檢查炸油」的任務'] },
    // ---------- 消防署（消防局） ----------
    { id: 'fire', ag: 4, t: '消防安全設備檢修申報（5 月底、11 月底）', law: '消防法第 9、38 條；消防安全設備檢修及申報辦法第 5 條', go: 'cal', cal: 'h-fire',
      why: '餐廳是甲類場所，每半年檢修申報一次。請消防設備師或設備士；只有滅火器、標示設備、緊急照明燈的店可以自己檢修申報。沒申報罰 1 萬到 5 萬。', how: ['提早一個月約消防設備師或設備士', '檢修後申報，行事曆打勾'] },
    { id: 'fpm', ag: 4, t: '防火管理人、每半年消防演練（300 平方公尺以上）', law: '消防法第 13、40 條；施行細則第 5 條', doc: 1, on: (p) => p.area >= 300, na: (p) => (p.area ? `營業面積 ${p.area} 平方公尺，未達 300` : '在店家資料填營業面積'),
      why: '總樓地板面積 300 平方公尺以上的餐廳要設防火管理人（初訓 12 小時、每 3 年複訓 6 小時），訂消防防護計畫，每半年至少 4 小時滅火、通報、避難訓練。遴用後 15 天內報備；沒設罰 2 萬到 30 萬。', how: ['派人受訓', '報消防局備查後按「登記完成」'] },
    { id: 'flame', ag: 4, t: '窗簾、地毯用防焰物品', law: '消防法第 11、37 條', doc: 1, on: (p) => p.area >= 300 || p.hi, na: () => '300 平方公尺以上，或在 11 層以上、地下建築物才要',
      why: '餐廳 300 平方公尺以上，或在 11 層以上建築物、地下建築物，窗簾、地毯、布幕要用有防焰標示的。', how: ['確認窗簾、地毯有防焰標示', '按「登記完成」'] },
    { id: 'gas', ag: 4, t: '桶裝瓦斯 80 公斤以上：放屋外、漏氣警報器、固定', law: '公共危險物品及可燃性高壓氣體安全管理辦法第 73-1 條', doc: 1, on: (p) => p.gas >= 80, na: (p) => (p.gas ? `桶裝瓦斯 ${p.gas} 公斤，未達 80` : '沒有用桶裝瓦斯（或在店家資料填公斤數）'),
      why: '串接 80 到 120 公斤：容器放屋外（有困難要有效通風）、嚴禁煙火標示、40°C 以下、直立固定、配管技術士安裝、軟管 ≤ 1.8 公尺、裝漏氣警報器。超過 120 公斤距離火源 2 公尺以上；超過 300 公斤要裝緊急遮斷。沒有警報器的瓦斯行不能送氣。', how: ['照清單檢查一次', '按「登記完成」'] },
    // ---------- 內政部（建管處） ----------
    { id: 'pub', ag: 5, t: '建築物公共安全檢查申報（300 平方公尺以上每年 4/1–6/30）', law: '建築法第 77、91 條；建築物公共安全檢查簽證及申報辦法', doc: 1, exp: 1, on: (p) => p.area >= 300, na: (p) => (p.area ? `營業面積 ${p.area} 平方公尺，屬 G-3 類，500 平方公尺以上才要申報` : '在店家資料填營業面積'),
      why: '餐廳 300 平方公尺以上屬 B-3 類，每年 4 月 1 日到 6 月 30 日申報；未達 300 平方公尺屬 G-3，500 平方公尺以上才要申報。沒申報罰 6 萬到 30 萬。', how: ['委託專業機構檢查簽證', '申報後按「登記完成」，到期日填明年 6/30'] },
    // ---------- 環境部（環保局） ----------
    { id: 'plastic', ag: 6, t: '不提供塑膠（含保麗龍、可分解塑膠）杯、碗、盤、餐盒', law: '資源循環推動法第 18、39 條；一次用免洗餐具限制使用對象及實施方式', doc: 1,
      why: '有店面的餐廳，內用和外帶都不能提供塑膠類的杯、碗、盤、碟、餐盒和內盤（保麗龍、生物可分解塑膠也算；杯蓋、碗蓋不算）。罰 1,200 到 6 萬，可以按次罰。',
      how: ['外帶改用紙餐盒', '確認後按「登記完成」'] },
    { id: 'smoke', ag: 6, t: '油煙防制設備：每天記錄、每月清潔', law: '餐飲業空氣污染防制設施管理辦法', doc: 1,
      on: (p) => (p.city === 'ntpc' ? p.chain || p.area >= 100 || p.seats >= 30 : p.city === 'tpe' ? p.area >= 100 : p.area >= 1000 || p.seats >= 300),
      na: (p) => (p.city === 'ntpc' ? '新北市：連鎖 2 家以上、100 平方公尺以上或 30 座以上才列管' : p.city === 'tpe' ? '臺北市：100 平方公尺以上才列管（燒烤、排餐一律列管）' : '多數縣市 1,000 平方公尺以上或 300 座以上才列管，請在店家資料選縣市'),
      why: '列管的餐廳要裝油煙處理設備，集氣罩風速上吸式每秒 0.5 公尺以上，處理設備每天記錄、每月至少清潔保養一次，紀錄保存 2 年。新北市連鎖（同品牌 2 家以上）一律列管。',
      how: ['請廠商確認設備和風速', '在今天頁加「油煙設備檢查」任務', '按「登記完成」'] },
    { id: 'waste', ag: 6, t: '廢食用油交合法回收業者；廚餘照縣市規定', law: '廢棄物清理法；應以網路傳輸方式申報廢棄物之事業公告', doc: 1,
      why: '廢食用油要交給有環保局工作證的回收業者，留收據。總公司資本額 2,500 萬元以上的連鎖餐館（含加盟店）要上網申報。廚餘照縣市規定回收。', how: ['和合法回收業者簽約', '按「登記完成」'] },
    // ---------- 國健署（衛生局） ----------
    { id: 'smoking', ag: 7, t: '室內全面禁菸：每個入口貼禁菸標示、不放菸灰缸', law: '菸害防制法第 15、18、40 條', doc: 1,
      why: '餐廳室內和員工共用的工作場所全面禁菸（電子煙、加熱菸也算）。每個入口都要有明顯的禁菸標示，不能提供菸灰缸。沒貼罰 1 萬到 5 萬，可以按次罰。', how: ['國健署健康九九網站下載標示', '每個入口都貼', '按「登記完成」'] },
    // ---------- 消保處、公平會 ----------
    { id: 'price', ag: 8, t: '服務費、最低消費、用餐時間限制要先標示', law: '消費者保護法第 13、14 條；公平交易法第 21 條', doc: 1,
      why: '有收服務費、最低消費或限制用餐時間，要寫在菜單和店裡明顯的地方，事先讓客人知道；沒寫的不能算進帳。價格標示和實際收的不同，可能違反公平交易法。', how: ['菜單和門口寫清楚', '按「登記完成」'] },
    { id: 'review', ag: 8, t: '邀請評論：不用利益換評論、不只邀請好評', law: 'Google 評論政策；公平會薦證廣告規範說明', go: 'mkt',
      why: 'Google 禁止用折扣、贈品換任何評論（好評負評都一樣），也禁止只邀請說好吃的客人。沒揭露利益關係的推薦，可能違反公平交易法。', how: ['結帳時邀請每一位客人', '不要附條件'] },
    // ---------- 個資、就業服務 ----------
    { id: 'pdpa', ag: 9, t: '個人資料：蒐集時告知、用完刪除、外洩通知當事人', law: '個人資料保護法第 8、11、12、27 條', go: 'cmp', doc: 1,
      why: '記客人或員工的個資（姓名、電話、健康檢查）要先告訴對方：誰蒐集、為什麼、用多久、怎麼用、可以要求查詢或刪除、不提供的影響。用完要刪；外洩要通知當事人。系統在客訴結案 90 天後刪除客人的姓名電話（有爭議或身體不適的保留到處理完）。',
      how: ['客訴頁記聯絡方式前，先照畫面上的告知文字說明', '員工健康檢查報告紙本鎖起來', '按「登記完成」'],
      chk: (st) => { const n = (st.cmp || []).filter((c) => c.cust && c.hold).length; return n ? { lvl: 'info', v: `${n} 件客訴保留聯絡資料中（有爭議或身體不適）` } : ok('結案 90 天後自動刪除'); } },
    { id: 'hire', ag: 9, t: '徵人：不歧視、月薪未滿 4 萬要寫薪資範圍、不扣證件', law: '就業服務法第 5、65、67 條', doc: 0,
      why: '徵人不能限制性別、年齡、婚姻、容貌、籍貫等 18 項；經常性薪資未滿 4 萬元要公開薪資範圍；不能扣留證件、收保證金，也不能要求跟工作無關的隱私資料（例如懷孕計畫、信用紀錄）。歧視罰 30 萬到 150 萬。', how: ['徵人廣告寫薪資範圍', '不寫年齡、性別限制'] },
  ];
  // 每一項的狀態：ok 符合、warn 注意、bad 要處理、todo 還沒登記、info 知道就好、na 不適用；cal 項目附下一次期限
  L.lawDoneOf = (st, id) => (st.law && st.law.done && st.law.done[id]) || null;
  L.lawStatus = (st, D) => {
    const p = L.lawProf(st);
    const n = staffN(st);
    const rows = L.LAW.filter((x) => !x.hide).map((x) => {
      const r = { id: x.id, ag: x.ag, t: x.t, go: x.go || '', doc: !!x.doc, lvl: 'info', v: '' };
      if (x.on && !x.on(p, st, n)) return { ...r, lvl: 'na', v: x.na ? x.na(p, st, n) : '不適用' };
      const calId = typeof x.cal === 'function' ? x.cal(p) : x.cal;
      if (calId && L.calRtOf(calId)) {
        const R = L.calRtOf(calId);
        const next = L.calRtNext(R.r, D.now.date);
        r.cal = calId;
        r.due = next ? L.calDue(R, next) : '';
        const left = r.due ? L.daysBetween(D.now.date, r.due) : 99;
        // 上一次的期限有沒有勾完成
        let prev = null;
        for (let k = 1; k <= 400 && !prev; k += 1) { const d = L.addDays(D.now.date, -k); if (L.calRtOn(R.r, d)) prev = d; }
        const missed = prev && prev >= (st.created || '') && !L.calDoneOf(st, calId, prev);
        r.lvl = missed ? 'warn' : left <= 14 ? 'warn' : 'ok';
        r.v = missed ? `${L.md(prev)} 那次還沒在行事曆打勾` : `下一次 ${L.dayLabel(r.due)}${left <= 14 ? `（還有 ${left} 天）` : ''}`;
      }
      if (x.doc) {
        const d = L.lawDoneOf(st, x.id);
        r.done = d;
        if (!d) { if (!x.cal) { r.lvl = 'todo'; r.v = '還沒登記完成'; } else if (!calId || r.lvl === 'ok') { r.lvl = 'todo'; r.v = `還沒登記完成；${r.v}`; } }
        else if (d.exp && d.exp < D.now.date) { r.lvl = 'bad'; r.v = `${d.exp} 已到期`; }
        else if (d.exp && L.daysBetween(D.now.date, d.exp) <= 30) { r.lvl = 'warn'; r.v = `${d.exp} 到期`; }
        else if (!calId) { r.lvl = 'ok'; r.v = `${L.md(d.date)} 登記完成${d.exp ? `，${d.exp} 到期` : ''}`; }
      }
      if (x.chk) { const c = x.chk(st, D, p); r.lvl = c.lvl; r.v = c.v; }
      return r;
    });
    const cnt = (l) => rows.filter((x) => x.lvl === l).length;
    return { p, n, rows, bad: cnt('bad'), warn: cnt('warn'), todo: cnt('todo'), ok: cnt('ok'), na: cnt('na'), info: cnt('info') };
  };
  L.lawOf = (id) => L.LAW.find((x) => x.id === id) || null;

  /* ================= 動作 ================= */
  const no = (m) => { throw new L.Oops(m); };
  const num = (x, d) => { const v = Number(x); return Number.isFinite(v) ? v : (d || 0); };
  const log = (...a) => L.logIt(...a);
  L.CITY = { ntpc: '新北市', tpe: '臺北市', other: '其他縣市' };
  if (L.def) {
    // 店家資料：業別、面積、座位、瓦斯、發票、公司或行號、縣市（決定哪些規定適用）
    L.def('lawProf', 'manager', (st, a, c) => {
      st.law = st.law || {};
      const p = { ...(st.law.p || {}) };
      if (a.kind !== undefined) { if (!L.KINDS[a.kind]) no('請選業別'); p.kind = a.kind; }
      [['seats', 2000], ['area', 100000], ['gas', 5000]].forEach(([k, mx]) => { if (a[k] !== undefined) p[k] = Math.max(0, Math.min(mx, Math.round(num(a[k])))); });
      ['hi', 'chain'].forEach((k) => { if (a[k] !== undefined) p[k] = a[k] ? 1 : 0; });
      if (a.inv !== undefined) { if (!['gui', 'small'].includes(a.inv)) no('請選發票方式'); p.inv = a.inv; }
      if (a.reg !== undefined) { if (!['co', 'firm'].includes(a.reg)) no('請選公司或行號'); p.reg = a.reg; }
      if (a.city !== undefined) { if (!L.CITY[a.city]) no('請選縣市'); p.city = a.city; }
      st.law.p = p;
      const P = L.lawProf(st);
      log(st, c.now, c.who.name, `${c.who.name} 更新店家資料（法規）`, [`${L.KINDS[P.kind].n}・${P.area || '?'} 平方公尺・${P.seats || '?'} 座・${P.inv === 'small' ? '小規模營業人' : '統一發票'}・${P.reg === 'co' ? '公司' : '行號'}・${L.CITY[P.city] || '縣市未選'}`]);
      return '已儲存店家資料';
    });
    // 登記完成（可填到期日、備註）／取消
    L.def('lawDone', 'manager', (st, a, c) => {
      const x = L.lawOf(a.id);
      if (!x || !x.doc) no('這一項不用登記');
      const date = L.isDate(a.date) ? a.date : c.now.date;
      if (date > c.now.date) no('完成日不能是未來');
      let exp = '';
      if (a.exp) { if (!L.isDate(a.exp) || a.exp <= date) no('到期日要晚於完成日'); exp = a.exp; }
      if (x.exp && !exp) no('請填到期日');
      st.law = st.law || {};
      st.law.done = st.law.done || {};
      st.law.done[x.id] = { date, by: c.me, note: L.txt(a.note, 40), ...(exp ? { exp } : {}) };
      log(st, c.now, c.who.name, `${c.who.name} 登記完成：${x.t}`, [`${date}${exp ? `，${exp} 到期` : ''}${a.note ? `：${L.txt(a.note, 40)}` : ''}`]);
      return '已登記完成';
    });
    L.def('lawUndo', 'manager', (st, a, c) => {
      const x = L.lawOf(a.id);
      if (!x || !L.lawDoneOf(st, x.id)) no('這一項沒有登記');
      delete st.law.done[x.id];
      log(st, c.now, c.who.name, `${c.who.name} 取消登記：${x.t}`, []);
      return '已取消登記';
    });
    // 教育訓練紀錄（食品衛生、安全衛生、持證廚師講習）：保存 5 年
    L.def('trainLog', 'manager', (st, a, c) => {
      if (!L.TRAIN_K[a.k]) no('請選訓練種類');
      const date = L.isDate(a.date) ? a.date : c.now.date;
      if (date > c.now.date || date < L.addDays(c.now.date, -400)) no('日期要在一年內');
      const h = Math.round(num(a.h) * 2) / 2;
      if (h < 0.5 || h > 40) no('時數要在 0.5 到 40 小時');
      const sids = [...new Set(Array.isArray(a.sids) ? a.sids : [])].filter((id) => { const s = L.staffOf(st, id); return s && s.active; });
      if (!sids.length) no('請選參加的人');
      st.train = st.train || [];
      st.seq.train = (st.seq.train || 0) + 1;
      const t = L.txt(a.t, 30) || L.TRAIN_K[a.k];
      st.train.push({ id: `tr${st.seq.train}`, date, k: a.k, h, t, sids, by: c.me });
      log(st, c.now, c.who.name, `${c.who.name} 登記${L.TRAIN_K[a.k]}：${t}`, [`${date}・${h} 小時・${sids.map((id) => L.staffOf(st, id).name).join('、')}`]);
      return `已登記 ${sids.length} 人、${h} 小時`;
    });
    L.def('trainRemove', 'manager', (st, a, c) => {
      const x = (st.train || []).find((y) => y.id === a.id) || no('找不到這筆訓練');
      st.train = st.train.filter((y) => y !== x);
      log(st, c.now, c.who.name, `${c.who.name} 刪除訓練紀錄：${x.t}`, [x.date]);
      return '已刪除';
    });
    // 薪資關帳：存工資清冊（5 年），每個人收到自己的薪資單
    L.def('payClose', 'manager', (st, a, c) => {
      const ym = String(a.ym || '');
      if (!/^\d{4}-\d{2}$/.test(ym)) no('請選月份');
      if (ym >= c.now.date.slice(0, 7)) no('這個月還沒結束，月底以後才能關帳');
      if (ym < L.addMonths(c.now.date, -13).slice(0, 7)) no('只能關一年內的月份');
      const P = L.payroll(st, ym);
      if (!P.rows.length) no('這個月沒有打卡紀錄');
      const again = !!(st.payArc && st.payArc[ym]);
      st.payArc = st.payArc || {};
      st.payArc[ym] = { at: c.now.date, t: c.now.min, by: c.me, er2: P.er2, rows: P.rows.map((r) => { const o = {}; L.payKeep.forEach((k) => { o[k] = r[k]; }); if (r.taxNote) o.taxNote = r.taxNote; return o; }) };
      P.rows.forEach((r) => L.notify(st, c.now, r.sid, `【薪資單】${+ym.slice(5)} 月：應發 ${OS.money(r.gross)}、扣除 ${OS.money(r.ded)}、實發 ${OS.money(r.net)}${again ? '（已更正）' : ''}，到「法規」頁看明細`));
      log(st, c.now, c.who.name, `${c.who.name} ${again ? '重新' : ''}關帳 ${ym} 薪資`, [`${P.rows.length} 人・應發 ${OS.money(P.gross)}・實發 ${OS.money(P.net)}`, '工資清冊保存 5 年（勞基法第 23 條）']);
      return `已關帳，${P.rows.length} 人收到薪資單`;
    });
    // 打卡標「沒休到」：休息時間也算工時（員工標自己 7 天內的；店長可以標任何人）
    L.def('attNoBreak', 'staff', (st, a, c) => {
      const x = st.att.find((y) => y.id === a.id) || no('找不到這筆打卡');
      const mgr = L.rankOf(st, c.me) >= 2;
      if (!mgr && (x.sid !== c.me || x.date < L.addDays(c.now.date, -7))) no('只能標自己 7 天內的打卡');
      if (a.nb) x.nb = 1; else delete x.nb;
      log(st, c.now, c.who.name, `${c.who.name} ${a.nb ? '標記' : '取消'}沒休到：${L.staffOf(st, x.sid).name} ${L.md(x.date)}`, [a.nb ? '休息時間算工時' : '照班長扣休息']);
      if (a.nb && !mgr) L.notify(st, c.now, 'manager', `【出勤】${c.who.name} ${L.md(x.date)} 標記沒休到：休息時間算工時`);
      return a.nb ? '已標記：休息時間算工時' : '已取消';
    });
    // 客訴保留聯絡資料（有爭議、身體不適）：不會在結案 90 天後刪
    L.def('cmpHold', 'manager', (st, a, c) => {
      const x = (st.cmp || []).find((y) => y.id === a.id) || no('找不到這件客訴');
      if (a.hold) x.hold = 1; else delete x.hold;
      log(st, c.now, c.who.name, `${c.who.name} ${a.hold ? '保留' : '取消保留'}客訴聯絡資料`, [x.id]);
      return a.hold ? '已保留聯絡資料' : '已取消保留：結案 90 天後刪除';
    });
  }
  /* ---------- 需要處理 ---------- */
  const baseAl = L.staffAlerts;
  L.staffAlerts = (st, D, add) => {
    if (baseAl) baseAl(st, D, add);
    if (!D.me || !L.calRtOf) return;
    if (!D.mgr) {
      const r = L.staffLaw(st, D.now, D.me.id);
      const b = r ? r.items.filter((x) => x.k === 'hc' && x.lvl !== 'info') : [];
      if (b.length) add('mid', 'law', /^健康檢查/.test(b[0].t) ? `你的${b[0].t}` : b[0].t, '食品從業人員每年至少檢查一次；檢查完把日期給店長登記', 1, ['staffLaw', D.me.id]);
      return;
    }
    const S = L.lawStatus(st, D);
    const b = S.rows.filter((r) => r.lvl === 'bad');
    if (b.length) add('high', 'law', `法規：${b.length} 項要處理`, b.slice(0, 2).map((r) => `${r.t}（${r.v}）`).join('；'), 2, ['lawSum', 'bad']);
    // 今天記錄的溫度超過法定標準
    const dn = (st.done && st.done[D.now.date]) || {};
    Object.entries(dn).forEach(([tid, x]) => {
      const bad = x && x.c != null ? L.tempBad(x.c, x.f) : [];
      if (!bad.length) return;
      const t = st.tasks.find((y) => y.id === tid);
      add('high', 'today', `溫度異常：${bad.join('、')}`, `${t ? t.title : '溫度紀錄'}・${OS.hm(x.at)}：高風險食材先移到正常的冰箱，找廠商檢修，記錄處理方式`, 2, ['task', tid]);
    });
  };
  // 客訴寫到身體不適：可能是食物中毒，要立即通報衛生局（食品安全衛生管理法第 7 條）
  L.SICK = /拉肚子|腹瀉|嘔吐|吐了|上吐下瀉|食物中毒|肚子痛|腹痛|不舒服|發燒|過敏|急診|送醫/;
})(typeof window !== 'undefined' ? window : globalThis);
