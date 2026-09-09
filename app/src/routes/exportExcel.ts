import { Router } from 'express';
import type { ContractRepo } from '../services/contractRepo';
import type { ForecastSettingsRepo } from '../services/forecastSettingsRepo';
import type { ActualsRepo } from '../services/actualsRepo';
import type { CategoryCostTypeRepo } from '../services/categoryCostTypeRepo';
import { computeMonthlySummaries } from '../domain/cashflowContract';
import type { CostType } from '../domain/stracAnalysis';
import { monthsInWindow } from '../lib/monthUtils';
import { buildWorkbook } from '../services/excelExportService';

/** requireAuthOrLocalhostの配下でマウントされる前提（server.ts側で適用）。 */
export function createExportExcelRouter(
  contractRepo: ContractRepo,
  forecastSettingsRepo: ForecastSettingsRepo,
  actualsRepo: ActualsRepo,
  categoryCostTypeRepo: CategoryCostTypeRepo,
): Router {
  const router = Router();

  router.get('/', async (_req, res) => {
    const settings = forecastSettingsRepo.get();
    if (!settings) {
      res.status(409).json({ error: '予測設定が未初期化です。設定画面で開始残高を登録してください。' });
      return;
    }

    const contracts = contractRepo.list();
    const months = monthsInWindow(settings.startMonth, settings.windowMonths);
    const actuals = actualsRepo.listForMonths(months);
    const summaries = computeMonthlySummaries(contracts, months, settings.openingBalance, actuals);
    const costTypeByCategory: Record<string, CostType> = {};
    for (const c of categoryCostTypeRepo.list()) costTypeByCategory[c.category] = c.costType;

    const buffer = await buildWorkbook({ contracts, settings, months, summaries, costTypeByCategory });
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="cashflow_${settings.startMonth}.xlsx"`);
    res.send(Buffer.from(buffer));
  });

  return router;
}
