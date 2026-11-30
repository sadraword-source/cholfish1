import { Request, Response, NextFunction } from 'express';

// ============================================================
//  Rate Limiting سبک و بدون وابستگی خارجی
//  پنجره ثابت (fixed window) در حافظه — مناسب یک نمونه سرور.
// ============================================================

export interface RateLimitOptions {
  windowMs: number;
  max: number;
  /** کلید یکتا برای شمارش؛ پیش‌فرض: IP درخواست */
  keyGenerator?: (req: Request) => string;
  message?: string;
}

interface Bucket {
  count: number;
  resetAt: number;
}

const CLEANUP_THRESHOLD = 5000;

function clientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

export function rateLimit(options: RateLimitOptions) {
  const buckets = new Map<string, Bucket>();
  const keyGenerator = options.keyGenerator ?? clientIp;
  const message = options.message ?? 'تعداد درخواست‌ها بیش از حد مجاز است. لطفاً کمی بعد تلاش کنید.';

  return function rateLimitMiddleware(req: Request, res: Response, next: NextFunction): void {
    const now = Date.now();

    if (buckets.size > CLEANUP_THRESHOLD) {
      for (const [key, bucket] of buckets) {
        if (bucket.resetAt <= now) buckets.delete(key);
      }
    }

    const key = keyGenerator(req);
    const bucket = buckets.get(key);

    if (!bucket || bucket.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
    } else if (bucket.count >= options.max) {
      const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.status(429).json({ success: false, error: message });
      return;
    } else {
      bucket.count += 1;
    }

    const current = buckets.get(key)!;
    res.setHeader('RateLimit-Limit', String(options.max));
    res.setHeader('RateLimit-Remaining', String(Math.max(0, options.max - current.count)));
    res.setHeader('RateLimit-Reset', String(Math.ceil(current.resetAt / 1000)));

    next();
  };
}
