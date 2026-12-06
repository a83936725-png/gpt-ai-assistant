/* Google 評論 → 客服同事：抓進來、自動指派、公關風險分析、回覆草稿、一鍵轉成客訴。
   - 來源：正式版由伺服器用 Google Places API 抓（POST /reviews/sync，金鑰只放在伺服器的環境變數）；
     試用版是虛構的評論，照時間一則一則「同步」進來。
   - 每則評論交給一位客服同事（設定裡勾選、排第一個的是第一順位），有期限：高風險 2 小時、中 24 小時、低 72 小時內回覆。
   - 公關風險：星等＋內容的關鍵字（吃壞肚子、衛生、受傷、要爆料…）＋同一類近 30 天重複＋拖太久沒回，每一項加幾分、為什麼，都列出來。
   - 高風險：立刻通知店長和老闆；客服同事寫好的回覆要店長確認才算回覆。
   限制（寫在畫面上）：Places API 每次最多給 5 則「最相關」的評論，沒有店家回覆的狀態；
   要直接從系統回覆到 Google，需要 Google 商家檔案（Business Profile）API 授權，現在是複製回覆到 Google 貼上。 */
(function (root) {
  const OS = root.OS;
  const L = OS.live;
  const sum = (a, f) => a.reduce((n, x) => n + (f ? f(x) : x), 0);
  const plain = (x, max) => Array.from(String(x == null ? '' : x).replace(/[\u0000-\u0008\u000b-\u001f\u007f<>]/g, ' ').trim()).slice(0, max || 40).join('');
  const no = (m) => { throw new L.Oops(m); };
  const cut = (x, n) => L.cmpCut(x, n);

  L.REV_ST = { new: '待回覆', doing: '處理中', check: '待店長確認', replied: '已回覆', skip: '不需回覆', old: '舊評論' };
  L.REV_LVL = { high: '高', mid: '中', low: '低' };
  L.REV_DUE = { high: 2 * 60, mid: 24 * 60, low: 72 * 60 };
  const OPEN = ['new', 'doing', 'check'];
  L.revOpen = (x) => OPEN.includes(x.st);

  /* ---------- 公關風險：關鍵字分組 ---------- */
  // sev：嚴重（健康、衛生、受傷）→ 3 星以下直接算高風險；cat：一鍵轉成客訴時預設的類別
  L.REV_KW = [
    { k: 'health', name: '吃了不舒服', pts: 40, sev: 1, cat: 'food', w: ['拉肚子', '腹瀉', '食物中毒', '中毒', '嘔吐', '吐了', '上吐下瀉', '肚子痛', '胃痛', '不舒服', '送醫', '急診'] },
    { k: 'injury', name: '受傷', pts: 35, sev: 1, cat: 'other', w: ['燙傷', '燙到', '割傷', '受傷', '跌倒', '滑倒', '過敏'] },
    { k: 'hygiene', name: '衛生', pts: 30, sev: 1, cat: 'clean', w: ['蟑螂', '老鼠', '蒼蠅', '有蟲', '蟲', '頭髮', '異物', '發霉', '酸掉', '臭掉', '壞掉', '不新鮮', '過期', '沒熟', '很髒', '好髒', '髒', /衛生(?!紙)/] },
    { k: 'spread', name: '要擴散', pts: 25, cat: '', w: ['大家小心', '避雷', '不要來', '別來', '千萬不要', '黑名單', '社團', '爆料', '公社', 'Dcard', 'PTT', '臉書', '媒體', '記者', '衛生局', '消保', '檢舉', '提告', '律師'] },
    { k: 'attitude', name: '服務態度', pts: 15, cat: 'service', w: ['態度', '口氣', '不耐煩', '很兇', '好兇', '罵', '白眼', '沒人理', '不理人', '愛理不理', '滑手機', '歧視'] },
    { k: 'money', name: '帳務', pts: 12, cat: 'bill', w: ['多收', '收錯', '算錯', '找錯', '退錢', '退款', '亂收', '詐騙', '坑錢'] },
    { k: 'order', name: '送錯／漏餐', pts: 8, cat: 'order', w: ['送錯', '上錯', '漏了', '漏掉', '少了', '少一', '沒送'] },
    { k: 'slow', name: '等太久', pts: 6, cat: 'slow', w: ['等很久', '等好久', '等了', '太慢', '好慢', '很慢', '催了'] },
    { k: 'taste', name: '口味', pts: 4, cat: 'food', w: ['太鹹', '太淡', '難吃', '不好吃', '冷掉', '沒味道', '太油', '糊掉', '太軟', '不熱'] },
    { k: 'deliv', name: '外送', pts: 4, cat: 'deliv', w: ['外送', '灑出', '漏湯', '包裝'] },
  ];
  const NEG = /沒有|沒|不會|無|未|不是/;
  // 找出每一組命中的字；前面 3 個字有「沒、沒有、不會、無」就不算（例如「沒有蟑螂」）
  function hits(text) {
    const s = String(text || '');
    const out = [];
    L.REV_KW.forEach((g) => {
      const found = [];
      g.w.forEach((w) => {
        const re = w instanceof RegExp ? new RegExp(w.source, 'gi') : new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
        let m = re.exec(s);
        while (m) {
          const before = s.slice(Math.max(0, m.index - 3), m.index);
          if (!NEG.test(before) && !found.includes(m[0])) found.push(m[0]);
          m = re.exec(s);
        }
      });
      // 「有蟲」和「蟲」這種重疊的只留長的
      const uniq = found.filter((f) => !found.some((o) => o !== f && o.includes(f)));
      if (uniq.length) out.push({ ...g, found: uniq });
    });
    return out;
  }
  L.revHits = hits;

  const nameHit = (st, text) => {
    const s = String(text || '');
    return L.active(st).filter((p) => p.role !== 'owner').find((p) => {
      const n = Array.from(p.name);
      return (n.length >= 2 && s.includes(p.name)) || (n.length >= 3 && s.includes(n.slice(-2).join('')));
    }) || null;
  };
  const STAR_PTS = { 1: 30, 2: 18, 3: 6, 4: 0, 5: -10 };
  // 同一類近 30 天重複：客訴（同一個客訴類別）＋其他 3 星以下的評論（同一組關鍵字）。
  // 在同步進來的那一刻算好存在評論上（x.rep）：員工看不到全部的客訴，大家看到的分數才會一樣
  function repeatOf(x, st, H) {
    const main = (H || hits(x.text)).find((g) => g.cat) || null;
    if (!main || x.stars > 3) return null;
    const since = L.addDays(x.date, -30);
    const nC = (st.cmp || []).filter((c) => c.date >= since && c.date <= x.date && c.cat === main.cat && c.rv !== x.id).length;
    const nR = ((st.revs && st.revs.list) || []).filter((y) => y.id !== x.id && y.stars <= 3 && y.date >= since && y.date <= x.date && hits(y.text).some((g) => g.k === main.k)).length;
    return nC + nR >= 2 ? { cat: main.cat, nC, nR } : null;
  }

  // 一則評論的公關風險：分數 0–100、高中低、每一項加幾分和為什麼、建議做法、轉客訴的預設類別
  L.revRisk = function revRisk(x, st, nowA) {
    const R = [];
    const add = (k, pts, text) => R.push({ k, pts, text });
    add('stars', STAR_PTS[x.stars] || 0, `${x.stars} 星${x.stars <= 2 ? '：低分評論會直接拉低店家評分' : x.stars === 3 ? '：普通，內容有抱怨的話要回' : '：好評'}`);
    const H = hits(x.text);
    H.forEach((g) => add(g.k, g.pts, `提到「${g.found.slice(0, 3).join('、')}」（${g.name}）`));
    const len = Array.from(String(x.text || '')).length;
    if (len >= 120) add('long', 5, `寫了 ${len} 個字：寫得長的評論，看的人比較會讀完`);
    const ex = (String(x.text || '').match(/[!！]/g) || []).length;
    if (ex >= 3) add('excl', 4, `${ex} 個驚嘆號：情緒很強`);
    const who = nameHit(st, x.text);
    if (who) add('name', 6, `點名同事（${who.name}）：要先和同事了解狀況`);
    // 同一類近 30 天重複：客訴（同一個客訴類別）＋其他 3 星以下的評論（同一組關鍵字）
    const main = H.find((g) => g.cat) || null;
    const rp = x.rep !== undefined ? x.rep : repeatOf(x, st, H);
    if (rp) add('repeat', 10, `近 30 天同一類（${L.CMP_CAT[rp.cat]}）已經有 ${rp.nC ? `${rp.nC} 件客訴` : ''}${rp.nC && rp.nR ? '、' : ''}${rp.nR ? `${rp.nR} 則負評` : ''}：重複出現的問題比較容易被放大`);
    if (L.revOpen(x) && x.stars <= 3 && x.at && nowA != null) {
      const waited = nowA - L.absMin(x.at.date, x.at.t);
      if (waited > 24 * 60) add('late', 10, `抓進來已經 ${Math.round(waited / 60)} 小時還沒回：其他人會看到這則負評沒人處理`);
    }
    const score = Math.max(0, Math.min(100, sum(R, (r) => r.pts)));
    const sev = H.some((g) => g.sev);
    const negG = H.some((g) => g.k !== 'deliv');
    const lvl = score >= 60 || (sev && x.stars <= 3) ? 'high' : score >= 30 || x.stars <= 2 || (x.stars === 3 && negG) ? 'mid' : 'low';
    const acts = [];
    if (lvl === 'high') {
      acts.push('2 小時內公開回覆：先道歉、說明已經在查，不在留言裡爭論，也不要請客人刪評論');
      acts.push('客服同事寫好回覆，店長確認後才回；老闆也會收到通知');
    }
    if (H.some((g) => g.k === 'health')) acts.push('查當天同一批食材和製作紀錄，必要時先暫停供應那道菜，保留監視器和出餐紀錄');
    if (H.some((g) => g.k === 'hygiene')) acts.push('立刻檢查並清潔被提到的地方，拍照留存；檢討清潔和病媒防治的紀錄');
    if (H.some((g) => g.k === 'injury')) acts.push('請客人私訊或來電，了解受傷的情況並協助後續');
    if (H.some((g) => g.k === 'spread')) acts.push('客人提到要擴散或檢舉：對外說法統一由老闆或店長決定，同事不要自己私下回應');
    if (who) acts.push(`先和 ${who.name} 了解當時的情況，再回覆`);
    if (H.some((g) => g.k === 'money')) acts.push('請客人私訊提供時間和金額，核對 POS 後退款');
    if (lvl === 'mid') acts.push('24 小時內回覆：謝謝客人、說明改善的做法；有具體的事件就一鍵轉成客訴追蹤');
    if (lvl === 'low') acts.push(x.stars >= 4 ? '72 小時內回覆感謝；客人提到的優點可以寫進回覆' : '72 小時內回覆');
    const cat = main ? main.cat : x.stars <= 3 ? 'other' : '';
    return { score, lvl, reasons: R, groups: H.map((g) => g.k), hits: H, cat, acts, sev };
  };

  /* ---------- 回覆草稿：照內容組合；不寫顧客個資，健康和衛生的不承認也不否認，請客人私下聯絡 ---------- */
  const DRAFT = {
    health: '得知您用餐後身體不舒服，我們非常擔心。我們已經立即檢查當天的食材和製作流程，也想進一步了解您的狀況，麻煩您透過私訊或來電與我們聯繫。祝您早日康復。',
    injury: '得知您在店裡發生意外，我們非常抱歉，想了解您的狀況並協助後續，麻煩您透過私訊或來電與我們聯繫。',
    hygiene: '您提到的衛生問題我們非常重視，已經立即全面檢查和清潔，並檢討每天的清潔流程。',
    attitude: '關於同仁的應對，我們非常重視，已經和當班的同仁了解狀況，也會加強服務的訓練。',
    money: '帳務有誤是我們的疏失，麻煩您透過私訊告訴我們消費的時間，我們核對後會立即為您處理。',
    order: '餐點送錯或漏送是我們的疏失，我們已經在出餐前加上對單的步驟。',
    slow: '尖峰時段讓您久等了，是我們的安排不夠好，已經調整尖峰的人力和出餐順序。',
    taste: '關於餐點的味道，我們已經請廚房依照標準重新確認調味。',
    deliv: '外送的餐點狀況不好，我們會改善包裝和出餐的流程。',
  };
  const ORDER = ['health', 'injury', 'hygiene', 'attitude', 'money', 'order', 'slow', 'taste', 'deliv'];
  const POS = [['好吃', '餐點'], ['好喝', '湯頭'], ['湯頭', '湯頭'], ['牛肉', '牛肉麵'], ['親切', '服務'], ['熱情', '服務'], ['乾淨', '環境'], ['很快', '出餐速度'], ['份量', '份量'], ['水餃', '水餃'], ['CP', '價格']];
  L.revDraft = function revDraft(x, st, rk) {
    const r = rk || L.revRisk(x, st, null);
    const hi = x.author && x.author !== 'Google 使用者' ? `${x.author} 您好，` : '您好，';
    const sign = `${(st.store && st.store.name) || '本店'} 敬上`;
    if (x.stars >= 4 && !r.groups.some((g) => g !== 'deliv')) {
      const liked = POS.filter(([w]) => String(x.text || '').includes(w)).map(([, n]) => n).filter((n, i, a) => a.indexOf(n) === i).slice(0, 2);
      return `${hi}謝謝您的${x.stars === 5 ? '五星' : ''}好評！${liked.length ? `很高興您喜歡我們的${liked.join('和')}，` : ''}我們會繼續保持，期待再次為您服務。\n${sign}`;
    }
    const parts = ORDER.filter((k) => r.groups.includes(k)).map((k) => DRAFT[k]);
    const priv = r.groups.some((k) => ['health', 'injury', 'money'].includes(k));
    return `${hi}謝謝您花時間留下評論，也很抱歉這次讓您有不好的體驗。${parts.join('')}${parts.length ? '' : '我們會把您的意見帶回店裡檢討改進。'}${priv ? '' : '如果方便，也歡迎私訊告訴我們更多細節。'}希望有機會再為您服務。\n${sign}`;
  };

  /* ---------- 小工具 ---------- */
  const revsOf = (st) => {
    st.revs = st.revs || { cfg: { place: '', cs: [] }, list: [], meta: null, sync: null };
    st.revs.cfg = st.revs.cfg || { place: '', cs: [] };
    st.revs.list = st.revs.list || [];
    return st.revs;
  };
  L.revsOf = revsOf;
  const EMPTY = { cfg: { place: '', cs: [] }, list: [], meta: null, sync: null };
  L.revsView = (st) => st.revs || EMPTY;
  const isCs = (st, id) => ((st.revs && st.revs.cfg && st.revs.cfg.cs) || []).includes(id);
  L.revIsCs = isCs;
  const nameOf = (st, id) => (L.staffOf(st, id) || { name: '（已離職）' }).name;
  const revOf = (st, id) => revsOf(st).list.find((x) => x.id === id) || no('找不到這則評論');
  const csList = (st) => revsOf(st).cfg.cs.map((id) => L.staffOf(st, id)).filter((s) => s && s.active);
  const onDuty = (st, now, id) => st.att.some((a) => a.sid === id && a.date === now.date && a.out == null);
  const mgrOf = (st) => (L.active(st).find((s) => s.role === 'manager') || L.active(st).find((s) => s.role === 'owner')).id;
  // 指派：高風險交給第一順位（在班的優先）；其他的交給手上待回覆最少 → 這 30 天分到最少 → 在班的；沒設定客服同事就交給店長
  function pickCs(st, now, lvl) {
    const cs = csList(st);
    if (!cs.length) return mgrOf(st);
    if (lvl === 'high') return (cs.find((s) => onDuty(st, now, s.id)) || cs[0]).id;
    const since = L.addDays(now.date, -30);
    const list = revsOf(st).list;
    return cs.map((s, i) => ({ id: s.id, i, d: onDuty(st, now, s.id) ? 0 : 1, n: list.filter((x) => x.to === s.id && L.revOpen(x)).length, m: list.filter((x) => x.to === s.id && x.at && x.at.date >= since).length }))
      .sort((a, b) => a.n - b.n || a.m - b.m || a.d - b.d || a.i - b.i)[0].id;
  }
  L.revPick = pickCs;
  const canHandle = (st, c, x) => L.rankOf(st, c.me) >= 2 || x.to === c.me;
  const okUrl = (u) => (/^https:\/\/(www\.google\.[a-z.]+\/maps|maps\.google\.[a-z.]+\/|maps\.app\.goo\.gl\/|g\.page\/|search\.google\.com\/local\/)/.test(u) ? u : '');
  L.revUrl = okUrl;

  /* ---------- 動作 ---------- */
  const { def, notify, logIt: log } = L;

  // 同步進來的評論（伺服器抓 Google、試用版照時間）：一般 /action 不能直接送，伺服器會擋
  def('revImport', 'staff', (st, a, c) => {
    if (L.rankOf(st, c.me) < 2 && !isCs(st, c.me)) no('只有店長和客服同事可以同步評論');
    const R = revsOf(st);
    const items = Array.isArray(a.items) ? a.items.slice(0, 50) : [];
    const nowA = L.absMin(c.now.date, c.now.min);
    let nNew = 0;
    let nUpd = 0;
    const fresh = [];
    items.forEach((it) => {
      const gid = plain(it.gid, 200);
      const stars = Math.round(Number(it.stars));
      const ts = Number(it.ts);
      if (!gid || !(stars >= 1 && stars <= 5) || !Number.isFinite(ts)) return;
      const when = L.clock(ts);
      if (when.date > c.now.date) return;
      const text = plain(it.text, 1000);
      const old = R.list.find((x) => x.gid === gid);
      if (old) {
        // 客人改了評論（星等或內容）：更新，重新評估風險；處理狀態不動
        if (old.stars !== stars || old.text !== text) {
          old.edits = (old.edits || 0) + 1;
          old.stars = stars;
          old.text = text;
          old.rep = repeatOf(old, st);
          old.risk = L.revRisk(old, st, nowA).score;
          nUpd += 1;
        }
        return;
      }
      st.seq.rev = (st.seq.rev || 0) + 1;
      const x = { id: `r${st.seq.rev}`, gid, stars, text, author: plain(it.author, 40) || 'Google 使用者', date: when.date, t: when.min, url: okUrl(plain(it.url, 300)), at: { date: c.now.date, t: c.now.min } };
      x.rep = repeatOf(x, st);
      const rk = L.revRisk(x, st, nowA);
      x.lvl = rk.lvl;
      x.risk = rk.score;
      // 30 天前的評論（第一次同步會抓到）當作舊評論留紀錄，不指派、不算期限
      if (x.date < L.addDays(c.now.date, -30)) {
        Object.assign(x, { st: 'old', to: '', dueAt: null });
      } else {
        Object.assign(x, { st: 'new', to: pickCs(st, c.now, rk.lvl), dueAt: nowA + L.REV_DUE[rk.lvl] });
        fresh.push({ x, rk });
      }
      Object.assign(x, { draft: null, reply: null, cmp: '', skip: null, notes: [] });
      R.list.push(x);
      nNew += 1;
    });
    if (a.meta && typeof a.meta === 'object') {
      const rating = Number(a.meta.rating);
      const count = Math.round(Number(a.meta.count));
      if (rating >= 1 && rating <= 5 && count >= 0) R.meta = { rating: Math.round(rating * 10) / 10, count, url: okUrl(plain(a.meta.url, 300)), name: plain(a.meta.name, 40), at: { date: c.now.date, t: c.now.min } };
    }
    R.sync = { date: c.now.date, t: c.now.min, n: nNew, upd: nUpd, src: a.src === 'google' ? 'google' : 'demo', by: c.me };
    fresh.forEach(({ x, rk }) => {
      const due = L.fromAbs(x.dueAt);
      const what = `Google ${x.stars} 星評論「${cut(x.text || '（沒有文字）', 18)}」`;
      if (x.to !== c.me) notify(st, c.now, x.to, `【評論】${what}交給你回覆，${L.REV_LVL[rk.lvl]}風險，請在 ${L.md(due.date)} ${OS.hm(due.t)} 前回覆`);
      if (rk.lvl === 'high') {
        if (L.rankOf(st, x.to) < 2) notify(st, c.now, 'manager', `【公關風險高】${what}，由 ${nameOf(st, x.to)} 處理，回覆前要店長確認`);
        notify(st, c.now, 'owner', `【公關風險高】${what}：${rk.reasons.filter((r) => r.pts > 0).slice(0, 2).map((r) => r.text.split('：')[0]).join('、')}`);
      }
    });
    if (nNew || nUpd) log(st, c.now, 'Google 評論', `同步 Google 評論：新的 ${nNew} 則${nUpd ? `、更新 ${nUpd} 則` : ''}`, fresh.map(({ x, rk }) => `${x.stars} 星・${L.REV_LVL[rk.lvl]}風險（${rk.score} 分）→ ${nameOf(st, x.to)}`).slice(0, 5));
    return nNew ? `新的評論 ${nNew} 則，已經交給客服同事` : nUpd ? `更新 ${nUpd} 則評論` : '沒有新的評論';
  });

  def('revSet', 'manager', (st, a, c) => {
    const R = revsOf(st);
    if (a.place != null) {
      const raw = plain(a.place, 400);
      const m = raw.match(/(?:query_place_id|place_id)[=:]([A-Za-z0-9_-]{10,})/);
      const id = m ? m[1] : raw;
      if (id && !/^[A-Za-z0-9_-]{10,300}$/.test(id)) no('請貼上 Google 的 Place ID（ChIJ 開頭），或用「找我的店」搜尋');
      R.cfg.place = id;
      if (a.name != null) R.cfg.name = plain(a.name, 40);
    }
    if (Array.isArray(a.cs)) {
      const ids = a.cs.filter((id, i) => a.cs.indexOf(id) === i).filter((id) => { const s = L.staffOf(st, id); return s && s.active; });
      if (ids.length > 6) no('客服同事最多 6 位');
      R.cfg.cs = ids;
    }
    log(st, c.now, c.who.name, `${c.who.name} 更新 Google 評論設定`, [R.cfg.place ? `店家：${R.cfg.name || R.cfg.place.slice(0, 12)}` : '還沒有連結店家', `客服同事：${R.cfg.cs.map((id) => nameOf(st, id)).join('、') || '沒有（交給店長）'}`]);
    return '已儲存評論設定';
  });

  def('revAssign', 'manager', (st, a, c) => {
    const x = revOf(st, a.id);
    const s = L.staffOf(st, a.to);
    if (!s || !s.active) no('請選要交給誰');
    if (!L.revOpen(x)) no('這則評論已經處理完了');
    x.to = s.id;
    if (s.id !== c.me) notify(st, c.now, s.id, `【評論】${c.who.name}把 Google ${x.stars} 星評論交給你：「${cut(x.text || '（沒有文字）', 20)}」`);
    log(st, c.now, c.who.name, `${c.who.name} 指派評論給 ${s.name}`, [`${x.stars} 星・${L.md(x.date)}`]);
    return `已交給 ${s.name}`;
  });

  // 存草稿（還沒回）：狀態變處理中
  def('revDraft', 'staff', (st, a, c) => {
    const x = revOf(st, a.id);
    if (!canHandle(st, c, x)) no('這則評論不是交給你的');
    if (!L.revOpen(x)) no('這則評論已經處理完了');
    const text = plain(a.text, 600);
    if (Array.from(text).length < 4) no('回覆至少要 4 個字');
    x.draft = { text, by: c.me, date: c.now.date, t: c.now.min };
    if (x.st === 'new') x.st = 'doing';
    return '已存草稿';
  });

  // 回覆：高風險由客服同事寫的，先送店長確認；店長、老闆按就是確認回覆
  def('revReply', 'staff', (st, a, c) => {
    const x = revOf(st, a.id);
    if (!canHandle(st, c, x)) no('這則評論不是交給你的');
    if (!L.revOpen(x)) no('這則評論已經處理完了');
    const text = plain(a.text, 600);
    if (Array.from(text).length < 4) no('回覆至少要 4 個字');
    const r = L.rankOf(st, c.me);
    if (x.lvl === 'high' && r < 2) {
      x.draft = { text, by: c.me, date: c.now.date, t: c.now.min };
      x.st = 'check';
      notify(st, c.now, 'manager', `【評論】${c.who.name}寫好高風險評論的回覆，請確認後再貼到 Google：「${cut(x.text || '', 16)}」`);
      log(st, c.now, c.who.name, `${c.who.name} 送出高風險評論的回覆給店長確認`, [`${x.stars} 星・${L.md(x.date)}`]);
      return '高風險的回覆已經送店長確認';
    }
    x.reply = { text, by: c.me, date: c.now.date, t: c.now.min, ok: x.st === 'check' ? c.me : '' };
    x.st = 'replied';
    if (x.to !== c.me) notify(st, c.now, x.to, `【評論】${c.who.name}已${x.reply.ok ? '確認並' : ''}回覆 Google ${x.stars} 星評論`);
    const due = x.dueAt != null ? L.absMin(c.now.date, c.now.min) <= x.dueAt : true;
    log(st, c.now, c.who.name, `${c.who.name} 回覆 Google ${x.stars} 星評論`, [cut(text, 40), due ? '在期限內' : '超過期限']);
    return '已記為回覆；記得貼到 Google';
  });

  def('revSkip', 'staff', (st, a, c) => {
    const x = revOf(st, a.id);
    if (!canHandle(st, c, x)) no('這則評論不是交給你的');
    if (!L.revOpen(x)) no('這則評論已經處理完了');
    if (x.lvl !== 'low' && L.rankOf(st, c.me) < 2) no('中、高風險的評論要回覆；不回要店長決定');
    x.skip = { why: plain(a.why, 60) || '不需回覆', by: c.me, date: c.now.date, t: c.now.min };
    x.st = 'skip';
    log(st, c.now, c.who.name, `${c.who.name} 把一則評論標為不需回覆`, [`${x.stars} 星・${x.skip.why}`]);
    return '已標為不需回覆';
  });

  def('revReopen', 'manager', (st, a, c) => {
    const x = revOf(st, a.id);
    if (L.revOpen(x)) no('這則評論還在處理中');
    x.st = x.draft ? 'doing' : 'new';
    x.reply = null;
    x.skip = null;
    if (!x.to) x.to = pickCs(st, c.now, x.lvl);
    x.dueAt = L.absMin(c.now.date, c.now.min) + L.REV_DUE[x.lvl];
    log(st, c.now, c.who.name, `${c.who.name} 重新打開評論`, [`${x.stars} 星・${L.md(x.date)}`]);
    return '已重新打開';
  });

  // 一鍵轉成客訴：用評論的內容、日期登記客訴（類別和嚴重度可以改），兩邊互相連結
  def('revToCmp', 'staff', (st, a, c) => {
    const x = revOf(st, a.id);
    if (!canHandle(st, c, x)) no('這則評論不是交給你的');
    if (x.cmp && (st.cmp || []).some((y) => y.id === x.cmp)) no('這則評論已經轉成客訴了');
    const rk = L.revRisk(x, st, null);
    const cat = L.CMP_CAT[a.cat] ? a.cat : rk.cat || 'other';
    const lvl = L.CMP_LVL[a.lvl] ? a.lvl : x.lvl;
    const recent = x.date >= L.addDays(c.now.date, -7);
    const text = cut(`Google 評論 ${x.stars} 星：${x.text || '（沒有留文字）'}`, 199);
    L.A.cmpAdd(st, { ch: 'review', cat, lvl, text, date: recent ? x.date : c.now.date, t: recent ? x.t : c.now.min }, c);
    const cm = st.cmp[st.cmp.length - 1];
    cm.rv = x.id;
    x.cmp = cm.id;
    if (x.st === 'new') x.st = 'doing';
    return `已轉成客訴，交給 ${nameOf(st, cm.to)} 追蹤`;
  });

  /* ---------- 統計：評分、待回覆、高風險、回覆時間 ---------- */
  L.revStats = function revStats(st, now, D) {
    const R = L.revsView(st);
    const me = D.me ? D.me.id : null;
    const cs = isCs(st, me);
    const nowA = L.absMin(now.date, now.min);
    const seq = (x) => Number(String(x.id).slice(1)) || 0;
    const all = R.list.filter((x) => D.mgr || x.to === me)
      .slice().sort((a, b) => (b.date + String(b.t).padStart(4, '0')).localeCompare(a.date + String(a.t).padStart(4, '0')) || seq(b) - seq(a));
    const withRk = (x) => { const rk = L.revRisk(x, st, nowA); return { ...x, rk, left: x.dueAt != null ? x.dueAt - nowA : null, over: x.dueAt != null && L.revOpen(x) && x.dueAt < nowA }; };
    const list = all.map(withRk);
    const open = list.filter((x) => L.revOpen(x)).sort((a, b) => (a.rk.lvl === 'high' ? 0 : 1) - (b.rk.lvl === 'high' ? 0 : 1) || a.dueAt - b.dueAt);
    const pre = now.date.slice(0, 7);
    const m = list.filter((x) => x.date.startsWith(pre));
    const rep = list.filter((x) => x.reply && x.reply.date.startsWith(pre) && x.at);
    const hrs = rep.map((x) => (L.absMin(x.reply.date, x.reply.t) - L.absMin(x.at.date, x.at.t)) / 60);
    const since = L.addDays(now.date, -30);
    const r30 = list.filter((x) => x.date >= since);
    const dist = [1, 2, 3, 4, 5].map((s) => r30.filter((x) => x.stars === s).length);
    const neg30 = r30.filter((x) => x.stars <= 3);
    const grp = {};
    neg30.forEach((x) => x.rk.groups.forEach((g) => { grp[g] = (grp[g] || 0) + 1; }));
    return {
      cfg: R.cfg, meta: R.meta, sync: R.sync, isCs: cs, show: D.mgr || cs,
      all: list, open, over: open.filter((x) => x.over), high: open.filter((x) => x.rk.lvl === 'high'), check: open.filter((x) => x.st === 'check'),
      mine: open.filter((x) => x.to === me), myDone: list.filter((x) => x.reply && x.reply.by === me),
      m, rep, avgH: hrs.length ? sum(hrs) / hrs.length : null, onTime: rep.filter((x) => x.dueAt == null || L.absMin(x.reply.date, x.reply.t) <= x.dueAt).length,
      r30, dist, avg30: r30.length ? sum(r30, (x) => x.stars) / r30.length : null, neg30, grp,
      rating: R.meta ? R.meta.rating : null, count: R.meta ? R.meta.count : null,
    };
  };

  // 提醒：店長看逾時、高風險、等確認；客服同事看交給自己的
  L.revAlerts = function revAlerts(st, D, add) {
    const V = D.rev;
    if (!V) return;
    const line = (x) => `${cut(x.text || '（沒有文字）', 16)}・${L.leftText(x.left)}`;
    if (D.mgr) {
      if (V.over.length) add('high', 'rev', `${V.over.length} 則 Google 評論超過回覆期限`, V.over.slice(0, 2).map((x) => `${x.stars} 星（${L.md(x.date)}，${L.leftText(x.left)}）`).join('、'), 2, ['revOpen', '']);
      V.high.filter((x) => !x.over && x.st !== 'check').forEach((x) => add('high', 'rev', `公關風險高：Google ${x.stars} 星評論`, line(x), 2, ['revRisk', x.id]));
      if (V.check.length) add('mid', 'rev', `${V.check.length} 則高風險評論的回覆等你確認`, V.check.map((x) => `${nameOf(st, x.draft.by)}寫的`).slice(0, 2).join('、'), 2, ['revOpen', '']);
      const neg = V.open.filter((x) => !x.over && x.rk.lvl !== 'high' && x.st !== 'check' && x.stars <= 3);
      if (neg.length) add('mid', 'rev', `${neg.length} 則負評待回覆`, line(neg[0]), 2, ['revItem', neg[0].id]);
    } else {
      V.mine.forEach((x) => add(x.rk.lvl === 'high' ? 'high' : x.rk.lvl === 'mid' ? 'mid' : 'info', 'rev', `交給你的 Google 評論：${x.stars} 星`, x.st === 'check' ? '回覆已送店長確認' : line(x), 1, ['revItem', x.id]));
    }
  };
}(typeof window !== 'undefined' ? window : globalThis));
