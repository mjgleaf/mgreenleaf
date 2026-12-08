import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { getElectronAPI } from '../utils/electronAPI';

// Phone companion server state, shared by both modes (v1 kept a separate,
// partly broken copy in each mode — Customer mode lost the pairing token).
const CompanionCtx = createContext({ running: false, clients: 0, ips: [], port: 3001, token: '', photos: [], leaks: [] });

export function pairingUrl(ip, port, token) {
  return `http://${ip}:${port}/${token ? `?t=${encodeURIComponent(token)}` : ''}`;
}

export function CompanionProvider({ children }) {
  const [state, setState] = useState({ running: false, clients: 0, ips: [], port: 3001, token: '' });
  const [photos, setPhotos] = useState([]);
  const [leaks, setLeaks] = useState([]);
  const api = getElectronAPI();

  const refresh = useCallback(async () => {
    try {
      const s = await api.companionStatus();
      if (s) setState(p => ({ ...p, running: !!s.running, clients: s.clients || 0, ips: s.ips || [], port: s.port || p.port, token: s.token || p.token }));
    } catch { /* not in Electron */ }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    if (!state.running) return;
    const t = setInterval(refresh, 3000);
    return () => clearInterval(t);
  }, [state.running, refresh]);

  useEffect(() => {
    api.companionGetPhotos?.().then(p => Array.isArray(p) && setPhotos(p)).catch(() => {});
    api.companionGetLeaks?.().then(l => Array.isArray(l) && setLeaks(l)).catch(() => {});
    const offPhoto = api.onCompanionPhoto?.(p => setPhotos(prev => [...prev, { ...p, timestamp: p.timestamp || Date.now() }]));
    const offLeak = api.onCompanionLeak?.(l => setLeaks(prev => prev.some(x => x.id === l.id) ? prev : [...prev, l]));
    return () => [offPhoto, offLeak].forEach(f => typeof f === 'function' && f());
  }, []);

  const start = useCallback(async () => {
    const r = await api.companionStart();
    if (r?.success) setState(p => ({ ...p, running: true, ips: r.ips || [], port: r.port || 3001, token: r.token || '' }));
    return r;
  }, []);
  const stop = useCallback(async () => {
    await api.companionStop();
    setState(p => ({ ...p, running: false, clients: 0, ips: [] }));
  }, []);
  const clearPhotos = useCallback(async () => { await api.companionClearPhotos?.(); setPhotos([]); }, []);
  const deleteLeak = useCallback(async (id) => { await api.companionDeleteLeak?.(id); setLeaks(prev => prev.filter(l => l.id !== id)); }, []);
  const clearLeaks = useCallback(async () => { await api.companionClearLeaks?.(); setLeaks([]); }, []);

  return (
    <CompanionCtx.Provider value={{ ...state, photos, leaks, start, stop, refresh, clearPhotos, deleteLeak, clearLeaks }}>
      {children}
    </CompanionCtx.Provider>
  );
}

export const useCompanion = () => useContext(CompanionCtx);
