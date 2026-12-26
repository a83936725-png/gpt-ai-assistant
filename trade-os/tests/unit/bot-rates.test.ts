import { describe, expect, it } from 'vitest';
import { parseBotCsv } from '@/lib/bot-rates';

// 跟台銀 CSV 一樣的格式（數字是測試用的）
const HEAD = '幣別,匯率,現金,即期,遠期10天,遠期30天,遠期60天,遠期90天,遠期120天,遠期150天,遠期180天,匯率,現金,即期,遠期10天,遠期30天,遠期60天,遠期90天,遠期120天,遠期150天,遠期180天';
const row = (cur: string, cb: string, sb: string, cs: string, ss: string) =>
  `${cur},本行買入,${cb},${sb},1,1,1,1,1,1,1,本行賣出,${cs},${ss},1,1,1,1,1,1,1`;

describe('台銀匯率 CSV', () => {
  it('讀即期買入、賣出，算中價', () => {
    const csv = `\uFEFF${HEAD}\r\n${row('USD', '31.80000', '32.15000', '32.47000', '32.25000')}\r\n${row('CNY', '4.34000', '4.40500', '4.50600', '4.45500')}\r\n`;
    expect(parseBotCsv(csv)).toEqual({
      USD: { buy: '32.15', sell: '32.25', mid: '32.2', kind: 'spot' },
      CNY: { buy: '4.405', sell: '4.455', mid: '4.43', kind: 'spot' },
    });
  });
  it('即期沒有報價（0）就用現金', () => {
    const csv = `${HEAD}\n${row('CNY', '4.34000', '0.00000', '4.50600', '0.00000')}`;
    expect(parseBotCsv(csv).CNY).toEqual({ buy: '4.34', sell: '4.506', mid: '4.423', kind: 'cash' });
  });
  it('中價最多 4 位小數', () => {
    const csv = `${HEAD}\n${row('USD', '0', '32.12345', '0', '32.12350')}`;
    expect(parseBotCsv(csv).USD?.mid).toBe('32.1235');
  });
  it('只回傳要的幣別；格式不對、數字不對就不放', () => {
    const csv = `${HEAD}\n${row('JPY', '0.2', '0.21', '0.22', '0.215')}\nUSD,本行買入,abc,xyz\n${row('CNY', '0', '0', '0', '0')}\n<html>維護中</html>`;
    expect(parseBotCsv(csv)).toEqual({});
    expect(parseBotCsv('')).toEqual({});
  });
  it('買入比賣出高（資料怪怪的）不採用', () => {
    expect(parseBotCsv(`${HEAD}\n${row('USD', '0', '33', '0', '32')}`)).toEqual({});
  });
});

describe('台銀擋自動程式的網頁', () => {
  it('認得出驗證網頁，不會當成匯率', async () => {
    const { looksLikeBlockPage } = await import('@/lib/bot-rates');
    const html = '<!DOCTYPE html><html lang="en"><head><title>Challenge Validation</title></head><body></body></html>';
    expect(looksLikeBlockPage(html, 'text/html')).toBe(true);
    expect(looksLikeBlockPage(html)).toBe(true);
    expect(parseBotCsv(html)).toEqual({});
    expect(looksLikeBlockPage(`幣別,匯率\nUSD,本行買入,1,2,本行賣出,3,4`, 'text/csv; charset=utf-8')).toBe(false);
  });
});
