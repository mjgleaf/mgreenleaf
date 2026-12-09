import { useEffect, useState, useCallback } from 'react';
import { Button, Card, PageHeader, EmptyState, Input, Menu, useDialog, Spinner } from '../../ui';
import { getElectronAPI } from '../../utils/electronAPI';
import { useRecorder, JOB_NUMBER_RE } from '../../app/recorder';
import { useNav } from '../../app/nav';
import { useJobs } from '../../app/jobs';
import { useNotify } from '../../app/notify';
import { useTagNames } from '../../app/settings';
import { getTagDisplayName } from '../../utils/tagNames';

const fmtDur = (ms) => {
  if (!ms) return '—';
  const m = ms / 60000;
  return m < 60 ? `${m.toFixed(1)} min` : `${(m / 60).toFixed(1)} h`;
};

// Saved sessions (userData/sessions). Customer Center saves land here; every
// Service Stop & save also writes a backup here first.
export default function RecordingsScreen() {
  const api = getElectronAPI();
  const rec = useRecorder();
  const { mode, go } = useNav();
  const jobs = useJobs();
  const notify = useNotify();
  const dialog = useDialog();
  const { tagNames } = useTagNames();
  const [list, setList] = useState(null);
  const [q, setQ] = useState('');
  const [pendingDelete, setPendingDelete] = useState([]);

  const load = useCallback(() => api.listSessions().then(s => setList(s || [])).catch(() => setList([])), []);
  useEffect(() => { load(); }, [load]);

  const open = async (s) => {
    if (rec.anyRecording) { notify.warn('Stop the current recording first'); return; }
    const full = await api.loadSession(s.id);
    if (!full?.data) { notify.error('Could not open this recording'); return; }
    rec.loadIntoA({ ...full, id: s.id });
    go('live');
  };
  // The file is only deleted once the Undo window has passed.
  const remove = (s) => {
    setPendingDelete(p => [...p, s.id]);
    let undone = false;
    notify.undoable(`“${s.name}” deleted`, () => { undone = true; setPendingDelete(p => p.filter(id => id !== s.id)); });
    setTimeout(async () => {
      if (undone) return;
      await api.deleteSession(s.id).catch(() => {});
      setPendingDelete(p => p.filter(id => id !== s.id));
      load();
    }, 10500);
  };
  const addToJob = async (s) => {
    const guess = (s.name || '').match(/HWI-\d{2}-\d{3}/i)?.[0] || jobs.jobNumber || '';
    const num = await dialog.prompt({ title: 'Add to a job', label: 'HWI job number', defaultValue: guess, placeholder: 'HWI-26-001',
      message: 'The recording is added to the job as a new data set (it stays in Recordings too).',
      validate: v => JOB_NUMBER_RE.test(v.trim()) ? null : 'Use the format HWI-XX-XXX', confirmLabel: 'Add to job' });
    if (!num) return;
    const full = await api.loadSession(s.id);
    if (!full?.data) { notify.error('Could not read this recording'); return; }
    jobs.addDataSet(full.data, num.trim().toUpperCase(), { markers: full.meta?.markers || [], fileName: s.name });
    notify.ok(`Added to ${num.trim().toUpperCase()}`);
  };

  const shown = (list || []).filter(s => !pendingDelete.includes(s.id)).filter(s => !q || (s.name || '').toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="o-page" style={{ maxWidth: 1100 }}>
      <PageHeader title="Recordings"
        subtitle={mode === 'service' ? 'Saved sessions and the automatic backup made each time a recording stops' : 'Recordings saved on this computer'}
        actions={<Button icon="refresh" onClick={load}>Refresh</Button>} />
      {list === null ? <Spinner /> : list.length === 0 ? (
        <Card><EmptyState icon="history" title="No recordings yet">Stop a recording and choose “Save to Recordings” to keep it here.</EmptyState></Card>
      ) : (
        <>
          <div style={{ marginBottom: 12, maxWidth: 360 }}><Input placeholder="Search recordings…" value={q} onChange={e => setQ(e.target.value)} /></div>
          <Card pad={false}>
            <table className="o-table">
              <thead><tr><th>Name</th><th>Saved</th><th className="num">Samples</th><th>Cells</th><th>Duration</th><th /></tr></thead>
              <tbody>
                {shown.map(s => (
                  <tr key={s.id}>
                    <td><b>{s.name || 'Unnamed'}</b>{rec.loadedSession?.id === s.id && <span className="o-muted"> · open</span>}</td>
                    <td className="o-muted">{s.savedAt ? new Date(s.savedAt).toLocaleString() : '—'}</td>
                    <td className="num">{(s.sampleCount ?? s.meta?.totalSamples ?? 0).toLocaleString()}</td>
                    <td className="o-muted">{(s.meta?.tags || []).map(t => getTagDisplayName(t, tagNames)).join(', ') || '—'}</td>
                    <td className="o-muted">{fmtDur(s.meta?.duration)}</td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <Button size="sm" onClick={() => open(s)}>Open</Button>{' '}
                      <Menu trigger={({ toggle }) => <Button size="sm" variant="ghost" icon="more" onClick={toggle} aria-label="More actions" />}
                        items={[
                          mode === 'service' && { label: 'Add to a job…', icon: 'jobs', onClick: () => addToJob(s) },
                          { label: 'Delete', icon: 'trash', danger: true, onClick: () => remove(s) },
                        ]} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </>
      )}
    </div>
  );
}
