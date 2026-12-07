/* 測試用：做一個真的舊版 Excel（.xls）檔：複合文件（扇區、配置表、目錄、小串流）＋ BIFF8（或 BIFF5）的紀錄。
   儲存格寫法：'文字'（共用字串）、整數（RK；同一列連續的整數用 MULRK）、小數（NUMBER）、
   { date: '2026-12-01' }、{ time: '10:30' }、{ ymd: '2026-12-01' }（自訂格式 yyyy/m/d）、{ yuan: 12.5 }（自訂格式 0.00"元"，不是日期）、
   { f: '文字' }（公式算出來的文字）、{ fnum: 3.5 }（公式算出來的數字）、{ label: '文字' }（LABEL，不經共用字串）。
   選項：split（共用字串每段最多幾 byte，用來測 CONTINUE）、pad（活頁簿多塞幾 byte，讓它大於 4096 用一般扇區）、
   biff5（Excel 95：本機編碼，codepage 950＝Big5，需要 encode 函式）、password（加密的檔頭）。 */
const u16 = (v) => [v & 255, (v >> 8) & 255];
const u32 = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
const f64 = (v) => { const b = Buffer.alloc(8); b.writeDoubleLE(v); return [...b]; };
const rec = (t, data) => [...u16(t), ...u16(data.length), ...data];
const wide = (s) => /[^\x00-\xff]/.test(s);
const chars = (s, hi) => (hi ? [...Buffer.from(s, 'utf16le')] : [...Buffer.from(s, 'latin1')]);
const xstr = (s, lenBytes) => { const hi = wide(s); return [...(lenBytes === 1 ? [s.length] : u16(s.length)), hi ? 1 : 0, ...chars(s, hi)]; };
const serial = (ymd) => { const [y, m, d] = ymd.split('-').map(Number); return (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000; };
const rkInt = (n) => ((n << 2) | 2) >>> 0;

function sstRecords(strs, max) {
  const out = [];
  let cur = [...u32(strs.length), ...u32(strs.length)];
  let first = true;
  const flush = () => { out.push(rec(first ? 0x00fc : 0x003c, cur)); first = false; cur = []; };
  strs.forEach((s) => {
    const hi = wide(s);
    const cs = hi ? 2 : 1;
    if (max - cur.length < 3 + cs) flush();
    cur.push(...u16(s.length), hi ? 1 : 0);
    let k = 0;
    while (k < s.length) {
      let fit = Math.floor((max - cur.length) / cs);
      if (fit <= 0) { flush(); cur.push(hi ? 1 : 0); fit = Math.floor((max - cur.length) / cs); }
      const part = s.slice(k, k + fit);
      cur.push(...chars(part, hi));
      k += part.length;
    }
  });
  if (cur.length) flush();
  return out.flat();
}

function workbook(o) {
  const v5 = !!o.biff5;
  const d0 = o.d1904 ? 1462 : 0; // 1904 日期系統：序號從 1904/1/1 算
  const enc = (s) => [...o.encode(s)];
  const bof = (dt) => rec(0x0809, [...u16(v5 ? 0x0500 : 0x0600), ...u16(dt), ...u16(0x0dbb), ...u16(0x07cc), ...u32(0), ...u32(0)].slice(0, v5 ? 8 : 16));
  const strs = [];
  const sidx = (s) => { let i = strs.indexOf(s); if (i < 0) { strs.push(s); i = strs.length - 1; } return i; };
  // 儲存格格式：0–15 一般；16 日期（內建 14）；17 時間（內建 20）；18 自訂 yyyy/m/d；19 自訂 0.00"元"
  const xfs = [...Array(16).fill(0), 14, 20, 164, 165];
  const sheets = o.sheets.map((sh) => {
    const cells = [];
    sh.rows.forEach((row, r) => {
      for (let c = 0; c < row.length; c += 1) {
        const v = row[c];
        if (v == null || v === '') continue;
        if (Number.isInteger(v) && Math.abs(v) < 2 ** 29) {
          let e = c;
          while (Number.isInteger(row[e + 1]) && Math.abs(row[e + 1]) < 2 ** 29) e += 1;
          if (e > c && !v5) {
            const body = [...u16(r), ...u16(c)];
            for (let k = c; k <= e; k += 1) body.push(...u16(15), ...u32(rkInt(row[k])));
            cells.push(rec(0x00bd, [...body, ...u16(e)]));
            c = e;
          } else cells.push(rec(0x027e, [...u16(r), ...u16(c), ...u16(15), ...u32(rkInt(v))]));
        } else if (typeof v === 'number') cells.push(rec(0x0203, [...u16(r), ...u16(c), ...u16(15), ...f64(v)]));
        else if (typeof v === 'string') {
          if (v5) cells.push(rec(0x0204, [...u16(r), ...u16(c), ...u16(15), ...u16(enc(v).length), ...enc(v)]));
          else cells.push(rec(0x00fd, [...u16(r), ...u16(c), ...u16(15), ...u32(sidx(v))]));
        } else if (v.date) cells.push(rec(0x0203, [...u16(r), ...u16(c), ...u16(16), ...f64(serial(v.date) - d0)]));
        else if (v.ymd) cells.push(rec(0x0203, [...u16(r), ...u16(c), ...u16(18), ...f64(serial(v.ymd) - d0)]));
        else if (v.time) { const [h, m] = v.time.split(':').map(Number); cells.push(rec(0x0203, [...u16(r), ...u16(c), ...u16(17), ...f64((h * 60 + m) / 1440)])); } else if (v.yuan != null) cells.push(rec(0x0203, [...u16(r), ...u16(c), ...u16(19), ...f64(v.yuan)]));
        else if (v.label != null) cells.push(rec(0x0204, [...u16(r), ...u16(c), ...u16(15), ...xstr(v.label, 2)]));
        else if (v.f != null) {
          cells.push(rec(0x0006, [...u16(r), ...u16(c), ...u16(15), 0, 0, 0, 0, 0, 0, 0xff, 0xff, ...u16(0), ...u32(0), ...u16(0)]));
          cells.push(rec(0x0207, v5 ? [...u16(enc(v.f).length), ...enc(v.f)] : xstr(v.f, 2)));
        } else if (v.fnum != null) cells.push(rec(0x0006, [...u16(r), ...u16(c), ...u16(15), ...f64(v.fnum), ...u16(0), ...u32(0), ...u16(0)]));
      }
    });
    return { sh, body: [...bof(0x0010), ...cells.flat(), ...rec(0x000a, [])] };
  });
  const glob = [
    ...bof(0x0005),
    ...(o.password ? rec(0x002f, [0, 0, 1, 0, 1, 0]) : []),
    ...rec(0x0042, u16(v5 ? 950 : 1200)),
    ...rec(0x0022, u16(o.d1904 ? 1 : 0)),
    ...rec(0x041e, [...u16(164), ...(v5 ? [8, ...enc('yyyy/m/d')] : xstr('yyyy/m/d', 2))]),
    ...rec(0x041e, [...u16(165), ...(v5 ? [7, ...enc('0.00"元"')] : xstr('0.00"元"', 2))]),
    ...xfs.flatMap((f) => rec(0x00e0, [...u16(0), ...u16(f), ...Array(16).fill(0)])),
  ];
  const bsLen = (sh) => 4 + 6 + (v5 ? 1 + enc(sh.name).length : 2 + chars(sh.name, wide(sh.name)).length);
  const sst = v5 ? [] : sstRecords(strs, o.split || 8224);
  const pad = o.pad ? rec(0x00eb, Array(o.pad).fill(0)) : [];
  const headLen = glob.length + sheets.reduce((a, x) => a + bsLen(x.sh), 0) + sst.length + pad.length + 4;
  let pos = headLen;
  const bs = sheets.map((x) => {
    const r = rec(0x0085, [...u32(pos), x.sh.hidden ? 1 : 0, 0, ...(v5 ? [enc(x.sh.name).length, ...enc(x.sh.name)] : xstr(x.sh.name, 1))]);
    pos += x.body.length;
    return r;
  }).flat();
  return Buffer.from([...glob, ...bs, ...sst, ...pad, ...rec(0x000a, []), ...sheets.flatMap((x) => x.body)]);
}

// 複合文件（版本 3，512 byte 扇區）：小於 4096 的串流放在小串流（64 byte 一格）
function cfb(name, data) {
  const SS = 512;
  const END = 0xfffffffe;
  const FREE = 0xffffffff;
  const smallS = data.length < 4096;
  const miniBytes = smallS ? Math.ceil(data.length / 64) * 64 : 0;
  const nMiniCells = miniBytes / 64;
  const nMiniFat = nMiniCells ? Math.ceil((nMiniCells * 4) / SS) : 0;
  const nMini = Math.ceil(miniBytes / SS);
  const nBig = smallS ? 0 : Math.ceil(data.length / SS);
  const nDir = 1;
  let nFat = 1;
  while (nFat * 128 < nFat + nDir + nMiniFat + nMini + nBig) nFat += 1;
  const total = nFat + nDir + nMiniFat + nMini + nBig;
  const fat = Array(nFat * 128).fill(FREE);
  let s = 0;
  const run = (n) => { const st = s; for (let i = 0; i < n; i += 1) fat[s + i] = i === n - 1 ? END : s + i + 1; s += n; return n ? st : END; };
  for (let i = 0; i < nFat; i += 1) fat[s + i] = 0xfffffffd;
  const fatSecs = Array.from({ length: nFat }, (_, i) => i);
  s = nFat;
  const dirStart = run(nDir);
  const mfStart = run(nMiniFat);
  const miniStart = run(nMini);
  const bigStart = run(nBig);
  const sec = (k) => Buffer.alloc(SS * k);
  const head = Buffer.alloc(512);
  Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]).copy(head, 0);
  head.writeUInt16LE(0x3e, 24); head.writeUInt16LE(3, 26); head.writeUInt16LE(0xfffe, 28); head.writeUInt16LE(9, 30); head.writeUInt16LE(6, 32);
  head.writeUInt32LE(nFat, 44); head.writeUInt32LE(dirStart, 48); head.writeUInt32LE(4096, 56);
  head.writeUInt32LE(nMiniFat ? mfStart : END, 60); head.writeUInt32LE(nMiniFat, 64); head.writeUInt32LE(END, 68); head.writeUInt32LE(0, 72);
  for (let i = 0; i < 109; i += 1) head.writeUInt32LE(i < nFat ? fatSecs[i] : FREE, 76 + i * 4);
  const fatBuf = sec(nFat);
  fat.forEach((v, i) => fatBuf.writeUInt32LE(v >>> 0, i * 4));
  const dir = sec(nDir);
  const ent = (i, nm, type, start, size, child) => {
    const p = i * 128;
    Buffer.from(`${nm}\0`, 'utf16le').copy(dir, p);
    dir.writeUInt16LE((nm.length + 1) * 2, p + 64);
    dir[p + 66] = type; dir[p + 67] = 1;
    dir.writeUInt32LE(FREE, p + 68); dir.writeUInt32LE(FREE, p + 72); dir.writeUInt32LE(child, p + 76);
    dir.writeUInt32LE(start, p + 116); dir.writeUInt32LE(size, p + 120);
  };
  ent(0, 'Root Entry', 5, nMini ? miniStart : END, miniBytes, 1);
  ent(1, name, 2, smallS ? 0 : bigStart, data.length, FREE);
  for (let i = 2; i < 4; i += 1) { dir.writeUInt32LE(FREE, i * 128 + 68); dir.writeUInt32LE(FREE, i * 128 + 72); dir.writeUInt32LE(FREE, i * 128 + 76); }
  const mfBuf = sec(nMiniFat);
  if (nMiniFat) { for (let i = 0; i < nMiniFat * 128; i += 1) mfBuf.writeUInt32LE(i < nMiniCells ? (i === nMiniCells - 1 ? END : i + 1) : FREE, i * 4); }
  const miniBuf = sec(nMini);
  const bigBuf = sec(nBig);
  (smallS ? miniBuf : bigBuf).set(data, 0);
  const out = Buffer.concat([head, fatBuf, dir, mfBuf, miniBuf, bigBuf]);
  if (out.length !== 512 + total * SS) throw new Error('cfb size');
  return out;
}

module.exports = (o) => cfb(o.biff5 ? 'Book' : 'Workbook', workbook(o));
module.exports.serial = serial;
