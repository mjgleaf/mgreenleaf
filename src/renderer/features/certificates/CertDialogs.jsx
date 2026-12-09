// Modal dialogs used by the certificate editor.
import { useEffect, useRef, useState } from 'react';
import { getElectronAPI } from '../../utils/electronAPI';
import { Modal, Button, Field, Input, Textarea, Select, Callout, Spinner, ErrorCallout } from '../../ui';
import Icon from '../../ui/Icon';

// ── Reference-standard finder (AI, 4 questions) ─────────────────────────
const ENVIRONMENTS = ['NASA / Aerospace', 'Military Base', 'Power Plant / Nuclear', 'Offshore Oil & Gas', 'Mining Site', 'Commercial Maritime', 'General Industrial Construction'];

export function StandardFinder({ onApply, onClose }) {
  const [step, setStep] = useState(1);
  const [a, setA] = useState({ equipment: '', environment: '', wllPercentage: '125%', context: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [picked, setPicked] = useState(new Set());

  const ask = async () => {
    setBusy(true); setError('');
    try { setResult(await getElectronAPI().determineStandard(a)); setStep(5); }
    catch (e) { setError(e.message || 'The AI request failed.'); }
    finally { setBusy(false); }
  };
  const list = result?.standards || [];
  const single = result && !list.length ? (result.referenceId || (typeof result === 'string' ? result : '')) : '';
  const canApply = picked.size > 0 || !!single;

  const steps = {
    1: <Field label="What equipment is being tested?"><Textarea autoFocus rows={3} value={a.equipment} onChange={e => setA({ ...a, equipment: e.target.value })} placeholder="e.g. Overhead bridge crane, 50-ton winch, spreader bar…" /></Field>,
    2: <Field label="Where is the job, or what industry?"><Select value={a.environment} onChange={e => setA({ ...a, environment: e.target.value })} placeholder="Select…" options={ENVIRONMENTS} /></Field>,
    3: <Field label="Required % of working load limit"><Select value={a.wllPercentage} onChange={e => setA({ ...a, wllPercentage: e.target.value })} options={['100%', '110%', '125%', '150%', { value: 'Other', label: 'Other (say in the next step)' }]} /></Field>,
    4: <Field label="Anything else?" hint="e.g. first annual inspection, post-repair test, customer spec"><Textarea rows={3} value={a.context} onChange={e => setA({ ...a, context: e.target.value })} /></Field>,
  };

  return (
    <Modal title="Find a reference standard" icon="sparkles" onClose={busy ? undefined : onClose} dismissable={!busy}
      footer={step < 5 ? <>
        <span className="o-muted" style={{ marginRight: 'auto' }}>Step {step} of 4</span>
        {step > 1 && <Button onClick={() => setStep(step - 1)} disabled={busy}>Back</Button>}
        {step < 4
          ? <Button variant="primary" onClick={() => setStep(step + 1)} disabled={(step === 1 && !a.equipment.trim()) || (step === 2 && !a.environment)}>Next</Button>
          : <Button variant="primary" icon={busy ? undefined : 'sparkles'} onClick={ask} disabled={busy}>{busy ? <><Spinner /> Asking…</> : 'Get recommendation'}</Button>}
      </> : <>
        <Button onClick={() => { setStep(1); setPicked(new Set()); setResult(null); }}>Start over</Button>
        <Button variant="primary" disabled={!canApply} onClick={() => onApply(picked.size ? [...picked].join(', ') : single)}>Apply to certificate</Button>
      </>}>
      <ErrorCallout error={error} />
      {step < 5 ? steps[step] : list.length ? (
        <div className="o-col" style={{ gap: 10 }}>
          <p style={{ margin: 0 }}>{result.generalExplanation || 'These standards apply. Pick the ones to put on the certificate.'}</p>
          {list.map(s => (
            <label key={s.referenceId} className={`std-pick${picked.has(s.referenceId) ? ' on' : ''}`}>
              <input type="checkbox" checked={picked.has(s.referenceId)} onChange={e => { const n = new Set(picked); e.target.checked ? n.add(s.referenceId) : n.delete(s.referenceId); setPicked(n); }} />
              <div><b>{s.referenceId}</b><div className="o-muted" style={{ fontSize: 13 }}>{s.explanation}</div></div>
            </label>
          ))}
        </div>
      ) : (
        <div className="o-col" style={{ gap: 8 }}>
          <div><b>Recommended:</b> {single || '—'}</div>
          <div className="o-muted">{result?.explanation || result?.generalExplanation || ''}</div>
        </div>
      )}
    </Modal>
  );
}

// ── AI certificate chat ─────────────────────────────────────────────────
export function AiChat({ messages, busy, error, onSend, onQuick, onNewChat, onClose }) {
  const [text, setText] = useState('');
  const endRef = useRef(null);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages.length, busy]);
  const send = (quick) => {
    const t = text.trim();
    if (!t || busy) return;
    setText('');
    (quick ? onQuick : onSend)(t);
  };
  const fresh = messages.length === 0;
  return (
    <Modal title="Build this certificate with AI" icon="sparkles" size="wide" onClose={busy ? undefined : onClose} dismissable={!busy}
      footer={<>
        {!fresh && <Button variant="ghost" icon="refresh" onClick={onNewChat} disabled={busy} style={{ marginRight: 'auto' }}>New chat</Button>}
        <Button onClick={onClose} disabled={busy}>{fresh ? 'Cancel' : 'Done'}</Button>
        {fresh && <Button icon="zap" onClick={() => send(true)} disabled={busy || !text.trim()} title="Generate straight away with best guesses — no questions">Quick generate</Button>}
        <Button variant="primary" icon={busy ? undefined : 'send'} onClick={() => send(false)} disabled={busy || !text.trim()}>{busy ? <><Spinner /> Working…</> : fresh ? 'Generate' : 'Send'}</Button>
      </>}>
      {fresh ? (
        <p className="o-muted" style={{ marginTop: 0 }}>Describe the load test: equipment, ratings, number of tests, standards and anything special. OSCAR fills in the certificate, and you can keep chatting to change it. Everything stays editable.</p>
      ) : (
        <div className="ai-thread">
          {messages.map((m, i) => <div key={i} className={`ai-msg ${m.role}`}>{m.content}</div>)}
          {busy && <div className="ai-msg assistant o-muted"><Spinner /> Thinking…</div>}
          <div ref={endRef} />
        </div>
      )}
      <ErrorCallout error={error} />
      <Textarea autoFocus rows={fresh ? 5 : 2} value={text} disabled={busy}
        onChange={e => setText(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(false); } }}
        placeholder={fresh
          ? 'e.g. 50-ton pedestal crane, main hook 40 t and aux 10 t, per API 2C. Proof load at 125% SWL on both hooks plus a boom function test. Customer is Gulf Offshore Services, Galveston yard.'
          : 'e.g. Add a winch function test at 7,500 lbs…'} />
      <div className="o-muted" style={{ fontSize: 12, marginTop: 6 }}>Enter to send · Shift+Enter for a new line</div>
    </Modal>
  );
}

// ── E-mail the certificate ──────────────────────────────────────────────
export function EmailDialog({ initial, fileBase, onSend, onClose }) {
  const [f, setF] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(initial.warning ? { tone: 'warn', text: initial.warning } : null);
  const set = (k) => (e) => setF(p => ({ ...p, [k]: e.target.value }));
  const send = async () => {
    if (!f.to.trim()) { setStatus({ tone: 'bad', text: 'Enter a recipient e-mail address.' }); return; }
    setBusy(true); setStatus(null);
    const res = await onSend(f);
    setBusy(false);
    if (res?.queued) onClose();
    else if (res?.success) { setStatus({ tone: 'ok', text: 'Certificate sent.' }); setTimeout(onClose, 1200); }
    else setStatus({ tone: 'bad', text: res?.error || 'The e-mail could not be sent.' });
  };
  return (
    <Modal title="E-mail certificate" icon="mail" size="wide" onClose={busy ? undefined : onClose} dismissable={!busy}
      footer={<>
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant="primary" icon={busy ? undefined : 'send'} onClick={send} disabled={busy}>{busy ? <><Spinner /> Sending…</> : 'Send'}</Button>
      </>}>
      <div className="o-col" style={{ gap: 12 }}>
        <Field label="To"><Input type="email" value={f.to} onChange={set('to')} placeholder="customer@example.com" autoFocus={!f.to} /></Field>
        <Field label="Cc" hint="Separate several addresses with commas."><Input value={f.cc} onChange={set('cc')} /></Field>
        <Field label="Subject"><Input value={f.subject} onChange={set('subject')} /></Field>
        <Field label="Message"><Textarea rows={7} value={f.body} onChange={set('body')} /></Field>
        <div className="o-row o-muted" style={{ gap: 8, fontSize: 13 }}><Icon name="file" size={16} /> Attaches <b>{fileBase}.pdf</b>, sent from your Microsoft 365 account.</div>
        {status && (status.tone === 'bad' ? <ErrorCallout error={status.text} /> : <Callout tone={status.tone}>{status.text}</Callout>)}
      </div>
    </Modal>
  );
}

// ── Save as template ────────────────────────────────────────────────────
export function SaveTemplateDialog({ initial, onSave, onClose }) {
  const [name, setName] = useState(initial.name || '');
  const [jobNumber, setJobNumber] = useState(initial.jobNumber || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setBusy(true); setError('');
    const res = await onSave({ name: name.trim() || 'Untitled template', jobNumber: jobNumber.trim() });
    setBusy(false);
    if (res?.success) onClose();
    else setError(res?.error || 'Microsoft sign-in is needed. Refresh the job list on the Jobs screen to sign in, then try again.');
  };
  return (
    <Modal title="Save as template" icon="templates" onClose={busy ? undefined : onClose} dismissable={!busy}
      footer={<>
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant="primary" icon={busy ? undefined : 'save'} onClick={save} disabled={busy}>{busy ? <><Spinner /> Saving…</> : 'Save template'}</Button>
      </>}>
      <div className="o-col" style={{ gap: 12 }}>
        <Field label="Template name"><Input autoFocus value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Vessel 11-test proof load" /></Field>
        <Field label="Assign to job number" hint="Optional. When a technician opens this job, its certificate fills in from the template (blank fields only).">
          <Input value={jobNumber} onChange={e => setJobNumber(e.target.value)} placeholder="HWI-26-179" />
        </Field>
        <ErrorCallout error={error} />
      </div>
    </Modal>
  );
}

// ── Start from a certificate on another job ─────────────────────────────
// sources: [{ key, jobNumber, company, name, certNo, testDate, layout, slot }]
export function CopyFromJobDialog({ sources, onPick, onClose }) {
  const [q, setQ] = useState('');
  const needle = q.trim().toLowerCase();
  const shown = sources.filter(s => !needle || [s.jobNumber, s.company, s.name, s.certNo, s.equipment].some(v => String(v || '').toLowerCase().includes(needle)));
  return (
    <Modal title="Copy a certificate from another job" icon="copy" size="wide" onClose={onClose}
      footer={<Button onClick={onClose}>Cancel</Button>}>
      <p className="o-muted" style={{ marginTop: 0 }}>
        The copy keeps the equipment, instruments, procedure, standards and test set-up. The certificate number, date, signature,
        photos and readings are cleared, and this job's customer details are filled in.
      </p>
      <Field label="Search">
        <Input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Job number, customer, equipment…" />
      </Field>
      <div className="o-picklist">
        {shown.length === 0 && <div className="o-muted" style={{ padding: 12 }}>No certificates on other jobs{needle ? ' match' : ' on this computer yet'}.</div>}
        {shown.map(s => (
          <button key={s.key} onClick={() => onPick(s)}>
            <Icon name="cert" size={16} />
            <span className="lbl"><b>{s.jobNumber} · {s.name}</b><small>{[s.company, s.equipment, s.certNo, s.testDate].filter(Boolean).join(' · ')}</small></span>
          </button>
        ))}
      </div>
    </Modal>
  );
}
