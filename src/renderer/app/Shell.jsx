import { useState, useRef, useEffect } from 'react';
import logo from '../logo.png';
import { Icon, Badge, Dot, Callout, Button } from '../ui';
import { useNav, ROUTES } from './nav';
import { useTheme, useRecent } from './settings';
import { useJobs } from './jobs';
import { useDevice, useLiveDevices, useNow, cellProblems } from './device';
import { useNotify } from './notify';
import { useRecorder, useRecorderSummary } from './recorder';
import { useCompanion } from './companion';
import { useConnectivity } from './connectivity';
import { useTagNames } from './settings';
import { getTagDisplayName } from '../utils/tagNames';
import CommandPalette from './CommandPalette';
import Onboarding from './Onboarding';

export default function Shell({ children }) {
  return (
    <div className="sh">
      <Sidebar />
      <main className="sh-main" id="main">{children}</main>
      <StatusBar />
      <Onboarding />
      <CommandPalette />
      <AppEvents />
    </div>
  );
}

// App-wide listeners: "Sign in again" buttons, and the Recent jobs list.
function AppEvents() {
  const { mode, go } = useNav();
  const jobs = useJobs();
  const { push } = useRecent();
  useEffect(() => {
    const onSignIn = () => { if (mode === 'service') go('jobs', { signIn: Date.now() }); };
    window.addEventListener('oscar:signin', onSignIn);
    return () => window.removeEventListener('oscar:signin', onSignIn);
  }, [mode, go]);
  const num = jobs?.activeJob?.metadata?.jobNumber;
  const company = jobs?.activeJob?.metadata?.leadCompany || jobs?.activeJob?.metadata?.customer || '';
  useEffect(() => { if (mode === 'service' && num) push({ jobNumber: num, company }); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [mode, num]);
  return null;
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
      <button className="sh-search" onClick={() => window.dispatchEvent(new CustomEvent('oscar:search'))} title="Search (Ctrl+K)">
        <Icon name="search" size={15} /><span>Search…</span><kbd>Ctrl K</kbd>
      </button>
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

// One light for the whole measuring setup: red = can't measure, amber =
// something needs a look, green = all good. Click for what to check.
function useHealth() {
  const { connected } = useDevice();
  const snap = useLiveDevices();
  const now = useNow();
  const rec = useRecorder();
  const { tagNames } = useTagNames();
  const liveCount = Object.values(snap.lastReal).filter(t => now - t < 5000).length;
  if (!connected) return { tone: 'bad', label: 'Dongle unplugged', help: 'Plug the T24 USB dongle into this computer. Recording carries on when it is plugged back in.' };
  const ids = rec?.dualMode ? ['A', 'B'] : ['A'];
  const tags = rec ? ids.flatMap(id => rec.tests[id].tags.slice(0, rec.tests[id].cellCount)).filter(Boolean) : [];
  const probs = cellProblems(tags, snap, now).filter(p => p.kind !== 'frozen');
  if (probs.length) {
    const names = probs.map(p => getTagDisplayName(p.tag, tagNames)).join(', ');
    return { tone: rec?.anyRecording ? 'bad' : 'warn', label: `${probs.length} cell${probs.length === 1 ? '' : 's'} not reporting`, help: `${names}: check each is switched on, its battery, and that it is in range. Try Wake sensors on the Record screen.` };
  }
  if (liveCount === 0) return { tone: 'warn', label: 'No load cells heard', help: 'The dongle is connected but no transmitter has reported. Switch them on, or press Wake sensors.' };
  if (tags.length) return { tone: 'ok', label: `All ${tags.length} cell${tags.length === 1 ? '' : 's'} live`, help: `${liveCount} transmitter${liveCount === 1 ? '' : 's'} heard in total.` };
  return { tone: 'ok', label: `${liveCount} transmitter${liveCount === 1 ? '' : 's'} live`, help: 'No cells assigned to a test yet. Pick them on the Record screen.' };
}

export function StatusBar() {
  const health = useHealth();
  const conn = useConnectivity();
  const { mode, go } = useNav();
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

  const worst = notices.some(n => n.tone === 'bad') ? 'bad' : notices.length ? 'warn' : null;

  return (
    <footer className="sh-status no-print">
      <button className={`it sh-health ${health.tone}`} onClick={() => go('live')} title={health.help}>
        <Dot tone={health.tone} pulse={health.tone === 'bad'} />{health.label}
      </button>
      {!conn.online && <span className="it bad" title="Your work is saved on this computer. E-mails wait in the outbox until you are back online."><Icon name="cloudOff" size={14} />Offline</span>}
      {conn.outbox.length > 0 && (
        <button className="it" style={{ color: 'var(--warn)', fontWeight: 600 }} onClick={conn.flush}
          title={`${conn.outbox.map(o => `${o.subject} → ${o.to}`).join('\n')}\n\nClick to try sending now.`}>
          <Icon name="mail" size={14} />{conn.outbox.length} e-mail{conn.outbox.length === 1 ? '' : 's'} waiting to send
        </button>
      )}
      {rec.recording && (
        <span className="it rec"><Dot tone="bad" pulse />Recording · {fmtDuration(rec.elapsedMs)} · {rec.samples.toLocaleString()} samples</span>
      )}
      {rec.lastAutosave && rec.recording && <span className="it">Autosaved {new Date(rec.lastAutosave).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>}
      <div className="right">
        {mode === 'service' && jobs && (
          <span className={`it${jobs.saveStatus === 'error' ? ' bad' : ''}`} title="Job data on this computer">
            <Icon name={jobs.saveStatus === 'error' ? 'cloudOff' : 'save'} size={14} />
            {jobs.saveStatus === 'saving' ? 'Saving…' : jobs.saveStatus === 'error' ? 'Save failed — check disk space' : jobs.lastSavedAt ? `All changes saved ${new Date(jobs.lastSavedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'All changes saved'}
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
