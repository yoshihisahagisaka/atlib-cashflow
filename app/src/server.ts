import path from 'path';
import express from 'express';
import cookieParser from 'cookie-parser';
import pinoHttp from 'pino-http';
import pino from 'pino';
import { loadConfig } from './config';
import { openDb, runMigrations } from './db/db';
import { requireAuthOrLocalhost } from './middleware/auth';
import { createIpRateLimiter } from './middleware/rateLimit';
import { ContractRepo } from './services/contractRepo';
import { ForecastSettingsRepo } from './services/forecastSettingsRepo';
import { CategoryPayDayRuleRepo } from './services/categoryPayDayRuleRepo';
import { DailyEntriesRepo } from './services/dailyEntriesRepo';
import { ActualsRepo } from './services/actualsRepo';
import { BudgetSnapshotRepo } from './services/budgetSnapshotRepo';
import { FreeeCategoryMappingRepo } from './services/freeeCategoryMappingRepo';
import { ActualCounterpartyAllocationRepo } from './services/actualCounterpartyAllocationRepo';
import { CategoryCostTypeRepo } from './services/categoryCostTypeRepo';
import { UsersRepo } from './services/usersRepo';
import { Mailer } from './services/mailer';
import { AuthService } from './services/authService';
import { createAuthRouter } from './routes/auth';
import { createAdminUsersRouter } from './routes/adminUsers';
import { createAdminContractsRouter } from './routes/adminContracts';
import { createForecastRouter } from './routes/forecast';
import { createAdminDailyRouter } from './routes/adminDailyEntries';
import { createAdminActualsRouter } from './routes/adminActuals';
import { createAdminFreeeImportRouter } from './routes/adminFreeeImport';
import { createAdminActualAllocationsRouter } from './routes/adminActualAllocations';
import { createAdminExcelImportRouter } from './routes/adminExcelImport';
import { createAdminContractSuggestionsRouter } from './routes/adminContractSuggestions';
import { createExportExcelRouter } from './routes/exportExcel';
import { createExportPdfRouter } from './routes/exportPdf';
import { createStracRouter } from './routes/strac';

// Express 4のasyncルートハンドラは例外を自動捕捉しないため、各所でtry/catchしているが、
// 見落とし1箇所でもプロセス全体が未処理rejectionで落ちてしまう（実際にSMTP障害の調査中に発生した）。
// 最後の砦としてログに残すだけに留め、プロセスは落とさない。
process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason);
});

function main(): void {
  const config = loadConfig();
  const logger = pino({ level: config.nodeEnv === 'production' ? 'info' : 'debug' });

  const db = openDb(config.dbPath);
  runMigrations(db);

  const contractRepo = new ContractRepo(db);
  const forecastSettingsRepo = new ForecastSettingsRepo(db);
  const categoryPayDayRuleRepo = new CategoryPayDayRuleRepo(db);
  const dailyEntriesRepo = new DailyEntriesRepo(db);
  const actualsRepo = new ActualsRepo(db);
  const budgetSnapshotRepo = new BudgetSnapshotRepo(db);
  const freeeCategoryMappingRepo = new FreeeCategoryMappingRepo(db);
  const actualCounterpartyAllocationRepo = new ActualCounterpartyAllocationRepo(db);
  const categoryCostTypeRepo = new CategoryCostTypeRepo(db);
  const usersRepo = new UsersRepo(db);
  const mailer = new Mailer(config.smtp);
  const authService = new AuthService(db, usersRepo, mailer, config);

  const app = express();
  app.use(pinoHttp({ logger }));
  app.use(express.json());
  app.use(cookieParser());

  app.get('/healthz', (_req, res) => res.status(200).send('ok'));
  app.get('/', (_req, res) => res.redirect('/dashboard.html'));

  // login/logout/password-reset/bootstrapは未認証で呼べる必要があるため、adminGateの外でマウントする。
  app.use('/api/auth', createAuthRouter(authService, usersRepo, config.nodeEnv === 'production'));

  // 画面・APIとも同じ認証ゲートで保護する（自前のCookieセッション。ループバック接続はPDFエクスポートの
  // 内部自己リクエスト用に例外的に素通しする）。
  const adminGate = [
    createIpRateLimiter({ windowMs: 15 * 60 * 1000, maxRequests: 600 }),
    requireAuthOrLocalhost(authService),
  ];

  app.use('/api/admin/users', ...adminGate, createAdminUsersRouter(authService, usersRepo, mailer, config.loginUrl));

  // /api/contracts/import-excel・/api/contracts/suggestions は /api/contracts よりも先にマウントすること
  // （同じ理由で他のサブルートも同様の順序にしている）。
  app.use(
    '/api/contracts/import-excel',
    ...adminGate,
    createAdminExcelImportRouter(contractRepo, forecastSettingsRepo),
  );
  app.use(
    '/api/contracts/suggestions',
    ...adminGate,
    createAdminContractSuggestionsRouter(contractRepo, freeeCategoryMappingRepo),
  );
  app.use('/api/contracts', ...adminGate, createAdminContractsRouter(contractRepo));
  app.use('/api/forecast', ...adminGate, createForecastRouter(contractRepo, forecastSettingsRepo, actualsRepo));
  app.use(
    '/api/daily',
    ...adminGate,
    createAdminDailyRouter(contractRepo, forecastSettingsRepo, categoryPayDayRuleRepo, dailyEntriesRepo, actualsRepo),
  );
  // /api/actuals/freee・/api/actuals/allocations は /api/actuals よりも先にマウントすること
  // （逆順だとadminActualsRouter側の/:month/:categoryパターンに'freee/...'等が誤って
  // フォールスルーする余地を作ってしまうため、明示的に安全な順序にする）。
  app.use(
    '/api/actuals/freee',
    ...adminGate,
    createAdminFreeeImportRouter(freeeCategoryMappingRepo, actualsRepo, actualCounterpartyAllocationRepo, contractRepo),
  );
  app.use(
    '/api/actuals/allocations',
    ...adminGate,
    createAdminActualAllocationsRouter(actualCounterpartyAllocationRepo, actualsRepo, contractRepo),
  );
  app.use('/api/actuals', ...adminGate, createAdminActualsRouter(actualsRepo, contractRepo, budgetSnapshotRepo, forecastSettingsRepo));
  app.use(
    '/api/export/excel',
    ...adminGate,
    createExportExcelRouter(contractRepo, forecastSettingsRepo, actualsRepo, categoryCostTypeRepo),
  );
  app.use('/api/export/pdf', ...adminGate, createExportPdfRouter(`http://127.0.0.1:${config.port}`));
  app.use('/api/strac', ...adminGate, createStracRouter(contractRepo, actualsRepo, categoryCostTypeRepo));

  // 静的ファイル（login.html等）自体は未認証で読める必要があるため、adminGateはかけない
  // （msp-customer-portalと同じ方針。実データは全て/api/*経由でrequireAuthにより保護される。
  // 未ログイン状態でdashboard.html等を開いてもAPI呼び出しが401になり、フロント側でlogin.htmlへ
  // リダイレクトされる）。
  app.use(express.static(path.join(__dirname, '../public')));

  app.listen(config.port, () => {
    logger.info(`atlib-cashflow listening on :${config.port}`);
  });
}

main();
