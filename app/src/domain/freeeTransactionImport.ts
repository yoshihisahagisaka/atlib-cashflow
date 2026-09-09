/** freee会計の「取引」一覧CSV（1取引=1行、備考等に改行を含みうる）の解析。純粋な文字列処理のみ、I/Oなし。 */

import type { FreeeMonthlyAmount } from './freeeImport';

export interface FreeeTransactionRow {
  yearMonth: string; // 'YYYY-MM'（支払日ベース。資金繰り表なので発生日ではなく実際にお金が動いた月を使う）
  freeeCategory: string; // 勘定科目
  counterparty: string; // 取引先（同一取引内の按分行はforward-fillで引き継ぐ。取引先が無い取引＝空文字）
  amount: number; // 符号あり・税込（金額そのまま）、収入+/支出-
  note: string; // 備考
}

const HEADER_COL = '収支区分';
const COL = {
  balanceType: 0,
  date: 2,
  counterparty: 4,
  category: 5,
  amount: 7,
  tax: 9,
  note: 10,
  payDate: 14,
} as const;

/**
 * 取引一覧CSVは備考欄等にquoted改行を含みうるため、行単位ではなく全文字列を
 * 状態機械で解析する（\r は読み飛ばし、"" はエスケープされた " として扱う）。
 */
function parseCsvFull(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let i = 0;
  const n = text.length;

  while (i < n) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
        } else {
          inQuotes = false;
          i += 1;
        }
      } else {
        field += ch;
        i += 1;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      i += 1;
    } else if (ch === ',') {
      row.push(field);
      field = '';
      i += 1;
    } else if (ch === '\r') {
      i += 1;
    } else if (ch === '\n') {
      row.push(field);
      field = '';
      rows.push(row);
      row = [];
      i += 1;
    } else {
      field += ch;
      i += 1;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/**
 * 1つの取引が複数の勘定科目に按分される場合、2行目以降（継続行）は収支区分・発生日・取引先・支払日が
 * 空欄になり、直前の行の値を引き継ぐ（forward-fill）。継続行の判定は「収支区分が空欄かどうか」で行う
 * （収支区分が入っている行＝新しい取引の開始行）。給与のように取引先という概念が無い取引は、取引の
 * 開始行自体で取引先が空欄になる。これを継続行と混同して直前の別取引の取引先を引き継いでしまうと、
 * 全く無関係な取引先が誤って付与されてしまうため、新しい取引の開始行では取引先を（空欄であっても）
 * 都度リセットする。
 *
 * 資金繰り表は「実際にいつ・いくらお金が動いたか」が本質なので、日付は発生日ではなく支払日を使う
 * （発生日と支払日は月をまたぐことが多い＝実データで792件中284件で月が異なっていた）。支払日が
 * 空欄の取引はまだ入出金が確定していないため実績としては扱わない（支払が確定した時点の再取込で
 * 反映される）。同様に、支払日が入力済みでもそれが未来日（referenceDateより後）の取引は、家賃の
 * 口座振替のようにfreee側で先に予定登録されているだけでまだ実際にはお金が動いていないため除外する
 * （でないと未確定の未来月が「実績」として月次資金繰り表に表示されてしまう）。
 * 金額は税込のまま資金繰り表の実績として使う（契約マスタも税込み基準に統一済み）。
 * 「振替」等、収支区分が収入/支出以外の行はキャッシュフローに影響しないため除外する。
 */
export function parseFreeeTransactionRows(csvText: string, referenceDate: Date = new Date()): FreeeTransactionRow[] {
  const todayStr = [
    referenceDate.getFullYear(),
    String(referenceDate.getMonth() + 1).padStart(2, '0'),
    String(referenceDate.getDate()).padStart(2, '0'),
  ].join('-');
  const rows = parseCsvFull(csvText);
  const headerIdx = rows.findIndex((r) => r[COL.balanceType] === HEADER_COL);
  if (headerIdx === -1) {
    throw new Error('「収支区分」列が見つかりません（freeeの取引一覧CSVではありません）');
  }

  let lastBalanceType = '';
  let lastCounterparty = '';
  let lastPayDate = '';

  const results: FreeeTransactionRow[] = [];
  for (let r = headerIdx + 1; r < rows.length; r += 1) {
    const row = rows[r]!;
    const rawBalanceType = (row[COL.balanceType] ?? '').trim();
    const rawCounterparty = (row[COL.counterparty] ?? '').trim();
    const freeeCategory = (row[COL.category] ?? '').trim();
    const rawAmount = (row[COL.amount] ?? '').trim();
    const note = (row[COL.note] ?? '').trim();
    const rawPayDate = (row[COL.payDate] ?? '').trim();

    const isNewTransaction = rawBalanceType !== '';
    if (isNewTransaction) {
      lastBalanceType = rawBalanceType;
      lastCounterparty = rawCounterparty; // 空欄でも新しい取引の開始行なら都度リセットする
      lastPayDate = rawPayDate;
    }

    if (!freeeCategory) continue; // 空行・セクション区切り
    if (lastBalanceType !== '収入' && lastBalanceType !== '支出') continue;

    const dateMatch = lastPayDate.match(/^(\d{4})\/(\d{2})\/(\d{2})/);
    if (!dateMatch) continue; // 支払日未確定（未払い）の取引はまだ実績にしない
    const payDateStr = `${dateMatch[1]}-${dateMatch[2]}-${dateMatch[3]}`;
    if (payDateStr > todayStr) continue; // 支払日が未来＝予定登録のみでまだ入出金されていない

    const amountGross = Number(rawAmount);
    if (!Number.isFinite(amountGross)) continue;
    const signed = lastBalanceType === '収入' ? amountGross : -amountGross;
    if (signed === 0) continue;

    results.push({
      yearMonth: `${dateMatch[1]}-${dateMatch[2]}`,
      freeeCategory,
      counterparty: lastCounterparty,
      amount: signed,
      note,
    });
  }
  return results;
}

/** 取引一覧の判定に使う先頭行の目印。freeeImportService側の形式自動判定で使う。 */
export function looksLikeFreeeTransactionCsv(firstLine: string): boolean {
  return firstLine.startsWith(HEADER_COL + ',');
}

/** 実績取込（monthly_actuals向け）は月×勘定科目の粒度で十分なため、既存のFreeeMonthlyAmount形式に変換する。 */
export function toMonthlyAmounts(rows: FreeeTransactionRow[]): FreeeMonthlyAmount[] {
  return rows.map((r) => ({ freeeCategory: r.freeeCategory, yearMonth: r.yearMonth, amount: r.amount }));
}
