import { describe, expect, test } from '@jest/globals';
import * as TL from '../js/timeline.js';
import {
  apply, fmt, newProject, resolveRange,
} from '../js/commands.js';
import { parseOne } from '../js/parse.js';
import {
  autoThreshold, envelope, findSilences, speechPhrases,
} from '../js/silence.js';

const shape = (segs) => segs.map((s) => [s.src, +s.start.toFixed(2), +s.end.toFixed(2)]);
const base = () => [TL.makeSegment('a', 0, 60)];

describe('時間軸', () => {
  test('切開、刪掉、只留', () => {
    const { segs, index } = TL.splitAt(base(), 10);
    expect(index).toBe(1);
    expect(shape(segs)).toEqual([['a', 0, 10], ['a', 10, 60]]);
    expect(shape(TL.deleteRange(base(), 10, 20))).toEqual([['a', 0, 10], ['a', 20, 60]]);
    expect(shape(TL.keepRange(base(), 5, 30))).toEqual([['a', 5, 30]]);
    expect(TL.total(TL.deleteRange(base(), 10, 20))).toBe(50);
  });

  test('變速後時間照比例算', () => {
    const segs = TL.patchRange(base(), 0, 20, (s) => ({ ...s, speed: 2 }));
    expect(TL.total(segs)).toBe(50); // 前 20 秒變 10 秒
    const loc = TL.locate(segs, 5);
    expect(loc.srcTime).toBe(10);
    // 在輸出第 5 秒切開，素材上是第 10 秒
    expect(shape(TL.splitAt(segs, 5).segs)).toEqual([['a', 0, 10], ['a', 10, 20], ['a', 20, 60]]);
  });

  test('移動、交換、複製、定格', () => {
    const three = TL.splitAt(TL.splitAt(base(), 20).segs, 40).segs;
    expect(shape(TL.moveSeg(three, 2, 0))).toEqual([['a', 40, 60], ['a', 0, 20], ['a', 20, 40]]);
    expect(shape(TL.swapSegs(three, 0, 1))).toEqual([['a', 20, 40], ['a', 0, 20], ['a', 40, 60]]);
    expect(TL.total(TL.duplicateRange(three, 0, 20))).toBe(80);
    const fr = TL.insertFreeze(base(), 10, 2);
    expect(TL.total(fr)).toBe(62);
    expect(fr[1].hold).toBe(10);
    expect(TL.locate(fr, 11).srcTime).toBe(10);
  });

  test('從素材挖掉時間（自動剪氣口）', () => {
    const segs = TL.removeSourceRanges(base(), 'a', [[5, 8], [30, 40]]);
    expect(shape(segs)).toEqual([['a', 0, 5], ['a', 8, 30], ['a', 40, 60]]);
  });

  test('輸出範圍 ↔ 素材範圍', () => {
    const segs = TL.deleteRange(base(), 10, 20);
    expect(TL.sourcePieces(segs, 8, 12)).toEqual([{ src: 'a', from: 8, to: 10 }, { src: 'a', from: 20, to: 22 }]);
    expect(TL.outputPieces(segs, 'a', 21, 23)).toEqual([[11, 13]]);
  });
});

describe('執行指令', () => {
  const project = () => ({ ...newProject(), segments: base() });
  const run = (P, text, ctx = {}) => apply(P, parseOne(text), { now: 0, marks: { in: null, out: null }, ...ctx });

  test('刪掉前五秒', () => {
    const r = run(project(), '剪掉前五秒');
    expect(TL.total(r.project.segments)).toBe(55);
    expect(r.msg).toContain('0:00.0–0:05.0');
  });

  test('只有一段時說「刪掉」會先問要刪哪裡，不會把整支影片刪光', () => {
    const r = run(project(), '刪掉');
    expect(r.error).toBeTruthy();
    expect(r.project).toBeUndefined();
  });

  test('起點、終點、刪掉這段', () => {
    let P = project();
    let marks = { in: null, out: null };
    marks = run(P, '起點', { now: 10, marks }).marks;
    marks = run(P, '終點', { now: 15, marks }).marks;
    expect(marks).toEqual({ in: 10, out: 15 });
    const r = run(P, '刪掉這段', { now: 15, marks });
    P = r.project;
    expect(TL.total(P.segments)).toBe(55);
    expect(r.marks).toEqual({ in: null, out: null });
  });

  test('沒有標記時，變速、濾鏡套用整支影片；有範圍只套那裡', () => {
    let r = run(project(), '黑白');
    expect(r.project.segments.every((s) => s.filter === 'gray')).toBe(true);
    r = run(project(), '十秒到二十秒兩倍速');
    expect(TL.total(r.project.segments)).toBe(55);
    expect(r.project.segments.map((s) => s.speed)).toEqual([1, 2, 1]);
  });

  test('字幕跟著畫面走：前面刪掉後字幕還在同一個畫面上', () => {
    let P = project();
    P = run(P, '加字幕 你好', { now: 20 }).project;
    expect(P.overlays).toHaveLength(1);
    expect(P.overlays[0]).toMatchObject({ src: 'a', from: 20, to: 23, text: '你好' });
    P = run(P, '剪掉前十秒').project;
    const loc = TL.locate(P.segments, 11);
    expect(TL.overlaysAt(P.overlays, loc.seg, loc.srcTime).map((o) => o.text)).toEqual(['你好']);
    P = run(P, '字幕改成 哈囉', { now: 11 }).project;
    expect(P.overlays[0].text).toBe('哈囉');
  });

  test('轉場要有兩段以上', () => {
    expect(run(project(), '加轉場').error).toBeTruthy();
    const P = run(project(), '在二十秒切開').project;
    expect(run(P, '加轉場').project.segments.map((s) => s.trans)).toEqual(['none', 'black']);
  });

  test('範圍超出影片時講清楚', () => {
    expect(resolveRange({ kind: 'seg', a: 3, b: 3 }, { now: 0 }, base()).error).toContain('只有 1 段');
    expect(fmt(65.24)).toBe('1:05.2');
  });

  test('不支援的功能講清楚', () => {
    expect(run(project(), '倒放').error).toContain('倒放');
  });
});

describe('找出沒講話的地方', () => {
  // 10 秒的假聲音：0–2 有聲、2–5 安靜、5–8 有聲、8–10 安靜
  const rate = 8000;
  const samples = new Float32Array(rate * 10);
  for (let i = 0; i < samples.length; i += 1) {
    const t = i / rate;
    const loud = (t < 2) || (t >= 5 && t < 8);
    samples[i] = loud ? 0.4 * Math.sin(2 * Math.PI * 220 * t) : 0.001 * Math.sin(i);
  }

  test('安靜的地方被找出來（前後留一點空間）', () => {
    const env = envelope([samples], rate);
    const th = autoThreshold(env.db);
    expect(th).toBeGreaterThan(-60);
    expect(th).toBeLessThan(-10);
    const sil = findSilences(env.db, env.step, { threshold: th, minSilence: 0.5, pad: 0.1 });
    expect(sil).toHaveLength(2);
    expect(sil[0][0]).toBeCloseTo(2.1, 1);
    expect(sil[0][1]).toBeCloseTo(4.9, 1);
    expect(sil[1][0]).toBeCloseTo(8.1, 1);
    expect(sil[1][1]).toBeCloseTo(10, 1);
  });

  test('講話的句子（自動字幕用）', () => {
    const env = envelope([samples], rate);
    const phrases = speechPhrases(env.db, env.step, { threshold: autoThreshold(env.db) });
    expect(phrases).toHaveLength(2);
    expect(phrases[0][0]).toBeCloseTo(0, 1);
    expect(phrases[1][1]).toBeCloseTo(8.15, 1);
  });
});
