/* Google 評論 → 客服同事：公關風險分數、自動指派、權限、回覆流程、轉客訴、員工看得到什麼、試用資料。 */
import { describe, expect, test } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import vm from 'vm';

const dir = path.join(process.cwd(), 'restaurant-os', 'js');
const ctx = vm.createContext({ console });
['data.js', 'engine.js', 'schedule.js', 'live.js', 'live-staffing.js', 'live-leave.js', 'live-law.js', 'live-reviews.js', 'live-plus.js', 'live-demo.js', 'live-why.js', 'live-why-hr.js', 'live-why-sched.js', 'live-why-law.js', 'live-plus-why.js', 'live-advice.js'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f }));
const L = ctx.OS.live;
const DAY = '2026-12-03';
const at = (h, m = 0, d = DAY) => Date.parse(`${d}T00:00:00+08:00`) + (h * 60 + m) * 60000;
const fresh = () => L.create({
  store: '日日麵飯館 信義店', ownerName: '林老闆', ownerPin: 'x', sample: true, samplePin: 'x',
}, at(8));
const plain = (o) => JSON.parse(JSON.stringify(o));
const risk = (stars, text, st = fresh()) => L.revRisk({
  id: 'rx', stars, text, date: DAY, t: 600,
}, st, null);
const item = (gid, stars, text, h = 9, d = DAY) => ({
  gid, stars, text, author: '測試客人', ts: at(h, 0, d),
});
// u2 店長、u4 王小美（外場組長）、u6 李佳穎（櫃台）、u5 張家豪（不是客服）
const setup = () => {
  const st = fresh();
  L.act(st, 'revSet', { cs: ['u4', 'u6'] }, 'u2', at(8, 10));
  return st;
};

describe('公關風險分數', () => {
  test('1 星＋吃壞肚子＋要發社團 → 高風險，每一項加幾分都列出來', () => {
    const r = risk(1, '吃完回家就拉肚子！！大家小心，已經發到社團了！');
    expect(r.lvl).toBe('high');
    expect(r.score).toBeGreaterThanOrEqual(60);
    const ks = r.reasons.map((x) => x.k);
    expect(ks).toEqual(expect.arrayContaining(['stars', 'health', 'spread', 'excl']));
    expect(r.reasons.find((x) => x.k === 'health').pts).toBe(40);
    expect(r.acts.join('')).toMatch(/2 小時內/);
    expect(r.acts.join('')).toMatch(/食材/);
    expect(r.cat).toBe('food');
  });
  test('3 星以下提到衛生、受傷，就算分數不到 60 也是高風險', () => {
    const r = risk(3, '湯裡面有頭髮');
    expect(r.score).toBeLessThan(60);
    expect(r.lvl).toBe('high');
    expect(r.cat).toBe('clean');
  });
  test('前面有「沒有、不會」的不算；「衛生紙」不是衛生問題', () => {
    expect(risk(5, '店裡很乾淨，沒有蟑螂，吃完也不會不舒服').groups).toEqual([]);
    expect(risk(4, '廁所的衛生紙用完了').groups).not.toContain('hygiene');
    expect(risk(5, '很好吃，不會等很久').groups).toEqual([]);
  });
  test('好評是低風險；3 星有抱怨是中；2 星一定至少是中', () => {
    expect(risk(5, '牛肉麵很好吃，服務親切')).toMatchObject({ lvl: 'low', score: 0 });
    expect(risk(3, '結帳時店員口氣不好').lvl).toBe('mid');
    expect(risk(2, '').lvl).toBe('mid');
    expect(risk(4, '').lvl).toBe('low');
  });
  test('點名同事、寫很長、拖太久沒回都會加分', () => {
    const st = fresh();
    expect(risk(2, '王小美態度很差', st).reasons.map((x) => x.k)).toContain('name');
    expect(risk(2, '等了很久'.repeat(40), st).reasons.map((x) => x.k)).toContain('long');
    const x = {
      id: 'ry', stars: 2, text: '太慢', date: DAY, t: 600, st: 'new', at: { date: DAY, t: 600 },
    };
    const late = L.revRisk(x, st, L.absMin(DAY, 600) + 25 * 60);
    expect(late.reasons.map((r) => r.k)).toContain('late');
  });
  test('同一類近 30 天重複（客訴＋負評）加 10 分，而且在同步那一刻就存起來，員工看到的分數一樣', () => {
    const st = setup();
    L.act(st, 'cmpAdd', {
      ch: 'floor', cat: 'slow', text: '等了 30 分鐘還沒上', t: 600,
    }, 'u2', at(11));
    L.act(st, 'cmpAdd', {
      ch: 'floor', cat: 'slow', text: '午餐等很久很久', t: 610,
    }, 'u2', at(11, 5));
    L.act(st, 'revImport', { items: [item('g-slow', 2, '中午等很久', 12)] }, 'u2', at(12, 30));
    const x = st.revs.list[0];
    expect(x.rep).toMatchObject({ cat: 'slow', nC: 2 });
    const mgr = L.derive(st, 'u2', at(13)).rev.all[0].rk.score;
    const vis = L.visible(st, x.to);
    const staff = L.derive(vis, x.to, at(13)).rev.all[0].rk.score;
    expect(staff).toBe(mgr);
  });
});

describe('同步進來、自動交給客服同事', () => {
  test('高風險給第一順位（王小美）；其他的給手上最少的；同一則不會重複；通知店長和老闆', () => {
    const st = setup();
    L.act(st, 'revImport', { items: [item('g1', 5, '好吃', 9), item('g2', 4, '不錯', 9)], meta: { rating: 4.31, count: 200 } }, 'u2', at(10));
    const [a, b] = st.revs.list;
    expect([a.to, b.to].sort()).toEqual(['u4', 'u6']);
    expect(st.revs.meta).toMatchObject({ rating: 4.3, count: 200 });
    L.act(st, 'revImport', { items: [item('g3', 1, '吃完拉肚子，大家小心', 10)] }, 'u2', at(10, 30));
    const hi = st.revs.list.find((x) => x.gid === 'g3');
    expect(hi.to).toBe('u4');
    expect(hi.lvl).toBe('high');
    expect(hi.dueAt - L.absMin(DAY, 630)).toBe(120);
    const msgs = st.msgs.slice(0, 4).map((m) => `${m.to}|${m.text}`).join('\n');
    expect(msgs).toMatch(/u4\|【評論】/);
    expect(msgs).toMatch(/manager\|【公關風險高】/);
    expect(msgs).toMatch(/owner\|【公關風險高】/);
    expect(L.act(st, 'revImport', { items: [item('g3', 1, '吃完拉肚子，大家小心', 10)] }, 'u2', at(11))).toBe('沒有新的評論');
    expect(st.revs.list.length).toBe(3);
  });
  test('客人改了評論：更新內容和風險，處理狀態不動', () => {
    const st = setup();
    L.act(st, 'revImport', { items: [item('g1', 4, '還不錯', 9)] }, 'u2', at(10));
    expect(L.act(st, 'revImport', { items: [item('g1', 1, '回家後拉肚子', 9)] }, 'u2', at(11))).toMatch(/更新 1 則/);
    expect(st.revs.list[0]).toMatchObject({ stars: 1, text: '回家後拉肚子', edits: 1, st: 'new' });
  });
  test('30 天前的舊評論只留紀錄：不指派、不算期限', () => {
    const st = setup();
    L.act(st, 'revImport', { items: [item('old', 2, '很久以前的評論', 12, '2026-10-01')] }, 'u2', at(10));
    expect(st.revs.list[0]).toMatchObject({ st: 'old', to: '', dueAt: null });
    expect(L.derive(st, 'u2', at(10)).rev.open.length).toBe(0);
  });
  test('沒有設定客服同事 → 交給店長；壞資料（沒有 id、星等不對、未來的時間）略過', () => {
    const st = fresh();
    L.act(st, 'revImport', {
      items: [item('a', 3, '普通', 9), { gid: '', stars: 5, ts: at(9) }, { gid: 'b', stars: 9, ts: at(9) }, item('c', 5, '未來', 23, '2026-12-04')],
    }, 'u2', at(10));
    expect(st.revs.list.map((x) => x.gid)).toEqual(['a']);
    expect(st.revs.list[0].to).toBe('u2');
  });
  test('只接受 Google 的網址', () => {
    const st = setup();
    L.act(st, 'revImport', { items: [{ ...item('u1', 5, '讚', 9), url: 'javascript:alert(1)' }, { ...item('u2', 5, '讚', 9), url: 'https://maps.google.com/?cid=123' }] }, 'u2', at(10));
    expect(st.revs.list.map((x) => x.url)).toEqual(['', 'https://maps.google.com/?cid=123']);
  });
});

describe('權限與回覆流程', () => {
  test('不是客服的員工不能同步；客服同事可以', () => {
    const st = setup();
    expect(() => L.act(st, 'revImport', { items: [] }, 'u5', at(10))).toThrow(/店長和客服同事/);
    expect(L.act(st, 'revImport', { items: [item('g1', 5, '好吃', 9)] }, 'u6', at(10))).toMatch(/新的評論 1 則/);
  });
  test('高風險：客服同事寫的回覆先送店長確認；店長確認後才算回覆', () => {
    const st = setup();
    L.act(st, 'revImport', { items: [item('g1', 1, '湯裡有蟑螂！大家小心', 9)] }, 'u2', at(10));
    const x = st.revs.list[0];
    expect(x.to).toBe('u4');
    expect(() => L.act(st, 'revReply', { id: x.id, text: '謝謝您' }, 'u5', at(10, 5))).toThrow(/不是交給你的/);
    expect(L.act(st, 'revReply', { id: x.id, text: '非常抱歉，我們已經全面清潔' }, 'u4', at(10, 10))).toMatch(/送店長確認/);
    expect(x.st).toBe('check');
    expect(st.msgs[0]).toMatchObject({ to: 'manager' });
    expect(L.derive(st, 'u2', at(10, 15)).alerts.some((a) => a.view === 'rev' && /等你確認/.test(a.text))).toBe(true);
    L.act(st, 'revReply', { id: x.id, text: x.draft.text }, 'u2', at(10, 20));
    expect(x.st).toBe('replied');
    expect(x.reply).toMatchObject({ by: 'u2', ok: 'u2' });
    expect(() => L.act(st, 'revReply', { id: x.id, text: '再回一次' }, 'u2', at(10, 25))).toThrow(/處理完/);
    L.act(st, 'revReopen', { id: x.id }, 'u2', at(11));
    expect(x.st).toBe('doing');
  });
  test('一般的：客服同事直接回覆；中風險不能自己標「不需回覆」', () => {
    const st = setup();
    L.act(st, 'revImport', { items: [item('g1', 3, '結帳時店員口氣不好', 9), item('g2', 5, '好吃', 9)] }, 'u2', at(10));
    const [mid, low] = st.revs.list;
    expect(() => L.act(st, 'revSkip', { id: mid.id }, mid.to, at(10, 5))).toThrow(/店長決定/);
    L.act(st, 'revSkip', { id: low.id, why: '只有星等' }, low.to, at(10, 5));
    expect(low.st).toBe('skip');
    L.act(st, 'revDraft', { id: mid.id, text: '謝謝您，我們會改進' }, mid.to, at(10, 6));
    expect(mid.st).toBe('doing');
    L.act(st, 'revReply', { id: mid.id, text: '謝謝您，我們會改進' }, mid.to, at(10, 8));
    expect(mid.st).toBe('replied');
    const R = L.derive(st, 'u2', at(11)).rev;
    expect(R.rep.length).toBe(1);
    expect(R.onTime).toBe(1);
  });
  test('設定只有店長以上；Place ID 可以貼網址；不對的格式擋下來；客服最多 6 位', () => {
    const st = fresh();
    expect(() => L.act(st, 'revSet', { place: 'ChIJabcdefghijk' }, 'u4', at(9))).toThrow(/角色/);
    L.act(st, 'revSet', { place: 'https://www.google.com/maps/search/?api=1&query=x&query_place_id=ChIJ1234567890abc' }, 'u2', at(9));
    expect(st.revs.cfg.place).toBe('ChIJ1234567890abc');
    expect(() => L.act(st, 'revSet', { place: '<script>' }, 'u2', at(9))).toThrow(/Place ID/);
    expect(() => L.act(st, 'revSet', { cs: ['u2', 'u3', 'u4', 'u5', 'u6', 'u7', 'u8'] }, 'u2', at(9))).toThrow(/6 位/);
    L.act(st, 'revSet', { cs: ['u6', 'u4', 'u6', 'nobody'] }, 'u2', at(9));
    expect(st.revs.cfg.cs).toEqual(['u6', 'u4']);
  });
  test('指派只有店長；交給別人會通知', () => {
    const st = setup();
    L.act(st, 'revImport', { items: [item('g1', 2, '太慢', 9)] }, 'u2', at(10));
    const x = st.revs.list[0];
    expect(() => L.act(st, 'revAssign', { id: x.id, to: 'u5' }, 'u4', at(10, 5))).toThrow(/角色/);
    L.act(st, 'revAssign', { id: x.id, to: 'u5' }, 'u2', at(10, 5));
    expect(x.to).toBe('u5');
    expect(st.msgs[0]).toMatchObject({ to: 'u5' });
  });
});

describe('轉成客訴、員工看得到什麼', () => {
  test('一鍵轉成客訴：用評論的內容和時間，兩邊互相連結；不能轉兩次', () => {
    const st = setup();
    L.act(st, 'revImport', { items: [item('g1', 2, '中午等很久，店員很忙沒人理', 9)] }, 'u2', at(10));
    const x = st.revs.list[0];
    L.act(st, 'revToCmp', { id: x.id, cat: 'slow', lvl: 'mid' }, x.to, at(10, 5));
    const c = st.cmp[st.cmp.length - 1];
    expect(c).toMatchObject({
      ch: 'review', cat: 'slow', lvl: 'mid', text: 'Google 評論 2 星：中午等很久，店員很忙沒人理', date: DAY, t: 540, rv: x.id,
    });
    expect(x.cmp).toBe(c.id);
    expect(x.st).toBe('doing');
    expect(() => L.act(st, 'revToCmp', { id: x.id }, 'u2', at(10, 6))).toThrow(/已經轉成客訴/);
  });
  test('員工只拿到交給自己的評論；不是客服的員工一則都沒有，也沒有評論頁', () => {
    const st = setup();
    L.act(st, 'revImport', { items: [item('g1', 5, '好吃', 9), item('g2', 4, '不錯', 9)] }, 'u2', at(10));
    const mine = L.visible(st, 'u4').revs.list;
    expect(mine.length).toBe(1);
    expect(mine.every((x) => x.to === 'u4')).toBe(true);
    expect(L.visible(st, 'u5').revs.list).toEqual([]);
    expect(L.visible(st, 'u2').revs.list.length).toBe(2);
    expect(L.derive(L.visible(st, 'u5'), 'u5', at(10)).rev.show).toBe(false);
    expect(L.derive(L.visible(st, 'u4'), 'u4', at(10)).rev.show).toBe(true);
  });
  test('只留 13 個月、最多 500 則', () => {
    const st = setup();
    const items = Array.from({ length: 50 }, (_, i) => item(`g${i}`, 5, '好吃', 9));
    for (let k = 0; k < 11; k += 1) L.act(st, 'revImport', { items: items.map((x) => ({ ...x, gid: `${k}-${x.gid}` })) }, 'u2', at(10, k));
    expect(st.revs.list.length).toBe(500);
  });
  test('回覆草稿：不寫顧客個資、署名店名；健康問題請客人私下聯絡', () => {
    const st = fresh();
    const x = {
      stars: 1, text: '吃完拉肚子', author: '黃小姐', date: DAY, t: 600,
    };
    const d = L.revDraft(x, st);
    expect(d).toMatch(/^黃小姐 您好/);
    expect(d).toMatch(/私訊或來電/);
    expect(d).toMatch(/日日麵飯館 信義店 敬上$/);
    expect(d).not.toMatch(/\d{4}/);
    expect(L.revDraft({ ...x, stars: 5, text: '湯頭好喝' }, st)).toMatch(/五星好評.*湯頭/);
  });
});

describe('試用資料', () => {
  const ts = at(13, 30, '2026-12-05');
  const st = L.demo.seed(ts);
  test('信義店：近 4 週的評論交給王小美和李佳穎；今天中午一則高風險的還沒回', () => {
    const R = L.derive(st, 'u2', ts).rev;
    expect(st.revs.cfg.cs).toEqual(['u4', 'u6']);
    expect(R.all.length).toBeGreaterThanOrEqual(14);
    expect(new Set(R.all.map((x) => x.to))).toEqual(new Set(['u4', 'u6']));
    expect(R.high.length).toBe(1);
    expect(R.high[0].text).toMatch(/拉肚子/);
    expect(R.rating).toBeGreaterThan(4);
    expect(R.avgH).toBeGreaterThan(0);
  });
  test('三則有具體事件的負評由店長轉成客訴，客訴的內容和以前一樣', () => {
    const linked = st.cmp.filter((c) => c.rv);
    expect(linked.map((c) => c.text)).toEqual(expect.arrayContaining(['Google 評論 2 星：中午等很久，店員很忙沒人理', 'Google 評論 3 星：結帳時店員口氣不好', 'Google 評論 2 星：湯太鹹，而且等很久']));
    linked.forEach((c) => expect(st.revs.list.find((x) => x.id === c.rv).cmp).toBe(c.id));
  });
  test('每則評論的數字說明都算得出來', () => {
    const D = L.derive(st, 'u2', ts);
    const keys = [['revSync'], ['revOpen'], ['revHigh'], ['revRule'], ['revRating'], ['revTime'], ['revNeg'], ...[1, 2, 3, 4, 5].map((s) => ['revStars', s]),
      ...D.rev.all.flatMap((x) => [['revItem', x.id], ['revRisk', x.id]]), ...L.REV_KW.map((g) => ['revGrp', g.k])];
    keys.forEach(([k, a]) => {
      const w = L.why(st, D, k, a);
      if (k === 'revGrp' && !D.rev.grp[a]) return;
      expect(w).toBeTruthy();
      expect(w.calc.length).toBeGreaterThan(0);
      expect(w.why.length).toBeGreaterThan(0);
      expect(JSON.stringify(w)).not.toMatch(/NaN|undefined|Infinity/);
    });
    const vis = plain(L.visible(st, 'u4'));
    const Du = L.derive(vis, 'u4', ts);
    expect(L.why(vis, Du, 'revRating', '')).toBeNull();
    expect(L.why(vis, Du, 'revOpen', '').value).toBe(`${Du.rev.mine.length} 則`);
  });
});
