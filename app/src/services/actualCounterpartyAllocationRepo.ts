import type { Db } from '../db/db';

export type AllocationSource = 'freee' | 'manual';

export interface AllocationInput {
  yearMonth: string;
  counterparty: string;
  category: string;
  amount: number;
  source: AllocationSource;
  note: string | null;
}

export interface AllocationRecord extends AllocationInput {
  id: number;
  updatedAt: string;
}

interface Row {
  id: number;
  year_month: string;
  counterparty: string;
  category: string;
  amount: number;
  source: AllocationSource;
  note: string | null;
  updated_at: string;
}

function mapRow(row: Row): AllocationRecord {
  return {
    id: row.id,
    yearMonth: row.year_month,
    counterparty: row.counterparty,
    category: row.category,
    amount: row.amount,
    source: row.source,
    note: row.note,
    updatedAt: row.updated_at,
  };
}

/** actual_counterparty_allocations（実績の取引先別按分）への問い合わせを一手に引き受けるリポジトリ。 */
export class ActualCounterpartyAllocationRepo {
  constructor(private readonly db: Db) {}

  listForMonth(yearMonth: string): AllocationRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM actual_counterparty_allocations WHERE year_month = ? ORDER BY counterparty, category')
      .all(yearMonth) as unknown as Row[];
    return rows.map(mapRow);
  }

  /** 取引先の過去実績（提案ロジック用）を含め全件取得する。 */
  listAll(): AllocationRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM actual_counterparty_allocations ORDER BY year_month, counterparty, category')
      .all() as unknown as Row[];
    return rows.map(mapRow);
  }

  /** (year_month, counterparty, category, source) をキーに冪等upsertする。 */
  upsert(input: AllocationInput): void {
    this.db
      .prepare(
        `INSERT INTO actual_counterparty_allocations (year_month, counterparty, category, amount, source, note, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(year_month, counterparty, category, source) DO UPDATE SET
           amount = excluded.amount,
           note = excluded.note,
           updated_at = datetime('now')`,
      )
      .run(input.yearMonth, input.counterparty, input.category, input.amount, input.source, input.note);
  }

  /**
   * 指定した月・取引先・出所の既存行をすべて削除し、渡した内訳で置き換える
   * （レビュー画面での「保存」= その取引先・その月・その出所の按分を丸ごと差し替える、という操作）。
   */
  replaceForCounterpartyMonth(
    yearMonth: string,
    counterparty: string,
    source: AllocationSource,
    entries: { category: string; amount: number; note: string | null }[],
  ): void {
    this.db
      .prepare('DELETE FROM actual_counterparty_allocations WHERE year_month = ? AND counterparty = ? AND source = ?')
      .run(yearMonth, counterparty, source);
    for (const e of entries) {
      this.upsert({ yearMonth, counterparty, category: e.category, amount: e.amount, source, note: e.note });
    }
  }

  /** freee再取込み時、この(月,取引先)に既にfreee由来の按分が1件でもあれば「レビュー済み」とみなしスキップする判定用。 */
  hasFreeeAllocation(yearMonth: string, counterparty: string): boolean {
    const row = this.db
      .prepare(
        "SELECT 1 FROM actual_counterparty_allocations WHERE year_month = ? AND counterparty = ? AND source = 'freee' LIMIT 1",
      )
      .get(yearMonth, counterparty);
    return !!row;
  }

  delete(id: number): boolean {
    const result = this.db.prepare('DELETE FROM actual_counterparty_allocations WHERE id = ?').run(id);
    return result.changes > 0;
  }
}
