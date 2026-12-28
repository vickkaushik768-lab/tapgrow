import { describe, it, expect } from 'vitest';
import { groupHours, type DayHours } from '../../web/src/lib/hours';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const ORDER = [1, 2, 3, 4, 5, 6, 0];

function week(open: string, close: string): DayHours[] {
  return [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open, close, closed: false }));
}

describe('groupHours', () => {
  it('collapses a week where nothing changes into one row', () => {
    const rows = groupHours(week('12:00', '23:30'), ORDER, DAYS, 1);
    expect(rows).toHaveLength(1);
    expect(rows[0].label).toBe('Monday to Sunday');
    expect(rows[0].text).toBe('12:00 – 23:30');
    expect(rows[0].today).toBe(true);
  });

  it('keeps a genuine exception on its own row', () => {
    const hours = week('12:00', '23:30').map((h) => (h.day === 0 ? { ...h, closed: true } : h));
    const rows = groupHours(hours, ORDER, DAYS, 2);
    expect(rows.map((r) => `${r.label} ${r.text}`)).toEqual([
      'Monday to Saturday 12:00 – 23:30',
      'Sunday Closed',
    ]);
    expect(rows[0].today).toBe(true);
    expect(rows[1].today).toBe(false);
  });

  it('marks today on the row that contains it, not by index', () => {
    const hours = week('09:00', '18:00').map((h) => (h.day === 0 || h.day === 6 ? { ...h, closed: true } : h));
    const rows = groupHours(hours, ORDER, DAYS, 0);
    expect(rows.map((r) => r.label)).toEqual(['Monday to Friday', 'Saturday to Sunday']);
    expect(rows[rows.length - 1].today).toBe(true);
    expect(rows[0].today).toBe(false);
  });

  it('does not merge the same hours when they are not consecutive', () => {
    const hours = week('09:00', '18:00').map((h) => (h.day === 3 ? { ...h, open: '10:00' } : h));
    const rows = groupHours(hours, ORDER, DAYS, 3);
    expect(rows.map((r) => r.label)).toEqual([
      'Monday to Tuesday', 'Wednesday', 'Thursday to Sunday',
    ]);
  });

  it('has nothing to show for no hours', () => {
    expect(groupHours(null, ORDER, DAYS, 1)).toEqual([]);
    expect(groupHours([], ORDER, DAYS, 1)).toEqual([]);
  });
});
