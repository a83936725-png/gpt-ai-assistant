/** 伺服器端加密（AES-256-GCM）。金鑰來自環境變數 APP_SECRET（沒有時退用 CRON_SECRET），不會送到瀏覽器。 */
import 'server-only';
import crypto from 'node:crypto';

function key(): Buffer | null {
  const s = process.env.APP_SECRET || process.env.CRON_SECRET;
  if (!s || s.length < 16) return null;
  return crypto.createHash('sha256').update(`trade-os:${s}`).digest();
}

export function canEncrypt(): boolean {
  return key() !== null;
}

export function seal(plain: string): string {
  const k = key();
  if (!k) throw new Error('伺服器尚未設定 APP_SECRET，無法安全保存密碼');
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', k, iv);
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), enc.toString('base64')].join(':');
}

export function open(sealed: string): string {
  const k = key();
  if (!k) throw new Error('伺服器尚未設定 APP_SECRET，無法讀取已保存的密碼');
  const [v, iv, tag, enc] = sealed.split(':');
  if (v !== 'v1' || !iv || !tag || !enc) throw new Error('保存的密碼格式不正確，請重新設定寄信帳號');
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', k, Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(enc, 'base64')), d.final()]).toString('utf8');
  } catch {
    throw new Error('無法解開保存的密碼（伺服器金鑰可能已更換），請重新設定寄信帳號');
  }
}
