// ============================================================
//  اتصال به وب‌سرویس پیامکی AmootSMS (REST)
//  مستندات: https://portal.amootsms.com/documentation
//  متد: SendWithPattern  (POST /rest/SendWithPattern)
//
//  نکته امنیتی: توکن فقط از طریق Environment Variable خوانده می‌شود
//  و هرگز در لاگ یا پاسخ API نمایش داده نمی‌شود.
// ============================================================

const DEFAULT_BASE_URL = 'https://portal.amootsms.com/rest';
const DEFAULT_TIMEOUT_MS = 15000;

export type AmootSmsErrorCode = 'config' | 'network' | 'provider' | 'response';

export class AmootSmsError extends Error {
  code: AmootSmsErrorCode;
  constructor(message: string, code: AmootSmsErrorCode) {
    super(message);
    this.name = 'AmootSmsError';
    this.code = code;
  }
}

export interface AmootSmsConfig {
  token: string;
  patternCodeId: string;
  baseUrl: string;
  valuesTemplate: string;
  timeoutMs: number;
}

export interface AmootSmsConfigStatus {
  tokenConfigured: boolean;
  patternCodeIdConfigured: boolean;
  patternCodeIdValid: boolean;
  valuesTemplate: string;
  baseUrl: string;
  ready: boolean;
}

export interface SendPatternResult {
  success: boolean;
  messageId?: string;
  message?: string;
}

function envValue(name: string): string {
  return (process.env[name] ?? '').trim();
}

export function getAmootSmsConfig(): AmootSmsConfig {
  const token = envValue('AMOOT_SMS_TOKEN');
  const patternCodeId = envValue('AMOOT_SMS_PATTERN_CODE_ID');
  const baseUrl = envValue('AMOOT_SMS_BASE_URL') || DEFAULT_BASE_URL;
  const valuesTemplate = envValue('AMOOT_SMS_PATTERN_VALUES') || '{code}';
  const timeoutMs = Number(envValue('AMOOT_SMS_TIMEOUT_MS') || DEFAULT_TIMEOUT_MS);

  if (!token) {
    throw new AmootSmsError('متغیر محیطی AMOOT_SMS_TOKEN تنظیم نشده است.', 'config');
  }
  if (!patternCodeId) {
    throw new AmootSmsError('متغیر محیطی AMOOT_SMS_PATTERN_CODE_ID تنظیم نشده است.', 'config');
  }
  if (!/^\d+$/.test(patternCodeId)) {
    throw new AmootSmsError(
      'AMOOT_SMS_PATTERN_CODE_ID باید شناسه عددی الگوی پیامک باشد.',
      'config'
    );
  }

  return {
    token,
    patternCodeId,
    baseUrl: baseUrl.replace(/\/+$/, ''),
    valuesTemplate,
    timeoutMs: Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : DEFAULT_TIMEOUT_MS,
  };
}

/** وضعیت تنظیمات بدون افشای توکن — برای بررسی پیکربندی و اسکریپت sms:check */
export function getAmootSmsConfigStatus(): AmootSmsConfigStatus {
  const token = envValue('AMOOT_SMS_TOKEN');
  const patternCodeId = envValue('AMOOT_SMS_PATTERN_CODE_ID');
  const patternCodeIdValid = /^\d+$/.test(patternCodeId);

  return {
    tokenConfigured: Boolean(token),
    patternCodeIdConfigured: Boolean(patternCodeId),
    patternCodeIdValid,
    valuesTemplate: envValue('AMOOT_SMS_PATTERN_VALUES') || '{code}',
    baseUrl: envValue('AMOOT_SMS_BASE_URL') || DEFAULT_BASE_URL,
    ready: Boolean(token) && patternCodeIdValid,
  };
}

/**
 * تبدیل شماره موبایل ایرانی به فرمت موردنیاز آموت‌اس‌ام‌اس (بدون صفر ابتدایی).
 * نمونه: 09123456789 → 9123456789
 */
export function normalizeMobileForAmoot(phone: string): string {
  let digits = String(phone).replace(/[^0-9]/g, '');

  if (digits.startsWith('0098')) digits = digits.slice(4);
  else if (digits.startsWith('98') && digits.length === 12) digits = digits.slice(2);

  if (digits.startsWith('0')) digits = digits.slice(1);

  if (!/^9\d{9}$/.test(digits)) {
    throw new AmootSmsError('شماره موبایل برای ارسال پیامک نامعتبر است.', 'config');
  }

  return digits;
}

/** ساخت آرایه PatternValues بر اساس قالب تنظیم‌شده. متغیرهای مجاز: {code} و {minutes} (یا %code% و %minutes%) */
export function buildPatternValues(code: string, ttlMinutes: number, template?: string): string[] {
  const raw = (template ?? envValue('AMOOT_SMS_PATTERN_VALUES') ?? '').trim() || '{code}';
  return raw.split(',').map((part) =>
    part
      .trim()
      .replace(/\{code\}|%code%/g, code)
      .replace(/\{minutes\}|%minutes%/g, String(ttlMinutes))
      .replace(/\{ttl\}|%ttl%/g, String(ttlMinutes))
  );
}

function pickStatus(payload: Record<string, unknown>): number | boolean | null {
  const candidates = ['Status', 'status', 'Success', 'success'];
  for (const key of candidates) {
    if (key in payload) {
      const value = payload[key];
      if (typeof value === 'number') return value;
      if (typeof value === 'boolean') return value;
      if (typeof value === 'string') {
        const normalized = value.trim().toLowerCase();
        if (['1', 'true', 'ok', 'success'].includes(normalized)) return 1;
        if (['0', 'false', 'fail', 'failed', 'error'].includes(normalized)) return 0;
      }
    }
  }
  return null;
}

function isSuccessStatus(status: number | boolean | null): boolean {
  if (status === null) return false;
  if (typeof status === 'boolean') return status;
  return status === 1 || status === 200 || status === 201;
}

function firstString(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return undefined;
}

function extractMessageId(payload: Record<string, unknown>): string | undefined {
  const data = payload.Data ?? payload.data;
  if (Array.isArray(data) && data.length > 0) {
    const first = data[0];
    if (first && typeof first === 'object') {
      const item = first as Record<string, unknown>;
      const id = firstString(item.MessageID, item.messageId, item.MessageId, item.Id, item.id);
      if (id) return id;
    }
  }
  return firstString(payload.MessageID, payload.messageId, payload.MessageId);
}

function sanitizeProviderMessage(message: string, token: string): string {
  let safe = message.split(token).join('***');
  if (safe.length > 200) safe = `${safe.slice(0, 200)}…`;
  return safe;
}

interface ParsedProviderResponse {
  success: boolean;
  messageId?: string;
  message?: string;
}

function parseProviderResponse(payload: unknown, token: string): ParsedProviderResponse {
  if (!payload || typeof payload !== 'object') {
    throw new AmootSmsError('پاسخ وب‌سرویس پیامک قابل خواندن نبود.', 'response');
  }

  const root = payload as Record<string, unknown>;
  const nested =
    root.result && typeof root.result === 'object'
      ? (root.result as Record<string, unknown>)
      : root.Result && typeof root.Result === 'object'
        ? (root.Result as Record<string, unknown>)
        : undefined;

  const primary = nested ?? root;
  const status = pickStatus(primary) ?? pickStatus(root);
  const providerMessage = firstString(
    primary.Message,
    primary.message,
    primary.explanation,
    root.Message,
    root.message,
    root.explanation,
    root.Error,
    root.error
  );
  const messageId = extractMessageId(primary) ?? extractMessageId(root);

  const data = primary.Data ?? primary.data;
  const itemStatus =
    Array.isArray(data) && data.length > 0 && data[0] && typeof data[0] === 'object'
      ? pickStatus(data[0] as Record<string, unknown>)
      : null;

  // اگر وضعیت سطح بالا مشخص نبود، وضعیت اولین آیتم Data را بررسی می‌کنیم.
  const effectiveStatus = status ?? itemStatus;

  // پاسخ HTTP موفق و بدون نشانه خطا → موفق در نظر گرفته می‌شود.
  const success = effectiveStatus === null ? true : isSuccessStatus(effectiveStatus);

  return {
    success,
    messageId,
    message: providerMessage ? sanitizeProviderMessage(providerMessage, token) : undefined,
  };
}

/**
 * ارسال کد تأیید از طریق الگوی پیامکی آموت‌اس‌ام‌اس (SendWithPattern).
 * در صورت خطا، AmootSmsError پرتاب می‌شود؛ متن خطا حاوی توکن نیست.
 */
export async function sendOtpWithPattern(input: {
  mobile: string;
  code: string;
  ttlMinutes: number;
}): Promise<SendPatternResult> {
  const config = getAmootSmsConfig();
  const mobile = normalizeMobileForAmoot(input.mobile);
  const patternValues = buildPatternValues(input.code, input.ttlMinutes, config.valuesTemplate);

  const body = new URLSearchParams();
  body.set('Token', config.token);
  body.set('Mobile', mobile);
  body.set('PatternCodeID', config.patternCodeId);
  body.set('PatternValues', patternValues.join(','));

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);

  let response: Response;
  try {
    response = await fetch(`${config.baseUrl}/SendWithPattern`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8',
        Accept: 'application/json',
        Authorization: config.token,
      },
      body,
      signal: controller.signal,
    });
  } catch (err) {
    const aborted = err instanceof Error && err.name === 'AbortError';
    throw new AmootSmsError(
      aborted ? 'مهلت اتصال به وب‌سرویس پیامک به پایان رسید.' : 'اتصال به وب‌سرویس پیامک برقرار نشد.',
      'network'
    );
  } finally {
    clearTimeout(timer);
  }

  const rawBody = await response.text().catch(() => '');
  let payload: unknown = null;
  if (rawBody) {
    try {
      payload = JSON.parse(rawBody);
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    throw new AmootSmsError(
      `وب‌سرویس پیامک با خطای HTTP ${response.status} پاسخ داد.`,
      'provider'
    );
  }

  if (payload === null) {
    throw new AmootSmsError('پاسخ وب‌سرویس پیامک JSON معتبر نبود.', 'response');
  }

  const parsed = parseProviderResponse(payload, config.token);
  if (!parsed.success) {
    throw new AmootSmsError(
      parsed.message ? `ارسال پیامک ناموفق بود: ${parsed.message}` : 'ارسال پیامک ناموفق بود.',
      'provider'
    );
  }

  return { success: true, messageId: parsed.messageId, message: parsed.message };
}
