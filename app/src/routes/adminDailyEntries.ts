import { Router } from 'express';
import { z } from 'zod';
import type { ContractRepo } from '../services/contractRepo';
import type { ForecastSettingsRepo } from '../services/forecastSettingsRepo';
import type { CategoryPayDayRuleRepo } from '../services/categoryPayDayRuleRepo';
import type { DailyEntriesRepo } from '../services/dailyEntriesRepo';
import type { ActualsRepo } from '../services/actualsRepo';
import { computeMonthlySummaries } from '../domain/cashflowContract';
import { computeDailyBalances, generateAutoDailyEvents, mergeWithManualEntries } from '../domain/dailyCashEvents';
import { monthsInWindow } from '../lib/monthUtils';

const yearMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'YYYY-MM形式で指定してください');
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD形式で指定してください');

const manualEntryInputSchema = z.object({
  eventDate: dateSchema,
  action: z.enum(['override', 'add', 'suppress']),
  overridesKey: z.string().nullable(),
  contractId: z.number().int().nullable(),
  category: z.string().nullable(),
  label: z.string().min(1).max(200),
  inAmount: z.number().int().min(0),
  outAmount: z.number().int().min(0),
  note: z.string().max(500).nullable(),
});

const ruleInputSchema = z.object({
  category: z.string().min(1).max(100),
  dayRuleType: z.enum(['start_of_month', 'fixed_day', 'end_of_month']),
  dayOfMonth: z.number().int().min(1).max(31).nullable(),
  note: z.string().max(200).nullable(),
});

/** requireAuthOrLocalhostの配下でマウントされる前提（server.ts側で適用）。 */
export function createAdminDailyRouter(
  contractRepo: ContractRepo,
  forecastSettingsRepo: ForecastSettingsRepo,
  ruleRepo: CategoryPayDayRuleRepo,
  entriesRepo: DailyEntriesRepo,
  actualsRepo: ActualsRepo,
): Router {
  const router = Router();

  router.get('/rules', (_req, res) => {
    res.json({ rules: ruleRepo.list() });
  });

  router.put('/rules', (req, res) => {
    const parsed = ruleInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid request', details: parsed.error.flatten() });
      return;
    }
    ruleRepo.upsert(parsed.data);
    res.status(204).end();
  });

  router.get('/entries', (req, res) => {
    const month = yearMonthSchema.safeParse(req.query.month);
    if (!month.success) {
      res.status(400).json({ error: 'month (YYYY-MM) is required' });
      return;
    }
    res.json({ entries: entriesRepo.listForMonth(month.data) });
  });

  router.post('/entries', (req, res) => {
    const parsed = manualEntryInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid request', details: parsed.error.flatten() });
      return;
    }
    const id = entriesRepo.create(parsed.data);
    res.status(201).json({ id });
  });

  router.delete('/entries/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid id' });
      return;
    }
    const deleted = entriesRepo.delete(id);
    if (!deleted) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    res.status(204).end();
  });

  router.get('/:month', (req, res) => {
    const monthParsed = yearMonthSchema.safeParse(req.params.month);
    if (!monthParsed.success) {
      res.status(400).json({ error: 'Invalid month' });
      return;
    }
    const month = monthParsed.data;

    const settings = forecastSettingsRepo.get();
    if (!settings) {
      res.status(409).json({ error: '予測設定が未初期化です。設定画面で開始残高を登録してください。' });
      return;
    }

    const contracts = contractRepo.list();
    // 対象月の開始残高（=前月末残高）を得るため、ウィンドウ先頭から対象月までの月次サマリーを計算する。
    const monthsUpToTarget = monthsInWindow(settings.startMonth, settings.windowMonths).filter((m) => m <= month);
    if (monthsUpToTarget.length === 0) {
      res.status(400).json({ error: '予測ウィンドウの範囲外の月です' });
      return;
    }
    const actuals = actualsRepo.listForMonths(monthsUpToTarget);
    const summaries = computeMonthlySummaries(contracts, monthsUpToTarget, settings.openingBalance, actuals);
    const targetSummary = summaries[summaries.length - 1]!;

    const rules = ruleRepo.list();
    const autoEvents = generateAutoDailyEvents(contracts, rules, month);
    const manualEntries = entriesRepo.listForMonth(month);
    const merged = mergeWithManualEntries(autoEvents, manualEntries);
    const balances = computeDailyBalances(merged, targetSummary.openingBalance);

    res.json({
      month,
      openingBalance: targetSummary.openingBalance,
      closingBalance: targetSummary.closingBalance,
      events: balances,
    });
  });

  return router;
}
