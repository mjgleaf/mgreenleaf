// Shown once after OSCAR updates to this version. Newest first. Keep each
// item to one sentence a technician cares about.
export const WHATS_NEW = [
  {
    version: '2.0.2',
    items: [
      'Record screen checklist: it shows where you are in the test and the next thing to do.',
      'Status light at the bottom of the window: green, amber or red for the dongle and load cells, with what to check.',
      'New alarms: a chime when the target load is reached, and two low tones if a cell stops reporting during a test.',
      'Big view: larger buttons and numbers for gloves and sunlight. High contrast is in Settings.',
      'No internet? Certificate e-mails wait in an outbox and send themselves when you are back online.',
      'Before you save or e-mail a certificate, OSCAR lists anything missing (PO, serials, job number…).',
      'Copy a certificate from this job or another job to save typing on repeat work.',
      'Ctrl + K finds any job, certificate or screen. Recent jobs show at the top of Jobs.',
      'Deleted something by mistake? Press Undo on the message.',
      'Clearer error messages that say what to do.',
    ],
  },
  {
    version: '2.0.1',
    items: ['Add a job that is not in the SharePoint list, with a temporary number until the office gives you the real one.'],
  },
];

/** Notes for every version newer than `fromVersion`, up to and including `toVersion`. */
export function notesBetween(fromVersion, toVersion) {
  const cmp = (a, b) => {
    const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
    for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0); }
    return 0;
  };
  return WHATS_NEW.filter(n => cmp(n.version, fromVersion) > 0 && cmp(n.version, toVersion) <= 0);
}
