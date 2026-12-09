import { useState } from 'react';
import { PageHeader, Card, Button, Icon } from '../../ui';
import { getElectronAPI } from '../../utils/electronAPI';
import { useNotify } from '../../app/notify';
import { useNav } from '../../app/nav';
import { useSettings } from '../../app/settings';
import WelcomeGuide, { CUSTOMER_STEPS, SERVICE_STEPS } from './WelcomeGuide';
import { useTips } from '../../app/settings';

const CONTACTS = [
  { icon: 'phone', label: 'Office', value: '(713) 643-9990', href: 'tel:+17136439990' },
  { icon: 'phone', label: 'Project manager', value: '(281) 967-1130', href: 'tel:+12819671130' },
  { icon: 'mail', label: 'E-mail', value: 'mgreenleaf@hydrowates.com', href: 'mailto:mgreenleaf@hydrowates.com' },
  { icon: 'external', label: 'Website', value: 'www.hydrowates.com', href: 'https://www.hydrowates.com' },
  { icon: 'map', label: 'Address', value: '8100 Lockheed Ave., Houston, TX 77061' },
];

const DOCS = [
  { file: 'OSCAR-Quick-Start-Guide.pdf', title: 'OSCAR quick start guide', desc: 'Setting up the dongle and load cells, recording, saving and troubleshooting.' },
  { file: 'Rental-Procedure-Water-Bag.pdf', title: 'Water-bag rental procedure', desc: 'Filling, testing and returning rented water bags.' },
];

const FAQ = [
  ['My load cells don\'t show up', 'Check the bar at the bottom says Dongle connected, and that the transmitters are switched on and within range. Press Wake sensors on the Live screen to wake transmitters that are asleep. Turning on Keep transmitters awake (in Recording setup) stops them going back to sleep during long holds.'],
  ['How do I save my recorded data?', 'Press Stop & save when the lift is done. You can then save a PDF report, a CSV file of every reading, or an image of the graph. Every session is also kept under Recordings.'],
  ['What does Zero do?', 'Zero (tare) takes the current reading as zero, so the weight of rigging is subtracted and you only see the load. A cell with an active zero shows a badge. Use Clear zeros to go back to the raw reading.'],
  ['Does OSCAR work without internet?', 'Yes. Reading load cells, recording and saving all work offline. Internet is only needed for SharePoint job lists, templates and e-mail in Service mode.'],
  ['Which sample rate should I use?', '1 second suits most load tests. Use Continuous for short, fast events, and a slower rate for holds that last hours.'],
  ['The phone companion won\'t connect', 'The phone and this computer must be on the same Wi-Fi network. Guest networks often block devices from seeing each other. If Windows asks about the firewall, allow OSCAR on private networks.'],
];

export default function HelpScreen() {
  const api = getElectronAPI();
  const notify = useNotify();
  const { mode } = useNav();
  const { update } = useSettings();
  const [guide, setGuide] = useState(false);
  const tips = useTips();
  const [open, setOpen] = useState(0);

  const openDoc = async (file) => {
    try {
      const r = await api.openBundledDoc(file);
      if (r && r.success === false) notify.error('Could not open the document', r.error || file);
    } catch (e) { notify.error('Could not open the document', e?.message || file); }
  };
  const openLink = (href) => {
    if (href.startsWith('http')) api.openExternal(href);
    else window.location.href = href;
  };

  return (
    <div className="o-page o-stack" style={{ maxWidth: 1000 }}>
      <PageHeader title="Help & support" subtitle="Guides, answers to common questions, and how to reach Hydro-Wates."
        actions={<>
          <Button onClick={() => tips.setAllOff(!tips.allOff)}>{tips.allOff ? 'Turn tips back on' : 'Turn off tips'}</Button>
          <Button icon="play" onClick={() => setGuide(true)}>Show the quick tour</Button>
        </>} />

      <div className="help-grid">
        <Card title="Contact us">
          <ul className="contact-list">
            {CONTACTS.map(c => (
              <li key={c.label}>
                <span className="ico"><Icon name={c.icon} size={16} /></span>
                <div>
                  <div className="o-muted" style={{ fontSize: 12 }}>{c.label}</div>
                  {c.href ? <button className="o-link" onClick={() => openLink(c.href)}>{c.value}</button> : <div>{c.value}</div>}
                </div>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Documents">
          <div className="o-col" style={{ gap: 10 }}>
            {DOCS.map(d => (
              <button key={d.file} className="doc-card" onClick={() => openDoc(d.file)}>
                <span className="ico"><Icon name="file" size={20} /></span>
                <span className="o-col" style={{ gap: 2, textAlign: 'left' }}>
                  <b>{d.title}</b>
                  <span className="o-muted" style={{ fontSize: 12 }}>{d.desc}</span>
                </span>
                <Icon name="external" size={14} />
              </button>
            ))}
          </div>
        </Card>
      </div>

      <Card title="Common questions" pad={false}>
        <div className="faq">
          {FAQ.map(([q, a], i) => (
            <div key={q} className={`faq-item${open === i ? ' open' : ''}`}>
              <button className="faq-q" aria-expanded={open === i} onClick={() => setOpen(open === i ? -1 : i)}>
                <span>{q}</span><Icon name="plus" size={16} />
              </button>
              {open === i && <div className="faq-a">{a}</div>}
            </div>
          ))}
        </div>
      </Card>

      {guide && <WelcomeGuide steps={mode === 'service' ? SERVICE_STEPS : CUSTOMER_STEPS}
        onClose={(dontShow) => { setGuide(false); if (dontShow) update({ [mode === 'service' ? 'serviceWelcomeDismissed' : 'customerWelcomeDismissed']: true }); }} />}
    </div>
  );
}
