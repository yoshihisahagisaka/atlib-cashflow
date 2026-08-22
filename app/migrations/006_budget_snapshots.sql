-- 予算確定（スナップショット）。予実比較のベースラインを「ある時点で確定した金額」として
-- 固定するためのテーブル。契約マスタは日々編集されうるため、予測をライブ計算のまま
-- 予実比較に使うと過去月の「予測」まで静かに変わってしまう問題に対応する。
-- (year_month, category)に1行でも存在すればその月は「確定済み」とみなす。
CREATE TABLE monthly_budget_snapshots (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  year_month  TEXT NOT NULL,          -- 'YYYY-MM'
  category    TEXT NOT NULL,
  amount      INTEGER NOT NULL,       -- 符号あり（入金+ / 出金-）。確定した時点の契約マスタ集計値
  fixed_at    TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (year_month, category)
);
CREATE INDEX idx_budget_snapshots_year_month ON monthly_budget_snapshots(year_month);
