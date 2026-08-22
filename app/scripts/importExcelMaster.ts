import ExcelJS from 'exceljs';
import { loadConfig } from '../src/config';
import { openDb, runMigrations } from '../src/db/db';
import { ContractRepo } from '../src/services/contractRepo';
import { ForecastSettingsRepo } from '../src/services/forecastSettingsRepo';
import { parseContractsFromWorksheet, parseOpeningBalance } from '../src/services/excelImportService';
import { addMonths } from '../src/lib/monthUtils';

/**
 * 資金繰り表_Ver2.xlsx の「契約マスタ」シートから契約データと開始残高を読み取り、
 * DBへ投入する。external_no（元ExcelのNo列）で冪等にupsertするため、何度実行しても安全。
 *
 * 使い方: npm run import:excel -- "G:\マイドライブ\Dev\cashflow\資金繰り表_Ver2.xlsx" [開始月=2026-08]
 */
async function run(): Promise<void> {
  const filePath = process.argv[2];
  if (!filePath) {
    console.error('Usage: npm run import:excel -- <path-to-xlsx> [startMonth=YYYY-MM]');
    process.exit(1);
  }
  const startMonth = process.argv[3] ?? '2026-08';

  const config = loadConfig();
  const db = openDb(config.dbPath);
  runMigrations(db);

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(filePath);
  const worksheet = workbook.getWorksheet('契約マスタ');
  if (!worksheet) {
    console.error('「契約マスタ」シートが見つかりません');
    process.exit(1);
  }

  const { contracts, warnings } = parseContractsFromWorksheet(worksheet);
  for (const w of warnings) {
    console.warn(`  警告 (row ${w.row}): ${w.message}`);
  }

  const contractRepo = new ContractRepo(db);
  let created = 0;
  let updated = 0;
  for (const input of contracts) {
    const result = contractRepo.upsertByExternalNo(input);
    if (result.created) created += 1;
    else updated += 1;
  }
  console.log(`契約マスタ: ${created}件新規作成, ${updated}件更新（合計${contracts.length}件）`);

  const openingBalance = parseOpeningBalance(worksheet);
  if (openingBalance !== null) {
    const forecastSettingsRepo = new ForecastSettingsRepo(db);
    forecastSettingsRepo.upsert({
      startMonth,
      windowMonths: 12,
      openingBalance,
      openingBalanceAsOf: addMonths(startMonth, -1),
    });
    console.log(`予測設定: 開始月=${startMonth}, 開始残高=${openingBalance.toLocaleString()}円`);
  } else {
    console.warn('  警告: 開始残高セル（契約マスタ!M52）が読み取れませんでした。設定画面で手動入力してください。');
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
