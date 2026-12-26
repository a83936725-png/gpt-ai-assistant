'use client';

import { useState, type ReactNode } from 'react';
import {
  resetUserPassword, runRemindersNow, saveBillingDefaults, saveCompany, saveDefaultRates, saveMarginAlert, saveNotifyEmails, saveNumbering, saveQuotationDefaults, saveReminderRule,
  saveSecurity, saveSettlementConfig, saveTransportModes, saveUser, sendTestEmail, signOutUserEverywhere, unlockUser,
  saveMailAccount, deleteMailAccount, saveDefaultQuoteStyle, saveFeatures, fetchBotRates,
} from '@/actions/settings';
import { BOT_PAGE_URL, type BotRate } from '@/lib/bot-rates';
import { changePassword, saveMyQuoteContact } from '@/actions/auth';
import { saveChargeRule } from '@/actions/master';
import { CHARGEABLE_BASIS, ROLES, ROUND_MODES, SETTLEMENT_BASIS, VOLUMETRIC_METHODS } from '@/lib/constants';
import type { ActionResult } from '@/lib/errors';
import { Button, Field, Input, Textarea, cn } from './ui';
import { ActionButton, ErrorText, Modal, useAction } from './client';
import { MultiPick, NumberQuick, Segmented, TagList, Toggle } from './quick';
import { QuoteStylePicker } from './quote-preview';
import type { QuoteStyle } from '@/lib/quote-style';
import type { Features } from '@/lib/features';

/** 小表單：送出 → 顯示「已儲存」 */
function MiniForm({ onSubmit, children, label = '儲存' }: { onSubmit: () => Promise<ActionResult<any>>; children: ReactNode; label?: string }) {
  const { pending, error, run } = useAction();
  const [ok, setOk] = useState<string | null>(null);
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); setOk(null); run(onSubmit, { onOk: () => setOk('已儲存') }); }}>
      {children}
      <ErrorText error={error} />
      <div className="flex items-center justify-end gap-2">
        {ok && <span className="text-sm text-green-700">{ok}</span>}
        <Button type="submit" disabled={pending}>{pending ? '儲存中…' : label}</Button>
      </div>
    </form>
  );
}

export function CompanyForm({ name, appUrl }: { name: string; appUrl: string }) {
  const [f, setF] = useState({ name, app_url: appUrl });
  return (
    <MiniForm onSubmit={() => saveCompany(f)}>
      <Field label="系統名稱（顯示在左上角、報價單與 Email）"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="例如：小微 操作系統" /></Field>
      <Field label="系統網址（Email 裡的連結會用這個）" hint="空白＝使用環境變數 APP_URL 或 Vercel 網址"><Input value={f.app_url} onChange={(e) => setF({ ...f, app_url: e.target.value })} placeholder="https://..." /></Field>
    </MiniForm>
  );
}

export function TransportModesForm({ modes }: { modes: string[] }) {
  const [v, setV] = useState(modes);
  return (
    <MiniForm onSubmit={() => saveTransportModes({ modes: v })}>
      <TagList value={v} onChange={setV} placeholder="新增運輸方式，例如：空運" />
    </MiniForm>
  );
}

export function BillingDefaultsForm({ days }: { days: number }) {
  const [f, setF] = useState({ default_terms_days: String(days) });
  return (
    <MiniForm onSubmit={() => saveBillingDefaults(f)}>
      <Field label="新客戶預設付款天數" hint="快速報價表、詢價自動新增的客戶，和「新增客戶」畫面一開始帶入的天數；付款期限＝請款日＋天數。已經有的客戶不會改，每位客戶可以各自修改">
        <NumberQuick ariaLabel="新客戶預設付款天數" value={f.default_terms_days} onChange={(v) => setF({ default_terms_days: v })} quick={[0, 7, 15, 30, 45, 60]} suffix="天" />
      </Field>
    </MiniForm>
  );
}

export function RatesForm({ CNY, USD }: { CNY: string; USD: string }) {
  const [f, setF] = useState({ CNY, USD });
  const bot = useAction();
  const [got, setGot] = useState<{ rates: { USD?: BotRate; CNY?: BotRate }; at: string } | null>(null);
  const fetchBot = () => bot.run(() => fetchBotRates(), { onOk: (d) => setGot(d ?? null), refresh: false });
  const changed = f.CNY !== CNY || f.USD !== USD;
  return (
    <MiniForm onSubmit={() => saveDefaultRates(f)}>
      <p className="text-xs text-slate-500">新增成本或報價時預先帶入，每一筆仍可修改；已建立的資料保留當時的匯率。</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="1 人民幣 (CNY) = ? 台幣"><Input inputMode="decimal" value={f.CNY} onChange={(e) => setF({ ...f, CNY: e.target.value })} placeholder="例如 4.45" /></Field>
        <Field label="1 美元 (USD) = ? 台幣"><Input inputMode="decimal" value={f.USD} onChange={(e) => setF({ ...f, USD: e.target.value })} placeholder="例如 32.5" /></Field>
      </div>
      <div className="rounded-md border border-dashed border-slate-300 bg-slate-50 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="secondary" size="sm" disabled={bot.pending} onClick={fetchBot}>{bot.pending ? '抓取中…' : got ? '再抓一次' : '抓台銀今天的匯率'}</Button>
          <a href={BOT_PAGE_URL} target="_blank" rel="noopener noreferrer" className="text-xs font-medium text-blue-700 hover:underline">打開台銀匯率頁面 ↗</a>
          <span className="text-xs text-slate-500">{got ? `台灣銀行牌告匯率，${got.at} 抓的` : '抓回來只會顯示，點一個數字填到上面，按「儲存」才會換掉'}</span>
        </div>
        <ErrorText error={bot.error} />
        {got && (
          <div className="mt-2 space-y-2" aria-label="台銀匯率">
            {(['CNY', 'USD'] as const).map((c) => {
              const r = got.rates[c];
              if (!r) return <div key={c} className="text-xs text-slate-500">{c === 'CNY' ? '人民幣' : '美元'}：這次沒有抓到，請手動輸入</div>;
              return (
                <div key={c} className="flex flex-wrap items-center gap-1.5 text-sm">
                  <span className="w-20 text-xs font-medium text-slate-600">{c === 'CNY' ? '人民幣 CNY' : '美元 USD'}</span>
                  {([['買入', r.buy], ['中價', r.mid], ['賣出', r.sell]] as const).map(([k, v]) => (
                    <button key={k} type="button" aria-pressed={f[c] === v} aria-label={`${c} ${k} ${v}`} onClick={() => setF((x) => ({ ...x, [c]: v }))}
                      className={cn('inline-flex h-8 items-center gap-1 rounded-full border px-3 text-xs tabular-nums', f[c] === v ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:border-blue-400')}>
                      <span className={f[c] === v ? 'text-white/80' : 'text-slate-400'}>{k}</span>{v}
                    </button>
                  ))}
                  {r.kind === 'cash' && <span className="text-[11px] text-slate-400">（現金匯率）</span>}
                </div>
              );
            })}
            <p className="text-[11px] leading-relaxed text-slate-500">付廠商人民幣、美元（跟銀行買外幣）看「賣出」；收到外幣換台幣看「買入」；不確定就用「中價」。</p>
          </div>
        )}
      </div>
      {changed && <p className="text-xs font-medium text-amber-700">還沒儲存：按「儲存」才會換成新的預設匯率</p>}
    </MiniForm>
  );
}

export function MarginAlertForm({ value }: { value: { enabled: boolean; min_per_kg: string | null; min_percent: string | null } }) {
  const [f, setF] = useState({ enabled: value.enabled, min_per_kg: value.min_per_kg ?? '', min_percent: value.min_percent ?? '' });
  return (
    <MiniForm onSubmit={() => saveMarginAlert(f)}>
      <p className="text-xs text-slate-500">賣價和比較便宜的那家廠商比（換算台幣），價差低於設定就在快速報價表標出來，複製給客戶前也會提醒。只是提醒，不會擋住；只有可看成本的人看得到。</p>
      <Field label="價差提醒"><Toggle label="價差提醒" value={f.enabled} onChange={(v) => setF({ ...f, enabled: v })} on="開啟" off="關閉" /></Field>
      {f.enabled && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="每公斤至少多（台幣）" hint="空白＝不看每公斤"><NumberQuick ariaLabel="每公斤至少多" value={f.min_per_kg} onChange={(v) => setF({ ...f, min_per_kg: v })} quick={[5, 10, 15, 20]} /></Field>
          <Field label="毛利率至少" hint="空白＝不看毛利率"><NumberQuick ariaLabel="毛利率至少" value={f.min_percent} onChange={(v) => setF({ ...f, min_percent: v })} quick={[10, 15, 20, 25]} suffix="%" /></Field>
        </div>
      )}
    </MiniForm>
  );
}

export function QuotationDefaultsForm({ days, terms, companyLine, bankInfo }: { days: number; terms: string; companyLine: string; bankInfo: string }) {
  const [f, setF] = useState({ validity_days: String(days), default_terms: terms, company_line: companyLine, bank_info: bankInfo });
  return (
    <MiniForm onSubmit={() => saveQuotationDefaults(f)}>
      <Field label="報價有效天數"><NumberQuick ariaLabel="報價有效天數" value={f.validity_days} onChange={(v) => setF({ ...f, validity_days: v })} quick={[3, 7, 14, 30]} suffix="天" /></Field>
      <Field label="預設報價條款"><Textarea rows={4} value={f.default_terms} onChange={(e) => setF({ ...f, default_terms: e.target.value })} /></Field>
      <Field label="報價單抬頭下方的公司資訊" hint="一行一項：英文公司名、地址、電話／傳真、Email、統一編號；會印在報價單公司名稱下面（空白＝不顯示）">
        <Textarea rows={4} maxLength={500} value={f.company_line} onChange={(e) => setF({ ...f, company_line: e.target.value })} placeholder={'Example Logistics Co., Ltd.\n台中市○○區○○路 1 號\nTel: (04)0000-0000  Fax: (04)0000-0001\nE-mail: service@example.com'} />
      </Field>
      <Field label="匯款資訊" hint="報價單樣式勾選「匯款資訊」時才會印；客戶請款單和請款的 LINE 文字都會帶出來">
        <Textarea rows={3} maxLength={1000} value={f.bank_info} onChange={(e) => setF({ ...f, bank_info: e.target.value })} placeholder={'銀行：○○銀行 ○○分行（代碼 000）\n帳號：0000-0000-0000\n戶名：○○○'} />
      </Field>
    </MiniForm>
  );
}

/** 功能開關：目前只記成本，詢價管理、報價單先藏起來（資料都保留，打開就回來） */
export function FeaturesForm({ value }: { value: Features }) {
  const [f, setF] = useState(value);
  return (
    <MiniForm onSubmit={() => saveFeatures(f)}>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><div className="text-sm font-medium">詢價管理</div><div className="text-xs text-slate-500">左側選單的「詢價管理」、上方的「新增詢價」</div></div>
          <Toggle label="詢價管理" value={f.inquiries} onChange={(v) => setF({ ...f, inquiries: v })} on="顯示" off="隱藏" />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><div className="text-sm font-medium">報價單</div><div className="text-xs text-slate-500">報價管理、做報價單、報價單預覽（成交要從報價單轉，所以要成交時請打開）</div></div>
          <Toggle label="報價單" value={f.quotations} onChange={(v) => setF({ ...f, quotations: v })} on="顯示" off="隱藏" />
        </div>
      </div>
      <p className="text-xs text-slate-500">隱藏只是不顯示，已經存的資料都還在；之後打開就會回來。</p>
    </MiniForm>
  );
}

/** 報價單預設樣式：新報價單一開始就用這個樣式（每張仍可再換） */
export function DefaultQuoteStyleForm({ value }: { value: QuoteStyle }) {
  const [f, setF] = useState(value);
  return (
    <MiniForm onSubmit={() => saveDefaultQuoteStyle(f)}>
      <QuoteStylePicker value={f} onChange={setF} />
      <p className="text-xs text-slate-500">新報價單一開始就用這個樣式；每張報價單在預覽上按「樣式」還可以再換，已建立的報價單不受影響。</p>
    </MiniForm>
  );
}

export function NumberingForm({ value }: { value: Record<string, string> }) {
  const [f, setF] = useState(value);
  const labels: Record<string, string> = { inquiry: '詢價', quotation: '報價', order: '成交案件', receivable: '客戶請款', settlement: '廠商結帳' };
  return (
    <MiniForm onSubmit={() => saveNumbering(f)}>
      <div className="grid gap-3 sm:grid-cols-5">
        {Object.keys(labels).map((k) => (
          <Field key={k} label={labels[k]}><Input value={f[k] ?? ''} onChange={(e) => setF({ ...f, [k]: e.target.value.toUpperCase() })} /></Field>
        ))}
      </div>
      <p className="text-xs text-slate-500">編號格式：前綴-年月-流水號，例如 {f.inquiry || 'INQ'}-202612-0001</p>
    </MiniForm>
  );
}

export function SecurityForm({ value }: { value: { max_failed: number; lock_minutes: number; session_days: number } }) {
  const [f, setF] = useState({ max_failed: String(value.max_failed), lock_minutes: String(value.lock_minutes), session_days: String(value.session_days) });
  return (
    <MiniForm onSubmit={() => saveSecurity(f)}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="密碼錯誤幾次鎖定"><NumberQuick ariaLabel="密碼錯誤次數" value={f.max_failed} onChange={(v) => setF({ ...f, max_failed: v })} quick={[3, 5, 10]} suffix="次" /></Field>
        <Field label="鎖定多久"><NumberQuick ariaLabel="鎖定分鐘" value={f.lock_minutes} onChange={(v) => setF({ ...f, lock_minutes: v })} quick={[15, 30, 60]} suffix="分" /></Field>
        <Field label="保持登入天數"><NumberQuick ariaLabel="保持登入天數" value={f.session_days} onChange={(v) => setF({ ...f, session_days: v })} quick={[1, 7, 14, 30]} suffix="天" /></Field>
      </div>
    </MiniForm>
  );
}

export function SettlementConfigForm({ value }: { value: { reminder_day: number; cutoff_day: number | null; basis: string; include_prior_unsettled: boolean; confirmed: boolean } }) {
  const [f, setF] = useState({ ...value, reminder_day: String(value.reminder_day), cutoff_day: value.cutoff_day ? String(value.cutoff_day) : '' });
  return (
    <MiniForm onSubmit={() => saveSettlementConfig(f)}>
      <Field label="每月結帳提醒日" hint="行事曆與 Email 會在這天提醒結帳（月份沒有這天時用月底）">
        <NumberQuick ariaLabel="結帳提醒日" value={f.reminder_day} onChange={(v) => setF({ ...f, reminder_day: v })} quick={[20, 25, 28, 31]} suffix="日" />
      </Field>
      <Field label="結帳截止日（期間的最後一天）" hint="空白＝整個月份（1 日～月底）；例如填 25 ＝ 上月 26 日～本月 25 日。各廠商也可以在廠商資料另外設定。">
        <NumberQuick ariaLabel="結帳截止日" value={f.cutoff_day} onChange={(v) => setF({ ...f, cutoff_day: v })} quick={[20, 25]} suffix="日" />
        <button type="button" onClick={() => setF({ ...f, cutoff_day: '' })} className="mt-1 h-6 rounded-full border border-slate-200 bg-slate-50 px-2 text-xs text-slate-600">整個月份（月底）</button>
      </Field>
      <Field label="依哪個日期判斷屬於哪個月份"><Segmented name="結帳依據" options={Object.entries(SETTLEMENT_BASIS)} value={f.basis} onChange={(v) => setF({ ...f, basis: v })} /></Field>
      <Field label="前期沒結到的出貨，要一起帶進本期嗎？"><Toggle value={f.include_prior_unsettled} onChange={(v) => setF({ ...f, include_prior_unsettled: v })} on="一起帶入（建議）" off="只算本期" /></Field>
      <Field label="以上規則已和范范、小小確認"><Toggle value={f.confirmed} onChange={(v) => setF({ ...f, confirmed: v })} on="已確認" off="待確認（會在結帳頁顯示提醒）" /></Field>
    </MiniForm>
  );
}

export function NotifyEmailsForm({ emails, envFallback }: { emails: string[]; envFallback: string[] }) {
  const [v, setV] = useState(emails);
  return (
    <MiniForm onSubmit={() => saveNotifyEmails({ emails: v })}>
      <TagList value={v} onChange={setV} type="email" placeholder="輸入 Email 後按 Enter" />
      {!v.length && envFallback.length > 0 && <p className="text-xs text-slate-500">目前使用環境變數 NOTIFY_EMAIL：{envFallback.join('、')}</p>}
    </MiniForm>
  );
}

export function ReminderRuleForm({ type, label, hint, value }: { type: string; label: string; hint: string; value: { enabled: boolean; lead_days: number[]; recipients: string[] } }) {
  const [f, setF] = useState(value);
  const leadOptions: [number, string][] = type === 'ar_overdue'
    ? [[1, '逾期 1 天'], [3, '3 天'], [7, '7 天'], [14, '14 天'], [30, '30 天']]
    : [[0, '當天'], [1, '前 1 天'], [3, '前 3 天'], [7, '前 7 天'], [14, '前 14 天']];
  return (
    <MiniForm onSubmit={() => saveReminderRule(type, f)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><div className="font-medium">{label}</div><div className="text-xs text-slate-500">{hint}</div></div>
        <Toggle value={f.enabled} onChange={(v) => setF({ ...f, enabled: v })} on="啟用" off="關閉" label={label} />
      </div>
      {f.enabled && type !== 'todo' && <Field label="提醒時間（可多選）"><MultiPick name="提醒時間" options={leadOptions} value={f.lead_days} onChange={(v) => setF({ ...f, lead_days: v })} /></Field>}
      {f.enabled && <Field label="收件人（空白＝使用上方的通知 Email）"><TagList value={f.recipients} onChange={(v) => setF({ ...f, recipients: v })} type="email" placeholder="輸入 Email 後按 Enter" /></Field>}
    </MiniForm>
  );
}

export interface MailAccountView { provider: 'gmail' | 'smtp'; username: string; from_name: string | null; host: string; port: number; verified_at: string | null }

/** 寄信帳號：Gmail（應用程式密碼）或其他 SMTP。密碼只送到伺服器加密保存，不會再顯示。 */
export function MailAccountForm({ account, envSource, canEncrypt, defaultFromName }: {
  account: MailAccountView | null; envSource: string | null; canEncrypt: boolean; defaultFromName: string;
}) {
  const [editing, setEditing] = useState(!account);
  const [f, setF] = useState({
    provider: (account?.provider ?? 'gmail') as 'gmail' | 'smtp',
    username: account?.username ?? '',
    password: '',
    host: account?.provider === 'smtp' ? account.host : '',
    port: String(account?.provider === 'smtp' ? account.port : 465),
    from_name: account?.from_name ?? defaultFromName,
  });
  const save = useAction();
  const del = useAction();
  const [msg, setMsg] = useState<string | null>(null);
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));

  if (!canEncrypt) return <div className="text-sm text-red-600">伺服器尚未設定 APP_SECRET，暫時不能保存寄信密碼。</div>;

  return (
    <div className="space-y-3">
      {envSource && <div className="rounded-md bg-blue-50 px-3 py-2 text-sm text-blue-800">目前使用 {envSource} 寄信；下面的設定會在環境變數移除後才使用。</div>}
      {account && !editing && (
        <div className="flex flex-wrap items-center gap-3 rounded-md border border-green-200 bg-green-50 px-3 py-2 text-sm">
          <span className="font-medium text-green-800">✓ 已設定：{account.username}</span>
          <span className="text-slate-600">{account.provider === 'gmail' ? 'Gmail' : `${account.host}:${account.port}`}・寄件人名稱「{account.from_name || account.username}」</span>
          <Button size="sm" variant="secondary" onClick={() => { setEditing(true); setMsg(null); }}>修改</Button>
          <Button size="sm" variant="ghost" disabled={del.pending} onClick={() => {
            if (!window.confirm('確定要移除寄信帳號？移除後提醒信不會寄出。')) return;
            del.run(() => deleteMailAccount(), { onOk: () => { setMsg('已移除寄信帳號'); setEditing(true); } });
          }}>移除</Button>
        </div>
      )}
      {editing && (
        <form className="space-y-3" onSubmit={(e) => {
          e.preventDefault();
          setMsg(null);
          save.run(() => saveMailAccount({ ...f, port: f.port }), { onOk: () => { setMsg('寄信帳號已儲存，登入測試成功。接著到下面「3. 寄測試信」寄一封看看。'); setEditing(false); setF((p) => ({ ...p, password: '' })); } });
        }}>
          <Segmented name="寄信方式" value={f.provider} onChange={(v) => set('provider', v as string)} options={[['gmail', 'Gmail（建議）'], ['smtp', '其他信箱（SMTP）']]} />
          {f.provider === 'gmail' && (
            <details className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700" open={!account}>
              <summary className="cursor-pointer font-medium">怎麼拿到 Gmail「應用程式密碼」？（約 2 分鐘）</summary>
              <ol className="mt-2 list-decimal space-y-1 pl-5">
                <li>用要寄信的那個 Gmail 登入 Google，打開 <a className="text-blue-600 underline" href="https://myaccount.google.com/signinoptions/twosv" target="_blank" rel="noreferrer">兩步驟驗證</a>，確認是「開啟」。</li>
                <li>打開 <a className="text-blue-600 underline" href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer">應用程式密碼</a>，名稱輸入「小三通系統」，按「建立」。</li>
                <li>畫面會出現 16 個英文字母（四組，中間有空格），整串複製，貼到下面的「應用程式密碼」。</li>
                <li>按「儲存並測試」。系統會先試著登入，成功才會保存。</li>
              </ol>
              <p className="mt-2 text-xs text-slate-500">應用程式密碼只能用來寄信，不能登入你的 Google 帳號；不想用了可以隨時在同一頁刪除。</p>
            </details>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={f.provider === 'gmail' ? 'Gmail 地址' : '寄件 Email（登入帳號）'} required>
              <Input type="email" autoComplete="off" placeholder={f.provider === 'gmail' ? 'xxx@gmail.com' : 'name@example.com'} value={f.username} onChange={(e) => set('username', e.target.value)} />
            </Field>
            <Field label={f.provider === 'gmail' ? '應用程式密碼（16 個字母）' : '密碼'} required={!account} hint={account ? '不改密碼就留空' : undefined}>
              <Input type="password" autoComplete="new-password" placeholder={account ? '已設定（不改請留空）' : 'abcd efgh ijkl mnop'} value={f.password} onChange={(e) => set('password', e.target.value)} />
            </Field>
            {f.provider === 'smtp' && (
              <>
                <Field label="SMTP 主機" required><Input placeholder="smtp.example.com" value={f.host} onChange={(e) => set('host', e.target.value)} /></Field>
                <Field label="連接埠"><Segmented name="連接埠" value={f.port} onChange={(v) => set('port', String(v))} options={[['465', '465（SSL）'], ['587', '587（STARTTLS）']]} /></Field>
              </>
            )}
            <Field label="寄件人名稱" hint="收件人看到的寄件人"><Input value={f.from_name} onChange={(e) => set('from_name', e.target.value)} /></Field>
          </div>
          <ErrorText error={save.error} />
          <div className="flex gap-2">
            <Button type="submit" disabled={save.pending}>{save.pending ? '登入測試中…' : '儲存並測試'}</Button>
            {account && <Button type="button" variant="ghost" onClick={() => setEditing(false)}>取消</Button>}
          </div>
        </form>
      )}
      <ErrorText error={del.error} />
      {msg && <div className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-700">{msg}</div>}
    </div>
  );
}

export function MailTools({ defaultTo }: { defaultTo: string }) {
  const [to, setTo] = useState(defaultTo);
  const test = useAction();
  const runNow = useAction();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <Field label="寄測試信到" className="min-w-64 flex-1"><Input type="email" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <Button variant="secondary" disabled={test.pending} onClick={() => { setMsg(null); test.run(() => sendTestEmail(to), { onOk: (d: any) => setMsg(`測試信已寄到 ${d.to}`) }); }}>{test.pending ? '寄送中…' : '寄測試信'}</Button>
        <Button disabled={runNow.pending} onClick={() => { setMsg(null); runNow.run(() => runRemindersNow(), { onOk: (d: any) => setMsg(`已執行：寄出 ${d.sent}、失敗 ${d.failed}、未設定寄信 ${d.skipped}、今天已寄過 ${d.duplicate}（${d.batches.length} 組提醒）`) }); }}>
          {runNow.pending ? '執行中…' : '立即執行今天的提醒'}
        </Button>
      </div>
      <ErrorText error={test.error || runNow.error} />
      {msg && <div className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-700">{msg}</div>}
    </div>
  );
}

export function ChangePasswordForm() {
  const [f, setF] = useState({ current: '', next: '', confirm: '' });
  const { pending, error, setError, run } = useAction();
  const [ok, setOk] = useState(false);
  return (
    <form className="max-w-sm space-y-3" onSubmit={(e) => {
      e.preventDefault();
      setOk(false);
      if (f.next !== f.confirm) { setError('兩次輸入的新密碼不一樣'); return; }
      run(() => changePassword({ current: f.current, next: f.next }), { onOk: () => { setOk(true); setF({ current: '', next: '', confirm: '' }); } });
    }}>
      <Field label="目前密碼" required><Input type="password" autoComplete="current-password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} /></Field>
      <Field label="新密碼" required hint="至少 8 個字元，需包含英文字母與數字"><Input type="password" autoComplete="new-password" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} /></Field>
      <Field label="再輸入一次新密碼" required><Input type="password" autoComplete="new-password" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} /></Field>
      <ErrorText error={error} />
      {ok && <div className="text-sm text-green-700">密碼已更新，其他裝置已登出</div>}
      <Button type="submit" disabled={pending}>{pending ? '更新中…' : '更新密碼'}</Button>
    </form>
  );
}

export interface UserRow { id: string; username: string; display_name: string; email: string | null; role: string; can_view_cost: boolean; is_active: boolean }

export function UserButton({ user, label }: { user?: UserRow; label: string }) {
  const [open, setOpen] = useState(false);
  const { pending, error, run } = useAction();
  const [f, setF] = useState({
    username: user?.username ?? '', display_name: user?.display_name ?? '', email: user?.email ?? '', role: user?.role ?? 'staff',
    can_view_cost: user?.can_view_cost ?? true, is_active: user?.is_active ?? true, password: '',
  });
  return (
    <>
      <Button size={user ? 'sm' : 'md'} variant={user ? 'secondary' : 'primary'} onClick={() => setOpen(true)}>{label}</Button>
      <Modal open={open} onClose={() => setOpen(false)} title={user ? `編輯 ${user.display_name}` : '新增使用者'}>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => saveUser(user?.id ?? null, f), { onOk: () => setOpen(false) }); }}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="登入帳號" required><Input value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} autoComplete="off" /></Field>
            <Field label="姓名" required><Input value={f.display_name} onChange={(e) => setF({ ...f, display_name: e.target.value })} /></Field>
          </div>
          <Field label="Email"><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
          <Field label="角色"><Segmented name="角色" options={Object.entries(ROLES)} value={f.role} onChange={(v) => setF({ ...f, role: v })} /></Field>
          {f.role !== 'admin' && <Field label="可以看成本、毛利與廠商結帳"><Toggle value={f.can_view_cost} onChange={(v) => setF({ ...f, can_view_cost: v })} on="可以" off="不行（只看客戶與銷售資料）" /></Field>}
          <Field label="帳號狀態"><Toggle value={f.is_active} onChange={(v) => setF({ ...f, is_active: v })} on="啟用" off="停用（無法登入）" /></Field>
          {!user && <Field label="初始密碼" required hint="至少 8 個字元，需包含英文字母與數字"><Input type="password" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>}
          <ErrorText error={error} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>取消</Button>
            <Button type="submit" disabled={pending}>{pending ? '儲存中…' : '儲存'}</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}

export function UserAdminActions({ id, locked }: { id: string; locked: boolean }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      <ActionButton prompt="輸入新密碼（至少 8 字元，含英文與數字）" action={(pw) => resetUserPassword(id, pw)}>重設密碼</ActionButton>
      {locked && <ActionButton action={() => unlockUser(id)}>解除鎖定</ActionButton>}
      <ActionButton variant="ghost" confirm="強制登出這位使用者的所有裝置？" action={() => signOutUserEverywhere(id)}>強制登出</ActionButton>
    </span>
  );
}

export interface RuleValue {
  name: string; supplier_id: string; transport_mode: string; volumetric_method: string; volumetric_divisor: string; cbm_factor: string; chargeable_basis: string;
  weight_round_step: string; weight_round_mode: string; min_chargeable_weight: string; cbm_round_step: string; cbm_round_mode: string; min_chargeable_cbm: string;
  min_charge_amount: string; is_default: boolean; is_confirmed: boolean; notes: string;
}

export function ChargeRuleButton({ id, initial, suppliers, modes, label }: { id: string | null; initial: RuleValue; suppliers: [string, string][]; modes: string[]; label: string }) {
  const [open, setOpen] = useState(false);
  const { pending, error, run } = useAction();
  const [f, setF] = useState(initial);
  const set = (k: keyof RuleValue) => (v: string) => setF({ ...f, [k]: v });
  return (
    <>
      <Button size={id ? 'sm' : 'md'} variant={id ? 'secondary' : 'primary'} onClick={() => setOpen(true)}>{label}</Button>
      <Modal open={open} onClose={() => setOpen(false)} title={id ? '編輯計費規則' : '新增計費規則'} wide>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => saveChargeRule(id, f), { onOk: () => setOpen(false) }); }}>
          <Field label="規則名稱" required><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="例如：范范 快遞" /></Field>
          <Field label="適用廠商"><Segmented name="適用廠商" size="sm" options={[['', '所有廠商（通用）'], ...suppliers]} value={f.supplier_id} onChange={set('supplier_id')} /></Field>
          <Field label="適用運輸方式"><Segmented name="適用運輸方式" size="sm" options={[['', '所有運輸方式'], ...modes.map((m) => [m, m] as [string, string])]} value={f.transport_mode} onChange={set('transport_mode')} /></Field>
          <Field label="材積重量算法"><Segmented name="材積重量算法" size="sm" options={Object.entries(VOLUMETRIC_METHODS)} value={f.volumetric_method} onChange={set('volumetric_method')} /></Field>
          {f.volumetric_method === 'divisor' && <Field label="材積除數" hint="長×寬×高(cm)×件數 ÷ 除數 ＝ 材積重量(KG)"><NumberQuick ariaLabel="材積除數" value={f.volumetric_divisor} onChange={set('volumetric_divisor')} quick={[5000, 6000, 7000]} /></Field>}
          {f.volumetric_method === 'cbm_factor' && <Field label="1 CBM 等於幾公斤" hint="總材積(CBM) × 係數 ＝ 材積重量(KG)"><NumberQuick ariaLabel="CBM 係數" value={f.cbm_factor} onChange={set('cbm_factor')} quick={[167, 200, 250, 333, 1000]} /></Field>}
          <Field label="計費重量取法"><Segmented name="計費重量取法" size="sm" options={Object.entries(CHARGEABLE_BASIS)} value={f.chargeable_basis} onChange={set('chargeable_basis')} /></Field>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="重量進位級距 (KG)"><NumberQuick ariaLabel="重量進位級距" value={f.weight_round_step} onChange={set('weight_round_step')} quick={['0.5', '1']} /></Field>
            <Field label="重量進位方式"><Segmented name="重量進位方式" size="sm" options={Object.entries(ROUND_MODES)} value={f.weight_round_mode} onChange={set('weight_round_mode')} /></Field>
            <Field label="最低計費重量 (KG)"><NumberQuick ariaLabel="最低計費重量" value={f.min_chargeable_weight} onChange={set('min_chargeable_weight')} quick={['0.5', '1', '21', '45']} /></Field>
            <Field label="材積進位級距 (CBM)"><NumberQuick ariaLabel="材積進位級距" value={f.cbm_round_step} onChange={set('cbm_round_step')} quick={['0.01', '0.1', '0.5', '1']} /></Field>
            <Field label="材積進位方式"><Segmented name="材積進位方式" size="sm" options={Object.entries(ROUND_MODES)} value={f.cbm_round_mode} onChange={set('cbm_round_mode')} /></Field>
            <Field label="最低計費材積 (CBM)"><NumberQuick ariaLabel="最低計費材積" value={f.min_chargeable_cbm} onChange={set('min_chargeable_cbm')} quick={['0.5', '1']} /></Field>
          </div>
          <Field label="最低計費金額（原幣）"><Input inputMode="decimal" value={f.min_charge_amount} onChange={(e) => setF({ ...f, min_charge_amount: e.target.value })} /></Field>
          <div className="flex flex-wrap gap-4">
            <Field label="預設規則（沒有更精確的規則時使用）"><Toggle value={f.is_default} onChange={(v) => setF({ ...f, is_default: v })} /></Field>
            <Field label="已和廠商確認"><Toggle value={f.is_confirmed} onChange={(v) => setF({ ...f, is_confirmed: v })} on="已確認" off="待確認" /></Field>
          </div>
          <Field label="備註"><Textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
          <ErrorText error={error} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>取消</Button>
            <Button type="submit" disabled={pending}>{pending ? '儲存中…' : '儲存'}</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}

/** 我的帳號：報價單上的聯絡方式（運費報價單 From 底下） */
export function QuoteContactForm({ name, phone, mobile }: { name: string; phone: string; mobile: string }) {
  const [f, setF] = useState({ phone, mobile });
  return (
    <MiniForm onSubmit={() => saveMyQuoteContact(f)}>
      <p className="text-xs text-slate-500">報價單（運費報價單版型）右上角會印：From：{name}，下面是這裡填的分機／電話、手機。沒填就不印。</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="分機／電話"><Input value={f.phone} maxLength={60} placeholder="例如：分機 123" onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <Field label="手機"><Input inputMode="tel" value={f.mobile} maxLength={60} placeholder="例如：0900-000-000" onChange={(e) => setF({ ...f, mobile: e.target.value })} /></Field>
      </div>
    </MiniForm>
  );
}
