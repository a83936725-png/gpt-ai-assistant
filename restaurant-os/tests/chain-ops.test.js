/* 加盟連鎖第二階段：權利金對帳單、巡店稽核、總部 SOP／菜單同步、中央採購、總部人員與權限、單店升級。
   金額要對得上加盟店自己的財務頁；看不到的資料不在資料裡；每個動作都照角色擋。 */
import { describe, expect, test } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import vm from 'vm';

const dir = path.join(process.cwd(), 'restaurant-os', 'js');
const ctx = vm.createContext({ console });
['data.js', 'engine.js', 'schedule.js', 'live.js', 'live-staffing.js', 'live-leave.js', 'live-law.js', 'live-reviews.js', 'live-plus.js', 'live-demo.js', 'live-why.js', 'live-why-hr.js', 'live-why-sched.js', 'live-why-law.js', 'live-plus-why.js', 'live-advice.js', 'live-chain.js', 'live-chain-ops.js'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f }));
const L = ctx.OS.live;
const C = L.chain;
const DAY = '2026-12-06';
const TS = L.demo.at(DAY, 12 * 60 + 15);
const NOW = L.clock(TS);
const copy = (x) => JSON.parse(JSON.stringify(x));
const base = C.seed(TS);
const fresh = () => copy(base);
const sum = (a, f) => a.reduce((n, x) => n + f(x), 0);
const allOk = (bad = {}) => Object.fromEntries(C.AUDIT_ITEMS.map((x) => [x.id, bad[x.id] || 'ok']));
const bad = /NaN|undefined|Infinity/;

describe('對帳單', () => {
  test('範例：11 月兩家加盟店都開了；台中已收款、板橋有疑問；直營店不開', () => {
    const { meta, states } = base;
    expect(states.s1.hq.bills).toEqual([]);
    const s2 = states.s2.hq.bills[0];
    const s3 = states.s3.hq.bills[0];
    expect([s2.mon, s3.mon]).toEqual(['2026-11', '2026-11']);
    expect(s3.st).toBe('paid');
    expect(s2.st).toBe('ask');
    expect(s2.ask.note).toMatch(/分兩期/);
    const v = C.billView(meta, states, NOW);
    expect(v.mon).toBe('2026-11');
    expect(v.due).toBe('2026-12-10');
    expect(v.rows.map((r) => r.id)).toEqual(['s2', 's3']);
    expect(v.tot.total).toBe(s2.total + s3.total);
    expect(v.tot.paid).toBe(s3.total);
    expect(JSON.stringify(v)).not.toMatch(bad);
  });

  test('金額：權利金＋行銷基金＝營收 ×7%（跟財務頁同一筆）；物料款＝那個月叫中央廚房的貨（到貨照實收）', () => {
    const { states } = base;
    ['s2', 's3'].forEach((id) => {
      const st = states[id];
      const b = st.hq.bills[0];
      const days = Object.keys(st.sales).filter((d) => d.startsWith('2026-11'));
      const rev = sum(days, (d) => st.sales[d].rev);
      expect(b.rev).toBe(rev);
      expect(b.days).toBe(days.length);
      expect(b.roy).toBe(Math.round(rev * 0.05));
      expect(b.roy + b.mktAmt).toBe(Math.round(rev * 0.07));
      const pos = st.pos.filter((p) => p.sup === C.CK && p.date.startsWith('2026-11'));
      expect(pos.length).toBeGreaterThan(0);
      expect(b.cenN).toBe(pos.length);
      expect(b.cen).toBe(Math.round(sum(pos, (p) => (p.st === 'arrived' ? (p.cost * (p.got == null ? p.qty : p.got)) / p.qty : p.cost))));
      expect(b.total).toBe(b.roy + b.mktAmt + b.cen);
    });
  });

  test('流程：總部回覆重開 → 加盟主確認 → 分次收款 → 收齊；每一步通知加盟主、寫進紀錄', () => {
    const { meta, states } = fresh();
    expect(() => C.act(meta, states, 'hqBill', { mon: '2026-12' }, TS, 'h1')).toThrow(/還沒結束/);
    const r = C.act(meta, states, 'hqBill', { store: 's2', mon: '2026-11', note: '可以分兩期：12/10、12/25 各一半' }, TS, 'h1');
    expect(r.msg).toBe('已重開 1 家的 11 月對帳單');
    const st = states.s2;
    const b = st.hq.bills[0];
    expect(b.st).toBe('sent');
    expect(L.msgFor(st, 'u1')[0].text).toMatch(/對帳單已更新：可以分兩期/);
    // 已經開過的不會重複開
    expect(() => C.act(meta, states, 'hqBill', { mon: '2026-11' }, TS, 'h1')).toThrow(/都已經開立了/);
    // 員工、店長不能確認，加盟主可以
    expect(() => L.act(st, 'billOk', { id: b.id }, 'u2', TS)).toThrow();
    L.act(st, 'billOk', { id: b.id }, 'u1', TS);
    expect(b.st).toBe('ok');
    expect(() => C.act(meta, states, 'hqBillPaid', { store: 's2', id: b.id, amt: b.total + 1 }, TS, 'h1')).toThrow(/收款金額/);
    const half = Math.round(b.total / 2);
    const p1 = C.act(meta, states, 'hqBillPaid', { store: 's2', id: b.id, amt: half, how: 'transfer' }, TS, 'h1');
    expect(p1.msg).toBe(`已登記，板橋店還差 ${ctx.OS.money(b.total - half)}`);
    expect(b.st).toBe('part');
    const p2 = C.act(meta, states, 'hqBillPaid', { store: 's2', id: b.id, amt: b.total - half, how: 'cash' }, TS, 'h1');
    expect(p2.msg).toBe('板橋店已收齊');
    expect(b.st).toBe('paid');
    expect(b.hist.map((h) => h.text).join('\n')).toMatch(/重開[\s\S]*確認[\s\S]*已收齊/);
    expect(() => C.act(meta, states, 'hqBillPaid', { store: 's2', id: b.id, amt: 1 }, TS, 'h1')).toThrow(/收齊/);
  });

  test('逾期：過了 10 號沒收齊就提醒總部', () => {
    const { meta, states } = fresh();
    const late = L.clock(L.demo.at('2026-12-11', 600));
    const v = C.billView(meta, states, late);
    expect(v.tot.overN).toBe(1);
    const flags = C.opsFlags(meta, states, late, 'admin');
    expect(flags.find((f) => f.k === 'billOver')).toMatchObject({ id: 's2', lvl: 'high', go: 'hqBills' });
  });

  test('看得到誰：對帳單只有加盟主（老闆）看得到；店長和員工的資料裡是空的', () => {
    const st = base.states.s2;
    expect(L.visible(st, 'u1').hq.bills.length).toBe(1);
    expect(L.visible(st, 'u2').hq.bills).toEqual([]);
    expect(L.visible(st, 'u4').hq.bills).toEqual([]);
    expect(L.visible(st, 'u4').hq.audits).toEqual([]);
    expect(L.visible(st, 'u2').hq.audits.length).toBeGreaterThan(0);
  });
});

describe('巡店稽核', () => {
  test('範例：信義 93、板橋 79、台中 86；板橋 3 項改善：1 項結案、1 項等確認、1 項逾期', () => {
    const { meta, states } = base;
    expect(['s1', 's2', 's3'].map((id) => states[id].hq.audits[0].score)).toEqual([93, 79, 86]);
    expect(C.grade(93)).toBe('優良');
    expect(C.grade(79)).toBe('合格');
    expect(C.grade(60)).toBe('待改善');
    const av = C.auditView(meta, states, NOW);
    const s2 = av.fixes.filter((f) => f.id === 's2');
    expect(s2.map((f) => f.st).sort()).toEqual(['done', 'open']);
    expect(s2.find((f) => f.st === 'open').over).toBe(true);
    expect(states.s2.hq.audits[0].fixes.map((f) => f.st).sort()).toEqual(['done', 'ok', 'open']);
  });

  test('評分：14 項都要勾；分數＝合格 ÷（合格＋不合格），不適用不算；不合格的變成改善事項', () => {
    const { meta, states } = fresh();
    expect(() => C.act(meta, states, 'hqAudit', { store: 's1', res: { a1: 'ok' } }, TS, 'h1')).toThrow(/還有 13 項沒有勾/);
    const res = allOk({ b1: 'bad', c1: 'na', e3: 'bad' });
    const r = C.act(meta, states, 'hqAudit', { store: 's1', res, notes: { b1: '冰箱 9 度' } }, TS, 'h1');
    expect(r.msg).toBe('信義店 巡店完成：85 分，2 項改善已通知店長');
    const a = states.s1.hq.audits[0];
    expect(a.score).toBe(Math.round((11 / 13) * 100));
    expect(a.fixes.map((f) => [f.item, f.text, f.due])).toEqual([['b1', '冰箱 9 度', L.addDays(DAY, 3)], ['e3', C.AUDIT_ITEMS.find((x) => x.id === 'e3').t, L.addDays(DAY, 3)]]);
    expect(L.msgFor(states.s1, 'u2')[0].text).toMatch(/巡店/);
  });

  test('改善：員工不能回報；店長回報 → 督導退回要寫原因（期限延 2 天）→ 再回報 → 確認結案', () => {
    const { meta, states } = fresh();
    C.act(meta, states, 'hqAudit', { store: 's2', res: allOk({ b1: 'bad' }) }, TS, 'h2');
    const st = states.s2;
    const aid = st.hq.audits[0].id;
    expect(() => L.act(st, 'auditFix', { aid, item: 'b1', note: '好了' }, 'u4', TS)).toThrow();
    expect(() => L.act(st, 'auditFix', { aid, item: 'b1', note: '' }, 'u2', TS)).toThrow();
    L.act(st, 'auditFix', { aid, item: 'b1', note: '請廠商來修' }, 'u2', TS);
    expect(() => C.act(meta, states, 'hqAuditOk', { store: 's2', aid, item: 'b1', ok: false }, TS, 'h2')).toThrow(/退回要寫原因/);
    C.act(meta, states, 'hqAuditOk', { store: 's2', aid, item: 'b1', ok: false, note: '請拍溫度計照片' }, TS, 'h2');
    const f = st.hq.audits[0].fixes[0];
    expect(f).toMatchObject({ st: 'open', due: L.addDays(DAY, 2) });
    L.act(st, 'auditFix', { aid, item: 'b1', note: '已拍照，4 度' }, 'u2', TS);
    C.act(meta, states, 'hqAuditOk', { store: 's2', aid, item: 'b1', ok: true }, TS, 'h2');
    expect(f.st).toBe('ok');
    expect(() => C.act(meta, states, 'hqAuditOk', { store: 's2', aid, item: 'b1', ok: true }, TS, 'h2')).toThrow(/結案/);
  });

  test('督導只能巡負責的門市', () => {
    const { meta, states } = fresh();
    expect(() => C.act(meta, states, 'hqAudit', { store: 's1', res: allOk() }, TS, 'h2')).toThrow(/不是你負責的/);
  });
});

describe('總部 SOP 和菜單同步', () => {
  test('範例：SOP-05 冬季版 v4.1 已推到 3 家；已讀 9/9、3/9、5/9', () => {
    const lv = C.libView(base.meta, base.states, NOW);
    const d = lv.docs.find((x) => x.id === 'SOP-05');
    expect(d.ver).toBe('v4.1');
    expect(d.upd.chg).toBe(C.WINTER.chg);
    expect(d.acks.map((a) => `${a.n}/${a.of}`)).toEqual(['9/9', '3/9', '5/9']);
  });

  test('更新 SOP：要寫改了什麼；版本加 0.1；每家店都換、全員通知、已讀歸零；門市不能改總部版本', () => {
    const { meta, states } = fresh();
    const d = meta.lib.docs.find((x) => x.id === 'SOP-01');
    const next = `v${(Number(d.ver.slice(1)) + 0.1).toFixed(1)}`;
    const arg = { id: d.id, title: d.title, cat: d.cat, steps: `${d.steps.join('\n')}\n量冰箱溫度` };
    expect(() => C.act(meta, states, 'hqDoc', arg, TS, 'h1')).toThrow(/改了什麼/);
    expect(() => C.act(meta, states, 'hqDoc', { ...arg, chg: '量冰箱' }, TS, 'h2')).toThrow(/督導不能做這件事/);
    const r = C.act(meta, states, 'hqDoc', { ...arg, chg: '開店前量冰箱溫度' }, TS, 'h1');
    expect(r.changed).toEqual(['s1', 's2', 's3']);
    expect(d.ver).toBe(next);
    ['s1', 's2', 's3'].forEach((id) => {
      const x = states[id].docs.find((y) => y.id === 'SOP-01');
      expect(x).toMatchObject({ ver: next, hq: true });
      expect(x.upd).toMatchObject({ chg: '開店前量冰箱溫度', ack: [] });
      expect(x.steps[x.steps.length - 1]).toBe('量冰箱溫度');
    });
    const st = states.s2;
    expect(() => L.act(st, 'docSave', { id: 'SOP-01', title: 'x', steps: 'y' }, 'u1', TS)).toThrow(/總部統一/);
    L.act(st, 'docAck', { id: 'SOP-01' }, 'u4', TS);
    expect(st.docs.find((y) => y.id === 'SOP-01').upd.ack).toEqual(['u4']);
    // 員工自己的「要讀」清單少一份
    const D = L.derive(st, 'u4', TS);
    expect(D.hq.docs.some((x) => x.id === 'SOP-01')).toBe(false);
  });

  test('菜單：售價可以設「幾月幾日起」，到那天各店自動換；試用的番茄牛肉麵 12/15 起 220', () => {
    const { meta, states } = fresh();
    const m2 = meta.lib.menu.find((m) => m.id === 'm2');
    expect(m2.next).toEqual({ price: 220, from: '2026-12-15' });
    expect(C.priceOn(m2, DAY)).toBe(210);
    expect(C.priceOn(m2, '2026-12-15')).toBe(220);
    const old = meta.lib.menu.find((m) => m.id === 'm1');
    const was = old.price;
    expect(() => C.act(meta, states, 'hqMenu', { id: 'm1', name: old.name, price: 0 }, TS, 'h1')).toThrow(/售價/);
    const r = C.act(meta, states, 'hqMenu', { id: 'm1', name: old.name, cat: old.cat, price: was + 10, from: '2027-01-01', portion: '牛腱 120g' }, TS, 'h1');
    expect(r.changed).toEqual(['s1', 's2', 's3']);
    const D = L.derive(states.s3, 'u1', TS);
    expect(D.hq.menu.find((m) => m.id === 'm1')).toMatchObject({ price: was, now: was, next: { price: was + 10, from: '2027-01-01' } });
    const later = L.derive(states.s3, 'u1', L.demo.at('2027-01-02', 600));
    expect(later.hq.menu.find((m) => m.id === 'm1').now).toBe(was + 10);
    expect(L.msgFor(states.s3, 'u4')[0].text).toMatch(/1\/1 起/);
    // 停售：每家店的菜單都拿掉
    C.act(meta, states, 'hqMenu', { id: 'm1', off: true }, TS, 'h1');
    expect(states.s2.menu.some((m) => m.id === 'm1')).toBe(false);
  });
});

describe('中央採購', () => {
  test('揀貨單：各店叫中央廚房的貨加總；出貨後門市廚房收到通知、叫貨單標出貨', () => {
    const { meta, states } = fresh();
    const sv = C.supply(meta, states, NOW);
    expect(sv.wait.length).toBe(12);
    expect(sv.stores).toBe(3);
    sv.pick.forEach((p) => expect(p.qty).toBeCloseTo(sum(p.by, (b) => b.qty), 6));
    expect(() => C.act(meta, states, 'hqShip', {}, TS, 'h2')).toThrow(/督導不能做這件事/);
    const r = C.act(meta, states, 'hqShip', { store: 's2' }, TS, 'h3');
    expect(r.msg).toBe('已出貨 1 家 4 張，門市會收到通知');
    expect(states.s2.pos.filter((p) => p.sup === C.CK && p.st === 'sent').every((p) => p.ship && p.ship.by === '陳師傅')).toBe(true);
    expect(L.msgFor(states.s2, 'u5')[0].text).toMatch(/【中央廚房】已出貨 4 張/);
    const r2 = C.act(meta, states, 'hqShip', {}, TS, 'h3');
    expect(r2.msg).toBe('已出貨 2 家 8 張，門市會收到通知');
    expect(() => C.act(meta, states, 'hqShip', {}, TS, 'h3')).toThrow(/沒有待出貨/);
    expect(C.supply(meta, states, NOW).ship.length).toBe(12);
  });
});

describe('總部人員與權限', () => {
  test('每個角色的頁面和資料：督導看不到權利金和對帳、只看負責的店；中央廚房沒有總覽', () => {
    const { meta, states } = base;
    const ad = C.view(meta, states, TS, 'h1');
    const sup = C.view(meta, states, TS, 'h2');
    const ck = C.view(meta, states, TS, 'h3');
    expect(ad.pages).toEqual(C.HPAGES.admin);
    expect(ad.bills && ad.audits && ad.supply && ad.lib).toBeTruthy();
    expect(sup.pages).toEqual(['hq', 'hqStores', 'hqAudit', 'hqLib']);
    expect(sup.bills).toBeUndefined();
    expect(sup.supply).toBeUndefined();
    expect(sup.meta.stores.map((s) => s.id)).toEqual(['s2', 's3']);
    expect(sup.dash.rows.every((k) => k.roy == null && k.royAll == null)).toBe(true);
    expect(sup.dash.tot.royAll).toBeNull();
    expect(sup.meta.team.every((m) => m.pin === undefined && m.hasPin === undefined)).toBe(true);
    expect(ck.pages).toEqual(['hqSupply', 'hqLib']);
    expect(ck.dash).toBeUndefined();
    expect(ck.flags.every((f) => f.k === 'ship')).toBe(true);
    [ad, sup, ck].forEach((v) => { const j = JSON.stringify(v); expect(j).not.toMatch(bad); expect(j).not.toMatch(/"pin"|demo\$/); });
  });

  test('總覽的「需要總部處理」：對帳疑問、逾期改善、待出貨、SOP 已讀不足都在，點了到對的頁面', () => {
    const flags = C.view(base.meta, base.states, TS, 'h1').dash.flags;
    const k = (x) => flags.filter((f) => f.k === x);
    expect(k('billAsk')[0]).toMatchObject({ id: 's2', go: 'hqBills', title: '板橋店對 11 月對帳單有疑問' });
    expect(k('fixOver')[0]).toMatchObject({ id: 's2', go: 'hqAudit', lvl: 'high' });
    expect(k('fixWait')[0].go).toBe('hqAudit');
    expect(k('ship')[0]).toMatchObject({ go: 'hqSupply', title: '中央廚房待出貨：3 家 12 張' });
    expect(k('ack').length).toBeGreaterThan(0);
    expect(flags.findIndex((f) => f.lvl === 'high')).toBe(0);
  });

  test('權限表：每個總部動作都有誰能做；角色不對就擋', () => {
    const { meta, states } = fresh();
    Object.keys(C.OPS).forEach((type) => expect([type, Array.isArray(C.HPERM[type])]).toEqual([type, true]));
    expect(() => C.act(meta, states, 'hqBill', {}, TS, 'h2')).toThrow(/督導不能做這件事/);
    expect(() => C.act(meta, states, 'hqAudit', { store: 's2', res: allOk() }, TS, 'h3')).toThrow(/中央廚房不能做這件事/);
    expect(() => C.act(meta, states, 'hqTeam', { name: 'x', role: 'sup' }, TS, 'h2')).toThrow(/督導不能做這件事/);
    expect(() => C.act(meta, states, 'hqOpenStore', { short: 'x', owner: 'y' }, TS, 'h3')).toThrow(/中央廚房不能做這件事/);
  });

  test('總部人員：正式版新增要給 PIN；至少留一位總部管理；不能停用自己；角色改了舊登入失效', () => {
    const { meta, states } = fresh();
    meta.demo = false;
    expect(() => C.act(meta, states, 'hqTeam', { name: '林督導', role: 'sup' }, TS, 'h1')).toThrow(/PIN/);
    C.act(meta, states, 'hqTeam', { name: '林督導', role: 'sup', stores: ['s3', 'nope'], pinHash: 'x' }, TS, 'h1');
    const m = meta.team[meta.team.length - 1];
    expect(m).toMatchObject({ id: 'h4', role: 'sup', stores: ['s3'], pinTemp: true, tv: 1 });
    expect(C.scope(meta, m)).toEqual(['s3']);
    C.act(meta, states, 'hqTeam', { id: 'h4', name: '林督導', role: 'admin' }, TS, 'h1');
    expect(m.tv).toBe(2);
    expect(() => C.act(meta, states, 'hqTeamOff', { id: 'h1' }, TS, 'h1')).toThrow(/不能停用自己/);
    C.act(meta, states, 'hqTeamOff', { id: 'h4' }, TS, 'h1');
    expect(() => C.act(meta, states, 'hqTeam', { id: 'h1', name: '周總監', role: 'sup' }, TS, 'h1')).toThrow(/至少要留一位總部管理/);
    expect(() => C.act(meta, states, 'hqOwnerPin', { store: 's2' }, TS, 'h1')).toThrow(/臨時 PIN/);
    C.act(meta, states, 'hqOwnerPin', { store: 's2', pinHash: 'y' }, TS, 'h1');
    expect(states.s2.staff[0]).toMatchObject({ pin: 'y', pinTemp: true, tv: 2 });
  });

  test('總部畫面的版本：門市或總部有變動就變；伺服器只用各店版本號就算得出來', () => {
    const { meta, states } = fresh();
    const v1 = C.view(meta, states, TS, 'h1').rev;
    const revs = Object.fromEntries(Object.entries(states).map(([k, st]) => [k, st.rev]));
    expect(C.revOf(meta, revs, 'h1', TS)).toBe(v1);
    L.act(states.s3, 'ask', { q: '客人說湯太鹹怎麼辦？' }, 'u4', TS);
    expect(C.view(meta, states, TS, 'h1').rev).not.toBe(v1);
    expect(C.view(meta, states, TS, 'h2').rev).not.toBe(C.view(meta, states, TS, 'h1').rev);
  });
});

describe('單店升級成加盟連鎖（正式版）', () => {
  test('原本的店變成第一家直營店；老闆＝總部管理（同一組 PIN）；SOP 變成總部版本；資料都在', () => {
    const st = L.create({ store: '日日麵飯館 信義店', ownerName: '林老闆', ownerPin: 'hash-5678', sample: true, samplePin: 'hash-1234' }, TS);
    const before = copy(st);
    expect(() => C.upgrade(st, { brand: ' ' }, TS)).toThrow(/品牌名稱/);
    const meta = C.upgrade(st, { brand: '日日麵飯館' }, TS);
    expect(meta).toMatchObject({ v: 2, demo: false, brand: '日日麵飯館', seq: 1 });
    expect(meta.stores).toEqual([expect.objectContaining({ id: 's1', short: '信義店', type: 'direct', owner: '林老闆' })]);
    expect(meta.team).toEqual([expect.objectContaining({ id: 'h1', role: 'admin', pin: 'hash-5678', active: true })]);
    expect(meta.lib.docs.map((d) => d.id)).toEqual(before.docs.map((d) => d.id));
    expect(st.docs.every((d) => d.hq)).toBe(true);
    expect(st.menu).toEqual([]);
    ['staff', 'tasks', 'ing', 'shifts', 'sales'].forEach((k) => expect(st[k]).toEqual(before[k]));
    const v = C.view(meta, { s1: st }, TS, 'h1');
    expect(v.role).toBe('admin');
    expect(JSON.stringify(v)).not.toMatch(bad);
    // 正式版開店：要臨時 PIN；任務和食材照第一家直營店
    st.ing[0].name = '牛腱（自訂）';
    const states = { s1: st };
    expect(() => C.act(meta, states, 'hqOpenStore', { short: '板橋店', owner: '黃志明' }, TS, 'h1')).toThrow(/臨時 PIN/);
    C.act(meta, states, 'hqOpenStore', { short: '板橋店', owner: '黃志明', pinHash: 'hash-2580' }, TS, 'h1');
    expect(states.s2.ing[0].name).toBe('牛腱（自訂）');
    expect(states.s2.ing.every((i) => i.stock === i.par)).toBe(true);
    expect(states.s2.tasks.map((t) => t.id)).toEqual(st.tasks.filter((t) => !t.date).map((t) => t.id));
    expect(states.s2.staff[0]).toMatchObject({ pin: 'hash-2580', pinTemp: true });
  });
});
