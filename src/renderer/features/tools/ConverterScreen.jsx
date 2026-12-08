import { useMemo, useState } from 'react';
import { PageHeader, Card, Field, Input, Select, Button, Segmented } from '../../ui';
import { UNIT_CATEGORIES, convert, formatNumber } from './units';

const DEFAULT_PAIR = { weight: ['lbs', 'shortTons'], force: ['kN', 'lbf'], length: ['ft', 'm'], pressure: ['psi', 'bar'] };

export default function ConverterScreen() {
  const [catId, setCatId] = useState('weight');
  const [value, setValue] = useState('1000');
  const [from, setFrom] = useState('lbs');
  const [to, setTo] = useState('shortTons');
  const cat = UNIT_CATEGORIES.find(c => c.id === catId);
  const unitOpts = cat.units.map(u => ({ value: u.id, label: `${u.label} (${u.short})` }));
  const fromU = cat.units.find(u => u.id === from) || cat.units[0];
  const toU = cat.units.find(u => u.id === to) || cat.units[1];

  const pickCategory = (id) => { setCatId(id); setFrom(DEFAULT_PAIR[id][0]); setTo(DEFAULT_PAIR[id][1]); };
  const swap = () => { setFrom(toU.id); setTo(fromU.id); };

  const result = convert(value, fromU.id, toU.id);
  const valid = value.trim() !== '' && result !== null;
  const reference = useMemo(() => valid ? cat.units.filter(u => u.id !== fromU.id).map(u => ({ u, v: convert(value, fromU.id, u.id) })) : [], [value, fromU.id, catId, valid]);

  return (
    <div className="o-page o-stack" style={{ maxWidth: 880 }}>
      <PageHeader title="Unit converter" subtitle="Weight, force, length and pressure." />
      <Segmented value={catId} onChange={pickCategory} options={UNIT_CATEGORIES.map(c => ({ value: c.id, label: c.label }))} />

      <Card>
        <div className="conv-row">
          <Field label="From">
            <Input size="lg" type="number" inputMode="decimal" value={value} onChange={e => setValue(e.target.value)} autoFocus aria-label="Value to convert" />
            <Select value={fromU.id} onChange={e => setFrom(e.target.value)} options={unitOpts} aria-label="From unit" style={{ marginTop: 8 }} />
          </Field>
          <Button variant="ghost" icon="swap" onClick={swap} aria-label="Swap units" title="Swap units" className="conv-swap" />
          <Field label="To">
            <div className="conv-result o-num" aria-live="polite">{valid ? formatNumber(result) : '—'}</div>
            <Select value={toU.id} onChange={e => setTo(e.target.value)} options={unitOpts} aria-label="To unit" style={{ marginTop: 8 }} />
          </Field>
        </div>
        {valid && (
          <p className="o-muted" style={{ margin: '14px 0 0', fontSize: 13 }}>
            {formatNumber(Number(value))} {fromU.short} = <b style={{ color: 'var(--text)' }}>{formatNumber(result)} {toU.short}</b>
          </p>
        )}
      </Card>

      {valid && (
        <Card title={`${formatNumber(Number(value))} ${fromU.short} in every ${cat.label.toLowerCase()} unit`}>
          <div className="conv-ref">
            {reference.map(({ u, v }) => (
              <button key={u.id} className={`conv-ref-item${u.id === toU.id ? ' on' : ''}`} onClick={() => setTo(u.id)} title={`Convert to ${u.label}`}>
                <span className="o-num">{formatNumber(v)}</span>
                <span className="o-muted">{u.label}</span>
              </button>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
