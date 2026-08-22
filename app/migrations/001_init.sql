-- 資金繰り管理ツール 初期スキーマ
-- 契約マスタ: 全入出金の唯一の情報源（1行=1契約）。元Excelの「契約マスタ」シートに相当。
CREATE TABLE contracts (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  external_no    TEXT,                 -- 元ExcelのNo列。再インポート時の突合キー（無ければNULL可）
  major_category TEXT NOT NULL CHECK (major_category IN ('入金','出金','財務')),  -- 財務=借入返済等（符号は出金と同じ扱い）
  category       TEXT NOT NULL,        -- 中分類（例: 売上-ランニング, 給与, 外注 等）
  counterparty   TEXT NOT NULL,        -- 取引先/項目名
  amount         INTEGER NOT NULL CHECK (amount >= 0),  -- 円単位
  frequency      TEXT NOT NULL CHECK (frequency IN ('単発','月次','四半期','年次')),
  pay_day_text   TEXT,                 -- 支払/入金日（表示用フリーテキスト。実際の日付ルールはcategory_pay_day_rulesで管理）
  start_month    TEXT NOT NULL,        -- 'YYYY-MM'
  end_month      TEXT,                 -- 'YYYY-MM'、nullable
  status         TEXT NOT NULL DEFAULT '稼働中' CHECK (status IN ('稼働中','予定','終了予定','停止')),
  note           TEXT,
  sort_order     INTEGER NOT NULL DEFAULT 0,
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at     TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_contracts_category ON contracts(category);
CREATE INDEX idx_contracts_status ON contracts(status);
CREATE UNIQUE INDEX idx_contracts_external_no ON contracts(external_no) WHERE external_no IS NOT NULL;

-- 予測ウィンドウ設定（元Excelは2026年8月始まり固定だったが、アプリでは可変にする）。単一行運用。
CREATE TABLE forecast_settings (
  id                    INTEGER PRIMARY KEY CHECK (id = 1),
  start_month           TEXT NOT NULL,      -- 'YYYY-MM'
  window_months         INTEGER NOT NULL DEFAULT 12,
  opening_balance       INTEGER NOT NULL,   -- 前月繰越残高
  opening_balance_as_of TEXT NOT NULL,      -- 'YYYY-MM'（start_monthの前月。この残高がどの時点のものかを明示する）
  updated_at            TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 中分類ごとの引落/入金日ルール。日次キャッシュ推移の自動生成に使う（画面で編集可能）。
CREATE TABLE category_pay_day_rules (
  category      TEXT PRIMARY KEY,
  day_rule_type TEXT NOT NULL CHECK (day_rule_type IN ('start_of_month','fixed_day','end_of_month')),
  day_of_month  INTEGER,             -- day_rule_type = 'fixed_day' のときのみ使用
  note          TEXT
);

INSERT INTO category_pay_day_rules (category, day_rule_type, day_of_month, note) VALUES
  ('社会保険料',     'fixed_day',     2,  '月初1-2日に引落'),
  ('給与',           'fixed_day',     25, '給与・役員報酬支払日'),
  ('カード-月次',     'end_of_month',  NULL, '月次経常のカード決済'),
  ('カード-年払い',   'end_of_month',  NULL, '年払いのカード決済（Adobe/MS等）'),
  ('固定費',         'end_of_month',  NULL, '地代家賃・オフィス費+通信費'),
  ('外注',           'end_of_month',  NULL, '外注エンジニア費（取引先別・月末支払）'),
  ('税金-源泉住民',   'end_of_month',  NULL, '源泉所得税・住民税（納期特例1月・7月）'),
  ('税金-消費税',     'end_of_month',  NULL, '消費税納付（四半期）'),
  ('税金-法人税',     'end_of_month',  NULL, '法人税等・その他税金'),
  ('借入返済-元金',   'end_of_month',  NULL, '借入金返済（元金）'),
  ('借入返済-利息',   'end_of_month',  NULL, '支払利息'),
  ('売上-ランニング', 'fixed_day',     27, '売掛金入金（末締翌月末が多いが目安として27日頃に計上）'),
  ('売上-スポット',   'fixed_day',     27, 'スポット売上入金（不定期）'),
  ('売上-新規',       'fixed_day',     27, '新規顧客ランニング売上入金'),
  ('助成金',         'fixed_day',     27, '助成金・その他入金');

-- 日次キャッシュ推移の手動上書き/追加。自動生成分（contracts + category_pay_day_rulesから算出）は保存せず都度計算し、
-- ユーザーが手動で追加・上書き・非表示にした分だけここに永続化する（ハイブリッド方式）。
CREATE TABLE daily_manual_entries (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  event_date    TEXT NOT NULL,        -- 'YYYY-MM-DD'
  action        TEXT NOT NULL CHECK (action IN ('override','add','suppress')),
  overrides_key TEXT,                 -- 対象の自動生成イベントを指す決定的キー（override/suppress用。addではNULL）
  contract_id   INTEGER REFERENCES contracts(id) ON DELETE SET NULL,
  category      TEXT,
  label         TEXT NOT NULL,
  in_amount     INTEGER NOT NULL DEFAULT 0,
  out_amount    INTEGER NOT NULL DEFAULT 0,
  note          TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_daily_manual_entries_date ON daily_manual_entries(event_date);

-- 実績（予測との比較用）。契約マスタのcategoryと同じ粒度で月別に記録する。
CREATE TABLE monthly_actuals (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  year_month  TEXT NOT NULL,          -- 'YYYY-MM'
  category    TEXT NOT NULL,
  amount      INTEGER NOT NULL,       -- 符号あり（入金+ / 出金-）
  note        TEXT,
  recorded_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (year_month, category)
);
