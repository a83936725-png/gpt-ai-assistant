/* 活動企劃營運系統：資料表匯出（tables.js）。之後要搬進資料庫，靠的就是這份定義和匯出檔。 */
import { describe, expect, test } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import zlib from 'zlib';

const dir = path.join(process.cwd(), 'event-os', 'js');
const ctx = vm.createContext({ console, TextEncoder });
['core.js', 'seed.js', 'tables.js'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f }));
const { EOS } = ctx;
const plain = (x) => JSON.parse(JSON.stringify(x));
const NOW = Date.parse('2026-12-16T10:00:00+08:00');
const db = plain({
  ...EOS.demoData(NOW), supplies: EOS.seedSupplies(), templates: EOS.seedTemplates(), settings: EOS.defaultSettings('測試活動企劃'),
});

// 讀 ZIP（不壓縮）：每個檔的名稱、內容，順便驗 CRC 和中央目錄
function unzip(buf) {
  const b = Buffer.from(buf);
  const end = b.length - 22;
  expect(b.readUInt32LE(end)).toBe(0x06054b50);
  const count = b.readUInt16LE(end + 10);
  let cen = b.readUInt32LE(end + 16);
  const out = [];
  for (let i = 0; i < count; i += 1) {
    expect(b.readUInt32LE(cen)).toBe(0x02014b50);
    expect(b.readUInt16LE(cen + 8) & 0x0800).toBe(0x0800); // 檔名是 UTF-8
    const crc = b.readUInt32LE(cen + 16);
    const size = b.readUInt32LE(cen + 20);
    const nameLen = b.readUInt16LE(cen + 28);
    const off = b.readUInt32LE(cen + 42);
    const name = b.subarray(cen + 46, cen + 46 + nameLen).toString('utf8');
    expect(b.readUInt32LE(off)).toBe(0x04034b50);
    const data = b.subarray(off + 30 + b.readUInt16LE(off + 26), off + 30 + b.readUInt16LE(off + 26) + size);
    expect(zlib.crc32(data)).toBe(crc);
    out.push({ name, text: data.toString('utf8') });
    cen += 46 + nameLen;
  }
  return out;
}

describe('資料表定義', () => {
  test('22 張表、代號不重複，每個欄位都有中文名稱和類型', () => {
    expect(EOS.TABLES.length).toBe(22);
    expect(new Set(EOS.TABLES.map((t) => t.key)).size).toBe(22);
    EOS.TABLES.forEach((t) => {
      expect(t.name && t.desc).toBeTruthy();
      expect(new Set(t.cols.map((c) => c.k)).size).toBe(t.cols.length);
      t.cols.forEach((c) => expect(c.label && c.type).toBeTruthy());
    });
  });
  test('每個「→ 表.欄位」都指得到真的表和編號欄位', () => {
    const byName = Object.fromEntries(EOS.TABLES.map((t) => [t.name, t]));
    const refs = EOS.TABLES.flatMap((t) => t.cols.filter((c) => /^→/.test(c.note)).map((c) => c.note.replace(/^→\s*/, '')));
    expect(refs.length).toBeGreaterThan(20);
    refs.forEach((r) => {
      const [tName, cLabel] = r.split('.');
      expect(byName[tName]).toBeTruthy();
      const target = byName[tName].cols.find((c) => c.label === cLabel);
      expect(target && target.type).toBe('編號');
    });
  });
  test('示範資料攤平後，明細表的編號都對得上主檔', () => {
    const t = Object.fromEntries(EOS.buildTables(db).map((x) => [x.key, x]));
    const ids = (key) => new Set(t[key].rows.map((r) => r[0]));
    const col = (key, k) => t[key].cols.findIndex((c) => c.k === k);
    const events = ids('events');
    expect(events.size).toBe(db.events.length);
    ['event_quote', 'event_costs', 'event_supplies', 'event_tasks', 'event_rundown'].forEach((key) => {
      expect(t[key].rows.length).toBeGreaterThan(0);
      t[key].rows.forEach((r) => expect(events.has(r[col(key, 'eventId')])).toBe(true));
    });
    const clients = ids('clients');
    t.events.rows.forEach((r) => { const c = r[col('events', 'clientId')]; if (c) expect(clients.has(c)).toBe(true); });
    const supplies = ids('supplies');
    t.event_supplies.rows.forEach((r) => expect(supplies.has(r[col('event_supplies', 'supplyId')])).toBe(true));
  });
});

describe('權限：看不到的就不匯出', () => {
  test('看不到金額：金額表整張不給、其他表的金額欄位拿掉', () => {
    const all = EOS.buildTables(db);
    const noMoney = EOS.buildTables(db, { money: false });
    expect(all.length).toBe(22);
    expect(noMoney.map((t) => t.key)).not.toContain('event_quote');
    expect(noMoney.map((t) => t.key)).not.toContain('fixed_costs');
    noMoney.forEach((t) => t.cols.forEach((c) => expect(c.money).toBe(false)));
    const ev = noMoney.find((t) => t.key === 'events');
    expect(ev.cols.map((c) => c.k)).not.toContain('profit');
    ev.rows.forEach((r) => expect(r.length).toBe(ev.cols.length));
  });
  test('看不到個資：員工表只剩基本資料', () => {
    const staff = EOS.buildTables(db, { priv: false }).find((t) => t.key === 'staff');
    expect(staff.cols.some((c) => c.priv)).toBe(false);
    expect(EOS.TABLES.find((t) => t.key === 'staff').cols.some((c) => c.priv)).toBe(true);
  });
});

describe('CSV', () => {
  test('公式開頭加 \'、逗號引號換行包起來、數字照原樣', () => {
    expect(EOS.csvCell('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
    expect(EOS.csvCell('+886912')).toBe("'+886912");
    expect(EOS.csvCell('-1')).toBe("'-1");
    expect(EOS.csvCell('@a')).toBe("'@a");
    expect(EOS.csvCell('a,b')).toBe('"a,b"');
    expect(EOS.csvCell('第一行\n第二行')).toBe('"第一行\n第二行"');
    expect(EOS.csvCell(-1200)).toBe('-1200');
    expect(EOS.csvCell(NaN)).toBe('');
    expect(EOS.csvCell(null)).toBe('');
  });
  test('有 BOM，Excel 打開中文不亂碼', () => {
    const s = EOS.toCsv([['名稱', '金額'], ['抓周', 100]]);
    expect(s.charCodeAt(0)).toBe(0xFEFF);
    expect(s.slice(1)).toBe('名稱,金額\r\n抓周,100\r\n');
  });
});

describe('ZIP 匯出', () => {
  test('crc32 和 Node 內建的一樣', () => {
    const bytes = new TextEncoder().encode('活動企劃 event-os 123');
    expect(EOS.crc32(bytes)).toBe(zlib.crc32(Buffer.from(bytes)));
    expect(EOS.crc32(new Uint8Array(0))).toBe(0);
  });
  test('負責人：25 個檔，含欄位說明、22 張表、說明文字、完整備份，打得開', () => {
    const files = EOS.exportFiles(db, {
      company: '測試活動企劃', date: '2026-12-16', origin: 'https://example.test', backup: db,
    });
    const out = unzip(EOS.zip(files, new Date(2026, 11, 16, 10, 0, 0)));
    expect(out.length).toBe(25);
    expect(out[0].name).toBe('00_資料表說明.csv');
    expect(out[1].name).toBe('01_clients_客戶.csv');
    expect(out[22].name).toBe('22_fixed_costs_每月固定成本.csv');
    expect(out.map((f) => f.name)).toEqual(expect.arrayContaining(['請先看我.txt', 'system-backup.json']));
    expect(JSON.parse(out.find((f) => f.name === 'system-backup.json').text).events.length).toBe(db.events.length);
    const events = out.find((f) => f.name === '02_events_活動.csv').text;
    expect(events.startsWith('\uFEFF活動編號,')).toBe(true);
    expect(events.split('\r\n').length - 2).toBe(db.events.length); // 去掉表頭和最後的空行
    const dict = out[0].text;
    expect(dict).toContain('活動,02_events_活動.csv,客戶編號,clientId,編號,→ 客戶.客戶編號');
  });
  test('看不到金額的人：沒有金額表、沒有備份，說明裡講清楚', () => {
    const files = EOS.exportFiles(db, { money: false, priv: false, company: '測試活動企劃', date: '2026-12-16' });
    const names = files.map((f) => f.name);
    expect(names).not.toContain('system-backup.json');
    expect(names.some((n) => n.includes('event_quote'))).toBe(false);
    expect(files.length).toBe(1 + 16 + 1);
    expect(files.find((f) => f.name === '請先看我.txt').data).toContain('看不到金額');
  });
  test('照片網址：上傳的變完整網址，示範圖和單機照片換成說明', () => {
    const d = plain(db);
    d.events[0].photos = [{ id: 'p1', url: '/event-os/api/img/abc', cap: '主桌' }, { id: 'p2', url: 'local:xyz' }, { id: 'p3', url: 'data:image/png;base64,AA' }];
    const photos = EOS.buildTables(d, { origin: 'https://example.test' }).find((t) => t.key === 'event_photos');
    const urlCol = photos.cols.findIndex((c) => c.k === 'url');
    const urls = photos.rows.filter((r) => r[0] === d.events[0].id || r[1] === d.events[0].id).map((r) => r[urlCol]);
    expect(urls).toEqual(expect.arrayContaining(['https://example.test/event-os/api/img/abc', '（只存在單機模式的那台裝置）', '（示範示意圖）']));
  });
});
