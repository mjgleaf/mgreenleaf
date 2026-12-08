import { createContext, useContext, useEffect, useState, useSyncExternalStore, useRef } from 'react';
import { getElectronAPI } from '../utils/electronAPI';
import { useNotify } from './notify';

// ── Live packet store ────────────────────────────────────────────────────
// Packets arrive many times a second per cell. They are kept outside React
// state; components subscribe through useLiveDevices(), which re-renders at
// most ~8 times a second, so the UI stays smooth however fast data arrives.
const listeners = new Set();
const packetListeners = new Set();
let devices = {};        // tag -> latest packet { tag, value, tareOffset, timestamp, synthetic }
let lastReal = {};       // tag -> timestamp of last real (non-synthetic) packet
let snapshot = { devices, lastReal };
let dirty = false;
let flushTimer = null;

function flush() {
  flushTimer = null;
  if (!dirty) return;
  dirty = false;
  snapshot = { devices, lastReal };
  listeners.forEach(l => l());
}

function ingest(packet) {
  devices = { ...devices, [packet.tag]: packet };
  // Synthetic watchdog packets repeat the last value; they must not make a
  // dead transmitter look live.
  if (!packet.synthetic) lastReal = { ...lastReal, [packet.tag]: packet.timestamp };
  packetListeners.forEach(l => l(packet, devices));
  dirty = true;
  if (!flushTimer) flushTimer = setTimeout(flush, 125);
}

export const liveStore = {
  subscribe(l) { listeners.add(l); return () => listeners.delete(l); },
  get: () => snapshot,
  current: () => devices,
  // Raw per-packet hook for recorders (called synchronously, unthrottled).
  onPacket(l) { packetListeners.add(l); return () => packetListeners.delete(l); },
};

export const useLiveDevices = () => useSyncExternalStore(liveStore.subscribe, liveStore.get);

// Ticks once a second so "3 s ago" style labels stay fresh.
export function useNow(interval = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), interval); return () => clearInterval(t); }, [interval]);
  return now;
}

// Signal state for one tag: live < 2 s, heartbeat < 5 s, otherwise stale.
export function signalOf(tag, snap, now) {
  const t = snap.lastReal[tag];
  if (!t) return { tone: undefined, label: 'No signal', age: null };
  const age = now - t;
  if (age < 2000) return { tone: 'ok', label: 'Live', age };
  if (age < 5000) return { tone: 'ok', label: `${Math.round(age / 1000)} s ago`, age };
  return { tone: 'warn', label: `${Math.round(age / 1000)} s ago`, age };
}

// ── Device status + main-process notices ────────────────────────────────
const DeviceCtx = createContext({ status: 'disconnected' });

export function DeviceProvider({ children }) {
  const [status, setStatus] = useState('disconnected');
  const notify = useNotify();
  const notifyRef = useRef(notify);
  notifyRef.current = notify;

  useEffect(() => {
    const api = getElectronAPI();
    api.getDeviceStatus?.().then(s => s && setStatus(s)).catch(() => {});
    const offStatus = api.onDeviceStatusChanged?.(s => s && setStatus(s));
    const offData = api.onLiveData?.(ingest);

    // Notices that fired before the UI was listening, then live ones.
    const showSafety = (info) => notifyRef.current.notice({
      key: 'safety-log', tone: 'bad', title: 'Crash-recovery log is failing to write',
      message: `${info?.message || 'Unknown error'}. Recording continues, but a crash could lose data. Free disk space or restart soon, and stop & save as early as practical.`,
      onDismiss: () => api.dismissNotices?.({ safetyLog: true }),
    });
    const showUnit = (n) => notifyRef.current.notice({
      key: `unit-${n.tag}`, tone: 'warn', title: `Units auto-detected for cell ${n.tag} (${n.unit})`,
      message: `Verify the reading against a known load before recording. If it is off by ~2,200×, the unit guess is wrong (fix in calibration.json).${n.note ? ' ' + n.note : ''}`,
      onDismiss: () => api.dismissNotices?.({ units: true }),
    });
    api.getPendingNotices?.().then(n => {
      if (n?.safetyLogError) showSafety(n.safetyLogError);
      (n?.unitNotices || []).forEach(showUnit);
    }).catch(() => {});
    const offSafety = api.onSafetyLogError?.(showSafety);
    const offUnit = api.onUnitAutodetected?.(showUnit);

    return () => [offStatus, offData, offSafety, offUnit].forEach(f => typeof f === 'function' && f());
  }, []);

  return <DeviceCtx.Provider value={{ status, connected: status === 'connected' }}>{children}</DeviceCtx.Provider>;
}

export const useDevice = () => useContext(DeviceCtx);
