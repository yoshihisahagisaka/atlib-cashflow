import {
  EXPENSE_CATEGORY_ROWS,
  INCOME_CATEGORY_GROUPS,
  type CategoryMonthlyTotals,
} from './cashflowContract';
import type { YearMonth } from '../lib/monthUtils';

export type CostType = 'variable' | 'fixed';

function categoryAmount(totals: CategoryMonthlyTotals, category: string, month: YearMonth): number {
  return totals[category]?.[month] ?? 0;
}

function sumCategoryOverMonths(totals: CategoryMonthlyTotals, category: string, months: YearMonth[]): number {
  return months.reduce((acc, m) => acc + categoryAmount(totals, category, m), 0);
}

export interface StracCategoryLine {
  category: string;
  label: string;
  amount: number; // 絶対値（円）
  costType: CostType;
}

export interface StracMonthlyBreakdown {
  yearMonth: YearMonth;
  revenue: number;
  variableCost: number;
  fixedCost: number;
  marginalProfit: number;
  operatingProfit: number;
}

export interface StracSummary {
  revenue: number; // 売上-ランニング + 売上-新規 + 売上-スポット（助成金は含めない）
  excludedGrant: number; // 参考値: 助成金
  lines: StracCategoryLine[]; // EXPENSE_CATEGORY_ROWSの科目ごとの内訳（変動費/固定費分類つき）
  variableCost: number;
  fixedCost: number;
  marginalProfit: number; // 限界利益 = 売上高 - 変動費
  marginalProfitRatio: number; // 限界利益率（売上高=0のときは0）
  operatingProfit: number; // 経常利益 = 限界利益 - 固定費
  breakEvenRevenue: number | null; // 損益分岐点売上高 = 固定費 / 限界利益率（限界利益率<=0のときはnull）
  monthlyBreakdown: StracMonthlyBreakdown[];
}

/**
 * 契約マスタ予測＋実績のマージ済み科目別月次合計（cashflowContract.computeCategoryTotals /
 * mergeActualsIntoTotalsの出力）から、指定期間のSTRAC図用サマリを計算する。
 * costTypeMapに未登録のEXPENSE_CATEGORY_ROWS科目は固定費として扱う（デフォルトfixed）。
 */
export function computeStracSummary(
  categoryTotals: CategoryMonthlyTotals,
  months: YearMonth[],
  costTypeMap: Record<string, CostType>,
): StracSummary {
  const revenueCategories = [...INCOME_CATEGORY_GROUPS.running, ...INCOME_CATEGORY_GROUPS.spot];
  const revenue = revenueCategories.reduce((acc, c) => acc + sumCategoryOverMonths(categoryTotals, c, months), 0);
  const excludedGrant = INCOME_CATEGORY_GROUPS.grant.reduce(
    (acc, c) => acc + sumCategoryOverMonths(categoryTotals, c, months),
    0,
  );

  const lines: StracCategoryLine[] = EXPENSE_CATEGORY_ROWS.map((row) => {
    const rawTotal = row.categories.reduce((acc, c) => acc + sumCategoryOverMonths(categoryTotals, c, months), 0);
    const costType = costTypeMap[row.categories[0]!] ?? 'fixed';
    return { category: row.categories[0]!, label: row.label, amount: Math.abs(rawTotal), costType };
  });

  const variableCost = lines.filter((l) => l.costType === 'variable').reduce((acc, l) => acc + l.amount, 0);
  const fixedCost = lines.filter((l) => l.costType === 'fixed').reduce((acc, l) => acc + l.amount, 0);
  const marginalProfit = revenue - variableCost;
  const marginalProfitRatio = revenue > 0 ? marginalProfit / revenue : 0;
  const operatingProfit = marginalProfit - fixedCost;
  const breakEvenRevenue = marginalProfitRatio > 0 ? fixedCost / marginalProfitRatio : null;

  const monthlyBreakdown: StracMonthlyBreakdown[] = months.map((month) => {
    const monthRevenue = revenueCategories.reduce((acc, c) => acc + categoryAmount(categoryTotals, c, month), 0);
    let monthVariable = 0;
    let monthFixed = 0;
    for (const row of EXPENSE_CATEGORY_ROWS) {
      const amount = Math.abs(row.categories.reduce((acc, c) => acc + categoryAmount(categoryTotals, c, month), 0));
      const costType = costTypeMap[row.categories[0]!] ?? 'fixed';
      if (costType === 'variable') monthVariable += amount;
      else monthFixed += amount;
    }
    const monthMarginalProfit = monthRevenue - monthVariable;
    return {
      yearMonth: month,
      revenue: monthRevenue,
      variableCost: monthVariable,
      fixedCost: monthFixed,
      marginalProfit: monthMarginalProfit,
      operatingProfit: monthMarginalProfit - monthFixed,
    };
  });

  return {
    revenue,
    excludedGrant,
    lines,
    variableCost,
    fixedCost,
    marginalProfit,
    marginalProfitRatio,
    operatingProfit,
    breakEvenRevenue,
    monthlyBreakdown,
  };
}
