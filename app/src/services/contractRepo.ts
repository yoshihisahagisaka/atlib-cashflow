import type { Db } from '../db/db';
import type { Contract, ContractStatus, Frequency, MajorCategory } from '../domain/cashflowContract';

export interface ContractInput {
  externalNo: string | null;
  majorCategory: MajorCategory;
  category: string;
  counterparty: string;
  amount: number;
  frequency: Frequency;
  payDayText: string | null;
  startMonth: string;
  endMonth: string | null;
  status: ContractStatus;
  note: string | null;
  sortOrder: number;
}

export interface ContractRecord extends Contract {
  externalNo: string | null;
  payDayText: string | null;
  note: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

interface Row {
  id: number;
  external_no: string | null;
  major_category: MajorCategory;
  category: string;
  counterparty: string;
  amount: number;
  frequency: Frequency;
  pay_day_text: string | null;
  start_month: string;
  end_month: string | null;
  status: ContractStatus;
  note: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

function mapRow(row: Row): ContractRecord {
  return {
    id: row.id,
    externalNo: row.external_no,
    majorCategory: row.major_category,
    category: row.category,
    counterparty: row.counterparty,
    amount: row.amount,
    frequency: row.frequency,
    payDayText: row.pay_day_text,
    startMonth: row.start_month,
    endMonth: row.end_month,
    status: row.status,
    note: row.note,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** 契約マスタ（contracts）への問い合わせを一手に引き受けるリポジトリ。node:sqliteの同期APIを使う。 */
export class ContractRepo {
  constructor(private readonly db: Db) {}

  list(opts: { category?: string; status?: ContractStatus } = {}): ContractRecord[] {
    const conditions: string[] = [];
    const params: string[] = [];
    if (opts.category) {
      conditions.push('category = ?');
      params.push(opts.category);
    }
    if (opts.status) {
      conditions.push('status = ?');
      params.push(opts.status);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = this.db
      .prepare(`SELECT * FROM contracts ${where} ORDER BY sort_order, id`)
      .all(...params) as unknown as Row[];
    return rows.map(mapRow);
  }

  findById(id: number): ContractRecord | null {
    const row = this.db.prepare('SELECT * FROM contracts WHERE id = ?').get(id) as Row | undefined;
    return row ? mapRow(row) : null;
  }

  listCategories(): string[] {
    const rows = this.db
      .prepare('SELECT DISTINCT category FROM contracts ORDER BY category')
      .all() as unknown as { category: string }[];
    return rows.map((r) => r.category);
  }

  create(input: ContractInput): number {
    const result = this.db
      .prepare(
        `INSERT INTO contracts
           (external_no, major_category, category, counterparty, amount, frequency, pay_day_text, start_month, end_month, status, note, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.externalNo,
        input.majorCategory,
        input.category,
        input.counterparty,
        input.amount,
        input.frequency,
        input.payDayText,
        input.startMonth,
        input.endMonth,
        input.status,
        input.note,
        input.sortOrder,
      );
    return Number(result.lastInsertRowid);
  }

  /** 存在しないidの場合はfalseを返す（呼び出し側で404にする）。 */
  update(id: number, input: ContractInput): boolean {
    const result = this.db
      .prepare(
        `UPDATE contracts SET
           external_no = ?, major_category = ?, category = ?, counterparty = ?, amount = ?,
           frequency = ?, pay_day_text = ?, start_month = ?, end_month = ?, status = ?, note = ?,
           sort_order = ?, updated_at = datetime('now')
         WHERE id = ?`,
      )
      .run(
        input.externalNo,
        input.majorCategory,
        input.category,
        input.counterparty,
        input.amount,
        input.frequency,
        input.payDayText,
        input.startMonth,
        input.endMonth,
        input.status,
        input.note,
        input.sortOrder,
        id,
      );
    return result.changes > 0;
  }

  delete(id: number): boolean {
    const result = this.db.prepare('DELETE FROM contracts WHERE id = ?').run(id);
    return result.changes > 0;
  }

  /**
   * Excel取込・再取込専用。external_noで冪等にupsertする
   * （scripts/importExcelMaster.tsを繰り返し実行しても安全にするため）。
   */
  upsertByExternalNo(input: ContractInput): { id: number; created: boolean } {
    const existing = input.externalNo
      ? (this.db.prepare('SELECT id FROM contracts WHERE external_no = ?').get(input.externalNo) as
          | { id: number }
          | undefined)
      : undefined;
    if (existing) {
      this.update(existing.id, input);
      return { id: existing.id, created: false };
    }
    const id = this.create(input);
    return { id, created: true };
  }
}
