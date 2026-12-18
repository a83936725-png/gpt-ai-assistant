import { cleanCaption, to16k } from '../js/captions.js';

describe('自動字幕：整理辨識結果', () => {
  test('去掉頭尾標點和空白', () => {
    expect(cleanCaption('今天我們去海邊。')).toBe('今天我們去海邊');
    expect(cleanCaption('  大家好，歡迎來到我的頻道  ')).toBe('大家好，歡迎來到我的頻道');
  });

  test('Whisper 在雜音裡「聽到」的片尾字不要', () => {
    expect(cleanCaption('字幕由Amara.org社區提供')).toBe('');
    expect(cleanCaption('請不吝點贊 訂閱 轉發 打賞支持明鏡與點點欄目')).toBe('');
    expect(cleanCaption('。')).toBe('');
    expect(cleanCaption('')).toBe('');
  });

  test('正常講話會留著（包括「訂閱」「謝謝觀看」）', () => {
    expect(cleanCaption('記得按讚訂閱')).toBe('記得按讚訂閱');
    expect(cleanCaption('謝謝觀看')).toBe('謝謝觀看');
  });

  test('模型卡住時一直重複的只留一次', () => {
    expect(cleanCaption('金王 金王 金王 金王 金王 金王')).toBe('金王');
    expect(cleanCaption('4-4-4-4-4-4-4-4').length).toBeLessThanOrEqual(3);
    expect(cleanCaption('哈哈哈哈')).toBe('哈哈哈哈');
    expect(cleanCaption('我們一起去，我們一起去')).toBe('我們一起去，我們一起去');
  });

  test('太長就截斷', () => {
    const t = cleanCaption('一二三四五六七八九十'.repeat(10));
    expect(t).toHaveLength(80);
    expect(t.endsWith('…')).toBe(true);
  });
});

describe('自動字幕：轉成 16kHz', () => {
  test('本來就是 16kHz 就不動', () => {
    const a = new Float32Array([0, 0.5, 1]);
    expect(to16k(a, 16000)).toBe(a);
  });

  test('48kHz 變成三分之一長，數值照線性內插', () => {
    const a = new Float32Array(48000).map((_, i) => i / 48000);
    const b = to16k(a, 48000);
    expect(b).toHaveLength(16000);
    expect(b[8000]).toBeCloseTo(0.5, 3);
  });
});
