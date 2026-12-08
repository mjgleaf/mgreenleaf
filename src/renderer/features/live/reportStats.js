// Statistics for the Customer Center report, computed from recorded rows.
// Each row holds ONE cell's reading plus "Total Load" (the simultaneous total
// at that sample), so total-load figures come from "Total Load" — v1 grouped
// rows by exact millisecond, which put one cell per group and reported a
// single cell's numbers as the "total".
export function reportStats(rows, tags = []) {
  if (!rows?.length) return null;
  const first = rows[0].timestamp;
  const last = rows[rows.length - 1].timestamp;
  const dataTags = [...new Set(rows.map(r => r.Tag || r.tag).filter(Boolean))];
  const order = [...tags.filter(t => t && dataTags.includes(t)), ...dataTags.filter(t => !tags.includes(t))];

  const cells = order.map(tag => {
    let n = 0, sum = 0, min = Infinity, max = -Infinity, peak = 0;
    for (const r of rows) {
      if ((r.Tag || r.tag) !== tag || typeof r.value !== 'number') continue;
      n++; sum += r.value;
      if (r.value < min) min = r.value;
      if (r.value > max) max = r.value;
      if (!r.synthetic && Math.abs(r.value) > Math.abs(peak)) peak = r.value;
    }
    return n ? { tag, samples: n, avg: sum / n, min, max, peak } : null;
  }).filter(Boolean);

  let tn = 0, tsum = 0, tmax = null;
  for (const r of rows) {
    const t = r['Total Load'];
    if (typeof t !== 'number') continue;
    tn++; tsum += t;
    if (tmax === null || Math.abs(t) > Math.abs(tmax)) tmax = t;
  }
  return {
    durationMs: last - first,
    samples: rows.length,
    start: first,
    cells,
    avgTotal: tn ? tsum / tn : 0,
    peakTotal: tmax ?? 0,
  };
}

// The customer-package CSV: one row per sample, the reading in its own cell's
// column (sparse, as in v1) plus the simultaneous total.
export function customerCsv(rows, tags = []) {
  const dataTags = [...new Set(rows.map(r => r.Tag || r.tag).filter(Boolean))];
  const cols = dataTags.length ? dataTags : tags.filter(Boolean);
  const header = ['Timestamp', 'Elapsed (s)', ...cols.map(t => `Cell ${t} (lbs)`), 'Total Load (lbs)'];
  const first = rows[0]?.timestamp || 0;
  const lines = rows.map(r => {
    const tag = r.Tag || r.tag;
    const vals = cols.map(t => (tag === t && typeof r.value === 'number' ? r.value.toFixed(2) : ''));
    const total = typeof r['Total Load'] === 'number' ? r['Total Load'].toFixed(2) : '';
    return [new Date(r.timestamp).toISOString(), ((r.timestamp - first) / 1000).toFixed(1), ...vals, total].join(',');
  });
  return [header.join(','), ...lines].join('\n');
}
