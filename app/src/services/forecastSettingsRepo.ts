import type { Db } from '../db/db';

export interface ForecastSettings {
  startMonth: string; // 'YYYY-MM'
  windowMonths: number;
  openingBalance: number;
  openingBalanceAsOf: string; // 'YYYY-MM'
  updatedAt: string;
}

interface Row {
  start_month: string;
  window_months: number;
  opening_balance: number;
  opening_balance_as_of: string;
  updated_at: string;
}

function mapRow(row: Row): ForecastSettings {
  return {
    startMonth: row.start_month,
    windowMonths: row.window_months,
    openingBalance: row.opening_balance,
    openingBalanceAsOf: row.opening_balance_as_of,
    updatedAt: row.updated_at,
  };
}

/** forecast_settings（単一行）への問い合わせを一手に引き受けるリポジトリ。 */
export class ForecastSettingsRepo {
  constructor(private readonly db: Db) {}

  get(): ForecastSettings | null {
    const row = this.db.prepare('SELECT * FROM forecast_settings WHERE id = 1').get() as Row | undefined;
    return row ? mapRow(row) : null;
  }

  upsert(input: {
    startMonth: string;
    windowMonths: number;
    openingBalance: number;
    openingBalanceAsOf: string;
  }): void {
    this.db
      .prepare(
        `INSERT INTO forecast_settings (id, start_month, window_months, opening_balance, opening_balance_as_of, updated_at)
         VALUES (1, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(id) DO UPDATE SET
           start_month = excluded.start_month,
           window_months = excluded.window_months,
           opening_balance = excluded.opening_balance,
           opening_balance_as_of = excluded.opening_balance_as_of,
           updated_at = datetime('now')`,
      )
      .run(input.startMonth, input.windowMonths, input.openingBalance, input.openingBalanceAsOf);
  }
}
