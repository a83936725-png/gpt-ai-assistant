/* 語音剪輯：沒有影片也能試。在瀏覽器裡錄一支 12 秒的範例影片：
 * 畫面有大大的秒數和顏色，聲音是「講話 → 安靜 → 講話」交錯，剛好拿來試「剪掉沒講話的地方」。
 */
import { fixWebmDuration, pickMime } from './exporter.js';

const SCENES = ['#ff4a1c', '#1c6bff', '#12a150', '#7a3cff'];
const TALK = [[0, 2.6], [4.6, 7.2], [9.2, 12]]; // 有聲音的時間

export async function makeSample(onProgress, seconds = 12) {
  const W = 1280;
  const H = 720;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const AC = window.AudioContext || window.webkitAudioContext;
  const ac = new AC();
  if (ac.state === 'suspended') await ac.resume().catch(() => {});
  const dest = ac.createMediaStreamDestination();
  const t0 = ac.currentTime + 0.15;
  // 像講話的聲音：音高一直變、音量一下大一下小
  TALK.forEach(([a, b]) => {
    const osc = ac.createOscillator();
    const osc2 = ac.createOscillator();
    const g = ac.createGain();
    osc.type = 'sawtooth';
    osc2.type = 'triangle';
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1400;
    g.gain.setValueAtTime(0, t0 + a);
    for (let x = a; x < b; x += 0.18) {
      osc.frequency.setValueAtTime(140 + 70 * Math.sin(x * 7) + 40 * Math.sin(x * 2.3), t0 + x);
      osc2.frequency.setValueAtTime(280 + 90 * Math.cos(x * 5), t0 + x);
      g.gain.linearRampToValueAtTime(0.12 + 0.1 * Math.abs(Math.sin(x * 11)), t0 + x + 0.06);
    }
    g.gain.linearRampToValueAtTime(0, t0 + b);
    osc.connect(lp); osc2.connect(lp); lp.connect(g); g.connect(dest);
    osc.start(t0 + a); osc2.start(t0 + a);
    osc.stop(t0 + b + 0.05); osc2.stop(t0 + b + 0.05);
  });

  const stream = new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]);
  const mime = pickMime(false);
  const rec = new MediaRecorder(stream, { mimeType: mime || undefined, videoBitsPerSecond: 4e6 });
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const stopped = new Promise((resolve) => { rec.onstop = resolve; });

  const draw = (t) => {
    const scene = Math.min(SCENES.length - 1, Math.floor(t / 3));
    ctx.fillStyle = SCENES[scene];
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath();
    ctx.arc(W * (0.15 + 0.7 * ((t % 3) / 3)), H * 0.78, 90, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.font = '900 260px system-ui,sans-serif';
    ctx.fillText(`${Math.floor(t)}`, W / 2, H * 0.52);
    ctx.font = '700 54px "PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif';
    const talking = TALK.some(([a, b]) => t >= a && t < b);
    ctx.fillText(`第 ${scene + 1} 幕 · ${talking ? '有人在講話' : '（安靜）'}`, W / 2, H * 0.66);
    ctx.font = '500 34px system-ui,sans-serif';
    ctx.fillText(`${t.toFixed(1)} 秒`, W / 2, H * 0.9);
  };

  draw(0);
  rec.start(500);
  const start = performance.now() + 150;
  await new Promise((resolve) => {
    const step = () => {
      const t = Math.max(0, (performance.now() - start) / 1000);
      draw(Math.min(t, seconds - 0.01));
      if (onProgress) onProgress(Math.min(1, t / seconds));
      if (t >= seconds) { resolve(); return; }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  rec.stop();
  await stopped;
  stream.getTracks().forEach((t) => t.stop());
  ac.close().catch(() => {});
  const type = (mime || 'video/webm').split(';')[0];
  let blob = new Blob(chunks, { type });
  if (/webm/.test(type)) blob = await fixWebmDuration(blob, seconds * 1000);
  return new File([blob], `範例影片.${/mp4/.test(type) ? 'mp4' : 'webm'}`, { type });
}
