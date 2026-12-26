/* 建議：用這家店自己的資料，找出可以改善的地方，算出每月影響多少錢、怎麼做、連到哪個數字。
   L.advice(st, D) → [{ id, area, lvl, title, text, imp, kind, calc[], how[], why:[k, a], go, mark }]
   kind：gain＝每月可以多賺或省下、cost＝要多花（但能補上缺口）、none＝不直接是錢。
   只用 live.js 已經算好的資料；店長看到的是伺服器已經過濾過的那一份。id 帶著週或月份，換週、換月會重新出現。 */
(function (root) {
  const OS = root.OS;
  const L = OS.live;
  const Sch = OS.sched;
  const { money, pct, sum, hm } = OS;
  const WK = 4.33; // 一個月約 4.33 週
  L.ADV_AREA = { labor: '人力', food: '食材', sales: '營收', floor: '現場', cust: '客訴', money: '財務' };
  L.ADV_LVL = { high: '先處理', mid: '值得做', low: '有空再做' };
  const LV = { high: 0, mid: 1, low: 2 };
  const wd = (d) => `週${OS.WEEK[d]}`;
  const name = (st, id) => (L.staffOf(st, id) || { name: '（已離職）' }).name;
  const r100 = (x) => Math.round(x / 100) * 100;
  const hours = (hs) => {
    const s = [...new Set(hs)].sort((a, b) => a - b);
    const parts = [];
    s.forEach((h) => { const last = parts[parts.length - 1]; if (last && last[1] === h - 1) last[1] = h; else parts.push([h, h]); });
    return parts.map(([a, b]) => `${hm(a * 60)}–${hm((b + 1) * 60)}`).join('、');
  };

  L.advice = function advice(st, D) {
    if (!D.mgr) return [];
    const out = [];
    const add = (o) => out.push({ calc: [], how: [], kind: 'none', imp: 0, ...o });
    const now = D.now;
    // 月份的規律：本月日結 14 天以上用本月，不然用上個月整月（月初幾天的數字太少）
    const pm = L.finOf(st, now, L.prevMonth(now.date));
    const B = D.month.days.length >= 14 || !pm.M.days.length ? { M: D.month, F: D.fin, a: '', label: '本月' } : { M: pm.M, F: pm.F, a: pm.M.pre, label: `${+pm.M.pre.slice(5)} 月` };
    const rev = B.M.rev;
    const foodR = rev ? B.M.food / rev : 0.32;
    const feeR = rev ? B.F.fee / rev : 0;
    const keep = 1 - foodR - feeR; // 多賣 1 元，扣掉食材和抽成剩多少（人力不跟著加）
    const crew = L.crew(st);
    const part = crew.filter((s) => !s.ft && s.wage);
    const partWage = part.length ? Math.min(...part.map((s) => s.wage)) : 196;

    /* ---------- 人力：缺人、多排、兼職超時、加班 ---------- */
    const w = Sch.shifts(D.v, 1).length ? 1 : 0;
    const wl = w ? '下週' : '本週';
    const mon = D.dates[w][0];
    const from = w ? 0 : now.dow + 1; // 本週只看還沒到的日子
    const cov = Sch.coverage(D.v, w).flat().filter((c) => c.d >= from);
    const short = cov.filter((c) => c.short > 0);
    const shortPH = sum(short, (c) => c.short);
    if (shortPH >= 3) {
      const byH = {};
      short.forEach((c) => { byH[c.h] = (byH[c.h] || 0) + c.short; });
      const top = Object.entries(byH).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([h]) => +h);
      const days = [...new Set(short.filter((c) => top.includes(c.h)).map((c) => c.d))];
      const worst = short.slice().sort((x, y) => y.short - x.short)[0];
      const cost = r100(shortPH * partWage * WK);
      const lr = rev && B.M.labor > 0 && B.M.days.length >= 7 ? B.M.labor / rev : null; // 資料太少不比
      const slow = D.cmp ? D.cmp.r30.filter((c) => c.cat === 'slow') : [];
      const slowIn = slow.filter((c) => top.includes(Math.floor(c.t / 60)));
      add({
        id: `short:${mon}`, area: 'labor', lvl: shortPH >= 10 ? 'high' : 'mid', kind: 'cost', imp: cost,
        title: `${wl}${hours(top)} 常缺人`,
        text: `${wl}有 ${short.length} 個時段人不夠，共缺 ${shortPH} 人次，集中在 ${hours(top)}（${days.length === 7 ? '每天' : days.map(wd).join('、')}）。最缺的是${wd(worst.d)} ${worst.h}:00：預估 ${worst.f} 單、需要 ${worst.need} 人、只排了 ${worst.sched} 人。${lr != null && lr < 0.25 ? `${B.label}人力成本只占營收 ${pct(lr, 1)}，比常見的 25%–35% 低，加人還有空間。` : ''}${slowIn.length ? `近 30 天「出餐太慢」的客訴 ${slow.length} 件，${slowIn.length} 件就在這段時間。` : ''}`,
        calc: [`缺人的時段：需要人數 − 排了的人數，加起來 ${shortPH} 人次（每個時段 1 小時）`, `補上的成本 ≈ ${shortPH} 小時 × 兼職時薪 ${money(partWage)} × ${WK} 週 ＝ 每月 ${money(cost)}`,
          '需要人數＝每小時預估單量 ÷ 每人每小時可處理的單量（設定裡改）'],
        how: [`找一位 ${hours(top)} 的兼職，${days.length >= 6 ? '幾乎每天' : `每週 ${days.length} 天`}（在「人員」新增員工）`, '或請現有兼職把可上班時段加上這段時間（在「人員」的可上班時段改）', `再按「排班」的 AI 排班重排${wl}，看紅色格子有沒有變少`],
        why: ['wkSlots', w], go: { text: `看${wl}排班`, act: 'goWeek', w },
      });
    }
    const extra = cov.filter((c) => c.extra >= 2);
    if (extra.length) {
      // 只動「剛好在這個小時開始或結束」的班：晚一點上班或早一點下班，這一格就少 1 人，前後的尖峰不受影響
      const list = Sch.shifts(D.v, w).filter((sh) => !sh.draft || w);
      const moves = [];
      extra.forEach((c) => {
        const slot = c.h * 60 + 30;
        const on = list.filter((sh) => sh.d === c.d && Sch.covers(sh, c.h));
        const opts = [
          ...on.filter((sh) => sh.s > slot - 60 && (c.h + 1) * 60 < sh.e - 120).map((sh) => ({ sh, kind: 's', to: (c.h + 1) * 60, min: (c.h + 1) * 60 - sh.s })),
          ...on.filter((sh) => sh.e <= slot + 60 && slot > sh.s + 120).map((sh) => ({ sh, kind: 'e', to: slot - 30, min: sh.e - (slot - 30) })),
        ].sort((x, y) => x.min - y.min);
        let n = 0;
        opts.forEach((o) => { if (n < c.extra - 1 && !moves.some((x) => x.sh.id === o.sh.id)) { moves.push({ ...o, c }); n += 1; } }); // 同一個班只動一次
      });
      const wage = (sh) => (L.staffOf(st, sh.sid) || {}).wage || partWage;
      const perWeek = sum(moves, (o) => (o.min / 60) * wage(o.sh));
      const gain = r100(perWeek * WK);
      if (gain > 0) {
        const big = extra.slice().sort((x, y) => y.extra - x.extra)[0];
        add({
          id: `extra:${mon}`, area: 'labor', lvl: gain >= 5000 ? 'mid' : 'low', kind: 'gain', imp: gain,
          title: `${wl}有 ${extra.length} 個時段多排 2 人以上`,
          text: `${extra.map((c) => `${wd(c.d)} ${c.h}:00 排 ${c.sched} 人、需要 ${c.need} 人`).join('；')}。`,
          calc: [...moves.map((o) => `${wd(o.c.d)} ${name(st, o.sh.sid)} ${hm(o.sh.s)}–${hm(o.sh.e)} → ${o.kind === 's' ? `${hm(o.to)} 上班` : `${hm(o.to)} 下班`}：少 ${o.min} 分鐘 × ${money(wage(o.sh))}`),
            `每週省 ${money(perWeek)} × ${WK} 週 ＝ 每月 ${money(gain)}（每個時段留 1 人當緩衝）`],
          how: [...moves.slice(0, 4).map((o) => `${wd(o.c.d)}：${name(st, o.sh.sid)}的班改成 ${o.kind === 's' ? `${hm(o.to)}–${hm(o.sh.e)}` : `${hm(o.sh.s)}–${hm(o.to)}`}`), '在排班頁點那個班就能改時間；改完看熱圖，確認尖峰沒有變成缺人'],
          why: ['cov', `${D.dates[w][big.d]}|${big.h}`], go: { text: `去改${wl}排班`, act: 'goWeek', w },
          fix: moves.map((o) => ({ id: o.sh.id, s: o.kind === 's' ? o.to : o.sh.s, e: o.kind === 'e' ? o.to : o.sh.e })),
        });
      }
    }
    const law = Sch.law(D.v, w);
    law.issues.filter((x) => x.rule === '超過兼職約定時數').forEach((x) => add({
      id: `cap:${mon}:${x.sid}`, area: 'labor', lvl: 'mid', title: `${name(st, x.sid)}${wl}超過約定時數`,
      text: `${x.text}。兼職超過約定，容易累、也容易離職。`,
      calc: [`${wl}排班加總 ${law.per[x.sid].hours} 小時（扣掉休息時間）`],
      how: ['把多出來的班換給還有時數的人（排班頁點那個班就能改）', '或先問本人願不願意多上，再調整約定時數（在「人員」改）'],
      why: ['wkLaw', w], go: { text: `看${wl}排班`, act: 'goWeek', w },
    }));
    const ot = Object.entries(law.per).filter(([, p]) => p.ot > 0);
    if (ot.length) {
      const cost = r100(sum(ot, ([, p]) => p.otPay || 0) * WK);
      add({
        id: `ot:${mon}`, area: 'labor', lvl: 'mid', kind: 'gain', imp: cost, title: `${wl}有加班：${ot.map(([sid, p]) => `${name(st, sid)} ${p.ot} 小時`).join('、')}`,
        text: '加班費前 2 小時要多付 1/3、再 2 小時多付 2/3（勞基法第 24 條），而且每月有 46 小時上限。',
        calc: [...ot.map(([sid, p]) => { const w = (L.staffOf(st, sid) || {}).wage || 0; return `${name(st, sid)}：${p.ot1} 小時 × ${money(w)} × 0.34${p.ot2 ? ` ＋ ${p.ot2} 小時 × ${money(w)} × 0.67` : ''} ＝ ${money(p.otPay || 0)}`; }), `× ${WK} 週 ＝ 每月多付 ${money(cost)}`],
        how: ['把加班的那幾小時排給還有時數的兼職', '全職每天排滿 8 小時就好，尖峰用兼職補'],
        why: ['wkLaw', w], go: { text: `看${wl}排班`, act: 'goWeek', w },
      });
    }
    const lr = rev && B.M.days.length >= 7 ? B.M.labor / rev : null;
    if (lr != null && lr > 0.35) {
      add({
        id: `labor:${B.M.pre}`, area: 'labor', lvl: 'high', kind: 'gain', imp: r100((lr - 0.32) * rev), title: `人力成本占營收 ${pct(lr, 1)}，偏高`,
        text: `${B.label}人力 ${money(B.M.labor)}、營收 ${money(rev)}。常見是 25%–35%。`,
        calc: [`降到 32%：(${pct(lr, 1)} − 32%) × 營收 ${money(rev)} ＝ 每月 ${money((lr - 0.32) * rev)}`],
        how: ['先看排班熱圖「多 2 人以上」的時段', '離峰時段（14:00–17:00）少排 1 人', '如果是營收太低，先看「營收」類的建議'],
        why: ['mLabor', B.a], go: { text: '看人力成本', act: 'why', k: 'mLabor', a: B.a },
      });
    }

    /* ---------- 食材：臨時採購、供應商、用量異常、食材成本率 ---------- */
    const buys = B.F.exp.filter((e) => e.cat === 'food');
    const byNote = {};
    buys.forEach((e) => { const k = e.note || '臨時採購'; byNote[k] = byNote[k] || { n: 0, amt: 0 }; byNote[k].n += 1; byNote[k].amt += e.amt; });
    const often = Object.entries(byNote).filter(([, x]) => x.n >= 8).sort((x, y) => y[1].amt - x[1].amt);
    if (often.length) {
      const tot = sum(often, ([, x]) => x.amt);
      const gain = r100(tot * 0.1);
      add({
        id: `buy:${B.M.pre}`, area: 'food', lvl: gain >= 5000 ? 'mid' : 'low', kind: 'gain', imp: gain,
        title: '天天在市場買的東西，改成固定叫貨',
        text: `${B.label}${often.map(([k, x]) => `「${k}」買了 ${x.n} 次、共 ${money(x.amt)}`).join('；')}。臨時採購占食材成本 ${pct(B.M.buy / Math.max(1, B.M.food))}。`,
        calc: [`常買的合計 ${money(tot)}`, `改成供應商固定配送，批發價通常便宜 10%–15%；用 10% 估：${money(tot)} × 10% ＝ 每月 ${money(gain)}`, '另外省下每天跑市場的時間'],
        how: ['在「庫存叫貨」把這幾樣新增成食材，設定安全量和供應商', '請現有的蔬菜供應商一起配送，市場只補臨時缺的', '下個月看「財務」的臨時採購有沒有下降'],
        why: ['expCat', `food|${B.a}`], go: { text: '新增食材', act: 'ingNew' },
      });
    }
    const sup = Object.entries(B.F.sup).sort((x, y) => y[1].cost - x[1].cost)[0];
    if (sup && B.M.po && sup[1].cost / B.M.po >= 0.4 && sup[1].cost >= 30000) {
      const gain = r100(sup[1].cost * 0.02);
      add({
        id: `sup:${B.M.pre}`, area: 'food', lvl: 'low', kind: 'gain', imp: gain, title: `跟${sup[0]}談價格`,
        text: `${B.label}叫貨有 ${pct(sup[1].cost / B.M.po)} 給${sup[0]}（${sup[1].n} 張、${money(sup[1].cost)}），量大又穩定，有議價空間。`,
        calc: [`${money(sup[1].cost)} × 2% ＝ 每月 ${money(gain)}`],
        how: [`帶著近 3 個月的叫貨量跟${sup[0]}談 2%–3% 折扣或免運`, '同樣的品項找第二家報價，比價格也比品質', '談好後在「庫存叫貨」更新單價'],
        why: ['mFood', B.a], go: { text: '看食材成本', act: 'why', k: 'mFood', a: B.a },
      });
    }
    D.inv.filter((i) => i.odd).forEach((i) => {
      const lastC = st.counts.filter((c) => c.vals[i.id] != null).slice(-1)[0];
      const more = i.last - i.avg;
      const gain = r100(more * i.cost * 30);
      add({
        id: `odd:${i.id}:${lastC ? lastC.date : ''}`, area: 'food', lvl: 'mid', kind: 'gain', imp: gain, title: `${i.name}用量比平常多 ${pct(more / i.avg)}`,
        text: `上次盤點用了 ${OS.qty(i.last, i.unit)}，平常一天 ${OS.qty(i.avg, i.unit)}。可能是份量變大、報廢，或驗收少收。`,
        calc: [`多用 ${OS.qty(more, i.unit)} × 單價 ${money(i.cost)} ＝ 一天多 ${money(more * i.cost)}`, `如果每天都這樣，一個月多花 ${money(gain)}`],
        how: ['問廚房：份量、報廢、員工餐有沒有變', '看驗收：這幾天的到貨數量對不對', '明天盤點再看一次，回到平常就沒事'],
        why: ['ing', i.id], go: { text: '看庫存', view: 'stock' },
      });
    });
    const fr = rev && B.M.days.length >= 7 ? B.M.food / rev : null;
    if (fr != null && fr > 0.38) {
      add({
        id: `food:${B.M.pre}`, area: 'food', lvl: 'high', kind: 'gain', imp: r100((fr - 0.33) * rev), title: `食材成本占營收 ${pct(fr, 1)}，偏高`,
        text: `${B.label}食材 ${money(B.M.food)}、營收 ${money(rev)}。常見是 28%–35%。`,
        calc: [`降到 33%：(${pct(fr, 1)} − 33%) × 營收 ${money(rev)} ＝ 每月 ${money((fr - 0.33) * rev)}`],
        how: ['先看用量異常的食材和報廢', '對一次標準份量（SOP-05）', '成本最高的幾道菜考慮調價'],
        why: ['mFood', B.a], go: { text: '看食材成本', act: 'why', k: 'mFood', a: B.a },
      });
    }

    /* ---------- 營收：外送定價、弱的星期幾、客單價 ---------- */
    if (rev && B.F.delivRev / rev >= 0.05 && B.F.rate >= 0.2) {
      const gain = r100(B.F.delivRev * 0.1 * (1 - B.F.rate));
      add({
        id: `deliv:${B.M.pre}`, area: 'sales', lvl: gain >= 5000 ? 'mid' : 'low', kind: 'gain', imp: gain, title: '外送價格調高 10%',
        text: `${B.label}外送營收 ${money(B.F.delivRev)}（占 ${pct(B.F.delivRev / rev)}），平台抽 ${pct(B.F.rate)}：每賣 100 元只拿到 ${Math.round(100 - B.F.rate * 100)} 元。外送價格比店內高 10%–15% 很常見。`,
        calc: [`外送營收 ${money(B.F.delivRev)} × 10% ＝ 多 ${money(B.F.delivRev * 0.1)}`, `扣掉抽成 ${pct(B.F.rate)}：× ${pct(1 - B.F.rate)} ＝ 每月 ${money(gain)}（假設單量不變）`],
        how: ['在外送平台把價格調高約 10%（店內價格不變）', '做 1–2 個外送限定套餐（主餐＋飲料＋小菜）', '店內和自取多推「自取」，自取不用抽成'],
        why: ['fee', B.a], go: { text: '看外送抽成', act: 'why', k: 'fee', a: B.a },
      });
    }
    const recent = Object.keys(st.sales).filter((d) => d < now.date).sort().slice(-28);
    if (recent.length >= 21) {
      const dows = OS.WEEK.map((_, d) => { const ds = recent.filter((x) => L.dowOf(x) === d); return { d, n: ds.length, avg: ds.length ? sum(ds, (x) => st.sales[x].rev) / ds.length : null }; }).filter((x) => x.n);
      const all = sum(recent, (x) => st.sales[x].rev) / recent.length;
      const weak = dows.filter((x) => x.avg < all * 0.9).sort((x, y) => x.avg - y.avg);
      if (weak.length) {
        const gain = r100(sum(weak, (x) => x.avg * 0.1) * keep * WK);
        const own = D.rank >= 3 && !B.F.hidden && D.fin && D.fin.beDay;
        const below = own ? weak.filter((x) => x.avg < D.fin.beDay) : [];
        const nx = (d) => { for (let k = 1; k <= 7; k += 1) { const x = L.addDays(now.date, k); if (L.dowOf(x) === d) return x; } return now.date; };
        add({
          id: `dow:${now.date.slice(0, 7)}`, area: 'sales', lvl: below.length ? 'high' : 'mid', kind: 'gain', imp: gain,
          title: `${weak.map((x) => wd(x.d)).join('、')}客人比較少`,
          text: `近 4 週平均每天 ${money(all)}；${weak.map((x) => `${wd(x.d)} ${money(x.avg)}（少 ${pct(1 - x.avg / all)}）`).join('、')}。${below.length ? `${below.map((x) => wd(x.d)).join('、')}還低於損益兩平（每天 ${money(D.fin.beDay)}），開門反而虧。` : ''}`,
          calc: [`這幾天營收各多 10%：${weak.map((x) => money(x.avg * 0.1)).join(' ＋ ')}`, `× 扣掉食材和抽成後剩 ${pct(keep)} × ${WK} 週 ＝ 每月 ${money(gain)}`, '人力不用多排，所以不扣人力'],
          how: [...(below.length ? [`${below.map((x) => wd(x.d)).join('、')}考慮公休或只開午餐`] : []), `做「${wd(weak[0].d)}限定」：例如加 NT$30 送小菜、第二碗半價`, `這幾天晚班少排 1 人（看排班的需要人數）`, '兩週後在「報表」比較這幾天的營收'],
          why: ['fc', nx(weak[0].d)], go: { text: '看每日營收', view: 'sales' },
        });
      }
    }
    const tick = (M) => { const o = sum(M.days, (d) => st.sales[d].orders); return o ? M.rev / o : null; };
    const tNow = tick(D.month);
    const tPrev = tick(pm.M);
    const orders = sum(B.M.days, (d) => st.sales[d].orders) * (B.M.dim / Math.max(1, B.M.days.length));
    if (tNow != null && tPrev != null && D.month.days.length >= 3 && tNow < tPrev) {
      const gain = r100(orders * 0.1 * 35 * (1 - foodR));
      add({
        id: `ticket:${now.date.slice(0, 7)}`, area: 'sales', lvl: 'low', kind: 'gain', imp: gain, title: `客單價從 ${money(tPrev)} 降到 ${money(tNow)}：推加點`,
        text: `本月平均每單 ${money(tNow)}，上個月 ${money(tPrev)}（少 ${pct(1 - tNow / tPrev, 1)}）。一個月約 ${Math.round(orders).toLocaleString('en-US')} 單。`,
        calc: [`如果 1 成客人加點一樣 NT$35 的小菜或飲料：${Math.round(orders).toLocaleString('en-US')} 單 × 10% × NT$35 ＝ ${money(orders * 0.1 * 35)}`, `扣掉食材 ${pct(foodR)}：每月約 ${money(gain)}`],
        how: ['點餐時主動問一句「要不要加滷蛋或小菜？」', '菜單上把加點品放在主餐旁邊，標 NT$30–40', '兩週後在「報表」看客單價'],
        why: ['mRev', ''], go: { text: '看本月營收', act: 'why', k: 'mRev', a: '' },
      });
    }

    /* ---------- 現場：日結漏做、遲到、任務常逾時、SOP 缺口 ---------- */
    const miss = Array.from({ length: 6 }, (_, k) => L.addDays(now.date, -(k + 1))).filter((d) => !st.sales[d] && st.att.some((a) => a.date === d));
    if (miss.length) {
      add({
        id: `close:${miss[0]}`, area: 'floor', lvl: 'high', title: `${miss.map((d) => L.md(d)).join('、')} 沒有日結`,
        text: '那幾天有人上班，但沒有登記營收和單數。預估、排班、損益都會偏掉。',
        calc: ['有打卡、沒有日結的日子（過去 6 天）'],
        how: ['照 POS 日結表補登（報表頁的日期可以選過去 31 天）', '打烊三步照順序做：盤點 → 日結 → 叫貨'],
        why: ['sale', miss[0]], go: { text: '去補日結', view: 'sales' },
      });
    }
    const since = L.addDays(now.date, -30);
    const lates = {};
    st.att.filter((a) => a.date >= since && a.late > 5).forEach((a) => { lates[a.sid] = lates[a.sid] || { n: 0, m: 0 }; lates[a.sid].n += 1; lates[a.sid].m += a.late; });
    const lateP = Object.entries(lates).filter(([, x]) => x.n >= 3).sort((x, y) => y[1].n - x[1].n);
    if (lateP.length) {
      add({
        id: `late:${now.date.slice(0, 7)}`, area: 'floor', lvl: 'mid', title: `${lateP.length} 位同事近 30 天遲到 3 次以上`,
        text: `${lateP.map(([sid, x]) => `${name(st, sid)} ${x.n} 次（平均 ${Math.round(x.m / x.n)} 分）`).join('、')}。開店前和尖峰前少一個人，備料和出餐都會被拖到。`,
        calc: ['打卡時間比班表晚 5 分鐘以上算遲到，近 30 天'],
        how: ['找本人聊：是交通、上一份工作，還是班表時間不合', '真的趕不上，就把可上班時段改晚 30 分鐘，排班會跟著調', '說明遲到規則（HR-01），之後再犯照規則處理'],
        why: null, go: { text: '看打卡紀錄', view: 'team' }, // 依據就是打卡紀錄本身
      });
    }
    const ds = Object.keys(st.done).filter((d) => d < now.date).sort().slice(-14);
    if (ds.length >= 7) {
      const bad = st.tasks.filter((t) => !t.date).map((t) => ({ t, n: ds.filter((d) => { const x = st.done[d][t.id]; return !x || x.at > t.due + 10; }).length })).filter((x) => x.n >= 3).sort((x, y) => y.n - x.n);
      if (bad.length) {
        add({
          id: `task:${D.mon0}`, area: 'floor', lvl: 'low', title: `「${bad[0].t.title}」常常晚做`,
          text: `近 ${ds.length} 天：${bad.slice(0, 3).map((x) => `「${x.t.title}」（${hm(x.t.due)}）有 ${x.n} 天晚做或沒做`).join('、')}。`,
          calc: ['比預定時間晚 10 分鐘以上，或那天沒打勾，算一次'],
          how: [`看是誰負責、${hm(bad[0].t.due)} 是不是剛好最忙`, '把時間調到比較空的時段（在「設定」改每日任務）', '或改給另一組做'],
          why: ['tasks', ''], go: { text: '去改每日任務', view: 'settings' },
        });
      }
    }
    const gap = st.qa.filter((q) => !q.doc && q.date >= since);
    if (gap.length) {
      add({
        id: `sop:${gap[0].id}`, area: 'floor', lvl: 'low', title: `員工問了 ${gap.length} 個知識中心查不到的問題`,
        text: gap.slice(0, 3).map((q) => `「${q.q}」（${name(st, q.who)}，${L.md(q.date)}）`).join('、'),
        calc: ['近 30 天在知識中心問了、但找不到 SOP 的問題'],
        how: ['到「知識中心」新增一份 SOP，寫 3–5 個步驟就好', '下次有人問同樣的問題，就會直接找到答案'],
        why: null, go: { text: '新增 SOP', act: 'docNew' },
      });
    }

    /* ---------- 客訴：同一類近 30 天 3 件以上 ---------- */
    const HOW = {
      slow: ['尖峰前 30 分鐘把湯和常點的配料先備好（SOP-02 尖峰前補料）', '出餐慢的時候先上飲料或小菜，告訴客人大約還要幾分鐘', '午餐尖峰補人：看「缺人」那一則建議或排班熱圖的紅色格子'],
      food: ['每批湯底先試味道，照標準份量出餐（SOP-05）', '問廚房最近食材或供應商有沒有換', '把這幾件客訴給廚房看，晨會說明'],
      service: ['晨會照 SOP-06 外場服務流程，練一次迎賓、點餐、結帳的說法', '找當班的人了解當時的狀況', '把常遇到的情況補進 SOP（知識中心）'],
      clean: ['尖峰後指定一個人收桌擦桌', '把桌面、地面巡檢加進每日任務', '看是哪個時段：人少的時候先顧現場'],
      order: ['出餐前對單：品項、份數、加點', '外送單出餐前再對一次（加進每日任務）', '點餐時複誦一次（SOP-06）'],
      deliv: ['湯品加封膜或分裝', '外送出餐前檢查餐具、飲料、附餐', '把外送平台的備餐時間調準'],
      bill: ['結帳時唸一次品項和金額', '日結時對發票和現金', '菜單價格和 POS 對一次'],
      other: ['把這幾件客訴給全員看，找共同的原因', '寫成 SOP，下次照做'],
    };
    (D.cmp ? D.cmp.repeat : []).forEach((r) => {
      const hrs = {};
      r.list.forEach((c) => { const h = Math.floor(c.t / 60); hrs[h] = (hrs[h] || 0) + 1; });
      const top = Object.entries(hrs).sort((x, y) => y[1] - x[1])[0];
      const causes = {};
      r.list.filter((c) => c.fix).forEach((c) => { causes[c.fix.cause] = (causes[c.fix.cause] || 0) + 1; });
      const cause = Object.entries(causes).sort((x, y) => y[1] - x[1])[0];
      const comp = sum(r.list.filter((c) => c.fix), (c) => c.fix.amt);
      const open = r.list.filter((c) => c.st !== 'done').length;
      add({
        id: `cmp:${r.cat}:${now.date.slice(0, 7)}`, area: 'cust', lvl: r.n >= 5 ? 'high' : 'mid',
        title: `「${L.CMP_CAT[r.cat]}」客訴近 30 天 ${r.n} 件`,
        text: `${top && top[1] >= 2 ? `${top[1]} 件在 ${top[0]}:00–${+top[0] + 1}:00。` : ''}${cause ? `結案的原因最多是「${L.CMP_CAUSE[cause[0]]}」（${cause[1]} 件）。` : ''}${comp ? `已經補償 ${money(comp)}。` : ''}${open ? `還有 ${open} 件沒結案。` : ''}`,
        calc: ['近 30 天同一類 3 件以上就列出來', ...r.list.slice(0, 4).map((c) => `${L.md(c.date)} ${hm(c.t)} ${L.CMP_CH[c.ch]}：${L.cmpCut(c.text, 16)}`)],
        how: HOW[r.cat] || HOW.other,
        why: ['cmpCat', r.cat], go: { text: '看客訴', view: 'cmp' },
      });
    });

    /* ---------- 財務（老闆）：房租占比 ---------- */
    if (D.rank >= 3 && D.fin && !D.fin.hidden && rev) {
      const rent = sum((D.fin.items || []).filter((f) => /房租|租金/.test(f.name)), (f) => f.amt);
      const monthRev = B.label === '本月' ? D.month.proj : rev;
      if (rent && monthRev && rent / monthRev > 0.15) {
        add({
          id: `rent:${now.date.slice(0, 7)}`, area: 'money', lvl: 'mid', title: `房租占營收 ${pct(rent / monthRev, 1)}，偏高`,
          text: `每月房租 ${money(rent)}、營收約 ${money(monthRev)}。常見是 8%–15%。`,
          calc: [`${money(rent)} ÷ ${money(monthRev)} ＝ ${pct(rent / monthRev, 1)}`],
          how: ['續約前先談租金，或談幾個月的免租裝修期', '提高營收：外送、加點、弱的星期幾做活動'],
          why: ['fixedM', ''], go: { text: '看固定成本', act: 'why', k: 'fixedM', a: '' },
        });
      }
    }

    /* ---------- 財務（老闆）：固定成本裡的勞健保雇主負擔，跟照班表估算的差太多（live-staffing.js 的 L.insEst） ---------- */
    if (D.rank >= 3 && D.fin && !D.fin.hidden && L.insEst) {
      const E = L.insEst(st, now);
      const items = (D.fin.items || []).filter((f) => /勞健保|勞保|健保|勞退/.test(f.name));
      const set = sum(items, (f) => f.amt);
      const gap = E.total - set;
      if (E.rows.length && E.total > 0 && Math.abs(gap) >= Math.max(3000, E.total * 0.2)) {
        add({
          id: `ins:${now.date.slice(0, 7)}`, area: 'money', lvl: gap > 0 ? 'high' : 'low',
          title: set ? `固定成本的勞健保填 ${money(set)}，照班表估算每月約 ${money(E.total)}` : `固定成本還沒放勞健保雇主負擔（每月約 ${money(E.total)}）`,
          text: gap > 0 ? `少算 ${money(gap)}：淨利、損益兩平會看起來比實際好。` : `多算 ${money(-gap)}：可能有人沒有在店裡加保，或這一項放了別的費用。`,
          calc: [`${E.rows.length} 位員工：勞保＋就保 ${money(E.er.li + E.er.ei)}、職災＋墊償 ${money(E.er.occ + E.er.fund)}、健保 ${money(E.er.nhi)}、勞退 ${money(E.er.pen)}`, `合計每月約 ${money(E.total)}`,
            set ? `固定成本填的：${items.map((f) => `${f.name} ${money(f.amt)}`).join('、')}` : '固定成本沒有勞健保這一項', `差 ${money(Math.abs(gap))}`],
          how: ['對一下勞保局、健保署寄來的繳款單（勞退在勞保局的同一張或另一張）', '到「財務」把固定成本的勞健保改成繳款單上的合計'],
          why: ['insM', ''], go: { text: '看勞健保怎麼算', act: 'why', k: 'insM', a: '' },
        });
      }
    }

    /* ---------- 人力：特休快到期、上一年度沒休完要折算（live-leave.js 的 L.alAll） ---------- */
    if (L.alAll) {
      const A = L.alAll(st, now);
      const soon = A.filter((x) => x.cur && x.cur.left > 0 && x.cur.daysLeft <= 60);
      if (soon.length) {
        const pay = sum(soon, (x) => x.cur.pay);
        add({
          id: `alSoon:${now.date.slice(0, 7)}`, area: 'labor', lvl: soon.some((x) => x.cur.daysLeft <= L.AL_SOON) ? 'mid' : 'low', kind: 'gain', imp: pay,
          title: `${soon.map((x) => x.name).join('、')}的特休 60 天內到期，還有 ${sum(soon, (x) => x.cur.left)} 小時沒休`,
          text: `到期沒休完要另外折算工資約 ${money(pay)}；排在離峰、人力有多的日子休，不用找人代班，這筆就省下來。`,
          calc: soon.map((x) => `${x.name}：${L.md(x.cur.to)} 到期，剩 ${x.cur.left} 小時 × ${money(x.wage)} ＝ ${money(x.cur.pay)}`),
          how: ['看排班頁的人力熱圖，挑人力有多的日子', '跟本人約好日子，請本人在排班頁申請「特休」', '真的排不開，雙方可以約定遞延到下一年（下一年度終結還沒休的再折算）'],
          why: ['alExp', soon[0].sid], go: { text: '看特休', view: 'team' },
        });
      }
      const owe = A.filter((x) => x.prev && !x.prev.paid && x.prev.left > 0 && x.prev.to >= (st.created || ''));
      if (owe.length) {
        add({
          id: `alOwe:${now.date.slice(0, 7)}`, area: 'money', lvl: 'high', kind: 'cost', imp: sum(owe, (x) => x.prev.pay),
          title: `上一年度沒休完的特休要折算 ${money(sum(owe, (x) => x.prev.pay))}`,
          text: '年度終結沒休完的特休要發工資（勞基法第 38 條第 4 項），最晚年度終結後 30 天跟薪資一起發；沒發會被勞檢開罰。',
          calc: owe.map((x) => `${x.name}：${x.prev.left} 小時 × ${money(x.wage)} ＝ ${money(x.prev.pay)}（${L.md(x.prev.payBy)} 前）`),
          how: ['這次發薪一起發', '發了到人員頁按「登記已發」，會記成支出「薪資補發」'],
          why: ['alPayDue', owe[0].sid], go: { text: '去登記', view: 'team' },
        });
      }
    }

    const marks = st.adv || {};
    return out.map((x) => ({ ...x, mark: marks[x.id] || null }))
      .sort((x, y) => LV[x.lvl] - LV[y.lvl] || (y.kind === 'gain' ? y.imp : 0) - (x.kind === 'gain' ? x.imp : 0));
  };
}(typeof window !== 'undefined' ? window : globalThis));
