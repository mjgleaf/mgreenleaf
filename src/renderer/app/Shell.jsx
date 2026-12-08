import { useState, useRef, useEffect } from 'react';
import logo from '../logo.png';
import { Icon, Badge, Dot, Callout, Button } from '../ui';
import { useNav, ROUTES } from './nav';
import { useTheme, useSettings } from './settings';
import WelcomeGuide from '../features/tools/WelcomeGuide';
import { useJobs } from './jobs';
import { useDevice, useLiveDevices, useNow } from './device';
import { useNotify } from './notify';
import { useRecorderSummary } from './recorder';
import { useCompanion } from './companion';

export default function Shell({ children }) {
  return (
    <div className="sh">
      <Sidebar />
      <main className="sh-main" id="main">{children}</main>
      <StatusBar />
      <FirstRunGuide />
    </div>
  );
}

// Customer mode opens the setup guide once, until it is dismissed for good.
function FirstRunGuide() {
  const { mode } = useNav();
  const { settings, loaded, update } = useSettings();
  const [closed, setClosed] = useState(false);
  if (mode !== 'customer' || !loaded || closed || settings.customerWelcomeDismissed) return null;
  return <WelcomeGuide onClose={(dontShow) => { setClosed(true); if (dontShow) update({ customerWelcomeDismissed: true }); }} />;
}

function Sidebar() {
  const { mode, route, go, exitMode } = useNav();
  const { theme, toggle } = useTheme();
  const jobs = useJobs();
  const rec = useRecorderSummary();
  const companion = useCompanion();
  const items = ROUTES[mode] || [];
  const job = jobs?.activeJob;

  // Workflow ticks: guidance only, never locks.
  const done = {
    jobs: !!job,
    live: !!job?.dataSets?.length,
    review: !!job?.dataSets?.length,
    cert: !!job?.metadata?.certificates?.some?.(c => c?.finalizedAt),
  };

  const tail = (id) => {
    if (id === 'live' && rec.recording) return <Dot tone="bad" pulse title="Recording" />;
    if (id === 'review' && job?.dataSets?.length) return <Badge>{job.dataSets.length}</Badge>;
    if (id === 'companion' && companion.running) return <Badge tone={companion.clients ? 'ok' : undefined}>{companion.clients}</Badge>;
    if (id === 'leaks' && companion.leaks.length) return <Badge>{companion.leaks.length}</Badge>;
    return null;
  };

  return (
    <aside className="sh-side no-print">
      <div className="sh-brand">
        <img src={logo} alt="Hydro-Wates" />
        <div className="name">OSCAR<span className="mode">{mode === 'service' ? 'Service' : 'Customer Center'}</span></div>
      </div>
      {items.map((it, i) => it.section ? <div key={i} className="sh-section">{it.section}</div> : (
        <button key={it.id} className={`sh-nav${route === it.id ? ' on' : ''}`} onClick={() => go(it.id)} aria-current={route === it.id ? 'page' : undefined}>
          <span className="ico"><Icon name={it.icon} size={17} /></span>
          {it.label}
          {tail(it.id) ? <span className="tail">{tail(it.id)}</span>
            : it.step ? <span className={`step${done[it.id] ? ' done' : ''}`}>{done[it.id] ? '✓' : it.step}</span> : null}
        </button>
      ))}
      <div className="sh-spacer" />
      {mode === 'service' && (
        <button className="sh-job" onClick={() => go('jobs')} title="Change job">
          <span className="lbl">Current job</span>
          {job ? <><b>{job.metadata?.jobNumber || 'Unnamed job'}</b>{job.metadata?.leadCompany || job.metadata?.customer || ''}</>
            : <b style={{ color: 'var(--muted)', fontWeight: 500 }}>No job selected</b>}
        </button>
      )}
      <button className="sh-nav" onClick={toggle}>
        <span className="ico"><Icon name={theme === 'dark' ? 'sun' : 'moon'} size={17} /></span>
        {theme === 'dark' ? 'Light theme' : 'Dark theme'}
      </button>
      {mode === 'service' && (
        <button className={`sh-nav${route === 'settings' ? ' on' : ''}`} onClick={() => go('settings')}>
          <span className="ico"><Icon name="settings" size={17} /></span>Settings
        </button>
      )}
      <button className="sh-nav" onClick={exitMode} disabled={rec.recording} title={rec.recording ? 'Stop recording before leaving' : undefined}
        style={rec.recording ? { opacity: .5 } : undefined}>
        <span className="ico"><Icon name="logout" size={17} /></span>Switch mode
      </button>
    </aside>
  );
}

function fmtDuration(ms) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return `${h ? h + ':' : ''}${String(m).padStart(h ? 2 : 1, '0')}:${String(sec).padStart(2, '0')}`;
}

export function StatusBar() {
  const { connected } = useDevice();
  const { mode } = useNav();
  const snap = useLiveDevices();
  const now = useNow();
  const jobs = useJobs();
  const rec = useRecorderSummary();
  const companion = useCompanion();
  const { notices, dismissNotice } = useNotify();
  const [trayOpen, setTrayOpen] = useState(false);
  const trayRef = useRef(null);

  useEffect(() => {
    if (!trayOpen) return;
    const close = e => { if (!trayRef.current?.contains(e.target)) setTrayOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [trayOpen]);

  const liveCount = Object.values(snap.lastReal).filter(t => now - t < 5000).length;
  const worst = notices.some(n => n.tone === 'bad') ? 'bad' : notices.length ? 'warn' : null;

  return (
    <footer className="sh-status no-print">
      <span className={`it${connected ? '' : ' bad'}`}><Dot tone={connected ? 'ok' : 'bad'} />{connected ? 'Dongle connected' : 'Dongle disconnected'}</span>
      {connected && <span className="it"><Icon name="wifi" size={14} />{liveCount} transmitter{liveCount === 1 ? '' : 's'} live</span>}
      {rec.recording && (
        <span className="it rec"><Dot tone="bad" pulse />Recording · {fmtDuration(rec.elapsedMs)} · {rec.samples.toLocaleString()} samples</span>
      )}
      {rec.lastAutosave && rec.recording && <span className="it">Autosaved {new Date(rec.lastAutosave).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>}
      <div className="right">
        {mode === 'service' && jobs && (
          <span className={`it${jobs.saveStatus === 'error' ? ' bad' : ''}`} title="Job data on this computer">
            <Icon name={jobs.saveStatus === 'error' ? 'cloudOff' : 'save'} size={14} />
            {jobs.saveStatus === 'saving' ? 'Saving…' : jobs.saveStatus === 'error' ? 'Save failed' : 'All changes saved'}
          </span>
        )}
        {companion.running && <span className="it"><Icon name="phone" size={14} />{companion.clients} phone{companion.clients === 1 ? '' : 's'}</span>}
        <div ref={trayRef} style={{ position: 'relative' }}>
          <button className="it" onClick={() => setTrayOpen(o => !o)} aria-label={`${notices.length} notices`}
            style={worst ? { color: `var(--${worst})`, fontWeight: 600 } : undefined}>
            <Icon name="bell" size={14} />{notices.length ? `${notices.length} notice${notices.length === 1 ? '' : 's'}` : 'No notices'}
          </button>
          {trayOpen && (
            <div className="sh-tray">
              {notices.length === 0 ? <div className="o-muted" style={{ padding: 10 }}>Nothing needs your attention.</div>
                : notices.map(n => (
                  <Callout key={n.key} tone={n.tone} title={n.title}
                    actions={<Button size="sm" variant="ghost" onClick={() => dismissNotice(n.key)}>Dismiss</Button>}>
                    <div style={{ color: 'var(--muted)' }}>{n.message}</div>
                  </Callout>
                ))}
            </div>
          )}
        </div>
      </div>
    </footer>
  );
}
