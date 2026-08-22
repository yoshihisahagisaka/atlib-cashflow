-- パスワードポリシー強化（16文字以上）に伴い、既存アカウント（パスワード長を事後検証できない）を
-- 次回ログイン時に変更対象としてマークするためのフラグ。DEFAULT 1により既存行にも自動バックフィルされる。
ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 1 CHECK (must_change_password IN (0,1));
