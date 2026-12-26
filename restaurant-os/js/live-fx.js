/* 互動質感：只動畫面，不動資料，也不改 live-app.js 的流程。
   1. 換頁淡入：切到另一頁時，內容一區一區淡入（只改透明度，不移動位置，點擊和測試不會等）。
   2. 數字變動提示：同一頁按了動作之後，有變的數字閃一下，旁邊標出變多少。
   3. 懸停預覽：滑鼠停在點得開的數字上一下下，先看到這個數字怎麼來的第一行；點下去看完整說明。
   會照「減少動態效果」的系統設定關掉動畫；預覽只在有滑鼠的裝置出現。 */
(function () {
  const OS = window.OS;
  const L = OS.live;
  const main = document.querySelector('main');
  if (!main) return;
  const calm = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const esc = (s) => OS.esc(s);
  const WHY = '[data-act=why],[data-act=hqWhy]';

  // 一個數字的說明：門市用 live-why.js，總部用 C.why
  const explain = (el) => {
    const d = el.dataset;
    try {
      if (d.act === 'hqWhy') { const h = OS.lH; return h ? L.chain.why(h.meta, h.dash, d.k, d.id, h) : null; }
      return OS.lS && OS.lD ? L.why(OS.lS, OS.lD, d.k, d.a) : null;
    } catch (e) { return null; }
  };
  const keyOf = (el) => `${el.dataset.act}|${el.dataset.k}|${el.dataset.a != null ? el.dataset.a : el.dataset.id}`;

  /* ---------- 1. 換頁淡入、2. 數字變動提示 ---------- */
  let page = location.hash;
  let fresh = true; // 下一次畫面更新是換頁（或剛登入）
  let last = new Map(); // 上一次畫面上的大數字：key → 文字
  window.addEventListener('hashchange', () => { if (location.hash !== page) fresh = true; page = location.hash; });
  const big = () => {
    const m = new Map();
    main.querySelectorAll('.kpi[data-act=why], .kpi[data-act=hqWhy]').forEach((el) => {
      const v = el.querySelector('.v');
      if (v) m.set(keyOf(el), { el, text: v.textContent.trim() });
    });
    return m;
  };
  const num = (t) => { const x = String(t).replace(/[^\d.−-]/g, '').replace('−', '-'); return x && !Number.isNaN(+x) ? +x : null; };
  let who = '';
  const whoNow = () => { const D = OS.lD; const h = OS.lH; return D && D.me ? `s:${OS.lS && OS.lS.store ? OS.lS.store.name : ''}:${D.me.id}` : h && h.me ? `h:${h.me.id}` : h ? 'h' : ''; };
  const after = () => {
    const now = big();
    const w = whoNow();
    if (w !== who) { who = w; fresh = true; } // 換人、換店：當成換頁，不比較數字
    if (fresh) {
      fresh = false;
      if (!calm()) {
        main.classList.remove('pg-in');
        void main.offsetWidth; // 重新開始淡入
        main.classList.add('pg-in');
      }
    } else if (!calm()) {
      now.forEach((x, k) => {
        const old = last.get(k);
        if (!old || old.text === x.text) return;
        x.el.classList.add('chg');
        const a = num(old.text);
        const b = num(x.text);
        if (a != null && b != null && a !== b && /\d/.test(x.text)) {
          const unit = (x.text.match(/[^\d.,\s−-]+$/) || [''])[0];
          const money = /NT\$/.test(x.text);
          const dlt = b - a;
          const t = money ? OS.money(Math.abs(dlt)) : `${Math.round(Math.abs(dlt) * 10) / 10}${unit ? ` ${unit.trim()}` : ''}`;
          // 只是視覺提示（CSS ::after 顯示，不進文字、不進讀屏）；數字本身已經更新
          const v = x.el.querySelector('.v');
          v.dataset.dlt = `${dlt > 0 ? '+' : '−'}${t}`;
        }
      });
    }
    last = now;
  };
  new MutationObserver((list) => { if (list.some((r) => r.type === 'childList')) after(); }).observe(main, { childList: true });

  /* ---------- 3. 懸停預覽 ---------- */
  const fine = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  if (!fine) return;
  const peek = document.createElement('div');
  peek.className = 'peek';
  peek.setAttribute('aria-hidden', 'true'); // 鍵盤和讀屏直接按下去看完整說明
  peek.hidden = true;
  document.body.appendChild(peek);
  let timer = 0;
  let cur = null;
  const hide = () => { clearTimeout(timer); timer = 0; cur = null; peek.hidden = true; peek.classList.remove('on'); };
  const show = (el) => {
    const modal = document.getElementById('modal');
    if (modal && !modal.hidden) return;
    const n = explain(el);
    if (!n || !document.contains(el)) return;
    peek.innerHTML = `<small>${esc(n.title)}</small><b>${esc(n.value || '')}</b>${n.calc && n.calc[0] ? `<span>${esc(n.calc[0])}</span>` : ''}<em>點一下看怎麼算、為什麼 ›</em>`;
    peek.hidden = false;
    const r = el.getBoundingClientRect();
    const w = Math.min(300, window.innerWidth - 16);
    peek.style.width = `${w}px`;
    const left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2));
    const ph = peek.offsetHeight;
    const top = r.top - ph - 8 >= 8 ? r.top - ph - 8 : r.bottom + 8;
    peek.style.left = `${left}px`;
    peek.style.top = `${top}px`;
    requestAnimationFrame(() => peek.classList.add('on'));
  };
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType && e.pointerType !== 'mouse') return;
    const el = e.target.closest && e.target.closest(WHY);
    if (el === cur) return;
    hide();
    if (!el || el.closest('#modal')) return; // 對話框裡面的連結已經有標題，不用再預覽
    cur = el;
    timer = setTimeout(() => show(el), 450);
  });
  document.addEventListener('pointerout', (e) => { if (cur && (!e.relatedTarget || !cur.contains(e.relatedTarget))) hide(); });
  ['pointerdown', 'keydown', 'scroll', 'hashchange'].forEach((t) => window.addEventListener(t, hide, { passive: true, capture: true }));
})();
