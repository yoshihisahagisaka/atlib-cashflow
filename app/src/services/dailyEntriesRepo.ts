import type { Db } from '../db/db';
import type { ManualEntry } from '../domain/dailyCashEvents';

export interface DailyManualEntryInput {
  eventDate: string; // 'YYYY-MM-DD'
  action: 'override' | 'add' | 'suppress';
  overridesKey: string | null;
  contractId: number | null;
  category: string | null;
  label: string;
  inAmount: number;
  outAmount: number;
  note: string | null;
}

interface Row {
  id: number;
  event_date: string;
  action: 'override' | 'add' | 'suppress';
  overrides_key: string | null;
  contract_id: number | null;
  category: string | null;
  label: string;
  in_amount: number;
  out_amount: number;
  note: string | null;
}

function mapRow(row: Row): ManualEntry {
  return {
    id: row.id,
    eventDate: row.event_date,
    action: row.action,
    overridesKey: row.overrides_key,
    category: row.category,
    label: row.label,
    inAmount: row.in_amount,
    outAmount: row.out_amount,
    note: row.note,
  };
}

/** daily_manual_entries（日次キャッシュ推移の手動上書き/追加/抑制）への問い合わせを一手に引き受けるリポジトリ。 */
export class DailyEntriesRepo {
  constructor(private readonly db: Db) {}

  /** 'YYYY-MM' 月の範囲に含まれる手動エントリを返す。 */
  listForMonth(yearMonth: string): ManualEntry[] {
    const rows = this.db
      .prepare(`SELECT * FROM daily_manual_entries WHERE event_date LIKE ? ORDER BY event_date`)
      .all(`${yearMonth}-%`) as unknown as Row[];
    return rows.map(mapRow);
  }

  create(input: DailyManualEntryInput): number {
    const result = this.db
      .prepare(
        `INSERT INTO daily_manual_entries
           (event_date, action, overrides_key, contract_id, category, label, in_amount, out_amount, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.eventDate,
        input.action,
        input.overridesKey,
        input.contractId,
        input.category,
        input.label,
        input.inAmount,
        input.outAmount,
        input.note,
      );
    return Number(result.lastInsertRowid);
  }

  delete(id: number): boolean {
    const result = this.db.prepare('DELETE FROM daily_manual_entries WHERE id = ?').run(id);
    return result.changes > 0;
  }
}
