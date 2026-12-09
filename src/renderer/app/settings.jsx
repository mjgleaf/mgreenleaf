import { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { getElectronAPI } from '../utils/electronAPI';

const SettingsCtx = createContext(null);

// Single owner of settings.json on the renderer side. Every screen reads from
// here and writes through `update`, so two screens never overwrite each
// other's changes with a stale copy (the old app re-loaded and re-saved the
// whole file from many places).
export function SettingsProvider({ children }) {
  const [settings, setSettings] = useState({});
  const [loaded, setLoaded] = useState(false);
  const latest = useRef({});
  const queue = useRef(Promise.resolve());

  useEffect(() => {
    getElectronAPI().loadSettings().then(s => {
      latest.current = s || {};
      setSettings(latest.current);
    }).catch(() => {}).finally(() => setLoaded(true));
  }, []);

  // Merge a patch and persist. Saves are serialised so rapid updates land in order.
  const update = useCallback((patch) => {
    const next = { ...latest.current, ...(typeof patch === 'function' ? patch(latest.current) : patch) };
    latest.current = next;
    setSettings(next);
    const p = queue.current.then(() => getElectronAPI().saveSettings(next)).catch(err => {
      console.error('Failed to save settings', err);
      return { success: false, error: err?.message };
    });
    queue.current = p;
    return p;
  }, []);

  return <SettingsCtx.Provider value={{ settings, loaded, update }}>{children}</SettingsCtx.Provider>;
}

export const useSettings = () => useContext(SettingsCtx);

// Display-only friendly names for T24 tags ("58E3" → "LL-1053").
export function useTagNames() {
  const { settings, update } = useSettings();
  const tagNames = settings.t24TagNames || {};
  const rename = useCallback((tag, name) => update(s => {
    const next = { ...(s.t24TagNames || {}) };
    const trimmed = (name || '').trim();
    if (trimmed) next[tag] = trimmed; else delete next[tag];
    return { t24TagNames: next };
  }), [update]);
  return { tagNames, rename };
}

export function useTheme() {
  const { settings, update } = useSettings();
  const theme = settings.theme === 'light' ? 'light' : 'dark';
  // Field mode: bigger buttons and numbers for gloves, sunlight and tailgates.
  // High contrast: stronger text and borders for bright light.
  const fieldMode = !!settings.fieldMode;
  const highContrast = !!settings.highContrast;
  useEffect(() => {
    const el = document.documentElement;
    el.setAttribute('data-theme', theme);
    if (fieldMode) el.setAttribute('data-field', 'on'); else el.removeAttribute('data-field');
    if (highContrast) el.setAttribute('data-contrast', 'high'); else el.removeAttribute('data-contrast');
  }, [theme, fieldMode, highContrast]);
  return {
    theme, setTheme: (t) => update({ theme: t }), toggle: () => update({ theme: theme === 'dark' ? 'light' : 'dark' }),
    fieldMode, setFieldMode: (v) => update({ fieldMode: !!v }),
    highContrast, setHighContrast: (v) => update({ highContrast: !!v }),
  };
}

// One-off hints shown where they are useful. Dismissed tips are remembered.
export function useTips() {
  const { settings, update } = useSettings();
  const dismissed = settings.dismissedTips || [];
  return {
    shown: (id) => !settings.tipsOff && !dismissed.includes(id),
    dismiss: (id) => update(s => ({ dismissedTips: [...new Set([...(s.dismissedTips || []), id])] })),
    allOff: !!settings.tipsOff,
    setAllOff: (v) => update(v ? { tipsOff: true } : { tipsOff: false, dismissedTips: [] }),
  };
}

// Recently opened jobs (newest first), shared by the Jobs screen and Ctrl+K search.
export function useRecent() {
  const { settings, update } = useSettings();
  const recent = settings.recentJobs || [];
  const push = useCallback((entry) => {
    if (!entry?.jobNumber) return;
    update(s => {
      const list = (s.recentJobs || []).filter(r => r.jobNumber !== entry.jobNumber);
      return { recentJobs: [{ ...entry, at: Date.now() }, ...list].slice(0, 8) };
    });
  }, [update]);
  return { recent, push };
}
