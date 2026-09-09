import { Router, raw } from 'express';
import { z } from 'zod';
import type { FreeeCategoryMappingRepo } from '../services/freeeCategoryMappingRepo';
import type { ActualsRepo } from '../services/actualsRepo';
import type { ActualCounterpartyAllocationRepo } from '../services/actualCounterpartyAllocationRepo';
import type { ContractRepo } from '../services/contractRepo';
import { importFreeeCsv } from '../services/freeeImportService';

const mappingInputSchema = z.object({
  freeeCategory: z.string().min(1),
  internalCategory: z.string().min(1).nullable(),
});

/** requireAuthOrLocalhostの配下でマウントされる前提（server.ts側で適用）。 */
export function createAdminFreeeImportRouter(
  mappingRepo: FreeeCategoryMappingRepo,
  actualsRepo: ActualsRepo,
  allocationRepo: ActualCounterpartyAllocationRepo,
  contractRepo: ContractRepo,
): Router {
  const router = Router();

  router.get('/mappings', (_req, res) => {
    res.json({ mappings: mappingRepo.list() });
  });

  router.put('/mappings', (req, res) => {
    const parsed = mappingInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid request', details: parsed.error.flatten() });
      return;
    }
    mappingRepo.setMapping(parsed.data.freeeCategory, parsed.data.internalCategory);
    res.status(204).end();
  });

  // CSVファイルの生バイト列をそのままボディで受け取る（multipart/form-dataのパーサーを増やさないため）。
  router.post('/import', raw({ type: '*/*', limit: '10mb' }), (req, res) => {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      res.status(400).json({ error: 'CSVファイルが空です' });
      return;
    }
    try {
      const summary = importFreeeCsv(req.body, mappingRepo, actualsRepo, allocationRepo, contractRepo);
      res.json(summary);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'インポートに失敗しました' });
    }
  });

  return router;
}
