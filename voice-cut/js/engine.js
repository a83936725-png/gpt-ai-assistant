/* 語音剪輯：播放引擎。
 *   - 每個素材一個隱藏的 <video>/<audio>，聲音接進 Web Audio（音量、靜音、降噪、淡入淡出、背景音樂）
 *   - 照時間軸一段一段播：同一支影片接續的段落直接播下去，跳段時先暫停錄影、跳好再繼續（匯出時才不會有跳針）
 *   - 每一格都畫到 canvas 上（render.js），預覽和匯出一模一樣
 */
import * as TL from './timeline.js';
import { drawFrame, outputSize } from './render.js';

const TRANS_DUR = 0.6; // 轉場長度（秒），接點前後各一半

function seekTo(el, time) {
  return new Promise((resolve) => {
    if (Math.abs(el.currentTime - time) < 0.002 && el.readyState >= 2) { resolve(); return; }
    let done = false;
    let timer = null;
    const finish = () => {
      if (done) return;
      done = true;
      el.removeEventListener('seeked', finish);
      clearTimeout(timer);
      resolve();
    };
    timer = setTimeout(finish, 4000);
    el.addEventListener('seeked', finish);
    el.currentTime = time;
  });
}

function once(el, events, ms = 15000) {
  return new Promise((resolve, reject) => {
    let t = null;
    const handlers = {};
    const off = () => { events.forEach((e) => el.removeEventListener(e, handlers.ok)); el.removeEventListener('error', handlers.bad); clearTimeout(t); };
    handlers.ok = () => { off(); resolve(); };
    handlers.bad = () => { off(); reject(new Error('這個檔案瀏覽器打不開（格式不支援）')); };
    t = setTimeout(() => { off(); resolve(); }, ms);
    events.forEach((e) => el.addEventListener(e, handlers.ok));
    el.addEventListener('error', handlers.bad);
  });
}

/** 錄影產生的 webm 常常沒有長度（Infinity），跳到很後面讓瀏覽器算出來 */
async function fixDuration(el) {
  if (Number.isFinite(el.duration) && el.duration > 0) return;
  await new Promise((resolve) => {
    const t = setTimeout(resolve, 5000);
    const on = () => { if (Number.isFinite(el.duration)) { clearTimeout(t); el.removeEventListener('durationchange', on); resolve(); } };
    el.addEventListener('durationchange', on);
    el.currentTime = 1e7;
  });
  await seekTo(el, 0);
}

export class Engine {
  constructor(canvas, hooks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.hooks = hooks; // onTime(t) onState() onEnded() onError(msg)
    this.sources = new Map();
    this.project = null;
    this.st = [0];
    this.t = 0;
    this.idx = 0;
    this.playing = false;
    this.switching = false;
    this.token = 0;
    this.dirty = true;
    this.previewHeight = 540;
    this.recordHooks = null;
    this.endedWaiters = [];
    this.scratch = document.createElement('canvas');
    this.bgScratch = document.createElement('canvas');
    this.shelf = document.createElement('div');
    this.shelf.setAttribute('aria-hidden', 'true');
    this.shelf.style.cssText = 'position:fixed;left:-10px;top:-10px;width:2px;height:2px;overflow:hidden;opacity:0;pointer-events:none';
    document.body.appendChild(this.shelf);
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  // ---------- 聲音 ----------
  ensureAudio() {
    if (this.ac) return this.ac;
    const AC = window.AudioContext || window.webkitAudioContext;
    const ac = new AC();
    this.ac = ac;
    this.mix = ac.createGain(); // 影片原聲
    this.dry = ac.createGain();
    this.wet = ac.createGain();
    this.wet.gain.value = 0;
    const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 95;
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 7600;
    const presence = ac.createBiquadFilter(); presence.type = 'peaking'; presence.frequency.value = 2800; presence.gain.value = 3.5; presence.Q.value = 0.9;
    const comp = ac.createDynamicsCompressor(); comp.threshold.value = -26; comp.ratio.value = 3.2; comp.attack.value = 0.008; comp.release.value = 0.2;
    this.mix.connect(this.dry);
    this.mix.connect(hp); hp.connect(lp); lp.connect(presence); presence.connect(comp); comp.connect(this.wet);
    this.musicBus = ac.createGain();
    this.fade = ac.createGain(); // 淡入淡出、轉場
    this.dry.connect(this.fade); this.wet.connect(this.fade); this.musicBus.connect(this.fade);
    this.master = ac.createGain();
    this.fade.connect(this.master);
    this.monitor = ac.createGain();
    this.master.connect(this.monitor);
    this.monitor.connect(ac.destination);
    this.recDest = ac.createMediaStreamDestination();
    this.master.connect(this.recDest);
    return ac;
  }

  setGain(node, v) {
    if (!node || !this.ac) return;
    const g = node.gain;
    if (Math.abs(g.value - v) < 0.001) return;
    g.setTargetAtTime(v, this.ac.currentTime, 0.012);
  }

  setMonitor(v) { this.ensureAudio(); this.monitor.gain.value = v; }

  // ---------- 素材 ----------
  async addSource(file) {
    this.ensureAudio();
    const kind = /^audio\//.test(file.type) || /\.(mp3|m4a|aac|wav|ogg|flac)$/i.test(file.name) ? 'audio' : 'video';
    const url = URL.createObjectURL(file);
    const el = document.createElement(kind);
    el.preload = 'auto';
    el.playsInline = true;
    el.setAttribute('playsinline', '');
    el.src = url;
    this.shelf.appendChild(el);
    try {
      await once(el, ['loadedmetadata']);
      await fixDuration(el);
      if (kind === 'video') await once(el, ['loadeddata', 'canplay'], 8000);
    } catch (err) {
      el.remove();
      URL.revokeObjectURL(url);
      throw err;
    }
    if (kind === 'video' && !el.videoWidth) {
      el.remove();
      throw new Error('這支影片的畫面瀏覽器解不開（可能是 HEVC／H.265），請先轉成 H.264 的 MP4');
    }
    const node = this.ac.createMediaElementSource(el);
    const gain = this.ac.createGain();
    node.connect(gain);
    gain.connect(kind === 'audio' ? this.musicBus : this.mix);
    const src = {
      id: TL.newId(kind === 'audio' ? 'm' : 'v'), kind, name: file.name, file, url, el, gain, duration: el.duration || 0, w: el.videoWidth, h: el.videoHeight, wave: null,
    };
    this.sources.set(src.id, src);
    return src;
  }

  src(id) { return this.sources.get(id); }

  // ---------- 時間軸 ----------
  get total() { return this.st[this.st.length - 1] || 0; }

  setProject(P, { keepPlaying = true } = {}) {
    this.project = P;
    this.st = TL.starts(P.segments);
    const T = this.total;
    if (this.t > T) this.t = T;
    const g = this.ac && this.wet;
    if (g) { this.setGain(this.wet, P.denoise ? 1 : 0); this.setGain(this.dry, P.denoise ? 0 : 1); }
    this.resize();
    if (!P.segments.length) { this.pause(); this.dirty = true; return Promise.resolve(); }
    if (this.playing && keepPlaying) {
      const loc = TL.locate(P.segments, this.t);
      return this.enter(loc.index, loc.offset, true);
    }
    return this.seek(this.t);
  }

  /** 預覽用小一點的畫布；匯出時改成真正的大小 */
  resize(height = this.previewHeight) {
    if (!this.project) return;
    const first = this.project.segments[0];
    const { w, h } = outputSize(this.project, first ? this.src(first.src) : null, height);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.dirty = true;
      if (this.hooks.onResize) this.hooks.onResize(w, h);
    }
  }

  outputSize() {
    const first = this.project.segments[0];
    return outputSize(this.project, first ? this.src(first.src) : null, this.project.out.height);
  }

  videos() { return [...this.sources.values()].filter((s) => s.kind === 'video'); }

  // ---------- 播放 ----------
  async play() {
    if (!this.project || !this.project.segments.length) return;
    this.ensureAudio();
    if (this.ac.state === 'suspended') { try { await this.ac.resume(); } catch (e) { /* 需要使用者點一下 */ } }
    if (this.t >= this.total - 0.05) this.t = 0;
    const loc = TL.locate(this.project.segments, this.t);
    this.playing = true;
    if (this.hooks.onState) this.hooks.onState();
    await this.enter(loc.index, loc.offset, true);
  }

  pause() {
    const was = this.playing;
    this.playing = false;
    this.token += 1;
    this.switching = false;
    this.sources.forEach((s) => { if (!s.el.paused) s.el.pause(); });
    this.dirty = true;
    if (was && this.hooks.onState) this.hooks.onState();
  }

  toggle() { return this.playing ? this.pause() : this.play(); }

  async seek(t) {
    if (!this.project) return;
    const segs = this.project.segments;
    this.t = Math.min(Math.max(0, t), this.total);
    if (!segs.length) { this.dirty = true; return; }
    const loc = TL.locate(segs, this.t);
    this.idx = loc.index;
    if (this.playing) { await this.enter(loc.index, loc.offset, true); return; }
    const tok = ++this.token;
    const s = this.src(loc.seg.src);
    if (s) await seekTo(s.el, loc.srcTime);
    if (tok !== this.token) return;
    this.dirty = true;
    if (this.hooks.onTime) this.hooks.onTime(this.t);
  }

  /** 進到第 i 段的 offset 秒（跳段時用） */
  async enter(i, offset, play) {
    const segs = this.project.segments;
    const seg = segs[i];
    if (!seg) return;
    const tok = ++this.token;
    this.switching = true;
    if (this.recordHooks) this.recordHooks.pause();
    this.idx = i;
    const s = this.src(seg.src);
    this.sources.forEach((o) => { if (o !== s && o.kind === 'video' && !o.el.paused) o.el.pause(); });
    if (this.musicEl && !this.musicEl.paused) this.musicEl.pause();
    if (!s.el.paused) s.el.pause();
    const target = seg.hold != null ? seg.hold : seg.start + offset * (seg.speed || 1);
    await seekTo(s.el, target);
    if (tok !== this.token) return;
    this.t = this.st[i] + offset;
    this.applyAudio(seg, true);
    this.draw();
    if (play) {
      if (seg.hold != null) {
        this.holdWall = performance.now();
        this.holdOff = offset;
      } else {
        s.el.playbackRate = seg.speed || 1;
        try { await s.el.play(); } catch (err) {
          if (tok !== this.token) return;
          this.playing = false;
          this.switching = false;
          if (this.hooks.onError) this.hooks.onError('瀏覽器擋下播放：請先點一下畫面或播放鍵');
          if (this.hooks.onState) this.hooks.onState();
          return;
        }
        if (tok !== this.token) return;
      }
    }
    this.switching = false;
    this.syncMusic(true);
    if (this.recordHooks) this.recordHooks.resume();
  }

  next(now) {
    const segs = this.project.segments;
    const prev = segs[this.idx];
    const i = this.idx + 1;
    if (i >= segs.length) { this.finish(); return; }
    const nx = segs[i];
    const s = this.src(prev.src);
    const contiguous = prev.hold == null && nx.hold == null && nx.src === prev.src && Math.abs(nx.start - prev.end) < 0.05 && !s.el.paused;
    if (contiguous) {
      this.idx = i;
      s.el.playbackRate = nx.speed || 1;
      this.applyAudio(nx);
      return;
    }
    this.enter(i, 0, true).catch(() => {});
    if (now) this.holdWall = now;
  }

  finish() {
    this.pause();
    this.t = this.total;
    this.dirty = true;
    if (this.hooks.onTime) this.hooks.onTime(this.t);
    if (this.hooks.onEnded) this.hooks.onEnded();
    const w = this.endedWaiters;
    this.endedWaiters = [];
    w.forEach((f) => f());
  }

  whenEnded() { return new Promise((resolve) => { this.endedWaiters.push(resolve); }); }

  tick(now) {
    const segs = this.project.segments;
    const seg = segs[this.idx];
    if (!seg) { this.finish(); return; }
    if (seg.hold != null) {
      const off = this.holdOff + (now - this.holdWall) / 1000;
      if (off >= TL.segDur(seg)) { this.next(now); return; }
      this.t = this.st[this.idx] + off;
    } else {
      const { el } = this.src(seg.src);
      const ct = el.currentTime;
      if (ct >= seg.end - 0.025 || el.ended) { this.next(now); return; }
      this.t = this.st[this.idx] + Math.max(0, ct - seg.start) / (seg.speed || 1);
    }
    this.applyAudio(seg);
    this.syncMusic(false);
    if (this.hooks.onTime) this.hooks.onTime(this.t);
  }

  loop(now) {
    requestAnimationFrame(this.loop);
    if (!this.project) return;
    if (this.playing && !this.switching && this.project.segments.length) this.tick(now);
    if (this.playing || this.dirty) { this.draw(); this.dirty = false; }
  }

  // ---------- 淡入淡出、轉場 ----------
  effectsAt(t) {
    const P = this.project;
    const T = this.total;
    let black = 0;
    if (P.fadeIn > 0 && t < P.fadeIn) black = Math.max(black, 1 - t / P.fadeIn);
    if (P.fadeOut > 0 && t > T - P.fadeOut) black = Math.max(black, 1 - (T - t) / P.fadeOut);
    let trans = null;
    const segs = P.segments;
    const loc = TL.locate(segs, t);
    if (loc) {
      const half = TRANS_DUR / 2;
      const nx = segs[loc.index + 1];
      if (loc.seg.trans && loc.seg.trans !== 'none' && loc.index > 0 && t - loc.segStart < half) trans = { type: loc.seg.trans, k: 1 - (t - loc.segStart) / half };
      else if (nx && nx.trans && nx.trans !== 'none' && loc.segEnd - t < half) trans = { type: nx.trans, k: 1 - (loc.segEnd - t) / half };
    }
    return { black, trans, loc };
  }

  applyAudio(seg, now = false) {
    if (!this.ac) return;
    const s = this.src(seg.src);
    const v = seg.muted || seg.hold != null ? 0 : seg.volume;
    if (now) s.gain.gain.value = v; else this.setGain(s.gain, v);
    const { black, trans } = this.effectsAt(this.t);
    let f = 1 - black;
    if (trans && trans.type !== 'blur') f *= 1 - 0.85 * trans.k;
    this.setGain(this.fade, Math.max(0, f));
  }

  syncMusic(force) {
    const P = this.project;
    const m = P && P.music ? this.src(P.music.src) : null;
    if (this.musicEl && (!m || this.musicEl !== m.el)) { this.musicEl.pause(); this.musicEl = null; }
    if (!m) return;
    this.musicEl = m.el;
    const T = this.total;
    let vol = P.music.volume;
    if (P.music.fade && T - this.t < 3) vol *= Math.max(0, (T - this.t) / 3);
    this.setGain(m.gain, vol);
    if (!this.playing || this.switching) { if (!m.el.paused) m.el.pause(); return; }
    const want = m.duration ? this.t % m.duration : this.t;
    if (force || Math.abs(m.el.currentTime - want) > 0.35) m.el.currentTime = want;
    if (m.el.paused) m.el.play().catch(() => {});
  }

  // ---------- 畫 ----------
  draw() {
    const P = this.project;
    const W = this.canvas.width;
    const H = this.canvas.height;
    if (!P || !P.segments.length) {
      this.ctx.fillStyle = '#0b0b0c';
      this.ctx.fillRect(0, 0, W, H);
      return;
    }
    const { black, trans, loc } = this.effectsAt(this.t);
    const { seg } = loc;
    const s = this.src(seg.src);
    const veil = [];
    if (black > 0) veil.push({ color: '#000', alpha: black });
    let transBlur = 0;
    if (trans) {
      if (trans.type === 'white') veil.push({ color: '#fff', alpha: trans.k });
      else if (trans.type === 'blur') transBlur = 26 * trans.k;
      else veil.push({ color: '#000', alpha: trans.k });
    }
    drawFrame(this.ctx, {
      W,
      H,
      media: s && s.el,
      mw: s && s.w,
      mh: s && s.h,
      seg,
      progress: loc.offset / Math.max(0.001, TL.segDur(seg)),
      project: P,
      overlays: TL.overlaysAt(P.overlays, seg, loc.srcTime),
      veil,
      transBlur,
      scratch: this.scratch,
      bgScratch: this.bgScratch,
    });
  }

  /** 目前畫面存成 PNG（用匯出的大小） */
  async snapshot() {
    this.pause();
    const { w, h } = this.outputSize();
    const keepW = this.canvas.width;
    const keepH = this.canvas.height;
    this.canvas.width = w;
    this.canvas.height = h;
    const loc = TL.locate(this.project.segments, this.t);
    await seekTo(this.src(loc.seg.src).el, loc.srcTime);
    this.draw();
    const blob = await new Promise((resolve) => { this.canvas.toBlob(resolve, 'image/png'); });
    this.canvas.width = keepW;
    this.canvas.height = keepH;
    this.dirty = true;
    return blob;
  }
}
