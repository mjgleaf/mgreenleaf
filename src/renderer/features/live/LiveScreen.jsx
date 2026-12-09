import { useState } from 'react';
import {
  Button, Callout, Card, Field, Input, Select, PageHeader, Popover, Switch, Badge, Dot, Icon, Modal, useDialog,
} from '../../ui';
import LoadChart, { unitFactor, unitLabel } from '../../ui/LoadChart';
import { useRecorder, SAMPLE_RATES } from '../../app/recorder';
import { useDevice, useLiveDevices, useNow, signalOf, cellProblems } from '../../app/device';
import { useTagNames, useTheme } from '../../app/settings';
import Tip from '../../app/Tip';
import TestChecklist from './TestChecklist';
import { useJobs } from '../../app/jobs';
import { useNav } from '../../app/nav';
import { getTagLabel, getTagDisplayName } from '../../utils/tagNames';
import FullscreenMonitor from './FullscreenMonitor';
import CustomerExports from './CustomerExports';

export const fmt = (v, unit = 'lbs', dp) => {
  const d = dp ?? (unit === 'tons' ? 3 : 1);
  return (Number(v) || 0).toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d });
};
const fmtElapsed = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export default function LiveScreen() {
  const rec = useRecorder();
  const { connected } = useDevice();
  const snap = useLiveDevices();
  const { tagNames, rename } = useTagNames();
  const jobs = useJobs();
  const { mode, go } = useNav();
  const { fieldMode, setFieldMode } = useTheme();
  const now = useNow();
  const [fullscreen, setFullscreen] = useState(false);
  const [renaming, setRenaming] = useState(null);
  const service = mode === 'service';
  const heard = Object.keys(snap.devices);
  const tests = rec.dualMode ? ['A', 'B'] : ['A'];
  const usedTags = tests.flatMap(id => rec.tests[id].tags.slice(0, rec.tests[id].cellCount)).filter(Boolean);
  const problems = connected ? cellProblems(usedTags, snap, now) : [];
  const silent = problems.filter(p => p.kind !== 'frozen');
  const frozen = problems.filter(p => p.kind === 'frozen' && rec.anyRecording);
  const nm = (tag) => getTagDisplayName(tag, tagNames);

  return (
    <div className="o-page live">
      <PageHeader
        title={service ? 'Record' : 'Live'}
        subtitle={service
          ? (jobs.spJob?.QuoteNum ? <>Recordings save to <b style={{ color: 'var(--text)' }}>{jobs.spJob.QuoteNum}</b>{jobs.spJob.LeadCompany || jobs.spJob.Customer ? ` · ${jobs.spJob.LeadCompany || jobs.spJob.Customer}` : ''}</> : 'No job selected — you will be asked for a job number when you stop')
          : 'Live load cell readings'}
        actions={<>
          <Button icon="zap" onClick={rec.wake} disabled={!connected} title="Broadcast a wake-up to all nearby transmitters">Wake sensors</Button>
          <Button icon="eye" onClick={() => setFieldMode(!fieldMode)} variant={fieldMode ? 'primary' : undefined}
            title="Bigger buttons and numbers for gloves, sunlight and laptops on a tailgate">{fieldMode ? 'Big view on' : 'Big view'}</Button>
          <Button icon="maximize" onClick={() => setFullscreen(true)}>Fullscreen</Button>
          <LiveSettings service={service} />
        </>}
      >
        {!service && (
          <div style={{ minWidth: 240 }}>
            <Input value={rec.sessionName} onChange={e => rec.setSessionName(e.target.value)} placeholder="Session name (optional)"
              disabled={rec.anyRecording} aria-label="Session name" />
          </div>
        )}
      </PageHeader>

      {service && <TestChecklist />}

      <div className="o-col" style={{ gap: 10, marginBottom: 14 }}>
        {silent.length > 0 && (
          <Callout tone={rec.anyRecording ? 'bad' : 'warn'} icon="wifi"
            title={silent.length === 1 ? `${nm(silent[0].tag)} is not reporting` : `${silent.length} cells are not reporting`}
            actions={<Button size="sm" icon="zap" onClick={rec.wake}>Wake sensors</Button>}>
            {silent.map(p => p.kind === 'missing' ? `${nm(p.tag)}: not heard since OSCAR started` : `${nm(p.tag)}: last heard ${p.secs} s ago`).join(' · ')}.
            {' '}Check each one is switched on, its battery, and that it is within range of the dongle.
          </Callout>
        )}
        {frozen.length > 0 && (
          <Callout tone="warn" title={`Reading not changing: ${frozen.map(p => nm(p.tag)).join(', ')}`}>
            The value has stayed exactly the same for over {Math.round(Math.min(...frozen.map(p => p.secs)) / 60)} min. That is unusual for a load cell under load. Check the cell and its cable, or compare with the handheld.
          </Callout>
        )}
        {!connected && (
          <Callout tone="bad" icon="usb" title="Dongle disconnected">Plug in the T24 USB dongle to stream live data. Recording resumes automatically when it is plugged back in.</Callout>
        )}
        {connected && heard.length === 0 && (
          <Callout tone="warn" title="Waiting for transmitters" actions={<Button size="sm" icon="zap" onClick={rec.wake}>Wake sensors</Button>}>
            The dongle is connected but no load cells have reported yet. Check they are switched on and in range.
          </Callout>
        )}
        {rec.recovery === 'available' && !rec.anyRecording && (
          <Callout tone="warn" icon="history" title="An unsaved recording was found"
            actions={<><Button size="sm" variant="primary" onClick={rec.resumeRecovery}>Restore</Button><Button size="sm" onClick={rec.discardRecovery}>Discard</Button></>}>
            OSCAR closed while recording or before the recording was saved. Restore it to continue recording and save it.
          </Callout>
        )}
        {rec.overloadTags.size > 0 && (
          <div className="overload" role="alert">
            <Icon name="alert" size={20} />
            OVERLOAD — {[...rec.overloadTags].map(t => getTagDisplayName(t, tagNames)).join(', ')} above the WLL of {fmt(rec.wll, 'lbs', 0)} lbs
            <Button size="sm" variant="ghost" icon={rec.muted ? 'bell' : 'x'} onClick={() => rec.setMuted(!rec.muted)} style={{ marginLeft: 'auto', color: 'inherit' }}>
              {rec.muted ? 'Unmute alarm' : 'Mute alarm'}
            </Button>
          </div>
        )}
        {service && !jobs.spJob?.QuoteNum && !rec.anyRecording && (
          <Callout tone="info" title="Pick the job first to save straight to it" actions={<Button size="sm" onClick={() => go('jobs')}>Choose job</Button>}>
            Without a job, OSCAR asks for the HWI job number when the recording stops.
          </Callout>
        )}
      </div>

      <Tip id="live-alarms" title="Alarms">
        Set a target test load and an overload limit under <b>Recording setup</b>. OSCAR chimes when the target is reached, beeps on overload,
        and sounds two low tones if a cell stops reporting during a test.
      </Tip>

      <div className={rec.dualMode ? 'dual' : undefined}>
        {tests.map(id => (
          <TestPanel key={id} id={id} snap={snap} tagNames={tagNames} onRename={setRenaming} service={service} />
        ))}
      </div>

      {!service && <CustomerExports />}

      {renaming && (
        <RenameModal tag={renaming} current={tagNames[renaming]} onClose={() => setRenaming(null)}
          onSave={(name) => { rename(renaming, name); setRenaming(null); }} />
      )}
      {fullscreen && <FullscreenMonitor onClose={() => setFullscreen(false)} />}
    </div>
  );
}

function LiveSettings({ service }) {
  const rec = useRecorder();
  return (
    <Popover trigger={({ toggle, open }) => <Button icon="settings" iconRight="chevronDown" onClick={toggle} variant={open ? 'primary' : undefined}>Recording setup</Button>}>
      <div className="o-col" style={{ gap: 14, width: 300 }}>
        <Field label="Sample rate" hint={rec.anyRecording ? 'Locked while recording' : 'How often each cell is written to the recording.'}>
          <Select value={rec.logInterval} disabled={rec.anyRecording} onChange={e => rec.setLogInterval(parseInt(e.target.value, 10))} options={SAMPLE_RATES} />
        </Field>
        <Field label="Target test load (lbs)" hint="Chimes and shows a message once the total reaches this while recording. Blank = off.">
          <Input type="number" min={0} value={rec.targetLoad || ''} placeholder="Off" onChange={e => rec.setTargetLoad(parseFloat(e.target.value) || 0)} />
        </Field>
        <Field label="Overload alarm (WLL, lbs)" hint="Alarms when any assigned cell exceeds this. Also drawn on the graph. Blank = off.">
          <Input type="number" min={0} value={rec.wll || ''} placeholder="Off" onChange={e => rec.setWll(parseFloat(e.target.value) || 0)} />
        </Field>
        <Switch label="Alarm sound" checked={!rec.muted} onChange={v => rec.setMuted(!v)} />
        <Switch label="Keep transmitters awake" checked={rec.keepAwake} onChange={rec.setKeepAwake} />
        {service && (
          <Switch label="Two tests at once (Test A + Test B)" checked={rec.dualMode} disabled={rec.anyRecording} onChange={rec.setDualMode} />
        )}
      </div>
    </Popover>
  );
}

function TestPanel({ id, snap, tagNames, onRename, service }) {
  const rec = useRecorder();
  const { connected } = useDevice();
  const dialog = useDialog();
  const now = useNow();
  const [error, setError] = useState('');
  const t = rec.tests[id];
  const other = rec.tests[id === 'A' ? 'B' : 'A'];
  const dual = rec.dualMode;
  const active = t.tags.slice(0, t.cellCount);
  const unit = rec.displayUnit;
  const uf = unitFactor(unit);
  const total = active.reduce((acc, tag) => acc + (tag && snap.devices[tag] ? snap.devices[tag].value : 0), 0);
  const heard = Object.keys(snap.devices);
  const exclude = dual ? other.tags.slice(0, other.cellCount).filter(Boolean) : [];
  const optionsFor = (cur) => heard.filter(tag => !exclude.includes(tag) || tag === cur).sort();
  const showRows = t.recording || t.rows.length > 0;
  const chartRows = showRows ? t.rows : rec.preview.filter(p => active.includes(p.Tag));
  const openPhase = (phase) => { const ph = t.markers.filter(m => m.phase === phase); return ph.length && ph[ph.length - 1].edge === 'start'; };
  const pct = rec.wll > 0 ? Math.min(100, Math.abs(total) / rec.wll * 100) : null;

  const onStart = () => { const e = rec.start(id); setError(e || ''); };
  const onStop = async () => { setError(''); await rec.stop(id); };

  return (
    <div className="test">
      {dual && (
        <div className="test-label">
          <Badge tone="gold" style={{ fontSize: 13, padding: '3px 12px' }}>Test {id}</Badge>
          <span className="o-muted">{active.filter(Boolean).length} cell{active.filter(Boolean).length === 1 ? '' : 's'}</span>
          {t.recording && <span className="rec-chip"><Dot tone="bad" pulse />Recording · {t.rows.length.toLocaleString()}</span>}
        </div>
      )}

      {/* Controls */}
      <div className="test-bar">
        <Field label="Load cells" style={{ width: 120 }}>
          <Select size="sm" value={t.cellCount} disabled={t.recording} onChange={e => rec.setCellCount(id, parseInt(e.target.value, 10))}
            options={[...Array(10)].map((_, i) => ({ value: i + 1, label: `${i + 1} cell${i ? 's' : ''}` }))} />
        </Field>
        <div className="o-spacer" />
        {!t.recording ? (
          <>
            <Button icon="target" onClick={() => rec.zeroAll(id)} disabled={!connected}>Zero all</Button>
            <Button variant="ghost" onClick={async () => {
              if (await dialog.confirm({ title: 'Clear all zeros?', message: 'Readings go back to the raw load including rigging weight.', confirmLabel: 'Clear zeros' })) rec.clearZeros(id);
            }}>Clear zeros</Button>
            <Button variant="primary" size="lg" icon="play" onClick={onStart} disabled={!connected}>{dual ? `Start Test ${id}` : 'Start recording'}</Button>
          </>
        ) : (
          <>
            <span className="rec-chip"><Dot tone="bad" pulse />{fmtElapsed(now - t.startedAt)} · {t.rows.length.toLocaleString()} samples</span>
            <Button variant="danger" size="lg" icon="stop" onClick={onStop}>{dual ? `Stop & save Test ${id}` : 'Stop & save'}</Button>
          </>
        )}
      </div>
      {error && <div style={{ marginBottom: 12 }}><Callout tone="bad">{error}</Callout></div>}

      {/* Phase markers */}
      {t.recording && (
        <div className="markers">
          <span className="o-section-title" style={{ margin: 0 }}>Test phases</span>
          <Button size="sm" variant={openPhase('function') ? 'danger' : undefined} icon={openPhase('function') ? 'stop' : 'play'} onClick={() => rec.toggleMarker(id, 'function')}>
            {openPhase('function') ? 'End function test' : 'Start function test'}
          </Button>
          <Button size="sm" variant={openPhase('static') ? 'danger' : undefined} icon={openPhase('static') ? 'stop' : 'play'} onClick={() => rec.toggleMarker(id, 'static')}>
            {openPhase('static') ? 'End static hold' : 'Start static hold'}
          </Button>
          {t.markers.length > 0 && <Button size="sm" variant="ghost" icon="undo" onClick={() => rec.undoMarker(id)}>Undo last</Button>}
          <div className="chips">
            {t.markers.map((m, i) => (
              <span key={i} className={`chip ${m.phase}`}><Dot tone={m.edge === 'start' ? 'ok' : 'bad'} />{m.label}<b>{fmtElapsed(m.elapsedMs)}</b></span>
            ))}
          </div>
        </div>
      )}

      {/* Totals */}
      <div className="hero">
        <Card className={`hero-total${rec.overloadTags.size && active.some(x => rec.overloadTags.has(x)) ? ' over' : ''}`}>
          <div className="o-stat">
            <div className="label">Total load{dual ? ` · Test ${id}` : ''}</div>
            <div className="big o-num">{fmt(total * uf, unit)}<small>{unitLabel(unit)}</small></div>
          </div>
          {rec.targetLoad > 0 && (
            <div className="o-muted" style={{ fontSize: 12, marginTop: 6 }}>
              {Math.abs(total) >= rec.targetLoad ? <b style={{ color: 'var(--ok)' }}>Target reached</b> : `${Math.round(Math.abs(total) / rec.targetLoad * 100)}% of target`} · target {fmt(rec.targetLoad * uf, unit)} {unitLabel(unit)}
            </div>
          )}
          {pct !== null && (
            <>
              <div className="wll-bar"><i style={{ width: `${pct}%`, background: pct >= 100 ? 'var(--bad)' : pct >= 90 ? 'var(--warn)' : 'var(--ok)' }} /></div>
              <div className="o-muted" style={{ fontSize: 12, marginTop: 6 }}>{Math.round(pct)}% of WLL {fmt(rec.wll, 'lbs', 0)} lbs</div>
            </>
          )}
        </Card>
        <Card><div className="o-stat"><div className="label">Short tons</div><div className="value o-num">{fmt(total / 2000, 'tons')}</div></div></Card>
        <Card><div className="o-stat"><div className="label">Metric tonnes</div><div className="value o-num">{fmt(total * 0.00045359237, 'tons')}</div></div></Card>
        <Card>
          <div className="o-stat">
            <div className="label">Peak total</div>
            <div className="value o-num" style={{ color: t.peakTotal ? 'var(--gold)' : undefined }}>{t.peakTotal ? fmt(t.peakTotal.value * uf, unit) : '—'}</div>
            <div className="foot">{t.peakTotal ? `${unitLabel(unit)} · at ${fmtElapsed(t.peakTotal.elapsedMs)}` : 'Shown while recording'}</div>
          </div>
        </Card>
      </div>

      {/* Cells */}
      <div className="cells">
        {active.map((tag, i) => {
          const p = tag ? snap.devices[tag] : null;
          const sig = tag ? signalOf(tag, snap, now) : null;
          const over = tag && rec.overloadTags.has(tag);
          const peak = tag ? t.peaks[tag] : undefined;
          return (
            <Card key={i} className={`cell${over ? ' over' : ''}${tag ? '' : ' empty'}`}>
              <div className="cell-head">
                <span className="o-muted cell-n">Cell {i + 1}</span>
                {tag && <Button size="sm" variant="ghost" icon="edit" onClick={() => onRename(tag)} aria-label={`Rename ${tag}`} title="Rename this cell" />}
              </div>
              <Select size="sm" value={tag || ''} disabled={t.recording} onChange={e => rec.setTag(id, i, e.target.value || null)}
                placeholder="— Unassigned —"
                options={optionsFor(tag).map(x => ({ value: x, label: getTagLabel(x, tagNames) }))}>
                {tag && !heard.includes(tag) && <option value={tag}>{getTagLabel(tag, tagNames)} (not heard)</option>}
              </Select>
              <div className="cell-val o-num">{p ? fmt(p.value * uf, unit) : '—'}<small>{unitLabel(unit)}</small></div>
              <div className="cell-meta">
                {sig && <span className="o-row" style={{ gap: 6 }}><Dot tone={sig.tone} />{sig.label}</span>}
                {peak !== undefined && <span>Peak <b className="o-num">{fmt(Math.abs(peak) * uf, unit)}</b></span>}
              </div>
              {p && Math.abs(p.tareOffset || 0) >= 0.5 && (
                <div className="zeroed" title="This cell has an active zero (tare). The reading has this amount subtracted, so it reads low against an un-zeroed handheld.">
                  Zeroed {p.tareOffset > 0 ? '−' : '+'}{fmt(Math.abs(p.tareOffset), 'lbs', 0)} lbs
                </div>
              )}
              {tag && <Button size="sm" block onClick={() => rec.zero(tag)} disabled={t.recording || !connected}>Zero</Button>}
            </Card>
          );
        })}
      </div>

      <LoadChart
        rows={chartRows} tags={active} tagNames={tagNames} markers={showRows ? t.markers : []}
        displayUnit={unit} onUnitChange={rec.setDisplayUnit} xUnit={rec.xUnit} onXUnitChange={rec.setXUnit} wll={rec.wll}
        title={showRows ? (t.recording ? 'Recording' : 'Last recording') : 'Live preview (last 30 s)'}
        subtitle={dual ? `Test ${id}` : undefined}
      />
    </div>
  );
}

function RenameModal({ tag, current, onClose, onSave }) {
  const [name, setName] = useState(current || '');
  return (
    <Modal title={`Rename cell ${tag}`} onClose={onClose}
      footer={<>
        {current && <Button variant="ghost" onClick={() => onSave('')}>Clear name</Button>}
        <div className="o-spacer" />
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={() => onSave(name)}>Save</Button>
      </>}>
      <p className="o-muted" style={{ marginTop: 0 }}>Use the serial painted on the cell (e.g. LL-1053). The name is for display only — recordings and calibration keep the radio tag {tag}.</p>
      <Field label="Display name">
        <Input autoFocus value={name} onChange={e => setName(e.target.value)} onKeyDown={e => e.key === 'Enter' && onSave(name)} placeholder="e.g. LL-1053" />
      </Field>
    </Modal>
  );
}
