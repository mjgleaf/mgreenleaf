// Online/offline state and the certificate e-mail outbox. E-mails sent while
// offline wait in the outbox (main process) and go out automatically when the
// connection returns, with a message saying so.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { getElectronAPI } from '../utils/electronAPI';
import { useNotify } from './notify';

const Ctx = createContext({ online: true, outbox: [], refreshOutbox: () => {}, flush: () => {} });

export function ConnectivityProvider({ children }) {
  const notify = useNotify();
  const notifyRef = useRef(notify); notifyRef.current = notify;
  const [online, setOnline] = useState(() => navigator.onLine !== false);
  const [outbox, setOutbox] = useState([]);

  const refreshOutbox = useCallback(async () => {
    try { setOutbox((await getElectronAPI().getOutbox?.()) || []); } catch { /* not in Electron */ }
  }, []);

  const flush = useCallback(async () => {
    const api = getElectronAPI();
    if (!api.flushOutbox) return;
    const r = await api.flushOutbox().catch(() => null);
    if (!r) return;
    r.sent?.forEach(s => notifyRef.current.ok('Queued e-mail sent', `${s.subject} → ${s.to}`));
    r.failed?.forEach(f => notifyRef.current.error(`Could not send “${f.subject}”`, f.error));
    refreshOutbox();
  }, [refreshOutbox]);

  useEffect(() => {
    refreshOutbox();
    const up = () => { setOnline(true); flush(); };
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, [flush, refreshOutbox]);

  // navigator.onLine can say "online" on a Wi-Fi with no internet, so keep
  // retrying every minute while anything is waiting.
  useEffect(() => {
    if (!outbox.length) return;
    flush();
    const t = setInterval(flush, 60000);
    return () => clearInterval(t);
  }, [outbox.length, flush]);

  return <Ctx.Provider value={{ online, outbox, refreshOutbox, flush }}>{children}</Ctx.Provider>;
}

export const useConnectivity = () => useContext(Ctx);
