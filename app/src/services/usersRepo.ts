import type { Db } from '../db/db';

export interface User {
  id: number;
  email: string;
  passwordHash: string;
  name: string | null;
  mustChangePassword: boolean;
  createdAt: string;
  updatedAt: string;
}

interface UserRow {
  id: number;
  email: string;
  password_hash: string;
  name: string | null;
  must_change_password: number;
  created_at: string;
  updated_at: string;
}

function mapUser(row: UserRow): User {
  return {
    id: row.id,
    email: row.email,
    passwordHash: row.password_hash,
    name: row.name,
    mustChangePassword: row.must_change_password === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface PasswordResetToken {
  id: number;
  userId: number;
  tokenHash: string;
  expiresAt: string;
  usedAt: string | null;
}

interface TokenRow {
  id: number;
  user_id: number;
  token_hash: string;
  expires_at: string;
  used_at: string | null;
}

function mapToken(row: TokenRow): PasswordResetToken {
  return { id: row.id, userId: row.user_id, tokenHash: row.token_hash, expiresAt: row.expires_at, usedAt: row.used_at };
}

/** users / password_reset_tokens への問い合わせを一手に引き受けるリポジトリ。 */
export class UsersRepo {
  constructor(private readonly db: Db) {}

  count(): number {
    const row = this.db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number };
    return row.c;
  }

  list(): User[] {
    const rows = this.db.prepare('SELECT * FROM users ORDER BY email').all() as unknown as UserRow[];
    return rows.map(mapUser);
  }

  findById(id: number): User | null {
    const row = this.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
    return row ? mapUser(row) : null;
  }

  findByEmail(email: string): User | null {
    const row = this.db.prepare('SELECT * FROM users WHERE email = ?').get(email.toLowerCase()) as UserRow | undefined;
    return row ? mapUser(row) : null;
  }

  create(input: { email: string; passwordHash: string; name: string | null; mustChangePassword: boolean }): number {
    const result = this.db
      .prepare('INSERT INTO users (email, password_hash, name, must_change_password) VALUES (?, ?, ?, ?)')
      .run(input.email.toLowerCase(), input.passwordHash, input.name, input.mustChangePassword ? 1 : 0);
    return Number(result.lastInsertRowid);
  }

  updatePassword(id: number, passwordHash: string): void {
    this.db
      .prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`)
      .run(passwordHash, id);
  }

  clearMustChangePassword(id: number): void {
    this.db
      .prepare(`UPDATE users SET must_change_password = 0, updated_at = datetime('now') WHERE id = ?`)
      .run(id);
  }

  delete(id: number): boolean {
    const result = this.db.prepare('DELETE FROM users WHERE id = ?').run(id);
    return result.changes > 0;
  }

  createResetToken(input: { userId: number; tokenHash: string; expiresAt: string }): void {
    this.db
      .prepare('INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)')
      .run(input.userId, input.tokenHash, input.expiresAt);
  }

  /** 未使用・未失効のトークンのみ返す。 */
  findValidResetToken(tokenHash: string): PasswordResetToken | null {
    const row = this.db
      .prepare(
        `SELECT * FROM password_reset_tokens WHERE token_hash = ? AND used_at IS NULL AND expires_at > datetime('now')`,
      )
      .get(tokenHash) as TokenRow | undefined;
    return row ? mapToken(row) : null;
  }

  markResetTokenUsed(id: number): void {
    this.db.prepare(`UPDATE password_reset_tokens SET used_at = datetime('now') WHERE id = ?`).run(id);
  }
}
