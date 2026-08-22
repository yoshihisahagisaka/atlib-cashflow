import * as crypto from 'crypto';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import type { Db } from '../db/db';
import { withTransaction } from '../db/db';
import type { Config } from '../config';
import type { UsersRepo } from './usersRepo';
import type { Mailer } from './mailer';

const BCRYPT_ROUNDS = 12;
const RESET_TOKEN_TTL_MS = 60 * 60 * 1000; // 1時間

export const MIN_PASSWORD_LENGTH = 16;

export interface JwtPayload {
  userId: number;
}

/** msp-customer-portalのAuthServiceと同じ設計。SQLite（node:sqlite同期API）向けに書き換えた版。 */
export class AuthService {
  constructor(
    private readonly db: Db,
    private readonly usersRepo: UsersRepo,
    private readonly mailer: Mailer,
    private readonly config: Pick<Config, 'jwtSecret' | 'jwtExpiresIn' | 'passwordResetUrlBase'>,
  ) {}

  /** email/password検証。成功時はJWTを返す。失敗時はnullを返す（呼び出し側でレート制限を行う）。 */
  async login(email: string, password: string): Promise<string | null> {
    const user = this.usersRepo.findByEmail(email);
    if (!user) return null;

    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) return null;

    const payload: JwtPayload = { userId: user.id };
    const options: jwt.SignOptions = { expiresIn: this.config.jwtExpiresIn as jwt.SignOptions['expiresIn'] };
    return jwt.sign(payload, this.config.jwtSecret, options);
  }

  verifyToken(token: string): JwtPayload {
    return jwt.verify(token, this.config.jwtSecret) as JwtPayload;
  }

  async hashPassword(password: string): Promise<string> {
    return bcrypt.hash(password, BCRYPT_ROUNDS);
  }

  /** アカウントの存在有無を外部に漏らさないため、該当メールが無くても常に正常終了する。 */
  async requestPasswordReset(email: string): Promise<void> {
    const user = this.usersRepo.findByEmail(email);
    if (!user) return;

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = this.hashToken(rawToken);
    const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS).toISOString();

    this.usersRepo.createResetToken({ userId: user.id, tokenHash, expiresAt });

    const resetUrl = `${this.config.passwordResetUrlBase}?token=${rawToken}`;
    await this.mailer.sendPasswordResetEmail(user.email, resetUrl);
  }

  /** リセットトークンを検証し、新しいパスワードを設定する。成功/失敗をbooleanで返す。 */
  async confirmPasswordReset(rawToken: string, newPassword: string): Promise<boolean> {
    const tokenHash = this.hashToken(rawToken);
    const record = this.usersRepo.findValidResetToken(tokenHash);
    if (!record) return false;

    const passwordHash = await this.hashPassword(newPassword);
    withTransaction(this.db, () => {
      this.usersRepo.updatePassword(record.userId, passwordHash);
      this.usersRepo.clearMustChangePassword(record.userId);
      this.usersRepo.markResetTokenUsed(record.id);
    });

    return true;
  }

  /** ログイン中の本人によるパスワード変更。現パスワードが一致した場合のみ更新する。 */
  async changePassword(userId: number, currentPassword: string, newPassword: string): Promise<boolean> {
    const user = this.usersRepo.findById(userId);
    if (!user) return false;

    const ok = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!ok) return false;

    const passwordHash = await this.hashPassword(newPassword);
    withTransaction(this.db, () => {
      this.usersRepo.updatePassword(userId, passwordHash);
      this.usersRepo.clearMustChangePassword(userId);
    });

    return true;
  }

  private hashToken(rawToken: string): string {
    return crypto.createHash('sha256').update(rawToken).digest('hex');
  }
}
