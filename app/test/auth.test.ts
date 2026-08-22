import { describe, expect, it, vi } from 'vitest';
import { requireAuth, requireAuthOrLocalhost } from '../src/middleware/auth';
import type { AuthService } from '../src/services/authService';

function makeReqRes(overrides: { cookie?: string; remoteAddress?: string } = {}) {
  const req: any = {
    cookies: overrides.cookie ? { cashflow_session: overrides.cookie } : {},
    socket: { remoteAddress: overrides.remoteAddress ?? '203.0.113.5' }, // 非ループバックのグローバルIPをデフォルトに
  };
  const res: any = {
    statusCode: null,
    body: null,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(body: unknown) {
      this.body = body;
      return this;
    },
  };
  const next = vi.fn();
  return { req, res, next };
}

function fakeAuthService(verifyResult: { userId: number } | Error): AuthService {
  return {
    verifyToken: vi.fn(() => {
      if (verifyResult instanceof Error) throw verifyResult;
      return verifyResult;
    }),
  } as unknown as AuthService;
}

describe('requireAuth', () => {
  it('returns 401 when no session cookie is present', () => {
    const { req, res, next } = makeReqRes();
    requireAuth(fakeAuthService({ userId: 1 }))(req, res, next);
    expect(res.statusCode).toBe(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('returns 401 when the cookie holds an invalid/expired token', () => {
    const { req, res, next } = makeReqRes({ cookie: 'garbage' });
    requireAuth(fakeAuthService(new Error('invalid signature')))(req, res, next);
    expect(res.statusCode).toBe(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('sets req.userId and calls next() when the token is valid', () => {
    const { req, res, next } = makeReqRes({ cookie: 'valid-token' });
    requireAuth(fakeAuthService({ userId: 42 }))(req, res, next);
    expect(next).toHaveBeenCalledOnce();
    expect(req.userId).toBe(42);
    expect(res.statusCode).toBeNull();
  });
});

describe('requireAuthOrLocalhost', () => {
  it('lets a loopback connection through with no cookie at all (PDFエクスポートの自己リクエスト用)', () => {
    const { req, res, next } = makeReqRes({ remoteAddress: '127.0.0.1' });
    requireAuthOrLocalhost(fakeAuthService({ userId: 1 }))(req, res, next);
    expect(next).toHaveBeenCalledOnce();
    expect(res.statusCode).toBeNull();
  });

  it('lets an IPv6-mapped loopback connection through too', () => {
    const { req, res, next } = makeReqRes({ remoteAddress: '::ffff:127.0.0.1' });
    requireAuthOrLocalhost(fakeAuthService({ userId: 1 }))(req, res, next);
    expect(next).toHaveBeenCalledOnce();
  });

  it('still requires a valid session for a non-loopback connection', () => {
    const { req, res, next } = makeReqRes({ remoteAddress: '203.0.113.5' });
    requireAuthOrLocalhost(fakeAuthService({ userId: 1 }))(req, res, next);
    expect(res.statusCode).toBe(401);
    expect(next).not.toHaveBeenCalled();
  });
});
