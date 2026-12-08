// Unit converter tables. Each category converts through a base unit
// (kg, kgf, m, Pa). Conversion is only offered inside one category —
// v1 let you "convert" psi to feet and silently produced nonsense.

export const UNIT_CATEGORIES = [
  {
    id: 'weight', label: 'Weight', base: 'kg', units: [
      { id: 'lbs', label: 'Pounds', short: 'lbs', f: 0.45359237 },
      { id: 'kg', label: 'Kilograms', short: 'kg', f: 1 },
      { id: 'shortTons', label: 'Short tons (US)', short: 'sh tn', f: 907.18474 },
      { id: 'metricTons', label: 'Metric tonnes', short: 't', f: 1000 },
      { id: 'longTons', label: 'Long tons (UK)', short: 'LT', f: 1016.0469088 },
      { id: 'oz', label: 'Ounces', short: 'oz', f: 0.028349523125 },
      { id: 'g', label: 'Grams', short: 'g', f: 0.001 },
    ],
  },
  {
    id: 'force', label: 'Force', base: 'kgf', units: [
      { id: 'kN', label: 'Kilonewtons', short: 'kN', f: 101.9716213 },
      { id: 'N', label: 'Newtons', short: 'N', f: 0.1019716213 },
      { id: 'lbf', label: 'Pounds-force', short: 'lbf', f: 0.45359237 },
      { id: 'kgf', label: 'Kilograms-force', short: 'kgf', f: 1 },
    ],
  },
  {
    id: 'length', label: 'Length', base: 'm', units: [
      { id: 'ft', label: 'Feet', short: 'ft', f: 0.3048 },
      { id: 'm', label: 'Meters', short: 'm', f: 1 },
      { id: 'inches', label: 'Inches', short: 'in', f: 0.0254 },
      { id: 'cm', label: 'Centimeters', short: 'cm', f: 0.01 },
      { id: 'mm', label: 'Millimeters', short: 'mm', f: 0.001 },
      { id: 'yd', label: 'Yards', short: 'yd', f: 0.9144 },
    ],
  },
  {
    id: 'pressure', label: 'Pressure', base: 'Pa', units: [
      { id: 'psi', label: 'PSI', short: 'psi', f: 6894.757293 },
      { id: 'bar', label: 'Bar', short: 'bar', f: 100000 },
      { id: 'pa', label: 'Pascals', short: 'Pa', f: 1 },
      { id: 'kpa', label: 'Kilopascals', short: 'kPa', f: 1000 },
      { id: 'mpa', label: 'Megapascals', short: 'MPa', f: 1e6 },
    ],
  },
];

export function findUnit(id) {
  for (const c of UNIT_CATEGORIES) {
    const u = c.units.find(x => x.id === id);
    if (u) return { ...u, category: c.id };
  }
  return null;
}

export function convert(value, fromId, toId) {
  const from = findUnit(fromId), to = findUnit(toId);
  const v = Number(value);
  if (!from || !to || from.category !== to.category || !Number.isFinite(v)) return null;
  return (v * from.f) / to.f;
}

// Up to 6 significant digits, no exponent for everyday magnitudes, thousands separators.
export function formatNumber(n) {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  if (n === 0) return '0';
  const abs = Math.abs(n);
  if (abs >= 1e12 || abs < 1e-6) return n.toExponential(4);
  const decimals = Math.max(0, Math.min(8, 5 - Math.floor(Math.log10(abs))));
  return n.toLocaleString('en-US', { maximumFractionDigits: decimals });
}
