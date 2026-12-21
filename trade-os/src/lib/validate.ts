/** 表單驗證（zod）：錯誤訊息都是中文，直接顯示給使用者。 */
import { z } from 'zod';
import { isNum, D } from './calc';
import { isDate, isMonth } from './dates';
import { UserError } from './errors';

export { z };

export function parse<T extends z.ZodTypeAny>(schema: T, input: unknown): z.output<T> {
  const r = schema.safeParse(input);
  if (!r.success) {
    const issue = r.error.issues[0];
    throw new UserError(issue?.message || '資料格式錯誤');
  }
  return r.data;
}

const emptyToNull = (v: unknown) => (v === '' || v === undefined ? null : v);

/** 選填文字 → 空白存成 null */
export const optText = (max = 500) => z.preprocess(
  (v) => (typeof v === 'string' ? v.trim() || null : v ?? null),
  z.string().max(max, `內容太長（上限 ${max} 字）`).nullable(),
);

export const reqText = (label: string, max = 200) => z.preprocess(
  (v) => (typeof v === 'string' ? v.trim() : v),
  z.string({ error: `請填寫${label}` }).min(1, `請填寫${label}`).max(max, `${label}太長（上限 ${max} 字）`),
);

/** 數字（精確十進位，存成字串） */
export const decimal = (label: string, opts: { min?: number; required?: boolean; positive?: boolean } = {}) => z.preprocess(
  (v) => (typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim().replace(/,/g, '') : v),
  z.union([z.string(), z.null(), z.undefined()]),
).transform((v, ctx) => {
  if (v === null || v === undefined || v === '') {
    if (opts.required) ctx.addIssue({ code: 'custom', message: `請填寫${label}` });
    return null;
  }
  if (!isNum(v)) {
    ctx.addIssue({ code: 'custom', message: `${label}必須是數字` });
    return null;
  }
  const d = D(v);
  if (opts.positive && d.lte(0)) ctx.addIssue({ code: 'custom', message: `${label}必須大於 0` });
  if (opts.min !== undefined && d.lt(opts.min)) ctx.addIssue({ code: 'custom', message: `${label}不可小於 ${opts.min}` });
  return d.toString();
});

export const reqDecimal = (label: string, opts: { min?: number; positive?: boolean } = {}) =>
  decimal(label, { ...opts, required: true }).transform((v) => v as string);

export const int = (label: string, opts: { min?: number; max?: number; required?: boolean } = {}) => z.preprocess(
  emptyToNull,
  z.union([z.number(), z.string(), z.null()]),
).transform((v, ctx) => {
  if (v === null) {
    if (opts.required) ctx.addIssue({ code: 'custom', message: `請填寫${label}` });
    return null;
  }
  const n = Number(v);
  if (!Number.isInteger(n)) { ctx.addIssue({ code: 'custom', message: `${label}必須是整數` }); return null; }
  if (opts.min !== undefined && n < opts.min) ctx.addIssue({ code: 'custom', message: `${label}不可小於 ${opts.min}` });
  if (opts.max !== undefined && n > opts.max) ctx.addIssue({ code: 'custom', message: `${label}不可大於 ${opts.max}` });
  return n;
});

export const optDate = (label: string) => z.preprocess(
  emptyToNull,
  z.string().nullable().refine((v) => v === null || isDate(v), `${label}格式錯誤`),
);

export const reqDate = (label: string) => z.preprocess(
  emptyToNull,
  z.string({ error: `請選擇${label}` }).refine(isDate, `${label}格式錯誤`),
);

export const month = (label = '月份') => z.string({ error: `請選擇${label}` }).refine(isMonth, `${label}格式錯誤`);

export const oneOf = <T extends string>(label: string, values: readonly T[]) =>
  z.enum(values as [T, ...T[]], { error: `請選擇${label}` });

export const uuid = (label: string) => z.string({ error: `請選擇${label}` }).uuid(`請選擇${label}`);
export const optUuid = () => z.preprocess(emptyToNull, z.string().uuid().nullable());

export const currency = () => oneOf('幣別', ['TWD', 'CNY', 'USD'] as const);

export const isUuid = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

/** 費率表一行（報價單的 LOCAL CHARGE） */
export const rateLineSchema = z.object({
  name: reqText('費用名稱', 60),
  currency: z.enum(['TWD', 'USD', 'CNY']).default('TWD'),
  price: decimal('費用金額', { min: 0 }),
  unit: optText(20),
  price2: decimal('第二個價格', { min: 0 }),
  unit2: optText(20),
  note: optText(120),
  at_cost: z.boolean().default(false),
});

/** 搜尋用的 LIKE 字串：% 和 _ 當成一般字元（不會變成「全部都符合」），前後加 % */
export function likeAny(q: string): string {
  return `%${q.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}
