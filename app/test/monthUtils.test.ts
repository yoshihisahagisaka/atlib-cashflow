import { describe, expect, it } from 'vitest';
import { addMonths, compareYearMonth, monthOf, monthsInWindow } from '../src/lib/monthUtils';

describe('monthUtils', () => {
  it('addMonths handles year rollover forward', () => {
    expect(addMonths('2026-11', 3)).toBe('2027-02');
  });

  it('addMonths handles year rollover backward', () => {
    expect(addMonths('2026-01', -2)).toBe('2025-11');
  });

  it('compareYearMonth orders correctly across year boundary', () => {
    expect(compareYearMonth('2026-12', '2027-01')).toBeLessThan(0);
    expect(compareYearMonth('2027-01', '2026-12')).toBeGreaterThan(0);
    expect(compareYearMonth('2026-08', '2026-08')).toBe(0);
  });

  it('monthOf extracts the month number', () => {
    expect(monthOf('2026-08')).toBe(8);
    expect(monthOf('2027-01')).toBe(1);
  });

  it('monthsInWindow builds a 12-month rolling window', () => {
    const months = monthsInWindow('2026-08', 12);
    expect(months).toHaveLength(12);
    expect(months[0]).toBe('2026-08');
    expect(months[11]).toBe('2027-07');
  });
});
