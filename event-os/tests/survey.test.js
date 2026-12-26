/* 活動後的滿意度問卷：活動那天以後才能傳；客人點星星、寫意見，答案記回那場活動。
 * 跟需求問卷是不同的鑰匙，互不影響；Google 評論連結只給 https 的，每位客人都看得到（不分分數）。 */
import path from 'path';
import {
  afterAll, beforeAll, describe, expect, test,
} from '@jest/globals';
import express from 'express';
import axios from 'axios';
import { createEventRouter, loadCore } from '../../event-api/index.js';
import { MemoryStore } from '../../mom-api/store.js';

const EOS = loadCore();
const api = axios.create({ validateStatus: () => true, maxRedirects: 0 });
const auth = (tok) => ({ headers: { Authorization: `Bearer ${tok}` } });

describe('滿意度問卷的規則', () => {
  const ev = (o) => ({
    id: 'e', title: 'x', date: '2026-10-04', status: 'done', ...o,
  });
  test('活動那天以後才開；取消的不行、沒日期的不行', () => {
    expect(EOS.surveyOpen(ev(), '2026-10-04')).toBe(true);
    expect(EOS.surveyOpen(ev(), '2026-10-03')).toBe(false);
    expect(EOS.surveyOpen(ev({ status: 'cancel' }), '2026-12-01')).toBe(false);
    expect(EOS.surveyOpen(ev({ date: '' }), '2026-12-01')).toBe(false);
    expect(EOS.surveyOpen(ev({ status: 'closed' }), '2026-12-01')).toBe(true);
  });
  test('星星只收 1–5、推薦只收 0–10 的整數', () => {
    const a = EOS.cleanAnswers(EOS.SURVEY, {
      overall: '4', decor: 9, flow: 0, service: 3.6, value: 'abc', nps: '10', like: ' 很棒 ', photo: '亂填', next: ['生日派對', '亂填'], share: '是',
    });
    expect(a.overall).toBe(4);
    expect(a.decor).toBe('');
    expect(a.flow).toBe('');
    expect(a.value).toBe('');
    expect(a.nps).toBe(10);
    expect(a.like).toBe('很棒');
    expect(a.photo).toBe('');
    expect(a.next).toEqual(['生日派對']);
    expect(EOS.cleanAnswers(EOS.SURVEY, { nps: -1 }).nps).toBe('');
    expect(EOS.cleanAnswers(EOS.SURVEY, { nps: 0 }).nps).toBe(0);
  });
  test('推薦分組、要關心、照片同意', () => {
    expect([10, 9, 8, 7, 6, 0, '', undefined].map(EOS.npsGroup)).toEqual(['pro', 'pro', 'mid', 'mid', 'low', 'low', '', '']);
    const done = (s) => ev({ survey: s, surveyAt: 1 });
    expect(EOS.surveyLow(done({ overall: 3, nps: 9 }))).toBe(true);
    expect(EOS.surveyLow(done({ overall: 5, nps: 6 }))).toBe(true);
    expect(EOS.surveyLow(done({ overall: 4, nps: 8 }))).toBe(false);
    expect(EOS.surveyLow(ev({ survey: { overall: 1 } }))).toBe(false); // 還沒送出（沒有 surveyAt）不算
    expect(EOS.surveyConsent(done({ overall: 5, photo: '可以，但只放沒拍到臉的' }))).toBe('noface');
    expect(EOS.surveyConsent(done({ overall: 5, photo: '不要公開' }))).toBe('private');
    expect(EOS.surveyConsent(done({ overall: 5, photo: '' }))).toBe('');
    expect(EOS.starsText(4)).toBe('★★★★☆');
    expect(EOS.starsText(0)).toBe('');
  });
  test('統計：回覆率、各項平均、推薦分數；該傳的只算 30 天內還沒傳的', () => {
    const evs = [
      ev({ id: 'a', survey: { overall: 5, nps: 10, decor: 4 }, surveyAt: 1, sk: 'k' }),
      ev({ id: 'b', survey: { overall: 3, nps: 6 }, surveyAt: 2, sk: 'k' }),
      ev({ id: 'c', sk: 'k' }),
      ev({ id: 'd', date: '2026-11-30' }),
      ev({ id: 'f', date: '2026-10-01' }),
      ev({ id: 'g', date: '2026-12-02', status: 'cancel' }),
      ev({ id: 'h', date: '2026-12-20' }),
    ];
    const s = EOS.surveyStats(evs);
    expect(s).toMatchObject({
      n: 2, sent: 3, rate: 67, low: 1,
    });
    expect(s.avg.overall).toEqual({ n: 2, avg: 4 });
    expect(s.avg.decor).toEqual({ n: 1, avg: 4 });
    expect(s.nps).toMatchObject({
      n: 2, pro: 1, mid: 0, low: 1, score: 0,
    });
    expect(EOS.surveyDue(evs, '2026-12-05').map((e) => e.id)).toEqual(['d']);
  });
});

describe('滿意度問卷連結', () => {
  let srv; let base; let owner; let part; let sv; let form;
  const store = new MemoryStore();
  const evRec = {
    id: 'ev-s',
    title: '林小恩抓周',
    type: '抓周',
    date: '2026-01-10',
    status: 'done',
    form: { contact: '林小姐' },
    consent: '',
    fin: { quote: [{ name: '場地', qty: 1, price: 8800 }], costs: [] },
    tasks: [
      {
        id: 't1', phase: 8, title: '客戶回饋', due: '2026-01-17', done: false,
      },
      {
        id: 't2', phase: 8, title: '照片整理', due: '2026-01-17', done: false,
      },
    ],
  };
  beforeAll(async () => {
    const router = createEventRouter({ store, env: { NODE_ENV: 'test', EVENT_AUTH_SECRET: 's'.repeat(40) }, EOS });
    const app = express();
    app.use('/event-os/api', router);
    app.use('/event-os', express.static(path.join(process.cwd(), 'event-os')));
    srv = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
    base = `http://127.0.0.1:${srv.address().port}/event-os`;
    await api.post(`${base}/api/setup`, { company: '小日子活動企劃', name: '柏丞', pin: '2468' });
    owner = (await api.post(`${base}/api/login`, { sid: 'st-owner', pin: '2468' })).data.token;
    await api.put(`${base}/api/rec/staff/st-part`, { rec: { id: 'st-part', name: '小美', role: 'part', active: true } }, auth(owner));
    await api.post(`${base}/api/staff-pin`, { id: 'st-part', pin: '1357' }, auth(owner));
    part = (await api.post(`${base}/api/login`, { sid: 'st-part', pin: '1357' })).data.token;
    expect((await api.put(`${base}/api/rec/events/ev-s`, { rec: evRec }, auth(owner))).status).toBe(200);
    expect((await api.put(`${base}/api/rec/events/ev-later`, {
      rec: {
        id: 'ev-later', title: '明年的派對', type: '生日派對', date: '2099-05-01', status: 'confirmed',
      },
    }, auth(owner))).status).toBe(200);
  });
  afterAll(() => new Promise((r) => { srv.close(r); }));
  const qlink = (body, tok = owner) => api.post(`${base}/api/qlink`, body, auth(tok));
  const load = (t) => api.post(`${base}/api/q/load`, { t });
  const save = (t, answers) => api.post(`${base}/api/q/save`, { t, answers });
  const getEv = async (id) => (await api.get(`${base}/api/data`, auth(owner))).data.data.events.find((e) => e.id === id);

  test('活動還沒到不能傳；工讀生、沒登入都不能產生連結', async () => {
    expect((await api.post(`${base}/api/qlink`, { id: 'ev-s', kind: 'survey' })).status).toBe(401);
    expect((await qlink({ id: 'ev-s', kind: 'survey' }, part)).status).toBe(403);
    const later = await qlink({ id: 'ev-later', kind: 'survey' });
    expect(later.status).toBe(400);
    expect(later.data.error).toMatch(/活動那天以後/);
  });

  test('產生連結：用自己的鑰匙，記下第一次傳的時間；再按一次沿用', async () => {
    const r = await qlink({ id: 'ev-s', kind: 'survey' });
    expect(r.status).toBe(200);
    sv = r.data.token;
    expect(r.data.rec.sk).toBeTruthy();
    expect(r.data.rec.qk || '').toBe('');
    expect(r.data.rec.surveySent).toBeGreaterThan(0);
    const again = await qlink({ id: 'ev-s', kind: 'survey' });
    expect(again.data.rec.sk).toBe(r.data.rec.sk);
    expect(again.data.rec.surveySent).toBe(r.data.rec.surveySent);
    form = (await qlink({ id: 'ev-s' })).data.token;
    expect(form).toBeTruthy();
  });

  test('客人打開：滿意度的題目，沒有金額、沒有需求問卷的答案', async () => {
    const r = await load(sv);
    expect(r.status).toBe(200);
    expect(r.data).toMatchObject({
      kind: 'survey', company: '小日子活動企劃', title: '林小恩抓周', date: '2026-01-10', answers: {}, at: 0, review: '',
    });
    expect(r.data.fields.map((f) => f.k)).toEqual(EOS.SURVEY.map((f) => f.k));
    expect(r.data.fields.find((f) => f.k === 'overall')).toMatchObject({ t: 'stars', req: true });
    expect(r.data.fields.find((f) => f.k === 'nps').t).toBe('nps');
    expect(JSON.stringify(r.data)).not.toMatch(/8800|fin|quote|林小姐|sk|qk/);
    // 需求問卷的連結還是打開需求問卷
    const f = await load(form);
    expect(f.data.kind).toBe('form');
    expect(f.data.answers.contact).toBe('林小姐');
  });

  test('沒點整體的星星不能送出；送出後記回活動、「客戶回饋」打勾，其他不動', async () => {
    const no = await save(sv, { like: '很棒' });
    expect(no.status).toBe(400);
    expect(no.data.error).toMatch(/星星/);
    const r = await save(sv, {
      overall: 5, decor: 5, flow: 4, service: 7, nps: 9, like: '佈置很美', better: '', share: '是', photo: '可以，但只放沒拍到臉的', next: ['生日派對'], nextWhen: '明年', title: '改名', consent: 'public',
    });
    expect(r.status).toBe(200);
    expect(r.data.at).toBeGreaterThan(0);
    expect(r.data.answers).toMatchObject({
      overall: 5, decor: 5, flow: 4, service: '', nps: 9, like: '佈置很美', share: '是', next: ['生日派對'],
    });
    const ev = await getEv('ev-s');
    expect(ev.title).toBe('林小恩抓周');
    expect(ev.consent).toBe('');
    expect(ev.fin.quote[0].price).toBe(8800);
    expect(ev.survey.overall).toBe(5);
    expect(ev.surveyAt).toBeGreaterThan(0);
    expect(ev.updatedBy).toBe('client');
    expect(ev.tasks.find((t) => t.title === '客戶回饋')).toMatchObject({ done: true, by: 'client' });
    expect(ev.tasks.find((t) => t.title === '照片整理').done).toBe(false);
    expect(EOS.surveyConsent(ev)).toBe('noface');
    // 再改一次：只改送來的，其他保留
    const r2 = await save(sv, { better: '停車可以先說' });
    expect(r2.data.answers).toMatchObject({ overall: 5, like: '佈置很美', better: '停車可以先說' });
  });

  test('同事開著舊的畫面存檔，不會蓋掉客人剛填的', async () => {
    const before = await getEv('ev-s');
    await save(sv, { nps: 10 });
    const stale = await api.put(`${base}/api/rec/events/ev-s`, { rec: { ...before, notes: '舊畫面' } }, auth(owner));
    expect(stale.status).toBe(409);
    expect((await getEv('ev-s')).survey.nps).toBe(10);
  });

  test('Google 評論連結：只給 https 的，不分分數都給', async () => {
    const setReview = async (u) => {
      const cur = (await api.get(`${base}/api/data`, auth(owner))).data.data.settings;
      expect((await api.put(`${base}/api/rec/settings/main`, { rec: { ...cur, reviewUrl: u } }, auth(owner))).status).toBe(200);
    };
    await setReview('javascript:alert(1)');
    expect((await load(sv)).data.review).toBe('');
    await setReview('http://g.page/r/abc/review');
    expect((await load(sv)).data.review).toBe('');
    await setReview('https://g.page/r/abc/review');
    expect((await load(sv)).data.review).toBe('https://g.page/r/abc/review');
    const low = await save(sv, { overall: 2, nps: 3 });
    expect(low.data.review).toBe('https://g.page/r/abc/review');
    // 需求問卷不給評論連結
    expect((await load(form)).data.review).toBe('');
  });

  test('兩種連結各自的鑰匙：換新、停用滿意度不影響需求問卷；取消的活動關閉', async () => {
    const renew = await qlink({ id: 'ev-s', kind: 'survey', mode: 'renew' });
    expect((await load(sv)).status).toBe(404);
    expect((await load(renew.data.token)).status).toBe(200);
    expect((await load(form)).status).toBe(200);
    const off = await qlink({ id: 'ev-s', kind: 'survey', mode: 'off' });
    expect(off.data.token).toBe('');
    expect((await load(renew.data.token)).status).toBe(404);
    expect((await load(form)).status).toBe(200);
    const t3 = (await qlink({ id: 'ev-s', kind: 'survey' })).data.token;
    const cur = await getEv('ev-s');
    expect((await api.put(`${base}/api/rec/events/ev-s`, { rec: { ...cur, status: 'cancel' } }, auth(owner))).status).toBe(200);
    expect((await load(t3)).status).toBe(410);
    expect((await save(t3, { overall: 5 })).status).toBe(410);
    expect((await qlink({ id: 'ev-s', kind: 'survey' })).status).toBe(400);
  });

  test('問卷頁有星星和推薦分數的畫面', async () => {
    const r = await api.get(`${base}/q/`);
    expect(r.status).toBe(200);
    expect(r.data).toContain('活動滿意度問卷');
    expect(r.data).toContain('stars');
    expect(r.data).toContain('nps');
  });
});
