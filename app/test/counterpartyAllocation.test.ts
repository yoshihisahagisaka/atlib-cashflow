import { describe, expect, it } from 'vitest';
import {
  normalizeCounterparty,
  suggestCategoryForCounterparty,
  sumAllocationsByCategory,
} from '../src/domain/counterpartyAllocation';

describe('normalizeCounterparty', () => {
  it('trims whitespace and lowercases', () => {
    expect(normalizeCounterparty('  MIXI  ')).toBe('mixi');
  });

  it('converts full-width alphanumerics/symbols to half-width', () => {
    expect(normalizeCounterparty('株式会社ＭＩＸＩ')).toBe(normalizeCounterparty('株式会社MIXI'));
  });

  it('removes internal whitespace', () => {
    expect(normalizeCounterparty('株式会社 MIXI')).toBe(normalizeCounterparty('株式会社MIXI'));
  });
});

describe('suggestCategoryForCounterparty', () => {
  it('prefers the most recent prior allocation for the same counterparty over a contract match', () => {
    const prior = [
      { counterparty: '株式会社MIXI', category: '売上-スポット', yearMonth: '2026-07' },
      { counterparty: '株式会社MIXI', category: '売上-ランニング', yearMonth: '2026-08' },
    ];
    const contracts = [{ counterparty: '株式会社MIXI', category: '売上-新規' }];

    expect(suggestCategoryForCounterparty('株式会社MIXI', prior, contracts)).toBe('売上-ランニング');
  });

  it('falls back to a fuzzy contract-master match when no prior allocation exists', () => {
    const contracts = [{ counterparty: '株式会社ＭＩＸＩ', category: '売上-ランニング' }];
    expect(suggestCategoryForCounterparty('株式会社MIXI', [], contracts)).toBe('売上-ランニング');
  });

  it('matches when the freee counterparty name is a substring of the contract counterparty or vice versa', () => {
    const contracts = [{ counterparty: '株式会社MIXI 御中', category: '売上-ランニング' }];
    expect(suggestCategoryForCounterparty('MIXI', [], contracts)).toBe('売上-ランニング');
  });

  it('returns null when neither prior allocation nor contract match is found', () => {
    expect(suggestCategoryForCounterparty('未知の取引先', [], [])).toBeNull();
  });

  it('returns null for an empty/blank counterparty name', () => {
    expect(suggestCategoryForCounterparty('   ', [], [{ counterparty: 'x', category: '売上-ランニング' }])).toBeNull();
  });
});

describe('sumAllocationsByCategory', () => {
  it('sums amounts per category for the given month only', () => {
    const allocations = [
      { yearMonth: '2026-08', counterparty: 'A', category: '売上-ランニング', amount: 2_000_000 },
      { yearMonth: '2026-08', counterparty: 'B', category: '売上-ランニング', amount: 500_000 },
      { yearMonth: '2026-08', counterparty: 'A', category: '売上-スポット', amount: 1_000_000 },
      { yearMonth: '2026-07', counterparty: 'A', category: '売上-ランニング', amount: 999_999 },
    ];

    const result = sumAllocationsByCategory(allocations, '2026-08');

    expect(result.get('売上-ランニング')).toBe(2_500_000);
    expect(result.get('売上-スポット')).toBe(1_000_000);
    expect(result.has('2026-07')).toBe(false);
  });

  it('returns an empty map when there are no allocations for the month', () => {
    expect(sumAllocationsByCategory([], '2026-08').size).toBe(0);
  });
});
