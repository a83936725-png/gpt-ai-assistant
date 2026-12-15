/* 預約成交中樞：規則引擎。瀏覽器的試用版和之後的伺服器跑同一份。
 * 全部資料在一個 state 物件裡；每個動作直接改 state，時間一律由呼叫的人傳進來（now，毫秒），所以可以快轉、可以測試。
 * 核心概念：一位客戶一筆資料，用 LINE UID（沒有時用手機、Email）把預約、課前表單、諮詢逐字稿、購買、LINE 訊息串在一起。 */
(function (root) {
  const MIN = 6e4; const HOUR = 36e5; const DAY = 864e5;
  const BK = { MIN, HOUR, DAY };
  class Oops extends Error {}
  BK.Oops = Oops;
  const oops = (m) => { throw new Oops(m); };
  BK.rand = Math.random;
  BK.siteUrl = ''; // 預約網站的網址（表單、改約連結用），由瀏覽器或伺服器設定

  /* ---------- 固定選項 ---------- */
  BK.STAGES = [
    { id: 'lead', name: '新名單', hint: '廣告、表單、匯入進來，還沒加 LINE' },
    { id: 'friend', name: '已加 LINE', hint: '有 LINE UID，可以自動通知' },
    { id: 'booked', name: '已預約', hint: '約好諮詢或說明會' },
    { id: 'noshow', name: '未出席', hint: '約了沒來，送改約連結' },
    { id: 'consulted', name: '待決定', hint: '諮詢完還沒決定' },
    { id: 'nurture', name: '培育中', hint: '還沒買，用 LINE 內容培養信任' },
    { id: 'won', name: '已成交', hint: '學員：接著陪跑、回購' },
  ];
  BK.PROBLEMS = [
    {
      id: 'start', name: '不知道從哪開始', kw: /開始|起步|想創業|方向|還在想/, advice: '先別急著投入大錢。用最小的方式賣出第一份，確認真的有人願意買單。',
    },
    {
      id: 'customers', name: '找不到客人', kw: /客人|客戶|曝光|行銷|流量|廣告|名單/, advice: '問題通常不在產品，而是客人不知道你。先把一個管道做深，再開第二個。',
    },
    {
      id: 'price', name: '不會定價、賺不到錢', kw: /定價|價格|利潤|毛利|賺不到|成本/, advice: '定價決定你能不能撐下去。先算清楚每一筆的毛利，再決定漲價還是換客群。',
    },
    {
      id: 'growth', name: '營收卡關、想放大', kw: /營收|業績|放大|成長|卡關|回購/, advice: '卡在同一個數字，多半是回購和客單價的問題，不是再多拉新客人。',
    },
    {
      id: 'team', name: '團隊和管理', kw: /團隊|員工|管理|人事|SOP|招募/i, advice: '老闆什麼都自己做，生意就只能這麼大。先把最常做的事寫成 SOP 交出去。',
    },
    {
      id: 'funding', name: '募資、展店、加盟', kw: /募資|展店|加盟|分店|投資/, advice: '展店、加盟之前，先確定第一間的模式能被複製，數字要能說服別人。',
    },
  ];
  BK.REVENUE = [
    { id: 'r0', name: '還沒有營收', pts: 0 },
    { id: 'r1', name: '100 萬以下', pts: 5 },
    { id: 'r2', name: '100–1000 萬', pts: 20 },
    { id: 'r3', name: '1000–2000 萬', pts: 30 },
    { id: 'r4', name: '2000 萬以上', pts: 35 },
  ];
  // 預約問卷的「投資意願」：篩選有資源的客群，也算進成交分數
  BK.BUDGET = [
    { id: 'b0', name: '5 萬以下', pts: 0 },
    { id: 'b1', name: '5–15 萬', pts: 3 },
    { id: 'b2', name: '15–50 萬', pts: 8 },
    { id: 'b3', name: '50 萬以上', pts: 10 },
    { id: 'bx', name: '還不確定', pts: 0 },
  ];
  BK.SOURCES = ['FB 廣告', 'IG 廣告', '朋友介紹', '說明會', '官網', 'LINE 官方帳號', '匯入'];
  BK.REASONS = ['價格', '時機還沒到', '要跟合夥人或家人討論', '需求不符', '想先自己試試', '其他'];
  BK.FLOWS = [
    { id: 'eve', name: 'EVE 諮詢預約', desc: '預約成功、前一天請客戶確認出席、3 小時前還沒確認就打電話、前一小時、沒出席' },
    { id: 'after', name: '諮詢後', desc: '成交送歡迎；還沒成交隔天、第 3 天、第 7 天各一次' },
    { id: 'coach', name: '陪跑', desc: '預約＋課前表單、沒填自動提醒、交給客服、摘要給 KIM' },
    { id: 'seminar', name: '說明會', desc: '報名確認、前一天提醒、出席後邀約 1 對 1' },
  ];
  BK.WHEN = {
    booked: '預約成功', before: '開始前', noshow: '標記沒出席', attended: '出席後', won: '成交後', lost: '還沒成交後', form: '填好表單後',
  };
  BK.TO = { customer: 'LINE 給客戶', staff: '通知顧問', task: '客服待辦' };
  BK.VARS = ['姓名', '服務', '時間', '顧問', '會議連結', '表單連結', '改約連結', '預約連結', '卡關', '卡關資源', '營業額', '品牌', '分數', '會議重點', '原因', '商品'];
  BK.QUICK = ['確認出席', '我要改時間']; // 附在提醒訊息下面的 LINE 快速回覆按鈕
  const CONFIRM_LINE = '\n\n會出席的話請按下面的「確認出席」；需要換時間請按「我要改時間」。';

  const RESOURCES = {
    start: [['創業第一步：先驗證，再投入', '文章', 6], ['一頁商業模式畫布', '工具', 10], ['3 個問題找出你的第一批客人', '影片', 12]],
    customers: [['不花廣告費的第一批客人', '影片', 15], ['LINE 官方帳號經營入門', '文章', 8], ['口碑轉介紹怎麼設計', '文章', 7]],
    price: [['定價不是成本加三成', '影片', 14], ['毛利試算表', '工具', 5], ['漲價前要先做的 3 件事', '文章', 6]],
    growth: [['營收卡在同一個數字的 4 個原因', '影片', 18], ['回購率怎麼算、怎麼拉高', '文章', 9], ['從 1 間店到 3 間店', '影片', 20]],
    team: [['第一個員工怎麼找', '文章', 7], ['寫一份新人看得懂的 SOP', '工具', 10], ['老闆不在也能運轉', '影片', 16]],
    funding: [['加盟還是直營？', '影片', 15], ['募資前要準備的數字', '文章', 9], ['展店選點檢查表', '工具', 8]],
  };
  BK.resources = (pid) => (RESOURCES[pid] || RESOURCES.start).map(([title, type, mins]) => ({ title, type, mins }));

  const RULES = [
    ['r1', 'eve', '預約成功：確認＋課前問卷', 'booked', 0, 'customer', ['eve', 'advisor'], '', '{姓名} 你好！已幫你預約「{服務}」\n時間：{時間}\n顧問：{顧問}\n會議連結：{會議連結}\n\n先花 3 分鐘填課前問卷，諮詢會更有收穫：\n{表單連結}'],
    ['r2', 'eve', '通知顧問：新預約', 'booked', 0, 'staff', ['eve', 'advisor'], '', '新預約：{姓名}（{品牌}）\n{時間}｜卡關：{卡關}｜營業額：{營業額}\n成交分數 {分數}'],
    ['r3', 'eve', '前一天提醒＋確認出席', 'before', -1440, 'customer', ['eve', 'advisor'], '', `{姓名} 提醒你：明天 {時間} 是你的「{服務}」。\n會議連結：{會議連結}\n還沒填課前問卷的話：{表單連結}${CONFIRM_LINE}`],
    ['r18', 'eve', '3 小時前還沒確認：客服打電話', 'before', -180, 'task', ['eve', 'advisor'], 'unconfirmed', '{姓名} 還沒確認 {時間} 的諮詢（{顧問}），請客服打電話確認'],
    ['r4', 'eve', '前一小時提醒', 'before', -60, 'customer', ['eve', 'advisor'], '', '再一小時就開始囉！\n{時間}｜{顧問}\n會議連結：{會議連結}'],
    ['r5', 'eve', '沒出席：送改約連結', 'noshow', 0, 'customer', ['eve', 'advisor'], '', '{姓名} 今天沒等到你，是不是臨時有事？\n幫你保留改約名額，選一個方便的時間就好：\n{改約連結}'],
    ['r6', 'after', '成交：歡迎＋陪跑預約', 'won', 0, 'customer', [], '', '恭喜 {姓名} 正式加入「{商品}」！\n接下來請先預約你的陪跑時段：\n{改約連結}\n有任何問題直接在這裡問我們。'],
    ['r7', 'after', '隔天：感謝＋會議重點', 'lost', 1440, 'customer', [], '', '{姓名} 謝謝你昨天花時間跟我們聊。\n幫你整理昨天的重點：\n{會議重點}\n有想到任何問題，直接回覆這裡就可以。'],
    ['r8', 'after', '第 3 天：送對應的學習資源', 'lost', 4320, 'customer', [], '', '{姓名}，針對你提到的「{卡關}」，這幾篇可以先看：\n{卡關資源}'],
    ['r9', 'after', '第 7 天：說明會邀請', 'lost', 10080, 'customer', [], '', '{姓名} 下一場開課說明會開放報名了，會分享更多跟你一樣在「{卡關}」的創業者怎麼突破。\n報名：{改約連結}'],
    ['r10', 'after', '第 7 天：交回成交師跟進', 'lost', 10080, 'task', [], '', '{姓名} 已送完 3 次培育訊息，請成交師打電話跟進（上次沒成交的原因：{原因}）'],
    ['r11', 'coach', '陪跑預約成功＋課前表單', 'booked', 0, 'customer', ['coach'], '', '{姓名} 陪跑時段預約好了！\n時間：{時間}\n請在前 3 天填好課前表單，當天會直接投影討論：\n{表單連結}'],
    ['r12', 'coach', '前 3 天：表單沒填自動提醒', 'before', -4320, 'customer', ['coach'], 'formMissing', '{姓名} 你的陪跑在 {時間}，課前表單還沒填喔！\n填好當天才能直接討論你的狀況：\n{表單連結}'],
    ['r13', 'coach', '前 1 天：還是沒填，交給客服', 'before', -1440, 'task', ['coach'], 'formMissing', '{姓名} 明天 {時間} 陪跑，課前表單還沒填，請客服電話提醒'],
    ['r14', 'coach', '表單填好：摘要給 KIM', 'form', 0, 'staff', ['coach'], '', '{姓名}（{品牌}）填好陪跑表單了，{時間}。\n卡關：{卡關}\n營業額：{營業額}'],
    ['r15', 'seminar', '說明會報名確認', 'booked', 0, 'customer', ['seminar'], '', '{姓名} 報名成功！\n開課說明會：{時間}\n地點／連結：{會議連結}'],
    ['r16', 'seminar', '說明會前一天提醒', 'before', -1440, 'customer', ['seminar'], '', '明天 {時間} 開課說明會，記得準時參加！\n{會議連結}'],
    ['r17', 'seminar', '出席後：邀請 1 對 1', 'attended', 60, 'customer', ['seminar'], '', '{姓名} 謝謝你今天來說明會！\n想針對你的「{卡關}」聊更深，可以預約一次免費的 EVE 1 對 1：\n{改約連結}'],
  ].map(([id, flow, name, when, offset, to, services, cond, text]) => ({
    id, flow, name, when, offset, to, services, cond, text, enabled: true, confirm: id === 'r3',
  }));
  // LINE 收件匣的常用回覆
  const REPLIES = [
    ['會議連結', '{姓名} 你好，{時間} 的會議連結在這裡：{會議連結}'],
    ['改約連結', '{姓名} 想換時間的話，直接在這裡選就可以：{改約連結}'],
    ['提醒填問卷', '{姓名} 你好，麻煩花 3 分鐘填一下課前問卷，顧問會先看過：{表單連結}'],
    ['說明會資訊', '開課說明會是免費的，線上進行，也可以帶合夥人一起參加。報名在這裡：{預約連結}'],
    ['付款方式', '可以刷卡（可分 3 期）或轉帳，確認後我們會在 LINE 傳付款連結給你。'],
    ['先回覆收到', '收到！我請負責的顧問回覆你，稍等一下喔。'],
  ].map(([title, text], i) => ({ id: `q${i + 1}`, title, text }));

  const SCRIPTS = [
    ['開場', ['{姓名} 你好，我是 {顧問}。今天大概 60 分鐘，我們先了解你現在的狀況，再一起找出最卡的地方，最後給你具體的下一步，這樣可以嗎？', '我先看了你填的資料：你在做 {品牌}，現在最卡的是「{卡關}」，對嗎？']],
    ['了解現況', ['可以先跟我說說現在的生意狀況嗎？一個月大概多少營收？', '現在團隊有幾個人？哪些事是你自己一個人在做？', '客人主要從哪裡來？']],
    ['挖卡關', ['創業到現在，你覺得遇到最大的問題是什麼？', '這個問題卡多久了？你試過哪些方法？', '你覺得卡住的真正原因是什麼？']],
    ['放大影響', ['如果這個問題半年後還是一樣，你覺得會發生什麼事？', '它現在讓你每個月少賺多少、多花多少時間？']],
    ['確認目標', ['三個月後，你最希望看到什麼改變？', '如果只能先解決一件事，你會選哪一件？']],
    ['提出方案', ['照你剛剛說的，我建議你先從（創業大課／陪跑／顧問）開始。', '這個方案會幫你做到三件事：第一…第二…第三…']],
    ['處理顧慮', ['你現在最擔心的是什麼？價格、時間，還是效果？', '如果要跟合夥人討論，要不要約一個三方的時間，我直接幫你們說明？']],
    ['收尾成交', ['那今天先幫你保留名額，付款可以刷卡或轉帳，你習慣哪一種？', '付款完成後，你會在 LINE 收到陪跑預約連結和學員群組。']],
  ].map(([title, lines], i) => ({ id: `s${i + 1}`, title, lines }));

  // 創業卡關診斷：5 題，每個選項替各種卡關加分，最高的就是「最卡的地方」
  BK.QUIZ = [
    { q: '你現在在哪個階段？', opts: [['還在想要不要創業', { start: 3 }], ['剛開始，一年內', { start: 1, customers: 2 }], ['經營 1–3 年', { growth: 1, price: 1 }], ['經營 3 年以上', { team: 1, funding: 1, growth: 1 }]] },
    { q: '一個月有多少新客人主動找上門？', opts: [['幾乎沒有', { customers: 3 }], ['大多靠朋友介紹', { customers: 2, growth: 1 }], ['穩定，但卡在同一個數字', { growth: 3 }], ['多到忙不過來', { team: 2, funding: 1 }]] },
    { q: '賣出一筆，扣掉成本後你清楚賺多少嗎？', opts: [['不太清楚', { price: 3 }], ['知道，但利潤很薄', { price: 2, growth: 1 }], ['清楚，利潤不錯', { growth: 1, funding: 1 }]] },
    { q: '你不在的時候，生意能照常運作嗎？', opts: [['不行，什麼都要我', { team: 3 }], ['有些可以', { team: 1, growth: 1 }], ['可以，有人扛得起來', { funding: 2 }]] },
    { q: '接下來一年，你最想做到哪一件事？', opts: [['做出第一筆穩定收入', { start: 2, customers: 1 }], ['營收翻倍', { growth: 3 }], ['開分店或加盟', { funding: 3 }], ['帶出不用我盯的團隊', { team: 3 }], ['把價格調到合理', { price: 3 }]] },
  ];
  BK.diagnose = (ans) => {
    const sc = Object.fromEntries(BK.PROBLEMS.map((p) => [p.id, 0]));
    const answers = [];
    (ans || []).forEach((a, i) => {
      const o = BK.QUIZ[i] && BK.QUIZ[i].opts[a];
      if (!o) return;
      Object.entries(o[1]).forEach(([k, v]) => { sc[k] += v; });
      answers.push({ q: BK.QUIZ[i].q, a: o[0] });
    });
    const scores = BK.PROBLEMS.map((p) => ({ id: p.id, name: p.name, n: sc[p.id] }));
    const top = scores.reduce((m, x) => (x.n > m.n ? x : m), scores[0]);
    return {
      problem: top.n ? top.id : '', scores, answers, done: answers.length === BK.QUIZ.length,
    };
  };

  /* ---------- 問卷：預約問卷（預約時一起填）、課前問卷（預約後用 LINE 傳連結），題目都能在後台改 ---------- */
  BK.QTYPES = { single: '單選', multi: '多選', text: '簡答', area: '段落' };
  // 答案寫進客戶資料：分眾、成交分數、話術都用得到
  BK.QMAP = {
    '': '不對應', revenue: '年營業額', budget: '投資意願', problem: '卡關', role: '身分', industry: '產業', brand: '品牌', goal: '這次想解決的事',
  };
  // 對應到級距的題目，選項跟著系統的級距走（不能在問卷裡改，免得對不上）
  const LOCKED = { revenue: () => BK.REVENUE.map((r) => r.name), budget: () => BK.BUDGET.map((r) => r.name), problem: () => BK.PROBLEMS.map((p) => p.name) };
  BK.LOCKED = Object.keys(LOCKED);
  BK.qOpts = (q) => (LOCKED[q.map] ? LOCKED[q.map]() : q.opts || []);
  const mkQ = ([id, q, type, opts, required, map, services]) => ({
    id, q, type, opts: [...(opts || [])], required: !!required, map: map || '', services: [...(services || [])],
  });
  const FORM_QS = {
    book: [
      ['revenue', '目前年營業額', 'single', [], true, 'revenue'],
      ['role', '你的身分', 'single', ['負責人', '合夥人', '員工', '還沒創業'], true, 'role'],
      ['industry', '你的產業', 'text', [], false, 'industry'],
      ['channel', '現在的客人主要從哪裡來？', 'multi', ['朋友介紹', 'IG／FB', 'Google 搜尋', '實體店面', '還沒有客人'], false, ''],
      ['budget', '如果有適合的方案，你願意投資多少在學習或顧問上？', 'single', [], false, 'budget', ['eve', 'advisor']],
      ['goal', '這次最想解決的一件事', 'area', [], false, 'goal', ['eve', 'advisor']],
    ],
    pre: [
      ['brand', '你的品牌或公司', 'text', [], false, 'brand'],
      ['phase', '你現在的階段', 'single', ['還在想', '剛開始（1 年內）', '經營 1–3 年', '經營 3 年以上']],
      ['revenue', '年營業額', 'single', [], false, 'revenue'],
      ['team', '團隊人數（含你自己）', 'text'],
      ['pain', '目前最大的卡關是什麼？', 'area', [], true],
      ['goal', '這次最想解決的一件事', 'area'],
      ['link', '想讓顧問先看的資料（網站、IG、簡報連結）', 'text'],
    ],
  };
  const FORM_META = {
    book: { title: '預約問卷', intro: '幾個問題讓顧問先了解你，當天可以直接切入重點。' },
    pre: { title: '課前問卷', intro: '先讓顧問了解你的狀況，當天可以直接討論。' },
  };
  BK.formDefaults = (kind) => ({ ...FORM_META[kind], questions: FORM_QS[kind].map(mkQ) });
  BK.FORM = BK.formDefaults('pre').questions; // 舊名字，給還在用的程式
  // 這份問卷的題目；給 serviceId 就只留這個服務要問的
  BK.questions = (st, kind, serviceId) => ((st.forms && st.forms[kind]) || BK.formDefaults(kind)).questions
    .filter((q) => !serviceId || !q.services.length || q.services.includes(serviceId));
  BK.answerText = (v) => (Array.isArray(v) ? v.join('、') : String(v == null ? '' : v));
  // 檢查並整理答案：單選要在選項裡、必填要有答案
  BK.checkAnswers = (st, kind, raw, serviceId) => {
    const out = {};
    BK.questions(st, kind, serviceId).forEach((q) => {
      let v = raw ? raw[q.id] : '';
      const opts = BK.qOpts(q);
      if (q.type === 'single') {
        v = clean(Array.isArray(v) ? v[0] : v, 120);
        if (v && !opts.includes(v)) oops(`「${q.q}」的選項不對，請重新選`);
      } else if (q.type === 'multi') {
        v = (Array.isArray(v) ? v : [v]).map((x) => clean(x, 120)).filter((x) => opts.includes(x));
        if (!v.length) v = '';
      } else v = clean(v, q.type === 'area' ? 600 : 200);
      if (q.required && !v) oops(`請回答「${q.q}」`);
      if (v) out[q.id] = v;
    });
    return out;
  };
  // 有對應的題目，答案寫回客戶（和這次預約）
  function applyAnswers(st, kind, c, b, answers) {
    BK.questions(st, kind).forEach((q) => {
      const t = BK.answerText(answers[q.id]);
      if (!t || !q.map) return;
      if (q.map === 'revenue') { const r = BK.REVENUE.find((x) => x.name === t); if (r) c.revenue = r.id; } else if (q.map === 'budget') { const r = BK.BUDGET.find((x) => x.name === t); if (r) c.budget = r.id; } else if (q.map === 'problem') { const p = BK.PROBLEMS.find((x) => x.name === t); if (p) c.problem = p.id; } else if (q.map === 'goal') { if (b && !b.goal) b.goal = clean(t, 300); } else if (q.map === 'brand') { if (!c.brand || kind === 'book') c.brand = clean(t, 40); } else c[q.map] = clean(t, 40);
    });
  }
  BK.saveForm = (st, kind, x) => {
    if (!st.forms || !st.forms[kind]) oops('沒有這份問卷');
    const ids = new Set();
    const qs = (x.questions || []).map((q, i) => {
      const text = clean(q.q, 120);
      if (!text) oops(`第 ${i + 1} 題沒有題目`);
      const map = Object.prototype.hasOwnProperty.call(BK.QMAP, q.map) ? q.map : '';
      let type = BK.QTYPES[q.type] ? q.type : 'text';
      if (LOCKED[map]) type = 'single';
      const opts = [...new Set((q.opts || []).map((o) => clean(o, 60)).filter(Boolean))];
      const choice = type === 'single' || type === 'multi';
      if (choice && !LOCKED[map] && opts.length < 2) oops(`「${text}」至少要有 2 個選項`);
      let id = clean(q.id, 30).replace(/[^\w-]/g, '') || `q${Date.now().toString(36)}${i}`;
      while (ids.has(id)) id += 'x';
      ids.add(id);
      return {
        id, q: text, type, opts: choice && !LOCKED[map] ? opts : [], required: !!q.required, map, services: (q.services || []).filter((v) => BK.svc(st, v)),
      };
    });
    if (!qs.length) oops('至少要有一題');
    const maps = qs.map((q) => q.map).filter(Boolean);
    if (new Set(maps).size !== maps.length) oops('同一個客戶欄位只能對應一題');
    st.forms[kind] = { title: clean(x.title, 40) || st.forms[kind].title, intro: clean(x.intro, 200), questions: qs };
    return st.forms[kind];
  };
  BK.resetForm = (st, kind) => { st.forms[kind] = BK.formDefaults(kind); return st.forms[kind]; };
  // 問卷回覆：[{ b, c, at, answers }]，新的在前面
  BK.responses = (st, kind) => st.bookings
    .map((b) => ({ b, r: kind === 'book' ? b.intake : b.form && b.form.doneAt ? { answers: b.form.answers, at: b.form.doneAt } : null }))
    .filter((x) => x.r && x.r.answers)
    .map(({ b, r }) => ({
      b, c: BK.cust(st, b.customerId), at: r.at, answers: r.answers,
    }))
    .filter((x) => x.c)
    .sort((a, b) => b.at - a.at);

  BK.defaults = () => ({
    brand: '創業成交學院',
    oaId: '',
    meetUrl: 'https://meet.google.com/abc-defg-hij',
    services: [
      {
        id: 'eve', name: 'EVE 1 對 1 創業諮詢', minutes: 60, price: 0, cap: 1, desc: '跟顧問一起找出你現在最卡的地方，帶走具體的下一步。', form: true,
      },
      {
        id: 'seminar', name: '開課說明會', minutes: 90, price: 0, cap: 30, desc: '一次看懂創業大課在教什麼、適不適合你。', fixed: true,
      },
      {
        id: 'coach', name: '創業大課・陪跑', minutes: 60, price: 0, cap: 6, desc: '學員專屬：每組一次，顧問陪你們把作業做到可以用。', form: true,
      },
      {
        id: 'advisor', name: '顧問諮詢（付費）', minutes: 90, price: 6000, cap: 1, desc: '針對你的生意深入診斷，附會後重點整理。', form: true,
      },
    ],
    staff: [
      {
        id: 'kim', name: 'KIM', role: 'boss', title: '創辦人・講師', services: ['seminar', 'coach', 'advisor'],
      },
      {
        id: 'wayne', name: '韋恩', role: 'consultant', title: '顧問', services: ['eve', 'coach', 'advisor'],
      },
      {
        id: 'coco', name: 'COCO', role: 'closer', title: '成交師', services: ['eve'],
      },
      {
        id: 'mei', name: '小美', role: 'cs', title: '客服', services: [],
      },
    ],
    hours: { days: [1, 2, 3, 4, 5, 6], slots: ['10:00', '11:30', '14:00', '15:30', '19:30'], seminar: [[3, '19:30'], [6, '14:00']] },
    // 高意願名單自動派給成交師；其他名單照「約誰就誰負責」或輪流分配
    routing: {
      on: true, revenue: 'r3', budget: 'b2', match: 'any', to: 'coco', hours: 2, boss: true, rest: 'host', restTo: ['coco'],
    },
    // 資安：哪些身分看到遮蔽的手機和 Email（要按「顯示」才看得到，會留紀錄）、哪些身分可以匯出（老闆一定可以）
    privacy: { mask: ['consultant'], export: [], burst: 20 },
    products: [
      { id: 'course', name: '創業大課', price: 39800 },
      { id: 'social', name: '社群課', price: 12800 },
      { id: 'advisor3', name: '顧問陪跑 3 個月', price: 90000 },
    ],
  });

  BK.blank = (now) => ({
    v: 1,
    rev: 4,
    seq: 0,
    createdAt: now,
    settings: BK.defaults(),
    rules: RULES.map((r) => ({ ...r, services: [...r.services] })),
    scripts: SCRIPTS.map((s) => ({ ...s, lines: [...s.lines] })),
    replies: REPLIES.map((r) => ({ ...r })),
    forms: { book: BK.formDefaults('book'), pre: BK.formDefaults('pre') },
    audit: [],
    customers: [],
    bookings: [],
    events: [],
    messages: [],
    tasks: [],
    meetings: [],
    purchases: [],
    fired: {},
  });

  /* ---------- 小工具 ---------- */
  const nid = (st, p) => { st.seq += 1; return p + st.seq.toString(36); };
  const clean = (s, max = 200) => Array.from(String(s == null ? '' : s).replace(/[\u0000-\u0009\u000b-\u001f]/g, '').trim()).slice(0, max).join('');
  BK.clean = clean;
  BK.phone = (s) => {
    let d = String(s || '').replace(/[^\d+]/g, '');
    if (d.startsWith('+886')) d = `0${d.slice(4)}`;
    if (d.startsWith('886') && d.length === 12) d = `0${d.slice(3)}`;
    d = d.replace(/\D/g, '');
    if (d.length === 9 && d.startsWith('9')) d = `0${d}`;
    return d.length >= 8 ? d : '';
  };
  BK.email = (s) => { const e = String(s || '').trim().toLowerCase(); return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : ''; };
  const pad = (n) => String(n).padStart(2, '0');
  const WD = ['日', '一', '二', '三', '四', '五', '六'];
  BK.dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  BK.dayStart = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
  BK.fmtDay = (t) => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()}（${WD[d.getDay()]}）`; };
  BK.fmtTime = (t) => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  BK.fmt = (t) => `${BK.fmtDay(t)} ${BK.fmtTime(t)}`;
  BK.money = (n) => `NT$ ${Math.round(n || 0).toLocaleString('en-US')}`;
  BK.at = (day, hhmm) => { const [h, m] = hhmm.split(':').map(Number); const d = new Date(day); d.setHours(h, m, 0, 0); return d.getTime(); };
  const CODE = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const newCode = (st) => {
    for (let k = 0; k < 50; k += 1) {
      let c = '';
      for (let i = 0; i < 6; i += 1) c += CODE[Math.floor(BK.rand() * CODE.length)];
      if (!st.bookings.some((b) => b.code === c)) return c;
    }
    return oops('預約碼產生失敗，請再試一次');
  };
  BK.findCode = (text) => { const m = /(?:^|[^A-Z0-9])([A-HJ-NP-Z2-9]{6})(?![A-Z0-9])/.exec(String(text || '').toUpperCase()); return m ? m[1] : ''; };

  BK.svc = (st, id) => st.settings.services.find((s) => s.id === id);
  BK.staff = (st, id) => st.settings.staff.find((s) => s.id === id);
  BK.cust = (st, id) => st.customers.find((c) => c.id === id);
  BK.booking = (st, id) => st.bookings.find((b) => b.id === id);
  BK.stageName = (id) => (BK.STAGES.find((s) => s.id === id) || {}).name || id;
  BK.problemName = (c) => (BK.PROBLEMS.find((p) => p.id === c.problem) || {}).name || c.problemText || '還沒填';
  BK.budgetName = (id) => (BK.BUDGET.find((r) => r.id === id) || {}).name || '';
  BK.revenueName = (id) => (BK.REVENUE.find((r) => r.id === id) || {}).name || '還沒填';
  BK.product = (st, id) => st.settings.products.find((p) => p.id === id);

  function event(st, c, at, type, text, ref) {
    const e = {
      id: nid(st, 'e'), customerId: c.id, at, type, text,
    };
    if (ref) e.ref = ref;
    st.events.push(e);
    if (at > (c.lastAt || 0)) c.lastAt = at;
    return e;
  }
  function setStage(st, c, stage, now, why) {
    if (c.stage === stage) return;
    event(st, c, now, 'stage', `階段：${BK.stageName(c.stage)} → ${BK.stageName(stage)}${why ? `（${why}）` : ''}`);
    c.stage = stage;
  }

  /* ---------- 客戶：找、建、合併 ---------- */
  BK.findCustomer = (st, { lineUid, phone, email }) => {
    const p = BK.phone(phone); const e = BK.email(email);
    return (lineUid && st.customers.find((c) => c.lineUid === lineUid))
      || (p && st.customers.find((c) => c.phone === p))
      || (e && st.customers.find((c) => c.email === e)) || null;
  };
  const FIELDS = ['name', 'brand', 'industry', 'role', 'source', 'problem', 'problemText', 'revenue', 'note'];
  function fill(c, x) {
    FIELDS.forEach((k) => { if (x[k] && !c[k]) c[k] = clean(x[k], k === 'note' ? 500 : 60); });
    const p = BK.phone(x.phone); const e = BK.email(x.email);
    if (p && !c.phone) c.phone = p;
    if (e && !c.email) c.email = e;
    if (x.lineUid && !c.lineUid) { c.lineUid = clean(x.lineUid, 64); c.boundAt = c.boundAt || x.at; }
  }
  BK.upsert = (st, x, now) => {
    let c = BK.findCustomer(st, x);
    const created = !c;
    if (!c) {
      c = {
        id: nid(st, 'c'), name: '', stage: 'lead', tags: [], fields: {}, createdAt: now, lastAt: now,
      };
      st.customers.push(c);
    }
    fill(c, { ...x, at: now });
    if (!c.name) c.name = '（未填姓名）';
    if (!c.source) c.source = '官網';
    if (created) {
      event(st, c, now, 'created', `第一次接觸：${c.source}`);
      if (c.lineUid) { c.stage = 'friend'; c.boundAt = now; }
    }
    return { c, created };
  };
  // 把 b 併進 a（同一個人有兩筆資料時，例如先加 LINE、後來用手機預約）
  BK.merge = (st, a, b) => {
    if (a === b) return a;
    fill(a, { ...b, at: b.boundAt || b.createdAt });
    a.tags = [...new Set([...(a.tags || []), ...(b.tags || [])])];
    a.fields = { ...(b.fields || {}), ...(a.fields || {}) };
    a.createdAt = Math.min(a.createdAt, b.createdAt);
    a.lastAt = Math.max(a.lastAt || 0, b.lastAt || 0);
    const rank = (s) => BK.STAGES.findIndex((x) => x.id === s);
    if (b.stage === 'won' || (a.stage !== 'won' && rank(b.stage) > rank(a.stage))) a.stage = b.stage;
    ['bookings', 'events', 'messages', 'tasks', 'meetings', 'purchases'].forEach((k) => st[k].forEach((r) => { if (r.customerId === b.id) r.customerId = a.id; }));
    st.customers = st.customers.filter((c) => c !== b);
    return a;
  };

  /* ---------- 時段 ---------- */
  const dur = (st, b) => ((BK.svc(st, b.serviceId) || {}).minutes || 60) * MIN;
  const live = (b) => b.status !== 'cancelled';
  function hostFree(st, staffId, sv, at) {
    const end = at + sv.minutes * MIN;
    let same = 0;
    for (const b of st.bookings) { // eslint-disable-line no-restricted-syntax
      if (b.staffId !== staffId || !live(b)) continue; // eslint-disable-line no-continue
      const bEnd = b.startAt + dur(st, b);
      if (b.startAt < end && bEnd > at) {
        if (b.serviceId === sv.id && b.startAt === at && sv.cap > 1) same += 1;
        else return false;
      }
    }
    return same < (sv.cap || 1);
  }
  BK.hosts = (st, serviceId) => st.settings.staff.filter((s) => s.services.includes(serviceId) && s.active !== false);
  // 接下來幾天可以約的時段：[{day, label, times:[{t, at, hosts:[staffId], left}]}]
  BK.slots = (st, serviceId, staffId, now, days = 10) => {
    const sv = BK.svc(st, serviceId);
    if (!sv) return [];
    const hosts = staffId ? [BK.staff(st, staffId)].filter(Boolean) : BK.hosts(st, serviceId);
    const out = [];
    const d0 = BK.dayStart(now);
    for (let i = 0; i < days + 7 && out.length < days; i += 1) {
      const day = new Date(d0); day.setDate(day.getDate() + i);
      const wd = day.getDay();
      const times = sv.fixed
        ? st.settings.hours.seminar.filter(([w]) => w === wd).map(([, t]) => t)
        : (st.settings.hours.days.includes(wd) ? st.settings.hours.slots : []);
      if (!times.length) continue; // eslint-disable-line no-continue
      const list = [];
      times.forEach((t) => {
        const at = BK.at(day, t);
        if (at < now + 2 * HOUR) return;
        const free = hosts.filter((h) => hostFree(st, h.id, sv, at));
        if (!free.length) return;
        const taken = st.bookings.filter((b) => live(b) && b.serviceId === sv.id && b.startAt === at).length;
        list.push({
          t, at, hosts: free.map((h) => h.id), left: sv.cap > 1 ? Math.max(0, sv.cap * hosts.length - taken) : 1,
        });
      });
      out.push({ day: BK.dayKey(day.getTime()), label: BK.fmtDay(day.getTime()), times: list });
    }
    return out;
  };
  // 不指定顧問時，排給當天預約最少的人
  function pickHost(st, ids, at) {
    const day = BK.dayKey(at);
    const load = (id) => st.bookings.filter((b) => b.staffId === id && live(b) && BK.dayKey(b.startAt) === day).length;
    return [...ids].sort((a, b) => load(a) - load(b))[0];
  }

  /* ---------- 預約 ---------- */
  BK.book = (st, x, now) => {
    const sv = BK.svc(st, x.serviceId) || oops('請選擇要預約的服務');
    const name = clean(x.name, 30);
    if (!name) oops('請填姓名');
    if (!BK.phone(x.phone) && !BK.email(x.email) && !x.lineUid) oops('請留手機或 Email，才能通知你');
    const at = Number(x.startAt);
    if (!at) oops('請選擇時間');
    if (at < now + HOUR) oops('這個時段太近了，請選一小時以後的時間');
    const day = BK.slots(st, sv.id, x.staffId || '', at - HOUR * 3, 1).flatMap((d) => d.times).find((t) => t.at === at);
    if (!day) oops('這個時段剛被約走了，請換一個時間');
    const staffId = x.staffId && day.hosts.includes(x.staffId) ? x.staffId : pickHost(st, day.hosts, at);
    // 預約問卷（客戶自己預約時一起填；後台代約可以不填）
    const intake = x.intake && typeof x.intake === 'object' ? BK.checkAnswers(st, 'book', x.intake, sv.id) : null;
    const problem = BK.PROBLEMS.some((p) => p.id === x.problem) ? x.problem : '';
    const { c } = BK.upsert(st, {
      name, phone: x.phone, email: x.email, lineUid: x.lineUid, brand: x.brand, industry: x.industry, role: x.role, source: x.source, problem, revenue: BK.REVENUE.some((r) => r.id === x.revenue) ? x.revenue : '',
    }, now);
    // 新的預約資料比舊的準：卡關、營業額用這次填的
    const quiz = Array.isArray(x.quiz) ? BK.diagnose(x.quiz) : null;
    if (quiz && quiz.done) {
      c.quiz = { answers: quiz.answers, problem: quiz.problem, at: now };
      event(st, c, now, 'quiz', `完成創業卡關診斷：最卡「${BK.problemName({ problem: quiz.problem })}」`);
    }
    if (problem) c.problem = problem; else if (quiz && quiz.problem) c.problem = quiz.problem;
    if (BK.REVENUE.some((r) => r.id === x.revenue)) c.revenue = x.revenue;
    const b = {
      id: nid(st, 'b'), code: newCode(st), customerId: c.id, serviceId: sv.id, staffId, startAt: at, createdAt: now, status: 'booked', result: '', goal: clean(x.goal, 300), group: clean(x.group, 20),
    };
    st.bookings.push(b);
    event(st, c, now, 'booked', `預約 ${sv.name}｜${BK.fmt(at)}｜${(BK.staff(st, staffId) || {}).name || ''}`, { bookingId: b.id });
    if (intake && Object.keys(intake).length) {
      b.intake = { answers: intake, at: now };
      applyAnswers(st, 'book', c, b, intake);
      const brief = BK.questions(st, 'book', sv.id).filter((q) => q.type === 'single' && intake[q.id]).map((q) => intake[q.id]).slice(0, 4).join('・');
      event(st, c, now, 'intake', `填了預約問卷${brief ? `：${brief}` : ''}`, { bookingId: b.id });
    }
    BK.route(st, c, now, b.id);
    // 沒有自動分配的：第一次約誰，之後的 LINE 就先由誰負責
    if (!c.owner && !sv.fixed) { c.owner = staffId; c.ownerAuto = true; }
    if (c.stage !== 'won') setStage(st, c, 'booked', now);
    return { b, c };
  };
  BK.cancel = (st, bId, now, why = '') => {
    const b = BK.booking(st, bId) || oops('找不到這筆預約');
    if (b.status !== 'booked') oops('這筆預約已經結束，不能取消');
    b.status = 'cancelled'; b.outcomeAt = now;
    const c = BK.cust(st, b.customerId);
    event(st, c, now, 'cancel', `取消預約 ${BK.svc(st, b.serviceId).name}${why ? `（${clean(why, 60)}）` : ''}`, { bookingId: b.id });
    if (c.stage === 'booked' && !st.bookings.some((o) => o.customerId === c.id && o.status === 'booked')) setStage(st, c, c.lineUid ? 'friend' : 'lead', now);
    return b;
  };
  // 不算這筆預約自己，新時間顧問有沒有空
  function freeFor(st, b, at) {
    const keep = b.status; b.status = 'cancelled';
    const ok = hostFree(st, b.staffId, BK.svc(st, b.serviceId), at);
    b.status = keep;
    return ok;
  }
  BK.canMove = (st, bId, at, now) => {
    const b = BK.booking(st, bId);
    return !!b && b.status === 'booked' && at > now && at !== b.startAt && freeFor(st, b, at);
  };
  // 改約。by: 'staff' 後台改（通知客戶）、'customer' 客戶自己改（通知顧問）
  BK.reschedule = (st, bId, at, now, by = 'staff') => {
    const b = BK.booking(st, bId) || oops('找不到這筆預約');
    if (b.status !== 'booked') oops('這筆預約已經結束');
    if (!(at > now) || !freeFor(st, b, at)) oops('這個時間顧問沒空，請換一個');
    const from = b.startAt;
    b.startAt = at;
    b.confirmedAt = 0;
    // 重新排提醒（前一天、前一小時、確認出席）
    Object.keys(st.fired).forEach((k) => { if (k.endsWith(`:${b.id}`) && st.rules.some((r) => r.when === 'before' && k === `${r.id}:${b.id}`)) delete st.fired[k]; });
    const c = BK.cust(st, b.customerId);
    const sv = BK.svc(st, b.serviceId);
    event(st, c, now, 'resched', `${by === 'customer' ? '客戶自己改約' : '改約'}：${BK.fmt(from)} → ${BK.fmt(at)}`, { bookingId: b.id });
    const base = { customerId: c.id, bookingId: b.id };
    if (by === 'customer') staffMsg(st, b.staffId, `${c.name} 自己把「${sv.name}」從 ${BK.fmt(from)} 改到 ${BK.fmt(at)}`, base, now);
    else custMsg(st, c, `${c.name} 你好，你的「${sv.name}」改到 ${BK.fmt(at)}（${(BK.staff(st, b.staffId) || {}).name || ''}）。\n要再調整的話：${BK.siteUrl}#my-${b.code}`, base, now, '改約通知');
    return b;
  };
  const LOCK = 3 * HOUR; // 開始前 3 小時內不能線上改約、取消
  BK.LOCK = LOCK;
  BK.selfReschedule = (st, code, at, now) => {
    const b = BK.byCode(st, code) || oops('找不到這筆預約，請確認連結');
    if (b.status !== 'booked') oops('這筆預約已經不能改了');
    if (b.startAt - now < LOCK) oops('開始前 3 小時內不能線上改約，請直接在 LINE 告訴我們');
    const ok = BK.slots(st, b.serviceId, b.staffId, at - 3 * HOUR, 1).flatMap((d) => d.times).some((t) => t.at === at);
    if (!ok || at < now + 2 * HOUR) oops('這個時段沒有空了，請換一個時間');
    return BK.reschedule(st, b.id, at, now, 'customer');
  };
  BK.selfCancel = (st, code, reason, now) => {
    const b = BK.byCode(st, code) || oops('找不到這筆預約，請確認連結');
    if (b.status !== 'booked') oops('這筆預約已經不能取消了');
    if (b.startAt < now) oops('預約時間已經過了');
    const c = BK.cust(st, b.customerId);
    BK.cancel(st, b.id, now, `客戶自己取消${reason ? `：${clean(reason, 60)}` : ''}`);
    staffMsg(st, b.staffId, `${c.name} 取消了 ${BK.fmt(b.startAt)} 的「${BK.svc(st, b.serviceId).name}」${reason ? `（${clean(reason, 60)}）` : ''}`, { customerId: c.id, bookingId: b.id }, now);
    return b;
  };
  BK.confirm = (st, bId, now, via = '後台') => {
    const b = BK.booking(st, bId) || oops('找不到這筆預約');
    if (b.status !== 'booked') oops('這筆預約不是「已預約」');
    if (b.confirmedAt) return b;
    b.confirmedAt = now;
    event(st, BK.cust(st, b.customerId), now, 'confirm', `確認出席 ${BK.fmt(b.startAt)}（${via}）`, { bookingId: b.id });
    return b;
  };

  /* ---------- LINE ---------- */
  // 客戶在 LINE 傳了預約碼：把 LINE UID 綁到這位客戶。回傳 { c, b } 或 null（訊息裡沒有對得上的預約碼）
  BK.bindLine = (st, text, uid, lineName, now) => {
    const code = BK.findCode(text);
    const b = code && st.bookings.find((x) => x.code === code);
    if (!b || !uid) return null;
    let c = BK.cust(st, b.customerId);
    const other = st.customers.find((x) => x.lineUid === uid && x !== c);
    if (other) c = BK.merge(st, c, other);
    const first = !c.lineUid;
    c.lineUid = clean(uid, 64);
    if (lineName) c.lineName = clean(lineName, 40);
    c.boundAt = c.boundAt && !first ? c.boundAt : now;
    if (first) event(st, c, now, 'line', `加入 LINE，綁定成功（預約碼 ${code}）`, { bookingId: b.id });
    if (c.stage === 'lead') setStage(st, c, 'friend', now);
    return { c, b, first };
  };
  // 有人加 LINE 好友（還沒預約）：先建一筆「已加 LINE」的名單
  BK.follow = (st, uid, lineName, now) => {
    let c = st.customers.find((x) => x.lineUid === uid);
    if (!c) ({ c } = BK.upsert(st, { lineUid: uid, name: lineName || 'LINE 好友', source: 'LINE 官方帳號' }, now));
    else event(st, c, now, 'line', '重新加入 LINE 好友');
    c.lineName = clean(lineName, 40) || c.lineName;
    return c;
  };
  BK.unfollow = (st, uid, now) => {
    const c = st.customers.find((x) => x.lineUid === uid);
    if (!c) return null;
    c.blocked = true;
    event(st, c, now, 'line', '封鎖 LINE（之後改用電話聯絡）');
    return c;
  };
  // LINE webhook 收到文字訊息的入口：預約碼 → 綁定；「確認出席」「我要改時間」→ 自動處理；其他 → 進收件匣等人回
  const SAID_YES = /^(確認出席|確認|會出席|會準時|會到|ok|好|好的|1)$/i;
  const SAID_CHANGE = /我要改時間|改時間|改約|換時間|不能去|沒辦法去|^2$/;
  BK.receive = (st, uid, text, lineName, now) => {
    const t = clean(text, 2000);
    if (!uid || !t) return null;
    const bound = BK.findCode(t) ? BK.bindLine(st, t, uid, lineName, now) : null;
    let c = bound ? bound.c : st.customers.find((x) => x.lineUid === uid);
    if (!c) c = BK.follow(st, uid, lineName, now);
    const m = {
      id: nid(st, 'm'), at: now, customerId: c.id, dir: 'in', to: 'us', channel: 'line', text: t, status: 'unread',
    };
    st.messages.push(m);
    c.lastAt = now;
    let kind = 'msg'; let reply = '';
    const short = t.replace(/[\s!！。.，,~～]/g, '');
    const b = BK.nextBooking(st, c.id, now);
    if (bound) {
      kind = 'bind';
      reply = bound.first ? '綁定成功！之後的預約確認和提醒都會在這裡通知你。' : '收到預約碼了，之後的提醒都會在這裡通知你。';
    } else if (b && b.startAt > now && SAID_YES.test(short)) {
      kind = 'confirm';
      BK.confirm(st, b.id, now, 'LINE 回覆');
      reply = `收到！${BK.fmt(b.startAt)} 的「${BK.svc(st, b.serviceId).name}」等你。`;
    } else if (b && b.startAt > now && SAID_CHANGE.test(short)) {
      kind = 'change';
      reply = b.startAt - now < LOCK
        ? '快要開始了，沒辦法線上改。我們請負責的顧問馬上跟你聯絡。'
        : `沒問題！從這裡選新的時間，選好就改好了：\n${BK.siteUrl}#my-${b.code}`;
      if (b.startAt - now < LOCK) kind = 'msg';
    }
    if (kind !== 'msg') m.status = 'read'; // 系統自動處理掉了，不用人回
    if (reply) {
      st.messages.push({
        id: nid(st, 'm'), at: now, customerId: c.id, bookingId: b ? b.id : '', dir: 'out', to: 'customer', channel: 'line', text: reply, status: 'queued', auto: true,
      });
    }
    return { c, kind, reply };
  };
  BK.inbound = (st, uid, text, now) => { const r = BK.receive(st, uid, text, '', now); return r ? r.c : null; };
  BK.unread = (st, cId) => st.messages.filter((m) => m.dir === 'in' && m.status === 'unread' && (!cId || m.customerId === cId)).length;
  BK.readAll = (st, cId) => { let n = 0; st.messages.forEach((m) => { if (m.customerId === cId && m.dir === 'in' && m.status === 'unread') { m.status = 'read'; n += 1; } }); return n; };
  BK.assign = (st, cId, staffId, now) => {
    const c = BK.cust(st, cId) || oops('找不到這位客戶');
    const s = staffId ? BK.staff(st, staffId) || oops('找不到這位同事') : null;
    if ((c.owner || '') === (staffId || '')) return c;
    c.owner = s ? s.id : ''; c.ownerAuto = false;
    event(st, c, now, 'assign', s ? `負責人改成 ${s.name}` : '取消負責人');
    return c;
  };
  BK.saveReplies = (st, list) => {
    st.replies = (list || []).map((r, i) => ({ id: r.id || `q${Date.now().toString(36)}${i}`, title: clean(r.title, 20), text: clean(r.text, 1000) })).filter((r) => r.title && r.text).slice(0, 30);
    return st.replies;
  };
  // bulk：群發不算「聯絡過」高意願名單
  BK.sendLine = (st, cId, text, staffId, now, bulk) => {
    const c = BK.cust(st, cId) || oops('找不到這位客戶');
    if (!c.lineUid || c.blocked) oops('這位客戶還沒綁定 LINE，請改用電話聯絡');
    const t = clean(text, 2000);
    if (!t) oops('請輸入訊息');
    const m = {
      id: nid(st, 'm'), at: now, customerId: c.id, staffId, dir: 'out', to: 'customer', channel: 'line', text: t, status: 'queued',
    };
    st.messages.push(m);
    c.lastAt = now;
    if (!bulk) contacted(st, c.id, staffId, now);
    return m;
  };

  /* ---------- 諮詢結果 ---------- */
  BK.attend = (st, bId, now) => {
    const b = BK.booking(st, bId) || oops('找不到這筆預約');
    if (b.status === 'cancelled') oops('這筆預約已取消');
    if (b.status === 'attended') return b;
    b.status = 'attended'; b.attendedAt = now;
    const c = BK.cust(st, b.customerId);
    const sv = BK.svc(st, b.serviceId);
    event(st, c, now, 'attended', `出席 ${sv.name}`, { bookingId: b.id });
    if (c.stage !== 'won') {
      if (sv.id === 'seminar') {
        if (!c.tags.includes('出席說明會')) c.tags.push('出席說明會');
        if (!st.bookings.some((o) => o.customerId === c.id && o.status === 'booked')) setStage(st, c, c.lineUid ? 'friend' : 'lead', now, '出席說明會');
      } else setStage(st, c, 'consulted', now);
    }
    return b;
  };
  BK.noshow = (st, bId, now) => {
    const b = BK.booking(st, bId) || oops('找不到這筆預約');
    if (b.status !== 'booked') oops('這筆預約不是「已預約」，不能標記沒出席');
    b.status = 'noshow'; b.outcomeAt = now;
    const c = BK.cust(st, b.customerId);
    event(st, c, now, 'noshow', `沒出席 ${BK.svc(st, b.serviceId).name}`, { bookingId: b.id });
    if (c.stage !== 'won') setStage(st, c, 'noshow', now);
    return b;
  };
  // 諮詢結果：won 成交（要選商品）、lost 還沒成交（要選原因）、thinking 還在考慮
  BK.outcome = (st, bId, x, now) => {
    const b = BK.booking(st, bId) || oops('找不到這筆預約');
    if (b.status === 'booked') BK.attend(st, bId, now);
    if (b.status !== 'attended') oops('這筆預約沒有出席，不能記錄成交結果');
    const c = BK.cust(st, b.customerId);
    if (x.result === 'won') {
      const p = BK.product(st, x.productId) || oops('請選擇成交的商品');
      const amount = Number(x.amount) > 0 ? Math.round(Number(x.amount)) : p.price;
      b.result = 'won'; b.productId = p.id; b.amount = amount; b.outcomeAt = now;
      st.purchases.push({
        id: nid(st, 'p'), customerId: c.id, bookingId: b.id, productId: p.id, name: p.name, amount, at: now, by: b.staffId,
      });
      event(st, c, now, 'won', `成交 ${p.name}｜${BK.money(amount)}`, { bookingId: b.id });
      setStage(st, c, 'won', now);
    } else if (x.result === 'lost') {
      const reason = BK.REASONS.includes(x.reason) ? x.reason : '其他';
      b.result = 'lost'; b.reason = reason; b.outcomeAt = now;
      event(st, c, now, 'lost', `還沒成交（${reason}）${x.note ? `：${clean(x.note, 120)}` : ''}`, { bookingId: b.id });
      if (c.stage !== 'won') setStage(st, c, 'nurture', now);
    } else {
      b.result = 'thinking'; b.outcomeAt = now;
      event(st, c, now, 'thinking', `還在考慮${x.note ? `：${clean(x.note, 120)}` : ''}`, { bookingId: b.id });
      if (c.stage !== 'won') setStage(st, c, 'consulted', now);
    }
    return b;
  };
  BK.buy = (st, cId, productId, amount, now) => {
    const c = BK.cust(st, cId) || oops('找不到這位客戶');
    const p = BK.product(st, productId) || oops('請選擇商品');
    const open = st.bookings.filter((b) => b.customerId === c.id && b.status === 'attended' && b.result !== 'won' && b.serviceId !== 'seminar').sort((a, b) => b.startAt - a.startAt)[0];
    if (open) return BK.outcome(st, open.id, { result: 'won', productId, amount }, now);
    const amt = Number(amount) > 0 ? Math.round(Number(amount)) : p.price;
    st.purchases.push({
      id: nid(st, 'p'), customerId: c.id, productId: p.id, name: p.name, amount: amt, at: now,
    });
    event(st, c, now, 'won', `成交 ${p.name}｜${BK.money(amt)}`);
    setStage(st, c, 'won', now);
    return null;
  };
  // 成交看板拖曳：換階段。成交、培育中要多帶商品或原因
  BK.move = (st, cId, stage, x, now) => {
    const c = BK.cust(st, cId) || oops('找不到這位客戶');
    if (!BK.STAGES.some((s) => s.id === stage)) oops('沒有這個階段');
    if (stage === c.stage) return c;
    if (stage === 'won') { BK.buy(st, c.id, x.productId, x.amount, now); return c; }
    if (stage === 'nurture') {
      const open = st.bookings.filter((b) => b.customerId === c.id && b.status === 'attended' && !b.result && b.serviceId !== 'seminar').sort((a, b) => b.startAt - a.startAt)[0];
      if (open) { BK.outcome(st, open.id, { result: 'lost', reason: x.reason, note: x.note }, now); return c; }
    }
    setStage(st, c, stage, now, '手動移動');
    return c;
  };

  /* ---------- 課前表單 ---------- */
  BK.byCode = (st, code) => st.bookings.find((b) => b.code === String(code || '').toUpperCase()) || null;
  BK.submitForm = (st, code, answers, now) => {
    const b = BK.byCode(st, code) || oops('找不到這筆預約，請確認連結');
    if (b.status === 'cancelled') oops('這筆預約已取消');
    const a = BK.checkAnswers(st, 'pre', answers, b.serviceId);
    if (!Object.keys(a).length) oops('請至少回答一題');
    const again = !!(b.form && b.form.doneAt);
    b.form = { answers: a, doneAt: now };
    const c = BK.cust(st, b.customerId);
    applyAnswers(st, 'pre', c, b, a);
    // 沒有卡關的，從文字回答裡猜
    if (!c.problem) {
      const words = BK.questions(st, 'pre').filter((q) => q.type === 'area' && a[q.id]).map((q) => a[q.id]).join(' ');
      const p = words && BK.PROBLEMS.find((x) => x.kw.test(words));
      if (p) c.problem = p.id;
    }
    event(st, c, now, 'form', `${again ? '更新' : '填好'}課前表單（${BK.svc(st, b.serviceId).name}）`, { bookingId: b.id });
    BK.route(st, c, now, b.id);
    if (again) delete st.fired[`r14:${b.id}`];
    return b;
  };

  /* ---------- 會議紀錄：逐字稿 → 重點 ---------- */
  const BUCKETS = [
    ['卡關', /問題|卡|困難|痛|煩|不知道|沒辦法|找不到|做不起來|不會|太少|不夠|流失/],
    ['顧慮', /貴|價格|預算|考慮|擔心|合夥|家人|老婆|老公|時間不|再想|怕|不確定/],
    ['下一步', /下次|之後|回去|準備|約|決定|報名|付款|下一步|會再|先試|月底|下週|下禮拜/],
    ['現況', /營業額|營收|一個月|每月|員工|團隊|開店|客人|目前|現在|間店|年/],
  ];
  const TAGS = [['價格顧慮', /貴|價格|預算/], ['需跟人討論', /合夥|家人|老婆|老公|股東/], ['時機', /時間不|太忙|下個月|明年/], ['急迫', /馬上|盡快|急|這個月/], ['高意願', /想報名|要報名|怎麼付款|刷卡|可以開始/]];
  BK.summarize = (text) => {
    const lines = String(text || '').split(/[\n。！？!?；]+/).map((s) => s.trim()).filter((s) => s.length >= 4);
    const out = {
      現況: [], 卡關: [], 顧慮: [], 下一步: [],
    };
    lines.forEach((raw) => {
      const who = /^(客戶|學員|來賓|[^：:]{1,6})[：:]/.exec(raw);
      const s = raw.replace(/^[^：:]{1,6}[：:]\s*/, '');
      const fromStaff = who && /顧問|成交師|老師|KIM|韋恩|COCO|我們/.test(who[1]);
      const hit = BUCKETS.find(([, re]) => re.test(s));
      if (!hit) return;
      const k = fromStaff && hit[0] !== '下一步' ? null : hit[0];
      if (k && out[k].length < 3 && s.length <= 80 && !out[k].includes(s)) out[k].push(s);
    });
    const tags = TAGS.filter(([, re]) => re.test(text)).map(([t]) => t);
    return { points: out, tags };
  };
  BK.summaryText = (sum) => Object.entries(sum.points).filter(([, v]) => v.length).map(([k, v]) => `【${k}】${v.join('；')}`).join('\n');
  BK.addMeeting = (st, x, now) => {
    const text = clean(x.text, 20000);
    if (text.length < 10) oops('逐字稿太短了，請貼上完整內容');
    const b = x.bookingId ? BK.booking(st, x.bookingId) : null;
    const c = BK.cust(st, b ? b.customerId : x.customerId) || oops('請先選客戶');
    const summary = BK.summarize(text);
    const m = {
      id: nid(st, 'g'), customerId: c.id, bookingId: b ? b.id : '', at: x.at || now, source: clean(x.source, 20) || '貼上', text, summary,
    };
    st.meetings.push(m);
    if (b) b.meetingId = m.id;
    summary.tags.forEach((t) => { if (!c.tags.includes(t)) c.tags.push(t); });
    const first = Object.values(summary.points).flat()[0];
    event(st, c, m.at, 'meeting', `會議紀錄歸檔（${m.source}）${first ? `：${first}` : ''}`, { meetingId: m.id });
    return m;
  };

  /* ---------- 待辦、備註 ---------- */
  function task(st, x, now) {
    const t = {
      id: nid(st, 't'), at: now, done: false, role: 'cs', ...x,
    };
    st.tasks.push(t);
    return t;
  }
  function staffMsg(st, staffId, text, base, now) {
    const s = BK.staff(st, staffId);
    const m = {
      id: nid(st, 'm'), ...base, at: now, staffId: s ? s.id : '', dir: 'out', to: 'staff', channel: s && s.lineUid ? 'line' : 'inbox', text, status: s && s.lineUid ? 'queued' : 'sent',
    };
    st.messages.push(m);
    return m;
  }
  function custMsg(st, c, text, base, now, why) {
    if (c.lineUid && !c.blocked) {
      const m = {
        id: nid(st, 'm'), ...base, at: now, customerId: c.id, dir: 'out', to: 'customer', channel: 'line', text, status: 'queued', auto: true,
      };
      st.messages.push(m);
      return m;
    }
    return task(st, {
      ...base, customerId: c.id, role: 'cs', kind: 'nolink', title: `${c.name} 沒有 LINE：請改用電話或 Email 通知（${why}）`, text,
    }, now);
  }
  BK.addTask = (st, x, now) => task(st, { title: clean(x.title, 120) || oops('請寫待辦內容'), customerId: x.customerId || '', role: x.role || 'cs' }, now);
  BK.doneTask = (st, tId, staffId, now) => {
    const t = st.tasks.find((x) => x.id === tId) || oops('找不到這個待辦');
    t.done = !t.done; t.doneAt = t.done ? now : 0; t.doneBy = staffId;
    return t;
  };
  BK.note = (st, cId, text, staffId, now) => {
    const c = BK.cust(st, cId) || oops('找不到這位客戶');
    const t = clean(text, 500) || oops('請輸入備註');
    contacted(st, c.id, staffId, now);
    return event(st, c, now, 'note', `${(BK.staff(st, staffId) || {}).name || ''} 備註：${t}`);
  };

  /* ---------- 訊息範本 ---------- */
  BK.ctx = (st, c, b, now) => {
    const sv = b && BK.svc(st, b.serviceId);
    const s = b && BK.staff(st, b.staffId);
    const m = b && b.meetingId && st.meetings.find((x) => x.id === b.meetingId);
    const p = b && b.productId && BK.product(st, b.productId);
    const res = BK.resources(c.problem).slice(0, 2).map((r) => `・${r.title}（${r.type}，${r.mins} 分鐘）`).join('\n');
    return {
      姓名: c.name,
      服務: sv ? sv.name : '',
      時間: b ? BK.fmt(b.startAt) : '',
      顧問: s ? s.name : '',
      會議連結: st.settings.meetUrl || '（顧問會在 LINE 傳給你）',
      表單連結: b ? `${BK.siteUrl}#form-${b.code}` : '',
      改約連結: b && b.status === 'booked' ? `${BK.siteUrl}#my-${b.code}` : `${BK.siteUrl}#book`,
      預約連結: `${BK.siteUrl}#book`,
      卡關: BK.problemName(c),
      卡關資源: res,
      營業額: BK.revenueName(c.revenue),
      品牌: c.brand || '品牌未填',
      分數: String(BK.score(st, c, now).n),
      會議重點: m ? BK.summaryText(m.summary) || '（會議紀錄沒有整理出重點）' : '（這次沒有會議紀錄）',
      原因: (b && b.reason) || '未填',
      商品: p ? p.name : '',
    };
  };
  BK.fill = (text, ctx) => String(text || '').replace(/\{([^{}]{1,8})\}/g, (all, k) => (k in ctx ? ctx[k] : all));

  /* ---------- 自動化：時間到了該送的訊息 ---------- */
  function anchor(r, b) {
    switch (r.when) {
      case 'booked': return b.createdAt;
      case 'before': return b.startAt;
      case 'noshow': return b.status === 'noshow' ? b.outcomeAt : null;
      case 'attended': return b.attendedAt || null;
      case 'won': return b.result === 'won' ? b.outcomeAt : null;
      case 'lost': return b.result === 'lost' ? b.outcomeAt : null;
      case 'form': return (b.form && b.form.doneAt) || null;
      default: return null;
    }
  }
  const WAIT_LINE = 30 * MIN; // 剛預約完的人有 30 分鐘可以加 LINE，之後還沒綁定才交給客服
  BK.tick = (st, now) => {
    const out = [];
    st.rules.forEach((r) => {
      if (!r.enabled) return;
      st.bookings.forEach((b) => {
        if (b.imported) return;
        if (r.services.length && !r.services.includes(b.serviceId)) return;
        const key = `${r.id}:${b.id}`;
        if (st.fired[key]) return;
        const a = anchor(r, b);
        if (a == null) return;
        const due = a + (r.offset || 0) * MIN;
        if (due > now) return;
        const c = BK.cust(st, b.customerId);
        const stale = now - due > 2 * DAY || (r.when === 'before' && due < b.createdAt - MIN);
        const off = !c || b.status === 'cancelled'
          || (r.when === 'before' && b.status !== 'booked')
          || (r.cond === 'formMissing' && b.form && b.form.doneAt)
          || (r.cond === 'unconfirmed' && (b.confirmedAt || !st.messages.some((m) => m.bookingId === b.id && m.quick)))
          || (r.when === 'lost' && (c.stage === 'won' || b.result !== 'lost'));
        if (stale || off) { st.fired[key] = -1; return; }
        const ctx = BK.ctx(st, c, b, now);
        const text = BK.fill(r.text, ctx);
        const base = {
          customerId: c.id, bookingId: b.id, ruleId: r.id, at: now,
        };
        if (r.to === 'customer') {
          if (c.lineUid && !c.blocked) {
            const m = {
              id: nid(st, 'm'), ...base, dir: 'out', to: 'customer', channel: 'line', text, status: 'queued',
            };
            if (r.confirm && r.when === 'before') m.quick = [...BK.QUICK];
            st.messages.push(m); out.push(m);
          } else if (r.when === 'booked' && now - due < WAIT_LINE) {
            return; // 再等一下，客戶可能正在加 LINE
          } else {
            out.push(task(st, {
              ...base, role: 'cs', kind: 'nolink', title: `${c.name} 沒有 LINE：請改用電話或 Email 通知（${r.name}）`, text,
            }, now));
          }
        } else if (r.to === 'staff') {
          const s = BK.staff(st, r.staffId || (r.flow === 'coach' && r.when === 'form' ? (st.settings.staff.find((x) => x.role === 'boss') || {}).id : b.staffId)) || BK.staff(st, b.staffId);
          const m = {
            id: nid(st, 'm'), ...base, staffId: s ? s.id : '', dir: 'out', to: 'staff', channel: s && s.lineUid ? 'line' : 'inbox', text, status: s && s.lineUid ? 'queued' : 'sent',
          };
          st.messages.push(m); out.push(m);
        } else {
          out.push(task(st, {
            ...base, role: r.flow === 'after' ? 'closer' : 'cs', kind: 'rule', title: text.split('\n')[0], text,
          }, now));
        }
        st.fired[key] = now;
      });
    });
    // 高意願名單超過時間還沒聯絡：通知老闆一次
    st.tasks.forEach((t) => {
      if (t.kind !== 'hot' || t.done || t.late || !t.due || now < t.due) return;
      t.late = now;
      const c = BK.cust(st, t.customerId); const boss = st.settings.staff.find((x) => x.role === 'boss');
      if (c && boss && boss.id !== t.staffId) {
        out.push(staffMsg(st, boss.id, `高意願名單 ${c.name} 派給 ${(BK.staff(st, t.staffId) || {}).name || ''} 已經超過 ${t.hours} 小時，還沒聯絡。`, { customerId: c.id, kind: 'late' }, now));
      }
    });
    return out;
  };
  // 下一次會自動送出的東西（看板、客戶頁的「接下來」用）
  BK.upcoming = (st, now, cId) => {
    const out = [];
    st.rules.forEach((r) => {
      if (!r.enabled) return;
      st.bookings.forEach((b) => {
        if (b.imported || (cId && b.customerId !== cId) || st.fired[`${r.id}:${b.id}`]) return;
        if (r.services.length && !r.services.includes(b.serviceId)) return;
        const a = anchor(r, b);
        if (a == null) return;
        const due = a + (r.offset || 0) * MIN;
        if (due <= now || b.status === 'cancelled' || (r.when === 'before' && (b.status !== 'booked' || due < b.createdAt))) return;
        if (r.cond === 'formMissing' && b.form && b.form.doneAt) return;
        if (r.cond === 'unconfirmed') {
          // 沒有 LINE 的客戶不會收到確認按鈕（客服本來就會打電話），不會有這一步
          const c = BK.cust(st, b.customerId);
          if (b.confirmedAt || !c || !c.lineUid || c.blocked) return;
        }
        out.push({ at: due, rule: r, booking: b });
      });
    });
    return out.sort((a, b) => a.at - b.at);
  };

  /* ---------- 規則、話術編輯 ---------- */
  BK.saveRule = (st, x) => {
    const r = {
      id: x.id || nid(st, 'r'),
      flow: BK.FLOWS.some((f) => f.id === x.flow) ? x.flow : 'eve',
      name: clean(x.name, 40) || oops('請幫這個步驟取個名字'),
      when: BK.WHEN[x.when] ? x.when : oops('請選擇什麼時候送'),
      offset: Math.max(-43200, Math.min(43200, Math.round(Number(x.offset) || 0))),
      to: BK.TO[x.to] ? x.to : 'customer',
      services: (x.services || []).filter((id) => BK.svc(st, id)),
      cond: ['formMissing', 'unconfirmed'].includes(x.cond) ? x.cond : '',
      text: clean(x.text, 1500) || oops('請寫訊息內容'),
      enabled: x.enabled !== false,
      confirm: !!x.confirm,
    };
    if (r.when === 'before' && r.offset > 0) r.offset = -r.offset;
    if (r.when !== 'before' && r.offset < 0) r.offset = -r.offset;
    const i = st.rules.findIndex((y) => y.id === r.id);
    if (i >= 0) st.rules[i] = r; else st.rules.push(r);
    return r;
  };
  BK.removeRule = (st, id) => { st.rules = st.rules.filter((r) => r.id !== id); };
  BK.resetFlow = (st, flow) => {
    st.rules = st.rules.filter((r) => r.flow !== flow).concat(RULES.filter((r) => r.flow === flow).map((r) => ({ ...r, services: [...r.services] })));
  };
  BK.ruleWhen = (r) => {
    const o = Math.abs(r.offset || 0);
    const span = !o ? '立即' : o % 1440 === 0 ? `${o / 1440} 天` : o % 60 === 0 ? `${o / 60} 小時` : `${o} 分鐘`;
    if (r.when === 'before') return `開始前 ${span}`;
    return `${BK.WHEN[r.when]}${o ? ` ${span}` : '立即'}`;
  };
  BK.saveScripts = (st, list) => {
    st.scripts = (list || []).map((s, i) => ({ id: s.id || `s${Date.now().toString(36)}${i}`, title: clean(s.title, 30) || '未命名步驟', lines: (s.lines || []).map((l) => clean(l, 300)).filter(Boolean).slice(0, 12) })).slice(0, 20);
    return st.scripts;
  };

  /* ---------- 成交分數、下一步、分眾 ---------- */
  BK.score = (st, c, now) => {
    const why = [];
    const add = (n, t) => { if (n) why.push([n, t]); };
    const rv = BK.REVENUE.find((x) => x.id === c.revenue);
    if (rv) add(rv.pts, `營業額 ${rv.name}`);
    add({
      consulted: 25, booked: 15, noshow: 12, nurture: 10, friend: 5,
    }[c.stage] || 0, `階段：${BK.stageName(c.stage)}`);
    if (c.lineUid && !c.blocked) add(10, '有 LINE，可以直接聯絡');
    if (c.role === '負責人') add(10, '是負責人，能自己決定');
    const bg = BK.BUDGET.find((x) => x.id === c.budget);
    if (bg) add(bg.pts, `願意投資 ${bg.name}`);
    if (c.problem === 'growth' || c.problem === 'funding') add(5, '想放大規模，需求明確');
    const days = (now - (c.lastAt || c.createdAt)) / DAY;
    if (days <= 3) add(10, '3 天內有互動'); else if (days <= 7) add(5, '7 天內有互動'); else if (days > 30) add(-10, '超過 30 天沒互動');
    if (st.bookings.some((b) => b.customerId === c.id && b.form && b.form.doneAt)) add(5, '填了課前表單');
    if ((c.tags || []).includes('高意願')) add(10, '諮詢時表現高意願');
    if (c.quiz) add(5, '做了創業卡關診斷');
    const n = Math.max(0, Math.min(100, why.reduce((s, [v]) => s + v, 0)));
    return { n, why };
  };
  BK.nextBooking = (st, cId, now) => st.bookings.filter((b) => b.customerId === cId && b.status === 'booked' && b.startAt > now - 2 * HOUR).sort((a, b) => a.startAt - b.startAt)[0] || null;
  BK.nextStep = (st, c, now) => {
    const b = BK.nextBooking(st, c.id, now);
    if (c.stage === 'won') return '邀請預約陪跑、介紹社群課';
    if (b) return `準備 ${BK.fmt(b.startAt)} 的${BK.svc(st, b.serviceId).name}：先看問卷和旅程`;
    if (!c.lineUid) return '請他加入 LINE，之後才能自動通知';
    return {
      consulted: '打電話收尾：問他還卡在哪裡',
      noshow: '已送改約連結，沒回覆就打電話',
      nurture: '培育訊息送完後，成交師打電話跟進',
      friend: '邀請預約 EVE 1 對 1 諮詢',
      booked: '確認預約時間',
      lead: '邀請預約 EVE 1 對 1 諮詢',
    }[c.stage] || '';
  };
  BK.SEGMENTS = [
    { id: 'all', name: '全部', test: () => true },
    { id: 'ads', name: '廣告名單', test: (c) => /廣告/.test(c.source || '') },
    { id: 'line', name: 'LINE 找得到', test: (c) => !!c.lineUid && !c.blocked },
    { id: 'noline', name: '還沒綁 LINE', test: (c) => !c.lineUid },
    { id: 'noshow', name: '約了沒來', test: (c) => c.stage === 'noshow' },
    { id: 'open', name: '諮詢完沒成交', test: (c) => c.stage === 'consulted' || c.stage === 'nurture' },
    { id: 'big', name: '營業額千萬以上', test: (c) => c.revenue === 'r3' || c.revenue === 'r4' },
    { id: 'budget', name: '願意投資 15 萬以上', test: (c) => c.budget === 'b2' || c.budget === 'b3' },
    { id: 'hot', name: '高意願名單', test: (c) => !!c.hot },
    { id: 'won', name: '已成交學員', test: (c) => c.stage === 'won' },
  ];
  // 先成交這些人：還沒成交的，照分數排
  BK.priority = (st, now, n = 6) => st.customers.filter((c) => c.stage !== 'won' && !c.blocked)
    .map((c) => ({ c, s: BK.score(st, c, now) })).sort((a, b) => b.s.n - a.s.n).slice(0, n);

  /* ---------- 旅程：一位客戶從第一次接觸到現在 ---------- */
  BK.journey = (st, cId) => {
    const rows = st.events.filter((e) => e.customerId === cId).map((e) => ({
      at: e.at, kind: e.type, text: e.text, ref: e.ref,
    }));
    st.messages.filter((m) => m.customerId === cId && m.to !== 'staff').forEach((m) => rows.push({
      at: m.at, kind: m.dir === 'in' ? 'msg-in' : 'msg', text: m.text, rule: m.ruleId, auto: m.auto, staffId: m.staffId,
    }));
    st.tasks.filter((t) => t.customerId === cId).forEach((t) => rows.push({ at: t.at, kind: 'task', text: t.title, done: t.done }));
    return rows.sort((a, b) => a.at - b.at);
  };

  /* ---------- 報表 ---------- */
  BK.report = (st, now, days = 30) => {
    const from = days ? now - days * DAY : 0;
    const cs = st.customers.filter((c) => c.createdAt >= from);
    const ids = new Set(cs.map((c) => c.id));
    const bs = st.bookings.filter((b) => b.createdAt >= from && b.serviceId !== 'seminar');
    const has = (id, f) => st.bookings.some((b) => b.customerId === id && b.serviceId !== 'seminar' && f(b));
    const won = (id) => st.purchases.some((p) => p.customerId === id);
    const funnel = [
      ['名單', cs.length],
      ['加 LINE', cs.filter((c) => c.lineUid).length],
      ['預約諮詢', cs.filter((c) => has(c.id, () => true)).length],
      ['出席', cs.filter((c) => has(c.id, (b) => b.status === 'attended')).length],
      ['成交', cs.filter((c) => won(c.id)).length],
    ].map(([name, n]) => ({ name, n }));
    const ps = st.purchases.filter((p) => p.at >= from);
    const done = bs.filter((b) => b.startAt < now && b.status !== 'cancelled');
    const byStaff = st.settings.staff.filter((s) => s.services.some((id) => id !== 'seminar')).map((s) => {
      const mine = done.filter((b) => b.staffId === s.id);
      const att = mine.filter((b) => b.status === 'attended');
      const w = att.filter((b) => b.result === 'won');
      return {
        id: s.id, name: s.name, title: s.title, booked: mine.length, attended: att.length, won: w.length, rate: att.length ? w.length / att.length : 0, revenue: w.reduce((t, b) => t + (b.amount || 0), 0),
      };
    }).filter((x) => x.booked);
    const bySource = BK.SOURCES.map((name) => {
      const list = cs.filter((c) => c.source === name);
      return { name, leads: list.length, won: list.filter((c) => won(c.id)).length };
    }).filter((x) => x.leads);
    const lost = BK.REASONS.map((reason) => ({ reason, n: bs.filter((b) => b.result === 'lost' && b.reason === reason).length })).filter((x) => x.n);
    return {
      from,
      funnel,
      revenue: ps.reduce((t, p) => t + p.amount, 0),
      deals: ps.length,
      noshow: done.length ? done.filter((b) => b.status === 'noshow').length / done.length : 0,
      lineRate: cs.length ? cs.filter((c) => c.lineUid).length / cs.length : 0,
      autoSent: st.messages.filter((m) => m.ruleId && m.at >= from && m.to === 'customer').length,
      hot: hotStats(st, from, now),
      byStaff,
      bySource,
      lost,
      newIds: ids,
    };
  };

  /* ---------- 匯入建檔 ---------- */
  BK.parseCSV = (text) => {
    const src = String(text || '').replace(/^﻿/, '');
    const first = src.split(/\r?\n/)[0] || '';
    const sep = (first.match(/\t/g) || []).length > (first.match(/,/g) || []).length ? '\t' : ',';
    const rows = []; let row = []; let cell = ''; let q = false;
    for (let i = 0; i < src.length; i += 1) {
      const ch = src[i];
      if (q) {
        if (ch === '"' && src[i + 1] === '"') { cell += '"'; i += 1; } else if (ch === '"') q = false; else cell += ch;
      } else if (ch === '"' && cell === '') q = true;
      else if (ch === sep) { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && src[i + 1] === '\n') i += 1;
        row.push(cell); cell = '';
        if (row.some((x) => x.trim())) rows.push(row);
        row = [];
      } else cell += ch;
    }
    row.push(cell);
    if (row.some((x) => x.trim())) rows.push(row);
    return rows.map((r) => r.map((x) => x.trim()));
  };
  BK.IMPORT = {
    leads: { name: '名單', fields: ['name', 'phone', 'email', 'lineUid', 'source', 'revenue', 'brand', 'industry', 'problem', 'role', 'note', 'date'] },
    bookings: { name: '預約紀錄', fields: ['name', 'phone', 'email', 'lineUid', 'service', 'date', 'staff', 'status', 'result', 'note'] },
    forms: { name: '表單回覆', fields: ['name', 'phone', 'email', 'lineUid', 'revenue', 'brand', 'industry', 'problem', 'date'] },
    purchases: { name: '購買紀錄', fields: ['name', 'phone', 'email', 'lineUid', 'product', 'amount', 'date'] },
  };
  BK.FIELD = {
    name: ['姓名', /姓名|名字|稱呼|^name$|聯絡人|^客戶$|客戶姓名/i],
    phone: ['手機', /電話|手機|phone|mobile|tel/i],
    email: ['Email', /e-?mail|信箱|郵件/i],
    lineUid: ['LINE UID', /uid|user ?id|line ?id/i],
    source: ['來源', /來源|管道|source|utm/i],
    revenue: ['營業額', /營業額|營收|revenue/i],
    brand: ['品牌／公司', /品牌|公司|店名|company|brand/i],
    industry: ['產業', /產業|行業|industry/i],
    problem: ['卡關', /卡關|問題|困擾|遇到|pain/i],
    role: ['職位', /職位|身分|身份|職稱|負責人/],
    note: ['備註', /備註|note|memo|說明/i],
    date: ['日期時間', /時間戳記|日期|時間|date|time|建立/i],
    service: ['服務', /服務|項目|service|預約類型/i],
    staff: ['顧問', /顧問|老師|成交師|staff|負責/i],
    status: ['出席', /狀態|出席|status/i],
    result: ['成交結果', /結果|成交|result/i],
    product: ['商品', /商品|課程|品項|方案|product/i],
    amount: ['金額', /金額|價格|amount|price|費用|實付/i],
  };
  BK.guessMap = (headers, kind) => {
    const want = (BK.IMPORT[kind] || BK.IMPORT.leads).fields;
    const used = new Set();
    return headers.map((h) => {
      const f = want.find((k) => !used.has(k) && BK.FIELD[k][1].test(h));
      if (f) used.add(f);
      return f || '';
    });
  };
  BK.parseDate = (s, now) => {
    const t = String(s || '').trim();
    if (!t) return 0;
    let m = /(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})(?:[ T]+(上午|下午|AM|PM)?\s*(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?)?/i.exec(t);
    let y; let mo; let d; let h = 0; let mi = 0; let ap = '';
    if (m) { [, y, mo, d] = m.map(Number); h = Number(m[5] || 0); mi = Number(m[6] || 0); ap = m[4] || m[7] || ''; } else {
      m = /^(\d{1,2})[/.-](\d{1,2})(?:\s+(\d{1,2}):(\d{2}))?/.exec(t);
      if (!m) return 0;
      y = new Date(now).getFullYear(); mo = Number(m[1]); d = Number(m[2]); h = Number(m[3] || 0); mi = Number(m[4] || 0);
    }
    if (/下午|PM/i.test(ap) && h < 12) h += 12;
    if (/上午|AM/i.test(ap) && h === 12) h = 0;
    const out = new Date(y, mo - 1, d, h, mi).getTime();
    return Number.isFinite(out) && mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? out : 0;
  };
  BK.parseRevenue = (s) => {
    const t = String(s || '').replace(/,/g, '');
    if (!t.trim()) return '';
    const byName = BK.REVENUE.find((r) => r.name === t.trim());
    if (byName) return byName.id;
    if (/還沒|沒有|^0$|無/.test(t)) return 'r0';
    const nums = (t.match(/\d+(\.\d+)?/g) || []).map(Number);
    if (!nums.length) return '';
    let v = Math.max(...nums);
    if (/億/.test(t)) v *= 10000; else if (!/萬/.test(t) && v >= 10000) v /= 10000;
    if (v <= 100) return 'r1';
    if (v <= 1000) return 'r2';
    if (v <= 2000) return 'r3';
    return 'r4';
  };
  const statusOf = (s, at, now) => {
    if (/取消/.test(s)) return 'cancelled';
    if (/未到|沒來|未出席|缺席|no.?show/i.test(s)) return 'noshow';
    if (/出席|已到|完成|到了|done/i.test(s)) return 'attended';
    return at > now ? 'booked' : 'attended';
  };
  // rows：不含標題列；map：每一欄對到哪個欄位（''＝放進「其他欄位」）
  BK.importRows = (st, kind, headers, rows, map, now) => {
    const rep = {
      kind, created: 0, merged: 0, skipped: 0, byName: 0, rows: rows.length, notes: [],
    };
    const svcByText = (t) => st.settings.services.find((s) => t && (s.name.includes(t) || t.includes(s.name.slice(0, 3)) || (/eve|1 ?對 ?1|諮詢/i.test(t) && s.id === 'eve') || (/說明會/.test(t) && s.id === 'seminar') || (/陪跑/.test(t) && s.id === 'coach')));
    const staffByText = (t) => st.settings.staff.find((s) => t && (t.includes(s.name) || s.name.includes(t)));
    rows.slice(0, 2000).forEach((r, i) => {
      const x = { fields: {} };
      map.forEach((f, j) => {
        const v = clean(r[j], 500);
        if (!v) return;
        if (f) x[f] = v; else if (headers[j]) x.fields[clean(headers[j], 40)] = v;
      });
      if (!x.name && !x.phone && !x.email && !x.lineUid) { rep.skipped += 1; if (rep.notes.length < 5) rep.notes.push(`第 ${i + 2} 列沒有姓名和聯絡方式，略過`); return; }
      const at = BK.parseDate(x.date, now) || now;
      const p = BK.PROBLEMS.find((q) => x.problem && (q.name === x.problem || q.kw.test(x.problem)));
      const data = {
        name: x.name, phone: x.phone, email: x.email, lineUid: x.lineUid, source: x.source || '匯入', brand: x.brand, industry: x.industry, role: /負責人|老闆|創辦|CEO/i.test(x.role || '') ? '負責人' : x.role, note: x.note, revenue: BK.parseRevenue(x.revenue), problem: p ? p.id : '', problemText: p ? '' : x.problem,
      };
      let c = BK.findCustomer(st, data);
      if (!c && !BK.phone(x.phone) && !BK.email(x.email) && !x.lineUid && x.name) {
        const same = st.customers.filter((y) => y.name === x.name);
        if (same.length === 1) { [c] = same; rep.byName += 1; }
      }
      if (c) {
        fill(c, { ...data, at });
        rep.merged += 1;
      } else {
        ({ c } = BK.upsert(st, data, Math.min(at, now)));
        c.createdAt = Math.min(c.createdAt, at);
        rep.created += 1;
      }
      c.fields = { ...c.fields, ...x.fields };
      if (data.revenue) c.revenue = data.revenue;
      if (kind === 'leads') event(st, c, Math.min(at, now), 'import', `匯入名單（${c.source}）`);
      if (kind === 'forms') {
        const ans = Object.entries(x.fields).map(([k, v]) => `${k}：${v}`).slice(0, 8).join('｜');
        event(st, c, Math.min(at, now), 'form', `表單回覆（匯入）${ans ? `：${ans}` : ''}`);
      }
      if (kind === 'bookings') {
        const sv = svcByText(x.service) || BK.svc(st, 'eve');
        const s = staffByText(x.staff) || BK.hosts(st, sv.id)[0];
        const status = statusOf(x.status || '', at, now);
        const b = {
          id: nid(st, 'b'), code: newCode(st), customerId: c.id, serviceId: sv.id, staffId: s ? s.id : '', startAt: at, createdAt: now, status, result: '', imported: true,
        };
        if (status === 'attended') b.attendedAt = at;
        if (status === 'noshow' || status === 'cancelled') b.outcomeAt = at;
        if (/成交|已購|已買|won/i.test(x.result || '') && !/未成交|沒成交/.test(x.result)) { b.result = 'won'; b.outcomeAt = at; } else if (/未成交|沒成交|考慮|lost/i.test(x.result || '')) { b.result = 'lost'; b.reason = '其他'; b.outcomeAt = at; }
        st.bookings.push(b);
        event(st, c, at, status === 'noshow' ? 'noshow' : 'booked', `${status === 'noshow' ? '沒出席' : '預約'} ${sv.name}｜${BK.fmt(at)}（匯入）`, { bookingId: b.id });
        const rank = { booked: 'booked', noshow: 'noshow', attended: b.result === 'lost' ? 'nurture' : 'consulted' }[status];
        if (rank && c.stage !== 'won' && sv.id !== 'seminar') c.stage = rank;
        if (b.result === 'won') c.stage = 'won';
      }
      if (kind === 'purchases') {
        const prod = st.settings.products.find((q) => x.product && (q.name === x.product || x.product.includes(q.name))) || null;
        const amount = Math.round(Number(String(x.amount || '').replace(/[^\d.]/g, ''))) || (prod ? prod.price : 0);
        st.purchases.push({
          id: nid(st, 'p'), customerId: c.id, productId: prod ? prod.id : '', name: prod ? prod.name : clean(x.product, 40) || '未命名商品', amount, at, imported: true,
        });
        event(st, c, at, 'won', `購買 ${prod ? prod.name : x.product || '商品'}｜${BK.money(amount)}（匯入）`);
        c.stage = 'won';
      }
      c.lastAt = Math.max(c.lastAt || 0, Math.min(at, now));
    });
    if (rows.length > 2000) rep.notes.push('一次最多匯入 2,000 列，其餘請分批');
    return rep;
  };
  BK.SAMPLES = {
    leads: '姓名,手機,Email,來源,年營業額,品牌,產業,卡關,建立時間\n蘇郁婷,0955-555-101,yuting@example.com,IG 廣告,300萬,小日子甜點,烘焙,不會定價,2026/12/01\n高振宇,0955-555-102,,FB 廣告,1500萬,宇宙健身,健身房,想開第二間店,2026/12/03\n范書瑜,0955-555-103,shuyu@example.com,朋友介紹,還沒有,,,還在想要做什麼,2026/12/05',
    bookings: '姓名,手機,預約項目,預約時間,顧問,出席狀態,結果\n蘇郁婷,0955-555-101,EVE 1 對 1 創業諮詢,2026/12/08 14:00,COCO,已出席,未成交\n高振宇,0955-555-102,EVE 1 對 1 創業諮詢,2026/12/09 19:30,韋恩,已出席,成交\n范書瑜,0955-555-103,開課說明會,2026/12/10 19:30,KIM,未出席,',
    forms: '時間戳記,姓名,手機,品牌名稱,年營業額,目前最大的卡關,想解決的一件事,團隊人數\n2026/12/12 下午 3:21:08,高振宇,0955-555-102,宇宙健身,1500萬,第二間店找不到店長,建立店長培訓制度,12\n2026/12/12 下午 9:02:44,蘇郁婷,0955-555-101,小日子甜點,300萬,毛利太低,重新定價,2',
    purchases: '姓名,手機,商品,金額,付款日期\n高振宇,0955-555-102,創業大課,39800,2026/12/09',
  };

  /* ---------- 舊資料升級：之前存的資料打開時補上新欄位 ---------- */
  BK.migrate = (st) => {
    // 老闆是 KIM（之前誤植成 KING）
    const k = st.settings.staff.find((s) => s.id === 'king');
    if (k) {
      k.id = 'kim';
      if (k.name === 'KING') k.name = 'KIM';
      const fix = (o, f) => { if (o && o[f] === 'king') o[f] = 'kim'; };
      st.bookings.forEach((b) => fix(b, 'staffId'));
      st.messages.forEach((m) => fix(m, 'staffId'));
      st.purchases.forEach((p) => fix(p, 'by'));
      st.tasks.forEach((t) => { fix(t, 'doneBy'); t.title = String(t.title).replace(/KING/g, 'KIM'); });
      st.customers.forEach((c) => fix(c, 'owner'));
      st.rules.forEach((r) => { fix(r, 'staffId'); r.name = r.name.replace(/KING/g, 'KIM'); r.text = String(r.text).replace(/KING/g, 'KIM'); });
    }
    if ((st.rev || 1) < 2) {
      const r3 = st.rules.find((r) => r.id === 'r3');
      if (r3 && r3.confirm === undefined) { r3.confirm = true; if (!/確認出席/.test(r3.text)) r3.text += CONFIRM_LINE; }
      if (!st.rules.some((r) => r.id === 'r18')) st.rules.push({ ...RULES.find((r) => r.id === 'r18'), services: ['eve', 'advisor'] });
      if (!st.replies) st.replies = REPLIES.map((r) => ({ ...r }));
      st.rev = 2;
    }
    if (st.rev < 3) {
      if (!st.forms) st.forms = { book: BK.formDefaults('book'), pre: BK.formDefaults('pre') };
      st.rev = 3;
    }
    if (st.rev < 4) {
      const d = BK.defaults();
      if (!st.settings.routing) st.settings.routing = d.routing;
      if (!st.settings.privacy) st.settings.privacy = d.privacy;
      if (!st.audit) st.audit = [];
      st.rev = 4;
    }
    return st;
  };

  /* ---------- 名單分配：高意願名單自動派給成交師 ---------- */
  const lvl = (list, id) => list.findIndex((x) => x.id === id);
  // 照設定判斷是不是高意願名單，回傳原因（不是就回傳空陣列）
  BK.hotWhy = (st, c) => {
    const R = st.settings.routing;
    if (!R || !c) return [];
    const why = []; const checks = [];
    if (R.revenue) {
      const ok = !!c.revenue && lvl(BK.REVENUE, c.revenue) >= lvl(BK.REVENUE, R.revenue);
      checks.push(ok); if (ok) why.push(`年營業額 ${BK.revenueName(c.revenue)}`);
    }
    if (R.budget) {
      const ok = !!c.budget && c.budget !== 'bx' && lvl(BK.BUDGET, c.budget) >= lvl(BK.BUDGET, R.budget);
      checks.push(ok); if (ok) why.push(`願意投資 ${BK.budgetName(c.budget)}`);
    }
    if (!checks.length) return [];
    return (R.match === 'all' ? checks.every(Boolean) : checks.some(Boolean)) ? why : [];
  };
  const active = (st, id) => { const s = BK.staff(st, id); return s && s.active !== false ? s : null; };
  // 新預約、填問卷之後呼叫：高意願的派給成交師並開限時待辦；其他照設定分配
  BK.route = (st, c, now, bookingId) => {
    const R = st.settings.routing;
    if (!R || !R.on || !c || c.erased) return null;
    const why = BK.hotWhy(st, c);
    if (why.length && !c.hot) {
      // 有人手動指派過就尊重那個人，不然派給設定的成交師
      const s = (!c.ownerAuto && active(st, c.owner)) || active(st, R.to) || active(st, c.owner);
      if (!s) return null;
      if (c.owner !== s.id) { c.owner = s.id; c.ownerAuto = true; }
      c.hot = { at: now, why, to: s.id };
      const base = { customerId: c.id, bookingId: bookingId || '' };
      event(st, c, now, 'hot', `高意願名單（${why.join('、')}），派給 ${s.name}，${R.hours} 小時內聯絡`, base);
      task(st, {
        ...base, role: s.role, staffId: s.id, kind: 'hot', due: now + R.hours * HOUR, hours: R.hours, title: `高意願名單：${c.name}（${why.join('、')}），${R.hours} 小時內打電話或傳 LINE`,
      }, now);
      staffMsg(st, s.id, `高意願名單：${c.name}（${why.join('、')}）剛預約，請在 ${R.hours} 小時內聯絡。`, { ...base, kind: 'hot' }, now);
      const boss = st.settings.staff.find((x) => x.role === 'boss');
      if (R.boss && boss && boss.id !== s.id) staffMsg(st, boss.id, `新的高意願名單：${c.name}（${why.join('、')}），已派給 ${s.name}。`, { ...base, kind: 'hot' }, now);
      return { hot: true, to: s.id };
    }
    if (c.owner || R.rest !== 'round') return null;
    const list = (R.restTo || []).map((id) => active(st, id)).filter(Boolean);
    if (!list.length) return null;
    st.rr = (st.rr || 0) + 1;
    const s = list[(st.rr - 1) % list.length];
    c.owner = s.id; c.ownerAuto = true;
    event(st, c, now, 'assign', `自動分配：負責人 ${s.name}`);
    return { hot: false, to: s.id };
  };
  // 傳 LINE 或寫備註，就算聯絡過了
  function contacted(st, cId, staffId, now) {
    st.tasks.forEach((t) => {
      if (t.kind === 'hot' && !t.done && t.customerId === cId) { t.done = true; t.doneAt = now; t.doneBy = staffId || t.staffId; }
    });
  }
  function hotStats(st, from, now) {
    const ts = st.tasks.filter((t) => t.kind === 'hot' && t.at >= from);
    const done = ts.filter((t) => t.done);
    return {
      n: ts.length,
      done: done.length,
      avgMin: done.length ? Math.round(done.reduce((sum, t) => sum + (t.doneAt - t.at), 0) / done.length / MIN) : 0,
      late: ts.filter((t) => (t.done ? t.doneAt : now) > t.due).length,
    };
  }
  BK.saveRouting = (st, x) => {
    const ids = st.settings.staff.map((s) => s.id);
    const R = {
      on: !!x.on,
      revenue: BK.REVENUE.some((r) => r.id === x.revenue) ? x.revenue : '',
      budget: BK.BUDGET.some((r) => r.id === x.budget && r.id !== 'bx') ? x.budget : '',
      match: x.match === 'all' ? 'all' : 'any',
      to: ids.includes(x.to) ? x.to : oops('請選擇要派給誰'),
      hours: Math.round(Number(x.hours)),
      boss: !!x.boss,
      rest: x.rest === 'round' ? 'round' : 'host',
      restTo: [...new Set((x.restTo || []).filter((id) => ids.includes(id)))],
    };
    if (!(R.hours >= 1 && R.hours <= 72)) oops('聯絡時間請填 1 到 72 小時');
    if (R.on && !R.revenue && !R.budget) oops('至少要設一個條件：年營業額或投資意願');
    if (R.rest === 'round' && !R.restTo.length) oops('請勾選要輪流分配的人');
    st.settings.routing = R;
    return R;
  };

  /* ---------- 資安：操作紀錄、遮蔽、匯出權限、刪除個資 ---------- */
  BK.AUDIT = {
    view: '查看客戶資料', reveal: '看完整手機／Email', export: '匯出資料', import: '匯入資料', broadcast: '群發 LINE', erase: '刪除個資', perm: '改權限', restore: '還原備份',
  };
  const AUDIT_MAX = 5000;
  BK.log = (st, x, now) => {
    if (!st.audit) st.audit = [];
    if (!BK.AUDIT[x.act]) oops('不認得的操作');
    const e = {
      id: nid(st, 'a'), at: now, by: x.by || '', act: x.act, customerId: x.customerId || '', text: clean(x.text, 200), n: Number(x.n) || 0,
    };
    st.audit.push(e);
    if (st.audit.length > AUDIT_MAX) st.audit.splice(0, st.audit.length - AUDIT_MAX);
    return e;
  };
  // 同一個人 30 分鐘內重複打開同一位客戶，只記一次
  BK.logView = (st, by, cId, now) => {
    const last = (st.audit || []).slice(-200).reverse().find((a) => a.act === 'view' && a.by === by && a.customerId === cId);
    if (last && now - last.at < 30 * MIN) return null;
    return BK.log(st, { by, act: 'view', customerId: cId }, now);
  };
  BK.masked = (st, role) => role !== 'boss' && ((st.settings.privacy || {}).mask || []).includes(role);
  BK.canExport = (st, role) => role === 'boss' || ((st.settings.privacy || {}).export || []).includes(role);
  BK.savePrivacy = (st, x) => {
    const roles = ['closer', 'consultant', 'cs'];
    const burst = Math.round(Number(x.burst));
    if (!(burst >= 5 && burst <= 500)) oops('提醒門檻請填 5 到 500 位');
    st.settings.privacy = { mask: roles.filter((r) => (x.mask || []).includes(r)), export: roles.filter((r) => (x.export || []).includes(r)), burst };
    return st.settings.privacy;
  };
  // 異常：1 小時內看了很多位客戶、下班時間看或匯出客戶資料
  BK.ALERT = { night: [23, 7] };
  BK.alerts = (st, now, days = 7) => {
    const from = now - days * DAY; const out = [];
    const name = (id) => (BK.staff(st, id) || {}).name || id;
    const log = (st.audit || []).filter((a) => a.at >= from && a.at <= now);
    const people = [...new Set(log.map((a) => a.by))];
    people.forEach((by) => {
      const views = log.filter((a) => a.by === by && (a.act === 'view' || a.act === 'reveal')).sort((a, b) => a.at - b.at);
      for (let i = 0; i < views.length; i += 1) {
        const win = views.filter((a) => a.at >= views[i].at && a.at < views[i].at + HOUR);
        const n = new Set(win.map((a) => a.customerId)).size;
        if (n >= ((st.settings.privacy || {}).burst || 20)) {
          out.push({
            by, at: views[i].at, kind: 'burst', text: `${name(by)} 在 ${BK.fmt(views[i].at)} 起 1 小時內看了 ${n} 位客戶的資料`,
          });
          i = views.indexOf(win[win.length - 1]);
        }
      }
      const night = log.filter((a) => a.by === by && ['view', 'reveal', 'export'].includes(a.act) && (new Date(a.at).getHours() >= BK.ALERT.night[0] || new Date(a.at).getHours() < BK.ALERT.night[1]));
      const nights = {};
      night.forEach((a) => { const k = BK.dayKey(a.at - BK.ALERT.night[1] * HOUR); (nights[k] = nights[k] || []).push(a); });
      Object.values(nights).forEach((list) => out.push({
        by, at: list[0].at, kind: 'night', text: `${name(by)} 在下班時間（${BK.fmt(list[0].at)}）查看或匯出客戶資料 ${list.length} 次`,
      }));
    });
    return out.sort((a, b) => b.at - a.at);
  };
  // 刪除個資（個資法：當事人要求刪除）。成交金額、來源、階段留著給報表，能認出人的全部清掉
  BK.ERASE = ['客戶要求刪除', '重複的資料', '測試資料', '其他'];
  BK.erase = (st, cId, by, reason, now) => {
    const c = BK.cust(st, cId) || oops('找不到這位客戶');
    if (c.erased) oops('這位客戶的個資已經刪除了');
    const why = BK.ERASE.includes(reason) ? reason : oops('請選擇刪除原因');
    st.bookings.filter((b) => b.customerId === c.id).forEach((b) => {
      if (b.status === 'booked' && b.startAt > now) { b.status = 'cancelled'; b.outcomeAt = now; }
      delete b.intake; delete b.form; b.goal = ''; b.note = '';
    });
    st.messages = st.messages.filter((m) => !(m.customerId === c.id && m.status === 'queued'));
    st.messages.forEach((m) => { if (m.customerId === c.id) { m.text = '（已刪除）'; delete m.quick; } });
    st.meetings = st.meetings.filter((m) => m.customerId !== c.id);
    st.events.forEach((e) => { if (e.customerId === c.id) e.text = '（個資已刪除）'; });
    st.tasks.forEach((t) => {
      if (t.customerId !== c.id) return;
      if (!t.done) { t.done = true; t.doneAt = now; t.doneBy = by; }
      t.title = '（已刪除）'; t.text = '';
    });
    const keep = {
      id: c.id, createdAt: c.createdAt, lastAt: c.lastAt, stage: c.stage, source: c.source,
    };
    const no = st.customers.filter((x) => x.erased).length + 1;
    Object.keys(c).forEach((k) => { delete c[k]; });
    Object.assign(c, keep, {
      name: `已刪除的客戶 #${no}`, phone: '', email: '', lineUid: '', tags: [], fields: {}, blocked: true, erased: { at: now, by, reason: why },
    });
    BK.log(st, {
      by, act: 'erase', customerId: c.id, text: `原因：${why}`,
    }, now);
    return c;
  };

  /* ---------- 給工程師的資料檢查 ---------- */
  BK.validate = (st) => !!(st && st.v === 1 && Array.isArray(st.customers) && Array.isArray(st.bookings) && Array.isArray(st.rules) && st.settings);

  root.BK = BK;
  if (typeof module !== 'undefined' && module.exports) module.exports = BK;
}(typeof globalThis !== 'undefined' ? globalThis : this));
