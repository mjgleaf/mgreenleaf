import { useEffect, useState } from 'react';
import { Button, Dot } from '../../ui';
import { useRecorder } from '../../app/recorder';
import { useLiveDevices, useNow, signalOf } from '../../app/device';
import { useTagNames } from '../../app/settings';
import { getTagDisplayName } from '../../utils/tagNames';
import { unitFactor, unitLabel } from '../../ui/LoadChart';
import { fmt } from './LiveScreen';

// Big, glanceable readout for a monitor across the yard. Esc to exit.
export default function FullscreenMonitor({ onClose }) {
  const rec = useRecorder();
  const snap = useLiveDevices();
  const now = useNow();
  const { tagNames } = useTagNames();
  const [gps, setGps] = useState(null);
  useEffect(() => {
    const onKey = e => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    document.documentElement.requestFullscreen?.().catch(() => {});
    navigator.geolocation?.getCurrentPosition(p => setGps(p.coords), () => {}, { enableHighAccuracy: true, timeout: 10000 });
    return () => {
      window.removeEventListener('keydown', onKey);
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    };
  }, [onClose]);

  const tests = rec.dualMode ? ['A', 'B'] : ['A'];
  const unit = rec.displayUnit;
  const uf = unitFactor(unit);

  return (
    <div className="fs" role="dialog" aria-label="Fullscreen monitor">
      <div className="fs-top">
        <span className="o-row">{rec.anyRecording ? <><Dot tone="bad" pulse /> Recording</> : 'Live'}</span>
        {rec.wll > 0 && <span>WLL {fmt(rec.wll, 'lbs', 0)} lbs</span>}
        {gps && <span>{gps.latitude.toFixed(5)}, {gps.longitude.toFixed(5)}</span>}
        <span>{new Date(now).toLocaleTimeString()}</span>
        <div className="o-spacer" />
        <Button onClick={onClose} icon="x">Exit (Esc)</Button>
      </div>
      <div className="fs-tests" style={{ gridTemplateColumns: `repeat(${tests.length}, 1fr)` }}>
        {tests.map(id => {
          const t = rec.tests[id];
          const active = t.tags.slice(0, t.cellCount).filter(Boolean);
          const total = active.reduce((a, tag) => a + (snap.devices[tag]?.value || 0), 0);
          const over = active.some(tag => rec.overloadTags.has(tag));
          return (
            <div key={id} className={`fs-test${over ? ' over' : ''}`}>
              {tests.length > 1 && <div className="fs-label">Test {id}</div>}
              <div className="fs-total o-num">{fmt(total * uf, unit)}<small>{unitLabel(unit)}</small></div>
              <div className="fs-sub o-num">{fmt(total / 2000, 'tons')} short tons · {fmt(total * 0.00045359237, 'tons')} metric t
                {t.peakTotal && <> · peak <b>{fmt(t.peakTotal.value * uf, unit)}</b></>}</div>
              <div className="fs-cells">
                {active.map(tag => {
                  const sig = signalOf(tag, snap, now);
                  return (
                    <div key={tag} className={`fs-cell${rec.overloadTags.has(tag) ? ' over' : ''}`}>
                      <div className="o-row" style={{ gap: 6 }}><Dot tone={sig.tone} />{getTagDisplayName(tag, tagNames)}</div>
                      <b className="o-num">{fmt((snap.devices[tag]?.value || 0) * uf, unit)}</b>
                      {t.peaks[tag] !== undefined && <span>peak {fmt(Math.abs(t.peaks[tag]) * uf, unit)}</span>}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
