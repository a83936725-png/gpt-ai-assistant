/* 餐廳營運中樞：示範用的種子資料（品牌、菜單、食材、員工、SOP、評論都是虛構的）。
   想換成自己的店：只要改這個檔案，其他模組都從這裡算出來。 */
(function (root) {
  const OS = root.OS || (root.OS = {});

  OS.OPEN = 11 * 60; // 11:00 開門
  OS.CLOSE = 21 * 60; // 21:00 最後點餐
  OS.END = 21 * 60 + 30; // 21:30 打烊
  OS.HOURS = [11, 12, 13, 14, 15, 16, 17, 18, 19, 20];
  OS.WEEK = ['一', '二', '三', '四', '五', '六', '日'];

  // 每個角色能進的頁面（RBAC）。順序就是選單順序。
  OS.ROLES = {
    staff: { name: '員工', who: '王小美・外場組長', views: ['home', 'schedule', 'ops', 'knowledge', 'flow'] },
    manager: { name: '店長', who: '陳怡君・信義店店長', views: ['home', 'sales', 'schedule', 'ops', 'reviews', 'knowledge', 'flow'] },
    owner: { name: '老闆', who: '加盟主／總部', views: ['home', 'overview', 'sales', 'schedule', 'ops', 'reviews', 'knowledge', 'trends', 'flow'] },
  };
  OS.VIEWS = {
    home: { name: '門市工作台', sub: '每天打開先看這裡' },
    overview: { name: '營運總覽', sub: '財務、成本與門市健康度' },
    sales: { name: '營收與銷售', sub: '今天賣了什麼、什麼時候賣' },
    schedule: { name: '排班中心', sub: '人力預估、班表、勞基法檢查' },
    ops: { name: '門市營運', sub: '出勤、庫存、叫貨與盤點' },
    reviews: { name: '客服與輿情', sub: 'Google 評論與改善行動' },
    knowledge: { name: '知識中心', sub: 'SOP 問答與文件' },
    trends: { name: '市場趨勢', sub: '消費趨勢與菜單建議' },
    flow: { name: '營運流程', sub: '資料怎麼聯動、一天怎麼跑' },
  };

  const SEED = {};
  OS.SEED = SEED;

  SEED.store = { brand: '日日麵飯館', name: '信義店', seats: 42, target: 52000, rent: 150000, utilities: 38000, platformFee: 0.3 };

  // 今天的預估單量（依過去 8 週同星期、同時段平均）
  SEED.forecast = { 11: 18, 12: 48, 13: 32, 14: 10, 15: 6, 16: 8, 17: 24, 18: 46, 19: 36, 20: 14 };
  SEED.capacity = 10; // 1 位人力每小時大約能消化的單數

  // bom：一份用掉多少食材；w：點單熱度
  SEED.menu = [
    { id: 'm1', name: '紅燒牛肉麵', price: 180, cat: '麵食', w: 22, bom: { beef: 0.12, noodle: 0.2, veg: 0.05 } },
    { id: 'm2', name: '番茄牛肉麵', price: 190, cat: '麵食', w: 8, bom: { beef: 0.12, noodle: 0.2, tomato: 0.12 } },
    { id: 'm3', name: '滷肉飯', price: 45, cat: '飯類', w: 20, bom: { pork: 0.08, rice: 0.12 } },
    { id: 'm4', name: '雞腿便當', price: 130, cat: '飯類', w: 16, bom: { leg: 1, rice: 0.15, veg: 0.08 } },
    { id: 'm5', name: '酸辣湯餃', price: 110, cat: '湯品', w: 9, bom: { dump: 10, tofu: 0.05 } },
    { id: 'm6', name: '燙青菜', price: 50, cat: '小菜', w: 10, bom: { veg: 0.15 } },
    { id: 'm7', name: '滷味拼盤', price: 80, cat: '小菜', w: 7, bom: { egg: 2, tofu: 0.08 } },
    { id: 'm8', name: '冬瓜紅茶', price: 35, cat: '飲料', w: 8, bom: { tea: 0.4 } },
  ];

  // stock 是今天開店時的量；lead 是叫貨到貨要幾分鐘
  SEED.ing = [
    { id: 'beef', name: '牛腱', unit: 'kg', stock: 12.5, safety: 5, par: 16, cost: 420, sup: '大成肉品', lead: 180, step: 1 },
    { id: 'noodle', name: '拉麵條', unit: 'kg', stock: 38, safety: 8, par: 40, cost: 60, sup: '三峽製麵', lead: 240, step: 5 },
    { id: 'rice', name: '白米', unit: 'kg', stock: 40, safety: 10, par: 50, cost: 45, sup: '池上米行', lead: 1440, step: 10 },
    { id: 'pork', name: '滷肉（中央廚房）', unit: 'kg', stock: 9, safety: 3, par: 10, cost: 220, sup: '中央廚房', lead: 1440, step: 1 },
    { id: 'leg', name: '雞腿', unit: '支', stock: 95, safety: 15, par: 95, cost: 38, sup: '大成肉品', lead: 180, step: 10 },
    { id: 'veg', name: '青菜', unit: 'kg', stock: 22, safety: 5, par: 22, cost: 70, sup: '北農配送', lead: 240, step: 1 },
    { id: 'tomato', name: '牛番茄', unit: 'kg', stock: 7, safety: 2, par: 8, cost: 60, sup: '北農配送', lead: 240, step: 1 },
    { id: 'dump', name: '手工水餃', unit: '顆', stock: 600, safety: 150, par: 600, cost: 4.5, sup: '中央廚房', lead: 1440, step: 50 },
    { id: 'tofu', name: '板豆腐', unit: 'kg', stock: 6, safety: 1.5, par: 6, cost: 50, sup: '北農配送', lead: 240, step: 1 },
    { id: 'egg', name: '滷蛋', unit: '顆', stock: 90, safety: 20, par: 90, cost: 8, sup: '中央廚房', lead: 1440, step: 10 },
    { id: 'tea', name: '冬瓜紅茶基底', unit: 'L', stock: 20, safety: 5, par: 20, cost: 20, sup: '中央廚房', lead: 1440, step: 5 },
  ];

  // ft：全職（每週正常工時 40 小時）；兼職每週最多排 cap 小時
  SEED.staff = [
    { id: 's1', name: '陳怡君', title: '店長', area: 'manager', wage: 260, ft: true },
    { id: 's2', name: '林志豪', title: '主廚', area: 'kitchen', wage: 230, ft: true },
    { id: 's3', name: '王小美', title: '外場組長', area: 'floor', wage: 210, ft: true },
    { id: 's4', name: '張家豪', title: '廚房助手', area: 'kitchen', wage: 200, ft: true },
    { id: 's5', name: '李佳穎', title: '櫃台', area: 'floor', wage: 200, ft: true },
    { id: 's6', name: '吳俊傑', title: '外場兼職', area: 'floor', wage: 196, cap: 24 },
    { id: 's7', name: '黃雅婷', title: '外場兼職', area: 'floor', wage: 196, cap: 24 },
    { id: 's8', name: '蔡明哲', title: '廚房兼職', area: 'kitchen', wage: 196, cap: 28 },
  ];
  // 員工登記的可上班時段（週一到週日）：all 全天、am 只能早（15:00 前下班）、pm 只能晚（14:00 後上班）、off 不行
  SEED.avail = {
    s5: ['pm', 'pm', 'pm', 'pm', 'pm', 'all', 'all'],
    s6: ['am', 'off', 'am', 'pm', 'all', 'all', 'all'],
    s7: ['pm', 'pm', 'pm', 'pm', 'pm', 'all', 'all'],
    s8: ['pm', 'pm', 'pm', 'pm', 'pm', 'pm', 'pm'],
  };
  SEED.availName = { all: '全天', am: '只能早', pm: '只能晚', off: '不行' };
  // AI 自動排班可用的班別
  SEED.templates = [
    { k: '早班', s: 9 * 60 + 30, e: 14 * 60 },
    { k: '午班', s: 10 * 60 + 30, e: 15 * 60 },
    { k: '午短', s: 11 * 60 + 30, e: 14 * 60 + 30 },
    { k: '晚班', s: 17 * 60, e: 21 * 60 + 30 },
    { k: '晚短', s: 17 * 60 + 30, e: 20 * 60 + 30 },
    { k: '中晚', s: 14 * 60, e: 21 * 60 },
    { k: '全日', s: 10 * 60 + 30, e: 19 * 60 + 30 },
  ];
  // 今日情境（正式版天氣接中央氣象署、活動接行事曆）
  SEED.weather = {
    sun: { name: '晴天', mult: 1, mix: [0.6, 0.25, 0.15], soup: 1 },
    rain: { name: '下雨', mult: 0.95, mix: [0.45, 0.2, 0.35], soup: 1.1 },
    cold: { name: '寒流', mult: 1.1, mix: [0.62, 0.2, 0.18], soup: 1.4 },
  };
  SEED.promo = {
    none: { name: '一般日', mult: 1 },
    deliv: { name: '外送平台 85 折', mult: 1.06, deliv: 0.12 },
    event: { name: '附近活動散場', mult: 1, late: 1.35 },
  };
  SEED.soups = ['m1', 'm2', 'm5'];
  // 實際用量會比配方多一點（份量手感、試味、掉落）：盤點時才看得出來
  SEED.drift = { beef: 0.08, pork: 0.05, leg: 0.02, noodle: 0.03, veg: 0.06 };
  SEED.countItems = ['beef', 'pork', 'leg', 'noodle', 'veg'];
  SEED.areas = { manager: '管理', kitchen: '廚房', floor: '外場', all: '全員' };

  const t = (h, m) => h * 60 + (m || 0);
  // 今天（示範情境）的班表：午間 12 點、晚間 18 點各缺 1 人；吳俊傑會遲到
  SEED.todayShifts = [
    ['s1', t(10), t(20)], ['s2', t(9, 30), t(14, 30)], ['s2', t(16, 30), t(21, 30)],
    ['s3', t(10, 30), t(15)], ['s3', t(17), t(21, 30)], ['s4', t(9, 30), t(14, 30)],
    ['s5', t(14), t(21)], ['s6', t(12), t(15), 40], ['s8', t(16, 30), t(21, 30)],
  ];
  // 其他日子的班表樣板
  SEED.weekdayShifts = [
    ['s1', t(10, 30), t(19, 30)], ['s2', t(9, 30), t(14)], ['s2', t(17), t(21, 30)],
    ['s3', t(10, 30), t(15)], ['s3', t(17), t(21, 30)], ['s4', t(9, 30), t(14, 30)],
    ['s5', t(14), t(21)], ['s6', t(11, 30), t(14, 30)], ['s8', t(16, 30), t(21, 30)],
  ];
  SEED.weekendShifts = SEED.weekdayShifts.concat([
    ['s7', t(11), t(20)], ['s6', t(17), t(21)], ['s4', t(17), t(21)],
  ]);
  // 休假：距離今天第幾天休（今天的示範情境大家都有班），全職每週休 2 天
  SEED.daysOff = { s1: [3, 6], s2: [2, 5], s3: [1, 4], s4: [3, 4], s5: [1, 2], s6: [2, 3, 5], s8: [1, 6] };

  SEED.tasks = [
    { id: 't1', phase: 'open', title: '開啟設備並記錄冷藏／冷凍溫度', due: t(10), area: 'kitchen', sop: 'OPS-02', done: true },
    { id: 't2', phase: 'open', title: '備料確認：牛腱、滷肉、湯底', due: t(10, 30), area: 'kitchen', sop: 'SOP-05', done: true },
    { id: 't3', phase: 'open', title: '用餐區清潔、餐具與醬料補齊', due: t(10, 45), area: 'floor', sop: 'SOP-01', done: true },
    { id: 't4', phase: 'open', title: '收銀機開班、零用金點收', due: t(10, 50), area: 'floor', sop: 'SOP-01', done: true },
    { id: 't5', phase: 'open', title: '開店前 5 分鐘朝會：今日目標與主推', due: t(10, 55), area: 'manager', sop: 'SOP-01', done: true },
    { id: 't6', phase: 'peak1', title: '尖峰前補料：麵條分裝、青菜洗切', due: t(11, 30), area: 'kitchen', sop: 'SOP-02', done: true },
    { id: 't7', phase: 'peak1', title: '外帶區動線與號碼牌確認', due: t(11, 40), area: 'floor', sop: 'SOP-02', done: false, hold: true },
    { id: 't8', phase: 'mid', title: '冷藏溫度第二次記錄（應 ≤ 5°C）', due: t(14, 30), area: 'kitchen', sop: 'OPS-03', done: false },
    { id: 't9', phase: 'mid', title: '午後清潔：廁所與地面巡檢', due: t(15), area: 'floor', sop: 'SOP-01', done: false },
    { id: 't10', phase: 'mid', title: '晚間備料、確認叫貨到貨', due: t(16), area: 'kitchen', sop: 'OPS-01', done: false },
    { id: 't11', phase: 'peak2', title: '晚間尖峰前補料', due: t(16, 45), area: 'kitchen', sop: 'SOP-02', done: false },
    { id: 't12', phase: 'peak2', title: '外送平台備餐時間設為 15 分鐘', due: t(17), area: 'floor', sop: 'SOP-02', done: false },
    { id: 't13', phase: 'close', title: '剩餘食材盤點並登記', due: t(21, 10), area: 'kitchen', sop: 'OPS-03', done: false },
    { id: 't14', phase: 'close', title: '設備清潔、關瓦斯與電源', due: t(21, 25), area: 'kitchen', sop: 'SOP-03', done: false },
    { id: 't15', phase: 'close', title: '日結對帳：發票與現金點收', due: t(21, 30), area: 'manager', sop: 'SOP-03', done: false },
  ];
  SEED.phases = [
    { id: 'open', name: '開店前', s: t(9, 30), e: t(11) },
    { id: 'peak1', name: '午間尖峰', s: t(11), e: t(14) },
    { id: 'mid', name: '午後備料', s: t(14), e: t(17) },
    { id: 'peak2', name: '晚間尖峰', s: t(17), e: t(20, 30) },
    { id: 'close', name: '打烊日結', s: t(20, 30), e: t(22) },
  ];

  // 行事曆：d 是距離今天幾天
  SEED.events = [
    { d: -3, title: '月初盤點完成', type: 'inv' },
    { d: 0, title: '主推番茄牛肉麵', type: 'promo' },
    { d: 2, title: '月中盤點', type: 'inv' },
    { d: 5, title: '總部稽核（開店 SOP v3.2）', type: 'audit' },
    { d: 9, title: '冬季新品 酸菜白肉鍋 上市', type: 'launch' },
    { d: 16, title: '聖誕套餐檔期開始', type: 'promo' },
    { d: 20, title: '教育訓練：客訴處理', type: 'hr' },
  ];
  SEED.eventTypes = { inv: '盤點', promo: '行銷', audit: '稽核', launch: '新品', hr: '訓練' };

  SEED.notes = [
    { id: 'n1', d: -3, tag: '採購', title: '12 月起牛腱進價調漲 6%', body: '供應商通知 12/1 起牛腱每公斤 420 元（原 396 元）。請留意牛肉麵毛利，總部 12/15 前公告是否調整售價。', sop: null },
    { id: 'n2', d: -2, tag: '營運', title: '開店 SOP 更新為 v3.2', body: '新增「開店前 5 分鐘朝會」與冷藏溫度一天記錄兩次，稽核以新版為準。', sop: 'SOP-01' },
    { id: 'n3', d: -1, tag: '訓練', title: '冬季新品教育訓練已上架', body: '酸菜白肉鍋製作標準請在上市前看完，並通過門市小測驗。', sop: 'SOP-05' },
  ];

  // 過去 30 天的 Google 評論
  SEED.reviews = [
    { ago: 1, star: 2, cat: '出餐速度', slot: 12, text: '中午等了快 25 分鐘才上麵，店員一直在跑，但人好像不夠。' },
    { ago: 1, star: 5, cat: '餐點', slot: 19, text: '紅燒牛肉麵的牛腱很軟嫩，湯頭濃但不膩，會再來。' },
    { ago: 2, star: 4, cat: '環境', slot: 13, text: '座位乾淨明亮，只是中午有點擠。', replied: true },
    { ago: 3, star: 3, cat: '餐點', slot: 18, text: '番茄牛肉麵今天湯偏鹹，其他都不錯。', replied: true },
    { ago: 4, star: 2, cat: '出餐速度', slot: 18, text: '晚上外帶等了 20 分鐘，說好的時間沒拿到。' },
    { ago: 5, star: 5, cat: '服務', slot: 12, text: '小美很親切，還主動幫我們換了大桌。', replied: true },
    { ago: 6, star: 1, cat: '出餐速度', slot: 12, text: '午休只有一小時，等餐就等了半小時，不會再來。', replied: true },
    { ago: 8, star: 4, cat: '餐點', slot: 13, text: '滷肉飯肥瘦剛好，價格實在。', replied: true },
    { ago: 9, star: 5, cat: '環境', slot: 19, text: '店面整潔，廁所也很乾淨，適合帶小孩。', replied: true },
    { ago: 11, star: 3, cat: '服務', slot: 18, text: '點餐櫃台只有一個人，排隊有點久。', replied: true },
    { ago: 13, star: 5, cat: '餐點', slot: 12, text: '雞腿便當皮脆肉嫩，配菜也有變化。', replied: true },
    { ago: 16, star: 4, cat: '服務', slot: 19, text: '服務人員有禮貌，餐點出得算快。', replied: true },
    { ago: 20, star: 2, cat: '環境', slot: 13, text: '冷氣有點弱，吃牛肉麵吃到流汗。', replied: true },
    { ago: 24, star: 5, cat: '餐點', slot: 12, text: '酸辣湯餃很夠味，冬天吃剛好。', replied: true },
    { ago: 27, star: 5, cat: '餐點', slot: 19, text: '牛肉麵份量足，湯可以續，CP 值高。', replied: true },
    { ago: 29, star: 4, cat: '服務', slot: 12, text: '外帶包裝很用心，湯和麵分開裝不會糊。', replied: true },
  ];
  SEED.reviewCats = ['餐點', '服務', '出餐速度', '環境'];

  // 知識中心：SOP 文件。kw 是問答比對用的關鍵字。
  SEED.docs = [
    { id: 'SOP-01', cat: 'SOP', title: '開店準備流程', ver: 'v3.2', pages: 6, kw: ['開店', '開門', '準備', '朝會', '零用金', '收銀', '清潔', '餐具', '稽核'],
      steps: ['09:30 到店打卡，換好制服、戴帽與口罩。', '開啟設備，記錄冷藏（≤ 5°C）與冷凍（≤ -18°C）溫度。', '用餐區清潔：桌面、椅子、地面，補齊餐具與醬料。', '收銀機開班，零用金點收 NT$5,000 並簽名。', '10:55 店長主持 5 分鐘朝會：今日目標、主推品項、人力分工。', '11:00 開門，外場站門口迎客。'] },
    { id: 'SOP-02', cat: 'SOP', title: '午晚尖峰出餐流程', ver: 'v2.1', pages: 5, kw: ['尖峰', '出餐', '等', '太久', '慢', '排隊', '外帶', '外送', '號碼牌', '分工', '缺人', '人不夠'],
      steps: ['尖峰前 30 分鐘補料：麵條分裝 200g、青菜洗切、湯底加滿。', '分工：煮麵 1 人、配菜 1 人、出餐口 1 人，外場依人數負責點餐與送餐。', '出餐口依單號先後出餐，外送單標示取餐時間。', '等候超過 15 分鐘的桌，外場主動告知進度並致歉。', '人力不足時，店長進廚房支援出餐口，暫停外送平台接單 15 分鐘。', '尖峰後 10 分鐘回報：單量、最長等候時間、缺料品項。'] },
    { id: 'SOP-03', cat: 'SOP', title: '打烊與日結', ver: 'v2.0', pages: 4, kw: ['打烊', '日結', '關店', '對帳', '現金', '發票', '關瓦斯', '清潔'],
      steps: ['21:00 最後點餐，外送平台改為休息。', '剩餘食材盤點並登記，標示開封日期。', '設備清潔，關閉瓦斯總開關與非必要電源。', '日結：POS 報表、發票張數、現金與信用卡、外送平台對帳。', '店長拍照上傳日結表，鎖門前檢查後門與冷藏門。'] },
    { id: 'SOP-04', cat: 'SOP', title: '客訴處理五步驟', ver: 'v1.4', pages: 4, kw: ['客訴', '抱怨', '鹹', '淡', '不滿', '生氣', '異物', '頭髮', '退', '換', '道歉', '客人'],
      steps: ['傾聽：讓客人說完，不打斷、不辯解。', '道歉：「很抱歉讓您有不好的感受。」', '確認：重複客人的問題，例如「湯偏鹹對嗎？」', '處理：口味問題可重做或換品項；異物一律重做並招待小菜。', '回報：記錄在系統客訴欄，店長當天回覆並追蹤原因。'] },
    { id: 'SOP-05', cat: 'SOP', title: '牛肉麵製作標準', ver: 'v4.0', pages: 8, kw: ['牛肉麵', '牛肉', '牛腱', '幾克', '份量', '湯底', '番茄', '煮麵', '新品', '酸菜白肉鍋'],
      steps: ['牛腱每碗 120g（切 6 片），番茄牛肉麵加牛番茄 120g。', '拉麵條 200g，滾水煮 3 分 30 秒，過冷水再回燙 10 秒。', '湯底每碗 450ml，出餐前試味，鹹度計 1.1–1.3%。', '青菜 50g 燙 40 秒，擺在麵的右上方。', '出餐 3 分鐘內送到桌，湯面不可溢出碗緣。'] },
    { id: 'OPS-01', cat: 'OPS', title: '叫貨與驗收', ver: 'v1.8', pages: 5, kw: ['叫貨', '訂貨', '進貨', '驗收', '供應商', '到貨', '缺貨', '補貨', '庫存'],
      steps: ['系統依安全庫存與今日預估用量產生叫貨建議，店長確認後送出。', '肉品、蔬菜當日到貨；中央廚房品項隔日到貨。', '驗收：核對品項與數量、量測冷藏品中心溫度 ≤ 7°C。', '不合格品拍照退回，在系統標記並通知總部採購。', '驗收完成後在系統按「已入庫」，庫存自動更新。'] },
    { id: 'OPS-02', cat: 'OPS', title: '設備故障排除', ver: 'v1.2', pages: 6, kw: ['故障', '壞', '煮麵機', '不加熱', '冷藏', '冰箱', '溫度', '跳電', '設備', '瓦斯'],
      steps: ['煮麵機不加熱：先確認瓦斯開關與點火器，再檢查溫控旋鈕。', '冷藏溫度超過 7°C：移出高風險食材到備用冰箱，記錄時間與溫度。', '跳電：關閉大功率設備後再復電，依序開啟。', '30 分鐘內無法排除，在系統報修，聯絡設備廠商（電話在店長室）。', '故障期間暫停相關品項，在 POS 設為售完。'] },
    { id: 'OPS-03', cat: 'OPS', title: '先進先出與盤點', ver: 'v2.3', pages: 4, kw: ['盤點', '先進先出', '效期', '過期', '開封', '標籤', '溫度記錄'],
      steps: ['所有食材貼開封或解凍日期標籤。', '新貨放後面、舊貨放前面，先用先到期。', '每日打烊盤點高價品：牛腱、雞腿、滷肉。', '每月 1 日、15 日全品項盤點，差異超過 3% 要寫原因。'] },
    { id: 'HR-01', cat: 'HR', title: '排班與換班規則', ver: 'v1.1', pages: 3, kw: ['排班', '換班', '請假', '調班', '加班', '休假', '班表', '打卡', '遲到'],
      steps: ['班表每週四公布下週。', '換班：在系統申請並選代班同事，店長核准後生效。', '請假至少提前 3 天，急事請直接打電話給店長。', '遲到 10 分鐘以上請先通知店長，系統會自動提醒。', '單日工時不超過 12 小時，兩班之間至少休息 11 小時。'] },
    { id: 'HR-02', cat: 'HR', title: '新人第一週', ver: 'v1.0', pages: 5, kw: ['新人', '到職', '訓練', '第一天', '制服', '教育'],
      steps: ['第一天：環境介紹、制服、打卡與系統帳號。', '第二、三天：跟著外場組長學點餐與帶位。', '第四天：知識中心完成 SOP-01、SOP-04 小測驗。', '第五天：在組長陪同下獨立負責一區。'] },
    { id: 'MKT-01', cat: 'MKT', title: 'Google 評論回覆指引', ver: 'v1.3', pages: 3, kw: ['評論', '回覆', 'google', '負評', '星', '留言'],
      steps: ['負評 24 小時內回覆，正評 3 天內回覆。', '先感謝，再針對內容回應，不複製貼上同一段話。', '負評說明已採取的改善，邀請客人再次光臨。', '不在網路上爭辯，需要賠償的私訊處理。'] },
    { id: 'BR-01', cat: 'BR', title: '品牌服務用語與制服', ver: 'v2.0', pages: 4, kw: ['用語', '招呼', '制服', '服裝', '品牌', '歡迎光臨', '禮貌'],
      steps: ['進門：「歡迎光臨，請問幾位？」', '送餐：「為您送上紅燒牛肉麵，請小心燙。」', '離店：「謝謝光臨，路上小心。」', '制服：黑色上衣、紅色圍裙、帽子，名牌別在左胸。'] },
  ];
  SEED.docCats = { SOP: '標準作業', OPS: '營運', HR: '人事', MKT: '行銷', BR: '品牌' };
  SEED.quickAsks = ['客人說湯太鹹怎麼辦？', '煮麵機不加熱', '我想換班要怎麼做？', '一碗牛肉麵放幾克牛肉？', '尖峰人不夠怎麼辦？'];

  SEED.trends = {
    insights: [
      { tag: '季節', title: '湯麵類搜尋 4 週上升 38%', body: '入冬後「牛肉麵」「湯餃」搜尋上升，週五晚間最高。' },
      { tag: '外送', title: '一人份套餐占外送訂單 41%', body: '單人加班族與學生是主力，主餐＋飲料組合最常被點。' },
      { tag: '價格', title: '外送客單價比內用高約 23%', body: '加購飲料與小菜是主因，套餐化能把這個差距留在內用。' },
    ],
    weeks: ['10/13', '10/20', '10/27', '11/3', '11/10', '11/17', '11/24', '12/1'],
    heat: [
      { name: '牛肉麵', values: [62, 64, 63, 70, 74, 80, 86, 92] },
      { name: '酸辣湯', values: [40, 41, 45, 47, 52, 55, 61, 66] },
      { name: '一人小火鍋', values: [55, 57, 56, 58, 60, 59, 63, 64] },
    ],
    keywords: [['牛肉麵 推薦', 100], ['番茄牛肉麵', 82], ['酸辣湯餃', 64], ['一人 小火鍋', 58], ['外帶 便當', 51], ['素食 湯麵', 37]],
  };

  // 其他門市（只在老闆的多店比較出現）
  SEED.otherStores = [
    { name: '板橋店', ach: 0.97, labor: 0.251, food: 0.340, star: 4.3, health: 82 },
    { name: '台中公益店', ach: 0.88, labor: 0.279, food: 0.358, star: 4.1, health: 71 },
  ];
})(typeof window !== 'undefined' ? window : globalThis);
