import { useEffect, useMemo, useState, forwardRef } from 'react';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, Brush, ReferenceLine,
} from 'recharts';
import { Button, Field, Input, Popover, Segmented, Checkbox } from './index';

export const MAX_CHART_POINTS = 500;

// Read the theme tokens as concrete colours (SVG presentation attributes can't
// use CSS variables reliably) and refresh when the theme flips.
export function useThemeColors() {
  const read = () => {
    const cs = getComputedStyle(document.documentElement);
    const v = (n) => cs.getPropertyValue(n).trim();
    return {
      text: v('--text'), muted: v('--muted'), line: v('--line'), surface: v('--surface'), surface2: v('--surface-2'),
      brand: v('--brand'), gold: v('--gold'), bad: v('--bad'), ok: v('--ok'), info: v('--info'),
      series: Array.from({ length: 10 }, (_, i) => v(`--series-${i + 1}`)),
    };
  };
  const [c, setC] = useState(read);
  useEffect(() => {
    const mo = new MutationObserver(() => setC(read()));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => mo.disconnect();
  }, []);
  return c;
}

/** Tick formatter for a time axis: enough decimals that ticks across `range` don't repeat. */
export function timeTickFormatter(range) {
  const r = Math.abs(Number(range)) || 0;
  const d = r > 0 ? Math.max(0, Math.min(3, 1 - Math.floor(Math.log10(r)))) : 1;
  return v => Number(v).toFixed(d);
}

export const unitFactor = (u) => (u === 'tons' ? 1 / 2000 : 1);
export const unitLabel = (u) => (u === 'tons' ? 'short tons' : 'lbs');

// Bucket per-packet rows (one cell per row) into chart points with a column
// per tag, carrying the last known value of the other cells forward.
export function buildLiveChart(rows, displayUnit, xUnit, bucketMs = 250) {
  if (!rows?.length) return [];
  const grouped = [];
  let cur = null, curTime = null;
  const last = {};
  const uf = unitFactor(displayUnit);
  const tf = xUnit === 'hour' ? 1 / 3600000 : 1 / 60000;
  for (const p of rows) {
    const tag = p.Tag || p.tag;
    if (!tag) continue;
    const val = p.value * uf;
    last[tag] = val;
    const t = Math.floor(p['Elapsed (ms)'] / bucketMs) * bucketMs;
    if (!cur || curTime !== t) {
      cur = { elapsed: p['Elapsed (ms)'] * tf, ...last };
      curTime = t;
      grouped.push(cur);
    }
    cur[tag] = val;
  }
  if (grouped.length <= MAX_CHART_POINTS) return grouped;
  const step = Math.ceil(grouped.length / MAX_CHART_POINTS);
  const out = [];
  for (let i = 0; i < grouped.length; i += step) out.push(grouped[i]);
  if (out[out.length - 1] !== grouped[grouped.length - 1]) out.push(grouped[grouped.length - 1]);
  return out;
}

const DASHES = ['0', '8 3', '3 3'];
const WIDTHS = [2.5, 2, 1.5];

/**
 * Live / recorded load chart.
 * props: rows, tags, tagNames, markers, displayUnit, onUnitChange, xUnit, onXUnitChange, wll (lbs), height, title, subtitle
 */
const LoadChart = forwardRef(function LoadChart({
  rows, tags = [], tagNames = {}, markers = [], displayUnit = 'lbs', onUnitChange, xUnit = 'min', onXUnitChange,
  wll = 0, height = 340, title = 'Load over time', subtitle, extraActions,
}, ref) {
  const c = useThemeColors();
  const [scale, setScale] = useState('auto');
  const [fixedDuration, setFixedDuration] = useState(120);
  const [target, setTarget] = useState('');
  const [yMin, setYMin] = useState('');
  const [yMax, setYMax] = useState('');
  const [style, setStyle] = useState({}); // tag -> { color, dashed }

  const data = useMemo(() => buildLiveChart(rows, displayUnit, xUnit), [rows, rows?.length, displayUnit, xUnit]);
  const activeTags = tags.filter(Boolean);
  const uf = unitFactor(displayUnit);
  const targetVal = parseFloat(target);
  const wllVal = wll > 0 ? wll * uf : NaN;
  const decimals = displayUnit === 'tons' ? 3 : 1;
  const tf = xUnit === 'hour' ? 1 / 3600000 : 1 / 60000;

  const yDomain = scale === 'fixed'
    ? [0, Math.max(isNaN(targetVal) ? 0 : targetVal, isNaN(wllVal) ? 0 : wllVal) * 1.1 || 'auto']
    : [yMin === '' ? 'auto' : parseFloat(yMin), yMax === '' ? 'auto' : parseFloat(yMax)];

  const colorOf = (tag, i) => style[tag]?.color || c.series[i % c.series.length];

  return (
    <section className="o-card chart-card" ref={ref}>
      <div className="chart-head">
        <div style={{ minWidth: 0 }}>
          <h3>{title}</h3>
          {subtitle && <div className="o-muted" style={{ fontSize: 12 }}>{subtitle}</div>}
        </div>
        <div className="o-spacer" />
        {onUnitChange && <Segmented value={displayUnit} onChange={onUnitChange} options={[{ value: 'lbs', label: 'lbs' }, { value: 'tons', label: 'tons' }]} />}
        {onXUnitChange && <Segmented value={xUnit} onChange={onXUnitChange} options={[{ value: 'min', label: 'min' }, { value: 'hour', label: 'hours' }]} />}
        <Popover trigger={({ toggle, open }) => <Button size="sm" variant={open ? undefined : 'ghost'} icon="settings" iconRight="chevronDown" onClick={toggle}>Graph options</Button>}>
          <div className="o-col" style={{ gap: 12, width: 300 }}>
            <Field label="Scale">
              <Segmented value={scale} onChange={setScale} options={[{ value: 'auto', label: 'Auto' }, { value: 'fixed', label: 'Fixed window' }]} />
            </Field>
            {scale === 'fixed' ? (
              <Field label={`Window length (${xUnit === 'hour' ? 'hours' : 'minutes'})`}>
                <Input size="sm" type="number" min={1} value={fixedDuration} onChange={e => setFixedDuration(parseInt(e.target.value, 10) || 1)} />
              </Field>
            ) : (
              <div className="o-grid cols-2" style={{ gap: 8 }}>
                <Field label={`Y min (${displayUnit})`}><Input size="sm" type="number" placeholder="auto" value={yMin} onChange={e => setYMin(e.target.value)} /></Field>
                <Field label={`Y max (${displayUnit})`}><Input size="sm" type="number" placeholder="auto" value={yMax} onChange={e => setYMax(e.target.value)} /></Field>
              </div>
            )}
            <Field label={`Target line (${displayUnit})`} hint="The WLL line follows the overload alarm setting.">
              <Input size="sm" type="number" placeholder="none" value={target} onChange={e => setTarget(e.target.value)} />
            </Field>
            {activeTags.length > 0 && (
              <Field label="Lines">
                <div className="o-col" style={{ gap: 6 }}>
                  {activeTags.map((tag, i) => (
                    <div key={tag} className="o-row" style={{ gap: 10 }}>
                      <input type="color" aria-label={`Colour for ${tagNames[tag] || tag}`} value={colorOf(tag, i)}
                        onChange={e => setStyle(s => ({ ...s, [tag]: { ...s[tag], color: e.target.value } }))}
                        style={{ width: 26, height: 22, border: 0, padding: 0, background: 'none', cursor: 'pointer' }} />
                      <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{tagNames[tag] || `Cell ${tag}`}</span>
                      <Checkbox label="Dashed" checked={style[tag]?.dashed} onChange={v => setStyle(s => ({ ...s, [tag]: { ...s[tag], dashed: v } }))} />
                    </div>
                  ))}
                </div>
              </Field>
            )}
          </div>
        </Popover>
        {extraActions}
      </div>
      <div className="chart-body">
        {data.length === 0 ? (
          <div className="chart-empty" style={{ height }}>Waiting for readings…</div>
        ) : (
          <ResponsiveContainer width="100%" height={height} minWidth={0}>
            <LineChart data={data} margin={{ top: 18, right: 24, bottom: 6, left: 6 }}>
              <CartesianGrid stroke={c.line} strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="elapsed" type="number" stroke={c.muted} tick={{ fill: c.muted, fontSize: 12 }}
                domain={scale === 'fixed' ? [0, fixedDuration] : ['auto', 'auto']} allowDataOverflow={scale === 'fixed'}
                tickFormatter={timeTickFormatter(scale === 'fixed' ? fixedDuration : (data.length ? data[data.length - 1].elapsed - data[0].elapsed : 0))}
                label={{ value: xUnit === 'hour' ? 'Elapsed (hours)' : 'Elapsed (min)', position: 'insideBottom', offset: -2, fill: c.muted, fontSize: 12 }} height={42} />
              <YAxis stroke={c.muted} tick={{ fill: c.muted, fontSize: 12 }} domain={yDomain} allowDataOverflow={scale !== 'auto' || yMin !== '' || yMax !== ''}
                tickFormatter={v => Number(v).toLocaleString(undefined, { maximumFractionDigits: displayUnit === 'tons' ? 2 : 0 })}
                width={72} label={{ value: unitLabel(displayUnit), angle: -90, position: 'insideLeft', fill: c.muted, fontSize: 12 }} />
              <Tooltip
                contentStyle={{ background: c.surface, border: `1px solid ${c.line}`, borderRadius: 8, color: c.text }}
                labelStyle={{ color: c.muted }}
                formatter={(v, name) => [typeof v === 'number' ? `${v.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })} ${unitLabel(displayUnit)}` : v, name]}
                labelFormatter={l => `${Number(l).toFixed(2)} ${xUnit === 'hour' ? 'h' : 'min'}`}
              />
              <Legend wrapperStyle={{ color: c.text, fontSize: 12 }} />
              {!isNaN(targetVal) && <ReferenceLine y={targetVal} stroke={c.gold} strokeDasharray="6 5" label={{ value: 'Target', position: 'insideTopRight', fill: c.gold, fontSize: 11 }} />}
              {!isNaN(wllVal) && <ReferenceLine y={wllVal} stroke={c.bad} strokeDasharray="4 4" label={{ value: 'WLL', position: 'insideTopRight', fill: c.bad, fontSize: 11 }} />}
              {markers.map((m, i) => {
                const col = m.phase === 'function' ? c.info : c.gold;
                return (
                  <ReferenceLine key={`m${i}`} x={m.elapsedMs * tf} stroke={col} strokeWidth={1.5} strokeDasharray={m.edge === 'start' ? '0' : '5 4'}
                    label={{ value: `${m.phase === 'function' ? 'Func' : 'Hold'} ${m.edge === 'start' ? '▶' : '■'}`, position: 'top', fill: col, fontSize: 10 }} />
                );
              })}
              {activeTags.map((tag, i) => (
                <Line key={tag} type="monotone" dataKey={tag} name={tagNames[tag] || `Cell ${tag}`} dot={false} isAnimationActive={false}
                  stroke={colorOf(tag, i)} strokeWidth={WIDTHS[i % 3]} strokeDasharray={style[tag]?.dashed ? '5 5' : DASHES[i % 3]} connectNulls />
              ))}
              {scale === 'auto' && data.length > 2 && (
                <Brush dataKey="elapsed" height={24} stroke={c.brand} fill={c.surface2} travellerWidth={8} tickFormatter={timeTickFormatter(data.length ? data[data.length - 1].elapsed - data[0].elapsed : 0)} />
              )}
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
    </section>
  );
});

export default LoadChart;
