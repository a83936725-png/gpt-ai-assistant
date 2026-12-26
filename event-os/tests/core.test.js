/* 活動企劃營運系統：規則（權限、金額、跟期、清洗）。瀏覽器和伺服器跑同一份 core.js。 */
import { describe, expect, test } from '@jest/globals';
import { loadCore } from '../../event-api/index.js';

const EOS = loadCore();
const plain = (x) => JSON.parse(JSON.stringify(x));
const NOW = Date.parse('2026-12-16T10:00:00+08:00');
function demoDb() {
  const d = EOS.demoData(NOW);
  return plain({
    ...d, supplies: EOS.seedSupplies(), templates: EOS.seedTemplates(), settings: EOS.defaultSettings('測試活動企劃'),
  });
}

describe('權限', () => {
  const P = EOS.normPerms(EOS.defaultPerms());
  const owner = { id: 'o', role: 'owner' };
  const exec = { id: 'x', role: 'exec' };
  const admin = { id: 'a', role: 'admin' };

  test('負責人永遠全部權限，就算權限表被改壞', () => {
    const bad = plain(EOS.defaultPerms());
    bad.owner.m.events = 0; bad.owner.money = false; bad.pm.m.settings = 2;
    const p = EOS.normPerms(bad);
    expect(p.owner.m.events).toBe(2);
    expect(p.owner.money).toBe(true);
    expect(p.pm.m.settings).toBe(0); // 設定與權限只有負責人
  });
  test('看不到金額的角色也看不到月報', () => {
    const x = plain(EOS.defaultPerms());
    x.exec.m.reports = 2;
    expect(EOS.normPerms(x).exec.m.reports).toBe(0);
  });
  test('執行場控拿不到金額；行政會計看得到別人的個資，執行場控只看得到自己的', () => {
    const ev = { id: 'e1', title: 'x', fin: { quote: [{ name: 'a', qty: 1, price: 100 }] } };
    expect(EOS.redact('events', ev, P, exec).fin).toBeUndefined();
    expect(EOS.redact('events', ev, P, owner).fin).toBeDefined();
    const st = { id: 'y', name: '同事', priv: { idNo: 'A123' } };
    expect(EOS.redact('staff', st, P, exec).priv).toBeUndefined();
    expect(EOS.redact('staff', st, P, admin).priv.idNo).toBe('A123');
    expect(EOS.redact('staff', { ...st, id: 'x' }, P, exec).priv.idNo).toBe('A123');
  });
  test('執行場控改活動：報價成本原封不動放回去', () => {
    const old = { id: 'e1', title: '舊', fin: { quote: [{ name: '場地', qty: 1, price: 6000 }] } };
    const out = EOS.mergeWrite('events', old, { id: 'e1', title: '新', fin: { quote: [] } }, P, exec);
    expect(out.title).toBe('新');
    expect(out.fin.quote[0].price).toBe(6000);
  });
  test('自己改自己：不能升自己的角色、不能改職稱部門；負責人不會把自己降級', () => {
    const old = {
      id: 'x', name: '小豪', role: 'exec', title: '執行', priv: {},
    };
    const out = EOS.mergeWrite('staff', old, { ...old, role: 'owner', title: '總經理', phone: '0912' }, P, exec);
    expect(out.role).toBe('exec');
    expect(out.title).toBe('執行');
    expect(out.phone).toBe('0912');
    const o = { id: 'o', name: '老闆', role: 'owner' };
    expect(EOS.mergeWrite('staff', o, { ...o, role: 'part' }, P, owner).role).toBe('owner');
  });
  test('行政會計可以管員工，但不能把人設成負責人、不能動負責人', () => {
    const s = { id: 'y', role: 'part' };
    expect(EOS.mergeWrite('staff', s, { ...s, role: 'owner' }, P, admin).role).toBe('part');
    const o = { id: 'o', role: 'owner', active: true };
    expect(EOS.mergeWrite('staff', o, { ...o, role: 'part', active: false }, P, admin)).toMatchObject({ role: 'owner', active: true });
  });
  test('只有負責人能改權限表', () => {
    const old = { id: 'main', company: 'A', perms: EOS.defaultPerms() };
    const inc = { ...old, company: 'B', perms: { ...old.perms, exec: { m: {}, money: true, priv: true } } };
    const pm = { id: 'p', role: 'pm' };
    expect(EOS.mergeWrite('settings', old, inc, P, pm).perms.exec.money).toBe(false);
    expect(EOS.mergeWrite('settings', old, inc, P, owner).perms.exec.money).toBe(true);
  });
  test('員工可以改自己的資料，其他照模組權限', () => {
    expect(EOS.canWrite(P, exec, 'staff', 'x')).toBe(true);
    expect(EOS.canWrite(P, exec, 'staff', 'y')).toBe(false);
    expect(EOS.canWrite(P, exec, 'events', 'e1')).toBe(true);
    expect(EOS.canWrite(P, { id: 'p', role: 'part' }, 'events', 'e1')).toBe(false);
    expect(EOS.canRead(P, { id: 'p', role: 'part' }, 'clients')).toBe(false);
    expect(EOS.canRead(P, exec, 'purchases')).toBe(false); // 進貨紀錄全是金額
  });
  test('刪除：看不到金額的人不能刪有金額的資料；看不到個資的人不能刪員工', () => {
    expect(EOS.canDelete(P, exec, 'events')).toBe(false);
    expect(EOS.canDelete(P, exec, 'supplies')).toBe(false); // 物資能改庫存，但物資有單價
    expect(EOS.canDelete(P, { id: 's', role: 'sales' }, 'schedule')).toBe(true);
    expect(EOS.canDelete(P, { id: 'p', role: 'pm' }, 'events')).toBe(true);
    expect(EOS.canDelete(P, admin, 'staff')).toBe(true);
    const x = plain(EOS.defaultPerms()); x.pm.m.staff = 2;
    expect(EOS.canDelete(EOS.normPerms(x), { id: 'p', role: 'pm' }, 'staff')).toBe(false);
  });
});

describe('金額與月報', () => {
  const db = demoDb();
  test('一場活動：營收 − 折扣、成本分類、消耗品才算成本', () => {
    const ev = db.events.find((e) => e.id === 'e1'); // 林小恩 抓周（基本方案）
    const m = EOS.money(ev, db);
    expect(m.gross).toBe(20800);
    expect(m.revenue).toBe(20800);
    expect(m.byCat.廠商外包).toBe(5500);
    expect(m.byCat.人力).toBe(2000);
    // 道具組（重複使用）不算錢，原子筆 3 支 × 5 元算
    expect(m.supplyLines.find((l) => l.sid === 's-zhuazhou').cost).toBe(0);
    expect(m.supplyLines.find((l) => l.sid === 's-pen').cost).toBe(15);
    expect(m.profit).toBe(m.revenue - m.cost);
  });
  test('結案鎖定的單價優先，物資漲價不影響舊活動', () => {
    const ev = plain(db.events.find((e) => e.id === 'e1'));
    const before = EOS.money(ev, db).supply;
    const db2 = plain(db);
    db2.supplies.find((s) => s.id === 's-pen').fin.unitCost = 50;
    expect(EOS.money(ev, db2).supply).toBe(before);
  });
  test('月報：只算簽約以後的活動；原子筆用了幾支', () => {
    const r = EOS.monthReport(db, '2026-12');
    expect(r.count).toBe(4);
    expect(r.revenue).toBe(EOS.sum(r.rows, (x) => x.m.revenue));
    const pen = r.use.find((u) => u.sid === 's-pen');
    expect(pen.qty).toBe(28);
    expect(pen.cost).toBe(140);
    expect(r.fixed).toBe(135000);
    expect(r.net).toBe(r.profit - 135000);
    const jan = EOS.monthReport(db, '2027-01');
    expect(jan.pending).toBe(2); // 已報價、詢問中不算營收
  });
  test('損益兩平：固定成本 ÷ 每場平均毛利', () => {
    const be = EOS.breakEven(db, '2026-12');
    expect(be.need).toBe(Math.ceil(135000 / be.avg));
  });
  test('客戶：辦過幾場、花多少', () => {
    const st = EOS.clientStats(db, 'c2');
    expect(st.count).toBe(2);
    expect(st.spend).toBe(40000);
  });
  test('外部資源庫：12 類、目標 69、有沒有備援', () => {
    const cov = EOS.vendorCoverage(db);
    expect(cov).toHaveLength(12);
    expect(EOS.sum(cov, (c) => c.target)).toBe(69);
    expect(cov.find((c) => c.k === 'photo')).toMatchObject({ count: 3, backup: true, ok: false });
  });
});

describe('跟期', () => {
  test('8 階段、36 件工作；期限依活動日期排，結案在活動後 1–7 天', () => {
    const t = EOS.makeTasks('2027-03-01', 60);
    expect(t).toHaveLength(36);
    expect(new Set(t.map((x) => x.phase)).size).toBe(8);
    expect(t[0].due).toBe('2026-12-31'); // D-60
    const close = t.filter((x) => x.phase === 8).map((x) => x.due);
    expect(close[0]).toBe('2027-03-02');
    expect(close[close.length - 1]).toBe('2027-03-07'); // 一天一件，最晚 D+7
  });
  test('收款：簽約收訂金 2,000，尾款活動當天收；設定可以改', () => {
    const t = EOS.makeTasks('2027-03-01', 60);
    const at = (title) => t.find((x) => x.title === title);
    expect(at('收訂金 2,000（轉帳）').phase).toBe(3);
    expect(at('收尾款（現金／刷卡）')).toMatchObject({ phase: 7, due: '2027-03-01', tab: 'money' });
    expect(t.some((x) => /第二期|30–50/.test(x.title))).toBe(false);
    expect(EOS.payRule(EOS.defaultSettings('A'))).toEqual({ deposit: 2000, balanceNote: '活動當天付清（現金或刷卡）' });
    expect(EOS.payRule({ fin: { deposit: 3000, balanceNote: '活動前 3 天匯款' } })).toEqual({ deposit: 3000, balanceNote: '活動前 3 天匯款' });
    expect(EOS.payRule({ fin: { deposit: 0 } }).deposit).toBe(0);
    expect(EOS.payRule({}).deposit).toBe(2000);
    expect(EOS.payRule(null).balanceNote).toBe('活動當天付清（現金或刷卡）');
  });
  test('示範資料：訂金都是 2,000、辦完的活動尾款當天收齊', () => {
    const d = plain(EOS.demoData(NOW));
    const signed = d.events.filter((e) => ['signed', 'prep', 'done', 'closed'].includes(e.status));
    expect(signed.length).toBeGreaterThan(0);
    signed.forEach((e) => expect(e.fin.pays.find((p) => p.kind === '訂金').amount).toBe(Math.min(2000, EOS.money(e, d).revenue)));
    d.events.filter((e) => ['done', 'closed'].includes(e.status)).forEach((e) => {
      expect(EOS.money(e, d).unpaid).toBe(0);
      expect(e.fin.pays.find((p) => p.kind === '尾款').date).toBe(e.date);
    });
  });
  test('小型活動（提前 30 天）會壓縮，不會排到 60 天前', () => {
    const t = EOS.makeTasks('2027-03-01', 30);
    expect(t[0].due).toBe('2027-01-30'); // D-30
    expect(t.filter((x) => x.phase === 6).every((x) => x.due < '2027-03-01')).toBe(true);
  });
  test('現在在哪個階段', () => {
    const ev = { date: '2027-03-01', status: 'prep', tasks: EOS.makeTasks('2027-03-01', 60) };
    ev.tasks.filter((x) => x.phase <= 3).forEach((x) => { x.done = true; });
    expect(EOS.phaseNow(ev).name).toBe('籌備規劃');
    // 沒有階段的工作（匯入或手動加的）不能讓首頁壞掉：照日期判斷
    const odd = { date: '2027-03-01', status: 'prep', tasks: [{ id: 'x', title: '自己加的', due: '2027-02-20', done: false }] };
    expect(EOS.phaseNow(odd, '2027-02-25').name).toBeTruthy();
  });
});

describe('清洗', () => {
  test('照片網址只收自己的圖、https、單機和示範圖；不收 javascript:', () => {
    const out = EOS.clean('events', {
      title: 'x',
      date: '2026-12-20',
      photos: [
        { url: 'https://blob.example/a.jpg' }, { url: 'javascript:alert(1)' }, { url: `/event-os/api/img/${'a'.repeat(32)}` },
        { url: 'local:ph123' }, { url: EOS.demoPhoto(1, '測試') }, { url: 'http://insecure/x.jpg' },
      ],
    }, 'e1');
    expect(out.photos.map((p) => p.url.slice(0, 12))).toEqual(['https://blob', '/event-os/ap', 'local:ph123', 'data:image/s']);
  });
  test('拿掉 __proto__、太長的字截斷、日期和狀態不對就修正', () => {
    const out = EOS.clean('events', JSON.parse('{"__proto__":{"x":1},"title":"' + 'a'.repeat(500) + '","date":"明天","status":"hack"}'), 'e1');
    expect(out.title.length).toBeLessThanOrEqual(3000);
    expect(out.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(out.status).toBe('inquiry');
    expect({}.x).toBeUndefined();
  });
});
