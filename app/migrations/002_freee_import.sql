-- freee会計の損益レポートCSV（勘定科目別）を毎月取り込んで実績(monthly_actuals)に反映するための
-- freee勘定科目 -> 中分類(contracts.category) マッピングテーブル。
-- internal_categoryがNULLの行は「まだマッピング未設定」を意味し、インポート時はスキップして
-- 警告として画面に表示する（金額を誤ったカテゴリに紐付けないため、自動推測はしない）。
CREATE TABLE freee_category_mappings (
  freee_category    TEXT PRIMARY KEY,
  internal_category TEXT,
  updated_at        TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 高確度で対応が明らかな科目のみ初期マッピングを入れる。それ以外（広告宣伝費・保険料・
-- 支払手数料等）は業務判断が必要なため、意図的に未マッピングのまま残し設定画面での確認を促す。
INSERT INTO freee_category_mappings (freee_category, internal_category) VALUES
  ('売上高', '売上-ランニング'),
  ('給料手当', '給与'),
  ('役員報酬', '給与'),
  ('賞与', '給与'),
  ('役員賞与', '給与'),
  ('外注費', '外注'),
  ('地代家賃', '固定費'),
  ('通信費', '固定費'),
  ('法定福利費', '社会保険料'),
  ('支払利息', '借入返済-利息');
