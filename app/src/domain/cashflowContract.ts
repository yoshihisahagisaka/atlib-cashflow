import { compareYearMonth, monthOf, type YearMonth } from '../lib/monthUtils';

// 元Excelの実データには「財務」（借入返済-元金/利息など）も大分類として存在する。
// 金額の符号判定は「入金」のときのみ+、それ以外（出金/財務）は-（元の数式 IF($B6="入金",...) と同じ挙動）。
export type MajorCategory = '入金' | '出金' | '財務';
export type Frequency = '単発' | '月次' | '四半期' | '年次';
export type ContractStatus = '稼働中' | '予定' | '終了予定' | '停止';

export interface Contract {
  id: number;
  majorCategory: MajorCategory;
  category: string;
  counterparty: string;
  amount: number; // 円・税込、常に0以上（符号はmajorCategoryが決める）
  frequency: Frequency;
  startMonth: YearMonth;
  endMonth: YearMonth | null;
  status: ContractStatus;
}

function sign(major: MajorCategory): 1 | -1 {
  return major === '入金' ? 1 : -1;
}

/**
 * 契約マスタの月別金額計算式の忠実な移植（元Excel M6セル等の数式と同一ロジック）。
 * 戻り値は符号あり（入金+ / 出金-）。
 *
 * 移植時に確認済みの仕様（元Excelの挙動をそのまま踏襲）:
 * - 「単発」は終了月(endMonth)を一切見ない。開始月と完全一致する月のみ発火する。
 * - ステータス「予定」「終了予定」は計算に影響しない（表示ラベルのみ）。
 *   実際のON/OFFはstartMonth/endMonthの範囲だけで決まる。「停止」だけが常に0にする。
 */
export function computeMonthlyAmount(contract: Contract, targetMonth: YearMonth): number {
  if (contract.status === '停止') return 0;

  const signedAmount = sign(contract.majorCategory) * contract.amount;

  const withinWindow = (): boolean => {
    if (compareYearMonth(targetMonth, contract.startMonth) < 0) return false;
    if (contract.endMonth && compareYearMonth(targetMonth, contract.endMonth) > 0) return false;
    return true;
  };

  switch (contract.frequency) {
    case '単発':
      return targetMonth === contract.startMonth ? signedAmount : 0;

    case '年次':
      if (monthOf(targetMonth) === monthOf(contract.startMonth) && withinWindow()) return signedAmount;
      return 0;

    case '四半期': {
      const phaseMatches = ((monthOf(targetMonth) - monthOf(contract.startMonth) + 12) % 3) === 0;
      return withinWindow() && phaseMatches ? signedAmount : 0;
    }

    case '月次':
    default:
      return withinWindow() ? signedAmount : 0;
  }
}

/** category -> yearMonth -> 符号あり合計額 */
export type CategoryMonthlyTotals = Record<string, Record<YearMonth, number>>;

export function computeCategoryTotals(contracts: Contract[], months: YearMonth[]): CategoryMonthlyTotals {
  const totals: CategoryMonthlyTotals = {};
  for (const contract of contracts) {
    if (!totals[contract.category]) {
      totals[contract.category] = {};
      for (const m of months) totals[contract.category]![m] = 0;
    }
    const row = totals[contract.category]!;
    for (const m of months) {
      row[m] = (row[m] ?? 0) + computeMonthlyAmount(contract, m);
    }
  }
  return totals;
}

function categoryAmount(totals: CategoryMonthlyTotals, category: string, month: YearMonth): number {
  return totals[category]?.[month] ?? 0;
}

export interface ActualAmount {
  yearMonth: YearMonth;
  category: string;
  amount: number; // 符号あり（入金+ / 出金-）
}

/**
 * 契約マスタから計算した予測（forecastTotals）に、記録済みの実績（actuals）を科目×月単位で
 * 上書きマージする。実績が入っている科目×月はforecastではなくactualの値を使うようになる
 * （「入力すればするほど精度が上がる」ローリング予測にするための仕組み）。
 * どの科目×月が実績由来かは actualCells（"yearMonth|category" のSet）で返す。
 */
export function mergeActualsIntoTotals(
  forecastTotals: CategoryMonthlyTotals,
  actuals: ActualAmount[],
): { merged: CategoryMonthlyTotals; actualCells: Set<string> } {
  const merged: CategoryMonthlyTotals = {};
  for (const category of Object.keys(forecastTotals)) {
    merged[category] = { ...forecastTotals[category] };
  }
  const actualCells = new Set<string>();
  for (const a of actuals) {
    if (!merged[a.category]) merged[a.category] = {};
    merged[a.category]![a.yearMonth] = a.amount;
    actualCells.add(`${a.yearMonth}|${a.category}`);
  }
  return { merged, actualCells };
}

// 元Excel「月次資金繰り表」の行構成に対応するカテゴリのグルーピング。
export const INCOME_CATEGORY_GROUPS = {
  running: ['売上-ランニング', '売上-新規'],
  spot: ['売上-スポット'],
  grant: ['助成金'],
  misc: ['未分類入金'],
} as const;

// Freeeの「雑収入」「受取配当金」など、売上以外で個別に把握したい収入科目。
// 中分類はFreee勘定科目と1対1（集約しない）方針のため、専用グループは作らずリストのみ持つ。
export const EXTRA_INCOME_CATEGORIES = ['雑収入', '受取配当金'] as const;

export interface ExpenseCategoryRow {
  key: string;
  label: string;
  categories: readonly string[];
}

// 中分類は原則Freee勘定科目と1対1（集約しない）。既存の集約カテゴリ（社会保険料・給与・固定費・外注）は
// 過去データを壊さないため残し、契約マスタ側で管理者が随時新カテゴリへ手動移行する想定。
// 配列の並び順＝画面表示順（変動費/固定費のグループ内ではCOGS系→人件費→設備費→管理費の順）。
export const EXPENSE_CATEGORY_ROWS: ExpenseCategoryRow[] = [
  // レガシー（集約済み、未再分類の受け皿）
  { key: 'socialInsurance', label: '社会保険料', categories: ['社会保険料'] },
  { key: 'cardMonthly', label: 'カード決済（月次経常）', categories: ['カード-月次'] },
  { key: 'cardAnnual', label: 'カード決済（年払い）', categories: ['カード-年払い'] },
  { key: 'withholdingTax', label: '源泉所得税・住民税', categories: ['税金-源泉住民'] },
  { key: 'payroll', label: '給与・役員報酬（未分類）', categories: ['給与'] },
  { key: 'rent', label: '地代家賃・オフィス費+通信費（未分類）', categories: ['固定費'] },
  { key: 'consumptionTax', label: '消費税納付', categories: ['税金-消費税'] },
  { key: 'corporateTax', label: '法人税等・その他税金', categories: ['税金-法人税'] },
  { key: 'miscExpense', label: '未分類出金', categories: ['未分類出金'] },
  // 外注（取引先別振り分け対象。「外注」は未再分類の受け皿）
  { key: 'subcontractRunning', label: '外注エンジニア費（ランニング）', categories: ['外注-ランニング'] },
  { key: 'subcontractSpot', label: '外注エンジニア費（スポット）', categories: ['外注-スポット'] },
  { key: 'subcontractUnclassified', label: '外注エンジニア費（未分類）', categories: ['外注'] },
  // 変動費（COGS系）
  { key: 'cogsPurchase', label: '仕入高', categories: ['仕入高'] },
  { key: 'cogsShipping', label: '荷造運賃', categories: ['荷造運賃'] },
  // 固定費（人件費）
  { key: 'salary', label: '給料手当', categories: ['給料手当'] },
  { key: 'executiveComp', label: '役員報酬', categories: ['役員報酬'] },
  { key: 'bonus', label: '賞与', categories: ['賞与'] },
  { key: 'executiveBonus', label: '役員賞与', categories: ['役員賞与'] },
  { key: 'statutoryWelfare', label: '法定福利費', categories: ['法定福利費'] },
  // 固定費（設備・オフィス関連）
  { key: 'rentFreee', label: '地代家賃', categories: ['地代家賃'] },
  { key: 'communication', label: '通信費', categories: ['通信費'] },
  { key: 'insurance', label: '保険料', categories: ['保険料'] },
  { key: 'lease', label: 'リース料', categories: ['リース料'] },
  { key: 'depreciation', label: '減価償却費', categories: ['減価償却費'] },
  // 固定費（一般管理費）
  { key: 'advertising', label: '広告宣伝費', categories: ['広告宣伝費'] },
  { key: 'entertainment', label: '交際費', categories: ['交際費'] },
  { key: 'meeting', label: '会議費', categories: ['会議費'] },
  { key: 'travel', label: '旅費交通費', categories: ['旅費交通費'] },
  { key: 'training', label: '研修費', categories: ['研修費'] },
  { key: 'welfare', label: '福利厚生費', categories: ['福利厚生費'] },
  { key: 'supplies', label: '消耗品費', categories: ['消耗品費'] },
  { key: 'dues', label: '諸会費', categories: ['諸会費'] },
  { key: 'fuel', label: '燃料費', categories: ['燃料費'] },
  { key: 'misc', label: '雑費', categories: ['雑費'] },
  { key: 'taxesAndDues', label: '租税公課', categories: ['租税公課'] },
  { key: 'commission', label: '支払手数料', categories: ['支払手数料'] },
];

export const FINANCE_CATEGORY_GROUPS = {
  borrowingIncome: ['借入金'],
  principalRepayment: ['借入返済-元金'],
  interest: ['借入返済-利息'],
} as const;

// 中分類分割後もwaterfall・STRAC図の「人件費」内訳が壊れないよう、複数カテゴリを束ねて参照する一覧。
export const SOCIAL_INSURANCE_CATEGORIES = ['社会保険料', '法定福利費'];
export const PAYROLL_CATEGORIES = ['給与', '給料手当', '役員報酬', '賞与', '役員賞与'];

export type DangerLevel = 'shortage' | 'critical' | 'danger' | 'caution' | 'safe';

export const DANGER_LABELS: Record<DangerLevel, string> = {
  shortage: '⛔ショート',
  critical: '⛔緊急',
  danger: '🔴危険',
  caution: '🟡注意',
  safe: '🟢安全',
};

/** 月次資金繰り表の「月中最低残高判定」（<0の分岐なし。日次側はjudgeDailyDangerLevelを使う）。 */
export function judgeMonthlyDangerLevel(minBalance: number): DangerLevel {
  if (minBalance < 3_000_000) return 'critical';
  if (minBalance < 5_000_000) return 'danger';
  if (minBalance < 8_000_000) return 'caution';
  return 'safe';
}

/** 日次キャッシュ推移の判定（残高マイナスの「⛔ショート」分岐が追加である点が月次判定と異なる）。 */
export function judgeDailyDangerLevel(balance: number): DangerLevel {
  if (balance < 0) return 'shortage';
  return judgeMonthlyDangerLevel(balance);
}

export interface MonthlyWaterfall {
  afterOpeningBalance: number; // 月初残高(1日)
  afterSocialInsurance: number; // 社会保険料引落後(1-2日)
  afterPayroll: number; // 給与支払後(25日)★月中最低残高
  afterReceivables: number; // 売掛金入金後(27日頃)
  monthEndBalance: number; // 月末支払後(=月末残高)
}

function computeWaterfall(
  categoryTotals: CategoryMonthlyTotals,
  month: YearMonth,
  openingBalance: number,
  monthEndBalance: number,
): MonthlyWaterfall {
  const afterOpeningBalance = openingBalance;
  const afterSocialInsurance =
    afterOpeningBalance +
    SOCIAL_INSURANCE_CATEGORIES.reduce((acc, c) => acc + categoryAmount(categoryTotals, c, month), 0);
  const afterPayroll =
    afterSocialInsurance +
    categoryAmount(categoryTotals, '税金-源泉住民', month) +
    PAYROLL_CATEGORIES.reduce((acc, c) => acc + categoryAmount(categoryTotals, c, month), 0);
  const afterReceivables =
    afterPayroll +
    INCOME_CATEGORY_GROUPS.running.reduce((acc, c) => acc + categoryAmount(categoryTotals, c, month), 0) +
    categoryAmount(categoryTotals, '売上-スポット', month) +
    categoryAmount(categoryTotals, '助成金', month) +
    categoryAmount(categoryTotals, '未分類入金', month);

  return { afterOpeningBalance, afterSocialInsurance, afterPayroll, afterReceivables, monthEndBalance };
}

export interface ExpenseRowResult {
  key: string;
  label: string;
  amount: number; // 符号あり（出金なので通常マイナス）
  categories: readonly string[]; // この行を構成する中分類（UI側で実績バッジ判定に使う）
}

export interface MonthlySummary {
  yearMonth: YearMonth;
  openingBalance: number;
  income: {
    running: number;
    spot: number;
    grant: number;
    misc: number;
    extra: { category: string; amount: number }[]; // 雑収入・受取配当金等、個別把握したいその他収入
    total: number;
  };
  expense: { rows: ExpenseRowResult[]; total: number };
  operatingBalance: number; // 営業収支
  finance: { borrowingIncome: number; principalRepayment: number; interest: number; total: number };
  closingBalance: number; // 月末残高
  waterfall: MonthlyWaterfall;
  dangerLevel: DangerLevel; // 月中最低残高(afterPayroll)に基づく判定
  actualCategories: string[]; // この月で予測ではなく実績値を使った中分類（UI側でバッジ表示するため）
}

/**
 * 12ヶ月分（任意ウィンドウ）の月次資金繰り表を計算する。元Excel「月次資金繰り表」シートの
 * 全行を再現する。openingBalanceは forecast_settings.opening_balance（前月繰越残高の起点）。
 * actualsを渡すと、記録済みの科目×月は契約マスタの予測値ではなく実績値で計算する
 * （ローリング予測: 時間が経ち実績が入力されるほど精度が上がる）。
 */
export function computeMonthlySummaries(
  contracts: Contract[],
  months: YearMonth[],
  openingBalance: number,
  actuals: ActualAmount[] = [],
): MonthlySummary[] {
  const forecastTotals = computeCategoryTotals(contracts, months);
  const { merged: categoryTotals, actualCells } = mergeActualsIntoTotals(forecastTotals, actuals);
  const results: MonthlySummary[] = [];
  let carryBalance = openingBalance;

  for (const month of months) {
    const sumCategories = (categories: readonly string[]): number =>
      categories.reduce((acc, c) => acc + categoryAmount(categoryTotals, c, month), 0);
    const actualCategoriesThisMonth = [...actualCells]
      .filter((k) => k.startsWith(`${month}|`))
      .map((k) => k.slice(month.length + 1));

    const runningIncome = sumCategories(INCOME_CATEGORY_GROUPS.running);
    const spotIncome = sumCategories(INCOME_CATEGORY_GROUPS.spot);
    const grantIncome = sumCategories(INCOME_CATEGORY_GROUPS.grant);
    const miscIncome = sumCategories(INCOME_CATEGORY_GROUPS.misc);
    const extraIncome = EXTRA_INCOME_CATEGORIES.map((category) => ({
      category,
      amount: categoryAmount(categoryTotals, category, month),
    }));
    const extraIncomeTotal = extraIncome.reduce((acc, e) => acc + e.amount, 0);
    const incomeTotal = runningIncome + spotIncome + grantIncome + miscIncome + extraIncomeTotal;

    const expenseRows: ExpenseRowResult[] = EXPENSE_CATEGORY_ROWS.map((row) => ({
      key: row.key,
      label: row.label,
      amount: sumCategories(row.categories),
      categories: row.categories,
    }));
    const expenseTotal = expenseRows.reduce((acc, r) => acc + r.amount, 0);

    const operatingBalance = incomeTotal + expenseTotal;

    const borrowingIncome = sumCategories(FINANCE_CATEGORY_GROUPS.borrowingIncome);
    const principalRepayment = sumCategories(FINANCE_CATEGORY_GROUPS.principalRepayment);
    const interest = sumCategories(FINANCE_CATEGORY_GROUPS.interest);
    const financeTotal = borrowingIncome + principalRepayment + interest;

    const openingForMonth = carryBalance;
    const closingBalance = openingForMonth + operatingBalance + financeTotal;
    const waterfall = computeWaterfall(categoryTotals, month, openingForMonth, closingBalance);
    const dangerLevel = judgeMonthlyDangerLevel(waterfall.afterPayroll);

    results.push({
      yearMonth: month,
      openingBalance: openingForMonth,
      income: {
        running: runningIncome,
        spot: spotIncome,
        grant: grantIncome,
        misc: miscIncome,
        extra: extraIncome,
        total: incomeTotal,
      },
      expense: { rows: expenseRows, total: expenseTotal },
      operatingBalance,
      finance: { borrowingIncome, principalRepayment, interest, total: financeTotal },
      closingBalance,
      waterfall,
      dangerLevel,
      actualCategories: actualCategoriesThisMonth,
    });

    carryBalance = closingBalance;
  }

  return results;
}
