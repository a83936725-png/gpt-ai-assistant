import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { adtsHeader, looksLikeMp4, mp4AudioToAdts, parseAsc } from '../js/mp4audio.js';

// tiny.mp4：3 秒、AAC 48kHz 雙聲道、目錄在前面；tiny.mov：同樣內容的 MOV（目錄在後面，esds 包在 wave 裡）
// 期望值是 ffmpeg 自己抽出來的結果：ffmpeg -ignore_editlist 1 -i tiny.mp4 -map 0:a -c:a copy -f adts - | sha256sum
const ADTS_SHA256 = '9bc7cae7100934d31764f12d384b53e02915d673ab0b906b14235427508270fc';
const FRAMES = 142;

const fixture = (name) => fs.readFileSync(path.join(__dirname, 'fixtures', name));
const reader = (buf) => ({
  read: async (offset, length) => new Uint8Array(buf.buffer, buf.byteOffset + offset, Math.min(length, buf.length - offset)),
});
const sha256 = (u8) => crypto.createHash('sha256').update(u8).digest('hex');

describe('從 MP4／MOV 只讀出聲音', () => {
  test.each(['tiny.mp4', 'tiny.mov'])('%s：跟 ffmpeg 抽出來的 ADTS 一模一樣', async (name) => {
    const buf = fixture(name);
    const { read } = reader(buf);
    const out = await mp4AudioToAdts(read, buf.length);
    expect(out.frames).toBe(FRAMES);
    expect(out.rate).toBe(48000);
    expect(out.channels).toBe(2);
    expect(out.duration).toBeCloseTo(3.0213, 3); // 包含編碼器暖身的 1024 個取樣
    expect(out.skip).toBeCloseTo(1024 / 48000, 6); // 剪輯清單說開頭要跳過暖身
    expect(out.lead).toBe(0);
    expect(sha256(out.adts)).toBe(ADTS_SHA256);
  });

  test('沒有聲音軌：丟出 no-audio', async () => {
    const buf = fixture('noaudio.mp4');
    const { read } = reader(buf);
    await expect(mp4AudioToAdts(read, buf.length)).rejects.toMatchObject({ code: 'no-audio' });
  });

  test('不是 MP4／MOV 的開頭不會被當成 MP4', () => {
    expect(looksLikeMp4(fixture('tiny.mp4').subarray(0, 16))).toBe(true);
    expect(looksLikeMp4(fixture('tiny.mov').subarray(0, 16))).toBe(true);
    expect(looksLikeMp4(Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe(false); // WebM
    expect(looksLikeMp4(new Uint8Array(4))).toBe(false);
  });

  test('目錄在 3 GB 的影像資料後面也找得到，而且只讀很少的量', async () => {
    // 把 tiny.mov 的 mdat（聲音影像資料）在尾巴假裝加長到 3 GB，聲音的位置不變，目錄（moov）被推到最後面
    const buf = fixture('tiny.mov');
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.length);
    let mdat = 0;
    while (String.fromCharCode(...buf.subarray(mdat + 4, mdat + 8)) !== 'mdat') mdat += dv.getUint32(mdat);
    const mdatLen = dv.getUint32(mdat);
    const moov = mdat + mdatLen;
    const pad = 3 * 1073741824 - mdatLen;
    const size = buf.length + pad;
    const grown = mdatLen + pad;
    const sizeField = [(grown >>> 24) & 0xff, (grown >>> 16) & 0xff, (grown >>> 8) & 0xff, grown & 0xff];
    let bytes = 0;
    const read = async (offset, length) => {
      const out = new Uint8Array(Math.max(0, Math.min(length, size - offset)));
      bytes += out.length;
      for (let i = 0; i < out.length; i += 1) {
        const o = offset + i;
        if (o >= mdat && o < mdat + 4) out[i] = sizeField[o - mdat];
        else if (o < moov) out[i] = buf[o];
        else if (o >= moov + pad) out[i] = buf[o - pad];
      }
      return out;
    };
    const out = await mp4AudioToAdts(read, size);
    expect(sha256(out.adts)).toBe(ADTS_SHA256);
    expect(bytes).toBeLessThan(64 * 1024);
  });

  test('AudioSpecificConfig：AAC-LC 48kHz 雙聲道、44.1kHz 單聲道、HE-AAC', () => {
    expect(parseAsc(Uint8Array.from([0x11, 0x90]))).toMatchObject({ objectType: 2, freqIndex: 3, rate: 48000, channels: 2 });
    expect(parseAsc(Uint8Array.from([0x12, 0x08]))).toMatchObject({ objectType: 2, freqIndex: 4, rate: 44100, channels: 1 });
    // HE-AAC（SBR）：外面種類 5，核心 24kHz 雙聲道，SBR 48kHz，裡面是 AAC-LC
    expect(parseAsc(Uint8Array.from([0x2b, 0x11, 0x88, 0x00]))).toMatchObject({ objectType: 2, freqIndex: 6, channels: 2 });
  });

  test('ADTS 標頭：同步字、長度', () => {
    const h = adtsHeader({ objectType: 2, freqIndex: 3, channels: 2 }, 100);
    expect(h).toEqual([0xff, 0xf1, 0x4c, 0x80, 0x0d, 0x7f, 0xfc]);
    const len = ((h[3] & 3) << 11) | (h[4] << 3) | (h[5] >> 5);
    expect(len).toBe(107);
  });
});
