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
    if (o.photos && o.photos.length) data.pt = o.photos.filter((p) => httpsUrl(p.url)).slice(0, 12).map((p) => ({ u: p.url, c: str(p.cap).slice(0, 60) }));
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
  async function planDecode(token) {
    const s = String(token || '').replace(/^#?d=/, '');
    if (!/^[zj][A-Za-z0-9_-]{10,}$/.test(s)) throw new Error('這個連結不完整，請跟我們要一次新的連結');
    let bytes = unb64url(s.slice(1));
    if (s[0] === 'z') {
      if (typeof DecompressionStream !== 'function') throw new Error('這個瀏覽器太舊了，請用手機內建瀏覽器或 Chrome 打開');
      bytes = await pipe(bytes, DecompressionStream, 'deflate');
    }
    const data = JSON.parse(new TextDecoder().decode(bytes));
    if (!data || data.v !== 1) throw new Error('這個連結的格式看不懂，請跟我們要一次新的連結');
    return data;
  }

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
    const pt = arr(x.pt).filter((p) => httpsUrl(p.u));
    if (pt.length) out.push(sec('風格參考', `<div class="photos">${pt.map((p) => `<figure><img src="${esc(p.u)}" alt="${esc(p.c)}" loading="lazy" referrerpolicy="no-referrer">${p.c ? `<figcaption>${esc(p.c)}</figcaption>` : ''}</figure>`).join('')}</div>`));
    out.push(sec('聯絡我們', `${x.note ? `<p class="note">${esc(x.note)}</p>` : ''}<p>${x.pm ? `負責企劃：${esc(x.pm)}` : ''}${x.ph ? `<br>電話：<a href="tel:${esc(String(x.ph).replace(/[^\d+]/g, ''))}">${esc(x.ph)}</a>` : ''}</p>`));
    out.push(`<footer>${okDate(x.at) ? `這份方案在 ${esc(x.at.replace(/-/g, '/'))} 整理；` : ''}內容如有調整，以我們最新通知為準。</footer>`);
    return out.join('');
  }

  Object.assign(EOS, {
    HANDOVER_PARTS, handoverText, lineShareUrl, CLIENT_STEPS, clientSteps, planData, planEncode, planDecode, planHtml,
  });
}(typeof globalThis !== 'undefined' ? globalThis : this));
