/* 活動企劃營運系統：總資料庫的規則（瀏覽器和伺服器跑同一份）。
 * 匯進來的檔案（Excel、CSV、Word、PDF、照片…）原檔保留、不能改；裡面的資料自動分類，加進
 * 客戶、廠商（外部資源庫）、物資、員工、活動、行程，已經有的就合併（只補空白的欄位，不蓋掉原本的）。
 *   - 表格：看欄位名稱判斷是哪一種資料、每一欄對到哪個欄位（detectSheet）
 *   - 文字、照片：交給 AI 讀成同樣格式（extractPrompt／parseExtract）
 *   - 一列（或 AI 讀出來的一筆）→ 一筆系統資料：日期、電話、金額、類別都整理好（fromFlat）
 *   - 加進各項目：同名同電話的合併、沒有的新增（planImport）
 *   - 刪掉檔案：從它新增、之後沒改過也沒被用到的一起移除；補上去的欄位清回空白（planRemove）
 * 只用到 core.js、seed.js，不碰畫面也不碰網路。 */
(function init(root) {
  const EOS = root.EOS || {};
  root.EOS = EOS;

  /* ---------- 可以匯進去的項目 ---------- */
  const TARGETS = {
    clients: { name: '客戶', mod: 'clients', page: 'client', pre: 'c' },
    vendors: { name: '廠商', mod: 'vendors', page: 'vendor', pre: 'v' },
    supplies: { name: '物資', mod: 'supplies', page: 'supply', pre: 's' },
    staff: { name: '員工', mod: 'staff', page: 'staff', pre: 'st' },
    events: { name: '活動', mod: 'events', page: 'event', pre: 'e' },
    schedule: { name: '行程', mod: 'calendar', page: 'calendar', pre: 'sc' },
  };
  const LIB_COLS = Object.keys(TARGETS);
  // 新增的順序：先客戶、員工（活動和行程要連到他們），再其他
  const ORDER = ['clients', 'staff', 'vendors', 'supplies', 'events', 'schedule'];

  /* ---------- 文字整理 ---------- */
  const str = (v) => (v === undefined || v === null ? '' : String(v));
  // 比對用：全形轉半形、小寫、拿掉空白和標點
  const norm = (s) => str(s).normalize('NFKC').toLowerCase().replace(/[\s*:()[\]【】「」『』_\-—–~～.,，、。;；/\\|#?？!！'"’“”]/g, '');
  const clip = (s, n = 300) => str(s).replace(/\r\n?/g, '\n').replace(/[ \t\u3000]+/g, ' ').trim().slice(0, n);
  const empty = (v) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && !v.length) || (typeof v === 'number' && v === 0);
  const getPath = (o, p) => p.split('.').reduce((x, k) => (x == null ? undefined : x[k]), o);
  const setPath = (o, p, v) => {
    const ks = p.split('.');
    let x = o;
    ks.slice(0, -1).forEach((k) => { if (x[k] == null || typeof x[k] !== 'object') x[k] = {}; x = x[k]; });
    x[ks[ks.length - 1]] = v;
  };

  /* ---------- 欄位：[代號, 存在哪, 類型, 可能的欄位名稱] ---------- */
  // 類型：text 一行字、note 長文字、tel 電話、email、num 數字、date 日期、time 時間、list 清單、bool 是否、rate 評分，
  //       以及各項目自己的選項（vcat 廠商類別、scat 物資分類、skind 消耗／重複使用、ckind 客戶類型、etype 活動類型……）
  const F = (k, p, t, syn) => ({ k, p: p || k, t: t || 'text', syn: syn.map(norm) });
  const FIELDS = {
    clients: [
      F('name', '', 'text', ['客戶名稱', '客戶', '客戶姓名', '客人', '客人姓名', '姓名', '名字', '名稱', '家長', '家長姓名', '公司名稱', '訂購人', 'name', 'client', 'customer']),
      F('kind', '', 'ckind', ['客戶類型', '類型', '身分', 'kind', 'type']),
      F('contact', '', 'text', ['聯絡人', '窗口', '聯絡窗口', '聯繫人', 'contact']),
      F('phone', '', 'tel', ['電話', '手機', '聯絡電話', '行動電話', '手機號碼', '電話號碼', '連絡電話', 'phone', 'mobile', 'tel']),
      F('line', '', 'text', ['line', 'lineid', 'line帳號', '賴']),
      F('email', '', 'email', ['email', 'e-mail', '信箱', '電子郵件', '電子信箱', 'mail']),
      F('source', '', 'text', ['客戶來源', '來源', '從哪裡來', '管道', '渠道', '得知管道', 'source']),
      F('taxId', '', 'text', ['統一編號', '統編', 'taxid']),
      F('address', '', 'text', ['地址', '住址', '通訊地址', '聯絡地址', 'address']),
      F('tags', '', 'list', ['標籤', 'tags', 'tag']),
      F('note', '', 'note', ['備註', '說明', '注意事項', '喜好', '附註', 'note', 'notes', 'memo', 'remark']),
    ],
    vendors: [
      F('name', '', 'text', ['廠商名稱', '廠商', '店家', '店家名稱', '品牌', '合作對象', '合作廠商', '供應商', '名稱', '姓名', '名字', '公司名稱', '老師', '攝影師', '主持人', 'vendor', 'supplier', 'name']),
      F('cat', '', 'vcat', ['資源類別', '類別', '分類', '服務項目', '服務類別', '服務', '項目類別', '專長', '類型', 'category', 'cat']),
      F('contact', '', 'text', ['聯絡人', '窗口', '聯絡窗口', 'contact']),
      F('phone', '', 'tel', ['電話', '手機', '聯絡電話', '行動電話', 'phone', 'mobile', 'tel']),
      F('line', '', 'text', ['line', 'lineid', 'line帳號']),
      F('email', '', 'email', ['email', 'e-mail', '信箱', '電子郵件', 'mail']),
      F('area', '', 'text', ['服務區域', '區域', '地區', '縣市', '服務範圍', 'area']),
      F('portfolio', '', 'text', ['作品集連結', '作品集', '作品', '網站', '連結', '網址', 'ig', 'instagram', 'fb', 'facebook', 'portfolio', 'url']),
      F('payTerms', '', 'text', ['付款方式', '付款條件', '付款', 'payterms']),
      F('cancelTerms', '', 'text', ['取消條款', '取消規定', '取消', 'cancelterms']),
      F('rating', '', 'rate', ['評分', '星等', '分數', '評價', 'rating']),
      F('cost', 'fin.cost', 'num', ['合作價格', '合作價格成本', '合作價', '成本', '進價', '底價', '報價', '價格', '費用', '單價', '價錢', 'cost', 'price']),
      F('price', 'fin.price', 'num', ['對外售價', '售價', '對外價', '建議售價', '賣價']),
      F('unit', 'fin.unit', 'text', ['計價單位', '單位', 'unit']),
      F('note', '', 'note', ['備註', '說明', '附註', '合作紀錄', 'note', 'notes', 'memo', 'remark']),
    ],
    supplies: [
      F('name', '', 'text', ['物資', '物資名稱', '物品', '物品名稱', '品名', '品項', '名稱', '商品', '商品名稱', '道具', '材料', '項目', 'item', 'name']),
      F('cat', '', 'scat', ['分類', '類別', '種類', '物資分類', 'category', 'cat']),
      F('unit', '', 'text', ['單位', 'unit']),
      F('kind', '', 'skind', ['消耗重複使用', '消耗或重複使用', '消耗品', '使用方式', '用法', 'kind']),
      F('stock', '', 'num', ['庫存', '庫存量', '數量', '現有', '現有數量', '存量', '盤點數量', '剩餘', 'qty', 'stock']),
      F('safety', '', 'num', ['安全量', '安全庫存', '最低庫存', '補貨點', '安全存量', 'safety']),
      F('place', '', 'text', ['存放位置', '位置', '放哪裡', '存放', '倉位', '放置地點', 'place', 'location']),
      F('unitCost', 'fin.unitCost', 'num', ['單價', '價格', '成本', '進價', '金額', '價錢', 'price', 'cost', 'unitcost']),
      F('note', '', 'note', ['備註', '說明', '附註', 'note', 'notes', 'memo']),
    ],
    staff: [
      F('name', '', 'text', ['姓名', '員工姓名', '員工', '同事', '名字', '人員', 'name']),
      F('nick', '', 'text', ['暱稱', '英文名', '暱稱英文名', 'nick']),
      F('title', '', 'text', ['職稱', '職位', '職務', 'title']),
      F('dept', '', 'dept', ['部門', 'dept']),
      F('empType', '', 'emptype', ['雇用類型', '僱用類型', '正職兼職', '雇用', 'emptype']),
      F('hireDate', '', 'date', ['到職日', '到職日期', '到職', '入職日', '報到日', 'hiredate']),
      F('phone', '', 'tel', ['手機', '電話', '聯絡電話', '行動電話', 'phone', 'mobile']),
      F('email', '', 'email', ['email', 'e-mail', '信箱', '電子郵件']),
      F('line', '', 'text', ['line', 'lineid']),
      F('skills', '', 'list', ['專長', '技能', 'skills']),
      F('avail', '', 'list', ['可支援時段', '可上班時段', '可上班時間', '時段', 'avail']),
      F('certs', '', 'text', ['證照', '證書', 'certs']),
      F('size', '', 'text', ['制服尺寸', '尺寸', '衣服尺寸', 'size']),
      F('idNo', 'priv.idNo', 'text', ['身分證字號', '身分證', '身份證字號', '身份證', '身分證號碼', 'idno']),
      F('birthday', 'priv.birthday', 'date', ['生日', '出生日期', '出生年月日', 'birthday']),
      F('address', 'priv.address', 'text', ['通訊地址', '地址', '戶籍地址', '住址', 'address']),
      F('emgName', 'priv.emgName', 'text', ['緊急聯絡人', '緊急聯絡人姓名']),
      F('emgPhone', 'priv.emgPhone', 'tel', ['緊急聯絡人電話', '緊急聯絡電話', '緊急電話']),
      F('emgRel', 'priv.emgRel', 'text', ['關係', '緊急聯絡人關係']),
      F('payType', 'priv.payType', 'text', ['薪資類型', '計薪方式', '薪資方式']),
      F('pay', 'priv.pay', 'num', ['薪資', '薪水', '月薪', '時薪', '日薪', '薪資元']),
      F('bank', 'priv.bank', 'text', ['薪轉銀行', '銀行', '銀行名稱']),
      F('account', 'priv.account', 'text', ['帳號', '銀行帳號', '薪轉帳號']),
      F('insured', 'priv.insured', 'text', ['勞保健保', '勞健保', '勞保']),
    ],
    events: [
      F('title', '', 'text', ['活動名稱', '活動', '活動主題', '主題', '標題', '名稱', 'title', 'event']),
      F('type', '', 'etype', ['活動類型', '類型', '種類', '活動種類', 'type']),
      F('status', '', 'estatus', ['狀態', '進度', '活動狀態', 'status']),
      F('date', '', 'date', ['活動日期', '日期', '活動日', '舉辦日期', '時間', 'date']),
      F('start', '', 'time', ['開始時間', '開始', '時段', 'start']),
      F('end', '', 'time', ['結束時間', '結束', 'end']),
      F('client', '', 'text', ['客戶', '客戶名稱', '客人', '客戶姓名', '訂購人', '家長', '主辦人', 'client']),
      F('clientPhone', '', 'tel', ['電話', '手機', '聯絡電話', '客戶電話', 'phone']),
      F('venue', '', 'text', ['場地', '地點', '活動地點', '地方', '場館', 'venue']),
      F('address', '', 'text', ['地址', '活動地址', 'address']),
      F('adults', '', 'num', ['大人', '大人人數', '成人', '成人人數', '人數', '總人數', 'adults']),
      F('kids', '', 'num', ['小孩', '小孩人數', '兒童', '兒童人數', 'kids']),
      F('pm', '', 'text', ['負責人', '負責pm', 'pm', '企劃', '承辦人']),
      F('amount', '', 'num', ['金額', '總金額', '報價', '價格', '費用', '收入', '營收', '實收', '實付', '總價', '方案金額', 'amount']),
      F('deposit', '', 'num', ['訂金', '定金', 'deposit']),
      F('notes', '', 'note', ['備註', '需求', '說明', '內容', '注意事項', 'note', 'notes', 'memo']),
    ],
    schedule: [
      F('date', '', 'date', ['日期', '行程日期', 'date']),
      F('time', '', 'time', ['時間', '開始時間', '開始', 'time', 'start']),
      F('end', '', 'time', ['結束時間', '結束', 'end']),
      F('title', '', 'text', ['行程', '行程內容', '事項', '工作事項', '主題', '標題', '項目', 'title']),
      F('kind', '', 'schkind', ['類型', '類別', '行程類型', 'kind']),
      F('staff', '', 'list', ['參加的同事', '參加人員', '參加', '人員', '負責人', '同事']),
      F('place', '', 'text', ['地點', '地方', '場地', 'place']),
      F('note', '', 'note', ['備註', '說明', 'note', 'notes']),
    ],
  };
  // 檔名、工作表名稱的提示
  const HINTS = {
    clients: ['客戶', '客人', '顧客', '會員', '名單'],
    vendors: ['廠商', '資源庫', '外部資源', '合作', '外包', '供應商', '攝影', '主持', '佈置'],
    supplies: ['物資', '庫存', '盤點', '倉庫', '道具', '耗材', '採購'],
    staff: ['員工', '人事', '同事', '人員名單', '工讀', '排班'],
    events: ['活動', '場次', '訂單', '檔期', '抓周'],
    schedule: ['行程', '行事曆', '排程'],
  };
  /* ---------- 值的整理 ---------- */
  function parseNum(v) {
    if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
    const s = str(v).normalize('NFKC').replace(/[,，\s]/g, '');
    const m = /(-?\d+(?:\.\d+)?)(萬|w|k|千)?/i.exec(s);
    if (!m) return 0;
    const n = Number(m[1]) * ({ 萬: 10000, w: 10000, W: 10000, k: 1000, K: 1000, 千: 1000 }[m[2]] || 1);
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
  }
  const pad = (n) => String(n).padStart(2, '0');
  const okDate = (y, m, d) => {
    if (!(y >= 1900 && y <= 2200 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return '';
    const t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCMonth() === m - 1 ? `${y}-${pad(m)}-${pad(d)}` : '';
  };
  // 日期：2026-01-03、2026/1/3、2026年1月3日、民國 115/1/3、20260103、Excel 的日期序號；只有月日就用 year
  function parseDate(v, year) {
    if (typeof v === 'number') {
      if (v > 20000 && v < 80000) { const t = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400e3); return t.toISOString().slice(0, 10); }
      if (v > 19000101 && v < 22001231) return okDate(Math.floor(v / 10000), Math.floor(v / 100) % 100, v % 100);
      return '';
    }
    const s = str(v).normalize('NFKC').trim();
    if (!s) return '';
    let m = /^(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})/.exec(s);
    if (m) return okDate(+m[1], +m[2], +m[3]);
    m = /^(?:民國)?\s*(\d{2,3})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})/.exec(s);
    if (m && +m[1] < 200) return okDate(+m[1] + 1911, +m[2], +m[3]);
    m = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
    if (m) return okDate(+m[1], +m[2], +m[3]);
    if (/^\d{5}(\.\d+)?$/.test(s)) return parseDate(Number(s), year);
    m = /^(\d{1,2})\s*[/.月-]\s*(\d{1,2})\s*日?/.exec(s);
    if (m && year) return okDate(year, +m[1], +m[2]);
    return '';
  }
  // 時間：14:00、下午2點、2:30PM、Excel 的時間（一天的幾分之幾）
  function parseTime(v) {
    if (typeof v === 'number') {
      if (v >= 0 && v < 1) { const mins = Math.round(v * 1440); return `${pad(Math.floor(mins / 60) % 24)}:${pad(mins % 60)}`; }
      return '';
    }
    const s = str(v).normalize('NFKC');
    const m = /(\d{1,2})\s*[:點时時]\s*(\d{1,2})?/.exec(s) || /^(\d{1,2})$/.exec(s.trim());
    if (!m) return '';
    let h = +m[1]; const mi = +(m[2] || 0);
    if (/下午|晚上|pm/i.test(s) && h < 12) h += 12;
    if (/中午/.test(s) && h < 11) h += 12;
    return h < 24 && mi < 60 ? `${pad(h)}:${pad(mi)}` : '';
  }
  // 電話：Excel 會把 0912… 存成 912…，補回 0；+886 換成 0
  function parseTel(v) {
    let s = str(typeof v === 'number' ? Math.round(v) : v).normalize('NFKC').trim();
    if (/^9\d{8}$/.test(s)) s = `0${s}`;
    s = s.replace(/^\+?886[\s-]?/, '0').replace(/^0(\d{9})$/, '0$1');
    return clip(s, 40);
  }
  const phoneKey = (p) => {
    let d = str(p).replace(/\D/g, '');
    if (d.startsWith('886')) d = `0${d.slice(3)}`;
    return d.length >= 8 ? d.slice(-9) : '';
  };
  const parseList = (v) => (Array.isArray(v) ? v : str(v).split(/[、,，;；/\n]+/)).map((x) => clip(x, 40)).filter(Boolean).slice(0, 30);
  const parseBool = (v) => (typeof v === 'boolean' ? v : /^(是|有|y|yes|true|v|✓|✔|o|ok|1|要)$/i.test(str(v).trim()));
  const parseRate = (v) => {
    const s = str(v);
    const stars = (s.match(/★/g) || []).length;
    const n = stars || parseNum(s);
    return n >= 1 && n <= 5 ? Math.round(n) : n > 5 && n <= 10 ? Math.round(n / 2) : 0;
  };

  /* ---------- 自動分類：廠商類別、物資分類、活動類型、狀態、角色 ---------- */
  const VCAT_WORDS = {
    photo: ['攝影', '錄影', '剪輯', '影像', '拍照', '婚攝', '照相', '空拍'],
    host: ['主持', '司儀', 'mc'],
    decor: ['氣球', '花藝', '背板', '佈置', '布置', '花店', '花束', '裝置'],
    food: ['外燴', '甜點', '蛋糕', '餐車', '餐飲', '便當', '點心', '飲料', '咖啡', '烘焙', '餐盒', '茶點', '桌菜'],
    av: ['燈光', '音響', '舞台', 'led', '硬體', '投影', '麥克風', '設備'],
    show: ['魔術', '小丑', '樂團', 'dj', '表演', '泡泡', '舞者', '歌手', '雜耍', '人偶'],
    crew: ['工讀', '接待', '場控', '人力', '保全', '清潔'],
    print: ['印刷', '海報', '輸出', '禮品', '大圖', '貼紙', '名片', '紙品', '客製'],
    venue: ['飯店', '餐廳', '場地', '戶外', '會館', '酒店', '莊園', '民宿', '空間'],
    teach: ['老師', '師資', '課程', '講師', '手作', '教室'],
    promo: ['kol', 'koc', '網紅', '媒體', '社群', '部落客', '廣告', '行銷', 'youtuber'],
    pro: ['保險', '會計', '法律', '律師', '記帳', '顧問', '代書'],
  };
  function guessVcat(text) {
    const s = norm(text);
    if (!s) return '';
    const byName = (EOS.VENDOR_CATS || []).find((c) => s === norm(c.name) || s === c.k);
    if (byName) return byName.k;
    let best = ''; let at = Infinity;
    Object.entries(VCAT_WORDS).forEach(([k, words]) => words.forEach((w) => { const i = s.indexOf(w); if (i >= 0 && i < at) { at = i; best = k; } }));
    return best;
  }
  const SCAT_WORDS = {
    設備器材: ['機', '音響', '麥克風', '投影', '延長線', '電池', '喇叭', '電腦', '相機', '腳架', '設備', '螢幕', '燈具'],
    抓周道具: ['抓周', '周歲', '週歲'],
    氣球佈置: ['氣球', '拱門', '打氣', '背板', '彩帶', '鋁箔', '佈置', '布置', '花圈'],
    派對餐具: ['餐具', '紙盤', '紙杯', '叉', '湯匙', '吸管', '餐巾', '紙巾', '桌巾', '杯', '盤', '筷'],
    印刷紙品: ['印刷', '卡片', '海報', '紙', '貼紙', '證書', '邀請卡', '桌卡'],
    清潔耗材: ['清潔', '垃圾袋', '酒精', '抹布', '洗手', '濕紙巾', '拖把'],
    包材運輸: ['紙箱', '箱', '袋', '推車', '包材', '膠膜', '泡泡紙', '收納'],
    文具: ['筆', '本', '膠帶', '剪刀', '釘', '尺', '文具', '便利貼', '迴紋針', '橡皮'],
  };
  const SCAT_LAST = { 設備器材: ['燈', '桌', '椅', '架'] };
  function guessScat(text) {
    const s = norm(text);
    if (!s) return '';
    const direct = (EOS.SUPPLY_CATS || []).find((c) => s === norm(c));
    if (direct) return direct;
    const hit = [...Object.entries(SCAT_WORDS), ...Object.entries(SCAT_LAST)].find(([, words]) => words.some((w) => s.includes(w)));
    return hit ? hit[0] : '';
  }
  const REUSE_CATS = ['設備器材', '抓周道具'];
  const guessSkind = (v, cat) => {
    const s = str(v);
    if (/重複|耐用|可重複|借|租|固定資產|設備/.test(s)) return '重複使用';
    if (/消耗|一次|拋棄/.test(s)) return '消耗';
    return REUSE_CATS.includes(cat) ? '重複使用' : '消耗';
  };
  const guessType = (...texts) => {
    const s = texts.map(str).join(' ');
    const t = (EOS.TYPES || []).find((x) => x.k !== '其他' && s.includes(x.k));
    if (t) return t.k;
    if (/周歲|週歲|抓週/.test(s)) return '抓周';
    if (/生日|慶生/.test(s)) return '生日派對';
    if (/婚禮|婚宴/.test(s)) return '婚禮派對';
    if (/尾牙|春酒/.test(s)) return '尾牙春酒';
    if (/團建|旅遊/.test(s)) return '員工團建';
    return '';
  };
  const STATUS_WORDS = [['cancel', /取消|延期取消|不辦/], ['closed', /結案|已結|完成結帳/], ['done', /完成|辦完|結束/], ['prep', /籌備|準備/], ['signed', /簽約|已付訂|收訂|成交|確認/], ['quoted', /報價|提案/], ['inquiry', /詢問|洽詢|接洽|考慮/]];
  const guessStatus = (v) => { const s = str(v); const m = (EOS.STATUS || []).find((x) => x.k === s || x.name === s); if (m) return m.k; const w = STATUS_WORDS.find(([, re]) => re.test(s)); return w ? w[0] : ''; };
  const ROLE_WORDS = [['admin', /行政|會計|財務|出納/], ['pm', /企劃|pm|專案|統籌/i], ['sales', /業務|銷售/], ['exec', /執行|場控|場務|倉管/], ['design', /設計|美編|行銷|社群|小編/], ['part', /工讀|臨時|兼職|實習/]];
  const guessRole = (title, empType) => { const s = `${str(title)} ${str(empType)}`; const w = ROLE_WORDS.find(([, re]) => re.test(s)); return w ? w[0] : 'part'; };
  const pickOpt = (v, opts) => { const s = norm(v); return (opts || []).find((o) => norm(o) === s) || (opts || []).find((o) => s && (s.includes(norm(o)) || norm(o).includes(s))) || ''; };

  // 一個值照類型整理
  function val(t, v, ctx) {
    switch (t) {
      case 'note': return clip(v, 3000);
      case 'tel': return parseTel(v);
      case 'email': return clip(v, 120).toLowerCase();
      case 'num': return parseNum(v);
      case 'date': return parseDate(v, ctx.year);
      case 'time': return parseTime(v);
      case 'list': return parseList(v);
      case 'bool': return parseBool(v);
      case 'rate': return parseRate(v);
      case 'vcat': return guessVcat(v) || clip(v, 40);
      case 'scat': return guessScat(v) || clip(v, 40);
      case 'skind': return clip(v, 20);
      case 'ckind': return /公司|企業|機構|協會|學校|品牌|集團/.test(str(v)) ? '企業' : /團體|社團|班/.test(str(v)) ? '團體' : /個人|家庭|家長/.test(str(v)) ? '個人' : '';
      case 'etype': return guessType(v) || clip(v, 20);
      case 'estatus': return guessStatus(v);
      case 'dept': return pickOpt(v, EOS.DEPTS) || clip(v, 20);
      case 'emptype': return pickOpt(v, EOS.EMP_TYPES) || clip(v, 20);
      case 'schkind': return pickOpt(v, (EOS.SCHEDULE_KINDS || []).map((x) => x.k)) || '其他';
      default: return clip(v);
    }
  }

  /* ---------- 一筆（欄位代號 → 值）變成系統資料 ---------- */
  // flat：{ name: '王小明', phone: '0912…', cost: '3,000' }；extra：沒對到欄位的 [[欄位名稱, 值]]，放進備註
  function fromFlat(col, flat, ctx = {}) {
    const fields = FIELDS[col];
    if (!fields || !flat || typeof flat !== 'object') return null;
    const year = ctx.year || Number(String(ctx.today || EOS.today()).slice(0, 4));
    const c = { year };
    const rec = {};
    fields.forEach((f) => {
      const raw = flat[f.k];
      if (raw === undefined || raw === null || raw === '') return;
      const v = val(f.t, raw, c);
      if (empty(v) && !(f.t === 'num' && Number(v) === 0 && /^0+$/.test(str(raw).trim()))) return;
      setPath(rec, f.p, v);
    });
    const extra = (ctx.extra || []).filter(([h, v]) => clip(h, 40) && !empty(clip(v, 500)));
    const extraText = extra.map(([h, v]) => `${clip(h, 40)}：${clip(v, 500)}`).join('\n');
    const addNote = (k) => { if (extraText) rec[k] = [rec[k], extraText].filter(Boolean).join('\n').slice(0, 3000); };

    if (col === 'clients') {
      if (!rec.name) rec.name = rec.contact || '';
      if (!rec.name) return null;
      if (!rec.kind) rec.kind = /公司|企業|有限|股份|協會|學校|集團/.test(rec.name) ? '企業' : '個人';
      addNote('note');
      return rec;
    }
    if (col === 'vendors') {
      if (!rec.name) rec.name = rec.contact || '';
      if (!rec.name) return null;
      const k = (EOS.VENDOR_CATS || []).some((x) => x.k === rec.cat) ? rec.cat : guessVcat(`${rec.cat || ''} ${rec.name} ${rec.note || ''} ${extraText}`);
      if (!k && rec.cat) rec.note = [rec.note, `類別：${rec.cat}`].filter(Boolean).join('\n');
      rec.cat = k || ctx.vcat || 'crew';
      rec.active = true;
      if (!rec.rating) delete rec.rating;
      addNote('note');
      return rec;
    }
    if (col === 'supplies') {
      if (!rec.name) return null;
      const cat = (EOS.SUPPLY_CATS || []).includes(rec.cat) ? rec.cat : guessScat(`${rec.cat || ''} ${rec.name}`);
      if (!cat && rec.cat) rec.note = [rec.note, `分類：${rec.cat}`].filter(Boolean).join('\n');
      rec.cat = cat || ctx.scat || '設備器材';
      rec.kind = guessSkind(rec.kind, rec.cat);
      if (!rec.unit) rec.unit = '個';
      rec.stock = EOS.num(rec.stock); rec.safety = EOS.num(rec.safety);
      addNote('note');
      return rec;
    }
    if (col === 'staff') {
      if (!rec.name) return null;
      rec.role = guessRole(rec.title, rec.empType);
      rec.active = true;
      ['skills', 'avail'].forEach((k) => { if (!Array.isArray(rec[k])) rec[k] = []; });
      if (!rec.priv) rec.priv = {};
      return rec;
    }
    if (col === 'events') {
      if (!rec.date) return null;
      const out = {
        title: rec.title || '', type: (EOS.TYPES || []).some((x) => x.k === rec.type) ? rec.type : guessType(rec.type, rec.title, rec.notes) || '其他', status: rec.status || '', date: rec.date,
        start: rec.start || '', end: rec.end || '', venue: rec.venue || '', address: rec.address || '', adults: EOS.num(rec.adults), kids: EOS.num(rec.kids), notes: rec.notes || '',
        _client: rec.client || '', _phone: rec.clientPhone || '', _pm: rec.pm || '', _amount: EOS.num(rec.amount), _deposit: EOS.num(rec.deposit),
      };
      if (!out.title) out.title = [out._client, out.type !== '其他' ? out.type : '活動'].filter(Boolean).join(' ');
      if (rec.type && !(EOS.TYPES || []).some((x) => x.k === rec.type) && out.type === '其他') out.notes = [out.notes, `類型：${rec.type}`].filter(Boolean).join('\n');
      if (extraText) out.notes = [out.notes, extraText].filter(Boolean).join('\n').slice(0, 3000);
      return out;
    }
    if (col === 'schedule') {
      if (!rec.date || !rec.title) return null;
      const out = {
        date: rec.date, time: rec.time || '', end: rec.end || '', title: rec.title,
        kind: rec.kind && rec.kind !== '其他' ? rec.kind : ((EOS.SCHEDULE_KINDS || []).find((x) => x.k !== '其他' && rec.title.includes(x.k)) || { k: rec.kind || '其他' }).k, place: rec.place || '', note: rec.note || '', _staff: rec.staff || [],
      };
      if (extraText) out.note = [out.note, extraText].filter(Boolean).join('\n').slice(0, 3000);
      return out;
    }
    return null;
  }

  /* ---------- 表格：看欄位名稱判斷是哪種資料 ---------- */
  // 一個欄位名稱對到某個欄位的分數：完全一樣 3、包含 2
  const fieldScore = (h, f) => (f.syn.includes(h) ? 3 : f.syn.some((s) => s.length >= 2 && h.includes(s)) ? 2 : 0);
  // 一列欄位名稱 → { map: 第幾欄 → 欄位代號, score }
  function mapHeader(col, cells) {
    const fields = FIELDS[col];
    const cand = [];
    cells.forEach((cell, i) => {
      const h = norm(cell);
      if (!h || h.length > 24) return;
      fields.forEach((f) => { const s = fieldScore(h, f); if (s) cand.push({ i, k: f.k, s }); });
    });
    cand.sort((a, b) => b.s - a.s || a.i - b.i);
    const usedI = new Set(); const usedK = new Set(); const map = {};
    let score = 0;
    cand.forEach((x) => {
      if (usedI.has(x.i) || usedK.has(x.k)) return;
      usedI.add(x.i); usedK.add(x.k); map[x.i] = x.k; score += x.s;
    });
    return { map, score, keys: usedK };
  }
  const REQUIRED = {
    clients: (k) => k.has('name') || k.has('contact'),
    vendors: (k) => k.has('name') && (k.has('cat') || k.has('cost') || k.has('portfolio') || k.has('area') || k.has('phone') || k.has('line')),
    supplies: (k) => k.has('name') && (k.has('stock') || k.has('unit') || k.has('safety') || k.has('place') || k.has('unitCost')),
    staff: (k) => k.has('name') && (k.has('title') || k.has('dept') || k.has('idNo') || k.has('hireDate') || k.has('empType') || k.has('emgName') || k.has('skills')),
    events: (k) => k.has('date') && (k.has('title') || k.has('type') || k.has('client') || k.has('venue') || k.has('amount') || k.has('kids')),
    schedule: (k) => k.has('date') && k.has('title'),
  };
  const PREFER = ['clients', 'vendors', 'supplies', 'events', 'staff', 'schedule'];
  // rows：二維陣列（第一列不一定是欄位名稱）；hint：檔名＋工作表名稱
  function detectSheet(rows, hint = '') {
    const h = norm(hint);
    let best = null;
    (rows || []).slice(0, 15).forEach((cells, r) => {
      if (!Array.isArray(cells) || cells.filter((x) => str(x).trim()).length < 2) return;
      LIB_COLS.forEach((col) => {
        const m = mapHeader(col, cells);
        if (!REQUIRED[col](m.keys)) return;
        const bonus = (HINTS[col].some((w) => h.includes(norm(w))) ? 3 : 0);
        const total = m.score + bonus;
        if (m.score < 5 && !(m.score >= 3 && bonus)) return;
        if (!best || total > best.total || (total === best.total && PREFER.indexOf(col) < PREFER.indexOf(best.col))) {
          best = {
            col, header: r, map: m.map, score: m.score, total,
          };
        }
      });
    });
    return best;
  }
  const isTotalRow = (cells) => cells.slice(0, 3).some((x) => /^(合計|總計|小計|total)$/i.test(str(x).trim()));
  // 表格 → 這種資料的每一筆（還沒合併）
  function sheetFlats(rows, det) {
    if (!det) return [];
    const head = rows[det.header] || [];
    return rows.slice(det.header + 1).filter((cells) => Array.isArray(cells) && cells.some((x) => str(x).trim()) && !isTotalRow(cells)).map((cells) => {
      const flat = {}; const extra = [];
      const n = Math.max(cells.length, head.length);
      for (let i = 0; i < n; i += 1) {
        const v = cells[i];
        if (v === undefined || v === null || str(v).trim() === '') continue;
        if (det.map[i]) flat[det.map[i]] = v;
        else if (str(head[i]).trim()) extra.push([head[i], v]);
      }
      // 重複的欄位名稱列（每頁重印的表頭）跳過
      if (Object.keys(det.map).every((i) => norm(cells[i]) === norm(head[i]))) return null;
      return { flat, extra };
    }).filter(Boolean);
  }

  /* ---------- 文字裡的表格（Markdown 的 | 表格、Tab 隔開的表格） ---------- */
  function textTables(text) {
    const lines = str(text).replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    let cur = null; let kind = '';
    const flush = () => { if (cur && cur.length >= 2) out.push(cur); cur = null; kind = ''; };
    lines.forEach((ln) => {
      const t = ln.trim();
      if (/^\|.*\|$/.test(t)) {
        if (kind !== 'md') { flush(); cur = []; kind = 'md'; }
        if (/^\|[\s:|-]+\|$/.test(t)) return; // | --- | --- |
        cur.push(t.slice(1, -1).split('|').map((x) => x.trim().replace(/\*\*/g, '')));
      } else if ((t.match(/\t/g) || []).length >= 1 && t.split('\t').filter(Boolean).length >= 2) {
        if (kind !== 'tab') { flush(); cur = []; kind = 'tab'; }
        cur.push(ln.split('\t').map((x) => x.trim()));
      } else flush();
    });
    flush();
    return out.map((rows, i) => ({ name: `表格 ${i + 1}`, rows }));
  }

  /* ---------- CSV ---------- */
  function parseCsv(text) {
    const s = str(text).replace(/^\uFEFF/, '');
    const first = s.split(/\r?\n/, 1)[0] || '';
    const delim = [',', '\t', ';'].map((d) => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
    const rows = []; let row = []; let cell = ''; let q = false;
    for (let i = 0; i < s.length; i += 1) {
      const ch = s[i];
      if (q) {
        if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i += 1; } else q = false; } else cell += ch;
      } else if (ch === '"' && cell === '') q = true;
      else if (ch === delim) { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && s[i + 1] === '\n') i += 1;
        row.push(cell); rows.push(row); row = []; cell = '';
      } else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    // 我們自己匯出的 CSV 會在 = + - @ 開頭的文字前面加 '，讀回來拿掉
    return rows.map((r) => r.map((c) => (/^'[=+\-@]/.test(c) ? c.slice(1) : c)));
  }
  // JSON（一個陣列，或物件裡有好幾個陣列）→ 表格
  function jsonSheets(data) {
    const toRows = (arr) => {
      const objs = arr.filter((x) => x && typeof x === 'object' && !Array.isArray(x)).slice(0, 5000);
      if (!objs.length) return null;
      const keys = [...new Set(objs.flatMap((o) => Object.keys(o).filter((k) => ['string', 'number', 'boolean'].includes(typeof o[k]) || (Array.isArray(o[k]) && o[k].every((y) => typeof y === 'string')))))].slice(0, 60);
      return [keys, ...objs.map((o) => keys.map((k) => (Array.isArray(o[k]) ? o[k].join('、') : o[k] === undefined ? '' : o[k])))];
    };
    if (Array.isArray(data)) { const r = toRows(data); return r ? [{ name: '資料', rows: r }] : []; }
    if (data && typeof data === 'object') {
      return Object.entries(data).filter(([, v]) => Array.isArray(v)).map(([k, v]) => ({ name: k, rows: toRows(v) })).filter((x) => x.rows).slice(0, 20);
    }
    return [];
  }

  /* ---------- 原檔：檢查大小，只留需要的 ---------- */
  const ORIG_LIMITS = {
    sheets: 30, rows: 5000, cells: 80, cell: 2000, text: 500000,
  };
  function cleanOriginal(o) {
    const src = o && typeof o === 'object' ? o : {};
    const cell = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'boolean' ? v : str(v).slice(0, ORIG_LIMITS.cell));
    const sheets = (Array.isArray(src.sheets) ? src.sheets : []).slice(0, ORIG_LIMITS.sheets).map((sh) => ({
      name: clip(sh && sh.name, 60) || '工作表',
      rows: (Array.isArray(sh && sh.rows) ? sh.rows : []).slice(0, ORIG_LIMITS.rows).map((r) => (Array.isArray(r) ? r.slice(0, ORIG_LIMITS.cells).map(cell) : [])),
    }));
    const out = { sheets };
    if (src.text) out.text = str(src.text).slice(0, ORIG_LIMITS.text);
    if (Array.isArray(src.pages)) out.pages = src.pages.slice(0, 200).map((n) => EOS.num(n));
    return out;
  }

  /* ---------- 合併：同一筆資料的判斷 ---------- */
  const nameKey = (s) => norm(s);
  function sameRec(col, a, b) {
    if (col === 'clients' || col === 'vendors' || col === 'staff') {
      const pa = phoneKey(a.phone); const pb = phoneKey(b.phone);
      if (pa && pb) return pa === pb;
      return !!nameKey(a.name) && nameKey(a.name) === nameKey(b.name);
    }
    if (col === 'supplies') return !!nameKey(a.name) && nameKey(a.name) === nameKey(b.name);
    if (col === 'events') return a.date === b.date && ((!!nameKey(a.title) && nameKey(a.title) === nameKey(b.title)) || (!!a.clientId && a.clientId === b.clientId));
    if (col === 'schedule') return a.date === b.date && nameKey(a.title) === nameKey(b.title) && (!a.time || !b.time || a.time === b.time);
    return false;
  }
  // 合併時可以補的欄位（原本空白才補）
  const FILLABLE = {
    clients: ['contact', 'phone', 'line', 'email', 'source', 'taxId', 'address', 'tags', 'note'],
    vendors: ['contact', 'phone', 'line', 'email', 'area', 'portfolio', 'payTerms', 'cancelTerms', 'rating', 'fin.cost', 'fin.price', 'fin.unit', 'note'],
    supplies: ['unit', 'safety', 'place', 'fin.unitCost', 'note'],
    staff: ['nick', 'title', 'dept', 'empType', 'hireDate', 'phone', 'email', 'line', 'skills', 'avail', 'certs', 'size',
      'priv.idNo', 'priv.birthday', 'priv.address', 'priv.emgName', 'priv.emgPhone', 'priv.emgRel', 'priv.payType', 'priv.pay', 'priv.bank', 'priv.account', 'priv.insured'],
    events: ['start', 'end', 'clientId', 'pmId', 'venue', 'address', 'adults', 'kids', 'notes', 'fin.quote', 'fin.pays'],
    schedule: ['time', 'end', 'place', 'note', 'staffIds'],
  };
  const clone = (x) => JSON.parse(JSON.stringify(x));

  // 新的活動：跟手動新增一樣有需求單、8 階段跟期工作；已經過去的活動，工作都算做完
  function newEvent(rec, o) {
    const tpl = {
      id: '', name: rec.title, type: rec.type, lead: 30, form: EOS.BASE_FORM || [], supplies: [], rundown: [], crewRoles: [], fin: { quote: [], costs: [] },
    };
    const past = rec.date < (o.today || EOS.today());
    const ev = EOS.fromTemplate(tpl, {
      title: rec.title, date: rec.date, status: rec.status || (past ? 'closed' : rec.fin ? 'signed' : 'inquiry'), clientId: rec.clientId, pmId: rec.pmId, adults: rec.adults, kids: rec.kids,
    });
    Object.assign(ev, {
      start: rec.start || '', end: rec.end || '', venue: rec.venue || '', address: rec.address || '', notes: rec.notes || '',
    });
    if (past) ev.tasks.forEach((t) => { t.done = true; });
    if (rec.fin) Object.assign(ev.fin, rec.fin);
    return ev;
  }

  /* ---------- 加進各項目的計畫 ----------
   * db：各項目現在的資料（伺服器上是完整的）；input：{ clients: [{ flat, extra }], … }
   * o：{ srcId, today, uid(prefix), can(col) → 有沒有權限寫這個項目 }
   * 回傳 { creates: [{ col, rec }], fills: [{ col, id, patch: { 路徑: 值 } }], same: [{ col, id }], skipped: n, denied: { col: n } } */
  function planImport(db, input, o = {}) {
    const uid = o.uid || EOS.uid;
    const can = o.can || (() => true);
    const out = {
      creates: [], fills: [], same: [], skipped: 0, denied: {},
    };
    const pool = {};
    LIB_COLS.forEach((c) => { pool[c] = (db[c] || []).map((r) => ({ rec: r, old: true })); });
    const deny = (c) => { out.denied[c] = (out.denied[c] || 0) + 1; };
    const touched = new Set();
    // 放進去：找得到同一筆就合併（只補空白），找不到就新增
    function put(c, rec) {
      const hit = pool[c].find((x) => sameRec(c, x.rec, rec));
      if (!hit) {
        rec.id = uid(TARGETS[c].pre);
        rec.src = o.srcId || '';
        pool[c].push({ rec, created: true });
        out.creates.push({ col: c, rec });
        return rec.id;
      }
      const patch = {};
      FILLABLE[c].forEach((p) => {
        const nv = getPath(rec, p);
        if (empty(nv)) return;
        if (empty(getPath(hit.rec, p))) patch[p] = clone(nv);
      });
      if (hit.created) {
        Object.entries(patch).forEach(([p, v]) => setPath(hit.rec, p, v));
        // 同一個檔案裡出現兩次的：備註接在後面，不要丟掉
        ['note', 'notes'].forEach((p) => {
          const nv = str(rec[p]).trim(); const cur = str(hit.rec[p]);
          if (nv && !patch[p] && !cur.includes(nv)) hit.rec[p] = `${cur}\n${nv}`.trim().slice(0, 3000);
        });
        return hit.rec.id;
      }
      const key = `${c}:${hit.rec.id}`;
      if (Object.keys(patch).length) {
        let f = out.fills.find((x) => x.col === c && x.id === hit.rec.id);
        if (!f) { f = { col: c, id: hit.rec.id, patch: {} }; out.fills.push(f); }
        Object.assign(f.patch, patch);
        hit.rec = clone(hit.rec);
        Object.entries(patch).forEach(([p, v]) => setPath(hit.rec, p, v));
        out.same = out.same.filter((x) => `${x.col}:${x.id}` !== key);
      } else if (!touched.has(key)) out.same.push({ col: c, id: hit.rec.id });
      touched.add(key);
      return hit.rec.id;
    }
    const byName = (c, name) => { const k = nameKey(name); return k ? (pool[c].find((x) => nameKey(x.rec.name) === k) || {}).rec : null; };

    ORDER.forEach((c) => {
      (input[c] || []).forEach((row) => {
        const rec = fromFlat(c, row && row.flat ? row.flat : row, { extra: row && row.extra, today: o.today, vcat: row && row.vcat, scat: row && row.scat });
        if (!rec) { out.skipped += 1; return; }
        if (!can(c)) { deny(c); return; }
        if (c === 'events') {
          if (rec._client || rec._phone) {
            const want = { name: rec._client, phone: rec._phone };
            const hitC = pool.clients.find((x) => sameRec('clients', x.rec, want));
            if (hitC) rec.clientId = hitC.rec.id;
            else if (rec._client && can('clients')) rec.clientId = put('clients', fromFlat('clients', { name: rec._client, phone: rec._phone }, o));
          }
          const pm = byName('staff', rec._pm);
          if (pm) rec.pmId = pm.id;
          if (rec._amount) rec.fin = { quote: [{ name: '匯入的金額', qty: 1, price: rec._amount }] };
          if (rec._deposit) rec.fin = { ...(rec.fin || {}), pays: [{ date: rec.date, kind: '訂金', amount: rec._deposit, note: '匯入' }] };
          ['_client', '_phone', '_pm', '_amount', '_deposit'].forEach((k) => delete rec[k]);
          put('events', pool.events.some((x) => sameRec('events', x.rec, rec)) ? rec : newEvent(rec, o));
          return;
        }
        if (c === 'schedule') {
          rec.staffIds = (rec._staff || []).map((n) => byName('staff', n)).filter(Boolean).map((s) => s.id);
          delete rec._staff;
        }
        put(c, rec);
      });
    });
    return out;
  }

  /* ---------- 刪掉檔案：要一起移除什麼 ----------
   * items：匯入時記下的 [{ c, id, a: 'new'|'fill'|'same', rev, f: [補了哪些欄位] }]
   * 新增的：之後沒改過（rev 一樣）、也沒被別的資料用到 → 刪；補的欄位：之後沒改過 → 清回空白；其他保留 */
  function inUse(c, id, db, gone) {
    const evs = (db.events || []).filter((e) => !gone.has(`events:${e.id}`));
    const sch = (db.schedule || []).filter((s) => !gone.has(`schedule:${s.id}`));
    if (c === 'clients') return evs.some((e) => e.clientId === id);
    if (c === 'vendors') return evs.some((e) => (e.crew || []).some((x) => x.vendorId === id) || ((e.fin || {}).costs || []).some((x) => x.vendorId === id)) || (db.vendors || []).some((v) => v.backupId === id);
    if (c === 'supplies') return evs.some((e) => (e.supplies || []).some((l) => l.sid === id)) || (db.templates || []).some((t) => (t.supplies || []).some((l) => l.sid === id)) || (db.purchases || []).some((p) => p.sid === id);
    if (c === 'staff') return evs.some((e) => e.pmId === id || (e.staffIds || []).includes(id) || (e.tasks || []).some((t) => t.by === id)) || sch.some((s) => (s.staffIds || []).includes(id));
    return false;
  }
  function planRemove(db, items) {
    const out = { deletes: [], unsets: [], kept: [] };
    const gone = new Set();
    const order = ['events', 'schedule', 'clients', 'vendors', 'supplies', 'staff'];
    const list = (items || []).slice().sort((a, b) => order.indexOf(a.c) - order.indexOf(b.c));
    list.forEach((it) => {
      if (!TARGETS[it.c] || it.a === 'same') return;
      const rec = (db[it.c] || []).find((r) => r.id === it.id);
      if (!rec) return;
      const changed = (rec.rev || 0) !== (it.rev || 0);
      if (it.a === 'new') {
        if (changed) out.kept.push({ c: it.c, id: it.id, why: 'changed' });
        else if (it.c === 'staff' && rec.role === 'owner') out.kept.push({ c: it.c, id: it.id, why: 'owner' });
        else if (inUse(it.c, it.id, db, gone)) out.kept.push({ c: it.c, id: it.id, why: 'used' });
        else { gone.add(`${it.c}:${it.id}`); out.deletes.push({ c: it.c, id: it.id }); }
      } else if (it.a === 'fill') {
        if (changed) out.kept.push({ c: it.c, id: it.id, why: 'changed' });
        else out.unsets.push({ c: it.c, id: it.id, f: (it.f || []).filter((p) => FILLABLE[it.c].includes(p)) });
      }
    });
    return out;
  }
  // 清回空白（補上去的欄位拿掉）
  function unsetPaths(rec, paths) {
    const out = clone(rec);
    paths.forEach((p) => {
      const cur = getPath(out, p);
      setPath(out, p, Array.isArray(cur) ? [] : typeof cur === 'number' ? 0 : '');
    });
    return out;
  }

  /* ---------- AI 讀文字、照片 ---------- */
  const AI_KEYS = {
    clients: 'name, kind(個人/企業/團體), contact, phone, line, email, source, address, note',
    vendors: `name, cat(${(EOS.VENDOR_CATS || []).map((c) => `${c.k}=${c.name}`).join(' ')}), contact, phone, line, email, area, portfolio, payTerms, cancelTerms, rating(1-5), cost(我們付的價格), price(對外售價), unit(計價單位), note`,
    supplies: `name, cat(${(EOS.SUPPLY_CATS || []).join('/')}), unit, kind(消耗/重複使用), stock, safety, place, unitCost, note`,
    staff: 'name, nick, title, dept, empType(正職/兼職/工讀/外包), hireDate, phone, email, line, skills(陣列), certs',
    events: 'title, type, status(詢問中/已報價/已簽約/籌備中/活動完成/已結案/已取消), date(YYYY-MM-DD), start(HH:MM), end, client(客戶名稱), clientPhone, venue, address, adults, kids, amount(總金額), deposit(訂金), notes',
    schedule: 'date(YYYY-MM-DD), time(HH:MM), end, title, kind(場勘/會議/拍攝/採購/休假/其他/諮詢/參觀場地/簽約), place, note',
  };
  function extractPrompt(kind, name, todayStr) {
    const what = kind === 'image' ? '一張照片或截圖（可能是名片、收據、報價單、手寫單、LINE 對話、表格截圖）' : '一份文件的文字';
    return `你是一家活動企劃公司（抓周、生日派對、企業活動）的資料整理助手。下面是${what}${name ? `，檔名「${name}」` : ''}。
請把裡面的資料分類，整理成我們系統的六種資料：
- clients 客戶：找我們辦活動的人或公司
- vendors 廠商：我們找來合作的外部資源（攝影、主持、佈置、餐飲、場地、表演、印刷、人力、老師……）
- supplies 物資：公司自己的道具、耗材、設備
- staff 員工：我們公司的同事、工讀生
- events 活動：一場一場的活動（要有日期）
- schedule 行程：會議、場勘、拍攝等行程（要有日期和事項）
每一種可以用的欄位：
${LIB_COLS.map((c) => `- ${c}: ${AI_KEYS[c]}`).join('\n')}
規則：
- 只寫文件裡真的有的資料，看不清楚或沒有的欄位就不要寫，不要自己編。
- 日期一律 YYYY-MM-DD；民國年要換成西元；只有月日的話，年份用 ${String(todayStr || EOS.today()).slice(0, 4)}。
- 金額只寫數字（新台幣）。電話照原本的寫。
- 一個人或一家店只列一次；同一份資料不要同時放進兩種。
- 純粹的說明文字、規劃、心得，不是一筆一筆的資料，就不要列。
只回傳一個 JSON，不要任何其他文字：
{"clients":[],"vendors":[],"supplies":[],"staff":[],"events":[],"schedule":[],"summary":"一句話說這份檔案是什麼"}`;
  }
  // AI 回來的文字 → { clients: [{ flat }], …, summary }
  function parseExtract(text) {
    const s = str(text).replace(/```(?:json)?/gi, '');
    const a = s.indexOf('{'); const b = s.lastIndexOf('}');
    if (a < 0 || b <= a) return null;
    let x;
    try { x = JSON.parse(s.slice(a, b + 1)); } catch (e) { return null; }
    const out = { summary: clip(x && x.summary, 200) };
    LIB_COLS.forEach((c) => {
      const keys = new Set(FIELDS[c].map((f) => f.k));
      out[c] = (Array.isArray(x && x[c]) ? x[c] : []).slice(0, 500).filter((r) => r && typeof r === 'object').map((r) => {
        const flat = {};
        Object.keys(r).forEach((k) => { if (keys.has(k) && r[k] !== null && r[k] !== undefined && typeof r[k] !== 'object') flat[k] = r[k]; else if (keys.has(k) && Array.isArray(r[k])) flat[k] = r[k].map(str).join('、'); });
        if (c === 'vendors' && r.cat && (EOS.VENDOR_CATS || []).some((v) => v.k === r.cat)) flat.cat = (EOS.VENDOR_CATS || []).find((v) => v.k === r.cat).name;
        return { flat };
      }).filter((r) => Object.keys(r.flat).length);
    });
    return out;
  }
  // 一份原檔裡的表格 → 每種資料的每一筆（伺服器在匯入時用，瀏覽器先算一次看要不要請 AI 讀）
  function sheetsToInput(sheets, fileName) {
    const input = {}; const report = [];
    (sheets || []).forEach((sh) => {
      const det = detectSheet(sh.rows, `${fileName || ''} ${sh.name || ''}`);
      if (!det) { report.push({ sheet: sh.name, col: '', rows: 0 }); return; }
      const rows = sheetFlats(sh.rows, det);
      input[det.col] = (input[det.col] || []).concat(rows);
      report.push({
        sheet: sh.name, col: det.col, rows: rows.length, header: det.header,
      });
    });
    return { input, report };
  }

  Object.assign(EOS, {
    LIB: {
      TARGETS, LIB_COLS, FIELDS, FILLABLE, ORIG_LIMITS, norm, parseNum, parseDate, parseTime, parseTel, phoneKey, guessVcat, guessScat, guessType, guessStatus, guessRole,
      fromFlat, mapHeader, detectSheet, sheetFlats, textTables, parseCsv, jsonSheets, cleanOriginal, sameRec, planImport, planRemove, unsetPaths, inUse,
      extractPrompt, parseExtract, sheetsToInput, getPath, setPath,
    },
  });
}(typeof globalThis !== 'undefined' ? globalThis : this));
