import { describe, expect, it } from 'vitest';
import { addMonths, dayInMonth, settlementPeriod, today } from '@/lib/dates';
import { allocatePaid, plannedBillDate } from '@/lib/domain/accounting';
import { occurrences } from '@/lib/domain/calendar';

describe('日期（台北時間）', () => {
  it('UTC 16:30 已經是台北隔天', () => {
    expect(today(new Date('2026-12-17T16:30:00Z'))).toBe('2026-12-18');
    expect(today(new Date('2026-12-17T15:59:00Z'))).toBe('2026-12-17');
  });
  it('月底日期自動調整', () => {
    expect(dayInMonth('2026-02', 31)).toBe('2026-02-28');
    expect(dayInMonth('2028-02', 30)).toBe('2028-02-29');
    expect(addMonths('2026-12', 1)).toBe('2027-01');
  });
});

describe('結帳期間（截止日可設定）', () => {
  it('沒有截止日＝整個月', () => {
    expect(settlementPeriod('2026-02', null)).toEqual({ start: '2026-02-01', end: '2026-02-28' });
  });
  it('截止日 25 日＝上月 26 日到本月 25 日', () => {
    expect(settlementPeriod('2026-03', 25)).toEqual({ start: '2026-02-26', end: '2026-03-25' });
    expect(settlementPeriod('2027-01', 25)).toEqual({ start: '2026-12-26', end: '2027-01-25' });
  });
  it('截止日 31 日在小月不會漏日期', () => {
    const feb = settlementPeriod('2026-02', 31);
    const mar = settlementPeriod('2026-03', 31);
    expect(feb).toEqual({ start: '2026-02-01', end: '2026-02-28' });
    expect(mar.start).toBe('2026-03-01');
  });
});

describe('客戶請款日', () => {
  it('每筆出貨後請款＝出貨日', () => {
    expect(plannedBillDate('2026-12-10', 'per_shipment', null)).toBe('2026-12-10');
  });
  it('月結：當月請款日，已過則下個月', () => {
    expect(plannedBillDate('2026-12-10', 'monthly', 25)).toBe('2026-12-25');
    expect(plannedBillDate('2026-12-28', 'monthly', 25)).toBe('2027-01-25');
    expect(plannedBillDate('2026-02-10', 'monthly', null)).toBe('2026-02-28');
  });
});

describe('部分付款分配', () => {
  it('依順序分配已付金額', () => {
    const m = allocatePaid([{ id: 'a', amount: '100' }, { id: 'b', amount: '50' }, { id: 'c', amount: '30' }], '120');
    expect(m.get('a')).toEqual({ paid: '100.00', unpaid: '0.00' });
    expect(m.get('b')).toEqual({ paid: '20.00', unpaid: '30.00' });
    expect(m.get('c')).toEqual({ paid: '0.00', unpaid: '30.00' });
  });
});

describe('行事曆重複事件', () => {
  it('每月 31 日在小月改為月底', () => {
    expect(occurrences({ event_date: '2026-01-31', recurrence: 'monthly', recurrence_until: null }, '2026-02-01', '2026-04-30'))
      .toEqual(['2026-02-28', '2026-03-31', '2026-04-30']);
  });
  it('每週與結束日', () => {
    expect(occurrences({ event_date: '2026-12-01', recurrence: 'weekly', recurrence_until: '2026-12-20' }, '2026-12-05', '2026-12-31'))
      .toEqual(['2026-12-08', '2026-12-15']);
  });
  it('不重複', () => {
    expect(occurrences({ event_date: '2026-12-01', recurrence: 'none', recurrence_until: null }, '2026-12-01', '2026-12-31')).toEqual(['2026-12-01']);
  });
});
