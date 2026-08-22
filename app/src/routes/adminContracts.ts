import { Router } from 'express';
import { z } from 'zod';
import type { ContractRepo } from '../services/contractRepo';

const majorCategorySchema = z.enum(['入金', '出金', '財務']);
const frequencySchema = z.enum(['単発', '月次', '四半期', '年次']);
const statusSchema = z.enum(['稼働中', '予定', '終了予定', '停止']);
const yearMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'YYYY-MM形式で指定してください');

const listQuerySchema = z.object({
  category: z.string().optional(),
  status: statusSchema.optional(),
});

const contractInputSchema = z.object({
  externalNo: z.string().max(50).nullable(),
  majorCategory: majorCategorySchema,
  category: z.string().min(1).max(100),
  counterparty: z.string().min(1).max(200),
  amount: z.number().int().min(0),
  frequency: frequencySchema,
  payDayText: z.string().max(50).nullable(),
  startMonth: yearMonthSchema,
  endMonth: yearMonthSchema.nullable(),
  status: statusSchema,
  note: z.string().max(500).nullable(),
  sortOrder: z.number().int(),
});

/**
 * POST/PUT共通のクロスフィールド検証。
 * 単発頻度でendMonthを設定しても計算上は無視される（domain/cashflowContract.ts参照）ため、
 * 誤解を招かないよう入力段階で弾く。
 */
function validateCrossFields(data: z.infer<typeof contractInputSchema>): string | null {
  if (data.endMonth && data.endMonth < data.startMonth) {
    return 'endMonth must be on/after startMonth';
  }
  if (data.frequency === '単発' && data.endMonth) {
    return '頻度が「単発」の契約は終了月を設定できません（開始月のみで判定されるため無視されます）';
  }
  return null;
}

/** requireAuthOrLocalhostの配下でマウントされる前提（server.ts側で適用）。 */
export function createAdminContractsRouter(repo: ContractRepo): Router {
  const router = Router();

  router.get('/', (req, res) => {
    const parsed = listQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid query' });
      return;
    }
    const items = repo.list(parsed.data);
    res.json({ items });
  });

  router.get('/categories', (_req, res) => {
    res.json({ categories: repo.listCategories() });
  });

  router.get('/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid id' });
      return;
    }
    const item = repo.findById(id);
    if (!item) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    res.json(item);
  });

  router.post('/', (req, res) => {
    const parsed = contractInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid request', details: parsed.error.flatten() });
      return;
    }
    const validationError = validateCrossFields(parsed.data);
    if (validationError) {
      res.status(400).json({ error: validationError });
      return;
    }
    const id = repo.create(parsed.data);
    res.status(201).json({ id });
  });

  router.put('/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid id' });
      return;
    }
    const parsed = contractInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid request', details: parsed.error.flatten() });
      return;
    }
    const validationError = validateCrossFields(parsed.data);
    if (validationError) {
      res.status(400).json({ error: validationError });
      return;
    }
    const updated = repo.update(id, parsed.data);
    if (!updated) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    res.status(204).end();
  });

  router.delete('/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid id' });
      return;
    }
    const deleted = repo.delete(id);
    if (!deleted) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    res.status(204).end();
  });

  return router;
}
