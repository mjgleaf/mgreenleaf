import { useMemo, useState } from 'react';
import { PageHeader, Button, Card, EmptyState, Badge, Icon, Segmented, useDialog } from '../../ui';
import { useCompanion } from '../../app/companion';

const SEV_TONE = { severe: 'bad', moderate: 'warn', minor: 'ok' };
const fmtGps = (gps) => (gps && Number.isFinite(+gps.lat) && Number.isFinite(+gps.lng)) ? `${(+gps.lat).toFixed(5)}, ${(+gps.lng).toFixed(5)}` : '';

// Water-bag leaks logged from the phone companion. Each new leak is also
// e-mailed to warehouse ops by the main process.
export default function LeaksScreen() {
  const { leaks = [], deleteLeak, clearLeaks } = useCompanion();
  const dialog = useDialog();
  const [filter, setFilter] = useState('all');

  const counts = useMemo(() => leaks.reduce((a, l) => { const s = l.severity || 'minor'; a[s] = (a[s] || 0) + 1; return a; }, {}), [leaks]);
  const shown = useMemo(() => leaks
    .filter(l => filter === 'all' || (l.severity || 'minor') === filter)
    .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)), [leaks, filter]);

  const remove = async (leak) => {
    if (await dialog.confirm({ title: 'Delete this leak?', message: leak.serial ? `Water bag S/N ${leak.serial}` : 'This leak report will be removed.', confirmLabel: 'Delete', danger: true })) deleteLeak(leak.id);
  };
  const clearAll = async () => {
    if (await dialog.confirm({ title: `Delete all ${leaks.length} leaks?`, message: 'Every leak report is removed from OSCAR and from the phones.', confirmLabel: 'Delete all', danger: true })) clearLeaks();
  };

  return (
    <div className="o-page o-stack">
      <PageHeader title="Leak logs" subtitle="Water-bag leaks reported from the phone companion. New reports are e-mailed to warehouse ops automatically."
        actions={leaks.length > 0 && <Button variant="ghost" icon="trash" onClick={clearAll}>Delete all</Button>} />

      {leaks.length === 0 ? (
        <EmptyState icon="droplet" title="No leaks logged">
          On a phone paired through <b>Phone companion</b>, tap <b>Log Leak</b> to photograph a leaking bag and send it here.
        </EmptyState>
      ) : (
        <>
          <Segmented value={filter} onChange={setFilter} options={[
            { value: 'all', label: `All (${leaks.length})` },
            { value: 'severe', label: `Severe (${counts.severe || 0})` },
            { value: 'moderate', label: `Moderate (${counts.moderate || 0})` },
            { value: 'minor', label: `Minor (${counts.minor || 0})` },
          ]} />
          <div className="leak-grid">
            {shown.map(leak => {
              const sev = leak.severity || 'minor';
              return (
                <Card key={leak.id} pad={false} className="leak-card">
                  {leak.dataUrl
                    ? <a href={leak.dataUrl} target="_blank" rel="noreferrer"><img className="leak-img" src={leak.dataUrl} alt="Leak" /></a>
                    : <div className="leak-img empty"><Icon name="image" size={28} /></div>}
                  <div className="leak-body">
                    <div className="o-row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <Badge tone={SEV_TONE[sev] || undefined} style={{ textTransform: 'capitalize' }}>{sev}</Badge>
                      <Button size="sm" variant="ghost" icon="trash" onClick={() => remove(leak)} aria-label="Delete leak" />
                    </div>
                    {leak.serial && <div style={{ fontWeight: 650 }}>S/N {leak.serial}</div>}
                    {leak.description && <div style={{ fontSize: 13 }}>{leak.description}</div>}
                    <div className="o-muted" style={{ fontSize: 12 }}>{leak.timestamp ? new Date(leak.timestamp).toLocaleString() : '—'}</div>
                    {fmtGps(leak.gps) && (
                      <div className="o-muted" style={{ fontSize: 12 }}><Icon name="map" size={12} /> {fmtGps(leak.gps)}</div>
                    )}
                  </div>
                </Card>
              );
            })}
            {shown.length === 0 && <p className="o-muted">No {filter} leaks.</p>}
          </div>
        </>
      )}
    </div>
  );
}
