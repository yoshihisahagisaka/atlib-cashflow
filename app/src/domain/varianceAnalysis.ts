import type { ActualAmount, CategoryMonthlyTotals, Contract } from './cashflowContract';
import { computeCategoryTotals, mergeActualsIntoTotals } from './cashflowContract';
import type { YearMonth } from '../lib/monthUtils';
import { addMonths, compareYearMonth } from '../lib/monthUtils';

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

export interface RunningBalancePoint {
  yearMonth: YearMonth;
  balance: number; // その月末時点の残高（＝翌月繰越額）。実績が記録されている科目は実績、それ以外は予測（確定済みならスナップショット）で算出。
}

/**
 * forecast_settings.opening_balance（openingBalanceAsOfの月末時点の残高）を起点に、
 * trendMonthsに含まれる各月の月末残高を前後にロールして再構成する。
 * 予測ウィンドウ（forecast.ts）は起点より未来方向にしか展開できないが、実績・予実比較の
 * 推移表は起点より過去の月（例: 契約開始前の実績）も含みうるため、双方向にロールする。
 */
export function computeRunningBalance(
  contracts: Contract[],
  snapshots: BudgetSnapshotAmount[],
  actuals: ActualAmount[],
  trendMonths: YearMonth[],
  settings: { openingBalance: number; openingBalanceAsOf: YearMonth } | null,
): RunningBalancePoint[] {
  if (!settings || trendMonths.length === 0) return [];
  const anchor = settings.openingBalanceAsOf;

  const rangeStart = compareYearMonth(trendMonths[0]!, anchor) < 0 ? trendMonths[0]! : addMonths(anchor, 1);
  const rangeEnd =
    compareYearMonth(trendMonths[trendMonths.length - 1]!, anchor) > 0
      ? trendMonths[trendMonths.length - 1]!
      : anchor;

  const fullRange: YearMonth[] = [];
  for (let m = rangeStart; compareYearMonth(m, rangeEnd) <= 0; m = addMonths(m, 1)) {
    fullRange.push(m);
  }

  const { totals: forecastTotals } = resolveForecastTotals(contracts, snapshots, fullRange);
  const { merged } = mergeActualsIntoTotals(forecastTotals, actuals);
  const netFlow = (month: YearMonth): number =>
    Object.keys(merged).reduce((acc, category) => acc + (merged[category]?.[month] ?? 0), 0);

  const balances = new Map<YearMonth, number>();
  balances.set(anchor, settings.openingBalance);

  for (let m = anchor; compareYearMonth(m, rangeEnd) < 0; ) {
    const next = addMonths(m, 1);
    balances.set(next, balances.get(m)! + netFlow(next));
    m = next;
  }
  for (let m = anchor; compareYearMonth(m, rangeStart) > 0; ) {
    const prev = addMonths(m, -1);
    balances.set(prev, balances.get(m)! - netFlow(m));
    m = prev;
  }

  return trendMonths.map((ym) => ({ yearMonth: ym, balance: balances.get(ym) ?? NaN }));
}
