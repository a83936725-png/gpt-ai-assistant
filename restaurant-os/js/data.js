/* 餐廳營運中樞：營業時間、基準來客曲線，以及開通時「先放範例員工、食材與 SOP」用的範例資料（人名、店名都是虛構的）。 */
(function (root) {
  const OS = root.OS || (root.OS = {});

  OS.OPEN = 11 * 60; // 11:00 開門
  OS.END = 21 * 60 + 30; // 21:30 打烊
  OS.HOURS = [11, 12, 13, 14, 15, 16, 17, 18, 19, 20];
  OS.WEEK = ['一', '二', '三', '四', '五', '六', '日'];

  const SEED = {};
  OS.SEED = SEED;

  // 基準來客曲線：一天各小時的單量，用來把一天的預估分到每個小時
  SEED.forecast = { 11: 18, 12: 48, 13: 32, 14: 10, 15: 6, 16: 8, 17: 24, 18: 46, 19: 36, 20: 14 };
  SEED.capacity = 10; // 1 位人力每小時大約能消化的單數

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

  // 菜單與配方（每一份用多少食材，單位和食材一樣）：照每道菜的銷售算理論用量、叫貨建議
  SEED.menu = [
    { id: 'm1', name: '紅燒牛肉麵', cat: 'main', price: 200, rec: { beef: 0.12, noodle: 0.2, veg: 0.04 } },
    { id: 'm2', name: '番茄牛肉麵', cat: 'main', price: 210, rec: { beef: 0.12, tomato: 0.2, noodle: 0.2 } },
    { id: 'm3', name: '滷肉飯套餐', cat: 'main', price: 150, rec: { rice: 0.18, pork: 0.075, veg: 0.06, egg: 0.5 } },
    { id: 'm4', name: '香酥雞腿飯', cat: 'main', price: 180, rec: { leg: 1, rice: 0.18, veg: 0.06 } },
    { id: 'm5', name: '手工水餃（10 顆）', cat: 'side', price: 90, rec: { dump: 10 } },
    { id: 'm6', name: '燙青菜', cat: 'side', price: 50, rec: { veg: 0.12, pork: 0.015 } },
    { id: 'm7', name: '滷蛋豆腐拼盤', cat: 'side', price: 60, rec: { egg: 1, tofu: 0.15 } },
    { id: 'm8', name: '冬瓜紅茶', cat: 'drink', price: 35, rec: { tea: 0.08 } },
    { id: 'm9', name: '麻醬乾麵', cat: 'main', price: 90, rec: { noodle: 0.15, veg: 0.02 } },
    { id: 'm10', name: '酸辣湯餃', cat: 'main', price: 110, rec: { dump: 8, tofu: 0.1 } },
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
    { k: '收店', s: 12 * 60 + 30, e: 21 * 60 + 30 }, // 店長：日結和叫貨要店長做，排到打烊
  ];
  SEED.areas = { manager: '管理', kitchen: '廚房', floor: '外場', all: '全員' };

  const t = (h, m) => h * 60 + (m || 0);
  SEED.tasks = [
    { id: 't1', phase: 'open', title: '開啟設備並記錄冷藏／冷凍溫度', due: t(10), area: 'kitchen', sop: 'OPS-02', done: true },
    { id: 't2', phase: 'open', title: '備料確認：牛腱、滷肉、湯底', due: t(10, 30), area: 'kitchen', sop: 'SOP-05', done: true },
    { id: 't3', phase: 'open', title: '用餐區清潔、餐具與醬料補齊', due: t(10, 45), area: 'floor', sop: 'SOP-01', done: true },
    { id: 't4', phase: 'open', title: '收銀機開班、零用金點收', due: t(10, 50), area: 'floor', sop: 'SOP-01', done: true },
    { id: 't5', phase: 'open', title: '開店前 5 分鐘朝會：今日目標與主推', due: t(10, 55), area: 'floor', sop: 'SOP-01', done: true },
    { id: 't6', phase: 'peak1', title: '尖峰前補料：麵條分裝、青菜洗切', due: t(11, 30), area: 'kitchen', sop: 'SOP-02', done: true },
    { id: 't7', phase: 'peak1', title: '外帶區動線與號碼牌確認', due: t(11, 40), area: 'floor', sop: 'SOP-02', done: false, hold: true },
    { id: 't8', phase: 'mid', title: '冷藏、冷凍溫度第二次記錄（店內標準冷藏 ≤ 5°C）', due: t(14, 30), area: 'kitchen', sop: 'OPS-03', done: false },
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

  // 知識中心：SOP 文件。kw 是問答比對用的關鍵字。
  SEED.docs = [
    { id: 'SOP-01', cat: 'SOP', title: '開店準備流程', ver: 'v3.2', pages: 6, kw: ['開店', '開門', '準備', '朝會', '零用金', '收銀', '清潔', '餐具', '稽核'],
      steps: ['09:30 到店打卡，換好制服、戴帽與口罩。', '開啟設備，記錄冷藏與冷凍溫度：法定冷藏 ≤ 7°C、冷凍 ≤ -18°C；店內標準冷藏 ≤ 5°C。', '用餐區清潔：桌面、椅子、地面，補齊餐具與醬料。', '收銀機開班，零用金點收 NT$5,000 並簽名。', '10:55 店長主持 5 分鐘朝會：今日目標、主推品項、人力分工。', '11:00 開門，外場站門口迎客。'] },
    { id: 'SOP-02', cat: 'SOP', title: '午晚尖峰出餐流程', ver: 'v2.1', pages: 5, kw: ['尖峰', '出餐', '等', '太久', '慢', '排隊', '外帶', '外送', '號碼牌', '分工', '缺人', '人不夠'],
      steps: ['尖峰前 30 分鐘補料：麵條分裝 200g、青菜洗切、湯底加滿。', '分工：煮麵 1 人、配菜 1 人、出餐口 1 人，外場依人數負責點餐與送餐。', '出餐口依單號先後出餐，外送單標示取餐時間。', '等候超過 15 分鐘的桌，外場主動告知進度並致歉。', '人力不足時，店長進廚房支援出餐口，暫停外送平台接單 15 分鐘。', '尖峰後 10 分鐘回報：單量、最長等候時間、缺料品項。'] },
    { id: 'SOP-03', cat: 'SOP', title: '打烊與日結', ver: 'v2.0', pages: 4, kw: ['打烊', '日結', '關店', '對帳', '現金', '發票', '關瓦斯', '清潔'],
      steps: ['21:00 最後點餐，外送平台改為休息。', '剩餘食材盤點並登記，標示開封日期。', '設備清潔，關閉瓦斯總開關與非必要電源。', '日結：POS 報表、發票張數、現金與信用卡、外送平台對帳。', '店長拍照上傳日結表，鎖門前檢查後門與冷藏門。'] },
    { id: 'SOP-04', cat: 'SOP', title: '客訴處理五步驟', ver: 'v1.4', pages: 4, kw: ['客訴', '抱怨', '鹹', '淡', '不滿', '生氣', '異物', '頭髮', '退', '換', '道歉', '客人'],
      steps: ['傾聽：讓客人說完，不打斷、不辯解。', '道歉：「很抱歉讓您有不好的感受。」', '確認：重複客人的問題，例如「湯偏鹹對嗎？」', '處理：口味問題可重做或換品項；異物一律重做並招待小菜。', '回報：記錄在系統客訴欄，店長當天回覆並追蹤原因。'] },
    { id: 'SOP-05', cat: 'SOP', title: '牛肉麵製作標準', ver: 'v4.0', pages: 8, kw: ['牛肉麵', '牛肉', '牛腱', '幾克', '份量', '湯底', '番茄', '煮麵', '新品', '酸菜白肉鍋'],
      steps: ['牛腱每碗 120g（切 6 片），番茄牛肉麵加牛番茄 120g。', '拉麵條 200g，滾水煮 3 分 30 秒，過冷水再回燙 10 秒。', '湯底每碗 450ml，出餐前試味，鹹度計 1.1–1.3%。', '青菜 50g 燙 40 秒，擺在麵的右上方。', '出餐 3 分鐘內送到桌，湯面不可溢出碗緣。'] },
    { id: 'SOP-06', cat: 'SOP', title: '外場服務流程', ver: 'v1.0', pages: 4, kw: ['服務', '迎賓', '進門', '招呼', '帶位', '入座', '幾位', '點餐', '推薦', '忌口', '複誦', '上菜', '送餐', '巡桌', '加湯', '收桌', '結帳', '買單', '載具', '統編', '送客', '外帶', '外送', '自取', '打包', '封口', '外場'],
      steps: ['迎賓：客人進門 3 秒內招呼「歡迎光臨，請問幾位？」；內用帶位，外帶、自取引導到櫃台點餐。', '帶位：先帶靠內的桌，尖峰時 2 人以下不帶 4 人桌；入座後送上菜單和茶水。', '點餐：入座 2 分鐘內到桌，主動推薦本週主推和加點小菜；問清楚忌口（香菜、辣度），最後複誦一次。', '下單：點完馬上輸入 POS，忌口寫在備註；加點和原本的單一起下，廚房照單號出餐。', '上菜：出餐口叫號後 3 分鐘內送到桌，報菜名，湯麵從客人右手邊放，提醒「小心燙」。', '巡桌：上齊 2 分鐘後回桌問口味，主動加湯、補餐具、收空盤；客人反映問題照 SOP-04。', '結帳：核對桌號和品項，問統編或載具再開發票；可以請客人掃桌上的 QR 卡留 Google 評論。', '送客：送到門口道謝「謝謝光臨，路上小心」；5 分鐘內收桌、擦桌、補醬料，再帶下一組。', '外帶、自取：點餐時說大約幾分鐘好，取餐時核對單號和品項；湯和麵分開打包，附餐具和醬料。', '外送：照單號備餐，對過品項、餐具、附餐後封口，交給外送員時再確認是哪個平台的單。'] },
    { id: 'OPS-01', cat: 'OPS', title: '叫貨與驗收', ver: 'v1.8', pages: 5, kw: ['叫貨', '訂貨', '進貨', '驗收', '供應商', '到貨', '缺貨', '補貨', '庫存'],
      steps: ['系統依安全庫存與今日預估用量產生叫貨建議，店長確認後送出。', '肉品、蔬菜當日到貨；中央廚房品項隔日到貨。', '驗收：核對品項與數量、量測冷藏品中心溫度 ≤ 7°C。', '不合格品拍照退回，在系統標記並通知總部採購。', '驗收完成後在系統按「已入庫」，庫存自動更新。'] },
    { id: 'OPS-02', cat: 'OPS', title: '設備故障排除', ver: 'v1.2', pages: 6, kw: ['故障', '壞', '煮麵機', '不加熱', '冷藏', '冰箱', '溫度', '跳電', '設備', '瓦斯'],
      steps: ['煮麵機不加熱：先確認瓦斯開關與點火器，再檢查溫控旋鈕。', '冷藏溫度超過 7°C：移出高風險食材到備用冰箱，記錄時間與溫度。', '跳電：關閉大功率設備後再復電，依序開啟。', '30 分鐘內無法排除，在系統報修，聯絡設備廠商（電話在店長室）。', '故障期間暫停相關品項，在 POS 設為售完。'] },
    { id: 'OPS-03', cat: 'OPS', title: '先進先出與盤點', ver: 'v2.3', pages: 4, kw: ['盤點', '先進先出', '效期', '過期', '開封', '標籤', '溫度記錄'],
      steps: ['所有食材貼開封或解凍日期標籤。', '新貨放後面、舊貨放前面，先用先到期。', '每日打烊盤點高價品：牛腱、雞腿、滷肉。', '每月 1 日、15 日全品項盤點，差異超過 3% 要寫原因。'] },
    { id: 'HR-01', cat: 'HR', title: '排班與換班規則', ver: 'v1.1', pages: 3, kw: ['排班', '換班', '請假', '調班', '加班', '休假', '班表', '打卡', '遲到'],
      steps: ['班表每週四公布下週。', '換班：在系統申請並選代班同事，店長核准後生效。', '請假至少提前 3 天，急事請直接打電話給店長。', '遲到 10 分鐘以上請先通知店長，系統會自動提醒。', '單日工時不超過 12 小時，兩班之間至少休息 11 小時。'] },
    { id: 'HR-02', cat: 'HR', title: '新人第一週', ver: 'v1.0', pages: 5, kw: ['新人', '到職', '訓練', '第一天', '制服', '教育'],
      steps: ['第一天：環境介紹、制服、打卡與系統帳號。', '第二、三天：跟著外場組長學點餐與帶位（SOP-06 外場服務流程）。', '第四天：知識中心完成 SOP-01、SOP-04、SOP-06 小測驗。', '第五天：在組長陪同下獨立負責一區。'] },
    { id: 'MKT-01', cat: 'MKT', title: 'Google 評論回覆指引', ver: 'v1.3', pages: 3, kw: ['評論', '回覆', 'google', '負評', '星', '留言'],
      steps: ['負評 24 小時內回覆，正評 3 天內回覆。', '先感謝，再針對內容回應，不複製貼上同一段話。', '負評說明已採取的改善，邀請客人再次光臨。', '不在網路上爭辯，需要賠償的私訊處理。'] },
    { id: 'BR-01', cat: 'BR', title: '品牌服務用語與制服', ver: 'v2.0', pages: 4, kw: ['用語', '招呼', '制服', '服裝', '品牌', '歡迎光臨', '禮貌'],
      steps: ['進門：「歡迎光臨，請問幾位？」', '送餐：「為您送上紅燒牛肉麵，請小心燙。」', '離店：「謝謝光臨，路上小心。」', '制服：黑色上衣、紅色圍裙、帽子，名牌別在左胸。'] },
  ];
  SEED.docCats = { SOP: '標準作業', OPS: '營運', HR: '人事', MKT: '行銷', BR: '品牌' };
  SEED.quickAsks = ['客人說湯太鹹怎麼辦？', '帶位要注意什麼？', '煮麵機不加熱', '我想換班要怎麼做？', '一碗牛肉麵放幾克牛肉？', '尖峰人不夠怎麼辦？'];

})(typeof window !== 'undefined' ? window : globalThis);
