import { describe, expect, it } from 'vitest';
import { formatDateTime, isOnOrBeforeJakartaDay, toJakartaDateKey } from '../src/lib/date.ts';

describe('formatDateTime', () => {
  it('shows Jakarta time with Indonesian month names', () => {
    expect(formatDateTime(new Date('2026-11-30T09:55:00Z'))).toBe('30 Nov 2026, 16:55 WIB');
    expect(formatDateTime(new Date('2026-08-17T03:05:00Z'))).toBe('17 Agu 2026, 10:05 WIB');
  });

  it('rolls over to the next day after 17:00 UTC', () => {
    expect(formatDateTime(new Date('2026-12-31T17:30:00Z'))).toBe('1 Jan 2027, 00:30 WIB');
  });

  it('rejects invalid dates', () => {
    expect(() => formatDateTime(new Date('nope'))).toThrow(RangeError);
  });
});

describe('toJakartaDateKey', () => {
  it('uses the Jakarta calendar day, not UTC', () => {
    expect(toJakartaDateKey(new Date('2026-04-06T16:59:59Z'))).toBe('2026-04-06');
    expect(toJakartaDateKey(new Date('2026-04-06T17:00:00Z'))).toBe('2026-04-07');
  });
});

describe('isOnOrBeforeJakartaDay', () => {
  it('stays valid until midnight WIB on the last day', () => {
    expect(isOnOrBeforeJakartaDay(new Date('2027-12-31T16:59:59Z'), '2027-12-31')).toBe(true);
    expect(isOnOrBeforeJakartaDay(new Date('2027-12-31T17:00:00Z'), '2027-12-31')).toBe(false);
  });

  it('rejects malformed days', () => {
    expect(() => isOnOrBeforeJakartaDay(new Date(), '31/12/2027')).toThrow(RangeError);
  });
});
