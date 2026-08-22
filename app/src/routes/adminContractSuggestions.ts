import { Router, raw } from 'express';
import { z } from 'zod';
import { buildContractSuggestions, type ExistingContractSummary } from '../domain/contractSuggestions';
import { parseFreeeTransactionRows } from '../domain/freeeTransactionImport';
import type { ContractRepo } from '../services/contractRepo';
import type { FreeeCategoryMappingRepo } from '../services/freeeCategoryMappingRepo';

const majorCategorySchema = z.enum(['入金', '出金', '財務']);
const frequencySchema = z.enum(['単発', '月次', '四半期', '年次']);
const yearMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'YYYY-MM形式で指定してください');

const applyItemSchema = z.object({
  counterparty: z.string().min(1).max(200),
  category: z.string().min(1).max(100),
  majorCategory: majorCategorySchema,
  amount: z.number().int().min(0),
  frequency: frequencySchema,
  startMonth: yearMonthSchema,
  note: z.string().max(500).nullable().optional(),
  replaceContractId: z.number().int().nullable().optional(),
});

const applyRequestSchema = z.object({ items: z.array(applyItemSchema).min(1) });

/** requireAuthOrLocalhostの配下でマウントされる前提（server.ts側で適用）。 */
export function createAdminContractSuggestionsRouter(
  contractRepo: ContractRepo,
  mappingRepo: FreeeCategoryMappingRepo,
): Router {
  const router = Router();

  // CSVファイルの生バイト列をそのままボディで受け取る（DBには書き込まない、分析のみ）。
  router.post('/analyze', raw({ type: '*/*', limit: '10mb' }), (req, res) => {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      res.status(400).json({ error: 'CSVファイルが空です' });
      return;
    }
    try {
      const text = new TextDecoder('shift-jis').decode(req.body);
      const transactionRows = parseFreeeTransactionRows(text);

      const existingContracts: ExistingContractSummary[] = contractRepo
        .list()
        .map((c) => ({ id: c.id, category: c.category, counterparty: c.counterparty, amount: c.amount, status: c.status }));
      const freeeCategoryMap = new Map(mappingRepo.list().map((m) => [m.freeeCategory, m.internalCategory]));

      const result = buildContractSuggestions(transactionRows, existingContracts, freeeCategoryMap);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '解析に失敗しました' });
    }
  });

  router.post('/apply', (req, res) => {
    const parsed = applyRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid request', details: parsed.error.flatten() });
      return;
    }

    const createdIds: number[] = [];
    const updatedIds: number[] = [];
    const stoppedContractIds: number[] = [];

    for (const item of parsed.data.items) {
      if (item.replaceContractId) {
        const existing = contractRepo.findById(item.replaceContractId);
        // 「置き換え」対象は稼働を止めるだけで金額・頻度等は変更しない（停止ステータスは常に0円扱いになるため、
        // endMonthを厳密に調整する必要はない）。
        if (existing) {
          contractRepo.update(existing.id, { ...existing, status: '停止' });
          stoppedContractIds.push(existing.id);
        }
      }

      // 毎月このツールを再実行しても安全なように、同じ取引先×中分類の稼働中契約が既にあれば
      // 新規作成せず金額等を上書き更新する（これが無いと再実行するたびに重複登録されてしまう）。
      const duplicate = contractRepo
        .list({ status: '稼働中' })
        .find((c) => c.counterparty === item.counterparty && c.category === item.category);

      if (duplicate) {
        contractRepo.update(duplicate.id, {
          externalNo: duplicate.externalNo,
          majorCategory: item.majorCategory,
          category: item.category,
          counterparty: item.counterparty,
          amount: item.amount,
          frequency: item.frequency,
          payDayText: duplicate.payDayText,
          startMonth: duplicate.startMonth, // 契約の開始月自体は変えない。金額改定のみ反映する
          endMonth: duplicate.endMonth,
          status: '稼働中',
          note: item.note ?? duplicate.note,
          sortOrder: duplicate.sortOrder,
        });
        updatedIds.push(duplicate.id);
        continue;
      }

      const id = contractRepo.create({
        externalNo: null,
        majorCategory: item.majorCategory,
        category: item.category,
        counterparty: item.counterparty,
        amount: item.amount,
        frequency: item.frequency,
        payDayText: null,
        startMonth: item.startMonth,
        endMonth: null,
        status: '稼働中',
        note: item.note ?? '取引一覧CSVからの提案を反映',
        sortOrder: 999,
      });
      createdIds.push(id);
    }

    res.json({ createdIds, updatedIds, stoppedContractIds });
  });

  return router;
}
