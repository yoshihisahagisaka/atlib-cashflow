import { existsSync } from 'fs';
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { parseContractsFromWorksheet, parseOpeningBalance } from '../src/services/excelImportService';
import { computeMonthlySummaries, type Contract } from '../src/domain/cashflowContract';
import { monthsInWindow } from '../src/lib/monthUtils';

// 元Excelは cashflow/ 直下（このappフォルダの一つ上）に置く運用。CIやローカルの配置差異に
// 対応できるよう SOURCE_XLSX_PATH で上書き可能にしておく。
const XLSX_PATH = process.env.SOURCE_XLSX_PATH ?? 'G:\\マイドライブ\\Dev\\cashflow\\資金繰り表_Ver2.xlsx';

// 元Excel「月次資金繰り表」シートのC33:N33（月末残高）をそのまま書き写した正解値。
// 数式移植（domain/cashflowContract.ts）が壊れていないことを保証するゴールデン回帰テスト。
const EXPECTED_CLOSING_BALANCE: Record<string, number> = {
  '2026-08': 13_633_165,
  '2026-09': 8_243_165,
  '2026-10': 5_653_165,
  '2026-11': 3_113_165,
  '2026-12': -2_426_835,
  '2027-01': -11_366_835,
  '2027-02': -19_106_835,
  '2027-03': -10_546_835,
  '2027-04': -18_286_835,
  '2027-05': -26_026_835,
  '2027-06': -36_266_835,
  '2027-07': -45_206_835,
};

// 同シートC38:N38（月中最低残高＝給与支払後）の正解値。
const EXPECTED_MID_MONTH_LOW: Record<string, number> = {
  '2026-08': 8_623_165,
  '2026-09': 5_733_165,
  '2026-10': 343_165,
  '2026-11': -2_696_835,
  '2026-12': -5_236_835,
  '2027-01': -11_976_835,
  '2027-02': -19_716_835,
  '2027-03': -27_456_835,
  '2027-04': -18_896_835,
  '2027-05': -26_636_835,
  '2027-06': -34_376_835,
  '2027-07': -45_816_835,
};

// 同シートC42:N42（月中最低残高判定）の正解値。
const EXPECTED_DANGER_LEVEL: Record<string, string> = {
  '2026-08': 'safe', // 🟢安全
  '2026-09': 'caution', // 🟡注意
  '2026-10': 'critical', // ⛔緊急
  '2026-11': 'critical',
  '2026-12': 'critical',
  '2027-01': 'critical',
  '2027-02': 'critical',
  '2027-03': 'critical',
  '2027-04': 'critical',
  '2027-05': 'critical',
  '2027-06': 'critical',
  '2027-07': 'critical',
};

const sourceFileExists = existsSync(XLSX_PATH);

describe('golden regression: 資金繰り表_Ver2.xlsx との突合', () => {
  it.skipIf(!sourceFileExists)('reproduces every month of the original 12-month forecast exactly', async () => {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(XLSX_PATH);
    const worksheet = workbook.getWorksheet('契約マスタ');
    if (!worksheet) throw new Error('契約マスタシートが見つかりません');

    const { contracts: contractInputs, warnings } = parseContractsFromWorksheet(worksheet);
    expect(warnings).toEqual([]);
    expect(contractInputs.length).toBeGreaterThan(0);

    const openingBalance = parseOpeningBalance(worksheet);
    expect(openingBalance).toBe(16_523_165);

    const contracts: Contract[] = contractInputs.map((input, index) => ({
      id: index + 1,
      majorCategory: input.majorCategory,
      category: input.category,
      counterparty: input.counterparty,
      amount: input.amount,
      frequency: input.frequency,
      startMonth: input.startMonth,
      endMonth: input.endMonth,
      status: input.status,
    }));

    const months = monthsInWindow('2026-08', 12);
    const summaries = computeMonthlySummaries(contracts, months, openingBalance!);

    for (const summary of summaries) {
      expect(summary.closingBalance, `closingBalance @ ${summary.yearMonth}`).toBe(
        EXPECTED_CLOSING_BALANCE[summary.yearMonth],
      );
      expect(summary.waterfall.afterPayroll, `afterPayroll @ ${summary.yearMonth}`).toBe(
        EXPECTED_MID_MONTH_LOW[summary.yearMonth],
      );
      expect(summary.dangerLevel, `dangerLevel @ ${summary.yearMonth}`).toBe(
        EXPECTED_DANGER_LEVEL[summary.yearMonth],
      );
    }
  });
});
