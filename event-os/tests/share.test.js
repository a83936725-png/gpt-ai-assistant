/* 活動企劃營運系統：分享出去的東西（LINE 交接文字、給客人的方案頁）、肖像權、需求單欄位。 */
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
const NOW = Date.parse('2026-12-16T10:00:00+08:00');
const db = plain({ ...EOS.demoData(NOW), supplies: EOS.seedSupplies(), settings: EOS.defaultSettings('小日子活動企劃') });
const ev = db.events.find((e) => (e.fin.pays || []).length && (e.rundown || []).length && (e.crew || []).length && e.pmId);

describe('LINE 交接文字', () => {
  test('有基本資料、需求單、流程、廠商；不含任何金額', () => {
    const t = EOS.handoverText(ev, db);
    expect(t.startsWith(`【活動交接】${ev.title}`)).toBe(true);
    expect(t).toContain('【需求單】');
    expect(t).toContain('【當天流程】');
    expect(t).toContain('【廠商】');
    expect(t).toContain(`負責 PM：${db.staff.find((s) => s.id === ev.pmId).name}`);
    expect(t).toContain(`照片：${EOS.consentOf(ev.consent).name}`);
    expect(t).not.toContain('【物資打包】'); // 預設不放
    expect(t).not.toMatch(/\$|元|訂金|報價/);
  });
  test('可以選要哪些段落；物資打包要勾才有', () => {
    const t = EOS.handoverText(ev, db, {
      form: false, rundown: false, crew: false, supplies: true,
    });
    expect(t).not.toContain('【需求單】');
    expect(t).not.toContain('【當天流程】');
    expect(t).toContain('【物資打包】');
  });
  test('LINE 分享網址把文字編碼好', () => {
    expect(EOS.lineShareUrl('a b&c\n中')).toBe('https://line.me/R/share?text=a%20b%26c%0A%E4%B8%AD');
  });
});

describe('給客人的方案頁', () => {
  test('沒勾價格就完全沒有金額；聯絡電話、來源不會放進需求', () => {
    const d = EOS.planData(ev, db, { form: true, rundown: true });
    expect(d.$).toBeUndefined();
    expect(d.it.every((i) => i.p === undefined)).toBe(true);
    expect(d.co).toBe('小日子活動企劃');
    expect(d.st).toHaveLength(8);
    expect(d.st.filter((s) => s.now).length).toBeLessThanOrEqual(1);
    const labels = d.fm.map(([k]) => k);
    expect(labels).not.toContain('聯絡電話');
    expect(labels.join()).not.toMatch(/來源/);
    expect(d.rd.length).toBeGreaterThan(0);
    expect(JSON.stringify(d)).not.toMatch(/"(cost|costs|profit|margin|supplyCosts)"/);
  });
  test('勾了價格：品項金額、合計、已收、尾款跟系統算的一樣；不給成本和毛利', () => {
    const d = EOS.planData(ev, db, { prices: true, payNote: '活動當天付清' });
    const m = EOS.money(ev, db);
    expect(d.$).toMatchObject({
      g: m.gross, r: m.revenue, pd: m.paid, un: m.unpaid, pn: '活動當天付清',
    });
    expect(d.$.cost).toBeUndefined();
    expect(d.it.reduce((s, i) => s + i.q * i.p, 0)).toBe(m.gross);
  });
  test('照片只收 https，最多 12 張', () => {
    const photos = [{ url: 'javascript:alert(1)' }, { url: 'local:abc' }, ...Array.from({ length: 20 }, (_, i) => ({ url: `https://blob.example/${i}.jpg`, cap: `圖${i}` }))];
    const d = EOS.planData(ev, db, { photos });
    expect(d.pt).toHaveLength(12);
    expect(d.pt.every((p) => p.u.startsWith('https://'))).toBe(true);
  });
  test('壓縮成網址再解回來一模一樣；壞掉的連結給看得懂的錯誤', async () => {
    const d = EOS.planData(ev, db, {
      prices: true, rundown: true, form: true, note: '有問題 LINE 我們', phone: '0912-345-678',
    });
    const tok = await EOS.planEncode(d);
    expect(tok).toMatch(/^z[A-Za-z0-9_-]+$/);
    expect(tok.length).toBeLessThan(JSON.stringify(d).length);
    expect(plain(await EOS.planDecode(`#d=${tok}`))).toEqual(plain(d));
    await expect(EOS.planDecode('#d=abc')).rejects.toThrow(/不完整/);
    await expect(EOS.planDecode(`z${'A'.repeat(40)}`)).rejects.toThrow();
  });
  test('方案頁的文字全部跳脫，照片不是 https 就不放', () => {
    const html = EOS.planHtml({
      v: 1, t: '<script>alert(1)</script>', co: '"><img src=x onerror=1>', d: '2027-01-09', it: [{ n: '<b>佈置</b>', q: 1, p: 100 }],
      $: { g: 100, r: 100, pd: 0, un: 100, pn: '<i>當天</i>' }, st: [{ d: '2026-12-01', t: '<u>簽約</u>', ok: true }],
      pt: [{ u: 'javascript:alert(1)', c: 'x' }, { u: 'https://a.example/1.jpg" onerror="x', c: 'y' }, { u: 'https://a.example/2.jpg', c: '<s>' }], ph: '0912<script>',
    });
    expect(html).not.toMatch(/<script|<img src=x|<b>佈置|<i>當天|<u>|<s>|javascript:|onerror="/);
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('src="https://a.example/2.jpg"');
    expect(html).toContain('$100');
    expect(html).toContain('href="tel:0912"');
  });
});

describe('肖像權', () => {
  const p = (kind) => ({ url: 'https://x', kind });
  test('同意公開全部可用；不露臉只放沒有人的照片；還沒問、不公開都不放', () => {
    expect(EOS.photoPublic({ consent: 'public' }, p('活動'))).toBe(true);
    expect(EOS.photoPublic({ consent: 'noface' }, p('佈置'))).toBe(true);
    expect(EOS.photoPublic({ consent: 'noface' }, p('活動'))).toBe(false);
    expect(EOS.photoPublic({ consent: '' }, p('佈置'))).toBe(false);
    expect(EOS.photoPublic({}, p('佈置'))).toBe(false);
    expect(EOS.photoPublic({ consent: 'private' }, p('佈置'))).toBe(false);
  });
  test('存檔時不認得的值變回「還沒問」；收據照片網址不安全就拿掉', () => {
    expect(EOS.clean('events', { consent: 'evil', date: '2027-01-01' }, 'e1').consent).toBe('');
    expect(EOS.clean('events', { consent: 'noface', date: '2027-01-01' }, 'e1').consent).toBe('noface');
    expect(EOS.clean('purchases', { receipt: 'javascript:alert(1)' }, 'p1').receipt).toBeUndefined();
    expect(EOS.clean('purchases', { receipt: 'https://blob.example/r.jpg' }, 'p1').receipt).toBe('https://blob.example/r.jpg');
    expect(EOS.clean('purchases', { receipt: 'local:ph_1' }, 'p1').receipt).toBe('local:ph_1');
  });
  test('示範資料簽約以後的活動都問過了', () => {
    db.events.filter((e) => ['signed', 'prep', 'done', 'closed'].includes(e.status)).forEach((e) => expect(EOS.CONSENT.some((c) => c.k && c.k === e.consent)).toBe(true));
  });
});

describe('需求單欄位', () => {
  test('欄位類型有單選、複選、是否；簽約階段多了肖像權和方案頁兩件事', () => {
    expect(EOS.FORM_TYPES.map((t) => t.v)).toEqual(['text', 'textarea', 'number', 'date', 'tel', 'select', 'multi', 'yesno']);
    const titles = EOS.PHASES.find((x) => x.n === 3).tasks;
    expect(titles).toContain('問客人照片能不能公開（肖像權）');
    expect(titles).toContain('傳方案頁給客人');
  });
});
