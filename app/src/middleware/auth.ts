import type { NextFunction, Request, Response } from 'express';
import type { AuthService } from '../services/authService';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      userId?: number;
    }
  }
}

const COOKIE_NAME = 'cashflow_session';

/** JWTをHttpOnly CookieからのみFrom検証する（msp-customer-portalのrequireAuthと同じ方式）。 */
export function requireAuth(authService: AuthService) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const token = req.cookies?.[COOKIE_NAME];
    if (!token) {
      res.status(401).json({ error: 'Not authenticated' });
      return;
    }

    try {
      const payload = authService.verifyToken(token);
      req.userId = payload.userId;
      next();
    } catch {
      res.status(401).json({ error: 'Invalid or expired session' });
    }
  };
}

function isLoopback(address: string | undefined): boolean {
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
}

/**
 * requireAuthに「ループバック接続は素通しする」例外を加えたもの（旧iapAuth.tsのrequireIapAuthOrLocalhostと
 * 同じ理由）。PDFエクスポート（pdfExportService.ts）がpuppeteer経由で同一コンテナ内の自分自身
 * （http://127.0.0.1:PORT/print/...）にリクエストする際、セッションCookieは付与されない。
 * 外部からループバックアドレスを詐称することはネットワーク上不可能なため、ここでの素通しは安全。
 */
export function requireAuthOrLocalhost(authService: AuthService) {
  const authCheck = requireAuth(authService);
  return (req: Request, res: Response, next: NextFunction): void => {
    if (isLoopback(req.socket.remoteAddress)) {
      next();
      return;
    }
    authCheck(req, res, next);
  };
}

export function setSessionCookie(res: Response, token: string, isProduction: boolean): void {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'lax',
    maxAge: 24 * 60 * 60 * 1000,
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(COOKIE_NAME);
}
