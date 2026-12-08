import { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { PageHeader, Button, Card, Callout, Badge, Dot, EmptyState, Icon, useDialog } from '../../ui';
import { useCompanion, pairingUrl } from '../../app/companion';
import { useNotify } from '../../app/notify';
import { useNav } from '../../app/nav';
import { useJobs } from '../../app/jobs';
import { MAX_PHOTOS, compressImage } from '../certificates/certModel';

// The server reports addresses as {name, address}; accept plain strings too.
const ipAddress = (ip) => (typeof ip === 'string' ? ip : ip?.address) || '';
const ipLabel = (ip) => (typeof ip === 'string' ? '' : ip?.name) || '';
const fmtGps = (gps) => (gps && Number.isFinite(+gps.lat) && Number.isFinite(+gps.lng)) ? `${(+gps.lat).toFixed(5)}, ${(+gps.lng).toFixed(5)}` : '';

const HOW_IT_WORKS = [
  ['Start the server', 'OSCAR shares live readings on this computer\'s Wi-Fi network.'],
  ['Scan the QR code', 'Any phone on the same Wi-Fi opens the companion page. No app install needed.'],
  ['Watch the load', 'Phones show live readings, total load and overload alerts with vibration.'],
  ['Send photos and leaks', 'The crew can send site photos and log water-bag leaks straight back to OSCAR.'],
];

export default function CompanionScreen() {
  const c = useCompanion();
  const notify = useNotify();
  const dialog = useDialog();
  const { mode, go } = useNav();
  const jobs = useJobs() || {};
  const [busy, setBusy] = useState(false);
  const ips = (c.ips || []).filter(ip => ipAddress(ip));

  const toggle = async () => {
    setBusy(true);
    try {
      if (c.running) { await c.stop(); notify.info('Companion server stopped'); }
      else {
        const r = await c.start();
        if (r?.success) notify.ok('Companion server running', 'Scan the QR code with a phone on the same Wi-Fi.');
        else notify.error('Could not start the companion server', r?.error || 'The port may be in use by another program.');
      }
    } finally { setBusy(false); }
  };

  const copy = async (url) => {
    try { await navigator.clipboard.writeText(url); notify.ok('Link copied'); }
    catch { notify.warn('Could not copy', url); }
  };

  const activeJob = mode === 'service' ? jobs.activeJob : null;
  const certPhotos = activeJob?.metadata?.certData?.photos || [];
  const canAttach = !!activeJob?.metadata?.certData;
  const addToCert = async (photo) => {
    if (certPhotos.length >= MAX_PHOTOS) { notify.warn('Certificate is full', `A certificate holds up to ${MAX_PHOTOS} photos.`); return; }
    const small = await compressImage(photo.dataUrl);
    jobs.updateMetadata(activeJob.id, m => ({ certData: { ...(m.certData || {}), photos: [...((m.certData || {}).photos || []), small].slice(0, MAX_PHOTOS) } }));
    notify.ok('Photo added to the certificate', activeJob.metadata?.jobNumber || '');
  };

  const clearPhotos = async () => {
    if (await dialog.confirm({ title: 'Clear field photos?', message: 'They are removed from this list. Copies stay in the companion-photos folder on this computer.', confirmLabel: 'Clear' })) c.clearPhotos();
  };

  const photos = [...(c.photos || [])].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  const leaks = c.leaks || [];

  return (
    <div className="o-page o-stack">
      <PageHeader title="Phone companion" subtitle="Let the field crew watch live load data on their phones over the local Wi-Fi." />

      <Card>
        <div className="o-row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
          <div className="o-row" style={{ gap: 12, alignItems: 'center' }}>
            <Dot tone={c.running ? 'ok' : undefined} pulse={c.running} />
            <div>
              <div style={{ fontWeight: 650, fontSize: 16 }}>{c.running ? 'Server running' : 'Server stopped'}</div>
              <div className="o-muted" style={{ fontSize: 13 }}>
                {c.running ? `${c.clients || 0} phone${c.clients === 1 ? '' : 's'} connected · port ${c.port}` : 'Start the server to pair phones.'}
              </div>
            </div>
          </div>
          <Button variant={c.running ? 'danger' : 'primary'} icon={c.running ? 'stop' : 'play'} onClick={toggle} disabled={busy}>
            {c.running ? 'Stop server' : 'Start server'}
          </Button>
        </div>
      </Card>

      {c.running && (ips.length === 0 ? (
        <Callout tone="warn" title="Waiting for a network address">
          This computer doesn't have a Wi-Fi or LAN address yet, so there's no link to share. Connect it to the same Wi-Fi as the phones. The QR code appears here on its own once an address is available.
        </Callout>
      ) : (
        <Card title="Connect a phone" actions={<span className="o-muted" style={{ fontSize: 12 }}>Phone and computer must be on the same Wi-Fi</span>}>
          <div className="qr-grid">
            {ips.map(ip => {
              const url = pairingUrl(ipAddress(ip), c.port, c.token);
              return (
                <div key={ipAddress(ip)} className="qr-item">
                  <div className="qr-box"><QRCodeSVG value={url} size={168} level="M" includeMargin={false} /></div>
                  <div className="o-col" style={{ gap: 6, minWidth: 0 }}>
                    {ipLabel(ip) && <Badge style={{ alignSelf: 'flex-start' }}>{ipLabel(ip)}</Badge>}
                    <code className="qr-url" title={url}>{url}</code>
                    <div className="o-row" style={{ gap: 6 }}>
                      <Button size="sm" icon="copy" onClick={() => copy(url)}>Copy link</Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <p className="o-muted" style={{ fontSize: 13, margin: '12px 0 0' }}>
            Tip: on the phone, choose <b>Add to Home Screen</b> in the browser menu to keep it as an app icon.
          </p>
        </Card>
      ))}

      {!c.running && (
        <Card title="How it works">
          <ol className="steps-list">
            {HOW_IT_WORKS.map(([t, d], i) => (
              <li key={t}><span className="n">{i + 1}</span><div><b>{t}</b><div className="o-muted">{d}</div></div></li>
            ))}
          </ol>
        </Card>
      )}

      {mode === 'service' && leaks.length > 0 && (
        <Callout tone="info" icon="droplet" title={`${leaks.length} water-bag leak${leaks.length === 1 ? '' : 's'} logged`}
          actions={<Button size="sm" onClick={() => go('leaks')}>Open leak logs</Button>}>
          Leaks sent from phones are listed on the Leak logs screen.
        </Callout>
      )}

      <Card title={`Photos from the field${photos.length ? ` (${photos.length})` : ''}`}
        actions={photos.length > 0 && <Button size="sm" variant="ghost" icon="trash" onClick={clearPhotos}>Clear</Button>}>
        {photos.length === 0 ? (
          <EmptyState icon="camera" title="No photos yet">Photos taken in the companion page on a phone show up here.</EmptyState>
        ) : (
          <>
            {mode === 'service' && !canAttach && (
              <p className="o-muted" style={{ fontSize: 13, marginTop: 0 }}>
                {activeJob ? 'Open the certificate for this job once to be able to add photos to it.' : 'Choose a job to add these photos to its certificate.'}
              </p>
            )}
            <div className="field-photos">
              {photos.map((p, i) => (
                <figure key={`${p.timestamp}-${i}`} className="field-photo">
                  <a href={p.dataUrl} target="_blank" rel="noreferrer"><img src={p.dataUrl} alt={`Field photo ${i + 1}`} /></a>
                  <figcaption>
                    <span>{p.timestamp ? new Date(p.timestamp).toLocaleString() : '—'}</span>
                    {fmtGps(p.gps) && <span className="o-muted"><Icon name="map" size={12} /> {fmtGps(p.gps)}</span>}
                    {canAttach && <Button size="sm" icon="plus" onClick={() => addToCert(p)}>Add to certificate</Button>}
                  </figcaption>
                </figure>
              ))}
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
