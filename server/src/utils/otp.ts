import { db, DB_CLIENT } from '../db/connection.js';
import { nanoid } from 'nanoid';
import { AppError } from '../middlewares/errorHandler.js';
import { AmootSmsError, sendOtpWithPattern } from './sms.js';

export interface OTPOptions {
  purpose?: 'login' | 'register';
  ttlMinutes?: number;
}

/** فاصله مجاز بین دو درخواست کد برای یک شماره (ثانیه) */
function resendCooldownSeconds(): number {
  const value = Number(process.env.OTP_RESEND_SECONDS ?? 60);
  return Number.isFinite(value) && value >= 0 ? value : 60;
}

/** سن آخرین کد استفاده‌نشده برای یک شماره (ثانیه) — سازگار با SQLite و MySQL */
async function secondsSinceLastOtp(phone: string): Promise<number | null> {
  const sql =
    DB_CLIENT === 'mysql'
      ? `SELECT TIMESTAMPDIFF(SECOND, created_at, NOW()) AS age
         FROM otp_codes WHERE phone = ? AND used = 0 ORDER BY id DESC LIMIT 1`
      : `SELECT CAST(strftime('%s','now') - strftime('%s', created_at) AS INTEGER) AS age
         FROM otp_codes WHERE phone = ? AND used = 0 ORDER BY id DESC LIMIT 1`;

  const row = (await db.prepare(sql).get(phone)) as { age: number | string | null } | undefined;
  if (!row || row.age === null || row.age === undefined) return null;

  const age = Number(row.age);
  return Number.isFinite(age) ? age : null;
}

/**
 * سازوکار ارسال OTP
 * ------------------------------------------------
 * حالت‌ها (متغیر OTP_MODE در .env):
 *   - sms     : ارسال واقعی پیامک از طریق AmootSMS (SendWithPattern)
 *   - console : (پیش‌فرض) چاپ کد در کنسول سرور برای توسعه
 *   - fixed   : کد ثابت (OTP_FIXED_CODE) برای تست
 */
export async function generateOtp(phone: string, opts: OTPOptions = {}): Promise<string> {
  const mode = process.env.OTP_MODE || 'console';
  const ttlMinutes = opts.ttlMinutes ?? Number(process.env.OTP_TTL_MINUTES ?? 5);
  const purpose = opts.purpose ?? 'login';

  // محدودیت درخواست مجدد برای همان شماره (جلوگیری از ارسال پشت‌سرهم پیامک)
  const cooldown = resendCooldownSeconds();
  if (cooldown > 0) {
    const age = await secondsSinceLastOtp(phone);
    if (age !== null && age >= 0 && age < cooldown) {
      const wait = Math.max(1, Math.ceil(cooldown - age));
      throw new AppError(
        `برای دریافت مجدد کد، ${wait} ثانیه دیگر صبر کنید.`,
        429
      );
    }
  }

  let code: string;
  if (mode === 'fixed') {
    code = process.env.OTP_FIXED_CODE || '123456';
  } else {
    code = String(Math.floor(100000 + Math.random() * 900000));
  }

  const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000);

  // کدهای قبلی استفاده‌نشده باطل می‌شوند تا فقط آخرین کد معتبر باشد.
  await db
    .prepare('UPDATE otp_codes SET used = 1 WHERE phone = ? AND purpose = ? AND used = 0')
    .run(phone, purpose);

  const inserted = await db.prepare(`
    INSERT INTO otp_codes (phone, code, purpose, expires_at)
    VALUES (?, ?, ?, ?)
  `).run(phone, code, purpose, expiresAt);
  const otpId = Number(inserted.lastInsertRowid);

  if (mode === 'sms') {
    try {
      await sendOtpWithPattern({ mobile: phone, code, ttlMinutes });
    } catch (err) {
      // اگر ارسال پیامک ناموفق بود، کد ذخیره‌شده حذف می‌شود تا وضعیت ناسازگار نماند.
      await db.prepare('DELETE FROM otp_codes WHERE id = ?').run(otpId);

      if (err instanceof AmootSmsError) {
        throw new AppError(
          err.code === 'config'
            ? `سرویس پیامک آماده نیست: ${err.message}`
            : err.message,
          err.code === 'config' ? 503 : 502
        );
      }
      throw err;
    }
    console.log(`[OTP] phone=${phone} sent via AmootSMS (sms mode)`);
  } else {
    // برای توسعه: کد را در کنسول چاپ می‌کنیم
    console.log(`[OTP] phone=${phone} code=${code} (${mode} mode)`);
  }

  return code;
}

export async function verifyOtp(phone: string, code: string, purpose: string): Promise<boolean> {
  const row = (await db
    .prepare(
      `SELECT id, expires_at FROM otp_codes
       WHERE phone = ? AND code = ? AND purpose = ? AND used = 0
       ORDER BY id DESC LIMIT 1`
    )
    .get(phone, code, purpose)) as { id: number; expires_at: string } | undefined;

  if (!row) return false;

  const expiresAt = new Date(row.expires_at).getTime();
  if (expiresAt < Date.now()) return false;

  await db.prepare('UPDATE otp_codes SET used = 1 WHERE id = ?').run(row.id);
  return true;
}

export function generateOrderNumber(): string {
  const now = new Date();
  const ymd = [
    now.getFullYear().toString().slice(2),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('');
  const uniq = nanoid(6).toUpperCase();
  return `SAD-${ymd}-${uniq}`;
}