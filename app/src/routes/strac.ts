import { Router } from 'express';
import { z } from 'zod';
import type { ContractRepo } from '../services/contractRepo';
import type { ActualsRepo } from '../services/actualsRepo';
import type { CategoryCostTypeRepo } from '../services/categoryCostTypeRepo';
import { EXPENSE_CATEGORY_ROWS, computeCategoryTotals, mergeActualsIntoTotals } from '../domain/cashflowContract';
import { computeStracSummary, type CostType } from '../domain/stracAnalysis';
import { compareYearMonth, addMonths } from '../lib/monthUtils';

const yearMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'YYYY-MM形式で指定してください');
const MAX_MONTHS = 36;

const summaryQuerySchema = z
  .object({
    startMonth: yearMonthSchema,
    endMonth: yearMonthSchema,
  })
  .refine((v) => compareYearMonth(v.endMonth, v.startMonth) >= 0, {
    message: 'endMonthはstartMonth以降にしてください',
    path: ['endMonth'],
  });

const costTypeInputSchema = z.object({
  category: z.string().min(1).max(100),
  costType: z.enum(['variable', 'fixed']),
});

function monthsBetween(startMonth: string, endMonth: string): string[] {
  const months: string[] = [];
  let cursor = startMonth;
  while (compareYearMonth(cursor, endMonth) <= 0) {
    months.push(cursor);
    cursor = addMonths(cursor, 1);
  }
  return months;
}

/** requireAuthOrLocalhostの配下でマウントされる前提（server.ts側で適用）。 */
export function createStracRouter(
  contractRepo: ContractRepo,
  actualsRepo: ActualsRepo,
  categoryCostTypeRepo: CategoryCostTypeRepo,
): Router {
  const router = Router();

  router.get('/cost-types', (_req, res) => {
    const saved = new Map(categoryCostTypeRepo.list().map((c) => [c.category, c.costType]));
    const costTypes = EXPENSE_CATEGORY_ROWS.map((row) => {
      const category = row.categories[0]!;
      return { category, label: row.label, costType: saved.get(category) ?? ('fixed' as CostType) };
    });
    res.json({ costTypes });
  });

  router.put('/cost-types', (req, res) => {
    const parsed = costTypeInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid request', details: parsed.error.flatten() });
      return;
    }
    categoryCostTypeRepo.upsert(parsed.data);
    res.status(204).end();
  });

  router.get('/summary', (req, res) => {
    const parsed = summaryQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid query', details: parsed.error.flatten() });
      return;
    }
    const { startMonth, endMonth } = parsed.data;
    const months = monthsBetween(startMonth, endMonth);
    if (months.length > MAX_MONTHS) {
      res.status(400).json({ error: `期間は最大${MAX_MONTHS}ヶ月までです` });
      return;
    }

    const contracts = contractRepo.list();
    const forecastTotals = computeCategoryTotals(contracts, months);
    const actuals = actualsRepo.listForMonths(months);
    const { merged: categoryTotals } = mergeActualsIntoTotals(forecastTotals, actuals);

    const costTypeMap: Record<string, CostType> = {};
    for (const c of categoryCostTypeRepo.list()) costTypeMap[c.category] = c.costType;

    const summary = computeStracSummary(categoryTotals, months, costTypeMap);
    res.json({ months, summary });
  });

  return router;
}
