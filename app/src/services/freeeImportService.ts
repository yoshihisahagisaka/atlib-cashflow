import { parseFreeeAccountSection } from '../domain/freeeImport';
import { looksLikeFreeeTransactionCsv, parseFreeeTransactionRows, toMonthlyAmounts } from '../domain/freeeTransactionImport';
import type { FreeeCategoryMappingRepo } from './freeeCategoryMappingRepo';
import type { ActualsRepo } from './actualsRepo';

export interface FreeeImportSummary {
  importedCount: number; // 実際にmonthly_actualsへ書き込んだ(category, month)の件数
  importedByCategory: { category: string; months: number; total: number }[];
  unmappedCategories: { freeeCategory: string; total: number }[]; // マッピング未設定でスキップした分
}

/**
 * freeeのCSV（Shift-JIS）を取り込み、マッピング済みの中分類についてmonthly_actualsへ
 * upsertする。先頭行から「損益レポート」形式と「取引」一覧形式を自動判定する。
 * 未マッピングのfreee勘定科目は自動登録（internal_category=NULL）した上で
 * サマリーの unmappedCategories として返す（金額は書き込まない = 誤分類を避ける）。
 * 同じ中分類に複数のfreee勘定科目がマップされている場合は合算する。
 */
export function importFreeeCsv(
  csvBuffer: Buffer,
  mappingRepo: FreeeCategoryMappingRepo,
  actualsRepo: ActualsRepo,
): FreeeImportSummary {
  const text = new TextDecoder('shift-jis').decode(csvBuffer);
  const firstLine = text.slice(0, text.search(/\r?\n/) === -1 ? undefined : text.search(/\r?\n/));
  const rows = looksLikeFreeeTransactionCsv(firstLine)
    ? toMonthlyAmounts(parseFreeeTransactionRows(text))
    : parseFreeeAccountSection(text);

  const knownCategories = new Set(mappingRepo.list().map((m) => m.freeeCategory));
  for (const row of rows) {
    if (!knownCategories.has(row.freeeCategory)) {
      mappingRepo.registerIfMissing(row.freeeCategory);
      knownCategories.add(row.freeeCategory);
    }
  }

  const mappingByFreeeCategory = new Map(mappingRepo.list().map((m) => [m.freeeCategory, m.internalCategory]));

  // key = `${yearMonth}|${internalCategory}`（yearMonthは常に7文字固定なので先頭'|'で安全に分割できる）
  const aggregated = new Map<string, number>();
  const unmappedTotals = new Map<string, number>();

  for (const row of rows) {
    const internalCategory = mappingByFreeeCategory.get(row.freeeCategory);
    if (!internalCategory) {
      unmappedTotals.set(row.freeeCategory, (unmappedTotals.get(row.freeeCategory) ?? 0) + row.amount);
      continue;
    }
    const key = `${row.yearMonth}|${internalCategory}`;
    aggregated.set(key, (aggregated.get(key) ?? 0) + row.amount);
  }

  const importedByCategory = new Map<string, { months: number; total: number }>();
  for (const [key, amount] of aggregated) {
    const sep = key.indexOf('|');
    const yearMonth = key.slice(0, sep);
    const category = key.slice(sep + 1);
    actualsRepo.upsert({ yearMonth, category, amount, note: 'freee CSVインポート' });
    const cur = importedByCategory.get(category) ?? { months: 0, total: 0 };
    cur.months += 1;
    cur.total += amount;
    importedByCategory.set(category, cur);
  }

  return {
    importedCount: aggregated.size,
    importedByCategory: [...importedByCategory.entries()].map(([category, v]) => ({ category, ...v })),
    unmappedCategories: [...unmappedTotals.entries()].map(([freeeCategory, total]) => ({ freeeCategory, total })),
  };
}
