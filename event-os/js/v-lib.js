/* 活動企劃營運系統：總資料庫。
 * 把已經做好的資料（Excel、CSV、Word、PDF、文字、照片、壓縮檔）放進來：原檔原封不動保存、不能修改；
 * 裡面的客戶、廠商、物資、員工、活動、行程自動分類，加進各個項目（重複的合併）。刪掉檔案時，從它加進去的資料一起移除。 */
(function init(root) {
  const EOS = root.EOS;
  const { S, UI, LIB: L, FILES } = EOS;
  const { esc } = UI;

  const KIND = {
    table: ['表', '表格', '#2E4C6D'], doc: ['文', '文件', '#7D4F68'], pdf: ['P', 'PDF', '#A8342F'], image: ['照', '照片', '#4E7254'], text: ['字', '文字', '#A57F2C'],
  };
  const ACT = { new: ['新增', 'pos'], fill: ['補上空白欄位', ''], same: ['已經有了', 'muted'] };
  const WHY = {
    changed: '匯入後有人改過，保留', used: '活動或行程還在用，保留', owner: '負責人不會被刪除', perm: '你沒有刪除這種資料的權限，保留',
  };
  const target = (c) => L.TARGETS[c] || { name: c, page: '' };
  const size = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  const when = (t) => { const d = new Date(t + 8 * 3600e3).toISOString(); return `${d.slice(0, 10)} ${d.slice(11, 16)}`; };
  const kindSeal = (k) => { const x = KIND[k] || KIND.text; return UI.seal(x[0], x[2]); };
  // 分到哪裡：客戶 +3、廠商 補 1……
  function statChips(src) {
    const out = Object.entries(src.stats || {}).map(([c, s]) => {
      const bits = [s.new ? `+${s.new}` : '', s.fill ? `補 ${s.fill}` : '', s.same ? `有 ${s.same}` : ''].filter(Boolean).join('・');
      return bits ? UI.chip(`${target(c).name} ${bits}`, '#2E4C6D') : '';
    }).filter(Boolean);
    return out.length ? out.join(' ') : '<small class="muted">只保存原檔</small>';
  }
  const deniedText = (d) => Object.entries(d || {}).map(([c, n]) => `你沒有修改「${target(c).name}」的權限，${n} 筆沒有加進去`).join('；');
  const recLink = (c, id) => {
    const t = target(c);
    if (c === 'schedule') { const r = S.get('schedule', id); return r ? `#/calendar/${(r.date || '').slice(0, 7)}` : ''; }
    return t.page ? `#/${t.page}/${id}` : '';
  };

  /* ---------- 檔案清單、上傳 ---------- */
  let progress = []; // 這次上傳的進度，一個檔案一行
  let busy = false;
  UI.views.library = () => {
    if (S.mode !== 'cloud') return `<div class="page-head"><div><h2>總資料庫</h2></div></div>${UI.empty('總資料庫要接上雲端資料庫才能用：原始檔案要存在雲端，大家看到的才會是同一份。')}`;
    const list = S.db.sources || [];
    const canAdd = S.can('library', 2);
    const ai = S.lib.ai();
    UI.after = bindDrop;
    return `<div class="page-head"><div><h2>總資料庫</h2><p class="muted">你已經做好的資料放這裡：原檔原封不動保存、不能修改；裡面的資料自動分類，加進各個項目。</p></div></div>
      ${canAdd ? `<section class="card drop" id="libDrop">
        <h3>加入檔案</h3>
        <p>可以放 Excel（.xlsx）、CSV、Word（.docx）、PowerPoint（.pptx）、PDF、文字檔、照片、壓縮檔（.zip），一次可以選很多個。</p>
        <ol class="small muted libsteps">
          <li>表格會看<b>欄位名稱</b>判斷是客戶、廠商、物資、員工、活動還是行程（例如有「廠商名稱、類別、合作價格」就是廠商）。</li>
          <li>${ai ? '文件、PDF、照片（名片、收據、手寫單、LINE 截圖）交給 AI 讀出裡面的資料。' : '<b>這個網站還沒設定 AI</b>：表格可以自動分類；文件和照片先只保存原檔。'}</li>
          <li>已經有的（同名、同電話）會合併，只補空白的欄位，不會蓋掉原本的資料。</li>
          <li>刪掉檔案時，從它新增、之後沒改過也沒被用到的資料一起移除。</li>
        </ol>
        <label class="btn primary pick">選擇檔案<input type="file" id="libPick" multiple accept="${FILES.ACCEPT}" hidden></label>
        <span class="muted small">或把檔案拖到這個框裡</span>
        ${progress.length ? `<ul class="prog">${progress.map((p) => `<li class="${p.cls || ''}">${p.html}</li>`).join('')}</ul>` : ''}
      </section>` : ''}
      ${list.length ? `<div class="table-wrap"><table class="tbl click"><thead><tr><th>檔案</th><th>分到哪裡</th><th class="lib-wide">匯入</th><th class="r lib-wide">大小</th></tr></thead><tbody>
        ${list.map((s) => `<tr data-go="#/source/${esc(s.id)}"><td><div class="srcname">${kindSeal(s.kind)}<span><b>${esc(s.name)}</b>${s.summary ? `<br><small class="muted">${esc(s.summary)}</small>` : ''}</span></div></td>
          <td>${statChips(s)}</td><td class="nowrap lib-wide"><small>${esc(when(s.at))}<br>${esc(s.byName || '')}</small></td><td class="r lib-wide"><small>${s.size ? size(s.size) : ''}</small></td></tr>`).join('')}
      </tbody></table></div>` : UI.empty('還沒有檔案。把你的客戶名單、廠商名單、物資清單、員工資料、活動紀錄放進來，系統會自動分類。')}
      <p class="muted small">營運總彙整裡的資源類別、外包參考價、8 階段跟期、活動範本已經內建在系統裡，不用再匯入。</p>`;
  };

  const say = (i, html, cls = '') => { progress[i] = { html, cls }; if (UI.parse().page === 'library') UI.render(); };
  // 一份原檔內容：需要的話請 AI 讀，再送到伺服器分類、合併，最後存原始檔案
  async function importPart(part, i) {
    const label = `<b>${esc(part.name)}</b>${part.from ? ` <small class="muted">（${esc(part.from)}）</small>` : ''}`;
    if (part.error) { say(i, `${label}：${esc(part.error)}`, 'err'); return; }
    const { original, truncated } = FILES.fit(part.original);
    let ai = null; let aiNote = '';
    if (S.lib.ai()) {
      const det = L.sheetsToInput(original.sheets, part.name);
      const found = det.report.some((r) => r.col);
      const jobs = [];
      part.images.forEach((image) => jobs.push({ kind: 'image', image, name: part.name }));
      if (!part.images.length) {
        let text = '';
        if (part.kind === 'table') {
          // 看不出是哪種資料的工作表，整張交給 AI
          text = det.report.filter((r) => !r.col).map((r) => {
            const sh = original.sheets.find((x) => x.name === r.sheet);
            return sh && sh.rows.filter((x) => x.length).length >= 2 ? `【${sh.name}】\n${sh.rows.map((x) => x.join('\t')).join('\n')}` : '';
          }).filter(Boolean).join('\n\n');
        } else text = found ? FILES.prose(original.text) : original.text || '';
        if (text.replace(/\s/g, '').length >= 20) FILES.chunks(text).forEach((t) => jobs.push({ kind: 'text', text: t, name: part.name }));
      }
      for (const [k, job] of jobs.entries()) {
        say(i, `${label}：AI 讀取中${jobs.length > 1 ? `（${k + 1}／${jobs.length}）` : ''}…`);
        try {
          const r = await S.lib.extract(job);
          ai = ai || { summary: r.summary || '' };
          L.LIB_COLS.forEach((c) => { ai[c] = (ai[c] || []).concat(r[c] || []); });
        } catch (e) { aiNote = `AI 沒讀成（${e.message}），這份先只保存原檔`; }
      }
    }
    say(i, `${label}：分類、加進各項目…`);
    const fileParts = part.file && part.file.size <= 12 * 1024 * 1024 ? Math.ceil(part.file.size / (3 * 1024 * 1024)) : 0;
    const src = await S.lib.create({
      name: part.name, type: part.type, size: part.size, kind: part.kind, original, ai, fileParts, truncated,
    });
    if (fileParts) {
      say(i, `${label}：保存原始檔案…`);
      try { await S.lib.upload(src.id, part.file); } catch (e) { aiNote = [aiNote, `原始檔案沒存成（${e.message}），讀出來的內容有保存`].filter(Boolean).join('；'); }
    }
    const notes = [
      truncated ? '檔案太大，只保存、匯入了前面的部分' : '', !fileParts && part.file ? '原始檔案超過 12MB，只保存讀出來的內容' : '', deniedText(src.denied), aiNote,
    ].filter(Boolean);
    say(i, `✓ <a href="#/source/${esc(src.id)}">${esc(part.name)}</a>　${statChips(src)}${notes.length ? `<br><small class="muted">${esc(notes.join('；'))}</small>` : ''}`, 'ok');
  }
  async function importFiles(files) {
    if (busy) { UI.toast('上一批還在處理，請稍等'); return; }
    busy = true; progress = [];
    let next = 0;
    try {
      for (const f of files) {
        const at = next; next += 1;
        const head = `<b>${esc(f.name)}</b>`;
        say(at, `${head}：讀取中…`);
        let parts = [];
        try {
          parts = await FILES.read(f, (msg) => say(at, `${head}：${esc(msg)}`));
          if (!parts.length) say(at, `${head}：裡面沒有可以匯入的檔案`, 'err');
        } catch (e) { say(at, `${head}：${esc(e.message)}`, 'err'); }
        for (const [k, part] of parts.entries()) {
          const row = k ? next : at; // 壓縮檔裡的每個檔案各一行
          if (k) next += 1;
          try { await importPart(part, row); } catch (e) { say(row, `<b>${esc(part.name)}</b>：${esc(e.message)}`, 'err'); }
        }
      }
    } finally { busy = false; }
    UI.toast('匯入完成');
  }
  // 選檔案、拖放（每次畫面重畫後綁一次）
  function bindDrop() {
    const pick = document.getElementById('libPick');
    const drop = document.getElementById('libDrop');
    if (!pick || !drop || drop.dataset.bound) return;
    drop.dataset.bound = '1';
    pick.addEventListener('change', () => { const fs = [...pick.files]; pick.value = ''; if (fs.length) importFiles(fs); });
    ['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', (e) => { const fs = [...(e.dataTransfer && e.dataTransfer.files ? e.dataTransfer.files : [])]; if (fs.length) importFiles(fs); });
  }

  /* ---------- 一個檔案：原本的樣子、分到哪裡 ---------- */
  const cache = new Map(); // id → { source, original, items } 或 { error }
  const fileUrl = new Map(); // id → blob URL（照片、PDF 預覽）
  let sheetAt = 0;
  async function load(id) {
    try { cache.set(id, await S.lib.get(id)); } catch (e) { cache.set(id, { error: e.message }); }
    if (UI.parse().page === 'source') UI.render();
  }
  async function preview(src) {
    if (fileUrl.has(src.id) || !(src.fileSaved || []).length || !['image', 'pdf'].includes(src.kind)) return;
    fileUrl.set(src.id, { wait: true });
    try {
      const blob = await S.lib.file(src);
      if (src.kind === 'pdf') fileUrl.set(src.id, await FILES.pdfPages(blob));
      // 照片在頁面裡顯示（只接受真的照片格式）
      else if (/^image\/(jpeg|png|webp|gif)$/.test(src.type)) fileUrl.set(src.id, { url: URL.createObjectURL(new Blob([blob], { type: src.type })) });
      else fileUrl.set(src.id, { error: '這種格式不能在這裡顯示，請下載原始檔案' });
    } catch (e) { fileUrl.set(src.id, { error: e.message }); }
    if (UI.parse().page === 'source') UI.render();
  }
  function sheetView(sh, rep) {
    const rows = sh.rows || [];
    const width = Math.max(1, ...rows.slice(0, 2000).map((r) => r.length));
    const head = rep && rep.col ? rep.header : -1;
    const shown = rows.slice(0, 1000);
    return `${rep ? `<p class="small">${rep.col ? `看欄位名稱判斷是 <b>${esc(target(rep.col).name)}</b>，第 ${rep.header + 1} 列是欄位名稱，${rep.rows} 筆資料` : '<span class="muted">看不出是哪一種資料（沒有對到欄位名稱），只保存原檔</span>'}</p>` : ''}
      <div class="table-wrap orig"><table class="tbl"><tbody>${shown.map((r, i) => `<tr class="${i === head ? 'hd' : ''}"><th class="rn">${i + 1}</th>${Array.from({ length: width }, (_, k) => `<td>${esc(r[k] === undefined ? '' : r[k])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      ${rows.length > shown.length ? `<p class="muted small">只顯示前 ${shown.length} 列，共 ${rows.length} 列（全部都有保存，下載原始檔案可以看完整的）</p>` : ''}`;
  }
  UI.views.source = (id) => {
    if (S.mode !== 'cloud') return UI.empty('總資料庫要接上雲端資料庫才能用');
    const meta = (S.db.sources || []).find((s) => s.id === id);
    const d = cache.get(id);
    if (!d) { load(id); return `<p class="muted">讀取中…</p>${meta ? `<h2>${esc(meta.name)}</h2>` : ''}`; }
    if (d.error) return UI.empty(esc(d.error), '<a class="btn" href="#/library">回總資料庫</a>');
    const src = meta || d.source;
    const o = d.original || { sheets: [] };
    const canDel = S.can('library', 2);
    preview(src);
    const pv = fileUrl.get(src.id) || {};
    const hasFile = (src.fileSaved || []).length > 0;
    let look = '';
    if (src.kind === 'image' || src.kind === 'pdf') {
      if (!hasFile) look = '<p class="muted">原始檔案沒有保存</p>';
      else if (pv.error) look = `<p class="err">${esc(pv.error)}</p>`;
      else if (pv.url) look = `<img class="srcimg" src="${esc(pv.url)}" alt="${esc(src.name)}">`;
      else if (pv.pages) {
        look = `<div class="srcpages">${pv.pages.map((u, i) => `<img src="${u}" alt="第 ${i + 1} 頁">`).join('')}</div>${pv.total > pv.pages.length ? `<p class="muted small">共 ${pv.total} 頁，這裡顯示前 ${pv.pages.length} 頁；完整的請按「下載原始檔案」。</p>` : ''}`;
      } else look = '<p class="muted">載入原始檔案中…</p>';
    }
    const sheets = o.sheets || [];
    if (sheetAt >= sheets.length) sheetAt = 0;
    const rep = (src.report || []).find((r) => sheets[sheetAt] && r.sheet === sheets[sheetAt].name);
    const tabs = sheets.length > 1 ? `<nav class="tabs">${sheets.map((sh, i) => `<a href="#" data-act="srcSheet" data-i="${i}" class="${i === sheetAt ? 'on' : ''}">${esc(sh.name)}</a>`).join('')}</nav>` : '';
    const groups = {};
    (d.items || []).forEach((it) => { (groups[it.c] = groups[it.c] || []).push(it); });
    const where = Object.keys(L.TARGETS).filter((c) => groups[c]).map((c) => `<h4>${esc(target(c).name)}</h4><ul class="srcitems">${groups[c].map((it) => {
      const rec = S.get(c, it.id);
      const href = rec ? recLink(c, it.id) : '';
      const nm = esc((rec && (rec.name || rec.title)) || it.n || it.id);
      const fields = it.a === 'fill' && it.f ? `<small class="muted">（${esc(it.f.map((p) => fieldName(c, p)).join('、'))}）</small>` : '';
      return `<li><span class="${ACT[it.a][1]}">${ACT[it.a][0]}</span> ${href ? `<a href="${href}">${nm}</a>` : `${nm} <small class="muted">${rec ? '' : '（已經不在了）'}</small>`}${fields}</li>`;
    }).join('')}</ul>`).join('');
    const skipped = [src.skipped ? `${src.skipped} 列資料不完整（例如活動沒有日期、客戶沒有名字），沒有加進去` : '', deniedText(src.denied), src.truncated ? '檔案太大，只保存、匯入了前面的部分' : ''].filter(Boolean);
    return `<div class="page-head"><div><p class="muted"><a href="#/library">總資料庫</a> ／ ${esc((KIND[src.kind] || KIND.text)[1])}</p><h2>${esc(src.name)}</h2>
      <p class="muted">${esc(when(src.at))}・${esc(src.byName || '')} 匯入${src.size ? `・${size(src.size)}` : ''}${src.summary ? `・${esc(src.summary)}` : ''}</p></div>
      <div class="actions">${hasFile ? '<button class="ghost" data-act="srcDownload">下載原始檔案</button>' : ''}${canDel ? `<button class="ghost danger" data-act="srcDelete" data-id="${esc(src.id)}">刪掉這個檔案</button>` : ''}</div></div>
      <div class="note">原檔是唯讀的，不能修改。要改資料，請到各項目裡改（例如廠商在「外部資源庫」）；要換一份，就刪掉這個檔案再加入新的。</div>
      <section class="card"><h3>原本的樣子</h3>${look}${tabs}${sheets.length ? sheetView(sheets[sheetAt], rep) : ''}
        ${o.text && src.kind !== 'table' ? `<details${sheets.length || look ? '' : ' open'}><summary>讀出來的文字</summary><pre class="srctext">${esc(o.text.slice(0, 200000))}</pre></details>` : ''}
        ${!sheets.length && !o.text && !look ? '<p class="muted">這個檔案沒有讀到文字</p>' : ''}</section>
      <section class="card"><h3>分到哪裡</h3>${where || '<p class="muted">這個檔案沒有加進任何項目（只保存原檔）。</p>'}
        ${skipped.length ? `<p class="small muted">${esc(skipped.join('；'))}</p>` : ''}</section>`;
  };
  function fieldName(c, p) {
    const f = (L.FIELDS[c] || []).find((x) => x.p === p || x.k === p);
    if (!f) return p;
    const names = {
      name: '名稱', phone: '電話', line: 'LINE', email: 'Email', contact: '聯絡人', source: '來源', address: '地址', note: '備註', notes: '備註', area: '服務區域', portfolio: '作品集', payTerms: '付款方式', cancelTerms: '取消條款', rating: '評分', cost: '合作價格', price: '對外售價', unit: '單位', place: '存放位置', unitCost: '單價', safety: '安全量', taxId: '統編', tags: '標籤',
    };
    return names[f.k] || f.syn[0] || p;
  }
  UI.acts.srcSheet = (el) => { sheetAt = Number(el.dataset.i) || 0; UI.render(); };
  UI.acts.srcDownload = async () => {
    const { a: id } = UI.parse();
    const src = (S.db.sources || []).find((s) => s.id === id);
    if (!src) return;
    UI.toast('下載中…');
    const blob = await S.lib.file(src);
    const url = URL.createObjectURL(new Blob([blob], { type: 'application/octet-stream' }));
    const a = document.createElement('a');
    a.href = url; a.download = src.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  UI.acts.srcDelete = async (el) => {
    const id = el.dataset.id;
    const src = (S.db.sources || []).find((s) => s.id === id);
    const d = cache.get(id) || {};
    const n = (d.items || []).filter((it) => it.a === 'new').length;
    const f = (d.items || []).filter((it) => it.a === 'fill').length;
    const ok = await UI.confirm('刪掉這個檔案？', `「${esc(src ? src.name : '')}」的原檔會刪除。<br>從它新增的 ${n} 筆資料：匯入後沒改過、也沒被活動或行程用到的，會一起移除；${f ? `幫原本資料補上的 ${f} 筆欄位會清回空白；` : ''}改過或還在用的會保留。`, '刪掉', true);
    if (!ok) return;
    const r = await S.lib.remove(id);
    cache.delete(id);
    if ((fileUrl.get(id) || {}).url) URL.revokeObjectURL(fileUrl.get(id).url);
    fileUrl.delete(id);
    const kept = (r.kept || []).map((k) => `<li>${esc(target(k.c).name)}「${esc(k.n || k.id)}」：${esc(WHY[k.why] || '保留')}</li>`).join('');
    UI.modal('已刪掉', `<p>移除 ${r.removed} 筆資料${r.cleared ? `，${r.cleared} 筆補上的欄位清回空白` : ''}。</p>${kept ? `<p>這些保留下來：</p><ul>${kept}</ul>` : ''}`, { cancel: '好' });
    UI.go('#/library');
  };

  // 各項目的資料頁：這筆是從哪個檔案來的
  // 示範資料也在這裡標出來
  UI.srcFrom = (rec) => {
    const demo = rec && rec.demo ? `<p class="src-from small demo-note">${UI.demoTag(rec)} 這是示範資料，可以隨便點、隨便改；${S.me && S.me.role === 'owner' ? '正式使用前到<a href="#/settings">設定</a>按「清除示範資料」' : '負責人在「設定」可以'}一次刪光。</p>` : '';
    if (!rec || !rec.src || !S.lib.on()) return demo;
    const src = (S.db.sources || []).find((s) => s.id === rec.src);
    return demo + (src ? `<p class="src-from small">來自總資料庫：<a href="#/source/${esc(src.id)}">${esc(src.name)}</a></p>` : '');
  };

}(typeof globalThis !== 'undefined' ? globalThis : this));
