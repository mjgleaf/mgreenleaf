import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PageHeader, Button, Card, EmptyState, Callout, Badge, Input, Spinner, useDialog } from '../../ui';
import { useNotify } from '../../app/notify';
import { useNav } from '../../app/nav';
import { getElectronAPI } from '../../utils/electronAPI';
import { CertificateEditor } from '../certificates/CertificatesScreen';

const fmtDate = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '—' : d.toLocaleString();
};
const fmtDay = (iso) => {
  const d = new Date(iso || '');
  return isNaN(d.getTime()) ? '—' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};

// Templates live on SharePoint. The list shows the local cache straight away;
// Refresh pulls the current list (and signs in to Microsoft if needed).
export default function TemplatesScreen() {
  const api = getElectronAPI();
  const dialog = useDialog();
  const notify = useNotify();
  const [templates, setTemplates] = useState([]);
  const [lastSynced, setLastSynced] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState(null); // template object, or {} for a new one

  useEffect(() => {
    api.getTemplatesCache?.().then(c => {
      if (Array.isArray(c?.templates)) setTemplates(c.templates);
      if (c?.timestamp) setLastSynced(new Date(c.timestamp).toISOString());
    }).catch(() => {});
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const list = await api.listTemplates();
      setTemplates(Array.isArray(list) ? list : []);
      setLastSynced(new Date().toISOString());
    } catch (err) {
      setError(err?.message || 'Could not reach SharePoint. Showing the last cached templates.');
    } finally { setLoading(false); }
  }, []);

  const remove = async (tpl) => {
    if (!(await dialog.confirm({ title: `Delete "${tpl.name}"?`, message: 'This removes the template from SharePoint for everyone.', confirmLabel: 'Delete', danger: true }))) return;
    const res = await api.deleteTemplate(tpl.id);
    if (res?.success) { setTemplates(prev => prev.filter(t => t.id !== tpl.id)); notify.ok('Template deleted', tpl.name); }
    else notify.error('Could not delete template', res?.error || 'Microsoft sign-in is needed. Click Refresh to sign in, then try again.');
  };

  const assign = async (tpl) => {
    const jobNumber = await dialog.prompt({
      title: `Assign "${tpl.name}"`, label: 'Job number', defaultValue: tpl.jobNumber || '',
      message: 'When a technician opens this job, its certificate fills in from the template (blank fields only). Leave empty to unassign.',
      confirmLabel: 'Assign',
    });
    if (jobNumber === null || jobNumber === undefined) return;
    const jn = String(jobNumber).trim();
    const res = await api.saveTemplate({ id: tpl.id, name: tpl.name, description: tpl.description || '', jobNumber: jn, certLayout: tpl.certLayout, testSchema: tpl.testSchema, formData: tpl.formData });
    if (res?.success) {
      setTemplates(prev => prev.map(t => t.id === tpl.id ? { ...t, jobNumber: jn } : t));
      notify.ok(jn ? `Assigned to ${jn}` : 'Template unassigned', tpl.name);
    } else notify.error('Could not update template', res?.error || 'Microsoft sign-in is needed. Click Refresh to sign in, then try again.');
  };

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q ? templates.filter(t => [t.name, t.description, t.jobNumber, t.updatedBy].some(v => String(v || '').toLowerCase().includes(q))) : templates;
    return [...list].sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  }, [templates, query]);

  if (editing) {
    return <TemplateBuilder template={editing} onClose={() => setEditing(null)} onSaved={(item) => {
      if (!item) return;
      setTemplates(prev => prev.some(t => t.id === item.id) ? prev.map(t => t.id === item.id ? { ...t, ...item } : t) : [item, ...prev]);
    }} />;
  }

  return (
    <div className="o-page o-stack">
      <PageHeader title="Certificate templates"
        subtitle="Prepare a certificate ahead of time and assign it to a job number. When a technician opens that job, the certificate fills in from the template."
        actions={<>
          <Button icon="refresh" onClick={refresh} disabled={loading}>{loading ? <><Spinner /> Syncing…</> : 'Refresh'}</Button>
          <Button variant="primary" icon="plus" onClick={() => setEditing({})}>New template</Button>
        </>} />

      {error && <Callout tone="warn" title="Couldn't sync">{error}</Callout>}

      {templates.length === 0 ? (
        <EmptyState icon="templates" title="No templates yet"
          action={<div className="o-row" style={{ gap: 8, justifyContent: 'center' }}>
            <Button icon="refresh" onClick={refresh} disabled={loading}>Load shared templates</Button>
            <Button variant="primary" icon="plus" onClick={() => setEditing({})}>New template</Button>
          </div>}>
          You can also open any job's certificate and choose <b>Save as template</b> from the Templates menu.
        </EmptyState>
      ) : (
        <Card pad={false} title={`${templates.length} template${templates.length === 1 ? '' : 's'}`}
          actions={<div className="o-row" style={{ gap: 10, alignItems: 'center' }}>
            <span className="o-muted" style={{ fontSize: 12 }}>{lastSynced ? `Synced ${fmtDate(lastSynced)}` : 'Not synced yet'}</span>
            <Input size="sm" placeholder="Search…" value={query} onChange={e => setQuery(e.target.value)} style={{ width: 200 }} />
          </div>}>
          <table className="o-table">
            <thead><tr><th>Name</th><th>Job #</th><th className="hide-narrow">Updated by</th><th>Updated</th><th style={{ textAlign: 'right' }}>Actions</th></tr></thead>
            <tbody>
              {shown.map(tpl => (
                <tr key={tpl.id}>
                  <td style={{ minWidth: 180 }}>
                    <b>{tpl.name}</b>
                    {tpl.description && <div className="o-muted" style={{ fontSize: 12 }}>{tpl.description}</div>}
                  </td>
                  <td className="nowrap">{tpl.jobNumber ? <Badge tone="gold">{tpl.jobNumber}</Badge> : <span className="o-muted">Unassigned</span>}</td>
                  <td className="hide-narrow">{tpl.updatedBy || '—'}</td>
                  <td className="nowrap" title={fmtDate(tpl.updatedAt)}>{fmtDay(tpl.updatedAt)}</td>
                  <td className="nowrap">
                    <div className="o-row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                      <Button size="sm" icon="edit" onClick={() => setEditing(tpl)} title="Edit template"><span className="lbl">Edit</span></Button>
                      <Button size="sm" icon="flag" onClick={() => assign(tpl)} title="Assign to a job"><span className="lbl">Assign</span></Button>
                      <Button size="sm" variant="ghost" icon="trash" onClick={() => remove(tpl)} aria-label={`Delete ${tpl.name}`} />
                    </div>
                  </td>
                </tr>
              ))}
              {shown.length === 0 && <tr><td colSpan={5} className="o-muted" style={{ textAlign: 'center', padding: 24 }}>No templates match "{query}".</td></tr>}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}

// The certificate editor with local, in-memory metadata — nothing touches a job.
function TemplateBuilder({ template, onClose, onSaved }) {
  const dialog = useDialog();
  const { setGuard } = useNav();
  const [meta, setMeta] = useState(() => ({
    jobNumber: template.jobNumber || '',
    templateId: template.id || null,
    templateName: template.name || '',
    templateDescription: template.description || '',
    ...(template.formData ? { certData: template.formData } : {}),
    ...(template.certLayout ? { certLayout: template.certLayout } : {}),
    ...(template.testSchema ? { testSchema: template.testSchema } : {}),
  }));
  const dirty = useRef(false);
  const update = useCallback((patch) => {
    dirty.current = true;
    setMeta(m => ({ ...m, ...(typeof patch === 'function' ? patch(m) : patch) }));
  }, []);

  const confirmLeave = useCallback(async () => {
    if (!dirty.current) return true;
    return dialog.confirm({ title: 'Discard changes?', message: 'This template has unsaved changes.', confirmLabel: 'Discard', danger: true });
  }, [dialog]);

  useEffect(() => { setGuard(confirmLeave); return () => setGuard(null); }, [confirmLeave]);

  const back = async () => { if (await confirmLeave()) onClose(); };

  return (
    <CertificateEditor
      jobKey={`template:${template.id || 'new'}`}
      meta={meta} update={update} templateMode
      onSaveTemplate={(item) => {
        dirty.current = false;
        if (item) setMeta(m => ({ ...m, templateId: item.id, templateName: item.name, jobNumber: item.jobNumber || m.jobNumber }));
        onSaved(item);
      }}
      headerExtra={<Button icon="undo" onClick={back}>Back to templates</Button>} />
  );
}
