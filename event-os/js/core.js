/* 活動企劃營運系統：資料規格、權限、金額計算（瀏覽器和伺服器跑同一份）。
 * 這個檔案只放「規則」，不碰畫面也不碰網路：
 *   - 角色、模組、預設權限表；哪些欄位是金額（fin）、哪些是員工個資（priv）
 *   - 活動類型、狀態、跟期 8 階段、外部資源庫 12 類
 *   - 每一場活動的營收、成本、毛利；每個月的月報；客戶消費；物資耗用
 *   - 資料清洗（伺服器收到資料時用，長度、數字、陣列大小都有上限）
 * 金額一律放在紀錄的 fin 欄位，員工個資一律放在 priv 欄位：看不到金額的人，伺服器直接把 fin 拿掉，
 * 他存檔時再把舊的 fin 放回去，所以執行人員改流程表不會把報價洗掉。 */
(function init(root) {
  const EOS = root.EOS || {};
  root.EOS = EOS;

  /* ---------- 角色與權限 ---------- */
  const ROLES = [
    { k: 'owner', name: '負責人', desc: '老闆，什麼都能看、能改，也決定別人的權限' },
    { k: 'pm', name: '企劃PM', desc: '帶活動的人：提案、預算、流程、時程' },
    { k: 'sales', name: '業務', desc: '開發客戶、需求訪談、報價成交' },
    { k: 'exec', name: '執行場控', desc: '場地、廠商協調、活動當天場控' },
    { k: 'design', name: '設計行銷', desc: '主視覺、社群、照片' },
    { k: 'admin', name: '行政會計', desc: '合約、收款、記帳、採購、員工資料' },
    { k: 'part', name: '工讀臨時', desc: '活動當天的工讀生、臨時人力' },
  ];
  const MODULES = [
    { k: 'dash', name: '總覽', icon: '🏠' },
    { k: 'calendar', name: '行事曆', icon: '📅' },
    { k: 'events', name: '活動', icon: '🎉', sub: '需求單／流程表／跟期／照片' },
    { k: 'clients', name: '客戶', icon: '👨‍👩‍👧' },
    { k: 'vendors', name: '外部資源庫', icon: '🤝' },
    { k: 'supplies', name: '物資庫存', icon: '📦' },
    { k: 'templates', name: '活動範本', icon: '🧩' },
    { k: 'reports', name: '月報財務', icon: '📊' },
    { k: 'gallery', name: '照片牆', icon: '🖼️' },
    { k: 'staff', name: '員工資料', icon: '🪪' },
    { k: 'blueprint', name: '公司藍圖', icon: '🧭' },
    { k: 'library', name: '總資料庫', icon: '🗄️', sub: '匯入的原始檔案，自動分類到各項目' },
    { k: 'settings', name: '設定與權限', icon: '⚙️' },
  ];
  // E=2 可編輯、V=1 可檢視、0 看不到。順序跟 ROLES 一樣：負責人、企劃PM、業務、執行場控、設計行銷、行政會計、工讀臨時
  const MATRIX = {
    dash: [2, 1, 1, 1, 1, 1, 1],
    calendar: [2, 2, 2, 1, 1, 1, 1],
    events: [2, 2, 2, 2, 1, 1, 1],
    clients: [2, 2, 2, 1, 0, 1, 0],
    vendors: [2, 2, 1, 1, 1, 2, 0],
    supplies: [2, 2, 1, 2, 1, 2, 1],
    templates: [2, 2, 1, 1, 1, 1, 0],
    reports: [2, 1, 0, 0, 0, 1, 0],
    gallery: [2, 2, 2, 2, 2, 1, 1],
    staff: [2, 1, 1, 1, 1, 2, 1],
    blueprint: [2, 1, 1, 0, 0, 1, 0],
    library: [2, 0, 0, 0, 0, 2, 0],
    settings: [2, 0, 0, 0, 0, 0, 0],
  };
  const MONEY = [true, true, true, false, false, true, false];
  const PRIV = [true, false, false, false, false, true, false];
  function defaultPerms() {
    const out = {};
    ROLES.forEach((r, i) => {
      const m = {};
      MODULES.forEach((mod) => { m[mod.k] = MATRIX[mod.k][i]; });
      out[r.k] = { m, money: MONEY[i], priv: PRIV[i] };
    });
    return out;
  }
  // 負責人永遠是全部權限（避免老闆把自己鎖在外面）；少了的角色、模組補預設值
  function normPerms(p) {
    const d = defaultPerms();
    const out = {};
    ROLES.forEach((r) => {
      const src = (p && p[r.k]) || {};
      const m = {};
      MODULES.forEach((mod) => {
        const v = src.m && src.m[mod.k];
        m[mod.k] = [0, 1, 2].includes(v) ? v : d[r.k].m[mod.k];
      });
      out[r.k] = { m, money: typeof src.money === 'boolean' ? src.money : d[r.k].money, priv: typeof src.priv === 'boolean' ? src.priv : d[r.k].priv };
      if (r.k !== 'owner') out[r.k].m.settings = 0; // 設定與權限只有負責人
    });
    MODULES.forEach((mod) => { out.owner.m[mod.k] = 2; });
    out.owner.money = true; out.owner.priv = true;
    // 月報就是金額，看不到金額的角色也看不到月報
    ROLES.forEach((r) => { if (!out[r.k].money) out[r.k].m.reports = 0; });
    // 總資料庫的原始檔案什麼都有（金額、員工個資），兩種都看得到的角色才能開
    ROLES.forEach((r) => { if (!out[r.k].money || !out[r.k].priv) out[r.k].m.library = 0; });
    return out;
  }
  const roleOf = (k) => ROLES.find((r) => r.k === k) || ROLES[ROLES.length - 1];
  // viewer = { id, role }；perms = 已經 normPerms 過的權限表
  const level = (perms, viewer, mod) => ((perms[viewer.role] || perms.part).m[mod] || 0);
  const can = (perms, viewer, mod, lv = 1) => level(perms, viewer, mod) >= lv;
  const seesMoney = (perms, viewer) => !!(perms[viewer.role] || {}).money;
  const seesPriv = (perms, viewer) => !!(perms[viewer.role] || {}).priv;

  // 每個資料表屬於哪個模組
  const COLS = {
    clients: 'clients', events: 'events', vendors: 'vendors', supplies: 'supplies', purchases: 'supplies', templates: 'templates', staff: 'staff', schedule: 'calendar', settings: 'settings',
  };
  const COL_NAMES = Object.keys(COLS);
  // 這個人讀得到這個資料表嗎（設定大家都讀得到：公司名稱、權限表；金額照樣拿掉）
  function canRead(perms, viewer, col) {
    if (col === 'settings' || col === 'staff') return true; // 員工名單是排班、指派用的，個資另外拿掉
    if (col === 'events' && can(perms, viewer, 'calendar')) return true; // 看得到行事曆就看得到活動是哪天
    if (col === 'purchases' && !seesMoney(perms, viewer)) return false;
    return can(perms, viewer, COLS[col]);
  }
  // 拿掉看不到的部分（回傳新物件，不改原本的）
  function redact(col, rec, perms, viewer) {
    if (!rec) return rec;
    const out = { ...rec };
    if (!seesMoney(perms, viewer)) {
      delete out.fin;
      // 客人確認的合約內容有金額：看不到金額的人只看得到「誰、什麼時候確認」
      if (col === 'events') {
        delete out.signDoc;
        if (out.sign) out.sign = { name: out.sign.name, at: out.sign.at, ver: out.sign.ver };
      }
    }
    if (col === 'staff' && out.id !== viewer.id && !seesPriv(perms, viewer)) delete out.priv;
    if (col === 'settings') out.perms = normPerms(out.perms);
    return out;
  }
  // 能不能寫：員工可以改自己的資料；其他看模組權限
  function canWrite(perms, viewer, col, id) {
    if (col === 'staff' && id === viewer.id) return true;
    return can(perms, viewer, COLS[col], 2);
  }
  // 刪除：要能改，而且要看得到整筆（有金額的要能看金額、員工要能看個資），不能刪掉自己看不到的東西
  const MONEY_COLS = ['events', 'vendors', 'supplies', 'templates', 'purchases'];
  function canDelete(perms, viewer, col) {
    if (!can(perms, viewer, COLS[col], 2)) return false;
    if (MONEY_COLS.includes(col) && !seesMoney(perms, viewer)) return false;
    if (col === 'staff' && !seesPriv(perms, viewer)) return false;
    return true;
  }
  // 存檔時把對方看不到、不能改的部分放回去
  function mergeWrite(col, old, incoming, perms, viewer) {
    const out = { ...incoming };
    const keep = (k) => { if (old && old[k] !== undefined) out[k] = old[k]; else delete out[k]; };
    if (!seesMoney(perms, viewer)) keep('fin');
    if (col === 'staff') {
      const self = out.id === viewer.id;
      if (!self && !seesPriv(perms, viewer)) keep('priv');
      // 自己改自己：角色、在職狀態、職稱、部門、雇用類型只有管員工資料的人能改（不能自己升權限）
      if (self && !can(perms, viewer, 'staff', 2)) ['role', 'active', 'title', 'dept', 'empType', 'hireDate'].forEach(keep);
      if (old && old.role === 'owner' && viewer.role !== 'owner') ['role', 'active'].forEach(keep); // 只有負責人能動負責人
      if (out.role === 'owner' && viewer.role !== 'owner' && !(old && old.role === 'owner')) out.role = old ? old.role : 'part';
      if (self && old && old.role === 'owner') out.role = 'owner'; // 負責人不會不小心把自己降級
    }
    if (col === 'settings' && viewer.role !== 'owner') keep('perms');
    // 客人線上確認合約的紀錄只能由客人的確認頁寫入，同事存檔時照舊保留
    if (col === 'events') ['sign', 'signDoc', 'signLog'].forEach(keep);
    return out;
  }

  /* ---------- 活動類型、狀態、跟期 ---------- */
  const LINES = [
    { k: 'family', name: '親子家庭', color: '#B9533A' },
    { k: 'biz', name: '企業商業', color: '#2E4C6D' },
    { k: 'private', name: '私人客製', color: '#7D4F68' },
    { k: 'venue', name: '場地合作', color: '#A57F2C' },
  ];
  const TYPES = [
    { k: '抓周', line: 'family' }, { k: '收涎', line: 'family' }, { k: '性別揭曉', line: 'family' }, { k: '生日派對', line: 'family' },
    { k: '親子聚會', line: 'family' }, { k: '兒童課程', line: 'family' },
    { k: '品牌發表', line: 'biz' }, { k: '開幕活動', line: 'biz' }, { k: 'VIP活動', line: 'biz' }, { k: '企業家庭日', line: 'biz' },
    { k: '員工團建', line: 'biz' }, { k: '尾牙春酒', line: 'biz' }, { k: '記者會', line: 'biz' },
    { k: '求婚', line: 'private' }, { k: '訂婚', line: 'private' }, { k: '婚禮派對', line: 'private' }, { k: '周年紀念', line: 'private' },
    { k: '驚喜派對', line: 'private' }, { k: '私人晚宴', line: 'private' },
    { k: '場地出租', line: 'venue' }, { k: '講座課程', line: 'venue' }, { k: '品牌快閃', line: 'venue' }, { k: '異業合作', line: 'venue' },
    { k: '其他', line: 'venue' },
  ];
  const typeLine = (t) => { const x = TYPES.find((y) => y.k === t); return LINES.find((l) => l.k === (x ? x.line : 'venue')); };
  const STATUS = [
    { k: 'inquiry', name: '詢問中', color: '#8C8780' },
    { k: 'quoted', name: '已報價', color: '#A57F2C' },
    { k: 'signed', name: '已簽約', color: '#2F6E7A' },
    { k: 'prep', name: '籌備中', color: '#6A5D8E' },
    { k: 'done', name: '活動完成', color: '#4E7254' },
    { k: 'closed', name: '已結案', color: '#2B2926' },
    { k: 'cancel', name: '已取消', color: '#A8342F' },
  ];
  const statusOf = (k) => STATUS.find((s) => s.k === k) || STATUS[0];
  // 算進營收的狀態：簽約以後、沒取消
  const COUNTED = ['signed', 'prep', 'done', 'closed'];
  const counted = (ev) => COUNTED.includes(ev.status);

  const PHASES = [
    {
      n: 1, name: '詢問接洽', from: -60, to: -45, fill: '需求單', tab: 'form', tasks: ['24 小時內回覆客戶', '填寫客戶需求單', '確認日期、人數、預算', '場勘或線上看場地'],
    },
    {
      n: 2, name: '提案報價', from: -45, to: -35, fill: '報價單', tab: 'money', tasks: ['企劃提案（主題／風格／流程）', '製作報價單', '檔期保留 3 天'],
    },
    {
      n: 3, name: '簽約收訂', from: -35, to: -30, fill: '合約、收款紀錄', tab: 'money', tasks: ['簽合約', '收訂金 2,000（轉帳）', '建立活動檔、指派 PM', '問客人照片能不能公開（肖像權）', '傳方案頁給客人'],
    },
    {
      n: 4, name: '籌備規劃', from: -30, to: -14, fill: '廠商預訂、物資清單', tab: 'crew', tasks: ['主視覺設計', '預訂廠商（主持／攝影／佈置／餐飲）', '物資清點與採購', '流程表初稿'],
    },
    {
      n: 5, name: '確認定案', from: -14, to: -7, fill: '流程表、排班', tab: 'rundown', tasks: ['流程表定稿', '廠商二次確認', '印刷品送印', '人力排班'],
    },
    {
      n: 6, name: '行前準備', from: -7, to: -1, fill: '打包清單', tab: 'supplies', tasks: ['物資打包對照清單', '行前會議／彩排', '雨天與備援方案', '客戶最終確認（人數、尾款金額）', '前一天佈置'],
    },
    {
      n: 7, name: '活動執行', from: 0, to: 0, fill: '佈置照、尾款、歸還', tab: 'photos', tasks: ['進場佈置', '照流程表場控', '拍佈置照', '收尾款（現金／刷卡）', '撤場清點、物資歸位'],
    },
    {
      n: 8, name: '結案追蹤', from: 1, to: 7, fill: '成本結算、回饋', tab: 'money', tasks: ['交付照片影片', '成本結算（實際 vs 預算）', '客戶回饋', '廠商評分', '照片上傳照片牆', '社群發文／邀請評論'],
    },
  ];
  // 每個工作會帶到活動的哪一頁
  const TASK_TAB = {
    填寫客戶需求單: 'form', '確認日期、人數、預算': 'form', 製作報價單: 'money', '收訂金 2,000（轉帳）': 'money', '收尾款（現金／刷卡）': 'money', '客戶最終確認（人數、尾款金額）': 'money',
    '收訂金 30–50%': 'money', 收第二期款: 'money', 收尾款: 'money', // 舊版的工作名稱
    '成本結算（實際 vs 預算）': 'money', '預訂廠商（主持／攝影／佈置／餐飲）': 'crew', 廠商二次確認: 'crew', 人力排班: 'crew', 廠商評分: 'crew',
    '問客人照片能不能公開（肖像權）': 'photos', 傳方案頁給客人: 'info', 物資清點與採購: 'supplies', 物資打包對照清單: 'supplies', '撤場清點、物資歸位': 'supplies', 流程表初稿: 'rundown', 流程表定稿: 'rundown',
    '照流程表場控': 'rundown', 拍佈置照: 'photos', 照片上傳照片牆: 'photos',
  };

  /* ---------- 外部資源庫 ---------- */
  const VENDOR_CATS = [
    { k: 'photo', name: '影像團隊', who: '攝影師、錄影師、剪輯師', target: 5, unit: '組', mark: '影', icon: '📷' },
    { k: 'host', name: '主持團隊', who: '抓周、婚禮、商業主持人', target: 5, unit: '位', mark: '主', icon: '🎤' },
    { k: 'decor', name: '場地佈置', who: '氣球、花藝、背板設計', target: 5, unit: '家', mark: '飾', icon: '🎈' },
    { k: 'food', name: '餐飲資源', who: '外燴、甜點、蛋糕、餐車', target: 5, unit: '家', mark: '食', icon: '🍰' },
    { k: 'av', name: '硬體設備', who: '燈光、音響、舞台、LED', target: 3, unit: '家', mark: '音', icon: '🔊' },
    { k: 'show', name: '表演團隊', who: '魔術師、小丑、樂團、DJ', target: 5, unit: '組', mark: '演', icon: '🎩' },
    { k: 'crew', name: '活動人力', who: '工讀生、接待、場控', target: 10, unit: '位', mark: '人', icon: '🙋' },
    { k: 'print', name: '印刷製作', who: '海報、背板、客製禮品', target: 3, unit: '家', mark: '印', icon: '🖨️' },
    { k: 'venue', name: '場地資源', who: '飯店、餐廳、戶外場地', target: 10, unit: '家', mark: '場', icon: '🏨' },
    { k: 'teach', name: '課程師資', who: '親子老師、手作老師、講師', target: 5, unit: '位', mark: '師', icon: '🧑‍🏫' },
    { k: 'promo', name: '宣傳資源', who: 'KOL、KOC、媒體、社群', target: 10, unit: '組', mark: '宣', icon: '📣' },
    { k: 'pro', name: '專業支援', who: '保險、會計、法律顧問', target: 3, unit: '家', mark: '專', icon: '⚖️' },
  ];
  const vcat = (k) => VENDOR_CATS.find((c) => c.k === k) || VENDOR_CATS[0];
  // 外包費用參考（單次預估，非正式報價）
  const PRICE_REF = [
    { cat: 'host', item: '抓周／派對主持人', range: '2,500～5,000' },
    { cat: 'host', item: '商業活動主持人', range: '6,000～20,000' },
    { cat: 'host', item: '主持人兼總窗口統籌費（主持費另計，合作主持人報價）', range: '2,000／場' },
    { cat: 'photo', item: '平面攝影師', range: '3,000～8,000' },
    { cat: 'photo', item: '活動動態攝影', range: '6,000～15,000' },
    { cat: 'photo', item: '短影音剪輯', range: '1,500～4,000' },
    { cat: 'decor', item: '基礎氣球佈置', range: '3,000～8,000' },
    { cat: 'decor', item: '客製主題佈置', range: '10,000～30,000' },
    { cat: 'print', item: '平面主視覺設計', range: '3,000～10,000' },
    { cat: 'crew', item: '活動工讀生', range: '220～300／小時' },
    { cat: 'crew', item: '專業場控人員', range: '3,000～6,000／天' },
    { cat: 'show', item: '魔術／兒童表演', range: '4,000～15,000' },
    { cat: 'food', item: '外燴餐飲', range: '350～1,200／人' },
    { cat: 'av', item: '基礎燈光音響', range: '5,000～20,000' },
    { cat: 'av', item: '舞台及大型硬體', range: '20,000～100,000 以上' },
    { cat: 'crew', item: '撤場及清潔', range: '1,500～5,000' },
  ];
  const CREW_STATUS = ['洽詢中', '已預訂', '已確認', '已付款'];

  /* ---------- 物資、成本、員工 ---------- */
  const SUPPLY_CATS = ['文具', '氣球佈置', '抓周道具', '派對餐具', '印刷紙品', '清潔耗材', '設備器材', '包材運輸'];
  const COST_CATS = ['廠商外包', '人力', '場地', '餐飲', '印刷製作', '交通運費', '其他'];
  // 收款方式（設定裡可以改）：簽約收訂金（預設 2,000，轉帳），尾款活動當天現場付（現金或刷卡）
  const DEPOSIT = 2000;
  const BALANCE_NOTE = '活動當天付清（現金或刷卡）';
  const payRule = (settings) => {
    const f = (settings && settings.fin) || {};
    const d = Number(f.deposit);
    return { deposit: f.deposit === undefined || f.deposit === '' || !Number.isFinite(d) ? DEPOSIT : Math.max(0, d), balanceNote: String(f.balanceNote || '').trim() || BALANCE_NOTE };
  };
  const PAY_KINDS = ['訂金', '期款', '尾款', '追加'];
  const PHOTO_KINDS = ['佈置', '活動', '參考', '場勘'];
  // 肖像權：客人同不同意照片公開使用（社群、官網、提案給別的客人看）
  const CONSENT = [
    { k: '', name: '還沒問', short: '還沒問', color: '#857E74' },
    { k: 'public', name: '同意公開使用', short: '可公開', color: '#4E7254' },
    { k: 'noface', name: '可以公開，但不能拍到臉', short: '不露臉', color: '#A57F2C' },
    { k: 'private', name: '不公開，只給客人自己', short: '不公開', color: '#A8342F' },
  ];
  const consentOf = (k) => CONSENT.find((c) => c.k === (k || '')) || CONSENT[0];
  // 這張照片能不能公開：同意公開全部可以；不露臉的只有佈置照、參考圖、場勘照可以（活動照通常拍得到人）
  const photoPublic = (ev, p) => {
    const c = (ev && ev.consent) || '';
    if (c === 'public') return true;
    if (c === 'noface') return !!p && p.kind !== '活動';
    return false;
  };
  // 需求單欄位的類型（範本和每場活動都可以自己調整）
  const FORM_TYPES = [
    { v: 'text', l: '一行文字' }, { v: 'textarea', l: '多行文字' }, { v: 'number', l: '數字' }, { v: 'date', l: '日期' },
    { v: 'tel', l: '電話' }, { v: 'select', l: '單選（自己設選項）' }, { v: 'multi', l: '複選（自己設選項）' }, { v: 'yesno', l: '是／否' },
  ];
  const SCHEDULE_KINDS = [
    { k: '場勘', color: '#A57F2C' }, { k: '會議', color: '#2F6E7A' }, { k: '拍攝', color: '#7D4F68' },
    { k: '採購', color: '#6A5D8E' }, { k: '休假', color: '#8C8780' }, { k: '其他', color: '#2E4C6D' },
    { k: '諮詢', color: '#B9533A' }, { k: '參觀場地', color: '#4E7254' }, { k: '簽約', color: '#3F5E8C' },
  ];
  const DEPTS = ['經營管理', '業務開發部', '活動企劃部', '執行營運部', '品牌行銷部', '設計製作部', '行政管理部'];
  const EMP_TYPES = ['正職', '兼職', '工讀', '外包'];
  const SKILLS = ['主持', '攝影', '佈置', '氣球', '場控', '設計', '業務', '會計', '帶活動', '剪輯', '社群'];
  const AVAIL = ['平日白天', '平日晚上', '假日'];
  const PAY_TYPES = ['月薪', '時薪', '日薪', '按場'];
  // 員工要填的資料：base 大家看得到；priv 只有本人、負責人、行政會計
  const STAFF_FIELDS = {
    base: [
      { k: 'name', label: '姓名', req: true },
      { k: 'nick', label: '暱稱／英文名' },
      { k: 'title', label: '職稱' },
      { k: 'dept', label: '部門', t: 'select', opts: DEPTS },
      { k: 'empType', label: '雇用類型', t: 'select', opts: EMP_TYPES },
      { k: 'hireDate', label: '到職日', t: 'date' },
      { k: 'phone', label: '手機', req: true, t: 'tel' },
      { k: 'email', label: 'Email', t: 'email' },
      { k: 'line', label: 'LINE ID' },
      { k: 'skills', label: '專長', t: 'multi', opts: SKILLS },
      { k: 'avail', label: '可支援時段', t: 'multi', opts: AVAIL },
      { k: 'certs', label: '證照' },
      { k: 'size', label: '制服尺寸', t: 'select', opts: ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL'] },
    ],
    priv: [
      { k: 'idNo', label: '身分證字號', req: true },
      { k: 'birthday', label: '生日', t: 'date', req: true },
      { k: 'address', label: '通訊地址', req: true },
      { k: 'emgName', label: '緊急聯絡人', req: true },
      { k: 'emgPhone', label: '緊急聯絡人電話', req: true, t: 'tel' },
      { k: 'emgRel', label: '關係' },
      { k: 'payType', label: '薪資類型', t: 'select', opts: PAY_TYPES },
      { k: 'pay', label: '薪資（元）', t: 'number' },
      { k: 'bank', label: '薪轉銀行' },
      { k: 'account', label: '帳號' },
      { k: 'insured', label: '勞保健保', t: 'select', opts: ['有', '無'] },
      { k: 'pension', label: '勞退自提 %', t: 'number' },
    ],
  };
  // 員工資料填了幾成（看不到個資時只算基本資料）
  function staffCompletion(s) {
    const req = STAFF_FIELDS.base.filter((f) => f.req || ['line', 'skills'].includes(f.k)); // 職稱、部門由主管設定，不算在本人要填的
    const reqP = s.priv ? STAFF_FIELDS.priv.filter((f) => f.req) : [];
    const filled = (v) => (Array.isArray(v) ? v.length > 0 : v !== undefined && v !== null && String(v).trim() !== '');
    const total = req.length + reqP.length;
    const ok = req.filter((f) => filled(s[f.k])).length + reqP.filter((f) => filled(s.priv[f.k])).length;
    const missing = [...req.filter((f) => !filled(s[f.k])), ...reqP.filter((f) => !filled(s.priv[f.k]))].map((f) => f.label);
    return { pct: total ? Math.round((ok / total) * 100) : 100, missing };
  }

  /* ---------- 日期 ---------- */
  const pad = (n) => String(n).padStart(2, '0');
  // 台北的今天（不管裝置設定哪個時區）
  const today = (now = Date.now()) => new Date(now + 8 * 3600e3).toISOString().slice(0, 10);
  const addDays = (d, n) => { const t = new Date(`${d}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  const diffDays = (a, b) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400e3);
  const ym = (d) => String(d || '').slice(0, 7);
  const addMonths = (m, n) => { const [y, mo] = m.split('-').map(Number); const t = new Date(Date.UTC(y, mo - 1 + n, 1)); return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}`; };
  const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
  const weekday = (d) => WEEK[new Date(`${d}T00:00:00Z`).getUTCDay()];
  const uid = (p = '') => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

  /* ---------- 跟期工作 ---------- */
  // 依活動日期和範本的提前天數（lead）排出 8 階段的工作；lead 比 60 天短就等比例壓縮
  function makeTasks(date, lead = 60, extra = []) {
    const k = Math.min(1, Math.max(7, lead) / 60);
    const out = [];
    PHASES.forEach((p) => {
      p.tasks.forEach((title, i) => {
        let off;
        if (p.from < 0) {
          const from = Math.round(p.from * k); const to = Math.min(-1, Math.round(p.to * k));
          off = Math.round(from + ((to - from) * i) / Math.max(1, p.tasks.length - 1));
        } else if (p.n === 7) off = 0;
        else off = Math.min(p.to, p.from + i);
        out.push({
          id: uid('t'), phase: p.n, title, due: addDays(date, off), done: false, tab: TASK_TAB[title] || p.tab,
        });
      });
    });
    extra.forEach((x) => out.push({
      id: uid('t'), phase: x.phase || 4, title: x.title, due: addDays(date, x.offset || 0), done: false, tab: x.tab || '',
    }));
    return out.sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : a.phase - b.phase));
  }
  // 活動現在在哪個階段（照未完成的工作判斷；沒有工作就照日期）
  function phaseNow(ev, d = today()) {
    if (ev.status === 'closed') return { n: 9, name: '已結案' };
    if (ev.status === 'cancel') return { n: 0, name: '已取消' };
    // 只看有階段的工作（匯入或手動加的工作可能沒有階段，不能讓首頁壞掉）
    const open = (ev.tasks || []).filter((t) => !t.done && PHASES[t.phase - 1]).sort((a, b) => a.phase - b.phase);
    if (open.length) return PHASES[open[0].phase - 1];
    const off = diffDays(d, ev.date);
    return PHASES.find((p) => off <= p.to) || PHASES[7];
  }
  function taskStats(ev, d = today()) {
    const t = ev.tasks || [];
    const done = t.filter((x) => x.done).length;
    const late = t.filter((x) => !x.done && x.due < d).length;
    return { total: t.length, done, late, pct: t.length ? Math.round((done / t.length) * 100) : 0 };
  }

  /* ---------- 金額 ---------- */
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const sum = (arr, f) => (arr || []).reduce((s, x) => s + num(f(x)), 0);
  // 一個物資的單價：結案時鎖定的價格優先，沒有就用物資庫現在的價格
  const supplyCostOf = (ev, line, db) => {
    const fixed = ev.fin && ev.fin.supplyCosts && ev.fin.supplyCosts[line.sid];
    if (fixed !== undefined) return num(fixed);
    const s = (db.supplies || []).find((x) => x.id === line.sid);
    return s && s.fin ? num(s.fin.unitCost) : 0;
  };
  // 一場活動的錢：營收（報價 − 折扣）、各類成本、毛利、收款
  function money(ev, db) {
    const f = ev.fin || {};
    const gross = sum(f.quote, (q) => num(q.qty || 1) * num(q.price));
    const revenue = Math.max(0, gross - num(f.discount));
    const byCat = {};
    COST_CATS.forEach((c) => { byCat[c] = 0; });
    (f.costs || []).forEach((c) => { const k = COST_CATS.includes(c.cat) ? c.cat : '其他'; byCat[k] += num(c.amount); });
    // 物資只算消耗品（重複使用的道具不算進單場成本，攤提在固定成本）
    const supplyLines = (ev.supplies || []).map((l) => {
      const s = (db.supplies || []).find((x) => x.id === l.sid) || {};
      const unit = supplyCostOf(ev, l, db);
      const reuse = s.kind === '重複使用';
      return {
        sid: l.sid, name: s.name || l.name || '（已刪除的物資）', unit: s.unit || '', qty: num(l.qty), unitCost: unit, reuse, cost: reuse ? 0 : unit * num(l.qty),
      };
    });
    const supply = sum(supplyLines, (l) => l.cost);
    byCat.物資 = supply;
    const cost = Object.values(byCat).reduce((a, b) => a + b, 0);
    const paid = sum(f.pays, (p) => p.amount);
    return {
      gross, discount: num(f.discount), revenue, byCat, supply, supplyLines, cost, profit: revenue - cost,
      margin: revenue ? (revenue - cost) / revenue : 0, paid, unpaid: Math.max(0, revenue - paid), budget: num(f.budget),
    };
  }
  const fixedTotal = (settings) => sum(((settings || {}).fin || {}).fixed, (x) => x.amount);
  // 一個月的月報
  function monthReport(db, month) {
    const evs = (db.events || []).filter((e) => ym(e.date) === month);
    const live = evs.filter(counted);
    const rows = live.map((e) => ({ ev: e, m: money(e, db) })).sort((a, b) => (a.ev.date < b.ev.date ? -1 : 1));
    const revenue = sum(rows, (r) => r.m.revenue);
    const cost = sum(rows, (r) => r.m.cost);
    const byCat = { 物資: 0 };
    COST_CATS.forEach((c) => { byCat[c] = 0; });
    rows.forEach((r) => Object.keys(r.m.byCat).forEach((k) => { byCat[k] = (byCat[k] || 0) + r.m.byCat[k]; }));
    const byType = {};
    rows.forEach((r) => {
      const t = r.ev.type || '其他';
      byType[t] = byType[t] || { n: 0, revenue: 0, profit: 0 };
      byType[t].n += 1; byType[t].revenue += r.m.revenue; byType[t].profit += r.m.profit;
    });
    // 物資耗用：這個月每一樣東西用了幾個、多少錢（例如原子筆 18 支）
    const use = {};
    rows.forEach((r) => r.m.supplyLines.forEach((l) => {
      use[l.sid] = use[l.sid] || {
        sid: l.sid, name: l.name, unit: l.unit, qty: 0, cost: 0, reuse: l.reuse, events: 0,
      };
      use[l.sid].qty += l.qty; use[l.sid].cost += l.cost; use[l.sid].events += 1;
    }));
    const purchases = (db.purchases || []).filter((p) => ym(p.date) === month);
    const purchaseTotal = sum(purchases, (p) => num(p.qty) * num(p.fin && p.fin.unitCost));
    const fixed = fixedTotal(db.settings);
    const profit = revenue - cost;
    const paid = sum(rows, (r) => r.m.paid);
    return {
      month, events: evs, rows, count: live.length, cancelled: evs.filter((e) => e.status === 'cancel').length, pending: evs.filter((e) => ['inquiry', 'quoted'].includes(e.status)).length,
      revenue, cost, profit, margin: revenue ? profit / revenue : 0, byCat, byType,
      use: Object.values(use).sort((a, b) => b.cost - a.cost || b.qty - a.qty), purchases, purchaseTotal, fixed, net: profit - fixed, paid, unpaid: Math.max(0, revenue - paid),
      avgProfit: rows.length ? profit / rows.length : 0,
    };
  }
  // 損益兩平：每月固定成本 ÷ 每場平均毛利
  function breakEven(db, month, months = 3) {
    const list = [];
    for (let i = 0; i < months; i += 1) list.push(monthReport(db, addMonths(month, -i)));
    const n = sum(list, (r) => r.count);
    const avg = n ? sum(list, (r) => r.profit) / n : 0;
    const fixed = fixedTotal(db.settings);
    return {
      avg, fixed, need: avg > 0 ? Math.ceil(fixed / avg) : null, sample: n,
    };
  }
  // 客戶：辦過幾場、花了多少、幫我們賺了多少
  function clientStats(db, clientId) {
    const evs = (db.events || []).filter((e) => e.clientId === clientId).sort((a, b) => (a.date < b.date ? 1 : -1));
    const live = evs.filter(counted);
    const ms = live.map((e) => money(e, db));
    return {
      events: evs, count: live.length, spend: sum(ms, (m) => m.revenue), profit: sum(ms, (m) => m.profit), unpaid: sum(ms, (m) => m.unpaid), last: evs[0] ? evs[0].date : '',
    };
  }
  // 物資：接下來 N 天的活動還要用多少（消耗品加總；重複使用的取同一天最多的量）
  function supplyNeed(db, from, days = 30) {
    const to = addDays(from, days);
    const need = {};
    const byDay = {};
    (db.events || []).filter((e) => counted(e) && !e.stockDone && e.date >= from && e.date <= to).forEach((e) => {
      (e.supplies || []).forEach((l) => {
        const s = (db.supplies || []).find((x) => x.id === l.sid);
        if (!s) return;
        if (s.kind === '重複使用') {
          byDay[`${l.sid}|${e.date}`] = (byDay[`${l.sid}|${e.date}`] || 0) + num(l.qty);
        } else need[l.sid] = (need[l.sid] || 0) + num(l.qty);
      });
    });
    Object.keys(byDay).forEach((k) => { const [sid] = k.split('|'); need[sid] = Math.max(need[sid] || 0, byDay[k]); });
    return need;
  }
  // 外部資源庫：每一類有幾家、達標了沒、有沒有備援
  function vendorCoverage(db) {
    return VENDOR_CATS.map((c) => {
      const list = (db.vendors || []).filter((v) => v.cat === c.k && v.active !== false);
      return {
        ...c, count: list.length, ok: list.length >= c.target, backup: list.length >= 2, pct: Math.min(100, Math.round((list.length / c.target) * 100)),
      };
    });
  }
  const vendorUses = (db, id) => (db.events || []).filter((e) => (e.crew || []).some((c) => c.vendorId === id)).length;

  /* ---------- 預約（跟客人約的行程：諮詢、參觀場地、簽約…） ---------- */
  // 行程有選客戶（clientId）就是預約。狀態：待確認 → 已確認 → 已完成／沒來／已取消
  const BOOK_KINDS = ['諮詢', '參觀場地', '簽約', '場勘', '拍攝', '會議', '其他'];
  const BOOK_STATUS = [
    { k: '', name: '待確認', color: '#A57F2C' },
    { k: 'ok', name: '已確認', color: '#2F6E7A' },
    { k: 'done', name: '已完成', color: '#4E7254' },
    { k: 'noshow', name: '沒來', color: '#8C8780' },
    { k: 'cancel', name: '已取消', color: '#A8342F' },
  ];
  const bookStatusOf = (k) => BOOK_STATUS.find((s) => s.k === (k || '')) || BOOK_STATUS[0];
  const isBooking = (x) => !!(x && x.clientId);
  const liveBooking = (x) => isBooking(x) && !['cancel', 'noshow'].includes(x.status || '');
  // 營業時間（設定裡可以改）：幾點到幾點、時段一格幾分鐘、一次預約預設多久、哪幾天公休（0＝週日）
  const BOOK_RULE = {
    open: '10:00', close: '19:00', slot: 30, dur: 60, off: [],
  };
  const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
  const toMin = (t) => (HHMM.test(t || '') ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : null);
  const fromMin = (m) => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
  function bookRule(settings) {
    const b = (settings && settings.booking) || {};
    const open = toMin(b.open) !== null ? b.open : BOOK_RULE.open;
    let close = toMin(b.close) !== null ? b.close : BOOK_RULE.close;
    if (toMin(close) <= toMin(open)) close = '23:59';
    const slot = [15, 30, 60].includes(Number(b.slot)) ? Number(b.slot) : BOOK_RULE.slot;
    const dur = Math.min(480, Math.max(15, Math.round(num(b.dur) / 15) * 15 || BOOK_RULE.dur));
    const off = Array.isArray(b.off) ? [...new Set(b.off.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))] : [];
    return {
      open, close, slot, dur, off,
    };
  }
  // 一筆活動／行程佔用的時間（分鐘）；沒填時間就算整天
  function spanOf(start, end, dflt) {
    const a = toMin(start);
    if (a === null) return { all: true, a: 0, b: 24 * 60 };
    const b = toMin(end);
    return { all: false, a, b: b !== null && b > a ? b : Math.min(24 * 60, a + dflt) };
  }
  const overlap = (x, y) => x.a < y.b && y.a < x.b;
  // 這一天有哪些東西：活動（沒取消的）、預約（沒取消、沒爽約的）、同事的其他行程；ignore＝正在改的那筆
  function dayBusy(db, date, { ignore = '', rule = BOOK_RULE } = {}) {
    const out = [];
    ((db && db.events) || []).filter((e) => e.date === date && e.status !== 'cancel').forEach((e) => {
      out.push({
        kind: 'event', id: e.id, title: e.title, ...spanOf(e.start, e.end, 180), staff: [e.pmId, ...(e.staffIds || [])].filter(Boolean),
      });
    });
    ((db && db.schedule) || []).filter((x) => x.date === date && x.id !== ignore).forEach((x) => {
      if (isBooking(x) && !liveBooking(x)) return;
      out.push({
        kind: isBooking(x) ? 'booking' : 'schedule', id: x.id, title: x.title, ...spanOf(x.time, x.end, rule.dur), staff: x.staffIds || [],
      });
    });
    return out.sort((p, q) => p.a - q.a);
  }
  // 一筆預約跟誰撞到：同時段的活動或其他預約（場地只有一個）；或參加的同事那時候有別的行程
  function bookConflicts(db, b, rule = BOOK_RULE) {
    if (!b || !b.date) return [];
    const me = spanOf(b.time, b.end, rule.dur);
    const mine = new Set(b.staffIds || []);
    return dayBusy(db, b.date, { ignore: b.id, rule })
      .filter((x) => overlap(me, x) && (x.kind !== 'schedule' || x.staff.some((s) => mine.has(s))))
      .map((x) => ({ ...x, why: ({ event: '有活動', booking: '已經有預約', schedule: '同事有別的行程' })[x.kind] }));
  }
  // 這一天還空著的時段（營業時間內，扣掉活動和預約；同事自己的行程不算佔場地）；from：幾點以後（分鐘）
  function freeRanges(db, date, rule = BOOK_RULE, { dur = rule.dur, from = 0 } = {}) {
    if (rule.off.includes(new Date(`${date}T00:00:00Z`).getUTCDay())) return [];
    const start = Math.max(toMin(rule.open), from);
    const end = toMin(rule.close);
    if (start >= end) return [];
    let free = [{ a: start, b: end }];
    dayBusy(db, date, { rule }).filter((x) => x.kind !== 'schedule').forEach((x) => {
      free = free.flatMap((f) => (overlap(f, x) ? [{ a: f.a, b: x.a }, { a: x.b, b: f.b }] : [f])).filter((g) => g.b > g.a);
    });
    return free.filter((f) => f.b - f.a >= dur);
  }
  // 可以開始的時間（照時段一格一格排，例如 10:00、10:30…）
  function freeSlots(db, date, rule = BOOK_RULE, o = {}) {
    const dur = o.dur || rule.dur;
    const out = [];
    freeRanges(db, date, rule, { ...o, dur }).forEach((f) => {
      for (let t = Math.ceil(f.a / rule.slot) * rule.slot; t + dur <= f.b; t += rule.slot) out.push(fromMin(t));
    });
    return out;
  }

  /* ---------- 問卷（每場活動的需求單）：填了幾題、客人能填哪些、客人送回來的答案怎麼整理 ---------- */
  const INTERNAL_FORM = ['source']; // 內部用的題目（從哪裡知道我們），不給客人填
  const formDefOf = (ev) => (ev && Array.isArray(ev.formDef) && ev.formDef.length ? ev.formDef : (EOS.BASE_FORM || []));
  const hasValue = (v) => (Array.isArray(v) ? v.length > 0 : v !== undefined && v !== null && String(v).trim() !== '');
  function formProgress(ev) {
    const def = formDefOf(ev).filter((fd) => fd && fd.k);
    const form = (ev && ev.form) || {};
    const missing = def.filter((fd) => !hasValue(form[fd.k]));
    const done = def.length - missing.length;
    return {
      total: def.length, filled: done, missing: missing.map((fd) => fd.label), pct: def.length ? Math.round((done / def.length) * 100) : 100,
    };
  }
  const clientFormDef = (ev) => formDefOf(ev).filter((fd) => fd && fd.k && !INTERNAL_FORM.includes(fd.k)).slice(0, 80);
  // 還能讓客人填嗎（取消、結案的不行）
  const formOpen = (ev) => !!ev && !['cancel', 'closed'].includes(ev.status);
  function cleanAnswers(def, answers) {
    const src = answers && typeof answers === 'object' && !Array.isArray(answers) ? answers : {};
    const out = {};
    (def || []).forEach((fd) => {
      if (!fd || !fd.k || !Object.prototype.hasOwnProperty.call(src, fd.k)) return;
      const v = src[fd.k];
      // eslint-disable-next-line no-control-regex -- 換行、tab 以外的控制字元拿掉
      const s = (Array.isArray(v) || (v && typeof v === 'object') ? '' : String(v == null ? '' : v)).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();
      const opts = Array.isArray(fd.opts) ? fd.opts.map(String) : [];
      if (fd.t === 'textarea') out[fd.k] = s.slice(0, 2000);
      else if (fd.t === 'number') out[fd.k] = s === '' || !Number.isFinite(Number(s)) ? '' : Math.max(-1e9, Math.min(1e9, Number(s)));
      else if (fd.t === 'date') out[fd.k] = /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
      else if (fd.t === 'yesno') out[fd.k] = ['是', '否'].includes(s) ? s : '';
      else if (fd.t === 'select') out[fd.k] = !s || !opts.length || opts.includes(s) ? s.slice(0, 200) : '';
      else if (fd.t === 'multi') out[fd.k] = [...new Set((Array.isArray(v) ? v : []).map(String))].filter((x) => opts.includes(x)).slice(0, 40);
      else if (fd.t === 'stars' || fd.t === 'nps') {
        const n = Number(s);
        const [lo, hi] = fd.t === 'stars' ? [1, 5] : [0, 10];
        out[fd.k] = s !== '' && Number.isInteger(n) && n >= lo && n <= hi ? n : '';
      } else out[fd.k] = s.slice(0, 300);
    });
    return out;
  }

  /* ---------- 滿意度問卷（活動結束後傳給客人） ---------- */
  // 照片要不要公開：客人的回答對到活動的「照片能不能公開」
  const SURVEY_PHOTO = [
    { o: '可以，照片都可以公開', c: 'public' },
    { o: '可以，但只放沒拍到臉的', c: 'noface' },
    { o: '不要公開', c: 'private' },
  ];
  const SURVEY_NEXT = ['生日派對', '抓周／收涎', '親子聚會', '求婚／周年紀念', '公司活動', '場地租借', '暫時沒有'];
  const SURVEY = [
    {
      k: 'overall', label: '整體來說，這次活動您滿意嗎？', t: 'stars', req: true,
    },
    { k: 'decor', label: '佈置', t: 'stars' },
    { k: 'flow', label: '活動流程、主持', t: 'stars' },
    { k: 'service', label: '溝通和服務', t: 'stars' },
    { k: 'value', label: '價格划算', t: 'stars' },
    {
      k: 'nps', label: '您會推薦我們給親友嗎？', t: 'nps', hint: '0 是完全不會，10 是一定會',
    },
    { k: 'like', label: '最喜歡的地方', t: 'textarea' },
    { k: 'better', label: '我們可以做得更好的地方', t: 'textarea' },
    { k: 'share', label: '您的意見可以（不寫全名）放在我們的網站或社群嗎？', t: 'yesno' },
    {
      k: 'photo', label: '這次活動的照片可以讓我們公開當作品嗎？', t: 'select', opts: SURVEY_PHOTO.map((x) => x.o),
    },
    {
      k: 'next', label: '之後還想辦什麼活動嗎？', t: 'multi', opts: SURVEY_NEXT,
    },
    { k: 'nextWhen', label: '大概什麼時候？', t: 'text' },
  ];
  // 結果頁用的短名稱（星星題）
  const SURVEY_DIMS = [
    { k: 'overall', name: '整體' }, { k: 'decor', name: '佈置' }, { k: 'flow', name: '流程主持' }, { k: 'service', name: '服務' }, { k: 'value', name: '價格' },
  ];
  const STAR_WORDS = ['', '很不滿意', '不滿意', '普通', '滿意', '非常滿意'];
  // 活動那天（或之後）才能傳；取消的不行。結案了也可以傳
  const surveyOpen = (ev, day = today()) => !!ev && ev.status !== 'cancel' && /^\d{4}-\d{2}-\d{2}$/.test(ev.date || '') && ev.date <= day;
  const surveyOf = (ev) => (ev && ev.surveyAt && ev.survey && typeof ev.survey === 'object' ? ev.survey : null);
  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
  // 推薦意願：9–10 推薦、7–8 中立、0–6 不推薦
  const npsGroup = (n) => (!isNum(n) ? '' : n >= 9 ? 'pro' : n >= 7 ? 'mid' : 'low');
  // 要關心的回覆：整體 3 顆星以下，或推薦意願 6 分以下
  const surveyLow = (ev) => {
    const a = surveyOf(ev);
    return !!a && ((isNum(a.overall) && a.overall <= 3) || npsGroup(a.nps) === 'low');
  };
  const surveyConsent = (ev) => {
    const a = surveyOf(ev);
    const x = a && SURVEY_PHOTO.find((p) => p.o === a.photo);
    return x ? x.c : '';
  };
  // 該傳滿意度問卷了：活動結束 30 天內、還沒傳也還沒填
  const surveyDue = (events, day = today(), days = 30) => (events || []).filter((e) => surveyOpen(e, day) && e.date < day && e.date >= addDays(day, -days) && !e.sk && !e.surveyAt);
  function surveyStats(events) {
    const list = (events || []).filter(surveyOf);
    const sent = (events || []).filter((e) => e.sk || e.surveyAt).length;
    const avg = {};
    SURVEY_DIMS.forEach((d) => {
      const v = list.map((e) => surveyOf(e)[d.k]).filter(isNum);
      avg[d.k] = { n: v.length, avg: v.length ? Math.round((v.reduce((x, y) => x + y, 0) / v.length) * 10) / 10 : 0 };
    });
    const g = list.map((e) => npsGroup(surveyOf(e).nps)).filter(Boolean);
    const cnt = (k) => g.filter((x) => x === k).length;
    return {
      n: list.length,
      sent,
      rate: sent ? Math.round((list.length / sent) * 100) : 0,
      avg,
      nps: {
        n: g.length, pro: cnt('pro'), mid: cnt('mid'), low: cnt('low'), score: g.length ? Math.round(((cnt('pro') - cnt('low')) / g.length) * 100) : 0,
      },
      low: list.filter(surveyLow).length,
    };
  }
  const starsText = (n) => (isNum(n) && n >= 1 && n <= 5 ? '★'.repeat(n) + '☆'.repeat(5 - n) : '');

  /* ---------- 報價單與合約 ---------- */
  // 合約條款（「設定 → 報價單與合約」可以改，一行一條）；{deposit} 換成訂金金額、{balance} 換成尾款怎麼收
  const CONTRACT_TERMS = [
    '簽約時支付訂金 {deposit}，收到訂金後保留活動檔期。',
    '尾款{balance}。',
    '活動 14 天前可以免費改期一次（依檔期安排）。',
    '活動 14 天前取消，訂金可以在 6 個月內折抵其他活動；活動前 14 天內取消，訂金不退。',
    '活動 3 天前確認最終人數；人數或品項增加，依報價單單價補差額。',
    '遇到颱風、地震等天災，或政府宣布停班停課，可以免費改期。',
    '場地或道具如有人為損壞，依實際修復費用計算。',
    '活動照片依您選擇的公開方式使用；沒有同意公開的照片不會對外發布。',
  ];
  const CONTRACT_VALID = 7; // 報價有效天數
  function contractRule(settings) {
    const c = (settings && settings.contract) || {};
    const lines = String(c.terms || '').split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 30);
    const v = Number(c.valid);
    return { terms: lines.length ? lines : CONTRACT_TERMS, valid: Number.isFinite(v) && v >= 1 && v <= 90 ? Math.round(v) : CONTRACT_VALID };
  }
  const hasQuote = (ev) => !!(ev && ev.fin && (ev.fin.quote || []).some((q) => String((q && q.name) || '').trim()));
  // 線上確認合約：活動沒取消、沒結案，而且有報價項目
  const signOpen = (ev) => formOpen(ev) && hasQuote(ev);
  const comma = (n) => String(Math.round(num(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  // 統一編號：8 位數字＋檢查碼（財政部規則：各位數乘 1,2,1,2,1,2,4,1，乘積的十位加個位相加，能被 5 整除；第 7 位是 7 時加 1 也算）
  function taxIdOk(v) {
    const d = String(v == null ? '' : v).trim();
    if (!/^\d{8}$/.test(d)) return false;
    const sum = [1, 2, 1, 2, 1, 2, 4, 1].reduce((t, w, i) => { const p = Number(d[i]) * w; return t + Math.floor(p / 10) + (p % 10); }, 0);
    return sum % 5 === 0 || (d[6] === '7' && (sum + 1) % 5 === 0);
  }
  // 短短的指紋（FNV-1a）：用來看合約內容在客人確認之後有沒有改過
  function fingerprint(s) {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i += 1) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(36);
  }
  // 報價單／合約上的內容（系統的 PDF 和客人確認的頁面用同一份）
  function contractData(ev, db) {
    const st = (db && db.settings) || {};
    const pay = payRule(st);
    const rule = contractRule(st);
    const f = ev.fin || {};
    const m = money(ev, db || {});
    const form = ev.form || {};
    const client = ((db && db.clients) || []).find((c) => c.id === ev.clientId) || null;
    const s = (v, n = 120) => String(v == null ? '' : v).trim().slice(0, n);
    const dep = Math.min(pay.deposit, m.revenue);
    const fill = (t) => t.replace(/\{deposit\}/g, `${comma(dep)} 元`).replace(/\{balance\}/g, pay.balanceNote);
    const day = today();
    return {
      co: s(st.company || st.name, 60),
      tax: s(st.taxId, 20),
      cph: s(st.phone, 40),
      cad: s(st.address),
      no: `Q${String(ev.date || '').replace(/-/g, '').slice(2)}-${String(ev.id || '').slice(-4).toUpperCase()}`,
      t: s(ev.title),
      ty: s(ev.type, 20),
      d: ev.date || '',
      tm: `${ev.start || ''}${ev.end ? `–${ev.end}` : ''}`,
      vn: s(ev.venue),
      ad: s(ev.address),
      a: num(ev.adults),
      k: num(ev.kids),
      cl: s((client && client.name) || form.contact, 60),
      cc: client && form.contact && form.contact !== client.name ? s(form.contact, 60) : '',
      cp: s((client && client.phone) || form.phone, 40),
      // 跟系統算營收的方式一樣：沒寫名稱但有金額的也算進去（印成「其他項目」），總計才會對得起來
      it: (f.quote || []).filter((q) => q && (s(q.name) || num(q.price))).map((q) => ({ n: s(q.name) || '其他項目', q: num(q.qty || 1), p: num(q.price) })),
      g: m.gross,
      dc: m.discount,
      r: m.revenue,
      dep,
      bal: Math.max(0, m.revenue - dep),
      bn: pay.balanceNote,
      terms: rule.terms.map(fill),
      at: day,
      valid: addDays(day, rule.valid),
    };
  }
  // 客人確認的是「這些內容」：項目、金額、條款、日期、地點；開單日期不算
  const contractVer = (d) => fingerprint(JSON.stringify([d.t, d.d, d.tm, d.vn, d.ad, d.cl, d.it, d.g, d.dc, d.r, d.dep, d.bn, d.terms]));
  // 這場活動的合約狀態：none 還沒傳／sent 已傳還沒確認／ok 客人確認了／changed 確認後內容改過
  function signState(ev, db) {
    if (!ev) return 'none';
    if (ev.sign && ev.sign.at) return ev.sign.ver && hasQuote(ev) && ev.sign.ver !== contractVer(contractData(ev, db)) ? 'changed' : 'ok';
    return ev.gk ? 'sent' : 'none';
  }

  /* ---------- 回購提醒：老客人什麼時候該再聯絡 ---------- */
  const REPEAT_KINDS = {
    baby: { name: '寶寶／孩子生日', color: '#B9533A' },
    again: { name: '客人說還想再辦', color: '#2F6E7A' },
    yearly: { name: '週年／年度活動', color: '#7D4F68' },
  };
  const REPEAT_LEAD = 75; // 生日前幾天開始提醒（訂場地、準備佈置的時間）
  // 每年都會辦的活動：週年前幾天提醒
  const YEARLY = {
    尾牙春酒: 90, 企業家庭日: 90, 員工團建: 75, 開幕活動: 60, 品牌發表: 60, 周年紀念: 45, 求婚: 45, 訂婚: 45, 婚禮派對: 45,
  };
  const BABY_AGE = { 抓周: 12, 收涎: 4 }; // 活動那天寶寶大約幾個月大
  const okDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
  // 加幾個月（2/29、31 號這種日期會往前靠到月底）
  function addMonthsDay(d, n) {
    const [y, m, dd] = d.split('-').map(Number);
    const t = new Date(Date.UTC(y, m - 1 + n, 1));
    const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
    return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(Math.min(dd, last))}`;
  }
  // 從 base 往後算，第一個落在 [from, to] 的週年（1–15 年）
  function nextYearly(base, from, to) {
    for (let n = 1; n <= 15; n += 1) {
      const x = addMonthsDay(base, 12 * n);
      if (x > to) return null;
      if (x >= from) return { date: x, n };
    }
    return null;
  }
  function repeatList(db, day = today(), { lead = REPEAT_LEAD } = {}) {
    const evs = (db.events || []).filter((e) => e && e.status !== 'cancel' && okDay(e.date));
    const clients = db.clients || [];
    const busy = new Set(evs.filter((e) => e.date >= day && e.clientId).map((e) => e.clientId)); // 已經有排活動的客人先不打擾
    const out = new Map();
    const add = (it) => {
      const c = clients.find((x) => x.id === it.clientId);
      if (!c || busy.has(c.id) || c.noRepeat) return;
      if ((c.skip || {})[it.key]) return;
      const old = out.get(it.dedupe);
      if (old && old.due <= it.due) return;
      const log = (c.log || []).filter((l) => l && (l.d || '') >= it.from && (l.d || '') <= day).sort((a, b) => (b.d || '').localeCompare(a.d || ''));
      out.set(it.dedupe, { ...it, client: c.name, done: log.length ? log[0] : null, left: diffDays(it.due, day) });
    };
    const past = evs.filter((e) => e.clientId && e.date < day);
    past.forEach((e) => {
      const f = e.form || {};
      // 寶寶、孩子的生日
      let birth = okDay(f.babyBirth) ? f.babyBirth : '';
      if (!birth && BABY_AGE[e.type]) birth = addMonthsDay(e.date, -BABY_AGE[e.type]);
      let who = String(f.babyName || f.kidName || '').trim();
      let anchor = birth;
      if (!anchor && e.type === '生日派對') {
        anchor = e.date;
        if (num(f.age) > 0) birth = addMonthsDay(e.date, -12 * Math.round(num(f.age)));
      }
      if (anchor) {
        const nx = nextYearly(anchor, day, addDays(day, lead));
        if (nx) {
          const age = birth ? Math.round(diffDays(nx.date, birth) / 365.25) : 0;
          who = who || (e.type === '生日派對' ? '壽星' : '寶寶');
          add({
            key: `baby:${e.id}:${nx.date}`, dedupe: `baby:${e.clientId}:${who}`, kind: 'baby', clientId: e.clientId, evId: e.id, type: e.type, due: nx.date, from: addDays(nx.date, -lead),
            who, age, suggest: age === 1 ? '抓周' : '生日派對', title: `${who}${age ? ` ${nx.date.slice(5).replace('-', '/')} 滿 ${age} 歲` : ` ${nx.date.slice(5).replace('-', '/')} 生日`}`,
          });
        }
      }
      // 每年都會辦的
      const ylead = YEARLY[e.type];
      if (ylead) {
        const nx = nextYearly(e.date, day, addDays(day, ylead));
        if (nx) {
          add({
            key: `yearly:${e.id}:${nx.date}`, dedupe: `yearly:${e.clientId}:${e.type}`, kind: 'yearly', clientId: e.clientId, evId: e.id, type: e.type, due: nx.date, from: addDays(nx.date, -ylead),
            n: nx.n, suggest: e.type, title: `${e.type}${nx.n > 1 ? ` ${nx.n} 週年` : ' 一週年'}（去年 ${e.date.slice(5).replace('-', '/')}）`,
          });
        }
      }
      // 滿意度問卷說還想再辦的（一年內）
      const sv = surveyOf(e);
      const want = sv ? (sv.next || []).filter((x) => x && x !== '暫時沒有') : [];
      if (want.length) {
        const from = today(e.surveyAt) < e.date ? e.date : today(e.surveyAt);
        const due = addDays(from, 30);
        if (addDays(from, 365) >= day) {
          add({
            key: `again:${e.id}`, dedupe: `again:${e.clientId}:${e.id}`, kind: 'again', clientId: e.clientId, evId: e.id, type: e.type, due, from,
            want, when: String(sv.nextWhen || '').trim(), suggest: want[0], title: `想再辦：${want.join('、')}${sv.nextWhen ? `（${String(sv.nextWhen).trim()}）` : ''}`,
          });
        }
      }
    });
    const list = [...out.values()].sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0));
    return { open: list.filter((x) => !x.done), done: list.filter((x) => x.done), all: list };
  }
  // 老客人回購：辦過兩場以上的客人，佔辦過活動的客人幾成
  function repeatRate(db) {
    const n = {};
    (db.events || []).filter(counted).forEach((e) => { if (e.clientId) n[e.clientId] = (n[e.clientId] || 0) + 1; });
    const ids = Object.keys(n);
    const again = ids.filter((id) => n[id] >= 2).length;
    return { clients: ids.length, again, rate: ids.length ? Math.round((again / ids.length) * 100) : 0 };
  }

  /* ---------- 廠商評分、合作價格 ---------- */
  const VAGAIN = ['會', '看情況', '不會'];
  // 合作價格談到哪裡了（主持、攝影、佈置、餐飲這四類要先談定合作價）
  const DEALS = [
    { k: '', name: '還沒問', color: '#857E74' },
    { k: 'ask', name: '詢價中', color: '#A57F2C' },
    { k: 'quoted', name: '已報價', color: '#2F6E7A' },
    { k: 'set', name: '已談定', color: '#4E7254' },
  ];
  const dealOf = (k) => DEALS.find((d) => d.k === (k || '')) || DEALS[0];
  const DEAL_CATS = ['host', 'photo', 'decor', 'food'];
  // 這場活動用到的廠商：廠商人力有選的、成本有選廠商的
  const eventVendors = (ev) => [...new Set([...(ev.crew || []).map((c) => c && c.vendorId), ...(((ev.fin || {}).costs) || []).map((c) => c && c.vendorId)].filter((x) => x && ID.test(x)))];
  const rated = (ev, vid) => !!(ev.vrate && ev.vrate[vid] && num(ev.vrate[vid].score) >= 1);
  // 活動那天以後、還有廠商沒打分數
  const rateDue = (ev, day = today()) => !!ev && ev.status !== 'cancel' && okDay(ev.date) && ev.date <= day && eventVendors(ev).some((vid) => !rated(ev, vid));
  function vendorScore(db, vid) {
    const evs = (db.events || []).filter((e) => e && e.status !== 'cancel');
    const rows = evs.filter((e) => rated(e, vid)).map((e) => {
      const r = e.vrate[vid];
      return {
        ev: e, score: Math.min(5, Math.max(1, Math.round(num(r.score)))), again: VAGAIN.includes(r.again) ? r.again : '', note: String(r.note || ''), by: r.by || '', at: num(r.at),
      };
    }).sort((a, b) => (a.ev.date < b.ev.date ? 1 : -1));
    const n = rows.length;
    const avg = n ? Math.round((sum(rows, (r) => r.score) / n) * 10) / 10 : 0;
    const used = evs.filter((e) => eventVendors(e).includes(vid)).sort((a, b) => (a.date < b.date ? 1 : -1));
    const pays = [];
    evs.forEach((e) => (((e.fin || {}).costs) || []).forEach((c) => { if (c && c.vendorId === vid && num(c.amount)) pays.push({ d: e.date, evId: e.id, title: e.title, name: c.name || '', amount: num(c.amount) }); }));
    pays.sort((a, b) => (a.d < b.d ? 1 : -1));
    const paid = sum(pays, (p) => p.amount);
    const last = rows[0];
    let warn = '';
    if (last && last.again === '不會') warn = '最近一次評「不會再找」';
    else if (last && last.score <= 2) warn = `最近一次只有 ${last.score} 顆星`;
    else if (n >= 2 && avg < 3) warn = `平均只有 ${avg} 顆星`;
    return {
      n, avg, rows, uses: used.length, last: used[0] ? used[0].date : '', pays, paid, avgPaid: pays.length ? Math.round(paid / pays.length) : 0,
      again: VAGAIN.reduce((o, k) => ({ ...o, [k]: rows.filter((r) => r.again === k).length }), {}), warn,
    };
  }
  // 列表上的評分：有活動評分就用平均，沒有就用一開始填的印象分數
  const vendorRating = (db, v) => { const s = vendorScore(db, v.id); return s.n ? s.avg : num(v.rating); };

  /* ---------- 方案價目表（給客人看的網頁：/event-os/menu/） ---------- */
  // 活動範本勾「放上價目表」就會出現；價格、內容在範本裡改，網頁跟著變
  const MENU_MAX = 24;
  const MENU_PHOTO = /^(https:\/\/[^\s"'<>]{1,500}|\/event-os\/api\/img\/[a-f0-9]{32})$/;
  const menuLines = (v, max = 20) => String(v || '').split('\n').map((x) => x.trim()).filter(Boolean).slice(0, max);
  // 加購：一行一個「名稱 價格」，例如「攝影 2 小時 6000」
  const menuAddons = (v) => menuLines(v, 15).map((l) => {
    const m = /^(.*?)[\s：:＄$]*([\d,]+)\s*元?(起)?$/.exec(l);
    return m && m[1].trim() ? { n: m[1].trim().slice(0, 60), p: num(m[2].replace(/,/g, '')), from: !!m[3] } : { n: l.slice(0, 60), p: 0, from: false };
  });
  // 方案的作品集：同類型活動、客人同意公開的佈置照和活動照（參考圖、場勘照不是我們的作品；示範圖、只在某台裝置的照片不能用）
  // menu.works：''＝自動放最新 12 張、'pick'＝自己挑（menu.wpick 記「活動編號:照片編號」，最多 24 張）、'off'＝不放
  const MENU_WORKS = 12;
  const MENU_WORKS_PICK = 24;
  const WORK_KINDS = ['佈置', '活動'];
  function menuWorkPool(db, t) {
    const out = [];
    ((db && db.events) || []).filter((e) => e && t && t.type && e.type === t.type && e.status !== 'cancelled')
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
      .forEach((e) => (Array.isArray(e.photos) ? e.photos : []).forEach((p) => {
        if (!p || !p.id || !MENU_PHOTO.test(p.url || '')) return;
        const kind = p.kind || '活動';
        if (!WORK_KINDS.includes(kind) || !photoPublic(e, { ...p, kind })) return;
        // 分區只寫類型和年月，不寫客人的名字、活動名稱
        const d = String(e.date || '');
        const g = /^\d{4}-\d{2}/.test(d) ? `${e.type}・${Number(d.slice(0, 4))} 年 ${Number(d.slice(5, 7))} 月` : e.type;
        out.push({
          k: `${e.id}:${p.id}`, u: p.url, c: kind, g, e, p,
        });
      }));
    return out;
  }
  function menuWorks(db, t) {
    const m = (t && t.menu) || {};
    if (m.works === 'off') return [];
    const pool = menuWorkPool(db, t);
    let list = pool.slice(0, MENU_WORKS);
    if (m.works === 'pick') {
      const at = new Map(pool.map((x) => [x.k, x]));
      list = [...new Set(Array.isArray(m.wpick) ? m.wpick : [])].map((k) => at.get(k)).filter(Boolean).slice(0, MENU_WORKS_PICK);
    }
    return list.map((x) => ({ u: x.u, c: x.c, g: x.g }));
  }
  function menuItem(t, db) {
    const m = t.menu || {};
    const s = (v, n = 120) => String(v == null ? '' : v).trim().slice(0, n);
    const w = db ? menuWorks(db, t) : [];
    return {
      id: t.id,
      n: s(m.name || t.name, 60),
      ty: s(t.type, 20),
      p: num(m.price),
      from: m.from !== false && m.from !== 'no', // 預設價格後面加「起」
      dur: s(m.dur || (num(t.hours) ? `${num(t.hours)} 小時` : ''), 40),
      ppl: s(m.ppl, 40),
      desc: s(m.desc || t.desc, 600),
      inc: menuLines(m.inc).map((x) => x.slice(0, 80)),
      add: menuAddons(m.add),
      tag: s(m.tag, 16),
      // 封面：自己挑的那張；沒挑就用作品集的第一張
      ph: MENU_PHOTO.test(m.photo || '') ? m.photo : (w[0] ? w[0].u : ''),
      o: num(m.order),
      w,
    };
  }
  function menuData(db) {
    const st = (db && db.settings) || {};
    const mi = st.menu || {};
    const pay = payRule(st);
    const co = String(st.company || st.name || '').trim().slice(0, 60);
    const items = ((db && db.templates) || []).filter((t) => t && t.menu && t.menu.pub).map((t) => menuItem(t, db))
      .sort((a, b) => a.o - b.o || (a.n < b.n ? -1 : a.n > b.n ? 1 : 0)).slice(0, MENU_MAX);
    return {
      co,
      title: String(mi.title || '').trim().slice(0, 60) || '活動方案與價格',
      intro: String(mi.intro || '').trim().slice(0, 600),
      note: String(mi.note || '').trim().slice(0, 600),
      line: /^https:\/\/(lin\.ee|line\.me|page\.line\.me)\/[^\s"'<>]{1,200}$/.test(String(mi.line || '').trim()) ? String(mi.line).trim() : '',
      ph: String(st.phone || '').trim().slice(0, 40),
      dep: pay.deposit,
      bn: pay.balanceNote,
      items,
      at: today(),
    };
  }

  /* ---------- 清洗（伺服器收資料時用） ---------- */
  const LIMITS = {
    str: 300, text: 3000, arr: 300, photos: 200,
  };
  function cleanValue(v, depth = 0) {
    if (depth > 6) return null;
    if (v === null || v === undefined) return v;
    if (typeof v === 'string') {
      const max = v.length > LIMITS.str ? LIMITS.text : LIMITS.str;
      // eslint-disable-next-line no-control-regex -- 換行、tab 以外的控制字元拿掉
      return v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, max);
    }
    if (typeof v === 'number') return Number.isFinite(v) ? Math.max(-1e10, Math.min(1e10, v)) : 0;
    if (typeof v === 'boolean') return v;
    if (Array.isArray(v)) return v.slice(0, LIMITS.arr).map((x) => cleanValue(x, depth + 1));
    if (typeof v === 'object') {
      const out = {};
      Object.keys(v).slice(0, 120).forEach((k) => {
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') return;
        out[k.slice(0, 60)] = cleanValue(v[k], depth + 1);
      });
      return out;
    }
    return null;
  }
  /* ---------- 示範佈置照：畫出來的示意圖（不是真的照片） ---------- */
  // 示範資料用它畫圖；作品集、方案頁的線上連結只帶「第幾號、寫什麼字」（demoArtRef），客人那邊再畫一次，連結才不會太長
  const DEMO_ART = [
    ['#FCE8E1', '#E8735A', '#F6C3B5', '#FFFFFF', '#E5B04B'], ['#E6F1EF', '#1F5F5B', '#8CC2B8', '#FFFFFF', '#E5B04B'],
    ['#F7E9F1', '#B5568A', '#E8B4CF', '#FFFFFF', '#C9A7E0'], ['#FFF4DC', '#E5B04B', '#F3D58B', '#FFFFFF', '#E8735A'],
    ['#EAF0FB', '#2E7DBF', '#A9C8EE', '#FFFFFF', '#F2C14E'],
  ];
  const DEMO_MARK = '示範佈置示意圖';
  const xmlEsc = (v) => String(v).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
  }[c]));
  function demoArt(seed, label) {
    const n = Math.abs(Math.floor(Number(seed) || 0)) % 100000;
    const p = DEMO_ART[n % DEMO_ART.length];
    let r = n * 9301 + 49297;
    const rnd = () => { r = (r * 9301 + 49297) % 233280; return r / 233280; };
    const balloons = [];
    for (let i = 0; i < 34; i += 1) {
      const a = Math.PI * (i / 33);
      const rad = 210 + rnd() * 26;
      const x = 400 - Math.cos(a) * rad; const y = 330 - Math.sin(a) * rad;
      const col = [p[1], p[2], p[3], p[4]][Math.floor(rnd() * 4)];
      balloons.push(`<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${(16 + rnd() * 12).toFixed(0)}" fill="${col}" stroke="rgba(0,0,0,.06)"/>`);
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><desc>s${n}</desc><rect width="800" height="600" fill="${p[0]}"/>`
      + `<rect x="0" y="460" width="800" height="140" fill="${p[2]}" opacity=".45"/><rect x="230" y="190" width="340" height="230" rx="14" fill="${p[3]}" stroke="${p[1]}" stroke-width="4"/>`
      + `${balloons.join('')}<rect x="250" y="400" width="300" height="70" rx="8" fill="${p[1]}"/><circle cx="330" cy="385" r="18" fill="${p[4]}"/><rect x="390" y="360" width="60" height="40" rx="6" fill="${p[3]}" stroke="${p[1]}" stroke-width="3"/>`
      + `<text x="400" y="300" font-size="40" text-anchor="middle" fill="${p[1]}" font-family="sans-serif" font-weight="700">${xmlEsc(String(label == null ? '' : label).slice(0, 12))}</text>`
      + `<text x="400" y="580" font-size="18" text-anchor="middle" fill="#777" font-family="sans-serif">${DEMO_MARK}</text></svg>`;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }
  // 認出示範圖：回傳 { s: 第幾號, l: 圖上的字 }；不是示範圖回傳 null。舊的示範圖沒有編號，就用顏色找
  function demoArtRef(u) {
    if (typeof u !== 'string' || !u.startsWith('data:image/svg+xml') || u.length > 40000) return null;
    let s;
    try { s = decodeURIComponent(u.slice(u.indexOf(',') + 1)); } catch (e) { return null; }
    if (!s.includes(DEMO_MARK)) return null;
    const d = /<desc>s(\d{1,5})<\/desc>/.exec(s);
    const bg = /<rect width="800" height="600" fill="(#[0-9A-Fa-f]{6})"\/>/.exec(s);
    const seed = d ? Number(d[1]) : DEMO_ART.findIndex((p) => bg && p[0].toLowerCase() === bg[1].toLowerCase());
    if (seed < 0) return null;
    const lab = /font-weight="700">([^<]{0,80})<\/text>/.exec(s);
    const un = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" };
    return { s: seed, l: lab ? lab[1].replace(/&(amp|lt|gt|quot|apos);/g, (m) => un[m]).slice(0, 12) : '' };
  }

  const ID = /^[A-Za-z0-9_-]{1,40}$/;
  // 照片網址只接受自己的圖片或 https（不收 javascript: 之類的網址）；示範圖是 data:image/svg，比較長
  const PHOTO_URL = /^(https:\/\/|\/event-os\/api\/img\/[a-f0-9]{32}$|local:[A-Za-z0-9_-]+$|data:image\/(jpeg|png|webp|svg\+xml);)/;
  const okPhoto = (p) => p && typeof p.url === 'string' && p.url.length <= (p.url.startsWith('data:') ? 40000 : 1000) && PHOTO_URL.test(p.url);
  function clean(col, rec, id) {
    const src = rec && typeof rec === 'object' ? rec : {};
    const photos = Array.isArray(src.photos) ? src.photos : [];
    const out = cleanValue({ ...src, photos: undefined });
    delete out.photos;
    out.id = id;
    if (col === 'events') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(out.date || '')) out.date = today();
      if (!STATUS.some((s) => s.k === out.status)) out.status = 'inquiry';
      out.photos = photos.slice(0, LIMITS.photos).filter(okPhoto).map((p) => ({
        id: String(p.id || uid('p')).slice(0, 40), url: p.url, cap: cleanValue(String(p.cap || '')), kind: PHOTO_KINDS.includes(p.kind) ? p.kind : '活動', at: cleanValue(String(p.at || '')).slice(0, 10), by: cleanValue(String(p.by || '')).slice(0, 40), ...(p.demo ? { demo: true } : {}),
      }));
    }
    if (col === 'events' && !CONSENT.some((c) => c.k === (out.consent || ''))) out.consent = '';
    if (col === 'purchases' && out.receipt !== undefined && !okPhoto({ url: out.receipt })) delete out.receipt;
    if (col === 'staff' && !ROLES.some((r) => r.k === out.role)) out.role = 'part';
    if (col === 'schedule' && !BOOK_STATUS.some((b) => b.k === (out.status || ''))) out.status = '';
    if (col === 'settings' && out.perms) out.perms = normPerms(out.perms);
    return out;
  }

  /* ---------- 客人的設備與服務需求（新增客戶、活動的需求單都用） ---------- */
  // r.needs：勾了哪些（陣列）；r.needNote：每一項的注記，例如 { 麥克風: '2 支無線' }。有寫注記的也算要。
  const NEEDS = ['投影機', '布幕', '麥克風', '音響喇叭', '桌椅', '帳篷／遮陽', '主持人', '攝影', '錄影', '氣球佈置', '背板／拍照區', '餐點／外燴', '蛋糕甜點', '停車位', '嬰兒車／無障礙', '其他'];
  function needsOf(r) {
    const on = Array.isArray(r && r.needs) ? r.needs.map((x) => String(x).trim()).filter(Boolean) : [];
    const note = r && r.needNote && typeof r.needNote === 'object' && !Array.isArray(r.needNote) ? r.needNote : {};
    const noted = Object.keys(note).filter((k) => String(note[k] == null ? '' : note[k]).trim());
    const idx = (k) => { const i = NEEDS.indexOf(k); return i < 0 ? NEEDS.length - 1 : i; };
    return [...new Set([...on, ...noted])].sort((a, b) => idx(a) - idx(b))
      .map((k) => ({ k, n: String(note[k] == null ? '' : note[k]).trim() }));
  }
  const needsText = (r) => needsOf(r).map((x) => (x.k === '其他' && x.n ? x.n : x.n ? `${x.k}（${x.n}）` : x.k)).join('、');
  // 客戶 → 活動：帶過去的需求（客戶頁「幫他開新活動」、新增客戶時順便開的洽詢）
  const needsCopy = (r) => {
    const list = needsOf(r);
    return { needs: list.map((x) => x.k), needNote: Object.fromEntries(list.filter((x) => x.n).map((x) => [x.k, x.n])) };
  };

  Object.assign(EOS, {
    NEEDS, needsOf, needsText, needsCopy,
    DEPOSIT, BALANCE_NOTE, payRule,
    ROLES, MODULES, defaultPerms, normPerms, roleOf, level, can, seesMoney, seesPriv, COLS, COL_NAMES, canRead, canWrite, canDelete, redact, mergeWrite,
    LINES, TYPES, typeLine, STATUS, statusOf, COUNTED, counted, PHASES, TASK_TAB, VENDOR_CATS, vcat, PRICE_REF, CREW_STATUS,
    SUPPLY_CATS, COST_CATS, PAY_KINDS, PHOTO_KINDS, CONSENT, consentOf, photoPublic, FORM_TYPES, SCHEDULE_KINDS, DEPTS, EMP_TYPES, SKILLS, AVAIL, PAY_TYPES, STAFF_FIELDS, staffCompletion,
    pad, today, addDays, diffDays, ym, addMonths, weekday, WEEK, uid, makeTasks, phaseNow, taskStats,
    num, sum, money, fixedTotal, monthReport, breakEven, clientStats, supplyNeed, vendorCoverage, vendorUses, clean, cleanValue, ID,
    BOOK_KINDS, BOOK_STATUS, bookStatusOf, isBooking, liveBooking, BOOK_RULE, bookRule, toMin, fromMin, spanOf, dayBusy, bookConflicts, freeRanges, freeSlots,
    INTERNAL_FORM, formDefOf, hasValue, formProgress, clientFormDef, formOpen, cleanAnswers,
    SURVEY, SURVEY_PHOTO, SURVEY_NEXT, SURVEY_DIMS, STAR_WORDS, surveyOpen, surveyOf, npsGroup, surveyLow, surveyConsent, surveyDue, surveyStats, starsText,
    CONTRACT_TERMS, CONTRACT_VALID, contractRule, hasQuote, signOpen, fingerprint, contractData, contractVer, signState, comma, taxIdOk,
    REPEAT_KINDS, REPEAT_LEAD, YEARLY, BABY_AGE, addMonthsDay, nextYearly, repeatList, repeatRate,
    VAGAIN, DEALS, dealOf, DEAL_CATS, eventVendors, rated, rateDue, vendorScore, vendorRating,
    DEMO_ART, demoArt, demoArtRef,
    MENU_MAX, MENU_PHOTO, MENU_WORKS, MENU_WORKS_PICK, WORK_KINDS, menuWorkPool, menuWorks, menuLines, menuAddons, menuItem, menuData,
  });
}(typeof globalThis !== 'undefined' ? globalThis : this));
