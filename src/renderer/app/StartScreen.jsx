import { useState } from 'react';
import logo from '../logo.png';
import { Icon, Button, Modal, Input, Field } from '../ui';
import { useNav } from './nav';
import { useSettings, useTheme } from './settings';
import { SettingsModal } from '../features/settings/SettingsScreen';

const DEFAULT_PIN = '8100';

export default function StartScreen() {
  const { enterMode } = useNav();
  const { settings } = useSettings();
  const { theme, toggle } = useTheme();
  const [pinOpen, setPinOpen] = useState(false);
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [showSettings, setShowSettings] = useState(false);

  const servicePin = String(settings.servicePin || DEFAULT_PIN);
  const submit = () => {
    if (pin === servicePin) { setPinOpen(false); setPin(''); enterMode('service'); }
    else { setError('Incorrect PIN'); setPin(''); }
  };

  return (
    <div className="start">
      <div className="start-inner">
        <div className="start-head">
          <img src={logo} alt="Hydro-Wates" />
          <div>
            <h1>OSCAR</h1>
            <p>Operational Service &amp; Certification Analysis Reporter</p>
          </div>
          <div className="tools">
            <Button variant="ghost" icon={theme === 'dark' ? 'sun' : 'moon'} onClick={toggle} aria-label="Toggle theme" title="Toggle theme" />
            <Button variant="ghost" icon="settings" onClick={() => setShowSettings(true)} aria-label="Settings" title="Settings" />
          </div>
        </div>

        <div className="start-cards">
          <button className="start-card" onClick={() => enterMode('customer')}>
            <span className="ico"><Icon name="live" size={24} /></span>
            <h2>Customer Center</h2>
            <p>Watch live load cell readings and record a test.</p>
            <ul>
              <li>Live totals, peaks and graph</li>
              <li>Save recordings, CSV and PDF reports</li>
              <li>Follow along on your phone</li>
            </ul>
            <span className="go">Open <Icon name="arrowRight" size={16} /></span>
          </button>
          <button className="start-card gold" onClick={() => { setPinOpen(true); setError(''); }}>
            <span className="ico"><Icon name="cert" size={24} /></span>
            <h2>Service</h2>
            <p>Run a job from start to signed certificate.</p>
            <ul>
              <li>Pick the job from SharePoint</li>
              <li>Record one or two tests at once</li>
              <li>Review data and issue certificates</li>
            </ul>
            <span className="go"><Icon name="lock" size={15} /> Technicians only</span>
          </button>
        </div>
        <div className="start-foot">Hydro-Wates · Houston, TX</div>
      </div>

      {pinOpen && (
        <Modal title="Service mode" icon="lock" onClose={() => { setPinOpen(false); setPin(''); }}
          footer={<><Button onClick={() => setPinOpen(false)}>Cancel</Button><Button variant="primary" onClick={submit}>Unlock</Button></>}>
          <Field label="Enter the technician PIN" error={error}>
            <Input className="pin-input" type="password" autoFocus maxLength={10} value={pin}
              onChange={e => { setPin(e.target.value); setError(''); }}
              onKeyDown={e => e.key === 'Enter' && submit()} />
          </Field>
        </Modal>
      )}
      {showSettings && <SettingsModal onClose={() => setShowSettings(false)} />}
    </div>
  );
}
