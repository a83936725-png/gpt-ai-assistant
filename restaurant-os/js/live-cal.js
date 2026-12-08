/* 行事曆：把系統裡有日期的事排成月曆，加上餐廳老闆、店長每週／每月／每季／每年固定要做的事。
   系統裡的事：班、請假、問卷截止、班表自動發布、叫貨到貨、客訴期限、行銷活動、總部對帳單、巡店改善。
   固定事項：報稅、勞健保、消防檢修、衛生講習、盤點、看報表……（L.CAL_RT；遇假日順延的照主管機關公告）。
   L.cal(st, D, ym) → 這個月每一天的事；L.ics(st, D) → 手機行事曆檔（.ics）；動作 calDone 把固定事項打勾。
   每一件事都點得開（數字說明 'cal'）：日期怎麼來的、要做什麼、到哪一頁做。 */
(function (root) {
  const OS = root.OS;
  const L = OS.live;
  const { hm, money } = OS;
  const pad = (n) => String(n).padStart(2, '0');
  const no = (msg) => { throw new L.Oops(msg); };

  // 類別：[名稱, 分組]；分組用在篩選和顏色
  L.CAL_KIND = {
    shift: ['班', 'sched'], leave: ['請假', 'sched'], sv: ['問卷截止', 'sched'], pub: ['班表發布', 'sched'],
    po: ['到貨', 'ops'], cmp: ['客訴期限', 'ops'], fix: ['巡店改善', 'ops'],
    mkt: ['行銷活動', 'mkt'], bill: ['總部對帳單', 'rt'], rt: ['固定事項', 'rt'],
  };
  L.CAL_GROUP = { sched: '排班', ops: '營運', mkt: '行銷', rt: '固定事項' };
  L.CAL_AREA = { money: '錢和稅', law: '法規安全', people: '人', ops: '營運', plan: '計畫' };
  L.CAL_WHO = { o: '老闆', m: '店長', om: '老闆或店長' };

  /* 固定事項。r：w 每週（wd 0＝週一）｜m 每月（d：幾號，-1＝月底；ms：只有這些月份）｜y 每年（m 月 d 日）
     who：o 老闆、m 店長、om 兩個都看得到（誰做都可以）；go：到哪一頁做
     dl：法定期限（報稅、繳費、申報）：最後一天碰到週六、日或國定假日，順延到下一個上班日（行政程序法第 48 條，OS.dueShift）；
         dl: 2 是不順延的法定期限（電子發票存證時限，財政部規定遇假日不延長）
     on（選填）：照「法規」頁填的店家資料決定要不要列（例如小規模營業人、公司組織），p 是 L.lawProf(st) */
  L.CAL_RT = [
    // 每週
    { id: 'wk-num', t: '看上週營收、單數、客單價', who: 'om', area: 'money', go: 'sales', r: { k: 'w', wd: 0 },
      why: '一週看一次，比月底才發現少賺好調整。', how: ['報表頁看上週每天的單數和營收', '和前一週比，差超過一成的那天找原因（天氣、活動、缺人、缺貨）', '原因寫在日結備註，月底看報表時用得到'] },
    { id: 'wk-cmp', t: '這週的客訴和評論都回了', who: 'm', area: 'ops', go: 'cmp', r: { k: 'w', wd: 4 },
      why: '客訴和負評放著不回，影響的是之後的客人。', how: ['客訴頁看還沒結案的，期限快到的先處理', '評論頁看還沒回的 Google 評論', '同樣的問題出現兩次以上，補進 SOP（知識中心）'] },
    // 每月
    { id: 'mo-pay', t: '結上個月工時、算薪資、發薪資單', who: 'om', area: 'people', go: 'law', r: { k: 'm', d: 1 },
      why: '打卡、請假、加班都在系統裡，月初結一次，發薪才不會漏算。工資清冊要保存 5 年，發薪時要給每個人工資明細（勞基法第 23 條；施行細則第 14-1 條）。', how: ['打卡有漏的先補登（人員頁）', '法規頁「工資清冊」選上個月，核對加班、休息日、國定假日、請假', '按「關帳並發薪資單」：清冊存 5 年，每個人收到自己的薪資單'] },
    { id: 'mo-pl', t: '看上個月損益', who: 'o', area: 'money', go: 'finance', r: { k: 'm', d: 5 },
      why: '每月看一次營收、食材、人事、房租和淨利，知道錢花到哪裡。', how: ['財務頁切到上個月', '看食材成本率、人力成本率有沒有比上上個月高', '變最多的一項找原因，寫下這個月要調整的一件事'] },
    { id: 'mo-wht', dl: 1, t: '繳扣繳稅款（上個月有扣繳才要）', who: 'o', area: 'law', r: { k: 'm', d: 10 },
      why: '上個月付薪資、租金、勞務報酬有扣繳稅款，要在每月 10 日前繳。逾期有滯納金和罰鍰。', how: ['和記帳士確認上個月有沒有扣繳', '有的話照繳款書繳', '繳款證明存檔'] },
    { id: 'mo-sup', t: '和廠商對帳', who: 'm', area: 'money', go: 'stock', r: { k: 'm', d: 25 },
      why: '付款前先對帳，避免付錯或重複付。', how: ['收齊廠商的對帳單', '和叫貨單、驗收的實收數量逐筆比對', '單價變了要問清楚，退貨和短少要扣'] },
    { id: 'mo-count', t: '月底盤點庫存', who: 'm', area: 'ops', go: 'stock', r: { k: 'm', d: -1 },
      why: '帳上庫存和實際對不上，食材成本和損益就不準。', how: ['打烊後到庫存頁按「盤點」', '兩人一組，一人點一人記', '差異大的品項複查，原因寫在備註'] },
    { id: 'mo-ins', dl: 1, t: '繳勞保、就保、職保、健保（上個月的）和勞退（上上個月的）', who: 'o', area: 'law', r: { k: 'm', d: -1 },
      why: '勞保、就保、職災保險、工資墊償基金和健保（含雇主補充保費）是次月底前繳；勞退是再次月底前繳，例如 1 月份的勞退 3 月底前繳（勞工保險條例第 16 條、健保法第 30 條、勞工退休金條例第 19 條）。勞保、健保逾期有 15 天寬限期，勞退沒有寬限期、每天加徵 3% 滯納金。', how: ['核對繳款單的人數和投保薪資', '繳款，或確認自動扣繳有扣到', '繳費證明存檔'] },
    // 單月（每兩個月一期）
    { id: 'bi-blank', dl: 2, t: '上傳空白未使用的發票字軌（用電子發票的店）', who: 'om', area: 'law', r: { k: 'm', d: 10, ms: [1, 3, 5, 7, 9, 11] }, on: (p) => p.inv !== 'small',
      why: '電子發票每兩個月一期，沒用完的空白號碼要在次期開始 10 日內上傳到財政部電子發票平台；這個期限碰到假日不順延。開給一般客人的發票，開立後 2 天內就要上傳（財政部存證資訊範圍及時限表）。', how: ['到電子發票整合服務平台', '上傳上一期沒用完的空白字軌號碼', '截圖存檔'] },
    { id: 'bi-vat', dl: 1, t: '營業稅申報（用統一發票的店）', who: 'o', area: 'law', r: { k: 'm', d: 15, ms: [1, 3, 5, 7, 9, 11] }, on: (p) => p.inv !== 'small',
      why: '每兩個月一期，單月 15 日前申報前兩個月的營業稅，沒有銷售額也要申報（營業稅法第 35 條）。', how: ['記帳士整理前兩個月的銷項、進項', '確認應納稅額後繳款', '申報書和繳款書存檔'] },
    { id: 'q-vat', dl: 1, t: '繳營業稅（小規模營業人，國稅局查定）', who: 'o', area: 'law', r: { k: 'm', d: 10, ms: [2, 5, 8, 11] }, on: (p) => p.inv === 'small',
      why: '免用統一發票的小規模營業人（平均每月銷售額未達 20 萬元）由國稅局每季查定 1% 營業稅，寄繳款書，在 2、5、8、11 月 10 日前繳上一季的（營業稅法第 13、40 條）。進項憑證可以申報扣減。連鎖加盟店通常會被核定要用統一發票。', how: ['收到國稅局的繳款書', '核對金額後繳款', '進項憑證整理好，要扣減的在期限內申報'] },
    // 每季
    { id: 'q-equip', t: '設備保養：冰箱、冷凍庫、製冰機、排油煙機', who: 'm', area: 'ops', r: { k: 'm', d: 15, ms: [3, 6, 9, 12] },
      why: '設備壞在尖峰時損失最大；排油煙機和管道積油也是火災的主因。', how: ['量冰箱 7°C 以下、冷凍庫 -18°C 以下', '排油煙機濾網、管道請廠商清洗', '保養紀錄留著，壞掉時比較好求償'] },
    { id: 'q-due', t: '檢查合約、保險、證照到期日', who: 'o', area: 'law', r: { k: 'm', d: 20, ms: [1, 4, 7, 10] },
      why: '房租約、保險、證照過期才發現，會影響營業，也來不及談條件。', how: ['整理一張到期表：項目、到期日', '三個月內到期的提早聯絡', '房租約至少提前三個月談'] },
    { id: 'q-lm', t: '開勞資會議', who: 'o', area: 'law', go: 'law', r: { k: 'm', d: 25, ms: [3, 6, 9, 12] },
      why: '每家店都要開勞資會議，至少每 3 個月一次（勞資會議實施辦法第 2、18 條）。要員工加班、休息日上班、實施彈性工時，都要先經勞資會議同意（勞基法第 32 條）。勞資雙方代表各 2 到 15 人，勞方代表由全體員工選；選好 15 天內報勞工局備查。', how: ['第一次：員工選出勞方代表，報勞工局備查', '會議討論加班、排班、休假、工作環境', '會議紀錄存檔，同意加班的決議寫清楚'] },
    { id: 'q-price', t: '價格與成本檢查（菜單分析）', who: 'o', area: 'money', go: 'sales', r: { k: 'm', d: 28, ms: [3, 6, 9, 12] },
      why: '食材和人力成本一直在變，售價太久沒調，毛利會慢慢被吃掉。', how: ['報表頁看菜單分析：每道菜的成本和毛利', '進價變了先改食材進價，毛利會重算', '決定調價、換規格或換廠商'] },
    // 每半年
    { id: 'h-fire', dl: 1, t: '消防安全設備檢修申報', who: 'o', area: 'law', r: { k: 'm', d: -1, ms: [5, 11] },
      why: '餐廳屬於甲類場所（各類場所消防安全設備設置標準第 12 條），每半年檢修並申報一次，期限是 5 月底和 11 月底（消防安全設備檢修及申報辦法第 5 條）。要請消防設備師或消防設備士檢修；只有滅火器、標示設備、緊急照明燈的店，管理權人可以自己檢修申報。檢修日距前一次申報期限至少 3 個月；縣市消防局可能另定期限，以當地通知為準。沒申報罰 1 萬到 5 萬（消防法第 9、38 條）。', how: ['提早一個月約消防設備師或消防設備士', '檢修後向消防局申報', '逃生通道不能堆貨，滅火器看壓力和期限'] },
    // 每年
    { id: 'y-wage', t: '新年度最低工資生效：檢查時薪和投保薪資', who: 'o', area: 'law', go: 'team', r: { k: 'y', m: 1, d: 1 },
      why: '最低工資（最低工資法）通常 1 月 1 日調整，2027 年起月薪 30,900、時薪 205。時薪、月薪和勞健保投保薪資低於新標準的都要調；「人員」頁會列出要調的人。', how: ['人員頁看「勞健保、勞退」上面列的人', '按「編輯」把時薪改掉', '投保薪資一起申報調整'] },
    { id: 'y-bonus', t: '決定年終獎金和尾牙', who: 'o', area: 'people', r: { k: 'y', m: 1, d: 10 },
      why: '年終和尾牙要提早決定，現金才有時間準備。', how: ['看全年淨利和現金', '決定發放方式和總額', '年終金額記進這個月的支出'] },
    { id: 'y-wh', dl: 1, t: '扣繳憑單申報（含免扣繳的薪資）', who: 'o', area: 'law', r: { k: 'y', m: 1, d: 31 },
      why: '每年 1 月申報前一年發給員工、房東的所得和扣繳；沒有扣稅的薪資也要申報免扣繳憑單（所得稅法第 89、92 條）。1 月有連續 3 天以上國定假日時延到 2 月 5 日。二代健保補充保費的扣費明細也是 1 月底前彙報。', how: ['記帳士整理全年薪資、租金（法規頁可以下載每月工資清冊）', '核對名單和金額', '1 月底前申報'] },
    { id: 'y-whs', dl: 1, t: '寄扣繳憑單給員工', who: 'o', area: 'law', r: { k: 'y', m: 2, d: 10 },
      why: '員工報個人所得稅要用，2 月 10 日前要給（1 月有連續 3 天以上國定假日時延到 2 月 15 日）。', how: ['下載扣繳憑單', '寄給每位員工（電子的也可以）', '記下寄出日期'] },
    { id: 'h-insadj', dl: 1, t: '申報調整投保薪資（有調薪的人）', who: 'o', area: 'law', r: { k: 'm', d: -1, ms: [2, 8] },
      why: '2 到 7 月調薪的，8 月底前申報；8 月到隔年 1 月調薪的，2 月底前申報，次月 1 日生效（勞工保險條例第 14 條、職保法第 17 條、健保法第 21 條、勞工退休金條例第 15 條）。最低工資調整時勞保局會主動調整最低級距。', how: ['法規頁「工資清冊」看這半年月薪變多的人', '對照投保薪資分級表', '向勞保局、健保署申報調整'] },
    { id: 'y-labor', t: '勞動條件自我檢查（店內自訂）', who: 'o', area: 'law', go: 'law', r: { k: 'y', m: 3, d: 31 },
      why: '這不是法定期限，是店裡自己排的檢查。勞動部 114 年工讀生專案檢查，違規的事業有一半以上是餐館，最常見的是國定假日上班沒加倍、例假休息日沒排好、休息日工資算錯。', how: ['法規頁看每一項有沒有紅色', '對照契約、工時、加班費、例休假、特休、工資清冊', '排班頁的勞基法檢查有沒有紅框'] },
    { id: 'y-health', t: '安排員工年度健康檢查', who: 'm', area: 'law', go: 'law', r: { k: 'y', m: 4, d: 30 },
      why: '兩種檢查：一、食品從業人員新進要先檢查合格才能上工，之後每年至少一次（A 型肝炎、傷寒、出疹、膿瘡、外傷、手部皮膚病；食品良好衛生規範準則附件二）。二、勞工新進要做一般體格檢查，在職的照年齡定期健康檢查（勞工健康保護規則），費用由店家付，紀錄保存 7 年。4/30 是店內自訂的時間。', how: ['法規頁看誰的檢查快到期', '約醫院或診所，兩種檢查可以一起做', '在「人員」填檢查日期，報告影本存檔'] },
    { id: 'y-cit', dl: 1, t: '營利事業所得稅結算申報', who: 'o', area: 'law', go: 'finance', r: { k: 'y', m: 5, d: 31 }, on: (p) => p.inv !== 'small',
      why: '每年 5 月申報去年的營所稅（所得稅法第 71 條）。獨資、合夥也要申報，但不用繳營所稅，所得算進負責人的綜合所得稅；國稅局核定的小規模營利事業不用申報。', how: ['4 月先和記帳士看去年損益', '確認稅額，放進 5 月的現金', '5 月底前申報繳納'] },
    { id: 'y-food', t: '確認食品業者登錄資料（非登不可）', who: 'o', area: 'law', go: 'law', r: { k: 'y', m: 7, d: 31 },
      why: '有商業登記的餐廳要先登錄才能營業，每年要申報確認一次登錄內容（不限月份，7/31 是店內期限）；登錄內容變更要在 30 天內更新，115 年 7 月起要填產品責任保險資料（食品安全衛生管理法第 8 條；食品業者登錄辦法第 4、7 條）。', how: ['登入食品藥物業者登錄平台', '地址、負責人、營業項目有變的更新', '確認後截圖存檔'] },
    { id: 'y-prepay', dl: 1, t: '營所稅暫繳', who: 'o', area: 'law', r: { k: 'y', m: 9, d: 30 }, on: (p) => p.reg === 'co',
      why: '公司 9 月要先暫繳今年一部分的營所稅，8 月就要預留現金；獨資、合夥和小規模營利事業不用暫繳（所得稅法第 67、69 條）。', how: ['記帳士試算暫繳金額', '確認後繳納', '繳款書存檔'] },
    { id: 'y-train', t: '衛生教育訓練時數補齊', who: 'm', area: 'law', go: 'law', r: { k: 'y', m: 10, d: 31 },
      why: '每位員工新進至少 3 小時、在職每年至少 3 小時食品衛生教育訓練，要作成紀錄（食品良好衛生規範準則附件二）。業別要設技術證照人員的店（例如一般餐館），持證廚師每年至少 8 小時衛生講習，並在食藥署平台登錄時數（食品業者專門職業或技術證照人員設置及管理辦法第 6、9 條）。10/31 是店內期限。', how: ['法規頁看每個人今年的時數', '不夠的安排店內訓練或報名衛生局認可的講習', '在法規頁登記訓練，證明影本存檔'] },
    { id: 'y-cover', t: '年度保險續保：產品責任險（強制）、火險、公共意外責任險', who: 'o', area: 'law', go: 'law', r: { k: 'y', m: 10, d: 31 },
      why: '有商業登記的餐廳一定要投保產品責任保險，最低保額：每人身體傷害 100 萬、每次事故身體傷害 400 萬、保險期間累計 1,000 萬；沒保罰 3 萬到 300 萬（食品安全衛生管理法第 13、47 條）。公共意外責任險要不要保照縣市規定；裝潢、設備變多了火險保額要跟著調。', how: ['列出所有保單、保額、到期日', '請業務報價或比價', '續保後在法規頁更新到期日，產品責任險資料同步到食品業者登錄'] },
    { id: 'y-plan', t: '排明年檔期、連假、尾牙', who: 'o', area: 'plan', go: 'mkt', r: { k: 'y', m: 11, d: 30 },
      why: '明年的活動、連假、旺季淡季先排好，人力和預算才好安排。', how: ['標出國定假日和連假', '決定要做的節慶活動', '大事排進行事曆，告訴店長'] },
    { id: 'y-budget', t: '明年營收目標和預算', who: 'o', area: 'plan', go: 'finance', r: { k: 'y', m: 12, d: 20 },
      why: '有目標和預算，明年每個月才知道做得好不好。', how: ['看今年每月營收、食材、人事', '訂明年每月的營收目標', '主要費用訂預算'] },
    { id: 'y-stock', t: '年度盤點', who: 'm', area: 'ops', go: 'stock', r: { k: 'y', m: 12, d: 31 },
      why: '年底盤點是報稅和算成本的依據。', how: ['公告盤點時間', '全部食材、物料、設備清點', '過期和報廢的另外列，結果給記帳士'] },
  ];
  L.calRtOf = (id) => L.CAL_RT.find((x) => x.id === id) || null;

  const lastDay = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
  L.calLast = lastDay;
  // 規則用說的
  L.calRule = (r) => {
    const dd = (d) => (d === -1 ? '月底' : `${d} 日`);
    if (r.k === 'w') return `每週${OS.WEEK[r.wd]}`;
    if (r.k === 'y') return `每年 ${r.m}/${r.d}`;
    if (!r.ms) return `每月 ${dd(r.d)}`;
    const ms = r.ms.join('、');
    if (r.ms.length === 6) return `單月（${ms} 月）${dd(r.d)}`;
    if (r.ms.length === 4) return `每季（${ms} 月）${dd(r.d)}`;
    return `每半年（${ms} 月）${dd(r.d)}`;
  };
  // 這一天是不是這個固定事項的日子
  L.calRtOn = (r, date) => {
    const m = +date.slice(5, 7);
    const d = +date.slice(8, 10);
    if (r.k === 'w') return L.dowOf(date) === r.wd;
    if (r.k === 'y') return m === r.m && d === r.d;
    if (r.ms && !r.ms.includes(m)) return false;
    return r.d === -1 ? d === lastDay(date.slice(0, 7)) : d === r.d;
  };
  // 某一天以後（含）下一次的日子
  L.calRtNext = (r, date) => {
    for (let k = 0; k < 400; k += 1) { const x = L.addDays(date, k); if (L.calRtOn(r, x)) return x; }
    return null;
  };
  // 法定期限遇假日順延後的最後一天（不是法定期限、或沒有碰到假日：就是原本那天）
  L.calDue = (x, date) => (x.dl === 1 ? OS.dueShift(date) : date);
  // 為什麼順延：週六、週日、國定假日名稱
  L.calOffWhy = (date) => { const h = OS.holiOf(date); return h ? h.name : L.dowOf(date) === 5 ? '週六' : '週日'; };
  // 這個角色看得到的固定事項
  // 店裡沒有在職的店長時，店長的事也排給老闆
  L.calHasMgr = (st) => L.active(st).some((s) => s.role === 'manager');
  L.calRtFor = (st, role) => {
    // 照店家資料（法規頁）不適用的不列：例如小規模營業人沒有營業稅申報、獨資不用暫繳
    const p = L.lawProf ? L.lawProf(st) : {};
    const all = L.CAL_RT.filter((x) => !x.on || x.on(p, st));
    if (role === 'manager') return all.filter((x) => x.who.includes('m'));
    if (role !== 'owner') return [];
    return L.calHasMgr(st) ? all.filter((x) => x.who.includes('o')) : all;
  };

  // 打勾紀錄：st.calDone['固定事項id|日期'] = { by, date, t }
  const doneKey = (id, date) => `${id}|${date}`;
  L.calDoneOf = (st, id, date) => (st.calDone && st.calDone[doneKey(id, date)]) || null;

  /* ---------- 一段日期裡的事 ---------- */
  const nameOf = (st, id) => { const s = L.staffOf(st, id); return s ? s.name : '（已離職）'; };
  const ev = (kind, date, ref, o) => ({ id: `${kind}|${date}|${ref}`, kind, grp: L.CAL_KIND[kind][1], date, t: null, ...o });
  L.calRange = function calRange(st, D, from, to) {
    const me = D.me;
    const mgr = D.mgr;
    const now = D.now;
    const out = [];
    const inR = (d) => d >= from && d <= to;
    // 班：員工看自己的；店長、老闆每天一筆（幾個人、幾小時）
    const shifts = st.shifts.filter((x) => inR(x.date) && (mgr || (!x.draft && x.sid === me.id)));
    if (mgr) {
      const by = {};
      shifts.forEach((x) => { (by[x.date] = by[x.date] || []).push(x); });
      Object.keys(by).forEach((date) => {
        const list = by[date].sort((a, b) => a.s - b.s);
        const ppl = new Set(list.map((x) => x.sid)).size;
        const hrs = Math.round(OS.sum(list, (x) => OS.workH(x)) * 10) / 10;
        const draft = list.some((x) => x.draft);
        const mine = list.filter((x) => x.sid === me.id && !x.draft);
        out.push(ev('shift', date, '', {
          t: list[0].s, title: `${ppl} 人上班`, short: `班 ${ppl} 人`, sub: `共 ${hrs} 小時${draft ? '・有草稿' : ''}${mine.length ? `・你 ${mine.map((x) => `${hm(x.s)}–${hm(x.e)}`).join('、')}` : ''}`,
          go: 'schedule', list: list.map((x) => x.id), ppl, hrs, draft, mine: mine.length > 0,
        }));
      });
    } else {
      shifts.sort((a, b) => a.date.localeCompare(b.date) || a.s - b.s).forEach((x) => out.push(ev('shift', x.date, x.id, {
        t: x.s, t2: x.e, title: `${hm(x.s)}–${hm(x.e)} 上班`, short: `${hm(x.s)} 班`, sub: OS.workH(x) ? `有薪 ${OS.workH(x)} 小時` : '', go: 'schedule', sid: x.sid, mine: true,
      })));
    }
    // 請假：員工看自己的；店長看全部（沒准的不放）
    st.leaves.filter((l) => inR(l.date) && l.st !== 'no' && (mgr || l.sid === me.id)).forEach((l) => out.push(ev('leave', l.date, l.id, {
      title: `${nameOf(st, l.sid)} 請假${l.st === 'pending' ? '（待核准）' : ''}`, short: `${nameOf(st, l.sid)} 假`, sub: l.why || '', go: 'schedule', lvl: l.st === 'pending' && mgr ? 'mid' : '', mine: l.sid === me.id,
    })));
    // 問卷截止：有發的問卷
    Object.keys(st.survey || {}).forEach((mon) => {
      const sv = st.survey[mon];
      if (!sv || !inR(sv.due)) return;
      const k = L.svStat(st, now, mon);
      const mine = !mgr && k && k.crew.some((s) => s.id === me.id);
      if (!mgr && !mine) return;
      const doneMe = mine && sv.ans[me.id];
      out.push(ev('sv', sv.due, mon, {
        title: `下週可上班時間問卷截止（${L.md(mon)} 那週）`, short: '問卷截止',
        sub: mgr ? `已填 ${k.done.length}/${k.crew.length} 人` : doneMe ? '你已經填了' : '你還沒填', go: 'schedule', mon,
        lvl: (mgr ? k.left.length : !doneMe) && sv.due >= now.date ? 'mid' : '', mine: !!mine,
      }));
    });
    // 班表自動發布：下一次
    const nx = L.schedNext ? L.schedNext(st, now) : null;
    if (nx && inR(nx.date)) {
      out.push(ev('pub', nx.date, '', { t: nx.t, title: '下週班表自動發布', short: '班表發布', sub: `${hm(nx.t)}・通知全員${mgr ? '；有勞基法違規就不發布，先通知店長' : ''}`, go: 'schedule' }));
    }
    if (mgr) {
      // 叫貨：還沒到的，照預計到貨時間；同一天的合成一筆
      const pos = {};
      st.pos.filter((p) => p.st === 'sent').forEach((p) => {
        const at = L.fromAbs(L.absMin(p.date, p.eta == null ? p.at : p.eta));
        if (inR(at.date)) (pos[at.date] = pos[at.date] || []).push({ p, at });
      });
      Object.keys(pos).forEach((date) => {
        const list = pos[date].sort((x, y) => x.at.t - y.at.t);
        const nameOfIng = (p) => (st.ing.find((x) => x.id === p.iid) || { name: '（已刪除的食材）' }).name;
        const late = list.filter((x) => L.absMin(date, x.at.t) < L.absMin(now.date, now.min));
        // 跨過半夜才到的（例如打烊叫的貨）不寫幾點，跟庫存頁「預計明天到」一樣
        const timed = list.filter((x) => x.at.date === x.p.date);
        out.push(ev('po', date, '', {
          t: timed.length ? timed[0].at.t : null, title: `${list.length} 張叫貨單到貨`, short: `到貨 ${list.length}`,
          sub: `${list.slice(0, 4).map((x) => nameOfIng(x.p)).join('、')}${list.length > 4 ? ` 等 ${list.length} 樣` : ''}${late.length ? `・${late.length} 張已過預計時間` : ''}`,
          go: 'stock', lvl: late.length ? 'mid' : '', pos: list.map((x) => x.p.id),
        }));
      });
      // 行銷活動：開始、結束
      (st.camps || []).forEach((cp) => {
        if (inR(cp.from)) out.push(ev('mkt', cp.from, `${cp.id}:a`, { title: `活動開始：${cp.name}`, short: cp.name, sub: `${cp.to ? `到 ${L.md(cp.to)}` : '還沒設結束日'}${cp.cost ? `・花費 ${money(cp.cost)}` : ''}`, go: 'mkt', camp: cp.id }));
        if (cp.to && cp.to !== cp.from && inR(cp.to)) out.push(ev('mkt', cp.to, `${cp.id}:z`, { title: `活動結束：${cp.name}`, short: `${cp.name}結束`, sub: `${L.md(cp.from)} 起`, go: 'mkt', camp: cp.id }));
      });
    }
    // 客訴期限：還沒結案的（員工只看自己登記和交給自己的）
    ((D.cmp && D.cmp.open) || []).forEach((c) => {
      const due = L.fromAbs(c.dueAt);
      if (!inR(due.date) || (!mgr && c.to !== me.id)) return;
      out.push(ev('cmp', due.date, c.id, {
        t: due.t, title: `客訴要結案：${L.CMP_CAT[c.cat] || ''}`, short: '客訴期限', sub: `${L.CMP_LVL[c.lvl] || ''}・負責 ${nameOf(st, c.to)}${c.over ? '・已逾期' : ''}`, go: 'cmp', lvl: c.over ? 'high' : 'mid', mine: c.to === me.id,
      }));
    });
    // 加盟店：對帳單付款期限（老闆）、巡店改善期限（店長以上）
    if (D.hq) {
      D.hq.bills.filter((b) => b.st !== 'paid' && inR(b.due)).forEach((b) => out.push(ev('bill', b.due, b.id, {
        title: `付總部 ${+b.mon.slice(5)} 月對帳單`, short: '付對帳單', sub: `還要付 ${money(b.left)}・${b.label}`, go: 'finance', lvl: b.over ? 'high' : 'mid',
      })));
      if (D.rank >= 2) D.hq.fixes.filter((f) => inR(f.due)).forEach((f) => out.push(ev('fix', f.due, `${f.aid}:${f.item}`, {
        title: `巡店改善回報：${f.text}`, short: '巡店改善', sub: `${L.md(f.adate)} 巡店・${f.by}${f.over ? '・已逾期' : ''}`, go: 'today', lvl: f.over ? 'high' : 'mid', fixRef: `${f.aid}|${f.item}`,
      })));
    }
    // 固定事項
    const rts = L.calRtFor(st, me.role);
    if (rts.length) {
      for (let d = from; d <= to; d = L.addDays(d, 1)) {
        rts.forEach((x) => {
          if (!L.calRtOn(x.r, d)) return;
          const done = L.calDoneOf(st, x.id, d);
          const due = L.calDue(x, d);
          out.push(ev('rt', d, x.id, {
            title: x.t, short: x.t, sub: `${L.calRule(x.r)}・${L.CAL_AREA[x.area]}・${L.CAL_WHO[x.who]}${due !== d ? `・遇${L.calOffWhy(d)}順延到 ${L.dayLabel(due)}` : ''}${done ? `・${nameOf(st, done.by)} ${L.md(done.date)} 完成` : ''}`,
            go: x.go || '', rt: x.id, done: !!done, due, lvl: !done && due < now.date && d >= L.addDays(now.date, -30) ? 'mid' : '',
          }));
        });
      }
    }
    const ord = Object.keys(L.CAL_KIND);
    return out.sort((a, b) => a.date.localeCompare(b.date) || (a.t == null ? 1e4 : a.t) - (b.t == null ? 1e4 : b.t) || ord.indexOf(a.kind) - ord.indexOf(b.kind));
  };

  /* ---------- 一個月（月曆用：週一開始，前後補滿一週） ---------- */
  L.cal = function cal(st, D, ym) {
    const first = `${ym}-01`;
    const last = `${ym}-${pad(lastDay(ym))}`;
    const g0 = L.monday(first);
    const g1 = L.addDays(L.monday(last), 6);
    const all = L.calRange(st, D, g0, g1);
    const days = [];
    for (let d = g0; d <= g1; d = L.addDays(d, 1)) days.push({ date: d, out: d.slice(0, 7) !== ym, today: d === D.now.date, holi: OS.holiOf(d), ev: all.filter((x) => x.date === d) });
    const ev = all.filter((x) => x.date.slice(0, 7) === ym);
    // 這個月的國定假日和補假；known＝有這個月的假日資料（人事總處公布後才有）
    const holi = days.filter((d) => !d.out && d.holi).map((d) => d.holi);
    return { ym, first, last, days, ev, holi, known: OS.holiKnown(first) && OS.holiKnown(last) };
  };
  L.calMonAdd = (ym, n) => { const [y, m] = ym.split('-').map(Number); const k = y * 12 + (m - 1) + n; return `${Math.floor(k / 12)}-${pad((k % 12) + 1)}`; };
  // 用 id 找回一件事（id ＝ 類別|日期|編號）
  L.calFind = (st, D, id) => {
    const [, date] = String(id).split('|');
    if (!L.isDate(date)) return null;
    return L.calRange(st, D, date, date).find((x) => x.id === id) || null;
  };
  // 摘要：今天、接下來 7 天、這個月；逾期還沒打勾的固定事項（30 天內）
  L.calSum = (st, D, ym) => {
    const today = D.now.date;
    const wk = L.calRange(st, D, today, L.addDays(today, 6));
    // 順延後的期限還沒過的不算逾期
    const late = L.calRange(st, D, L.addDays(today, -30), L.addDays(today, -1)).filter((x) => x.kind === 'rt' && !x.done && x.due < today);
    const M = L.cal(st, D, ym || today.slice(0, 7));
    return { today: wk.filter((x) => x.date === today), week: wk, late, mon: M.ev, ym: M.ym, holi: L.holiNext(today, L.HOLI_AHEAD) };
  };
  /* 國定假日那天排了誰、多付多少（照班表：每人那天 8 小時內的有薪工時再給一倍）。
     sid（選填）：只看這個人的、而且只算已發布的班（員工看自己的） */
  L.holiCost = (st, date, sid) => {
    if (!OS.holiPay(date)) return null;
    const by = {};
    st.shifts.filter((x) => x.date === date && (!sid || (x.sid === sid && !x.draft))).forEach((x) => {
      const o = by[x.sid] || (by[x.sid] = { sid: x.sid, h: 0, list: [], draft: false });
      o.h += OS.workH(x);
      o.list.push(x);
      o.draft = o.draft || !!x.draft;
    });
    const ppl = Object.values(by).map((o) => {
      const s = L.staffOf(st, o.sid);
      const wage = s ? s.wage : 0;
      const hol = Math.min(8, o.h);
      return { ...o, wage, hol, extra: hol * wage };
    }).sort((a, b) => b.extra - a.extra);
    return { date, ppl, hours: OS.sum(ppl, (p) => p.h), extra: OS.sum(ppl, (p) => p.extra), draft: ppl.some((p) => p.draft) };
  };
  /* 接下來 n 天的國定假日（含補假）：今天頁、行事曆提醒排班和備料 */
  L.HOLI_AHEAD = 21;
  L.holiNext = (from, n) => {
    const out = [];
    for (let k = 0; k <= n; k += 1) { const h = OS.holiOf(L.addDays(from, k)); if (h) out.push(h); }
    return out;
  };

  /* ---------- 打勾：固定事項做完了 ---------- */
  L.def('calDone', 'manager', (st, a, c) => {
    const x = L.calRtOf(a.id) || no('找不到這個固定事項');
    const date = a.date;
    if (!L.isDate(date) || !L.calRtOn(x.r, date)) no('這一天沒有這件事');
    const role = (L.staffOf(st, c.me) || {}).role;
    if (!L.calRtFor(st, role).includes(x)) no(`這件事是${L.CAL_WHO[x.who]}的`);
    if (date > L.addDays(c.now.date, 31) || date < L.addDays(c.now.date, -400)) no('只能勾一個月內到一年前的');
    st.calDone = st.calDone || {};
    const k = doneKey(x.id, date);
    if (a.undo) {
      if (!st.calDone[k]) return '本來就還沒完成';
      delete st.calDone[k];
      L.logIt(st, c.now, c.who.name, `${c.who.name} 把「${x.t}」改回還沒完成`, [`${L.dayLabel(date)}`]);
      return `「${x.t}」改回還沒完成`;
    }
    if (st.calDone[k]) return `「${x.t}」已經完成了`;
    st.calDone[k] = { by: c.me, date: c.now.date, t: c.now.min };
    // 只留一年多的紀錄
    const cut = L.addDays(c.now.date, -400);
    Object.keys(st.calDone).forEach((y) => { if (y.split('|')[1] < cut) delete st.calDone[y]; });
    L.logIt(st, c.now, c.who.name, `${c.who.name} 完成「${x.t}」`, [`${L.dayLabel(date)}（${L.calRule(x.r)}）`]);
    return `「${x.t}」完成，已打勾`;
  });

  /* ---------- 手機行事曆檔（.ics，iPhone、Android、Google 日曆都能匯入） ----------
     接下來 62 天系統裡的事（班只放自己的）＋固定事項（重複的行程，手機會一直往後排）。
     時間一律換成 UTC（台灣沒有夏令時間，-8 小時）；同一件事的 UID 固定，重新匯入會更新而不是多一筆。 */
  const icsEsc = (s) => String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  const bytes = (ch) => { const c = ch.codePointAt(0); return c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4; };
  // 每行最多 75 個位元組（中文一個字 3 個），超過的折到下一行、開頭空一格
  const fold = (line) => {
    const out = [];
    let cur = '';
    let n = 0;
    Array.from(line).forEach((ch) => {
      const b = bytes(ch);
      if (n + b > (out.length ? 74 : 75)) { out.push(cur); cur = ''; n = 0; }
      cur += ch;
      n += b;
    });
    out.push(cur);
    return out.join('\r\n ');
  };
  L.icsFold = fold;
  const ymd = (date) => date.replace(/-/g, '');
  const utc = (date, t) => { const x = L.fromAbs(L.absMin(date, t) - 8 * 60); return `${ymd(x.date)}T${pad(Math.floor(x.t / 60))}${pad(x.t % 60)}00Z`; };
  const BYDAY = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
  L.icsRule = (r) => {
    if (r.k === 'w') return `FREQ=WEEKLY;BYDAY=${BYDAY[r.wd]}`;
    if (r.k === 'y') return `FREQ=YEARLY;BYMONTH=${r.m};BYMONTHDAY=${r.d}`;
    if (r.ms) return `FREQ=YEARLY;BYMONTH=${r.ms.join(',')};BYMONTHDAY=${r.d}`;
    return `FREQ=MONTHLY;BYMONTHDAY=${r.d}`;
  };
  L.ICS_DAYS = 62;
  const DUE_TXT = '法定期限：最後一天碰到週六、日或國定假日，順延到下一個上班日（行政程序法第 48 條）；稅務期限以財政部公告為準。';
  L.CAL_DUE_TXT = DUE_TXT;
  const NOSHIFT_TXT = '法定期限，碰到週六、日或國定假日不順延（電子發票存證時限，財政部規定），要在當天以前完成。';
  L.ics = function ics(st, D) {
    const now = D.now;
    const stamp = utc(now.date, now.min);
    const uidOf = (s) => `${String(s).replace(/[^0-9A-Za-z-]/g, '-')}@restaurant-os`;
    const store = st.store.name;
    const L0 = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//restaurant-os//calendar//ZH-TW', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
      `X-WR-CALNAME:${icsEsc(`${store}・${D.me.name}`)}`, 'X-WR-TIMEZONE:Asia/Taipei'];
    const body = [];
    let n = 0;
    const add = (o) => {
      if (!o.rule) n += 1;
      body.push('BEGIN:VEVENT', `UID:${uidOf(o.uid)}`, `DTSTAMP:${stamp}`, ...o.when, `SUMMARY:${icsEsc(o.sum)}`);
      if (o.desc) body.push(`DESCRIPTION:${icsEsc(o.desc)}`);
      if (o.rule) body.push(`RRULE:${o.rule}`);
      body.push('END:VEVENT');
    };
    const allDay = (date) => [`DTSTART;VALUE=DATE:${ymd(date)}`, `DTEND;VALUE=DATE:${ymd(L.addDays(date, 1))}`];
    const list = L.calRange(st, D, now.date, L.addDays(now.date, L.ICS_DAYS)).filter((x) => x.kind !== 'rt' && x.kind !== 'po' && (x.kind !== 'shift' || x.mine));
    list.forEach((x) => {
      if (x.kind === 'shift' && x.t2 != null) {
        add({ uid: `shift-${x.id.split('|')[2]}`, when: [`DTSTART:${utc(x.date, x.t)}`, `DTEND:${utc(x.date, x.t2)}`], sum: `${store} 上班`, desc: x.sub });
      } else if (x.kind === 'shift') {
        // 店長、老闆自己的班：從那天的班裡找出自己的
        st.shifts.filter((s) => x.list.includes(s.id) && s.sid === D.me.id && !s.draft).forEach((s) => add({ uid: `shift-${s.id}`, when: [`DTSTART:${utc(s.date, s.s)}`, `DTEND:${utc(s.date, s.e)}`], sum: `${store} 上班`, desc: `有薪 ${OS.workH(s)} 小時` }));
      } else {
        add({ uid: x.id.replace(/\|/g, '-'), when: x.t != null ? [`DTSTART:${utc(x.date, x.t)}`, `DTEND:${utc(x.date, Math.min(x.t + 30, 24 * 60 - 1))}`] : allDay(x.date), sum: `${L.CAL_KIND[x.kind][0]}：${x.title}`, desc: x.sub });
      }
    });
    const rts = L.calRtFor(st, D.me.role);
    rts.forEach((x) => {
      const d0 = L.calRtNext(x.r, now.date);
      add({ uid: `rt-${x.id}`, when: allDay(d0), sum: x.t, desc: `${L.calRule(x.r)}・${L.CAL_WHO[x.who]}\n${x.why}\n${x.how.map((s, i) => `${i + 1}. ${s}`).join('\n')}${x.dl === 1 ? `\n${DUE_TXT}` : x.dl === 2 ? `\n${NOSHIFT_TXT}` : ''}`, rule: L.icsRule(x.r) });
    });
    const text = [...L0, ...body, 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
    // 檔名用英文和數字：有些手機和瀏覽器遇到中文檔名會變成「download」
    return { text, n, rt: rts.length, name: `${D.mgr ? 'calendar' : 'my-shifts'}-${ymd(now.date)}.ics` };
  };

  /* ---------- 數字說明（瀏覽器才有；伺服器只載入上面的引擎） ---------- */
  if (!L.whyDef) return;
  const def = L.whyDef;
  const ref = L.whyRef;
  const kindWhy = {
    shift: '班表發布後才會出現在員工的行事曆；店長看得到草稿。',
    leave: '核准後當天的班會自動移除；待核准的店長要記得處理。',
    sv: '截止那天 10:00 系統提醒還沒填的人，晚上照問卷排好下週草稿。',
    pub: '時間到了（之後第一次有人打開系統時）就發布下週班表、通知全員。',
    po: '照叫貨時填的廠商送貨時間算；到了要在庫存頁驗收，實收數量會進庫存。',
    cmp: () => `客訴期限照嚴重程度：${Object.entries(L.CMP_DUE).map(([k, m]) => `${L.CMP_LVL[k]} ${m / 60} 小時`).join('、')}內要結案。`,
    mkt: '活動成效跟開始前 4 週同一個星期幾比單數和營收。',
    bill: () => `總部每月 1 日開立上個月的對帳單，次月 ${L.chain.BILL_DUE} 日前付款。`,
    fix: () => `巡店不合格的項目，店長要在 ${L.chain.AUDIT_FIX_DAYS} 天內回報改善。`,
  };
  // 固定事項的期限說明：法定期限遇假日順延（這次有沒有順延、延到哪天）；店裡自己排的事可以提早或延後
  const rtDueWhy = (x, date) => {
    if (!x.dl) return '這是店裡自己排的固定時間，碰到假日可以提早或延後做。';
    if (x.dl === 2) return NOSHIFT_TXT;
    const due = L.calDue(x, date);
    return `${DUE_TXT}${due !== date ? `這次 ${L.md(date)} 是${L.calOffWhy(date)}，最後一天是 ${L.dayLabel(due)}。` : ''}`;
  };
  /* 國定假日：那天排了誰、多付多少、法規；補假：公家機關放假、期限順延，民間照約定 */
  const h1 = (x) => Math.round(x * 10) / 10;
  def('holi', 1, (st, D, a) => {
    const h = OS.holiOf(a);
    if (!h) return null;
    const date = h.date;
    const w = D.dates.findIndex((ds) => ds.includes(date));
    const calc = [`${L.dayLabel(date)}：${h.name}${h.pay ? '（國定假日）' : ''}`];
    const why = [];
    const to = [];
    if (h.pay) {
      if (D.mgr) {
        const C = L.holiCost(st, date);
        if (C.ppl.length) {
          calc.push(`排了 ${C.ppl.length} 人、有薪 ${h1(C.hours)} 小時${C.draft ? '（有草稿）' : ''}`,
            ...C.ppl.map((p) => `${nameOf(st, p.sid)} ${p.list.map((x) => `${hm(x.s)}–${hm(x.e)}`).join('、')}：加倍 ${h1(p.hol)} 小時 × 時薪 ${money(p.wage)} ＝ 多 ${money(p.extra)}`),
            `這天國定假日多付 ${money(C.extra)}（班表預估；實際照打卡算）`);
        } else calc.push(date < D.now.date ? '這天沒有人上班' : '這天還沒有排班');
        if (w >= 0) to.push(ref('wkCost', w, `${w ? '下週' : '本週'}人力成本`, ''));
        to.push(ref('fc', date, '這天的預估單量', `${L.dayForecast(st, date).n} 單`));
      } else {
        const C = L.holiCost(st, date, D.me.id);
        const p = C.ppl[0];
        calc.push(p ? `你這天的班 ${p.list.map((x) => `${hm(x.s)}–${hm(x.e)}`).join('、')}：有薪 ${h1(p.h)} 小時，其中 ${h1(p.hol)} 小時工資加倍${p.wage ? `，多 ${money(p.extra)}` : ''}` : '你這天沒有班（已發布的班表）');
        if (w >= 0) to.push(ref('myWeek', w, `我${w ? '下週' : '本週'}的工時與薪資`, ''));
      }
      why.push('國定假日是勞工的有薪假（勞基法第 37 條）。這天要員工上班須經本人同意，工資加倍：8 小時內多給一倍，超過 8 小時的照加班算（勞基法第 39 條）。');
      why.push('國定假日剛好碰到員工的例假或休息日，要另外補假一天，日期由勞資雙方約定（勞動部解釋）；經勞資協商也可以把國定假日調到別天，調移後原本那天照平常算。');
      if (D.mgr) why.push('時薪人員：國定假日原本是約定上班的日子，讓員工放假也要照給工資，排班時要算進成本。這天的客人也跟平常不一樣，預估單量會照過去假日的日結調整。');
    } else {
      const o = OS.holiOf(h.obs);
      calc.push(`${L.dayLabel(h.obs)}是${o ? o.name : '國定假日'}，碰到週末，政府機關改在這天補假`);
      why.push('公家機關、學校、銀行和郵局這天休息：報稅、繳費這類期限碰到這天，會順延到下一個上班日。');
      why.push('民間公司的補假日由勞資雙方約定，不一定是這天；跟員工約定的補假日是這天，那天上班才要加倍。系統不會自動把這天算加倍。');
      if (D.mgr) to.push(ref('fc', date, '這天的預估單量', `${L.dayForecast(st, date).n} 單`));
    }
    // 這一天讓哪些法定期限順延
    const moved = L.calRange(st, D, L.addDays(date, -10), date).filter((x) => x.kind === 'rt' && x.due > date && x.date <= date);
    moved.forEach((x) => calc.push(`期限順延：${x.title} ${L.md(x.date)} → ${L.dayLabel(x.due)}`));
    return {
      title: h.pay ? `國定假日：${h.name}` : `補假：${h.name}`, value: h.pay ? '上班工資加倍' : '公家機關放假',
      calc, from: [], to, why: [...why, '日期照行政院人事行政總處公布的政府行政機關辦公日曆表；規定以勞動部、主管機關最新公告為準。'], todo: D.mgr && h.pay && w >= 0 ? [{ text: '看排班', view: 'schedule', rank: 2 }] : [],
    };
  });
  def('cal', 1, (st, D, a) => {
    const [kind, date, id] = String(a).split('|');
    // 固定事項一覽：rt||id（沒有日期）→ 看下一次
    if (kind === 'rt' && !date) {
      const x = L.calRtOf(id);
      if (!x || !L.calRtFor(st, D.me.role).includes(x)) return null;
      const nx = L.calRtNext(x.r, D.now.date);
      const done = L.calDoneOf(st, x.id, nx);
      return {
        title: x.t, value: L.calRule(x.r),
        calc: [`${L.calRule(x.r)}・${L.CAL_AREA[x.area]}・${L.CAL_WHO[x.who]}`, `下一次：${L.dayLabel(nx)}${L.calDue(x, nx) !== nx ? `，遇${L.calOffWhy(nx)}順延到 ${L.dayLabel(L.calDue(x, nx))}` : ''}${done ? '（已完成）' : ''}`, ...x.how.map((s, i) => `${i + 1}. ${s}`)],
        from: [], to: [], why: [x.why, rtDueWhy(x, nx)], todo: [],
      };
    }
    const e = L.calFind(st, D, a);
    if (!e) return null;
    const head = `${L.dayLabel(e.date)}${e.t != null ? ` ${hm(e.t)}${e.t2 != null ? `–${hm(e.t2)}` : ''}` : ''}`;
    if (e.kind === 'rt') {
      const x = L.calRtOf(e.rt);
      const done = L.calDoneOf(st, x.id, e.date);
      return {
        title: x.t, value: L.dayLabel(e.date),
        calc: [`${L.calRule(x.r)} → ${L.dayLabel(e.date)}`, `${L.CAL_AREA[x.area]}・${L.CAL_WHO[x.who]}`, done ? `${nameOf(st, done.by)} ${L.md(done.date)} ${hm(done.t)} 打勾完成` : e.date < D.now.date ? '日子過了，還沒打勾' : '還沒到／還沒做', ...x.how.map((s, i) => `${i + 1}. ${s}`)],
        from: [], to: [], why: [x.why, rtDueWhy(x, e.date)], todo: [],
      };
    }
    const from = [];
    if (e.kind === 'shift' && e.sid) from.push(ref('shift', e.id.split('|')[2], `${L.md(e.date)} 的班`, ''));
    if (e.kind === 'shift' && e.list) st.shifts.filter((s) => e.list.includes(s.id)).sort((p, q) => p.s - q.s).forEach((s) => from.push(ref('shift', s.id, `${nameOf(st, s.sid)} ${hm(s.s)}–${hm(s.e)}${s.draft ? '（草稿）' : ''}`, '')));
    if (e.kind === 'leave') from.push(ref('leave', e.id.split('|')[2], '請假', ''));
    if (e.kind === 'sv') from.push(ref(D.mgr ? 'svDone' : 'svMe', e.mon, '問卷填了沒', ''));
    if (e.kind === 'pub') from.push(ref('schedAuto', '', '每週自動發布', ''));
    if (e.kind === 'po') e.pos.forEach((id) => { const p = st.pos.find((x) => x.id === id); const i = st.ing.find((x) => x.id === p.iid); from.push(ref('po', id, `${id} ${i ? i.name : ''}`, '')); });
    if (e.kind === 'cmp') from.push(ref('cmpItem', e.id.split('|')[2], '這筆客訴', ''));
    if (e.kind === 'mkt') from.push(ref('camp', e.camp, '活動成效', ''));
    if (e.kind === 'bill') from.push(ref('bill', e.id.split('|')[2], '對帳單', ''));
    if (e.kind === 'fix') from.push(ref('fix', e.fixRef, '改善事項', ''));
    return {
      title: `${L.CAL_KIND[e.kind][0]}：${e.title}`, value: head,
      calc: [head, e.sub].filter(Boolean),
      from, to: [], why: [typeof kindWhy[e.kind] === 'function' ? kindWhy[e.kind]() : kindWhy[e.kind]].filter(Boolean), todo: [],
    };
  });
  // 摘要（行事曆頁上方）：today 今天｜week 接下來 7 天｜late 過了還沒打勾｜mon:YYYY-MM 這個月
  def('calSum', 1, (st, D, a) => {
    const ym = /^mon:\d{4}-\d{2}$/.test(a) ? a.slice(4) : null;
    const S = L.calSum(st, D, ym);
    const pick = a === 'today' ? S.today : a === 'week' ? S.week : a === 'late' ? S.late : S.mon;
    const label = a === 'today' ? '今天的事' : a === 'week' ? '接下來 7 天' : a === 'late' ? '過了還沒打勾的固定事項' : `${+S.ym.slice(5)} 月的事`;
    const cnt = {};
    pick.forEach((x) => { cnt[x.kind] = (cnt[x.kind] || 0) + 1; });
    return {
      title: label, value: `${pick.length} 件`,
      calc: [Object.keys(cnt).length ? Object.entries(cnt).map(([k, n]) => `${L.CAL_KIND[k][0]} ${n}`).join('・') : '沒有事', ...pick.slice(0, 12).map((x) => `${L.dayLabel(x.date)}${x.t != null ? ` ${hm(x.t)}` : ''}：${x.title}`), pick.length > 12 ? `還有 ${pick.length - 12} 件` : ''].filter(Boolean),
      from: pick.slice(0, 8).map((x) => ref('cal', x.id, `${L.md(x.date)} ${x.short}`, '')), to: [],
      why: [D.mgr ? '把系統裡有日期的事（班、請假、問卷、到貨、客訴、活動）和每月、每年固定要做的事（報稅、勞健保、消防、盤點）放在一起看。' : '你的班、請假、問卷截止和交給你的客訴，都排在這裡。',
        a === 'late' ? '做完了到那一天按「完成」打勾；不用做的（例如沒有扣繳）也可以打勾。' : ''].filter(Boolean),
      todo: [],
    };
  });
}(typeof window !== 'undefined' ? window : globalThis));
