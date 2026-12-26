/* 讀舊版 Excel（.xls，Excel 97–2003 的 BIFF8，也讀得懂 Excel 95 的 BIFF5）：不用外掛。
   .xls 是一個「複合文件」（像一個小小的磁碟：扇區、配置表、目錄），裡面的 Workbook 串流是一筆一筆的紀錄：
   共用字串（SST，可能被 CONTINUE 切成好幾段）、每張工作表的儲存格（文字、數字、RK 壓縮數字、公式算好的值）。
   OS.xls.read(ArrayBuffer) → [{ name: 工作表名稱, rows: [[文字…]] }]，只回傳有資料的工作表。
   日期、時間格式的儲存格直接轉成「2026-12-01」「10:30」，匯入不用猜。瀏覽器和 Node 都能跑（測試用）。 */
(function (root) {
  const OS = root.OS || (root.OS = {});
  const END = 0xfffffffa; // 這個值以上：鏈結結束、沒用到、配置表本身
  const MAX_ROWS = 20000;

  const oops = (m) => { const e = new Error(m); e.xls = true; throw e; };
  const u16 = (b, p) => b[p] | (b[p + 1] << 8);
  const u32 = (b, p) => (b[p] | (b[p + 1] << 8) | (b[p + 2] << 16) | (b[p + 3] << 24)) >>> 0;
  const f64 = (b, p) => new DataView(b.buffer, b.byteOffset + p, 8).getFloat64(0, true);
  const utf16 = (b) => { let s = ''; for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode(b[i] | (b[i + 1] << 8)); return s; };
  const latin1 = (b) => { let s = ''; for (let i = 0; i < b.length; i += 1) s += String.fromCharCode(b[i]); return s; };
  const CP = { 950: 'big5', 936: 'gbk', 932: 'shift_jis', 949: 'euc-kr', 1252: 'windows-1252', 1200: 'utf-16le', 65001: 'utf-8' };
  const codepage = (b, cp) => {
    try { return new TextDecoder(CP[cp] || 'windows-1252').decode(b); } catch (e) { return latin1(b); }
  };

  /* ---------- 複合文件：找出名字叫 Workbook（或 Excel 95 的 Book）的串流 ---------- */
  OS.xlsIsCFB = (b) => b.length >= 512 && u32(b, 0) === 0xe011cfd0 && u32(b, 4) === 0xe11ab1a1;
  const cfb = (b) => {
    if (!OS.xlsIsCFB(b)) oops('不是 Excel 檔（.xls）');
    const ssz = 2 ** u16(b, 30);
    const msz = 2 ** u16(b, 32);
    if (ssz !== 512 && ssz !== 4096) oops('Excel 檔格式不對');
    const nFat = u32(b, 44);
    const dirStart = u32(b, 48);
    const cut = u32(b, 56);
    const mfStart = u32(b, 60);
    const nMf = u32(b, 64);
    const per = ssz / 4;
    const off = (s) => (s + 1) * ssz;
    // 配置表（FAT）在哪幾個扇區：前 109 個寫在檔頭，其他的在 DIFAT 鏈
    const fatSecs = [];
    for (let i = 0; i < 109 && fatSecs.length < nFat; i += 1) { const s = u32(b, 76 + i * 4); if (s < END) fatSecs.push(s); }
    let d = u32(b, 68);
    for (let guard = 0; fatSecs.length < nFat && d < END && guard < 50000; guard += 1) {
      for (let i = 0; i < per - 1 && fatSecs.length < nFat; i += 1) fatSecs.push(u32(b, off(d) + i * 4));
      d = u32(b, off(d) + ssz - 4);
    }
    const fat = new Uint32Array(fatSecs.length * per);
    fatSecs.forEach((s, k) => { for (let i = 0; i < per && off(s) + i * 4 + 4 <= b.length; i += 1) fat[k * per + i] = u32(b, off(s) + i * 4); });
    const chain = (start, tbl) => {
      const out = [];
      const seen = new Set();
      for (let s = start; s < END && s < tbl.length && !seen.has(s); s = tbl[s]) { seen.add(s); out.push(s); }
      return out;
    };
    const big = (start, size) => {
      const secs = chain(start, fat);
      const out = new Uint8Array(secs.length * ssz);
      secs.forEach((s, i) => out.set(b.subarray(off(s), Math.min(off(s) + ssz, b.length)), i * ssz));
      return size == null ? out : out.subarray(0, Math.min(size, out.length));
    };
    const dir = big(dirStart);
    const ents = [];
    for (let p = 0; p + 128 <= dir.length; p += 128) {
      const nl = u16(dir, p + 64);
      const type = dir[p + 66];
      if (!type) continue;
      ents.push({ name: nl >= 2 ? utf16(dir.subarray(p, p + Math.min(64, nl) - 2)) : '', type, start: u32(dir, p + 116), size: u32(dir, p + 120) });
    }
    const rootE = ents.find((e) => e.type === 5);
    let mini = null;
    let mfat = null;
    const small = (start, size) => {
      if (!mini) {
        mini = rootE ? big(rootE.start, rootE.size) : new Uint8Array(0);
        const secs = nMf ? chain(mfStart, fat) : [];
        mfat = new Uint32Array(secs.length * per);
        secs.forEach((s, k) => { for (let i = 0; i < per; i += 1) mfat[k * per + i] = u32(b, off(s) + i * 4); });
      }
      const secs = chain(start, mfat);
      const out = new Uint8Array(secs.length * msz);
      secs.forEach((s, i) => out.set(mini.subarray(s * msz, s * msz + msz), i * msz));
      return out.subarray(0, Math.min(size, out.length));
    };
    return (names) => {
      const e = ents.find((x) => x.type === 2 && names.includes(x.name.toLowerCase()));
      if (!e) return null;
      return e.size < cut ? small(e.start, e.size) : big(e.start, e.size);
    };
  };

  /* ---------- 數字和日期格式 ---------- */
  // RK：壓縮過的數字（整數或只留高 30 位的小數），最低位元＝除以 100
  const rk = (x) => {
    let v;
    if (x & 2) v = (x | 0) >> 2;
    else { const dv = new DataView(new ArrayBuffer(8)); dv.setUint32(0, 0, true); dv.setUint32(4, x & 0xfffffffc, true); v = dv.getFloat64(0, true); }
    return x & 1 ? v / 100 : v;
  };
  const numStr = (v) => (Number.isFinite(v) ? String(+v.toPrecision(15)) : '');
  // 內建的日期、時間格式編號（含中文版 Excel 的 27–36、50–58）
  const BUILTIN = { 14: 'd', 15: 'd', 16: 'd', 17: 'd', 18: 't', 19: 't', 20: 't', 21: 't', 22: 'dt', 45: 't', 46: 't', 47: 't' };
  for (let i = 27; i <= 36; i += 1) BUILTIN[i] = 'd';
  for (let i = 50; i <= 58; i += 1) BUILTIN[i] = 'd';
  // 自訂格式：去掉引號裡的字、[顏色]、跳脫字元，看有沒有年月日、時分
  const fmtKind = (f) => {
    const s = String(f || '').replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, '').replace(/\\./g, '').replace(/_./g, '').toLowerCase();
    if (/general|e[+-]/.test(s) || /^[#0.,%\s;()?-]*$/.test(s)) return '';
    // m 和 h、s 在一起是「分」，單獨出現（m/d、mmm）是「月」
    const tm = /[hs]|上午|下午|am\/pm|a\/p/.test(s);
    const dt = /[yd]|年|月|日/.test(s) || (/m/.test(s) && !tm);
    if (dt && tm) return 'dt';
    if (dt) return 'd';
    if (tm) return 't';
    return '';
  };
  const pad = (n) => String(n).padStart(2, '0');
  const asDate = (v, kind, d1904) => {
    if (!Number.isFinite(v) || v < 0) return numStr(v);
    const days = Math.floor(v + 1e-9);
    const mins = Math.round((v - days) * 1440);
    const hhmm = `${pad(Math.floor(mins / 60) % 24)}:${pad(mins % 60)}`;
    if (kind === 't' && days === 0) return hhmm;
    const base = Date.UTC(d1904 ? 1904 : 1899, d1904 ? 0 : 11, d1904 ? 1 : 30);
    const x = new Date(base + days * 86400000);
    const date = `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}`;
    return kind === 'd' || (kind === 'dt' && !mins) ? date : `${date} ${hhmm}`;
  };

  /* ---------- Workbook 串流 ---------- */
  const book = (w) => {
    const recs = [];
    for (let p = 0; p + 4 <= w.length;) {
      const t = u16(w, p);
      const n = u16(w, p + 2);
      recs.push({ t, p: p + 4, n, at: p });
      p += 4 + n;
    }
    if (!recs.length || recs[0].t !== 0x0809) oops('Excel 檔格式不對');
    const v8 = u16(w, recs[0].p) >= 0x0600;
    let cp = 1252;
    let d1904 = false;
    const fmts = {};
    const xfs = [];
    const sheets = [];
    let sst = [];
    const at = {};
    recs.forEach((r, i) => { at[r.at] = i; });
    // BIFF8 的字串：長度＋旗標（0＝每字 1 byte、1＝UTF-16）＋（格式、注音）＋字；BIFF5：長度＋本機編碼
    const xstr = (p, lenBytes) => {
      const cch = lenBytes === 1 ? w[p] : u16(w, p);
      let q = p + lenBytes;
      if (!v8) return { s: codepage(w.subarray(q, q + cch), cp), end: q + cch };
      const fl = w[q]; q += 1;
      let runs = 0;
      let ext = 0;
      if (fl & 8) { runs = u16(w, q); q += 2; }
      if (fl & 4) { ext = u32(w, q); q += 4; }
      const nb = fl & 1 ? cch * 2 : cch;
      const s = fl & 1 ? utf16(w.subarray(q, q + nb)) : latin1(w.subarray(q, q + nb));
      return { s, end: q + nb + runs * 4 + ext };
    };
    // 共用字串表：SST 後面可能接好幾個 CONTINUE；字被切開時，下一段開頭多一個旗標位元組
    const readSST = (i) => {
      const segs = [w.subarray(recs[i].p, recs[i].p + recs[i].n)];
      for (let j = i + 1; j < recs.length && recs[j].t === 0x003c; j += 1) segs.push(w.subarray(recs[j].p, recs[j].p + recs[j].n));
      let si = 0;
      let pos = 8;
      const total = u32(segs[0], 4);
      const need = () => { while (si < segs.length && pos >= segs[si].length) { si += 1; pos = 0; } if (si >= segs.length) oops('Excel 檔不完整'); };
      const byte = () => { need(); const v = segs[si][pos]; pos += 1; return v; };
      const word = () => byte() | (byte() << 8);
      const dword = () => (word() | (word() << 16)) >>> 0;
      const skip = (n) => { let k = n; while (k > 0) { need(); const m = Math.min(k, segs[si].length - pos); pos += m; k -= m; } };
      const out = [];
      for (let k = 0; k < total && k < 200000; k += 1) {
        const cch = word();
        const fl = byte();
        let hi = fl & 1;
        const runs = fl & 8 ? word() : 0;
        const ext = fl & 4 ? dword() : 0;
        let s = '';
        let left = cch;
        while (left > 0) {
          if (pos >= segs[si].length) { si += 1; pos = 0; if (si >= segs.length) oops('Excel 檔不完整'); hi = segs[si][pos] & 1; pos += 1; }
          const room = Math.floor((segs[si].length - pos) / (hi ? 2 : 1));
          const m = Math.min(left, room);
          const part = segs[si].subarray(pos, pos + m * (hi ? 2 : 1));
          s += hi ? utf16(part) : latin1(part);
          pos += m * (hi ? 2 : 1);
          left -= m;
        }
        skip(runs * 4 + ext);
        out.push(s);
      }
      return out;
    };
    // 活頁簿的共用設定：編碼、1904 日期、數字格式、儲存格格式、工作表清單、共用字串
    for (let i = 1; i < recs.length; i += 1) {
      const { t, p } = recs[i];
      if (t === 0x000a) break;
      if (t === 0x002f) oops('這個 Excel 檔有密碼保護：請先在 Excel 拿掉密碼，或另存成 .xlsx／CSV');
      if (t === 0x0042) cp = u16(w, p);
      else if (t === 0x0022) d1904 = u16(w, p) === 1;
      else if (t === 0x041e) fmts[u16(w, p)] = v8 ? xstr(p + 2, 2).s : xstr(p + 2, 1).s;
      else if (t === 0x00e0) xfs.push(u16(w, p + 2));
      else if (t === 0x0085) {
        const pos = u32(w, p);
        const hidden = w[p + 4] & 3;
        const type = w[p + 5];
        sheets.push({ pos, hidden, type, name: xstr(p + 6, 1).s });
      } else if (t === 0x00fc) sst = readSST(i);
    }
    const kindOfXf = (xf) => {
      const f = xfs[xf];
      if (f == null) return '';
      return BUILTIN[f] || (fmts[f] != null ? fmtKind(fmts[f]) : '');
    };
    const val = (xf, v) => { const k = kindOfXf(xf); return k ? asDate(v, k, d1904) : numStr(v); };
    const out = [];
    sheets.filter((s) => s.type === 0).forEach((sh) => {
      let i = at[sh.pos];
      if (i == null || recs[i].t !== 0x0809) return;
      const rows = [];
      const put = (r, c, s) => {
        if (r >= MAX_ROWS || c > 255 || s == null || s === '') return;
        (rows[r] || (rows[r] = []))[c] = s;
      };
      let fRow = -1;
      let fCol = -1;
      for (i += 1; i < recs.length; i += 1) {
        const { t, p, n } = recs[i];
        if (t === 0x000a || t === 0x0809) break;
        const r = u16(w, p);
        const c = u16(w, p + 2);
        const xf = u16(w, p + 4);
        if (t === 0x00fd) put(r, c, sst[u32(w, p + 6)]); // LABELSST
        else if (t === 0x0203) put(r, c, val(xf, f64(w, p + 6))); // NUMBER
        else if (t === 0x027e) put(r, c, val(xf, rk(u32(w, p + 6)))); // RK
        else if (t === 0x00bd) { // MULRK：同一列連續好幾格
          const last = u16(w, p + n - 2);
          for (let k = 0; c + k <= last; k += 1) put(r, c + k, val(u16(w, p + 4 + k * 6), rk(u32(w, p + 6 + k * 6))));
        } else if (t === 0x0204 || t === 0x00d6) put(r, c, xstr(p + 6, 2).s); // LABEL、RSTRING
        else if (t === 0x0205) { if (!w[p + 7]) put(r, c, w[p + 6] ? 'TRUE' : 'FALSE'); } // BOOLERR
        else if (t === 0x0006) { // FORMULA：存的是算好的值
          if (u16(w, p + 12) === 0xffff) {
            const ty = w[p + 6];
            if (ty === 0) { fRow = r; fCol = c; } else if (ty === 1) put(r, c, w[p + 8] ? 'TRUE' : 'FALSE');
          } else put(r, c, val(xf, f64(w, p + 6)));
        } else if (t === 0x0207 && fRow >= 0) { put(fRow, fCol, xstr(p, 2).s); fRow = -1; } // 公式算出來的文字
      }
      const table = Array.from(rows, (x) => Array.from(x || [], (y) => (y == null ? '' : String(y)))).filter((x) => x.some((y) => y.trim() !== ''));
      if (table.length) out.push({ name: sh.name, hidden: !!sh.hidden, rows: table });
    });
    const shown = out.filter((s) => !s.hidden);
    return (shown.length ? shown : out).map(({ name, rows }) => ({ name, rows }));
  };

  OS.xls = {
    read(buf) {
      const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
      const get = cfb(b);
      const w = get(['workbook', 'book']);
      if (!w) oops('這個檔案裡沒有 Excel 活頁簿');
      return book(w);
    },
    fmtKind,
  };
}(typeof window !== 'undefined' ? window : globalThis));
