import nodemailer, { type Transporter } from 'nodemailer';
import type { Config } from '../config';

/** msp-customer-portalのMailerと同じ構成（Google Workspace SMTPリレー、587+STARTTLS）。 */
export class Mailer {
  private readonly transporter: Transporter;

  constructor(private readonly config: Config['smtp']) {
    this.transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: false,
      auth: {
        user: config.user,
        pass: config.password,
      },
    });
  }

  async sendPasswordResetEmail(to: string, resetUrl: string): Promise<void> {
    await this.transporter.sendMail({
      from: this.config.from,
      to,
      subject: 'atLIB資金繰り管理 - パスワード再設定のご案内',
      text: [
        'パスワード再設定のリクエストを受け付けました。',
        '以下のURLから1時間以内に新しいパスワードを設定してください。',
        '',
        resetUrl,
        '',
        'このメールに心当たりがない場合は、破棄してください。',
      ].join('\n'),
    });
  }

  async sendWelcomeEmail(to: string, temporaryPassword: string, loginUrl: string): Promise<void> {
    await this.transporter.sendMail({
      from: this.config.from,
      to,
      subject: 'atLIB資金繰り管理 ご利用開始のご案内',
      text: [
        'atLIB資金繰り管理ツールのご利用を開始いただけます。',
        `ログインURL: ${loginUrl}`,
        `メールアドレス: ${to}`,
        `初期パスワード: ${temporaryPassword}`,
        '',
        '初回ログイン後、お早めにパスワードの変更をお願いいたします。',
      ].join('\n'),
    });
  }
}
