import type { Db } from '../db/db';

export interface FreeeCategoryMapping {
  freeeCategory: string;
  internalCategory: string | null;
  updatedAt: string;
}

interface Row {
  freee_category: string;
  internal_category: string | null;
  updated_at: string;
}

function mapRow(row: Row): FreeeCategoryMapping {
  return { freeeCategory: row.freee_category, internalCategory: row.internal_category, updatedAt: row.updated_at };
}

/** freee_category_mappings（freee勘定科目 -> 中分類の対応表）への問い合わせを一手に引き受けるリポジトリ。 */
export class FreeeCategoryMappingRepo {
  constructor(private readonly db: Db) {}

  list(): FreeeCategoryMapping[] {
    const rows = this.db
      .prepare('SELECT * FROM freee_category_mappings ORDER BY freee_category')
      .all() as unknown as Row[];
    return rows.map(mapRow);
  }

  /** 未知のfreee勘定科目を「未マッピング」として登録する（既存なら何もしない）。 */
  registerIfMissing(freeeCategory: string): void {
    this.db
      .prepare('INSERT INTO freee_category_mappings (freee_category, internal_category) VALUES (?, NULL) ON CONFLICT(freee_category) DO NOTHING')
      .run(freeeCategory);
  }

  setMapping(freeeCategory: string, internalCategory: string | null): void {
    this.db
      .prepare(
        `INSERT INTO freee_category_mappings (freee_category, internal_category, updated_at)
         VALUES (?, ?, datetime('now'))
         ON CONFLICT(freee_category) DO UPDATE SET
           internal_category = excluded.internal_category,
           updated_at = datetime('now')`,
      )
      .run(freeeCategory, internalCategory);
  }
}
