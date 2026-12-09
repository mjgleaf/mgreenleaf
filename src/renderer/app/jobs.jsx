import { createContext, useContext, useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { getElectronAPI } from '../utils/electronAPI';

// Local job store, persisted to dashboard-data.json in the SAME shape v1 used:
//   { jobs: [{ id, dataSets: [{ data, name, inputTimeUnit, timestamp, markers? }], metadata: {...} }], lastActiveJobId }
// so 2.0 opens every existing job unchanged.
const JobsCtx = createContext(null);
const FILE = 'dashboard-data.json';

export function normalizeJob(job) {
  if (!job) return null;
  const dataSets = job.dataSets || (job.data ? [{ data: job.data, name: job.metadata?.fileName || 'Imported Data', timestamp: job.id }] : []);
  return { ...job, dataSets };
}

// Guess the time unit of imported data from its column headers.
export function detectTimeUnit(data) {
  const headers = data.length > 0 ? Object.keys(data[0]) : [];
  const h = headers.find(x => /elapsed|second/i.test(x)) || headers.find(x => /time|stamp/i.test(x)) || '';
  if (/ms|millisecond/i.test(h)) return 'ms';
  if (/min/i.test(h)) return 'min';
  if (/hour|hr/i.test(h)) return 'hrs';
  return 'sec';
}

export function migrateSaved(saved) {
  if (!saved) return { jobs: [], lastActiveJobId: null };
  if (Array.isArray(saved)) {
    const j = { id: Date.now(), data: saved, metadata: { jobNumber: 'Migrated Test' } };
    return { jobs: [j], lastActiveJobId: j.id };
  }
  if (saved.jobs) return { jobs: saved.jobs, lastActiveJobId: saved.lastActiveJobId || saved.jobs[0]?.id || null };
  if (saved.data) {
    const j = { id: Date.now(), data: saved.data, metadata: saved.metadata || {} };
    return { jobs: [j], lastActiveJobId: j.id };
  }
  return { jobs: [], lastActiveJobId: null };
}

const sameId = (a, b) => a != null && b != null && a.toString() === b.toString();

// ── Jobs that are not (yet) in the SharePoint Lead List ─────────────────────
// A technician on site can add a job by hand. It is a normal local job with
// metadata.manualEntry set, so recording, review and certificates all work.
// Without a job number it gets a temporary TEMP-YYMMDD-HHMM number that can be
// changed later; when the job later appears in SharePoint, selecting it there
// fills in the SharePoint details on the same local job.
export const TEMP_JOB_RE = /^TEMP-\d{6}-\d{4}(-\d+)?$/i;

export function makeTempJobNumber(date, taken = []) {
  const p = (n) => String(n).padStart(2, '0');
  const base = `TEMP-${p(date.getFullYear() % 100)}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}`;
  const used = new Set(taken.map(t => String(t).toUpperCase()));
  if (!used.has(base)) return base;
  for (let i = 2; ; i++) if (!used.has(`${base}-${i}`)) return `${base}-${i}`;
}

// SharePoint row → metadata fields, used when a hand-added job shows up in the list.
export function mergeSharePointIntoManual(meta, row) {
  const pick = (spVal, cur) => (spVal !== undefined && spVal !== null && spVal !== '' ? spVal : cur);
  return {
    ...meta,
    jobNumber: row.QuoteNum || meta.jobNumber,
    customer: pick(row.Customer, meta.customer),
    leadCompany: pick(row.LeadCompany, meta.leadCompany),
    poDate: pick(row.PODate, meta.poDate),
    poNumber: pick(row.PONumber, meta.poNumber),
    manualEntry: { ...meta.manualEntry, linkedToSharePointAt: new Date().toISOString() },
  };
}

// Replace a job number inside certificate drafts (projectRef) after a renumber.
function renumberCertRefs(meta, from, to) {
  const fix = (cd) => (cd && cd.projectRef === from ? { ...cd, projectRef: to } : cd);
  const next = { ...meta, jobNumber: to };
  if (meta.certData) next.certData = fix(meta.certData);
  if (Array.isArray(meta.certificates)) next.certificates = meta.certificates.map(c => (c?.certData ? { ...c, certData: fix(c.certData) } : c));
  return next;
}

export function JobsProvider({ children }) {
  const [jobs, setJobs] = useState([]);
  const [activeJobId, setActiveJobId] = useState(null);
  const [spJob, setSpJob] = useState(null);          // selected SharePoint job (row from Lead List)
  const [loaded, setLoaded] = useState(false);
  const [saveStatus, setSaveStatus] = useState('synced'); // synced | saving | error
  const [lastSavedAt, setLastSavedAt] = useState(null);
  // Set by the recorder: true while any test is recording. The job a
  // recording started under must never be re-targeted mid-test.
  const recordingRef = useRef(false);
  const jobsRef = useRef(jobs);
  jobsRef.current = jobs;
  const activeJobIdRef = useRef(activeJobId);
  activeJobIdRef.current = activeJobId;

  useEffect(() => {
    getElectronAPI().loadData(FILE).then(saved => {
      const { jobs: j, lastActiveJobId } = migrateSaved(saved);
      setJobs(j);
      setActiveJobId(lastActiveJobId);
      // Deliberately NOT selecting a SharePoint job on launch (v1 behaviour):
      // a recording made the next day must ask which job it belongs to rather
      // than silently saving under yesterday's job.
    }).catch(err => { console.error('Failed to load jobs', err); setSaveStatus('error'); })
      .finally(() => setLoaded(true));
  }, []);

  // Debounced persistence (500 ms), same as v1.
  useEffect(() => {
    if (!loaded || jobs.length === 0) return;
    const t = setTimeout(() => {
      setSaveStatus('saving');
      getElectronAPI().saveData({ jobs, lastActiveJobId: activeJobId }, FILE)
        .then(res => {
          if (res?.success === false) setSaveStatus('error');
          else { setSaveStatus('synced'); setLastSavedAt(Date.now()); }
        })
        .catch(() => setSaveStatus('error'));
    }, 500);
    return () => clearTimeout(t);
  }, [jobs, activeJobId, loaded]);

  const activeJob = useMemo(() => normalizeJob(jobs.find(j => sameId(j.id, activeJobId))), [jobs, activeJobId]);

  // Keep the SharePoint selection in step with the active job (never while
  // recording). Placeholder numbers like "Migrated Test" never become QuoteNums.
  const syncSp = useCallback((job, allowSynthesize = true) => {
    if (recordingRef.current) return;
    const num = job?.metadata?.jobNumber || null;
    setSpJob(prev => {
      if ((prev?.QuoteNum || null) === num) return prev;
      return allowSynthesize && num && /^\S+$/.test(num) ? spFromJob(job) : null;
    });
  }, []);

  const switchJob = useCallback((id) => {
    if (recordingRef.current) return false;
    setActiveJobId(id);
    syncSp(jobsRef.current.find(j => sameId(j.id, id)));
    return true;
  }, [syncSp]);

  // Select a SharePoint Lead List row: create (or reuse) the local job for it.
  const selectSharePointJob = useCallback((row) => {
    if (!row || recordingRef.current) return null;
    setSpJob(row);
    const existing = jobsRef.current.find(j => j.metadata?.jobNumber === row.QuoteNum);
    if (existing) {
      // A job added by hand on site has now appeared in SharePoint: fill in its details.
      if (existing.metadata?.manualEntry && !existing.metadata.manualEntry.linkedToSharePointAt) {
        setJobs(prev => prev.map(j => sameId(j.id, existing.id) ? { ...j, metadata: mergeSharePointIntoManual(j.metadata || {}, row) } : j));
      }
      setActiveJobId(existing.id);
      return existing.id;
    }
    const job = {
      id: Date.now(), dataSets: [],
      metadata: { jobNumber: row.QuoteNum, customer: row.Customer, leadCompany: row.LeadCompany, poDate: row.PODate, poNumber: row.PONumber },
    };
    setJobs(prev => prev.some(j => j.metadata?.jobNumber === row.QuoteNum) ? prev : [job, ...prev]);
    setActiveJobId(job.id);
    return job.id;
  }, []);

  // Add a job that is not in the SharePoint list (or not loaded). Returns
  // { ok, id, jobNumber, existing } or { ok:false, error }.
  // opts.forPendingSave: called while saving a stopped recording (the other
  // dual-mode test may still be running), so create the job without
  // re-targeting the current selection; addDataSet selects it afterwards.
  const addManualJob = useCallback((info, opts = {}) => {
    const select = !opts.forPendingSave;
    if (select && recordingRef.current) return { ok: false, error: 'Stop the recording before adding a job.' };
    const taken = jobsRef.current.map(j => j.metadata?.jobNumber).filter(Boolean);
    const wanted = (info.jobNumber || '').trim().toUpperCase();
    const existing = wanted && jobsRef.current.find(j => (j.metadata?.jobNumber || '').toUpperCase() === wanted);
    if (existing) {
      if (select) { setActiveJobId(existing.id); setSpJob(spFromJob(existing)); }
      return { ok: true, id: existing.id, jobNumber: existing.metadata.jobNumber, existing: true };
    }
    const jobNumber = wanted || makeTempJobNumber(new Date(), taken);
    const clean = (v) => (v || '').trim();
    const job = {
      id: Date.now(), dataSets: [],
      metadata: {
        jobNumber,
        customer: clean(info.customer), leadCompany: clean(info.customer),
        poNumber: clean(info.poNumber), siteLocation: clean(info.siteLocation),
        contactName: clean(info.contactName), contactEmail: clean(info.contactEmail),
        jobNotes: clean(info.notes),
        manualEntry: { addedAt: new Date().toISOString(), temporaryNumber: !wanted },
      },
    };
    setJobs(prev => [job, ...prev]);
    if (select) { setActiveJobId(job.id); setSpJob(spFromJob(job)); }
    return { ok: true, id: job.id, jobNumber, existing: false };
  }, []);

  // Give a hand-added job its real number (e.g. TEMP-… → HWI-26-512).
  const renumberJob = useCallback((jobId, newNumber) => {
    if (recordingRef.current) return { ok: false, error: 'Stop the recording first.' };
    const to = (newNumber || '').trim().toUpperCase();
    const job = jobsRef.current.find(j => sameId(j.id, jobId));
    if (!job) return { ok: false, error: 'Job not found.' };
    const from = job.metadata?.jobNumber;
    if (to === (from || '').toUpperCase()) return { ok: true };
    if (jobsRef.current.some(j => !sameId(j.id, jobId) && (j.metadata?.jobNumber || '').toUpperCase() === to)) {
      return { ok: false, error: `${to} already exists on this computer. Open that job instead, or pick another number.` };
    }
    setJobs(prev => prev.map(j => {
      if (!sameId(j.id, jobId)) return j;
      const meta = renumberCertRefs(j.metadata || {}, from, to);
      meta.manualEntry = { ...(meta.manualEntry || {}), temporaryNumber: false, renumberedFrom: from };
      return { ...j, metadata: meta };
    }));
    if (sameId(jobId, activeJobIdRef.current)) setSpJob(spFromJob({ metadata: { ...job.metadata, jobNumber: to } }));
    return { ok: true };
  }, []);

  // Append a recording / import as a new data set on the job with this
  // number (creating the job if needed). Functional update so two saves landing
  // together (dual-mode A then B) both survive.
  const addDataSet = useCallback((data, jobNumber, extra = {}) => {
    const { markers, ...meta } = extra;
    const inputTimeUnit = detectTimeUnit(data);
    let targetId = null;
    setJobs(prev => {
      const idx = prev.findIndex(j => j.metadata?.jobNumber === jobNumber);
      const ds = (n) => ({
        data, name: meta.fileName || `Data Set ${n}`, inputTimeUnit, timestamp: Date.now(),
        ...(markers?.length ? { markers } : {}),
      });
      if (idx !== -1) {
        const job = prev[idx];
        const existing = normalizeJob(job).dataSets.map(d => ({ inputTimeUnit, ...d }));
        const updated = { ...job, dataSets: [...existing, ds(existing.length + 1)], metadata: { ...job.metadata, ...meta } };
        delete updated.data;
        targetId = job.id;
        const next = [...prev]; next[idx] = updated; return next;
      }
      const job = { id: Date.now(), dataSets: [ds(1)], metadata: { jobNumber, ...meta } };
      targetId = job.id;
      return [job, ...prev];
    });
    // Resolve selection after the update lands.
    setTimeout(() => {
      const job = jobsRef.current.find(j => j.metadata?.jobNumber === jobNumber);
      if (job) { setActiveJobId(job.id); syncSp(job, false); }
    }, 0);
    return targetId;
  }, [syncSp]);

  const mapJob = useCallback((jobId, fn) => setJobs(prev => prev.map(j => sameId(j.id, jobId) ? fn(normalizeJob(j)) : j)), []);

  const updateMetadata = useCallback((jobId, patch) =>
    mapJob(jobId, j => ({ ...j, metadata: { ...j.metadata, ...(typeof patch === 'function' ? patch(j.metadata || {}) : patch) } })), [mapJob]);
  const updateDataSet = useCallback((jobId, i, patch) =>
    mapJob(jobId, j => ({ ...j, dataSets: j.dataSets.map((d, k) => k === i ? { ...d, ...patch } : d) })), [mapJob]);
  const removeDataSet = useCallback((jobId, i) =>
    mapJob(jobId, j => ({ ...j, dataSets: j.dataSets.filter((_, k) => k !== i) })), [mapJob]);
  const clearDataSets = useCallback((jobId) => mapJob(jobId, j => ({ ...j, dataSets: [] })), [mapJob]);
  const deleteJob = useCallback((jobId) => {
    setJobs(prev => prev.filter(j => !sameId(j.id, jobId)));
    if (sameId(jobId, activeJobId)) { setActiveJobId(null); setSpJob(null); }
  }, [activeJobId]);

  // Undo support: put back a deleted job / a job's data sets exactly as they were.
  const restoreJob = useCallback((job, index = 0, wasActive = false) => {
    setJobs(prev => {
      if (prev.some(j => sameId(j.id, job.id))) return prev;
      const next = [...prev]; next.splice(Math.min(index, next.length), 0, job); return next;
    });
    if (wasActive && !recordingRef.current) { setActiveJobId(job.id); syncSp(job); }
  }, [syncSp]);
  const setDataSets = useCallback((jobId, dataSets) => mapJob(jobId, j => ({ ...j, dataSets })), [mapJob]);

  const jobNumber = spJob?.QuoteNum || activeJob?.metadata?.jobNumber || null;

  const value = {
    jobs, loaded, activeJob, activeJobId, spJob, jobNumber, saveStatus, lastSavedAt, recordingRef,
    switchJob, selectSharePointJob, addManualJob, renumberJob, addDataSet, updateMetadata, updateDataSet, removeDataSet, clearDataSets, deleteJob,
    restoreJob, setDataSets,
  };
  return <JobsCtx.Provider value={value}>{children}</JobsCtx.Provider>;
}

function spFromJob(job) {
  const m = job?.metadata || {};
  const sp = { QuoteNum: m.jobNumber, JobName: m.jobName, Customer: m.customer, LeadCompany: m.leadCompany, PODate: m.poDate, PONumber: m.poNumber };
  // Hand-added jobs carry their own contact/site details for the certificate and e-mail.
  if (m.siteLocation) sp.ShipToAddress = m.siteLocation;
  if (m.contactName) sp.ContactName = m.contactName;
  if (m.contactEmail) sp.ContactEmail = m.contactEmail;
  return sp;
}

export const useJobs = () => useContext(JobsCtx);
