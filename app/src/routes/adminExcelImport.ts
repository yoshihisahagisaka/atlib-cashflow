import { Router, raw } from 'express';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import type { ContractRepo } from '../services/contractRepo';
import type { ForecastSettingsRepo } from '../services/forecastSettingsRepo';
import { parseContractsFromWorksheet, parseOpeningBalance } from '../services/excelImportService';
import { addMonths } from '../lib/monthUtils';

const yearMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'YYYY-MM形式で指定してください');

export interface ExcelImportSummary {
  createdCount: number;
  updatedCount: number;
  totalCount: number;
  warnings: { row: number; message: string }[];
  openingBalance: number | null;
  startMonth: string;
}

/**
 * requireAuthOrLocalhostの配下でマウントされる前提（server.ts側で適用）。
 * scripts/importExcelMaster.ts と同じロジック（excelImportService.ts）を、CLIではなくHTTP経由で
 * 実行できるようにしたもの。Cloud Run上のDBはLitestreamの単一ライター制約があり、CLIスクリプトの
 * 直接ファイルアクセスでは本番DBを更新できないため、ブラウザから認証済みでアップロードする方式にしている。
 */
export function createAdminExcelImportRouter(
  contractRepo: ContractRepo,
  forecastSettingsRepo: ForecastSettingsRepo,
): Router {
  const router = Router();

  router.post('/', raw({ type: '*/*', limit: '10mb' }), async (req, res) => {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      res.status(400).json({ error: 'Excelファイルが空です' });
      return;
    }

    const startMonthParsed = yearMonthSchema.safeParse(req.query.startMonth);
    if (!startMonthParsed.success) {
      res.status(400).json({ error: 'startMonth（YYYY-MM）をクエリパラメータで指定してください' });
      return;
    }
    const startMonth = startMonthParsed.data;

    try {
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(req.body as unknown as ExcelJS.Buffer);
      const worksheet = workbook.getWorksheet('契約マスタ');
      if (!worksheet) {
        res.status(400).json({ error: '「契約マスタ」シートが見つかりません' });
        return;
      }

      const { contracts, warnings } = parseContractsFromWorksheet(worksheet);
      let createdCount = 0;
      let updatedCount = 0;
      for (const input of contracts) {
        const result = contractRepo.upsertByExternalNo(input);
        if (result.created) createdCount += 1;
        else updatedCount += 1;
      }

      const openingBalance = parseOpeningBalance(worksheet);
      if (openingBalance !== null) {
        forecastSettingsRepo.upsert({
          startMonth,
          windowMonths: 12,
          openingBalance,
          openingBalanceAsOf: addMonths(startMonth, -1),
        });
      }

      const summary: ExcelImportSummary = {
        createdCount,
        updatedCount,
        totalCount: contracts.length,
        warnings,
        openingBalance,
        startMonth,
      };
      res.json(summary);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'インポートに失敗しました' });
    }
  });

  return router;
}
