-- 外注費も売上高と同様、同一取引先内でランニング契約とスポット案件が混在しうるため、
-- 「外注-ランニング」「外注-スポット」を中分類として新設する。
-- 既存の「外注」は削除しない（既存の契約・実績データをそのまま維持し、契約マスタ側で
-- 管理者が随時ランニング/スポットへ手動で再分類していく運用とするため）。
INSERT INTO category_pay_day_rules (category, day_rule_type, day_of_month, note) VALUES
  ('外注-ランニング', 'end_of_month', NULL, '外注エンジニア費（継続契約分）'),
  ('外注-スポット', 'end_of_month', NULL, '外注エンジニア費（単発案件分）');

-- STRAC分析（strac_category_cost_types）にも新カテゴリを登録する。既存の「外注」と同じく変動費扱い
-- （未登録のままだとstracAnalysis.tsのデフォルト'fixed'扱いになり、限界利益が誤って計算されてしまうため）。
INSERT INTO strac_category_cost_types (category, cost_type) VALUES
  ('外注-ランニング', 'variable'),
  ('外注-スポット', 'variable');
