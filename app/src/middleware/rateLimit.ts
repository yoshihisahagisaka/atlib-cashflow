import type { NextFunction, Request, Response } from 'express';

/**
 * IPアドレスキーの固定ウィンドウ・レート制限ミドルウェアを生成する汎用ファクトリ。
 * msp-customer-portalのcreateIpRateLimiterと同じ最小実装（インメモリMap、単一プロセス前提）。
 * 単一ユーザー・単一プロセスで動かすローカルツールのため、この割り切りで十分。
 */
export function createIpRateLimiter(opts: {
  windowMs: number;
  maxRequests: number;
}): (req: Request, res: Response, next: NextFunction) => void {
  const hits = new Map<string, { count: number; windowStart: number }>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const key = req.ip ?? 'unknown';
    const now = Date.now();
    const record = hits.get(key);

    if (!record || now - record.windowStart >= opts.windowMs) {
      hits.set(key, { count: 1, windowStart: now });
      next();
      return;
    }

    if (record.count >= opts.maxRequests) {
      res.status(429).json({ error: 'Too many requests. Try again later.' });
      return;
    }

    record.count += 1;
    next();
  };
}

const LOGIN_MAX_ATTEMPTS = 5;
const LOGIN_LOCKOUT_MS = 15 * 60 * 1000; // 15分

interface AttemptRecord {
  failCount: number;
  lockedUntil: number | null;
}

/**
 * ログインエンドポイント専用のインメモリ・レート制限（5回失敗で15分ロック）。
 * msp-customer-portalのLoginRateLimiterと同じ実装（メールアドレス単位、単一プロセス前提）。
 */
class LoginRateLimiter {
  private readonly attempts = new Map<string, AttemptRecord>();

  isLocked(key: string): boolean {
    const record = this.attempts.get(key);
    if (!record?.lockedUntil) return false;
    if (Date.now() >= record.lockedUntil) {
      this.attempts.delete(key);
      return false;
    }
    return true;
  }

  recordFailure(key: string): void {
    const record = this.attempts.get(key) ?? { failCount: 0, lockedUntil: null };
    record.failCount += 1;
    if (record.failCount >= LOGIN_MAX_ATTEMPTS) {
      record.lockedUntil = Date.now() + LOGIN_LOCKOUT_MS;
    }
    this.attempts.set(key, record);
  }

  recordSuccess(key: string): void {
    this.attempts.delete(key);
  }
}

export const loginRateLimiter = new LoginRateLimiter();

export function checkLoginRateLimit(req: Request, res: Response, next: NextFunction): void {
  const email = String(req.body?.email ?? '').toLowerCase();
  if (email && loginRateLimiter.isLocked(email)) {
    res.status(429).json({ error: 'Too many failed login attempts. Try again later.' });
    return;
  }
  next();
}
