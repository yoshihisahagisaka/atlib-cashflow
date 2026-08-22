import type { MonthlySummary } from './cashflowContract';

export interface DashboardKpis {
  currentBalance: number; // 現在残高（予測開始時点）
  balanceAfterWindow: number; // ウィンドウ最終月の残高
  minMidMonthBalance: number; // 月中最低残高（ウィンドウ全体）
  totalOperatingBalance: number; // ウィンドウ全体の営業収支合計
}

export function computeDashboardKpis(summaries: MonthlySummary[], openingBalance: number): DashboardKpis {
  const last = summaries[summaries.length - 1];
  return {
    currentBalance: openingBalance,
    balanceAfterWindow: last ? last.closingBalance : openingBalance,
    minMidMonthBalance: Math.min(...summaries.map((s) => s.waterfall.afterPayroll)),
    totalOperatingBalance: summaries.reduce((acc, s) => acc + s.operatingBalance, 0),
  };
}

export interface ShortagePrediction {
  hasNegativeClosingMonth: boolean; // 月末残高マイナス月の発生
  hasSubThreeMillionMonth: boolean; // 月中3M未満発生
  cumulativeCashImpact: number; // 累積キャッシュ影響（最終月残高 - 開始残高）
  recommendedAction: string;
}

export function computeShortagePrediction(summaries: MonthlySummary[], openingBalance: number): ShortagePrediction {
  const minClosing = Math.min(...summaries.map((s) => s.closingBalance));
  const minMidMonth = Math.min(...summaries.map((s) => s.waterfall.afterPayroll));
  const last = summaries[summaries.length - 1];

  let recommendedAction: string;
  if (minMidMonth < 0) recommendedAction = '★資金調達を最優先';
  else if (minMidMonth < 3_000_000) recommendedAction = '融資検討・支出精査';
  else if (minMidMonth < 5_000_000) recommendedAction = '支払サイト交渉';
  else recommendedAction = '通常運転';

  return {
    hasNegativeClosingMonth: minClosing < 0,
    hasSubThreeMillionMonth: minMidMonth < 3_000_000,
    cumulativeCashImpact: (last ? last.closingBalance : openingBalance) - openingBalance,
    recommendedAction,
  };
}

export interface RecommendedActionRow {
  priority: '高' | '中' | '低';
  action: string;
  criteria: string;
  triggered: boolean;
  detail: string;
}

/**
 * 元Excelダッシュボードの「推奨アクション」テーブルの忠実な移植。
 * ③「支払サイト延長交渉」のみ、元の数式が最初の月（Aug/契約マスタ!C19相当）だけを見る
 * 仕様だったため、そのまま踏襲している（ウィンドウ全体のMAXではない）。
 */
export function computeRecommendedActions(summaries: MonthlySummary[]): RecommendedActionRow[] {
  const minMidMonth = Math.min(...summaries.map((s) => s.waterfall.afterPayroll));
  const minClosing = Math.min(...summaries.map((s) => s.closingBalance));
  const firstMonthSubcontract = summaries[0]?.expense.rows.find((r) => r.key === 'subcontract')?.amount ?? 0;

  return [
    {
      priority: '高',
      action: '資金調達検討',
      criteria: '月中最低<¥3M',
      triggered: minMidMonth < 3_000_000,
      detail: '政策金融公庫の追加融資、銀行融資、ビジネスローンを検討',
    },
    {
      priority: '中',
      action: '売掛金早期回収',
      criteria: '月末残高<¥8M',
      triggered: minClosing < 8_000_000,
      detail: '主要顧客に支払サイト短縮を打診（末締翌月末→末締翌月中旬）',
    },
    {
      priority: '中',
      action: '支払サイト延長交渉',
      criteria: '外注費>¥4M/月（初月判定）',
      triggered: Math.abs(firstMonthSubcontract) > 4_000_000,
      detail: '外注エンジニア各社に支払サイト延長を打診（末締翌月末→末締翌々月末）',
    },
    {
      priority: '低',
      action: 'コスト削減',
      criteria: '経常的',
      triggered: true,
      detail: 'SaaS費用の見直し（年払い切替でキャッシュフロー改善）、外注の内製化検討',
    },
    {
      priority: '低',
      action: 'スポット売上獲得',
      criteria: '経常的',
      triggered: true,
      detail: 'スポット案件の年1〜2回の獲得を継続的に狙う',
    },
  ];
}
