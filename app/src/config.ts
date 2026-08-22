export interface Config {
  nodeEnv: string;
  port: number;
  dbPath: string;
  jwtSecret: string;
  jwtExpiresIn: string;
  passwordResetUrlBase: string;
  loginUrl: string; // 招待メール内のログインリンク用（passwordResetUrlBaseと同じオリジンから導出）
  smtp: { host: string; port: number; user: string; password: string; from: string };
}

function required(name: string, value: string | undefined): string {
  if (!value) throw new Error(`Missing required config value: ${name}`);
  return value;
}

/**
 * Googleドライブ同期フォルダ配下の既定パスにはフォールバックしない
 * （稼働中のDBファイルが同期対象に入ると、ファイルロック競合やコンフリクトコピーの原因になるため）。
 * DB_PATH は常に .env で明示的に指定させる。
 *
 * 認証はGoogle IAPではなく自前実装（bcrypt+JWT、msp-customer-portalと同じ方式）。JWT_SECRET・
 * SMTP_PASSWORDはCloud Run本番では`--set-secrets`でSecret Managerから直接環境変数に注入される
 * 前提（msp-customer-portalのresolveSecretのような実行時Secret Manager API呼び出しは行わない）。
 */
export function loadConfig(): Config {
  const passwordResetUrlBase = required('PASSWORD_RESET_URL_BASE', process.env.PASSWORD_RESET_URL_BASE);

  return {
    nodeEnv: process.env.NODE_ENV ?? 'development',
    port: Number(process.env.PORT ?? 8090),
    dbPath: required('DB_PATH', process.env.DB_PATH),
    jwtSecret: required('JWT_SECRET', process.env.JWT_SECRET),
    jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '24h',
    passwordResetUrlBase,
    loginUrl: `${new URL(passwordResetUrlBase).origin}/login.html`,
    smtp: {
      host: required('SMTP_HOST', process.env.SMTP_HOST),
      port: Number(process.env.SMTP_PORT ?? 587),
      user: required('SMTP_USER', process.env.SMTP_USER),
      password: required('SMTP_PASSWORD', process.env.SMTP_PASSWORD),
      from: required('SMTP_FROM', process.env.SMTP_FROM),
    },
  };
}
