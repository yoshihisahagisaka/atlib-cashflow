import type { Cell, Worksheet } from 'exceljs';
import type { ContractInput } from './contractRepo';
import type { ContractStatus, Frequency, MajorCategory } from '../domain/cashflowContract';

const MAJOR_CATEGORIES: readonly MajorCategory[] = ['入金', '出金', '財務'];
const FREQUENCIES: readonly Frequency[] = ['単発', '月次', '四半期', '年次'];
const STATUSES: readonly ContractStatus[] = ['稼働中', '予定', '終了予定', '停止'];

/** Excelのシート式（結果はキャッシュされたvに格納）と生値の両方に対応する。 */
function rawValue(cell: Cell): unknown {
  const v: unknown = cell.value;
  if (v && typeof v === 'object' && 'result' in v) {
    return (v as { result: unknown }).result;
  }
  return v;
}

function toText(cell: Cell): string | null {
  const v = rawValue(cell);
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
}

function toNumber(cell: Cell): number | null {
  const v = rawValue(cell);
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** ExcelのシリアルDate/JS Dateのどちらでも 'YYYY-MM' に変換する。 */
function toYearMonth(cell: Cell): string | null {
  const v = rawValue(cell);
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) {
    return `${v.getUTCFullYear()}-${String(v.getUTCMonth() + 1).padStart(2, '0')}`;
  }
  if (typeof v === 'number') {
    const d = new Date(Date.UTC(1899, 11, 30) + v * 86_400_000);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  }
  return null;
}

export interface ImportWarning {
  row: number;
  message: string;
}

export interface ImportResult {
  contracts: ContractInput[];
  warnings: ImportWarning[];
}

/**
 * 「契約マスタ」シートの契約行（6行目〜、B列が空の行は将来の新規契約用に空けてある予約行なので
 * スキップする。A列・B列とも空になった時点で集計サマリーセクションに到達したとみなし走査を終える）
 * を読み取り、DB投入用のContractInputへ変換する。
 */
export function parseContractsFromWorksheet(worksheet: Worksheet): ImportResult {
  const contracts: ContractInput[] = [];
  const warnings: ImportWarning[] = [];

  let row = 6;
  let blankRun = 0;

  while (row < 500) {
    const r = worksheet.getRow(row);
    const externalNo = toText(r.getCell('A'));
    const majorRaw = toText(r.getCell('B'));

    // 「【集計サマリー(自動計算)】」等のセクション見出しに到達したら契約行の走査を終える。
    if (externalNo?.startsWith('【')) break;

    if (!externalNo && !majorRaw) {
      blankRun += 1;
      if (blankRun >= 5) break; // 見出しが無いケースの保険（空行が続いたら終端とみなす）
      row += 1;
      continue;
    }
    blankRun = 0;

    if (!majorRaw) {
      // No.は採番済みだが未使用の予約行（元Excelの「空行に新規契約を登録」用の仕組み）。警告不要。
      row += 1;
      continue;
    }

    const startMonth = toYearMonth(r.getCell('H'));
    if (!startMonth) {
      warnings.push({ row, message: `開始月が読み取れないため行をスキップしました（No.${externalNo ?? '?'}）` });
      row += 1;
      continue;
    }

    const majorCategory = (MAJOR_CATEGORIES as readonly string[]).includes(majorRaw)
      ? (majorRaw as MajorCategory)
      : '出金'; // 元Excelの数式は"入金"以外を全て出金扱いするため、未知の値でもフォールバックできる

    const frequencyRaw = toText(r.getCell('F'));
    const frequency = frequencyRaw && (FREQUENCIES as readonly string[]).includes(frequencyRaw)
      ? (frequencyRaw as Frequency)
      : '月次'; // 元Excelのフォールバック仕様に合わせる（インポート時のみ。手入力フォームでは必須enum）

    const statusRaw = toText(r.getCell('J'));
    const status = statusRaw && (STATUSES as readonly string[]).includes(statusRaw)
      ? (statusRaw as ContractStatus)
      : '稼働中';

    contracts.push({
      externalNo,
      majorCategory,
      category: toText(r.getCell('C')) ?? '未分類',
      counterparty: toText(r.getCell('D')) ?? '(名称未設定)',
      amount: toNumber(r.getCell('E')) ?? 0,
      frequency,
      payDayText: toText(r.getCell('G')),
      startMonth,
      endMonth: toYearMonth(r.getCell('I')),
      status,
      note: toText(r.getCell('K')),
      sortOrder: row,
    });

    row += 1;
  }

  return { contracts, warnings };
}

/** 「契約マスタ」シートの開始残高セル（M52）を読み取る。forecast_settings初期化用。 */
export function parseOpeningBalance(worksheet: Worksheet): number | null {
  return toNumber(worksheet.getRow(52).getCell('M'));
}
