/* 活動企劃營運系統：資料表。
 * 把系統裡的資料攤平成一張一張的表（客戶、活動、報價明細、物資……），每一列都有編號，
 * 表和表之間用編號串起來（例如 活動.客戶編號 → 客戶.編號），之後要搬進任何資料庫、
 * Google 試算表、Airtable、Notion 都可以直接匯入。
 * 同一份定義也用在「營運總彙整」網站的資料庫結構表，畫面和匯出永遠一致。
 * 只用到 EOS（core.js），瀏覽器和 Node 都能跑。 */
(function init(root) {
  const EOS = root.EOS || {};
  root.EOS = EOS;

  const list = (a) => (Array.isArray(a) ? a.filter((x) => x !== '' && x != null).join('、') : '');
  const yes = (b) => (b ? '是' : '否');
  // 滿意度：「整體 5 顆星、推薦 9 分、最喜歡：…、可以更好：…」
  const surveyText = (e) => {
    const a = EOS.surveyOf ? EOS.surveyOf(e) : null;
    if (!a) return '';
    return [a.overall ? `整體 ${a.overall} 顆星` : '', typeof a.nps === 'number' ? `推薦 ${a.nps} 分` : '', a.like ? `最喜歡：${a.like}` : '', a.better ? `可以更好：${a.better}` : ''].filter(Boolean).join('；');
  };
  // 欄位：[英文代號, 中文名稱, 類型, 說明, 旗標]；旗標 $＝要能看金額，p＝要能看個資
  const col = ([k, label, type = '文字', note = '', flag = '']) => ({
    k, label, type, note, money: flag.includes('$'), priv: flag.includes('p'),
  });
  const ID = (k, label, note) => [k, label, '編號', note];
  const DEMO = ['demo', '示範資料', '是否', '示範資料可在設定一鍵清除'];
  // 照片網址：示範圖、只存在某台裝置的照片換成文字，其他變成完整網址
  const photoUrl = (u, origin) => {
    if (!u) return '';
    if (u.startsWith('data:')) return '（示範示意圖）';
    if (u.startsWith('local:')) return '（只存在單機模式的那台裝置）';
    return u.startsWith('/') ? `${origin || ''}${u}` : u;
  };
  const eventsOf = (db) => db.events || [];
  const each = (db, key, fn) => eventsOf(db).flatMap((e) => (e[key] || []).map((x, i) => fn(x, e, i)));
  const fin = (r) => r.fin || {};

  const TABLES = [
    {
      key: 'clients', name: '客戶', desc: '每一位客戶（個人、家庭或公司）。',
      cols: [ID('id', '客戶編號', '主鍵'), ['name', '客戶名稱'], ['kind', '類型', '選項', '個人／公司'], ['contact', '聯絡人'], ['phone', '電話'], ['email', 'Email'], ['line', 'LINE'], ['source', '客戶來源'], ['address', '地址'], ['tags', '標籤', '清單'], ['note', '備註', '長文字'],
        ['next', '下次跟進', '日期', '最近一筆聯絡紀錄設的'], ['log', '聯絡紀錄', '長文字', '一筆一行：日期 方式：內容'], DEMO],
      rows: (db) => (db.clients || []).map((c) => ({
        ...c, tags: list(c.tags), log: (c.log || []).map((x) => `${x.d || ''} ${x.how || ''}：${x.note || ''}`).join('\n'), demo: yes(c.demo),
      })),
    },
    {
      key: 'events', name: '活動', desc: '每一場活動的主檔；金額欄位由報價、成本、收款明細算出來。',
      cols: [ID('id', '活動編號', '主鍵'), ['title', '活動名稱'], ['type', '活動類型', '選項'], ['status', '狀態', '選項', '詢問中→提案→簽約→籌備→結案，或取消'], ['date', '活動日期', '日期'], ['start', '開始時間', '時間'], ['end', '結束時間', '時間'],
        ID('clientId', '客戶編號', '→ 客戶.客戶編號'), ['venue', '場地'], ['address', '地址'], ['adults', '大人人數', '數字'], ['kids', '小孩人數', '數字'], ID('pmId', '負責 PM', '→ 員工.員工編號'), ['staffIds', '執行人員', '清單', '→ 員工.員工編號'], ID('templateId', '使用範本', '→ 範本.範本編號'), ['stockDone', '已扣庫存', '是否'], ['consent', '照片能不能公開', '選項', '還沒問／同意公開／可公開但不露臉／不公開（肖像權）'], ['formAt', '客人填問卷', '時間', '客人用問卷連結填需求單的時間'], ['surveyAt', '客人填滿意度', '時間', '活動後的滿意度問卷'], ['survey', '滿意度', '文字', '整體幾顆星、推薦幾分、意見'], ['notes', '備註', '長文字'],
        ['budget', '客戶預算', '金額', '', '$'], ['discount', '折扣', '金額', '', '$'], ['revenue', '營收（報價－折扣）', '金額', '算出來的', '$'], ['cost', '成本', '金額', '外包＋人力＋消耗品…，算出來的', '$'], ['profit', '毛利', '金額', '算出來的', '$'], ['paid', '已收', '金額', '算出來的', '$'], ['unpaid', '未收', '金額', '算出來的', '$'], DEMO],
      rows: (db, x) => eventsOf(db).map((e) => {
        const m = x.money && e.fin ? EOS.money(e, db) : null;
        return {
          ...e, status: EOS.statusOf(e.status).name, staffIds: list(e.staffIds), formAt: e.formAt ? new Date(Number(e.formAt) + 8 * 3600e3).toISOString().slice(0, 16).replace('T', ' ') : '', surveyAt: e.surveyAt ? new Date(Number(e.surveyAt) + 8 * 3600e3).toISOString().slice(0, 16).replace('T', ' ') : '', survey: surveyText(e), stockDone: yes(e.stockDone), consent: EOS.consentOf(e.consent).name, demo: yes(e.demo),
          ...(m ? { budget: m.budget, discount: m.discount, revenue: m.revenue, cost: m.cost, profit: m.profit, paid: m.paid, unpaid: m.unpaid } : {}),
        };
      }),
    },
    {
      key: 'event_form', name: '活動需求單', desc: '每場活動需求單上填的內容，一個欄位一列。',
      cols: [ID('eventId', '活動編號', '→ 活動.活動編號'), ['field', '欄位代號'], ['label', '欄位'], ['value', '內容', '長文字']],
      rows: (db) => eventsOf(db).flatMap((e) => (e.formDef || []).map((f) => ({ eventId: e.id, field: f.k, label: f.label, value: Array.isArray((e.form || {})[f.k]) ? list(e.form[f.k]) : (e.form || {})[f.k] })).filter((r) => r.value !== undefined && r.value !== '')),
    },
    {
      key: 'event_quote', name: '活動報價明細', desc: '報價單上的每一項。', money: true,
      cols: [ID('eventId', '活動編號', '→ 活動.活動編號'), ['item', '項目'], ['qty', '數量', '數字'], ['price', '單價', '金額', '', '$'], ['amount', '小計', '金額', '數量×單價', '$']],
      rows: (db) => eventsOf(db).flatMap((e) => (fin(e).quote || []).map((q) => ({ eventId: e.id, item: q.name, qty: EOS.num(q.qty || 1), price: EOS.num(q.price), amount: EOS.num(q.qty || 1) * EOS.num(q.price) }))),
    },
    {
      key: 'event_costs', name: '活動成本明細', desc: '外包、人力、場地、餐飲、印刷、交通等支出（消耗品另見活動物資）。', money: true,
      cols: [ID('eventId', '活動編號', '→ 活動.活動編號'), ['cat', '成本類別', '選項'], ['item', '項目'], ['amount', '金額', '金額', '', '$'], ID('vendorId', '廠商編號', '→ 廠商.廠商編號')],
      rows: (db) => eventsOf(db).flatMap((e) => (fin(e).costs || []).map((c) => ({ eventId: e.id, cat: c.cat, item: c.name, amount: EOS.num(c.amount), vendorId: c.vendorId }))),
    },
    {
      key: 'event_payments', name: '活動收款', desc: '訂金（簽約時，預設 2,000）、尾款（活動當天），有追加也記在這裡。', money: true,
      cols: [ID('eventId', '活動編號', '→ 活動.活動編號'), ['date', '收款日', '日期'], ['kind', '款項'], ['amount', '金額', '金額', '', '$'], ['note', '備註']],
      rows: (db) => eventsOf(db).flatMap((e) => (fin(e).pays || []).map((p) => ({ eventId: e.id, ...p, amount: EOS.num(p.amount) }))),
    },
    {
      key: 'event_supplies', name: '活動物資', desc: '每場活動帶出去的物資；單價是當時鎖住的價格，之後物資漲價不會改到舊帳。',
      cols: [ID('eventId', '活動編號', '→ 活動.活動編號'), ID('supplyId', '物資編號', '→ 物資.物資編號'), ['name', '物資'], ['qty', '數量', '數字'], ['unit', '單位'], ['reuse', '重複使用品', '是否', '重複使用品不算進單場成本'], ['unitCost', '單價', '金額', '', '$'], ['cost', '成本', '金額', '消耗品＝數量×單價', '$'], ['packed', '已打包', '是否'], ['back', '已歸還', '是否']],
      rows: (db, x) => eventsOf(db).flatMap((e) => {
        const lines = x.money && e.fin ? EOS.money(e, db).supplyLines : null;
        return (e.supplies || []).map((l, i) => {
          const s = (db.supplies || []).find((y) => y.id === l.sid) || {};
          const m = lines ? lines[i] : null;
          return {
            eventId: e.id, supplyId: l.sid, name: s.name || l.name || '', qty: EOS.num(l.qty), unit: s.unit || '', reuse: yes(s.kind === '重複使用'), packed: yes(l.packed), back: yes(l.back), ...(m ? { unitCost: m.unitCost, cost: m.cost } : {}),
          };
        });
      }),
    },
    {
      key: 'event_crew', name: '活動廠商人力', desc: '每場活動找了哪些廠商、進度到哪。',
      cols: [ID('eventId', '活動編號', '→ 活動.活動編號'), ['role', '職務'], ID('vendorId', '廠商編號', '→ 廠商.廠商編號'), ['status', '進度', '選項'], ['note', '備註']],
      rows: (db) => each(db, 'crew', (c, e) => ({ eventId: e.id, ...c })),
    },
    {
      key: 'event_rundown', name: '活動流程表', desc: '活動當天的流程，一個時段一列。',
      cols: [ID('eventId', '活動編號', '→ 活動.活動編號'), ['seq', '順序', '數字'], ['time', '時間', '時間'], ['what', '內容'], ['who', '負責'], ['note', '備註']],
      rows: (db) => each(db, 'rundown', (r, e, i) => ({ eventId: e.id, seq: i + 1, time: r.t, what: r.what, who: r.who, note: r.note })),
    },
    {
      key: 'event_tasks', name: '活動跟期工作', desc: '8 個階段的工作與期限。',
      cols: [ID('eventId', '活動編號', '→ 活動.活動編號'), ID('id', '工作編號'), ['phase', '階段', '數字', '1 詢問接洽 … 8 結案追蹤'], ['title', '工作'], ['due', '期限', '日期'], ['done', '完成', '是否'], ID('by', '負責人', '→ 員工.員工編號')],
      rows: (db) => each(db, 'tasks', (t, e) => ({ eventId: e.id, ...t, done: yes(t.done) })),
    },
    {
      key: 'event_photos', name: '活動照片', desc: '佈置照、活動照；網址可以直接打開。',
      cols: [ID('eventId', '活動編號', '→ 活動.活動編號'), ID('id', '照片編號'), ['url', '照片網址'], ['cap', '說明'], ['kind', '類型', '選項'], ['at', '拍攝日', '日期'], ID('by', '上傳者', '→ 員工.員工編號')],
      rows: (db, x) => each(db, 'photos', (p, e) => ({ eventId: e.id, id: p.id, url: photoUrl(p.url, x.origin), cap: p.cap, kind: p.kind, at: p.at, by: p.by })),
    },
    {
      key: 'vendors', name: '廠商', desc: '外部資源庫：12 類合作廠商。',
      cols: [ID('id', '廠商編號', '主鍵'), ['name', '廠商名稱'], ['cat', '類別', '選項'], ['contact', '聯絡人'], ['phone', '電話'], ['line', 'LINE'], ['email', 'Email'], ['area', '服務區域'], ['portfolio', '作品集連結'], ['payTerms', '付款方式'], ['cancelTerms', '取消條款'], ID('backupId', '備援廠商', '→ 廠商.廠商編號'), ['rating', '評分', '數字', '1–5'], ['active', '合作中', '是否'], ['note', '備註', '長文字'],
        ['cost', '合作價格（成本）', '金額', '', '$'], ['price', '對外售價', '金額', '', '$'], ['unit', '計價單位'], DEMO],
      rows: (db) => (db.vendors || []).map((v) => ({
        ...v, cat: EOS.vcat(v.cat).name, active: yes(v.active !== false), demo: yes(v.demo), ...(v.fin ? { cost: v.fin.cost, price: v.fin.price, unit: v.fin.unit } : {}),
      })),
    },
    {
      key: 'supplies', name: '物資', desc: '物資庫存：原子筆、氣球到音響都在這裡。',
      cols: [ID('id', '物資編號', '主鍵'), ['name', '物資'], ['cat', '分類', '選項'], ['unit', '單位'], ['kind', '消耗／重複使用', '選項'], ['stock', '庫存', '數字'], ['safety', '安全量', '數字', '低於安全量就要補貨'], ['place', '存放位置'], ['note', '備註'], ['unitCost', '單價', '金額', '', '$']],
      rows: (db) => (db.supplies || []).map((s) => ({ ...s, ...(s.fin ? { unitCost: s.fin.unitCost } : {}) })),
    },
    {
      key: 'purchases', name: '進貨紀錄', desc: '每一次進貨。',
      cols: [ID('id', '進貨編號', '主鍵'), ['date', '進貨日', '日期'], ID('supplyId', '物資編號', '→ 物資.物資編號'), ['qty', '數量', '數字'], ['from', '供應商'], ['receipt', '收據照片', '網址', '拍收據進貨時存的照片'], ['note', '備註'], ['unitCost', '單價', '金額', '', '$'], ['amount', '金額', '金額', '數量×單價', '$'], DEMO],
      rows: (db) => (db.purchases || []).map((p) => ({ ...p, supplyId: p.sid, demo: yes(p.demo), ...(p.fin ? { unitCost: p.fin.unitCost, amount: EOS.num(p.qty) * EOS.num(p.fin.unitCost) } : {}) })),
    },
    {
      key: 'templates', name: '範本', desc: '活動方案範本：開新活動時一鍵帶入物資、流程、人力與報價。',
      cols: [ID('id', '範本編號', '主鍵'), ['name', '範本名稱'], ['type', '活動類型', '選項'], ['lead', '提前幾天開始', '數字'], ['hours', '活動時數', '數字'], ['crewRoles', '需要的廠商人力', '清單'], ['desc', '說明', '長文字']],
      rows: (db) => (db.templates || []).map((t) => ({ ...t, crewRoles: list(t.crewRoles) })),
    },
    {
      key: 'template_supplies', name: '範本物資', desc: '每個範本預設帶的物資。',
      cols: [ID('templateId', '範本編號', '→ 範本.範本編號'), ID('supplyId', '物資編號', '→ 物資.物資編號'), ['qty', '數量', '數字']],
      rows: (db) => (db.templates || []).flatMap((t) => (t.supplies || []).map((l) => ({ templateId: t.id, supplyId: l.sid, qty: EOS.num(l.qty) }))),
    },
    {
      key: 'template_rundown', name: '範本流程表', desc: '每個範本預設的流程。',
      cols: [ID('templateId', '範本編號', '→ 範本.範本編號'), ['seq', '順序', '數字'], ['time', '時間', '時間'], ['what', '內容'], ['who', '負責']],
      rows: (db) => (db.templates || []).flatMap((t) => (t.rundown || []).map((r, i) => ({ templateId: t.id, seq: i + 1, time: r.t, what: r.what, who: r.who }))),
    },
    {
      key: 'template_quote', name: '範本報價', desc: '每個範本的標準報價項目。', money: true,
      cols: [ID('templateId', '範本編號', '→ 範本.範本編號'), ['item', '項目'], ['qty', '數量', '數字'], ['price', '單價', '金額', '', '$']],
      rows: (db) => (db.templates || []).flatMap((t) => (fin(t).quote || []).map((q) => ({ templateId: t.id, item: q.name, qty: EOS.num(q.qty || 1), price: EOS.num(q.price) }))),
    },
    {
      key: 'template_costs', name: '範本成本', desc: '每個範本預估的外包與人力成本。', money: true,
      cols: [ID('templateId', '範本編號', '→ 範本.範本編號'), ['cat', '成本類別', '選項'], ['item', '項目'], ['amount', '金額', '金額', '', '$']],
      rows: (db) => (db.templates || []).flatMap((t) => (fin(t).costs || []).map((c) => ({ templateId: t.id, cat: c.cat, item: c.name, amount: EOS.num(c.amount) }))),
    },
    {
      key: 'staff', name: '員工', desc: '員工資料；身分證、薪資等個資只有本人、負責人、行政會計看得到。',
      cols: [ID('id', '員工編號', '主鍵'), ['role', '系統角色', '選項', '決定權限'], ['active', '在職', '是否'],
        ...(EOS.STAFF_FIELDS ? EOS.STAFF_FIELDS.base : []).map((f) => [f.k, f.label, ({ date: '日期', multi: '清單', select: '選項', number: '數字' })[f.t] || '文字']),
        ...(EOS.STAFF_FIELDS ? EOS.STAFF_FIELDS.priv : []).map((f) => [`priv_${f.k}`, f.label, ({ date: '日期', select: '選項', number: '數字' })[f.t] || '文字', '個資', 'p']), DEMO],
      rows: (db) => (db.staff || []).map((s) => {
        const out = {
          ...s, role: EOS.roleOf(s.role).name, active: yes(s.active !== false), skills: list(s.skills), avail: list(s.avail), demo: yes(s.demo),
        };
        Object.entries(s.priv || {}).forEach(([k, v]) => { out[`priv_${k}`] = v; });
        return out;
      }),
    },
    {
      key: 'schedule', name: '行程', desc: '行事曆上的會議、場勘、拍攝、採購等行程；有選客戶的是預約（諮詢、參觀場地、簽約）。',
      cols: [ID('id', '行程編號', '主鍵'), ['date', '日期', '日期'], ['time', '開始', '時間'], ['end', '結束', '時間'], ['title', '行程'], ['kind', '類型', '選項'], ['staffIds', '參加的同事', '清單', '→ 員工.員工編號'], ID('eventId', '相關活動', '→ 活動.活動編號'), ['place', '地點'], ['note', '備註'],
        ID('clientId', '預約的客戶', '→ 客戶.客戶編號'), ['status', '預約狀態', '選項', '待確認→已確認→已完成，或沒來、取消'], DEMO],
      rows: (db) => (db.schedule || []).map((s) => ({
        ...s, staffIds: list(s.staffIds), status: EOS.isBooking(s) ? EOS.bookStatusOf(s.status).name : '', demo: yes(s.demo),
      })),
    },
    {
      key: 'fixed_costs', name: '每月固定成本', desc: '月報的淨利、損益兩平用這個算。', money: true,
      cols: [['item', '項目'], ['amount', '每月金額', '金額', '', '$']],
      rows: (db) => ((((db.settings || {}).fin) || {}).fixed || []).map((f) => ({ item: f.name, amount: EOS.num(f.amount) })),
    },
  ].map((t) => ({ ...t, cols: t.cols.map(col) }));

  // 依看的人能看到什麼，算出每張表（看不到金額的表整張不給；個資欄位看不到就拿掉）
  function buildTables(db, { money = true, priv = true, origin = '' } = {}) {
    const x = { money, priv, origin };
    return TABLES.filter((t) => money || !t.money).map((t) => {
      const cols = t.cols.filter((c) => (money || !c.money) && (priv || !c.priv));
      const rows = t.rows(db || {}, x).map((r) => cols.map((c) => (r[c.k] === undefined || r[c.k] === null ? '' : r[c.k])));
      return { ...t, cols, rows };
    });
  }

  // CSV：Excel 打開不亂碼（檔頭 BOM）；= + - @ 開頭的文字前面加 '，避免被當成公式
  function csvCell(v) {
    if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
    let s = String(v == null ? '' : v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }
  const toCsv = (rows) => `\uFEFF${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;

  // 資料表說明（資料字典）：每張表、每個欄位一列
  function dictionaryRows(tables) {
    return [['資料表', '檔名', '欄位', '英文代號', '類型', '說明'], ...tables.flatMap((t, i) => t.cols.map((c) => [t.name, fileName(t, i), c.label, c.k, c.type, c.note]))];
  }
  const fileName = (t, i) => `${String(i + 1).padStart(2, '0')}_${t.key}_${t.name}.csv`;

  /* ---------- ZIP（不壓縮，任何電腦都打得開） ---------- */
  let crcTable = null;
  function crc32(bytes) {
    if (!crcTable) {
      crcTable = new Uint32Array(256);
      for (let n = 0; n < 256; n += 1) {
        let c = n;
        for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
        crcTable[n] = c >>> 0;
      }
    }
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i += 1) c = crcTable[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  // files: [{ name, data: 字串或 Uint8Array }] → Uint8Array
  function zip(files, when = new Date()) {
    const enc = new TextEncoder();
    const dosTime = (when.getHours() << 11) | (when.getMinutes() << 5) | Math.floor(when.getSeconds() / 2);
    const dosDate = ((Math.max(1980, when.getFullYear()) - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
    const parts = []; const central = []; let offset = 0;
    files.forEach((f) => {
      const name = enc.encode(f.name);
      const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
      const crc = crc32(data);
      const head = new DataView(new ArrayBuffer(30));
      [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [8, 0, 2], [10, dosTime, 2], [12, dosDate, 2], [14, crc, 4], [18, data.length, 4], [22, data.length, 4], [26, name.length, 2], [28, 0, 2]]
        .forEach(([o, v, n]) => (n === 4 ? head.setUint32(o, v, true) : head.setUint16(o, v, true)));
      const cen = new DataView(new ArrayBuffer(46));
      [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [10, 0, 2], [12, dosTime, 2], [14, dosDate, 2], [16, crc, 4], [20, data.length, 4], [24, data.length, 4], [28, name.length, 2], [30, 0, 2], [32, 0, 2], [34, 0, 2], [36, 0, 2], [38, 0, 4], [42, offset, 4]]
        .forEach(([o, v, n]) => (n === 4 ? cen.setUint32(o, v, true) : cen.setUint16(o, v, true)));
      parts.push(new Uint8Array(head.buffer), name, data);
      central.push(new Uint8Array(cen.buffer), name);
      offset += 30 + name.length + data.length;
    });
    const cenSize = central.reduce((a, b) => a + b.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    [[0, 0x06054b50, 4], [4, 0, 2], [6, 0, 2], [8, files.length, 2], [10, files.length, 2], [12, cenSize, 4], [16, offset, 4], [20, 0, 2]]
      .forEach(([o, v, n]) => (n === 4 ? end.setUint32(o, v, true) : end.setUint16(o, v, true)));
    const all = [...parts, ...central, new Uint8Array(end.buffer)];
    const out = new Uint8Array(all.reduce((a, b) => a + b.length, 0));
    let p = 0;
    all.forEach((b) => { out.set(b, p); p += b.length; });
    return out;
  }

  // 一鍵匯出：每張表一個 CSV＋資料表說明＋說明文字（負責人另附完整 JSON 備份）
  function exportFiles(db, o = {}) {
    const tables = buildTables(db, o);
    const files = tables.map((t, i) => ({ name: fileName(t, i), data: toCsv([t.cols.map((c) => c.label), ...t.rows]) }));
    const readme = [
      `${o.company || '活動企劃公司'} 資料表匯出（${o.date || ''}）`,
      '',
      '每個 CSV 是一張資料表，第一列是欄位名稱；用 Excel、Google 試算表、Numbers 都能直接打開。',
      '表和表之間用「編號」串起來，例如「活動.客戶編號」對到「客戶.客戶編號」。',
      '「00_資料表說明.csv」列出每張表的每個欄位：中文名稱、英文代號、類型、關聯，要建資料庫時照這份開欄位就好。',
      o.backup ? '「system-backup.json」是完整備份，可以在系統「設定 → 從備份還原」整份放回去。' : '',
      money(o) ? '' : '你的角色看不到金額，所以報價、成本、收款相關的表和欄位沒有匯出。',
      '',
      '各資料表筆數：',
      ...tables.map((t) => `  ${t.name}（${t.key}）：${t.rows.length} 筆`),
    ].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\r\n');
    return [
      { name: '00_資料表說明.csv', data: toCsv(dictionaryRows(tables)) },
      ...files,
      { name: '請先看我.txt', data: `\uFEFF${readme}\r\n` },
      ...(o.backup ? [{ name: 'system-backup.json', data: JSON.stringify(o.backup, null, 1) }] : []),
    ];
  }
  function money(o) { return o.money !== false; }

  Object.assign(EOS, {
    TABLES, buildTables, toCsv, csvCell, dictionaryRows, crc32, zip, exportFiles,
  });
}(typeof globalThis !== 'undefined' ? globalThis : this));
