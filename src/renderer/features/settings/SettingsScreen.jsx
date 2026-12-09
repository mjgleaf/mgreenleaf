import { useEffect, useState } from 'react';
import { getElectronAPI } from '../../utils/electronAPI';
import { Button, Card, Field, Input, Select, PageHeader, Segmented, Modal, Badge, Switch, useDialog } from '../../ui';
import { useSettings, useTheme, useTips } from '../../app/settings';
import { useNotify } from '../../app/notify';

const FIELDS = ['clientId', 'tenantId', 'sharepointSite', 'leadListName', 'anthropicKey', 't24GroupId', 'servicePin'];

function useUpdater() {
  const [status, setStatus] = useState(null);
  const [checking, setChecking] = useState(false);
  useEffect(() => {
    const api = getElectronAPI();
    api.updaterStatus?.().then(s => s && s.status && setStatus(s)).catch(() => {});
    const off = api.onUpdaterStatus?.(s => { setStatus(s); setChecking(false); });
    return () => typeof off === 'function' && off();
  }, []);
  const check = async () => { setChecking(true); setStatus(null); await getElectronAPI().updaterCheck(); };
  return { status, checking, check };
}

function SettingsForm({ onSaved }) {
  const { settings, update } = useSettings();
  const { theme, setTheme, fieldMode, setFieldMode, highContrast, setHighContrast } = useTheme();
  const tips = useTips();
  const notify = useNotify();
  const dialog = useDialog();
  const updater = useUpdater();
  const [draft, setDraft] = useState({});
  const [saving, setSaving] = useState(false);

  // Fill the draft once settings arrive.
  useEffect(() => {
    const d = {};
    FIELDS.forEach(k => { d[k] = settings[k] ?? ''; });
    d.t24GroupId = Number(settings.t24GroupId) || 0;
    setDraft(d);
  }, [settings.clientId, settings.tenantId, settings.sharepointSite, settings.leadListName, settings.anthropicKey, settings.t24GroupId, settings.servicePin]);

  const set = (k) => (e) => setDraft(d => ({ ...d, [k]: e?.target ? e.target.value : e }));
  const dirty = FIELDS.some(k => String(draft[k] ?? '') !== String(settings[k] ?? (k === 't24GroupId' ? 0 : '')));
  const pinError = draft.servicePin && !/^\d{4,10}$/.test(draft.servicePin) ? 'Use 4–10 digits' : null;

  const save = async () => {
    if (pinError) return;
    setSaving(true);
    const patch = { ...draft, t24GroupId: Number(draft.t24GroupId) || 0 };
    if (!patch.servicePin) delete patch.servicePin;
    const r = await update(patch);
    setSaving(false);
    if (r?.success === false) notify.error('Settings were not saved', r.error);
    else { notify.ok('Settings saved'); onSaved?.(); }
  };

  const hidden = settings.hiddenJobIds || [];
  const u = updater.status;

  return (
    <div className="o-stack">
      <Card title="Appearance & updates">
        <div className="o-row wrap" style={{ gap: 28, alignItems: 'flex-start' }}>
          <Field label="Theme">
            <Segmented value={theme} onChange={setTheme} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
          </Field>
          <Field label="On site" hint="Big view: larger buttons and numbers for gloves and tailgates. High contrast: easier to read in sunlight.">
            <div className="o-col" style={{ gap: 8 }}>
              <Switch label="Big view" checked={fieldMode} onChange={setFieldMode} />
              <Switch label="High contrast" checked={highContrast} onChange={setHighContrast} />
              <Switch label="Show tips" checked={!tips.allOff} onChange={v => tips.setAllOff(!v)} />
            </div>
          </Field>
          <Field label="Software updates">
            <div className="o-row wrap">
              <Button icon="refresh" onClick={updater.check} disabled={updater.checking}>{updater.checking ? 'Checking…' : 'Check for updates'}</Button>
              {u?.status === 'up-to-date' && <Badge tone="ok">Up to date{u.version ? ` (v${u.version})` : ''}</Badge>}
              {u?.status === 'available' && <><Badge tone="gold">v{u.version} available</Badge><Button size="sm" variant="primary" icon="download" onClick={() => getElectronAPI().updaterDownload()}>Download</Button></>}
              {u?.status === 'downloading' && <span className="o-muted">Downloading… {Math.round(u.percent || 0)}%</span>}
              {u?.status === 'downloaded' && <Button size="sm" variant="primary" onClick={() => getElectronAPI().updaterInstall()}>Install &amp; restart</Button>}
              {u?.status === 'error' && <Badge tone="bad">Update check failed</Badge>}
            </div>
          </Field>
        </div>
      </Card>

      <Card title="Microsoft 365 & SharePoint">
        <div className="o-grid cols-2">
          <Field label="Client ID"><Input value={draft.clientId || ''} onChange={set('clientId')} placeholder="Azure app client ID" /></Field>
          <Field label="Tenant ID"><Input value={draft.tenantId || ''} onChange={set('tenantId')} placeholder="Azure tenant ID" /></Field>
          <Field label="SharePoint site URL"><Input value={draft.sharepointSite || ''} onChange={set('sharepointSite')} placeholder="https://company.sharepoint.com/sites/Production" /></Field>
          <Field label="Lead list name"><Input value={draft.leadListName || ''} onChange={set('leadListName')} placeholder="Lead List" /></Field>
        </div>
        <div className="o-row" style={{ marginTop: 14 }}>
          <Button icon="logout" onClick={async () => {
            if (!(await dialog.confirm({ title: 'Sign out of Microsoft?', message: 'This clears the saved SharePoint/Outlook sign-in. You will sign in again the next time you refresh jobs.', confirmLabel: 'Sign out' }))) return;
            await getElectronAPI().logout();
            notify.ok('Signed out of Microsoft');
          }}>Sign out of Microsoft</Button>
        </div>
      </Card>

      <Card title="AI assistant">
        <Field label="Claude (Anthropic) API key" hint="Used for Build with AI, the Standard Finder and the automatic certificate layout. Stored encrypted on this computer.">
          <Input type="password" value={draft.anthropicKey || ''} onChange={set('anthropicKey')} placeholder="sk-ant-…" />
        </Field>
      </Card>

      <Card title="Load cells & security">
        <div className="o-grid cols-2">
          <Field label="T24 group ID" hint="Must match the Group ID on your T24 handheld.">
            <Select value={draft.t24GroupId ?? 0} onChange={e => set('t24GroupId')(parseInt(e.target.value, 10))}
              options={[...Array(16)].map((_, i) => ({ value: i, label: `Group ${i}` }))} />
          </Field>
          <Field label="Service mode PIN" hint="Leave blank to keep the current PIN." error={pinError}>
            <Input type="password" inputMode="numeric" value={draft.servicePin || ''} onChange={set('servicePin')} placeholder="••••" />
          </Field>
        </div>
        <div style={{ marginTop: 14 }}>
          <Switch label="Ask where to save a CSV copy each time a Service recording stops"
            checked={settings.csvOnStop !== false} onChange={v => update({ csvOnStop: v })} />
        </div>
      </Card>

      <Card title="Hidden jobs">
        {hidden.length ? (
          <div className="o-row">
            <span>{hidden.length} job{hidden.length === 1 ? ' is' : 's are'} hidden from the Jobs list.</span>
            <Button onClick={async () => {
              if (!(await dialog.confirm({ title: 'Restore hidden jobs?', message: `Show all ${hidden.length} hidden jobs in the Jobs list again.`, confirmLabel: 'Restore' }))) return;
              await update({ hiddenJobIds: [] });
              notify.ok('Hidden jobs restored');
            }}>Restore all</Button>
          </div>
        ) : <span className="o-muted">No jobs are hidden.</span>}
      </Card>

      <div className="o-row" style={{ justifyContent: 'flex-end', position: 'sticky', bottom: 0, padding: '12px 0', background: 'var(--bg)' }}>
        {dirty && <span className="o-muted">You have unsaved changes</span>}
        <Button variant="primary" icon="save" onClick={save} disabled={!dirty || saving || !!pinError}>{saving ? 'Saving…' : 'Save settings'}</Button>
      </div>
    </div>
  );
}

export default function SettingsScreen() {
  return (
    <div className="o-page" style={{ maxWidth: 900 }}>
      <PageHeader title="Settings" subtitle="Connections, load cell radio and app preferences for this computer" />
      <SettingsForm />
    </div>
  );
}

export function SettingsModal({ onClose }) {
  return (
    <Modal title="Settings" icon="settings" size="wide" onClose={onClose}>
      <SettingsForm onSaved={onClose} />
    </Modal>
  );
}
