/* 開始使用清單、行事曆訂閱、照片放雲端空間：
 * - /start 告訴首頁「我的 PIN 是不是太好猜」「有沒有訂閱行事曆」
 * - 每個人一條私人行事曆連結（.ics），只放他看得到的、不放範例；換新或關掉，舊連結馬上失效
 * - 照片放 Vercel Blob；Blob 暫時不能用時改存資料庫，照片照樣傳得上去 */
import {
  afterAll, beforeAll, describe, expect, test,
} from '@jest/globals';
import express from 'express';
import axios from 'axios';
import { createEventRouter, loadCore } from '../../event-api/index.js';
import { buildIcs } from '../../event-api/ics.js';
import { MemoryStore, RedisRestStore } from '../../mom-api/store.js';
import { fakeRedis } from '../../mom-app/tests/fake-redis.js';

const EOS = loadCore();
const api = axios.create({ validateStatus: () => true, maxRedirects: 0 });
const auth = (tok) => ({ headers: { Authorization: `Bearer ${tok}` } });
const close = (s) => new Promise((r) => { s.close(r); });
const NOW = Date.parse('2026-12-26T10:00:00+08:00');
// 行事曆內容：折行接回去、跳脫還原，方便比對
const unfold = (ics) => ics.replace(/\r\n /g, '');
const events = (ics) => unfold(ics).split('BEGIN:VEVENT').slice(1).map((b) => Object.fromEntries(b.split('BEGIN:VALARM')[0].split('\r\n').filter((l) => /^[A-Z-]+[:;]/.test(l)).map((l) => {
  const i = l.indexOf(':');
  return [l.slice(0, i), l.slice(i + 1).replace(/\\n/g, '\n').replace(/\\([,;\\])/g, '$1')];
})));

describe('行事曆格式（.ics）', () => {
  const data = {
    staff: [{ id: 'st-a', name: '柏丞' }, { id: 'st-b', name: '小安' }],
    clients: [{ id: 'c1', name: '林小姐', phone: '0912-000-111' }],
    events: [
      {
        id: 'e1', title: '林小恩 抓周派對, 本館; 二樓', date: '2026-12-30', start: '09:00', end: '12:30', status: 'signed', type: '抓周', clientId: 'c1', venue: '本館', pmId: 'st-a', staffIds: ['st-b'], adults: 18, kids: 4, rev: 3, updatedAt: NOW,
        tasks: [{ id: 't1', title: '確認餐點', due: '2026-12-28', done: false }, { id: 't2', title: '已經做完的', due: '2026-12-28', done: true }],
      },
      {
        id: 'e2', title: '沒有時間的活動', date: '2027-01-05', start: '', status: 'inquiry', pmId: 'st-b',
      },
      {
        id: 'e3', title: '取消的', date: '2026-12-31', start: '10:00', status: 'cancel', pmId: 'st-a',
      },
      {
        id: 'e4', title: '範例活動', date: '2026-12-31', start: '10:00', status: 'signed', pmId: 'st-a', demo: true,
      },
      {
        id: 'e5', title: '太久以前', date: '2025-01-01', start: '10:00', status: 'closed', pmId: 'st-a',
      },
    ],
    schedule: [
      {
        id: 's1', title: '場勘', kind: '場勘', date: '2026-12-27', time: '14:00', end: '', staffIds: ['st-a'], place: '晨光牙醫',
      },
      {
        id: 's2', title: '王小姐', kind: '諮詢', date: '2026-12-28', time: '15:00', end: '16:30', clientId: 'c1', staffIds: ['st-b'],
      },
      {
        id: 's3', title: '取消的預約', kind: '諮詢', date: '2026-12-28', time: '10:00', clientId: 'c1', status: 'cancel', staffIds: [],
      },
      {
        id: 's4', title: '休假', kind: '休假', date: '2026-12-29', time: '', staffIds: ['st-b'],
      },
    ],
  };
  const make = (o) => buildIcs({
    data, me: 'st-a', base: 'https://x.example/event-os/', name: '原准苑商行｜柏丞', now: NOW, ...o,
  });

  test('只放我負責或參加的：時間換成 UTC、地點、客人、提醒都在；取消的、範例的、太久以前的不放', () => {
    const { ics, count } = make({ scope: 'mine' });
    expect(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(unfold(ics)).toContain('X-WR-CALNAME:原准苑商行｜柏丞');
    const list = events(ics);
    expect(list.map((e) => e.UID)).toEqual(['ev-e1@event-os', 'sc-s1@event-os']);
    expect(count).toBe(2);
    const [e1, s1] = list;
    expect(e1.SUMMARY).toBe('林小恩 抓周派對, 本館; 二樓');
    expect(e1.DTSTART).toBe('20261230T010000Z'); // 台灣 09:00
    expect(e1.DTEND).toBe('20261230T043000Z');
    expect(e1.LOCATION).toBe('本館');
    expect(e1.DESCRIPTION).toContain('客人：林小姐 0912-000-111');
    expect(e1.DESCRIPTION).toContain('人數：大人 18・小孩 4');
    expect(e1.DESCRIPTION).toContain('打開系統：https://x.example/event-os/#/event/e1');
    expect(e1.STATUS).toBe('CONFIRMED');
    expect(e1.SEQUENCE).toBe('3');
    expect(unfold(ics)).toContain('TRIGGER:-P1D');
    // 行程沒寫結束時間：預設一小時
    expect(s1.SUMMARY).toBe('場勘');
    expect(s1.DTSTART).toBe('20261227T060000Z');
    expect(s1.DTEND).toBe('20261227T070000Z');
  });

  test('看全部：別人負責的活動、預約也放；沒時間的是整天；取消的預約不放；休假不提醒', () => {
    const list = events(make({ scope: 'all' }).ics);
    const ids = list.map((e) => e.UID.split('@')[0]);
    expect(ids).toEqual(['ev-e1', 'ev-e2', 'sc-s1', 'sc-s2', 'sc-s4']);
    const e2 = list[1];
    expect(e2['DTSTART;VALUE=DATE']).toBe('20270105');
    expect(e2['DTEND;VALUE=DATE']).toBe('20270106');
    expect(e2.STATUS).toBe('TENTATIVE');
    const s2 = list[3];
    expect(s2.SUMMARY).toBe('諮詢｜王小姐');
    expect(s2.DTEND).toBe('20261228T083000Z');
    const raw = unfold(make({ scope: 'all' }).ics).split('BEGIN:VEVENT');
    expect(raw.find((b) => b.includes('UID:sc-s4')).includes('VALARM')).toBe(false);
  });

  test('跟期工作要勾才放，做完的不放', () => {
    expect(events(make({ scope: 'mine' }).ics).some((e) => e.UID.startsWith('tk-'))).toBe(false);
    const tk = events(make({ scope: 'mine', tasks: true }).ics).filter((e) => e.UID.startsWith('tk-'));
    expect(tk).toHaveLength(1);
    expect(tk[0].SUMMARY).toBe('☐ 確認餐點（林小恩 抓周派對, 本館; 二樓）');
    expect(tk[0]['DTSTART;VALUE=DATE']).toBe('20261228');
  });

  test('每一行都不超過 75 bytes（中文要折行），換行是 CRLF', () => {
    const long = { ...data, events: [{ ...data.events[0], title: '超長的活動名稱'.repeat(20), notes: '' }] };
    const { ics } = buildIcs({
      data: long, me: 'st-a', scope: 'all', base: 'https://x.example/event-os/', now: NOW,
    });
    expect(ics.split('\r\n').every((l) => Buffer.byteLength(l) <= 75)).toBe(true);
    expect(ics.replace(/\r\n/g, '').includes('\n')).toBe(false);
    expect(events(ics)[0].SUMMARY).toBe('超長的活動名稱'.repeat(20));
  });
});

function flows(label, makeStore) {
  describe(`開始使用清單、行事曆連結、照片空間（${label}）`, () => {
    let srv; let base; let host; let db;
    const blobs = [];
    let blobDown = false;
    const tok = {};
    beforeAll(async () => {
      const app = express();
      app.use('/event-os/api', createEventRouter({
        store: (db = makeStore()),
        env: { NODE_ENV: 'test', EVENT_AUTH_SECRET: 'c'.repeat(40) },
        EOS,
        now: () => NOW,
        putBlob: async (name, buf, o) => {
          if (blobDown) throw new Error('blob down');
          blobs.push({ name, size: buf.length, o });
          return { url: `https://blob.example/${name}` };
        },
      }));
      srv = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
      host = `127.0.0.1:${srv.address().port}`;
      base = `http://${host}/event-os/api`;
    });
    afterAll(() => close(srv));
    const get = (p, t) => api.get(`${base}/${p}`, t ? auth(t) : undefined);
    const post = (p, body, t) => api.post(`${base}/${p}`, body, t ? auth(t) : undefined);
    const put = (p, body, t) => api.put(`${base}/${p}`, body, t ? auth(t) : undefined);
    const feed = (token) => api.get(`${base}/cal/${token}.ics`);

    test('PIN 太好猜（0000）首頁會提醒；改成不好猜的就不提醒', async () => {
      tok.owner = (await post('setup', { company: '原准苑商行', name: '柏丞', pin: '0000' })).data.token;
      expect((await get('start')).status).toBe(401);
      let r = await get('start', tok.owner);
      expect(r.status).toBe(200);
      expect(r.data).toEqual({ ok: true, weakPin: true, cal: false });
      const ch = await post('pin', { old: '0000', pin: '4826' }, tok.owner);
      expect(ch.status).toBe(200);
      tok.owner = ch.data.token;
      r = await get('start', tok.owner);
      expect(r.data.weakPin).toBe(false);
      // 1234、1111、9876、112233 都算太好猜
      expect((await post('pin', { old: '4826', pin: '9876' }, tok.owner)).status).toBe(200);
      tok.owner = (await post('login', { sid: 'st-owner', pin: '9876' })).data.token;
      expect((await get('start', tok.owner)).data.weakPin).toBe(true);
      tok.owner = (await post('pin', { old: '9876', pin: '4826' }, tok.owner)).data.token;
      expect((await get('start', tok.owner)).data.weakPin).toBe(false);
    });

    test('負責人幫同事設 1234：同事登入後首頁也會提醒', async () => {
      const t = tok.owner;
      expect((await put('rec/staff/st-amy', {
        rec: {
          name: '小安', role: 'part', active: true, skills: [], avail: [], priv: {},
        },
      }, t)).status).toBe(200);
      expect((await post('staff-pin', { id: 'st-amy', pin: '1234' }, t)).status).toBe(200);
      tok.part = (await post('login', { sid: 'st-amy', pin: '1234' })).data.token;
      expect((await get('start', tok.part)).data.weakPin).toBe(true);
      // 這次上線之前設的 PIN（沒有記錄）：系統自己拿常見的幾組試，1234 試得出來、4826 試不出來
      await db.hdel('eos:pinw', 'st-amy');
      await db.hdel('eos:pinw', 'st-owner');
      expect((await get('start', tok.part)).data.weakPin).toBe(true);
      expect((await get('start', t)).data.weakPin).toBe(false);
      expect((await db.hgetJson('eos:pinw', 'st-owner')).weak).toBe(false);
    });

    test('行事曆連結：開了才有；連結不用登入就抓得到，內容照這個人的權限、不放範例', async () => {
      const t = tok.owner;
      await put('rec/clients/c1', { rec: { name: '林小姐', phone: '0912-000-111' } }, t);
      await put('rec/events/e1', {
        rec: {
          title: '林小恩 抓周派對', date: '2026-12-30', start: '09:00', status: 'signed', clientId: 'c1', pmId: 'st-owner', staffIds: ['st-amy'], venue: '本館',
        },
      }, t);
      await put('rec/events/e2', {
        rec: {
          title: '只有柏丞的活動', date: '2026-12-31', start: '10:00', status: 'prep', pmId: 'st-owner', staffIds: [],
        },
      }, t);
      await put('rec/events/e9', {
        rec: {
          title: '範例活動', date: '2026-12-31', start: '10:00', status: 'prep', pmId: 'st-owner', demo: true,
        },
      }, t);
      expect((await get('cal', t)).data.cal).toBe(null);
      let r = await post('cal', {}, t);
      expect(r.status).toBe(200);
      expect(r.data.cal).toMatchObject({ scope: 'all', tasks: false });
      const ownerTok = r.data.cal.token;
      expect((await get('start', t)).data.cal).toBe(true);
      // 再拿一次是同一把鑰匙：舊連結照樣能用
      expect((await get('cal', t)).data.cal.token).toBeTruthy();
      r = await feed(ownerTok);
      expect(r.status).toBe(200);
      expect(r.headers['content-type']).toMatch(/^text\/calendar/);
      const mine = events(r.data);
      expect(mine.map((e) => e.SUMMARY).sort()).toEqual(['只有柏丞的活動', '林小恩 抓周派對']);
      expect(mine.find((e) => e.SUMMARY === '林小恩 抓周派對').DESCRIPTION).toContain('0912-000-111');
      expect(mine.find((e) => e.SUMMARY === '林小恩 抓周派對').URL).toBe(`http://${host}/event-os/#/event/e1`);
      expect(unfold(r.data)).toContain('X-WR-CALNAME:原准苑商行｜柏丞');

      // 工讀生：預設只有自己參加的；看不到客人資料，行事曆裡也沒有
      r = await post('cal', {}, tok.part);
      expect(r.data.cal.scope).toBe('mine');
      const partFeed = events((await feed(r.data.cal.token)).data);
      expect(partFeed.map((e) => e.SUMMARY)).toEqual(['林小恩 抓周派對']);
      expect(EOS.canRead(EOS.defaultPerms(), { role: 'part' }, 'clients')).toBe(false);
      expect(partFeed[0].DESCRIPTION || '').not.toContain('0912');
    });

    test('換新連結：舊的馬上失效；關掉、亂改、別種連結、停用的人都抓不到', async () => {
      const t = tok.owner;
      const old = (await get('cal', t)).data.cal.token;
      const renew = await post('cal', { mode: 'renew', tasks: true }, t);
      expect(renew.data.cal.tasks).toBe(true);
      expect((await feed(old)).status).toBe(404);
      expect((await feed(renew.data.cal.token)).status).toBe(200);
      expect((await feed(`${renew.data.cal.token}x`)).status).toBe(404);
      expect((await api.get(`${base}/cal/nothing.ics`)).status).toBe(404);
      // 登入用的 token 不能拿來當行事曆連結
      expect((await feed(t)).status).toBe(404);
      // 只改「放哪些」不會換連結
      const same = await post('cal', { scope: 'mine' }, t);
      expect((await feed(renew.data.cal.token)).status).toBe(200);
      expect(same.data.cal.scope).toBe('mine');
      expect((await post('cal', { mode: 'off' }, t)).data.cal).toBe(null);
      expect((await feed(renew.data.cal.token)).status).toBe(404);
      expect((await get('start', t)).data.cal).toBe(false);
      // 停用的同事：連結失效
      const partTok = (await get('cal', tok.part)).data.cal.token;
      expect((await feed(partTok)).status).toBe(200);
      const st = (await get('data', t)).data.data.staff.find((s) => s.id === 'st-amy');
      expect((await put('rec/staff/st-amy', { rec: { ...st, active: false } }, t)).status).toBe(200);
      expect((await feed(partTok)).status).toBe(404);
    });

    test('照片放雲端空間；雲端空間暫時不能用就存資料庫，照樣傳得上去', async () => {
      const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000, 1)]);
      const up = () => api.post(`${base}/photo`, jpg, { headers: { Authorization: `Bearer ${tok.owner}`, 'Content-Type': 'image/jpeg' } });
      let r = await up();
      expect(r.status).toBe(201);
      expect(r.data.where).toBe('blob');
      expect(r.data.url).toMatch(/^https:\/\/blob\.example\/event-os\/[a-f0-9]{32}\.jpg$/);
      expect(blobs.at(-1).o).toMatchObject({ access: 'public', contentType: 'image/jpeg' });
      blobDown = true;
      r = await up();
      blobDown = false;
      expect(r.status).toBe(201);
      expect(r.data.where).toBe('db');
      expect(r.data.url).toMatch(/^\/event-os\/api\/img\/[a-f0-9]{32}$/);
      const img = await api.get(`http://${host}${r.data.url}`, { responseType: 'arraybuffer' });
      expect(img.status).toBe(200);
      expect(Buffer.from(img.data).equals(jpg)).toBe(true);
    });
  });
}

flows('記憶體', () => new MemoryStore());
flows('Redis', () => new RedisRestStore({ url: 'https://kv.example', token: 't', http: fakeRedis() }));
