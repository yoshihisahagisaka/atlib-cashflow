import { describe, expect, it } from 'vitest';
import { parseFreeeAccountSection } from '../src/domain/freeeImport';

const SAMPLE_CSV = [
  '"損益レポート (2026年02月~2027年01月）"',
  '"取引先","2026-02","2026-03","合計 (2026-02　~　2027-01)"',
  '"株式会社サンプル","1000","2000","3000"',
  '"合計","1000","2000","3000"',
  '',
  '"勘定科目","2026-02","2026-03","合計 (2026-02　~　2027-01)"',
  '"売上高","1000000","0","1000000"',
  '"外注費","-300000","-150000","-450000"',
  '"合計","700000","-150000","550000"',
  '',
].join('\n');

describe('parseFreeeAccountSection', () => {
  it('extracts only the 勘定科目 section, skipping 取引先/品目 sections and the 合計 row', () => {
    const rows = parseFreeeAccountSection(SAMPLE_CSV);
    expect(rows).toEqual([
      { freeeCategory: '売上高', yearMonth: '2026-02', amount: 1_000_000 },
      { freeeCategory: '外注費', yearMonth: '2026-02', amount: -300_000 },
      { freeeCategory: '外注費', yearMonth: '2026-03', amount: -150_000 },
    ]);
  });

  it('skips zero-amount cells (treated as "not yet occurred", not a confirmed zero)', () => {
    const rows = parseFreeeAccountSection(SAMPLE_CSV);
    expect(rows.some((r) => r.freeeCategory === '売上高' && r.yearMonth === '2026-03')).toBe(false);
  });

  it('throws a clear error when the file has no 勘定科目 section', () => {
    expect(() => parseFreeeAccountSection('"取引先","2026-02"\n"A","1"\n')).toThrow('勘定科目');
  });
});
