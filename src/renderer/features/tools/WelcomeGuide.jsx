import { useState } from 'react';
import { Modal, Button, Checkbox } from '../../ui';

// Short first-run tours (about a minute each). Customer mode and Service mode
// each have their own; both can be opened again from Help & support.
export const CUSTOMER_STEPS = [
  { icon: 'usb', title: 'Welcome to OSCAR', body: <>
    <p>OSCAR shows live weight from <b>T24 wireless load cells</b>. Four quick steps:</p>
    <p><b>1.</b> Plug the T24 USB dongle into this computer. The status light at the bottom of the window turns green.</p>
  </> },
  { icon: 'wifi', title: 'Switch on the load cells', body: <>
    <p><b>2.</b> Turn the transmitters on. They appear within a few seconds. If one doesn't, press <b>Wake sensors</b>.</p>
    <p>Pick a transmitter on each cell card, then press <b>Zero all</b> to take out the weight of the rigging.</p>
  </> },
  { icon: 'bell', title: 'Alarms', body: <>
    <p><b>3.</b> Under <b>Recording setup</b>, enter the target load and the WLL. OSCAR chimes at the target, beeps on overload and warns you if a cell stops reporting.</p>
  </> },
  { icon: 'play', title: 'Record and save', body: <>
    <p><b>4.</b> Press <b>Start recording</b>, then <b>Stop &amp; save</b>. Save a PDF report, CSV or graph.</p>
    <p>Tip: <b>Big view</b> makes the buttons and numbers larger for gloves and sunlight.</p>
  </> },
];

export const SERVICE_STEPS = [
  { icon: 'jobs', title: 'Welcome to OSCAR Service', body: <>
    <p>Every test follows the four steps in the left-hand menu: <b>Jobs → Record → Review → Certificates</b>. A tick appears as each one is done.</p>
    <p><b>Jobs:</b> pick the job from SharePoint. Not in the list? Use <b>Add job not in list</b>; you can set the real number later.</p>
  </> },
  { icon: 'live', title: 'Record', body: <>
    <p>The checklist at the top of <b>Record</b> walks you through it: dongle, cells, zero, record. It always shows the next thing to do.</p>
    <p>The status light at the bottom of the window shows the dongle and cells at a glance: green is good, amber needs a look, red needs action.</p>
  </> },
  { icon: 'cert', title: 'Certificates', body: <>
    <p>Before you save the PDF or e-mail it, OSCAR lists anything missing, such as the PO or the load cell serial.</p>
    <p>Everything saves as you type. With no internet, e-mails wait in the outbox and send themselves later.</p>
    <p>Repeat job? <b>Add → Copy from another job</b> starts from an earlier certificate.</p>
  </> },
  { icon: 'search', title: 'Find anything', body: <>
    <p>Press <b>Ctrl + K</b> anywhere to jump to a job, certificate or screen by typing a few letters.</p>
    <p>Deleted something by mistake? Press <b>Undo</b> on the message that appears.</p>
  </> },
];

export default function WelcomeGuide({ onClose, steps = CUSTOMER_STEPS }) {
  const [step, setStep] = useState(0);
  const [dontShow, setDontShow] = useState(true);
  const s = steps[step];
  const last = step === steps.length - 1;
  return (
    <Modal title={s.title} icon={s.icon} onClose={() => onClose(dontShow)}
      footer={<>
        <div style={{ marginRight: 'auto' }}><Checkbox label="Don't show this again" checked={dontShow} onChange={setDontShow} /></div>
        {step > 0 && <Button onClick={() => setStep(step - 1)}>Back</Button>}
        {last
          ? <Button variant="primary" icon="check" onClick={() => onClose(dontShow)}>Get started</Button>
          : <Button variant="primary" onClick={() => setStep(step + 1)}>Next</Button>}
      </>}>
      <div className="welcome-body">{s.body}</div>
      <div className="welcome-dots" aria-label={`Step ${step + 1} of ${steps.length}`}>
        {steps.map((x, i) => <button key={x.title} className={i === step ? 'on' : ''} onClick={() => setStep(i)} aria-label={`Go to step ${i + 1}`} />)}
      </div>
    </Modal>
  );
}
