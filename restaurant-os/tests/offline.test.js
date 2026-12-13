/* 沒網路時的打卡：手機先記下按的時間，連上網路再補傳（live.js clockIn／clockOut 的 at）。
   8 小時內有效、不能是未來、標「離線補傳」並通知店長。 */
import { describe, expect, test } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import vm from 'vm';

const dir = path.join(process.cwd(), 'restaurant-os', 'js');
const ctx = vm.createContext({ console, TextDecoder });
ctx.window = ctx;
['data.js', 'engine.js', 'schedule.js', 'live.js', 'live-staffing.js', 'live-leave.js', 'live-law.js', 'live-reviews.js', 'live-plus.js', 'live-demo.js']
  .forEach((f) => vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f }));
const { OS } = ctx;
const L = OS.live;
const at = (date, min) => L.demo.at(date, min);
const demo = L.demo.seed(at('2026-12-08', 12 * 60 + 15));
const copy = (x) => JSON.parse(JSON.stringify(x));
const DAY = '2026-12-09';
const NOW = at(DAY, 11 * 60); // 隔天 11:00，還沒有人打卡
const fresh = () => { const st = copy(demo); st.att = st.att.filter((x) => x.date < DAY); return st; };
const act = (st, type, a, who, ts = NOW) => L.act(st, type, a, who, ts);
const oops = (fn) => { try { fn(); } catch (e) { return e.message; } return null; };
const mine = (st, sid) => st.att.filter((x) => x.sid === sid && x.date === DAY);
const sid = 'u4';

describe('離線打卡補傳', () => {
  test('上班：用按下去的時間記，標離線補傳，店長收到通知，工作紀錄寫兩個時間', () => {
    const st = fresh();
    const msg = act(st, 'clockIn', { at: at(DAY, 9 * 60 + 2) }, sid);
    expect(msg).toBe('09:02 上班打卡完成（離線補傳）');
    const x = mine(st, sid)[0];
    expect(x.in).toBe(9 * 60 + 2);
    expect(x.offIn).toBe(1);
    expect(st.msgs.some((m) => m.to === 'manager' && m.text.includes('離線時 09:02 打卡上班，11:00 連上網路補傳'))).toBe(true);
    expect(st.log[0].chain.join('|')).toContain('離線補傳：09:02 按的，11:00 送到');
  });

  test('下班：用按下去的時間算工時，標離線補傳', () => {
    const st = fresh();
    act(st, 'clockIn', {}, sid, at(DAY, 9 * 60));
    const msg = act(st, 'clockOut', { at: at(DAY, 10 * 60 + 30) }, sid);
    expect(msg).toMatch(/下班打卡完成，今天 [\d.]+ 小時（離線補傳）/);
    const x = mine(st, sid)[0];
    expect([x.in, x.out, x.offOut, x.offIn]).toEqual([540, 630, 1, undefined]);
  });

  test('沒帶時間就是一般打卡（現在的時間），沒有離線標記', () => {
    const st = fresh();
    expect(act(st, 'clockIn', {}, sid)).toBe('11:00 上班打卡完成');
    expect(mine(st, sid)[0]).not.toHaveProperty('offIn');
    expect(act(st, 'clockIn', { at: '' }, 'u5')).toBe('11:00 上班打卡完成');
  });

  test('超過 8 小時、未來的時間、亂填的時間都不收', () => {
    const st = fresh();
    const bad = '離線打卡的時間超過 8 小時或不對，請找店長補登';
    expect(oops(() => act(st, 'clockIn', { at: NOW - L.OFF_MAX - 60e3 }, sid))).toBe(bad);
    expect(oops(() => act(st, 'clockIn', { at: NOW + 10 * 60e3 }, sid))).toBe(bad);
    expect(oops(() => act(st, 'clockIn', { at: 'abc' }, sid))).toBe(bad);
    expect(mine(st, sid)).toEqual([]);
    // 手機時鐘快幾分鐘：當作現在
    expect(act(st, 'clockIn', { at: NOW + 3 * 60e3 }, sid)).toBe('11:00 上班打卡完成（離線補傳）');
  });

  test('下班時間早於上班、和已經下班的紀錄重疊：不收，請店長補登', () => {
    const st = fresh();
    act(st, 'clockIn', {}, sid, at(DAY, 9 * 60));
    expect(oops(() => act(st, 'clockOut', { at: at(DAY, 8 * 60) }, sid))).toBe('下班時間早於上班時間，請找店長補登');
    act(st, 'clockOut', {}, sid, at(DAY, 10 * 60));
    expect(oops(() => act(st, 'clockIn', { at: at(DAY, 9 * 60 + 30) }, sid))).toBe('這個時間已經有打卡紀錄，請找店長補登');
    expect(act(st, 'clockIn', { at: at(DAY, 10 * 60 + 20) }, sid)).toBe('10:20 上班打卡完成（離線補傳）');
  });

  test('同一筆送兩次、或網路斷掉前其實已經送到：當作收到了，不會多一筆也不報錯', () => {
    const st = fresh();
    const a = { at: at(DAY, 9 * 60 + 2) };
    act(st, 'clockIn', a, sid);
    expect(act(st, 'clockIn', a, sid)).toBe('09:02 的上班打卡已經收到了');
    expect(mine(st, sid).length).toBe(1);
    expect(oops(() => act(st, 'clockIn', {}, sid))).toBe('你已經在上班中'); // 一般打卡還是提醒
    const b = { at: at(DAY, 10 * 60 + 40) };
    act(st, 'clockOut', b, sid);
    expect(act(st, 'clockOut', b, sid)).toBe('10:40 的下班打卡已經收到了');
    expect(mine(st, sid).map((x) => [x.in, x.out])).toEqual([[542, 640]]);
    expect(oops(() => act(st, 'clockOut', {}, sid))).toBe('你還沒打卡上班');
  });

  test('半夜前按的下班卡，過了半夜才送到：算在上班那天', () => {
    const st = fresh();
    act(st, 'clockIn', {}, sid, at(DAY, 18 * 60));
    const msg = act(st, 'clockOut', { at: at(DAY, 23 * 60 + 50) }, sid, at('2026-12-10', 20));
    expect(msg).toContain('（離線補傳）');
    expect(mine(st, sid)[0].out).toBe(23 * 60 + 50);
  });

  test('出勤紀錄（保存 5 年、可下載）也寫「離線補傳」，整理到每月紀錄後還在', () => {
    const st = fresh();
    act(st, 'clockIn', { at: at(DAY, 9 * 60) }, sid);
    act(st, 'clockOut', { at: at(DAY, 10 * 60) }, sid, at(DAY, 11 * 60 + 30));
    act(st, 'clockIn', {}, 'u5', at(DAY, 9 * 60));
    act(st, 'clockOut', { at: at(DAY, 13 * 60) }, 'u5', at(DAY, 14 * 60));
    const note = (s2, who) => L.attCsv(s2, who, DAY, DAY).trim().split('\n')[1].split(',').pop();
    expect(note(st, sid)).toBe('上下班離線補傳');
    expect(note(st, 'u5')).toBe('下班離線補傳');
    L.prune(st, L.clock(at('2027-06-30', 600)));
    expect(st.att.length).toBe(0);
    expect(note(st, sid)).toBe('上下班離線補傳');
    expect(note(st, 'u5')).toBe('下班離線補傳');
    expect(L.attRows(st, sid, DAY, DAY)[0]).toMatchObject({ in: 540, out: 600, off: 3, nb: false });
  });
});
