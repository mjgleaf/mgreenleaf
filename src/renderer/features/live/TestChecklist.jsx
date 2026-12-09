// "Start a test" guide on the Record screen (Service). Shows where the
// technician is in the test and offers the one next thing to do. It never
// blocks anything; every step can be done from the screen as before.
import { Button, Icon } from '../../ui';
import { useRecorder } from '../../app/recorder';
import { useDevice, useLiveDevices, useNow, cellProblems } from '../../app/device';
import { useJobs } from '../../app/jobs';
import { useNav } from '../../app/nav';
import { useSettings } from '../../app/settings';

export function checklistSteps({ hasJob, connected, assigned, problems, zeroed, recording, saved }) {
  return [
    { id: 'job', label: 'Pick the job', done: hasJob },
    { id: 'dongle', label: 'Plug in the dongle', done: connected },
    { id: 'cells', label: 'Assign live cells', done: connected && assigned > 0 && problems === 0 },
    { id: 'zero', label: 'Zero the cells', done: assigned > 0 && zeroed >= assigned, optional: true },
    { id: 'record', label: recording ? 'Recording…' : 'Record the test', done: saved && !recording, active: recording },
    { id: 'cert', label: 'Review & certificate', done: false },
  ];
}

export default function TestChecklist() {
  const rec = useRecorder();
  const { connected } = useDevice();
  const snap = useLiveDevices();
  const now = useNow();
  const jobs = useJobs();
  const { go } = useNav();
  const { settings, update } = useSettings();

  const t = rec.tests.A;
  const tags = t.tags.slice(0, t.cellCount).filter(Boolean);
  const problems = cellProblems(tags, snap, now).filter(p => p.kind !== 'frozen');
  const zeroed = tags.filter(tag => snap.devices[tag]?.tareOffset).length;
  const saved = !!jobs.spJob?.QuoteNum && !!jobs.activeJob?.dataSets?.length && jobs.activeJob?.metadata?.jobNumber === jobs.spJob.QuoteNum;
  const steps = checklistSteps({
    // Recordings save to the selected SharePoint/hand-added job (spJob); without
    // one, OSCAR asks for the number at Stop.
    hasJob: !!jobs.spJob?.QuoteNum, connected, assigned: tags.length, problems: problems.length, zeroed,
    recording: rec.anyRecording, saved,
  });
  // Current step: the first one not done (optional zeroing is skipped once recording starts).
  // While recording, stay on the recording step: cell problems have their own warning.
  const current = rec.anyRecording ? steps.find(s => s.id === 'record')
    : steps.find(s => !s.done && !(s.optional && saved)) || steps[steps.length - 1];

  if (settings.checklistHidden) {
    return (
      <button className="o-linkbtn" onClick={() => update({ checklistHidden: false })} style={{ marginBottom: 10 }}>
        <Icon name="flag" size={14} /> Show the test checklist
      </button>
    );
  }

  const next = {
    job: { text: 'Choose the job so the recording saves straight to it.', btn: <Button size="sm" variant="primary" icon="jobs" onClick={() => go('jobs')}>Choose job</Button> },
    dongle: { text: 'Plug the T24 USB dongle into this computer.', btn: null },
    cells: tags.length === 0
      ? { text: 'Pick a load cell in each "Cell" box below.', btn: null }
      : { text: `${problems.length} cell${problems.length === 1 ? ' is' : 's are'} not reporting. Switch them on, or wake them.`, btn: <Button size="sm" variant="primary" icon="zap" onClick={rec.wake}>Wake sensors</Button> },
    zero: { text: 'With the rigging hanging and no test load, zero the cells so only the test load is measured. Skip this if you want the gross load.', btn: <Button size="sm" variant="primary" icon="target" onClick={() => rec.zeroAll('A')}>Zero all</Button> },
    record: rec.anyRecording
      ? { text: 'Mark the function test and static hold below as you go, then press Stop & save.', btn: null }
      : { text: 'Start recording, then apply the load.', btn: null },
    cert: { text: saved ? 'The recording is saved to the job. Check the graph, then make the certificate.' : 'Record the test first.', btn: saved ? <><Button size="sm" onClick={() => go('review')}>Review data</Button><Button size="sm" variant="primary" icon="cert" onClick={() => go('cert')}>Certificate</Button></> : null },
  }[current.id];

  return (
    <div className="o-check-steps" aria-label="Test checklist">
      <ol>
        {steps.map((s, i) => (
          <li key={s.id} className={`${s.done ? 'done' : ''}${s.id === current.id ? ' now' : ''}`}>
            <span className="n">{s.done ? <Icon name="check" size={12} /> : i + 1}</span>
            {s.label}{s.optional && !s.done ? <i> (optional)</i> : null}
          </li>
        ))}
      </ol>
      <div className="next">
        <span><b>Next:</b> {next.text}</span>
        <span className="o-row" style={{ gap: 6 }}>{next.btn}</span>
        <button className="o-linkbtn" onClick={() => update({ checklistHidden: true })} title="Hide the checklist">Hide</button>
      </div>
    </div>
  );
}
