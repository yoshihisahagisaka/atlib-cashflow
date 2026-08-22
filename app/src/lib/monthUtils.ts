/** 'YYYY-MM' 形式の月文字列に対する算術・比較ユーティリティ。
 * SQLiteにDATE型が無いこと、およびJSのDateオブジェクトのタイムゾーン起因のオフバイワン系バグを
 * 避けるため、月粒度の計算は常にこの文字列表現のまま行う。
 */
export type YearMonth = string; // 'YYYY-MM'

export function parseYearMonth(ym: YearMonth): { year: number; month: number } {
  const [yearStr, monthStr] = ym.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    throw new Error(`Invalid YearMonth: ${ym}`);
  }
  return { year, month };
}

export function formatYearMonth(year: number, month: number): YearMonth {
  const normYear = year + Math.floor((month - 1) / 12);
  const normMonth = (((month - 1) % 12) + 12) % 12 + 1;
  return `${normYear}-${String(normMonth).padStart(2, '0')}`;
}

export function addMonths(ym: YearMonth, delta: number): YearMonth {
  const { year, month } = parseYearMonth(ym);
  return formatYearMonth(year, month + delta);
}

export function monthOf(ym: YearMonth): number {
  return parseYearMonth(ym).month;
}

/** 'YYYY-MM' はゼロ埋めされているため文字列比較がそのまま時系列比較になる。 */
export function compareYearMonth(a: YearMonth, b: YearMonth): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export function monthsInWindow(startMonth: YearMonth, windowMonths: number): YearMonth[] {
  const result: YearMonth[] = [];
  for (let i = 0; i < windowMonths; i += 1) {
    result.push(addMonths(startMonth, i));
  }
  return result;
}

export function monthLabel(ym: YearMonth): string {
  const { year, month } = parseYearMonth(ym);
  return `${year}年${month}月`;
}

export function currentYearMonth(now: Date = new Date()): YearMonth {
  return formatYearMonth(now.getFullYear(), now.getMonth() + 1);
}
