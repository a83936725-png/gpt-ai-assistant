/* 活動企劃營運系統：總資料庫的讀檔（都在瀏覽器裡做，不用另外安裝）。
 * 一個檔案 → 一或多份「原檔內容」（壓縮檔裡每個檔案各一份）：
 *   { name, type, size, kind: 'table'|'doc'|'pdf'|'image'|'text', original: { sheets: [{ name, rows }], text }, file: 原始檔案, images: [給 AI 看的照片] }
 * 支援：Excel（.xlsx）、CSV／TSV、Word（.docx）、PowerPoint（.pptx）、PDF（用 pdf.js 讀文字；掃描的 PDF 轉成照片給 AI）、
 *       文字（.txt、.md）、JSON、照片（JPG、PNG、WebP）、壓縮檔（.zip）。舊版的 .xls、.doc 請另存成新版再匯入。 */
(function init(root) {
  const EOS = root.EOS;
  const L = EOS.LIB;
  const SELF = (root.document && root.document.currentScript && root.document.currentScript.src) || '';
  const FILES = {};
  EOS.FILES = FILES;
  const MAX_ENTRIES = 50;

  /* ---------- 文字編碼 ---------- */
  function decode(u8) {
    if (u8[0] === 0xff && u8[1] === 0xfe) return new TextDecoder('utf-16le').decode(u8.subarray(2));
    if (u8[0] === 0xfe && u8[1] === 0xff) return new TextDecoder('utf-16be').decode(u8.subarray(2));
    try { return new TextDecoder('utf-8', { fatal: true }).decode(u8).replace(/^\uFEFF/, ''); } catch (e) {
      // 台灣的舊 Excel 存的 CSV 多半是 Big5
      try { return new TextDecoder('big5').decode(u8); } catch (e2) { return new TextDecoder('utf-8').decode(u8); }
    }
  }

  /* ---------- ZIP（.xlsx、.docx、.pptx 其實都是 zip） ---------- */
  async function inflate(u8) {
    const s = new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(s).arrayBuffer());
  }
  function unzip(buf) {
    const u8 = new Uint8Array(buf);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i -= 1) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('這個檔案打不開（壓縮格式不對，可能檔案壞了）');
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const files = new Map();
    for (let n = 0; n < count && p + 46 <= u8.length; n += 1) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const flags = dv.getUint16(p + 8, true);
      const method = dv.getUint16(p + 10, true);
      const size = dv.getUint32(p + 20, true);
      const nameLen = dv.getUint16(p + 28, true);
      const extraLen = dv.getUint16(p + 30, true);
      const commentLen = dv.getUint16(p + 32, true);
      const off = dv.getUint32(p + 42, true);
      const raw = u8.subarray(p + 46, p + 46 + nameLen);
      // 檔名：新的 zip 是 UTF-8；Windows 壓的中文檔名常常是 Big5
      const name = (flags & 0x800) ? new TextDecoder().decode(raw) : decode(raw);
      p += 46 + nameLen + extraLen + commentLen;
      files.set(name, async () => {
        if (dv.getUint32(off, true) !== 0x04034b50) throw new Error('壓縮檔裡的檔案壞了');
        const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
        const data = u8.subarray(start, start + size);
        if (method === 0) return data;
        if (method === 8) return inflate(data);
        throw new Error('不支援這種壓縮方式');
      });
    }
    return files;
  }
  const xml = (text) => new DOMParser().parseFromString(text, 'application/xml');
  const tags = (node, name) => Array.from(node.getElementsByTagNameNS('*', name));
  const kids = (node, name) => Array.from(node.childNodes).filter((x) => x.nodeType === 1 && (!name || x.localName === name));
  async function zipText(zip, name) {
    const f = zip.get(name);
    return f ? decode(await f()) : '';
  }

  /* ---------- Excel ---------- */
  const DATE_FMTS = new Set([14, 15, 16, 17, 22, 27, 28, 29, 30, 31, 34, 35, 36, 50, 51, 52, 53, 54, 57, 58]);
  const TIME_FMTS = new Set([18, 19, 20, 21, 32, 33, 45, 46, 47, 55, 56]);
  const colIndex = (ref) => { let n = 0; const m = /^[A-Z]+/.exec(ref || '') || ['']; for (const ch of m[0]) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
  const pad = (n) => String(n).padStart(2, '0');
  function serialDate(v, date1904, withTime) {
    const ms = Date.UTC(1899, 11, 30) + (v + (date1904 ? 1462 : 0)) * 86400e3;
    const t = new Date(Math.round(ms / 60000) * 60000);
    const d = `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
    const hm = `${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}`;
    return withTime && hm !== '00:00' ? `${d} ${hm}` : d;
  }
  const serialTime = (v) => { const m = Math.round((v % 1) * 1440); return `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`; };
  async function readXlsx(zip) {
    const wb = xml(await zipText(zip, 'xl/workbook.xml'));
    const date1904 = tags(wb, 'workbookPr').some((x) => /^(1|true)$/.test(x.getAttribute('date1904') || ''));
    const rels = {};
    tags(xml(await zipText(zip, 'xl/_rels/workbook.xml.rels')), 'Relationship').forEach((r) => {
      const t = r.getAttribute('Target') || '';
      rels[r.getAttribute('Id')] = t.startsWith('/') ? t.slice(1) : `xl/${t.replace(/^\.\//, '')}`;
    });
    // 共用字串（拿掉注音、拼音的部分）
    const shared = tags(xml(await zipText(zip, 'xl/sharedStrings.xml')), 'si').map((si) => tags(si, 't').filter((t) => t.parentNode.localName !== 'rPh').map((t) => t.textContent).join(''));
    // 哪些格子是日期、時間
    const styles = xml(await zipText(zip, 'xl/styles.xml'));
    const custom = {};
    tags(styles, 'numFmt').forEach((f) => { custom[f.getAttribute('numFmtId')] = f.getAttribute('formatCode') || ''; });
    const cellXfs = tags(styles, 'cellXfs')[0];
    const xfKind = (cellXfs ? kids(cellXfs, 'xf') : []).map((xf) => {
      const id = Number(xf.getAttribute('numFmtId') || 0);
      if (DATE_FMTS.has(id)) return 'date';
      if (TIME_FMTS.has(id)) return 'time';
      const code = String(custom[id] || '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '').toLowerCase();
      if (/[yd]|e{1,4}|年|月|日/.test(code)) return 'date';
      if (/h|s/.test(code)) return 'time';
      return '';
    });
    const sheets = [];
    const list = tags(wb, 'sheet');
    for (const sh of list.slice(0, 30)) {
      const rid = sh.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') || sh.getAttribute('r:id');
      const doc = xml(await zipText(zip, rels[rid] || ''));
      const rows = [];
      tags(doc, 'row').slice(0, 6000).forEach((row, ri) => {
        const r = Number(row.getAttribute('r') || ri + 1) - 1;
        if (r >= 6000) return;
        const cells = [];
        kids(row, 'c').forEach((c, ci) => {
          const ref = c.getAttribute('r');
          const i = ref ? colIndex(ref) : ci;
          if (i < 0 || i >= 80) return;
          const t = c.getAttribute('t') || '';
          const v = (kids(c, 'v')[0] || {}).textContent;
          let out = '';
          if (t === 's') out = shared[Number(v)] || '';
          else if (t === 'inlineStr') out = tags(c, 't').map((x) => x.textContent).join('');
          else if (t === 'str' || t === 'e') out = v || '';
          else if (t === 'b') out = v === '1' ? 'TRUE' : 'FALSE';
          else if (v !== undefined && v !== '') {
            const n = Number(v);
            const k = xfKind[Number(c.getAttribute('s') || 0)];
            if (!Number.isFinite(n)) out = v;
            else if (k === 'date' && n > 0 && n < 2958466) out = n < 1 ? serialTime(n) : serialDate(n, date1904, n % 1 !== 0);
            else if (k === 'time') out = serialTime(n);
            else out = n;
          }
          cells[i] = out;
        });
        for (let i = 0; i < cells.length; i += 1) if (cells[i] === undefined) cells[i] = '';
        while (cells.length && cells[cells.length - 1] === '') cells.pop();
        rows[r] = cells;
      });
      for (let i = 0; i < rows.length; i += 1) if (!rows[i]) rows[i] = [];
      while (rows.length && !rows[rows.length - 1].length) rows.pop();
      sheets.push({ name: sh.getAttribute('name') || `工作表${sheets.length + 1}`, rows });
    }
    return { sheets };
  }

  /* ---------- Word、PowerPoint ---------- */
  // 一段文字：保留 tab、換行
  function runText(node) {
    let s = '';
    const walk = (n) => {
      Array.from(n.childNodes).forEach((x) => {
        if (x.nodeType !== 1) return;
        const k = x.localName;
        if (k === 't') s += x.textContent;
        else if (k === 'tab') s += '\t';
        else if (k === 'br' || k === 'cr') s += '\n';
        else if (k !== 'rPh' && k !== 'instrText' && k !== 'delText') walk(x);
      });
    };
    walk(node);
    return s;
  }
  const mdRow = (cells) => `| ${cells.map((c) => String(c).replace(/\|/g, '／').replace(/\n+/g, ' ')).join(' | ')} |`;
  function tableRows(tbl, rowTag, cellTag) {
    return kids(tbl, rowTag).map((tr) => kids(tr, cellTag).map((tc) => tags(tc, 'p').map(runText).join('\n').trim()));
  }
  async function readDocx(zip) {
    const doc = xml(await zipText(zip, 'word/document.xml'));
    const body = tags(doc, 'body')[0];
    const lines = []; const sheets = [];
    const walk = (node) => kids(node).forEach((x) => {
      if (x.localName === 'p') lines.push(runText(x));
      else if (x.localName === 'tbl') {
        const rows = tableRows(x, 'tr', 'tc');
        sheets.push({ name: `表格 ${sheets.length + 1}`, rows });
        lines.push('', mdRow(rows[0] || []), mdRow((rows[0] || []).map(() => '---')), ...rows.slice(1).map(mdRow), '');
      } else if (x.localName === 'sdt' || x.localName === 'sdtContent' || x.localName === 'customXml') walk(x);
    });
    if (body) walk(body);
    return { sheets, text: lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() };
  }
  async function readPptx(zip) {
    const names = [...zip.keys()].filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => Number(/\d+/.exec(a)[0]) - Number(/\d+/.exec(b)[0]));
    const parts = []; const sheets = [];
    for (const [i, n] of names.slice(0, 200).entries()) {
      const doc = xml(await zipText(zip, n));
      tags(doc, 'tbl').forEach((t) => sheets.push({ name: `第 ${i + 1} 張的表格`, rows: tableRows(t, 'tr', 'tc') }));
      const paras = tags(doc, 'p').map((p) => tags(p, 't').map((t) => t.textContent).join('')).filter((s) => s.trim());
      parts.push(`--- 第 ${i + 1} 張 ---\n${paras.join('\n')}`);
    }
    return { sheets, text: parts.join('\n\n') };
  }

  /* ---------- PDF（pdf.js） ---------- */
  let pdfLib = null;
  const vendor = (p) => new URL(`../vendor/pdfjs/${p}`, SELF || root.location.href).href;
  function loadPdf() {
    if (!pdfLib) {
      pdfLib = import(vendor('pdf.min.js')).then((m) => {
        m.GlobalWorkerOptions.workerSrc = vendor('pdf.worker.min.js');
        return m;
      });
    }
    return pdfLib;
  }
  // 同一行的字排在一起；離很遠的中間放 tab（表格的欄）
  function pageText(items) {
    const list = items.filter((it) => it.str !== undefined).map((it) => ({
      s: it.str, x: it.transform[4], y: it.transform[5], w: it.width || 0, h: Math.abs(it.height || it.transform[3] || 10),
    })).filter((it) => it.s.trim() !== ''); // 空白也是一段字（寬度跨過整個欄距），拿掉才量得出欄和欄之間的距離
    list.sort((a, b) => b.y - a.y || a.x - b.x);
    const lines = [];
    list.forEach((it) => {
      const ln = lines.find((l) => Math.abs(l.y - it.y) < Math.max(2, Math.min(l.h, it.h) * 0.5));
      if (ln) ln.items.push(it); else lines.push({ y: it.y, h: it.h, items: [it] });
    });
    lines.sort((a, b) => b.y - a.y);
    return lines.map((l) => {
      l.items.sort((a, b) => a.x - b.x);
      let s = ''; let end = null;
      l.items.forEach((it) => {
        if (end !== null) {
          const gap = it.x - end;
          if (gap > Math.max(it.h * 0.9, 6)) s += '\t';
          else if (gap > it.h * 0.25 && !/\s$/.test(s) && !/^\s/.test(it.s)) s += ' ';
        }
        s += it.s; end = it.x + it.w;
      });
      return s.replace(/[ ]+\t|\t[ ]+/g, '\t').trimEnd();
    }).join('\n');
  }
  async function readPdf(buf, onStep) {
    const lib = await loadPdf();
    const task = lib.getDocument({
      data: new Uint8Array(buf), cMapUrl: vendor('cmaps/'), cMapPacked: true, isEvalSupported: false,
    });
    const doc = await task.promise;
    const n = Math.min(doc.numPages, 150);
    const pages = [];
    for (let i = 1; i <= n; i += 1) {
      onStep(`讀 PDF 第 ${i}／${n} 頁`);
      const page = await doc.getPage(i);
      pages.push(pageText((await page.getTextContent()).items));
    }
    const text = pages.map((p, i) => (n > 1 ? `--- 第 ${i + 1} 頁 ---\n${p}` : p)).join('\n\n');
    const images = [];
    // 掃描的 PDF（幾乎沒有文字）：前 3 頁轉成照片給 AI 看
    if (pages.join('').replace(/\s/g, '').length < 30 * n) {
      for (let i = 1; i <= Math.min(3, n); i += 1) {
        onStep(`PDF 是掃描的，把第 ${i} 頁轉成照片`);
        const page = await doc.getPage(i);
        const vp0 = page.getViewport({ scale: 1 });
        const vp = page.getViewport({ scale: Math.min(2.5, 1600 / Math.max(vp0.width, vp0.height)) });
        const cv = document.createElement('canvas');
        cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
        const ctx = cv.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
        await page.render({ canvasContext: ctx, canvas: cv, viewport: vp }).promise;
        images.push(cv.toDataURL('image/jpeg', 0.85));
      }
    }
    await task.destroy();
    return { sheets: L.textTables(text), text, pages: [n], images };
  }

  // 原檔預覽：PDF 前幾頁畫成照片（手機、平板也看得到，不用另外開 PDF）
  FILES.pdfPages = async (blob, max = 10) => {
    const lib = await loadPdf();
    const task = lib.getDocument({
      data: new Uint8Array(await blob.arrayBuffer()), cMapUrl: vendor('cmaps/'), cMapPacked: true, isEvalSupported: false,
    });
    const doc = await task.promise;
    const out = [];
    for (let i = 1; i <= Math.min(max, doc.numPages); i += 1) {
      const page = await doc.getPage(i);
      const vp0 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: Math.min(2, 1400 / vp0.width) });
      const cv = document.createElement('canvas');
      cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
      await page.render({ canvasContext: ctx, canvas: cv, viewport: vp }).promise;
      out.push(cv.toDataURL('image/jpeg', 0.85));
    }
    const total = doc.numPages;
    await task.destroy();
    return { pages: out, total };
  };

  /* ---------- 照片 ---------- */
  function loadImage(blob) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('這張照片打不開（iPhone 的 HEIC 請先轉成 JPG，或用截圖）'));
      img.src = URL.createObjectURL(blob);
    });
  }
  async function shrinkTo(img, max, q) {
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const cv = document.createElement('canvas');
    cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k);
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.drawImage(img, 0, 0, cv.width, cv.height);
    return { blob: await new Promise((r) => { cv.toBlob(r, 'image/jpeg', q); }), url: cv.toDataURL('image/jpeg', 0.85) };
  }
  async function readImage(blob) {
    const img = await loadImage(blob);
    try {
      // 原檔太大就存一份 2400px 的（看起來一樣，存得下）；給 AI 看的是 1600px
      const keep = blob.size <= 3 * 1024 * 1024 && /^image\/(jpeg|png|webp|gif)$/.test(blob.type) ? null : await shrinkTo(img, 2400, 0.88);
      const ai = await shrinkTo(img, 1600, 0.85);
      return { file: keep ? keep.blob : blob, type: keep ? 'image/jpeg' : blob.type, images: [ai.url] };
    } finally { URL.revokeObjectURL(img.src); }
  }

  /* ---------- 判斷是什麼檔案 ---------- */
  const EXT_TYPES = {
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    pdf: 'application/pdf',
    csv: 'text/csv',
    tsv: 'text/plain',
    txt: 'text/plain',
    md: 'text/markdown',
    json: 'application/json',
    zip: 'application/zip',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    gif: 'image/gif',
    heic: 'image/heic',
  };
  const extOf = (name) => (/\.([a-z0-9]+)$/i.exec(name || '') || ['', ''])[1].toLowerCase();
  FILES.ACCEPT = '.xlsx,.csv,.tsv,.txt,.md,.json,.docx,.pptx,.pdf,.zip,.jpg,.jpeg,.png,.webp,.gif,.heic,image/*';

  // 一個檔案（或壓縮檔裡的一個檔案）→ 一份原檔內容
  async function readOne(name, blob, onStep, depth) {
    const ext = extOf(name);
    const type = EXT_TYPES[ext] || blob.type || 'application/octet-stream';
    const base = {
      name, type, size: blob.size, file: blob, images: [], original: { sheets: [] },
    };
    if (ext === 'xls' || ext === 'doc' || ext === 'ppt') throw new Error(`「${name}」是舊版格式，請用 Office 另存成 .${ext}x 再匯入`);
    if (ext === 'zip' && depth === 0) {
      const zip = unzip(await blob.arrayBuffer());
      const names = [...zip.keys()].filter((n) => !n.endsWith('/') && !/(^|\/)(__MACOSX|\.DS_Store|Thumbs\.db)|(^|\/)\._/.test(n));
      if (names.length > MAX_ENTRIES) throw new Error(`壓縮檔裡有 ${names.length} 個檔案，一次最多 ${MAX_ENTRIES} 個，請分開壓`);
      const out = [];
      for (const n of names) {
        onStep(`解開壓縮檔：${n}`);
        const u8 = await zip.get(n)();
        const inner = n.split('/').pop();
        try {
          out.push(...(await readOne(inner, new Blob([u8], { type: EXT_TYPES[extOf(inner)] || '' }), onStep, 1)).map((p) => ({ ...p, from: name })));
        } catch (e) { out.push({ ...base, name: inner, from: name, error: e.message }); }
      }
      return out;
    }
    if (['xlsx', 'docx', 'pptx'].includes(ext)) {
      const zip = unzip(await blob.arrayBuffer());
      if (ext === 'xlsx') return [{ ...base, kind: 'table', original: await readXlsx(zip) }];
      return [{ ...base, kind: 'doc', original: ext === 'docx' ? await readDocx(zip) : await readPptx(zip) }];
    }
    if (ext === 'pdf') {
      const r = await readPdf(await blob.arrayBuffer(), onStep);
      return [{
        ...base, kind: 'pdf', original: { sheets: r.sheets, text: r.text, pages: r.pages }, images: r.images,
      }];
    }
    if (/^image\//.test(type)) {
      const r = await readImage(blob);
      return [{
        ...base, kind: 'image', file: r.file, type: r.type, images: r.images,
      }];
    }
    const text = decode(new Uint8Array(await blob.arrayBuffer()));
    if (ext === 'csv' || ext === 'tsv') return [{ ...base, kind: 'table', original: { sheets: [{ name: name.replace(/\.[^.]+$/, ''), rows: L.parseCsv(text) }] } }];
    if (ext === 'json') {
      let data = null;
      try { data = JSON.parse(text); } catch (e) { data = null; }
      const sheets = data ? L.jsonSheets(data) : [];
      return [{ ...base, kind: sheets.length ? 'table' : 'text', original: { sheets, text: sheets.length ? '' : text } }];
    }
    if (ext === 'txt' || ext === 'md' || /^text\//.test(type)) return [{ ...base, kind: 'text', original: { sheets: L.textTables(text), text } }];
    throw new Error(`「${name}」這種檔案還不能匯入（可以用 Excel、CSV、Word、PDF、文字檔、照片或壓縮檔）`);
  }
  FILES.read = (file, onStep = () => {}) => readOne(file.name, file, onStep, 0);

  /* ---------- 原檔內容太大就截短（一次最多送約 3MB） ---------- */
  const bytes = (x) => new Blob([JSON.stringify(x)]).size;
  FILES.fit = (original, max = 3e6) => {
    const o = L.cleanOriginal(original);
    let cut = false;
    while (bytes(o) > max) {
      cut = true;
      const big = o.sheets.slice().sort((a, b) => b.rows.length - a.rows.length)[0];
      if (big && big.rows.length > 50) big.rows = big.rows.slice(0, Math.floor(big.rows.length * 0.7));
      else if (o.text && o.text.length > 1000) o.text = o.text.slice(0, Math.floor(o.text.length * 0.7));
      else break;
    }
    return { original: o, truncated: cut };
  };
  // 不是表格的文字（給 AI 讀；表格已經用欄位名稱分類了）
  FILES.prose = (text) => String(text || '').split('\n').filter((ln) => !/^\s*\|.*\|\s*$/.test(ln) && (ln.match(/\t/g) || []).length < 1).join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  // 長文字切成幾段（每段約 12,000 字，最多 6 段）
  FILES.chunks = (text, size = 12000, max = 6) => {
    const out = []; let cur = '';
    String(text || '').split('\n').forEach((ln) => {
      if (cur.length + ln.length + 1 > size && cur) { out.push(cur); cur = ''; }
      cur += `${ln.slice(0, size)}\n`;
    });
    if (cur.trim()) out.push(cur);
    return out.slice(0, max);
  };
  FILES.unzip = unzip;
  FILES.decode = decode;
  FILES.pageText = pageText;
}(typeof globalThis !== 'undefined' ? globalThis : this));
