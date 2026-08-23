import { describe, expect, it } from 'vitest';
import { computeRunningBalance, computeVariance, resolveForecastTotals } from '../src/domain/varianceAnalysis';
import type { CategoryMonthlyTotals, Contract } from '../src/domain/cashflowContract';

function makeContract(overrides: Partial<Contract>): Contract {
  return {
    id: 1,
    majorCategory: '入金',
    category: 'test',
    counterparty: 'test',
    amount: 100_000,
    frequency: '月次',
    startMonth: '2026-08',
    endMonth: null,
    status: '稼働中',
    ...overrides,
  };
}

describe('computeVariance', () => {
  it('includes categories that have actuals but no matching forecast contracts', () => {
    // 契約マスタが空（categoryTotalsが空オブジェクト）でも、freee取込み等で実績だけ
    // 先に入っているケースをカバーする（本番で発生した実際のバグの再現テスト）。
    const emptyCategoryTotals: CategoryMonthlyTotals = {};
    const actuals = [{ yearMonth: '2026-03', category: '外注', amount: -22450873 }];

    const result = computeVariance(emptyCategoryTotals, actuals, ['2026-03']);

    expect(result).toEqual([
      {
        category: '外注',
        yearMonth: '2026-03',
        forecastAmount: 0,
        actualAmount: -22450873,
        variance: -22450873,
        variancePct: null, // forecastAmount=0のため0除算回避でnull
      },
    ]);
  });

  it('still includes forecast-only categories with no actual recorded (actualAmount stays null)', () => {
    const categoryTotals: CategoryMonthlyTotals = { 給与: { '2026-08': -6000000 } };
    const result = computeVariance(categoryTotals, [], ['2026-08']);

    expect(result).toEqual([
      { category: '給与', yearMonth: '2026-08', forecastAmount: -6000000, actualAmount: null, variance: null, variancePct: null },
    ]);
  });

  it('merges forecast and actual for the same category without duplication', () => {
    const categoryTotals: CategoryMonthlyTotals = { 外注: { '2026-08': -4310000 } };
    const actuals = [{ yearMonth: '2026-08', category: '外注', amount: -4500000 }];

    const result = computeVariance(categoryTotals, actuals, ['2026-08']);

    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({
      category: '外注',
      yearMonth: '2026-08',
      forecastAmount: -4310000,
      actualAmount: -4500000,
      variance: -190000,
      variancePct: -190000 / 4310000,
    });
  });
});

describe('resolveForecastTotals', () => {
  it('uses live contract-derived totals for months with no snapshot', () => {
    const contracts = [makeContract({ category: '給与', majorCategory: '出金', amount: 500_000 })];
    const { totals, fixedMonths } = resolveForecastTotals(contracts, [], ['2026-08']);

    expect(fixedMonths.size).toBe(0);
    expect(totals['給与']?.['2026-08']).toBe(-500_000);
  });

  it('uses the fixed snapshot value for a month even if the live contract total has since changed', () => {
    // 確定後に契約マスタの金額が改定されたケース（ライブ計算だと-800,000になるが、
    // 確定済みの月は改定前の-500,000のまま変わらないことを検証する）。
    const contracts = [makeContract({ category: '給与', majorCategory: '出金', amount: 800_000 })];
    const snapshots = [{ yearMonth: '2026-08', category: '給与', amount: -500_000 }];

    const { totals, fixedMonths } = resolveForecastTotals(contracts, snapshots, ['2026-08']);

    expect(fixedMonths.has('2026-08')).toBe(true);
    expect(totals['給与']?.['2026-08']).toBe(-500_000);
  });

  it('mixes fixed and live months independently', () => {
    const contracts = [makeContract({ category: '給与', majorCategory: '出金', amount: 800_000 })];
    const snapshots = [{ yearMonth: '2026-08', category: '給与', amount: -500_000 }];

    const { totals, fixedMonths } = resolveForecastTotals(contracts, snapshots, ['2026-08', '2026-09']);

    expect(fixedMonths).toEqual(new Set(['2026-08']));
    expect(totals['給与']?.['2026-08']).toBe(-500_000); // 確定済み: スナップショット値
    expect(totals['給与']?.['2026-09']).toBe(-800_000); // 未確定: ライブ計算値
  });
});

describe('computeRunningBalance', () => {
  it('returns [] when forecast settings are not configured', () => {
    const result = computeRunningBalance([], [], [], ['2026-01'], null);
    expect(result).toEqual([]);
  });

  it('rolls backward from the anchor month when trendMonths precede it (実績・予実比較の推移表が起点より過去の月を含むケース)', () => {
    const actuals = [
      { yearMonth: '2026-02', category: 'A', amount: 100 },
      { yearMonth: '2026-03', category: 'A', amount: 50 },
    ];
    const settings = { openingBalance: 1000, openingBalanceAsOf: '2026-03' };

    const result = computeRunningBalance([], [], actuals, ['2026-01', '2026-02', '2026-03'], settings);

    expect(result).toEqual([
      { yearMonth: '2026-01', balance: 850 }, // 950 - 100（2月分の実績を差し引いて遡る）
      { yearMonth: '2026-02', balance: 950 }, // 1000 - 50（3月分の実績を差し引いて遡る）
      { yearMonth: '2026-03', balance: 1000 }, // アンカー月そのもの
    ]);
  });

  it('rolls forward from the anchor month when trendMonths follow it', () => {
    const actuals = [{ yearMonth: '2026-02', category: 'A', amount: -30 }];
    const settings = { openingBalance: 500, openingBalanceAsOf: '2026-01' };

    const result = computeRunningBalance([], [], actuals, ['2026-02', '2026-03'], settings);

    expect(result).toEqual([
      { yearMonth: '2026-02', balance: 470 }, // 500 + (-30)
      { yearMonth: '2026-03', balance: 470 }, // 実績・契約とも無いため増減なし
    ]);
  });
});
