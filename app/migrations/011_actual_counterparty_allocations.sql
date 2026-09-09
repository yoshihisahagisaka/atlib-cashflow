-- 実績を「取引先」単位で正しい中分類に按分するための内訳テーブル。
-- freee実績取込みは勘定科目単位でしか来ないが、売上高・外注費のように同一勘定科目でも
-- 取引先ごとに実態（継続契約かスポット案件か）が異なる科目については、ここに取引先別の
-- 内訳を保持し、monthly_actuals側の該当カテゴリはこのテーブルの月次合計から自動再計算する。
-- sourceが'freee'の行はfreee再取込みのたびに置き換えられる。'manual'はfreeeに載らない
-- 取引（新規契約の見込み等）を手動で追加した行で、再取込みでは上書きされない。
CREATE TABLE actual_counterparty_allocations (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  year_month    TEXT NOT NULL,          -- 'YYYY-MM'
  counterparty  TEXT NOT NULL,
  category      TEXT NOT NULL,
  amount        INTEGER NOT NULL,       -- 符号あり（入金+ / 出金-）
  source        TEXT NOT NULL CHECK (source IN ('freee', 'manual')),
  note          TEXT,
  updated_at    TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (year_month, counterparty, category, source)
);
CREATE INDEX idx_actual_counterparty_allocations_month ON actual_counterparty_allocations(year_month);
