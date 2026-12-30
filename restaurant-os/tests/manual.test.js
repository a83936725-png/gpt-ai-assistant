/* 操作手冊（manual.html）跟程式一致：手冊裡寫的步驟順序、頁面、權限、期限、時間、行銷成本和分級，都拿程式的設定來對。
   改了程式而手冊沒跟著改，這裡就會失敗。全部只跑規則，不連網路。 */
import { describe, expect, test } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import vm from 'vm';

const root = path.join(process.cwd(), 'restaurant-os');
const dir = path.join(root, 'js');
const ctx = vm.createContext({ console, TextDecoder });
ctx.window = ctx;
['data.js', 'engine.js', 'schedule.js', 'live.js', 'live-staffing.js', 'live-leave.js', 'live-law.js', 'live-reviews.js', 'live-plus.js', 'live-demo.js', 'live-why.js', 'live-why-hr.js', 'live-why-sched.js', 'live-why-law.js', 'live-plus-why.js', 'live-cal.js', 'live-advice.js', 'live-chain.js', 'live-chain-ops.js', 'live-views.js', 'live-views-sched.js', 'live-views-biz.js']
  .forEach((f) => vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f }));
const { OS } = ctx;
const L = OS.live;
const C = L.chain;
const V = OS.lv;
const TS = L.demo.at('2026-12-07', 12 * 60 + 15);

// 手冊：靜態的 HTML，加上跑一次頁面裡的程式拿到資料（假的 document，只收 innerHTML）
const html = fs.readFileSync(path.join(root, 'manual.html'), 'utf8');
const text = html.replace(/<script>[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const out = {};
const mctx = vm.createContext({
  document: {
    getElementById: (id) => { out[id] = out[id] || { innerHTML: '' }; return out[id]; },
    querySelectorAll: () => [],
    querySelector: () => ({ addEventListener() {} }),
  },
  localStorage: { getItem: () => null, setItem() {} },
});
mctx.window = mctx;
vm.runInContext(script, mctx);
const M = mctx.ROS_MANUAL;
const all = text + Object.values(out).map((x) => x.innerHTML.replace(/<[^>]+>/g, '')).join('\n');
const page = (where) => where.split(' ›')[0].trim();
const money = (n) => n.toLocaleString('en-US');

describe('操作手冊跟程式一致', () => {
  test('頁面裡的程式跑得起來，每一段都有內容', () => {
    ['rail', 'setSteps', 'meSteps', 'cases-rows', 'ladder', 'perm-rows'].forEach((id) => expect(out[id].innerHTML.length).toBeGreaterThan(100));
    expect(M.RAIL.map((r) => r[0])).toEqual(['09:35', '12:15', '15:00', '18:30', '21:05']); // 試用模式的 5 個時間
    M.RAIL.forEach(([, , list]) => expect(list.map((x) => x[0]).sort()).toEqual(['f', 'k', 'm', 'o'])); // 每個時段四個角色都有
  });

  test('第一次：老闆的步驟和教學頁同順序、同一頁；店長少了固定成本', () => {
    const st = L.create({ store: '測試店', ownerName: '店主', ownerPin: 'x' }, TS);
    const set = L.guide(st, L.derive(st, 'u1', TS)).filter((x) => x.ph === 'set');
    expect(M.SET.map((x) => x[0])).toEqual(set.map((x) => x.k));
    M.SET.forEach((x, i) => {
      expect(page(x[2])).toBe(page(set[i].where));
      expect(!!x[4]).toBe(!!set[i].opt);
    });
    expect(text).toMatch(`老闆 ${set.filter((x) => !x.opt).length} 步`);
    const demo = L.demo.seed(TS);
    expect(L.guide(demo, L.derive(demo, 'u2', TS)).some((x) => x.k === 'fixed')).toBe(false); // u2 是店長
    expect(text).toMatch(`店長 ${set.filter((x) => !x.opt && x.k !== 'fixed').length} 步`);
  });

  test('第一次：員工的步驟和教學頁同順序', () => {
    const st = L.create({ store: '測試店', ownerName: '店主', ownerPin: 'x' }, TS);
    L.act(st, 'staffSave', { name: '小新', title: '外場', area: 'floor', role: 'staff', wage: 190, pinHash: 'x$y$z' }, 'u1', TS);
    const sid = st.staff.find((s) => s.name === '小新').id;
    const g = L.guide(st, L.derive(st, sid, TS));
    expect(M.ME.slice(0, 3).map((x) => x[0])).toEqual(g.filter((x) => x.ph === 'me').map((x) => x.k));
    expect(M.ME[3][0]).toBe(g.find((x) => x.ph === 'mine').k);
  });

  test('權限：頁面和每個角色的選單一樣（員工 7 頁、店長和老闆 14 頁）', () => {
    const keys = M.PERM.map((r) => r[0]);
    expect(keys).toEqual(V.NAV.manager);
    expect([...keys].sort()).toEqual([...V.NAV.owner].sort());
    M.PERM.forEach((r) => expect(r[1]).toBe(V.NAME[r[0]]));
    const staff = M.PERM.filter((r) => r[3] && r[3] !== '客服同事').map((r) => r[0]);
    expect(staff).toEqual(V.NAV.staff);
    expect(M.PERM.find((r) => r[3] === '客服同事')[0]).toBe('rev'); // 客服同事才多一頁評論
    expect(text).toMatch(`員工 ${V.NAV.staff.length} 頁，店長和老闆 ${V.NAV.manager.length} 頁`);
  });

  test('行事曆：固定事項跟程式一樣（日子、要做的事、誰），角色篩選對得上', () => {
    expect(M.CAL.map((r) => r[0])).toEqual(L.CAL_RT.map((x) => x.id));
    M.CAL.forEach(([id, when, what, who]) => {
      const x = L.calRtOf(id);
      expect(when).toBe(L.calRule(x.r));
      expect(what).toBe(x.t);
      expect(who).toBe(L.CAL_WHO[x.who]);
    });
    expect(out['cal-rows'].innerHTML.match(/<tr /g).length).toBe(L.CAL_RT.length);
    expect(out['cal-rows'].innerHTML).toMatch('<tr data-r="o m">');
    expect(text).toMatch('行事曆：班、期限、每月每年固定要做的事');
    expect(text).toMatch('甲類場所');
  });

  test('國定假日：天數跟程式的資料一樣，寫了加倍、×2、順延的法條', () => {
    const n = Object.keys(OS.HOLI).filter((d) => d.startsWith('2027') && OS.holiPay(d)).length;
    expect(text).toMatch(`一年 ${n} 天`);
    expect(text).toMatch('上班工資加倍');
    expect(text).toMatch('「×2」');
    expect(text).toMatch('行政程序法第 48 條');
    expect(OS.dueShift('2027-01-10')).toBe('2027-01-11'); // 手冊說的「順延到哪天」程式真的會算
  });

  test('人事成本：最低工資、費率、天數、工時門檻跟程式一樣', () => {
    const w = OS.minWage('2027-01-01');
    const Y = OS.LAB[2027];
    const pc = (x) => `${+(x * 100).toFixed(3)}%`;
    expect(text).toMatch(`時薪 ${w.h} 元、月薪 ${money(w.m)} 元`);
    expect(text).toMatch(`前 ${L.MINW_AHEAD} 天`);
    expect(text).toMatch(`近 ${L.INS_WEEKS} 週的班`);
    expect(text).toMatch(`每週 ${L.NHI_MIN_WK} 小時以上`);
    expect(text).toMatch(`費率 ${pc(Y.li)}＋${pc(Y.ei)}`);
    expect(text).toMatch(`職災 ${pc(Y.occ)} 和工資墊償 ${pc(Y.fund)}`);
    expect(text).toMatch(`雇主 ${pc(Y.nhiEr)}`);
    expect(text).toMatch(`勞退 ${pc(Y.pen)}`);
    expect(text).toMatch('勞基法第 24 條');
    expect([OS.sched.OT1, OS.sched.OT2]).toEqual([0.34, 0.67]); // 1/3、2/3
  });

  test('特休與請假：假別表跟程式一樣（名稱、天數、工資、法條），特休天數照第 38 條', () => {
    const rows = [...html.matchAll(/<tr data-k="(\w+)"><td[^>]*><b>([^<]+)<\/b><\/td><td[^>]*>([^<]+)<\/td><td[^>]*>([^<]+)<\/td><td[^>]*>([^<]+)<\/td><\/tr>/g)];
    expect(rows.map((r) => r[1])).toEqual(Object.keys(L.LVK));
    rows.forEach(([, k, n, days, pay, law]) => {
      const K = L.LVK[k];
      expect(n).toBe(K.n);
      expect(pay).toBe(L.lvPayName(K.pay));
      expect(law).toBe(K.law);
      if (K.cap && k !== 'marriage') expect(days).toMatch(`${K.cap} 天`);
    });
    expect(html).toMatch(`${L.lvCap('marriage', '2026-10-01')} 天（115 年 10 月 1 日前 ${L.lvCap('marriage', '2026-09-30')} 天）`);
    // 滿 6 個月 3 天、1 年 7 天、2 年 10 天、3 年 14 天、5 年 15 天、10 年起每年加 1 天，最多 30 天
    expect(text).toMatch(`滿 6 個月 ${L.alDays(6)} 天、1 年 ${L.alDays(12)} 天、2 年 ${L.alDays(24)} 天、3 年 ${L.alDays(36)} 天、5 年 ${L.alDays(60)} 天`);
    expect([L.alDays(120), L.alDays(12 * 24), L.alDays(12 * 40)]).toEqual([16, 30, 30]);
    expect(text).toMatch(`近 ${L.INS_WEEKS} 週的每週工時 ÷ 40`);
    expect(text).toMatch(`${L.AL_NOTE_DAYS} 天內按「告知排休」`);
    expect(text).toMatch(`在 ${L.AL_PAY_DAYS} 天內跟薪資一起折算`);
  });

  test('行銷：20 個活動都在，成本和分級跟「行銷」頁一樣', () => {
    const items = M.LAD.flatMap(([, , , tier, list]) => list.map(([name, cost, ids]) => ({ name, cost, ids: ids.split(' '), tier })));
    const ids = items.flatMap((x) => x.ids);
    expect([...ids].sort()).toEqual(L.MKT.map((m) => m.id).sort());
    expect(text).toMatch(`線上 ${L.MKT.filter((m) => m.ch === 'online').length} 個、線下 ${L.MKT.filter((m) => m.ch === 'offline').length} 個`);
    items.forEach((x) => x.ids.forEach((id) => {
      const m = L.mktOf(id);
      const [lo, hi] = m.cost;
      // 分級：照最高的花費（集點卡照店裡的單數算，範例店落在五千內）
      const t = L.MKT_TIER.findIndex(([max]) => hi <= max);
      expect([id, M.LAD[x.tier][0]]).toEqual([id, L.MKT_TIER[t][1]]);
      if (m.stamp || hi === 0) return;
      expect([id, x.cost]).toEqual([id, `${m.once ? '一次' : '每月'} ${money(lo)}–${money(hi)}`]);
    }));
  });

  test('期限、時間、上限：跟程式的設定一樣', () => {
    const h = (k) => L.CMP_DUE[k] / 60;
    expect(all).toMatch(`嚴重 ${h('high')} 小時、一般 ${h('mid')} 小時、輕微 ${h('low')} 小時`);
    expect(all).toMatch(`一次最多 ${L.CALL_MAX} 位`);
    expect(all).toMatch(`前一天 ${String(L.ACK_AT / 60).padStart(2, '0')}:00`);
    expect(all).toMatch(`平常上限的 ${Math.round(OS.sched.LESS * 10)} 成`);
    expect(all).toMatch(`多 ${Math.round(L.GAP_WARN * 100)}% 以上`);
    expect(all).toMatch(`一張表最多 ${money(L.IMP_MAX)} 列`);
    expect(all).toMatch(`${C.AUDIT_ITEMS.length} 項評分`);
    expect(all).toMatch(`店長 ${C.AUDIT_FIX_DAYS} 天內回報`);
    // 問卷預設的截止日：下週一往前 5 天＝週三
    const due = L.svDefDue({ date: '2026-12-01' }, '2026-12-14');
    expect(new Date(`${due}T00:00:00Z`).getUTCDay()).toBe(3);
    expect(all).toMatch('問卷預設週三截止');
    // 班表每週四公布（HR-01）
    expect(OS.SEED.docs.find((d) => d.id === 'HR-01').steps.join('')).toMatch('每週四公布');
    expect(all).toMatch('週四前發布');
  });

  test('服務流程：8 張卡和 SOP-06 的前 8 步一樣，知識中心問得到手冊舉的例子', () => {
    const sop = OS.SEED.docs.find((d) => d.id === 'SOP-06');
    const cards = [...html.matchAll(/<li><h3>([^<]+)<\/h3><div class="std">/g)].map((x) => x[1]);
    expect(cards).toHaveLength(8);
    cards.forEach((c, i) => expect(c.startsWith(sop.steps[i].split('：')[0])).toBe(true));
    ['帶位要注意什麼', '結帳要問載具嗎'].forEach((q) => expect(OS.answer(q, OS.SEED.docs).doc.id).toBe('SOP-06'));
    expect(OS.SEED.quickAsks).toContain('帶位要注意什麼？');
  });

  test('連結：都在同一個網站裡，目錄的每一段都找得到', () => {
    // 頁面裡程式產生的「去操作」連結（全部功能總表）在 features.test.js 逐一對照
    const hrefs = [...html.replace(/<script>[\s\S]*?<\/script>/g, '').matchAll(/href="([^"]+)"/g)].map((x) => x[1]).filter((x) => !x.startsWith('data:'));
    hrefs.forEach((h) => expect(h).toMatch(/^(#[a-z0-9-]+|\.\/(\?(demo=1(&amp;chain=1)?|local=1))?|fonts\/barlow-sc-700\.woff2)$/));
    hrefs.filter((h) => h.startsWith('#')).forEach((h) => expect(html).toMatch(`id="${h.slice(1)}"`));
    expect(html).not.toMatch(/fonts\.googleapis/);
    expect(html).not.toMatch(/(href|src)="https?:/); // 不連到別的網站（字型也用自己主機上的）
  });

  test('營運中樞連得到手冊：教學頁、開通頁、還不能開通的提醒、登入頁', () => {
    expect(fs.readFileSync(path.join(dir, 'live-plus-views.js'), 'utf8')).toMatch('href="manual.html"');
    expect(fs.readFileSync(path.join(dir, 'live-app.js'), 'utf8').match(/href=\\?"manual\.html\\?"/g)).toHaveLength(3);
  });
});
