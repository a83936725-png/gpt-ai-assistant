/* 數字說明：人事成本（勞健保、勞退、最低工資）、請假與特休。
   從 live-why.js 拆出來，用同一套 L.whyDef 登記、L.whyKit 的小工具；要在 live-why.js 之後載入。 */
(function (root) {
  const OS = root.OS;
  const L = OS.live;
  const { def, ref, clean, name, h1, hm, money, pct, qty, sum, Sch, holTag, wkPayTxt, REST_WHY, HOLI_WHY, BREAK, mon, fm, mName, ma } = L.whyKit;

  /* ---------- 人事成本：勞健保、勞退（雇主負擔）、最低工資（live-staffing.js 的 L.insEst／L.minWageChk） ---------- */
  const pp = (x) => `${+(x * 100).toFixed(3)}%`;
  const INS_RE = /勞健保|勞保|健保|勞退/;
  const insSet = (D) => (D.fin ? sum((D.fin.items || []).filter((f) => INS_RE.test(f.name)), (f) => f.amt) : null);
  L.insSet = insSet;
  const INS_SRC = (Y) => `${Y.year} 年的費率：勞保普通事故 ${pp(Y.li)}＋就業保險 ${pp(Y.ei)}（雇主付 70%）、職災保險 ${pp(Y.occ)}（餐飲業 0.12%＋上下班 0.07%，雇主全付）、工資墊償基金 ${pp(Y.fund)}、健保 ${pp(Y.nhi)}（雇主付 60%，含平均眷口 ${Y.nhiDep} 人）、勞退 ${pp(Y.pen)}。級距照勞保局、健保署公告的分級表。`;
  const INS_NOTE = '月薪照近 4 週排班估；實際要照每個人真的月薪申報投保薪資，薪資調整後要跟著調。金額以勞保局、健保署的繳款單為準。';
  const NHI_DRAFT = '健保 116 年的分級表還是草案（第 1 級 30,900），以健保署公告為準。';
  def('insP', 2, (st, D, a) => {
    const [sid, date] = String(a || '').split('|');
    const r = L.insOne(st, D.now, sid, date || undefined);
    if (!r) return null;
    const I = r.ins;
    const { g, er, Y } = I;
    const yr = date ? `，${+date.slice(0, 4)} 年起` : '';
    const low = (x) => (x > I.monthly ? '（最低一級）' : '');
    return clean({
      title: `${r.name}每月的勞健保、勞退（雇主負擔${yr}）`,
      value: money(I.total),
      calc: [r.n ? `近 ${r.n} 週的班：${r.weeks.map((w) => `${L.md(w.mon)} 那週 ${w.h} 小時`).join('、')}，平均每週 ${r.wkH} 小時` : `還沒有排班紀錄，先用每週 ${r.wkH} 小時估`,
        `月薪（估）＝ ${r.wkH} 小時 × ${money(r.wage)} × 52 ÷ 12 ＝ ${money(r.monthly)}`,
        `勞保：投保薪資 ${money(g.li)}${I.part ? '（部分工時的級距）' : low(g.li)} × ${pp(Y.li)} × 雇主 70% ＝ ${money(er.li)}`,
        `就業保險：${money(g.li)} × ${pp(Y.ei)} × 70% ＝ ${money(er.ei)}`,
        `職災保險：投保薪資 ${money(g.occ)}${low(g.occ)} × ${pp(Y.occ)}，雇主全付 ＝ ${money(er.occ)}`,
        `工資墊償基金：${money(g.li)} × ${pp(Y.fund)} ＝ ${money(er.fund)}`,
        I.nhiOn ? `健保：投保金額 ${money(g.nhi)}${low(g.nhi)} × ${pp(Y.nhi)} × 雇主 60% × ${1 + Y.nhiDep} 人 ＝ ${money(er.nhi)}` : `健保：平均每週 ${r.wkH} 小時，未滿 ${L.NHI_MIN_WK} 小時，可以用其他身分加保（這裡不算）`,
        `勞退：月提繳工資 ${money(g.pen)} × ${pp(Y.pen)} ＝ ${money(er.pen)}`,
        `合計每月 ${money(I.total)}，是月薪的 ${pct(I.total / Math.max(1, I.monthly), 1)}`],
      from: [ref('staffM', sid, `${r.name}本月工時`, '')],
      to: [ref('insM', date || '', date ? `${+date.slice(0, 4)} 年起全店` : '全店每月雇主負擔', '')],
      why: ['這些錢不在時薪裡，是店裡另外要付的：勞保、就保、職災、工資墊償跟勞保一起繳；健保、勞退分開繳。',
        r.ft ? '全職的人投保薪資最低就是最低工資那一級。' : '兼職月薪沒有到最低工資時，勞保可以用部分工時的級距；職災、健保最低還是最低工資那一級。兼職平均每週 12 小時以上（或每個工作日都上班），健保要在店裡加保（衛福部 110 年函釋）。',
        INS_SRC(Y), I.nhiDraft ? NHI_DRAFT : '', INS_NOTE],
      todo: [{ text: '看人員', view: 'team', rank: 2 }],
    });
  });
  def('insM', 2, (st, D, a) => {
    const date = a || '';
    const E = L.insEst(st, D.now, date || undefined);
    const Nx = date ? null : L.insNext(st, D.now);
    const set = D.rank >= 3 ? insSet(D) : null;
    return clean({
      title: date ? `${E.year} 年起每月的勞健保、勞退（雇主負擔）` : '每月的勞健保、勞退（雇主負擔）',
      value: money(E.total),
      calc: [...E.rows.map((r) => `${r.name}：月薪約 ${money(r.monthly)} → ${money(r.ins.total)}`),
        `勞保 ${money(E.er.li)} ＋ 就保 ${money(E.er.ei)} ＋ 職災 ${money(E.er.occ)} ＋ 墊償 ${money(E.er.fund)} ＋ 健保 ${money(E.er.nhi)} ＋ 勞退 ${money(E.er.pen)} ＝ ${money(E.total)}`,
        E.pay ? `是月薪合計 ${money(E.pay)} 的 ${pct(E.rate, 1)}` : '',
        Nx ? `${+Nx.date.slice(0, 4)} 年 1 月 1 日起（費率、級距換新的，時薪和工時不變）：每月約 ${money(Nx.next.total)}，${Nx.diff >= 0 ? '多' : '少'} ${money(Math.abs(Nx.diff))}` : '',
        set == null ? '' : set ? `固定成本填的勞健保 ${money(set)}，${set < E.total ? `少算 ${money(E.total - set)}` : set > E.total ? `比估算多 ${money(set - E.total)}` : '跟估算一樣'}` : '固定成本還沒有勞健保這一項'],
      from: E.rows.map((r) => ref('insP', date ? `${r.sid}|${date}` : r.sid, r.name, money(r.ins.total))),
      to: [D.rank >= 3 ? ref('fixedM', '', '每月固定成本', '') : null, Nx ? ref('insM', Nx.date, `${+Nx.date.slice(0, 4)} 年起`, money(Nx.next.total)) : null],
      why: [INS_SRC(E.Y), E.nhiDraft ? NHI_DRAFT : '', INS_NOTE,
        '人力成本（打卡）只算時薪；這些錢和老闆自己的薪資、勞健保一樣，請放在「固定成本」，淨利和損益兩平才算得準。'],
      todo: [{ text: '看人員', view: 'team', rank: 2 }, D.rank >= 3 ? { text: '去修改固定成本', view: 'finance', rank: 3 } : null].filter(Boolean),
    });
  });
  def('minWage', 2, (st, D) => {
    const W = L.minWageChk(st, D.now);
    const n = W.next;
    return clean({
      title: '最低工資',
      value: n ? `${L.md(n.date)} 起時薪 ${money(n.h)}` : `時薪 ${money(W.cur.h)}`,
      calc: [`${W.cur.year} 年：月薪 ${money(W.cur.m)}、時薪 ${money(W.cur.h)}`,
        W.below.length ? `時薪低於現在最低工資的：${W.below.map((x) => `${x.name} ${money(x.wage)}`).join('、')}` : '現在每個人的時薪都不低於最低工資',
        n ? `${+n.date.slice(0, 4)} 年 1 月 1 日起：月薪 ${money(n.m)}、時薪 ${money(n.h)}（還有 ${n.days} 天）` : '',
        ...(n ? n.rows.map((r) => `${r.name}：時薪 ${money(r.wage)} → ${money(r.to)}，每週約 ${r.wkH} 小時，月薪 ${money(r.m1)} → ${money(r.m2)}（多 ${money(r.pay)}）${r.ins ? `，勞健保勞退多 ${money(r.ins)}` : ''}`) : []),
        n && n.rows.length ? `每月約多付 ${money(n.extra)}` : n ? '每個人的時薪都已經不低於新的最低工資' : ''],
      from: [...W.below, ...(n ? n.rows : [])].map((r) => ref('insP', r.sid, `${r.name}的勞健保`, '')),
      to: [ref('insM', '', '每月雇主負擔', '')],
      why: ['最低工資法：時薪、月薪都不能低於最低工資，由最低工資審議會每年審議，通常 1 月 1 日生效。',
        '2027 年：月薪 30,900 元、時薪 205 元（115 年 9 月 24 日審議通過、行政院核定；勞保局的投保薪資分級表第 1 級也改成 30,900）。',
        '時薪調整後，勞保、健保的投保薪資和勞退提繳工資要跟著申報調整；勞保局會主動調整原本在最低一級的人。',
        n && n.rows.length ? '時薪在「人員」頁按「編輯」修改；排班的人力成本、薪資估算會照新的時薪算。' : ''],
      todo: [{ text: '到人員調整時薪', view: 'team', rank: 2 }],
    });
  });
  /* ---------- 請假與特休（live-leave.js 的 L.alOf／L.lvYear／L.lvPay） ---------- */
  const AL_LAW = '勞基法第 38 條：6 個月以上未滿 1 年 3 天；1 年以上 7 天；2 年以上 10 天；3 年以上每年 14 天；5 年以上每年 15 天；10 年以上每 1 年加 1 天，最多 30 天。';
  const AL_WEEK = '這裡用週年制（施行細則第 24 條）：從到職日起算，滿 6 個月的 3 天在之後 6 個月內休，之後每個到職週年一段。遞延到下一年、曆年制還沒做。';
  const AL_PAY = '年度終結或離職時沒休完的特休：天數 × 一日工資（前一天的正常工作時間工資），在發薪日或年度終結後 30 天內發給（勞基法第 38 條第 4 項、施行細則第 24-1 條）；不能因為沒休完就消失。';
  const AL_PT = (A) => (A.r < 1 ? `兼職照工時比例（勞動部問答）：近 ${A.n || 4} 週平均每週 ${A.wkH} 小時 ÷ 全職 40 小時 ＝ ${A.r}${A.guess ? '（還沒有排班紀錄，先用約定的每週上限估）' : ''}` : '');
  const alCalcLines = (A) => {
    const C = A.cur;
    if (A.noHire) return ['還沒有填到職日：到「人員」按「編輯」填好，才算得出年資和特休'];
    const sen = `到職日 ${L.ymdText(A.hire)}，到今天年資 ${L.senText(A.mo || 0)}`;
    if (!C) return [sen, A.next ? `還沒有特休：${L.ymdText(A.next.from)} 滿 6 個月，開始有 ${A.next.days} 天` : ''];
    return [sen, `這一年（${L.alSpan(C)}）：年資滿 ${C.k ? `${C.k} 年` : '6 個月'} → ${C.days} 天`, AL_PT(A),
      `${C.days} 天 × 8 小時${A.r < 1 ? ` × ${A.r}` : ''} ＝ ${C.hours} 小時`,
      `已休或已核准 ${C.used} 小時（${C.list.filter((l) => l.st === 'ok').length} 次）${C.pend ? `、待核准 ${C.pend} 小時` : ''}`,
      `剩 ${C.hours} − ${C.used} ＝ ${C.left} 小時（約 ${h1(C.left / (8 * A.r))} 天），${L.ymdText(C.to)} 到期，還有 ${C.daysLeft} 天`,
      A.wage ? `沒休完的折算：${C.left} 小時 × 時薪 ${money(A.wage)} ＝ ${money(C.pay)}` : '',
      A.next ? `下一年 ${L.ymdText(A.next.from)} 起：${A.next.days} 天` : ''];
  };
  const alRefs = (st, A) => [A.r < 1 ? ref('insP', A.sid, `${A.name}近 4 週的班`, `每週 ${A.wkH} 小時`) : null, ref('lvYear', A.sid, `${A.name}今年的請假`, '')];
  def('al', 2, (st, D, a) => {
    const A = L.alOf(st, D.now, a);
    if (!A) return null;
    const C = A.cur;
    return clean({
      title: `${A.name}的特休`,
      value: A.noHire ? '還沒填到職日' : C ? `剩 ${C.left} 小時` : '還沒有特休',
      calc: [...alCalcLines(A), C ? (C.noted ? `${L.ymdText(C.noted)} 已告知本人` : `還沒告知本人（${L.ymdText(C.noteBy)} 前）`) : '',
        A.prev ? `上一年（${L.alSpan(A.prev)}）：${A.prev.hours} 小時，休了 ${A.prev.used} 小時${A.prev.paid ? `，${L.ymdText(A.prev.paid.date)} 登記折算 ${money(A.prev.paid.amt)}` : A.prev.left > 0 ? `，沒休 ${A.prev.left} 小時 → 折算 ${money(A.prev.pay)}` : '，都休完了'}` : ''],
      from: alRefs(st, A),
      to: [C ? ref('alNote', a, '告知排休', C.noted ? '已告知' : '') : null, A.prev ? ref('alPayDue', a, '上一年沒休完的折算', '') : null],
      why: [AL_LAW, AL_WEEK, AL_PAY, '特休由員工排定，店裡有急迫需求或員工有個人原因，雙方可以協商調整（第 38 條第 2 項）。'],
      todo: [C && !C.noted ? { text: '告知排休', act: 'alNotice', id: a, rank: 2 } : null, A.prev && !A.prev.paid && A.prev.left > 0 && A.prev.to >= (st.created || '') ? { text: `登記已發 ${money(A.prev.pay)}`, act: 'alPay', id: a, rank: 2 } : null, A.noHire ? { text: '填到職日', act: 'staffEdit', id: a, rank: 2 } : null].filter(Boolean),
    });
  });
  def('alNote', 2, (st, D, a) => {
    const A = L.alOf(st, D.now, a);
    if (!A || !A.cur) return null;
    const C = A.cur;
    const late = !C.noted && D.now.date > C.noteBy;
    return clean({
      title: `告知${A.name}排特休`,
      value: C.noted ? `${L.md(C.noted)} 已告知` : late ? '超過 30 天期限' : `${L.md(C.noteBy)} 前`,
      calc: [`${L.ymdText(C.from)} 起符合特休條件：${C.days} 天（${C.hours} 小時）`, `30 天內要告知：${L.ymdText(C.from)} ＋ 30 天 ＝ ${L.ymdText(C.noteBy)}`,
        C.noted ? `${L.ymdText(C.noted)} 已告知，相隔 ${L.dayGap(C.from, C.noted)} 天` : `今天是第 ${L.dayGap(C.from, D.now.date)} 天${late ? '，已經超過期限，請盡快告知' : ''}`],
      from: [ref('al', a, `${A.name}的特休`, `${C.days} 天`)],
      to: [],
      why: ['勞基法第 38 條第 3 項、施行細則第 24 條第 2 項：勞工符合特休條件的時候，雇主要在 30 天內告知勞工排定特休。',
        '按「告知排休」會傳通知給本人（天數、到期日、怎麼排），並把告知日期記下來；年底對帳或勞檢時看得到。', AL_WEEK],
      todo: C.noted ? [] : [{ text: '告知排休', act: 'alNotice', id: a, rank: 2 }],
    });
  });
  def('alExp', 2, (st, D, a) => {
    const A = L.alOf(st, D.now, a);
    if (!A || !A.cur) return null;
    const C = A.cur;
    return clean({
      title: `${A.name}特休快到期`,
      value: `剩 ${C.left} 小時`,
      calc: [`這一年 ${L.alSpan(C)}，${L.ymdText(C.to)} 到期，還有 ${C.daysLeft} 天`, `${C.hours} 小時，已休或已核准 ${C.used} 小時，剩 ${C.left} 小時`,
        A.wage ? `沒休完的要折算：${C.left} 小時 × ${money(A.wage)} ＝ ${money(C.pay)}` : ''],
      from: [ref('al', a, `${A.name}的特休`, '')],
      to: [],
      why: ['到期前先跟本人確認要不要排休：休假是員工的權利，沒休完也不會消失，到期後要折算工資。', AL_PAY,
        '排休時看排班頁的人力熱圖，先排在離峰的日子，對人力影響最小。'],
      todo: [{ text: '去排班', view: 'schedule', rank: 2 }],
    });
  });
  def('alPayDue', 2, (st, D, a) => {
    const A = L.alOf(st, D.now, a);
    const P = A && A.prev;
    if (!P) return null;
    return clean({
      title: `${A.name}上一年度沒休完的特休`,
      value: P.paid ? `${L.md(P.paid.date)} 已登記 ${money(P.paid.amt)}` : P.left > 0 ? money(P.pay) : '都休完了',
      calc: [`${L.alSpan(P)}：${P.days} 天 × 8 小時${A.r < 1 ? ` × ${A.r}` : ''} ＝ ${P.hours} 小時`, `休了 ${P.used} 小時，沒休 ${P.left} 小時`,
        A.wage ? `${P.left} 小時 × 時薪 ${money(A.wage)} ＝ ${money(P.pay)}` : '', `最晚 ${L.ymdText(P.payBy)}（年度終結後 30 天）跟薪資一起發`],
      from: [ref('al', a, `${A.name}的特休`, '')],
      to: [ref('expCat', 'wage|', '本月薪資補發', '')],
      why: [AL_PAY, '按「登記已發」會記一筆支出「薪資補發（特休折算等）」，本月損益會算進去，也會通知本人。',
        '雙方約定把沒休完的天數遞延到下一年也可以（第 38 條第 4 項但書），下一年度終結還沒休完的再折算；這裡還沒做遞延。'],
      todo: P.paid || !(P.left > 0) ? [] : [{ text: '登記已發', act: 'alPay', id: a, rank: 2 }],
    });
  });
  def('alMe', 1, (st, D) => {
    const A = L.alOf(st, D.now, D.me.id);
    if (!A) return null;
    const C = A.cur;
    return clean({
      title: '我的特休',
      value: A.noHire ? '還沒填到職日' : C ? `剩 ${C.left} 小時` : '還沒有特休',
      calc: [...alCalcLines(A), ...(C ? C.list.map((l) => `${L.dayLabel(l.date)} ${l.h} 小時・${l.st === 'ok' ? '已核准' : '待核准'}`) : [])],
      from: [ref('lvYear', D.me.id, '我今年的請假', '')],
      to: [],
      why: [AL_LAW, '特休由你自己排：到排班頁「申請請假」選「特休」，店長核准後當天的班會移除、照給工資。', AL_PAY],
      todo: [{ text: '去申請', view: 'schedule', rank: 1 }],
    });
  });
  def('alNoHire', 2, (st, D) => {
    const xs = L.alAll(st, D.now).filter((x) => x.noHire);
    return clean({
      title: '還沒填到職日',
      value: `${xs.length} 人`,
      calc: xs.length ? xs.map((x) => `${x.name}：沒有到職日`) : ['每個人都填了到職日'],
      from: [],
      to: xs.map((x) => ref('al', x.sid, `${x.name}的特休`, '')),
      why: ['到職日用來算年資和特休天數；離職結清、勞健保加保日期也會用到。', AL_LAW],
      todo: xs.slice(0, 3).map((x) => ({ text: `填${x.name}的到職日`, act: 'staffEdit', id: x.sid, rank: 2 })),
    });
  });
  def('lvYear', 1, (st, D, a) => {
    const sid = a || D.me.id;
    if (!D.mgr && sid !== D.me.id) return null;
    const s = L.staffOf(st, sid);
    if (!s) return null;
    const yr = D.now.date.slice(0, 4);
    const by = L.lvYear(st, sid, yr);
    const ks = Object.keys(L.LVK).filter((k) => by[k]);
    const xs = st.leaves.filter((l) => l.sid === sid && l.st !== 'no' && l.date.startsWith(yr) && l.kind).sort((x, y) => x.date.localeCompare(y.date));
    const pays = xs.map((l) => ({ l, p: L.lvPay(st, l) })).filter((x) => x.p);
    return clean({
      title: `${s.name} ${yr} 年的請假`,
      value: `${xs.length} 天`,
      calc: [...(ks.length ? ks.map((k) => `${L.LVK[k].n}：${by[k].n} 天、${by[k].h} 小時${L.LVK[k].cap && L.LVK[k].per === 'year' ? `（一年 ${L.LVK[k].cap} 天）` : ''}${by[k].pend ? `，其中 ${by[k].pend} 天待核准` : ''}`) : ['今年還沒有請假']),
        by.period || by.sick ? `病假上限算的天數：病假 ${by.sick ? by.sick.n : 0} ＋ 超過 3 天的生理假 ${Math.max(0, (by.period ? by.period.n : 0) - 3)} ＝ ${L.sickDays(by)} 天（30 天內工資折半）` : '',
        by.personal || by.family ? `事假（含家庭照顧假）：${(by.personal ? by.personal.n : 0) + (by.family ? by.family.n : 0)} 天（一年 14 天）` : '',
        ...(D.mgr && s.wage ? pays.slice(-6).map(({ l, p }) => `${L.md(l.date)} ${L.LVK[l.kind].n} ${p.h} 小時 × ${money(p.wage)}${p.rate < 1 ? ` × ${p.rate}` : ''} → ${L.lvPayText(p)}`) : []),
        D.mgr && s.wage && pays.length ? `今年有薪假的工資合計 ${money(sum(pays, (x) => x.p.amt))}，不給工資的 ${money(sum(pays, (x) => x.p.ded))}` : ''],
      from: [],
      to: [ref(D.mgr ? 'al' : 'alMe', sid, '特休', '')],
      why: ['假別和工資：特休、婚假、喪假、公假、產檢假、陪產檢及陪產假照給；病假一年 30 天內折半；生理假減半；事假、家庭照顧假不給。',
        '婚、喪、公假、家庭照顧假、生理假、產檢假、陪產檢及陪產假不能扣全勤獎金；病假扣全勤要照比例，一年 10 天內不能有不利處分（勞工請假規則第 9、9-1 條，性別平等工作法第 21 條）。',
        '這裡的天數照曆年（1 月 1 日起）算；有薪假的工資不在「人力成本（打卡）」裡，發薪時要另外算。'],
      todo: [],
    });
  });
  def('lateM', 2, (st, D) => {
    const M = D.month;
    const xs = st.att.filter((x) => x.date.startsWith(M.pre) && x.late > 5);
    return clean({
      title: '本月遲到',
      value: `${xs.length} 次`,
      calc: xs.length ? xs.slice(-8).map((x) => `${L.md(x.date)} ${name(st, x.sid)}：${hm(x.in)} 上班，晚 ${x.late} 分鐘`) : ['本月還沒有人遲到'],
      from: [],
      to: [],
      why: ['打卡比班表晚 5 分鐘以上才算遲到。', '同一個人或同一個時段常遲到，可以先了解原因（交通、課表），再調整班表。'],
      todo: [],
    });
  });
  def('wkStaff', 1, (st, D, a) => {
    const [sid, w0] = String(a).split('|');
    const w = +w0 || 0;
    if (!D.mgr && sid !== D.me.id) return null;
    const s = L.staffOf(st, sid);
    if (!s) return null;
    const Lw = Sch.law(D.v, w);
    const p = Lw.per[sid] || { hours: 0, ot: 0, pay: 0 };
    const mine = Sch.shifts(D.v, w).filter((x) => x.sid === sid && (D.mgr || !x.draft)).sort((x, y) => x.d - y.d || x.s - y.s);
    const iss = Lw.issues.filter((i) => i.sid === sid);
    return clean({
      title: `${s.name}${w ? '下週' : '本週'}的工時`,
      value: `${p.hours} 小時${p.ot ? `・加班 ${p.ot} 小時` : ''}${p.restH ? `・休息日 ${p.restH} 小時` : ''}`,
      calc: [...mine.map((x) => `${L.dayLabel(D.dates[w][x.d])} ${hm(x.s)}–${hm(x.e)}：有薪 ${OS.workH(x)} 小時${x.d === p.restD ? '（第 6 個上班日，休息日上班）' : x.d === p.offD ? '（第 7 個上班日，例假上班）' : holTag(D.dates[w][x.d])}${x.draft ? '（草稿）' : ''}`), mine.length ? '' : '這週沒有排班',
        `合計 ${p.hours} 小時${p.ot ? `，加班 ${p.ot} 小時（每天超過 8 小時或一週超過 40 小時，取多的）` : ''}${p.restH ? `，休息日上班 ${p.restH} 小時（算進每月 46 小時加班上限）` : ''}`,
        s.wage ? wkPayTxt(p, s.wage) : '',
        s.role === 'staff' && !s.ft ? `兼職每週最多 ${s.cap} 小時${p.hours > s.cap ? `：多排了 ${h1(p.hours - s.cap)} 小時` : ''}` : '',
        ...iss.map((i) => `${i.lvl === 'bad' ? '違規' : '提醒'}：${i.rule}（${i.text}）`)],
      from: [],
      to: [D.mgr ? ref('wkCost', w, `${w ? '下週' : '本週'}人力成本`, '') : null, iss.length ? ref('wkLaw', w, '勞基法檢查', '') : null],
      why: [iss.some((i) => i.lvl === 'bad') ? '有違反勞基法的班：要先調整再發布。' : '', p.ot ? '加班費照勞基法第 24 條：每天加班的前 2 小時多給 1/3、再 2 小時多給 2/3（這裡用 0.34、0.67 估）。可以把部分時段改給工時還不多的人。' : '', p.restH ? REST_WHY : '', p.holH ? HOLI_WHY : '', BREAK],
      todo: D.mgr ? [{ text: '看排班', view: 'schedule', rank: 2 }] : [],
    });
  });
  def('org', 2, (st, D, a) => {
    const xs = st.staff.filter((s) => s.active && s.role === 'staff' && s.area === a);
    if (!xs.length) return null;
    const cap = sum(xs, (s) => (s.ft ? 40 : s.cap || 0));
    return clean({
      title: `${a === 'kitchen' ? '廚房' : a === 'floor' ? '外場' : L.AREA[a]}的人力`,
      value: `${xs.length} 人`,
      calc: [...xs.map((s) => `${s.name}：${s.ft ? '全職（每週約 40 小時）' : `兼職，每週最多 ${s.cap} 小時`}${D.rank >= 2 ? `・時薪 ${money(s.wage)}` : ''}`), `全職 ${xs.filter((s) => s.ft).length} 人、兼職 ${xs.filter((s) => !s.ft).length} 人，每週最多可排約 ${cap} 小時`],
      from: [],
      to: [ref('wkSlots', 0, '本週時段足夠', '')],
      why: ['每一組能排的時數上限，決定 AI 排班排得出多少時段；尖峰常缺人時，先看是哪一組的人不夠。'],
      todo: [],
    });
  });

  def('po', 1, (st, D, a) => {
    const p = st.pos.find((x) => x.id === a);
    if (!p) return null;
    const i = st.ing.find((x) => x.id === p.iid) || { name: '（已刪除的食材）', unit: '' };
    const arr = p.st === 'arrived' && p.arr;
    const less = arr && p.got != null && p.got !== p.qty;
    return clean({
      title: `叫貨單 ${p.id}`,
      value: `${i.name} ${qty(p.qty, i.unit)}`,
      calc: [`${L.dayLabel(p.date)} ${hm(p.at)}${p.by ? ` ${name(st, p.by)}` : ''} 叫貨：${i.name} ${qty(p.qty, i.unit)}，${p.sup}`,
        D.mgr ? `金額：${qty(p.qty, i.unit)} × 單價 ${money(p.qty ? p.cost / p.qty : 0)} ＝ ${money(p.cost)}` : '',
        p.ship ? `總部 ${L.md(p.ship.date)} ${hm(p.ship.at)} 出貨` : '',
        arr ? `${L.md(arr.date)} ${hm(arr.at)} 驗收 ${qty(p.got != null ? p.got : p.qty, i.unit)}${less ? `（少 ${qty(p.qty - p.got, i.unit)}）` : ''}` : `在途：${L.dueText(p, D.now)}`],
      from: [i.id ? ref('ing', p.iid, i.name, '') : null],
      to: [D.mgr ? ref('mFood', p.date.startsWith(D.month.pre) ? '' : p.date.slice(0, 7), '食材成本', '') : null, !arr ? ref('inbound', '', '叫貨在途', '') : null, D.mgr && st.hq && p.sup === '中央廚房' ? ref('sup', `中央廚房|${mon(D, p.date.slice(0, 7))}`, '供應商：中央廚房', '') : null],
      why: [arr ? '驗收後庫存才會增加；到貨少的照實收量入庫。' : '貨到了請廚房按「驗收」，填實際收到的量，庫存和成本才會對。',
        D.mgr ? '叫貨金額算在叫貨那天的食材成本（不是用掉那天）。' : '',
        st.hq && p.sup === '中央廚房' ? '中央廚房的物料款：加盟店在下個月的總部對帳單一起付；直營店是內部調撥。' : ''],
      todo: arr ? [] : [{ act: 'receive', id: p.id, text: '驗收', rank: 1 }],
    });
  });
  def('sup', 2, (st, D, a) => {
    const [sn, m0] = String(a).split('|');
    const { M, F } = fm(st, D, m0);
    const x = F.sup[sn];
    if (!x) return null;
    const list = st.pos.filter((p) => (p.sup || '其他') === sn && p.date.startsWith(M.pre));
    const by = {};
    list.forEach((p) => { by[p.iid] = (by[p.iid] || 0) + p.cost; });
    const share = x.cost / Math.max(1, M.po);
    return clean({
      title: `供應商：${sn}（${mName(D, M)}）`,
      value: money(x.cost),
      calc: [`${mName(D, M)}叫貨 ${x.n} 張，合計 ${money(x.cost)}`, ...Object.entries(by).sort((p, q) => q[1] - p[1]).slice(0, 5).map(([iid, c]) => `${(st.ing.find((y) => y.id === iid) || { name: '（已刪除）' }).name}：${money(c)}`),
        `占全部叫貨 ${money(M.po)} 的 ${pct(share)}`],
      from: [],
      to: [ref('mFood', ma(D, M), '食材成本', '')],
      why: [share >= 0.4 ? '叫貨集中在這一家：量大有議價空間，但也要有第二家備用，避免缺貨。' : '叫貨分散在幾家：比較不怕單一供應商缺貨。', sn === '中央廚房' && st.hq ? '中央廚房是總部指定的供應商：物料款會進總部對帳單，到貨少的照實收量算。' : ''],
      todo: [],
    });
  });
  def('exp', 2, (st, D, a) => {
    if (!a) {
      const F = D.fin;
      return clean({
        title: '本月支出紀錄',
        value: `${F.exp.length} 筆・${money(sum(F.exp, (e) => e.amt))}`,
        calc: [...Object.keys(F.byCat).sort((p, q) => F.byCat[q] - F.byCat[p]).map((c) => `${L.EXP[c]}：${money(F.byCat[c])}`), `合計 ${money(sum(F.exp, (e) => e.amt))}（臨時採購 ${money(F.byCat.food || 0)} 算食材，其他 ${money(F.other)} 算其他支出）`],
        from: [],
        to: [ref('expM', '', '其他支出', ''), ref('mFood', '', '食材成本', '')],
        why: ['店長和老闆在「財務 → 登記支出」記的每一筆；客訴補償結案時會自動記一筆。'],
        todo: [],
      });
    }
    const e = (st.exp || []).find((x) => x.id === a);
    if (!e) return null;
    const m0 = mon(D, e.date.slice(0, 7));
    return clean({
      title: `支出：${e.note || L.EXP[e.cat]}`,
      value: money(e.amt),
      calc: [`${L.dayLabel(e.date)} ${hm(e.at || 0)} ${name(st, e.by)} 登記`, `類別：${L.EXP[e.cat] || e.cat}`, e.cat === 'food' ? '算進食材成本（臨時採購）' : '算進其他支出',
        e.cmp ? '這筆是客訴補償：結案時自動記的' : '', e.amt >= 3000 ? '3,000 元以上：店長登記時會通知老闆' : ''],
      from: [],
      to: [e.cat === 'food' ? ref('mFood', m0, '食材成本', '') : ref('expM', m0, '其他支出', ''), ref('expCat', `${e.cat}|${m0}`, L.EXP[e.cat], ''), ref('finDay', e.date, `${L.md(e.date)} 的損益`, '')],
      why: ['支出算在登記的那一天：每日損益那一天的「食材」或「其他」就包含這一筆。'],
      todo: [],
    });
  });
  def('per100', 2, (st, D, a) => {
    const { M, F } = fm(st, D, a);
    if (!M.rev) return null;
    const own = D.rank >= 3 && !F.hidden;
    const p = (x) => Math.round((x / M.rev) * 100);
    const left = own ? F.net : M.rev - F.varCost;
    const parts = [['食材', M.food], ['人力', M.labor], [L.feeName(F), F.fee], ['其他支出', F.other], ...(own ? [['固定成本', F.fixed]] : [])];
    return clean({
      title: `${mName(D, M)}每收 100 元`,
      value: `${own ? '最後剩' : '扣掉後剩'} ${p(left)} 元`,
      calc: [...parts.map(([l, v]) => `${l} ${money(v)} ÷ 營收 ${money(M.rev)} × 100 ＝ ${p(v)} 元`), `100 − ${parts.map(([, v]) => p(v)).join(' − ')} ≈ ${p(left)} 元（四捨五入，可能差 1 元）`],
      from: [ref('mFood', ma(D, M), '食材', ''), ref('mLabor', ma(D, M), '人力', ''), ref('fee', ma(D, M), L.feeName(F), ''), ref('expM', ma(D, M), '其他支出', ''), own ? ref('fixedM', ma(D, M), '固定成本', '') : null],
      to: [own ? ref('pl', ma(D, M), '淨利', '') : ref('contrib', ma(D, M), '扣掉變動成本後', '')],
      why: ['把每一塊錢拆開看：哪一項吃掉最多，就從那一項先改。', own ? '一般餐廳每收 100 元最後剩 8–20 元。' : '扣掉變動成本後剩的錢，還要付房租、老闆薪資這些固定成本。'],
      todo: [],
    });
  });
  def('flow', 1, (st, D) => {
    const steps = L.flow(st, D);
    const nm0 = { done: '已完成', now: '該做了', todo: '還沒到' };
    return clean({
      title: '今天的流程',
      value: `${steps.filter((x) => x.state === 'done').length}／${steps.length} 完成`,
      calc: steps.map((x, i) => `${i + 1}. ${x.title}：${x.sub}（${nm0[x.state]}）`),
      from: [],
      to: [],
      why: [`依你的角色（${L.ROLE[D.me.role]}）和現在的時間排出今天要做的事；做完會自動打勾。`, '「該做了」是時間到了，或有東西在等你（例如貨到了、有人還沒打卡）。'],
      todo: [],
    });
  });

  // 加盟連鎖的門市：總部對帳單、巡店改善、總部 SOP、總部菜單、開放加盟前的準備度
  def('bill', 3, (st, D, a) => {
    const C = L.chain;
    const b = D.hq && D.hq.bills.find((x) => x.id === a);
    if (!b) return null;
    const mn = `${+b.mon.slice(5)} 月`;
    return clean({
      title: `${mn}總部對帳單`,
      value: money(b.total),
      calc: [`${mn}日結 ${b.days} 天${b.from ? `（${L.md(b.from)}–${L.md(b.to)}）` : ''}，營收合計 ${money(b.rev)}`,
        `權利金：${money(b.rev)} × ${(b.pct * 100).toFixed(1)}% ＝ ${money(b.roy)}`, `行銷基金：${money(b.rev)} × ${(b.mkt * 100).toFixed(1)}% ＝ ${money(b.mktAmt)}`,
        `中央廚房物料：${b.cenN} 張叫貨單 ＝ ${money(b.cen)}（到貨少的照實收量）`, `合計 ${money(b.roy)} ＋ ${money(b.mktAmt)} ＋ ${money(b.cen)} ＝ ${money(b.total)}`,
        ...(b.pay || []).map((x) => `${L.md(x.date)} 付款 ${money(x.amt)}（${C.PAY_HOW[x.how] || x.how}）`), `已付 ${money(b.paidAmt)}，還要付 ${money(b.left)}，${L.dayLabel(b.due)} 前`, `狀態：${b.label}`],
      from: [ref('mRev', b.mon === D.month.pre ? '' : b.mon, `${mn}營收`, money(b.rev)), ref('fee', b.mon === D.month.pre ? '' : b.mon, `${mn}抽成＋權利金`, ''), ref('sup', `中央廚房|${b.mon === D.month.pre ? '' : b.mon}`, '供應商：中央廚房', '')],
      to: [],
      why: ['權利金和行銷基金照日結的營收算，跟財務頁「抽成＋權利金」裡的是同一筆；物料款可以對「供應商：中央廚房」。',
        b.st === 'sent' ? '金額沒問題就按確認；有疑問寫清楚哪裡，總部回覆後會重開。' : b.st === 'ask' ? '你提出的疑問總部會回覆，重開後再確認一次。' : '',
        b.over ? `已經超過 ${L.md(b.due)} 的付款期限，總部會提醒。` : ''],
      todo: [],
    });
  });
  def('fix', 2, (st, D, a) => {
    const C = L.chain;
    const [aid, item] = String(a).split('|');
    const au = ((st.hq && st.hq.audits) || []).find((x) => x.id === aid);
    const f = au && au.fixes.find((x) => x.item === item);
    if (!f) return null;
    const it = C.AUDIT_ITEMS.find((x) => x.id === item);
    const over = f.st === 'open' && D.now.date > f.due;
    return clean({
      title: '巡店改善事項',
      value: f.st === 'ok' ? '已結案' : f.st === 'done' ? '等總部確認' : over ? '逾期' : `${L.md(f.due)} 前`,
      calc: [`${L.dayLabel(au.date)} ${au.by} 巡店：${au.score} 分（${C.grade(au.score)}）`, it ? `不合格的項目：${it.sec}・${it.t}` : '', `看到的：${f.text}`,
        `要在 ${C.AUDIT_FIX_DAYS} 天內改善 → ${L.dayLabel(f.due)} 前回報`, f.done ? `${L.md(f.done.date)} ${f.done.by} 回報：${f.done.note}` : over ? `已經過了期限 ${Math.round((Date.parse(D.now.date) - Date.parse(f.due)) / 864e5)} 天，還沒回報` : '還沒回報',
        ...(f.hist || []).map((x) => `${L.md(x.date)} ${x.text}`)],
      from: [],
      to: [],
      why: ['巡店不合格的項目會變成改善事項：店長回報怎麼改善，總部督導確認後才結案；不行就退回並寫原因，期限延 2 天。', over ? '逾期會出現在總部的「需要總部處理」，督導會來追。' : ''],
      todo: [],
    });
  });
  def('hqDoc', 1, (st, D, a) => {
    const d = st.docs.find((x) => x.id === a);
    if (!d || !d.upd) return null;
    const act = L.active(st);
    const read = act.filter((s) => d.upd.ack.includes(s.id));
    const me = d.upd.ack.includes(D.me.id);
    return clean({
      title: `${d.id}《${d.title}》${d.ver}`,
      value: D.mgr ? `已讀 ${read.length}／${act.length} 人` : me ? '你已讀' : '你還沒讀',
      calc: [`總部 ${L.dayLabel(d.upd.date)} 更新到 ${d.ver}`, `改了什麼：${d.upd.chg || '內容更新'}`,
        D.mgr ? `已讀：${read.map((s) => s.name).join('、') || '還沒有人'}` : '', D.mgr && read.length < act.length ? `還沒讀：${act.filter((s) => !d.upd.ack.includes(s.id)).map((s) => s.name).join('、')}` : ''],
      from: [],
      to: [],
      why: ['總部的 SOP 門市不能改，每家店同時換成新版；已讀人數總部看得到，太少會請店長在朝會提醒。'],
      todo: me ? [] : [{ act: 'hqDocRead', id: d.id, text: '看內容', rank: 1 }],
    });
  });
  def('menu', 1, (st, D, a) => {
    const C = L.chain;
    const m = (st.menu || []).find((x) => x.id === a);
    if (!m) return null;
    const now = C.priceOn(m, D.now.date);
    return clean({
      title: `${m.name}（${C.MENU_CAT[m.cat] || ''}）`,
      value: money(now),
      calc: [`現在售價 ${money(now)}`, m.next ? (m.next.from > D.now.date ? `總部已設定：${L.dayLabel(m.next.from)} 起改成 ${money(m.next.price)}（${m.next.price >= m.price ? '+' : '−'}${money(Math.abs(m.next.price - m.price))}）` : `${L.md(m.next.from)} 起從 ${money(m.price)} 調成 ${money(m.next.price)}`) : '',
        m.portion ? `標準份量：${m.portion}` : ''],
      from: [],
      to: [],
      why: ['菜單和售價由總部統一，每家店一樣；到了生效日各店的菜單自動換。', '標準份量是出餐和巡店檢查的依據，也是算食材成本的基準。'],
      todo: [],
    });
  });
  def('ready', 2, (st, D, a) => {
    const C = L.chain;
    const r = C.ready(st, D).find((x) => x.k === a);
    if (!r) return null;
    const lines = {
      days: [`已經做了日結的天數：${Object.keys(st.sales).length} 天`],
      net: D.rank >= 3 && D.fin ? [`本月淨利 ${money(D.fin.net)} ÷ 營收 ${money(D.month.rev)}`, `本月已日結 ${D.fin.n} 天（少於 ${C.MINDAYS} 天先不判斷）`] : ['淨利只有老闆看得到'],
      prime: [`（食材 ${money(D.month.food)} ＋ 人力 ${money(D.month.labor)}）÷ 營收 ${money(D.month.rev)}`],
      cmp: ['近 30 天客訴件數 ÷ 近 30 天單數 × 1,000；逾期＝超過期限還沒結案'],
      sop: [`知識中心的文件 ${st.docs.length} 份`],
      tasks: [`設定裡有標準時間的每日任務 ${st.tasks.filter((t) => !t.date).length} 項`],
      central: [`供應商是中央廚房的食材：${st.ing.filter((i) => /中央廚房/.test(i.sup || '')).map((i) => i.name).join('、') || '沒有'}`],
    };
    return clean({
      title: `開放加盟前的準備度：${r.label}`,
      value: r.value,
      calc: [...(lines[a] || []), `標準：${r.need}`, r.ok == null ? '看不到，不判斷' : r.ok ? '已達成' : '還沒達成'],
      from: [a === 'prime' ? ref('prime', '', '主要成本率', '') : a === 'net' ? ref('pl', '', '淨利', '') : a === 'cmp' ? ref('cmpM', '', '本月客訴', '') : null],
      to: [],
      why: ['加盟店照第一家店複製：第一家店的數字穩、流程寫成 SOP 和每日任務、味道靠中央廚房一致，加盟主才做得起來。'],
      todo: [],
    });
  });
  // 建議頁：四象限和總計
  def('advQ', 2, (st, D, a) => {
    const open = (D.advice || []).filter((x) => !x.mark);
    const Q = { hot: ['馬上處理', (x) => x.lvl === 'high' && x.imp < 10000], top: ['先做', (x) => x.lvl === 'high' && x.imp >= 10000], low: ['有空再做', (x) => x.lvl !== 'high' && x.imp < 10000], plan: ['排進計畫', (x) => x.lvl !== 'high' && x.imp >= 10000] };
    const q = Q[a];
    if (!q) return null;
    const xs = open.filter(q[1]).sort((x, y) => y.imp - x.imp);
    return clean({
      title: `四象限：${q[0]}`,
      value: `${xs.length} 項`,
      calc: [`急不急：${a === 'hot' || a === 'top' ? '「先處理」等級' : '不是「先處理」等級'}；金額：每月影響${a === 'top' || a === 'plan' ? ' 1 萬以上' : '不到 1 萬'}`, ...xs.map((x) => `${x.title}${x.kind !== 'none' ? `：${x.kind === 'gain' ? '每月約 +' : '每月約多花 '}${money(x.imp)}` : ''}`)],
      from: xs.slice(0, 4).map((x) => ref('adv', x.id, x.title, '')),
      to: [],
      why: ['先做「急又金額大」的，再做「急但金額小」的；不急的照金額排進計畫。'],
      todo: [],
    });
  });
  def('advSum', 2, (st, D, a) => {
    const all = D.advice || [];
    const open = all.filter((x) => !x.mark);
    const pick = { gain: open.filter((x) => x.kind === 'gain'), cost: open.filter((x) => x.kind === 'cost'), high: open.filter((x) => x.lvl === 'high'), done: all.filter((x) => x.mark) }[a];
    if (!pick) return null;
    const T = { gain: '全部做到，每月約多', cost: '補上缺口要多花', high: '要先處理', done: '已處理' };
    const money0 = a === 'gain' || a === 'cost';
    return clean({
      title: T[a],
      value: money0 ? money(sum(pick, (x) => x.imp)) : `${pick.length} 項`,
      calc: pick.length ? [...pick.map((x) => `${x.title}${money0 ? `：${money(x.imp)}` : x.mark ? `（${x.mark.st === 'done' ? '採用' : '略過'}）` : ''}`), money0 ? `合計 ${money(sum(pick, (x) => x.imp))}` : ''] : ['目前沒有'],
      from: pick.slice(0, 5).map((x) => ref('adv', x.id, x.title, '')),
      to: [],
      why: [a === 'gain' ? '每一項都用保守的比例估（例如 10%），加起來是全部做到的上限，實際要看執行。' : a === 'cost' ? '補人、補時段要多付的人力成本；換到的是尖峰不缺人、出餐不慢、客訴變少。' : a === 'high' ? '「先處理」是會直接影響客人或今天營運的事。' : '採用或略過的建議，資料變了（下週或下個月）會重新出現。'],
      todo: [],
    });
  });

  def('task', 1, (st, D, a) => {
    const t = D.tasks.find((x) => x.id === a);
    if (!t) return null;
    const S0 = OS.SEED;
    const ph = S0 && S0.phases.find((p) => t.due >= p.s && t.due < p.e);
    return clean({
      title: `任務：${t.title}`,
      value: t.done ? `${name(st, t.done.by)} ${hm(t.done.at)} 完成` : t.overdue ? '逾時' : `${hm(t.due)} 前`,
      calc: [`標準時間：${hm(t.due)} 前${ph ? `（${ph.name}）` : ''}`, `負責：${L.AREA[t.area] || '全員'}`, t.date ? '只有今天的任務（店長臨時加的）' : '每天的固定任務',
        t.done ? `${name(st, t.done.by)} ${hm(t.done.at)} 打勾${t.done.at > t.due ? `，比標準晚 ${t.done.at - t.due} 分鐘` : '，在時間內'}` : t.overdue ? `現在 ${hm(D.now.min)}，已經過了 ${D.now.min - t.due} 分鐘還沒勾` : `還有 ${t.due - D.now.min} 分鐘`,
        t.sop ? `做法看 ${t.sop}` : '',
        t.done && t.done.c != null ? `記錄的溫度：冷藏 ${t.done.c}°C（法定 ≤ ${L.T_COLD}°C，店內標準 ≤ ${L.T_COLD_IN}°C）、冷凍 ${t.done.f}°C（法定 ≤ ${L.T_FROZE}°C）${L.tempBad(t.done.c, t.done.f).length ? `：${L.tempBad(t.done.c, t.done.f).join('、')}` : '，合格'}` : ''],
      from: [],
      to: [ref('tasks', '', '今天的任務', '')],
      why: ['每日任務來自設定，每天重新開始；打勾會記錄是誰、幾點完成，店長和總部巡店都看得到。', t.overdue ? '過了標準時間還沒勾，會出現在店長的「需要處理」。' : '',
        L.isTempTask && L.isTempTask(t) ? `溫度任務要填冷藏、冷凍溫度才能打勾：冷藏 7°C 以下、冷凍 -18°C 以下是法定標準（食品良好衛生規範準則），紀錄保存 5 年，可以在法規頁下載。` : ''],
      todo: [],
    });
  });
}(typeof window !== 'undefined' ? window : globalThis));
