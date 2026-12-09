// First-run tours and the one-time "What's new" after an update.
import { useEffect, useState } from 'react';
import { Modal, Button } from '../ui';
import { getElectronAPI } from '../utils/electronAPI';
import { useSettings } from './settings';
import { useNav } from './nav';
import WelcomeGuide, { CUSTOMER_STEPS, SERVICE_STEPS } from '../features/tools/WelcomeGuide';
import { notesBetween } from '../data/whatsNew';

export default function Onboarding() {
  const { mode } = useNav();
  const { settings, loaded, update } = useSettings();
  const [closed, setClosed] = useState({});
  const [whatsNew, setWhatsNew] = useState(null); // { version, notes }

  // What's new: compare the running version with the last one this computer saw.
  useEffect(() => {
    if (!loaded) return;
    let off = false;
    getElectronAPI().getAppVersion?.().then(v => {
      if (off || !v) return;
      const last = settings.lastSeenVersion;
      if (last && last !== v) {
        const notes = notesBetween(last, v);
        if (notes.length) setWhatsNew({ version: v, notes });
      }
      if (last !== v) update({ lastSeenVersion: v });
    }).catch(() => {});
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  if (!loaded || !mode) return null;

  // A first-run tour comes before What's new (it already covers the features).
  const tourKey = mode === 'service' ? 'serviceWelcomeDismissed' : 'customerWelcomeDismissed';
  if (!settings[tourKey] && !closed[mode]) {
    return (
      <WelcomeGuide steps={mode === 'service' ? SERVICE_STEPS : CUSTOMER_STEPS}
        onClose={(dontShow) => { setClosed(c => ({ ...c, [mode]: true })); setWhatsNew(null); if (dontShow) update({ [tourKey]: true }); }} />
    );
  }

  if (whatsNew) {
    return (
      <Modal title={`What's new in OSCAR ${whatsNew.version}`} icon="sparkles" onClose={() => setWhatsNew(null)}
        footer={<Button variant="primary" onClick={() => setWhatsNew(null)}>Got it</Button>}>
        {whatsNew.notes.map(n => (
          <div key={n.version} style={{ marginBottom: 10 }}>
            {whatsNew.notes.length > 1 && <div className="o-section-title">Version {n.version}</div>}
            <ul className="o-whatsnew">{n.items.map((it, i) => <li key={i}>{it}</li>)}</ul>
          </div>
        ))}
      </Modal>
    );
  }
  return null;
}
