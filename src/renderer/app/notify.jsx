import { createContext, useContext, useState, useCallback, useRef } from 'react';
import { Icon } from '../ui';

const NotifyCtx = createContext(null);
let seq = 0;

// Two kinds of message:
//  - toast: short-lived feedback ("Saved"), auto-hides unless tone is 'bad'.
//  - notice: something the operator must act on (safety log failing, unit
//    guessed). Stays in the status-bar tray until dismissed; also toasted once.
export function NotifyProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [notices, setNotices] = useState([]);
  const timers = useRef({});

  const dismissToast = useCallback((id) => {
    clearTimeout(timers.current[id]);
    setToasts(t => t.filter(x => x.id !== id));
  }, []);

  const toast = useCallback((tone, title, message, { duration } = {}) => {
    const id = ++seq;
    setToasts(t => [...t.slice(-3), { id, tone, title, message }]);
    const ms = duration ?? (tone === 'bad' ? 0 : tone === 'warn' ? 9000 : 4500);
    if (ms) timers.current[id] = setTimeout(() => dismissToast(id), ms);
    return id;
  }, [dismissToast]);

  // key: stable identity so repeated reports replace rather than stack.
  const noticesRef = useRef([]);
  const setNoticeList = (list) => { noticesRef.current = list; setNotices(list); };

  const notice = useCallback(({ key, tone = 'warn', title, message, onDismiss }) => {
    const list = noticesRef.current;
    if (!list.some(n => n.key === key)) toast(tone, title, message);
    setNoticeList([...list.filter(n => n.key !== key), { key, tone, title, message, onDismiss, at: Date.now() }]);
  }, [toast]);

  const dismissNotice = useCallback((key) => {
    const n = noticesRef.current.find(x => x.key === key);
    n?.onDismiss?.();
    setNoticeList(noticesRef.current.filter(x => x.key !== key));
  }, []);

  const api = { toast, notice, dismissNotice, notices,
    ok: (t, m, o) => toast('ok', t, m, o), info: (t, m, o) => toast('info', t, m, o),
    warn: (t, m, o) => toast('warn', t, m, o), error: (t, m, o) => toast('bad', t, m, o) };

  const icon = tone => tone === 'ok' ? 'check' : tone === 'info' ? 'info' : 'alert';

  return (
    <NotifyCtx.Provider value={api}>
      {children}
      <div className="o-toasts no-print" aria-live="polite">
        {toasts.map(t => (
          <div key={t.id} className={`o-toast ${t.tone}`} role={t.tone === 'bad' ? 'alert' : 'status'}>
            <span className="ico"><Icon name={icon(t.tone)} size={17} /></span>
            <div className="body">{t.title && <b>{t.title}</b>}{t.message && <p>{t.message}</p>}</div>
            <button className="x" onClick={() => dismissToast(t.id)} aria-label="Dismiss"><Icon name="x" size={15} /></button>
          </div>
        ))}
      </div>
    </NotifyCtx.Provider>
  );
}

export const useNotify = () => useContext(NotifyCtx);
