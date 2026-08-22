import { describe, expect, it } from 'vitest';
import { buildContractSuggestions, type ExistingContractSummary } from '../src/domain/contractSuggestions';
import type { FreeeTransactionRow } from '../src/domain/freeeTransactionImport';

function row(overrides: Partial<FreeeTransactionRow>): FreeeTransactionRow {
  return { yearMonth: '2026-02', freeeCategory: '売上高', counterparty: 'テスト先', amount: 30_000, note: '', ...overrides };
}

function contract(overrides: Partial<ExistingContractSummary>): ExistingContractSummary {
  return { id: 1, category: '売上-ランニング', counterparty: 'テスト先', amount: 30_000, status: '稼働中', ...overrides };
}

describe('buildContractSuggestions', () => {
  it('flags a recurring counterparty with no matching contract as "new"', () => {
    const rows = ['2026-02', '2026-03', '2026-04'].map((m) => row({ yearMonth: m, counterparty: '株式会社シグネット', amount: 30_000 }));
    const { suggestions } = buildContractSuggestions(rows, [], new Map([['売上高', '売上-ランニング']]));
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0]).toMatchObject({
      status: 'new',
      counterparty: '株式会社シグネット',
      suggestedCategory: '売上-ランニング',
      suggestedMajorCategory: '入金',
      suggestedFrequency: '月次',
      suggestedAmount: 30_000,
    });
  });

  it('uses the amount tied to the most recent month when a one-off spike occurs alongside a stable recurring amount', () => {
    const rows = [
      row({ yearMonth: '2026-02', counterparty: 'マイクレン', amount: 50_000 }),
      row({ yearMonth: '2026-03', counterparty: 'マイクレン', amount: 50_000 }),
      row({ yearMonth: '2026-04', counterparty: 'マイクレン', amount: 50_000 }),
      row({ yearMonth: '2026-05', counterparty: 'マイクレン', amount: 50_000 }),
      row({ yearMonth: '2026-06', counterparty: 'マイクレン', amount: 96_000 }), // 単発の追加請求
      row({ yearMonth: '2026-06', counterparty: 'マイクレン', amount: 50_000 }),
    ];
    const { suggestions } = buildContractSuggestions(rows, [], new Map());
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0]!.suggestedAmount).toBe(50_000);
  });

  it('marks a candidate as "matches" when an active contract exists with a close counterparty and amount', () => {
    const rows = ['2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08'].map((m, i) =>
      row({ yearMonth: m, freeeCategory: '長期借入金', counterparty: '政策金融公庫', amount: -(215_000 + i * 3000) }),
    );
    const existing = [contract({ id: 30, category: '借入返済-元金', counterparty: '政策金融公庫(元金)', amount: 220_000 })];
    const { suggestions } = buildContractSuggestions(rows, existing, new Map());
    expect(suggestions[0]).toMatchObject({ status: 'matches', matchedContractId: 30 });
  });

  it('does not conflate a large one-off loan drawdown with the existing repayment contract for the same counterparty', () => {
    const repayment = ['2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07'].map((m) =>
      row({ yearMonth: m, freeeCategory: '長期借入金', counterparty: '政策金融公庫', amount: -580_000 }),
    );
    const drawdown = row({ yearMonth: '2026-04', freeeCategory: '長期借入金', counterparty: '政策金融公庫', amount: 29_079_062 });
    const existing = [
      contract({ id: 30, category: '借入返済-元金', counterparty: '政策金融公庫(元金)', amount: 580_000 }),
      contract({ id: 31, category: '借入返済-利息', counterparty: '政策金融公庫(利息)', amount: 50_000 }),
    ];
    const { suggestions } = buildContractSuggestions([...repayment, drawdown], existing, new Map());

    const repaySuggestion = suggestions.find((s) => s.suggestedAmount === 580_000)!;
    expect(repaySuggestion.status).toBe('matches');

    const drawSuggestion = suggestions.find((s) => s.suggestedAmount === 29_079_062)!;
    expect(drawSuggestion.status).toBe('new'); // 580,000/50,000とは桁違いのため別物として扱われる
    expect(drawSuggestion.suggestedFrequency).toBe('単発');
    expect(drawSuggestion.suggestedMajorCategory).toBe('入金'); // 未マッピングでも金額の符号から入金と判定される
  });

  it('flags "amount_changed" when the same counterparty/category recurs at a meaningfully different (but same order of magnitude) amount', () => {
    const rows = ['2026-02', '2026-03', '2026-04'].map((m) => row({ yearMonth: m, counterparty: '既存顧客', amount: 100_000 }));
    const existing = [contract({ id: 5, category: '売上-ランニング', counterparty: '既存顧客', amount: 60_000 })];
    const { suggestions } = buildContractSuggestions(rows, existing, new Map([['売上高', '売上-ランニング']]));
    expect(suggestions[0]).toMatchObject({ status: 'amount_changed', matchedContractId: 5, matchedContractAmount: 60_000 });
  });

  it('skips single occurrences below the noise threshold and groups with fewer than 3 months', () => {
    const rows = [row({ yearMonth: '2026-02', counterparty: '小口A', amount: 10_000 })];
    const { suggestions } = buildContractSuggestions(rows, [], new Map());
    expect(suggestions).toHaveLength(0);
  });

  it('groups a lumped "その他小口顧客" contract with the new individually-identified small clients sharing its category', () => {
    const rows = [
      ...['2026-02', '2026-03', '2026-04'].map((m) => row({ yearMonth: m, counterparty: '株式会社シグネット', amount: 30_000 })),
      ...['2026-02', '2026-03', '2026-04'].map((m) => row({ yearMonth: m, counterparty: '株式会社大和バルブ', amount: 20_000 })),
    ];
    const existing = [contract({ id: 4, category: '売上-ランニング', counterparty: 'その他小口顧客(8社合計)', amount: 200_000 })];
    const { suggestions, replacementGroups } = buildContractSuggestions(rows, existing, new Map([['売上高', '売上-ランニング']]));

    expect(suggestions.every((s) => s.possibleReplacementForContractId === 4)).toBe(true);
    expect(replacementGroups).toHaveLength(1);
    expect(replacementGroups[0]).toMatchObject({ existingContractId: 4, newSuggestionKeys: expect.arrayContaining([expect.any(String)]) });
    expect(replacementGroups[0]!.newSuggestionKeys).toHaveLength(2);
  });

  it('sums multiple same-month line items for one counterparty instead of picking a single line item as the amount', () => {
    // 実データ相当: 1社が同月に複数の請求項目(プラットフォーム運用/SaaS運用/インフラ当番 等)を持つケース。
    // 個々の項目金額ではなく、月合計を「代表金額」の候補にしなければならない。
    const months = ['2026-02', '2026-03', '2026-04', '2026-05', '2026-06'];
    const rows: FreeeTransactionRow[] = months.flatMap((m) => [
      row({ yearMonth: m, counterparty: '株式会社サンプル大口', amount: 600_000, note: 'プラットフォーム運用' }),
      row({ yearMonth: m, counterparty: '株式会社サンプル大口', amount: 1_300_000, note: 'セキュリティ対策支援' }),
      row({ yearMonth: m, counterparty: '株式会社サンプル大口', amount: 850_000, note: 'SaaS運用業務委託' }),
      row({ yearMonth: m, counterparty: '株式会社サンプル大口', amount: 600_000, note: 'オフィスICTインフラ運用委託' }),
      row({ yearMonth: m, counterparty: '株式会社サンプル大口', amount: 100_000, note: 'インフラ当番対応' }),
    ]);
    const existing = [contract({ id: 1, category: '売上-ランニング', counterparty: '株式会社サンプル大口', amount: 3_450_000 })];
    const { suggestions } = buildContractSuggestions(rows, existing, new Map([['売上高', '売上-ランニング']]));

    expect(suggestions).toHaveLength(1);
    expect(suggestions[0]!.suggestedAmount).toBe(3_450_000); // 個々の項目(600,000等)ではなく月合計
    expect(suggestions[0]!.status).toBe('matches');
  });

  it('does not treat a stopped contract as a match, so its counterparty still surfaces as "new"', () => {
    const rows = ['2026-02', '2026-03', '2026-04'].map((m) => row({ yearMonth: m, counterparty: '停止済み先', amount: 40_000 }));
    const existing = [contract({ id: 9, category: '売上-ランニング', counterparty: '停止済み先', amount: 40_000, status: '停止' })];
    const { suggestions } = buildContractSuggestions(rows, existing, new Map([['売上高', '売上-ランニング']]));
    expect(suggestions[0]).toMatchObject({ status: 'new', matchedContractId: null });
  });
});
