/* 試用版的範例資料：用真的規則把「過去一個月」跑一遍（預約、加 LINE、出席、成交、自動訊息都是規則產生的），
 * 所以每一則自動 LINE、每一件待辦都對得上。人名、品牌、電話（0912-555-xxx）都是虛構的。 */
(function (root) {
  const { BK } = root;
  const { HOUR, DAY, MIN } = BK;

  const PEOPLE = [
    // 姓名, 來源, 品牌, 產業, 卡關, 營業額, 身分
    ['林子翔', 'IG 廣告', '子翔咖啡', '咖啡廳', 'growth', 'r2', '負責人'],
    ['陳怡君', 'FB 廣告', '怡君美甲', '美甲工作室', 'customers', 'r1', '負責人'],
    ['黃柏翰', '朋友介紹', '翰林補習班', '補習班', 'team', 'r3', '負責人'],
    ['張雅婷', '說明會', '雅婷皮拉提斯', '皮拉提斯教室', 'price', 'r2', '負責人'],
    ['王志明', 'FB 廣告', '明記燒肉', '餐飲', 'funding', 'r4', '負責人'],
    ['李佩珊', 'IG 廣告', '珊珊花藝', '花店', 'start', 'r0', ''],
    ['吳承恩', '官網', '承恩室內設計', '室內設計', 'customers', 'r2', '負責人'],
    ['劉家豪', 'FB 廣告', '豪哥手搖', '手搖飲', 'growth', 'r3', '負責人'],
    ['蔡依潔', '朋友介紹', '依潔寵物美容', '寵物美容', 'price', 'r1', '負責人'],
    ['鄭宇辰', 'IG 廣告', '宇辰電商', '電商服飾', 'customers', 'r2', '行銷主管'],
    ['許書豪', '說明會', '書豪健身', '健身房', 'team', 'r2', '負責人'],
    ['周佳穎', 'IG 廣告', '佳穎烘焙', '烘焙坊', 'price', 'r1', '負責人'],
    ['謝明哲', 'FB 廣告', '明哲牙材', '醫療器材通路', 'growth', 'r4', '負責人'],
    ['楊淑芬', 'LINE 官方帳號', '淑芬手作', '手作課程', 'start', 'r0', ''],
    ['郭品妤', 'IG 廣告', '品妤瑜珈', '瑜珈教室', 'customers', 'r1', '負責人'],
    ['洪建宏', '朋友介紹', '宏達水電', '水電工程', 'team', 'r3', '負責人'],
    ['曾若瑜', 'FB 廣告', '若瑜選品', '選物店', 'growth', 'r2', '負責人'],
    ['邱俊傑', '官網', '俊傑汽車美容', '汽車美容', 'funding', 'r2', '負責人'],
    ['賴怡安', 'IG 廣告', '怡安甜點', '甜點', 'price', 'r1', ''],
    ['蕭志偉', '說明會', '志偉物流', '物流', 'growth', 'r4', '負責人'],
    ['羅芷晴', 'FB 廣告', '', '', 'start', 'r0', ''],
    ['簡宏文', 'FB 廣告', '宏文早午餐', '早午餐', 'customers', 'r1', ''],
    ['葉思妤', 'LINE 官方帳號', '思妤婚紗', '婚紗攝影', 'customers', 'r2', '負責人'],
    ['潘冠廷', '朋友介紹', '冠廷科技', '軟體', 'funding', 'r3', '負責人'],
  ];

  const TALK = {
    林子翔: 'COCO：子翔你好，今天我們先聊聊你咖啡廳現在的狀況。\n客戶：目前一間店，一個月營收大概 45 萬，扣掉成本其實沒剩多少。\n客戶：最大的問題是平日下午客人太少，假日又忙不過來。\n客戶：我有想過開第二間，但現在連第一間都還沒穩。\nCOCO：如果這個狀況半年後還是一樣，你覺得會怎樣？\n客戶：應該會很累，可能會考慮收掉外帶那條線。\n客戶：課程我有興趣，但四萬塊對我現在來說有點貴，我要再想想。\nCOCO：了解，下週我先幫你整理平日下午的做法，我們再約一次。',
    謝明哲: 'COCO：明哲哥你好，先說說你現在的狀況。\n客戶：我們做牙材通路，一年營業額大概 3000 萬，團隊 15 個人。\n客戶：現在的問題是業務都靠我一個人在跑，團隊沒辦法自己成交。\n客戶：我想建立一套業務流程，讓新人三個月就能上手。\nCOCO：三個月後你最希望看到什麼？\n客戶：至少兩個業務可以自己開發新診所。\n客戶：我想報名，顧問陪跑可以怎麼付款？刷卡可以分期嗎？\n客戶：我回去跟股東說一下，這週五前回覆你。',
    吳承恩: 'COCO：承恩你好，你現在接案主要從哪裡來？\n客戶：九成都是舊客介紹，所以每個月案量很不穩定。\n客戶：我不知道怎麼經營 IG，發了半年都沒有詢問。\n客戶：課程內容很符合，但我要跟合夥人討論一下預算。\nCOCO：要不要約一個三方的時間，我直接跟你們兩位說明？\n客戶：好，我回去問他下週哪天可以。',
    王志明: '韋恩：志明哥，明記現在兩間店的狀況怎麼樣？\n客戶：兩間店一個月加起來大概 280 萬，有人來談加盟但我不知道怎麼開條件。\n客戶：我擔心加盟主做壞了會傷到品牌。\n韋恩：所以你要的是一套能複製、又管得住品質的加盟制度。\n客戶：對，我想馬上開始，顧問陪跑三個月可以從下週開始嗎？\n客戶：今天就刷卡。',
  };

  const FORMS = {
    黃柏翰: {
      brand: '翰林補習班', phase: '經營 3 年以上', revenue: '1000–2000 萬', team: '18', pain: '三個分校的班主任做法都不一樣，品質不穩', goal: '做出一份三個分校都能用的班主任 SOP', link: 'https://example.com/hanlin',
    },
    劉家豪: {
      brand: '豪哥手搖', phase: '經營 1–3 年', revenue: '1000–2000 萬', team: '9', pain: '新品推出後回購率很低', goal: '設計會員回購機制', link: '',
    },
    許書豪: {
      brand: '書豪健身', phase: '經營 1–3 年', revenue: '100–1000 萬', team: '6', pain: '教練流動率高，每次離職就帶走學員', goal: '想知道怎麼留住教練', link: 'https://instagram.com/example',
    },
    曾若瑜: {
      brand: '若瑜選品', phase: '剛開始（1 年內）', revenue: '100–1000 萬', team: '2', pain: '客單價太低，賣再多都很累', goal: '找出可以拉高客單的商品組合', link: '',
    },
  };

  function seed(realNow) {
    const st = BK.blank(realNow - 40 * DAY);
    st.settings.hours.days = [0, 1, 2, 3, 4, 5, 6]; // 試用版每天都開放，範例資料不會因為今天是週日而對不上
    const today = BK.dayStart(realNow);
    const day = (n, hhmm) => BK.at(today + n * DAY + 2 * HOUR, hhmm);
    const people = {};
    const jobs = [];
    const errors = [];
    root.BKDemo.errors = errors;
    const at = (t, fn) => jobs.push([t, fn]);
    let uidN = 0;
    const uid = () => { uidN += 1; return `U${(0x5a3f00 + uidN * 7919).toString(16)}demo${String(uidN).padStart(2, '0')}`; };
    const P = (name) => {
      const p = PEOPLE.find((x) => x[0] === name);
      const i = PEOPLE.indexOf(p);
      return {
        name, source: p[1], brand: p[2], industry: p[3], problem: p[4], revenue: p[5], role: p[6], phone: `0912-555-${String(i + 1).padStart(3, '0')}`,
      };
    };
    // 找最近的說明會場次（週三 19:30、週六 14:00）
    const seminar = (n) => {
      for (let k = 0; k < 7; k += 1) {
        const d = new Date(today + (n + k) * DAY + 2 * HOUR);
        const hit = st.settings.hours.seminar.find(([w]) => w === d.getDay());
        if (hit) return BK.at(d.getTime(), hit[1]);
      }
      return day(n, '19:30');
    };
    const deliver = () => st.messages.forEach((m) => { if (m.status === 'queued') m.status = 'sent'; });
    // 客戶在 LINE 傳訊息（先把到這個時間該送的提醒送完）
    const say = (name, when, text) => at(when, (now) => { BK.tick(st, now); deliver(); const c = people[name]; if (c && c.lineUid) BK.receive(st, c.lineUid, text, '', now); });
    // 預約問卷：照每個人的資料填（營業額越高，願意投資的越多）
    const CHANNEL = {
      customers: ['朋友介紹'], growth: ['朋友介紹', 'IG／FB'], price: ['IG／FB', '實體店面'], team: ['朋友介紹', 'Google 搜尋'], funding: ['實體店面', 'Google 搜尋'], start: ['還沒有客人'],
    };
    const GOAL = {
      customers: '想知道怎麼穩定接到新客人', growth: '營收卡在同一個數字，想找出下一步', price: '想把價格調到合理、利潤拉高', team: '想讓團隊不用我盯也能運作', funding: '想評估展店和加盟', start: '想知道第一步該做什麼',
    };
    const intakeFor = (p) => ({
      revenue: BK.revenueName(p.revenue),
      role: ['負責人', '合夥人', '員工', '還沒創業'].includes(p.role) ? p.role : (p.role ? '員工' : '還沒創業'),
      industry: p.industry,
      channel: CHANNEL[p.problem] || [],
      budget: { r0: '5 萬以下', r1: '5–15 萬', r2: p.problem === 'price' ? '還不確定' : '15–50 萬', r3: '50 萬以上', r4: '50 萬以上' }[p.revenue],
      goal: GOAL[p.problem] || '',
    });
    const book = (name, serviceId, staffId, startAt, createdAt, extra = {}) => {
      at(createdAt, (now) => {
        const p0 = P(name);
        const x = {
          ...p0, serviceId, staffId, startAt, intake: intakeFor(p0), ...extra,
        };
        let r;
        try { r = BK.book(st, x, now); } catch (e) { errors.push(`${name}：${e.message}`); return; }
        people[name] = r.c;
        people[`${name}:${serviceId}:${startAt}`] = r.b;
        // 預約完 4 分鐘，在 LINE 傳預約碼完成綁定（已經綁過的人不用再傳）
        if (extra.line !== false && !r.c.lineUid) BK.receive(st, uid(), `你好，我的預約碼是 ${r.b.code}`, name, now + 4 * MIN);
      });
      // 高意願名單：COCO 通常 20–60 分鐘內打電話（extra.call 可以改時間，false 就是還沒聯絡）
      if (extra.call !== false) {
        at(createdAt + (extra.call || 20 + (name.charCodeAt(0) % 5) * 10) * MIN, (now) => {
          const c = people[name];
          const t = c && st.tasks.find((x) => x.kind === 'hot' && !x.done && x.customerId === c.id);
          if (t) BK.note(st, c.id, '已打電話：確認預約時間和想談的重點', t.staffId, now);
        });
      }
      // 大部分人收到前一天提醒後會按「確認出席」；沒出席的人通常沒按
      if ((serviceId === 'eve' || serviceId === 'advisor') && extra.confirm !== false) say(name, startAt - DAY + 25 * MIN, '確認出席');
    };
    const bk = (name, serviceId, startAt) => people[`${name}:${serviceId}:${startAt}`];
    const done = (name, serviceId, startAt, fn) => at(startAt + 70 * MIN, (now) => { const b = bk(name, serviceId, startAt); if (b) fn(b, now); });

    // —— 已成交：黃柏翰（韋恩）、張雅婷（說明會 → COCO）、劉家豪（COCO）、王志明（韋恩，付費顧問）
    const s1 = seminar(-16);
    book('張雅婷', 'seminar', 'kim', s1, s1 - 4 * DAY);
    book('許書豪', 'seminar', 'kim', s1, s1 - 3 * DAY);
    book('蕭志偉', 'seminar', 'kim', s1, s1 - 2 * DAY);
    book('楊淑芬', 'seminar', 'kim', s1, s1 - 2 * DAY, { line: true });
    ['張雅婷', '許書豪', '蕭志偉'].forEach((n) => done(n, 'seminar', s1, (b, now) => BK.attend(st, b.id, now)));
    done('楊淑芬', 'seminar', s1, (b, now) => BK.noshow(st, b.id, now));

    const e1 = day(-13, '14:00');
    book('黃柏翰', 'eve', 'wayne', e1, e1 - 3 * DAY);
    done('黃柏翰', 'eve', e1, (b, now) => BK.outcome(st, b.id, { result: 'won', productId: 'course' }, now));
    const e2 = day(-11, '19:30');
    book('張雅婷', 'eve', 'coco', e2, e2 - 2 * DAY);
    done('張雅婷', 'eve', e2, (b, now) => BK.outcome(st, b.id, { result: 'won', productId: 'course' }, now));
    const e3 = day(-9, '15:30');
    book('劉家豪', 'eve', 'coco', e3, e3 - 4 * DAY);
    done('劉家豪', 'eve', e3, (b, now) => BK.outcome(st, b.id, { result: 'won', productId: 'course', amount: 35800 }, now));
    const e4 = day(-6, '11:30');
    book('王志明', 'advisor', 'wayne', e4, e4 - 5 * DAY);
    done('王志明', 'advisor', e4, (b, now) => { BK.addMeeting(st, { bookingId: b.id, text: TALK.王志明, source: 'Google Meet' }, now); BK.outcome(st, b.id, { result: 'won', productId: 'advisor3' }, now); });

    // 陪跑（第 3 組）：今天 19:30，KIM 帶。張雅婷沒填表單 → 前 3 天自動提醒、前 1 天交給客服
    const c1 = day(0, '19:30');
    book('黃柏翰', 'coach', 'kim', c1, day(-10, '10:00'), { group: '第 3 組' });
    book('張雅婷', 'coach', 'kim', c1, day(-8, '21:00'), { group: '第 3 組' });
    book('劉家豪', 'coach', 'kim', c1, day(-7, '20:00'), { group: '第 3 組' });
    at(day(-6, '22:00'), (now) => { const b = bk('黃柏翰', 'coach', c1); if (b) BK.submitForm(st, b.code, FORMS.黃柏翰, now); });
    at(day(-2, '13:00'), (now) => { const b = bk('劉家豪', 'coach', c1); if (b) BK.submitForm(st, b.code, FORMS.劉家豪, now); });

    // —— 諮詢完還沒成交：林子翔（價格）、吳承恩（要跟合夥人討論）→ 培育中；蔡依潔、謝明哲 → 待決定
    const e5 = day(-5, '19:30');
    book('吳承恩', 'eve', 'coco', e5, e5 - 2 * DAY);
    done('吳承恩', 'eve', e5, (b, now) => { BK.addMeeting(st, { bookingId: b.id, text: TALK.吳承恩, source: 'Zoom' }, now); BK.outcome(st, b.id, { result: 'lost', reason: '要跟合夥人或家人討論' }, now); });
    say('吳承恩', day(-3, '21:40'), '謝謝整理！我跟合夥人討論完再跟你說');
    at(day(-3, '22:05'), (now) => { const c = people.吳承恩; if (c) { BK.readAll(st, c.id); BK.sendLine(st, c.id, '好的！討論完隨時跟我說，也可以約三方時間，我直接跟你們兩位說明。', 'coco', now); } });
    const e6 = day(-3, '14:00');
    book('林子翔', 'eve', 'coco', e6, e6 - 2 * DAY);
    done('林子翔', 'eve', e6, (b, now) => { BK.addMeeting(st, { bookingId: b.id, text: TALK.林子翔, source: '錄音筆' }, now); BK.outcome(st, b.id, { result: 'lost', reason: '價格' }, now); });
    const e7 = day(-2, '15:30');
    book('蔡依潔', 'eve', 'wayne', e7, e7 - 3 * DAY);
    done('蔡依潔', 'eve', e7, (b, now) => BK.outcome(st, b.id, { result: 'thinking', note: '想先算一下這個月的現金流' }, now));
    const e8 = day(-1, '14:00');
    book('謝明哲', 'eve', 'coco', e8, e8 - 2 * DAY);
    done('謝明哲', 'eve', e8, (b, now) => { BK.addMeeting(st, { bookingId: b.id, text: TALK.謝明哲, source: 'Google Meet' }, now); BK.outcome(st, b.id, { result: 'thinking', note: '週五前跟股東確認' }, now); });

    // —— 約了沒來：陳怡君、鄭宇辰
    const e9 = day(-4, '11:30');
    book('陳怡君', 'eve', 'coco', e9, e9 - 2 * DAY, { confirm: false });
    done('陳怡君', 'eve', e9, (b, now) => BK.noshow(st, b.id, now));
    const e10 = day(-1, '19:30');
    book('鄭宇辰', 'eve', 'wayne', e10, e10 - DAY, { confirm: false, call: 190 });
    done('鄭宇辰', 'eve', e10, (b, now) => BK.noshow(st, b.id, now));
    say('鄭宇辰', day(-1, '21:30'), '抱歉剛剛臨時加班沒上線，可以再約一次嗎？');

    // —— 今天：許書豪 14:00（COCO，表單已填）、周佳穎 15:30（韋恩，表單沒填）、洪建宏 19:30（COCO，沒有 LINE）
    book('許書豪', 'eve', 'coco', day(0, '14:00'), day(-2, '20:10'));
    at(day(-1, '09:30'), (now) => { const b = bk('許書豪', 'eve', day(0, '14:00')); if (b) BK.submitForm(st, b.code, FORMS.許書豪, now); });
    book('周佳穎', 'eve', 'wayne', day(0, '15:30'), day(-1, '12:20'), { confirm: false });
    book('洪建宏', 'eve', 'coco', day(0, '19:30'), day(-1, '16:45'), { line: false, email: 'hong@example.com' });

    // —— 接下來幾天
    book('曾若瑜', 'eve', 'coco', day(1, '11:30'), day(-1, '22:15'), { quiz: [2, 2, 1, 1, 1], call: false });
    at(day(0, '08:10'), (now) => { const b = bk('曾若瑜', 'eve', day(1, '11:30')); if (b && now < realNow) BK.submitForm(st, b.code, FORMS.曾若瑜, now); });
    book('邱俊傑', 'eve', 'wayne', day(1, '14:00'), day(-1, '07:40'), { quiz: [3, 3, 2, 2, 2] });
    // 蕭志偉先約明天，晚上自己點 LINE 裡的連結改到後天
    book('蕭志偉', 'eve', 'wayne', day(1, '15:30'), day(-1, '10:05'));
    at(day(-1, '21:15'), (now) => { const b = bk('蕭志偉', 'eve', day(1, '15:30')); if (b) BK.selfReschedule(st, b.code, day(2, '10:00'), now); });
    const s2 = seminar(2);
    book('李佩珊', 'seminar', 'kim', s2, day(-2, '23:10'));
    book('楊淑芬', 'seminar', 'kim', s2, day(-1, '11:00'));

    // —— 說明會出席過、還沒約：郭品妤；只加了 LINE：賴怡安、葉思妤、潘冠廷；廣告名單還沒加 LINE：羅芷晴、簡宏文
    const s0 = seminar(-9);
    book('郭品妤', 'seminar', 'kim', s0, s0 - 3 * DAY);
    done('郭品妤', 'seminar', s0, (b, now) => BK.attend(st, b.id, now));
    [['賴怡安', -12], ['葉思妤', -6], ['潘冠廷', -2]].forEach(([n, d]) => at(day(d, '21:00'), (now) => {
      const c = BK.follow(st, uid(), n, now);
      const p = P(n);
      Object.assign(c, {
        name: n, source: p.source, brand: p.brand, industry: p.industry, problem: p.problem, revenue: p.revenue, role: p.role, phone: BK.phone(p.phone),
      });
      people[n] = c;
    }));
    say('葉思妤', day(-1, '22:40'), '請問說明會要收費嗎？可以帶合夥人一起去嗎？');
    say('潘冠廷', day(-1, '23:05'), 'EVE 1 對 1 是線上還是實體？大概要準備什麼？');
    [['羅芷晴', -8], ['簡宏文', -1]].forEach(([n, d]) => at(day(d, '13:00'), (now) => {
      const p = P(n);
      const { c } = BK.upsert(st, { ...p, phone: p.phone }, now);
      people[n] = c;
    }));
    at(day(-1, '17:00'), (now) => BK.addTask(st, { title: '整理本週說明會的報名名單給 KIM', role: 'cs' }, now));

    // 照時間順序跑：每小時跑一次自動化，模擬一個月
    jobs.sort((a, b) => a[0] - b[0]);
    let t = jobs.length ? Math.min(jobs[0][0], realNow) - HOUR : realNow;
    const step = (to) => {
      while (t + HOUR <= to) { t += HOUR; BK.tick(st, t); deliver(); }
    };
    jobs.forEach(([when, fn]) => {
      if (when > realNow) return;
      step(when);
      t = Math.max(t, when);
      fn(when);
      BK.tick(st, when); deliver();
    });
    step(realNow);
    BK.tick(st, realNow); deliver();
    // 教練、客服的未完成待辦，留一件打勾的示範
    // 一天以前的待辦，客服都處理完了
    st.tasks.forEach((x) => { if (x.at < realNow - DAY && x.kind && x.kind !== 'hot') { x.done = true; x.doneAt = x.at + 2 * HOUR; x.doneBy = 'mei'; } });
    auditLog(st, realNow, day);
    st.demo = true;
    return st;
  }

  // 資安：過去一週的操作紀錄（上班時間看客戶資料、匯出、匯入、群發；還有一次深夜大量查看，示範異常提醒）
  function auditLog(st, realNow, day) {
    const list = st.customers.filter((c) => !c.erased);
    const rows = [];
    const add = (at, x) => { if (at < realNow) rows.push([at, x]); };
    // 一筆測試資料建好又刪掉
    const tc = BK.upsert(st, { name: '測試帳號', phone: '0900-000-111', source: '其他' }, day(-6, '10:00')).c;
    BK.erase(st, tc.id, 'kim', '測試資料', day(-6, '10:30'));
    const who = { kim: 3, coco: 7, wayne: 5, mei: 9 };
    for (let d = -6; d <= 0; d += 1) {
      Object.entries(who).forEach(([by, n], k) => {
        for (let j = 0; j < n; j += 1) {
          const c = list[(j * 5 + k * 3 + (d + 7) * 7) % list.length];
          add(day(d, '10:00') + (k * 11 + j * 41) * MIN, { by, act: 'view', customerId: c.id });
        }
      });
    }
    add(day(-4, '15:12'), { by: 'wayne', act: 'reveal', customerId: list[3].id, text: '手機' });
    add(day(-1, '11:05'), { by: 'wayne', act: 'reveal', customerId: list[8].id, text: '手機' });
    add(day(-5, '11:20'), { by: 'mei', act: 'import', text: '名單 12 列（新增 9、合併 3）', n: 12 });
    add(day(-3, '10:20'), { by: 'kim', act: 'export', text: '完整備份' });
    add(day(-2, '20:05'), { by: 'coco', act: 'broadcast', text: '說明會邀請：諮詢完沒成交', n: 4 });
    add(day(-1, '18:10'), { by: 'kim', act: 'export', text: '預約問卷回覆 24 份', n: 24 });
    // 前天深夜，小美 45 分鐘內打開 22 位客戶
    for (let j = 0; j < Math.min(22, list.length); j += 1) add(day(-2, '23:05') + j * 2 * MIN, { by: 'mei', act: 'view', customerId: list[j].id });
    rows.sort((a, b) => a[0] - b[0]).forEach(([at, x]) => (x.act === 'view' ? BK.logView(st, x.by, x.customerId, at) : BK.log(st, x, at)));
  }

  root.BKDemo = { seed };
}(typeof globalThis !== 'undefined' ? globalThis : this));
