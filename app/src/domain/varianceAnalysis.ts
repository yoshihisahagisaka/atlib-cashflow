import type { ActualAmount, CategoryMonthlyTotals, Contract } from './cashflowContract';
import { computeCategoryTotals } from './cashflowContract';
import type { YearMonth } from '../lib/monthUtils';

export type { ActualAmount };

export interface BudgetSnapshotAmount {
  yearMonth: YearMonth;
  category: string;
  amount: number;
}

/**
 * 予実比較の「予測」側を月ごとに解決する。確定済み（スナップショットが存在する）月はその
 * 固定値を使い、未確定の月は契約マスタから毎回ライブに再計算した値を使う。
 * 契約マスタは日々編集されうるため、確定していない月まで固定してしまうと「まだ調整中の
 * 予算」を誤ってベースラインにしてしまう一方、確定済みの月をライブ計算のままにすると
 * 過去の予実比較が契約マスタの後からの編集で静かに変わってしまう（ローリング予測の弊害）。
 */
export function resolveForecastTotals(
  contracts: Contract[],
  snapshots: BudgetSnapshotAmount[],
  months: YearMonth[],
): { totals: CategoryMonthlyTotals; fixedMonths: Set<YearMonth> } {
  const fixedMonths = new Set(snapshots.map((s) => s.yearMonth));
  const liveMonths = months.filter((m) => !fixedMonths.has(m));
  const liveTotals = computeCategoryTotals(contracts, liveMonths);

  const totals: CategoryMonthlyTotals = {};
  for (const s of snapshots) {
    (totals[s.category] ??= {})[s.yearMonth] = s.amount;
  }
  for (const category of Object.keys(liveTotals)) {
    const row = (totals[category] ??= {});
    for (const m of liveMonths) row[m] = liveTotals[category]?.[m] ?? 0;
  }
  return { totals, fixedMonths };
}

export interface CategoryVariance {
  category: string;
  yearMonth: YearMonth;
  forecastAmount: number;
  actualAmount: number | null; // null = 実績未入力
  variance: number | null; // actual - forecast
  variancePct: number | null; // forecastAmount=0のときはnull（0除算回避）
}

/**
 * 契約マスタから計算した予測（categoryTotals）と、手入力の実績（actuals）を
 * 同じ粒度（中分類×月）で突き合わせる。実績未入力のセルはvariance系をnullのまま返す
 * （0円実績と未入力を区別するため）。
 */
export function computeVariance(
  categoryTotals: CategoryMonthlyTotals,
  actuals: ActualAmount[],
  months: YearMonth[],
): CategoryVariance[] {
  const actualMap = new Map(actuals.map((a) => [`${a.yearMonth}:${a.category}`, a.amount]));
  // 対象カテゴリは予測側（契約マスタ由来）と実績側の和集合を取る。契約マスタが未登録/空でも
  // 実績だけは表示されるようにするため（例: 契約データ投入前でもfreee実績だけ先に取り込むケース）。
  const categories = [...new Set([...Object.keys(categoryTotals), ...actuals.map((a) => a.category)])].sort();

  const results: CategoryVariance[] = [];
  for (const category of categories) {
    for (const month of months) {
      const forecastAmount = categoryTotals[category]?.[month] ?? 0;
      const key = `${month}:${category}`;
      const actualAmount = actualMap.has(key) ? actualMap.get(key)! : null;
      const variance = actualAmount === null ? null : actualAmount - forecastAmount;
      const variancePct =
        actualAmount === null || forecastAmount === 0 ? null : variance! / Math.abs(forecastAmount);
      results.push({ category, yearMonth: month, forecastAmount, actualAmount, variance, variancePct });
    }
  }
  return results;
}
