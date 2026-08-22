import { parseYearMonth, type YearMonth } from '../lib/monthUtils';
import { computeCategoryTotals, judgeDailyDangerLevel, type Contract, type DangerLevel } from './cashflowContract';

export type PayDayRuleType = 'start_of_month' | 'fixed_day' | 'end_of_month';

export interface CategoryPayDayRule {
  category: string;
  dayRuleType: PayDayRuleType;
  dayOfMonth: number | null;
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function resolveDay(rule: CategoryPayDayRule | undefined, year: number, month: number): number {
  if (!rule) return daysInMonth(year, month); // ルール未設定のカテゴリは月末扱い
  switch (rule.dayRuleType) {
    case 'start_of_month':
      return 1;
    case 'fixed_day':
      return Math.min(rule.dayOfMonth ?? 1, daysInMonth(year, month));
    case 'end_of_month':
    default:
      return daysInMonth(year, month);
  }
}

export interface DailyEvent {
  date: string; // 'YYYY-MM-DD'
  category: string | null;
  label: string;
  inAmount: number;
  outAmount: number;
  source: 'auto' | 'manual';
  overridesKey: string | null; // 自動生成イベントを一意に指す決定的キー（手動上書き/抑制の対象特定用）
  manualEntryId?: number;
  note?: string | null;
}

export function autoEventKey(date: string, category: string): string {
  return `${date}:${category}`;
}

/**
 * 契約マスタ＋中分類ごとの引落/入金日ルールから、指定月の日次イベントをカテゴリ単位で自動生成する
 * （元Excel「日次キャッシュ推移」の自動版。カテゴリ内の個別契約は合算して1イベントにする）。
 */
export function generateAutoDailyEvents(
  contracts: Contract[],
  rules: CategoryPayDayRule[],
  month: YearMonth,
): DailyEvent[] {
  const { year, month: m } = parseYearMonth(month);
  const totals = computeCategoryTotals(contracts, [month]);
  const ruleByCategory = new Map(rules.map((r) => [r.category, r]));

  const events: DailyEvent[] = [];
  for (const [category, byMonth] of Object.entries(totals)) {
    const amount = byMonth[month] ?? 0;
    if (amount === 0) continue;
    const day = resolveDay(ruleByCategory.get(category), year, m);
    const date = `${year}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    events.push({
      date,
      category,
      label: category,
      inAmount: amount > 0 ? amount : 0,
      outAmount: amount < 0 ? -amount : 0,
      source: 'auto',
      overridesKey: autoEventKey(date, category),
    });
  }
  return events.sort((a, b) => a.date.localeCompare(b.date));
}

export interface ManualEntry {
  id: number;
  eventDate: string;
  action: 'override' | 'add' | 'suppress';
  overridesKey: string | null;
  category: string | null;
  label: string;
  inAmount: number;
  outAmount: number;
  note: string | null;
}

/**
 * 自動生成イベントと手動エントリ（上書き/追加/抑制）をマージする（ハイブリッド方式のコア）。
 * override/suppressはoverridesKeyで対象の自動イベントを特定し、addは無条件で追加する。
 */
export function mergeWithManualEntries(autoEvents: DailyEvent[], manualEntries: ManualEntry[]): DailyEvent[] {
  const suppressedKeys = new Set(
    manualEntries.filter((e) => e.action === 'suppress' && e.overridesKey).map((e) => e.overridesKey as string),
  );
  const overridesByKey = new Map(
    manualEntries.filter((e) => e.action === 'override' && e.overridesKey).map((e) => [e.overridesKey as string, e]),
  );

  const merged: DailyEvent[] = [];
  for (const ev of autoEvents) {
    if (ev.overridesKey && suppressedKeys.has(ev.overridesKey)) continue;
    const override = ev.overridesKey ? overridesByKey.get(ev.overridesKey) : undefined;
    if (override) {
      merged.push({
        date: override.eventDate,
        category: override.category,
        label: override.label,
        inAmount: override.inAmount,
        outAmount: override.outAmount,
        source: 'manual',
        overridesKey: override.overridesKey,
        manualEntryId: override.id,
        note: override.note,
      });
    } else {
      merged.push(ev);
    }
  }

  for (const e of manualEntries) {
    if (e.action === 'add') {
      merged.push({
        date: e.eventDate,
        category: e.category,
        label: e.label,
        inAmount: e.inAmount,
        outAmount: e.outAmount,
        source: 'manual',
        overridesKey: null,
        manualEntryId: e.id,
        note: e.note,
      });
    }
  }

  return merged.sort((a, b) => a.date.localeCompare(b.date));
}

export interface DailyBalancePoint extends DailyEvent {
  balance: number;
  dangerLevel: DangerLevel;
}

/** 日次残高を積み上げ、日次版の判定（残高<0の⛔ショート分岐あり）を付与する。 */
export function computeDailyBalances(events: DailyEvent[], openingBalance: number): DailyBalancePoint[] {
  let balance = openingBalance;
  return events.map((ev) => {
    balance = balance + ev.inAmount - ev.outAmount;
    return { ...ev, balance, dangerLevel: judgeDailyDangerLevel(balance) };
  });
}
