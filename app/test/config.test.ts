import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';

const ENV_KEYS = [
  'DB_PATH',
  'JWT_SECRET',
  'JWT_EXPIRES_IN',
  'PASSWORD_RESET_URL_BASE',
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_USER',
  'SMTP_PASSWORD',
  'SMTP_FROM',
] as const;
const savedEnv: Record<string, string | undefined> = {};
for (const key of ENV_KEYS) savedEnv[key] = process.env[key];

function setValidEnv(): void {
  process.env.DB_PATH = 'C:/tmp/test.db';
  process.env.JWT_SECRET = 'test-secret';
  process.env.PASSWORD_RESET_URL_BASE = 'https://cashflow.atlib.jp/reset-password.html';
  process.env.SMTP_HOST = 'smtp.example.com';
  process.env.SMTP_USER = 'user@example.com';
  process.env.SMTP_PASSWORD = 'smtp-pass';
  process.env.SMTP_FROM = 'noreply@atlib.jp';
}

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
});

describe('loadConfig', () => {
  it('throws when a required value is missing (e.g. JWT_SECRET)', () => {
    setValidEnv();
    delete process.env.JWT_SECRET;

    expect(() => loadConfig()).toThrow('JWT_SECRET');
  });

  it('throws when PASSWORD_RESET_URL_BASE is missing', () => {
    setValidEnv();
    delete process.env.PASSWORD_RESET_URL_BASE;

    expect(() => loadConfig()).toThrow('PASSWORD_RESET_URL_BASE');
  });

  it('succeeds with all required values set, and derives loginUrl from passwordResetUrlBase', () => {
    setValidEnv();

    const config = loadConfig();
    expect(config.dbPath).toBe('C:/tmp/test.db');
    expect(config.jwtSecret).toBe('test-secret');
    expect(config.jwtExpiresIn).toBe('24h'); // 既定値
    expect(config.passwordResetUrlBase).toBe('https://cashflow.atlib.jp/reset-password.html');
    expect(config.loginUrl).toBe('https://cashflow.atlib.jp/login.html');
    expect(config.smtp).toEqual({
      host: 'smtp.example.com',
      port: 587,
      user: 'user@example.com',
      password: 'smtp-pass',
      from: 'noreply@atlib.jp',
    });
  });

  it('respects JWT_EXPIRES_IN override', () => {
    setValidEnv();
    process.env.JWT_EXPIRES_IN = '12h';

    expect(loadConfig().jwtExpiresIn).toBe('12h');
  });
});
