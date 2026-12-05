/* 試用模式的範例資料：全部用正式營運的動作做出來，要合理、可以重現，「今天的流程」每一步都對得上。 */
import { describe, expect, test } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import vm from 'vm';

const dir = path.join(process.cwd(), 'restaurant-os', 'js');
const ctx = vm.createContext({ console });
['data.js', 'engine.js', 'schedule.js', 'live.js', 'live-demo.js', 'live-why.js'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f }));
const L = ctx.OS.live;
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
