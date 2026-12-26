'use server';

import { db, tx } from '@/lib/db';
import { act } from '@/lib/act';
import { audit } from '@/lib/audit';
import { actionUser, checkPasswordStrength, hashPassword } from '@/lib/auth';
import { REMINDER_TYPES, SETTLEMENT_BASIS } from '@/lib/constants';
import { today } from '@/lib/dates';
import { UserError } from '@/lib/errors';
import { GMAIL, explainSmtpError, getMailAccount, mailConfigured, sendMail, smtpTransport } from '@/lib/mail';
import { canEncrypt, open as openSecret, seal } from '@/lib/secret-box';
import { runReminders } from '@/lib/domain/reminders';
import { appName, appUrl, getSettings, setSetting, notifyEmails, type Settings } from '@/lib/settings';
import { parse, z, reqText, optText, int, decimal, oneOf, rateLineSchema } from '@/lib/validate';
import { normalizeStyle } from '@/lib/quote-style';
import { DEFAULT_KIND_TEMPLATES, KIND_LABELS, normalizeRateLines } from '@/lib/quote-kind';
import { normalizeFeatures } from '@/lib/features';
import { BOT_CSV_URL, looksLikeBlockPage, parseBotCsv, type BotRate } from '@/lib/bot-rates';
import type { ActionResult } from '@/lib/errors';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const emails = (label: string) => z.array(z.string().trim().toLowerCase()).max(10).transform((list, ctx) => {
  const out = [...new Set(list.filter(Boolean))];
  for (const e of out) if (!EMAIL.test(e)) { ctx.addIssue({ code: 'custom', message: `${label}格式錯誤：${e}` }); return z.NEVER; }
  return out;
});

async function saveKey<K extends keyof Settings>(key: K, value: Settings[K], summary: string) {
  const user = await actionUser({ admin: true });
  await tx(async (t) => {
    const before = (await getSettings(t))[key];
    await setSetting(t, key, value, user.id);
    await audit(t, user, { action: 'update', entity: 'setting', id: null, summary, before, after: value });
  });
}

export async function saveCompany(input: unknown) {
  return act(async () => {
    const d = parse(z.object({ name: optText(60), app_url: optText(200) }), input);
    if (d.app_url && !/^https?:\/\/[^\s]+$/.test(d.app_url)) throw new UserError('系統網址格式錯誤（例如 https://trade.example.com）');
    const s = await getSettings();
    await saveKey('company', { name: d.name }, `修改系統名稱：${d.name ?? '（預設）'}`);
    await saveKey('notify', { ...s.notify, app_url: d.app_url ? d.app_url.replace(/\/$/, '') : null }, '修改系統網址');
  }, { message: '已儲存' });
}

export async function saveNotifyEmails(input: unknown) {
  return act(async () => {
    const d = parse(z.object({ emails: emails('Email') }), input);
    const s = await getSettings();
    await saveKey('notify', { ...s.notify, emails: d.emails }, `修改通知 Email：${d.emails.join('、') || '（使用環境變數）'}`);
  }, { message: '已儲存' });
}

export async function saveTransportModes(input: unknown) {
  return act(async () => {
    const d = parse(z.object({ modes: z.array(z.string().trim().min(1).max(20)).min(1, '至少要有一種運輸方式').max(12) }), input);
    await saveKey('transport_modes', [...new Set(d.modes)], `修改運輸方式：${d.modes.join('、')}`);
  }, { message: '已儲存' });
}

export async function saveDefaultRates(input: unknown) {
  return act(async () => {
    const d = parse(z.object({ CNY: decimal('人民幣匯率', { positive: true }), USD: decimal('美元匯率', { positive: true }) }), input);
    await saveKey('default_rates', { CNY: d.CNY, USD: d.USD }, `修改預設匯率：CNY ${d.CNY ?? '—'}、USD ${d.USD ?? '—'}`);
  }, { message: '已儲存' });
}

/** 抓台灣銀行今天的牌告匯率（只讀回來給畫面選，不會自動存；要按「儲存」才會換掉預設匯率） */
export async function fetchBotRates(): Promise<ActionResult<{ rates: { USD?: BotRate; CNY?: BotRate }; at: string }>> {
  try {
    await actionUser({ admin: true });
    // BOT_RATES_URL 只給本機測試用（指到假資料）；正式環境不用設
    const res = await fetch(process.env.BOT_RATES_URL || BOT_CSV_URL, { cache: 'no-store', signal: AbortSignal.timeout(10_000), headers: { 'User-Agent': 'Mozilla/5.0 (compatible; MiniTradeOS)' } });
    if (!res.ok) return { ok: false, error: `台灣銀行網站沒有回應（${res.status}），請稍後再試或直接手動輸入` };
    const buf = await res.arrayBuffer();
    let text = new TextDecoder('utf-8').decode(buf);
    if (!text.includes('本行') && looksLikeBlockPage(text, res.headers.get('content-type') ?? '')) {
      return { ok: false, error: '台灣銀行網站這次不讓系統自動抓（要用瀏覽器打開才看得到）。請按旁邊的「打開台銀匯率頁面」看今天的匯率，再填到上面。' };
    }
    if (!text.includes('本行')) { try { text = new TextDecoder('big5').decode(buf); } catch { /* 沒有 big5 解碼器就算了 */ } }
    const rates = parseBotCsv(text, ['USD', 'CNY']) as { USD?: BotRate; CNY?: BotRate };
    if (!rates.USD && !rates.CNY) return { ok: false, error: '讀不懂台灣銀行的匯率資料（網站可能在維護），請直接手動輸入' };
    const at = new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
    return { ok: true, data: { rates, at } };
  } catch (e) {
    if (e instanceof UserError) return { ok: false, error: e.message };
    console.error('[bot-rates]', e);
    return { ok: false, error: '連不上台灣銀行網站，請稍後再試或直接手動輸入' };
  }
}

export async function saveBillingDefaults(input: unknown) {
  return act(async () => {
    const d = parse(z.object({ default_terms_days: int('新客戶付款天數', { min: 0, max: 365, required: true }) }), input);
    await saveKey('billing', { default_terms_days: d.default_terms_days! }, `修改新客戶預設付款天數：${d.default_terms_days} 天`);
  }, { message: '已儲存' });
}

export async function saveMarginAlert(input: unknown) {
  return act(async () => {
    const d = parse(z.object({ enabled: z.boolean(), min_per_kg: decimal('每公斤至少多', { min: 0 }), min_percent: decimal('毛利率至少', { min: 0 }) }), input);
    if (d.min_percent && Number(d.min_percent) >= 100) throw new UserError('毛利率要小於 100%');
    if (d.enabled && !d.min_per_kg && !d.min_percent) throw new UserError('至少填一個：每公斤至少多少，或毛利率至少多少');
    await saveKey('margin_alert', { enabled: d.enabled, min_per_kg: d.min_per_kg, min_percent: d.min_percent },
      d.enabled ? `修改價差提醒：每公斤至少 NT$${d.min_per_kg ?? '—'}、毛利率至少 ${d.min_percent ?? '—'}%` : '關閉價差提醒');
  }, { message: '已儲存' });
}

export async function saveQuotationDefaults(input: unknown) {
  return act(async () => {
    const d = parse(z.object({
      validity_days: int('報價有效天數', { min: 0, max: 365, required: true }), default_terms: optText(3000),
      company_line: optText(500), bank_info: optText(1000),
    }), input);
    const s = await getSettings();
    await saveKey('quotation', {
      ...s.quotation, validity_days: d.validity_days!, default_terms: d.default_terms ?? '',
      company_line: d.company_line ?? '', bank_info: d.bank_info ?? '',
    }, '修改報價預設值');
  }, { message: '已儲存' });
}

/** 報價單預設樣式（新報價單一開始就用這個樣式） */
/** 把報價單上的費率表存成散貨／整櫃的範本（之後切到這個類型就帶入）；reset=true 恢復原本的範本 */
export async function saveKindTemplate(input: unknown) {
  return act(async () => {
    const d = parse(z.object({
      kind: oneOf('報價類型', ['lcl', 'fcl'] as const),
      title: optText(60),
      lines: z.array(rateLineSchema).max(30).default([]),
      reset: z.boolean().optional(),
    }), input);
    const s = await getSettings();
    const tpl = d.reset ? DEFAULT_KIND_TEMPLATES[d.kind] : { title: d.title ?? '', lines: normalizeRateLines(d.lines) };
    await saveKey('quote_kinds', { ...s.quote_kinds, [d.kind]: tpl },
      d.reset ? `${KIND_LABELS[d.kind]}報價範本恢復預設` : `修改${KIND_LABELS[d.kind]}報價範本（${tpl.lines.length} 項費用）`);
    return tpl;
  }, { message: '已存成範本' });
}

export async function saveDefaultQuoteStyle(input: unknown) {
  return act(async () => {
    const style = normalizeStyle(input);
    const s = await getSettings();
    await saveKey('quotation', { ...s.quotation, style }, `修改報價單預設樣式：${style.title}`);
  }, { message: '已設為預設樣式' });
}

export async function saveNumbering(input: unknown) {
  return act(async () => {
    const p = z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,6}$/, '編號前綴只能是 1～6 個英文或數字');
    const d = parse(z.object({ inquiry: p, quotation: p, order: p, receivable: p, settlement: p }), input);
    if (new Set(Object.values(d)).size !== 5) throw new UserError('各類編號前綴不可重複');
    await saveKey('numbering', d, `修改編號前綴：${Object.values(d).join('、')}`);
  }, { message: '已儲存（新建立的資料才會使用新前綴）' });
}

export async function saveSettlementConfig(input: unknown) {
  return act(async () => {
    const d = parse(z.object({
      reminder_day: int('結帳提醒日', { min: 1, max: 31, required: true }),
      cutoff_day: int('結帳截止日', { min: 1, max: 31 }),
      basis: oneOf('結帳依據', Object.keys(SETTLEMENT_BASIS) as ['ship_date', 'arrival_date', 'confirmed_date']),
      include_prior_unsettled: z.boolean(),
      confirmed: z.boolean(),
    }), input);
    await saveKey('settlement', { ...d, reminder_day: d.reminder_day!, cutoff_day: d.cutoff_day ?? null }, `修改結帳規則：每月 ${d.reminder_day} 日提醒、截止日 ${d.cutoff_day ?? '月底'}、依${SETTLEMENT_BASIS[d.basis]}${d.confirmed ? '（已確認）' : '（待確認）'}`);
  }, { message: '已儲存' });
}

export async function saveSecurity(input: unknown) {
  return act(async () => {
    const d = parse(z.object({
      max_failed: int('登入失敗次數', { min: 3, max: 20, required: true }),
      lock_minutes: int('鎖定分鐘', { min: 1, max: 1440, required: true }),
      session_days: int('保持登入天數', { min: 1, max: 90, required: true }),
    }), input);
    await saveKey('security', { max_failed: d.max_failed!, lock_minutes: d.lock_minutes!, session_days: d.session_days! }, '修改登入安全設定');
  }, { message: '已儲存' });
}

/** 功能開關：詢價管理、報價單要不要顯示（資料都保留） */
export async function saveFeatures(input: unknown) {
  return act(async () => {
    const f = normalizeFeatures(input);
    const on = (b: boolean) => (b ? '顯示' : '隱藏');
    await saveKey('features', f, `功能開關：詢價管理${on(f.inquiries)}、報價單${on(f.quotations)}`);
  }, { message: '已儲存' });
}

export async function saveReminderRule(ruleType: string, input: unknown) {
  return act(async () => {
    const user = await actionUser({ admin: true });
    if (!REMINDER_TYPES[ruleType]) throw new UserError('不支援的提醒類型');
    const d = parse(z.object({
      enabled: z.boolean(),
      lead_days: z.array(z.coerce.number().int().min(0).max(90)).max(6),
      recipients: emails('收件人'),
    }), input);
    const leads = [...new Set(d.lead_days)].sort((a, b) => b - a);
    if (d.enabled && ruleType !== 'todo' && !leads.length) throw new UserError('請至少選一個提醒時間');
    await tx(async (t) => {
      const before = await t.one<any>('select * from reminder_rules where rule_type = $1', [ruleType]);
      await t.q(
        `insert into reminder_rules (rule_type, enabled, lead_days, recipients, updated_by, updated_at) values ($1, $2, $3, $4, $5, now())
         on conflict (rule_type) do update set enabled = excluded.enabled, lead_days = excluded.lead_days, recipients = excluded.recipients, updated_by = excluded.updated_by, updated_at = now()`,
        [ruleType, d.enabled, leads, d.recipients, user.id],
      );
      await audit(t, user, { action: 'update', entity: 'reminder_rule', id: null, summary: `修改提醒「${REMINDER_TYPES[ruleType].label}」`, before, after: { ...d, lead_days: leads } });
    });
  }, { message: '已儲存' });
}

export async function sendTestEmail(to: string | undefined) {
  return act(async () => {
    const user = await actionUser({ admin: true });
    const s = await getSettings();
    const target = (to || '').trim() || notifyEmails(s)[0] || user.email;
    if (!target || !EMAIL.test(target)) throw new UserError('請輸入收件 Email');
    if (!(await mailConfigured())) throw new UserError('尚未設定寄信帳號：請先在上方「寄信帳號」填寫 Gmail 與應用程式密碼');
    const name = appName(s);
    try {
      await sendMail({
        to: target,
        subject: `[${name}] 測試信`,
        text: `這是一封測試信，代表 ${name} 的 Email 提醒設定正確。\n${appUrl(s)}`,
        html: `<p>這是一封測試信，代表 <b>${name.replace(/</g, '&lt;')}</b> 的 Email 提醒設定正確。</p><p><a href="${appUrl(s)}">${appUrl(s)}</a></p>`,
      });
    } catch (e) {
      throw new UserError(`寄送失敗：${(e as Error).message}`);
    }
    await audit(db, user, { action: 'create', entity: 'notification', summary: `寄出測試信給 ${target}` });
    return { to: target };
  });
}

// ───────────── 寄信帳號（Gmail 應用程式密碼或其他 SMTP） ─────────────
const mailAccountSchema = z.object({
  provider: oneOf('寄信方式', ['gmail', 'smtp'] as const),
  username: z.string().trim().toLowerCase().refine((v) => EMAIL.test(v), '請輸入寄件 Email（例如 xxx@gmail.com）'),
  password: z.string().optional(),
  host: optText(200),
  port: int('連接埠', { min: 1, max: 65535 }),
  from_name: optText(60),
});

/** 儲存前先實際登入寄信伺服器確認帳密正確；密碼加密保存，不會回傳到畫面 */
export async function saveMailAccount(input: unknown) {
  return act(async () => {
    const user = await actionUser({ admin: true });
    const d = parse(mailAccountSchema, input);
    if (!canEncrypt()) throw new UserError('伺服器尚未設定 APP_SECRET，無法安全保存密碼');
    const host = d.provider === 'gmail' ? GMAIL.host : (d.host || '').trim();
    const port = d.provider === 'gmail' ? GMAIL.port : (d.port ?? 465);
    if (!host) throw new UserError('請輸入寄信伺服器（SMTP 主機）');
    const before = await getMailAccount();
    // Gmail 顯示的應用程式密碼中間有空格，自動去掉
    let pass = (d.password || '').replace(/\s+/g, '');
    if (!pass) {
      if (!before || before.username !== d.username) throw new UserError(d.provider === 'gmail' ? '請輸入 16 個字母的應用程式密碼' : '請輸入密碼');
      pass = openSecret(before.secret_enc);
    }
    if (d.provider === 'gmail' && !/^[a-z]{16}$/i.test(pass)) {
      throw new UserError('Gmail 應用程式密碼是 16 個英文字母（不是平常登入 Gmail 的密碼）');
    }
    try {
      const transport = await smtpTransport({ host, port, user: d.username, pass });
      await transport.verify();
    } catch (e) {
      throw new UserError(`無法登入寄信帳號：${explainSmtpError(e)}`);
    }
    await tx(async (t) => {
      await t.q(
        `insert into mail_account (id, provider, host, port, username, secret_enc, from_name, verified_at, updated_at, updated_by)
         values (1, $1, $2, $3, $4, $5, $6, now(), now(), $7)
         on conflict (id) do update set provider = excluded.provider, host = excluded.host, port = excluded.port, username = excluded.username,
           secret_enc = excluded.secret_enc, from_name = excluded.from_name, verified_at = now(), updated_at = now(), updated_by = excluded.updated_by`,
        [d.provider, host, port, d.username, seal(pass), d.from_name, user.id],
      );
      await audit(t, user, {
        action: before ? 'update' : 'create', entity: 'setting', id: null, summary: `設定寄信帳號 ${d.username}（${d.provider === 'gmail' ? 'Gmail' : host}）`,
        before: before ? { provider: before.provider, host: before.host, port: before.port, username: before.username, from_name: before.from_name } : undefined,
        after: { provider: d.provider, host, port, username: d.username, from_name: d.from_name },
      });
    });
    return { username: d.username };
  }, { message: '寄信帳號已儲存，登入測試成功' });
}

export async function deleteMailAccount() {
  return act(async () => {
    const user = await actionUser({ admin: true });
    await tx(async (t) => {
      const before = await t.one<any>('delete from mail_account where id = 1 returning provider, host, port, username');
      if (before) await audit(t, user, { action: 'delete', entity: 'setting', id: null, summary: `移除寄信帳號 ${before.username}`, before });
    });
  }, { message: '已移除寄信帳號' });
}

export async function runRemindersNow() {
  return act(async () => {
    const user = await actionUser({ admin: true });
    const r = await runReminders(today());
    await audit(db, user, { action: 'generate', entity: 'notification', summary: `手動執行提醒：寄出 ${r.sent}、失敗 ${r.failed}、未設定寄信 ${r.skipped}、今天已寄過 ${r.duplicate}`, after: r });
    return r;
  });
}

// ───────────── 使用者 ─────────────
const userSchema = z.object({
  username: z.string().trim().regex(/^[A-Za-z0-9._-]{3,40}$/, '帳號只能用英文、數字、._-，3～40 字'),
  display_name: reqText('姓名', 40),
  email: optText(200),
  role: oneOf('角色', ['admin', 'staff'] as const),
  can_view_cost: z.boolean(),
  is_active: z.boolean(),
  password: z.string().optional(),
});

async function assertAdminRemains(t: Parameters<Parameters<typeof tx>[0]>[0]) {
  const n = await t.one<{ n: number }>("select count(*)::int as n from users where role = 'admin' and is_active");
  if (!n?.n) throw new UserError('系統至少要有一位啟用中的管理者');
}

export async function saveUser(id: string | null, input: unknown) {
  return act(async () => {
    const admin = await actionUser({ admin: true });
    const d = parse(userSchema, input);
    if (d.email && !EMAIL.test(d.email)) throw new UserError('Email 格式錯誤');
    return tx(async (t) => {
      if (!id) {
        if (!d.password) throw new UserError('請設定初始密碼');
        checkPasswordStrength(d.password);
        const row = await t.one<{ id: string }>(
          `insert into users (username, display_name, email, password_hash, role, can_view_cost, is_active, password_changed_at)
           values ($1, $2, $3, $4, $5, $6, $7, now()) returning id`,
          [d.username, d.display_name, d.email, await hashPassword(d.password), d.role, d.role === 'admin' ? true : d.can_view_cost, d.is_active],
        );
        await audit(t, admin, { action: 'create', entity: 'user', id: row!.id, summary: `新增使用者 ${d.display_name}（${d.username}）` });
        return { id: row!.id };
      }
      const before = await t.one<any>('select id, username, display_name, email, role, can_view_cost, is_active from users where id = $1 for update', [id]);
      if (!before) throw new UserError('找不到使用者');
      await t.q(
        'update users set username = $2, display_name = $3, email = $4, role = $5, can_view_cost = $6, is_active = $7, updated_at = now() where id = $1',
        [id, d.username, d.display_name, d.email, d.role, d.role === 'admin' ? true : d.can_view_cost, d.is_active],
      );
      await assertAdminRemains(t);
      if (!d.is_active) await t.q('delete from sessions where user_id = $1', [id]);
      await audit(t, admin, { action: 'update', entity: 'user', id, summary: `修改使用者 ${d.display_name}`, before, after: { ...d, password: undefined } });
      return { id };
    });
  }, { message: '已儲存' });
}

export async function resetUserPassword(id: string, password: string | undefined) {
  return act(async () => {
    const admin = await actionUser({ admin: true });
    const pw = String(password ?? '');
    checkPasswordStrength(pw);
    await tx(async (t) => {
      const u = await t.one<any>('select display_name from users where id = $1', [id]);
      if (!u) throw new UserError('找不到使用者');
      await t.q('update users set password_hash = $2, password_changed_at = now(), failed_attempts = 0, locked_until = null, updated_at = now() where id = $1', [id, await hashPassword(pw)]);
      await t.q('delete from sessions where user_id = $1', [id]);
      await audit(t, admin, { action: 'password', entity: 'user', id, summary: `管理者重設 ${u.display_name} 的密碼（該使用者已被登出）` });
    });
  }, { message: '密碼已重設' });
}

export async function unlockUser(id: string) {
  return act(async () => {
    const admin = await actionUser({ admin: true });
    await tx(async (t) => {
      const u = await t.one<any>('select display_name from users where id = $1', [id]);
      if (!u) throw new UserError('找不到使用者');
      await t.q('update users set failed_attempts = 0, locked_until = null where id = $1', [id]);
      await audit(t, admin, { action: 'unlock', entity: 'user', id, summary: `解除 ${u.display_name} 的登入鎖定` });
    });
  }, { message: '已解除鎖定' });
}

export async function signOutUserEverywhere(id: string) {
  return act(async () => {
    const admin = await actionUser({ admin: true });
    await tx(async (t) => {
      const u = await t.one<any>('select display_name from users where id = $1', [id]);
      if (!u) throw new UserError('找不到使用者');
      await t.q('delete from sessions where user_id = $1', [id]);
      await audit(t, admin, { action: 'logout', entity: 'user', id, summary: `強制登出 ${u.display_name} 的所有裝置` });
    });
  }, { message: '已登出所有裝置' });
}
