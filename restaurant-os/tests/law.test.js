/* 法規與申報（live-law.js）：出勤紀錄保存 5 年（勞基法第 30 條）、員工下載自己的出勤紀錄。
   全部只跑規則，不連網路。 */
import { describe, expect, test } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import vm from 'vm';

const dir = path.join(process.cwd(), 'restaurant-os', 'js');
const ctx = vm.createContext({ console, TextDecoder });
ctx.window = ctx;
['data.js', 'engine.js', 'schedule.js', 'live.js', 'live-staffing.js', 'live-leave.js', 'live-law.js', 'live-reviews.js', 'live-plus.js', 'live-demo.js', 'live-why.js', 'live-plus-why.js', 'live-cal.js', 'live-advice.js']
  .forEach((f) => vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f }));
const { OS } = ctx;
const L = OS.live;
const at = (date, min) => L.demo.at(date, min);
const TS = at('2026-12-08', 12 * 60 + 15);
const demo = L.demo.seed(TS);
const copy = (x) => JSON.parse(JSON.stringify(x));

describe('出勤紀錄保存 5 年（勞基法第 30 條第 5 項）', () => {
  test('超過畫面保留天數的打卡整理到每月紀錄，不是刪掉；5 年後才刪', () => {
    const st = copy(demo);
    const before = st.att.filter((x) => x.sid === 'u3' && x.out != null).length;
    L.prune(st, L.clock(at('2027-06-30', 600)));
    expect(st.att.length).toBe(0);
    const rows = L.attRows(st, 'u3', '2026-01-01', '2026-12-31').filter((r) => !r.leave);
    expect(rows.length).toBe(st.attArc.u3['2026-11'].length + st.attArc.u3['2026-12'].length);
    expect(rows.filter((r) => r.out != null).length).toBe(before);
    // 同一天照上班時間排
    rows.forEach((r, i) => { if (i && rows[i - 1].date === r.date) expect(rows[i - 1].in).toBeLessThan(r.in); });
    L.prune(st, L.clock(at('2031-11-30', 600)));
    expect(Object.keys(st.attArc.u3)).toEqual(['2026-11', '2026-12']);
    L.prune(st, L.clock(at('2032-01-02', 600)));
    expect(Object.keys(st.attArc.u3)).toEqual([]);
  });

  test('出勤紀錄下載：每天上下班到分鐘、有薪工時、補登註記；員工只拿得到自己的', () => {
    const st = copy(demo);
    const x = st.att.find((a) => a.sid === 'u3' && a.out != null);
    x.fixedBy = 'u2';
    L.prune(st, L.clock(at('2027-06-30', 600)));
    const csv = L.attCsv(st, 'u3', '2026-11-01', '2026-12-31');
    const lines = csv.trim().split('\n');
    expect(lines[0].replace('﻿', '')).toBe('姓名,日期,星期,上班,下班,有薪工時,請假,備註');
    expect(lines.some((l) => l.startsWith(`林志豪,${x.date},`) && l.endsWith('店長補登'))).toBe(true);
    expect(lines.slice(1).every((l) => /^林志豪,\d{4}-\d{2}-\d{2},.,(\d{2}:\d{2})?,(\d{2}:\d{2})?,(\d+\.\d{2})?,/.test(l))).toBe(true);
    const v = L.visible(st, 'u4');
    expect(Object.keys(v.attArc)).toEqual(['u4']);
    expect(Object.keys(L.visible(st, 'u2').attArc).length).toBeGreaterThan(1);
  });
});
