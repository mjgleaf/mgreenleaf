import { describe, it, expect } from 'vitest';
import { convert, formatNumber, UNIT_CATEGORIES } from './units';

describe('unit converter', () => {
  it('converts within a category', () => {
    expect(convert(2000, 'lbs', 'shortTons')).toBeCloseTo(1, 6);
    expect(convert(1, 'metricTons', 'lbs')).toBeCloseTo(2204.62262, 4);
    expect(convert(1, 'kN', 'lbf')).toBeCloseTo(224.808943, 4);
    expect(convert(12, 'inches', 'ft')).toBeCloseTo(1, 9);
    expect(convert(1, 'bar', 'psi')).toBeCloseTo(14.5037738, 5);
  });
  it('refuses to convert across categories', () => {
    expect(convert(1, 'psi', 'ft')).toBeNull();
    expect(convert(1, 'lbs', 'lbf')).toBeNull();
  });
  it('rejects non-numbers', () => {
    expect(convert('abc', 'lbs', 'kg')).toBeNull();
  });
  it('has 22 units', () => {
    expect(UNIT_CATEGORIES.reduce((n, c) => n + c.units.length, 0)).toBe(22);
  });
  it('formats numbers readably', () => {
    expect(formatNumber(2204.6226218)).toBe('2,204.62');
    expect(formatNumber(0.0005)).toBe('0.0005');
    expect(formatNumber(null)).toBe('—');
  });
});
