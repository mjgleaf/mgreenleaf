import { createContext, useContext, useState, useCallback, useRef } from 'react';

// Minimal in-app router: { mode: null|'customer'|'service', route, params }.
// Screens may register a leave-guard (e.g. unsaved form) that can veto navigation.
const NavCtx = createContext(null);

export const ROUTES = {
  customer: [
    { section: 'Measure' },
    { id: 'live', label: 'Live', icon: 'live' },
    { id: 'recordings', label: 'Recordings', icon: 'history' },
    { section: 'Tools' },
    { id: 'companion', label: 'Phone companion', icon: 'phone' },
    { id: 'converter', label: 'Unit converter', icon: 'convert' },
    { id: 'help', label: 'Help & support', icon: 'help' },
  ],
  service: [
    { section: 'Workflow' },
    { id: 'jobs', label: 'Jobs', icon: 'jobs', step: 1 },
    { id: 'live', label: 'Record', icon: 'live', step: 2 },
    { id: 'review', label: 'Review data', icon: 'review', step: 3 },
    { id: 'cert', label: 'Certificates', icon: 'cert', step: 4 },
    { section: 'Tools' },
    { id: 'templates', label: 'Templates', icon: 'templates' },
    { id: 'recordings', label: 'Recordings', icon: 'history' },
    { id: 'companion', label: 'Phone companion', icon: 'phone' },
    { id: 'leaks', label: 'Leak logs', icon: 'droplet' },
    { id: 'converter', label: 'Unit converter', icon: 'convert' },
    { id: 'help', label: 'Help & support', icon: 'help' },
  ],
};

export const DEFAULT_ROUTE = { customer: 'live', service: 'jobs' };

export function NavProvider({ children }) {
  const [state, setState] = useState({ mode: null, route: null, params: {} });
  const guardRef = useRef(null);

  const go = useCallback(async (route, params = {}) => {
    if (guardRef.current) {
      const ok = await guardRef.current(route);
      if (!ok) return false;
    }
    setState(s => ({ ...s, route, params }));
    return true;
  }, []);

  const enterMode = useCallback((mode) => setState({ mode, route: mode ? DEFAULT_ROUTE[mode] : null, params: {} }), []);
  const exitMode = useCallback(async () => {
    if (guardRef.current && !(await guardRef.current(null))) return;
    setState({ mode: null, route: null, params: {} });
  }, []);

  // Screens call setGuard(fn) on mount and setGuard(null) on unmount.
  const setGuard = useCallback((fn) => { guardRef.current = fn; }, []);

  return <NavCtx.Provider value={{ ...state, go, enterMode, exitMode, setGuard }}>{children}</NavCtx.Provider>;
}

export const useNav = () => useContext(NavCtx);
