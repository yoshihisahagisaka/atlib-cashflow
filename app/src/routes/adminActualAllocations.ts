import { Router } from 'express';
import { z } from 'zod';
import type { ActualsRepo } from '../services/actualsRepo';
import type { ActualCounterpartyAllocationRepo, AllocationRecord } from '../services/actualCounterpartyAllocationRepo';
import type { ContractRepo } from '../services/contractRepo';
import { recomputeAllocatedActuals } from '../services/recomputeAllocatedActuals';
import {
  ALLOCATION_MANAGED_CATEGORIES,
  suggestCategoryForCounterparty,
} from '../domain/counterpartyAllocation';

const yearMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'YYYY-MM形式で指定してください');

const allocationCategorySchema = z.enum(
  ALLOCATION_MANAGED_CATEGORIES as unknown as [string, ...string[]],
);

const saveAllocationSchema = z.object({
  yearMonth: yearMonthSchema,
  counterparty: z.string().min(1),
  source: z.enum(['freee', 'manual']),
  entries: z
    .array(
      z.object({
        category: allocationCategorySchema,
        amount: z.number().int(),
        note: z.string().max(500).nullable().optional(),
      }),
    )
    .min(1),
});

interface CounterpartyGroup {
  counterparty: string;
  total: number;
  allocations: AllocationRecord[];
}

/** requireAuthOrLocalhostの配下でマウントされる前提（server.ts側で適用）。 */
export function createAdminActualAllocationsRouter(
  allocationRepo: ActualCounterpartyAllocationRepo,
  actualsRepo: ActualsRepo,
  contractRepo: ContractRepo,
): Router {
  const router = Router();

  router.get('/categories', (_req, res) => {
    res.json({ categories: ALLOCATION_MANAGED_CATEGORIES });
  });

  /** 指定月の取引先別按分を、取引先ごとにグルーピングして返す（レビュー画面用）。 */
  router.get('/:month', (req, res) => {
    const month = yearMonthSchema.safeParse(req.params.month);
    if (!month.success) {
      res.status(400).json({ error: 'Invalid month' });
      return;
    }
    const rows = allocationRepo.listForMonth(month.data);
    const groups = new Map<string, CounterpartyGroup>();
    for (const row of rows) {
      const g = groups.get(row.counterparty) ?? { counterparty: row.counterparty, total: 0, allocations: [] };
      g.total += row.amount;
      g.allocations.push(row);
      groups.set(row.counterparty, g);
    }
    res.json({ month: month.data, counterparties: [...groups.values()] });
  });

  /** 取引先名から中分類候補を提案する（新規取引先の手動追加時のヒント用）。 */
  router.get('/suggest/:counterparty', (req, res) => {
    const counterparty = req.params.counterparty;
    const contracts = contractRepo.list();
    const priorAllocations = allocationRepo.listAll();
    const suggested = suggestCategoryForCounterparty(counterparty, priorAllocations, contracts);
    res.json({ suggestedCategory: suggested });
  });

  /** 取引先1件分の按分（複数中分類への配分）を丸ごと保存する。新規取引先の手動登録もこのAPIで行う。 */
  router.put('/', (req, res) => {
    const parsed = saveAllocationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid request', details: parsed.error.flatten() });
      return;
    }
    const { yearMonth, counterparty, source, entries } = parsed.data;
    allocationRepo.replaceForCounterpartyMonth(
      yearMonth,
      counterparty,
      source,
      entries.map((e) => ({ category: e.category, amount: e.amount, note: e.note ?? null })),
    );
    recomputeAllocatedActuals(actualsRepo, allocationRepo, yearMonth);
    res.status(204).end();
  });

  /** 按分1行を削除する。 */
  router.delete('/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid id' });
      return;
    }
    const existing = allocationRepo.listAll().find((a) => a.id === id);
    if (!existing) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    allocationRepo.delete(id);
    recomputeAllocatedActuals(actualsRepo, allocationRepo, existing.yearMonth);
    res.status(204).end();
  });

  return router;
}
