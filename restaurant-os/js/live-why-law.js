/* 數字說明：法規與申報（live-law.js）、工資清冊。
   從 live-why.js 拆出來，用同一套 L.whyDef 登記、L.whyKit 的小工具；要在 live-why.js 之後載入。 */
(function (root) {
  const OS = root.OS;
  const L = OS.live;
  const { def, ref, clean, name, hm, money } = L.whyKit;

  /* ---------- 法規與申報（live-law.js） ---------- */
  const LVL = { ok: '符合', warn: '要注意', bad: '要處理', todo: '還沒登記', info: '知道就好', na: '不適用' };
  L.LAW_LVL = LVL;
  const viewName = (v) => (OS.lv && OS.lv.NAME && OS.lv.NAME[v]) || '那一頁';
  const profTxt = (p) => `${(L.KINDS[p.kind] || L.KINDS.other).n}・${p.area ? `${p.area} 平方公尺` : '面積未填'}・${p.seats ? `${p.seats} 座` : '座位未填'}・${p.inv === 'small' ? '小規模營業人（免用統一發票）' : '統一發票'}・${p.reg === 'co' ? '公司' : '行號'}・${L.CITY[p.city] || '縣市未選'}`;
  L.lawProfTxt = profTxt;
  def('law', 1, (st, D, a) => {
    const x = L.lawOf(a);
    if (!x || (!D.mgr && x.ag !== 0)) return null;
    const r = D.mgr ? L.lawStatus(st, D).rows.find((y) => y.id === a) : null;
    if (D.mgr && !r) return null;
    const d = D.mgr ? L.lawDoneOf(st, a) : null;
    const R = r && r.cal && L.calRtOf ? L.calRtOf(r.cal) : null;
    return clean({
      title: x.t,
      value: r ? `${LVL[r.lvl]}${r.v ? `：${r.v}` : ''}` : x.law,
      calc: [`主管機關：${L.LAW_AG[x.ag]}`, `法源：${x.law}`,
        r && r.lvl === 'na' ? `這家店不適用：${r.v}（店家資料：${profTxt(L.lawProf(st))}）` : '',
        R ? `行事曆固定事項「${R.t}」：下一次 ${r.due ? L.dayLabel(r.due) : '—'}` : '',
        x.doc && D.mgr && r.lvl !== 'na' ? (d ? `${L.dayLabel(d.date)} ${name(st, d.by)}登記完成${d.exp ? `，${d.exp} 到期` : ''}${d.note ? `：${d.note}` : ''}` : '系統查不到的事：做完後按「登記完成」，有到期日的到期前 30 天提醒') : '',
        x.chk && D.mgr && r.lvl !== 'na' ? '系統照店裡的資料自動檢查' : '',
        ...(x.how || []).map((h, i) => `做法 ${i + 1}：${h}`)],
      from: [],
      to: D.mgr ? [ref('lawSum', '', '法規總覽', '')] : [],
      why: [x.why, D.mgr ? '' : '這是店家要遵守的勞動法規；有問題可以問店長，或打 1955 勞工諮詢申訴專線。'],
      todo: D.mgr ? [x.doc && r.lvl !== 'na' ? { text: d ? '更新登記' : '登記完成', act: 'lawDoneOpen', id: x.id, rank: 2 } : null,
        x.go && x.go !== 'law' ? { text: `到${viewName(x.go)}`, view: x.go } : null].filter(Boolean) : [],
    });
  });
  def('lawSum', 2, (st, D, a) => {
    const S = L.lawStatus(st, D);
    const k = LVL[a] ? a : '';
    const xs = k ? S.rows.filter((r) => r.lvl === k) : S.rows.filter((r) => ['bad', 'warn', 'todo'].includes(r.lvl));
    return clean({
      title: k ? `法規：${LVL[k]}` : '法規總覽',
      value: k ? `${xs.length} 項` : `${S.rows.length - S.na} 項適用，${S.bad + S.warn + S.todo} 項要處理或注意`,
      calc: [`整理了 ${L.LAW_AG.length} 個機關、${S.rows.length} 項規定：要處理 ${S.bad}、要注意 ${S.warn}、還沒登記 ${S.todo}、符合 ${S.ok}、知道就好 ${S.info}、不適用 ${S.na}`,
        `適不適用看店家資料：${profTxt(S.p)}；員工 ${S.n} 人（不含老闆）`,
        ...xs.slice(0, 12).map((r) => `${LVL[r.lvl]}｜${r.t}${r.v ? `：${r.v}` : ''}`),
        xs.length > 12 ? `還有 ${xs.length - 12} 項，在法規頁看` : ''],
      from: xs.slice(0, 8).map((r) => ref('law', r.id, r.t, LVL[r.lvl])),
      to: [],
      why: ['每一項用三種方式判斷：系統照店裡資料自動檢查（打卡、班表、員工資料、溫度紀錄）、行事曆的法定期限上一次有沒有打勾、系統查不到的事有沒有「登記完成」（到期前 30 天提醒）。',
        '這裡整理的是一般小餐廳常見的規定，實際以主管機關最新公告和各縣市自治條例為準；有疑問請問記帳士、勞工局、衛生局、消防局。'],
      todo: [{ text: '到法規頁', view: 'law' }],
    });
  });
  // 工資：關帳後用存下來的那份；還沒關帳照打卡算（只有店長、老闆看得到還沒關帳的）
  L.payRowOf = (st, D, ym, sid) => {
    const arc = st.payArc && st.payArc[ym];
    const r = arc && (arc.rows || []).find((x) => x.sid === sid);
    if (r) return { ...r, closed: true, at: arc.at };
    return D.mgr && L.payCalc ? L.payCalc(st, sid, ym) : null;
  };
  const hh = (x) => Math.round((x || 0) * 100) / 100;
  const payHow = (r, k) => {
    const m = r.monthly;
    if (k === 'base') return m ? '：月薪（月中到職、離職照在職天數 ÷ 30）' : `：${hh(r.hours - r.rest1 - r.rest2 - r.rest3)} 小時 × ${money(r.rate)}（休息日的時數另外算）`;
    if (k === 'otPay') return `：每次加班的前 2 小時，共 ${hh(r.ot1)} 小時 × ${money(r.rate)} × ${m ? '4/3' : '1/3'}${r.ot2 ? `；第 3 小時起，共 ${hh(r.ot2)} 小時 × ${m ? '5/3' : '2/3'}` : ''}${m ? '' : '（工時的工資已在本薪）'}`;
    if (k === 'restPay') return `：每個休息日的前 2 小時，共 ${hh(r.rest1)} 小時 × 4/3${r.rest2 ? ` ＋ 第 3–8 小時，共 ${hh(r.rest2)} 小時 × 5/3` : ''}${r.rest3 ? ` ＋ 第 9 小時起，共 ${hh(r.rest3)} 小時 × 8/3` : ''}，× 每小時 ${money(r.rate)}`;
    if (k === 'holPay') return `：國定假日上班 ${hh(r.holH)} 小時 × ${money(r.rate)}（多給一倍）`;
    if (k === 'offPay') return `：例假上班 ${hh(r.offH)} 小時 × ${money(r.rate)}（多給一倍，只有天災、事變、突發事件才可以）`;
    if (k === 'lvPay') return `：有薪假 ${hh(r.lvH)} 小時`;
    if (k === 'lvDed') return `：請假 ${hh(r.lvH)} 小時中不給工資或給半薪的部分`;
    if (k === 'dli') return '：勞保普通事故保險費，員工負擔 20%';
    if (k === 'dei') return '：就業保險費，員工負擔 20%';
    if (k === 'dnhi') return `：健保費，員工負擔 30%${r.dep ? ` × （本人＋眷屬 ${r.dep} 人）` : ''}`;
    if (k === 'dpen') return `：勞退自願提繳 ${r.pen6}%（可以從個人所得扣除）`;
    if (k === 'dnhi2') return `：沒有在店裡加健保，單次給付達最低工資扣 ${L.NHI2 * 100}%`;
    if (k === 'tax') return '：薪資所得扣繳';
    return '';
  };
  def('payRow', 1, (st, D, a) => {
    const [ym, sid] = String(a).split('|');
    if (!D.mgr && sid !== D.me.id) return null;
    const r = L.payRowOf(st, D, ym, sid);
    if (!r) return null;
    return clean({
      title: `${r.name} ${+ym.slice(5)} 月工資明細`,
      value: `實發 ${money(r.net)}`,
      calc: [r.monthly ? `月薪 ${money(r.salary)}；每小時工資 ＝ 月薪 ÷ 240 ＝ ${money(r.rate)}` : `時薪 ${money(r.rate)}`,
        `出勤 ${r.days} 天、${hh(r.hours)} 小時（照打卡扣休息；標「沒休到」的那天休息時間也算工時）`,
        ...L.PAY_ITEMS.filter(([k]) => r[k]).map(([k, n]) => `${n} ${money(r[k])}${payHow(r, k)}`),
        `應發合計 ${money(r.gross)}`,
        ...L.PAY_DED.filter(([k]) => r[k]).map(([k, n]) => `− ${n} ${money(r[k])}${payHow(r, k)}`),
        `扣除合計 ${money(r.ded)} → 實發 ${money(r.net)}`,
        r.taxNote || '',
        r.closed ? `${L.dayLabel(r.at)} 關帳：工資清冊保存 5 年` : '還沒關帳：照目前的打卡算；關帳後才發薪資單給本人'],
      from: [],
      to: D.mgr ? [ref('payTotal', ym, `${+ym.slice(5)} 月工資清冊`, '')] : [],
      why: ['工資清冊要記每個人每月工資的各項金額和總額，保存 5 年；發薪時要給工資明細：總額、各項目、扣了什麼、實發多少（勞基法第 23 條、施行細則第 14-1 條）。',
        '每週（一到日）第 6 個上班日算休息日、第 7 個算例假：休息日前 2 小時 1⅓ 倍、第 3–8 小時 1⅔ 倍、第 9 小時起 2⅔ 倍；時薪已含休息日工資，所以休息日的時數不另算本薪（勞動部問答）。',
        '勞健保自付額照當月工資對照投保級距估算，實際以申報的投保薪資為準；所得稅照起扣點粗算，正式扣繳請和記帳士確認。'],
      todo: [],
    });
  });
  def('payTotal', 2, (st, D, a) => {
    const ym = String(a);
    const arc = st.payArc && st.payArc[ym];
    const P = arc ? { rows: arc.rows, er2: arc.er2, closed: true } : L.payroll(st, ym);
    const t = (k) => P.rows.reduce((n, r) => n + (r[k] || 0), 0);
    return clean({
      title: `${ym.slice(0, 4)} 年 ${+ym.slice(5)} 月工資清冊`,
      value: `應發 ${money(t('gross'))}、實發 ${money(t('net'))}`,
      calc: [`${P.rows.length} 人有工資`, ...P.rows.map((r) => `${r.name}：應發 ${money(r.gross)} − 扣除 ${money(r.ded)} ＝ 實發 ${money(r.net)}`),
        `合計：應發 ${money(t('gross'))}、扣除 ${money(t('ded'))}、實發 ${money(t('net'))}`,
        P.er != null ? `店家另外負擔勞保、就保、職災、健保、勞退 ${money(P.er)}（照級距估算）` : '',
        `店家要繳的二代健保補充保費：（薪資總額 − 在店裡加健保的人的投保金額）× ${L.NHI2 * 100}% ＝ ${money(P.er2 || 0)}`,
        P.closed ? `${L.dayLabel(arc.at)} 已關帳，保存 5 年` : '還沒關帳'],
      from: P.rows.map((r) => ref('payRow', `${ym}|${r.sid}`, r.name, money(r.net))),
      to: [],
      why: ['工資清冊保存 5 年（勞基法第 23 條）；勞動檢查會看出勤紀錄和工資清冊對不對得上。', '二代健保補充保費（雇主）：每月薪資總額超過在店裡加健保的人的投保金額總和，差額要繳 2.11%（健保法第 34 條），跟健保費一起繳。'],
      todo: [],
    });
  });
  const LV2 = { bad: '要處理', warn: '要注意', info: '要補資料' };
  def('staffLaw', 1, (st, D, a) => {
    if (!D.mgr && a !== D.me.id) return null;
    const r = L.staffLaw(st, D.now, a);
    if (!r) return null;
    const s = L.staffOf(st, a);
    const y = +D.now.date.slice(0, 4);
    return clean({
      title: `${r.name}的法定資料`,
      value: r.items.length ? `${r.items.length} 項要補或到期` : '都齊了',
      calc: [`出生日期：${s.birth || '還沒填'}${r.age != null ? `（${r.age} 歲）` : ''}`,
        `到職日：${s.hire || '還沒填'}；勞保、就保、職災加保日：${s.insIn || '還沒填'}`,
        `食品從業人員健康檢查：${s.hc ? `${s.hc} 檢查，${L.addMonths(s.hc, L.HC_MONTHS)} 到期` : '沒有紀錄'}`,
        `勞工一般體格（健康）檢查：${s.pe ? `${s.pe}；${r.age != null ? `${r.age} 歲` : ''}每 ${L.peYears(r.age, D.now.date)} 年一次` : '沒有紀錄'}`,
        `${y} 年食品衛生教育訓練 ${L.trainH(st, a, y, ['food', 'cert'])} 小時（每年至少 ${L.TRAIN_H} 小時）`,
        s.cert ? `中餐烹調技術士證：有；${y} 年衛生講習 ${L.trainH(st, a, y, ['cert'])} 小時（每年至少 ${L.CERT_H} 小時）` : '',
        ...r.items.map((x) => `${LV2[x.lvl] || '要注意'}：${x.t}（${x.sub}）`)],
      from: [],
      to: D.mgr ? [ref('lawSum', '', '法規總覽', '')] : [],
      why: ['食品從業人員：新進要先健康檢查合格才能上工，之後每年至少一次；新進至少 3 小時、每年至少 3 小時衛生教育訓練（食品良好衛生規範準則）。',
        '勞工名卡要有出生日期、到職日；未滿 18 歲要有法定代理人同意書，未滿 16 歲是童工，有工時限制（勞基法第 7、45–48 條）。勞保、就保、職災保險到職當天加保。',
        '這些資料只有老闆、店長和本人看得到。'],
      todo: D.mgr ? [{ text: '編輯資料', act: 'staffEdit', id: a, rank: 2 }] : [],
    });
  });
  def('certNeed', 2, (st, D) => {
    const C = L.certNeed(st);
    const ks = st.staff.filter((s) => s.active && s.role !== 'owner' && s.area === 'kitchen');
    return clean({
      title: '烹調技術士證比例',
      value: C.rate ? `要 ${C.need} 人，有 ${C.have} 人` : '這個業別不用',
      calc: [`業別：${C.kind}${C.rate ? `，持證比例 ${Math.round(C.rate * 100)}%` : '，沒有規定比例'}`,
        C.rate ? `廚房人員 ${C.n} 人 × ${Math.round(C.rate * 100)}% ＝ ${hh(C.n * C.rate)}，未滿一人以一人計 → 要 ${C.need} 人` : '',
        `有證的：${ks.filter((s) => s.cert).map((s) => s.name).join('、') || '沒有'}`,
        C.rate && !C.ok ? `還差 ${C.need - C.have} 人` : ''],
      from: [],
      to: [ref('law', 'cert', '持證廚師', '')],
      why: ['餐飲業者要僱用一定比例持有中餐烹調技術士證的廚師：一般餐館 50%、中央廚房式 70%、自助餐 60%；麵店、小吃店、速食、早餐店不在比例範圍（食品業者專門職業或技術證照人員設置及管理辦法第 5 條及公告）。',
        '持證廚師每年要上 8 小時衛生講習，並在食藥署平台登錄（同辦法第 9 條）。業別在法規頁「店家資料」改。'],
      todo: [],
    });
  });
  def('labels', 2, (st) => {
    const B = L.labels(st);
    return clean({
      title: '菜單標示：肉品原產地、基因改造',
      value: B.meat.length || B.gmo ? `${B.meat.length + (B.gmo ? 1 : 0)} 項要標${B.miss ? `，${B.miss} 項食材沒填原產地` : ''}` : '目前菜單沒有要標的',
      calc: [...B.meat.map((x) => `${x.text}（${x.ing.map((i) => i.name).join('、')}；用在 ${x.dishes.map((m) => m.name).join('、')}）`),
        ...B.meat.flatMap((x) => x.miss.map((i) => `${i.name}還沒填原產地`)),
        B.gmo ? `${B.gmo.text}（用在 ${B.gmo.dishes.map((m) => m.name).join('、')}）` : '',
        B.soy.length ? `${B.soy.map((i) => i.name).join('、')}可能是黃豆或玉米製品，請在食材設定填是不是基改` : ''],
      from: [],
      to: [ref('law', 'origin', '豬肉、牛肉原產地', ''), ref('law', 'gmo', '基因改造標示', '')],
      why: ['供應豬肉、牛肉及其可食部位的餐廳，要在菜單、價目表或店內明顯處標示原產地（屠宰國），混用的全部列出（食品安全衛生管理法第 25 條及公告）。',
        '直接用基因改造黃豆、玉米做的食物要標「基因改造」或「含基因改造」（同法第 22、25 條；直接供應飲食場所標示規定）。系統照菜單用到的食材整理，食材在「庫存叫貨」編輯。'],
      todo: [],
    });
  });
  def('tempMon', 2, (st, D, a) => {
    const ym = String(a);
    const rows = L.tempRows(st, `${ym}-01`, L.monthEnd(ym));
    const bad = rows.filter((r) => L.tempBad(r.c, r.f).length);
    const avg = (k) => (rows.length ? hh(rows.reduce((n, r) => n + r[k], 0) / rows.length) : null);
    return clean({
      title: `${+ym.slice(5)} 月溫度紀錄`,
      value: `${rows.length} 筆${bad.length ? `，${bad.length} 筆異常` : ''}`,
      calc: [rows.length ? `冷藏平均 ${avg('c')}°C、冷凍平均 ${avg('f')}°C` : '這個月還沒有紀錄',
        ...bad.slice(0, 8).map((r) => `${L.dayLabel(r.date)} ${hm(r.at)} ${name(st, r.by)}：${L.tempBad(r.c, r.f).join('、')}`),
        `法定：冷藏 ≤ ${L.T_COLD}°C、冷凍 ≤ ${L.T_FROZE}°C；店內標準冷藏 ≤ ${L.T_COLD_IN}°C`],
      from: [],
      to: [ref('law', 'temp', '溫度紀錄', '')],
      why: ['冷藏、冷凍設備要維持溫度並作成紀錄（食品良好衛生規範準則），紀錄保存 5 年。每天開店和中午的溫度任務打勾時填，異常會立刻通知店長。'],
      todo: [],
    });
  });
}(typeof window !== 'undefined' ? window : globalThis));
