/**
 * 実績を「取引先」単位で正しい中分類へ按分するための純粋ロジック。
 * freee実績は勘定科目単位でしか来ないが、売上高・外注費のように同一科目でも取引先によって
 * 実態（継続契約かスポット案件か）が異なる科目は、取引先を照合キーにして中分類を決定する
 * （契約マスタの`取引先`欄を「小分類」として使う）。DB I/Oは呼び出し側（repo/service）が担う。
 */

/** 同一科目でも取引先によって中分類が割れうるため、按分レビューの対象とする中分類。 */
export const ALLOCATION_MANAGED_CATEGORIES = [
  '売上-ランニング',
  '売上-新規',
  '売上-スポット',
  '外注-ランニング',
  '外注-スポット',
  '外注',
] as const;

/** この一覧に含まれるfreee勘定科目は、勘定科目マッピングで一意に中分類が決まらないため、
 *  取引先単位の按分（レビュー）に回す。それ以外の科目は従来通り直接monthly_actualsへ書く。 */
export const COUNTERPARTY_SENSITIVE_FREEE_CATEGORIES = ['売上高', '外注費', '外注費（原価）'];

export interface CounterpartyAllocation {
  yearMonth: string;
  counterparty: string;
  category: string;
  amount: number;
}

/** 全角英数・記号を半角に、空白を除去し、大文字小文字を無視して比較する
 *  （「株式会社MIXI」と「株式会社ＭＩＸＩ」、表記ゆれの吸収用）。 */
export function normalizeCounterparty(s: string): string {
  return s
    .trim()
    .replace(/[！-～]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/\s+/g, '')
    .toLowerCase();
}

/**
 * 取引先名から中分類の候補を提案する。
 * 1. 過去にこの取引先を按分した実績があれば、最新月のカテゴリを優先する
 *    （同じ取引先は毎回同じ配分になりやすいため、レビューの手間を減らす）。
 * 2. 無ければ契約マスタの取引先欄と部分一致で突き合わせる。
 * どちらも無ければnull（呼び出し側でfreee勘定科目のデフォルトマッピング等にフォールバックする）。
 */
export function suggestCategoryForCounterparty(
  counterparty: string,
  priorAllocations: { counterparty: string; category: string; yearMonth: string }[],
  contractCounterparties: { counterparty: string; category: string }[],
): string | null {
  const norm = normalizeCounterparty(counterparty);
  if (!norm) return null;

  const priorMatch = [...priorAllocations]
    .filter((a) => normalizeCounterparty(a.counterparty) === norm)
    .sort((a, b) => b.yearMonth.localeCompare(a.yearMonth))[0];
  if (priorMatch) return priorMatch.category;

  const contractMatch = contractCounterparties.find((c) => {
    const cn = normalizeCounterparty(c.counterparty);
    return cn.length > 0 && (cn === norm || cn.includes(norm) || norm.includes(cn));
  });
  return contractMatch ? contractMatch.category : null;
}

/** 指定月の按分内訳を中分類ごとに合計する。 */
export function sumAllocationsByCategory(
  allocations: CounterpartyAllocation[],
  yearMonth: string,
): Map<string, number> {
  const sums = new Map<string, number>();
  for (const a of allocations) {
    if (a.yearMonth !== yearMonth) continue;
    sums.set(a.category, (sums.get(a.category) ?? 0) + a.amount);
  }
  return sums;
}
