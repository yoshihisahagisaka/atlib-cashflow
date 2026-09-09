import * as fs from 'fs';
import * as path from 'path';
import { loadConfig } from '../src/config';
import { openDb, runMigrations } from '../src/db/db';
import { ContractRepo } from '../src/services/contractRepo';
import { ForecastSettingsRepo } from '../src/services/forecastSettingsRepo';
import { ActualsRepo } from '../src/services/actualsRepo';
import { CategoryCostTypeRepo } from '../src/services/categoryCostTypeRepo';
import { computeMonthlySummaries } from '../src/domain/cashflowContract';
import type { CostType } from '../src/domain/stracAnalysis';
import { monthsInWindow } from '../src/lib/monthUtils';
import { buildWorkbook } from '../src/services/excelExportService';

/**
 * DBのスナップショット（VACUUM INTOによる一貫性のあるコピー）とExcelエクスポートを
 * cashflow/backups/ へ出力する。稼働中のDBファイル自体はGoogleドライブ同期対象外に置く運用のため、
 * 定期的にこのスクリプトでDrive同期対象のbackups/へスナップショットを退避する。
 *
 * 使い方: npm run backup
 */
function timestamp(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

async function run(): Promise<void> {
  const config = loadConfig();
  const db = openDb(config.dbPath);
  runMigrations(db);

  const backupsDir = path.resolve(__dirname, '../../backups');
  fs.mkdirSync(backupsDir, { recursive: true });
  const ts = timestamp();

  const dbBackupPath = path.join(backupsDir, `cashflow_${ts}.db`);
  db.prepare('VACUUM INTO ?').run(dbBackupPath);
  console.log(`DBスナップショット: ${dbBackupPath}`);

  const contractRepo = new ContractRepo(db);
  const forecastSettingsRepo = new ForecastSettingsRepo(db);
  const actualsRepo = new ActualsRepo(db);
  const categoryCostTypeRepo = new CategoryCostTypeRepo(db);
  const settings = forecastSettingsRepo.get();
  if (settings) {
    const contracts = contractRepo.list();
    const months = monthsInWindow(settings.startMonth, settings.windowMonths);
    const actuals = actualsRepo.listForMonths(months);
    const summaries = computeMonthlySummaries(contracts, months, settings.openingBalance, actuals);
    const costTypeByCategory: Record<string, CostType> = {};
    for (const c of categoryCostTypeRepo.list()) costTypeByCategory[c.category] = c.costType;
    const buffer = await buildWorkbook({ contracts, settings, months, summaries, costTypeByCategory });
    const xlsxPath = path.join(backupsDir, `cashflow_${ts}.xlsx`);
    fs.writeFileSync(xlsxPath, Buffer.from(buffer));
    console.log(`Excelスナップショット: ${xlsxPath}`);
  } else {
    console.warn('予測設定が未初期化のため、Excelスナップショットはスキップしました。');
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
