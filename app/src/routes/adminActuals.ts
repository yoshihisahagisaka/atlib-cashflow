import { Router } from 'express';
import { z } from 'zod';
import type { ActualsRepo } from '../services/actualsRepo';
import type { ContractRepo } from '../services/contractRepo';
import type { BudgetSnapshotRepo } from '../services/budgetSnapshotRepo';
import type { ForecastSettingsRepo } from '../services/forecastSettingsRepo';
import { computeCategoryTotals } from '../domain/cashflowContract';
import { computeRunningBalance, computeVariance, resolveForecastTotals } from '../domain/varianceAnalysis';
import { addMonths, compareYearMonth, type YearMonth } from '../lib/monthUtils';

const yearMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'YYYY-MM形式で指定してください');

const actualInputSchema = z.object({
  yearMonth: yearMonthSchema,
  category: z.string().min(1).max(100),
  amount: z.number().int(),
  note: z.string().max(500).nullable(),
});

/** requireAuthOrLocalhostの配下でマウントされる前提（server.ts側で適用）。 */
export function createAdminActualsRouter(
  actualsRepo: ActualsRepo,
  contractRepo: ContractRepo,
  budgetSnapshotRepo: BudgetSnapshotRepo,
  forecastSettingsRepo: ForecastSettingsRepo,
): Router {
  const router = Router();

  router.get('/', (req, res) => {
    const month = yearMonthSchema.safeParse(req.query.month);
    if (!month.success) {
      res.status(400).json({ error: 'month (YYYY-MM) is required' });
      return;
    }
    res.json({ actuals: actualsRepo.listForMonth(month.data) });
  });

  router.put('/', (req, res) => {
    const parsed = actualInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid request', details: parsed.error.flatten() });
      return;
    }
    actualsRepo.upsert(parsed.data);
    res.status(204).end();
  });

  router.delete('/:month/:category', (req, res) => {
    const month = yearMonthSchema.safeParse(req.params.month);
    if (!month.success) {
      res.status(400).json({ error: 'Invalid month' });
      return;
    }
    const deleted = actualsRepo.delete(month.data, req.params.category);
    if (!deleted) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    res.status(204).end();
  });

  /** 記録済みの全実績（月×中分類）を返す。予測ウィンドウ外の月（例: 契約マスタ開始前の過去実績）を
   *  含めた推移確認用（actuals.htmlの推移ビュー）。 */
  router.get('/trend', (_req, res) => {
    res.json({ actuals: actualsRepo.listAll() });
  });

  router.get('/variance/:month', (req, res) => {
    const month = yearMonthSchema.safeParse(req.params.month);
    if (!month.success) {
      res.status(400).json({ error: 'Invalid month' });
      return;
    }

    const contracts = contractRepo.list();
    const snapshots = budgetSnapshotRepo.listForMonth(month.data);
    const { totals: categoryTotals, fixedMonths } = resolveForecastTotals(contracts, snapshots, [month.data]);
    const actuals = actualsRepo.listForMonth(month.data).map((a) => ({
      yearMonth: a.yearMonth,
      category: a.category,
      amount: a.amount,
    }));
    const variance = computeVariance(categoryTotals, actuals, [month.data]);
    const fixedAt = snapshots[0]?.fixedAt ?? null;
    res.json({ month: month.data, variance, fixed: fixedMonths.has(month.data), fixedAt });
  });

  /** 記録済みの実績がある全月について、予測(確定済みならスナップショット/未確定ならライブ計算)と
   *  実績を突き合わせた予実比較の推移を返す（actuals.htmlの推移ビュー）。 */
  router.get('/variance-trend', (_req, res) => {
    const allActuals = actualsRepo.listAll();
    const months = [...new Set(allActuals.map((a) => a.yearMonth))].sort();

    const contracts = contractRepo.list();
    const snapshots = budgetSnapshotRepo.listForMonths(months);
    const { totals: categoryTotals, fixedMonths } = resolveForecastTotals(contracts, snapshots, months);
    const actuals = allActuals.map((a) => ({ yearMonth: a.yearMonth, category: a.category, amount: a.amount }));
    const variance = computeVariance(categoryTotals, actuals, months);

    const settings = forecastSettingsRepo.get();
    let runningBalance: { yearMonth: YearMonth; actualBalance: number; forecastBalance: number }[] = [];
    if (settings && months.length > 0) {
      const anchor = settings.openingBalanceAsOf as YearMonth;
      const rangeStart = compareYearMonth(months[0]!, anchor) < 0 ? months[0]! : addMonths(anchor, 1);
      const rangeEnd = compareYearMonth(months[months.length - 1]!, anchor) > 0 ? months[months.length - 1]! : anchor;
      const balanceRange: YearMonth[] = [];
      for (let m = rangeStart; compareYearMonth(m, rangeEnd) <= 0; m = addMonths(m, 1)) balanceRange.push(m);
      const balanceSnapshots = budgetSnapshotRepo.listForMonths(balanceRange);
      const actualBalances = computeRunningBalance(contracts, balanceSnapshots, actuals, months, settings);
      const forecastBalances = computeRunningBalance(contracts, balanceSnapshots, [], months, settings);
      runningBalance = actualBalances.map((a, i) => ({
        yearMonth: a.yearMonth,
        actualBalance: a.balance,
        forecastBalance: forecastBalances[i]!.balance,
      }));
    }

    res.json({ months, fixedMonths: [...fixedMonths], variance, runningBalance });
  });

  router.get('/budget-fix/:month', (req, res) => {
    const month = yearMonthSchema.safeParse(req.params.month);
    if (!month.success) {
      res.status(400).json({ error: 'Invalid month' });
      return;
    }
    const snapshot = budgetSnapshotRepo.listForMonth(month.data);
    res.json({
      fixed: snapshot.length > 0,
      fixedAt: snapshot[0]?.fixedAt ?? null,
      snapshot: snapshot.map((s) => ({ category: s.category, amount: s.amount })),
    });
  });

  /** 現在の契約マスタ集計値でこの月の予算を確定（または再確定=上書き）する。 */
  router.post('/budget-fix/:month', (req, res) => {
    const month = yearMonthSchema.safeParse(req.params.month);
    if (!month.success) {
      res.status(400).json({ error: 'Invalid month' });
      return;
    }
    const contracts = contractRepo.list();
    const categoryTotals = computeCategoryTotals(contracts, [month.data]);
    const entries = Object.entries(categoryTotals).map(([category, byMonth]) => ({
      category,
      amount: byMonth[month.data] ?? 0,
    }));
    budgetSnapshotRepo.replaceMonth(month.data, entries);
    res.json({ fixed: true, snapshot: entries });
  });

  return router;
}
