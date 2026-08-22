-- Google IAPからアプリ内蔵の自前認証（bcrypt+JWT、msp-customer-portalと同じ方式）へ切り替えるための
-- ユーザーテーブル。usersが0件のときだけ有効になる自己登録（bootstrap）で最初の1人を作り、
-- それ以降はログイン後の「ユーザー管理」画面から追加する。
CREATE TABLE users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  email         TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  name          TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE password_reset_tokens (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  used_at     TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_password_reset_tokens_user ON password_reset_tokens(user_id);
