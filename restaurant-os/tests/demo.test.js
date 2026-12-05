/* 試用模式的範例資料：全部用正式營運的動作做出來，要合理、可以重現，「今天的流程」每一步都對得上。 */
import { describe, expect, test } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import vm from 'vm';

const dir = path.join(process.cwd(), 'restaurant-os', 'js');
const ctx = vm.createContext({ console });
['data.js', 'engine.js', 'schedule.js', 'live.js', 'live-demo.js', 'live-why.js', 'live-advice.js'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f }));
const L = ctx.OS.live;
const OS = ctx.OS;
const DAY = '2026-12-05'; // 週六
const at = (h, m = 0) => L.demo.at(DAY, h * 60 + m);
const LUNCH = at(12, 15);
const CLOSE = at(21, 5);

describe('試用模式範例資料', () => {
  const lunch = L.demo.seed(LUNCH);

  test('過去 4 週每天都有日結和盤點；今天還沒日結，先準備好範例數字', () => {
    const days = Object.keys(lunch.sales);
    expect(days.length).toBeGreaterThanOrEqual(28);
    expect(days.every((d) => d < DAY)).toBe(true);
    expect(lunch.counts.length).toBeGreaterThanOrEqual(28);
    expect(lunch.att.length).toBeGreaterThan(150);
    expect(L.validate(lunch)).toBe(true);
    expect(lunch.demo.fill[DAY].orders).toBeGreaterThan(0);
    const avg = days.reduce((n, d) => n + lunch.sales[d].rev / lunch.sales[d].orders, 0) / days.length;
    expect(avg).toBeGreaterThan(195);
    expect(avg).toBeLessThan(225);
  });

  test('同一個時間產生兩次，資料一模一樣', () => {
    expect(JSON.stringify(L.demo.seed(LUNCH))).toBe(JSON.stringify(lunch));
  });

  test('午間尖峰：有人還沒打卡、青菜缺貨在途、1 項任務逾時、請假換班待核准', () => {
    const D = L.derive(lunch, 'u2', LUNCH);
    const t = D.alerts.map((a) => a.text).join('\n');
    expect(t).toMatch(/還沒打卡/);
    expect(t).toMatch(/青菜 低於安全量/);
    expect(t).toMatch(/1 項任務逾時/);
    expect(D.pendingLeaves).toHaveLength(1);
    expect(D.pendingSwaps).toHaveLength(1);
    expect(D.inv.find((i) => i.id === 'veg').inQty).toBeGreaterThan(0);
  });

  test('提醒只給管得到的人：外場看不到低庫存和誰沒打卡，廚房看得到低庫存', () => {
    const floor = L.derive(lunch, 'u4', LUNCH).alerts.map((a) => a.text).join('\n');
    expect(floor).not.toMatch(/低於安全量|還沒打卡/);
    expect(L.derive(lunch, 'u3', LUNCH).alerts.some((a) => /青菜 低於安全量/.test(a.text))).toBe(true);
  });

  test('每個角色都有今天的流程，而且有下一步', () => {
    ['u1', 'u2', 'u3', 'u4'].forEach((sid) => {
      const steps = L.flow(lunch, L.derive(lunch, sid, LUNCH));
      expect(steps.length).toBeGreaterThanOrEqual(3);
      expect(steps.some((x) => x.state !== 'done')).toBe(true);
    });
  });

  test('時間往後撥 = 直接產生到那個時間；打烊時「打烊三步」該做了', () => {
    const st = L.demo.seed(LUNCH);
    L.demo.advance(st, LUNCH, CLOSE);
    expect(JSON.stringify(st)).toBe(JSON.stringify(L.demo.seed(CLOSE)));
    const close = L.flow(st, L.derive(st, 'u2', CLOSE)).find((x) => x.k === 'close');
    expect(close.state).toBe('now');
    expect(close.parts.map((p) => p.done)).toEqual([false, false, false]);
  });

  test('打烊三步：盤點 → 日結 → 照建議叫貨；員工不能叫貨；老闆收到日結通知', () => {
    const st = L.demo.seed(CLOSE);
    const vals = {};
    L.derive(st, 'u2', CLOSE).inv.forEach((i) => { vals[i.id] = i.est; });
    expect(Object.values(vals).every((v) => v != null && v >= 0)).toBe(true);
    L.act(st, 'count', { vals }, 'u2', CLOSE);
    L.act(st, 'dayClose', { date: DAY, ...st.demo.fill[DAY] }, 'u2', CLOSE + 60e3);
    expect(() => L.act(st, 'orderAll', {}, 'u4', CLOSE + 120e3)).toThrow();
    expect(L.act(st, 'orderAll', {}, 'u2', CLOSE + 120e3)).toMatch(/已送出 \d+ 張叫貨單/);
    const D = L.derive(st, 'u2', CLOSE + 180e3);
    expect(L.flow(st, D).find((x) => x.k === 'close').state).toBe('done');
    expect(D.alerts.some((a) => /今天還沒日結/.test(a.text))).toBe(false);
    expect(L.msgFor(st, 'u1').some((m) => /【日結】/.test(m.text) && m.date === DAY)).toBe(true);
    expect(() => L.act(st, 'orderAll', {}, 'u2', CLOSE + 240e3)).toThrow(/沒有建議叫貨/);
  });

  test('叫貨幾點到：昨天晚上叫、今晚才到的，不算已到', () => {
    const now = L.clock(at(12));
    const tonight = { date: '2026-12-04', eta: 21 * 60 + 40 + 1440 };
    expect(L.due(tonight, now)).toBe(21 * 60 + 40);
    expect(L.dueText(tonight, now)).toBe('預計 21:40 到');
    expect(L.dueText({ date: '2026-12-04', eta: 21 * 60 + 40 + 180 }, now)).toBe('預計已到');
    expect(L.dueText({ date: DAY, eta: 21 * 60 + 40 + 1440 }, now)).toBe('預計明天到');
  });

  test('一天兩個班：每個班對到自己的打卡', () => {
    const st = L.demo.seed(CLOSE);
    const D = L.derive(st, 'u2', CLOSE);
    const two = D.today.filter((sh) => D.today.filter((x) => x.sid === sh.sid).length === 2);
    expect(two.length).toBeGreaterThan(0);
    two.forEach((sh) => {
      const a = D.attOf(sh);
      expect(a).toBeTruthy();
      expect(a.in).toBeGreaterThanOrEqual(sh.s - 30);
      expect(a.in).toBeLessThan(sh.e);
    });
  });
});

describe('排班與打卡：店長收店、兩段班、試用角色每天都有班', () => {
  test('AI 排班：店長排收店班（到打烊），登記不行的那天不排', () => {
    const st = L.create({ store: '測試店', ownerName: '老闆', ownerPin: '1234', sample: true, samplePin: '1234' }, L.demo.at('2026-11-30', 8 * 60));
    st.avail.u2 = ['all', 'all', 'all', 'all', 'all', 'off', 'all']; // 週六不行
    L.act(st, 'autoSchedule', { w: 1 }, 'u1', L.demo.at('2026-11-30', 9 * 60));
    const mine = st.shifts.filter((x) => x.sid === 'u2' && x.date >= '2026-12-07' && x.date < '2026-12-14');
    expect(mine).toHaveLength(5);
    expect(mine.every((x) => x.s === 12 * 60 + 30 && x.e === 21 * 60 + 30)).toBe(true);
    expect(mine.some((x) => L.dowOf(x.date) === 5)).toBe(false);
  });

  test('一天兩個班：第一段下班後，流程等第二段上班；全部下班才算完成', () => {
    const mid = at(15);
    const st = L.demo.seed(mid);
    const D = L.derive(st, 'u4', mid);
    expect(D.myToday).toHaveLength(2);
    const f = L.flow(st, D);
    const inS = f.find((x) => x.k === 'in');
    expect(inS.state).not.toBe('done');
    expect(inS.sub).toMatch(/第二段班 17:30/);
    expect(inS.btn.act).toBe('clockIn');
    expect(f.find((x) => x.k === 'out').state).not.toBe('done');
    const end = L.flow(L.demo.seed(CLOSE), L.derive(L.demo.seed(CLOSE), 'u4', CLOSE));
    expect(end.find((x) => x.k === 'in').state).toBe('done');
    expect(end.find((x) => x.k === 'in').btn).toBeNull();
    expect(end.find((x) => x.k === 'out').state).toBe('done');
  });

  test('老闆的打烊三步：店長收店時不催老闆；店長沒排到打烊就提醒老闆做', () => {
    const st = L.demo.seed(CLOSE);
    const own = L.flow(st, L.derive(st, 'u1', CLOSE)).find((x) => x.k === 'close');
    expect(own.sub).toMatch(/店長收店/);
    expect(own.state).toBe('todo');
    st.shifts = st.shifts.filter((x) => !(x.sid === 'u2' && x.date === DAY));
    const alone = L.flow(st, L.derive(st, 'u1', CLOSE)).find((x) => x.k === 'close');
    expect(alone.sub).toMatch(/由你做/);
    expect(alone.state).toBe('now');
  });

  test('一週每一天打開試用，店長、外場、廚房都有班，店長排到打烊', () => {
    for (let k = 0; k < 7; k += 1) {
      const d = L.addDays(DAY, k);
      const ts = L.demo.at(d, 12 * 60 + 15);
      const st = L.demo.seed(ts);
      ['u2', 'u3', 'u4'].forEach((sid) => expect(L.derive(st, sid, ts).myToday.length).toBeGreaterThan(0));
      expect(L.derive(st, 'u2', ts).myToday.some((x) => x.e === 21 * 60 + 30)).toBe(true);
    }
  });
});

describe('財務：支出、固定成本、損益', () => {
  const fresh = () => L.demo.seed(CLOSE);
  const clone = (o) => JSON.parse(JSON.stringify(o));

  test('本月損益：營收 − 食材（叫貨＋臨時採購）− 人力 − 外送抽成 − 其他支出 − 固定成本（照天數攤提）', () => {
    const st = fresh();
    const D = L.derive(st, 'u1', CLOSE);
    const M = D.month;
    const F = D.fin;
    expect(M.food).toBe(M.po + M.buy);
    expect(M.buy).toBeGreaterThan(0);
    expect(F.fixedM).toBe(328099);
    expect(F.n).toBe(M.days.length);
    expect(F.fixed).toBe(Math.round((F.fixedM * F.n) / M.dim));
    expect(F.fee).toBe(Math.round(F.delivRev * 0.3));
    expect(F.net).toBe(M.rev - M.food - M.labor - F.fee - F.other - F.fixed);
    expect(F.other).toBe(st.exp.filter((e) => e.cat !== 'food' && e.date.startsWith(M.pre)).reduce((n, e) => n + e.amt, 0));
    // 每日損益加起來＝本月（固定成本每天一樣）
    // 還沒日結的今天：成本已經算進本月，營收等日結（每日損益列出來，加起來才會對得上）
    expect(F.pend.dates).toEqual([DAY]);
    expect(F.pend.food).toBeGreaterThan(0);
    const closed = F.days.filter((d) => d.net != null);
    expect(closed.length).toBe(F.n);
    expect(Math.round(closed.reduce((n, d) => n + d.net, 0) - F.pend.cost)).toBe(Math.round(M.rev - M.food - M.labor - F.fee - F.other - (F.fixedM / M.dim) * F.n));
    // 損益兩平：變動成本率不變時，營收剛好等於損益兩平就不賺不賠
    expect(F.be * (1 - F.vr) - F.fixedM - F.otherM).toBeCloseTo(0, -1);
    expect(F.projNet).toBe(Math.round(M.proj * (1 - F.vr) - F.otherM - F.fixedM));
  });

  test('上個月：整個月結算，範例店淨利率合理', () => {
    const st = fresh();
    const { M, F, past } = L.finOf(st, L.clock(CLOSE), L.prevMonth(DAY));
    expect(past).toBe(true);
    expect(M.pre).toBe('2026-11');
    expect(F.n).toBe(Object.keys(st.sales).filter((d) => d.startsWith('2026-11')).length);
    expect(F.fixed).toBe(Math.round((F.fixedM * F.n) / 30));
    expect(F.net / M.rev).toBeGreaterThan(0.08);
    expect(F.net / M.rev).toBeLessThan(0.35);
    expect(F.otherM).toBe(F.other);
  });

  test('登記支出：店長、老闆可以；員工不行；金額、類別、日期要對；3,000 元以上通知老闆', () => {
    const st = fresh();
    const D0 = L.derive(st, 'u2', CLOSE);
    expect(() => L.act(st, 'expAdd', { cat: 'util', amt: 500 }, 'u4', CLOSE)).toThrow(/角色/);
    expect(() => L.act(st, 'expAdd', { cat: 'util', amt: 0 }, 'u2', CLOSE)).toThrow(/金額/);
    expect(() => L.act(st, 'expAdd', { cat: 'rent', amt: 500 }, 'u2', CLOSE)).toThrow(/類別/);
    expect(() => L.act(st, 'expAdd', { cat: 'util', amt: 500, date: L.addDays(DAY, 1) }, 'u2', CLOSE)).toThrow(/62/);
    const msgs = st.msgs.length;
    expect(L.act(st, 'expAdd', { cat: 'repair', amt: 3500, note: '冷氣清洗' }, 'u2', CLOSE)).toMatch(/維修設備/);
    expect(st.msgs.length).toBe(msgs + 1);
    expect(st.msgs[0].to).toBe('owner');
    L.act(st, 'expAdd', { cat: 'food', amt: 800, note: '補青蔥' }, 'u2', CLOSE);
    expect(st.msgs.length).toBe(msgs + 1); // 小額不通知
    const D1 = L.derive(st, 'u2', CLOSE);
    expect(D1.fin.other).toBe(D0.fin.other + 3500);
    expect(D1.month.food).toBe(D0.month.food + 800);
    expect(D1.fin.exp[0].note).toBe('補青蔥');
  });

  test('刪除支出：店長只能刪自己登記的，老闆都可以', () => {
    const st = fresh();
    const mine = st.exp.find((e) => e.by === 'u1');
    expect(() => L.act(st, 'expDel', { id: mine.id }, 'u2', CLOSE)).toThrow(/自己/);
    const hers = st.exp.find((e) => e.by === 'u2');
    L.act(st, 'expDel', { id: hers.id }, 'u2', CLOSE);
    L.act(st, 'expDel', { id: mine.id }, 'u1', CLOSE);
    expect(st.exp.some((e) => e.id === hers.id || e.id === mine.id)).toBe(false);
  });

  test('固定成本只有老闆能改；抽成率用百分比、空白保留原本的；最多 12 項', () => {
    const st = fresh();
    expect(() => L.act(st, 'finSet', { fixed: [] }, 'u2', CLOSE)).toThrow(/角色/);
    L.act(st, 'finSet', { fixed: [{ name: '房租', amt: '120000' }, { name: '', amt: 5 }, { name: '保險', amt: 0 }], deliv: '' }, 'u1', CLOSE);
    expect(st.fin).toEqual({ fixed: [{ name: '房租', amt: 120000 }], deliv: 0.3 });
    L.act(st, 'finSet', { fixed: st.fin.fixed, deliv: 25 }, 'u1', CLOSE);
    expect(st.fin.deliv).toBe(0.25);
    expect(() => L.act(st, 'finSet', { fixed: Array.from({ length: 13 }, (_, i) => ({ name: `x${i}`, amt: 1 })) }, 'u1', CLOSE)).toThrow(/12/);
  });

  test('誰看得到什麼：員工看不到支出；店長看不到固定成本和淨利；老闆全部', () => {
    const st = fresh();
    const staff = L.visible(clone(st), 'u4');
    expect(staff.exp).toEqual([]);
    expect(staff.fin.fixed).toEqual([]);
    const mgr = L.visible(clone(st), 'u2');
    expect(mgr.exp.length).toBe(st.exp.length);
    expect(mgr.fin.fixed).toEqual([]);
    expect(mgr.fin.hidden).toBe(true);
    const Dm = L.derive(mgr, 'u2', CLOSE);
    expect(Dm.fin.fixedM).toBe(0);
    expect(Dm.fin.fee).toBe(L.derive(st, 'u1', CLOSE).fin.fee); // 抽成率還是一樣
    expect(L.derive(L.visible(clone(st), 'u4'), 'u4', CLOSE).fin).toBeNull();
    expect(L.why(mgr, Dm, 'pl', '')).toBeNull();
    expect(L.why(mgr, Dm, 'contrib', '')).not.toBeNull();
    expect(L.why(mgr, Dm, 'mRev', '').to.some((r) => r.k === 'pl')).toBe(false);
  });

  test('每個財務數字都點得開，本月和上個月都可以，一路連到淨利', () => {
    const st = fresh();
    const D = L.derive(st, 'u1', CLOSE);
    const prev = L.prevMonth(DAY);
    ['pl', 'plProj', 'breakEven', 'expM', 'fee', 'fixedM', 'contrib', 'mRev', 'mFood', 'mLabor', 'prime'].forEach((k) => {
      [
        '', prev].forEach((a) => {
        const n = L.why(st, D, k, a);
        expect(n).not.toBeNull();
        expect(n.calc.length).toBeGreaterThan(0);
        expect(n.value).not.toMatch(/NaN|undefined/);
        n.calc.forEach((x) => expect(x).not.toMatch(/NaN|undefined|null/));
      });
    });
    Object.keys(L.EXP).forEach((c) => expect(L.why(st, D, 'expCat', `${c}|${prev}`).value).toMatch(/NT\$/));
    const pl = L.why(st, D, 'pl', prev);
    expect(pl.title).toMatch(/11 月淨利/);
    expect(pl.from.map((r) => r.k)).toEqual(['mRev', 'mFood', 'mLabor', 'fee', 'expM', 'fixedM']);
    expect(pl.from.every((r) => r.a === prev)).toBe(true);
    expect(L.why(st, D, 'finDay', D.fin.days.find((d) => d.net != null).date).value).toMatch(/NT\$/);
    expect(L.why(st, D, 'finDay', DAY).value).toBe('還沒日結');
    const row = L.map(st, D).find((r) => r.title === '成本 → 淨利');
    expect(row.nodes.map((x) => x.k)).toEqual(['mFood', 'mLabor', 'prime', 'fee', 'expM', 'fixedM', 'pl', 'plProj', 'breakEven']);
  });

  test('照這個速度會虧就提醒老闆（店長看不到）；還沒設定固定成本也提醒', () => {
    const st = fresh();
    L.act(st, 'finSet', { fixed: [{ name: '房租', amt: 2000000 }] }, 'u1', CLOSE);
    const al = L.derive(st, 'u1', CLOSE).alerts.find((a) => a.view === 'finance');
    expect(al.text).toMatch(/本月會虧/);
    expect(al.lvl).toBe('high');
    expect(L.derive(st, 'u2', CLOSE).alerts.some((a) => a.view === 'finance')).toBe(false);
    L.act(st, 'finSet', { fixed: [] }, 'u1', CLOSE);
    expect(L.derive(st, 'u1', CLOSE).alerts.find((a) => a.view === 'finance').text).toMatch(/固定成本/);
  });
});

describe('建議：用這家店自己的資料算出來', () => {
  const fresh = () => L.demo.seed(CLOSE);
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const r100 = (x) => Math.round(x / 100) * 100;
  const LV = { high: 0, mid: 1, low: 2 };
  const find = (D, p) => D.advice.find((x) => x.id.startsWith(p));

  test('範例店有缺人、弱的星期幾、用量異常、外送、臨時採購、遲到、客單價、多排、供應商、任務、SOP 這些建議', () => {
    const st = fresh();
    const D = L.derive(st, 'u1', CLOSE);
    const kinds = D.advice.map((x) => x.id.split(':')[0]);
    expect(kinds).toEqual(expect.arrayContaining(['short', 'dow', 'odd', 'deliv', 'buy', 'late', 'ticket', 'extra', 'sup', 'task', 'sop']));
    expect(new Set(D.advice.map((x) => x.id)).size).toBe(D.advice.length);
    D.advice.forEach((x) => {
      expect(L.ADV_AREA[x.area]).toBeTruthy();
      expect(L.ADV_LVL[x.lvl]).toBeTruthy();
      expect(x.calc.length).toBeGreaterThan(0);
      expect(x.how.length).toBeGreaterThan(0);
      expect(x.go.text).toBeTruthy();
      expect(x.go.act || x.go.view).toBeTruthy();
      [x.title, x.text, ...x.calc, ...x.how].forEach((t) => expect(t).not.toMatch(/NaN|undefined|null|Infinity/));
      if (x.kind === 'none') expect(x.imp).toBe(0);
      else expect(x.imp).toBeGreaterThan(0);
      if (x.why) expect(L.why(st, D, x.why[0], x.why[1])).not.toBeNull();
      if (x.go.act === 'why') expect(L.why(st, D, x.go.k, x.go.a)).not.toBeNull();
      expect(x.mark).toBeNull();
      // 每一則都點得開「怎麼算」
      const n = L.why(st, D, 'adv', x.id);
      expect(n.calc).toEqual(x.calc);
      expect(n.title).toContain(x.title);
      if (x.why) expect(n.from[0].label).toBe(L.why(st, D, x.why[0], x.why[1]).title);
    });
    // 先急的；同一級可以賺或省的照金額排
    D.advice.slice(1).forEach((b, i) => {
      const a = D.advice[i];
      expect(LV[a.lvl]).toBeLessThanOrEqual(LV[b.lvl]);
      if (a.lvl === b.lvl && a.kind === 'gain' && b.kind === 'gain') expect(a.imp).toBeGreaterThanOrEqual(b.imp);
    });
    expect(D.advice[0].id).toMatch(/^short:/);
    expect(D.advice[0].lvl).toBe('high');
    // 店長也看得到（不含只有老闆能看的）
    expect(L.derive(st, 'u2', CLOSE).advice.map((x) => x.id)).toEqual(D.advice.map((x) => x.id));
  });

  test('金額怎麼算：月初資料太少就用上個月整月；外送、市場採購、供應商、用量異常都照公式', () => {
    const st = fresh();
    const D = L.derive(st, 'u1', CLOSE);
    const { M, F } = L.finOf(st, L.clock(CLOSE), L.prevMonth(DAY));
    expect(D.month.days.length).toBeLessThan(14);
    const deliv = find(D, 'deliv:');
    expect(deliv.id).toBe(`deliv:${M.pre}`);
    expect(deliv.imp).toBe(r100(F.delivRev * 0.1 * (1 - F.rate)));
    const buys = F.exp.filter((e) => e.cat === 'food');
    const top = buys.reduce((o, e) => { o[e.note] = (o[e.note] || 0) + 1; return o; }, {});
    const often = Object.keys(top).filter((k) => top[k] >= 8);
    expect(find(D, 'buy:').imp).toBe(r100(buys.filter((e) => often.includes(e.note)).reduce((n, e) => n + e.amt, 0) * 0.1));
    const sup = Object.values(F.sup).sort((a, b) => b.cost - a.cost)[0];
    expect(sup.cost / M.po).toBeGreaterThanOrEqual(0.4);
    expect(find(D, 'sup:').imp).toBe(r100(sup.cost * 0.02));
    const veg = D.inv.find((i) => i.id === 'veg');
    expect(find(D, 'odd:veg:').imp).toBe(r100((veg.last - veg.avg) * veg.cost * 30));
    const short = find(D, 'short:');
    expect(short.kind).toBe('cost');
    expect(short.why).toEqual(['wkSlots', 1]);
    const cov = OS.sched.coverage(D.v, 1).flat();
    const ph = cov.reduce((n, c) => n + Math.max(0, c.short), 0);
    expect(short.text).toContain(`共缺 ${ph} 人次`);
    expect(short.imp).toBe(r100(ph * 196 * 4.33));
  });

  test('「多排」只動剛好在那個小時開始或結束的班：照建議改完，多排的格子變少，也不會變成缺人', () => {
    const st = fresh();
    const D = L.derive(st, 'u2', CLOSE);
    const ex = find(D, 'extra:');
    expect(ex.fix.length).toBeGreaterThan(0);
    expect(new Set(ex.fix.map((f) => f.id)).size).toBe(ex.fix.length);
    const before = OS.sched.coverage(D.v, 1).flat();
    ex.fix.forEach((f) => L.act(st, 'editShift', { id: f.id, s: f.s, e: f.e }, 'u2', CLOSE));
    const D2 = L.derive(st, 'u2', CLOSE);
    const after = OS.sched.coverage(D2.v, 1).flat();
    expect(find(D2, 'extra:')).toBeUndefined();
    const extra = (cs) => cs.reduce((n, c) => n + Math.max(0, c.extra), 0);
    const shortN = (cs) => cs.reduce((n, c) => n + Math.max(0, c.short), 0);
    expect(extra(after)).toBeLessThan(extra(before));
    expect(shortN(after)).toBe(shortN(before));
    expect(after.every((c, i) => c.short <= before[i].short)).toBe(true);
  });

  test('只有店長和老闆有建議；員工連「已處理」的紀錄也看不到', () => {
    const st = fresh();
    L.act(st, 'adviceMark', { id: 'sop:x', st: 'skip', title: 'SOP' }, 'u2', CLOSE);
    const staff = L.visible(clone(st), 'u4');
    expect(staff.adv).toEqual({});
    expect(L.derive(staff, 'u4', CLOSE).advice).toBeNull();
    expect(L.derive(L.visible(clone(st), 'u3'), 'u3', CLOSE).advice).toBeNull();
    expect(L.visible(clone(st), 'u2').adv).toEqual(st.adv);
  });

  test('採用、略過、放回：員工不行；標過的建議帶著是誰、哪天處理的', () => {
    const st = fresh();
    const id = L.derive(st, 'u2', CLOSE).advice[0].id;
    expect(() => L.act(st, 'adviceMark', { id, st: 'done' }, 'u4', CLOSE)).toThrow(/角色/);
    expect(() => L.act(st, 'adviceMark', { id, st: 'maybe' }, 'u2', CLOSE)).toThrow(/採用或略過/);
    expect(() => L.act(st, 'adviceMark', { id: '', st: 'done' }, 'u2', CLOSE)).toThrow(/建議/);
    expect(L.act(st, 'adviceMark', { id, st: 'done', title: '下週缺人' }, 'u2', CLOSE)).toMatch(/採用/);
    expect(st.adv[id]).toEqual({ st: 'done', by: 'u2', date: DAY, title: '下週缺人' });
    const D = L.derive(st, 'u1', CLOSE);
    expect(D.advice.find((x) => x.id === id).mark.st).toBe('done');
    expect(D.advice.filter((x) => !x.mark).length).toBe(D.advice.length - 1);
    expect(st.log[0].text).toMatch(/採用建議/);
    L.act(st, 'adviceMark', { id, st: 'skip' }, 'u1', CLOSE);
    expect(st.adv[id].st).toBe('skip');
    expect(L.act(st, 'adviceMark', { id, st: 'undo' }, 'u1', CLOSE)).toMatch(/待處理/);
    expect(st.adv[id]).toBeUndefined();
    // 90 天前的紀錄會清掉
    st.adv.old = { st: 'done', by: 'u1', date: L.addDays(DAY, -120), title: 'x' };
    L.act(st, 'adviceMark', { id, st: 'done' }, 'u1', CLOSE);
    expect(st.adv.old).toBeUndefined();
  });

  test('漏了日結：有人上班卻沒登記營收，列成「先處理」', () => {
    const st = fresh();
    const y = L.addDays(DAY, -1);
    delete st.sales[y];
    const x = find(L.derive(st, 'u2', CLOSE), 'close:');
    expect(x.id).toBe(`close:${y}`);
    expect(x.lvl).toBe('high');
    expect(x.go).toEqual({ text: '去補日結', view: 'sales' });
  });

  test('房租太高、星期幾低於損益兩平：只有老闆看得到', () => {
    const st = fresh();
    L.act(st, 'finSet', { fixed: [{ name: '房租', amt: 500000 }, { name: '其他', amt: 300000 }] }, 'u1', CLOSE);
    const own = L.derive(st, 'u1', CLOSE);
    const rent = find(own, 'rent:');
    expect(rent.area).toBe('money');
    expect(rent.title).toMatch(/房租占營收/);
    expect(find(own, 'dow:').lvl).toBe('high');
    expect(find(own, 'dow:').how[0]).toMatch(/公休/);
    const mgr = L.derive(L.visible(clone(st), 'u2'), 'u2', CLOSE);
    expect(find(mgr, 'rent:')).toBeUndefined();
    expect(find(mgr, 'dow:').lvl).toBe('mid');
  });
});
