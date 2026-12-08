import { useState, useEffect } from 'react';
import { Button, Field, Input, Modal } from '../../ui';
import { useRecorder, JOB_NUMBER_RE } from '../../app/recorder';
import { useJobs } from '../../app/jobs';

// A Service recording stopped with no job selected. Lives at app level so
// switching screens can never orphan the recording (a v1 hazard).
export default function PendingSaveModal() {
  const rec = useRecorder();
  const jobs = useJobs();
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const pkg = rec?.pendingSave;
  useEffect(() => { setValue(''); setError(''); }, [pkg]);
  if (!pkg) return null;

  const known = [...new Set(jobs.jobs.map(j => j.metadata?.jobNumber).filter(n => n && JOB_NUMBER_RE.test(n)))];
  const save = () => {
    const v = value.trim();
    if (!JOB_NUMBER_RE.test(v)) { setError('Use the format HWI-XX-XXX (e.g. HWI-26-001)'); return; }
    rec.resolvePendingSave(v);
  };
  // On site with no job number: file it under a new hand-added job with a
  // temporary number (set the real number later from the Jobs screen).
  const saveTemp = () => {
    const res = jobs.addManualJob({ notes: 'Created when saving a recording without a job number.' }, { forPendingSave: true });
    if (!res.ok) { setError(res.error); return; }
    rec.resolvePendingSave(res.jobNumber);
  };

  return (
    <Modal title={`Which job is this${pkg.label ? ` (${pkg.label})` : ''} for?`} icon="save" dismissable={false}
      footer={<><Button variant="ghost" onClick={rec.discardPendingSave}>Discard recording</Button><div className="o-spacer" /><Button onClick={saveTemp}>No job number yet</Button><Button variant="primary" onClick={save}>Save to job</Button></>}>
      <p className="o-muted" style={{ marginTop: 0 }}>
        {pkg.data.length.toLocaleString()} samples recorded. {pkg.backedUp ? 'A backup is already in Recordings.' : 'No backup could be written — save it now.'}
      </p>
      <Field label="HWI job number" error={error}>
        <Input autoFocus list="known-jobs" value={value} placeholder="HWI-26-001"
          onChange={e => { setValue(e.target.value); setError(''); }} onKeyDown={e => e.key === 'Enter' && save()} />
      </Field>
      <p className="o-muted" style={{ margin: '4px 0 0' }}>No number yet? Choose <b>No job number yet</b>. It's saved under a temporary job you can renumber on the Jobs screen.</p>
      <datalist id="known-jobs">{known.map(n => <option key={n} value={n} />)}</datalist>
    </Modal>
  );
}
