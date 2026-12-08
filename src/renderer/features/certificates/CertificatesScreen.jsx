// Certificates — step 4 of the Service workflow.
//
// Edit the certificate on the left; the real document (identical to the PDF)
// shows on the right, or full-width in Preview. Save PDF / E-mail print only the
// document (cloned into the print host), never the app around it.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getElectronAPI } from '../../utils/electronAPI';
import { printElementToPDF } from '../../utils/print';
import {
  Button, PageHeader, EmptyState, Segmented, Select, Menu, Callout, useDialog,
} from '../../ui';
import Icon from '../../ui/Icon';
import SignaturePad from '../../ui/SignaturePad';
import { useJobs } from '../../app/jobs';
import { useNav } from '../../app/nav';
import { useRecorder } from '../../app/recorder';
import { useNotify } from '../../app/notify';
import { certificateTemplates } from '../../data/certificateTemplates';
import CertDocument from './CertDocument';
import CertEditorForm from './CertEditorForm';
import { AiChat, EmailDialog, SaveTemplateDialog } from './CertDialogs';
import { useCertificate, findCachedJob } from './useCertificate';
import {
  LAYOUTS, normalizeCertData, mergeAiFormData, certChartStats, layoutMetrics, certFileBase, resolveContactEmail, hasEnteredData,
} from './certModel';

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
  const dialog = useDialog();
  const { go } = useNav();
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
  const docRef = useRef(null);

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
  const deleteDraft = async (i) => {
    const ok = await dialog.confirm({ title: `Delete “${drafts[i].name}”?`, danger: true, confirmLabel: 'Delete', message: 'This cannot be undone.' });
    if (ok) update(m => ({ drafts: (m.drafts || []).filter((_, k) => k !== i) }));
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
    setBusy('pdf');
    try {
      const el = await readyDocument();
      const res = await printElementToPDF(el, fileBase);
      if (res?.success) { notify.ok('Certificate saved', res.filePath); await register(); }
      else if (res && !res.canceled) notify.error('Could not save the PDF', res.error);
    } finally { setBusy(''); }
  };

  const openEmail = async () => {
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
      if (res?.success) { await register(); notify.ok('Certificate e-mailed', f.to); }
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
  const deleteTab = async (i) => {
    const t = i === cert.activeIndex ? { ...cert.tabs[i], certData: form } : cert.tabs[i];
    const ok = await dialog.confirm({ title: `Delete “${t.name || `Certificate ${i + 1}`}”?`, danger: true, confirmLabel: 'Delete',
      message: hasEnteredData(t.certData) ? 'It has data entered. This cannot be undone.' : 'This cannot be undone.' });
    if (ok) cert.deleteCertificate(i);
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
        subtitle={templateMode ? 'Set the certificate up once; technicians get it when they open the assigned job.' : `${meta.jobNumber || 'Job'}${meta.leadCompany || meta.customer ? ` · ${meta.leadCompany || meta.customer}` : ''}`}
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
          <button className="cert-tab add" onClick={cert.addCertificate} title="Add another certificate to this job"><Icon name="plus" size={14} /> Add</button>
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
