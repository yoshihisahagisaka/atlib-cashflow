import { Router } from 'express';
import { z } from 'zod';
import type { ContractRepo } from '../services/contractRepo';
import type { ForecastSettingsRepo, ForecastSettings } from '../services/forecastSettingsRepo';
import type { ActualsRepo } from '../services/actualsRepo';
import { computeMonthlySummaries, type MonthlySummary } from '../domain/cashflowContract';
import { computeDashboardKpis, computeRecommendedActions, computeShortagePrediction } from '../domain/dashboardMetrics';
import { monthsInWindow } from '../lib/monthUtils';

const yearMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'YYYY-MM形式で指定してください');

const monthlyQuerySchema = z.object({
  startMonth: yearMonthSchema.optional(),
  windowMonths: z.coerce.number().int().min(1).max(60).optional(),
});

const settingsInputSchema = z.object({
  startMonth: yearMonthSchema,
  windowMonths: z.number().int().min(1).max(60),
  openingBalance: z.number().int(),
  openingBalanceAsOf: yearMonthSchema,
});

/**
 * 計算済みの月次資金繰り予測（元Excel「月次資金繰り表」相当）を返す読み取り専用API。
 * requireAuthOrLocalhostの配下でマウントされる前提（server.ts側で適用）。
 */
function computeCurrentSummaries(
  contractRepo: ContractRepo,
  forecastSettingsRepo: ForecastSettingsRepo,
  actualsRepo: ActualsRepo,
  overrides: { startMonth?: string; windowMonths?: number },
): { settings: ForecastSettings; months: string[]; summaries: MonthlySummary[] } | null {
  const settings = forecastSettingsRepo.get();
  if (!settings) return null;

  const startMonth = overrides.startMonth ?? settings.startMonth;
  const windowMonths = overrides.windowMonths ?? settings.windowMonths;
  const months = monthsInWindow(startMonth, windowMonths);

  // startMonthをsettings.startMonthからずらして照会した場合でも、起点残高は常に
  // settings.openingBalance（settings.startMonthの前月末時点）を使う。過去月にずらす照会は
  // 厳密な残高を再現できない（未対応）。将来必要になれば実績テーブルから再構成する。
  const contracts = contractRepo.list();
  // 記録済みの実績があれば、契約マスタの予測値の代わりに実績値を使う（ローリング予測）。
  const actuals = actualsRepo.listForMonths(months);
  const summaries = computeMonthlySummaries(contracts, months, settings.openingBalance, actuals);
  return { settings, months, summaries };
}

export function createForecastRouter(
  contractRepo: ContractRepo,
  forecastSettingsRepo: ForecastSettingsRepo,
  actualsRepo: ActualsRepo,
): Router {
  const router = Router();

  router.get('/monthly', (req, res) => {
    const parsed = monthlyQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid query' });
      return;
    }

    const result = computeCurrentSummaries(contractRepo, forecastSettingsRepo, actualsRepo, parsed.data);
    if (!result) {
      res.status(409).json({ error: '予測設定が未初期化です。設定画面で開始残高を登録してください。' });
      return;
    }
    res.json(result);
  });

  router.get('/dashboard', (_req, res) => {
    const result = computeCurrentSummaries(contractRepo, forecastSettingsRepo, actualsRepo, {});
    if (!result) {
      res.status(409).json({ error: '予測設定が未初期化です。設定画面で開始残高を登録してください。' });
      return;
    }
    const { settings, months, summaries } = result;
    res.json({
      settings,
      months,
      summaries,
      kpis: computeDashboardKpis(summaries, settings.openingBalance),
      shortagePrediction: computeShortagePrediction(summaries, settings.openingBalance),
      recommendedActions: computeRecommendedActions(summaries),
    });
  });

  router.get('/settings', (_req, res) => {
    res.json({ settings: forecastSettingsRepo.get() });
  });

  router.put('/settings', (req, res) => {
    const parsed = settingsInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid request', details: parsed.error.flatten() });
      return;
    }
    forecastSettingsRepo.upsert(parsed.data);
    res.status(204).end();
  });

  return router;
}
