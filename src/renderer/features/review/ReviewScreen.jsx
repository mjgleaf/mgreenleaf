import { useMemo, useState } from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, ReferenceLine } from 'recharts';
import {
  Button, Card, PageHeader, EmptyState, Segmented, Input, Field, Select, Popover, Stat, Badge, useDialog,
} from '../../ui';
import { useThemeColors, timeTickFormatter } from '../../ui/LoadChart';
import processChartData from '../../utils/processChartData';
import { getElectronAPI } from '../../utils/electronAPI';
import { useJobs, detectTimeUnit } from '../../app/jobs';
import { useNav } from '../../app/nav';
import { useRecorder } from '../../app/recorder';
import { useNotify } from '../../app/notify';
import { useImportData } from '../jobs/useImportData';

const MAX_POINTS = 500;

function toChartRows(chartData) {
  if (!chartData?.labels) return [];
  const n = chartData.labels.length;
  const step = n > MAX_POINTS ? Math.ceil(n / MAX_POINTS) : 1;
  const out = [];
  for (let i = 0; i < n; i += step) {
    const p = { time: parseFloat(chartData.labels[i]) };
    chartData.datasets.forEach(ds => { p[ds.label] = ds.data[i]; });
    out.push(p);
  }
  return out;
}

export default function ReviewScreen() {
  const jobs = useJobs();
  const rec = useRecorder();
  const { go } = useNav();
  const dialog = useDialog();
  const importData = useImportData();
  const job = jobs.activeJob;
  // One time-unit control drives both the axis and the duration figure (v1 had two).
  const timeUnit = rec.xUnit; // 'min' | 'hour'

  if (!job) {
    return (
      <div className="o-page"><PageHeader title="Review data" />
        <Card><EmptyState icon="jobs" title="No job selected" action={<Button variant="primary" onClick={() => go('jobs')}>Choose a job</Button>}>Pick a job to see its recordings and imported data.</EmptyState></Card>
      </div>
    );
  }

  return (
    <div className="o-page">
      <PageHeader title="Review data"
        subtitle={`${job.metadata?.jobNumber || 'Job'} · ${job.dataSets.length} data set${job.dataSets.length === 1 ? '' : 's'}`}
        actions={<>
          <Segmented value={rec.displayUnit} onChange={rec.setDisplayUnit} options={[{ value: 'lbs', label: 'lbs' }, { value: 'tons', label: 'tons' }]} />
          <Segmented value={timeUnit} onChange={rec.setXUnit} options={[{ value: 'min', label: 'minutes' }, { value: 'hour', label: 'hours' }]} />
          <Button icon="upload" onClick={() => importData()}>Add data</Button>
          {job.dataSets.length > 1 && (
            <Button variant="ghost" icon="trash" onClick={async () => {
              const ok = await dialog.confirm({ title: 'Clear all data sets?', danger: true, confirmLabel: 'Clear all',
                message: `Removes all ${job.dataSets.length} data sets from ${job.metadata?.jobNumber || 'this job'}. Backups in Recordings are not affected.` });
              if (ok) jobs.clearDataSets(job.id);
            }}>Clear all</Button>
          )}
          <Button variant="primary" icon="cert" onClick={() => go('cert')}>Continue to certificate</Button>
        </>} />

      {job.dataSets.length === 0 ? (
        <Card><EmptyState icon="review" title="No data yet"
          action={<div className="o-row" style={{ justifyContent: 'center' }}><Button variant="primary" icon="live" onClick={() => go('live')}>Record a test</Button><Button icon="upload" onClick={() => importData()}>Import a file</Button></div>}>
          Record a test or import a CSV / Excel file for this job.</EmptyState></Card>
      ) : (
        <div className="o-stack">
          {job.dataSets.map((ds, i) => <DataSetCard key={`${ds.timestamp}-${i}`} job={job} ds={ds} index={i} timeUnit={timeUnit} unit={rec.displayUnit} />)}
        </div>
      )}
    </div>
  );
}

function DataSetCard({ job, ds, index, timeUnit, unit }) {
  const jobs = useJobs();
  const dialog = useDialog();
  const notify = useNotify();
  const c = useThemeColors();
  const [showRaw, setShowRaw] = useState(false);
  const inputUnit = ds.inputTimeUnit || detectTimeUnit(ds.data || []);
  const displayTimeUnit = timeUnit === 'hour' ? 'hrs' : 'min';
  const stats = useMemo(
    () => processChartData(ds.data, [], unit, displayTimeUnit, inputUnit, timeUnit, ds.chartMode || 'perCell'),
    [ds.data, unit, displayTimeUnit, inputUnit, timeUnit, ds.chartMode],
  );
  const rows = useMemo(() => toChartRows(stats?.chartData), [stats]);
  const update = (patch) => jobs.updateDataSet(job.id, index, patch);
  const decimals = unit === 'tons' ? 3 : 1;
  const tf = timeUnit === 'hour' ? 1 / 3600000 : 1 / 60000;
  const headers = Object.keys(ds.data?.[0] || {});

  const exportCsv = async () => {
    const res = await getElectronAPI().saveCSV(ds.data, `${job.metadata?.jobNumber || 'test_data'}_${ds.name || 'data_set'}`);
    if (res?.success) notify.ok('CSV exported');
    else if (res?.error) notify.error('CSV export failed', res.error);
  };
  const remove = async () => {
    const ok = await dialog.confirm({ title: `Remove “${ds.name || `Data set ${index + 1}`}”?`, danger: true, confirmLabel: 'Remove',
      message: 'This removes it from the job. A recording’s backup in Recordings is not affected.' });
    if (ok) jobs.removeDataSet(job.id, index);
  };

  return (
    <section className="o-card ds">
      <div className="ds-head">
        <Badge tone="brand">Graph {index + 1}</Badge>
        <input className="ds-title" value={ds.name || ''} placeholder="Graph title…" onChange={e => update({ name: e.target.value })} aria-label="Graph title" />
        {ds.markers?.length > 0 && <Badge tone="gold">{ds.markers.length} phase marker{ds.markers.length === 1 ? '' : 's'}</Badge>}
        <div className="o-spacer" />
        <Popover trigger={({ toggle }) => <Button size="sm" variant="ghost" icon="settings" iconRight="chevronDown" onClick={toggle}>Options</Button>}>
          <div className="o-col" style={{ gap: 12, width: 280 }}>
            <Field label="Y-axis label"><Input size="sm" value={ds.yAxisLabel || ''} placeholder={`Weight (${unit})`} onChange={e => update({ yAxisLabel: e.target.value })} /></Field>
            <Field label="Time column is in" hint="Auto-detected from the column header. Change it if the duration looks wrong.">
              <Select size="sm" value={inputUnit} onChange={e => update({ inputTimeUnit: e.target.value })}
                options={[{ value: 'sec', label: 'Seconds' }, { value: 'min', label: 'Minutes' }, { value: 'hrs', label: 'Hours' }, { value: 'ms', label: 'Milliseconds' }]} />
            </Field>
            <Field label="Lines">
              <Segmented value={ds.chartMode || 'perCell'} onChange={v => update({ chartMode: v })} options={[{ value: 'perCell', label: 'Per load cell' }, { value: 'combined', label: 'Combined total' }]} />
            </Field>
          </div>
        </Popover>
        <Button size="sm" icon="download" onClick={exportCsv}>CSV</Button>
        <Button size="sm" variant="ghost" icon="trash" onClick={remove} aria-label="Remove data set" title="Remove data set" />
      </div>

      {!stats ? (
        <div style={{ padding: 18 }} className="o-muted">This data set could not be read. Check the time column setting under Options.</div>
      ) : (
        <>
          <div className="ds-stats">
            <Stat label="Peak load" value={stats.maxWeight.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })} unit={unit === 'tons' ? 'short tons' : 'lbs'} />
            <Stat label="Duration" value={stats.totalTime.toFixed(2)} unit={timeUnit === 'hour' ? 'hours' : 'min'} />
            <Stat label="Time of peak" value={stats.peakTime || '—'} />
            <Stat label="Rows" value={(ds.data?.length || 0).toLocaleString()} />
          </div>
          <div style={{ padding: '0 8px 8px' }}>
            <ResponsiveContainer width="100%" height={320} minWidth={0}>
              <LineChart data={rows} margin={{ top: 18, right: 24, bottom: 6, left: 6 }}>
                <CartesianGrid stroke={c.line} strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="time" type="number" domain={[0, 'dataMax']} stroke={c.muted} tick={{ fill: c.muted, fontSize: 12 }}
                  tickFormatter={timeTickFormatter(stats.totalTime)} height={42}
                  label={{ value: `Elapsed (${timeUnit === 'hour' ? 'hours' : 'min'})`, position: 'insideBottom', offset: -2, fill: c.muted, fontSize: 12 }} />
                <YAxis stroke={c.muted} tick={{ fill: c.muted, fontSize: 12 }} domain={[0, Math.max(1, stats.maxWeight * 1.1)]} width={72}
                  tickFormatter={v => Number(v).toLocaleString(undefined, { maximumFractionDigits: unit === 'tons' ? 2 : 0 })}
                  label={{ value: ds.yAxisLabel || `Weight (${unit})`, angle: -90, position: 'insideLeft', fill: c.muted, fontSize: 12 }} />
                <Tooltip contentStyle={{ background: c.surface, border: `1px solid ${c.line}`, borderRadius: 8, color: c.text }} labelStyle={{ color: c.muted }}
                  formatter={(v, name) => [`${Number(v).toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })} ${unit}`, name]}
                  labelFormatter={l => `${Number(l).toFixed(2)} ${timeUnit === 'hour' ? 'h' : 'min'}`} />
                {stats.chartData.datasets.length > 1 && <Legend wrapperStyle={{ color: c.text, fontSize: 12 }} />}
                {(ds.markers || []).map((m, k) => {
                  const col = m.phase === 'function' ? c.info : c.gold;
                  return <ReferenceLine key={k} x={m.elapsedMs * tf} stroke={col} strokeDasharray={m.edge === 'start' ? '0' : '5 4'}
                    label={{ value: `${m.phase === 'function' ? 'Func' : 'Hold'} ${m.edge === 'start' ? '▶' : '■'}`, position: 'top', fill: col, fontSize: 10 }} />;
                })}
                {stats.chartData.datasets.map((d, k) => (
                  <Line key={d.label} type="monotone" dataKey={d.label} stroke={c.series[k % c.series.length]} dot={false} strokeWidth={2} isAnimationActive={false} />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </>
      )}

      <div className="ds-raw">
        <button className="linkish" onClick={() => setShowRaw(s => !s)}>{showRaw ? 'Hide' : 'Show'} raw data ({(ds.data?.length || 0) > 50 ? `first 50 of ${ds.data.length.toLocaleString()}` : (ds.data?.length || 0)} rows)</button>
        {showRaw && (
          <div className="raw-wrap">
            <table className="o-table compact">
              <thead><tr>{headers.map(h => <th key={h}>{h}</th>)}</tr></thead>
              <tbody>
                {/* By header key: rows may not be homogeneous (synthetic flag). */}
                {(ds.data || []).slice(0, 50).map((row, r) => <tr key={r}>{headers.map(h => <td key={h}>{String(row[h] ?? '')}</td>)}</tr>)}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
