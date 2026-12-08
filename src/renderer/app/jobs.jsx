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

export function JobsProvider({ children }) {
  const [jobs, setJobs] = useState([]);
  const [activeJobId, setActiveJobId] = useState(null);
  const [spJob, setSpJob] = useState(null);          // selected SharePoint job (row from Lead List)
  const [loaded, setLoaded] = useState(false);
  const [saveStatus, setSaveStatus] = useState('synced'); // synced | saving | error
  // Set by the recorder: true while any test is recording. The job a
  // recording started under must never be re-targeted mid-test.
  const recordingRef = useRef(false);
  const jobsRef = useRef(jobs);
  jobsRef.current = jobs;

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
        .then(res => setSaveStatus(res?.success === false ? 'error' : 'synced'))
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
    if (existing) { setActiveJobId(existing.id); return existing.id; }
    const job = {
      id: Date.now(), dataSets: [],
      metadata: { jobNumber: row.QuoteNum, customer: row.Customer, leadCompany: row.LeadCompany, poDate: row.PODate, poNumber: row.PONumber },
    };
    setJobs(prev => prev.some(j => j.metadata?.jobNumber === row.QuoteNum) ? prev : [job, ...prev]);
    setActiveJobId(job.id);
    return job.id;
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

  const jobNumber = spJob?.QuoteNum || activeJob?.metadata?.jobNumber || null;

  const value = {
    jobs, loaded, activeJob, activeJobId, spJob, jobNumber, saveStatus, recordingRef,
    switchJob, selectSharePointJob, addDataSet, updateMetadata, updateDataSet, removeDataSet, clearDataSets, deleteJob,
  };
  return <JobsCtx.Provider value={value}>{children}</JobsCtx.Provider>;
}

function spFromJob(job) {
  const m = job?.metadata || {};
  return { QuoteNum: m.jobNumber, JobName: m.jobName, Customer: m.customer, LeadCompany: m.leadCompany, PODate: m.poDate, PONumber: m.poNumber };
}

export const useJobs = () => useContext(JobsCtx);
