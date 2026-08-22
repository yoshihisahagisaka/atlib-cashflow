import { describe, expect, it } from 'vitest';
import { computeStracSummary, type CostType } from '../src/domain/stracAnalysis';
import type { CategoryMonthlyTotals } from '../src/domain/cashflowContract';

describe('computeStracSummary', () => {
  const baseCostTypeMap: Record<string, CostType> = { 外注: 'variable' };

  it('splits revenue/costs into 変動費・固定費 and computes marginal profit / operating profit', () => {
    const categoryTotals: CategoryMonthlyTotals = {
      '売上-ランニング': { '2026-08': 10_000_000 },
      '売上-スポット': { '2026-08': 2_000_000 },
      助成金: { '2026-08': 500_000 },
      外注: { '2026-08': -4_000_000 },
      給与: { '2026-08': -5_000_000 },
    };

    const result = computeStracSummary(categoryTotals, ['2026-08'], baseCostTypeMap);

    expect(result.revenue).toBe(12_000_000); // 助成金は含めない
    expect(result.excludedGrant).toBe(500_000);
    expect(result.variableCost).toBe(4_000_000); // 外注
    expect(result.fixedCost).toBe(5_000_000); // 給与（未分類の他科目は0円）
    expect(result.marginalProfit).toBe(8_000_000); // 12,000,000 - 4,000,000
    expect(result.marginalProfitRatio).toBeCloseTo(8_000_000 / 12_000_000);
    expect(result.operatingProfit).toBe(3_000_000); // 8,000,000 - 5,000,000
    expect(result.breakEvenRevenue).toBeCloseTo(5_000_000 / (8_000_000 / 12_000_000));
  });

  it('defaults unclassified categories to fixed cost', () => {
    const categoryTotals: CategoryMonthlyTotals = {
      '売上-ランニング': { '2026-08': 1_000_000 },
      社会保険料: { '2026-08': -100_000 },
    };

    const result = computeStracSummary(categoryTotals, ['2026-08'], {});

    const line = result.lines.find((l) => l.category === '社会保険料');
    expect(line?.costType).toBe('fixed');
    expect(result.variableCost).toBe(0);
    expect(result.fixedCost).toBe(100_000);
  });

  it('returns null breakEvenRevenue when marginal profit ratio is not positive', () => {
    const categoryTotals: CategoryMonthlyTotals = {
      外注: { '2026-08': -1_000_000 }, // 売上高0円で変動費だけ発生 → 限界利益率<=0
    };

    const result = computeStracSummary(categoryTotals, ['2026-08'], baseCostTypeMap);

    expect(result.revenue).toBe(0);
    expect(result.marginalProfitRatio).toBe(0);
    expect(result.breakEvenRevenue).toBeNull();
  });

  it('sums across multiple months and builds a per-month breakdown', () => {
    const categoryTotals: CategoryMonthlyTotals = {
      '売上-ランニング': { '2026-08': 1_000_000, '2026-09': 2_000_000 },
      外注: { '2026-08': -400_000, '2026-09': -800_000 },
      給与: { '2026-08': -300_000, '2026-09': -300_000 },
    };

    const result = computeStracSummary(categoryTotals, ['2026-08', '2026-09'], baseCostTypeMap);

    expect(result.revenue).toBe(3_000_000);
    expect(result.variableCost).toBe(1_200_000);
    expect(result.fixedCost).toBe(600_000);
    expect(result.monthlyBreakdown).toEqual([
      {
        yearMonth: '2026-08',
        revenue: 1_000_000,
        variableCost: 400_000,
        fixedCost: 300_000,
        marginalProfit: 600_000,
        operatingProfit: 300_000,
      },
      {
        yearMonth: '2026-09',
        revenue: 2_000_000,
        variableCost: 800_000,
        fixedCost: 300_000,
        marginalProfit: 1_200_000,
        operatingProfit: 900_000,
      },
    ]);
  });
});
