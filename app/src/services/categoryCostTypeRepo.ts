import type { Db } from '../db/db';
import type { CostType } from '../domain/stracAnalysis';

interface Row {
  category: string;
  cost_type: CostType;
}

export interface CategoryCostType {
  category: string;
  costType: CostType;
}

function mapRow(row: Row): CategoryCostType {
  return { category: row.category, costType: row.cost_type };
}

/** strac_category_cost_types（STRAC図の変動費/固定費分類）への問い合わせを一手に引き受けるリポジトリ。 */
export class CategoryCostTypeRepo {
  constructor(private readonly db: Db) {}

  list(): CategoryCostType[] {
    const rows = this.db
      .prepare('SELECT * FROM strac_category_cost_types ORDER BY category')
      .all() as unknown as Row[];
    return rows.map(mapRow);
  }

  upsert(input: { category: string; costType: CostType }): void {
    this.db
      .prepare(
        `INSERT INTO strac_category_cost_types (category, cost_type, updated_at)
         VALUES (?, ?, datetime('now'))
         ON CONFLICT(category) DO UPDATE SET
           cost_type = excluded.cost_type,
           updated_at = datetime('now')`,
      )
      .run(input.category, input.costType);
  }
}
