/** 給使用者看的錯誤訊息（例如欄位不完整、狀態不允許），會原樣顯示在畫面上。 */
export class UserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UserError';
  }
}

export type ActionResult<T = undefined> =
  | { ok: true; data?: T; message?: string }
  | { ok: false; error: string };
