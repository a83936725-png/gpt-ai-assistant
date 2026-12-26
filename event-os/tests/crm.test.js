/* 活動企劃營運系統：預約排程（撞期、空檔）、問卷（進度、客人答案的整理）、作品集（編號、線上版、跳脫）。 */
import { describe, expect, test } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import vm from 'vm';

const dir = path.join(process.cwd(), 'event-os', 'js');
const ctx = vm.createContext({
  console, TextEncoder, TextDecoder, Response, Blob, CompressionStream, DecompressionStream, btoa, atob,
});
['core.js', 'seed.js', 'share.js'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f }));
const { EOS } = ctx;
const plain = (x) => JSON.parse(JSON.stringify(x));

// 2027-03-06 是週六、03-08 是週一
const D = '2027-03-06';
const db = {
  settings: { company: '小日子活動企劃', phone: '04-2222-3333', address: '台中市西區小日子', booking: { open: '10:00', close: '18:00', slot: 30, dur: 60, off: ['1'] } },
  clients: [{ id: 'c1', name: '王小姐', contact: '王太太', phone: '0912-000-111' }, { id: 'c2', name: '林先生' }],
  staff: [{ id: 's1', name: '柏丞' }, { id: 's2', name: '小美' }],
  events: [
    { id: 'e1', title: '抓周派對', date: D, start: '13:00', end: '16:00', status: 'signed', pmId: 's1' },
    { id: 'e2', title: '取消的活動', date: D, start: '10:00', end: '12:00', status: 'cancel' },
  ],
  schedule: [
    { id: 'b1', title: '王小姐・諮詢', date: D, time: '10:00', end: '11:00', clientId: 'c1', kind: '諮詢', status: 'ok', staffIds: ['s2'] },
    { id: 'b2', title: '林先生・諮詢', date: D, time: '11:00', end: '12:00', clientId: 'c2', kind: '諮詢', status: 'cancel' },
    { id: 'm1', title: '採購', date: D, time: '16:30', end: '17:30', kind: '採購', staffIds: ['s1'] },
  ],
};
const r = EOS.bookRule(db.settings);
const hm = (list) => list.map((x) => `${EOS.fromMin(x.a)}-${EOS.fromMin(x.b)}`);

describe('預約排程', () => {
  test('營業時間：設定的用設定的，亂填的用預設', () => {
    expect(plain(r)).toEqual({
      open: '10:00', close: '18:00', slot: 30, dur: 60, off: [1],
    });
    expect(plain(EOS.bookRule({}))).toEqual({
      open: '10:00', close: '19:00', slot: 30, dur: 60, off: [],
    });
    expect(plain(EOS.bookRule({ booking: { open: '25:00', close: '09:00', slot: 7, dur: 'x', off: [9, '6', 6] } }))).toEqual({
      open: '10:00', close: '23:59', slot: 30, dur: 60, off: [6],
    });
  });
  test('預約就是有選客戶的行程；取消、沒來的不佔時段', () => {
    expect(EOS.isBooking(db.schedule[0])).toBe(true);
    expect(EOS.isBooking(db.schedule[2])).toBe(false);
    expect(EOS.liveBooking(db.schedule[1])).toBe(false);
    const busy = EOS.dayBusy(db, D, { rule: r });
    expect(busy.map((x) => `${x.kind}:${x.id}`)).toEqual(['booking:b1', 'event:e1', 'schedule:m1']);
  });
  test('還空著的時段：扣掉活動和預約，同事自己的採購不佔場地', () => {
    expect(hm(EOS.freeRanges(db, D, r))).toEqual(['11:00-13:00', '16:00-18:00']);
    expect(plain(EOS.freeSlots(db, D, r))).toEqual(['11:00', '11:30', '12:00', '16:00', '16:30', '17:00']);
    expect(plain(EOS.freeSlots(db, D, r, { dur: 120 }))).toEqual(['11:00', '16:00']);
    // 今天：從現在開始
    expect(plain(EOS.freeSlots(db, D, r, { from: 16 * 60 + 40 }))).toEqual(['17:00']);
    // 週一公休
    expect(plain(EOS.freeSlots(db, '2027-03-08', r))).toEqual([]);
    // 沒排東西的一天
    expect(EOS.freeSlots(db, '2027-03-09', r)).toHaveLength(15);
  });
  test('撞期：跟活動、其他預約、或接待同事的行程重疊才算', () => {
    const conf = (b) => EOS.bookConflicts(db, { date: D, ...b }, r).map((x) => `${x.id}:${x.why}`);
    expect(conf({ time: '12:00', end: '13:00' })).toEqual([]);
    expect(conf({ time: '12:30', end: '13:30' })).toEqual(['e1:有活動']);
    expect(conf({ time: '10:30' })).toEqual(['b1:已經有預約']);
    expect(conf({ time: '16:00', end: '17:00' })).toEqual([]);
    expect(conf({ time: '16:00', end: '17:00', staffIds: ['s1'] })).toEqual(['m1:同事有別的行程']);
    // 改自己那一筆不算撞到自己
    expect(conf({ id: 'b1', time: '10:00', end: '11:00' })).toEqual([]);
    // 被取消的那筆時段可以再約
    expect(conf({ time: '11:00', end: '12:00' })).toEqual([]);
  });
  test('提醒客人的訊息、傳空檔的文字', () => {
    const t = EOS.bookingText(db.schedule[0], db);
    expect(t).toContain('王太太 您好，這是 小日子活動企劃 的預約確認');
    expect(t).toContain('時間：3/6（六） 10:00–11:00');
    expect(t).toContain('地點：台中市西區小日子');
    expect(t).toContain('接待：小美');
    const f = EOS.freeText([{ date: D, ranges: EOS.freeRanges(db, D, r) }, { date: '2027-03-08', ranges: [] }], { company: '小日子', dur: 90 });
    expect(f).toContain('每次大約 90 分鐘');
    expect(f).toContain('3/6（六） 11:00–13:00、16:00–18:00');
    expect(f).not.toContain('3/8');
    expect(EOS.freeText([{ date: D, ranges: [] }])).toBe('');
  });
  test('清洗：預約狀態只收認得的', () => {
    expect(EOS.clean('schedule', { status: 'hack' }, 'x').status).toBe('');
    expect(EOS.clean('schedule', { status: 'noshow' }, 'x').status).toBe('noshow');
  });
});

describe('問卷', () => {
  const ev = {
    status: 'quoted',
    formDef: [{ k: 'contact', label: '聯絡人' }, { k: 'source', label: '來源', t: 'select', opts: ['IG'] }, { k: 'items', label: '物品', t: 'multi', opts: ['筆'] }, { k: 'n', label: '人數', t: 'number' }],
    form: { contact: '王', source: '', items: [] },
  };
  test('填了幾題、還缺哪些', () => {
    expect(plain(EOS.formProgress(ev))).toEqual({
      total: 4, filled: 1, missing: ['來源', '物品', '人數'], pct: 25,
    });
    expect(EOS.formProgress({}).total).toBe(EOS.BASE_FORM.length);
  });
  test('客人能填的題目不含內部用的「從哪裡知道我們」；取消、結案的不能填', () => {
    expect(EOS.clientFormDef(ev).map((f) => f.k)).toEqual(['contact', 'items', 'n']);
    expect(EOS.formOpen(ev)).toBe(true);
    expect(EOS.formOpen({ status: 'closed' })).toBe(false);
    expect(EOS.formOpen({ status: 'cancel' })).toBe(false);
  });
  test('整理客人的答案：控制字元拿掉、長度有上限、物件和陣列放錯地方不收', () => {
    const def = [{ k: 'a', t: 'text' }, { k: 'b', t: 'textarea' }, { k: 'c', t: 'date' }, { k: 'd', t: 'yesno' }, { k: 'e', t: 'number' }, { k: 'f', t: 'select' }];
    const out = plain(EOS.cleanAnswers(def, {
      a: `x\u0000y${'z'.repeat(400)}`, b: { evil: 1 }, c: '2027/03/06', d: '對', e: 'NaN', f: '隨便寫', __proto__: { x: 1 },
    }));
    expect(out.a).toHaveLength(300);
    expect(out.a.startsWith('xyz')).toBe(true);
    expect(out).toMatchObject({
      b: '', c: '', d: '', e: '', f: '隨便寫',
    });
    expect(plain(EOS.cleanAnswers(def, null))).toEqual({});
    expect(plain(EOS.cleanAnswers(def, ['a']))).toEqual({});
  });
});

describe('作品集', () => {
  const ID = 'a'.repeat(32);
  const o = {
    co: '小日子', title: '作品集', to: '王小姐', phone: '04-2222', intro: '<script>x</script>',
    sections: [
      { name: '抓周', items: [{ url: `/event-os/api/img/${ID}`, cap: '粉色<b>' }, { url: 'local:abc', cap: '只在這台' }, { url: 'https://blob.example/1.jpg', cap: '' }] },
      { name: '生日', items: [{ url: 'data:image/svg+xml;utf8,<svg/>', cap: '示範' }] },
    ],
    packs: [{ n: '基本方案', d: '3 小時', p: 22000 }, { n: '豪華', p: '' }],
  };
  test('線上版：我們的照片只記編號、https 留網址，只存在某台裝置的、不是示範資料畫的 SVG 拿掉', () => {
    const d = plain(EOS.folioData(o, { forLink: true, at: '2027-01-01' }));
    expect(d.v).toBe(2);
    expect(d.s).toEqual([{ n: '抓周', it: [{ i: ID, c: '粉色<b>' }, { u: 'https://blob.example/1.jpg', c: '' }] }]);
    expect(d.pk).toEqual([{ n: '基本方案', d: '3 小時', p: 22000 }, { n: '豪華', d: '' }]);
    const all = plain(EOS.folioData(o));
    expect(all.s.map((s) => s.it.length)).toEqual([3, 1]);
  });
  test('最多 60 張', () => {
    const many = { sections: [{ name: 'A', items: Array.from({ length: 50 }, () => ({ url: 'https://x.example/a.jpg' })) }, { name: 'B', items: Array.from({ length: 50 }, () => ({ url: 'https://x.example/b.jpg' })) }] };
    const d = EOS.folioData(many, { forLink: true });
    expect(d.s.reduce((n, s) => n + s.it.length, 0)).toBe(60);
  });
  test('編號 A1、A2、B1；文字都跳脫，照片只收我們的編號和 https', () => {
    const d = plain(EOS.folioData(o, { forLink: true }));
    d.s[0].it.push({ u: 'javascript:alert(1)', c: 'x' }, { i: '../../etc', c: 'y' });
    const html = EOS.folioHtml(d, { sheet: true });
    expect(html).toContain(`src="/event-os/api/img/${ID}"`);
    expect(html).toContain('<b>A1</b>粉色&lt;b&gt;');
    expect(html).toContain('<b>A2</b>');
    expect(html).not.toMatch(/<script|javascript:|etc"/);
    expect(html).toContain('☐ A2');
    expect(html).toContain('$22,000 起');
    expect(html).toContain('王小姐 您好');
  });
  test('線上版可以點愛心；挑好的話', () => {
    const d = plain(EOS.folioData(o, { forLink: true }));
    const html = EOS.folioHtml(d, { pick: new Set(['A2', '方案:基本方案']) });
    expect(html).toContain('data-pick="A1" aria-pressed="false"');
    expect(html).toContain('data-pick="A2" aria-pressed="true"');
    expect(html).toContain('data-pick="方案:基本方案" aria-pressed="true"');
    expect(EOS.folioPickText(d, ['A2', 'A1', '方案:基本方案'])).toBe('您好，我看了「作品集」。\n喜歡的照片：A2、A1\n想了解的方案：基本方案');
    expect(EOS.folioPickText({}, [])).toContain('想跟你們聊聊');
  });
  test('壓進網址再解開；拿方案頁的連結來開作品集會說看不懂', async () => {
    const d = plain(EOS.folioData(o, { forLink: true }));
    const tok = await EOS.planEncode(d);
    expect(plain(await EOS.folioDecode(tok))).toEqual(d);
    await expect(EOS.planDecode(tok)).rejects.toThrow('格式看不懂');
    const planTok = await EOS.planEncode({ v: 1, t: 'x' });
    await expect(EOS.folioDecode(planTok)).rejects.toThrow('格式看不懂');
  });
  test('方案頁的照片：存在資料庫的照片也能放（以前只收 https）', () => {
    const ev = { title: 'x', date: '2027-01-01', photos: [] };
    const d = EOS.planData(ev, { settings: {} }, { photos: [{ url: `/event-os/api/img/${ID}`, cap: 'a' }, { url: 'local:z' }] });
    expect(plain(d.pt)).toEqual([{ i: ID, c: 'a' }]);
    expect(EOS.planHtml(d)).toContain(`src="/event-os/api/img/${ID}"`);
  });
});

describe('示範圖放進線上版（連結只帶編號和字，客人那邊再畫）', () => {
  const svgOf = (u) => decodeURIComponent(u.slice(u.indexOf(',') + 1));
  test('認得示範圖：新的有編號，舊的（沒有編號）用顏色找；畫出來跟原本一樣', () => {
    const a = EOS.demoPhoto(7, '森林小動物');
    expect(plain(EOS.demoArtRef(a))).toEqual({ s: 7, l: '森林小動物' });
    expect(EOS.photoSrc(EOS.photoRef(a))).toBe(a);
    const old = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgOf(a).replace(/<desc>s\d+<\/desc>/, ''))}`;
    expect(plain(EOS.demoArtRef(old))).toEqual({ s: 7 % EOS.DEMO_ART.length, l: '森林小動物' });
  });
  test('不是示範圖的 SVG、別的圖片不認', () => {
    expect(EOS.demoArtRef('data:image/svg+xml;utf8,<svg/>')).toBeNull();
    expect(EOS.demoArtRef('data:image/png;base64,AAAA')).toBeNull();
    expect(EOS.demoArtRef('https://x.example/a.svg')).toBeNull();
    expect(EOS.demoArtRef(null)).toBeNull();
  });
  test('圖上的字會跳脫、最多 12 個字；編號不是數字就不畫', () => {
    const svg = svgOf(EOS.photoSrc({ d: [5, '<script>alert(1)</script>超過十二個字的字字字字'] }));
    expect(svg).not.toContain('<script');
    expect(svg).toContain('>&lt;script&gt;aler</text>');
    expect(svg).not.toContain('超過');
    expect(svg).toContain('<desc>s5</desc>');
    expect(plain(EOS.demoArtRef(EOS.demoArt(-3.7, 'a&b')))).toEqual({ s: 4, l: 'a&b' });
    ['abc', null, '5', Infinity].forEach((x) => expect(EOS.photoSrc({ d: [x, 'x'] })).toBe(''));
    expect(EOS.photoSrc({ d: 'x' })).toBe('');
  });
  test('作品集線上版：示範圖留下來（只帶編號），客人打開會畫出示意圖', async () => {
    const o = { title: '作品集', sections: [{ name: '抓周', items: [{ url: EOS.demoPhoto(3, '粉色夢幻'), cap: '主題佈置' }, { url: 'local:x' }] }] };
    const d = plain(EOS.folioData(o, { forLink: true }));
    expect(d.s).toEqual([{ n: '抓周', it: [{ d: [3, '粉色夢幻'], c: '主題佈置' }] }]);
    const back = plain(await EOS.folioDecode(await EOS.planEncode(d)));
    const html = EOS.folioHtml(back, { pick: new Set() });
    expect(html).toContain('src="data:image/svg+xml;charset=utf-8,');
    expect(html).toContain('A1');
  });
  test('示範資料的每一張照片都認得出來；方案頁也放得進去', () => {
    const demo = EOS.demoData(Date.UTC(2027, 0, 15));
    const ph = demo.events.flatMap((e) => e.photos || []);
    expect(ph.length).toBeGreaterThan(10);
    expect(ph.every((p) => EOS.demoArtRef(p.url))).toBe(true);
    const ev = demo.events.find((e) => (e.photos || []).length);
    const pd = EOS.planData(ev, demo, { photos: ev.photos });
    expect(pd.pt.length).toBe(Math.min(ev.photos.length, 12));
    expect(pd.pt[0].d).toBeTruthy();
  });
});
