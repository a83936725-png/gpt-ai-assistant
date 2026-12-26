/* 畫面上的五種版型圖表：瀑布圖、甘特圖、四象限矩陣、魚骨圖、組織圖。數字要跟引擎算的對得上。 */
import { describe, expect, test } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import vm from 'vm';

const dir = path.join(process.cwd(), 'restaurant-os', 'js');
const ctx = vm.createContext({ console });
ctx.window = ctx;
['data.js', 'engine.js', 'schedule.js', 'live.js', 'live-staffing.js', 'live-leave.js', 'live-law.js', 'live-reviews.js', 'live-plus.js', 'live-demo.js', 'live-why.js', 'live-why-hr.js', 'live-why-sched.js', 'live-why-law.js', 'live-plus-why.js', 'live-advice.js', 'live-views.js', 'live-views-sched.js', 'live-views-biz.js'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f }));
const { OS } = ctx;
const L = OS.live;
const V = OS.lv;
const DAY = '2026-12-05';
const LUNCH = L.demo.at(DAY, 12 * 60 + 15);
const st = L.demo.seed(LUNCH);
const view = (sid, name) => { const D = L.derive(st, sid, LUNCH); return { D, html: V[name](st, D) }; };
const count = (html, re) => (html.match(re) || []).length;

describe('瀑布圖（財務損益）', () => {
  // 每一列長條的 [左, 右]（%）
  const bars = (html) => [...html.matchAll(/<button class="plr[^"]*"[^>]*data-k="(\w+)"[\s\S]*?style="left:([\d.]+)%;width:([\d.]+)%"/g)].map((m) => ({ k: m[1], l: +m[2], r: +m[2] + +m[3] }));
  const near = (a, b) => expect(Math.abs(a - b)).toBeLessThan(0.25);

  test('老闆：營收從 0 到 100%，每一項成本從上一列剩下的地方扣，最後接到淨利', () => {
    const { html } = view('u1', 'finance');
    expect(html).toContain('class="pl wf');
    expect(html).toContain('瀑布圖：一段段扣到淨利');
    const b = bars(html);
    expect(b.map((x) => x.k)).toEqual(['mRev', 'mFood', 'mLabor', 'fee', 'expM', 'contrib', 'fixedM', 'pl']);
    const [rev, food, labor, fee, other, contrib, fixed, net] = b;
    near(rev.l, 0); near(rev.r, 100);
    near(food.r, rev.r); near(labor.r, food.l); near(fee.r, labor.l); near(other.r, fee.l);
    near(contrib.l, 0); near(contrib.r, other.l);
    near(fixed.r, contrib.r); near(net.r, fixed.l); near(net.l, 0);
  });

  test('虧損的月份：淨利那段畫到 0 的左邊，0 的位置有一條直線', () => {
    const loss = JSON.parse(JSON.stringify(st));
    loss.fin.fixed = [...loss.fin.fixed, { name: '測試用大筆固定成本', amt: 3000000 }];
    const D = L.derive(loss, 'u1', LUNCH);
    expect(D.fin.net).toBeLessThan(0);
    const html = V.finance(loss, D);
    expect(html).toContain('class="pl wf hasneg"');
    const z = +html.match(/--z:([\d.]+)%/)[1];
    const b = bars(html);
    const net = b[b.length - 1];
    expect(z).toBeGreaterThan(0);
    near(net.r, z); // 淨利從 0 往左畫到負的
    near(b[0].l, z); // 營收從 0 開始
    expect(html).toContain('左邊超過直線的部分是虧損');
  });

  test('店長看不到固定成本：瀑布圖停在「扣掉變動成本後」', () => {
    const { html } = view('u2', 'finance');
    expect(html).toContain('瀑布圖：一段段扣到剩下的');
    expect(bars(html).map((x) => x.k)).toEqual(['mRev', 'mFood', 'mLabor', 'fee', 'expM', 'contrib']);
  });
});

describe('甘特圖（今天的現場出勤）', () => {
  test('每個排班一列，有排的班、實際打卡和現在的直線；沒排班臨時打卡的也列出來', () => {
    const { D, html } = view('u2', 'today');
    const extra = D.attToday.filter((a) => !D.today.some((sh) => sh.sid === a.sid)).length;
    expect(html).toContain('class="gt"');
    expect(count(html, /<div class="gr( miss)?" role="row" data-act="why" data-k="(shift|attRec)"/g)).toBe(D.today.length + extra);
    // 每一列點開看這個班（或臨時打卡）怎麼算；名字是可以用鍵盤按的按鈕
    expect(count(html, /<button class="gb" data-act="why" data-k="shift"/g)).toBe(D.today.length);
    expect(count(html, /class="gp"/g)).toBe(D.today.length);
    expect(count(html, /class="gw"/g)).toBe(D.today.filter((sh) => D.attOf(sh)).length + extra);
    expect(html).toContain('class="now"');
    // 午間尖峰有一位還沒打卡：那一列標成紅框，圖例也會出現
    expect(D.late.length).toBeGreaterThan(0);
    expect(count(html, /class="gr miss"/g)).toBeGreaterThanOrEqual(D.late.length);
    expect(html).toContain('該上班還沒打卡');
  });

  test('員工的今天頁不顯示全店出勤', () => {
    expect(view('u4', 'today').html).not.toContain('class="gt"');
  });
});

describe('四象限矩陣（建議）', () => {
  test('每一項還沒處理的建議都落在一個象限，分法照「急不急」和「每月 1 萬」', () => {
    const { D, html } = view('u1', 'advice');
    const open = D.advice.filter((x) => !x.mark);
    expect(html).toContain('id="advq"');
    const quads = [...html.matchAll(/<div class="qd (q-\w+)[^"]*"><h3><button class="lnk" data-act="why" data-k="advQ" data-a="(\w+)">[^<]*<span class="n">(\d+)<\/span>/g)].map((m) => ({ k: m[1], a: m[2], n: +m[3] }));
    expect(quads.every((q) => q.k === `q-${q.a}`)).toBe(true); // 象限的件數點開看是哪幾項
    expect(quads.map((q) => q.k)).toEqual(['q-hot', 'q-top', 'q-low', 'q-plan']);
    expect(quads.reduce((n, q) => n + q.n, 0)).toBe(open.length);
    const rule = { 'q-hot': (x) => x.lvl === 'high' && x.imp < 10000, 'q-top': (x) => x.lvl === 'high' && x.imp >= 10000, 'q-low': (x) => x.lvl !== 'high' && x.imp < 10000, 'q-plan': (x) => x.lvl !== 'high' && x.imp >= 10000 };
    quads.forEach((q) => expect(open.filter(rule[q.k]).length).toBe(q.n));
    // 點一項會跳到下面同一張卡：每個按鈕的 id 都找得到卡片
    const ids = [...html.matchAll(/data-act="advGo" data-id="([^"]+)"/g)].map((m) => m[1]);
    expect(ids.length).toBeGreaterThan(0);
    ids.forEach((id) => expect(html).toContain(`data-adv="${id}"`));
  });
});

describe('魚骨圖（客訴原因）', () => {
  test('魚頭是近 30 天最常重複的類別；骨頭件數加起來等於這類的件數', () => {
    const { D, html } = view('u2', 'cmp');
    const C = D.cmp;
    expect(html).toContain('class="fish"');
    const cat = C.repeat.length ? C.repeat[0].cat : null;
    expect(cat).toBeTruthy();
    const list = C.r30.filter((c) => c.cat === cat);
    expect(html).toContain(`<b>${L.CMP_CAT[cat]}</b><span>近 30 天 ${list.length} 件</span>`);
    const bones = [...html.matchAll(/<div class="bn[^"]*" data-act="why" data-k="cmpCat" data-a="\w+"><h4>([^<]+)<span class="n">(\d+) 件<\/span>/g)].map((m) => ({ t: m[1], n: +m[2] }));
    expect(bones.slice(0, 4).map((b) => b.t).sort()).toEqual(['人', '外部', '流程', '食材'].sort());
    expect(bones.reduce((n, b) => n + b.n, 0)).toBe(list.length);
    const people = list.filter((c) => c.fix && ['staff', 'care'].includes(c.fix.cause)).length;
    expect(bones.find((b) => b.t === '人').n).toBe(people);
  });

  test('切換類別：魚頭和骨頭跟著換', () => {
    const D = L.derive(st, 'u2', LUNCH);
    const other = Object.keys(L.CMP_CAT).find((k) => k !== (D.cmp.repeat[0] || {}).cat && D.cmp.r30.some((c) => c.cat === k));
    OS.lui.fishCat = other;
    const html = V.cmp(st, D);
    OS.lui.fishCat = null;
    expect(html).toContain(`<b>${L.CMP_CAT[other]}</b><span>近 30 天 ${D.cmp.r30.filter((c) => c.cat === other).length} 件</span>`);
    expect(html).toContain(`data-act="fishCat" data-v="${other}" aria-pressed="true"`);
  });
});

describe('組織圖（人員）', () => {
  test('老闆 → 店長 → 廚房／外場，每位在職的人都在圖上一次，自己有標記', () => {
    const { html } = view('u2', 'team');
    const org = html.slice(html.indexOf('id="org"'), html.indexOf('</section>', html.indexOf('id="org"')));
    const active = st.staff.filter((s) => s.active);
    expect(count(org, /<div class="on( me)?" data-act="why" data-k="staffM"/g)).toBe(active.length);
    expect(count(org, /<div class="on me"/g)).toBe(1);
    const pos = (role) => Math.min(...active.filter((s) => s.role === role).map((s) => org.indexOf(`<b>${s.name}</b>`)));
    expect(pos('owner')).toBeLessThan(pos('manager'));
    expect(pos('manager')).toBeLessThan(pos('staff'));
    const kitchen = active.filter((s) => s.role === 'staff' && s.area === 'kitchen');
    expect(org).toContain(`廚房<span class="n">${kitchen.length} 人・全職 ${kitchen.filter((s) => s.ft).length}</span>`);
  });
});
