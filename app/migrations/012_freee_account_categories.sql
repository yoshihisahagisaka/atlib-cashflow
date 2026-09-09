-- 中分類をFreee勘定科目と原則1対1にする。売上高・外注費・外注費（原価）は取引先によって
-- ランニング/スポットで予測精度が変わるため対象外（既存の取引先別振り分け機能で対応）。
-- 既存の集約カテゴリ（固定費・給与・社会保険料・外注）は削除しない。既存の契約・実績データを
-- 壊さないため残し、契約マスタのインライン編集で管理者が随時新カテゴリへ手動移行する運用とする。

INSERT INTO category_pay_day_rules (category, day_rule_type, day_of_month, note) VALUES
  ('雑収入', 'end_of_month', NULL, 'Freee「雑収入」勘定科目に対応'),
  ('受取配当金', 'end_of_month', NULL, 'Freee「受取配当金」勘定科目に対応'),
  ('仕入高', 'end_of_month', NULL, 'Freee「仕入高」勘定科目に対応'),
  ('荷造運賃', 'end_of_month', NULL, 'Freee「荷造運賃」勘定科目に対応'),
  ('給料手当', 'fixed_day', 25, 'Freee「給料手当」勘定科目に対応'),
  ('役員報酬', 'fixed_day', 25, 'Freee「役員報酬」勘定科目に対応'),
  ('賞与', 'fixed_day', 25, 'Freee「賞与」勘定科目に対応'),
  ('役員賞与', 'fixed_day', 25, 'Freee「役員賞与」勘定科目に対応'),
  ('法定福利費', 'fixed_day', 2, 'Freee「法定福利費」勘定科目に対応'),
  ('地代家賃', 'end_of_month', NULL, 'Freee「地代家賃」勘定科目に対応'),
  ('通信費', 'end_of_month', NULL, 'Freee「通信費」勘定科目に対応'),
  ('保険料', 'end_of_month', NULL, 'Freee「保険料」勘定科目に対応'),
  ('リース料', 'end_of_month', NULL, 'Freee「リース料」勘定科目に対応'),
  ('減価償却費', 'end_of_month', NULL, 'Freee「減価償却費」勘定科目に対応（現金支出を伴わない点に注意）'),
  ('広告宣伝費', 'end_of_month', NULL, 'Freee「広告宣伝費」勘定科目に対応'),
  ('交際費', 'end_of_month', NULL, 'Freee「交際費」勘定科目に対応'),
  ('会議費', 'end_of_month', NULL, 'Freee「会議費」勘定科目に対応'),
  ('旅費交通費', 'end_of_month', NULL, 'Freee「旅費交通費」勘定科目に対応'),
  ('研修費', 'end_of_month', NULL, 'Freee「研修費」勘定科目に対応'),
  ('福利厚生費', 'end_of_month', NULL, 'Freee「福利厚生費」勘定科目に対応'),
  ('消耗品費', 'end_of_month', NULL, 'Freee「消耗品費」勘定科目に対応'),
  ('諸会費', 'end_of_month', NULL, 'Freee「諸会費」勘定科目に対応'),
  ('燃料費', 'end_of_month', NULL, 'Freee「燃料費」勘定科目に対応'),
  ('雑費', 'end_of_month', NULL, 'Freee「雑費」勘定科目に対応'),
  ('租税公課', 'end_of_month', NULL, 'Freee「租税公課」勘定科目に対応'),
  ('支払手数料', 'end_of_month', NULL, 'Freee「支払手数料」勘定科目に対応');

INSERT INTO strac_category_cost_types (category, cost_type) VALUES
  ('仕入高', 'variable'),
  ('荷造運賃', 'variable'),
  ('給料手当', 'fixed'),
  ('役員報酬', 'fixed'),
  ('賞与', 'fixed'),
  ('役員賞与', 'fixed'),
  ('法定福利費', 'fixed'),
  ('地代家賃', 'fixed'),
  ('通信費', 'fixed'),
  ('保険料', 'fixed'),
  ('リース料', 'fixed'),
  ('減価償却費', 'fixed'),
  ('広告宣伝費', 'fixed'),
  ('交際費', 'fixed'),
  ('会議費', 'fixed'),
  ('旅費交通費', 'fixed'),
  ('研修費', 'fixed'),
  ('福利厚生費', 'fixed'),
  ('消耗品費', 'fixed'),
  ('諸会費', 'fixed'),
  ('燃料費', 'fixed'),
  ('雑費', 'fixed'),
  ('租税公課', 'fixed'),
  ('支払手数料', 'fixed');

-- freee勘定科目→中分類のマッピングを恒等（科目名=中分類名）へ強制上書きする。
-- 過去に「固定費」等へ手動マッピングされていても、今回の方針転換（1対1）に合わせて上書きする。
INSERT INTO freee_category_mappings (freee_category, internal_category, updated_at) VALUES
  ('雑収入', '雑収入', datetime('now')),
  ('受取配当金', '受取配当金', datetime('now')),
  ('仕入高', '仕入高', datetime('now')),
  ('荷造運賃', '荷造運賃', datetime('now')),
  ('給料手当', '給料手当', datetime('now')),
  ('役員報酬', '役員報酬', datetime('now')),
  ('賞与', '賞与', datetime('now')),
  ('役員賞与', '役員賞与', datetime('now')),
  ('法定福利費', '法定福利費', datetime('now')),
  ('地代家賃', '地代家賃', datetime('now')),
  ('通信費', '通信費', datetime('now')),
  ('保険料', '保険料', datetime('now')),
  ('リース料', 'リース料', datetime('now')),
  ('減価償却費', '減価償却費', datetime('now')),
  ('広告宣伝費', '広告宣伝費', datetime('now')),
  ('交際費', '交際費', datetime('now')),
  ('会議費', '会議費', datetime('now')),
  ('旅費交通費', '旅費交通費', datetime('now')),
  ('研修費', '研修費', datetime('now')),
  ('福利厚生費', '福利厚生費', datetime('now')),
  ('消耗品費', '消耗品費', datetime('now')),
  ('諸会費', '諸会費', datetime('now')),
  ('燃料費', '燃料費', datetime('now')),
  ('雑費', '雑費', datetime('now')),
  ('租税公課', '租税公課', datetime('now')),
  ('支払手数料', '支払手数料', datetime('now')),
  -- 外注費（原価）も外注費と同じくCOUNTERPARTY_SENSITIVE_FREEE_CATEGORIES対象。フォールバック候補として
  -- 「外注」を初期マッピングにしておく（取引先別振り分けで実際にはランニング/スポットへ配分される）。
  ('外注費（原価）', '外注', datetime('now'))
ON CONFLICT(freee_category) DO UPDATE SET
  internal_category = excluded.internal_category,
  updated_at = excluded.updated_at;
