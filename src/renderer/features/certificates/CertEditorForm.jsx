// The certificate editor form (left side of the Certificates screen).
import { useState } from 'react';
import { getElectronAPI } from '../../utils/electronAPI';
import { Card, Field, Input, Textarea, Select, Button, Badge, Checkbox, Switch, Segmented } from '../../ui';
import Icon from '../../ui/Icon';
import { useNotify } from '../../app/notify';
import {
  PROJECT_MANAGERS, CORE_STANDARDS, DURATION_SUGGESTIONS, GANGWAY_INSTRUMENT, MAX_PHOTOS, DEFAULT_SECTION_ORDER,
  testFieldFor, emptyTest, splitStandards, joinStandards, compressImage,
} from './certModel';
import { StandardFinder } from './CertDialogs';

const YES_NO_NA = ['YES', 'NO', 'N/A'];
const LOAD_TYPES = ['Static', 'Dynamic'];
const num = (v) => parseFloat(String(v ?? '').replace(/,/g, ''));

function Datalist({ id, values }) {
  return <datalist id={id}>{values.map(v => <option key={v} value={v} />)}</datalist>;
}

/** Text input bound to a key of `obj`; `onSet(key, value)`. */
const bind = (obj, onSet) => (key) => ({ value: obj?.[key] ?? '', onChange: e => onSet(key, e.target.value) });

export default function CertEditorForm({ cert, dataSets }) {
  const { form, setForm, layout, schema } = cert;
  const set = (key, value) => setForm({ [key]: value });
  const f = bind(form, set);
  const activeCount = parseInt(form.numTests, 10) || 1;
  const testField = testFieldFor(layout);
  const testArr = form[testField] || [];

  const setTest = (i, key, value) => setForm(p => {
    const arr = [...(p[testField] || [])];
    arr[i] = { ...arr[i], [key]: value };
    return { ...p, [testField]: arr };
  });
  const addTest = () => setForm(p => {
    const arr = [...(p[testField] || [])];
    const count = parseInt(p.numTests, 10) || 1;
    // Reuse a hidden slot before growing the array (v1 always appended).
    if (count >= arr.length) arr.push(emptyTest(layout, schema));
    return { ...p, [testField]: arr, numTests: Math.min(count + 1, arr.length) };
  });
  const removeTest = (i) => setForm(p => {
    const arr = [...(p[testField] || [])];
    if (arr.length <= 1) return p;
    arr.splice(i, 1);
    return { ...p, [testField]: arr, numTests: Math.max(1, (parseInt(p.numTests, 10) || 1) - 1) };
  });

  const maxTests = Math.max(10, testArr.length);

  return (
    <div className="cert-form o-col" style={{ gap: 16 }}>
      <CustomerCard form={form} f={f} layout={layout} schema={schema} />
      <DetailsCard form={form} f={f} setForm={setForm} maxTests={maxTests} />
      <InstrumentsCard form={form} setForm={setForm} layout={layout} />
      <EquipmentCard form={form} f={f} set={set} layout={layout} />
      {layout === 'crane-hook' && <HooksCard form={form} setForm={setForm} />}
      {layout === 'spreader-beam' && <BeamCard form={form} f={f} setForm={setForm} />}

      <div className="o-row" style={{ alignItems: 'baseline' }}>
        <h3 style={{ fontSize: 16 }}>Test records</h3>
        <span className="o-muted">{activeCount} on the certificate</span>
      </div>
      {layout === 'dynamic' && !schema && (
        <Card><p className="o-muted" style={{ margin: 0 }}>This AI layout has no test schema. Ask the AI to rebuild it, or pick another layout.</p></Card>
      )}
      {testArr.slice(0, activeCount).map((t, i) => {
        const k = `${layout}-${i}`;
        const common = { index: i, test: t, form, setTest: (k, v) => setTest(i, k, v), onRemove: activeCount > 1 ? () => removeTest(i) : null, autoFilled: i < dataSets.length };
        if (layout === 'spreader-beam') return <SpreaderTest key={k} {...common} setForm={setForm} />;
        if (layout === 'steel-weight') return <SteelTest key={k} {...common} />;
        if (layout === 'gangway') return <GangwayTest key={k} {...common} />;
        if (layout === 'dynamic') return schema ? <DynamicTest key={k} {...common} schema={schema} /> : null;
        return <CraneTest key={k} {...common} setForm={setForm} />;
      })}
      <Button icon="plus" onClick={addTest} style={{ alignSelf: 'flex-start' }}>Add test record</Button>

      <PhotosCard form={form} setForm={setForm} />
      <PageLayoutCard form={form} setForm={setForm} dataSets={dataSets} />
    </div>
  );
}

function CustomerCard({ form, f, layout, schema }) {
  return (
    <Card title="Customer">
      <div className="o-grid cols-2">
        <Field label="Sold to"><Textarea rows={3} {...f('soldTo')} /></Field>
        <Field label="Test facility & location"><Textarea rows={3} {...f('facilityLocation')} /></Field>
        <Field label="Customer P.O."><Input {...f('customerPO')} /></Field>
        <Field label="Buyer"><Input {...f('buyer')} /></Field>
        {layout === 'gangway' && <>
          <Field label="Vessel name"><Input {...f('vesselName')} placeholder="e.g. M/V Atlantic Voyager" /></Field>
          <Field label="Vessel class"><Input {...f('vesselClass')} placeholder="e.g. ABS A1, DNV +1A1" /></Field>
        </>}
        {layout === 'dynamic' && (schema?.headerFields || []).map(hf => (
          <Field key={hf.key} label={hf.label}><Input {...f(hf.key)} /></Field>
        ))}
      </div>
    </Card>
  );
}

function DetailsCard({ form, f, setForm, maxTests }) {
  const notify = useNotify();
  const autoNumber = async () => {
    try {
      const certNo = await getElectronAPI().certNextNumber();
      if (certNo) setForm({ certNo }); // 2.0: saved to the job (v1 lost it on reload)
    } catch (e) { notify.error('Could not get a certificate number', e.message); }
  };
  return (
    <Card title="Certificate">
      <div className="o-grid auto">
        <Field label="HWI project ref."><Input {...f('projectRef')} /></Field>
        <Field label="Test date"><Input type="date" {...f('testDate')} /></Field>
        <Field label="Certificate no.">
          <div className="o-row" style={{ gap: 6 }}>
            <Input {...f('certNo')} style={{ flex: 1, minWidth: 0 }} />
            <Button size="sm" onClick={autoNumber} title="Use the next number from the certificate register">Auto #</Button>
          </div>
        </Field>
        <Field label="Project manager"><Select {...f('projectMgr')} placeholder="Select…" options={PROJECT_MANAGERS.includes(form.projectMgr) || !form.projectMgr ? PROJECT_MANAGERS : [...PROJECT_MANAGERS, form.projectMgr]} /></Field>
        <Field label="Number of tests"><Select {...f('numTests')} options={Array.from({ length: maxTests }, (_, i) => ({ value: i + 1, label: `${i + 1} test${i ? 's' : ''}` }))} /></Field>
        <Field label="Overall result"><Select {...f('testResults')} options={['PASS', 'FAIL', 'CONDITIONAL']} /></Field>
      </div>
    </Card>
  );
}

function InstrumentsCard({ form, setForm, layout }) {
  const locked = layout === 'gangway';
  const list = form.instruments || [];
  const setInst = (i, k, v) => setForm(p => { const a = [...p.instruments]; a[i] = { ...a[i], [k]: v }; return { ...p, instruments: a }; });
  const add = () => setForm(p => ({ ...p, instruments: [...p.instruments, { instrument: '', capacity: '', serialNo: '', dataLink: '', accuracy: '' }] }));
  const remove = (i) => setForm(p => ({ ...p, instruments: p.instruments.filter((_, k) => k !== i) }));
  return (
    <Card title="Instruments" actions={!locked && <Button size="sm" icon="plus" onClick={add}>Add instrument</Button>}>
      {locked && <p className="o-muted" style={{ marginTop: 0 }}>Gangway tests use the {GANGWAY_INSTRUMENT}.</p>}
      <div className="o-col" style={{ gap: 12 }}>
        {list.map((inst, i) => (
          <div key={i} className="sub-block">
            <div className="o-row sub-head"><b>Instrument {i + 1}</b><div className="o-spacer" />{list.length > 1 && !locked && <Button size="sm" variant="ghost" icon="trash" aria-label={`Remove instrument ${i + 1}`} onClick={() => remove(i)} />}</div>
            <div className="o-grid auto">
              <Field label="Instrument">
                {locked ? <Input value={GANGWAY_INSTRUMENT} readOnly />
                  : <Select value={inst.instrument} onChange={e => setInst(i, 'instrument', e.target.value)} placeholder="Select…" options={withCurrent(['Load Cell', 'Flow Meter'], inst.instrument)} />}
              </Field>
              <Field label="Capacity"><Input value={inst.capacity} onChange={e => setInst(i, 'capacity', e.target.value)} placeholder="e.g. 50 Tons" /></Field>
              <Field label="Serial no."><Input value={inst.serialNo} onChange={e => setInst(i, 'serialNo', e.target.value)} placeholder="S/N" /></Field>
              <Field label="Data link"><Select value={inst.dataLink} onChange={e => setInst(i, 'dataLink', e.target.value)} placeholder="Select…" options={withCurrent(['Wireless T24 Digital Handheld', 'Analog', 'N/A'], inst.dataLink)} /></Field>
              <Field label="Accuracy"><Select value={inst.accuracy} onChange={e => setInst(i, 'accuracy', e.target.value)} placeholder="Select…" options={withCurrent(['+/- 0.2% FS', '99.2%', 'N/A'], inst.accuracy)} /></Field>
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

/** Keep a saved value selectable even if it is not one of the presets (AI/templates). */
const withCurrent = (opts, v) => (v && !opts.includes(v) ? [...opts, v] : opts);

function EquipmentCard({ form, f, set, layout }) {
  const [finder, setFinder] = useState(false);
  const { core, other } = splitStandards(form.referenceStandards);
  const toggle = (std, on) => set('referenceStandards', joinStandards(on ? [...core, std] : core.filter(s => s !== std), other));
  return (
    <Card title="Test details" actions={<Button size="sm" icon="sparkles" onClick={() => setFinder(true)}>Find a standard</Button>}>
      <div className="o-col" style={{ gap: 14 }}>
        <Field label="Reference standards">
          <div className="o-col" style={{ gap: 8 }}>
            <div className="o-row" style={{ gap: 16, flexWrap: 'wrap' }}>
              {CORE_STANDARDS.map(s => <Checkbox key={s} label={s} checked={core.includes(s)} onChange={v => toggle(s, v)} />)}
            </div>
            <Input value={other} onChange={e => set('referenceStandards', joinStandards(core, e.target.value))} placeholder="Other standards, e.g. API 2C, ASME B30.20" />
          </div>
        </Field>
        {layout === 'crane-hook' && (
          <div className="o-grid auto">
            <Field label="Crane manufacturer"><Input {...f('equipmentManufacturer')} placeholder="e.g. Mi-Jack, Liebherr" /></Field>
            <Field label="Crane S/N"><Input {...f('equipmentSerial')} /></Field>
            <Field label="Crane WLL"><Input {...f('equipmentWll')} placeholder="e.g. 100 Tons" /></Field>
            <Field label="Target test load"><Input {...f('targetLoad')} placeholder="e.g. 125 Tons" /></Field>
          </div>
        )}
        {layout === 'spreader-beam' && (
          <Field label="Target test load" style={{ maxWidth: 260 }}><Input {...f('targetLoad')} placeholder="e.g. 50 Tons" /></Field>
        )}
        <Field label="Procedure summary"><Textarea rows={3} {...f('procedureSummary')} placeholder="Describe the test procedure…" /></Field>
      </div>
      {finder && <StandardFinder onClose={() => setFinder(false)} onApply={v => { set('referenceStandards', v); setFinder(false); }} />}
    </Card>
  );
}

function HooksCard({ form, setForm }) {
  const hooks = form.hooks || [];
  const setHook = (i, k, v) => setForm(p => { const a = [...p.hooks]; a[i] = { ...a[i], [k]: v }; return { ...p, hooks: a }; });
  const add = () => setForm(p => ({ ...p, hooks: [...p.hooks, { name: `Hook ${p.hooks.length + 1}`, manufacturer: '', serial: '', wll: '' }] }));
  const remove = (i) => setForm(p => ({ ...p, hooks: p.hooks.filter((_, k) => k !== i) }));
  return (
    <Card title="Hooks" actions={<Button size="sm" icon="plus" onClick={add}>Add hook</Button>}>
      <Datalist id="hook-names" values={['Main Hook', 'Aux Hook', 'Whip Hook']} />
      <div className="o-col" style={{ gap: 10 }}>
        {hooks.map((h, i) => (
          <div key={i} className="o-row" style={{ gap: 10, alignItems: 'flex-end' }}>
            <Field label={`Hook ${i + 1} name`} style={{ flex: 1 }}><Input list="hook-names" value={h.name || ''} onChange={e => setHook(i, 'name', e.target.value)} /></Field>
            <Field label="WLL" style={{ flex: 1 }}><Input value={h.wll || ''} onChange={e => setHook(i, 'wll', e.target.value)} placeholder="Working load limit" /></Field>
            {hooks.length > 1 && <Button variant="ghost" icon="trash" aria-label={`Remove hook ${i + 1}`} onClick={() => remove(i)} />}
          </div>
        ))}
      </div>
    </Card>
  );
}

function BeamCard({ form, f, setForm }) {
  const n = parseInt(form.numPickPoints, 10) || 2;
  const setPP = (i, k, v) => setForm(p => { const a = [...p.pickPoints]; a[i] = { ...a[i], [k]: v }; return { ...p, pickPoints: a }; });
  return (
    <Card title="Spreader beam">
      <div className="o-grid auto">
        <Field label="Manufacturer"><Input {...f('beamManufacturer')} /></Field>
        <Field label="Beam S/N"><Input {...f('beamSerial')} /></Field>
        <Field label="Length"><Input {...f('beamLength')} placeholder="e.g. 40 ft" /></Field>
        <Field label="Beam WLL"><Input {...f('beamWll')} placeholder="e.g. 50 Tons" /></Field>
        <Field label="Pick points"><Select {...f('numPickPoints')} options={[1, 2, 3, 4, 5, 6].map(k => ({ value: k, label: `${k} pick point${k > 1 ? 's' : ''}` }))} /></Field>
      </div>
      <div className="o-grid auto" style={{ marginTop: 12 }}>
        {form.pickPoints.slice(0, n).map((pp, i) => (
          <div key={i} className="sub-block o-col" style={{ gap: 8 }}>
            <Badge tone="gold">Pick point {i + 1}</Badge>
            <Field label="Label"><Input value={pp.label} onChange={e => setPP(i, 'label', e.target.value)} placeholder={`Pick Point ${i + 1}`} /></Field>
            <Field label="Position on beam"><Input value={pp.position} onChange={e => setPP(i, 'position', e.target.value)} placeholder="e.g. 10 ft from centre" /></Field>
          </div>
        ))}
      </div>
    </Card>
  );
}

// ── Test record cards ──────────────────────────────────────────────────
function TestCard({ index, tag, tone, autoFilled, onRemove, children }) {
  return (
    <section className={`o-card test-card ${tone || ''}`}>
      <div className="o-card-head">
        <h3>Test {index + 1}</h3>
        {tag && <Badge tone={tone}>{tag}</Badge>}
        {autoFilled && <Badge tone="ok" title="Peak, time and duration were filled in from the recording. Typed values are never overwritten."><Icon name="zap" size={12} /> From recording {index + 1}</Badge>}
        <div className="o-spacer" />
        {onRemove && <Button size="sm" variant="ghost" icon="trash" aria-label={`Remove test ${index + 1}`} onClick={onRemove} />}
      </div>
      <div className="o-card-body o-col" style={{ gap: 12 }}>{children}</div>
    </section>
  );
}

function TimeFields({ index, test, setTest, durationLabel = 'Duration (min)' }) {
  return <>
    <Field label="Local time (hh:mm)"><Input value={test.localTime || ''} onChange={e => setTest('localTime', e.target.value)} placeholder="00:00" /></Field>
    <Field label={durationLabel}>
      <Input list={`dur-${index}`} value={test.testDuration || ''} onChange={e => setTest('testDuration', e.target.value)} placeholder="e.g. 10" />
      <Datalist id={`dur-${index}`} values={DURATION_SUGGESTIONS} />
    </Field>
  </>;
}

function CraneTest({ index, test, form, setTest, setForm, onRemove, autoFilled }) {
  const hooks = form.hooks || [];
  const setHookData = (h, k, v) => setForm(p => {
    const tests = [...p.tests];
    const hd = [...(tests[index].hookData || [])];
    hd[h] = { ...hd[h], [k]: v };
    tests[index] = { ...tests[index], hookData: hd };
    return { ...p, tests };
  });
  const total = hooks.reduce((s, _, h) => { const v = num(test.hookData?.[h]?.measuredForce); return s + (isNaN(v) ? 0 : v); }, 0);
  return (
    <TestCard index={index} onRemove={onRemove} autoFilled={autoFilled}>
      <div className="o-grid auto">
        <Field label="Load type"><Select value={test.loadType} onChange={e => setTest('loadType', e.target.value)} options={LOAD_TYPES} /></Field>
        <Field label="% of WLL"><Input value={test.wllPercentage} onChange={e => setTest('wllPercentage', e.target.value)} placeholder="100%" /></Field>
        <Field label="Accept"><Select value={test.accept} onChange={e => setTest('accept', e.target.value)} options={YES_NO_NA} /></Field>
        <TimeFields index={index} test={test} setTest={setTest} />
      </div>
      <Field label="Item description" hint="Leave blank to use the equipment from Test details."><Input value={test.itemDescription || ''} onChange={e => setTest('itemDescription', e.target.value)} placeholder="e.g. 50 Ton linkage, spreader bar B" /></Field>
      {hooks.length > 0 && (
        <div className="force-grid">
          <div className="force-grid-head"><b>{hooks.length > 1 ? 'Measured force per hook' : 'Measured force'}</b>{hooks.length > 1 && total > 0 && <span className="o-muted">Total {total.toLocaleString()} lbs</span>}</div>
          <div className="o-grid auto">
            {hooks.map((h, k) => (
              <Field key={k} label={<>{h.name || `Hook ${k + 1}`}{h.wll && <span className="o-muted"> · WLL {h.wll}</span>}</>}>
                <div className="o-row" style={{ gap: 6 }}>
                  <Input value={test.hookData?.[k]?.measuredForce || ''} onChange={e => setHookData(k, 'measuredForce', e.target.value)} placeholder="lbs" style={{ flex: 1, minWidth: 0 }} />
                  <Select value={test.hookData?.[k]?.accept || 'YES'} onChange={e => setHookData(k, 'accept', e.target.value)} options={['YES', 'NO']} style={{ width: 76 }} />
                </div>
              </Field>
            ))}
          </div>
        </div>
      )}
    </TestCard>
  );
}

function SpreaderTest({ index, test, form, setTest, setForm, onRemove, autoFilled }) {
  const globalPP = parseInt(form.numPickPoints, 10) || 2;
  const count = test.numPickPoints ?? globalPP;
  const start = test.pickPointStart || 0;
  const setPPD = (p, k, v) => setForm(prev => {
    const arr = [...prev.spreaderTests];
    const d = [...arr[index].pickPointData];
    d[p] = { ...d[p], [k]: v };
    arr[index] = { ...arr[index], pickPointData: d };
    return { ...prev, spreaderTests: arr };
  });
  return (
    <TestCard index={index} tag="Spreader beam" tone="gold" onRemove={onRemove} autoFilled={autoFilled}>
      <div className="o-grid auto">
        <Field label="Load type"><Select value={test.loadType} onChange={e => setTest('loadType', e.target.value)} options={LOAD_TYPES} /></Field>
        <Field label="% of WLL"><Input value={test.wllPercentage} onChange={e => setTest('wllPercentage', e.target.value)} placeholder="100%" /></Field>
        <Field label="Pick points"><Select value={test.numPickPoints ?? ''} onChange={e => setTest('numPickPoints', e.target.value === '' ? null : parseInt(e.target.value, 10))} placeholder={`Beam default (${globalPP})`} options={[1, 2, 3, 4, 5, 6].map(k => ({ value: k, label: String(k) }))} /></Field>
        <Field label="Starting at"><Select value={start} onChange={e => setTest('pickPointStart', parseInt(e.target.value, 10))} options={form.pickPoints.slice(0, globalPP).map((pp, i) => ({ value: i, label: pp.label || `PP ${i + 1}` }))} /></Field>
        <TimeFields index={index} test={test} setTest={setTest} durationLabel="Duration" />
        <Field label="Overall accept"><Select value={test.accept} onChange={e => setTest('accept', e.target.value)} options={YES_NO_NA} /></Field>
      </div>
      <Field label="Description"><Input value={test.itemDescription || ''} onChange={e => setTest('itemDescription', e.target.value)} placeholder="e.g. Full span load test at 100% WLL" /></Field>
      <div className="force-grid">
        <div className="force-grid-head"><b>Measured force at each pick point ({count})</b></div>
        <div className="o-grid auto">
          {test.pickPointData.slice(0, count).map((d, p) => {
            const pp = form.pickPoints[start + p];
            return (
              <Field key={p} label={<>{pp?.label || `Pick Point ${start + p + 1}`}{pp?.position && <span className="o-muted"> · {pp.position}</span>}</>}>
                <div className="o-row" style={{ gap: 6 }}>
                  <Input value={d.measuredForce || ''} onChange={e => setPPD(p, 'measuredForce', e.target.value)} placeholder="lbs" style={{ flex: 1, minWidth: 0 }} />
                  <Select value={d.accept} onChange={e => setPPD(p, 'accept', e.target.value)} options={['YES', 'NO']} style={{ width: 76 }} />
                </div>
              </Field>
            );
          })}
        </div>
      </div>
    </TestCard>
  );
}

function SteelTest({ index, test, setTest, onRemove }) {
  return (
    <TestCard index={index} tag="Steel weight" tone="ok" onRemove={onRemove}>
      <div className="o-grid auto">
        <Field label="Equipment tested" style={{ gridColumn: 'span 2' }}><Input value={test.equipmentTested || ''} onChange={e => setTest('equipmentTested', e.target.value)} placeholder="e.g. Crane #2, padeye P-3, A-frame" /></Field>
        <Field label="Load type"><Select value={test.loadType} onChange={e => setTest('loadType', e.target.value)} options={LOAD_TYPES} /></Field>
        <Field label="Accept"><Select value={test.accept} onChange={e => setTest('accept', e.target.value)} options={YES_NO_NA} /></Field>
        <Field label="SWL"><Input value={test.swl || ''} onChange={e => setTest('swl', e.target.value)} placeholder="e.g. 10,000 lbs" /></Field>
        <Field label="Test load (steel weight)"><Input value={test.testLoad || ''} onChange={e => setTest('testLoad', e.target.value)} placeholder="e.g. 12,500 lbs" /></Field>
        <TimeFields index={index} test={test} setTest={setTest} durationLabel="Test duration" />
      </div>
      <Field label="Test description"><Textarea rows={2} value={test.description || ''} onChange={e => setTest('description', e.target.value)} placeholder="e.g. Static hold of 10 minutes with calibrated steel weights at 125% SWL" /></Field>
      <div className="force-grid">
        <Switch label="A load cell was used for this test" checked={!!test.useLoadCell} onChange={v => setTest('useLoadCell', v)} />
        {test.useLoadCell && (
          <div className="o-grid auto" style={{ marginTop: 10 }}>
            <Field label="Load cell S/N"><Input value={test.loadCellSerial || ''} onChange={e => setTest('loadCellSerial', e.target.value)} /></Field>
            <Field label="Capacity"><Input value={test.loadCellCapacity || ''} onChange={e => setTest('loadCellCapacity', e.target.value)} placeholder="e.g. 25,000 lbs" /></Field>
            <Field label="Reading"><Input value={test.loadCellReading || ''} onChange={e => setTest('loadCellReading', e.target.value)} placeholder="e.g. 12,480 lbs" /></Field>
          </div>
        )}
      </div>
    </TestCard>
  );
}

function GangwayTest({ index, test, setTest, onRemove }) {
  const delta = (!isNaN(num(test.flowMeterBefore)) && !isNaN(num(test.flowMeterAtLoad))) ? num(test.flowMeterAtLoad) - num(test.flowMeterBefore) : null;
  const dB = num(test.deflectionBefore), dA = num(test.deflectionAfter), dR = num(test.deflectionRecovered);
  const defl = !isNaN(dB) && !isNaN(dA) ? dA - dB : null;
  const perm = !isNaN(dB) && !isNaN(dR) ? dR - dB : null;
  const u = test.flowMeterUnits || '', du = test.deflectionUnits || '';
  return (
    <TestCard index={index} tag="Gangway · flow meter" tone="info" onRemove={onRemove}>
      <div className="o-grid auto">
        <Field label="Equipment tested" style={{ gridColumn: 'span 2' }}><Input value={test.equipmentTested || ''} onChange={e => setTest('equipmentTested', e.target.value)} placeholder="e.g. Accommodation ladder (port)" /></Field>
        <Field label="Load type"><Select value={test.loadType} onChange={e => setTest('loadType', e.target.value)} options={LOAD_TYPES} /></Field>
        <Field label="Accept"><Select value={test.accept} onChange={e => setTest('accept', e.target.value)} options={YES_NO_NA} /></Field>
        <Field label="SWL"><Input value={test.swl || ''} onChange={e => setTest('swl', e.target.value)} placeholder="e.g. 500 lbs" /></Field>
        <Field label="Test load"><Input value={test.testLoad || ''} onChange={e => setTest('testLoad', e.target.value)} placeholder="e.g. 625 lbs (125% SWL)" /></Field>
        <TimeFields index={index} test={test} setTest={setTest} durationLabel="Test duration" />
      </div>
      <div className="force-grid">
        <div className="force-grid-head"><b>Flow meter</b>{delta !== null && <span>Δ <b>{delta.toFixed(2)} {u}</b></span>}</div>
        <div className="o-grid auto">
          <Field label="Before test"><Input type="number" step="0.01" value={test.flowMeterBefore || ''} onChange={e => setTest('flowMeterBefore', e.target.value)} /></Field>
          <Field label="At test load"><Input type="number" step="0.01" value={test.flowMeterAtLoad || ''} onChange={e => setTest('flowMeterAtLoad', e.target.value)} /></Field>
          <Field label="Units"><Input list={`gw-u-${index}`} value={test.flowMeterUnits || 'gal'} onChange={e => setTest('flowMeterUnits', e.target.value)} /><Datalist id={`gw-u-${index}`} values={['gal', 'L', 'm³', 'ft³']} /></Field>
        </div>
      </div>
      <div className="force-grid">
        <div className="force-grid-head">
          <b>Deflection</b>
          {defl !== null && <span>Deflection <b>{defl.toFixed(3)} {du}</b></span>}
          {perm !== null && <span className={Math.abs(perm) > 0.001 ? 'o-text-bad' : undefined}>Permanent set <b>{perm.toFixed(3)} {du}</b></span>}
        </div>
        <div className="o-grid auto">
          <Field label="Before load"><Input type="number" step="0.001" value={test.deflectionBefore || ''} onChange={e => setTest('deflectionBefore', e.target.value)} /></Field>
          <Field label="Under load"><Input type="number" step="0.001" value={test.deflectionAfter || ''} onChange={e => setTest('deflectionAfter', e.target.value)} /></Field>
          <Field label="Recovered"><Input type="number" step="0.001" value={test.deflectionRecovered || ''} onChange={e => setTest('deflectionRecovered', e.target.value)} /></Field>
          <Field label="Units"><Input list={`gw-d-${index}`} value={test.deflectionUnits || 'in'} onChange={e => setTest('deflectionUnits', e.target.value)} /><Datalist id={`gw-d-${index}`} values={['in', 'mm', 'cm', 'ft']} /></Field>
        </div>
      </div>
      <Field label="Test description"><Textarea rows={2} value={test.description || ''} onChange={e => setTest('description', e.target.value)} placeholder="e.g. Static hold of 10 minutes with water bag at 125% SWL" /></Field>
    </TestCard>
  );
}

function DynamicTest({ index, test, schema, setTest, onRemove }) {
  const lo = schema.layout || {};
  let titleCol = (schema.columns || []).find(c => c.role === 'title');
  let subtitleCol = (schema.columns || []).find(c => c.role === 'subtitle');
  // AI schemas sometimes imply these (groupBy / descriptionPlacement) instead of
  // marking role columns — without the fallback there was no equipment or
  // description input at all.
  if (!titleCol && lo.groupBy) {
    const hf = (schema.headerFields || []).find(h => h.key === lo.groupBy);
    titleCol = { key: lo.groupBy, label: hf?.label || 'Equipment tested' };
  }
  if (!subtitleCol && (lo.descriptionPlacement || test.description !== undefined)) subtitleCol = { key: 'description', label: 'Description' };
  const fields = (schema.columns || []).filter(c => c.role !== 'title' && c.role !== 'subtitle');
  const textareas = fields.filter(c => c.type === 'textarea');
  const inputs = fields.filter(c => c.type !== 'textarea');
  const control = (col) => col.type === 'select'
    ? <Select value={test[col.key] || col.options?.[0] || ''} onChange={e => setTest(col.key, e.target.value)} options={col.options || []} />
    : <Input type={col.type === 'number' ? 'number' : 'text'} value={test[col.key] || ''} onChange={e => setTest(col.key, e.target.value)} />;
  return (
    <TestCard index={index} tag={schema.testType || 'Custom'} tone="brand" onRemove={onRemove}>
      {titleCol && <Field label={titleCol.label}><Input value={test[titleCol.key] || ''} onChange={e => setTest(titleCol.key, e.target.value)} /></Field>}
      <div className="o-grid auto">{inputs.map(col => <Field key={col.key} label={col.label}>{control(col)}</Field>)}</div>
      {textareas.map(col => <Field key={col.key} label={col.label}><Textarea rows={2} value={test[col.key] || ''} onChange={e => setTest(col.key, e.target.value)} /></Field>)}
      {subtitleCol && !textareas.find(c => c.key === subtitleCol.key) && (
        <Field label={subtitleCol.label}><Textarea rows={2} value={test[subtitleCol.key] || ''} onChange={e => setTest(subtitleCol.key, e.target.value)} /></Field>
      )}
      {(schema.groups || []).map(g => (
        <div key={g.key} className="force-grid">
          <Switch label={g.toggleLabel || g.label} checked={!!test[g.toggleKey]} onChange={v => setTest(g.toggleKey, v)} />
          {test[g.toggleKey] && (
            <div className="o-grid auto" style={{ marginTop: 10 }}>
              {(g.fields || []).map(fl => <Field key={fl.key} label={fl.label}><Input type={fl.type === 'number' ? 'number' : 'text'} value={test[fl.key] || ''} onChange={e => setTest(fl.key, e.target.value)} /></Field>)}
            </div>
          )}
        </div>
      ))}
    </TestCard>
  );
}

function PhotosCard({ form, setForm }) {
  const photos = form.photos || [];
  const add = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    for (const file of files) {
      const raw = await new Promise(res => { const r = new FileReader(); r.onload = ev => res(ev.target.result); r.readAsDataURL(file); });
      const small = await compressImage(raw);
      setForm(p => ({ ...p, photos: [...(p.photos || []), small].slice(0, MAX_PHOTOS) }));
    }
  };
  return (
    <Card title="Site photos" actions={<span className="o-muted">{photos.length} of {MAX_PHOTOS}</span>}>
      <div className="photo-grid">
        {photos.map((src, i) => (
          <div key={i} className="photo-thumb">
            <img src={src} alt={`Site photo ${i + 1}`} />
            <button className="photo-x" aria-label={`Remove photo ${i + 1}`} onClick={() => setForm(p => ({ ...p, photos: p.photos.filter((_, k) => k !== i) }))}><Icon name="x" size={14} /></button>
          </div>
        ))}
        {photos.length < MAX_PHOTOS && (
          <label className="photo-add">
            <input type="file" accept="image/*" multiple onChange={add} hidden />
            <Icon name="camera" size={22} /><span>Add photos</span>
          </label>
        )}
      </div>
    </Card>
  );
}

function PageLayoutCard({ form, setForm, dataSets }) {
  const order = form.sectionOrder || DEFAULT_SECTION_ORDER;
  const photosFirst = order.indexOf('photos') > -1 && order.indexOf('photos') < order.indexOf('graphs');
  const setPhotosFirst = (v) => setForm(p => {
    const main = (p.sectionOrder || DEFAULT_SECTION_ORDER).filter(id => id !== 'graphs' && id !== 'photos');
    return { ...p, sectionOrder: [...main, ...(v ? ['photos', 'graphs'] : ['graphs', 'photos'])] };
  });
  const toggleBreak = (i) => setForm(p => ({ ...p, graphPageBreaks: { ...p.graphPageBreaks, [i]: !p.graphPageBreaks?.[i] } }));
  return (
    <Card title="Page 2 layout">
      <div className="o-col" style={{ gap: 12 }}>
        <Field label="Order"><Segmented value={photosFirst ? 'photos' : 'graphs'} onChange={v => setPhotosFirst(v === 'photos')} options={[{ value: 'graphs', label: 'Graphs first' }, { value: 'photos', label: 'Photos first' }]} /></Field>
        {dataSets.length === 0 ? <p className="o-muted" style={{ margin: 0 }}>No recordings on this job yet, so there are no graphs.</p> : (
          <Field label="Start a new page before…">
            <div className="o-col" style={{ gap: 6 }}>
              {dataSets.map((ds, i) => <Checkbox key={i} checked={!!form.graphPageBreaks?.[i]} onChange={() => toggleBreak(i)} label={<>Graph {i + 1}: <b>{ds.name || 'Untitled'}</b></>} />)}
            </div>
          </Field>
        )}
        <p className="o-muted" style={{ margin: 0, fontSize: 13 }}>Page 1 sections can be dragged into a different order in the preview.</p>
      </div>
    </Card>
  );
}
