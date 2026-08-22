import { withTransaction, type Db } from '../db/db';

export interface BudgetSnapshotEntry {
  category: string;
  amount: number;
}

export interface BudgetSnapshotAmount extends BudgetSnapshotEntry {
  yearMonth: string;
  fixedAt: string;
}

interface Row {
  id: number;
  year_month: string;
  category: string;
  amount: number;
  fixed_at: string;
}

function mapRow(row: Row): BudgetSnapshotAmount {
  return {
    yearMonth: row.year_month,
    category: row.category,
    amount: row.amount,
    fixedAt: row.fixed_at,
  };
}

/** monthly_budget_snapshots（予実比較用に確定した予算のスナップショット）への問い合わせを一手に引き受けるリポジトリ。 */
export class BudgetSnapshotRepo {
  constructor(private readonly db: Db) {}

  listForMonth(yearMonth: string): BudgetSnapshotAmount[] {
    const rows = this.db
      .prepare('SELECT * FROM monthly_budget_snapshots WHERE year_month = ? ORDER BY category')
      .all(yearMonth) as unknown as Row[];
    return rows.map(mapRow);
  }

  /** 複数月分をまとめて取得する（多月予実比較の推移表示用）。 */
  listForMonths(months: string[]): BudgetSnapshotAmount[] {
    if (months.length === 0) return [];
    const placeholders = months.map(() => '?').join(',');
    const rows = this.db
      .prepare(`SELECT * FROM monthly_budget_snapshots WHERE year_month IN (${placeholders}) ORDER BY year_month, category`)
      .all(...months) as unknown as Row[];
    return rows.map(mapRow);
  }

  isFixed(yearMonth: string): boolean {
    const row = this.db
      .prepare('SELECT 1 FROM monthly_budget_snapshots WHERE year_month = ? LIMIT 1')
      .get(yearMonth);
    return row !== undefined;
  }

  /**
   * 指定した月の予算を確定（または再確定＝上書き）する。既存のスナップショットは全削除してから
   * 差し替える（カテゴリ構成が契約マスタの変更で増減していても整合させるため）。
   */
  replaceMonth(yearMonth: string, entries: BudgetSnapshotEntry[]): void {
    withTransaction(this.db, () => {
      this.db.prepare('DELETE FROM monthly_budget_snapshots WHERE year_month = ?').run(yearMonth);
      const insert = this.db.prepare(
        `INSERT INTO monthly_budget_snapshots (year_month, category, amount, fixed_at)
         VALUES (?, ?, ?, datetime('now'))`,
      );
      for (const item of entries) {
        insert.run(yearMonth, item.category, item.amount);
      }
    });
  }
}
