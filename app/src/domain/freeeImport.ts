/** freee会計の月次損益レポートCSV（勘定科目別セクション）の解析。純粋な文字列処理のみ、I/Oなし。 */

export interface FreeeMonthlyAmount {
  freeeCategory: string;
  yearMonth: string; // 'YYYY-MM'
  amount: number; // 符号あり（freeeのP/Lは収益+/費用-で、当アプリのmonthly_actualsと同じ規約）
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      result.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  result.push(cur);
  return result;
}

/**
 * freeeの「損益レポート」CSVは「取引先」「品目」「勘定科目」の3セクションが縦に並んだ構成。
 * 中分類(contracts.category)との対応付けが最も明確な「勘定科目」セクションのみを読み取る。
 * 各セクションは "見出しラベル","YYYY-MM",...,"合計 (...)" というヘッダー行で始まり、
 * ラベルが空または「合計」になった行で終端する。
 */
export function parseFreeeAccountSection(csvText: string): FreeeMonthlyAmount[] {
  const lines = csvText.split(/\r?\n/).filter((l) => l.length > 0);
  const rows = lines.map(parseCsvLine);

  const headerIdx = rows.findIndex((r) => r[0] === '勘定科目');
  if (headerIdx === -1) {
    throw new Error('「勘定科目」セクションが見つかりません（freeeの損益レポートCSVではありません）');
  }
  const header = rows[headerIdx]!;

  const monthCols: { index: number; month: string }[] = [];
  for (let i = 1; i < header.length; i += 1) {
    const cell = header[i];
    if (cell && /^\d{4}-\d{2}$/.test(cell)) {
      monthCols.push({ index: i, month: cell });
    }
  }
  if (monthCols.length === 0) {
    throw new Error('月別列（YYYY-MM）が見つかりません');
  }

  const results: FreeeMonthlyAmount[] = [];
  for (let r = headerIdx + 1; r < rows.length; r += 1) {
    const row = rows[r]!;
    const label = row[0];
    if (!label || label === '合計') break;

    for (const { index, month } of monthCols) {
      const raw = row[index];
      if (raw === undefined) continue;
      const amount = Number(raw);
      if (!Number.isFinite(amount) || amount === 0) continue; // 0円は「未発生/未確定」として扱いスキップ
      results.push({ freeeCategory: label, yearMonth: month, amount });
    }
  }
  return results;
}
