import { useState } from 'react';
import { Modal, Button, Checkbox } from '../../ui';

// First-run walkthrough for Customer mode. Also opened from Help & support.
const STEPS = [
  { icon: 'gauge', title: 'Welcome to OSCAR', body: <>
    <p>OSCAR reads <b>T24 wireless load cell transmitters</b> and shows live weight on screen. No cables to the load cells.</p>
    <p>This short guide covers the basics. It takes about a minute.</p>
  </> },
  { icon: 'usb', title: 'Plug in the USB dongle', body: <>
    <p>Plug the <b>T24 USB receiver</b> into any USB port. OSCAR finds it on its own.</p>
    <p>The bar at the bottom of the window changes to <b>Dongle connected</b>.</p>
  </> },
  { icon: 'wifi', title: 'Switch on the load cells', body: <>
    <p>Turn on the transmitters. They appear on the <b>Live</b> screen within a few seconds.</p>
    <p>Not showing up? Press <b>Wake sensors</b> at the top of the Live screen to wake transmitters that are asleep.</p>
  </> },
  { icon: 'target', title: 'Choose cells and zero them', body: <>
    <p>Set <b>Load cells</b> to how many you are using, then pick a transmitter on each cell card.</p>
    <p>Press <b>Zero</b> on a card (or <b>Zero all</b>) to subtract the weight of rigging, so you only see the load.</p>
  </> },
  { icon: 'bell', title: 'Set an overload alarm (optional)', body: <>
    <p>Open <b>Recording setup</b> and enter the <b>WLL</b>. If any cell goes over it, OSCAR sounds an alarm and flashes the reading. Phones paired through the companion vibrate too.</p>
    <p>Leave it empty to turn the alarm off.</p>
  </> },
  { icon: 'play', title: 'Record and save', body: <>
    <p>Press <b>Start recording</b>, then <b>Stop &amp; save</b> when the lift is done.</p>
    <p>Save the result as a <b>PDF report</b>, a <b>CSV file</b> or a <b>graph image</b>. Past sessions stay under <b>Recordings</b>.</p>
  </> },
  { icon: 'check', title: 'You\'re ready', body: <>
    <p>Extras worth knowing:</p>
    <ul>
      <li><b>Fullscreen</b> shows big numbers you can read from across the room.</li>
      <li><b>Phone companion</b> puts live readings on the crew's phones.</li>
      <li><b>Unit converter</b> covers weight, force, length and pressure.</li>
    </ul>
    <p>You can open this guide again from <b>Help &amp; support</b>.</p>
  </> },
];

export default function WelcomeGuide({ onClose }) {
  const [step, setStep] = useState(0);
  const [dontShow, setDontShow] = useState(true);
  const s = STEPS[step];
  const last = step === STEPS.length - 1;
  return (
    <Modal title={s.title} icon={s.icon} onClose={() => onClose(dontShow)}
      footer={<>
        <div style={{ marginRight: 'auto' }}><Checkbox label="Don't show this again" checked={dontShow} onChange={setDontShow} /></div>
        {step > 0 && <Button onClick={() => setStep(step - 1)}>Back</Button>}
        {last
          ? <Button variant="primary" icon="check" onClick={() => onClose(dontShow)}>Get started</Button>
          : <Button variant="primary" onClick={() => setStep(step + 1)}>{step === 0 ? 'Show me' : 'Next'}</Button>}
      </>}>
      <div className="welcome-body">{s.body}</div>
      <div className="welcome-dots" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
        {STEPS.map((x, i) => <button key={x.title} className={i === step ? 'on' : ''} onClick={() => setStep(i)} aria-label={`Go to step ${i + 1}`} />)}
      </div>
    </Modal>
  );
}

