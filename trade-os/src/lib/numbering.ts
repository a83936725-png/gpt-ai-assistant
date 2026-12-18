import 'server-only';
import type { Db } from './db';
import { getSettings, type Settings } from './settings';

/** 自動編號：前綴-年月-流水號，例如 INQ-202612-0001（同一個月內不重複、可同時多人建檔）。 */
export async function nextNo(t: Db, kind: keyof Settings['numbering'], date: string): Promise<string> {
  const s = await getSettings(t);
  const prefix = (s.numbering[kind] || kind.toUpperCase()).replace(/[^A-Za-z0-9-]/g, '') || kind.toUpperCase();
  const period = date.slice(0, 7).replace('-', '');
  const row = await t.one<{ last_no: number }>(
    `insert into doc_counters (prefix, period, last_no) values ($1, $2, 1)
     on conflict (prefix, period) do update set last_no = doc_counters.last_no + 1
     returning last_no`,
    [prefix, period],
  );
  return `${prefix}-${period}-${String(row!.last_no).padStart(4, '0')}`;
}
