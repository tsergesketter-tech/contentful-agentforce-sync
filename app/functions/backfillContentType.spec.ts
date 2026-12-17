import { describe, expect, it } from 'vitest';
import { pageSize } from './backfillContentType';

describe('backfill pageSize', () => {
  it('keeps Knowledge pages small: one Apex call per entry counts toward the ~20-request cap', () => {
    expect(pageSize(true, 1)).toBe(5);
    expect(pageSize(true, 20)).toBe(5);
  });
  it('sizes Data 360-only pages to about 200 rows', () => {
    expect(pageSize(false, 4)).toBe(50);
    expect(pageSize(false, 10)).toBe(20);
    expect(pageSize(false, 40)).toBe(10);
  });
});
