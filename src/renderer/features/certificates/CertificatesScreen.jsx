// Certificates — step 4 of the Service workflow.
//
// Edit the certificate on the left; the real document (identical to the PDF)
// shows on the right, or full-width in Preview. Save PDF / E-mail print only the
// document (cloned into the print host), never the app around it.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getElectronAPI } from '../../utils/electronAPI';
import { printElementToPDF } from '../../utils/print';
import {
  Button, PageHeader, EmptyState, Segmented, Select, Menu, Callout, Popover, useDialog,
} from '../../ui';
import Icon from '../../ui/Icon';
import SignaturePad from '../../ui/SignaturePad';
import { useJobs } from '../../app/jobs';
import { useNav } from '../../app/nav';
import { useRecorder } from '../../app/recorder';
import { useNotify } from '../../app/notify';
import { useConnectivity } from '../../app/connectivity';
import { certificateTemplates } from '../../data/certificateTemplates';
import CertDocument from './CertDocument';
import CertEditorForm from './CertEditorForm';
import { AiChat, EmailDialog, SaveTemplateDialog, CopyFromJobDialog } from './CertDialogs';
import { useCertificate, findCachedJob } from './useCertificate';
import {
  LAYOUTS, normalizeCertData, mergeAiFormData, certChartStats, layoutMetrics, certFileBase, resolveContactEmail, hasEnteredData, certIssues,
} from './certModel';
import { useNow } from '../../app/device';
import Tip from '../../app/Tip';

const QUICK_SUFFIX = '\n\n[QUICK GENERATE — skip questions, generate the certificate immediately with best guesses for any missing details]';
const nextFrame = () => new Promise(r => requestAnimationFrame(() => r()));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

export default function CertificatesScreen() {
  const jobs = useJobs();
  const { go } = useNav();
  const job = jobs.activeJob;
  const update = useCallback((patch) => jobs.updateMetadata(job?.id, patch), [jobs.updateMetadata, job?.id]);

  if (!job) {
    return (
      <div className="o-page">
        <PageHeader title="Certificates" />
        <EmptyState icon="cert" title="No job selected" action={<Button variant="primary" icon="jobs" onClick={() => go('jobs')}>Choose a job</Button>}>
          Pick a job first. Its recordings fill in the certificate's test records and graphs.
        </EmptyState>
      </div>
    );
  }
  return <CertificateEditor key={job.id} jobKey={job.id} meta={job.metadata || {}} update={update} dataSets={job.dataSets || []} spJob={jobs.spJob?.QuoteNum === job.metadata?.jobNumber ? jobs.spJob : null} />;
}

/**
 * The full editor. Also used by the Templates screen with templateMode (no
 * job: meta/update are local, preview/PDF/e-mail are hidden).
 */
export function CertificateEditor({ jobKey, meta, update, dataSets = [], spJob = null, templateMode = false, onSaveTemplate, headerExtra }) {
  const rec = useRecorder();
  const notify = useNotify();
  const conn = useConnectivity();
  const dialog = useDialog();
  const { go, params } = useNav();
  const allJobs = useJobs();
  const now = useNow(5000);
  const cert = useCertificate({ key: jobKey, meta, update, dataSets, spJob, templateMode });
  const { form, setForm, layout, setLayout, schema, setSchema, aiMessages, setAiMessages } = cert;

  const [view, setView] = useState(templateMode || window.innerWidth < 1280 ? 'edit' : 'split');
  const [aiOpen, setAiOpen] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState('');
  const [aiOfferDismissed, setAiOfferDismissed] = useState(false);
  const [signing, setSigning] = useState(false);
  const [email, setEmail] = useState(null);
  const [saveTpl, setSaveTpl] = useState(null);
  const [busy, setBusy] = useState('');
  const [overrides, setOverrides] = useState(null);
  const [copyFrom, setCopyFrom] = useState(false);
  const docRef = useRef(null);

  // Ctrl+K can open a particular certificate tab.
  useEffect(() => {
    if (cert.hydrated && Number.isInteger(params?.certIndex) && params.certIndex !== cert.activeIndex) cert.switchTo(params.certIndex);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cert.hydrated, params?.certIndex]);

  const issues = templateMode ? [] : certIssues(form, { meta, dataSets, layout });
  const mustFix = issues.filter(i => i.severity === 'must');

  // Before a certificate leaves the building: list what is missing.
  const preflight = async (verb) => {
    if (!issues.length) return true;
    const lines = [
      ...mustFix.map(i => `•  ${i.label}  (required)`),
      ...issues.filter(i => i.severity !== 'must').map(i => `•  ${i.label}`),
    ].join('\n');
    return dialog.confirm({
      title: mustFix.length ? `This certificate is missing ${mustFix.length} required item${mustFix.length === 1 ? '' : 's'}` : `${issues.length} item${issues.length === 1 ? ' is' : 's are'} blank`,
      message: `${lines}\n\nGo back and fill ${issues.length === 1 ? 'it' : 'them'} in, or ${verb} anyway.`,
      confirmLabel: `${verb[0].toUpperCase()}${verb.slice(1)} anyway`, cancelLabel: 'Go back and fix', danger: mustFix.length > 0,
    });
  };

  // Certificates on other jobs on this computer, newest job first.
  const copySources = () => (allJobs?.jobs || []).filter(j => j.id !== jobKey).flatMap(j => {
    const m = j.metadata || {};
    const certs = m.certificates?.length ? m.certificates.map((c, i) => (i === (m.activeCertIndex || 0) && m.certData ? { ...c, certData: m.certData, certLayout: m.certLayout || c.certLayout, testSchema: m.testSchema ?? c.testSchema } : c))
      : m.certData ? [{ name: 'Certificate 1', certData: m.certData, certLayout: m.certLayout, testSchema: m.testSchema }] : [];
    return certs.filter(c => c.certData).map((c, i) => ({
      key: `${j.id}-${i}`, jobNumber: m.jobNumber || 'Job', company: m.leadCompany || m.customer || '', name: c.name || `Certificate ${i + 1}`,
      certNo: c.certData.certNo, testDate: c.certData.testDate, equipment: c.certData.equipmentTested || c.certData.instruments?.[0]?.instrument || '',
      slot: c, at: j.id,
    }));
  }).sort((a, b) => Number(b.at) - Number(a.at));

  const displayUnit = rec.displayUnit;
  const xUnit = rec.xUnit;
  const stats = useMemo(() => certChartStats(dataSets, form.instruments, displayUnit, xUnit), [dataSets, form.instruments, displayUnit, xUnit]);
  const fileBase = certFileBase(meta.jobNumber, form.certNo);

  // AI page-2 layout tuning (v1 asked on every preview; now once per change in
  // graph/photo counts). Silent on failure — the built-in layout is fine.
  const metricsKey = JSON.stringify([stats.length, (form.photos || []).length, layout, parseInt(form.numTests, 10)]);
  useEffect(() => {
    if (templateMode || view === 'edit' || (!stats.length && !(form.photos || []).length)) return;
    let off = false;
    getElectronAPI().optimizeCertLayout?.(layoutMetrics(stats, dataSets, form, layout))
      .then(r => { if (!off) setOverrides(r || null); }).catch(() => {});
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [metricsKey, view === 'edit', templateMode]);

  // ── AI generation ─────────────────────────────────────────────────────
  const runAi = async (text) => {
    setAiBusy(true); setAiError('');
    const followUp = aiMessages.length > 0;
    const before = aiMessages;
    const msgs = [...aiMessages, { role: 'user', content: text }];
    setAiMessages(msgs);
    try {
      const r = await getElectronAPI().generateCertTemplate(text, followUp ? msgs : null, followUp ? { certLayout: layout, formData: form, testSchema: schema } : null);
      if (r.ready === false) {
        setAiMessages([...msgs, { role: 'assistant', content: r.message }]);
      } else {
        if (r.testSchema) setSchema(r.testSchema);
        if (r.certLayout) setLayout(r.certLayout);
        setForm(p => normalizeCertData(mergeAiFormData(p, r.formData)));
        setAiMessages([...msgs, { role: 'assistant', content: r.summary || 'Certificate updated.' }]);
      }
    } catch (e) {
      setAiError(e.message || 'The AI request failed.');
      setAiMessages(before);
    } finally { setAiBusy(false); }
  };

  // ── Toolbar actions ───────────────────────────────────────────────────
  const reset = async () => {
    const ok = await dialog.confirm({ title: 'Reset this certificate?', danger: true, confirmLabel: 'Reset',
      message: 'Clears customer info, instruments, hooks, tests, photos and the signature. Saved drafts and other certificates are kept.' });
    if (ok) { cert.reset(); notify.info('Certificate reset'); }
  };

  const loadBuiltIn = async (tpl) => {
    const ok = await dialog.confirm({ title: `Use “${tpl.name}”?`, confirmLabel: 'Use template',
      message: 'Replaces customer info, instruments, procedure and tests. Photos, drafts and the signature are kept.' });
    if (!ok) return;
    if (tpl.testSchema) setSchema(tpl.testSchema);
    if (tpl.certLayout) setLayout(tpl.certLayout);
    setForm(p => normalizeCertData({ ...p, ...tpl.formData, photos: p.photos || [], graphPageBreaks: p.graphPageBreaks || {}, sectionOrder: p.sectionOrder, customerSignature: p.customerSignature, customerSignedAt: p.customerSignedAt }));
  };

  const drafts = meta.drafts || [];
  const saveDraft = async () => {
    const name = await dialog.prompt({ title: 'Save a draft', label: 'Draft name', defaultValue: `Draft ${new Date().toLocaleString()}`, confirmLabel: 'Save draft',
      message: 'A draft is a snapshot of this certificate you can go back to later.' });
    if (!name) return;
    update(m => ({ drafts: [{ name, data: { ...form }, layout, testSchema: schema, timestamp: Date.now() }, ...(m.drafts || [])] }));
    notify.ok('Draft saved', name);
  };
  const openDraft = async (d) => {
    const ok = await dialog.confirm({ title: `Open “${d.name}”?`, confirmLabel: 'Open draft', message: 'Replaces what is in the editor now. Save a draft first if you want to keep it.' });
    if (!ok) return;
    if (d.testSchema !== undefined) setSchema(d.testSchema);
    if (d.layout) setLayout(d.layout);
    setForm(normalizeCertData(d.data));
    notify.ok('Draft opened', d.name);
  };
  const deleteDraft = (i) => {
    const before = drafts;
    update(m => ({ drafts: (m.drafts || []).filter((_, k) => k !== i) }));
    notify.undoable(`Draft “${before[i].name}” deleted`, () => update({ drafts: before }));
  };

  /** Make sure the full-size document is on screen and laid out, then return it. */
  const readyDocument = async () => {
    if (view !== 'preview') { setView('preview'); await sleep(450); }
    await nextFrame(); await nextFrame();
    return docRef.current?.querySelector('.cert-doc');
  };

  const register = async () => {
    if (!form.certNo || !getElectronAPI().certRegister) return;
    try {
      await getElectronAPI().certRegister({ certNo: form.certNo, jobName: spJob?.JobName || meta.jobName || '', customer: form.soldTo, testDate: form.testDate, template: layout, result: form.testResults });
    } catch { /* the register is best-effort */ }
  };

  const savePdf = async () => {
    if (!(await preflight('save the PDF'))) return;
    setBusy('pdf');
    try {
      const el = await readyDocument();
      const res = await printElementToPDF(el, fileBase);
      if (res?.success) { notify.ok('Certificate saved', res.filePath); await register(); }
      else if (res && !res.canceled) notify.error('Could not save the PDF', res.error);
    } finally { setBusy(''); }
  };

  const openEmail = async () => {
    if (!(await preflight('e-mail it'))) return;
    const sp = (spJob && resolveContactEmail(spJob)) ? spJob : (await findCachedJob(meta.jobNumber)) || spJob;
    const to = resolveContactEmail(sp);
    const contact = (sp?.ContactName && String(sp.ContactName).trim()) || form.buyer || form.soldTo || sp?.Customer || 'Customer';
    const certNo = (form.certNo || '').trim();
    setEmail({
      to, cc: 'sales@hydrowates.com',
      subject: `${certNo ? `Load Test Certificate ${certNo}` : 'Load Test Certificate'}${form.projectRef ? ` — ${form.projectRef}` : ''}`,
      body: `Hello ${contact},\n\n${certNo ? `Please find attached load test certificate ${certNo} for your records.` : 'Please find attached your load test certificate for your records.'}\n\nKind regards,\nHydro-Wates`,
      warning: to ? '' : 'No contact e-mail is on the Lead List for this job. Enter one below.',
    });
  };
  const sendEmail = async (f) => {
    // The main process prints the window, so the document must be the only thing printed.
    const el = await readyDocument();
    const host = document.createElement('div');
    host.className = 'o-print-host';
    host.appendChild(el.cloneNode(true));
    document.body.appendChild(host);
    document.documentElement.classList.add('o-printing');
    try {
      const res = await getElectronAPI().sendCertificateEmail({ to: f.to, cc: f.cc, subject: f.subject, body: f.body, fileName: fileBase });
      if (res?.queued) {
        await register(); conn.refreshOutbox();
        notify.warn('No internet: e-mail queued', `It will send to ${f.to} automatically when this computer is back online.`);
      } else if (res?.success) { await register(); notify.ok('Certificate e-mailed', f.to); }
      return res;
    } catch (e) {
      return { success: false, error: e.message };
    } finally {
      document.documentElement.classList.remove('o-printing');
      host.remove();
    }
  };

  const sign = (dataUrl) => { setForm({ customerSignature: dataUrl, customerSignedAt: Date.now() }); setSigning(false); notify.ok('Signature added'); };
  const removeSignature = async () => {
    if (await dialog.confirm({ title: 'Remove the customer signature?', danger: true, confirmLabel: 'Remove' })) setForm({ customerSignature: null, customerSignedAt: null });
  };

  const renameTab = async (i) => {
    const name = await dialog.prompt({ title: 'Rename certificate', label: 'Name', defaultValue: cert.tabs[i]?.name || `Certificate ${i + 1}`, confirmLabel: 'Rename' });
    if (name) cert.renameCertificate(i, name);
  };
  const deleteTab = (i) => {
    const before = cert.materialize();
    const name = before[i]?.name || `Certificate ${i + 1}`;
    const was = cert.activeIndex;
    cert.deleteCertificate(i);
    notify.undoable(`“${name}” deleted`, () => cert.restore(before, was));
  };

  const userTurns = aiMessages.filter(m => m.role === 'user').length;
  const layoutOptions = [...LAYOUTS, ...(schema ? [{ value: 'dynamic', label: `AI: ${schema.testType || 'custom layout'}` }] : [])];
  const showAiOffer = !templateMode && cert.hydrated && !meta.certData && !cert.assignedTemplate && !aiOfferDismissed && aiMessages.length === 0;

  const doc = (
    <CertDocument formData={form} certLayout={layout} testSchema={schema} dataSets={dataSets} allChartStats={stats}
      aiLayoutOverrides={overrides} displayUnit={displayUnit} xUnit={xUnit}
      onReorder={order => setForm({ sectionOrder: order })} />
  );

  return (
    <div className="o-page cert-page">
      <PageHeader
        title={templateMode ? 'Template builder' : 'Certificate'}
        subtitle={templateMode ? 'Set the certificate up once; technicians get it when they open the assigned job.' : <>
          {`${meta.jobNumber || 'Job'}${meta.leadCompany || meta.customer ? ` · ${meta.leadCompany || meta.customer}` : ''}`}
          <span className={`o-saved${allJobs?.saveStatus === 'error' ? ' bad' : ''}`}>
            {allJobs?.saveStatus === 'saving' ? 'Saving…' : allJobs?.saveStatus === 'error' ? 'Not saved — check disk space'
              : allJobs?.lastSavedAt ? `Saved ${now - allJobs.lastSavedAt < 10000 ? 'just now' : now - allJobs.lastSavedAt < 60000 ? `${Math.round((now - allJobs.lastSavedAt) / 1000)} s ago` : new Date(allJobs.lastSavedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'Saves as you type'}
          </span>
        </>}
        actions={<>
          {headerExtra}
          {!templateMode && <Segmented value={view} onChange={setView} options={[{ value: 'edit', label: 'Edit' }, { value: 'split', label: 'Side by side' }, { value: 'preview', label: 'Preview' }]} />}
          {!templateMode && <Button icon="printer" onClick={savePdf} disabled={!!busy}>{busy === 'pdf' ? 'Saving…' : 'Save PDF'}</Button>}
          {!templateMode && <Button variant="primary" icon="mail" onClick={openEmail} disabled={!!busy}>E-mail</Button>}
          {templateMode && <Button variant="primary" icon="save" onClick={() => setSaveTpl({ name: meta.templateName || form.projectRef || '', jobNumber: meta.jobNumber || form.projectRef || '' })}>Save template</Button>}
        </>}
      />

      {!templateMode && (
        <div className="cert-tabs" role="tablist" aria-label="Certificates on this job">
          {cert.tabs.map((t, i) => (
            <div key={i} className={`cert-tab${i === cert.activeIndex ? ' on' : ''}`}>
              <button role="tab" aria-selected={i === cert.activeIndex} onClick={() => cert.switchTo(i)} onDoubleClick={() => renameTab(i)} title="Double-click to rename">
                <Icon name="cert" size={14} />{t.name || `Certificate ${i + 1}`}
              </button>
              {i === cert.activeIndex && (
                <Menu trigger={({ toggle }) => <button className="cert-tab-more" onClick={toggle} aria-label="Certificate options"><Icon name="more" size={14} /></button>}
                  items={[
                    { label: 'Rename…', icon: 'edit', onClick: () => renameTab(i) },
                    ...(cert.tabs.length > 1 ? [{ label: 'Delete', icon: 'trash', danger: true, onClick: () => deleteTab(i) }] : []),
                  ]} />
              )}
            </div>
          ))}
          <Menu align="left" trigger={({ toggle }) => <button className="cert-tab add" onClick={toggle} title="Add another certificate to this job"><Icon name="plus" size={14} /> Add <Icon name="chevronDown" size={12} /></button>}
            items={[
              { label: 'Blank certificate', icon: 'plus', onClick: cert.addCertificate },
              { label: `Copy of “${cert.tabs[cert.activeIndex]?.name || `Certificate ${cert.activeIndex + 1}`}”`, icon: 'copy', onClick: () => { cert.addCopy(cert.snapshot()); notify.ok('Copy made', 'Readings, photos, number and signature were cleared. Check the test details.'); } },
              { label: 'Copy from another job…', icon: 'jobs', onClick: () => setCopyFrom(true) },
            ]} />
        </div>
      )}

      <div className="cert-toolbar">
        <Button variant={userTurns ? undefined : 'primary'} icon="sparkles" onClick={() => setAiOpen(true)}>{userTurns ? `Continue AI chat (${userTurns})` : 'Build with AI'}</Button>
        <label className="o-row" style={{ gap: 8 }}>
          <span className="o-muted">Layout</span>
          <Select value={layout} onChange={e => setLayout(e.target.value)} options={layoutOptions} />
        </label>
        <div className="o-spacer" />
        {!templateMode && (
          <Popover trigger={({ toggle }) => (
            <Button onClick={toggle} icon={issues.length ? 'alert' : 'check'}
              className={issues.length ? (mustFix.length ? 'o-chip-bad' : 'o-chip-warn') : 'o-chip-ok'}>
              {issues.length ? `${issues.length} to check` : 'Ready to send'}
            </Button>
          )}>
            <div style={{ width: 320 }}>
              {issues.length === 0 ? <div>Everything OSCAR checks is filled in.</div> : <>
                <div className="o-section-title" style={{ marginTop: 0 }}>Before you send it</div>
                <ul className="o-issues">
                  {issues.map(i => <li key={i.id} className={i.severity}>{i.label}{i.severity === 'must' && <b> · required</b>}</li>)}
                </ul>
              </>}
            </div>
          </Popover>
        )}
        {!templateMode && (
          <Menu trigger={({ toggle }) => <Button icon="history" iconRight="chevronDown" onClick={toggle}>Drafts{drafts.length ? ` (${drafts.length})` : ''}</Button>}
            items={[
              { label: 'Save a draft…', icon: 'save', onClick: saveDraft },
              ...(drafts.length ? ['divider'] : []),
              ...drafts.map((d, i) => ({ label: `${d.name}`, icon: 'file', onClick: () => openDraft(d) })),
              ...(drafts.length ? ['divider', ...drafts.map((d, i) => ({ label: `Delete “${d.name}”`, icon: 'trash', danger: true, onClick: () => deleteDraft(i) }))] : []),
            ]} />
        )}
        <Menu trigger={({ toggle }) => <Button icon="templates" iconRight="chevronDown" onClick={toggle}>Templates</Button>}
          items={[
            ...(!templateMode ? [{ label: 'Save as template…', icon: 'save', onClick: () => setSaveTpl({ name: form.projectRef || '', jobNumber: meta.jobNumber || form.projectRef || '' }) }] : []),
            ...(!templateMode ? [{ label: 'Manage templates', icon: 'external', onClick: () => go('templates') }] : []),
            ...(certificateTemplates.length ? ['divider', ...certificateTemplates.map(t => ({ label: `Use “${t.name}”`, icon: 'file', onClick: () => loadBuiltIn(t) }))] : []),
          ]} />
        <Button variant="ghost" icon="undo" onClick={reset}>Reset</Button>
      </div>

      {!templateMode && (
        <Tip id="cert-copy" title="Repeat work?">
          Use <b>Add → Copy from another job</b> to start from an earlier certificate. The equipment and set-up come across; readings, number and signature are cleared.
        </Tip>
      )}
      {showAiOffer && (
        <Callout tone="info" icon="sparkles" title="Start this certificate with AI?"
          actions={<><Button size="sm" variant="primary" onClick={() => { setAiOfferDismissed(true); setAiOpen(true); }}>Describe the test</Button><Button size="sm" variant="ghost" onClick={() => setAiOfferDismissed(true)}>I'll fill it in</Button></>}>
          Describe the load test and OSCAR fills in the equipment, tests and standards. You can edit everything afterwards.
        </Callout>
      )}
      {cert.assignedTemplate && !templateMode && (
        <Callout tone="ok" icon="templates" title={`Using template “${cert.assignedTemplate.name}”`}>
          Prepared for {meta.jobNumber}. It only fills fields you have left blank.
        </Callout>
      )}

      {!templateMode && view !== 'edit' && (
        <div className="cert-sign-bar">
          <Icon name="signature" size={18} />
          {form.customerSignature
            ? <><span>Customer signed {form.customerSignedAt ? new Date(form.customerSignedAt).toLocaleDateString() : ''}</span><Button size="sm" onClick={() => setSigning(true)}>Re-sign</Button><Button size="sm" variant="ghost" onClick={removeSignature}>Remove</Button></>
            : <><span className="o-muted">No customer signature (optional)</span><Button size="sm" onClick={() => setSigning(true)}>Add customer signature</Button></>}
          <div className="o-spacer" />
          {view === 'preview' && <span className="o-muted" style={{ fontSize: 13 }}>Drag sections on page 1 to reorder them.</span>}
        </div>
      )}

      <div className={`cert-ws view-${templateMode ? 'edit' : view}`}>
        {view !== 'preview' && <div className="cert-ws-form"><CertEditorForm cert={cert} dataSets={dataSets} /></div>}
        {!templateMode && view !== 'edit' && (
          <div className="cert-ws-doc">
            <div className="cert-doc-scroll"><div className="cert-doc-zoom" ref={docRef}>{doc}</div></div>
          </div>
        )}
      </div>

      {aiOpen && <AiChat messages={aiMessages} busy={aiBusy} error={aiError}
        onSend={t => runAi(t)} onQuick={t => runAi(t + QUICK_SUFFIX)}
        onNewChat={() => { setAiMessages([]); setAiError(''); }} onClose={() => { setAiOpen(false); setAiError(''); }} />}
      {copyFrom && <CopyFromJobDialog sources={copySources()} onClose={() => setCopyFrom(false)}
        onPick={(src) => { setCopyFrom(false); cert.addCopy(src.slot, { otherJob: true }); notify.ok(`Copied from ${src.jobNumber}`, 'Customer details are from this job. Check the test details before you send it.'); }} />}
      {signing && <SignaturePad onSave={sign} onClose={() => setSigning(false)} />}
      {email && <EmailDialog initial={email} fileBase={fileBase} onSend={sendEmail} onClose={() => setEmail(null)} />}
      {saveTpl && <SaveTemplateDialog initial={saveTpl} onClose={() => setSaveTpl(null)} onSave={async ({ name, jobNumber }) => {
        const api = getElectronAPI();
        if (!api.saveTemplate) return { success: false, error: 'Templates are not available here.' };
        const res = await api.saveTemplate({ id: meta.templateId || undefined, name, description: meta.templateDescription || '', jobNumber, certLayout: layout, testSchema: schema, formData: { ...form, photos: [], customerSignature: null, customerSignedAt: null } });
        if (res?.success) { notify.ok('Template saved', jobNumber ? `Assigned to ${jobNumber}` : name); onSaveTemplate?.(res.item); }
        return res;
      }} />}
    </div>
  );
}
