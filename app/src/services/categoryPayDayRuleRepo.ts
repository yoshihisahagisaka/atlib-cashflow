import type { Db } from '../db/db';
import type { CategoryPayDayRule, PayDayRuleType } from '../domain/dailyCashEvents';

interface Row {
  category: string;
  day_rule_type: PayDayRuleType;
  day_of_month: number | null;
  note: string | null;
}

function mapRow(row: Row): CategoryPayDayRule & { note: string | null } {
  return {
    category: row.category,
    dayRuleType: row.day_rule_type,
    dayOfMonth: row.day_of_month,
    note: row.note,
  };
}

/** category_pay_day_rules（日次自動生成用の引落/入金日ルール）への問い合わせを一手に引き受けるリポジトリ。 */
export class CategoryPayDayRuleRepo {
  constructor(private readonly db: Db) {}

  list(): (CategoryPayDayRule & { note: string | null })[] {
    const rows = this.db
      .prepare('SELECT * FROM category_pay_day_rules ORDER BY category')
      .all() as unknown as Row[];
    return rows.map(mapRow);
  }

  /** 存在しないcategoryの場合はfalseを返す（呼び出し側で404にする）。新規カテゴリの追加はupsertを使う。 */
  upsert(input: { category: string; dayRuleType: PayDayRuleType; dayOfMonth: number | null; note: string | null }): void {
    this.db
      .prepare(
        `INSERT INTO category_pay_day_rules (category, day_rule_type, day_of_month, note)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(category) DO UPDATE SET
           day_rule_type = excluded.day_rule_type,
           day_of_month = excluded.day_of_month,
           note = excluded.note`,
      )
      .run(input.category, input.dayRuleType, input.dayOfMonth, input.note);
  }

  delete(category: string): boolean {
    const result = this.db.prepare('DELETE FROM category_pay_day_rules WHERE category = ?').run(category);
    return result.changes > 0;
  }
}
