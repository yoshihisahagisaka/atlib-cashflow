import { ALLOCATION_MANAGED_CATEGORIES } from '../domain/counterpartyAllocation';
import type { ActualCounterpartyAllocationRepo } from './actualCounterpartyAllocationRepo';
import type { ActualsRepo } from './actualsRepo';

/**
 * 取引先別按分（actual_counterparty_allocations）が変更された後、対象月のmonthly_actualsを
 * 按分の合計値で再計算する。按分管理対象カテゴリ（ALLOCATION_MANAGED_CATEGORIES）はfreee勘定科目
 * だけでは中分類が一意に決まらないため、この按分テーブルが唯一の情報源になる
 * （freee CSVインポート・按分レビュー画面の保存、どちらの後でも呼ぶ）。
 */
export function recomputeAllocatedActuals(
  actualsRepo: ActualsRepo,
  allocationRepo: ActualCounterpartyAllocationRepo,
  yearMonth: string,
): void {
  const rows = allocationRepo.listForMonth(yearMonth);
  for (const category of ALLOCATION_MANAGED_CATEGORIES) {
    const matching = rows.filter((r) => r.category === category);
    if (matching.length === 0) {
      actualsRepo.delete(yearMonth, category);
      continue;
    }
    const amount = matching.reduce((acc, r) => acc + r.amount, 0);
    actualsRepo.upsert({ yearMonth, category, amount, note: '取引先別按分の自動集計' });
  }
}
