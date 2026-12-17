/* 活動企劃營運系統：總資料庫的分類規則（library.js）和讀檔（files.js 的解壓縮、文字編碼）。 */
import { describe, expect, test } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import zlib from 'zlib';

const dir = path.join(process.cwd(), 'event-os', 'js');
const ctx = vm.createContext({
  console, TextEncoder, TextDecoder, Blob, Response, DecompressionStream, DataView, Uint8Array, URL,
});
['core.js', 'seed.js', 'library.js', 'files.js'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f }));
const { EOS } = ctx;
const L = EOS.LIB;
const plain = (x) => JSON.parse(JSON.stringify(x));
const TODAY = '2026-12-17';

describe('值的整理', () => {
  test('日期：西元、民國、只有月日、Excel 序號、8 碼', () => {
    expect(L.parseDate('2026/1/3')).toBe('2026-01-03');
    expect(L.parseDate('2026年1月3日（六）')).toBe('2026-01-03');
    expect(L.parseDate('115/3/8')).toBe('2026-03-08');
    expect(L.parseDate('民國115年3月8日')).toBe('2026-03-08');
    expect(L.parseDate('3/8', 2027)).toBe('2027-03-08');
    expect(L.parseDate(46000)).toBe('2025-12-09');
    expect(L.parseDate('20260308')).toBe('2026-03-08');
    expect(L.parseDate('2026/2/30')).toBe('');
    expect(L.parseDate('下週')).toBe('');
  });
  test('時間、電話、金額', () => {
    expect(L.parseTime('下午2:30')).toBe('14:30');
    expect(L.parseTime('晚上7點')).toBe('19:00');
    expect(L.parseTime(0.5)).toBe('12:00');
    expect(L.parseTel(912345678)).toBe('0912345678');
    expect(L.parseTel('+886 912-345-678')).toBe('0912-345-678');
    expect(L.phoneKey('0912-345-678')).toBe(L.phoneKey('+886912345678'));
    expect(L.parseNum('$3,500 起')).toBe(3500);
    expect(L.parseNum('1.5萬')).toBe(15000);
    expect(L.parseNum('2500～5000')).toBe(2500);
    expect(L.parseNum('')).toBe(0);
  });
  test('自動分類：廠商類別、物資分類、活動類型、狀態、角色', () => {
    expect(L.guessVcat('婚攝')).toBe('photo');
    expect(L.guessVcat('主持團隊')).toBe('host');
    expect(L.guessVcat('甜點')).toBe('food');
    expect(L.guessVcat('隨便')).toBe('');
    expect(L.guessScat('氣球打氣機')).toBe('設備器材');
    expect(L.guessScat('鋁箔氣球')).toBe('氣球佈置');
    expect(L.guessScat('紙杯')).toBe('派對餐具');
    expect(L.guessType('寶寶週歲')).toBe('抓周');
    expect(L.guessStatus('已付訂')).toBe('signed');
    expect(L.guessRole('活動企劃')).toBe('pm');
    expect(L.guessRole('老闆')).toBe('part'); // 匯入的人不會變成負責人
  });
});

describe('表格：看欄位名稱判斷是哪一種資料', () => {
  test('欄位名稱不在第一列也找得到；合計、重複的表頭跳過；沒對到的欄放備註', () => {
    const rows = [['2026 合作廠商'], [], ['廠商名稱', '類別', '電話', '合作價格', '特色'],
      ['小樹攝影', '攝影', 912345678, '8,000', '擅長抓周'], ['廠商名稱', '類別', '電話', '合作價格', '特色'], ['合計', '', '', 8000, '']];
    const det = L.detectSheet(rows, '');
    expect(plain(det)).toMatchObject({ col: 'vendors', header: 2 });
    const flats = plain(L.sheetFlats(rows, det));
    expect(flats).toEqual([{ flat: { name: '小樹攝影', cat: '攝影', phone: 912345678, cost: '8,000' }, extra: [['特色', '擅長抓周']] }]);
    const v = plain(L.fromFlat('vendors', flats[0].flat, { extra: flats[0].extra }));
    expect(v).toMatchObject({
      name: '小樹攝影', cat: 'photo', phone: '0912345678', fin: { cost: 8000 }, note: '特色：擅長抓周', active: true,
    });
  });
  test('每一種都認得出來；檔名、工作表名稱幫忙判斷', () => {
    const d = (rows, hint) => (L.detectSheet(rows, hint) || {}).col || '';
    expect(d([['客人', '電話', 'LINE', '來源']])).toBe('clients');
    expect(d([['品名', '庫存', '單位', '存放位置']])).toBe('supplies');
    expect(d([['姓名', '職稱', '手機', '身分證字號']])).toBe('staff');
    expect(d([['活動日期', '客戶', '活動類型', '金額']])).toBe('events');
    expect(d([['日期', '時間', '行程', '地點']])).toBe('schedule');
    expect(d([['名稱', '電話']], '')).toBe('clients');
    expect(d([['名稱', '電話']], '合作廠商.xlsx')).toBe('vendors');
    expect(d([['想法'], ['明年多做企業活動']])).toBe('');
  });
  test('CSV（引號、逗號）、文字裡的表格（Markdown、Tab）、JSON', () => {
    expect(plain(L.parseCsv('名稱,備註\n"A, Inc","說 ""好"""\n'))).toEqual([['名稱', '備註'], ['A, Inc', '說 "好"']]);
    expect(plain(L.parseCsv('a\tb\n1\t2'))).toEqual([['a', 'b'], ['1', '2']]);
    const t = plain(L.textTables('前言\n| 名稱 | 類別 |\n|---|---|\n| **阿明** | 主持 |\n\n日期\t行程\n12/20\t場勘\n結尾'));
    expect(t.map((x) => x.rows)).toEqual([[['名稱', '類別'], ['阿明', '主持']], [['日期', '行程'], ['12/20', '場勘']]]);
    expect(plain(L.jsonSheets([{ name: 'A', tags: ['x', 'y'] }, { name: 'B', n: 2 }]))).toEqual([{ name: '資料', rows: [['name', 'tags', 'n'], ['A', 'x、y', ''], ['B', '', 2]] }]);
  });
  test('原檔內容只留需要的、有上限', () => {
    const o = plain(L.cleanOriginal({
      sheets: [{ name: 'x'.repeat(100), rows: [[1, 'a'.repeat(3000), { bad: 1 }, null]] }], text: 'hi', evil: '<script>',
    }));
    expect(o.sheets[0].name.length).toBe(60);
    expect(o.sheets[0].rows[0][1].length).toBe(2000);
    expect(o.sheets[0].rows[0][2]).toBe('[object Object]');
    expect(o.evil).toBeUndefined();
  });
});

describe('加進各項目：同一筆合併、只補空白；刪掉檔案時一起移除', () => {
  const base = () => plain({
    clients: [{ id: 'c1', name: '林媽媽', phone: '0933-123-456', note: '老客戶', rev: 3 }],
    vendors: [],
    supplies: [{ id: 's-plate', name: '紙盤', unit: '個', stock: 10, rev: 1 }],
    staff: [{ id: 'st-owner', name: '柏丞', role: 'owner', rev: 1 }],
    events: [],
    schedule: [],
    templates: [],
    purchases: [],
  });
  test('同電話合併（名字不同也是同一個人）；同一個檔案裡出現兩次的只加一次，備註接起來', () => {
    const plan = plain(L.planImport(base(), {
      clients: [{ flat: { name: '林小姐', phone: '0933123456', line: 'lin', note: '新備註' } }, { flat: { name: '王先生', phone: '0911' } }, { flat: { name: '王先生', note: '第二次' } }],
    }, { srcId: 'src1', today: TODAY }));
    expect(plan.fills).toEqual([{ col: 'clients', id: 'c1', patch: { line: 'lin' } }]); // 原本有備註，不蓋掉
    expect(plan.creates.map((x) => [x.rec.name, x.rec.note, x.rec.src])).toEqual([['王先生', '第二次', 'src1']]);
  });
  test('活動：連到客戶（沒有就新增）、負責人；過去的活動算結案、工作都做完；金額、訂金放進報價和收款', () => {
    const plan = plain(L.planImport(base(), {
      events: [{ flat: { date: '2026-03-08', client: '林媽媽', type: '週歲抓周', amount: '12,800', deposit: 2000, pm: '柏丞' } },
        { flat: { date: '2027-01-09', client: '張先生', clientPhone: '0911000111', title: '張寶寶生日' } }, { flat: { client: '沒有日期' } }],
    }, { srcId: 'src1', today: TODAY }));
    const evs = plan.creates.filter((x) => x.col === 'events').map((x) => x.rec);
    expect(evs[0]).toMatchObject({
      title: '林媽媽 抓周', type: '抓周', status: 'closed', clientId: 'c1', pmId: 'st-owner', src: 'src1', venue: '',
    });
    expect(evs[0].fin.quote).toEqual([{ name: '匯入的金額', qty: 1, price: 12800 }]);
    expect(evs[0].fin.pays).toEqual([{
      date: '2026-03-08', kind: '訂金', amount: 2000, note: '匯入',
    }]);
    expect(evs[0].tasks.every((t) => t.done)).toBe(true);
    expect(evs[1]).toMatchObject({ title: '張寶寶生日', status: 'inquiry', type: '生日派對' });
    expect(evs[1].tasks.some((t) => !t.done)).toBe(true);
    const chang = plan.creates.find((x) => x.col === 'clients').rec;
    expect(chang).toMatchObject({ name: '張先生', phone: '0911000111', src: 'src1' });
    expect(evs[1].clientId).toBe(chang.id);
    expect(plan.skipped).toBe(1);
  });
  test('物資：消耗品／重複使用自動判斷；已經有的只補空白（庫存不會被改）', () => {
    const plan = plain(L.planImport(base(), {
      supplies: [{ flat: { name: '紙盤', stock: 300, place: 'B櫃' } }, { flat: { name: '抓周道具組', stock: 2, unit: '組' } }, { flat: { name: '彩色鉛筆', stock: '12' } }],
    }, { srcId: 's', today: TODAY }));
    expect(plan.fills).toEqual([{ col: 'supplies', id: 's-plate', patch: { place: 'B櫃' } }]);
    expect(plan.creates.map((x) => [x.rec.name, x.rec.cat, x.rec.kind, x.rec.stock, x.rec.unit])).toEqual([['抓周道具組', '抓周道具', '重複使用', 2, '組'], ['彩色鉛筆', '文具', '消耗', 12, '個']]);
  });
  test('沒有權限的項目不加，算在 denied', () => {
    const plan = plain(L.planImport(base(), { clients: [{ flat: { name: 'A' } }], vendors: [{ flat: { name: 'B', cat: '攝影' } }] }, { can: (c) => c === 'vendors', today: TODAY }));
    expect(plan.denied).toEqual({ clients: 1 });
    expect(plan.creates.map((x) => x.col)).toEqual(['vendors']);
  });
  test('刪掉檔案：沒改過、沒被用到的刪；改過的、被用到的、負責人保留；補的欄位清回空白', () => {
    const db = base();
    db.clients.push({ id: 'c2', name: '新客', rev: 1 }, { id: 'c3', name: '有活動的', rev: 1 }, { id: 'c4', name: '被改過', rev: 2 });
    db.events.push({ id: 'e1', clientId: 'c3', rev: 1 }, { id: 'e2', clientId: 'c2', rev: 1, src: 'x' });
    db.clients[0].line = 'lin';
    db.clients[0].rev = 4;
    const items = [{ c: 'clients', id: 'c2', a: 'new', rev: 1 }, { c: 'clients', id: 'c3', a: 'new', rev: 1 }, { c: 'clients', id: 'c4', a: 'new', rev: 1 },
      { c: 'events', id: 'e2', a: 'new', rev: 1 }, { c: 'clients', id: 'c1', a: 'fill', rev: 4, f: ['line'] }, { c: 'staff', id: 'st-owner', a: 'new', rev: 1 }, { c: 'clients', id: 'gone', a: 'new', rev: 1 }];
    const r = plain(L.planRemove(db, items));
    expect(r.deletes).toEqual([{ c: 'events', id: 'e2' }, { c: 'clients', id: 'c2' }]); // e2 先刪，c2 就沒被用到了
    expect(r.unsets).toEqual([{ c: 'clients', id: 'c1', f: ['line'] }]);
    expect(r.kept).toEqual([{ c: 'clients', id: 'c3', why: 'used' }, { c: 'clients', id: 'c4', why: 'changed' }, { c: 'staff', id: 'st-owner', why: 'owner' }]);
    expect(plain(L.unsetPaths({ line: 'lin', fin: { cost: 5 }, tags: ['a'] }, ['line', 'fin.cost', 'tags']))).toEqual({ line: '', fin: { cost: 0 }, tags: [] });
  });
});

describe('AI 讀出來的', () => {
  test('只留認得的欄位；廠商類別換成中文名稱再分類；看不懂回 null', () => {
    const x = plain(L.parseExtract('好的：```json\n{"vendors":[{"name":"阿明","cat":"host","cost":"6000","evil":"x","nested":{"a":1}}],"staff":[{"name":"小美","skills":["主持","攝影"]}],"clients":"bad","summary":"名單"}\n```'));
    expect(x.vendors).toEqual([{ flat: { name: '阿明', cat: '主持團隊', cost: '6000' } }]);
    expect(x.staff).toEqual([{ flat: { name: '小美', skills: '主持、攝影' } }]);
    expect(x.clients).toEqual([]);
    expect(x.summary).toBe('名單');
    expect(L.parseExtract('看不懂')).toBeNull();
    const p = L.extractPrompt('text', '合作名單.docx', TODAY);
    expect(p).toContain('合作名單.docx');
    expect(p).toContain('2026');
    expect(p).toContain('不要自己編');
  });
});

describe('讀檔：解壓縮、文字編碼', () => {
  // 做一個 zip：一個不壓縮、一個 deflate、一個 Big5 檔名
  function makeZip(entries) {
    const locals = []; const cens = []; let off = 0;
    entries.forEach(({ name, data, deflate, big5 }) => {
      const nameBuf = big5 ? Buffer.from([0xab, 0xc8, 0xa4, 0xe1, 0x2e, 0x74, 0x78, 0x74]) : Buffer.from(name);
      const body = deflate ? zlib.deflateRawSync(data) : data;
      const h = Buffer.alloc(30);
      h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(big5 ? 0 : 0x800, 6); h.writeUInt16LE(deflate ? 8 : 0, 8);
      h.writeUInt32LE(body.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(nameBuf.length, 26);
      locals.push(h, nameBuf, body);
      const c = Buffer.alloc(46);
      c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(big5 ? 0 : 0x800, 8); c.writeUInt16LE(deflate ? 8 : 0, 10);
      c.writeUInt32LE(body.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(nameBuf.length, 28); c.writeUInt32LE(off, 42);
      cens.push(c, nameBuf);
      off += 30 + nameBuf.length + body.length;
    });
    const cen = Buffer.concat(cens);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(cen.length, 12); end.writeUInt32LE(off, 16);
    return Buffer.concat([...locals, cen, end]);
  }
  test('解開不壓縮和 deflate 的檔案；Windows 的 Big5 中文檔名', async () => {
    const z = makeZip([
      { name: '資料/行程.csv', data: Buffer.from('日期,行程\n12/20,場勘\n') },
      { name: 'big.txt', data: Buffer.from('客戶名單'.repeat(500)), deflate: true },
      { big5: true, data: Buffer.from('hi') },
    ]);
    const files = EOS.FILES.unzip(z);
    expect([...files.keys()]).toEqual(['資料/行程.csv', 'big.txt', '客戶.txt']);
    expect(Buffer.from(await files.get('資料/行程.csv')()).toString()).toBe('日期,行程\n12/20,場勘\n');
    expect(Buffer.from(await files.get('big.txt')()).toString()).toBe('客戶名單'.repeat(500));
    expect(() => EOS.FILES.unzip(Buffer.from('not a zip'))).toThrow(/打不開/);
  });
  test('文字編碼：UTF-8（含 BOM）、Big5、UTF-16', () => {
    const d = EOS.FILES.decode;
    expect(d(new Uint8Array(Buffer.from('\uFEFF姓名,電話')))).toBe('姓名,電話');
    expect(d(new Uint8Array([0xa9, 0x6d, 0xa6, 0x57]))).toBe('姓名');
    expect(d(new Uint8Array([0xff, 0xfe, ...Buffer.from('客戶', 'utf16le')]))).toBe('客戶');
  });
  test('PDF 一行一行排好，欄和欄之間放 tab（空白的字不算寬度）', () => {
    const it = (str, x, y, w) => ({
      str, transform: [1, 0, 0, 11, x, y], width: w, height: 11,
    });
    const text = EOS.FILES.pageText([it('廠商名稱', 90, 627, 44), it('  ', 134, 627, 64), it('類別', 198, 627, 22), it('甜心蛋糕', 90, 602, 44), it('甜點', 198, 602, 22), it('老師', 90, 580, 22), it('Amy', 115, 580, 20)]);
    expect(text).toBe('廠商名稱\t類別\n甜心蛋糕\t甜點\n老師 Amy');
    expect(EOS.FILES.prose(`說明\n${text}\n結尾`)).toBe('說明\n老師 Amy\n結尾');
    expect(EOS.FILES.chunks('a\n'.repeat(10), 6).length).toBe(4);
  });
});
