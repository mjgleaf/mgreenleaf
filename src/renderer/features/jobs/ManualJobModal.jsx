import { useState } from 'react';
import { Button, Callout, Checkbox, Field, Input, Modal, Textarea } from '../../ui';
import { useJobs, TEMP_JOB_RE } from '../../app/jobs';
import { JOB_NUMBER_RE } from '../../app/recorder';
import { useNotify } from '../../app/notify';

// Add a job that isn't showing in the SharePoint list (or edit one added that
// way). Used on site when the Lead List is missing the job, out of date, or
// can't be reached. Pass `job` to edit an existing hand-added job.
export default function ManualJobModal({ job = null, onClose, onDone }) {
  const jobs = useJobs();
  const notify = useNotify();
  const m = job?.metadata || {};
  const editing = !!job;
  const hadTemp = editing && TEMP_JOB_RE.test(m.jobNumber || '');

  const [noNumber, setNoNumber] = useState(editing ? hadTemp : false);
  const [form, setForm] = useState({
    jobNumber: editing && !hadTemp ? m.jobNumber || '' : '',
    customer: m.leadCompany || m.customer || '',
    siteLocation: m.siteLocation || '',
    poNumber: m.poNumber || '',
    contactName: m.contactName || '',
    contactEmail: m.contactEmail || '',
    notes: m.jobNotes || '',
  });
  const [errors, setErrors] = useState({});
  const set = (k) => (e) => { setForm(f => ({ ...f, [k]: e.target.value })); setErrors(x => ({ ...x, [k]: null })); };

  const save = () => {
    const num = form.jobNumber.trim().toUpperCase();
    const errs = {};
    if (!noNumber && !JOB_NUMBER_RE.test(num)) errs.jobNumber = 'Use the format HWI-XX-XXX (e.g. HWI-26-001), or tick "I don\'t have the job number yet".';
    if (!form.customer.trim()) errs.customer = 'Enter the customer or company so the job can be found later.';
    if (form.contactEmail.trim() && !/^\S+@\S+\.\S+$/.test(form.contactEmail.trim())) errs.contactEmail = 'That doesn\'t look like an e-mail address.';
    if (Object.keys(errs).length) { setErrors(errs); return; }

    if (!editing) {
      const res = jobs.addManualJob({ ...form, jobNumber: noNumber ? '' : num });
      if (!res.ok) { notify.warn('Could not add the job', res.error); return; }
      if (res.existing) notify.info(`${res.jobNumber} is already on this computer`, 'Opened the existing job instead of making a copy.');
      else notify.ok(`${res.jobNumber} added`, noNumber ? 'Temporary number. Set the real job number when you have it.' : 'Saved on this computer. Recordings and certificates go to this job.');
      onDone?.(res);
      onClose();
      return;
    }

    // Editing: renumber first (it can fail on a clash), then update details.
    if (!noNumber && num !== (m.jobNumber || '').toUpperCase()) {
      const r = jobs.renumberJob(job.id, num);
      if (!r.ok) { setErrors({ jobNumber: r.error }); return; }
    }
    const clean = (v) => v.trim();
    jobs.updateMetadata(job.id, {
      customer: clean(form.customer), leadCompany: clean(form.customer),
      siteLocation: clean(form.siteLocation), poNumber: clean(form.poNumber),
      contactName: clean(form.contactName), contactEmail: clean(form.contactEmail), jobNotes: clean(form.notes),
    });
    notify.ok('Job details saved');
    onClose();
  };

  return (
    <Modal title={editing ? `Edit ${m.jobNumber}` : 'Add a job that isn\'t in SharePoint'} icon="plus" size="wide" onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><div className="o-spacer" /><Button variant="primary" icon="check" onClick={save}>{editing ? 'Save' : 'Add job and select it'}</Button></>}>
      {!editing && (
        <Callout tone="info" title="Use this when the job is missing from the list">
          The job is saved on this computer and works like any other: record, review, certificates and e-mail.
          When it later shows up in SharePoint, selecting it there fills in the SharePoint details on this same job.
        </Callout>
      )}
      <div className="o-grid cols-2" style={{ marginTop: 14 }}>
        <Field label="HWI job number" error={errors.jobNumber} hint={noNumber ? 'A temporary number (TEMP-…) is used until you set the real one.' : undefined}>
          <Input autoFocus={!noNumber} value={noNumber ? '' : form.jobNumber} disabled={noNumber} placeholder={noNumber ? 'Temporary number' : 'HWI-26-001'}
            onChange={set('jobNumber')} onKeyDown={e => e.key === 'Enter' && save()} />
        </Field>
        <div style={{ alignSelf: 'center', paddingTop: 18 }}>
          <Checkbox label="I don't have the job number yet" checked={noNumber}
            onChange={(v) => { setNoNumber(v); setErrors(x => ({ ...x, jobNumber: null })); }} />
        </div>
        <Field label="Customer / company" error={errors.customer}>
          <Input autoFocus={noNumber} value={form.customer} onChange={set('customer')} placeholder="e.g. Acme Shipyard" />
        </Field>
        <Field label="Site / location" hint="Shown as the facility location on the certificate.">
          <Input value={form.siteLocation} onChange={set('siteLocation')} placeholder="e.g. Bldg B-12, Milford MI" />
        </Field>
        <Field label="PO number (if known)">
          <Input value={form.poNumber} onChange={set('poNumber')} />
        </Field>
        <Field label="Site contact">
          <Input value={form.contactName} onChange={set('contactName')} placeholder="Name" />
        </Field>
        <Field label="Contact e-mail" error={errors.contactEmail} hint="Used when e-mailing the certificate.">
          <Input type="email" value={form.contactEmail} onChange={set('contactEmail')} />
        </Field>
      </div>
      <Field label="Notes for the office" hint="Why it wasn't in the list, who asked for the work, anything to sort out later." style={{ marginTop: 4 }}>
        <Textarea rows={3} value={form.notes} onChange={set('notes')} />
      </Field>
    </Modal>
  );
}
