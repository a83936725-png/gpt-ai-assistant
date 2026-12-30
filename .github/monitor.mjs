// Production monitor, run by .github/workflows/monitor.yml (the same file is copied into each repo).
//   MONITOR_KIND=health  probe each check against each base URL, retrying twice so a cold start or a blip is not an alert.
//   MONITOR_KIND=audit   npm audit of production dependencies; high or critical advisories fail.
// When something fails, one GitHub issue is opened (label monitor-health / monitor-audit). The same failure an hour later
// adds nothing, so nobody gets an email every hour; a different failure adds one comment; recovery comments and closes it.
// The repo owner is notified of new issues and comments by GitHub (web, app and email, per their notification settings).
//
// Env:
//   MONITOR_BASE      one or more base URLs, separated by spaces, commas or new lines (public repos: keep it in a secret)
//   MONITOR_CHECKS    JSON: [{ "name", "path", "method", "body", "status", "json": { key: value }, "text" }]
//                     "{{now}}" in a body becomes the current time in milliseconds
//   MONITOR_HIDE_URL  1 = never write the base URL in logs, the job summary or issues (public repos)
//   MONITOR_NEED_BASE 1 = no MONITOR_BASE opens an issue saying how to set it (closed by the first run that has it);
//                     the run itself stays green so nobody gets a failed-run email every hour
//   MONITOR_RETRY_MS  wait between attempts (default 20000)
//   GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_API_URL, GITHUB_STEP_SUMMARY, GITHUB_SERVER_URL, GITHUB_RUN_ID (set by Actions)
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

const { env } = process;
const KIND = env.MONITOR_KIND === 'audit' ? 'audit' : 'health';
const LABEL = `monitor-${KIND}`;
const HIDE = env.MONITOR_HIDE_URL === '1';
const RETRY_MS = Number(env.MONITOR_RETRY_MS || 20000);
const API = (env.GITHUB_API_URL || 'https://api.github.com').replace(/\/$/, '');
const REPO = env.GITHUB_REPOSITORY;
const RUN = env.GITHUB_RUN_ID ? `${env.GITHUB_SERVER_URL || 'https://github.com'}/${REPO}/actions/runs/${env.GITHUB_RUN_ID}` : '';
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const taipei = () => new Date().toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false });
const summary = (s) => { if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${s}\n`); };

async function gh(method, path, body) {
  const r = await fetch(`${API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (r.status === 422 && method === 'POST' && path.endsWith('/labels')) return null; // the label is already there
  if (!r.ok) throw new Error(`GitHub ${method} ${path.split('?')[0]}: HTTP ${r.status}`);
  return r.status === 204 ? null : r.json();
}

// One probe: status, then JSON fields or a piece of text. Never echoes the response body.
async function probe(base, c) {
  const t0 = Date.now();
  const body = c.body ? JSON.stringify(c.body).replace(/"\{\{now\}\}"/g, String(Date.now())) : undefined;
  try {
    const r = await fetch(base.replace(/\/$/, '') + c.path, {
      method: c.method || (body ? 'POST' : 'GET'),
      headers: { 'User-Agent': 'repo-monitor', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(20000),
    });
    const text = await r.text();
    const ms = Date.now() - t0;
    if (r.status !== (c.status || 200)) return { ok: false, why: `HTTP ${r.status}`, ms };
    if (c.json) {
      let j;
      try { j = JSON.parse(text); } catch (e) { return { ok: false, why: '回應不是 JSON', ms }; }
      const bad = Object.entries(c.json).find(([k, v]) => !j || j[k] !== v);
      if (bad) return { ok: false, why: `${bad[0]} 不是 ${JSON.stringify(bad[1])}`, ms };
    }
    if (c.text && !text.includes(c.text)) return { ok: false, why: '頁面內容不對', ms };
    return { ok: true, ms };
  } catch (e) {
    const ms = Date.now() - t0;
    return { ok: false, why: e && e.name === 'TimeoutError' ? '20 秒沒回應' : '連不上', ms };
  }
}

async function health() {
  const bases = String(env.MONITOR_BASE || '').split(/[\s,]+/).filter(Boolean);
  if (!bases.length) {
    console.log('::warning::沒有設定 MONITOR_BASE（要檢查的網址），這次不檢查');
    summary('沒有設定 MONITOR_BASE，這次不檢查。');
    if (env.MONITOR_NEED_BASE !== '1') return null;
    return {
      sig: 'no-base',
      title: '監控還沒設定要檢查的網址',
      lines: ['- 到這個 repo 的 **Settings → Secrets and variables → Actions → New repository secret**，名稱填 `MONITOR_BASE`，'
        + '內容填正式網站的網址（例如 `https://你的專案.vercel.app`；有兩個以上用空白隔開）。設好之後下一次檢查會自動關掉這張。'],
      ok: false,
      soft: true,
    };
  }
  const checks = JSON.parse(env.MONITOR_CHECKS || '[]');
  const label = (b, i) => {
    if (bases.length === 1) return HIDE ? '' : `${new URL(b).host} `;
    return HIDE ? `站 ${i + 1} ` : `${new URL(b).host} `;
  };
  const jobs = bases.flatMap((b, i) => checks.map((c) => ({ b, c, name: `${label(b, i)}${c.name}`.trim() })));
  const retry = async (prev, left) => { // two more tries for the ones that failed, one after the other
    if (!left || prev.every((r) => r.ok)) return prev;
    await sleep(RETRY_MS);
    return retry(await Promise.all(jobs.map((j, i) => (prev[i].ok ? prev[i] : probe(j.b, j.c)))), left - 1);
  };
  const res = await retry(await Promise.all(jobs.map((j) => probe(j.b, j.c))), 2);
  summary('| 檢查 | 結果 | 時間 |\n|---|---|---|');
  jobs.forEach((j, i) => {
    const r = res[i];
    console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${j.name}${r.ok ? '' : `：${r.why}`}（${r.ms} ms）`);
    summary(`| ${j.name} | ${r.ok ? '正常' : `失敗：${r.why}`} | ${r.ms} ms |`);
  });
  const bad = jobs.map((j, i) => ({ name: j.name, why: res[i].why, ok: res[i].ok })).filter((x) => !x.ok);
  return {
    sig: bad.map((x) => `${x.name}|${x.why}`).sort().join(';'),
    title: `正式環境檢查失敗：${bad.map((x) => x.name).join('、')}`,
    lines: bad.map((x) => `- **${x.name}**：${x.why}（試了 3 次，間隔 ${Math.round(RETRY_MS / 1000)} 秒）`),
    ok: !bad.length,
  };
}

function audit() {
  let out;
  try {
    out = execFileSync('npm', ['audit', '--omit=dev', '--json'], { encoding: 'utf8', maxBuffer: 64e6, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) { out = e.stdout || ''; } // npm audit exits 1 when it finds anything
  let j;
  try { j = JSON.parse(out); } catch (e) { j = null; }
  if (!j || j.error || !j.vulnerabilities) {
    const e = j && j.error;
    throw new Error(`npm audit 沒有跑完${e && (e.summary || e.code) ? `：${e.summary || e.code}` : '（可能是連不上套件庫，下次會再試）'}`);
  }
  const bad = Object.values(j.vulnerabilities).filter((v) => v.severity === 'high' || v.severity === 'critical');
  const fix = (v) => {
    if (!v.fixAvailable) return '還沒有修正版';
    if (v.fixAvailable === true) return '`npm audit fix` 可以修';
    return `要升到 ${v.fixAvailable.name}@${v.fixAvailable.version}${v.fixAvailable.isSemVerMajor ? '（大版本，可能不相容）' : ''}`;
  };
  const why = (v) => (v.via || []).filter((x) => typeof x === 'object').map((x) => `[${x.title}](${x.url})`);
  summary(bad.length ? bad.map((v) => `- ${v.name}（${v.severity}）`).join('\n') : '正式環境的套件沒有高風險漏洞。');
  bad.forEach((v) => console.log(`FAIL ${v.name} ${v.severity} ${v.range}`));
  return {
    sig: bad.map((v) => `${v.name}|${v.severity}|${v.range}`).sort().join(';'),
    title: `套件有高風險漏洞：${bad.map((v) => v.name).join('、')}`,
    lines: bad.map((v) => {
      const w = why(v);
      return `- **${v.name}** ${v.range}（${v.severity}）${w.length ? `：${w.join('、')}` : `：經由 ${(v.via || []).join('、')}`}。${fix(v)}`;
    }),
    ok: !bad.length,
  };
}

const mark = (sig) => `<!-- monitor:sig=${Buffer.from(sig).toString('base64')} -->`;
const sigOf = (text) => {
  const m = /<!-- monitor:sig=([A-Za-z0-9+/=]*) -->/.exec(text || '');
  return m ? Buffer.from(m[1], 'base64').toString() : null;
};

async function report(r) {
  const open = await gh('GET', `/repos/${REPO}/issues?state=open&labels=${LABEL}&per_page=5`);
  let issue = (open || []).find((i) => !i.pull_request);
  const tail = `\n\n${taipei()}（台北時間）${RUN ? `・[這次檢查的紀錄](${RUN})` : ''}`;
  if (issue && r.sig !== 'no-base' && sigOf(issue.body) === 'no-base') { // the URL is set now: that issue is done
    await gh('POST', `/repos/${REPO}/issues/${issue.number}/comments`, { body: `網址設好了，開始檢查。${tail}` });
    await gh('PATCH', `/repos/${REPO}/issues/${issue.number}`, { state: 'closed', state_reason: 'completed' });
    issue = null;
  }
  if (r.ok) {
    if (!issue) return;
    await gh('POST', `/repos/${REPO}/issues/${issue.number}/comments`, { body: `已經恢復正常。${tail}` });
    await gh('PATCH', `/repos/${REPO}/issues/${issue.number}`, { state: 'closed', state_reason: 'completed' });
    console.log(`恢復正常，關掉 #${issue.number}`);
    return;
  }
  const what = KIND === 'health'
    ? '正式網站有地方不正常（每小時自動檢查）：'
    : '正式環境用到的套件有高風險漏洞（每天自動檢查，開發工具不算）：';
  const next = KIND === 'health'
    ? '\n\n先打開網站看看；再到 Vercel 的 Deployments 和 Logs 看最近一次部署和錯誤。修好之後下一次檢查會自動在這裡留言並關掉。'
    : '\n\n修好、推上去合併後，下一次檢查會自動關掉這張。';
  const text = `${what}\n\n${r.lines.join('\n')}${next}${tail}\n${mark(r.sig)}`;
  if (!issue) {
    await gh('POST', `/repos/${REPO}/labels`, { name: LABEL, color: 'd93f0b', description: '自動監控開的' });
    const made = await gh('POST', `/repos/${REPO}/issues`, { title: r.title.slice(0, 200), body: text, labels: [LABEL] });
    console.log(`開了 #${made.number}`);
    return;
  }
  const comments = await gh('GET', `/repos/${REPO}/issues/${issue.number}/comments?per_page=100`);
  const last = [...(comments || [])].reverse().map((c) => sigOf(c.body)).find((s) => s !== null);
  const prev = last !== undefined ? last : sigOf(issue.body);
  if (prev === r.sig) { console.log(`跟上次一樣，#${issue.number} 不再留言`); return; }
  await gh('POST', `/repos/${REPO}/issues/${issue.number}/comments`, { body: `狀況變了：\n\n${r.lines.join('\n')}${tail}\n${mark(r.sig)}` });
  console.log(`狀況變了，留言在 #${issue.number}`);
}

try {
  const r = KIND === 'audit' ? audit() : await health();
  if (r) {
    if (REPO && env.GITHUB_TOKEN) await report(r);
    if (!r.ok && !r.soft) process.exitCode = 1;
  }
} catch (e) {
  console.log(`::error::${e.message}`);
  process.exitCode = 1;
}
