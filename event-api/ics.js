/* 行事曆訂閱（.ics）：把活動、預約、行程（和跟期工作）變成手機行事曆看得懂的格式。
 * 一個人一條私人連結，Google 行事曆、iPhone 行事曆訂閱後會自己定期更新、自己提醒。
 * 只放這個人在系統裡看得到的東西（資料先照權限遮好才傳進來），範例資料不放。 */

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
const TZ_OFFSET = 8; // 台灣沒有日光節約時間，一律 UTC+8

const pad = (n) => String(n).padStart(2, '0');
const stamp = (t) => {
  const d = new Date(t);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
};
const dateOnly = (day) => day.replace(/-/g, '');
const ms = (day, hm) => {
  const [y, m, d] = day.split('-').map(Number);
  const [H, M] = hm.split(':').map(Number);
  return Date.UTC(y, m - 1, d, H - TZ_OFFSET, M);
};
const nextDay = (day) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
};
const localDay = (t) => new Date(t + TZ_OFFSET * 3600e3).toISOString().slice(0, 10);

// 文字裡的反斜線、分號、逗號、換行要跳脫；一行超過 75 bytes 要折行（中文一個字 3 bytes）
const text = (s) => String(s == null ? '' : s)
  .replace(/\\/g, '\\\\')
  .replace(/;/g, '\\;')
  .replace(/,/g, '\\,')
  .replace(/\r?\n/g, '\\n');
function fold(line) {
  const out = [];
  let cur = '';
  let n = 0;
  Array.from(line).forEach((ch) => {
    const b = Buffer.byteLength(ch);
    if (n + b > 75) {
      out.push(cur);
      cur = ` ${ch}`;
      n = 1 + b;
    } else {
      cur += ch;
      n += b;
    }
  });
  out.push(cur);
  return out.join('\r\n');
}

// 開始、結束時間：有時間就是幾點到幾點；沒有時間就是整天
function when(day, start, end, minutes) {
  if (!HM.test(start || '')) return { allDay: true, lines: [`DTSTART;VALUE=DATE:${dateOnly(day)}`, `DTEND;VALUE=DATE:${dateOnly(nextDay(day))}`] };
  const s = ms(day, start);
  const e = HM.test(end || '') && ms(day, end) > s ? ms(day, end) : s + minutes * 60e3;
  return { allDay: false, lines: [`DTSTART:${stamp(s)}`, `DTEND:${stamp(e)}`] };
}
const alarm = (trigger, what) => ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${text(what)}`, `TRIGGER:${trigger}`, 'END:VALARM'];

/**
 * @param {object} o
 * @param {object} o.data   這個人看得到的資料（events、schedule、clients、staff，已經照權限遮過）
 * @param {string} o.me     這個人的員工編號
 * @param {string} o.scope  'mine'＝只有我負責或參加的；'all'＝看得到的全部
 * @param {boolean} o.tasks 要不要放跟期工作（整天的項目）
 * @param {string} o.base   系統網址（https://…/event-os/），每一項會附上打開系統的連結
 * @param {string} o.name   行事曆名稱
 * @param {number} o.now
 */
export function buildIcs({
  data, me, scope = 'mine', tasks = false, base = '', name = '活動行事曆', now = Date.now(),
}) {
  const today = localDay(now);
  const from = localDay(now - 60 * 86400e3);
  const to = localDay(now + 400 * 86400e3);
  const inRange = (day) => DAY.test(day || '') && day >= from && day <= to;
  const real = (r) => r && !r.demo;
  const staffName = (id) => ((data.staff || []).find((s) => s.id === id) || {}).name || '';
  const client = (id) => (data.clients || []).find((c) => c.id === id);
  const mineEv = (e) => scope === 'all' || e.pmId === me || (e.staffIds || []).includes(me);
  const mineSc = (x) => scope === 'all' || !(x.staffIds || []).length || x.staffIds.includes(me);
  const statusName = {
    inquiry: '詢問中', quoted: '已報價', signed: '已簽約', prep: '籌備中', done: '活動完成', closed: '已結案',
  };
  const items = [];
  const push = (it) => { if (items.length < 2000) items.push(it); };

  (data.events || []).filter((e) => real(e) && e.status !== 'cancel' && inRange(e.date) && mineEv(e)).forEach((e) => {
    const c = client(e.clientId);
    const head = [e.adults ? `大人 ${e.adults}` : '', e.kids ? `小孩 ${e.kids}` : ''].filter(Boolean).join('・');
    const t = when(e.date, e.start, e.end, 180);
    push({
      uid: `ev-${e.id}`,
      t,
      title: e.title || '活動',
      where: [e.venue, e.address].filter(Boolean).join(' '),
      lines: [
        [e.type, statusName[e.status] || ''].filter(Boolean).join('・'),
        c ? `客人：${[c.name, c.phone].filter(Boolean).join(' ')}` : '',
        head ? `人數：${head}` : '',
        e.pmId ? `負責：${staffName(e.pmId)}` : '',
      ],
      url: `${base}#/event/${e.id}`,
      tentative: ['inquiry', 'quoted'].includes(e.status),
      alarms: t.allDay ? [alarm('-PT15H', `明天：${e.title || '活動'}`)] : [alarm('-P1D', `明天：${e.title || '活動'}`), alarm('-PT2H', `兩小時後：${e.title || '活動'}`)],
      at: e.updatedAt,
      rev: e.rev,
    });
  });

  (data.schedule || []).filter((x) => real(x) && inRange(x.date) && mineSc(x)).forEach((x) => {
    const booking = !!x.clientId;
    if (booking && ['cancel', 'noshow'].includes(x.status || '')) return;
    const c = booking ? client(x.clientId) : null;
    const t = when(x.date, x.time, x.end, 60);
    const title = x.kind && !String(x.title || '').startsWith(x.kind) ? `${x.kind}｜${x.title || ''}` : (x.title || x.kind || '行程');
    push({
      uid: `sc-${x.id}`,
      t,
      title,
      where: x.place || '',
      lines: [
        c ? `客人：${[c.name, c.phone].filter(Boolean).join(' ')}` : '',
        (x.staffIds || []).length ? `同事：${x.staffIds.map(staffName).filter(Boolean).join('、')}` : '',
        x.note || '',
      ],
      url: booking ? `${base}#/bookings` : `${base}#/calendar/${x.date.slice(0, 7)}/${x.date}`,
      alarms: t.allDay || x.kind === '休假' ? [] : [alarm('-PT1H', `一小時後：${title}`)],
      at: x.updatedAt,
      rev: x.rev,
    });
  });

  if (tasks) {
    (data.events || []).filter((e) => real(e) && !['cancel', 'closed'].includes(e.status) && mineEv(e)).forEach((e) => {
      (e.tasks || []).filter((k) => !k.done && inRange(k.due) && k.due >= today).forEach((k, i) => push({
        uid: `tk-${e.id}-${k.id || i}`,
        t: when(k.due, '', '', 0),
        title: `☐ ${k.title}（${e.title || '活動'}）`,
        where: '',
        lines: ['跟期工作：做完記得在系統裡打勾'],
        url: `${base}#/event/${e.id}/tasks`,
        alarms: [],
        at: e.updatedAt,
        rev: e.rev,
      }));
    });
  }

  const dt = stamp(now);
  const out = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//event-os//calendar//ZH-TW', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${text(name)}`, 'X-WR-TIMEZONE:Asia/Taipei', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H',
  ];
  items.forEach((it) => {
    const desc = [...it.lines.filter(Boolean), it.url ? `打開系統：${it.url}` : ''].filter(Boolean).join('\n');
    out.push(
      'BEGIN:VEVENT',
      `UID:${it.uid}@event-os`,
      `DTSTAMP:${dt}`,
      ...it.t.lines,
      `SUMMARY:${text(it.title)}`,
      ...(it.where ? [`LOCATION:${text(it.where)}`] : []),
      ...(desc ? [`DESCRIPTION:${text(desc)}`] : []),
      ...(it.url ? [`URL:${it.url}`] : []),
      `STATUS:${it.tentative ? 'TENTATIVE' : 'CONFIRMED'}`,
      'TRANSP:OPAQUE',
      ...(Number.isFinite(it.at) ? [`LAST-MODIFIED:${stamp(it.at)}`] : []),
      `SEQUENCE:${Number.isInteger(it.rev) ? it.rev : 0}`,
      ...it.alarms.flat(),
      'END:VEVENT',
    );
  });
  out.push('END:VCALENDAR');
  return { ics: `${out.map(fold).join('\r\n')}\r\n`, count: items.length };
}

export default buildIcs;
