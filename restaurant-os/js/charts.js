/* 圖表：SVG 依實際寬高繪製，ResizeObserver 重畫；每個圖都有滑鼠提示。 */
(function () {
  const OS = window.OS;
  const C = (OS.charts = {});
  const NS = 'http://www.w3.org/2000/svg';
  let D = null;
  const ro = new ResizeObserver((entries) => entries.forEach((en) => { if (en.target.drawFn) en.target.drawFn(); }));

  C.mount = function mount(root, d) {
    D = d;
    ro.disconnect();
    root.querySelectorAll('.fig[data-c]').forEach((fig) => {
      const svg = fig.querySelector('svg');
      fig.drawFn = () => { if (fig.clientWidth) C[fig.dataset.c](svg, fig.clientWidth, fig.clientHeight, fig.dataset); };
      ro.observe(fig);
    });
  };

  // ---------- tooltip ----------
  const tip = () => document.getElementById('tip');
  C.tip = function show(ev, title, rows) {
    const t = tip();
    t.replaceChildren();
    const h = document.createElement('div');
    h.textContent = title;
    t.append(h);
    rows.forEach((r) => {
      const d = document.createElement('div');
      if (r.c) { const k = document.createElement('span'); k.style.cssText = `display:inline-block;width:12px;height:3px;border-radius:2px;background:${r.c};margin-right:6px;vertical-align:3px`; d.append(k); }
      const b = document.createElement('b');
      b.textContent = r.v;
      d.append(b, ` ${r.l || ''}`);
      t.append(d);
    });
    t.hidden = false;
    const x = Math.min(window.innerWidth - t.offsetWidth - 8, ev.clientX + 14);
    const y = Math.min(window.innerHeight - t.offsetHeight - 8, ev.clientY + 14);
    t.style.left = `${Math.max(8, x)}px`;
    t.style.top = `${Math.max(8, y)}px`;
  };
  C.hide = () => { tip().hidden = true; };
  function hover(el, fn) {
    el.addEventListener('pointermove', fn);
    el.addEventListener('pointerleave', C.hide);
    el.addEventListener('focus', (e) => { const r = el.getBoundingClientRect(); fn({ clientX: r.left + r.width / 2, clientY: r.top + 10 }); });
    el.addEventListener('blur', C.hide);
  }

  // ---------- helpers ----------
  function el(name, attrs, text) {
    const n = document.createElementNS(NS, name);
    Object.entries(attrs || {}).forEach(([k, v]) => n.setAttribute(k, v));
    if (text != null) n.textContent = text;
    return n;
  }
  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim() || '#999';
  function barPath(x, y, w, h, r) {
    if (h <= 0) return '';
    const rr = Math.min(r, h, w / 2);
    return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
  }
  function nice(max) {
    const raw = max / 4;
    const p = 10 ** Math.floor(Math.log10(raw || 1));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw) || p * 10;
    return { step, top: Math.ceil(max / step) * step || step };
  }
  const wan = (n) => (n >= 10000 ? `${(n / 10000).toFixed(n >= 100000 ? 0 : 1)}萬` : `${Math.round(n)}`);

  // ---------- 今日營運線：預估 vs 實際單量＋人力需求/排班 ----------
  C.day = function day(svg, W, H) {
    svg.replaceChildren();
    const narrow = W < 520;
    const L = 44;
    const R = 6;
    const T = 26;
    const B = 72;
    const ph = H - T - B;
    const bw = (W - L - R) / D.hours.length;
    const max = Math.max(...D.hours.map((x) => Math.max(x.f, x.orders)));
    const { step, top } = nice(max);
    const y = (v) => T + ph - (v / top) * ph;
    for (let v = 0; v <= top; v += step) {
      svg.append(el('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: 'var(--line)', 'stroke-width': 1 }));
      svg.append(el('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end', class: 'num' }, v));
    }
    svg.append(el('text', { x: L - 8, y: 12, 'text-anchor': 'end' }, '單'));
    const rowY1 = T + ph + 40;
    const rowY2 = T + ph + 62;
    svg.append(el('text', { x: L - 8, y: rowY1, 'text-anchor': 'end' }, '需要'));
    svg.append(el('text', { x: L - 8, y: rowY2, 'text-anchor': 'end' }, '排班'));
    D.hours.forEach((x, i) => {
      const x0 = L + i * bw;
      const fw = bw * 0.66;
      svg.append(el('path', { d: barPath(x0 + (bw - fw) / 2, y(x.f), fw, y(0) - y(x.f), 4), fill: 'var(--fc)' }));
      if (x.past || x.cur) {
        const aw = bw * 0.36;
        svg.append(el('path', { d: barPath(x0 + (bw - aw) / 2, y(x.orders), aw, y(0) - y(x.orders), 4), fill: 'var(--s1)' }));
        if (!narrow && x.orders) svg.append(el('text', { x: x.cur ? x0 + (bw - aw) / 2 - 4 : x0 + bw / 2, y: x.cur ? y(x.orders) + 14 : y(Math.max(x.orders, x.f)) - 6, 'text-anchor': x.cur ? 'end' : 'middle', class: 'num lab', fill: 'var(--ink)' }, x.orders));
      }
      if (!narrow || i % 2 === 0) svg.append(el('text', { x: x0 + bw / 2, y: T + ph + 18, 'text-anchor': 'middle', class: 'num' }, narrow ? x.h : `${x.h}:00`));
      if (x.short) svg.append(el('rect', { x: x0 + 2, y: rowY2 - 16, width: bw - 4, height: 22, rx: 5, fill: 'var(--redbg)' }));
      svg.append(el('text', { x: x0 + bw / 2, y: rowY1, 'text-anchor': 'middle', class: 'num', fill: 'var(--ink)' }, x.need));
      svg.append(el('text', { x: x0 + bw / 2, y: rowY2, 'text-anchor': 'middle', class: 'num', fill: x.short ? 'var(--red)' : 'var(--ink)', 'font-weight': x.short ? 700 : 400 }, x.sched));
      const hit = el('rect', { x: x0, y: 0, width: bw, height: H, fill: 'transparent', tabindex: 0, 'aria-label': `${x.h} 點` });
      hover(hit, (ev) => C.tip(ev, `${x.h}:00–${x.h + 1}:00`, [
        { v: `${x.f} 單`, l: '預估', c: css('--fc') },
        { v: x.past || x.cur ? `${x.orders} 單` : '—', l: '實際', c: css('--s1') },
        { v: `${x.need} / ${x.sched} 人`, l: x.short ? `需要／排班（缺 ${x.short}）` : '需要／排班' },
        { v: x.orders ? `${Math.round(x.wait)} 分` : '—', l: '平均出餐' },
      ]));
      svg.append(hit);
    });
    if (D.now >= OS.OPEN && D.now <= OS.CLOSE) {
      const nx = L + ((D.now - OS.OPEN) / 60) * bw;
      svg.append(el('line', { x1: nx, x2: nx, y1: T - 6, y2: T + ph, stroke: 'var(--ink)', 'stroke-width': 1.5, 'stroke-dasharray': '4 3' }));
      svg.append(el('text', { x: nx > W - 80 ? nx - 6 : nx + 6, y: T - 10, 'text-anchor': nx > W - 80 ? 'end' : 'start', class: 'num lab', fill: 'var(--ink)' }, `現在 ${OS.hm(D.now)}`));
    }
  };

  // ---------- 折線（多序列、同一個軸） ----------
  function lines(svg, W, H, labels, series, fmt) {
    svg.replaceChildren();
    const narrow = W < 520;
    const L = 52;
    const R = narrow ? 12 : 64;
    const T = 14;
    const B = 28;
    const ph = H - T - B;
    const all = series.flatMap((s) => s.values);
    const lo = Math.min(0, ...all);
    const { step, top } = nice(Math.max(...all));
    const y = (v) => T + ph - ((v - lo) / (top - lo)) * ph;
    const x = (i) => L + (i * (W - L - R)) / (labels.length - 1);
    for (let v = lo; v <= top; v += step) {
      svg.append(el('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: 'var(--line)' }));
      svg.append(el('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end', class: 'num' }, fmt(v)));
    }
    labels.forEach((lb, i) => { if (!narrow || (labels.length - 1 - i) % 2 === 0) svg.append(el('text', { x: x(i), y: H - 8, 'text-anchor': 'middle', class: 'num' }, lb)); });
    const cross = el('line', { y1: T, y2: T + ph, stroke: 'var(--mute)', 'stroke-width': 1, visibility: 'hidden' });
    svg.append(cross);
    series.forEach((s) => {
      const pts = s.values.map((v, i) => `${x(i)},${y(v)}`);
      const solidN = s.estLast ? s.values.length - 1 : s.values.length;
      svg.append(el('polyline', { points: pts.slice(0, solidN).join(' '), fill: 'none', stroke: s.c, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
      if (s.estLast) svg.append(el('polyline', { points: pts.slice(-2).join(' '), fill: 'none', stroke: s.c, 'stroke-width': 2, 'stroke-dasharray': '4 4' }));
      const li = s.values.length - 1;
      svg.append(el('circle', { cx: x(li), cy: y(s.values[li]), r: 4, fill: s.c, stroke: 'var(--bg)', 'stroke-width': 2 }));
      if (!narrow) svg.append(el('text', { x: x(li) + 8, y: y(s.values[li]) + 4, class: 'lab', fill: 'var(--ink)' }, s.name));
    });
    const hit = el('rect', { x: L, y: 0, width: W - L - R, height: H, fill: 'transparent', tabindex: 0, 'aria-label': '移動查看各點數值' });
    hover(hit, (ev) => {
      const r = svg.getBoundingClientRect();
      const i = Math.max(0, Math.min(labels.length - 1, Math.round(((ev.clientX - r.left - L) / (W - L - R)) * (labels.length - 1))));
      cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible');
      C.tip(ev, labels[i] + (series[0].estLast && i === labels.length - 1 ? '（本月預估）' : ''), series.map((s) => ({ v: fmt(s.values[i], true), l: s.name, c: s.c })));
    });
    hit.addEventListener('pointerleave', () => cross.setAttribute('visibility', 'hidden'));
    svg.append(hit);
  }

  C.months = function months(svg, W, H) {
    const m = D.months;
    lines(svg, W, H, m.map((x) => x.label), [
      { name: '營收', c: css('--s1'), values: m.map((x) => x.rev), estLast: true },
      { name: '毛利', c: css('--s2'), values: m.map((x) => x.gross), estLast: true },
      { name: '淨利', c: css('--s3'), values: m.map((x) => x.net), estLast: true },
    ], (v, full) => (full ? OS.money(v) : wan(v)));
  };

  C.heat = function heat(svg, W, H) {
    const t = OS.SEED.trends;
    lines(svg, W, H, t.weeks, t.heat.map((s, i) => ({ name: s.name, c: css(`--s${i + 1}`), values: s.values })), (v) => `${Math.round(v)}`);
  };

  // ---------- 近 7 日營收 ----------
  C.week = function week(svg, W, H) {
    svg.replaceChildren();
    const L = 46;
    const T = 22;
    const B = 28;
    const ph = H - T - B;
    const w = D.week;
    const bw = (W - L - 4) / w.length;
    const { step, top } = nice(Math.max(...w.map((x) => x.rev), D.target));
    const y = (v) => T + ph - (v / top) * ph;
    for (let v = 0; v <= top; v += step) {
      svg.append(el('line', { x1: L, x2: W, y1: y(v), y2: y(v), stroke: 'var(--line)' }));
      svg.append(el('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end', class: 'num' }, wan(v)));
    }
    svg.append(el('line', { x1: L, x2: W, y1: y(D.target), y2: y(D.target), stroke: 'var(--ink)', 'stroke-dasharray': '5 4', 'stroke-width': 1.2 }));
    svg.append(el('text', { x: W - 4, y: y(D.target) - 6, 'text-anchor': 'end', class: 'lab', fill: 'var(--ink)' }, `日目標 ${wan(D.target)}`));
    w.forEach((d, i) => {
      const x0 = L + i * bw;
      const ww = Math.min(44, bw * 0.6);
      svg.append(el('path', { d: barPath(x0 + (bw - ww) / 2, y(d.rev), ww, y(0) - y(d.rev), 4), fill: d.today ? 'var(--s1)' : 'var(--fc)' }));
      if (W >= 420) svg.append(el('text', { x: x0 + bw / 2, y: y(d.rev) - 6, 'text-anchor': 'middle', class: 'num lab', fill: 'var(--ink)' }, wan(d.rev)));
      svg.append(el('text', { x: x0 + bw / 2, y: H - 8, 'text-anchor': 'middle', class: 'num', fill: d.today ? 'var(--red)' : 'var(--mute)' }, d.label));
      const hit = el('rect', { x: x0, y: 0, width: bw, height: H, fill: 'transparent', tabindex: 0, 'aria-label': d.label });
      hover(hit, (ev) => C.tip(ev, `${d.label}（週${OS.WEEK[d.dow]}）${d.today ? `至 ${OS.hm(D.now)}` : ''}`, [{ v: OS.money(d.rev), l: '營收' }, { v: OS.pct(d.rev / D.target), l: '達成' }]));
      svg.append(hit);
    });
  };
})();
