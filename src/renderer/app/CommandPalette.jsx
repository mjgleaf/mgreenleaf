// Ctrl+K: type a few letters to jump to a screen, a job or a job's certificate.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../ui';
import { getElectronAPI } from '../utils/electronAPI';
import { useNav, ROUTES } from './nav';
import { useJobs } from './jobs';
import { useRecent } from './settings';
import { useNotify } from './notify';

const norm = (s) => String(s || '').toLowerCase();

// Rank: every word must match somewhere; earlier/prefix matches first.
export function matchScore(text, query) {
  const t = norm(text);
  const words = norm(query).split(/\s+/).filter(Boolean);
  if (!words.length) return 1;
  let score = 0;
  for (const w of words) {
    const i = t.indexOf(w);
    if (i < 0) return 0;
    score += i === 0 ? 3 : /[\s\-·]/.test(t[i - 1]) ? 2 : 1;
  }
  return score;
}

export default function CommandPalette() {
  const { mode, go } = useNav();
  const jobs = useJobs();
  const { recent } = useRecent();
  const notify = useNotify();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const [spList, setSpList] = useState([]);
  const inputRef = useRef(null);

  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); setOpen(o => !o); }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('oscar:search', onOpen);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('oscar:search', onOpen); };
  }, []);

  useEffect(() => {
    if (!open) return;
    setQ(''); setSel(0);
    setTimeout(() => inputRef.current?.focus(), 0);
    if (mode === 'service') {
      getElectronAPI().getJobsCache?.().then(c => setSpList(c?.jobs || (Array.isArray(c) ? c : []))).catch(() => {});
    }
  }, [open, mode]);

  const busy = () => {
    if (jobs?.recordingRef.current) { notify.warn('Recording in progress', 'Stop the recording before switching jobs.'); return true; }
    return false;
  };

  const items = useMemo(() => {
    if (!open) return [];
    const out = [];
    for (const r of (ROUTES[mode] || [])) {
      if (r.id) out.push({ key: `s-${r.id}`, kind: 'Screen', icon: r.icon, label: r.label, run: () => go(r.id) });
    }
    if (mode === 'service' && jobs) {
      out.push({ key: 's-settings', kind: 'Screen', icon: 'settings', label: 'Settings', run: () => go('settings') });
      out.push({ key: 'a-add', kind: 'Action', icon: 'plus', label: 'Add a job that is not in the list', run: () => go('jobs', { addJob: Date.now() }) });
      const seen = new Set();
      const local = jobs.jobs.filter(j => j.metadata?.jobNumber);
      const recentNums = recent.map(r => r.jobNumber);
      const byRecent = [...local].sort((a, b) => {
        const ia = recentNums.indexOf(a.metadata.jobNumber), ib = recentNums.indexOf(b.metadata.jobNumber);
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
      });
      for (const j of byRecent) {
        const m = j.metadata;
        seen.add(m.jobNumber);
        const company = m.leadCompany || m.customer || '';
        out.push({ key: `j-${j.id}`, kind: 'Job', icon: 'jobs', label: m.jobNumber, sub: company, recent: recentNums.includes(m.jobNumber),
          run: () => { if (busy()) return; jobs.switchJob(j.id); go('jobs'); } });
        const certs = m.certificates?.length ? m.certificates : (m.certData ? [{ name: 'Certificate 1', certData: m.certData }] : []);
        certs.forEach((c, i) => {
          const no = c.certData?.certNo;
          out.push({ key: `c-${j.id}-${i}`, kind: 'Certificate', icon: 'cert', label: `${m.jobNumber} · ${c.name || `Certificate ${i + 1}`}${no ? ` (${no})` : ''}`, sub: company,
            run: () => {
              if (busy()) return;
              jobs.switchJob(j.id);
              if ((m.activeCertIndex || 0) !== i) go('cert', { certIndex: i });
              else go('cert');
            } });
        });
      }
      for (const row of spList) {
        if (!row.QuoteNum || seen.has(row.QuoteNum)) continue;
        out.push({ key: `sp-${row.id || row.QuoteNum}`, kind: 'SharePoint job', icon: 'jobs', label: row.QuoteNum, sub: row.LeadCompany || row.Customer || '',
          run: () => { if (busy()) return; jobs.selectSharePointJob(row); go('jobs'); } });
      }
    }
    return out;
  }, [open, mode, jobs, spList, recent, go]);

  const shown = useMemo(() => {
    if (!q.trim()) {
      const rec = items.filter(i => i.recent).slice(0, 5);
      return [...rec, ...items.filter(i => i.kind === 'Screen' || i.kind === 'Action')];
    }
    return items.map(i => ({ i, s: matchScore(`${i.label} ${i.sub || ''} ${i.kind}`, q) }))
      .filter(x => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 30).map(x => x.i);
  }, [items, q]);

  if (!open) return null;
  const choose = (it) => { setOpen(false); it?.run(); };
  const onKey = (e) => {
    if (e.key === 'Escape') setOpen(false);
    else if (e.key === 'ArrowDown') { e.preventDefault(); setSel(s => Math.min(s + 1, shown.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel(s => Math.max(s - 1, 0)); }
    else if (e.key === 'Enter') choose(shown[sel]);
  };

  return (
    <div className="o-overlay no-print" onMouseDown={e => e.target === e.currentTarget && setOpen(false)}>
      <div className="o-palette" role="dialog" aria-label="Search">
        <div className="o-palette-in">
          <Icon name="search" size={18} />
          <input ref={inputRef} value={q} onChange={e => { setQ(e.target.value); setSel(0); }} onKeyDown={onKey}
            placeholder={mode === 'service' ? 'Jump to a job, certificate or screen…' : 'Jump to a screen…'} aria-label="Search" />
          <kbd>Esc</kbd>
        </div>
        <div className="o-palette-list" role="listbox">
          {shown.length === 0 && <div className="o-muted" style={{ padding: 16 }}>Nothing matches “{q}”.</div>}
          {!q.trim() && shown.some(i => i.recent) && <div className="o-palette-sec">Recent</div>}
          {shown.map((it, i) => (
            <button key={it.key} role="option" aria-selected={i === sel} className={i === sel ? 'on' : undefined}
              onMouseEnter={() => setSel(i)} onClick={() => choose(it)}>
              <Icon name={it.icon} size={16} />
              <span className="lbl">{it.label}{it.sub && <small>{it.sub}</small>}</span>
              <span className="kind">{it.kind}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
