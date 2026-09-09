import { describe, expect, it } from 'vitest';
import {
  looksLikeFreeeTransactionCsv,
  parseFreeeTransactionRows,
  toMonthlyAmounts,
} from '../src/domain/freeeTransactionImport';

const HEADER =
  '収支区分,管理番号,発生日,支払期日,取引先,勘定科目,税区分,金額,税計算区分,税額,備考,品目,部門,メモタグ（複数指定可、カンマ区切り）,支払日,支払口座,支払金額';

describe('looksLikeFreeeTransactionCsv', () => {
  it('detects the 取引一覧 header', () => {
    expect(looksLikeFreeeTransactionCsv(HEADER)).toBe(true);
  });

  it('rejects the 損益レポート header', () => {
    expect(looksLikeFreeeTransactionCsv('"損益レポート (2026年02月~2027年01月）"')).toBe(false);
  });
});

describe('parseFreeeTransactionRows', () => {
  it('uses 支払日（実際の入出金月）ではなく発生日 is NOT used for yearMonth — dates diverge across a month boundary', () => {
    const csv = [
      HEADER,
      // 発生日は6月だが、実際に口座からお金が動いた支払日は7月 → 資金繰り表としては7月の実績にすべき
      '支出,,2026/06/30,,取引先A,外注費,課対仕入10%,110000,内税,10000,外注費6月分,,,,2026/07/31,三井住友（法人）,110000',
      '',
    ].join('\r\n');

    const rows = parseFreeeTransactionRows(csv);
    expect(rows).toEqual([
      { yearMonth: '2026-07', freeeCategory: '外注費', counterparty: '取引先A', amount: -110_000, note: '外注費6月分' },
    ]);
  });

  it('parses a simple 収入/支出 row pair, keeping amount tax-inclusive and signed', () => {
    const csv = [
      HEADER,
      '収入,202607-s-000739,2026/07/30,2026/08/31,株式会社サンプル,売上高,課税売上10%,24750,外税,2250,成約報酬,,,,2026/07/31,三井住友（法人）,24750',
      '支出,,2026/08/06,,"Anthropic,PBC",通信費,課対仕入10%,3605,内税,327,Claude利用料,システム利用料,,,2026/08/06,三井住友VISAカードメイン,3605',
      '',
    ].join('\r\n');

    const rows = parseFreeeTransactionRows(csv);
    expect(rows).toEqual([
      {
        yearMonth: '2026-07',
        freeeCategory: '売上高',
        counterparty: '株式会社サンプル',
        amount: 24_750, // 税込のまま
        note: '成約報酬',
      },
      {
        yearMonth: '2026-08',
        freeeCategory: '通信費',
        counterparty: 'Anthropic,PBC', // quoted comma preserved
        amount: -3605, // 税込のまま
        note: 'Claude利用料',
      },
    ]);
  });

  it('forward-fills 収支区分・取引先・支払日 on continuation rows (split transactions)', () => {
    const csv = [
      HEADER,
      '支出,,2026/07/31,,株式会社カード会社,通信費,課対仕入10%,3683,内税,334,Claude月額利用分,通信費,,,2026/07/31,,',
      ',,,,,地代家賃,課対仕入10%,50000,内税,4545,家賃按分,地代家賃,,,,,',
      '',
    ].join('\r\n');

    const rows = parseFreeeTransactionRows(csv);
    expect(rows).toEqual([
      { yearMonth: '2026-07', freeeCategory: '通信費', counterparty: '株式会社カード会社', amount: -3683, note: 'Claude月額利用分' },
      { yearMonth: '2026-07', freeeCategory: '地代家賃', counterparty: '株式会社カード会社', amount: -50_000, note: '家賃按分' },
    ]);
  });

  it('resets 取引先 on a new transaction even when it is genuinely blank, instead of inheriting the previous unrelated transaction (給与のように取引先が無い取引)', () => {
    const csv = [
      HEADER,
      // 直前の取引: 取引先「クラウドサイン」への通信費支払い
      '支出,,2026/06/30,,クラウドサイン,通信費,課対仕入10%,12100,内税,1100,システム利用料,,,,2026/07/03,三井住友VISAカードメイン,12100',
      // 給与の取引: 取引先という概念が無いため空欄（クラウドサインを引き継いではいけない）
      '支出,,2026/06/30,,,役員報酬,対象外,3600000,内税,0,役員報酬,,,,2026/07/17,三井住友（法人）,6658898',
      ',,,,,給料手当,対象外,4030572,内税,0,基本給,基本給,,,,,',
      '',
    ].join('\r\n');

    const rows = parseFreeeTransactionRows(csv);
    expect(rows[0]).toMatchObject({ freeeCategory: '通信費', counterparty: 'クラウドサイン' });
    expect(rows[1]).toMatchObject({ freeeCategory: '役員報酬', counterparty: '', amount: -3_600_000, yearMonth: '2026-07' });
    expect(rows[2]).toMatchObject({ freeeCategory: '給料手当', counterparty: '', amount: -4_030_572, yearMonth: '2026-07' });
  });

  it('excludes a transaction whose 支払日 is still blank (未払い＝まだ実際にお金が動いていない)', () => {
    const csv = [
      HEADER,
      '支出,,2026/08/05,,取引先E,外注費,課対仕入10%,110000,内税,10000,支払待ち,,,,,,',
      '',
    ].join('\r\n');

    expect(parseFreeeTransactionRows(csv)).toEqual([]);
  });

  it('excludes a transaction whose 支払日 is still in the future relative to referenceDate (freee側で先に予定登録されただけでまだ入出金されていない)', () => {
    const csv = [
      HEADER,
      // 地代家賃の口座振替がfreeeに来月分まで予定登録済みだが、まだ実際には引き落とされていないケース
      '支出,,2026/08/25,,大家株式会社,地代家賃,課対仕入10%,220000,内税,20000,9月分家賃,,,,2026/09/27,,',
      '',
    ].join('\r\n');

    expect(parseFreeeTransactionRows(csv, new Date(2026, 7, 26))).toEqual([]);
  });

  it('still includes a transaction whose 支払日 is today (referenceDate当日は確定済み扱い)', () => {
    const csv = [
      HEADER,
      '支出,,2026/08/25,,大家株式会社,地代家賃,課対仕入10%,220000,内税,20000,8月分家賃,,,,2026/08/26,,',
      '',
    ].join('\r\n');

    const rows = parseFreeeTransactionRows(csv, new Date(2026, 7, 26));
    expect(rows).toEqual([
      { yearMonth: '2026-08', freeeCategory: '地代家賃', counterparty: '大家株式会社', amount: -220_000, note: '8月分家賃' },
    ]);
  });

  it('handles quoted embedded newlines in 備考 without corrupting row boundaries', () => {
    const csv = [
      HEADER,
      '支出,,2026/06/15,,取引先A,外注費,課対仕入10%,100000,内税,9091,"1行目の備考\n2行目の備考",,,,2026/06/20,,',
      '収入,,2026/06/16,,取引先B,売上高,課税売上10%,50000,外税,4545,通常の備考,,,,2026/06/25,,',
      '',
    ].join('\r\n');

    const rows = parseFreeeTransactionRows(csv);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ yearMonth: '2026-06', counterparty: '取引先A', freeeCategory: '外注費', amount: -100_000 });
    expect(rows[0]!.note).toBe('1行目の備考\n2行目の備考');
    expect(rows[1]).toMatchObject({ yearMonth: '2026-06', counterparty: '取引先B', freeeCategory: '売上高', amount: 50_000 });
  });

  it('excludes non 収入/支出 rows (e.g. 振替) and zero-amount rows', () => {
    const csv = [
      HEADER,
      '振替,,2026/05/01,,自社口座,普通預金,対象外,100000,対象外,0,口座間振替,,,,2026/05/01,,',
      '支出,,2026/05/02,,取引先C,雑費,対象外,0,対象外,0,ゼロ円取引,,,,2026/05/02,,',
      '',
    ].join('\r\n');

    expect(parseFreeeTransactionRows(csv)).toEqual([]);
  });

  it('throws a clear error when the 収支区分 header column is missing', () => {
    expect(() => parseFreeeTransactionRows('取引先,勘定科目\nA,B\n')).toThrow('収支区分');
  });

  it('toMonthlyAmounts drops counterparty/note for reuse with the existing actuals-merge pipeline', () => {
    const rows = parseFreeeTransactionRows(
      [HEADER, '支出,,2026/03/01,,取引先D,外注費,課対仕入10%,10000,内税,909,備考,,,,2026/03/05,,'].join('\r\n'),
    );
    expect(toMonthlyAmounts(rows)).toEqual([{ freeeCategory: '外注費', yearMonth: '2026-03', amount: -10_000 }]);
  });
});
