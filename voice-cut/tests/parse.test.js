import { describe, expect, test } from '@jest/globals';
import {
  cnInt, normalize, parse, parseOne, timeValue,
} from '../js/parse.js';

describe('中文數字與時間', () => {
  test.each([['十', 10], ['十五', 15], ['二十', 20], ['二十五', 25], ['一百零五', 105], ['兩', 2], ['一二〇', 120]])('%s → %d', (cn, n) => {
    expect(cnInt(cn)).toBe(n);
  });

  test.each([
    ['剪掉前五秒', '剪掉前5秒'],
    ['一點五倍', '1.5倍'],
    ['快一點', '快些'],
    ['一開始', '開頭'],
    ['等一下', '等'],
    ['音量百分之五十', '音量50%'],
    ['改成九比十六', '改成9:16'],
    ['删掉这段', '刪掉這段'],
    ['１分３０秒', '1分30秒'],
  ])('%s → %s', (raw, want) => {
    expect(normalize(raw)).toBe(want);
  });

  test.each([['1分30秒', 90], ['1:30', 90], ['1分半', 90], ['3秒半', 3.5], ['2分鐘', 120], ['0.5秒', 0.5], ['1小時2分', 3720]])('%s = %d 秒', (s, t) => {
    expect(timeValue(s).t).toBe(t);
  });
});

const one = (s) => parseOne(s);

describe('剪輯', () => {
  test.each([
    ['剪掉前五秒', { from: { t: 0 }, to: { t: 5 } }],
    ['刪掉最後三秒', { from: { end: 3 }, to: { end: 0 } }],
    ['把十秒到二十秒刪掉', { from: { t: 10 }, to: { t: 20 } }],
    ['刪除一分到一分半', { from: { t: 60 }, to: { t: 90 } }],
    ['刪掉1:05到1:10', { from: { t: 65 }, to: { t: 70 } }],
    ['從這裡刪到結尾', { from: { now: 0 }, to: { end: 0 } }],
    ['刪掉這裡之後的', { from: { now: 0 }, to: { end: 0 } }],
    ['刪掉三十秒以後的部分', { from: { t: 30 }, to: { end: 0 } }],
    ['刪掉接下來五秒', { from: { now: 0 }, to: { now: 5 } }],
    ['刪掉剛剛三秒', { from: { now: -3 }, to: { now: 0 } }],
    ['剪掉開頭', { from: { t: 0 }, to: { now: 0 } }],
    ['剪掉結尾', { from: { now: 0 }, to: { end: 0 } }],
    ['十到二十秒不要', { from: { t: 10 }, to: { t: 20 } }],
    ['一到兩分鐘剪掉', { from: { t: 60 }, to: { t: 120 } }],
  ])('%s', (s, span) => {
    expect(one(s)).toEqual({ type: 'delete', range: { kind: 'span', ...span } });
  });

  test('刪掉第二段、刪掉這段、刪掉標記的', () => {
    expect(one('刪掉第二段')).toEqual({ type: 'delete', range: { kind: 'seg', a: 2, b: 2 } });
    expect(one('刪除第二到第四段')).toEqual({ type: 'delete', range: { kind: 'seg', a: 2, b: 4 } });
    expect(one('刪掉這段')).toEqual({ type: 'delete', range: { kind: 'this' } });
    expect(one('把選取的刪掉')).toEqual({ type: 'delete', range: { kind: 'marked' } });
    expect(one('刪掉')).toEqual({ type: 'delete', range: null });
  });

  test('只留', () => {
    expect(one('只留五秒到三十秒')).toEqual({ type: 'keep', range: { kind: 'span', from: { t: 5 }, to: { t: 30 } } });
    expect(one('保留前三十秒')).toEqual({ type: 'keep', range: { kind: 'span', from: { t: 0 }, to: { t: 30 } } });
  });

  test.each([
    ['在這裡切一刀', { now: 0 }], ['切', { now: 0 }], ['剪一刀', { now: 0 }], ['在十秒切開', { t: 10 }], ['分割', { now: 0 }], ['在一分二十秒切一下', { t: 80 }],
  ])('切開：%s', (s, at) => {
    expect(one(s)).toEqual({ type: 'split', at });
  });

  test('起點、終點', () => {
    expect(one('起點').type).toBe('markIn');
    expect(one('從這裡開始').type).toBe('markIn');
    expect(one('終點').type).toBe('markOut');
    expect(one('到這裡').type).toBe('markOut');
    expect(one('清除標記').type).toBe('clearMarks');
  });

  test('定格、複製、移動、交換', () => {
    expect(one('在這裡定格兩秒')).toEqual({ type: 'freeze', at: { now: 0 }, dur: 2 });
    expect(one('在十秒定格三秒')).toEqual({ type: 'freeze', at: { t: 10 }, dur: 3 });
    expect(one('定格')).toEqual({ type: 'freeze', at: { now: 0 }, dur: 2 });
    expect(one('複製這段')).toEqual({ type: 'duplicate', range: { kind: 'this' } });
    expect(one('把第三段移到最前面')).toEqual({ type: 'move', seg: 3, to: 'first' });
    expect(one('這段移到最後')).toEqual({ type: 'move', seg: 'this', to: 'last' });
    expect(one('第一段移到第三段後面')).toEqual({ type: 'move', seg: 1, to: { after: 3 } });
    expect(one('第一段跟第二段交換')).toEqual({ type: 'swap', a: 1, b: 2 });
  });

  test('自動剪氣口', () => {
    expect(one('剪掉沒講話的地方')).toEqual({ type: 'removeSilence', level: 'normal' });
    expect(one('刪掉沒有聲音的部分')).toEqual({ type: 'removeSilence', level: 'normal' });
    expect(one('去氣口')).toEqual({ type: 'removeSilence', level: 'normal' });
    expect(one('停頓剪乾淨一點')).toEqual({ type: 'removeSilence', level: 'strong' });
  });
});

describe('播放', () => {
  test.each([
    ['播放', { type: 'play' }], ['繼續', { type: 'play' }], ['暫停', { type: 'pause' }], ['停', { type: 'pause' }], ['等一下', { type: 'pause' }],
    ['從頭播放', { type: 'play', from: { t: 0 } }], ['從十秒開始播', { type: 'play', from: { t: 10 } }],
    ['跳到一分三十秒', { type: 'seek', to: { t: 90 } }], ['回到開頭', { type: 'seek', to: { t: 0 } }], ['跳到結尾', { type: 'seek', to: { end: 0 } }],
    ['快轉五秒', { type: 'seek', by: 5 }], ['倒退十秒', { type: 'seek', by: -10 }], ['第二段', { type: 'seek', to: { segStart: 2 } }],
    ['跳到第三段', { type: 'seek', to: { segStart: 3 } }], ['下一段', { type: 'seek', seg: 1 }],
  ])('%s', (s, want) => {
    expect(one(s)).toEqual(want);
  });
});

describe('變速、聲音', () => {
  test.each([
    ['兩倍速', { type: 'speed', value: 2, range: { kind: 'auto' } }],
    ['一點五倍', { type: 'speed', value: 1.5, range: { kind: 'auto' } }],
    ['這段兩倍速', { type: 'speed', value: 2, range: { kind: 'this' } }],
    ['第二段慢動作', { type: 'speed', value: 0.5, range: { kind: 'seg', a: 2, b: 2 } }],
    ['十秒到二十秒變成三倍速', { type: 'speed', value: 3, range: { kind: 'span', from: { t: 10 }, to: { t: 20 } } }],
    ['恢復正常速度', { type: 'speed', value: 1, range: { kind: 'auto' } }],
    ['這段快轉', { type: 'speed', value: 2, range: { kind: 'this' } }],
    ['再快一點', { type: 'speed', factor: 1.5, range: { kind: 'auto' } }],
    ['靜音', { type: 'mute', value: true, range: { kind: 'auto' } }],
    ['第二段靜音', { type: 'mute', value: true, range: { kind: 'seg', a: 2, b: 2 } }],
    ['取消靜音', { type: 'mute', value: false, range: { kind: 'auto' } }],
    ['大聲一點', { type: 'volume', factor: 1.5, range: { kind: 'auto' } }],
    ['小聲一點', { type: 'volume', factor: 0.6, range: { kind: 'auto' } }],
    ['音量百分之五十', { type: 'volume', value: 0.5, range: { kind: 'auto' } }],
    ['開頭淡入', { type: 'fade', in: 1, out: undefined }],
    ['結尾淡出三秒', { type: 'fade', in: undefined, out: 3 }],
    ['降噪', { type: 'denoise', value: true }],
    ['加入背景音樂', { type: 'music', action: 'add' }],
    ['音樂小聲一點', { type: 'music', action: 'volume', factor: 0.6 }],
    ['刪掉音樂', { type: 'music', action: 'remove' }],
  ])('%s', (s, want) => {
    expect(one(s)).toEqual(want);
  });
});

describe('文字、貼紙', () => {
  test('加字幕保留原文', () => {
    expect(one('加字幕 大家好，我是小明')).toEqual({
      type: 'text', text: '大家好，我是小明', style: 'caption', range: null,
    });
    expect(one('在第二段加字幕：Hello World').range).toEqual({ kind: 'seg', a: 2, b: 2 });
    expect(one('在第二段加字幕：Hello World').text).toBe('Hello World');
    expect(one('加標題 今天的早餐')).toEqual({
      type: 'text', text: '今天的早餐', style: 'title', range: null,
    });
    expect(one('字幕改成 歡迎光臨')).toEqual({ type: 'editText', text: '歡迎光臨' });
  });

  test('字幕樣式', () => {
    expect(one('字幕放上面')).toEqual({ type: 'textStyle', pos: 'top' });
    expect(one('字幕大一點')).toEqual({ type: 'textStyle', size: 1.25 });
    expect(one('字幕改成黃色')).toEqual({ type: 'textStyle', color: '#ffd60a', colorName: '黃' });
    expect(one('刪掉字幕')).toEqual({ type: 'clearText', all: false, kind: 'text' });
    expect(one('刪除所有字幕')).toEqual({ type: 'clearText', all: true, kind: 'text' });
  });

  test('貼紙', () => {
    expect(one('加愛心貼紙')).toMatchObject({ type: 'sticker', emoji: '❤️' });
    expect(one('加個讚')).toMatchObject({ type: 'sticker', emoji: '👍' });
    expect(one('刪掉貼紙')).toEqual({ type: 'clearText', all: false, kind: 'sticker' });
  });

  test('自動字幕', () => {
    expect(one('自動上字幕').type).toBe('autoCaptions');
    expect(one('辨識字幕').type).toBe('autoCaptions');
  });
});

describe('畫面、濾鏡、轉場', () => {
  test.each([
    ['黑白', { type: 'filter', value: 'gray', range: { kind: 'auto' } }],
    ['這段變成復古', { type: 'filter', value: 'sepia', range: { kind: 'this' } }],
    ['電影感', { type: 'filter', value: 'film', range: { kind: 'auto' } }],
    ['取消濾鏡', { type: 'filter', value: 'none', range: { kind: 'auto' } }],
    ['亮一點', { type: 'adjust', key: 'b', delta: 1, range: { kind: 'auto' } }],
    ['調暗', { type: 'adjust', key: 'b', delta: -1, range: { kind: 'auto' } }],
    ['對比高一點', { type: 'adjust', key: 'c', delta: 1, range: { kind: 'auto' } }],
    ['暖色調', { type: 'adjust', key: 't', delta: 1, range: { kind: 'auto' } }],
    ['加暗角', { type: 'adjust', key: 'v', value: 2, range: { kind: 'auto' } }],
    ['馬賽克', { type: 'mosaic', value: true, range: { kind: 'auto' } }],
    ['模糊', { type: 'blur', value: true, range: { kind: 'auto' } }],
    ['改成直式', { type: 'ratio', value: '9:16' }],
    ['畫面比例改成一比一', { type: 'ratio', value: '1:1' }],
    ['做成限時動態', { type: 'ratio', value: '9:16' }],
    ['模糊背景', { type: 'bg', value: 'blur', name: '模糊背景' }],
    ['白色背景', { type: 'bg', value: '#ffffff', name: '白色背景' }],
    ['填滿畫面', { type: 'fit', value: 'cover' }],
    ['放大', { type: 'zoom', factor: 1.25, range: { kind: 'auto' } }],
    ['放大兩倍', { type: 'zoom', value: 2, range: { kind: 'auto' } }],
    ['向右轉', { type: 'rotate', deg: 90, range: { kind: 'auto' } }],
    ['向左旋轉九十度', { type: 'rotate', deg: -90, range: { kind: 'auto' } }],
    ['左右翻轉', { type: 'flip', range: { kind: 'auto' } }],
    ['慢慢放大', { type: 'kenburns', value: true, range: { kind: 'auto' } }],
    ['加轉場', { type: 'transition', value: 'black', seg: null }],
    ['第三段加閃白轉場', { type: 'transition', value: 'white', seg: 3 }],
    ['取消轉場', { type: 'transition', value: 'none', seg: null }],
  ])('%s', (s, want) => {
    expect(one(s)).toEqual(want);
  });
});

describe('匯出與其他', () => {
  test.each([
    ['匯出', { type: 'exportVideo' }],
    ['匯出1080p', { type: 'exportVideo', height: 1080, fps: undefined }],
    ['解析度720', { type: 'exportSettings', height: 720, fps: undefined }],
    ['六十幀', { type: 'exportSettings', height: undefined, fps: 60 }],
    ['只匯出聲音', { type: 'exportVideo', audioOnly: true }],
    ['截圖', { type: 'snapshot' }],
    ['復原', { type: 'undo' }],
    ['上一步', { type: 'undo' }],
    ['重做', { type: 'redo' }],
    ['全部重來', { type: 'reset' }],
    ['加入影片', { type: 'openFile' }],
    ['可以說什麼', { type: 'help' }],
    ['倒放', { type: 'unsupported', feature: '倒放' }],
    ['關掉麥克風', { type: 'stopListening' }],
  ])('%s', (s, want) => {
    expect(one(s)).toEqual(want);
  });

  test('聽不懂就回傳 null', () => {
    expect(one('今天天氣很好')).toBe(null);
    expect(one('')).toBe(null);
  });
});

describe('一句話好幾個動作', () => {
  test('用逗號、然後分開', () => {
    const { commands, unknown } = parse('剪掉前五秒，然後兩倍速，再播放');
    expect(commands.map((c) => c.type)).toEqual(['delete', 'speed', 'play']);
    expect(unknown).toEqual([]);
  });

  test('字幕內容裡的逗號不拆開', () => {
    const { commands } = parse('暫停，加字幕 你好，然後再見');
    expect(commands.map((c) => c.type)).toEqual(['pause', 'text']);
    expect(commands[1].text).toBe('你好，然後再見');
  });

  test('聽不懂的部分列出來', () => {
    const { commands, unknown } = parse('播放，啦啦啦');
    expect(commands).toEqual([{ type: 'play' }]);
    expect(unknown).toEqual(['啦啦啦']);
  });
});
