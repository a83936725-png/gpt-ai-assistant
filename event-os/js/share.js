/* 活動企劃營運系統：分享給別人看的東西。
 *   handoverText：一場活動的交接文字，一鍵複製貼到店裡的 LINE 群組（給同事看，不含金額）
 *   planData／planEncode／planDecode／planHtml：給客人看的方案頁。
 *     資料壓縮後放在網址 # 後面（# 後面的東西不會傳到伺服器），所以沒接資料庫也能用；
 *     客人打開 /event-os/plan/ 就看得到，不用登入、看不到其他活動。
 * 需要 core.js（EOS.num、EOS.weekday、EOS.phaseNow…）；瀏覽器和 Node 都能跑。 */
(function init(root) {
  const EOS = root.EOS || {};
  root.EOS = EOS;

  const str = (v) => String(v == null ? '' : v).trim();
  const md = (d) => (d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}` : '');
  const dateW = (d) => (d ? `${md(d)}（${EOS.weekday(d)}）` : '');
  const time = (ev) => `${ev.start || ''}${ev.end ? `–${ev.end}` : ''}`;
  const by = (db, col, id) => ((db && db[col]) || []).find((r) => r.id === id) || null;
  const val = (v) => (Array.isArray(v) ? v.filter(Boolean).join('、') : str(v));
  const formDef = (ev) => (ev.formDef && ev.formDef.length ? ev.formDef : EOS.BASE_FORM || []);
  const money = (n) => `${Math.round(EOS.num(n)).toLocaleString('en-US')} 元`;

  /* ---------- 交接文字（LINE 群組） ---------- */
  const HANDOVER_PARTS = [
    ['form', '需求單'], ['rundown', '當天流程'], ['crew', '廠商'], ['supplies', '物資打包'], ['notes', '備註'],
  ];
  function handoverText(ev, db, parts = {}) {
    const on = (k) => parts[k] !== false && (k !== 'supplies' || parts.supplies);
    const client = by(db, 'clients', ev.clientId);
    const form = ev.form || {};
    const team = [ev.pmId, ...(ev.staffIds || [])].filter((x, i, a) => x && a.indexOf(x) === i).map((id) => by(db, 'staff', id)).filter(Boolean);
    const pm = by(db, 'staff', ev.pmId);
    const L = [`【活動交接】${str(ev.title) || '（未命名活動）'}`];
    L.push(`日期：${dateW(ev.date)}${time(ev) ? ` ${time(ev)}` : ''}`);
    L.push(`地點：${[ev.venue, ev.address].map(str).filter(Boolean).join('｜') || '還沒定'}`);
    L.push(`人數：大人 ${EOS.num(ev.adults)}、小孩 ${EOS.num(ev.kids)}`);
    const who = [client ? client.name : '', form.contact && (!client || form.contact !== client.name) ? `聯絡人 ${form.contact}` : '', str(form.phone)].filter(Boolean);
    if (who.length) L.push(`客戶：${who.join(' ')}`);
    if (pm) L.push(`負責 PM：${pm.name}${pm.phone ? ` ${pm.phone}` : ''}`);
    const others = team.filter((s) => s.id !== ev.pmId);
    if (others.length) L.push(`工作人員：${others.map((s) => s.name).join('、')}`);
    L.push(`照片：${EOS.consentOf(ev.consent).name}`);
    if (EOS.needsText && EOS.needsText(ev)) L.push(`設備與服務：${EOS.needsText(ev)}`);
    if (on('form')) {
      const rows = formDef(ev).filter((fd) => !['contact', 'phone'].includes(fd.k)).map((fd) => [fd.label, val(form[fd.k])]).filter(([, v]) => v);
      if (rows.length) L.push('', '【需求單】', ...rows.map(([k, v]) => `${k}：${v}`));
    }
    if (on('rundown') && (ev.rundown || []).length) {
      L.push('', '【當天流程】', ...ev.rundown.filter((r) => str(r.what)).map((r) => `${str(r.t) || '—'} ${str(r.what)}${str(r.who) ? `（${str(r.who)}）` : ''}${str(r.note) ? `｜${str(r.note)}` : ''}`));
    }
    if (on('crew') && (ev.crew || []).length) {
      L.push('', '【廠商】', ...ev.crew.map((c) => {
        const v = by(db, 'vendors', c.vendorId);
        return `${str(c.role) || '廠商'}：${v ? `${v.name}${v.phone ? ` ${v.phone}` : ''}` : '還沒找'}（${str(c.status) || '洽詢中'}）${str(c.note) ? `｜${str(c.note)}` : ''}`;
      }));
    }
    if (on('supplies') && (ev.supplies || []).length) {
      const lines = ev.supplies.map((l) => ({ l, s: by(db, 'supplies', l.sid) || { name: l.name || '（已刪除的物資）', unit: '' } }));
      const packed = lines.filter((x) => x.l.packed).length;
      L.push('', `【物資打包】已打包 ${packed}/${lines.length}`, ...lines.map((x) => `${x.l.packed ? '☑' : '☐'} ${x.s.name} ${EOS.num(x.l.qty)}${x.s.unit || ''}`));
    }
    if (on('notes') && str(ev.notes)) L.push('', '【備註】', str(ev.notes));
    return L.join('\n');
  }
  const lineShareUrl = (text) => `https://line.me/R/share?text=${encodeURIComponent(text)}`;

  /* ---------- 給客人看的方案頁 ---------- */
  // 客人要做的事（照 8 階段），期限用這場活動的跟期工作；沒有工作就照活動日期推
  const CLIENT_STEPS = {
    1: '跟我們說日期、人數、預算', 2: '看提案、選方案', 3: '簽約、付訂金', 4: '確認主視覺與佈置風格', 5: '確認當天流程', 6: '最後確認人數與細節', 7: '活動當天（現場付尾款）', 8: '收到活動照片、給我們回饋',
  };
  function clientSteps(ev) {
    const tasks = ev.tasks || [];
    return (EOS.PHASES || []).map((p) => {
      const list = tasks.filter((t) => t.phase === p.n);
      const due = list.length ? list.map((t) => t.due).sort().pop() : EOS.addDays(ev.date, p.to);
      const done = list.length ? list.every((t) => t.done) : due < EOS.today();
      return { d: p.n === 7 ? ev.date : due, t: CLIENT_STEPS[p.n], ok: !!done, now: false };
    });
  }
  const httpsUrl = (u) => typeof u === 'string' && /^https:\/\/[^\s"'<>]{1,500}$/.test(u);
  // 照片放到給客人的頁面：存在我們資料庫的照片只記編號（網址變短，客人打開時從同一個網站讀），Blob 的照片記 https 網址；
  // 只存在某台裝置的照片不能用；示範圖只帶編號和字（客人那邊再畫）
  const IMG_ID = /^[a-f0-9]{32}$/;
  const photoRef = (u) => {
    const m = typeof u === 'string' ? /^\/event-os\/api\/img\/([a-f0-9]{32})$/.exec(u) : null;
    if (m) return { i: m[1] };
    if (httpsUrl(u)) return { u };
    const dm = EOS.demoArtRef(u); // 示範圖：只帶編號和圖上的字，客人那邊再畫
    return dm ? { d: [dm.s, dm.l] } : null;
  };
  const photoSrc = (r) => {
    if (r && IMG_ID.test(r.i || '')) return `/event-os/api/img/${r.i}`;
    if (r && httpsUrl(r.u)) return r.u;
    if (r && Array.isArray(r.d) && Number.isFinite(r.d[0])) return EOS.demoArt(r.d[0], typeof r.d[1] === 'string' ? r.d[1] : '');
    return '';
  };
  // o：{ prices, rundown, form, photos:[{url,cap}], note, phone, payNote }
  function planData(ev, db, o = {}) {
    const settings = (db && db.settings) || {};
    const client = by(db, 'clients', ev.clientId);
    const pm = by(db, 'staff', ev.pmId);
    const f = ev.fin || {};
    const items = (f.quote || []).filter((q) => str(q.name)).map((q) => {
      const x = { n: str(q.name), q: EOS.num(q.qty || 1) };
      if (o.prices) x.p = EOS.num(q.price);
      return x;
    });
    const steps = clientSteps(ev);
    const cur = steps.findIndex((s) => !s.ok);
    if (cur >= 0) steps[cur].now = true;
    const data = {
      v: 1,
      co: str(settings.company || settings.name),
      t: str(ev.title),
      ty: str(ev.type),
      d: ev.date,
      tm: time(ev),
      vn: str(ev.venue),
      ad: str(ev.address),
      a: EOS.num(ev.adults),
      k: EOS.num(ev.kids),
      cl: str((ev.form || {}).contact) || (client ? client.name : ''),
      pm: pm ? pm.name : '',
      ph: str(o.phone),
      it: items,
      st: steps,
      note: str(o.note),
      at: EOS.today(),
    };
    if (o.prices && ev.fin) {
      const m = EOS.money(ev, db);
      data.$ = {
        g: m.gross, dc: m.discount, r: m.revenue, pd: m.paid, un: m.unpaid,
        ps: (f.pays || []).filter((p) => EOS.num(p.amount)).map((p) => ({ d: p.date, k: str(p.kind), a: EOS.num(p.amount) })),
        pn: str(o.payNote),
      };
    }
    if (o.rundown) data.rd = (ev.rundown || []).filter((r) => str(r.what)).map((r) => ({ t: str(r.t), w: str(r.what) }));
    if (o.form) {
      data.fm = formDef(ev).filter((fd) => !['contact', 'phone', 'source'].includes(fd.k)).map((fd) => [str(fd.label), val((ev.form || {})[fd.k])]).filter(([, v]) => v);
    }
    if (o.photos && o.photos.length) data.pt = o.photos.map((p) => ({ r: photoRef(p.url), c: str(p.cap).slice(0, 60) })).filter((p) => p.r).slice(0, 12).map((p) => ({ ...p.r, c: p.c }));
    return data;
  }

  // 壓縮（瀏覽器有 CompressionStream 就用；沒有就不壓），再轉成網址可以用的 base64
  const b64url = (bytes) => {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
    const b = typeof btoa === 'function' ? btoa(bin) : Buffer.from(bin, 'binary').toString('base64');
    return b.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };
  const unb64url = (s) => {
    const b = s.replace(/-/g, '+').replace(/_/g, '/');
    const bin = typeof atob === 'function' ? atob(b) : Buffer.from(b, 'base64').toString('binary');
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    return out;
  };
  const pipe = async (bytes, Stream, fmt) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new Stream(fmt))).arrayBuffer());
  async function planEncode(data) {
    const raw = new TextEncoder().encode(JSON.stringify(data));
    if (typeof CompressionStream === 'function') return `z${b64url(await pipe(raw, CompressionStream, 'deflate'))}`;
    return `j${b64url(raw)}`;
  }
  // 解開連結裡的內容；v：方案頁是 1、作品集是 2（拿錯頁面打開就說看不懂）
  async function unpack(token, v) {
    const s = String(token || '').replace(/^#?d=/, '');
    if (!/^[zj][A-Za-z0-9_-]{10,}$/.test(s)) throw new Error('這個連結不完整，請跟我們要一次新的連結');
    let bytes = unb64url(s.slice(1));
    if (s[0] === 'z') {
      if (typeof DecompressionStream !== 'function') throw new Error('這個瀏覽器太舊了，請用手機內建瀏覽器或 Chrome 打開');
      bytes = await pipe(bytes, DecompressionStream, 'deflate');
    }
    const data = JSON.parse(new TextDecoder().decode(bytes));
    if (!data || data.v !== v) throw new Error('這個連結的格式看不懂，請跟我們要一次新的連結');
    return data;
  }
  const planDecode = (token) => unpack(token, 1);

  // 方案頁的內容（所有文字都跳脫；照片只收 https）
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
  const okDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
  function planHtml(x) {
    const arr = (a) => (Array.isArray(a) ? a : []);
    const nt = (n) => `$${Math.round(EOS.num(n)).toLocaleString('en-US')}`;
    const dLine = okDate(x.d) ? `${Number(x.d.slice(0, 4))} 年 ${dateW(x.d)}` : '';
    const items = arr(x.it);
    const m = x.$ && typeof x.$ === 'object' ? x.$ : null;
    const sec = (title, body) => `<section><h2>${esc(title)}</h2>${body}</section>`;
    const out = [];
    out.push(`<header><p class="co">${esc(x.co || '活動企劃')}</p><p class="kicker">活動方案確認</p><h1>${esc(x.t)}</h1>
      <p class="when">${esc(dLine)}${x.tm ? `<span>${esc(x.tm)}</span>` : ''}</p>${x.cl ? `<p class="to">${esc(x.cl)} 您好，這是這次活動的方案內容與活動前的時程。</p>` : ''}</header>`);
    out.push(sec('基本資料', `<dl class="info">${[['日期', dLine], ['時間', x.tm], ['地點', [x.vn, x.ad].filter(Boolean).join('｜')], ['人數', EOS.num(x.a) || EOS.num(x.k) ? `大人 ${EOS.num(x.a)} 位、小孩 ${EOS.num(x.k)} 位` : ''], ['活動類型', x.ty]]
      .filter(([, v]) => v).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`));
    if (items.length) {
      const priced = items.some((i) => i.p !== undefined);
      out.push(sec('方案內容', `<table class="items"><thead><tr><th>項目</th><th class="n">數量</th>${priced ? '<th class="n">金額</th>' : ''}</tr></thead><tbody>${items.map((i) => `<tr><td>${esc(i.n)}</td><td class="n">${EOS.num(i.q)}</td>${priced ? `<td class="n">${nt(EOS.num(i.q) * EOS.num(i.p))}</td>` : ''}</tr>`).join('')}</tbody>
        ${m ? `<tfoot>${EOS.num(m.dc) ? `<tr><td colspan="2">小計</td><td class="n">${nt(m.g)}</td></tr><tr><td colspan="2">折扣</td><td class="n">−${nt(m.dc)}</td></tr>` : ''}<tr class="tot"><td colspan="2">合計</td><td class="n">${nt(m.r)}</td></tr></tfoot>` : ''}</table>`));
    }
    if (m) {
      const ps = arr(m.ps);
      out.push(sec('付款', `<ul class="pays">${ps.map((p) => `<li class="ok"><span>${esc(p.k || '已付款')}${okDate(p.d) ? `・${esc(md(p.d))}` : ''}</span><b>${nt(p.a)}</b><em>已收到</em></li>`).join('')}
        ${EOS.num(m.un) > 0 ? `<li><span>${ps.length ? '尾款' : '應付金額'}</span><b>${nt(m.un)}</b><em>${esc(m.pn || '活動當天付清')}</em></li>` : '<li class="ok"><span>款項</span><b>已付清</b><em>謝謝您</em></li>'}</ul>`));
    }
    const steps = arr(x.st).filter((s) => s && s.t);
    if (steps.length) {
      out.push(sec('活動前要一起確認的事', `<ol class="steps">${steps.map((s) => `<li class="${s.ok ? 'ok' : s.now ? 'now' : ''}"><time>${okDate(s.d) ? esc(md(s.d)) : ''}</time><span>${esc(s.t)}</span>${s.ok ? '<em>完成</em>' : s.now ? '<em>現在</em>' : ''}</li>`).join('')}</ol>`));
    }
    const rd = arr(x.rd);
    if (rd.length) out.push(sec('活動當天流程', `<ol class="rundown">${rd.map((r) => `<li><time>${esc(r.t)}</time><span>${esc(r.w)}</span></li>`).join('')}</ol><p class="small">實際時間會依現場狀況微調。</p>`));
    const fm = arr(x.fm);
    if (fm.length) out.push(sec('我們記下的需求', `<dl class="info">${fm.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl><p class="small">有寫錯或想調整的地方，直接告訴我們就好。</p>`));
    const pt = arr(x.pt).map((p) => ({ ...p, u: photoSrc(p) })).filter((p) => p.u);
    if (pt.length) out.push(sec('風格參考', `<div class="photos">${pt.map((p) => `<figure><img src="${esc(p.u)}" alt="${esc(p.c)}" loading="lazy" referrerpolicy="no-referrer">${p.c ? `<figcaption>${esc(p.c)}</figcaption>` : ''}</figure>`).join('')}</div>`));
    out.push(sec('聯絡我們', `${x.note ? `<p class="note">${esc(x.note)}</p>` : ''}<p>${x.pm ? `負責企劃：${esc(x.pm)}` : ''}${x.ph ? `<br>電話：<a href="tel:${esc(String(x.ph).replace(/[^\d+]/g, ''))}">${esc(x.ph)}</a>` : ''}</p>`));
    out.push(`<footer>${okDate(x.at) ? `這份方案在 ${esc(x.at.replace(/-/g, '/'))} 整理；` : ''}內容如有調整，以我們最新通知為準。</footer>`);
    return out.join('');
  }

  /* ---------- 作品集：給客人看、讓他挑（存成 PDF，或傳線上版讓他點愛心） ---------- */
  // 每一區用一個英文字母，照片照順序編號：A1、A2、B1…，客人回覆編號就知道是哪張
  const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const FOLIO_MAX = 60;
  // o：{ co, title, sub, to, intro, phone, line, note, sections:[{ name, items:[{ url, cap }] }], packs:[{ n, d, p }] }
  // 線上版（forLink）：照片換成編號或 https 網址，只存在某台裝置的照片拿掉；最多 60 張
  function folioData(o = {}, { forLink = false, at = '' } = {}) {
    let left = FOLIO_MAX;
    const sections = (o.sections || []).slice(0, LETTERS.length).map((sct) => {
      const it = (sct.items || []).map((p) => {
        const c = str(p.cap).slice(0, 60);
        if (!forLink) return { url: p.url, c };
        const r = photoRef(p.url);
        return r ? { ...r, c } : null;
      }).filter(Boolean).slice(0, Math.max(0, left));
      left -= it.length;
      return { n: str(sct.name).slice(0, 30), it };
    }).filter((sct) => sct.it.length);
    return {
      v: 2,
      co: str(o.co).slice(0, 40),
      t: str(o.title).slice(0, 60),
      sb: str(o.sub).slice(0, 80),
      to: str(o.to).slice(0, 40),
      in: str(o.intro).slice(0, 400),
      ph: str(o.phone).slice(0, 30),
      ln: str(o.line).slice(0, 60),
      nt: str(o.note).slice(0, 300),
      at: at || EOS.today(),
      s: sections,
      pk: (o.packs || []).slice(0, 12).map((k) => {
        const x = { n: str(k.n).slice(0, 40), d: str(k.d).slice(0, 160) };
        if (k.p !== undefined && k.p !== '' && EOS.num(k.p) > 0) x.p = Math.round(EOS.num(k.p));
        return x;
      }).filter((k) => k.n),
    };
  }
  const folioNo = (si, ii) => `${LETTERS[si] || '?'}${ii + 1}`;
  const folioDecode = (token) => unpack(token, 2);
  // 作品集的內容（所有文字都跳脫）。o.img(p)：怎麼放照片（系統裡用自己的；預設只收我們的照片編號和 https）；
  // o.pick（Set）：可以點愛心挑（線上版）；o.sheet：最後附一頁挑選單（印出來、存成 PDF 用）
  function folioHtml(x, o = {}) {
    const arr = (a) => (Array.isArray(a) ? a : []);
    const nt = (n) => `$${Math.round(EOS.num(n)).toLocaleString('en-US')}`;
    const img = o.img || ((p) => { const u = photoSrc(p); return u ? `<img src="${esc(u)}" alt="${esc(p.c)}" loading="lazy" referrerpolicy="no-referrer">` : ''; });
    const on = (k) => (o.pick && o.pick.has(k) ? 'true' : 'false');
    const secs = arr(x.s).filter((sc) => sc && arr(sc.it).length);
    const count = secs.reduce((n, sc) => n + arr(sc.it).length, 0);
    const out = [];
    out.push(`<section class="cover"><p class="co">${esc(x.co || '活動企劃')}</p><p class="kicker">PORTFOLIO</p><h1>${esc(x.t || '作品集')}</h1>
      ${x.sb ? `<p class="sub">${esc(x.sb)}</p>` : ''}${x.to ? `<p class="to">${esc(x.to)} 您好</p>` : ''}${x.in ? `<p class="intro">${esc(x.in)}</p>` : ''}
      <p class="how">${o.pick ? '喜歡的照片點右上角的 ♡，挑好按最下面的「告訴我們」。' : '每張照片都有編號（例如 A1），把喜歡的編號告訴我們就可以。'}共 ${count} 張</p>
      ${secs.length > 1 ? `<ol class="toc">${secs.map((sc, si) => `<li><b>${LETTERS[si]}</b>${esc(sc.n)}<small>${arr(sc.it).length} 張</small></li>`).join('')}</ol>` : ''}</section>`);
    secs.forEach((sc, si) => {
      out.push(`<section class="part"><h2><b>${LETTERS[si]}</b>${esc(sc.n)}</h2><div class="grid">${arr(sc.it).map((p, ii) => {
        const no = folioNo(si, ii);
        const pic = img(p);
        return pic ? `<figure data-no="${no}">${pic}<figcaption><b>${no}</b>${esc(p.c)}</figcaption>${o.pick ? `<button type="button" class="heart" data-pick="${no}" aria-pressed="${on(no)}" aria-label="喜歡 ${no}">♡</button>` : ''}</figure>` : '';
      }).join('')}</div></section>`);
    });
    const pk = arr(x.pk).filter((k) => k && k.n);
    if (pk.length) {
      out.push(`<section class="packs"><h2><b>＄</b>方案參考</h2><ul>${pk.map((k) => `<li><div><b>${esc(k.n)}</b>${k.d ? `<small>${esc(k.d)}</small>` : ''}</div>
        ${k.p ? `<em>${nt(k.p)} 起</em>` : ''}${o.pick ? `<button type="button" class="heart" data-pick="${esc(`方案:${k.n}`)}" aria-pressed="${on(`方案:${k.n}`)}" aria-label="想了解 ${esc(k.n)}">♡</button>` : ''}</li>`).join('')}</ul>
        <p class="small">實際價格依日期、人數、內容調整，以正式報價為準。</p></section>`);
    }
    if (o.sheet) {
      const nos = secs.flatMap((sc, si) => arr(sc.it).map((p, ii) => folioNo(si, ii)));
      const rows = [['喜歡的編號', ''], pk.length ? ['想了解的方案', pk.map((k) => `☐ ${esc(k.n)}`).join('　')] : null, ['活動日期', ''], ['大約人數', ''], ['想說的話', '']].filter(Boolean);
      out.push(`<section class="sheet-pick"><h2><b>✓</b>挑選單</h2><p>喜歡的照片打勾，拍照或直接回覆編號給我們就可以。</p>
        <div class="ticks">${nos.map((n) => `<span>☐ ${n}</span>`).join('')}</div>
        <dl>${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl></section>`);
    }
    const contact = [x.ph ? `電話：<a href="tel:${esc(String(x.ph).replace(/[^\d+]/g, ''))}">${esc(x.ph)}</a>` : '', x.ln ? `LINE：${esc(x.ln)}` : ''].filter(Boolean).join('<br>');
    if (x.nt || contact) out.push(`<section class="contact"><h2><b>☎</b>聯絡我們</h2>${x.nt ? `<p class="note">${esc(x.nt)}</p>` : ''}${contact ? `<p>${contact}</p>` : ''}</section>`);
    out.push(`<footer>${esc(x.co || '')}${okDate(x.at) ? `・${esc(x.at.replace(/-/g, '/'))} 整理` : ''}｜照片都經過客人同意公開使用</footer>`);
    return out.join('');
  }
  // 客人挑好要傳給我們的話
  function folioPickText(x, picks) {
    const list = [...(picks || [])];
    const photos = list.filter((p) => !p.startsWith('方案:'));
    const packs = list.filter((p) => p.startsWith('方案:')).map((p) => p.slice(3));
    const L = [`您好，我看了${x && x.t ? `「${str(x.t)}」` : '作品集'}。`];
    if (photos.length) L.push(`喜歡的照片：${photos.join('、')}`);
    if (packs.length) L.push(`想了解的方案：${packs.join('、')}`);
    if (!photos.length && !packs.length) L.push('想跟你們聊聊活動的內容。');
    return L.join('\n');
  }

  /* ---------- 預約：提醒客人、告訴客人哪些時段有空 ---------- */
  function bookingText(x, db) {
    const settings = (db && db.settings) || {};
    const client = by(db, 'clients', x.clientId);
    const who = client ? (str(client.contact) || str(client.name)) : '';
    const when = `${dateW(x.date)}${x.time ? ` ${x.time}${x.end ? `–${x.end}` : ''}` : ''}`;
    const place = str(x.place) || str(settings.address) || '';
    const L = [`${who ? `${who} 您好，` : '您好，'}這是 ${str(settings.company) || '我們'} 的預約${x.status === 'ok' ? '確認' : '提醒'}：`];
    L.push(`時間：${when}`);
    L.push(`內容：${str(x.kind) || '諮詢'}`);
    if (place) L.push(`地點：${place}`);
    const staff = (x.staffIds || []).map((id) => by(db, 'staff', id)).filter(Boolean);
    if (staff.length) L.push(`接待：${staff.map((s) => s.name).join('、')}`);
    L.push('', '需要改時間的話，直接回覆這則訊息就好，謝謝！');
    if (str(settings.phone)) L.push(`電話：${str(settings.phone)}`);
    return L.join('\n');
  }
  // days：[{ date, ranges:[{a,b}] }]（分鐘）→「12/20（六）10:00–12:00、15:00–19:00」
  function freeText(days, { company = '', dur = 60 } = {}) {
    const hm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    const rows = (days || []).filter((d) => d.ranges && d.ranges.length).map((d) => `${dateW(d.date)} ${d.ranges.map((r) => `${hm(r.a)}–${hm(r.b)}`).join('、')}`);
    if (!rows.length) return '';
    const len = dur >= 60 && dur % 60 === 0 ? `${dur / 60} 小時` : `${dur} 分鐘`;
    return [`您好，${company ? `${company} ` : ''}這幾天可以預約的時段（每次大約 ${len}）：`, ...rows, '', '看哪個時間方便，回覆我們就幫您保留。'].join('\n');
  }

  /* ---------- 報價單／合約（系統存 PDF 和客人線上確認的頁面共用） ---------- */
  const nt$ = (n) => `NT$ ${EOS.comma(n)}`;
  const dLong = (d) => (okDate(d) ? `${Number(d.slice(0, 4))} 年 ${Number(d.slice(5, 7))} 月 ${Number(d.slice(8, 10))} 日（${EOS.weekday(d)}）` : '');
  const dSlash = (d) => (okDate(d) ? d.replace(/-/g, '/') : '');
  const stampText = (ms) => {
    if (!ms) return '';
    const t = new Date(Number(ms) + 8 * 3600e3).toISOString();
    return `${t.slice(0, 10).replace(/-/g, '/')} ${t.slice(11, 16)}`;
  };
  // o：{ mode:'quote'|'contract', sign:{name,at}, changed }
  function contractHtml(x, o = {}) {
    const arr = (a) => (Array.isArray(a) ? a : []);
    const contract = o.mode !== 'quote';
    const items = arr(x.it);
    const who = [x.cl, x.cc ? `（聯絡人 ${x.cc}）` : ''].join('');
    const meta = [
      ['客戶', who], ['電話', x.cp], ['活動', [x.t, x.ty ? `（${x.ty}）` : ''].join('')], ['日期', [dLong(x.d), x.tm].filter(Boolean).join(' ')],
      ['地點', [x.vn, x.ad].filter(Boolean).join('｜')], ['人數', EOS.num(x.a) || EOS.num(x.k) ? `大人 ${EOS.num(x.a)} 位、小孩 ${EOS.num(x.k)} 位` : ''],
    ].filter(([, v]) => v);
    const sign = o.sign && o.sign.at ? o.sign : null;
    return `<header class="ct-head"><div class="ct-co"><p class="co">${esc(x.co || '活動企劃')}</p>
        <p class="co-sub">${[x.tax ? `統一編號 ${esc(x.tax)}` : '', x.cph ? `電話 ${esc(x.cph)}` : '', esc(x.cad)].filter(Boolean).join('<br>')}</p></div>
      <div class="ct-no"><h1>${contract ? '活動合約書' : '報價單'}</h1><p>單號 ${esc(x.no)}<br>開立日期 ${esc(dSlash(x.at))}${contract ? '' : `<br>報價有效至 ${esc(dSlash(x.valid))}`}</p></div></header>
      <dl class="ct-meta">${meta.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
      <table class="ct-items"><thead><tr><th class="no">#</th><th>項目</th><th class="n">數量</th><th class="n">單價</th><th class="n">金額</th></tr></thead>
        <tbody>${items.map((i, k) => `<tr><td class="no">${k + 1}</td><td>${esc(i.n)}</td><td class="n">${EOS.num(i.q)}</td><td class="n">${EOS.comma(i.p)}</td><td class="n">${EOS.comma(EOS.num(i.q) * EOS.num(i.p))}</td></tr>`).join('')}</tbody>
        <tfoot>${EOS.num(x.dc) ? `<tr><td colspan="4">小計</td><td class="n">${EOS.comma(x.g)}</td></tr><tr><td colspan="4">折扣</td><td class="n">−${EOS.comma(x.dc)}</td></tr>` : ''}
          <tr class="tot"><td colspan="4">總計（新台幣）</td><td class="n">${nt$(x.r)}</td></tr></tfoot></table>
      <section class="ct-pay"><h2>付款方式</h2><table><tbody><tr><th>訂金</th><td>簽約時支付</td><td class="n">${nt$(x.dep)}</td></tr>
        <tr><th>尾款</th><td>${esc(x.bn)}</td><td class="n">${nt$(x.bal)}</td></tr></tbody></table></section>
      ${contract ? `<section class="ct-terms"><h2>合約條款</h2><ol>${arr(x.terms).map((t) => `<li>${esc(t)}</li>`).join('')}</ol></section>
      <section class="ct-sign"><div><h3>甲方（客戶）</h3>${sign ? `<p class="signed">${esc(sign.name)}<small>已於 ${esc(stampText(sign.at))} 線上確認${o.changed ? '（確認後內容有更新，需要重新確認）' : ''}</small></p>` : '<p class="line">簽名</p><p class="line">日期</p>'}</div>
        <div><h3>乙方</h3><p class="signed co">${esc(x.co)}</p><p class="line">經辦</p></div></section>`
    : `<p class="ct-foot">這份報價有效到 ${esc(dSlash(x.valid))}。確認方案後，我們會再傳合約給您，收到訂金就幫您保留檔期。</p>`}`;
  }

  /* ---------- 方案價目表（給客人看的網頁，系統裡也看得到預覽） ---------- */
  // o：{ ask:(item) => 網址 }
  // 有作品照片的方案：封面下面放幾張縮圖和「看作品集」，連結（data-folio）由頁面算好再填進去（要壓縮，是非同步的）
  function menuHtml(x, o = {}) {
    const items = Array.isArray(x.items) ? x.items : [];
    const price = (p, from) => (EOS.num(p) ? `<b>${nt$(p)}</b>${from ? '<small>起</small>' : ''}` : '<b class="ask-price">價格請洽詢</b>');
    const works = (it) => {
      const w = (Array.isArray(it.w) ? it.w : []).filter((p) => p && EOS.MENU_PHOTO.test(p.u || ''));
      if (!w.length) return '';
      const thumbs = w.filter((p) => p.u !== it.ph).slice(0, 4);
      const more = w.length - thumbs.length - (w.some((p) => p.u === it.ph) ? 1 : 0);
      return `<div class="mn-works">${thumbs.length ? `<div class="mn-thumbs">${thumbs.map((p, i) => `<a href="#m-${esc(it.id)}" data-folio="${esc(it.id)}" aria-label="看 ${esc(it.n)} 的作品集">
        <img src="${esc(p.u)}" alt="${esc(p.c)}" loading="lazy" referrerpolicy="no-referrer">${i === thumbs.length - 1 && more > 0 ? `<span>＋${more}</span>` : ''}</a>`).join('')}</div>` : ''}
        <a class="mn-folio" href="#m-${esc(it.id)}" data-folio="${esc(it.id)}">看作品集（${w.length} 張）</a></div>`;
    };
    const card = (it) => `<article class="mn-card" id="m-${esc(it.id)}">${it.ph ? `<img src="${esc(it.ph)}" alt="${esc(it.n)}" loading="lazy" referrerpolicy="no-referrer">` : ''}
      <div class="mn-body">${it.tag ? `<span class="mn-tag">${esc(it.tag)}</span>` : ''}<h2>${esc(it.n)}</h2>
      <p class="mn-sub">${[it.ty, it.dur, it.ppl].filter(Boolean).map(esc).join('・')}</p><p class="mn-price">${price(it.p, it.from)}</p>
      ${it.desc ? `<p class="mn-desc">${esc(it.desc)}</p>` : ''}
      ${it.inc && it.inc.length ? `<h3>方案包含</h3><ul class="mn-inc">${it.inc.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
      ${it.add && it.add.length ? `<h3>可以加購</h3><ul class="mn-add">${it.add.map((a) => `<li><span>${esc(a.n)}</span><em>${EOS.num(a.p) ? `＋${EOS.comma(a.p)}${a.from ? ' 起' : ''}` : '請洽詢'}</em></li>`).join('')}</ul>` : ''}
      ${works(it)}
      ${o.ask ?`<a class="mn-ask" href="${esc(o.ask(it))}" target="_blank" rel="noopener noreferrer">用 LINE 問這個方案</a>` : ''}</div></article>`;
    return `<header class="mn-head"><p class="co">${esc(x.co || '活動企劃')}</p><h1>${esc(x.title)}</h1>${x.intro ? `<p class="intro">${esc(x.intro)}</p>` : ''}</header>
      ${items.length ? `<div class="mn-grid">${items.map(card).join('')}</div>` : '<p class="mn-empty">方案整理中，歡迎直接跟我們聯絡。</p>'}
      <section class="mn-note"><h2>預約方式</h2><p>確認方案後簽約，支付訂金 ${nt$(x.dep)} 保留檔期；尾款${esc(x.bn)}。</p>${x.note ? `<p>${esc(x.note)}</p>` : ''}
        <p>${x.line ? `<a class="mn-ask" href="${esc(x.line)}" target="_blank" rel="noopener noreferrer">加 LINE 詢問</a>` : ''}${x.ph ? ` <a class="mn-tel" href="tel:${esc(String(x.ph).replace(/[^\d+]/g, ''))}">電話 ${esc(x.ph)}</a>` : ''}</p></section>
      <footer>價格更新於 ${esc(dSlash(x.at))}；實際內容與金額以報價單為準。</footer>`;
  }
  // 「用 LINE 問」：連到公司的 LINE 官方帳號（沒設定就不放按鈕）
  const menuAsk = (x) => x.line || '';
  // 方案的作品集（給 folio/ 頁面用）：照片依活動年月分區，最後附上這個方案，客人可以點愛心挑、用 LINE 告訴我們
  function menuFolio(x, it) {
    const groups = new Map();
    (Array.isArray(it.w) ? it.w : []).forEach((p) => {
      if (!p || !p.u) return;
      const g = str(p.g) || str(it.ty) || '作品';
      if (!groups.has(g)) groups.set(g, { name: g, items: [] });
      groups.get(g).items.push({ url: p.u, cap: p.c });
    });
    const inc = (Array.isArray(it.inc) ? it.inc : []).slice(0, 5).join('、');
    return folioData({
      co: x.co,
      title: `${str(it.n)} 作品集`,
      sub: [it.ty, it.dur].filter(Boolean).join('・'),
      intro: '這些是我們辦過的同類型活動，照片都經過客人同意公開。喜歡哪種風格，點 ♡ 告訴我們，幫您配成專屬方案。',
      phone: x.ph,
      note: x.note,
      sections: [...groups.values()],
      packs: [{ n: it.n, d: inc || it.desc, p: it.p }],
    }, { forLink: true, at: x.at });
  }
  // 「看作品集」的連結（base：folio/ 頁面的網址，例如 ../folio/）
  const menuFolioUrl = async (x, it, base) => `${base}#d=${await planEncode(menuFolio(x, it))}`;
  // 把頁面上「看作品集」的連結都填好（價目表網頁和系統裡的預覽共用）
  async function menuFolioLinks(box, x, base) {
    const items = Array.isArray(x.items) ? x.items : [];
    await Promise.all(items.filter((it) => Array.isArray(it.w) && it.w.length).map(async (it) => {
      const url = await menuFolioUrl(x, it, base);
      box.querySelectorAll(`[data-folio="${String(it.id).replace(/["\\]/g, '')}"]`).forEach((a) => { a.href = url; a.target = '_blank'; a.rel = 'noopener'; });
    }));
  }

  /* ---------- 回購提醒：傳給老客人的 LINE 訊息 ---------- */
  function repeatText(it, db) {
    const settings = (db && db.settings) || {};
    const c = by(db, 'clients', it.clientId) || {};
    const name = str(c.contact) || str(c.name);
    const co = str(settings.company) || '我們';
    const hi = `${name ? `${name} 您好` : '您好'}，我是${co}！`;
    const day = it.due ? md(it.due) : '';
    if (it.kind === 'baby') {
      if (it.suggest === '抓周') return `${hi}${it.who} ${day} 就要滿一歲了 🎉 抓周是很值得紀念的日子，如果想幫${it.who}辦抓周，我們可以幫您規劃佈置、流程和主持，也可以先幫您保留檔期。有興趣再跟我說喔！`;
      return `${hi}還記得之前幫${it.who}辦的${it.type}嗎？${it.who} ${day} 就要${it.age ? `滿 ${it.age} 歲` : '生日'}了 🎂 今年想辦生日派對的話，我們可以幫您規劃佈置和流程，也可以先幫您保留檔期，有需要再跟我說喔！`;
    }
    if (it.kind === 'yearly') return `${hi}謝謝您去年把${it.type}交給我們。今年的${it.type}有開始規劃了嗎？我們可以照去年的經驗幫您調整流程和預算，也可以先保留檔期，方便的時候再跟我說。`;
    return `${hi}謝謝您上次填滿意度問卷，您提到之後想辦${(it.want || []).join('、')}${it.when ? `（${it.when}）` : ''}，想跟您聊聊時間和想法。我們可以先幫您保留檔期，也可以先傳幾個方案給您參考 😊`;
  }

  Object.assign(EOS, {
    HANDOVER_PARTS, handoverText, lineShareUrl, CLIENT_STEPS, clientSteps, planData, planEncode, planDecode, planHtml,
    photoRef, photoSrc, LETTERS, FOLIO_MAX, folioData, folioNo, folioDecode, folioHtml, folioPickText, bookingText, freeText,
    contractHtml, menuHtml, menuAsk, menuFolio, menuFolioUrl, menuFolioLinks, repeatText, stampText,
  });
}(typeof globalThis !== 'undefined' ? globalThis : this));
