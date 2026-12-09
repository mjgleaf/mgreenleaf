import { createContext, useContext, useEffect, useRef, useState, useCallback, useSyncExternalStore, useMemo } from 'react';
import { getElectronAPI } from '../utils/electronAPI';
import { liveStore, useDevice, cellProblems } from './device';
import { getTagDisplayName } from '../utils/tagNames';
import { useSettings, useTagNames } from './settings';
import { useJobs } from './jobs';
import { useNav } from './nav';
import { useNotify } from './notify';
import { useDialog } from '../ui';

// ─────────────────────────────────────────────────────────────────────────
// Recording engine shared by Customer and Service mode.
//
// Recorded rows keep the exact v1 shape so saved jobs, sessions, CSV export
// and certificates read them unchanged:
//   { tag, value, tareOffset, timestamp, synthetic?, Tag, "Total Load", "Elapsed (ms)" }
// One row per sampled packet; "Total Load" is the packet's value plus the
// latest value of every other assigned cell at that moment.
// ─────────────────────────────────────────────────────────────────────────

// Module scope on purpose (see v1 LiveView): a stop continuation that is still
// awaiting I/O when a NEW recording starts must not touch the new recording's
// safety log, autosave or buffers.
let recordingGeneration = 0;

export const SAMPLE_RATES = [
  { value: 0, label: 'Continuous' },
  { value: 1000, label: 'Every 1 s' },
  { value: 10000, label: 'Every 10 s' },
  { value: 30000, label: 'Every 30 s' },
  { value: 60000, label: 'Every 1 min' },
  { value: 300000, label: 'Every 5 min' },
  { value: 600000, label: 'Every 10 min' },
];

export const JOB_NUMBER_RE = /^HWI-\d{2}-\d{3}$/i;
const PHASE_LABEL = { function: 'Function Test', static: 'Static Hold' };

function newTest(id) {
  return {
    id,
    tags: Array(10).fill(null),
    cellCount: 1,
    recording: false,
    rows: [],          // mutable buffer (never copied per packet)
    markers: [],
    peaks: {},         // tag -> signed value with largest magnitude
    peakTotal: null,   // { value, elapsedMs } — highest simultaneous total
    startedAt: null,
    lastLogged: {},    // tag -> timestamp
    autosaveTimer: null,
    version: 0,
  };
}

// Throttled change feed for the (large, mutable) test buffers.
function createTicker(ms) {
  const ls = new Set();
  let v = 0, pending = false;
  return {
    subscribe: (l) => { ls.add(l); return () => ls.delete(l); },
    get: () => v,
    bump: () => {
      if (pending) return;
      pending = true;
      setTimeout(() => { pending = false; v++; ls.forEach(l => l()); }, ms);
    },
    now: () => { v++; ls.forEach(l => l()); },
  };
}

const RecorderCtx = createContext(null);

export function RecorderProvider({ children }) {
  const { connected } = useDevice();
  const { settings, loaded: settingsLoaded, update: updateSettings } = useSettings();
  const { tagNames } = useTagNames();
  const jobs = useJobs();
  const nav = useNav();
  const notify = useNotify();
  const dialog = useDialog();

  const tests = useRef({ A: newTest('A'), B: newTest('B') }).current;
  const ticker = useRef(createTicker(250)).current;
  const version = useSyncExternalStore(ticker.subscribe, ticker.get);

  // Shared live settings
  const [logInterval, setLogInterval] = useState(0);
  const [wll, setWll] = useState(0);
  const [targetLoad, setTargetLoad] = useState(0); // lbs; chime + notice when a recording test reaches it
  const [muted, setMuted] = useState(false);
  const [dualMode, setDualModeState] = useState(false);
  const [keepAwake, setKeepAwakeState] = useState(false);
  const [displayUnit, setDisplayUnit] = useState('lbs');
  const [xUnit, setXUnit] = useState('min');
  const [sessionName, setSessionName] = useState('');
  const [overloadTags, setOverloadTags] = useState(() => new Set());
  const [lastAutosave, setLastAutosave] = useState(null);
  const [recovery, setRecovery] = useState(null);       // null | 'available'
  const [pendingSave, setPendingSave] = useState(null); // stopped Service recording awaiting a job number
  const [loadedSession, setLoadedSession] = useState(null); // { id, name } when Test A holds a recording from history

  const refs = useRef({});
  Object.assign(refs.current, { logInterval, wll, targetLoad, muted, dualMode, sessionName, mode: nav.mode, jobs, tagNames, settings, go: nav.go });

  const preview = useRef([]); // rolling 30 s of { Tag, value, timestamp, "Elapsed (ms)" }

  const anyRecording = tests.A.recording || tests.B.recording;
  jobs.recordingRef.current = anyRecording;

  // ── Preferences (persisted like v1 customerPrefs) ──
  const prefsLoaded = useRef(false);
  useEffect(() => {
    if (!settingsLoaded || prefsLoaded.current) return;
    const p = settings.livePrefs || settings.customerPrefs || {};
    if (p.cellCount) tests.A.cellCount = p.cellCount;
    if (p.logInterval !== undefined) setLogInterval(p.logInterval);
    if (p.wllThreshold !== undefined) setWll(p.wllThreshold);
    if (p.targetLoad !== undefined) setTargetLoad(p.targetLoad);
    if (p.muted !== undefined) setMuted(!!p.muted);
    if (p.displayUnit) setDisplayUnit(p.displayUnit);
    if (p.xUnit) setXUnit(p.xUnit);
    if (p.keepAwake) {
      setKeepAwakeState(true);
      // Restoring the checkbox without engaging the blocker let the PC idle-sleep.
      getElectronAPI().toggleKeepAwake(true)?.catch?.(() => {});
    }
    prefsLoaded.current = true;
    ticker.now();
  }, [settingsLoaded]);

  useEffect(() => {
    if (!prefsLoaded.current) return;
    const t = setTimeout(() => updateSettings({
      livePrefs: { cellCount: tests.A.cellCount, logInterval, wllThreshold: wll, targetLoad, keepAwake, displayUnit, xUnit, muted },
    }), 1000);
    return () => clearTimeout(t);
  }, [logInterval, wll, targetLoad, keepAwake, displayUnit, xUnit, muted, tests.A.cellCount, version]);

  // ── Overload beep ──
  const audio = useRef(null);
  const lastBeep = useRef(0);
  useEffect(() => {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) audio.current = new AC();
    // Browsers start audio suspended until a user gesture.
    const unlock = () => audio.current?.state === 'suspended' && audio.current.resume();
    window.addEventListener('pointerdown', unlock);
    return () => { window.removeEventListener('pointerdown', unlock); audio.current?.close(); };
  }, []);
  const beep = (freq = 880, at = 0, force = false) => {
    const ctx = audio.current;
    const now = Date.now();
    if (!ctx || refs.current.muted) return;
    if (!force && now - lastBeep.current < 400) return;
    lastBeep.current = now;
    if (ctx.state === 'suspended') { ctx.resume(); return; }
    try {
      const osc = ctx.createOscillator(); const gain = ctx.createGain();
      osc.connect(gain); gain.connect(ctx.destination);
      osc.type = 'square'; osc.frequency.value = freq; gain.gain.value = 0.3;
      osc.start(ctx.currentTime + at); osc.stop(ctx.currentTime + at + 0.15);
    } catch { /* ignore */ }
  };
  // Distinct sounds: overload = fast high beeps; cell lost = two low tones;
  // target reached = rising two-note chime.
  const lostSound = () => { beep(440, 0, true); beep(330, 0.22, true); };
  const targetSound = () => { beep(660, 0, true); beep(990, 0.2, true); };

  const activeTagsOf = (t) => t.tags.slice(0, t.cellCount);
  const assignedTags = () => [
    ...activeTagsOf(tests.A),
    ...(refs.current.dualMode ? activeTagsOf(tests.B) : []),
  ].filter(Boolean);

  // ── Test watchdog (twice a second while recording) ──
  //  - a cell used by a recording test stops reporting → notice + two low tones
  //  - a recording test's total reaches the target load → chime + toast (once)
  const alerted = useRef(new Set());
  const connectedRef = useRef(connected); connectedRef.current = connected;
  useEffect(() => {
    const iv = setInterval(() => {
      const r = refs.current;
      const recTests = [tests.A, tests.B].filter(t => t.recording && (t.id === 'A' || r.dualMode));
      if (!recTests.length) { alerted.current.clear(); return; }
      const snap = liveStore.get();
      const now = Date.now();
      const name = (tag) => getTagDisplayName(tag, r.tagNames || {});

      // The dongle-unplugged warning already covers every cell at once.
      if (connectedRef.current) {
        const tags = recTests.flatMap(t => activeTagsOf(t)).filter(Boolean);
        const silent = cellProblems(tags, snap, now).filter(p => p.kind === 'silent' || p.kind === 'missing').map(p => p.tag);
        for (const tag of silent) {
          if (alerted.current.has(tag)) continue;
          alerted.current.add(tag);
          lostSound();
          notify.notice({ key: `silent-${tag}`, tone: 'bad', title: `${name(tag)} stopped reporting`,
            message: 'Recording continues with the other cells. Check the transmitter is switched on, its battery, and that nothing is blocking it from the dongle. Try Wake sensors.' });
        }
        for (const tag of [...alerted.current]) {
          if (!silent.includes(tag)) {
            alerted.current.delete(tag);
            notify.dismissNotice(`silent-${tag}`);
            notify.ok(`${name(tag)} is reporting again`);
          }
        }
      }

      if (r.targetLoad > 0) {
        for (const t of recTests) {
          if (t.targetHit) continue;
          const total = activeTagsOf(t).reduce((a, tag) => a + (tag && snap.devices[tag] ? snap.devices[tag].value : 0), 0);
          if (Math.abs(total) >= r.targetLoad) {
            t.targetHit = true;
            targetSound();
            notify.ok(`Target load reached${r.dualMode ? ` · Test ${t.id}` : ''}`, `${Math.round(Math.abs(total)).toLocaleString()} lbs (target ${Math.round(r.targetLoad).toLocaleString()} lbs)`);
          }
        }
      }
    }, 500);
    return () => clearInterval(iv);
  }, []);

  // ── Packet handling (synchronous, unthrottled) ──
  useEffect(() => liveStore.onPacket((packet, devices) => {
    const r = refs.current;
    let changed = false;

    // Overload: only cells assigned to a test (v1 also alarmed on unassigned
    // cells lying around the yard). Set identity stays stable unless
    // membership changes, so phones don't re-vibrate on every sample.
    const assigned = assignedTags();
    const over = r.wll > 0 && assigned.includes(packet.tag) && Math.abs(packet.value) > r.wll;
    setOverloadTags(prev => {
      if (over === prev.has(packet.tag)) return prev;
      const next = new Set(prev);
      if (over) next.add(packet.tag); else next.delete(packet.tag);
      return next;
    });
    if (over) beep();

    for (const t of [tests.A, tests.B]) {
      if (t.id === 'B' && !r.dualMode) continue;
      const active = activeTagsOf(t);
      if (!t.recording || !active.includes(packet.tag)) continue;

      if (!packet.synthetic) {
        const cur = t.peaks[packet.tag];
        if (cur === undefined || Math.abs(packet.value) > Math.abs(cur)) t.peaks[packet.tag] = packet.value;
      }
      const last = t.lastLogged[packet.tag] || 0;
      if (r.logInterval === 0 || packet.timestamp - last >= r.logInterval) {
        const first = t.rows.length ? t.rows[0].timestamp : packet.timestamp;
        let total = 0;
        active.forEach(tag => {
          if (!tag) return;
          if (tag === packet.tag) total += packet.value;
          else if (devices[tag]) total += devices[tag].value;
        });
        const row = { ...packet, 'Total Load': total, Tag: packet.tag, 'Elapsed (ms)': packet.timestamp - first };
        t.rows.push(row);
        if (!t.peakTotal || Math.abs(total) > Math.abs(t.peakTotal.value)) t.peakTotal = { value: total, elapsedMs: row['Elapsed (ms)'] };
        t.lastLogged[packet.tag] = packet.timestamp;
        changed = true;
      }
    }

    // Auto-claim newly heard transmitters into empty Test A slots (single-test
    // mode only — in dual mode the operator splits cells between tests).
    const A = tests.A;
    if (!A.recording && !r.dualMode && !A.tags.includes(packet.tag)) {
      const empty = A.tags.findIndex(x => x === null);
      if (empty !== -1 && empty < A.cellCount) { A.tags = A.tags.map((x, i) => i === empty ? packet.tag : x); changed = true; }
    }

    const now = Date.now();
    const buf = preview.current;
    while (buf.length && now - buf[0].timestamp >= 30000) buf.shift();
    const first = buf.length ? buf[0].timestamp : now;
    buf.push({ Tag: packet.tag, value: packet.value, timestamp: packet.timestamp, 'Elapsed (ms)': packet.timestamp - first });

    // The preview buffer always changed, so always schedule a (throttled) redraw.
    void changed;
    ticker.bump();
  }), []);

  // ── Polling follows the assigned cells ──
  const tagKey = assignedTags().join(',');
  useEffect(() => {
    const api = getElectronAPI();
    if (connected && tagKey) api.startPolling(tagKey.split(','));
    else api.stopPolling();
    if (connected) api.getKeepStatus?.().then(v => typeof v === 'boolean' && setKeepAwakeState(v)).catch(() => {});
  }, [connected, tagKey, dualMode]);

  // ── Autosave ──
  const autosave = useCallback(async (t) => {
    const api = getElectronAPI();
    if (!t.recording || !t.rows.length || !api.autosaveSession) return;
    const r = refs.current;
    const base = r.mode === 'service' ? (r.jobs.jobNumber || 'service-autosave') : (r.sessionName || `autosave-${new Date().toISOString().slice(0, 10)}`);
    const name = r.dualMode ? `${base} — Test ${t.id}` : base;
    try {
      const res = await api.autosaveSession({
        name, data: t.rows.slice(),
        meta: { cellCount: t.cellCount, tags: activeTagsOf(t).filter(Boolean), peakValues: { ...t.peaks }, markers: t.markers.slice(), mode: r.mode },
      });
      if (res?.success === false) throw new Error(res.error);
      setLastAutosave(Date.now());
    } catch {
      notify.warn('Auto-save is failing', 'Disk full or locked? The recording is only in memory — stop and save soon.');
    }
  }, [notify]);

  const startAutosave = (t) => {
    clearInterval(t.autosaveTimer);
    t.autosaveTimer = setInterval(() => autosave(t), 60000);
  };

  // ── Start ──
  const start = useCallback((id) => {
    const t = tests[id];
    const other = tests[id === 'A' ? 'B' : 'A'];
    if (t.recording) return null;
    if (!activeTagsOf(t).some(Boolean)) return `Assign at least one load cell${refs.current.dualMode ? ` to Test ${id}` : ''} before recording.`;
    Object.assign(t, { rows: [], markers: [], peaks: {}, peakTotal: null, lastLogged: {}, startedAt: Date.now(), recording: true, targetHit: false });
    if (id === 'A') setLoadedSession(null);
    setRecovery(null); // the archived recovery files are no longer offered
    recordingGeneration += 1;
    // One shared safety log spans the whole recording window.
    if (!other.recording) getElectronAPI().startSafetyLog?.(refs.current.logInterval);
    startAutosave(t);
    jobs.recordingRef.current = true;
    ticker.now();
    return null;
  }, []);

  // ── Stop ──
  // Durable steps first, then the mode-specific hand-off.
  const stop = useCallback(async (id) => {
    const api = getElectronAPI();
    const t = tests[id];
    const other = tests[id === 'A' ? 'B' : 'A'];
    if (!t.recording) return;
    const myGen = recordingGeneration;
    const owns = () => recordingGeneration === myGen;
    t.recording = false;
    clearInterval(t.autosaveTimer); t.autosaveTimer = null;
    jobs.recordingRef.current = other.recording;
    ticker.now();

    const data = t.rows.slice();
    const markers = t.markers.slice();
    const r = refs.current;
    const label = r.dualMode ? `Test ${id}` : null;

    if (!data.length) {
      if (!other.recording && owns()) api.stopSafetyLog?.();
      notify.warn('Nothing was recorded', 'No samples arrived while recording, so there is nothing to save.');
      return;
    }

    if (r.mode !== 'service') {
      // Customer: flush the full recording to _autosave.json BEFORE stopping
      // the safety log (the Aug 6 data-loss fix). It stays offered for
      // recovery until saved to Recordings.
      let flushed = false;
      try {
        const res = await api.autosaveSession({
          name: r.sessionName || `Session ${new Date().toLocaleString()}`, data,
          meta: { cellCount: t.cellCount, tags: activeTagsOf(t).filter(Boolean), peakValues: { ...t.peaks }, markers, stoppedAt: new Date().toISOString() },
        });
        flushed = res?.success !== false;
      } catch { flushed = false; }
      if (owns() && !other.recording) api.stopSafetyLog?.();
      if (!flushed) notify.error('Backup on stop failed', owns()
        ? 'This recording exists only in this window. Save it to Recordings now.'
        : 'The previous recording’s only copy is an archived safety log (safety-log-*.jsonl.bak in the OSCAR app-data folder).');
      else notify.ok('Recording stopped', `${data.length.toLocaleString()} samples. Save it to Recordings or export it below.`);
      return;
    }

    // Service: write the recording to its own session file first.
    let backedUp = false;
    try {
      const base = r.jobs.jobNumber || 'recording';
      const res = await api.saveSession({ name: label ? `${base} — ${label}` : base, data, meta: { markers, source: 'live-view' } });
      backedUp = !!res?.success;
    } catch { backedUp = false; }
    if (!other.recording && owns()) api.stopSafetyLog?.();

    // Retire the crash-recovery nets only once this recording has a durable
    // copy, no other test still relies on them and no newer recording owns them.
    const clearNets = () => {
      if (!backedUp || other.recording || !owns()) return;
      api.clearRecovery?.();
      api.clearAutosave?.();
    };
    const clearBuffers = () => { if (owns()) { t.rows = []; t.markers = []; ticker.now(); } };
    const sp = r.jobs.spJob;
    const pkg = { id, data, markers, label, backedUp, clearNets, clearBuffers };

    if (sp?.QuoteNum) await finishServiceSave(pkg, sp.QuoteNum, sp);
    else setPendingSave(pkg);
  }, []);

  const finishServiceSave = async (pkg, jobNumber, sp = null) => {
    const api = getElectronAPI();
    const meta = {
      ...(sp ? { customer: sp.Customer, leadCompany: sp.LeadCompany, poDate: sp.PODate, poNumber: sp.PONumber } : {}),
      markers: pkg.markers,
      ...(pkg.label ? { fileName: pkg.label } : {}),
    };
    refs.current.jobs.addDataSet(pkg.data, jobNumber, meta);
    if (refs.current.settings.csvOnStop !== false) {
      const csvName = pkg.label ? `${jobNumber}-${pkg.label.replace(/\s+/g, '')}` : jobNumber;
      await api.saveCSV(pkg.data, csvName);
    }
    pkg.clearNets();
    pkg.clearBuffers();
    if (pkg.backedUp) notify.ok(`Saved to ${jobNumber}`, `${pkg.data.length.toLocaleString()} samples added as a new data set.`);
    else notify.error(`Saved to ${jobNumber}, but no backup file`, 'The backup session file could not be written. Keep this window open until you verify the data in Review.');
    // Auto-advance to Review once nothing is recording (v1 behaviour).
    if (!tests.A.recording && !tests.B.recording) refs.current.go('review');
  };

  const resolvePendingSave = async (jobNumber) => {
    const pkg = pendingSave;
    if (!pkg) return;
    setPendingSave(null);
    await finishServiceSave(pkg, jobNumber.toUpperCase());
  };

  const discardPendingSave = async () => {
    const pkg = pendingSave;
    if (!pkg) return;
    const ok = await dialog.confirm({
      title: `Discard this recording?`, danger: true, confirmLabel: 'Discard',
      message: `${pkg.data.length.toLocaleString()} samples.\n\n${pkg.backedUp
        ? 'A backup copy was saved to Recordings, but it will not appear in your jobs.'
        : 'It has NOT been backed up — it will be gone for good.'}`,
    });
    if (!ok) return;
    pkg.clearNets(); // only retires the safety log when a backup exists
    pkg.clearBuffers();
    setPendingSave(null);
  };

  // ── Markers ──
  const toggleMarker = useCallback((id, phase) => {
    const t = tests[id];
    if (!t.recording) return;
    const now = Date.now();
    const ph = t.markers.filter(m => m.phase === phase);
    const last = ph[ph.length - 1];
    if (last && now - last.timestamp < 1000) return; // double-tap guard
    const edge = last?.edge === 'start' ? 'end' : 'start';
    const first = t.rows.length ? t.rows[0].timestamp : now;
    t.markers = [...t.markers, { phase, edge, label: `${PHASE_LABEL[phase]} ${edge === 'start' ? 'Start' : 'End'}`, elapsedMs: now - first, timestamp: now }];
    ticker.now();
  }, []);
  const undoMarker = useCallback((id) => { tests[id].markers = tests[id].markers.slice(0, -1); ticker.now(); }, []);

  // Phone marker taps go to Test A if it is recording, otherwise Test B.
  useEffect(() => getElectronAPI().onCompanionMarkerToggle?.((phase) => {
    if (tests.A.recording) toggleMarker('A', phase);
    else if (tests.B.recording) toggleMarker('B', phase);
  }), [toggleMarker]);

  // ── Cell assignment ──
  const setTag = useCallback((id, index, tag) => {
    const t = tests[id];
    if (t.recording) return;
    t.tags = t.tags.map((x, i) => i === index ? (tag || null) : x);
    ticker.now();
  }, []);
  const setCellCount = useCallback((id, n) => {
    const t = tests[id];
    if (t.recording) return;
    t.cellCount = n;
    ticker.now();
  }, []);
  const setDualMode = useCallback((on) => {
    if (tests.A.recording || tests.B.recording) return;
    setDualModeState(on);
  }, []);
  const setKeepAwake = useCallback(async (on) => {
    setKeepAwakeState(on);
    await getElectronAPI().toggleKeepAwake(on);
  }, []);

  const zero = useCallback(async (tag) => {
    const res = await getElectronAPI().tare(tag);
    // A silent no-op once recorded a whole test with rigging dead weight included.
    if (res && res.success === false) {
      notify.error(`Zero not applied to ${tag}`, `${res.error || 'No reading received yet.'} Wait for a live value, then press Zero again.`);
      return false;
    }
    return true;
  }, [notify]);
  const zeroAll = useCallback(async (id) => {
    const tags = activeTagsOf(tests[id]).filter(Boolean);
    const failed = [];
    for (const tag of tags) {
      const res = await getElectronAPI().tare(tag);
      if (res && res.success === false) failed.push(tag);
    }
    if (failed.length) notify.error('Some cells were not zeroed', `${failed.join(', ')}: no reading received yet.`);
    else if (tags.length) notify.ok('All cells zeroed');
  }, [notify]);
  const clearZeros = useCallback((id) => {
    activeTagsOf(tests[id]).filter(Boolean).forEach(tag => getElectronAPI().clearTare(tag));
    notify.info('Zeros cleared');
  }, [notify]);

  // ── Crash recovery ──
  useEffect(() => {
    getElectronAPI().checkRecovery?.().then(has => has && setRecovery('available')).catch(() => {});
  }, []);

  const resumeRecovery = useCallback(async () => {
    const api = getElectronAPI();
    const data = await api.loadRecovery?.();
    if (!data || !data.length) {
      // Don't consume the offer on a failed read.
      await dialog.alert({ title: 'Nothing could be recovered', message: 'Recovery could not read any samples back. The files were left untouched for manual inspection: safety-log.jsonl and sessions\\_autosave.json in the OSCAR app-data folder.\n\nYou can retry, or discard to archive them.' });
      return;
    }
    const A = tests.A;
    const rtags = [...new Set(data.map(d => d.Tag || d.tag))].filter(Boolean).slice(0, 10);
    A.tags = Array(10).fill(null).map((_, i) => rtags[i] || null);
    A.cellCount = Math.max(A.cellCount, rtags.length || 1);
    A.rows = data; A.markers = []; A.peaks = {}; A.peakTotal = null; A.lastLogged = {};
    data.forEach(row => {
      const tag = row.Tag || row.tag;
      const cur = A.peaks[tag];
      if (!row.synthetic && (cur === undefined || Math.abs(row.value) > Math.abs(cur))) A.peaks[tag] = row.value;
      const tot = row['Total Load'];
      if (typeof tot === 'number' && (!A.peakTotal || Math.abs(tot) > Math.abs(A.peakTotal.value))) A.peakTotal = { value: tot, elapsedMs: row['Elapsed (ms)'] };
    });
    A.startedAt = data[0]?.timestamp || Date.now();
    A.recording = true;
    setDualModeState(false);
    setRecovery(null);
    // Keep appending to the existing safety log (preserve) and flush an
    // autosave immediately — there may be no other on-disk copy yet.
    recordingGeneration += 1;
    api.startSafetyLog?.(refs.current.logInterval, true);
    startAutosave(A);
    autosave(A);
    jobs.recordingRef.current = true;
    ticker.now();
    nav.go('live');
    notify.ok('Recording restored', `${data.length.toLocaleString()} samples recovered. Recording has resumed — stop and save when ready.`);
  }, [autosave]);

  const discardRecovery = useCallback(async () => {
    const ok = await dialog.confirm({ title: 'Discard the recovered recording?', danger: true, confirmLabel: 'Discard',
      message: 'The data will be archived on disk (not deleted), but OSCAR will no longer offer to restore it.' });
    if (!ok) return;
    await getElectronAPI().clearRecovery?.({ discard: true });
    setRecovery(null);
  }, []);

  // ── Recordings (history) ──
  const loadIntoA = useCallback((session) => {
    const A = tests.A;
    if (A.recording || !session?.data) return;
    A.rows = session.data; A.markers = session.meta?.markers || [];
    A.peaks = { ...(session.meta?.peakValues || {}) };
    A.peakTotal = null;
    session.data.forEach(row => {
      const tag = row.Tag || row.tag;
      if (!session.meta?.peakValues) {
        const cur = A.peaks[tag];
        if (!row.synthetic && (cur === undefined || Math.abs(row.value) > Math.abs(cur))) A.peaks[tag] = row.value;
      }
      const tot = row['Total Load'];
      if (typeof tot === 'number' && (!A.peakTotal || Math.abs(tot) > Math.abs(A.peakTotal.value))) A.peakTotal = { value: tot, elapsedMs: row['Elapsed (ms)'] };
    });
    const tags = session.meta?.tags?.length ? session.meta.tags : [...new Set(session.data.map(r => r.Tag || r.tag))].filter(Boolean);
    if (tags.length) {
      A.tags = Array(10).fill(null).map((_, i) => tags[i] || null);
      A.cellCount = session.meta?.cellCount || tags.length;
    }
    A.startedAt = session.data[0]?.timestamp || null;
    setSessionName(session.name || '');
    setLoadedSession({ id: session.id, name: session.name });
    ticker.now();
  }, []);

  const clearA = useCallback(() => {
    const A = tests.A;
    if (A.recording) return;
    Object.assign(A, { rows: [], markers: [], peaks: {}, peakTotal: null, startedAt: null });
    setLoadedSession(null);
    ticker.now();
  }, []);

  // ── Companion phone state ──
  const A = tests.A;
  useEffect(() => {
    const api = getElectronAPI();
    const openPhases = ['function', 'static'].filter(p => {
      const ph = (A.recording ? A.markers : tests.B.markers).filter(m => m.phase === p);
      return ph.length && ph[ph.length - 1].edge === 'start';
    });
    api.companionUpdateState?.({
      selectedTags: A.tags, cellCount: A.cellCount,
      isLogging: anyRecording,
      tagNames, sessionName, loggedSamples: A.rows.length + (dualMode ? tests.B.rows.length : 0),
      peakValues: { ...A.peaks, ...(dualMode ? tests.B.peaks : {}) },
      openPhases,
      activeJobName: nav.mode === 'service' ? (jobs.spJob?.JobName || jobs.jobNumber || '') : '',
    });
  }, [version, tagNames, sessionName, dualMode, nav.mode, jobs.jobNumber]);

  useEffect(() => {
    getElectronAPI().companionUpdateState?.({ overloadTags: [...overloadTags], wllThreshold: wll });
  }, [overloadTags, wll]);

  // Job equipment for the phone's Equipment tab (Service only).
  useEffect(() => {
    const api = getElectronAPI();
    const num = nav.mode === 'service' ? jobs.jobNumber : null;
    if (!num) { api.companionUpdateState?.({ equipmentItems: [] }); return; }
    let cancelled = false;
    api.fetchEquipmentForJob?.(num).then(items => { if (!cancelled) api.companionUpdateState?.({ equipmentItems: items || [] }); })
      .catch(() => { if (!cancelled) api.companionUpdateState?.({ equipmentItems: [] }); });
    return () => { cancelled = true; };
  }, [nav.mode, jobs.jobNumber]);

  const value = useMemo(() => ({
    version, tests, preview: preview.current,
    logInterval, setLogInterval, wll, setWll, targetLoad, setTargetLoad, muted, setMuted, dualMode, setDualMode,
    keepAwake, setKeepAwake, displayUnit, setDisplayUnit, xUnit, setXUnit,
    sessionName, setSessionName, overloadTags, lastAutosave, anyRecording,
    start, stop, toggleMarker, undoMarker, setTag, setCellCount, zero, zeroAll, clearZeros,
    wake: () => getElectronAPI().wakeSensors?.(),
    recovery, resumeRecovery, discardRecovery,
    pendingSave, resolvePendingSave, discardPendingSave,
    loadIntoA, clearA, loadedSession,
  }), [version, logInterval, wll, targetLoad, muted, dualMode, keepAwake, displayUnit, xUnit, sessionName, overloadTags, lastAutosave, anyRecording, recovery, pendingSave, loadedSession]);

  return <RecorderCtx.Provider value={value}>{children}</RecorderCtx.Provider>;
}

export const useRecorder = () => useContext(RecorderCtx);

export function useRecorderSummary() {
  const r = useContext(RecorderCtx);
  const [now, setNow] = useState(Date.now());
  const recording = !!r?.anyRecording;
  useEffect(() => {
    if (!recording) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [recording]);
  if (!r) return { recording: false, samples: 0, elapsedMs: 0, lastAutosave: null };
  const { A, B } = r.tests;
  const starts = [A, B].filter(t => t.recording).map(t => t.startedAt);
  return {
    recording,
    samples: A.rows.length + (r.dualMode ? B.rows.length : 0),
    elapsedMs: starts.length ? now - Math.min(...starts) : 0,
    lastAutosave: r.lastAutosave,
  };
}
