-- STRAC図（売上高/変動費/限界利益/固定費/経常利益）用の科目分類。
-- category_pay_day_rulesと同じく中分類（EXPENSE_CATEGORY_ROWS）単位で持ち、画面上で変動費/固定費を切り替えられるようにする。
CREATE TABLE strac_category_cost_types (
  category   TEXT PRIMARY KEY,
  cost_type  TEXT NOT NULL CHECK (cost_type IN ('variable','fixed')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO strac_category_cost_types (category, cost_type) VALUES
  ('外注',          'variable'),
  ('社会保険料',     'fixed'),
  ('カード-月次',    'fixed'),
  ('カード-年払い',  'fixed'),
  ('税金-源泉住民',  'fixed'),
  ('給与',          'fixed'),
  ('固定費',        'fixed'),
  ('税金-消費税',    'fixed'),
  ('税金-法人税',    'fixed');
