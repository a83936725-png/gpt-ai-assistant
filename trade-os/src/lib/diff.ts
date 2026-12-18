/** 找出修改前後有變動的欄位（寫進操作紀錄，方便追溯） */
export function changed(before: Record<string, any>, after: Record<string, any>, keys: string[]) {
  const b: Record<string, unknown> = {};
  const a: Record<string, unknown> = {};
  for (const k of keys) {
    const x = norm(before?.[k]);
    const y = norm(after?.[k]);
    if (JSON.stringify(x) !== JSON.stringify(y)) { b[k] = x; a[k] = y; }
  }
  return Object.keys(a).length ? { before: b, after: a } : null;
}

function norm(v: any): any {
  if (v instanceof Date) return v.toISOString();
  if (v === undefined || v === '') return null;
  if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v)) return v.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
  return v;
}
