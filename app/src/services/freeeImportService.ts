import { parseFreeeAccountSection } from '../domain/freeeImport';
import {
  looksLikeFreeeTransactionCsv,
  parseFreeeTransactionRows,
  toMonthlyAmounts,
  type FreeeTransactionRow,
} from '../domain/freeeTransactionImport';
import { COUNTERPARTY_SENSITIVE_FREEE_CATEGORIES, suggestCategoryForCounterparty } from '../domain/counterpartyAllocation';
import type { FreeeCategoryMappingRepo } from './freeeCategoryMappingRepo';
import type { ActualsRepo } from './actualsRepo';
import type { ActualCounterpartyAllocationRepo } from './actualCounterpartyAllocationRepo';
import type { ContractRepo } from './contractRepo';
import { recomputeAllocatedActuals } from './recomputeAllocatedActuals';

export interface FreeeImportSummary {
  importedCount: number; // 実際にmonthly_actualsへ書き込んだ(category, month)の件数
  importedByCategory: { category: string; months: number; total: number }[];
  unmappedCategories: { freeeCategory: string; total: number }[]; // マッピング未設定でスキップした分
  pendingAllocations: { yearMonth: string; counterparty: string; amount: number; suggestedCategory: string }[]; // 取引先別按分レビューが必要な分（新規のみ）
}

/**
 * freeeのCSV（Shift-JIS）を取り込み、マッピング済みの中分類についてmonthly_actualsへ
 * upsertする。先頭行から「損益レポート」形式と「取引」一覧形式を自動判定する。
 * 未マッピングのfreee勘定科目は自動登録（internal_category=NULL）した上で
 * サマリーの unmappedCategories として返す（金額は書き込まない = 誤分類を避ける）。
 * 同じ中分類に複数のfreee勘定科目がマップされている場合は合算する。
 *
 * 「売上高」「外注費」等（COUNTERPARTY_SENSITIVE_FREEE_CATEGORIES）は、勘定科目だけでは
 * 中分類が一意に決まらない（同じ取引先でも継続契約とスポット案件が混在しうる）ため、
 * 直接monthly_actualsへは書かず、取引先ごとに集計してactual_counterparty_allocationsへ
 * 保存する（「取引」一覧CSVでのみ可能。取引先情報が無い「損益レポート」形式では従来通り
 * 直接書き込む）。この按分は取引先ごとに1回レビューすれば、次回以降の再取込みでは
 * 既存の按分を上書きしない（人が確認済みの分類を自動再取込みで壊さないため）。
 */
export function importFreeeCsv(
  csvBuffer: Buffer,
  mappingRepo: FreeeCategoryMappingRepo,
  actualsRepo: ActualsRepo,
  allocationRepo: ActualCounterpartyAllocationRepo,
  contractRepo: ContractRepo,
): FreeeImportSummary {
  const text = new TextDecoder('shift-jis').decode(csvBuffer);
  const firstLine = text.slice(0, text.search(/\r?\n/) === -1 ? undefined : text.search(/\r?\n/));
  const isTransactionFormat = looksLikeFreeeTransactionCsv(firstLine);
  const transactionRows: FreeeTransactionRow[] = isTransactionFormat ? parseFreeeTransactionRows(text) : [];
  const rows = isTransactionFormat ? toMonthlyAmounts(transactionRows) : parseFreeeAccountSection(text);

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
    if (isTransactionFormat && COUNTERPARTY_SENSITIVE_FREEE_CATEGORIES.includes(row.freeeCategory)) {
      continue; // 取引先別按分（下記）で扱うため、ここでは直接書き込まない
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

  const pendingAllocations: FreeeImportSummary['pendingAllocations'] = [];
  if (isTransactionFormat) {
    // key = `${yearMonth}|${counterparty}` -> { amount, freeeCategory }（対象科目は1取引先1科目である前提）
    const counterpartyTotals = new Map<string, { amount: number; freeeCategory: string }>();
    for (const row of transactionRows) {
      if (!COUNTERPARTY_SENSITIVE_FREEE_CATEGORIES.includes(row.freeeCategory)) continue;
      if (!mappingByFreeeCategory.get(row.freeeCategory)) continue; // 未マッピングはunmappedTotals側で既に集計済み
      const counterparty = row.counterparty || '（取引先不明）';
      const key = `${row.yearMonth}|${counterparty}`;
      const cur = counterpartyTotals.get(key) ?? { amount: 0, freeeCategory: row.freeeCategory };
      cur.amount += row.amount;
      counterpartyTotals.set(key, cur);
    }

    if (counterpartyTotals.size > 0) {
      const contracts = contractRepo.list();
      const priorAllocations = allocationRepo.listAll();
      const touchedMonths = new Set<string>();

      for (const [key, { amount, freeeCategory }] of counterpartyTotals) {
        const sep = key.indexOf('|');
        const yearMonth = key.slice(0, sep);
        const counterparty = key.slice(sep + 1);
        touchedMonths.add(yearMonth);

        // 既にこの(月,取引先)をレビュー済み（freee由来の按分が存在）なら、人の判断を尊重して上書きしない。
        if (allocationRepo.hasFreeeAllocation(yearMonth, counterparty)) continue;

        const suggested =
          suggestCategoryForCounterparty(counterparty, priorAllocations, contracts) ??
          mappingByFreeeCategory.get(freeeCategory)!;
        allocationRepo.replaceForCounterpartyMonth(yearMonth, counterparty, 'freee', [
          { category: suggested, amount, note: 'freee CSVインポート（自動提案・要確認）' },
        ]);
        pendingAllocations.push({ yearMonth, counterparty, amount, suggestedCategory: suggested });
      }

      for (const yearMonth of touchedMonths) {
        recomputeAllocatedActuals(actualsRepo, allocationRepo, yearMonth);
      }
    }
  }

  return {
    importedCount: aggregated.size,
    importedByCategory: [...importedByCategory.entries()].map(([category, v]) => ({ category, ...v })),
    unmappedCategories: [...unmappedTotals.entries()].map(([freeeCategory, total]) => ({ freeeCategory, total })),
    pendingAllocations,
  };
}
