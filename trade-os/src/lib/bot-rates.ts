import { D } from './calc';

/** 台灣銀行牌告匯率（每日 CSV）：https://rate.bot.com.tw/xrt/flcsv/0/day */
export const BOT_CSV_URL = 'https://rate.bot.com.tw/xrt/flcsv/0/day';
/** 台銀牌告匯率網頁（給人用瀏覽器打開看） */
export const BOT_PAGE_URL = 'https://rate.bot.com.tw/xrt?Lang=zh-TW';

/** 台銀有時候回「請用瀏覽器驗證」的網頁而不是 CSV（擋自動程式）：認得出來就請使用者自己打開網頁看 */
export function looksLikeBlockPage(text: string, contentType = ''): boolean {
  return /text\/html/i.test(contentType) || /<html|<!doctype html|challenge/i.test(String(text ?? '').slice(0, 2000));
}

export interface BotRate {
  /** 本行買入（你把外幣賣給銀行換台幣） */
  buy: string;
  /** 本行賣出（你用台幣跟銀行買外幣） */
  sell: string;
  /** 買入、賣出的中間 */
  mid: string;
  /** 'spot' 即期；即期沒有報價時用 'cash' 現金 */
  kind: 'spot' | 'cash';
}

const num = (v: string | undefined) => {
  const t = (v ?? '').trim();
  return /^\d+(\.\d+)?$/.test(t) && D(t).gt(0) ? D(t) : null;
};
const plain = (d: ReturnType<typeof D>) => d.toDecimalPlaces(4).toString();

/**
 * 解析台銀的每日匯率 CSV。每一列長這樣：
 *   USD,本行買入,現金,即期,遠期…,本行賣出,現金,即期,遠期…
 * 不靠固定欄位位置：找「本行買入」「本行賣出」後面第 1 格（現金）、第 2 格（即期）。
 * 只回傳要的幣別；找不到或數字不對的幣別就不放（不猜）。
 */
export function parseBotCsv(text: string, want: readonly string[] = ['USD', 'CNY']): Partial<Record<string, BotRate>> {
  const out: Partial<Record<string, BotRate>> = {};
  const lines = String(text ?? '').replace(/^\uFEFF/, '').split(/\r?\n/);
  for (const line of lines) {
    const cells = line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
    const cur = (cells[0] ?? '').toUpperCase();
    if (!want.includes(cur) || out[cur]) continue;
    const bi = cells.indexOf('本行買入');
    const si = cells.indexOf('本行賣出');
    if (bi < 0 || si < 0) continue;
    let kind: BotRate['kind'] = 'spot';
    let buy = num(cells[bi + 2]);
    let sell = num(cells[si + 2]);
    if (!buy || !sell) {
      kind = 'cash';
      buy = num(cells[bi + 1]);
      sell = num(cells[si + 1]);
    }
    if (!buy || !sell || buy.gt(sell)) continue;
    out[cur] = { buy: plain(buy), sell: plain(sell), mid: plain(buy.plus(sell).div(2)), kind };
  }
  return out;
}
