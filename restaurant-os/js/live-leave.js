/* 請假與特休：假別、給薪、特休（週年制）的天數、已休、剩下、到期折算、30 天內告知。瀏覽器和伺服器共用。
   依據（全國法規資料庫、勞動部）：
   - 勞動基準法第 38 條（113-07-31 修正）：特休天數照年資；雇主要告知勞工排定特休；年度終結或契約終止沒休完的要發工資。
   - 施行細則第 24 條（113-03-27 修正）：週年制從到職日起算，滿 6 個月的 3 天在之後 6 個月內休；符合特休條件 30 天內要告知。
   - 施行細則第 24-1 條：未休天數 × 一日工資（年度終結或契約終止前一天的正常工作時間工資），在發薪日或年度終結後 30 天內發給。
   - 勞工請假規則（115-09-30 修正，115-10-01 施行）：婚假 14 天（之前 8 天）、喪假 8／6／3 天、普通傷病假一年 30 天內工資折半、
     事假一年 14 天不給工資、公假照給。
   - 性別平等工作法第 14、15、20、21 條：生理假每月 1 天、一年前 3 天不併入病假、工資減半；產檢假 7 天、陪產檢及陪產假 7 天照給工資；
     家庭照顧假一年 7 天併入事假；這些假不能扣全勤、不能因此不利對待。
   - 勞動部問答：部分工時的特休 ＝ 全年正常工時 ÷ 全時員工全年正常工時 × 法定天數（這裡用近 4 週排班的每週平均 ÷ 40 估，最多 1）。
   這裡只算週年制；遞延到下一年、曆年制還沒做。一天的特休、有薪假用當天排班的有薪工時（最多 8 小時）算，沒有排班用平常一天的工時。 */
(function (root) {
  const OS = root.OS;
  const L = OS.live;
  const sum = OS.sum;
  const { def, notify, logIt: log } = L;
  const no = (m) => { throw new L.Oops(m); };
  const r1 = (x) => Math.round(x * 10) / 10;
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => [+d.slice(0, 4), +d.slice(5, 7), +d.slice(8, 10)];
  const dayGap = (a, b) => { const [y1, m1, d1] = ymd(a); const [y2, m2, d2] = ymd(b); return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 864e5); };
  L.dayGap = dayGap;
  const memo = new WeakMap();
  const cached = (st, key, fn) => {
    let m = memo.get(st);
    if (!m || m.rev !== st.rev) { m = { rev: st.rev, v: new Map() }; memo.set(st, m); }
    if (!m.v.has(key)) m.v.set(key, fn());
    return m.v.get(key);
  };

  /* ---------- 假別 ---------- */
  // pay：給薪比例（1 照給、0.5 折半、0 不給）；cap：上限天數；per：year 一年（曆年）、month 每月、event 每次事件
  // full：不能因為這種假扣全勤獎金（勞工請假規則第 9 條、性別平等工作法第 21 條）
  L.LVK = {
    annual: { n: '特休', pay: 1, per: 'year', full: true, law: '勞基法第 38 條', note: '天數照年資；店長要在 30 天內告知排休，沒休完的折算工資' },
    sick: { n: '病假', pay: 0.5, cap: 30, per: 'year', law: '勞工請假規則第 4 條', note: '普通傷病、未住院：一年 30 天內工資折半；10 天內不能有不利的處分' },
    personal: { n: '事假', pay: 0, cap: 14, per: 'year', law: '勞工請假規則第 7 條', note: '一年 14 天，不給工資' },
    family: { n: '家庭照顧假', pay: 0, cap: 7, per: 'year', into: 'personal', full: true, law: '性別平等工作法第 20 條', note: '家人預防接種、生病或重大事故要親自照顧；一年 7 天，併入事假，不給工資' },
    period: { n: '生理假', pay: 0.5, cap: 1, per: 'month', full: true, law: '性別平等工作法第 14 條', note: '每月 1 天，工資減半；一年前 3 天不併入病假，其餘併入病假' },
    marriage: { n: '婚假', pay: 1, cap: 14, per: 'event', full: true, law: '勞工請假規則第 2 條', note: '115 年 10 月 1 日起 14 天（之前 8 天）；第 9 到 14 天的工資可向勞保局申請補助' },
    funeral8: { n: '喪假（父母、配偶）', pay: 1, cap: 8, per: 'event', full: true, law: '勞工請假規則第 3 條', note: '父母、養父母、繼父母、配偶喪亡：8 天' },
    funeral6: { n: '喪假（祖父母、子女、配偶的父母）', pay: 1, cap: 6, per: 'event', full: true, law: '勞工請假規則第 3 條', note: '祖父母、子女、配偶的父母（含養父母、繼父母）喪亡：6 天' },
    funeral3: { n: '喪假（曾祖父母、兄弟姊妹、配偶的祖父母）', pay: 1, cap: 3, per: 'event', full: true, law: '勞工請假規則第 3 條', note: '曾祖父母、兄弟姊妹、配偶的祖父母喪亡：3 天' },
    official: { n: '公假', pay: 1, per: 'event', full: true, law: '勞工請假規則第 8 條', note: '依法令規定（例如投票、應召集）：照給工資' },
    prenatal: { n: '產檢假', pay: 1, cap: 7, per: 'event', full: true, law: '性別平等工作法第 15 條', note: '妊娠期間 7 天，照給工資' },
    paternity: { n: '陪產檢及陪產假', pay: 1, cap: 7, per: 'event', full: true, law: '性別平等工作法第 15 條', note: '配偶妊娠產檢或分娩：7 天，照給工資' },
  };
  L.MARRY_NEW = '2026-10-01'; // 勞工請假規則第 2 條修正施行：婚假 8 天 → 14 天
  L.lvCap = (k, date) => (k === 'marriage' ? (date >= L.MARRY_NEW ? 14 : 8) : (L.LVK[k] || {}).cap || 0);
  L.lvName = (l) => (l && L.LVK[l.kind] ? L.LVK[l.kind].n : '未選假別');
  L.lvPayName = (rate) => (rate >= 1 ? '照給工資' : rate > 0 ? '工資折半' : '不給工資');
  L.AL_DAY_H = 8; // 一天的正常工時
  L.AL_NOTE_DAYS = 30; // 符合特休條件後幾天內要告知（施行細則第 24 條第 2 項）
  L.AL_PAY_DAYS = 30; // 年度終結後幾天內要發未休工資（施行細則第 24-1 條）
  L.AL_SOON = 30; // 特休快到期：剩幾天開始提醒
  L.LV_KEEP = 800; // 請假紀錄留多久（特休要看上一個年度）

  /* ---------- 日期 ---------- */
  L.addMonths = (date, n) => {
    const [y, m, d] = ymd(date);
    const t = y * 12 + (m - 1) + n;
    const Y = Math.floor(t / 12);
    const M = (t % 12) + 1;
    const last = new Date(Date.UTC(Y, M, 0)).getUTCDate();
    return `${Y}-${pad(M)}-${pad(Math.min(d, last))}`;
  };
  // 從 a 到 b 滿幾個月
  L.monthsBetween = (a, b) => {
    if (b < a) return 0;
    const [y1, m1] = ymd(a);
    const [y2, m2] = ymd(b);
    let n = (y2 - y1) * 12 + (m2 - m1);
    if (L.addMonths(a, n) > b) n -= 1;
    return Math.max(0, n);
  };
  L.ymdText = (d) => `${+d.slice(0, 4)}/${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
  L.mdY = (d, today) => (d.slice(0, 4) === today.slice(0, 4) ? L.md(d) : L.ymdText(d)); // 同一年只寫月日
  L.alSpan = (p) => `${L.ymdText(p.from)}–${L.ymdText(p.to)}`;
  L.senText = (mo) => (mo < 12 ? `${mo} 個月` : `${Math.floor(mo / 12)} 年${mo % 12 ? ` ${mo % 12} 個月` : ''}`);

  /* ---------- 特休天數（勞基法第 38 條第 1 項） ---------- */
  // 6 個月以上未滿 1 年 3 天；1–2 年 7 天；2–3 年 10 天；3–5 年 14 天；5–10 年 15 天；10 年以上每年加 1 天，最多 30 天
  L.alDays = (mo) => (mo < 6 ? 0 : mo < 12 ? 3 : mo < 24 ? 7 : mo < 36 ? 10 : mo < 60 ? 14 : mo < 120 ? 15 : Math.min(30, 6 + Math.floor(mo / 12)));
  // date 這天屬於哪一段特休期間（週年制）：滿 6 個月的 3 天在之後 6 個月內休；之後每個到職週年一段
  L.alPeriodAt = (hire, date) => {
    if (!L.isDate(hire) || !L.isDate(date) || date < hire) return null;
    const six = L.addMonths(hire, 6);
    const one = L.addMonths(hire, 12);
    if (date < six) return { none: true, next: { from: six, days: 3 } };
    if (date < one) return { k: 0, from: six, to: L.addDays(one, -1), days: 3, next: { from: one, days: 7 } };
    const y = Math.floor(L.monthsBetween(hire, date) / 12);
    const end = L.addMonths(hire, 12 * (y + 1));
    return { k: y, from: L.addMonths(hire, 12 * y), to: L.addDays(end, -1), days: L.alDays(12 * y), next: { from: end, days: L.alDays(12 * (y + 1)) } };
  };
  // 兼職照工時比例：近 4 週排班的每週平均 ÷ 40（勞動部問答：全年正常工時 ÷ 全時員工的全年正常工時）
  L.alRatio = (st, now, s) => {
    if (s.ft) return { r: 1, wkH: 40, guess: false, n: 0 };
    const p = L.payEst ? L.payEst(st, now, s.id) : null;
    const wkH = p ? p.wkH : s.cap || 24;
    return { r: Math.min(1, Math.round((wkH / 40) * 100) / 100), wkH, guess: !p || p.guess, n: p ? p.n : 0 };
  };

  /* ---------- 一天請假算幾小時 ---------- */
  // 那天排了班：有薪工時（最多 8 小時）；沒排班：全職 8 小時、兼職用近 4 週平均一個班的有薪工時
  L.lvShiftH = (st, sid, date) => { const xs = st.shifts.filter((x) => x.sid === sid && x.date === date); return xs.length ? Math.min(L.AL_DAY_H, r1(sum(xs, OS.workH))) : 0; };
  L.lvDayH = (st, now, s) => {
    if (s.ft) return L.AL_DAY_H;
    const from = L.addDays(now.date, -28);
    const xs = st.shifts.filter((x) => x.sid === s.id && !x.draft && x.date >= from && x.date < now.date);
    return xs.length ? Math.min(L.AL_DAY_H, Math.round((sum(xs, OS.workH) / xs.length) * 2) / 2) : 4;
  };
  L.lvHours = (st, now, sid, date) => L.lvShiftH(st, sid, date) || L.lvDayH(st, now, L.staffOf(st, sid));

  /* ---------- 一段特休期間：天數、小時、已休、剩下、折算 ---------- */
  const book = (st, s, P, R) => {
    const xs = st.leaves.filter((l) => l.sid === s.id && l.kind === 'annual' && l.st !== 'no' && l.date >= P.from && l.date <= P.to);
    const hours = r1(P.days * L.AL_DAY_H * R.r);
    const used = r1(sum(xs.filter((l) => l.st === 'ok'), (l) => l.h || 0));
    const pend = r1(sum(xs.filter((l) => l.st === 'pending'), (l) => l.h || 0));
    const left = r1(Math.max(0, hours - used));
    return { ...P, hours, used, pend, left, list: xs, pay: Math.round(left * (s.wage || 0)), dayPay: Math.round(L.AL_DAY_H * R.r * (s.wage || 0)) };
  };
  // 一個人的特休：cur 這一段、prev 上一段（結束了，沒休完的要折算）、next 下一段什麼時候開始
  L.alCalc = (st, now, sid) => {
    const s = L.staffOf(st, sid);
    if (!s || s.role === 'owner') return null;
    const R = L.alRatio(st, now, s);
    const out = { sid, name: s.name, hire: s.hire || '', ft: !!s.ft, wage: s.wage || 0, ...R };
    if (!s.hire) return { ...out, noHire: true };
    out.mo = L.monthsBetween(s.hire, now.date);
    const P = L.alPeriodAt(s.hire, now.date);
    if (!P) return { ...out, notYet: true };
    out.next = P.next;
    if (P.none) return out;
    const nt = (st.alNote || {})[sid] || {};
    out.cur = { ...book(st, s, P, R), noted: nt[P.from] || '', noteBy: L.addDays(P.from, L.AL_NOTE_DAYS), daysLeft: dayGap(now.date, P.to) };
    const Q = L.alPeriodAt(s.hire, L.addDays(P.from, -1));
    if (Q && !Q.none) {
      const pd = ((st.alPaid || {})[sid] || {})[Q.from] || null;
      out.prev = { ...book(st, s, Q, R), paid: pd, payBy: L.addDays(Q.to, L.AL_PAY_DAYS) };
      if (pd) { out.prev.left = pd.h; out.prev.pay = pd.amt; }
    }
    return out;
  };
  L.alOf = (st, now, sid) => cached(st, `al${now.date}|${sid}`, () => L.alCalc(st, now, sid));
  L.alAll = (st, now) => cached(st, `alAll${now.date}`, () => L.crew(st).filter((s) => s.role !== 'owner').map((s) => L.alOf(st, now, s.id)).filter(Boolean));
  // 這段期間算不算「用系統之後才開始」：之前的告知、折算當作在系統外處理過
  const sinceUse = (st, date) => date >= (st.created || '0000');

  /* ---------- 今年各假別用了幾天（曆年） ---------- */
  L.lvYear = (st, sid, year, skipId) => {
    const by = {};
    st.leaves.filter((l) => l.sid === sid && l.st !== 'no' && l.id !== skipId && l.date.startsWith(year)).forEach((l) => {
      const k = l.kind || 'none';
      const b = by[k] || (by[k] = { n: 0, h: 0, ok: 0, pend: 0 });
      b.n += 1;
      b.h = r1(b.h + (l.h || 0));
      b[l.st === 'ok' ? 'ok' : 'pend'] += 1;
    });
    return by;
  };
  const nOf = (by, k) => (by[k] ? by[k].n : 0);
  // 病假算到 30 天上限的天數：病假＋一年超過 3 天的生理假（性別平等工作法第 14 條）
  L.sickDays = (by) => nOf(by, 'sick') + Math.max(0, nOf(by, 'period') - 3);

  /* ---------- 一筆請假的工資 ---------- */
  L.lvPay = (st, l) => {
    const K = L.LVK[l.kind];
    const s = L.staffOf(st, l.sid);
    if (!K || !s) return null;
    let rate = K.pay;
    let note = '';
    if (l.kind === 'sick') {
      // 這天之前（同一年）已經用掉的病假天數；超過 30 天的部分不給工資
      const before = st.leaves.filter((x) => x.sid === l.sid && x.st !== 'no' && x.date.slice(0, 4) === l.date.slice(0, 4) && (x.date < l.date || (x.date === l.date && x.id < l.id)));
      const by = {};
      before.forEach((x) => { by[x.kind] = { n: nOf(by, x.kind) + 1 }; });
      const n = L.sickDays(by);
      if (n >= L.LVK.sick.cap) { rate = 0; note = `今年病假已經 ${n} 天，超過 30 天的部分不給工資`; }
    }
    const h = l.h || 0;
    const w = s.wage || 0;
    return { rate, h, wage: w, amt: Math.round(h * w * rate), ded: Math.round(h * w * (1 - rate)), note };
  };
  L.lvPayText = (p) => (!p ? '' : p.rate >= 1 ? `照給工資 ${OS.money(p.amt)}` : p.rate > 0 ? `工資折半 ${OS.money(p.amt)}（少 ${OS.money(p.ded)}）` : `不給工資（少 ${OS.money(p.ded)}）`);

  /* ---------- 申請前檢查：擋下來的原因（block）和要提醒的（warn） ---------- */
  L.lvCheck = (st, now, sid, kind, date, h, skipId) => {
    const K = L.LVK[kind];
    if (!K) return { block: '請選假別', warn: [] };
    const s = L.staffOf(st, sid);
    const warn = [];
    const by = L.lvYear(st, sid, date.slice(0, 4), skipId);
    const mine = st.leaves.filter((l) => l.sid === sid && l.st !== 'no' && l.id !== skipId);
    if (kind === 'annual') {
      if (!s.hire) return { block: '還沒有填到職日，請店長在「人員」填好，才算得出特休', warn };
      const P = L.alPeriodAt(s.hire, date);
      if (!P) return { block: '這天還沒到職', warn };
      if (P.none) return { block: `到職滿 6 個月（${L.md(P.next.from)}）才有特休`, warn };
      const B = book(st, s, P, L.alRatio(st, now, s));
      const can = r1(B.hours - B.used - sum(B.list.filter((l) => l.st === 'pending' && l.id !== skipId), (l) => l.h || 0));
      if (h > can + 0.05) return { block: `特休只剩 ${Math.max(0, can)} 小時（${L.alSpan(P)} 這一年 ${B.hours} 小時），這天要 ${h} 小時`, warn };
      warn.push(`這一年特休 ${B.hours} 小時，請完剩 ${r1(can - h)} 小時（${L.mdY(P.to, now.date)} 到期）`);
    }
    if (kind === 'period' && mine.some((l) => l.kind === 'period' && l.date.slice(0, 7) === date.slice(0, 7))) return { block: '這個月已經請過生理假（每月 1 天），可以改請病假', warn };
    if (kind === 'sick' || (kind === 'period' && nOf(by, 'period') >= 3)) {
      const n = L.sickDays(by);
      if (n >= 30) warn.push(`今年病假已經 ${n} 天（含併入的生理假），超過 30 天的不給工資，可以改用特休或事假`);
      else if (kind === 'sick' && n >= 10) warn.push(`今年病假第 ${n + 1} 天：超過 10 天後，請假規則不再保障不受不利處分`);
    }
    if (kind === 'personal' || kind === 'family') {
      const n = nOf(by, 'personal') + nOf(by, 'family');
      if (n >= 14) warn.push(`今年事假（含家庭照顧假）已經 ${n} 天，超過 14 天上限，店長可以不准`);
      if (kind === 'family' && nOf(by, 'family') >= 7) warn.push('家庭照顧假一年 7 天已經用完，這天算一般事假');
    }
    if (K.per === 'event' && K.cap) {
      const cap = L.lvCap(kind, date);
      const n = mine.filter((l) => l.kind === kind && l.date > L.addDays(date, -365) && l.date <= L.addDays(date, 365)).length;
      if (n >= cap) warn.push(`${K.n}每次 ${cap} 天，前後一年內已經請了 ${n} 天`);
      if (kind === 'marriage' && date >= L.MARRY_NEW && n >= 8) warn.push(`婚假第 ${n + 1} 天：工資照發，店裡可以向勞保局申請補助（發給後 2 年內）`);
    }
    return { block: '', warn };
  };

  /* ---------- 動作 ---------- */
  // 店長補登請假：員工打電話請病假、系統開始用之前已經休過的特休。今天的話，還沒開始、沒打卡的班會移除
  def('leaveLog', 'manager', (st, a, c) => {
    const s = L.staffOf(st, a.sid);
    if (!s || !s.active || s.role === 'owner') no('找不到這個人');
    if (!L.isDate(a.date) || a.date > c.now.date) no('補登只能登記今天或以前；之後的日子請本人申請，或請店長代為申請');
    if (a.date < L.addDays(c.now.date, -400)) no('只能補登 400 天內的請假');
    if (s.hire && a.date < s.hire) no('這天還沒到職');
    if (!L.LVK[a.kind]) no('請選假別');
    if (st.leaves.some((l) => l.sid === s.id && l.date === a.date && l.st !== 'no')) no('這天已經有請假紀錄');
    const gone = a.date === c.now.date ? st.shifts.filter((x) => x.sid === s.id && x.date === a.date && x.s > c.now.min && !st.att.some((t) => t.shift === x.id)) : [];
    const hv = Number(a.h);
    const h = hv > 0 ? Math.min(12, r1(hv)) : gone.length ? Math.min(L.AL_DAY_H, r1(sum(gone, OS.workH))) : L.lvHours(st, c.now, s.id, a.date);
    const k = L.lvCheck(st, c.now, s.id, a.kind, a.date, h);
    if (k.block) no(k.block);
    st.seq.leave += 1;
    const lv = { id: `lv${st.seq.leave}`, sid: s.id, date: a.date, why: L.txt(a.why, 30), st: 'ok', at: c.now.date, by: c.me, kind: a.kind, h, logged: true };
    st.leaves.push(lv);
    st.shifts = st.shifts.filter((x) => !gone.includes(x));
    const p = L.lvPay(st, lv);
    notify(st, c.now, s.id, `【請假】${c.who.name}幫你登記了 ${L.dayLabel(a.date)} ${L.lvName(lv)} ${h} 小時`);
    log(st, c.now, c.who.name, `${c.who.name} 補登請假：${s.name}`, [`${L.dayLabel(a.date)} ${L.lvName(lv)} ${h} 小時`, L.lvPayText(p), ...k.warn,
      gone.length ? `移除今天還沒開始的 ${gone.length} 個班，缺人的話到排班問備用名單` : ''].filter(Boolean));
    return `已登記 ${s.name} ${L.md(a.date)} ${L.lvName(lv)}${gone.length ? `，移除 ${gone.length} 個班` : ''}`;
  });
  // 特休告知（勞基法第 38 條第 3 項、施行細則第 24 條第 2 項）：通知員工這一年有幾天、到什麼時候，記下告知日期
  def('alNotice', 'manager', (st, a, c) => {
    const A = L.alCalc(st, c.now, a.sid);
    if (!A || !A.cur) no(A && A.noHire ? '還沒有填到職日' : '這個人現在還沒有特休');
    const C = A.cur;
    st.alNote = st.alNote || {};
    st.alNote[a.sid] = st.alNote[a.sid] || {};
    if (st.alNote[a.sid][C.from]) no(`已經在 ${L.md(st.alNote[a.sid][C.from])} 告知過了`);
    st.alNote[a.sid][C.from] = c.now.date;
    const hrs = A.r < 1 ? `（兼職照工時比例 ${C.hours} 小時）` : '';
    notify(st, c.now, a.sid, `【特休】你 ${L.alSpan(C)} 這一年有特休 ${C.days} 天${hrs}，已休 ${C.used} 小時、還有 ${C.left} 小時。到排班頁「請假」選「特休」排休；${L.md(C.to)} 前沒休完的會折算工資`);
    log(st, c.now, c.who.name, `${c.who.name} 告知特休：${A.name}`, [`${L.alSpan(C)}：${C.days} 天${hrs}`, `已休 ${C.used} 小時、剩 ${C.left} 小時`,
      dayGap(C.from, c.now.date) > L.AL_NOTE_DAYS ? `超過 30 天才告知（期限 ${L.md(C.noteBy)}）` : `在 30 天期限內（${L.md(C.noteBy)} 前）`, '通知員工，紀錄留存']);
    return `已通知 ${A.name}`;
  });
  // 上一年度沒休完的特休：登記已發給工資（記成支出「薪資補發」），通知員工
  def('alPay', 'manager', (st, a, c) => {
    const A = L.alCalc(st, c.now, a.sid);
    const P = A && A.prev;
    if (!P || P.paid) no(P && P.paid ? '已經登記發給了' : '沒有要折算的特休');
    if (!(P.left > 0)) no('上一年度的特休都休完了');
    st.alPaid = st.alPaid || {};
    st.alPaid[a.sid] = st.alPaid[a.sid] || {};
    st.alPaid[a.sid][P.from] = { date: c.now.date, h: P.left, amt: P.pay, by: c.me };
    if (P.pay > 0 && L.A.expAdd) L.A.expAdd(st, { date: c.now.date, cat: 'wage', amt: P.pay, note: `${A.name} 特休未休 ${P.left} 小時折算` }, c);
    notify(st, c.now, a.sid, `【特休】${L.alSpan(P)} 沒休完的特休 ${P.left} 小時，折算工資 ${OS.money(P.pay)}，會跟薪資一起發`);
    log(st, c.now, c.who.name, `${c.who.name} 登記特休折算：${A.name}`, [`${L.alSpan(P)} 特休 ${P.hours} 小時，休了 ${P.used} 小時`,
      `沒休 ${P.left} 小時 × 時薪 ${OS.money(A.wage)} ＝ ${OS.money(P.pay)}`, c.now.date > P.payBy ? `超過期限 ${L.md(P.payBy)}` : `期限 ${L.md(P.payBy)} 前`, '記進本月支出（薪資補發）']);
    return `已登記 ${A.name} 特休折算 ${OS.money(P.pay)}`;
  });

  /* ---------- 需要處理 ---------- */
  const base = L.staffAlerts;
  L.staffAlerts = (st, D, add) => {
    if (base) base(st, D, add);
    const me = D.me;
    if (!me) return;
    if (!D.mgr) {
      const A = L.alOf(st, D.now, me.id);
      const C = A && A.cur;
      if (C && C.left > 0 && C.daysLeft <= L.AL_SOON) add('mid', 'schedule', `你的特休 ${L.md(C.to)} 到期，還有 ${C.left} 小時`, '到排班頁「請假」選「特休」排休；沒休完的會折算工資', 1, ['alMe', '']);
      return;
    }
    const all = L.alAll(st, D.now);
    all.filter((x) => x.cur && !x.cur.noted && sinceUse(st, x.cur.from)).forEach((x) => {
      const late = D.now.date > x.cur.noteBy;
      add(late ? 'high' : 'mid', 'team', `${x.name}開始有特休 ${x.cur.days} 天，要告知排休`, `${L.md(x.cur.from)} 起；${late ? `已經超過 30 天期限（${L.md(x.cur.noteBy)}）` : `${L.md(x.cur.noteBy)} 前告知（勞基法第 38 條）`}`, 2, ['alNote', x.sid]);
    });
    all.filter((x) => x.prev && !x.prev.paid && x.prev.left > 0 && sinceUse(st, x.prev.to)).forEach((x) => {
      add('high', 'team', `${x.name}上一年度特休沒休 ${x.prev.left} 小時，要折算 ${OS.money(x.prev.pay)}`, `${L.md(x.prev.to)} 到期；${L.md(x.prev.payBy)} 前跟薪資一起發（施行細則第 24-1 條）`, 2, ['alPayDue', x.sid]);
    });
    all.filter((x) => x.cur && x.cur.left > 0 && x.cur.daysLeft <= L.AL_SOON).forEach((x) => {
      add('mid', 'team', `${x.name}特休 ${L.md(x.cur.to)} 到期，還有 ${x.cur.left} 小時沒休`, `先排休；沒休完的到期後要折算約 ${OS.money(x.cur.pay)}`, 2, ['alExp', x.sid]);
    });
    const nh = all.filter((x) => x.noHire);
    if (nh.length) add('info', 'team', `${nh.length} 人還沒填到職日`, `${nh.map((x) => x.name).join('、')}：特休、年資要用到，到「人員」編輯`, 2, ['alNoHire', '']);
  };
})(typeof window !== 'undefined' ? window : globalThis);
