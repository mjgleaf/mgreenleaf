import { createContext, useContext, useState, useCallback, useRef } from 'react';
import { Icon } from '../ui';
import { friendlyError } from '../utils/friendlyError';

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

  // opts.actions: [{ label, onClick }] buttons on the toast (e.g. Undo).
  // Error messages are rewritten into plain language; the original stays
  // available under "Details" for support.
  const toast = useCallback((tone, title, message, { duration, actions } = {}) => {
    const id = ++seq;
    let detail = '';
    let acts = actions || [];
    if (tone === 'bad' && typeof message === 'string' && message) {
      const f = friendlyError(message);
      detail = f.detail;
      message = f.text;
      if (f.action === 'signin') acts = [...acts, { label: 'Sign in again', onClick: () => window.dispatchEvent(new CustomEvent('oscar:signin')) }];
    }
    setToasts(t => [...t.slice(-3), { id, tone, title, message, detail, actions: acts }]);
    const ms = duration ?? (tone === 'bad' ? 0 : acts.length ? 10000 : tone === 'warn' ? 9000 : 4500);
    if (ms) timers.current[id] = setTimeout(() => dismissToast(id), ms);
    return id;
  }, [dismissToast]);

  // key: stable identity so repeated reports replace rather than stack.
  const noticesRef = useRef([]);
  const setNoticeList = (list) => { noticesRef.current = list; setNotices(list); };

  const notice = useCallback(({ key, tone = 'warn', title, message, onDismiss }) => {
    const list = noticesRef.current;
    const prev = list.find(n => n.key === key);
    const toastId = prev ? prev.toastId : toast(tone, title, message);
    setNoticeList([...list.filter(n => n.key !== key), { key, tone, title, message, onDismiss, toastId, at: Date.now() }]);
  }, [toast]);

  const dismissNotice = useCallback((key) => {
    const n = noticesRef.current.find(x => x.key === key);
    if (!n) return;
    n.onDismiss?.();
    if (n.toastId) dismissToast(n.toastId); // the pop-up goes with the notice
    setNoticeList(noticesRef.current.filter(x => x.key !== key));
  }, [dismissToast]);

  // Show "<title>" with an Undo button for 10 s. onUndo restores what was removed.
  const undoable = useCallback((title, onUndo, message) => toast('ok', title, message, { actions: [{ label: 'Undo', onClick: onUndo }] }), [toast]);

  const api = { toast, notice, dismissNotice, notices, undoable,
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
            <div className="body">
              {t.title && <b>{t.title}</b>}{t.message && <p>{t.message}</p>}
              {t.detail && <details className="o-toast-detail"><summary>Details</summary>{t.detail}</details>}
              {t.actions?.length > 0 && (
                <div className="o-toast-actions">
                  {t.actions.map((a, i) => (
                    <button key={i} onClick={() => { dismissToast(t.id); a.onClick?.(); }}>{a.label}</button>
                  ))}
                </div>
              )}
            </div>
            <button className="x" onClick={() => dismissToast(t.id)} aria-label="Dismiss"><Icon name="x" size={15} /></button>
          </div>
        ))}
      </div>
    </NotifyCtx.Provider>
  );
}

export const useNotify = () => useContext(NotifyCtx);
