/* 測試共用：開通時範例員工拿到的是隨機臨時 PIN（只在開通回應裡出現一次），臨時 PIN 只能改 PIN。
 * claimSample 幫每位範例員工用臨時 PIN 登入、改成 STAFF_PIN，回傳 { 名字: token }，之後的測試照常用。 */
export const OWNER_PIN = '567800';
export const STAFF_PIN = '123400';

// post(path, body, token) → axios 回應。only：只處理這幾位（名字），省時間（PIN 雜湊故意算得慢）
export async function claimSample(post, setupRes, { only = null, pin = STAFF_PIN } = {}) {
  const list = ((setupRes.data && setupRes.data.tempPins) || []).filter((t) => !only || only.includes(t.name));
  if (!list.length) throw new Error('開通回應裡沒有臨時 PIN');
  const pairs = await Promise.all(list.map(async (t) => {
    const r = await post('login', { sid: t.id, pin: t.pin });
    if (r.status !== 200) throw new Error(`${t.name} 用臨時 PIN 登入失敗：${r.status}`);
    const c = await post('action', { type: 'setPin', arg: { pin } }, r.data.token);
    if (c.status !== 200) throw new Error(`${t.name} 改 PIN 失敗：${c.status} ${c.data && c.data.error}`);
    return [t.name, c.data.token || r.data.token];
  }));
  return Object.fromEntries(pairs);
}
