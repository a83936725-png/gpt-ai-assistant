/* 活動企劃營運系統：一開始就有的資料（物資清單、活動範本、每月固定成本）＋示範資料。
 * 物資和範本是「公司的家底」，開通時就放進去，之後自己改；示範資料每一筆都有 demo: true，可以一鍵清掉。 */
(function init(root) {
  const EOS = root.EOS;
  const {
    addDays, addMonths, today, makeTasks, uid,
  } = EOS;

  /* ---------- 物資（id 固定，範本用 id 對應） ---------- */
  // [id, 名稱, 類別, 單位, 消耗/重複使用, 單價, 庫存, 安全庫存, 放哪裡]
  const SUPPLIES = [
    ['s-pen', '原子筆', '文具', '支', '消耗', 5, 60, 20, '辦公室抽屜 A'],
    ['s-marker', '簽字筆', '文具', '支', '消耗', 25, 20, 6, '辦公室抽屜 A'],
    ['s-sharpie', '奇異筆', '文具', '支', '消耗', 20, 15, 5, '辦公室抽屜 A'],
    ['s-guestbook', '簽到本', '文具', '本', '消耗', 80, 10, 3, '辦公室櫃 B'],
    ['s-namecard', '名牌貼紙', '文具', '張', '消耗', 2, 200, 50, '辦公室櫃 B'],
    ['s-scissors', '剪刀', '文具', '把', '重複使用', 60, 6, 2, '工具箱'],
    ['s-tape', '透明膠帶', '文具', '捲', '消耗', 20, 24, 8, '工具箱'],
    ['s-dtape', '雙面膠', '文具', '捲', '消耗', 35, 20, 6, '工具箱'],
    ['s-masking', '紙膠帶', '文具', '捲', '消耗', 30, 15, 5, '工具箱'],
    ['s-clip', '長尾夾', '文具', '盒', '消耗', 45, 6, 2, '工具箱'],
    ['s-cable', '束帶', '文具', '包', '消耗', 40, 8, 3, '工具箱'],
    ['s-balloon', '12 吋乳膠氣球', '氣球佈置', '顆', '消耗', 3, 500, 150, '倉庫 1 號架'],
    ['s-balloon5', '5 吋小氣球', '氣球佈置', '顆', '消耗', 1.5, 300, 100, '倉庫 1 號架'],
    ['s-foil', '數字鋁箔氣球', '氣球佈置', '個', '消耗', 80, 20, 6, '倉庫 1 號架'],
    ['s-glue', '氣球膠點', '氣球佈置', '包', '消耗', 50, 10, 4, '倉庫 1 號架'],
    ['s-ribbon', '緞帶', '氣球佈置', '捲', '消耗', 40, 15, 5, '倉庫 1 號架'],
    ['s-garland', '生日字母掛旗', '氣球佈置', '組', '消耗', 120, 8, 3, '倉庫 1 號架'],
    ['s-helium', '氦氣', '氣球佈置', '瓶', '消耗', 1800, 2, 1, '倉庫門口'],
    ['s-pump', '電動打氣機', '氣球佈置', '台', '重複使用', 900, 2, 1, '倉庫 2 號架'],
    ['s-arch', '氣球拱門架', '氣球佈置', '組', '重複使用', 1200, 2, 1, '倉庫 2 號架'],
    ['s-backdrop', '背板架', '氣球佈置', '組', '重複使用', 2500, 2, 1, '倉庫 2 號架'],
    ['s-zhuazhou', '抓周道具組（12 件）', '抓周道具', '組', '重複使用', 3600, 3, 2, '抓周室櫃子'],
    ['s-mat', '抓周地墊', '抓周道具', '張', '重複使用', 1500, 2, 1, '抓周室櫃子'],
    ['s-plate', '抓周托盤', '抓周道具', '個', '重複使用', 300, 3, 1, '抓周室櫃子'],
    ['s-crown', '寶寶造型帽', '抓周道具', '個', '重複使用', 150, 6, 2, '抓周室櫃子'],
    ['s-cert', '抓周證書', '抓周道具', '張', '消耗', 25, 40, 10, '抓周室櫃子'],
    ['s-cup', '紙杯', '派對餐具', '個', '消耗', 1.5, 500, 150, '倉庫 3 號架'],
    ['s-dish', '紙盤', '派對餐具', '個', '消耗', 3, 400, 120, '倉庫 3 號架'],
    ['s-fork', '叉子', '派對餐具', '支', '消耗', 1, 400, 120, '倉庫 3 號架'],
    ['s-napkin', '餐巾紙', '派對餐具', '包', '消耗', 25, 40, 10, '倉庫 3 號架'],
    ['s-candle', '生日蠟燭', '派對餐具', '組', '消耗', 30, 15, 5, '倉庫 3 號架'],
    ['s-knife', '蛋糕刀', '派對餐具', '把', '消耗', 10, 20, 6, '倉庫 3 號架'],
    ['s-tablecloth', '一次性桌巾', '派對餐具', '張', '消耗', 35, 30, 10, '倉庫 3 號架'],
    ['s-a4', 'A4 影印紙', '印刷紙品', '張', '消耗', 0.5, 1000, 300, '辦公室'],
    ['s-tablecard', '桌卡', '印刷紙品', '張', '消耗', 8, 100, 30, '辦公室櫃 B'],
    ['s-thanks', '感謝小卡', '印刷紙品', '張', '消耗', 6, 120, 40, '辦公室櫃 B'],
    ['s-wipes', '濕紙巾', '清潔耗材', '包', '消耗', 25, 30, 10, '清潔櫃'],
    ['s-alcohol', '酒精噴瓶', '清潔耗材', '瓶', '消耗', 60, 10, 4, '清潔櫃'],
    ['s-trash', '垃圾袋', '清潔耗材', '個', '消耗', 3, 150, 40, '清潔櫃'],
    ['s-gloves', '拋棄式手套', '清潔耗材', '雙', '消耗', 2, 100, 30, '清潔櫃'],
    ['s-mic', '無線麥克風', '設備器材', '組', '重複使用', 3500, 2, 1, '音控櫃'],
    ['s-speaker', '藍牙音響', '設備器材', '台', '重複使用', 4500, 2, 1, '音控櫃'],
    ['s-ext', '延長線', '設備器材', '條', '重複使用', 250, 6, 2, '音控櫃'],
    ['s-battery', '3 號電池', '設備器材', '顆', '消耗', 10, 40, 12, '音控櫃'],
    ['s-table', '摺疊桌', '設備器材', '張', '重複使用', 1200, 8, 4, '倉庫'],
    ['s-chair', '兒童椅', '設備器材', '張', '重複使用', 350, 20, 10, '倉庫'],
    ['s-box', '收納箱', '包材運輸', '個', '重複使用', 250, 10, 4, '倉庫'],
    ['s-bag', '大型提袋', '包材運輸', '個', '重複使用', 30, 20, 6, '倉庫'],
  ];
  function seedSupplies() {
    return SUPPLIES.map(([id, name, cat, unit, kind, cost, stock, safety, place]) => ({
      id, name, cat, unit, kind: kind === '消耗' ? '消耗' : '重複使用', stock, safety, place, note: '', fin: { unitCost: cost },
    }));
  }

  /* ---------- 需求單（客戶要填／我們要問的） ---------- */
  const SOURCES = ['Instagram', 'Facebook', 'Threads', 'LINE', 'Google 搜尋', '朋友介紹', '舊客戶回訪', '婦幼展', '其他'];
  const BASE_FORM = [
    { k: 'contact', label: '聯絡人', t: 'text' },
    { k: 'phone', label: '聯絡電話', t: 'tel' },
    { k: 'theme', label: '主題／風格', t: 'text' },
    { k: 'colors', label: '主色系', t: 'text' },
    { k: 'source', label: '從哪裡知道我們', t: 'select', opts: SOURCES },
    { k: 'parking', label: '停車需求', t: 'text' },
    { k: 'diet', label: '飲食禁忌／過敏', t: 'text' },
    { k: 'special', label: '特殊需求', t: 'textarea' },
  ];
  const FORM_EXTRA = {
    baby: [
      { k: 'babyName', label: '寶寶姓名', t: 'text' },
      { k: 'babyBirth', label: '寶寶生日', t: 'date' },
      { k: 'babyGender', label: '寶寶性別', t: 'select', opts: ['男寶', '女寶'] },
      { k: 'items', label: '想放的抓周物品', t: 'textarea' },
      { k: 'elders', label: '長輩出席（人數／稱謂）', t: 'text' },
      { k: 'outfit', label: '寶寶服裝（自備／租借）', t: 'select', opts: ['自備', '租借'] },
    ],
    kid: [
      { k: 'kidName', label: '壽星名字', t: 'text' },
      { k: 'age', label: '幾歲生日', t: 'number' },
      { k: 'kidsCount', label: '小朋友人數', t: 'number' },
      { k: 'cake', label: '蛋糕口味／尺寸', t: 'text' },
    ],
    biz: [
      { k: 'company', label: '公司名稱', t: 'text' },
      { k: 'taxId', label: '統一編號', t: 'text' },
      { k: 'invoice', label: '發票抬頭', t: 'text' },
      { k: 'goal', label: '活動目的', t: 'textarea' },
      { k: 'vip', label: '貴賓／致詞名單', t: 'textarea' },
      { k: 'brand', label: '品牌規範（LOGO、主色）', t: 'text' },
    ],
    love: [
      { k: 'couple', label: '主角名字', t: 'text' },
      { k: 'moment', label: '驚喜時間點', t: 'text' },
      { k: 'secret', label: '要不要保密（對方不知情）', t: 'select', opts: ['要保密', '不用'] },
      { k: 'ring', label: '戒指／禮物交付方式', t: 'text' },
    ],
    rent: [
      { k: 'company', label: '單位名稱', t: 'text' },
      { k: 'usage', label: '用途（課程／講座／拍攝…）', t: 'text' },
      { k: 'equip', label: '要用的設備', t: 'textarea' },
    ],
  };
  const formFor = (extra) => [...BASE_FORM, ...(FORM_EXTRA[extra] || [])];

  /* ---------- 活動範本（方案） ---------- */
  const ZZ_RUNDOWN = [
    ['09:00', '進場佈置', '執行'], ['10:30', '佈置完成、拍佈置照', '攝影'], ['11:00', '賓客入場、簽到', '接待'],
    ['11:30', '開場、主持人介紹寶寶', '主持'], ['11:45', '抓周儀式', '主持／攝影'], ['12:15', '切蛋糕、唱生日歌', '主持'],
    ['12:30', '用餐、自由拍照', '接待'], ['13:30', '賓客離場、送客禮', '接待'], ['13:45', '撤場清點、物資歸位', '執行'],
  ];
  const rd = (rows) => rows.map(([t, what, who]) => ({ t, what, who, note: '' }));
  const sl = (pairs) => pairs.map(([sid, qty]) => ({ sid, qty }));
  const ZZ_SUPPLIES = [['s-zhuazhou', 1], ['s-mat', 1], ['s-plate', 1], ['s-crown', 1], ['s-cert', 1], ['s-pen', 3], ['s-guestbook', 1], ['s-namecard', 30],
    ['s-balloon', 40], ['s-balloon5', 30], ['s-foil', 1], ['s-glue', 1], ['s-garland', 1], ['s-dtape', 1], ['s-tape', 1], ['s-ribbon', 1],
    ['s-pump', 1], ['s-arch', 1], ['s-backdrop', 1], ['s-cup', 30], ['s-dish', 25], ['s-fork', 25], ['s-napkin', 2], ['s-candle', 1], ['s-knife', 1],
    ['s-wipes', 2], ['s-alcohol', 1], ['s-trash', 3], ['s-mic', 1], ['s-speaker', 1], ['s-ext', 2], ['s-battery', 4], ['s-thanks', 20]];
  const q = (rows) => rows.map(([name, qty, price]) => ({ name, qty, price }));
  const c = (rows) => rows.map(([cat, name, amount]) => ({ cat, name, amount }));
  function seedTemplates() {
    return [
      {
        id: 'tpl-zz', name: '抓周派對・基本方案', type: '抓周', lead: 30, hours: 3, crewRoles: ['主持', '攝影'], form: formFor('baby'),
        desc: '本館抓周室 3 小時：抓周儀式主持、道具與證書、基礎氣球佈置、平面攝影。最熱賣的入門方案。',
        supplies: sl(ZZ_SUPPLIES), rundown: rd(ZZ_RUNDOWN),
        fin: {
          quote: q([['場地使用（3 小時）', 1, 6000], ['抓周儀式主持', 1, 3500], ['抓周道具組＋證書', 1, 1800], ['基礎氣球佈置', 1, 5000], ['平面攝影（2 小時）', 1, 4500]]),
          costs: c([['廠商外包', '抓周主持人', 2500], ['廠商外包', '平面攝影師', 3000], ['人力', '工讀生 2 人 × 4 小時', 2000]]),
        },
      },
      {
        id: 'tpl-zz-plus', name: '抓周派對・豪華方案', type: '抓周', lead: 45, hours: 4, crewRoles: ['主持', '攝影', '錄影', '佈置', '甜點'], form: formFor('baby'),
        desc: '4 小時包場：客製主題佈置、動態攝影＋精華影片、甜點桌，適合 30 人以上的家族聚會。',
        supplies: sl([...ZZ_SUPPLIES.filter(([s]) => !['s-balloon', 's-cup', 's-dish', 's-fork'].includes(s)), ['s-balloon', 80], ['s-cup', 50], ['s-dish', 40], ['s-fork', 40], ['s-tablecloth', 2], ['s-tablecard', 10]]),
        rundown: rd([['08:30', '進場佈置（主題佈置廠商）', '執行／佈置'], ...ZZ_RUNDOWN.slice(1)]),
        fin: {
          quote: q([['包場使用（4 小時）', 1, 8000], ['抓周儀式主持', 1, 4000], ['客製主題佈置', 1, 18000], ['動態攝影＋精華影片', 1, 12000], ['甜點桌（20 人份）', 1, 8000], ['抓周道具組＋證書', 1, 1800]]),
          costs: c([['廠商外包', '抓周主持人', 3000], ['廠商外包', '主題佈置廠商', 10000], ['廠商外包', '動態攝影', 7000], ['餐飲', '甜點桌', 5000], ['人力', '工讀生 3 人 × 5 小時', 3750]]),
        },
      },
      {
        id: 'tpl-bday', name: '兒童生日派對', type: '生日派對', lead: 30, hours: 3, crewRoles: ['主持', '表演', '攝影'], form: formFor('kid'),
        desc: '主持帶動遊戲＋魔術表演＋氣球佈置，小朋友 15 人內。',
        supplies: sl([['s-balloon', 50], ['s-balloon5', 40], ['s-foil', 2], ['s-glue', 1], ['s-garland', 1], ['s-dtape', 1], ['s-pump', 1], ['s-arch', 1], ['s-pen', 2], ['s-namecard', 20],
          ['s-cup', 30], ['s-dish', 30], ['s-fork', 30], ['s-napkin', 2], ['s-candle', 1], ['s-knife', 1], ['s-wipes', 2], ['s-trash', 3], ['s-chair', 15], ['s-speaker', 1], ['s-mic', 1]]),
        rundown: rd([['13:00', '進場佈置', '執行'], ['14:00', '小朋友報到、名牌', '接待'], ['14:15', '主持帶動遊戲', '主持'], ['14:45', '魔術表演', '表演'],
          ['15:15', '切蛋糕、唱生日歌', '主持'], ['15:30', '點心時間、拍照', '接待'], ['16:00', '送客、撤場', '執行']]),
        fin: {
          quote: q([['場地使用（3 小時）', 1, 6000], ['主持帶動', 1, 3500], ['氣球佈置', 1, 5000], ['魔術表演（30 分鐘）', 1, 6000]]),
          costs: c([['廠商外包', '派對主持', 2500], ['廠商外包', '魔術師', 4000], ['人力', '工讀生 2 人 × 4 小時', 2000]]),
        },
      },
      {
        id: 'tpl-family-day', name: '企業家庭日', type: '企業家庭日', lead: 60, hours: 6, crewRoles: ['主持', '攝影', '外燴', '硬體', '人力'], form: formFor('biz'),
        desc: '80 人企業家庭日：闖關遊戲、主持、外燴餐盒、攝影，含企劃與現場執行。',
        supplies: sl([['s-pen', 20], ['s-marker', 6], ['s-namecard', 100], ['s-guestbook', 1], ['s-balloon', 100], ['s-arch', 1], ['s-pump', 1], ['s-tablecloth', 8], ['s-cup', 100],
          ['s-napkin', 6], ['s-wipes', 6], ['s-trash', 10], ['s-gloves', 20], ['s-table', 6], ['s-ext', 4], ['s-mic', 2], ['s-battery', 8], ['s-tape', 2], ['s-cable', 1], ['s-a4', 100]]),
        rundown: rd([['08:00', '進場、硬體架設', '執行／硬體'], ['09:30', '工作人員行前會議', 'PM'], ['10:00', '報到、領名牌', '接待'], ['10:30', '開場、長官致詞', '主持'],
          ['11:00', '親子闖關遊戲', '關主'], ['12:30', '午餐（外燴餐盒）', '外燴'], ['13:30', '抽獎、頒獎', '主持'], ['14:30', '大合照、賦歸', '攝影'], ['15:00', '撤場', '執行']]),
        fin: {
          quote: q([['活動企劃與執行', 1, 25000], ['場地', 1, 18000], ['專業主持人', 1, 12000], ['闖關遊戲道具與關卡', 1, 8000], ['外燴餐盒', 80, 380], ['活動攝影', 1, 8000], ['現場工作人員', 6, 2000]]),
          costs: c([['廠商外包', '商業主持人', 8000], ['場地', '戶外場地租金', 12000], ['餐飲', '外燴餐盒 80 份', 20000], ['廠商外包', '活動攝影', 5000],
            ['人力', '工作人員 6 人', 9000], ['印刷製作', '關卡板、名牌', 3000], ['交通運費', '貨車來回', 1500]]),
        },
      },
      {
        id: 'tpl-launch', name: '品牌發表／開幕活動', type: '開幕活動', lead: 60, hours: 4, crewRoles: ['主持', '攝影', '錄影', '硬體', '印刷', '餐飲'], form: formFor('biz'),
        desc: '100 人以內的開幕或新品發表：主視覺、背板、燈光音響、主持、攝影錄影、茶點。',
        supplies: sl([['s-pen', 20], ['s-guestbook', 2], ['s-namecard', 120], ['s-tablecard', 20], ['s-ribbon', 3], ['s-balloon', 120], ['s-arch', 1], ['s-backdrop', 1], ['s-cup', 120],
          ['s-napkin', 6], ['s-trash', 10], ['s-ext', 4], ['s-tape', 2], ['s-dtape', 2], ['s-cable', 1]]),
        rundown: rd([['09:00', '硬體進場、背板架設', '硬體／執行'], ['12:00', '彩排', 'PM／主持'], ['13:30', '來賓報到', '接待'], ['14:00', '開場影片、主持開場', '主持'],
          ['14:10', '貴賓致詞、剪綵', '主持'], ['14:30', '新品介紹', '客戶'], ['15:00', '茶點交流、媒體採訪', 'PM'], ['16:00', '活動結束、撤場', '執行']]),
        fin: {
          quote: q([['活動企劃與統籌', 1, 30000], ['主視覺設計', 1, 8000], ['背板輸出與架設', 1, 12000], ['燈光音響', 1, 15000], ['專業主持人', 1, 12000], ['攝影＋錄影', 1, 15000], ['茶點', 100, 150]]),
          costs: c([['廠商外包', '主視覺設計', 5000], ['印刷製作', '背板輸出', 7000], ['廠商外包', '燈光音響', 10000], ['廠商外包', '商業主持人', 8000], ['廠商外包', '攝影＋錄影', 9000],
            ['餐飲', '茶點 100 份', 9000], ['人力', '工作人員 4 人', 6000]]),
        },
      },
      {
        id: 'tpl-propose', name: '求婚驚喜佈置', type: '求婚', lead: 21, hours: 2, crewRoles: ['佈置', '攝影', '花藝'], form: formFor('love'),
        desc: '包場 2 小時：浪漫氣球花藝佈置、攝影跟拍、花束，全程保密。',
        supplies: sl([['s-balloon', 60], ['s-foil', 4], ['s-glue', 1], ['s-ribbon', 2], ['s-dtape', 1], ['s-pump', 1], ['s-arch', 1], ['s-backdrop', 1], ['s-wipes', 1], ['s-trash', 2], ['s-speaker', 1]]),
        rundown: rd([['16:00', '進場佈置', '執行／佈置'], ['18:00', '佈置完成、拍照', '攝影'], ['18:30', '攝影師就位、音樂準備', '攝影'], ['19:00', '主角進場、求婚', '主角'], ['19:30', '合照、香檳', '攝影'], ['20:00', '撤場', '執行']]),
        fin: {
          quote: q([['包場（2 小時）', 1, 4000], ['求婚主題佈置', 1, 15000], ['攝影跟拍', 1, 6000], ['花束', 1, 2500]]),
          costs: c([['廠商外包', '花藝（花束＋桌花）', 1500], ['廠商外包', '攝影跟拍', 3500], ['人力', '佈置人力 2 人', 1600]]),
        },
      },
      {
        id: 'tpl-rent', name: '場地出租（半天）', type: '場地出租', lead: 14, hours: 4, crewRoles: [], form: formFor('rent'),
        desc: '課程、講座、拍攝用的半天場地出租，含基本桌椅與音響。',
        supplies: sl([['s-table', 4], ['s-chair', 20], ['s-ext', 2], ['s-mic', 1], ['s-speaker', 1], ['s-trash', 2], ['s-wipes', 1]]),
        rundown: rd([['09:00', '開門、設備確認', '執行'], ['09:30', '租用單位進場', '客戶'], ['13:00', '使用結束', '客戶'], ['13:15', '清潔、設備歸位', '執行']]),
        fin: { quote: q([['場地租用（4 小時）', 1, 8000], ['清潔費', 1, 1000]]), costs: c([['人力', '清潔與開門', 800]]) },
      },
    ];
  }

  // 每月固定成本（雙正職輕資產，不含老闆薪資）
  const FIXED = [['正職人事', 75000], ['雇主人事附加成本（勞健保、勞退）', 12000], ['行銷廣告', 15000], ['場地租金', 20000], ['水電網路', 5000], ['記帳及系統', 3000], ['維護及雜支', 5000]];
  function defaultSettings(company = '活動企劃公司') {
    return {
      id: 'main', company, phone: '', address: '', taxId: '', perms: EOS.defaultPerms(),
      fin: { fixed: FIXED.map(([name, amount]) => ({ name, amount })), deposit: EOS.DEPOSIT, balanceNote: EOS.BALANCE_NOTE },
    };
  }

  // 從範本開一場活動
  function fromTemplate(tpl, o = {}) {
    const date = o.date || addDays(today(), tpl.lead || 30);
    const clone = (x) => JSON.parse(JSON.stringify(x || []));
    return {
      id: o.id || uid('e'), title: o.title || tpl.name, type: tpl.type, templateId: tpl.id, status: o.status || 'inquiry', date,
      start: o.start || (tpl.rundown && tpl.rundown[0] ? tpl.rundown[0].t : '10:00'), end: o.end || '', clientId: o.clientId || '', venue: o.venue || '本館', address: o.address || '',
      adults: o.adults || 0, kids: o.kids || 0, pmId: o.pmId || '', staffIds: o.staffIds || [],
      formDef: clone(tpl.form), form: o.form || {}, supplies: clone(tpl.supplies).map((l) => ({ ...l, packed: false, back: false })),
      crew: (tpl.crewRoles || []).map((role) => ({ role, vendorId: '', status: '洽詢中', note: '' })), rundown: clone(tpl.rundown),
      tasks: makeTasks(date, tpl.lead || 30), photos: [], notes: '', stockDone: false,
      fin: {
        budget: o.budget || 0, quote: clone(tpl.fin && tpl.fin.quote), discount: 0, costs: clone(tpl.fin && tpl.fin.costs).map((x) => ({ ...x, vendorId: '' })), pays: [], supplyCosts: {},
      },
    };
  }

  /* ---------- 示範佈置照（畫出來的示意圖，不是真的照片） ---------- */
  const PALETTES = [
    ['#FCE8E1', '#E8735A', '#F6C3B5', '#FFFFFF', '#E5B04B'], ['#E6F1EF', '#1F5F5B', '#8CC2B8', '#FFFFFF', '#E5B04B'],
    ['#F7E9F1', '#B5568A', '#E8B4CF', '#FFFFFF', '#C9A7E0'], ['#FFF4DC', '#E5B04B', '#F3D58B', '#FFFFFF', '#E8735A'],
    ['#EAF0FB', '#2E7DBF', '#A9C8EE', '#FFFFFF', '#F2C14E'],
  ];
  // 示範用的滿意度回覆
  const DEMO_SURVEY = [
    {
      overall: 5, decor: 5, flow: 5, service: 5, value: 4, nps: 10, like: '佈置跟討論的一模一樣，長輩都說很漂亮；主持人很會帶抓周的氣氛。', better: '', share: '是', photo: '可以，照片都可以公開', next: ['生日派對'], nextWhen: '明年寶寶兩歲',
    },
    {
      overall: 4, decor: 5, flow: 4, service: 4, value: 4, nps: 8, like: '溝通很快，LINE 問什麼都很快回。', better: '當天停車有點難找，可以先給停車資訊。', share: '是', photo: '可以，但只放沒拍到臉的', next: ['暫時沒有'], nextWhen: '',
    },
    {
      overall: 5, decor: 5, flow: 5, service: 5, value: 5, nps: 9, like: '一手包辦，我們什麼都不用煩惱。', better: '', share: '否', photo: '不要公開', next: ['公司活動'], nextWhen: '年底尾牙',
    },
    {
      overall: 3, decor: 4, flow: 3, service: 3, value: 3, nps: 6, like: '氣球拱門很好看。', better: '流程比預期晚了 20 分鐘開始，小朋友等太久。', share: '否', photo: '', next: [], nextWhen: '',
    },
  ];
  function demoPhoto(seed, label) {
    const p = PALETTES[seed % PALETTES.length];
    let r = seed * 9301 + 49297;
    const rnd = () => { r = (r * 9301 + 49297) % 233280; return r / 233280; };
    const balloons = [];
    for (let i = 0; i < 34; i += 1) {
      const a = Math.PI * (i / 33);
      const rad = 210 + rnd() * 26;
      const x = 400 - Math.cos(a) * rad; const y = 330 - Math.sin(a) * rad;
      const col = [p[1], p[2], p[3], p[4]][Math.floor(rnd() * 4)];
      balloons.push(`<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${(16 + rnd() * 12).toFixed(0)}" fill="${col}" stroke="rgba(0,0,0,.06)"/>`);
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><rect width="800" height="600" fill="${p[0]}"/>`
      + `<rect x="0" y="460" width="800" height="140" fill="${p[2]}" opacity=".45"/><rect x="230" y="190" width="340" height="230" rx="14" fill="${p[3]}" stroke="${p[1]}" stroke-width="4"/>`
      + `${balloons.join('')}<rect x="250" y="400" width="300" height="70" rx="8" fill="${p[1]}"/><circle cx="330" cy="385" r="18" fill="${p[4]}"/><rect x="390" y="360" width="60" height="40" rx="6" fill="${p[3]}" stroke="${p[1]}" stroke-width="3"/>`
      + `<text x="400" y="300" font-size="40" text-anchor="middle" fill="${p[1]}" font-family="sans-serif" font-weight="700">${label}</text>`
      + '<text x="400" y="580" font-size="18" text-anchor="middle" fill="#777" font-family="sans-serif">示範佈置示意圖</text></svg>';
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }

  /* ---------- 示範資料（每一筆都有 demo: true） ---------- */
  function demoData(now = Date.now()) {
    const d0 = today(now);
    const m0 = d0.slice(0, 7);
    const day = (mOff, dd) => `${addMonths(m0, mOff)}-${String(dd).padStart(2, '0')}`;
    const staff = [
      {
        id: 'st-owner', name: '王小美', nick: 'Amy', title: '負責人', dept: '經營管理', role: 'owner', empType: '正職', hireDate: '2024-03-01', phone: '0912-345-678', email: 'amy@example.com', line: 'amy.party', skills: ['主持', '業務', '帶活動'], avail: ['平日白天', '假日'], certs: '', size: 'M', active: true,
        priv: {
          idNo: 'B2XXXXXXXX', birthday: '1988-05-12', address: '台中市西屯區（示範）', emgName: '王先生', emgPhone: '0911-000-111', emgRel: '配偶', payType: '月薪', pay: 0, bank: '（示範）', account: '', insured: '有', pension: 0,
        },
      },
      {
        id: 'st-pm', name: '陳怡君', nick: 'Ivy', title: '活動企劃', dept: '活動企劃部', role: 'pm', empType: '正職', hireDate: '2025-08-01', phone: '0922-111-222', email: 'ivy@example.com', line: 'ivy.plan', skills: ['帶活動', '設計', '社群'], avail: ['平日白天', '假日'], certs: '', size: 'S', active: true,
        priv: {
          idNo: 'B2XXXXXXXX', birthday: '1995-09-03', address: '台中市南屯區（示範）', emgName: '陳媽媽', emgPhone: '0933-000-222', emgRel: '母親', payType: '月薪', pay: 42000, bank: '（示範）', account: '', insured: '有', pension: 0,
        },
      },
      {
        id: 'st-exec', name: '林志豪', nick: '阿豪', title: '活動執行', dept: '執行營運部', role: 'exec', empType: '正職', hireDate: '2025-09-15', phone: '0935-222-333', email: '', line: 'hao.event', skills: ['場控', '佈置', '氣球'], avail: ['平日白天', '平日晚上', '假日'], certs: '氣球造型師證照', size: 'L', active: true,
        priv: {
          idNo: '', birthday: '1997-02-20', address: '', emgName: '', emgPhone: '', emgRel: '', payType: '月薪', pay: 35000, bank: '', account: '', insured: '有', pension: 0,
        },
      },
      {
        id: 'st-admin', name: '張雅婷', nick: '', title: '行政會計（兼職）', dept: '行政管理部', role: 'admin', empType: '兼職', hireDate: '2026-01-05', phone: '0955-333-444', email: '', line: '', skills: ['會計'], avail: ['平日白天'], certs: '', size: 'M', active: true,
        priv: {
          idNo: 'B2XXXXXXXX', birthday: '1990-11-30', address: '台中市北區（示範）', emgName: '張先生', emgPhone: '0966-000-333', emgRel: '配偶', payType: '時薪', pay: 220, bank: '（示範）', account: '', insured: '有', pension: 0,
        },
      },
      {
        id: 'st-part', name: '李小安', nick: '', title: '活動工讀生', dept: '執行營運部', role: 'part', empType: '工讀', hireDate: '2026-06-01', phone: '0977-444-555', email: '', line: '', skills: ['佈置'], avail: ['假日'], certs: '', size: 'S', active: true,
        priv: {
          idNo: '', birthday: '', address: '', emgName: '', emgPhone: '', emgRel: '', payType: '時薪', pay: 220, bank: '', account: '', insured: '無', pension: 0,
        },
      },
    ];
    const clients = [
      ['c1', '林先生＆林太太', '個人', '林太太', '0910-100-201', 'Instagram', '寶寶林小恩，第一胎'],
      ['c2', '黃媽媽', '個人', '黃媽媽', '0921-200-302', '朋友介紹', '老客戶介紹，兩個孩子'],
      ['c3', '好日子建設股份有限公司', '企業', '人資 吳經理', '04-2255-6677', 'Google 搜尋', '每年辦家庭日和尾牙'],
      ['c4', '森森咖啡', '企業', '老闆 Leo', '0930-300-403', 'Instagram', '第二家分店開幕'],
      ['c5', '陳先生', '個人', '陳先生', '0918-400-504', 'Threads', '求婚，女友不能知道'],
      ['c6', '吳太太', '個人', '吳太太', '0937-500-605', 'LINE', '兒子 6 歲生日'],
      ['c7', '張爸爸', '個人', '張爸爸', '0958-600-706', '婦幼展', '雙胞胎抓周'],
      ['c8', '晨光牙醫診所', '企業', '院長秘書', '04-2333-8899', '舊客戶回訪', '員工 20 人'],
      ['c9', '小樹親子共學團', '團體', '團長 Mia', '0929-700-807', 'Facebook', '每月固定租場地上課'],
      ['c10', '劉小姐', '個人', '劉小姐', '0975-800-908', 'Instagram', '性別揭曉派對'],
      ['c11', '周太太', '個人', '周太太', '0963-900-111', '朋友介紹', '女兒小米，去年辦抓周'],
      ['c12', '晨曦科技有限公司', '企業', '行政 蔡小姐', '04-2468-1357', 'Google 搜尋', '員工 50 人，去年在這裡辦尾牙'],
    ].map(([id, name, kind, contact, phone, source, note]) => ({
      id, name, kind, contact, phone, email: '', line: '', source, address: '台中市', note, tags: [], demo: true,
    }));
    const vendors = [
      ['v1', '光影工作室 小傑', 'photo', '中部', 3000, 4500, 5, '轉帳，活動後 7 天'],
      ['v2', '幸福快門 婷婷', 'photo', '台中、彰化', 3500, 5000, 4, '當天現金'],
      ['v3', '動態影像 阿凱', 'photo', '全台', 7000, 12000, 5, '訂金 50%'],
      ['v4', '笑笑主持 小芸', 'host', '台中', 2500, 3500, 5, '當天現金'],
      ['v5', '金嗓主持 Kevin', 'host', '中部', 8000, 12000, 4, '發票，月結'],
      ['v6', '泡泡氣球坊', 'decor', '台中', 3000, 5000, 4, '訂金 30%'],
      ['v7', '花伴花藝', 'decor', '台中', 1500, 2500, 5, '轉帳'],
      ['v8', '夢想主題佈置', 'decor', '中部', 10000, 18000, 4, '訂金 50%'],
      ['v9', '甜心甜點桌', 'food', '台中', 5000, 8000, 5, '訂金 30%'],
      ['v10', '好食光外燴', 'food', '中部', 250, 380, 4, '月結 30 天'],
      ['v11', '聲光音響工程', 'av', '中部', 10000, 15000, 4, '發票，活動後付清'],
      ['v12', '魔法師阿傑', 'show', '全台', 4000, 6000, 5, '當天現金'],
      ['v13', '氣球小丑 Lulu', 'show', '台中', 3000, 4500, 4, '當天現金'],
      ['v14', '工讀生 小陳', 'crew', '台中', 250, 300, 4, '時薪，當天現金'],
      ['v15', '工讀生 Momo', 'crew', '台中', 250, 300, 5, '時薪，當天現金'],
      ['v16', '專業場控 大偉', 'crew', '中部', 3500, 5000, 5, '日薪，轉帳'],
      ['v17', '大印刷輸出', 'print', '台中', 7000, 12000, 4, '月結'],
      ['v18', '綠地露營園區', 'venue', '台中', 12000, 18000, 4, '訂金 30%'],
      ['v19', '手作老師 Rita', 'teach', '台中', 2000, 3500, 5, '轉帳'],
      ['v20', '台中親子小編 KOL', 'promo', '台中', 3000, 0, 4, '互惠或稿費'],
      ['v21', '安心產物保險（活動險）', 'pro', '全台', 1500, 0, 4, '保費'],
      ['v22', '好帳記帳士事務所', 'pro', '台中', 3000, 0, 5, '月費'],
    ].map(([id, name, cat, area, cost, price, rating, payTerms]) => ({
      id, name, cat, contact: name.split(' ').pop(), phone: '', line: '', email: '', area, portfolio: '', payTerms, cancelTerms: '活動前 7 天取消退訂金一半', backupId: '', rating, active: true, note: '', fin: { cost, price, unit: ['v10', 'v14', 'v15'].includes(id) ? (id === 'v10' ? '每人' : '每小時') : '每場' }, demo: true,
    }));
    vendors.find((v) => v.id === 'v1').backupId = 'v2';
    vendors.find((v) => v.id === 'v4').backupId = 'v5';
    vendors.find((v) => v.id === 'v6').backupId = 'v8';
    // 合作價格談到哪裡（主持、攝影、佈置、餐飲）
    [['v4', 'set', -20, '一年 10 場以上每場 2,300'], ['v5', 'quoted', -6, ''], ['v1', 'set', -15, '平日場 9 折'], ['v2', 'ask', -3, ''], ['v6', 'quoted', -8, '氣球拱門另計'], ['v9', 'ask', -2, '']]
      .forEach(([id, deal, off, note]) => Object.assign(vendors.find((v) => v.id === id), { deal, dealAt: addDays(d0, off), dealNote: note }));
    const T = Object.fromEntries(seedTemplates().map((t) => [t.id, t]));
    const plan = [
      // [月份偏移, 日, 範本, 標題, 客戶, 狀態, 大人, 小孩, 折扣, 廠商]
      [-2, 4, 'tpl-zz', '林小恩 抓周派對', 'c1', 'closed', 18, 4, 0, { 主持: 'v4', 攝影: 'v1' }],
      [-2, 11, 'tpl-bday', '黃家大寶 7 歲生日', 'c2', 'closed', 10, 14, 500, { 主持: 'v4', 表演: 'v12' }],
      [-2, 18, 'tpl-family-day', '好日子建設 秋季家庭日', 'c3', 'closed', 60, 25, 3000, { 主持: 'v5', 攝影: 'v1', 外燴: 'v10', 硬體: 'v11', 人力: 'v16' }],
      [-2, 25, 'tpl-rent', '小樹共學團 手作課', 'c9', 'closed', 12, 12, 0, {}],
      [-1, 1, 'tpl-zz-plus', '張家雙胞胎 豪華抓周', 'c7', 'closed', 30, 6, 2000, {
        主持: 'v4', 攝影: 'v2', 錄影: 'v3', 佈置: 'v8', 甜點: 'v9',
      }],
      [-1, 8, 'tpl-launch', '森森咖啡 二店開幕', 'c4', 'closed', 80, 0, 5000, {
        主持: 'v5', 攝影: 'v3', 硬體: 'v11', 印刷: 'v17', 餐飲: 'v10',
      }],
      [-1, 15, 'tpl-propose', '陳先生 求婚驚喜', 'c5', 'closed', 2, 0, 0, { 佈置: 'v6', 攝影: 'v2', 花藝: 'v7' }],
      [-1, 22, 'tpl-zz', '黃家小寶 抓周', 'c2', 'closed', 15, 3, 800, { 主持: 'v4', 攝影: 'v1' }],
      [-1, 29, 'tpl-rent', '小樹共學團 聖誕手作', 'c9', 'closed', 12, 12, 0, {}],
      [0, 6, 'tpl-bday', '吳家 6 歲恐龍生日派對', 'c6', 'done', 8, 12, 0, { 主持: 'v4', 表演: 'v13' }],
      [0, 13, 'tpl-zz', '劉家 抓周＋性別揭曉', 'c10', 'done', 20, 2, 0, { 主持: 'v4', 攝影: 'v2' }],
      [0, 20, 'tpl-family-day', '晨光牙醫 年終員工團聚', 'c8', 'prep', 20, 8, 0, { 主持: 'v5', 攝影: 'v1', 外燴: 'v10' }],
      [0, 27, 'tpl-zz', '王家 抓周派對', '', 'signed', 16, 3, 0, { 主持: 'v4' }],
      [1, 10, 'tpl-family-day', '好日子建設 春酒', 'c3', 'quoted', 120, 0, 0, {}],
      [1, 17, 'tpl-zz-plus', '林家二寶 豪華抓周', 'c1', 'signed', 28, 5, 1000, { 主持: 'v4', 攝影: 'v1', 佈置: 'v8' }],
      [1, 24, 'tpl-propose', '求婚詢問（Threads）', '', 'inquiry', 2, 0, 0, {}],
      // 去年的老客人（回購提醒：寶寶快滿 2 歲、尾牙快一週年）
      [-11, 9, 'tpl-zz', '周家小米 抓周', 'c11', 'closed', 16, 3, 0, { 主持: 'v4', 攝影: 'v2' }],
      [-11, 22, 'tpl-family-day', '晨曦科技 尾牙', 'c12', 'closed', 50, 0, 2000, { 主持: 'v5', 攝影: 'v1', 外燴: 'v10' }],
    ];
    let seed = 1;
    const events = plan.map(([mo, dd, tid, title, clientId, status, adults, kids, discount, crewMap], i) => {
      const date = day(mo, dd);
      const ev = fromTemplate(T[tid], {
        id: `e${i + 1}`, title, date, clientId, status, adults, kids, pmId: 'st-pm', staffIds: ['st-exec', 'st-part'],
      });
      ev.demo = true;
      if (title.includes('尾牙')) ev.type = '尾牙春酒';
      ev.fin.discount = discount;
      ev.crew.forEach((cr) => {
        if (crewMap[cr.role]) { cr.vendorId = crewMap[cr.role]; cr.status = status === 'closed' ? '已付款' : '已確認'; }
      });
      // 成本項目對到這場的廠商（主持人的費用 → 主持廠商）
      const KEY = [['主持', '主持'], ['攝影', '攝影'], ['錄影', '錄影'], ['佈置', '佈置'], ['甜點', '甜點'], ['外燴', '外燴'], ['魔術', '表演'], ['花藝', '花藝'], ['燈光', '硬體'], ['背板', '印刷'], ['茶點', '餐飲']];
      ev.fin.costs.forEach((co) => {
        const k = KEY.find(([w]) => co.name.includes(w));
        const cr = k && ev.crew.find((x) => x.role === k[1] && x.vendorId);
        if (cr) co.vendorId = cr.vendorId;
      });
      const cl = clients.find((x) => x.id === clientId);
      ev.form = {
        contact: cl ? cl.contact : '王媽媽', phone: cl ? cl.phone : '0988-123-456', source: cl ? cl.source : 'Instagram', theme: ['森林小動物', '粉色夢幻', '藍色海洋', '復古英倫', '恐龍探險'][i % 5], colors: ['奶茶＋綠', '粉＋金', '藍＋白', '酒紅＋金', '綠＋橘'][i % 5],
      };
      if (tid.startsWith('tpl-zz')) Object.assign(ev.form, { babyName: title.split(' ')[0].replace(/家.*/, '寶寶'), babyGender: i % 2 ? '女寶' : '男寶', outfit: '自備' });
      if (title.startsWith('周家小米')) ev.form.babyName = '小米';
      const revenue = ev.fin.quote.reduce((s, x) => s + x.qty * x.price, 0) - discount;
      ev.fin.budget = Math.round(revenue / 1000) * 1000;
      const past = date < d0;
      // 跟期：日期過了的工作都做完；結案的全部做完
      ev.tasks.forEach((t) => {
        if (status === 'closed' || t.due < d0) { t.done = true; t.by = 'st-pm'; }
        if (status === 'inquiry' && t.phase > 1) t.done = false;
      });
      // 肖像權：簽約時問過客人（示範資料各種情況都有）
      if (['signed', 'prep', 'done', 'closed'].includes(status)) ev.consent = ['public', 'noface', 'public', 'private'][i % 4];
      // 收款：簽約收訂金 2,000（轉帳），尾款活動當天現場付
      const dep = Math.min(EOS.DEPOSIT, revenue);
      if (['signed', 'prep', 'done', 'closed'].includes(status)) ev.fin.pays.push({ date: addDays(date, -Math.min(30, T[tid].lead - 3)), amount: dep, kind: '訂金', note: '轉帳' });
      if (['done', 'closed'].includes(status)) ev.fin.pays.push({ date, amount: revenue - dep, kind: '尾款', note: i % 2 ? '現場刷卡' : '現場付現' });
      ev.fin.pays = ev.fin.pays.filter((p) => p.amount > 0);
      if (past || status === 'done') {
        ev.supplies.forEach((l) => { l.packed = true; l.back = status === 'closed'; });
        ev.photos = [0, 1].map((k) => {
          seed += 1;
          return {
            id: uid('p'), url: demoPhoto(seed + i, ev.form.theme), cap: k ? '活動當天' : `${ev.form.theme}主題佈置`, kind: k ? '活動' : '佈置', at: date, by: 'st-exec', demo: true,
          };
        });
      }
      if (status === 'closed') {
        ev.stockDone = true;
        ev.fin.supplyCosts = {};
        ev.supplies.forEach((l) => { const s = SUPPLIES.find((x) => x[0] === l.sid); if (s) ev.fin.supplyCosts[l.sid] = s[5]; });
        // 實際成本跟預算有點差距，比較真實
        if (i % 3 === 0) ev.fin.costs.push({ cat: '交通運費', name: '臨時叫車運道具', amount: 600, vendorId: '' });
        if (i % 4 === 1) ev.fin.costs.push({ cat: '其他', name: '追加氣球', amount: 450, vendorId: '' });
        ev.notes = '客戶很滿意，已邀請 Google 評論。';
        // 結案的活動：客人填過滿意度問卷（示範各種回覆）
        const sv = DEMO_SURVEY[i % DEMO_SURVEY.length];
        ev.survey = { ...sv, next: [...sv.next] };
        ev.surveyAt = Math.min(Date.now() - 3600e3, Date.parse(`${addDays(date, 3)}T12:30:00Z`));
        ev.surveySent = ev.surveyAt - 86400e3;
        // 結案的活動：幫廠商打過分數（求婚那場的攝影交件晚，示範「要注意」）
        ev.vrate = {};
        EOS.eventVendors(ev).forEach((vid, k) => {
          const low = title.includes('求婚') && vid === 'v2';
          ev.vrate[vid] = {
            score: low ? 2 : (i + k) % 3 ? 5 : 4, again: low ? '看情況' : '會', note: low ? '交件晚了一週，夜景照偏暗' : ['準時、配合度高', '客人很喜歡', ''][(i + k) % 3], by: 'st-pm', at: Date.parse(`${addDays(date, 2)}T10:00:00Z`),
          };
        });
      }
      return ev;
    });
    const schedule = [
      [0, 2, '10:00', '週會：本月活動進度', '會議', ['st-owner', 'st-pm', 'st-exec']],
      [0, 9, '10:00', '週會：本月活動進度', '會議', ['st-owner', 'st-pm', 'st-exec']],
      [0, 16, '10:00', '週會：本月活動進度', '會議', ['st-owner', 'st-pm', 'st-exec']],
      [0, 23, '10:00', '週會：本月活動進度', '會議', ['st-owner', 'st-pm', 'st-exec']],
      [0, 11, '14:00', '晨光牙醫 場勘', '場勘', ['st-pm', 'st-exec']],
      [0, 15, '15:00', '氣球、紙杯補貨採購', '採購', ['st-exec']],
      [0, 18, '13:00', '新年主題佈置拍攝（IG 素材）', '拍攝', ['st-pm', 'st-part']],
      [0, 31, '', '跨年休假', '休假', ['st-part']],
      [1, 5, '14:00', '好日子建設 春酒提案會議', '會議', ['st-owner', 'st-pm']],
    ].map(([mo, dd, time, title, kind, staffIds], i) => {
      // 31 號＝那個月的最後一天
      const date = dd > 28 ? addDays(`${addMonths(m0, mo + 1)}-01`, -1) : day(mo, dd);
      return {
        id: `sc${i + 1}`, date, time, end: '', title, kind, staffIds, eventId: '', place: kind === '場勘' ? '晨光牙醫' : '', note: '', demo: true,
      };
    });
    const purchases = [
      [0, 3, 's-balloon', 300, 3, '泡泡氣球坊'], [0, 3, 's-glue', 6, 50, '泡泡氣球坊'], [0, 15, 's-cup', 500, 1.5, '大賣場'], [0, 15, 's-pen', 50, 5, '文具行'],
      [-1, 5, 's-cert', 50, 25, '大印刷輸出'], [-1, 20, 's-foil', 20, 80, '泡泡氣球坊'],
    ].map(([mo, dd, sid, qty, cost, from], i) => ({
      id: `pu${i + 1}`, date: day(mo, dd), sid, qty, from, note: '', fin: { unitCost: cost }, demo: true,
    }));
    return {
      staff, clients, vendors, events, schedule, purchases,
    };
  }

  Object.assign(EOS, {
    seedSupplies, seedTemplates, defaultSettings, fromTemplate, demoData, demoPhoto, BASE_FORM, FORM_EXTRA, SOURCES,
  });
}(typeof globalThis !== 'undefined' ? globalThis : this));
