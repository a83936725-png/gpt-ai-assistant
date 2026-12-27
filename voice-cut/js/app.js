/* 語音剪輯：畫面和流程。
 * 你說一句話 → speech.js 轉成文字 → parse.js 變成指令 → commands.js 改時間軸 → engine.js 播放／匯出
 */
import { parse } from './parse.js';
import { apply, fmt, newProject } from './commands.js';
import * as TL from './timeline.js';
import { Engine } from './engine.js';
import { exportProject } from './exporter.js';
import { createClaudeDictation, createWebSpeech, webSpeechSupported } from './speech.js';
import {
  autoThreshold, decodeAudio, envelope, findSilences, SILENCE_LEVELS, speechPhrases,
} from './silence.js';
import {
  captionStatus, cleanCaption, encodeWav, slice, to16k, transcribe,
} from './captions.js';
import {
  browserWhisperSupported, likelyDevice, loadWhisper, MODEL_MB, whisperDownloaded, whisperTranscribe,
} from './whisper.js';
import { makeSample } from './sample.js';
import { counts, FEATURES, STATUS_NAME } from './features.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));
const inClaude = typeof window.claude === 'object' && window.claude !== null && typeof window.claude.use === 'function';

let P = newProject();
const past = [];
const future = [];
const originals = [];
let marks = { in: null, out: null };
let busy = null;
let speech = null;
let listening = false;
let speechT = null;
let downloads = null;
let ai = null;
let aiOk = false;
let lastExport = null;
let exportAbort = null;

const engine = new Engine($('screen'), {
  onTime: () => { drawTime(); },
  onState: () => updatePlay(),
  onEnded: () => updatePlay(),
  onError: (m) => toast(m, true),
  onResize: () => {},
});

// ---------- 小工具 ----------
let toastTimer = null;
function toast(msg, bad = false) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.toggle('bad', !!bad);
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), bad ? 5000 : 3200);
}

function beep(ok) {
  if (!engine.ac) return;
  try {
    const { ac } = engine;
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.frequency.value = ok ? 880 : 220;
    g.gain.setValueAtTime(0.0001, ac.currentTime);
    g.gain.exponentialRampToValueAtTime(0.06, ac.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.16);
    o.connect(g);
    g.connect(ac.destination); // 不經過錄影的線路，匯出裡不會有
    o.start();
    o.stop(ac.currentTime + 0.18);
  } catch (e) { /* 沒有聲音也沒關係 */ }
}

function setBusy(text, frac = null) {
  busy = text ? (busy || 'work') : null;
  $('busy').hidden = !text;
  if (text) $('busyText').textContent = text;
  $('busyBar').style.width = frac == null ? '0' : `${Math.round(frac * 100)}%`;
  $('busyBar').parentElement.hidden = frac == null;
}

const stamp = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
};

async function saveFile(blob, filename) {
  if (inClaude) {
    if (!downloads) throw new Error('這裡不能下載檔案');
    await downloads.save({ filename, data: blob });
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// ---------- 專案、復原 ----------
function commit(next) {
  past.push(P);
  if (past.length > 150) past.shift();
  future.length = 0;
  P = next;
  engine.setProject(P);
  refresh();
}
function undo() {
  if (!past.length) return { ok: false, msg: '沒有可以復原的了' };
  future.push(P);
  P = past.pop();
  engine.setProject(P);
  refresh();
  return { ok: true, msg: '復原上一步' };
}
function redo() {
  if (!future.length) return { ok: false, msg: '沒有可以重做的' };
  past.push(P);
  P = future.pop();
  engine.setProject(P);
  refresh();
  return { ok: true, msg: '重做' };
}
function resetAll() {
  if (!originals.length) return { ok: false, msg: '還沒有影片' };
  commit({ ...newProject(), segments: originals.map((s) => ({ ...s, adj: { ...s.adj }, id: TL.newId() })), music: P.music, out: P.out });
  marks = { in: null, out: null };
  return { ok: true, msg: '回到剛匯入的樣子（說「復原」可以回來）' };
}

// ---------- 素材 ----------
async function addFiles(files, kind) {
  const list = [...files];
  for (let i = 0; i < list.length; i += 1) {
    const file = list[i];
    setBusy(`載入 ${file.name}…`);
    try {
      // eslint-disable-next-line no-await-in-loop
      const src = await engine.addSource(file);
      if (src.kind === 'audio' || kind === 'audio') {
        commit({ ...P, music: { src: src.id, volume: 0.35, fade: true } });
        toast(`背景音樂：${file.name}（說「音樂小聲一點」可以調整）`);
      } else {
        const seg = TL.makeSegment(src.id, 0, src.duration);
        originals.push({ ...seg });
        commit({ ...P, segments: [...P.segments, seg] });
        toast(P.segments.length > 1 ? `接上第 ${P.segments.length} 段：${file.name}` : '影片載入好了，按麥克風開始用講的剪');
        analyze(src).then(() => drawTimeline()).catch(() => {});
      }
    } catch (err) {
      toast(err.message || '這個檔案打不開', true);
    }
  }
  setBusy(null);
}

/** 分析聲音（時間軸的聲波、自動剪氣口、自動字幕都要用） */
async function analyze(src) {
  if (src.wave) return src.wave;
  if (!src.analyzing) {
    src.analyzing = decodeAudio(src.file, 16000).then(({ channels, rate }) => {
      src.pcm = { channels, rate };
      src.wave = envelope(channels, rate, 0.02);
      return src.wave;
    }).catch((err) => {
      // 確定沒有聲音就安靜帶過；讀不出來（例如檔案太大）要記下原因，剪氣口、自動字幕會說
      const error = err && err.code !== 'no-audio' ? err.message : '';
      src.wave = { db: new Float32Array(0), peak: new Float32Array(0), step: 0.02, silent: true, error };
      return src.wave;
    });
  }
  return src.analyzing;
}

function usedVideos() {
  const ids = [...new Set(P.segments.filter((s) => s.hold == null).map((s) => s.src))];
  return ids.map((id) => engine.src(id)).filter(Boolean);
}

async function removeSilence(level) {
  const L = SILENCE_LEVELS[level] || SILENCE_LEVELS.normal;
  setBusy('分析哪裡沒講話…');
  try {
    let segs = P.segments;
    let silent = 0;
    let unread = '';
    for (const src of usedVideos()) {
      // eslint-disable-next-line no-await-in-loop
      const wave = await analyze(src);
      if (wave.error) unread = unread || wave.error;
      if (wave.silent || !wave.db.length) { silent += 1; continue; } // eslint-disable-line no-continue
      const th = autoThreshold(wave.db, L.bias);
      const ranges = findSilences(wave.db, wave.step, { threshold: th, minSilence: L.minSilence, pad: L.pad });
      segs = TL.removeSourceRanges(segs, src.id, ranges);
    }
    const cut = TL.total(P.segments) - TL.total(segs);
    if (cut < 0.05 && unread) return { ok: false, msg: `讀不到影片的聲音：${unread}` };
    if (cut < 0.05) return { ok: true, msg: silent ? '這支影片沒有聲音，沒有可以剪的停頓' : '沒找到明顯沒講話的地方' };
    const n = Math.max(1, segs.length - P.segments.length);
    commit({ ...P, segments: segs });
    engine.seek(0);
    return { ok: true, msg: `剪掉 ${n} 個停頓，共 ${Math.round(cut * 10) / 10} 秒（${L.name}）。不滿意說「復原」` };
  } finally { setBusy(null); }
}

const MB = (n) => `${Math.round(n / 1048576)} MB`;

/** 第一次在瀏覽器裡辨識前，先說要下載多大的模型 */
async function okToDownload(why = '第一次用自動字幕') {
  if (whisperDownloaded()) return true;
  const mb = MODEL_MB[await likelyDevice()];
  // eslint-disable-next-line no-alert
  return window.confirm(`${why}，要下載約 ${mb} MB 的辨識模型（之後會存在瀏覽器裡，不用再下載）。\n辨識在你的電腦上做，免費，聲音不會上傳。要繼續嗎？`);
}

/** 自動字幕：網站有辨識服務（例如 Groq）就送伺服器，沒有或失敗就在瀏覽器裡辨識 */
async function autoCaptions() {
  if (inClaude) return { ok: false, msg: '自動字幕要在網站版用（這裡不能下載辨識模型），也可以用說的：「加字幕 …」' };

  // 先找出哪裡有人講話；沒有的話就不用問要不要下載辨識模型
  const jobs = [];
  const segsNow = P.segments;
  let unread = '';
  for (const src of usedVideos()) {
    setBusy('分析講話的段落…');
    const wave = await analyze(src);
    if (wave.error) unread = unread || wave.error;
    if (wave.silent || !src.pcm) continue;
    speechPhrases(wave.db, wave.step, { threshold: autoThreshold(wave.db) }).forEach(([a, b]) => {
      if (TL.outputPieces(segsNow, src.id, a, b).length) jobs.push({ src, a, b });
    });
  }
  setBusy(null);
  if (!jobs.length) return { ok: false, msg: unread ? `讀不到影片的聲音：${unread}` : '沒聽到有人講話' };

  const status = await captionStatus();
  let useServer = !!status.transcribe;
  let pass = '';
  if (useServer && status.passcode) {
    try { pass = localStorage.getItem('voiceCutPass') || ''; } catch (e) { pass = ''; }
    if (!pass) pass = window.prompt('自動字幕的通行碼（問網站管理者；按取消就改用瀏覽器辨識，比較慢）') || '';
    if (!pass) useServer = false;
  }
  if (!useServer) {
    if (!browserWhisperSupported()) return { ok: false, msg: '這個瀏覽器不能自己辨識字幕，可以用說的：「加字幕 …」' };
    if (!await okToDownload()) return { ok: false, msg: '沒有下載辨識模型。也可以用說的：「加字幕 …」' };
  }

  const total = jobs.length;
  const made = [];
  let done = 0;
  let fail = null;
  let switched = null;
  const pcmOf = (j) => slice(j.src.pcm.channels, j.src.pcm.rate, j.a, j.b);
  const add = (j, text) => {
    const t = cleanCaption(text);
    if (t) made.push({ id: TL.newId('o'), kind: 'text', src: j.src.id, from: j.a, to: j.b, text: t });
  };
  const step = (label) => { done += 1; setBusy(`${label} ${done}／${total}`, done / total); };

  if (useServer) {
    const serverWorker = async () => {
      while (jobs.length && useServer && !fail) {
        const j = jobs.shift();
        try {
          add(j, await transcribe(encodeWav(pcmOf(j), j.src.pcm.rate), pass));
          step('辨識字幕');
        } catch (err) {
          if (err.status === 401) {
            try { localStorage.removeItem('voiceCutPass'); } catch (e) { /* */ }
            fail = err;
          } else {
            jobs.unshift(j); // 伺服器不行（額度用完、連不上），剩下的改在瀏覽器裡辨識
            if (useServer) { useServer = false; switched = err; }
          }
        }
      }
    };
    setBusy('辨識字幕…', 0);
    await Promise.all([serverWorker(), serverWorker()]);
    if (pass && !fail) { try { localStorage.setItem('voiceCutPass', pass); } catch (e) { /* */ } }
  }

  let browserUsed = false;
  if (jobs.length && !fail) {
    if (!browserWhisperSupported()) {
      fail = switched || new Error('這個瀏覽器不能自己辨識字幕');
    } else if (switched && !await okToDownload('網站的辨識服務沒回應，剩下的要改在瀏覽器裡辨識')) {
      fail = switched;
    } else {
      browserUsed = true;
      try {
        setBusy(switched ? '網站的辨識服務沒回應，改在瀏覽器裡辨識…' : '準備辨識模型…', 0);
        await loadWhisper((loaded, size) => setBusy(`下載辨識模型 ${MB(loaded)}／${MB(size)}（第一次才需要）`, size ? loaded / size : null));
        setBusy(`在瀏覽器裡辨識字幕 ${done}／${total}`, done / total);
        while (jobs.length) {
          const j = jobs.shift();
          add(j, await whisperTranscribe(to16k(pcmOf(j), j.src.pcm.rate)));
          step('在瀏覽器裡辨識字幕');
        }
      } catch (err) {
        fail = err;
      }
    }
  }
  setBusy(null);
  made.sort((x, y) => (x.src === y.src ? x.from - y.from : 0));
  if (made.length) commit({ ...P, overlays: [...P.overlays, ...made] });
  if (!made.length) {
    if (fail) return { ok: false, msg: fail.message };
    return { ok: false, msg: '辨識不出講話的內容' };
  }
  const how = browserUsed ? '（在瀏覽器裡辨識）' : '';
  return { ok: true, msg: `加上 ${made.length} 句字幕${how}${fail ? `（有些沒辨識到：${fail.message}）` : ''}。說「字幕改成 …」可以改目前這句` };
}

// ---------- 匯出 ----------
async function startExport({ audioOnly }) {
  if (busy) return { ok: false, msg: '還在處理上一件事' };
  if (!P.segments.length) return { ok: false, msg: '時間軸是空的' };
  busy = 'export';
  lastExport = null;
  exportAbort = new AbortController();
  const dlg = $('exportDlg');
  dlg.hidden = false;
  $('dlgTitle').textContent = audioOnly ? '匯出聲音' : '匯出影片';
  $('dlgText').textContent = '照時間軸播一遍並錄下來，時間大約等於影片長度。請讓這個分頁留在前面，說「取消」可以停止。';
  $('dlgSave').hidden = true;
  $('dlgCancel').textContent = '取消';
  $('dlgBar').style.width = '0';
  const { w, h } = engine.outputSize();
  $('dlgMeta').textContent = audioOnly ? `長度 ${fmt(engine.total)}` : `${w}×${h}、${P.out.fps} 幀、長度 ${fmt(engine.total)}`;
  try {
    const out = await exportProject(engine, {
      audioOnly,
      signal: exportAbort.signal,
      onProgress: (f) => { $('dlgBar').style.width = `${Math.round(f * 100)}%`; },
    });
    lastExport = { ...out, filename: `voice-cut-${stamp()}.${out.ext}` };
    $('dlgTitle').textContent = '匯出完成';
    $('dlgText').textContent = inClaude ? '按「下載」存到電腦或手機。' : '已經開始下載；沒看到的話按「下載」。';
    $('dlgMeta').textContent = `${lastExport.filename} · ${(out.blob.size / 1048576).toFixed(1)} MB`;
    $('dlgSave').hidden = inClaude && !downloads;
    $('dlgCancel').textContent = '關閉';
    if (!inClaude) saveFile(out.blob, lastExport.filename).catch(() => {});
    return { ok: true, msg: `匯出完成：${lastExport.filename}` };
  } catch (err) {
    dlg.hidden = true;
    return { ok: false, msg: err.code === 'aborted' ? '已取消匯出' : `匯出失敗：${err.message}` };
  } finally {
    busy = null;
    exportAbort = null;
    updatePlay();
  }
}

async function snapshot() {
  if (!P.segments.length) return { ok: false, msg: '還沒有影片' };
  const blob = await engine.snapshot();
  const filename = `cover-${stamp()}.png`;
  if (inClaude) {
    lastExport = { blob, filename };
    $('exportDlg').hidden = false;
    $('dlgTitle').textContent = '截圖好了';
    $('dlgText').textContent = '按「下載」存成 PNG，可以拿來當封面。';
    $('dlgMeta').textContent = filename;
    $('dlgBar').style.width = '100%';
    $('dlgSave').hidden = !downloads;
    $('dlgCancel').textContent = '關閉';
    return { ok: true, msg: '截圖好了，按「下載」存檔' };
  }
  await saveFile(blob, filename);
  return { ok: true, msg: `截圖存成 ${filename}` };
}

// ---------- 執行指令 ----------
async function execute(cmd, startT) {
  if (busy === 'export') {
    if (['undo', 'pause', 'stopListening', 'reset'].includes(cmd.type) && exportAbort) { exportAbort.abort(); return { ok: true, msg: '取消匯出' }; }
    return { ok: false, msg: '匯出中，說「取消」可以停止' };
  }
  if (busy && !['pause', 'play', 'seek', 'help', 'stopListening'].includes(cmd.type)) return { ok: false, msg: '還在處理上一件事，等一下再說' };
  const now = startT != null ? startT : engine.t;
  const res = apply(P, cmd, { now, marks });
  if (res.error) return { ok: false, msg: res.error };
  if (res.project && res.project !== P) commit(res.project);
  if (res.marks) { marks = res.marks; drawMarks(); }
  const ef = res.effect || {};
  if (ef.undo) return undo();
  if (ef.redo) return redo();
  if (ef.reset) return resetAll();
  if (ef.pause) engine.pause();
  if (ef.seek != null) await engine.seek(ef.seek);
  if (ef.play) {
    if (ef.from != null) await engine.seek(ef.from);
    engine.play();
  }
  if (ef.export) { startExport(ef.export).then((r) => logLine(r)); return { ok: true, msg: res.msg }; }
  if (ef.snapshot) return snapshot();
  if (ef.silence) return removeSilence(ef.silence);
  if (ef.captions) return autoCaptions();
  if (ef.openFile) {
    const btn = ef.openFile === 'audio' ? $('addBtn') : $('addBtn');
    btn.classList.remove('flash');
    void btn.offsetWidth; // eslint-disable-line no-void
    btn.classList.add('flash');
    openPicker(ef.openFile);
  }
  if (ef.help) $('help').scrollIntoView({ behavior: 'smooth' });
  if (ef.stopListening) stopMic();
  drawTimeline();
  return { ok: true, msg: res.msg };
}

function openPicker(kind) {
  const input = kind === 'audio' ? $('fileAudio') : $('fileVideo');
  try { if (input.showPicker) input.showPicker(); else input.click(); } catch (e) { /* 不是點擊時瀏覽器不讓開，按鈕會閃 */ }
}

// 指令紀錄
let currentEntry = null;
function logStart(text, how) {
  const li = document.createElement('li');
  const said = document.createElement('div');
  said.className = 'said';
  said.textContent = text;
  const small = document.createElement('small');
  small.textContent = how;
  said.appendChild(small);
  li.appendChild(said);
  $('log').prepend(li);
  while ($('log').children.length > 40) $('log').lastChild.remove();
  currentEntry = li;
  return li;
}
function logResult(li, r) {
  const div = document.createElement('div');
  div.className = `res${r.ok ? '' : ' bad'}`;
  div.textContent = r.msg || (r.ok ? '好了' : '沒有做');
  li.appendChild(div);
}
function logLine(r) {
  if (!r) return;
  if (currentEntry) logResult(currentEntry, r);
  toast(r.msg, !r.ok);
}

// ---------- AI 理解（只有放在 Claude 裡、說的話規則聽不懂時） ----------
const AI_TYPES = ['play', 'pause', 'seek', 'delete', 'keep', 'split', 'markIn', 'markOut', 'clearMarks', 'speed', 'volume', 'mute', 'filter', 'adjust', 'blur', 'mosaic', 'kenburns', 'zoom', 'rotate', 'flip', 'transition', 'fade', 'freeze', 'duplicate', 'move', 'swap', 'text', 'sticker', 'editText', 'clearText', 'textStyle', 'ratio', 'bg', 'fit', 'denoise', 'exportSettings', 'music', 'removeSilence', 'exportVideo', 'snapshot', 'undo', 'redo'];
async function aiParse(text) {
  const prompt = `You convert a spoken Traditional Chinese video-editing request into JSON commands for a browser video editor.
Timeline: ${P.segments.length} segment(s), total ${TL.total(P.segments).toFixed(1)} s, playhead at ${engine.t.toFixed(1)} s, marks ${JSON.stringify(marks)}.
Positions (anchor): {"t":sec} absolute; {"now":deltaSec} relative to playhead; {"end":secBeforeEnd}; {"mark":"in"|"out"}; {"segStart":n}; {"segEnd":n} (segments count from 1).
Ranges: {"kind":"span","from":anchor,"to":anchor} | {"kind":"seg","a":n,"b":n} | {"kind":"this"} (current segment or marked range) | {"kind":"marked"} | {"kind":"all"}.
Command shapes (only these):
play{from?} pause seek{to:anchor}|{by:sec} delete{range} keep{range} split{at:anchor} markIn{at} markOut{at} clearMarks
speed{value|factor,range} volume{value|factor,range} mute{value:bool,range} filter{value:"none|gray|sepia|film|fresh|vivid",range}
adjust{key:"b|c|s|t|v",delta:±1,range} blur{value,range} mosaic{value,range} kenburns{value,range} zoom{value|factor,range} rotate{deg:90|-90|180,range} flip{range}
transition{value:"black|white|blur|none",seg?} fade{in?:sec,out?:sec} freeze{at:anchor,dur:sec} duplicate{range} move{seg:n,to:"first"|"last"|{before:n}|{after:n}} swap{a,b}
text{text,style:"caption|title",range?} sticker{emoji,name,range?} editText{text} clearText{all:bool,kind:"text|sticker"} textStyle{pos?:"top|middle|bottom",size?:1.25|0.8,color?:"#hex",colorName?}
ratio{value:"original|16:9|9:16|1:1|4:5|3:4|4:3"} bg{value:"blur"|"#hex",name} fit{value:"cover|contain"} denoise{value} exportSettings{height?,fps?}
music{action:"remove|volume|fade",value?|factor?} removeSilence{level:"light|normal|strong"} exportVideo{audioOnly?} snapshot undo redo
Return only JSON: {"commands":[...]} ; if the request is not an editing instruction return {"commands":[]}.
Request: ${JSON.stringify(text)}`;
  const out = await ai.json(prompt, { modelTier: 'quick' });
  const list = out && Array.isArray(out.commands) ? out.commands : [];
  return list.filter((c) => c && AI_TYPES.includes(c.type)).map((c) => (c.text ? { ...c, text: String(c.text).slice(0, 80) } : c)).slice(0, 6);
}

async function run(text, { startT = null, how = '打字' } = {}) {
  const said = String(text || '').trim();
  if (!said) return;
  const li = logStart(said, how);
  let { commands, unknown } = parse(said);
  if (!commands.length && ai) {
    if (aiOk) {
      try { commands = await aiParse(said); unknown = []; } catch (e) { commands = []; }
    } else {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn ai';
      b.textContent = '讓 Claude 試著理解這句';
      b.addEventListener('click', async () => {
        b.disabled = true;
        b.textContent = '理解中…';
        try {
          const cmds = await aiParse(said);
          aiOk = true;
          b.remove();
          if (!cmds.length) { logResult(li, { ok: false, msg: 'Claude 也看不出要怎麼剪' }); return; }
          for (const c of cmds) {
            // eslint-disable-next-line no-await-in-loop
            const r = await execute(c, startT);
            logResult(li, r);
            toast(r.msg, !r.ok);
            if (!r.ok) break;
          }
        } catch (e) {
          b.textContent = e && e.code === 'not_granted' ? '沒有開啟 Claude 權限' : '沒辦法連到 Claude';
          if (e && e.code === 'not_granted') ai = null;
        }
      });
      logResult(li, { ok: false, msg: `聽不懂「${unknown.join('、') || said}」` });
      li.appendChild(b);
      beep(false);
      toast(`聽不懂「${said}」`, true);
      return;
    }
  }
  if (!commands.length) {
    const r = { ok: false, msg: `聽不懂「${unknown.join('、') || said}」，說「可以說什麼」看指令` };
    logResult(li, r);
    toast(r.msg, true);
    beep(false);
    return;
  }
  let last = null;
  for (const cmd of commands) {
    // eslint-disable-next-line no-await-in-loop
    last = await execute(cmd, startT);
    logResult(li, last);
    if (!last.ok) break;
  }
  if (unknown.length && last && last.ok) logResult(li, { ok: false, msg: `沒聽懂的部分：「${unknown.join('、')}」` });
  if (last) { toast(last.msg || '', !last.ok); beep(last.ok); }
}

// ---------- 麥克風 ----------
const speechHandlers = {
  onSpeechStart: () => {
    // 講「這裡切」時，以開始講話的那一刻為準（辨識會慢半拍）
    speechT = engine.playing ? Math.max(0, engine.t - 0.3) : engine.t;
  },
  onPartial: (t) => {
    $('heard').textContent = t;
    $('heard').classList.add('live');
  },
  onFinal: (alts) => {
    const pick = alts.find((a) => { const p = parse(a); return p.commands.length && !p.unknown.length; })
        || alts.find((a) => parse(a).commands.length) || alts[0];
    $('heard').textContent = pick;
    $('heard').classList.remove('live');
    const t = speechT;
    speechT = null;
    run(pick, { startT: t, how: '語音' });
  },
  onState: (state) => {
    listening = state === 'listening';
    $('micBtn').setAttribute('aria-pressed', String(listening));
    $('micBtn').setAttribute('aria-label', listening ? '停止聽指令' : '開始聽指令');
    $('micState').textContent = listening ? '聽你說…' : '按一下麥克風開始';
  },
  onError: (m) => { toast(m, true); $('micState').textContent = m; },
};

function stopMic() { if (speech && listening) speech.stop(); }

function toggleMic() {
  if (!speech) {
    if (!inClaude && webSpeechSupported()) speech = createWebSpeech(speechHandlers);
    else { toast(inClaude ? '語音還在準備，或這個瀏覽器不支援；可以先用打字' : '這個瀏覽器不支援語音辨識，請用 Chrome、Edge 或 Safari；也可以打字', true); return; }
  }
  engine.ensureAudio();
  if (engine.ac.state === 'suspended') engine.ac.resume().catch(() => {});
  if (listening) speech.stop(); else speech.start();
}

// ---------- 畫面更新 ----------
function drawTime() {
  const T = engine.total;
  $('time').innerHTML = `${fmt(engine.t)} <b>/ ${fmt(T)}</b>`;
  drawTimeline();
}

function updatePlay() {
  const { playing } = engine;
  $('playBtn').setAttribute('aria-label', playing ? '暫停' : '播放');
  $('playIcon').innerHTML = playing ? '<path d="M6.5 4.5h4v15h-4zm7 0h4v15h-4z"/>' : '<path d="M7 4.5v15l12-7.5z"/>';
}

function drawMarks() {
  const { in: a, out: b } = marks;
  let txt = '';
  if (a != null && b != null) txt = `選取 ${fmt(Math.min(a, b))}–${fmt(Math.max(a, b))}`;
  else if (a != null) txt = `起點 ${fmt(a)}`;
  $('markInfo').textContent = txt;
  drawTimeline();
}

function refresh() {
  const has = P.segments.length > 0;
  $('empty').hidden = has || engine.sources.size > 0;
  $('stage').classList.toggle('has-video', has);
  $('playBtn').disabled = !has;
  $('exportBtn').disabled = !has;
  const vids = engine.videos();
  const caps = P.overlays.filter((o) => o.kind !== 'sticker').length;
  const st = P.overlays.filter((o) => o.kind === 'sticker').length;
  $('fileInfo').textContent = vids.length ? `${vids.map((v) => v.name).join('、')}${P.music ? ` · 音樂：${engine.src(P.music.src).name}` : ''}` : '還沒有影片';
  const { w, h } = has ? engine.outputSize() : { w: 0, h: 0 };
  $('tlInfo').textContent = has ? `${P.segments.length} 段 · ${fmt(engine.total)} · ${w}×${h}${caps ? ` · 字幕 ${caps}` : ''}${st ? ` · 貼紙 ${st}` : ''}${P.fadeIn ? ' · 淡入' : ''}${P.fadeOut ? ' · 淡出' : ''}${P.denoise ? ' · 降噪' : ''}` : '時間軸（還沒有影片）';
  $('ratioSel').value = P.ratio;
  $('qualitySel').value = String(P.out.height);
  drawTime();
  drawMarks();
}

// 時間軸
const tl = $('tl');
const tctx = tl.getContext('2d');
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
let colors = null;
const readColors = () => {
  const probe = document.createElement('span');
  document.body.appendChild(probe);
  const get = (v) => { probe.style.color = `var(${v})`; return getComputedStyle(probe).color; };
  colors = {
    ink: get('--ink'), mute: get('--mute'), line: get('--line'), chip: get('--chip'), panel: get('--panel'), accent: css('--accent') || '#ff4a1c',
  };
  probe.remove();
};
function drawTimeline() {
  if (!colors) readColors();
  const dpr = window.devicePixelRatio || 1;
  const W = tl.clientWidth;
  const H = tl.clientHeight;
  if (tl.width !== Math.round(W * dpr) || tl.height !== Math.round(H * dpr)) { tl.width = Math.round(W * dpr); tl.height = Math.round(H * dpr); }
  tctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  tctx.clearRect(0, 0, W, H);
  const segs = P.segments;
  const T = TL.total(segs);
  if (!segs.length || !T) {
    tctx.fillStyle = colors.mute;
    tctx.font = `14px ${css('--font')}`;
    tctx.fillText('加入影片後，片段會排在這裡', 14, H / 2 + 5);
    return;
  }
  const pad = 6;
  const top = 8;
  const bh = H - 38;
  const x = (t) => pad + (t / T) * (W - pad * 2);
  const st = TL.starts(segs);
  segs.forEach((seg, i) => {
    const x0 = x(st[i]) + 1;
    const x1 = x(st[i + 1]) - 1;
    tctx.fillStyle = i % 2 ? colors.line : colors.chip;
    tctx.fillRect(x0, top, Math.max(1, x1 - x0), bh);
    const src = engine.src(seg.src);
    const wave = src && src.wave;
    tctx.fillStyle = colors.mute;
    if (seg.hold != null) {
      tctx.globalAlpha = 0.35;
      for (let k = x0; k < x1; k += 6) tctx.fillRect(k, top, 2, bh);
      tctx.globalAlpha = 1;
    } else if (wave && wave.peak.length) {
      const mid = top + bh / 2;
      for (let px = Math.floor(x0); px < x1; px += 2) {
        const ta = ((px - pad) / (W - pad * 2)) * T - st[i];
        const tb = ta + (2 / (W - pad * 2)) * T;
        const sa = seg.start + ta * seg.speed;
        const sb = seg.start + tb * seg.speed;
        let pk = 0;
        for (let k = Math.floor(sa / wave.step); k <= Math.floor(sb / wave.step) && k < wave.peak.length; k += 1) if (k >= 0 && wave.peak[k] > pk) pk = wave.peak[k];
        const hh = Math.max(1, Math.min(1, pk * 1.6) * (bh / 2 - 4)) * (seg.muted ? 0.15 : 1);
        tctx.fillRect(px, mid - hh, 1.4, hh * 2);
      }
    }
    if (x1 - x0 > 22) {
      tctx.fillStyle = colors.ink;
      tctx.font = `700 12px ${css('--font')}`;
      const tags = [String(i + 1)];
      if (seg.speed !== 1) tags.push(`${seg.speed}x`);
      if (seg.hold != null) tags.push('定格');
      if (seg.muted) tags.push('靜音');
      if (seg.filter !== 'none') tags.push({ gray: '黑白', sepia: '復古', film: '電影', fresh: '日系', vivid: '鮮豔' }[seg.filter]);
      let label = tags.join(' ');
      while (label.length > 1 && tctx.measureText(label).width > x1 - x0 - 8) label = label.slice(0, -1);
      tctx.fillText(label, x0 + 4, top + 14);
    }
    if (seg.trans && seg.trans !== 'none' && i > 0) {
      tctx.fillStyle = colors.accent;
      tctx.beginPath();
      const cx = x(st[i]);
      tctx.moveTo(cx, top + bh / 2 - 7); tctx.lineTo(cx + 6, top + bh / 2); tctx.lineTo(cx, top + bh / 2 + 7); tctx.lineTo(cx - 6, top + bh / 2);
      tctx.fill();
    }
  });
  // 字幕、貼紙
  P.overlays.forEach((o) => {
    TL.outputPieces(segs, o.src, o.from, o.to).forEach(([a, b]) => {
      tctx.fillStyle = o.kind === 'sticker' ? '#ff6fae' : '#ffc400';
      tctx.fillRect(x(a), top + bh + (o.kind === 'sticker' ? 11 : 4), Math.max(2, x(b) - x(a)), 5);
    });
  });
  // 淡入淡出
  tctx.fillStyle = '#000';
  tctx.globalAlpha = 0.35;
  if (P.fadeIn) tctx.fillRect(x(0), top, x(Math.min(T, P.fadeIn)) - x(0), bh);
  if (P.fadeOut) tctx.fillRect(x(Math.max(0, T - P.fadeOut)), top, x(T) - x(Math.max(0, T - P.fadeOut)), bh);
  tctx.globalAlpha = 1;
  // 標記
  if (marks.in != null) {
    const a = x(marks.in);
    const b = marks.out != null ? x(marks.out) : a;
    tctx.fillStyle = colors.accent;
    tctx.globalAlpha = 0.22;
    tctx.fillRect(Math.min(a, b), top, Math.abs(b - a), bh);
    tctx.globalAlpha = 1;
    tctx.fillRect(a - 1, top - 4, 2, bh + 8);
    if (marks.out != null) tctx.fillRect(b - 1, top - 4, 2, bh + 8);
  }
  // 播放位置
  const px = x(Math.min(engine.t, T));
  tctx.fillStyle = colors.accent;
  tctx.fillRect(px - 1, 2, 3, H - 6);
  tctx.beginPath();
  tctx.moveTo(px - 6, 2); tctx.lineTo(px + 7, 2); tctx.lineTo(px + 0.5, 10);
  tctx.fill();
  tctx.fillStyle = colors.mute;
  tctx.font = `12px ${css('--font')}`;
  tctx.fillText('0:00', pad, H - 4);
  const end = fmt(T);
  tctx.fillText(end, W - pad - tctx.measureText(end).width, H - 4);
}
new ResizeObserver(() => drawTimeline()).observe(tl);
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { colors = null; drawTimeline(); });
new MutationObserver(() => { colors = null; drawTimeline(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

let dragging = false;
const seekFromPointer = (e) => {
  const r = tl.getBoundingClientRect();
  const T = TL.total(P.segments);
  if (!T) return;
  const f = Math.min(1, Math.max(0, (e.clientX - r.left - 6) / (r.width - 12)));
  engine.seek(f * T);
};
tl.addEventListener('pointerdown', (e) => { dragging = true; tl.setPointerCapture(e.pointerId); seekFromPointer(e); });
tl.addEventListener('pointermove', (e) => { if (dragging) seekFromPointer(e); });
tl.addEventListener('pointerup', () => { dragging = false; });

// 功能表
function renderFeatures() {
  const c = counts();
  $('helpCount').innerHTML = `剪映拆成 ${c.total} 項功能：<b>${c.done + c.lite}</b> 項可以用講的${c.lite ? `（其中 ${c.lite} 項是簡易版）` : ''}，${c.later} 項之後再做`;
  $('features').innerHTML = FEATURES.map((cat) => `<section class="cat"><h3>${esc(cat.cat)}</h3>${cat.items.map((f) => `
      <div class="feat ${f.status}">
        <div class="feat-name">${esc(f.name)}<span class="tag ${f.status}">${STATUS_NAME[f.status]}</span></div>
        ${f.note ? `<p class="feat-note">${esc(f.note)}</p>` : ''}
        ${f.say ? `<div class="chips">${f.say.map((s) => `<button type="button" class="chip" data-say="${esc(s)}">${esc(s)}</button>`).join('')}</div>` : ''}
      </div>`).join('')}</section>`).join('');
}
$('features').addEventListener('click', (e) => {
  const b = e.target.closest('[data-say]');
  if (!b) return;
  engine.ensureAudio();
  run(b.dataset.say, { how: '點選' });
  $('stage').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
});
$('showLater').addEventListener('change', (e) => $('features').classList.toggle('show-later', e.target.checked));

// ---------- 事件 ----------
$('addBtn').addEventListener('click', () => $('fileVideo').click());
$('pickBtn').addEventListener('click', () => $('fileVideo').click());
$('fileVideo').addEventListener('change', (e) => { const f = e.target.files; if (f && f.length) addFiles(f, 'video'); e.target.value = ''; });
$('fileAudio').addEventListener('change', (e) => { const f = e.target.files; if (f && f.length) addFiles(f, 'audio'); e.target.value = ''; });
$('exportBtn').addEventListener('click', () => { engine.ensureAudio(); startExport({ audioOnly: false }).then((r) => { if (!r.ok) toast(r.msg, true); }); });
$('playBtn').addEventListener('click', () => { engine.toggle(); });
$('micBtn').addEventListener('click', toggleMic);
$('typed').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = $('cmd').value;
  $('cmd').value = '';
  engine.ensureAudio();
  run(v, { how: '打字' });
});
$('sampleBtn').addEventListener('click', async () => {
  if (typeof MediaRecorder === 'undefined') { toast('這個瀏覽器不能產生範例影片', true); return; }
  $('sampleBtn').disabled = true;
  setBusy('錄製範例影片（12 秒）…', 0);
  try {
    const file = await makeSample((f) => setBusy('錄製範例影片（12 秒）…', f));
    setBusy(null);
    await addFiles([file], 'video');
    toast('範例影片好了：試試說「剪掉沒講話的地方」');
  } catch (err) {
    setBusy(null);
    toast(`範例影片做不出來：${err.message}`, true);
  }
  $('sampleBtn').disabled = false;
});
$('ratioSel').addEventListener('change', (e) => run(e.target.value === 'original' ? '原始比例' : `畫面比例改成 ${e.target.value}`, { how: '選單' }));
$('qualitySel').addEventListener('change', (e) => run(`解析度 ${e.target.value}`, { how: '選單' }));
$('dlgCancel').addEventListener('click', () => {
  if (exportAbort) exportAbort.abort();
  $('exportDlg').hidden = true;
});
$('dlgSave').addEventListener('click', async () => {
  if (!lastExport) return;
  try {
    await saveFile(lastExport.blob, lastExport.filename);
    $('dlgText').textContent = '已存檔。';
  } catch (err) {
    const code = err && err.code;
    $('dlgText').textContent = code === 'declined' ? '沒有存檔（你按了取消）' : `沒辦法存檔：${(err && err.message) || code}`;
  }
});

const stage = $('stage');
['dragenter', 'dragover'].forEach((ev) => document.addEventListener(ev, (e) => { e.preventDefault(); stage.classList.add('drag'); }));
['dragleave', 'drop'].forEach((ev) => document.addEventListener(ev, (e) => { e.preventDefault(); if (ev === 'drop' || e.target === document.documentElement) stage.classList.remove('drag'); }));
document.addEventListener('drop', (e) => {
  const files = [...(e.dataTransfer ? e.dataTransfer.files : [])];
  const vids = files.filter((f) => !/^audio\//.test(f.type));
  const auds = files.filter((f) => /^audio\//.test(f.type));
  engine.ensureAudio();
  if (vids.length) addFiles(vids, 'video');
  if (auds.length) addFiles(auds.slice(0, 1), 'audio');
});
stage.addEventListener('click', (e) => { if (P.segments.length && e.target.id === 'screen') engine.toggle(); });

document.addEventListener('keydown', (e) => {
  if (e.target.closest('input,select,textarea') || e.altKey) return;
  const mod = e.metaKey || e.ctrlKey;
  let say = null;
  if (mod && e.key.toLowerCase() === 'z') say = e.shiftKey ? '重做' : '復原';
  else if (mod) return;
  else if (e.key === ' ') { e.preventDefault(); if (P.segments.length) engine.toggle(); return; } else if (e.key === 'm' || e.key === 'M') { toggleMic(); return; } else if (e.key === 'i' || e.key === 'I') say = '起點';
  else if (e.key === 'o' || e.key === 'O') say = '終點';
  else if (e.key === 's' || e.key === 'S') say = '在這裡切一刀';
  else if (e.key === 'Delete' || e.key === 'Backspace') say = '刪掉這段';
  else if (e.key === 'ArrowRight') { engine.seek(engine.t + (e.shiftKey ? 5 : 1)); return; } else if (e.key === 'ArrowLeft') { engine.seek(engine.t - (e.shiftKey ? 5 : 1)); return; }
  if (say) { e.preventDefault(); run(say, { how: '快捷鍵' }); }
});

// ---------- 開始 ----------
renderFeatures();
engine.setProject(P);
refresh();
if (!inClaude && !webSpeechSupported()) {
  $('micState').textContent = '這個瀏覽器不支援語音';
  $('heard').textContent = '請用 Chrome、Edge 或 Safari，或在下面打字';
}
if (inClaude) {
  $('micState').textContent = '語音準備中…';
  createClaudeDictation(speechHandlers).then((d) => {
    speech = d;
    $('micState').textContent = d ? '按一下麥克風開始' : '這裡不能用語音，請打字';
    if (!d) $('micBtn').disabled = true;
  });
  window.claude.use('downloads').then((d) => { downloads = d; }).catch(() => {});
  window.claude.use('sample').then((s) => { ai = s; }).catch(() => {});
}
// 給自動測試用：跟說一句話一樣
window.voiceCut = {
  run: (t, opts) => run(t, opts), engine, get project() { return P; }, get marks() { return marks; },
};
