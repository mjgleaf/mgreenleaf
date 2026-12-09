import { useEffect, useMemo, useState } from 'react';
import {
  Button, Card, Callout, PageHeader, Input, Badge, EmptyState, Menu, Modal, Tabs, Spinner, Icon, useDialog,
} from '../../ui';
import { friendlyError } from '../../utils/friendlyError';
import Tip from '../../app/Tip';
import { getElectronAPI } from '../../utils/electronAPI';
import { useJobs } from '../../app/jobs';
import { useNav } from '../../app/nav';
import { useSettings, useRecent } from '../../app/settings';
import { useNotify } from '../../app/notify';
import { useAuthMessage } from '../../app/msAuth';
import { useImportData } from './useImportData';
import ManualJobModal from './ManualJobModal';
import { TEMP_JOB_RE } from '../../app/jobs';

const fmtDate = (d) => (d ? new Date(d).toLocaleDateString() : '—');

export default function JobsScreen() {
  const api = getElectronAPI();
  const jobs = useJobs();
  const { go, params } = useNav();
  const { settings, update } = useSettings();
  const { recent } = useRecent();
  const notify = useNotify();
  const dialog = useDialog();
  const importData = useImportData();
  const authMessage = useAuthMessage();
  const [list, setList] = useState([]);
  const [source, setSource] = useState(null); // { kind: 'live'|'cache', timestamp }
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [tab, setTab] = useState('sharepoint');
  const [company, setCompany] = useState(null);
  const [manual, setManual] = useState(null); // null | { job: null } (add) | { job } (edit)
  const openAdd = () => {
    if (jobs.recordingRef.current) { notify.warn('Recording in progress', 'Stop the recording before adding a job.'); return; }
    setManual({ job: null });
  };

  const hidden = settings.hiddenJobIds || [];

  // Show the cached list straight away (v1 needed a click), then let the user refresh.
  useEffect(() => {
    api.getJobsCache().then(c => {
      if (c?.jobs?.length) { setList(c.jobs); setSource({ kind: 'cache', timestamp: c.timestamp }); }
    }).catch(() => {});
  }, []);

  const refresh = async () => {
    setLoading(true); setError('');
    try {
      const full = await api.fetchJobs();
      setList(full || []);
      setSource({ kind: 'live', timestamp: Date.now() });
      if (!full?.length) setError('No awarded Service projects were found (PO received / awarded).');
    } catch (e) {
      setError(e?.message || 'Could not reach SharePoint.');
      const c = await api.getJobsCache().catch(() => null);
      if (c?.jobs?.length) { setList(c.jobs); setSource({ kind: 'cache', timestamp: c.timestamp }); }
    } finally { setLoading(false); }
  };

  const select = (row) => {
    if (jobs.recordingRef.current) { notify.warn('Recording in progress', 'Stop the recording before switching jobs.'); return; }
    jobs.selectSharePointJob(row);
    notify.ok(`${row.QuoteNum} selected`, row.LeadCompany || row.Customer || undefined);
  };
  const hide = (row) => {
    update(s => ({ hiddenJobIds: [...(s.hiddenJobIds || []), row.id] }));
    notify.undoable(`${row.QuoteNum} hidden`, () => update(s => ({ hiddenJobIds: (s.hiddenJobIds || []).filter(id => id !== row.id) })),
      'Restore hidden jobs any time in Settings.');
  };
  const removeLocal = (j) => {
    const index = jobs.jobs.findIndex(x => x.id === j.id);
    const wasActive = jobs.activeJobId === j.id;
    jobs.deleteJob(j.id);
    notify.undoable(`${j.metadata?.jobNumber || 'Job'} deleted from this computer`, () => jobs.restoreJob(j, index, wasActive));
  };

  // "Sign in again" from an error anywhere in the app lands here.
  useEffect(() => { if (params?.signIn) refresh(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [params?.signIn]);
  useEffect(() => { if (params?.addJob) openAdd(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [params?.addJob]);

  const openRecent = (r) => {
    if (jobs.recordingRef.current) { notify.warn('Recording in progress', 'Stop the recording before switching jobs.'); return; }
    const local = jobs.jobs.find(j => j.metadata?.jobNumber === r.jobNumber);
    const row = list.find(x => x.QuoteNum === r.jobNumber);
    if (row) jobs.selectSharePointJob(row);
    else if (local) jobs.switchJob(local.id);
  };
  const recentShown = recent.filter(r => r.jobNumber !== (jobs.spJob?.QuoteNum || jobs.activeJob?.metadata?.jobNumber)
    && (jobs.jobs.some(j => j.metadata?.jobNumber === r.jobNumber) || list.some(x => x.QuoteNum === r.jobNumber))).slice(0, 5);

  const localByNumber = useMemo(() => {
    const m = {};
    jobs.jobs.forEach(j => { if (j.metadata?.jobNumber) m[j.metadata.jobNumber] = j; });
    return m;
  }, [jobs.jobs]);

  const needle = q.trim().toLowerCase();
  const shown = list.filter(j => !hidden.includes(j.id) && (!needle ||
    [j.QuoteNum, j.Customer, j.LeadCompany, j.ProjType].some(v => v?.toLowerCase?.().includes(needle))));
  const localShown = jobs.jobs.filter(j => !needle ||
    [j.metadata?.jobNumber, j.metadata?.customer, j.metadata?.leadCompany].some(v => v?.toLowerCase?.().includes(needle)));

  const statusOf = (num) => {
    const j = localByNumber[num];
    if (!j) return null;
    const certs = j.metadata?.certificates?.filter?.(c => c?.finalizedAt).length || 0;
    const sets = (j.dataSets || (j.data ? [1] : [])).length;
    if (certs) return <Badge tone="ok">Certified</Badge>;
    if (sets) return <Badge tone="brand">{sets} data set{sets === 1 ? '' : 's'}</Badge>;
    return <Badge>Started</Badge>;
  };

  const current = jobs.activeJob;
  const currentNum = jobs.spJob?.QuoteNum || current?.metadata?.jobNumber;

  return (
    <div className="o-page">
      <PageHeader title="Jobs" subtitle={source
        ? `${source.kind === 'live' ? 'Synced with' : 'Saved copy of'} the SharePoint Lead List · ${new Date(source.timestamp).toLocaleString()}`
        : 'Pick the job you are working on'}
        actions={<>
          <Button icon="plus" onClick={openAdd}>Add job not in list</Button>
          <Button icon="upload" onClick={() => importData()}>Import CSV / Excel</Button>
          <Button variant="primary" icon="refresh" onClick={refresh} disabled={loading}>{loading ? 'Refreshing…' : 'Refresh from SharePoint'}</Button>
        </>} />

      <div className="o-col" style={{ gap: 10, marginBottom: 16 }}>
        {authMessage && (
          <Callout tone="info" icon="user" title="Sign in to Microsoft">
            <div style={{ whiteSpace: 'pre-line' }}>{authMessage}</div>
            <div className="o-muted" style={{ marginTop: 4 }}>Your browser should have opened. Finish signing in there, then come back.</div>
          </Callout>
        )}
        {error && (() => {
          const f = friendlyError(error);
          return (
            <Callout tone="bad" title="Could not load jobs"
              actions={f.action === 'signin' ? <Button size="sm" variant="primary" onClick={refresh}>Sign in again</Button> : <Button size="sm" onClick={refresh}>Try again</Button>}>
              {f.text}{source?.kind === 'cache' ? ' Showing the saved copy instead.' : ''}
              {f.detail && <details className="o-toast-detail"><summary>Details</summary>{f.detail}</details>}
            </Callout>
          );
        })()}
        {source?.kind === 'cache' && !error && !loading && (
          <Callout tone="info" icon="cloudOff">Showing the saved copy from {new Date(source.timestamp).toLocaleString()}. Refresh to get new jobs.</Callout>
        )}
      </div>

      {current && (
        <Card className="current-job" style={{ marginBottom: 18 }}>
          <div className="cj">
            <div className="cj-id">
              <span className="o-section-title" style={{ margin: 0 }}>Current job</span>
              <h2>{currentNum || 'Unnamed job'}{current.metadata?.manualEntry && !current.metadata.manualEntry.linkedToSharePointAt && <Badge tone="warn" style={{ marginLeft: 10, verticalAlign: 'middle' }}>Added on site</Badge>}</h2>
              <div className="o-muted">{current.metadata?.leadCompany || current.metadata?.customer || '—'}{current.metadata?.poNumber ? ` · PO ${current.metadata.poNumber}` : ''}</div>
            </div>
            <div className="cj-stats">
              <div><b>{current.dataSets.length}</b><span>data sets</span></div>
              <div><b>{current.metadata?.certificates?.length || (current.metadata?.certData ? 1 : 0)}</b><span>certificates</span></div>
            </div>
            <div className="cj-next">
              <Button variant="primary" icon="live" onClick={() => go('live')}>Record</Button>
              <Button icon="review" onClick={() => go('review')} disabled={!current.dataSets.length}>Review data</Button>
              <Button icon="cert" onClick={() => go('cert')}>Certificate</Button>
              {current.metadata?.manualEntry && <Button icon="edit" onClick={() => setManual({ job: current })}>Edit details</Button>}
            </div>
          </div>
          {TEMP_JOB_RE.test(currentNum || '') && (
            <div style={{ marginTop: 12 }}>
              <Callout tone="warn" title="This job has a temporary number"
                actions={<Button size="sm" variant="primary" onClick={() => setManual({ job: current })}>Set job number</Button>}>
                Recordings and certificates are saved under {currentNum}. Set the real HWI number when the office gives it to you; everything moves with it.
              </Callout>
            </div>
          )}
        </Card>
      )}

      {recentShown.length > 0 && (
        <div className="o-recent">
          <span className="o-section-title" style={{ margin: 0 }}>Recent</span>
          {recentShown.map(r => (
            <button key={r.jobNumber} className="o-recent-chip" onClick={() => openRecent(r)} title={`Switch to ${r.jobNumber}`}>
              <b>{r.jobNumber}</b>{r.company ? <span>{r.company}</span> : null}
            </button>
          ))}
        </div>
      )}

      <Tip id="jobs-search" title="Find anything fast">
        Press <kbd>Ctrl</kbd> + <kbd>K</kbd> on any screen to jump to a job, certificate or screen by typing a few letters.
      </Tip>

      <div className="o-row" style={{ marginBottom: 4 }}>
        <Tabs value={tab} onChange={setTab} tabs={[
          { value: 'sharepoint', label: 'SharePoint jobs', badge: shown.length },
          { value: 'local', label: 'On this computer', badge: jobs.jobs.length },
        ]} />
      </div>
      <div style={{ marginBottom: 12, maxWidth: 420 }}>
        <Input placeholder="Search quote #, company or type…" value={q} onChange={e => setQ(e.target.value)} />
      </div>

      {tab === 'sharepoint' ? (
        <Card pad={false}>
          {loading && !list.length ? <div style={{ padding: 30, textAlign: 'center' }}><Spinner /> Connecting to SharePoint…</div>
            : shown.length === 0 ? (
              <EmptyState icon="jobs" title={list.length ? 'No matching jobs' : 'No jobs loaded'}
                action={<div className="o-row" style={{ gap: 8, justifyContent: 'center' }}>
                  {!list.length && <Button variant="primary" icon="refresh" onClick={refresh}>Refresh from SharePoint</Button>}
                  <Button icon="plus" onClick={openAdd}>Add job not in list</Button>
                </div>}>
                {list.length ? 'Try a different search, or add the job by hand if it isn\'t in SharePoint yet.' : 'Refresh to load awarded Service jobs from the Lead List, or add the job by hand to start working now.'}
              </EmptyState>
            ) : (
              <table className="o-table">
                <thead><tr><th>Quote #</th><th>Company</th><th className="hide-narrow">PO date</th><th className="hide-narrow">Type</th><th>On this computer</th><th /></tr></thead>
                <tbody>
                  {shown.map(row => {
                    const isCur = currentNum && row.QuoteNum === currentNum;
                    return (
                      <tr key={row.id} className={isCur ? 'is-current' : undefined}>
                        <td className="nowrap"><b>{row.QuoteNum || '—'}</b></td>
                        <td><button className="linkish" onClick={() => setCompany(row)} title="Company details">{row.LeadCompany || row.Customer || '—'}</button></td>
                        <td className="o-muted hide-narrow">{fmtDate(row.PODate)}</td>
                        <td className="hide-narrow"><Badge>{row.ProjType || 'Service'}</Badge></td>
                        <td>{statusOf(row.QuoteNum) || <span className="o-muted">—</span>}</td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          {isCur ? <Badge tone="ok"><Icon name="check" size={12} /> Current</Badge>
                            : <Button size="sm" variant="primary" onClick={() => select(row)}>Select</Button>}{' '}
                          <Menu trigger={({ toggle }) => <Button size="sm" variant="ghost" icon="more" onClick={toggle} aria-label="More" />}
                            items={[
                              { label: 'Company details', icon: 'building', onClick: () => setCompany(row) },
                              { label: 'Import data for this job…', icon: 'upload', onClick: () => importData(row) },
                              'divider',
                              { label: 'Hide from list', icon: 'x', onClick: () => hide(row) },
                            ]} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
        </Card>
      ) : (
        <LocalJobs jobs={localShown} onEdit={(job) => setManual({ job })} />
      )}

      {tab === 'sharepoint' && shown.length > 0 && (
        <div className="o-muted" style={{ marginTop: 10 }}>
          Job not in the list? <button className="linkish" onClick={openAdd}>Add it by hand</button> and keep working. It links up when it appears in SharePoint.
        </div>
      )}

      {manual && <ManualJobModal job={manual.job} onClose={() => setManual(null)} />}

      {company && <CompanyModal row={company} onClose={() => setCompany(null)} onSelect={() => { select(company); setCompany(null); }} onImport={() => { setCompany(null); importData(company); }} />}
    </div>
  );
}

function LocalJobs({ jobs: list, onEdit }) {
  const jobs = useJobs();
  const notify = useNotify();
  const dialog = useDialog();
  if (!list.length) return <Card><EmptyState icon="folder" title="No jobs on this computer yet">Selecting a job or saving a recording creates one.</EmptyState></Card>;
  return (
    <Card pad={false}>
      <table className="o-table">
        <thead><tr><th>Job</th><th>Company</th><th className="num">Data sets</th><th className="num">Certificates</th><th /></tr></thead>
        <tbody>
          {list.map(j => {
            const isCur = String(j.id) === String(jobs.activeJobId);
            const sets = (j.dataSets || (j.data ? [1] : [])).length;
            return (
              <tr key={j.id} className={isCur ? 'is-current' : undefined}>
                <td className="nowrap"><b>{j.metadata?.jobNumber || 'Unnamed'}</b>
                  {j.metadata?.manualEntry && !j.metadata.manualEntry.linkedToSharePointAt && <Badge tone="warn" style={{ marginLeft: 8 }}>{TEMP_JOB_RE.test(j.metadata.jobNumber || '') ? 'Needs job number' : 'Added on site'}</Badge>}</td>
                <td className="o-muted">{j.metadata?.leadCompany || j.metadata?.customer || '—'}</td>
                <td className="num">{sets}</td>
                <td className="num">{j.metadata?.certificates?.length || (j.metadata?.certData ? 1 : 0)}</td>
                <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                  {isCur ? <Badge tone="ok">Current</Badge> : <Button size="sm" onClick={() => {
                    if (!jobs.switchJob(j.id)) notify.warn('Recording in progress', 'Stop the recording before switching jobs.');
                  }}>Open</Button>}{' '}
                  <Menu trigger={({ toggle }) => <Button size="sm" variant="ghost" icon="more" onClick={toggle} aria-label="More" />}
                    items={[
                      ...(j.metadata?.manualEntry ? [{ label: TEMP_JOB_RE.test(j.metadata.jobNumber || '') ? 'Set job number / details…' : 'Edit details…', icon: 'edit', onClick: () => {
                        if (jobs.recordingRef.current) { notify.warn('Recording in progress', 'Stop the recording first.'); return; }
                        onEdit(j);
                      } }, 'divider'] : []),
                      { label: 'Delete from this computer', icon: 'trash', danger: true, onClick: () => {
                      if (jobs.recordingRef.current && jobs.activeJobId === j.id) { notify.warn('Recording in progress', 'Stop the recording first.'); return; }
                      removeLocal(j);
                    } }]} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}

const HIDDEN = ['id', '__metadata', 'ContentType', 'ComplianceAssetId', 'FileSystemObjectType', 'ServerRedirectedEmbedUrl', 'ChildCount',
  'FolderChildCount', 'ItemChildCount', '_Address', '_ColorTag', 'Attachments', '_UIVersionString'];
const label = (k) => { const r = k.replace(/([A-Z])/g, ' $1').replace(/_/g, ' ').trim(); return r.charAt(0).toUpperCase() + r.slice(1); };

function CompanyModal({ row, onClose, onSelect, onImport }) {
  const primary = ['LeadCompany', 'Customer', 'ContactName', 'ContactEmail', 'LeadName', 'LeadEmail', 'LeadPhone', 'QuoteNum', 'JobNum', 'PONumber', 'PODate', 'ProjType', 'Status', 'CompanyAddress', 'ShipToAddress'];
  const extra = Object.keys(row).filter(k => !primary.includes(k) && !HIDDEN.includes(k) && !/lookupid|odata/i.test(k)
    && row[k] !== null && row[k] !== undefined && row[k] !== '' && typeof row[k] !== 'object');
  const Row = ({ k, v }) => v ? <div className="kv"><span>{k}</span><b>{v}</b></div> : null;
  return (
    <Modal title={row.LeadCompany || row.Customer || 'Company'} icon="building" size="wide" onClose={onClose}
      footer={<><Button icon="upload" onClick={onImport}>Import data for this job</Button><div className="o-spacer" /><Button onClick={onClose}>Close</Button><Button variant="primary" onClick={onSelect}>Select this job</Button></>}>
      <div className="o-grid cols-2">
        <Card title="Contact">
          <Row k="Name" v={row.ContactName || row.LeadName} />
          <Row k="Email" v={row.ContactEmail || row.LeadEmail} />
          <Row k="Phone" v={row.LeadPhone} />
          <Row k="Address" v={row.CompanyAddress} />
          <Row k="Ship to" v={row.ShipToAddress} />
        </Card>
        <Card title="Project">
          <Row k="Quote #" v={row.QuoteNum} />
          <Row k="Job #" v={row.JobNum} />
          <Row k="PO #" v={row.PONumber} />
          <Row k="PO date" v={row.PODate ? fmtDate(row.PODate) : null} />
          <Row k="Type" v={row.ProjType} />
          <Row k="Status" v={row.Status} />
        </Card>
      </div>
      {extra.length > 0 && (
        <Card title="Other SharePoint fields" style={{ marginTop: 14 }}>
          <div className="o-grid cols-2" style={{ gap: '2px 20px' }}>{extra.map(k => <Row key={k} k={label(k)} v={String(row[k])} />)}</div>
        </Card>
      )}
    </Modal>
  );
}
