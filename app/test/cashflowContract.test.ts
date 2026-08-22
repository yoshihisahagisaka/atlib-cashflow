import { describe, expect, it } from 'vitest';
import {
  computeMonthlyAmount,
  computeMonthlySummaries,
  judgeDailyDangerLevel,
  judgeMonthlyDangerLevel,
  type Contract,
} from '../src/domain/cashflowContract';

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

describe('computeMonthlyAmount', () => {
  it('停止 status always zeroes regardless of frequency/window', () => {
    const contract = makeContract({ status: '停止', frequency: '月次' });
    expect(computeMonthlyAmount(contract, '2026-08')).toBe(0);
    expect(computeMonthlyAmount(contract, '2026-12')).toBe(0);
  });

  it('予定 status does not affect computation (informational only)', () => {
    const contract = makeContract({ status: '予定', startMonth: '2026-08' });
    expect(computeMonthlyAmount(contract, '2026-08')).toBe(100_000);
  });

  it('終了予定 status does not affect computation beyond endMonth window', () => {
    const contract = makeContract({ status: '終了予定', startMonth: '2026-08', endMonth: '2026-10' });
    expect(computeMonthlyAmount(contract, '2026-10')).toBe(100_000);
    expect(computeMonthlyAmount(contract, '2026-11')).toBe(0); // endMonthを過ぎたので自然に0
  });

  it('出金 flips the sign', () => {
    const contract = makeContract({ majorCategory: '出金', amount: 50_000, startMonth: '2026-08' });
    expect(computeMonthlyAmount(contract, '2026-08')).toBe(-50_000);
  });

  describe('単発 frequency', () => {
    it('fires only in the exact start month', () => {
      const contract = makeContract({ frequency: '単発', startMonth: '2026-09' });
      expect(computeMonthlyAmount(contract, '2026-08')).toBe(0);
      expect(computeMonthlyAmount(contract, '2026-09')).toBe(100_000);
      expect(computeMonthlyAmount(contract, '2026-10')).toBe(0);
    });

    it('ignores endMonth entirely (matches original Excel formula)', () => {
      const contract = makeContract({ frequency: '単発', startMonth: '2026-09', endMonth: '2026-08' });
      // endMonth(8月) < startMonth(9月) という矛盾した設定でも、開始月と一致すれば発火する
      expect(computeMonthlyAmount(contract, '2026-09')).toBe(100_000);
    });
  });

  describe('年次 frequency', () => {
    it('fires in the same calendar month each year within the window', () => {
      const contract = makeContract({ frequency: '年次', startMonth: '2026-08' });
      expect(computeMonthlyAmount(contract, '2026-08')).toBe(100_000);
      expect(computeMonthlyAmount(contract, '2027-08')).toBe(100_000);
      expect(computeMonthlyAmount(contract, '2026-09')).toBe(0);
    });

    it('does not fire before startMonth even if the calendar month matches', () => {
      const contract = makeContract({ frequency: '年次', startMonth: '2026-08' });
      expect(computeMonthlyAmount(contract, '2025-08')).toBe(0);
    });

    it('respects endMonth', () => {
      const contract = makeContract({ frequency: '年次', startMonth: '2025-08', endMonth: '2026-07' });
      expect(computeMonthlyAmount(contract, '2026-08')).toBe(0);
    });
  });

  describe('四半期 frequency', () => {
    it('fires every 3 months aligned to startMonth phase', () => {
      const contract = makeContract({ frequency: '四半期', startMonth: '2026-09' });
      expect(computeMonthlyAmount(contract, '2026-08')).toBe(0); // 開始前
      expect(computeMonthlyAmount(contract, '2026-09')).toBe(100_000); // phase 0
      expect(computeMonthlyAmount(contract, '2026-10')).toBe(0);
      expect(computeMonthlyAmount(contract, '2026-11')).toBe(0);
      expect(computeMonthlyAmount(contract, '2026-12')).toBe(100_000); // phase 0 again (3ヶ月後)
    });

    it('phase alignment survives a year boundary', () => {
      const contract = makeContract({ frequency: '四半期', startMonth: '2026-10' });
      expect(computeMonthlyAmount(contract, '2027-01')).toBe(100_000);
      expect(computeMonthlyAmount(contract, '2027-02')).toBe(0);
    });
  });

  describe('月次 frequency (default)', () => {
    it('fires every month within the window', () => {
      const contract = makeContract({ frequency: '月次', startMonth: '2026-08', endMonth: '2026-10' });
      expect(computeMonthlyAmount(contract, '2026-07')).toBe(0);
      expect(computeMonthlyAmount(contract, '2026-08')).toBe(100_000);
      expect(computeMonthlyAmount(contract, '2026-10')).toBe(100_000);
      expect(computeMonthlyAmount(contract, '2026-11')).toBe(0);
    });
  });
});

describe('judgeMonthlyDangerLevel / judgeDailyDangerLevel', () => {
  it('monthly judgement has no explicit negative branch (falls into critical)', () => {
    expect(judgeMonthlyDangerLevel(-1)).toBe('critical');
    expect(judgeMonthlyDangerLevel(2_999_999)).toBe('critical');
    expect(judgeMonthlyDangerLevel(3_000_000)).toBe('danger');
    expect(judgeMonthlyDangerLevel(4_999_999)).toBe('danger');
    expect(judgeMonthlyDangerLevel(5_000_000)).toBe('caution');
    expect(judgeMonthlyDangerLevel(7_999_999)).toBe('caution');
    expect(judgeMonthlyDangerLevel(8_000_000)).toBe('safe');
  });

  it('daily judgement adds an explicit shortage branch below zero', () => {
    expect(judgeDailyDangerLevel(-1)).toBe('shortage');
    expect(judgeDailyDangerLevel(0)).toBe('critical');
  });
});

describe('computeMonthlySummaries — hand-verified against the original 資金繰り表_Ver2.xlsx (Aug 2026)', () => {
  // 元Excelの契約マスタ行1・7・18相当を模した最小データセットで、
  // 2026年8月の実際のExcel値（詳細はplanドキュメント参照）と一致することを確認する。
  const contracts: Contract[] = [
    makeContract({
      id: 1,
      majorCategory: '入金',
      category: '売上-ランニング',
      amount: 5_000_000,
      frequency: '月次',
      startMonth: '2026-08',
    }),
    makeContract({
      id: 2,
      majorCategory: '入金',
      category: '売上-ランニング',
      amount: 6_500_000,
      frequency: '月次',
      startMonth: '2026-08',
    }),
    makeContract({
      id: 3,
      majorCategory: '出金',
      category: '社会保険料',
      amount: 1_900_000,
      frequency: '月次',
      startMonth: '2026-08',
    }),
    makeContract({
      id: 4,
      majorCategory: '出金',
      category: '給与',
      amount: 6_000_000,
      frequency: '月次',
      startMonth: '2026-08',
    }),
    makeContract({
      id: 5,
      majorCategory: '出金',
      category: '借入返済-元金',
      amount: 580_000,
      frequency: '月次',
      startMonth: '2026-08',
    }),
    makeContract({
      id: 6,
      majorCategory: '出金',
      category: '借入返済-利息',
      amount: 50_000,
      frequency: '月次',
      startMonth: '2026-08',
    }),
    makeContract({
      id: 7,
      majorCategory: '出金',
      category: 'カード-月次',
      amount: 750_000,
      frequency: '月次',
      startMonth: '2026-08',
    }),
    makeContract({
      id: 8,
      majorCategory: '出金',
      category: '外注',
      amount: 4_310_000,
      frequency: '月次',
      startMonth: '2026-08',
    }),
    makeContract({
      id: 9,
      majorCategory: '出金',
      category: '固定費',
      amount: 800_000,
      frequency: '月次',
      startMonth: '2026-08',
    }),
  ];

  it('reproduces the Aug 2026 closing balance and mid-month waterfall exactly', () => {
    const [aug] = computeMonthlySummaries(contracts, ['2026-08'], 16_523_165);
    expect(aug).toBeDefined();
    expect(aug!.income.total).toBe(11_500_000);
    expect(aug!.waterfall.afterSocialInsurance).toBe(14_623_165);
    expect(aug!.waterfall.afterPayroll).toBe(8_623_165);
    expect(aug!.waterfall.afterReceivables).toBe(20_123_165);
    expect(aug!.operatingBalance).toBe(-2_260_000);
    expect(aug!.finance.total).toBe(-630_000);
    expect(aug!.closingBalance).toBe(13_633_165);
    expect(aug!.dangerLevel).toBe('safe');
  });

  it('carries the closing balance forward as next month opening balance', () => {
    const summaries = computeMonthlySummaries(contracts, ['2026-08', '2026-09'], 16_523_165);
    expect(summaries[1]!.openingBalance).toBe(summaries[0]!.closingBalance);
  });

  describe('actuals blending (rolling forecast)', () => {
    it('uses the actual amount instead of the forecast for a category with a recorded actual', () => {
      const actuals = [{ yearMonth: '2026-08', category: '給与', amount: -6_200_000 }]; // 実際は予測より20万円多く出た
      const [aug] = computeMonthlySummaries(contracts, ['2026-08'], 16_523_165, actuals);

      // 給与が実績(-6,200,000)に置き換わるため、waterfall/closingBalanceも連動して変わる
      expect(aug!.waterfall.afterPayroll).toBe(8_423_165); // 元は8,623,165、20万円少なくなる
      expect(aug!.closingBalance).toBe(13_433_165); // 元は13,633,165
      expect(aug!.actualCategories).toEqual(['給与']);
    });

    it('leaves categories without a recorded actual on the forecast value', () => {
      const actuals = [{ yearMonth: '2026-08', category: '給与', amount: -6_200_000 }];
      const [aug] = computeMonthlySummaries(contracts, ['2026-08'], 16_523_165, actuals);

      expect(aug!.expense.rows.find((r) => r.key === 'subcontract')!.amount).toBe(-4_310_000); // 外注は予測のまま
      expect(aug!.actualCategories).not.toContain('外注');
    });

    it('exposes categories on each expense row for UI badge lookups', () => {
      const [aug] = computeMonthlySummaries(contracts, ['2026-08'], 16_523_165);
      const payrollRow = aug!.expense.rows.find((r) => r.key === 'payroll');
      expect(payrollRow!.categories).toEqual(['給与']);
    });

    it('defaults to an empty actuals list (pure forecast) when omitted', () => {
      const withDefault = computeMonthlySummaries(contracts, ['2026-08'], 16_523_165);
      const withExplicitEmpty = computeMonthlySummaries(contracts, ['2026-08'], 16_523_165, []);
      expect(withDefault).toEqual(withExplicitEmpty);
    });
  });
});
