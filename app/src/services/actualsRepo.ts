import type { Db } from '../db/db';

export interface MonthlyActualInput {
  yearMonth: string;
  category: string;
  amount: number;
  note: string | null;
}

export interface MonthlyActual extends MonthlyActualInput {
  id: number;
  recordedAt: string;
}

interface Row {
  id: number;
  year_month: string;
  category: string;
  amount: number;
  note: string | null;
  recorded_at: string;
}

function mapRow(row: Row): MonthlyActual {
  return {
    id: row.id,
    yearMonth: row.year_month,
    category: row.category,
    amount: row.amount,
    note: row.note,
    recordedAt: row.recorded_at,
  };
}

/** monthly_actuals（予測との比較用の実績値）への問い合わせを一手に引き受けるリポジトリ。 */
export class ActualsRepo {
  constructor(private readonly db: Db) {}

  listForMonth(yearMonth: string): MonthlyActual[] {
    const rows = this.db
      .prepare('SELECT * FROM monthly_actuals WHERE year_month = ? ORDER BY category')
      .all(yearMonth) as unknown as Row[];
    return rows.map(mapRow);
  }

  /** 複数月分をまとめて取得する（月次資金繰り表への実績ブレンド表示用）。 */
  listForMonths(months: string[]): MonthlyActual[] {
    if (months.length === 0) return [];
    const placeholders = months.map(() => '?').join(',');
    const rows = this.db
      .prepare(`SELECT * FROM monthly_actuals WHERE year_month IN (${placeholders}) ORDER BY year_month, category`)
      .all(...months) as unknown as Row[];
    return rows.map(mapRow);
  }

  /** 記録済みの全実績を月の昇順で取得する（実績推移ビュー用）。 */
  listAll(): MonthlyActual[] {
    const rows = this.db
      .prepare('SELECT * FROM monthly_actuals ORDER BY year_month, category')
      .all() as unknown as Row[];
    return rows.map(mapRow);
  }

  /** (yearMonth, category) をキーに冪等upsertする。 */
  upsert(input: MonthlyActualInput): void {
    this.db
      .prepare(
        `INSERT INTO monthly_actuals (year_month, category, amount, note, recorded_at)
         VALUES (?, ?, ?, ?, datetime('now'))
         ON CONFLICT(year_month, category) DO UPDATE SET
           amount = excluded.amount,
           note = excluded.note,
           recorded_at = datetime('now')`,
      )
      .run(input.yearMonth, input.category, input.amount, input.note);
  }

  delete(yearMonth: string, category: string): boolean {
    const result = this.db
      .prepare('DELETE FROM monthly_actuals WHERE year_month = ? AND category = ?')
      .run(yearMonth, category);
    return result.changes > 0;
  }
}
