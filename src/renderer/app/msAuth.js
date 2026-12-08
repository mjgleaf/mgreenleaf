import { useSyncExternalStore } from 'react';
import { getElectronAPI } from '../utils/electronAPI';

// Microsoft device-code sign-in instructions ("go to … and enter code …").
// The preload's onAuthMessage has no unsubscribe, so register exactly once.
let message = '';
const ls = new Set();
let registered = false;

function ensure() {
  if (registered) return;
  registered = true;
  getElectronAPI().onAuthMessage?.((m) => { message = m || ''; ls.forEach(l => l()); });
}

export function clearAuthMessage() { message = ''; ls.forEach(l => l()); }

export function useAuthMessage() {
  ensure();
  return useSyncExternalStore((l) => { ls.add(l); return () => ls.delete(l); }, () => message);
}
