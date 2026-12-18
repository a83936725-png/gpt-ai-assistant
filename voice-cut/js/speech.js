/* 語音剪輯：聽你說話。
 *   - 一般網站：瀏覽器內建的語音辨識（Chrome、Edge、Safari），台灣中文
 *   - 放在 Claude 裡的頁面：用 Claude 提供的聽寫（頁面框裡不能直接開麥克風）
 * 兩種都提供一樣的介面：start() stop()，事件 onSpeechStart / onPartial(text) / onFinal([候選句…]) / onState(state) / onError(msg)
 */

export function webSpeechSupported() {
  return typeof window !== 'undefined' && !!(window.SpeechRecognition || window.webkitSpeechRecognition);
}

const ERRORS = {
  'not-allowed': '麥克風被擋住了：請在網址列左邊的鎖頭圖示允許「麥克風」',
  'service-not-allowed': '這個瀏覽器不讓網頁用語音辨識，請改用 Chrome 或 Edge',
  'audio-capture': '找不到麥克風',
  network: '語音辨識要連網路，請確認網路',
  'language-not-supported': '這個瀏覽器不支援中文語音辨識',
};

export function createWebSpeech(h, lang = 'zh-TW') {
  const R = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null;
  let want = false;
  let started = new Set();
  let fails = 0;

  const make = () => {
    const r = new R();
    r.lang = lang;
    r.continuous = true;
    r.interimResults = true;
    r.maxAlternatives = 3;
    r.onstart = () => { started = new Set(); h.onState('listening'); };
    r.onresult = (e) => {
      fails = 0;
      for (let i = e.resultIndex; i < e.results.length; i += 1) {
        const res = e.results[i];
        if (!started.has(i)) { started.add(i); if (h.onSpeechStart) h.onSpeechStart(); }
        const alts = Array.from(res).map((a) => a.transcript).filter(Boolean);
        if (res.isFinal) h.onFinal(alts); else h.onPartial(alts[0] || '');
      }
    };
    r.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      if (ERRORS[e.error] && e.error !== 'network') want = false;
      h.onError(ERRORS[e.error] || `語音辨識出錯（${e.error}）`);
    };
    r.onend = () => {
      // Chrome 每隔一陣子會自己停，還要聽就接著開
      if (want && fails < 5) {
        fails += 1;
        setTimeout(() => { if (want) { try { rec = make(); rec.start(); } catch (err) { want = false; h.onState('idle'); } } }, 120);
      } else { want = false; h.onState('idle'); }
    };
    return r;
  };

  return {
    kind: 'web',
    start() {
      want = true;
      fails = 0;
      rec = make();
      rec.start();
      return Promise.resolve();
    },
    stop() {
      want = false;
      if (rec) try { rec.stop(); } catch (e) { /* 已經停了 */ }
      return Promise.resolve();
    },
  };
}

/** Claude 頁面裡的聽寫；拿不到回傳 null */
export async function createClaudeDictation(h) {
  if (typeof window === 'undefined' || !window.claude || typeof window.claude.use !== 'function') return null;
  let d = null;
  try { d = await window.claude.use('dictation'); } catch (e) { d = null; }
  if (!d) return null;
  let talking = false;
  d.onPartial(({ text }) => {
    if (!talking) { talking = true; if (h.onSpeechStart) h.onSpeechStart(); }
    h.onPartial(text || '');
  });
  d.onFinal(({ text }) => { talking = false; if (text) h.onFinal([text]); });
  d.onState(({ state, reason }) => h.onState(state === 'listening' ? 'listening' : 'idle', reason));
  return {
    kind: 'claude',
    // 一定要在點擊當下直接呼叫（中間不能 await）
    start() {
      return d.start().catch((err) => {
        const code = err && err.code;
        h.onError(code === 'not_granted' ? '沒有開啟麥克風權限，可以改用打字' : '聽寫沒有開始，可以再點一次或改用打字');
        h.onState('idle');
      });
    },
    stop() { return d.stop(); },
  };
}
