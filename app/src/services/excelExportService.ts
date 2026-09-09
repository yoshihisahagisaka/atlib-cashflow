import ExcelJS from 'exceljs';
import type { ContractRecord } from './contractRepo';
import type { ForecastSettings } from './forecastSettingsRepo';
import { DANGER_LABELS, type MonthlySummary } from '../domain/cashflowContract';
import type { CostType } from '../domain/stracAnalysis';
import { monthLabel, type YearMonth } from '../lib/monthUtils';

const YEN_FORMAT = '#,##0;[Red]-#,##0';

function addContractsSheet(wb: ExcelJS.Workbook, contracts: ContractRecord[]): void {
  const ws = wb.addWorksheet('契約マスタ');
  ws.columns = [
    { header: 'No.', key: 'no', width: 8 },
    { header: '大分類', key: 'major', width: 10 },
    { header: '中分類', key: 'category', width: 16 },
    { header: '取引先/項目名', key: 'counterparty', width: 28 },
    { header: '金額', key: 'amount', width: 14 },
    { header: '頻度', key: 'frequency', width: 10 },
    { header: '支払/入金日', key: 'payDay', width: 12 },
    { header: '開始月', key: 'startMonth', width: 12 },
    { header: '終了月', key: 'endMonth', width: 12 },
    { header: 'ステータス', key: 'status', width: 10 },
    { header: '備考', key: 'note', width: 32 },
  ];
  ws.getRow(1).font = { bold: true };

  for (const c of contracts) {
    ws.addRow({
      no: c.externalNo ?? String(c.id),
      major: c.majorCategory,
      category: c.category,
      counterparty: c.counterparty,
      amount: c.amount,
      frequency: c.frequency,
      payDay: c.payDayText ?? '',
      startMonth: c.startMonth,
      endMonth: c.endMonth ?? '',
      status: c.status,
      note: c.note ?? '',
    });
  }
  ws.getColumn('amount').numFmt = YEN_FORMAT;
}

function addMonthlySheet(
  wb: ExcelJS.Workbook,
  months: YearMonth[],
  summaries: MonthlySummary[],
  costTypeByCategory: Record<string, CostType>,
): void {
  const ws = wb.addWorksheet('月次資金繰り表');
  const monthCols = months.map(monthLabel);

  const headerRow = ws.addRow(['科目', ...monthCols]);
  headerRow.font = { bold: true };
  ws.getColumn(1).width = 32;
  monthCols.forEach((_, i) => (ws.getColumn(i + 2).width = 14));

  const numRow = (label: string, values: number[], bold = false): void => {
    const row = ws.addRow([label, ...values]);
    if (bold) row.font = { bold: true };
    for (let i = 2; i <= values.length + 1; i += 1) row.getCell(i).numFmt = YEN_FORMAT;
  };
  const sectionRow = (label: string): void => {
    const row = ws.addRow([label]);
    row.font = { bold: true };
  };

  numRow('前月繰越残高', summaries.map((s) => s.openingBalance));

  sectionRow('【営業収入】');
  numRow('ランニング売上入金', summaries.map((s) => s.income.running));
  numRow('スポット売上入金', summaries.map((s) => s.income.spot));
  numRow('助成金・その他入金', summaries.map((s) => s.income.grant));
  numRow('未分類入金', summaries.map((s) => s.income.misc));
  (summaries[0]?.income.extra ?? []).forEach((e, idx) => {
    numRow(e.category, summaries.map((s) => s.income.extra[idx]!.amount));
  });
  numRow('営業収入合計', summaries.map((s) => s.income.total), true);

  sectionRow('【営業支出】');
  const expenseRowDefs = summaries[0]?.expense.rows.map((r) => ({ key: r.key, label: r.label, categories: r.categories })) ?? [];
  const variableDefs = expenseRowDefs.filter((d) => (costTypeByCategory[d.categories[0]!] ?? 'fixed') === 'variable');
  const fixedDefs = expenseRowDefs.filter((d) => (costTypeByCategory[d.categories[0]!] ?? 'fixed') !== 'variable');
  const rowByKey = (s: MonthlySummary, key: string) => s.expense.rows.find((r) => r.key === key)?.amount ?? 0;

  sectionRow('変動費');
  variableDefs.forEach((d) => numRow(d.label, summaries.map((s) => rowByKey(s, d.key))));
  numRow('変動費合計', summaries.map((s) => variableDefs.reduce((acc, d) => acc + rowByKey(s, d.key), 0)), true);

  sectionRow('固定費');
  fixedDefs.forEach((d) => numRow(d.label, summaries.map((s) => rowByKey(s, d.key))));
  numRow('固定費合計', summaries.map((s) => fixedDefs.reduce((acc, d) => acc + rowByKey(s, d.key), 0)), true);

  numRow('営業支出合計', summaries.map((s) => s.expense.total), true);

  numRow('営業収支', summaries.map((s) => s.operatingBalance), true);

  sectionRow('【財務収支】');
  numRow('借入金入金', summaries.map((s) => s.finance.borrowingIncome));
  numRow('借入金返済（元金）', summaries.map((s) => s.finance.principalRepayment));
  numRow('支払利息', summaries.map((s) => s.finance.interest));
  numRow('財務収支', summaries.map((s) => s.finance.total), true);

  numRow('月末残高（予測）', summaries.map((s) => s.closingBalance), true);

  sectionRow('【月中キャッシュ推移】');
  numRow('月初残高（1日）', summaries.map((s) => s.waterfall.afterOpeningBalance));
  numRow('社会保険料引落後', summaries.map((s) => s.waterfall.afterSocialInsurance));
  numRow('給与支払後 ★月中最低残高', summaries.map((s) => s.waterfall.afterPayroll));
  numRow('売掛金入金後', summaries.map((s) => s.waterfall.afterReceivables));

  ws.addRow(['月中最低残高判定', ...summaries.map((s) => DANGER_LABELS[s.dangerLevel])]);
}

function addDashboardSheet(
  wb: ExcelJS.Workbook,
  settings: ForecastSettings,
  months: YearMonth[],
  summaries: MonthlySummary[],
): void {
  const ws = wb.addWorksheet('ダッシュボード');
  ws.getColumn(1).width = 28;
  ws.getColumn(2).width = 20;

  const title = ws.addRow(['資金繰り管理ダッシュボード']);
  title.font = { bold: true, size: 14 };
  ws.addRow([`対象期間: ${monthLabel(months[0]!)} 〜 ${monthLabel(months[months.length - 1]!)}`]);
  ws.addRow([]);

  const last = summaries[summaries.length - 1]!;
  const minMidMonth = Math.min(...summaries.map((s) => s.waterfall.afterPayroll));
  const totalOperating = summaries.reduce((acc, s) => acc + s.operatingBalance, 0);

  const kpiHeader = ws.addRow(['【主要KPI】']);
  kpiHeader.font = { bold: true };
  ws.addRow(['現在残高', settings.openingBalance]).getCell(2).numFmt = YEN_FORMAT;
  ws.addRow(['ウィンドウ最終月の残高', last.closingBalance]).getCell(2).numFmt = YEN_FORMAT;
  ws.addRow(['月中最低残高（ウィンドウ全体）', minMidMonth]).getCell(2).numFmt = YEN_FORMAT;
  ws.addRow(['営業収支合計（ウィンドウ全体）', totalOperating]).getCell(2).numFmt = YEN_FORMAT;
  ws.addRow([]);

  const monthlyHeader = ws.addRow(['【月末残高・月中最低残高の推移】']);
  monthlyHeader.font = { bold: true };
  const header = ws.addRow(['月', ...months.map(monthLabel)]);
  header.font = { bold: true };
  const closingRow = ws.addRow(['月末残高', ...summaries.map((s) => s.closingBalance)]);
  const midLowRow = ws.addRow(['月中最低', ...summaries.map((s) => s.waterfall.afterPayroll)]);
  for (let i = 2; i <= months.length + 1; i += 1) {
    closingRow.getCell(i).numFmt = YEN_FORMAT;
    midLowRow.getCell(i).numFmt = YEN_FORMAT;
  }
  ws.addRow(['判定', ...summaries.map((s) => DANGER_LABELS[s.dangerLevel])]);
}

export interface ExportWorkbookParams {
  contracts: ContractRecord[];
  settings: ForecastSettings;
  months: YearMonth[];
  summaries: MonthlySummary[];
  costTypeByCategory: Record<string, CostType>;
}

/**
 * DBの現在値＋計算済み予測から、元「資金繰り表_Ver2.xlsx」相当のワークブックを再生成する。
 * v1は値のみの出力（Excel数式は書かない）。DBが唯一の情報源であり、TS側の計算ロジックと
 * Excel数式を二重に保守しないための意図的な判断。
 */
export async function buildWorkbook(params: ExportWorkbookParams): Promise<ExcelJS.Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'atLIB 資金繰り管理ツール';
  wb.created = new Date();

  addContractsSheet(wb, params.contracts);
  addMonthlySheet(wb, params.months, params.summaries, params.costTypeByCategory);
  addDashboardSheet(wb, params.settings, params.months, params.summaries);

  return wb.xlsx.writeBuffer();
}
