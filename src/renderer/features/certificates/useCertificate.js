// Certificate editor state: one active certificate (form, layout, AI schema, AI
// chat) plus the job's other certificates as stored snapshots.
//
// Storage is unchanged from v1: the ACTIVE certificate lives in metadata.certData /
// certLayout / testSchema / aiMessages; metadata.certificates[] holds a snapshot per
// tab and metadata.activeCertIndex says which tab is live.
//
// `meta` / `update(patch)` abstract where it is stored: a job (jobs.updateMetadata)
// or, in the template builder, local state.
import { useCallback, useEffect, useRef, useState } from 'react';
import { getElectronAPI } from '../../utils/electronAPI';
import {
  DEFAULT_LAYOUT, normalizeCertData, defaultCertData, fillCustomerInfo, applyTemplate, autoFillFromData,
  applyGangwayInstrument, slotFrom, copyCertData,
} from './certModel';

const pickNewest = (list, jobNumber) => (list || [])
  .filter(t => String(t.jobNumber || '').trim() === String(jobNumber).trim())
  .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))[0] || null;

/** Find a PM template assigned to this job: cache first (works offline), then SharePoint. */
export async function findAssignedTemplate(jobNumber) {
  if (!jobNumber) return null;
  const api = getElectronAPI();
  try {
    const cache = await api.getTemplatesCache?.();
    const hit = pickNewest(cache?.templates, jobNumber);
    if (hit) return hit;
    if (api.listTemplatesForJob) return pickNewest(await api.listTemplatesForJob(jobNumber), jobNumber);
  } catch { /* offline or signed out */ }
  return null;
}

/** The SharePoint row for a job number from the saved Lead List copy. */
export async function findCachedJob(jobNumber) {
  if (!jobNumber) return null;
  try {
    const cached = await getElectronAPI().getJobsCache();
    const list = cached?.jobs || (Array.isArray(cached) ? cached : []);
    return list.find(j => j.QuoteNum === jobNumber) || null;
  } catch { return null; }
}

export function useCertificate({ key, meta, update, dataSets, spJob, templateMode = false }) {
  const [form, setFormState] = useState(() => normalizeCertData(meta.certData));
  const [layout, setLayoutState] = useState(meta.certLayout || DEFAULT_LAYOUT);
  const [schema, setSchemaState] = useState(meta.testSchema || null);
  const [aiMessages, setAiState] = useState(meta.aiMessages || []);
  const [activeIndex, setActiveIndex] = useState(meta.activeCertIndex || 0);
  const [assignedTemplate, setAssignedTemplate] = useState(null);
  const [hydrated, setHydrated] = useState(false);

  const formRef = useRef(form); formRef.current = form;
  const metaRef = useRef(meta); metaRef.current = meta;
  const layoutRef = useRef(layout); layoutRef.current = layout;
  const schemaRef = useRef(schema); schemaRef.current = schema;
  const aiRef = useRef(aiMessages); aiRef.current = aiMessages;

  // ── setters that persist ───────────────────────────────────────────────
  const setForm = useCallback((patch) => {
    const prev = formRef.current;
    const next = typeof patch === 'function' ? patch(prev) : { ...prev, ...patch };
    formRef.current = next;
    setFormState(next);
    update({ certData: next });
  }, [update]);

  const setSchema = useCallback((s) => { setSchemaState(s); update({ testSchema: s }); }, [update]);
  const setAiMessages = useCallback((msgs) => { setAiState(msgs); update({ aiMessages: msgs }); }, [update]);
  const setLayout = useCallback((next) => {
    setLayoutState(next);
    update({ certLayout: next });
    // The gangway layout always uses the 3" Zenner flow meter as instrument #1.
    if (next === 'gangway') setForm(applyGangwayInstrument);
  }, [update, setForm]);

  // ── hydrate when the job (or its data) changes ─────────────────────────
  // Not keyed on meta: it changes on every keystroke. dataSets.length re-runs the
  // auto-fill when a new recording is added.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const m = metaRef.current;
      const sp = spJob || (templateMode ? null : await findCachedJob(m.jobNumber));
      const tpl = templateMode ? null : await findAssignedTemplate(m.jobNumber);
      if (cancelled) return;
      setAssignedTemplate(tpl);
      const hasManualCert = !!m.certData;

      let nextLayout = m.certLayout || DEFAULT_LAYOUT;
      let nextSchema = m.testSchema || null;
      if (tpl && !hasManualCert) {
        if (tpl.certLayout && !m.certLayout) nextLayout = tpl.certLayout;
        if (tpl.testSchema && !m.testSchema) nextSchema = tpl.testSchema;
      }

      let cur = normalizeCertData(m.certData);
      cur = fillCustomerInfo(cur, sp, m);
      if (tpl?.formData) cur = applyTemplate(cur, tpl.formData, { hasManualCert });
      cur = autoFillFromData(cur, dataSets);

      formRef.current = cur;
      setFormState(cur);
      setLayoutState(nextLayout);
      setSchemaState(nextSchema);
      setAiState(m.aiMessages || []);
      setActiveIndex(m.activeCertIndex || 0);
      // A template applied to a fresh job is saved straight away so it "sticks";
      // later opens then take the fill-blanks-only path. Otherwise nothing is
      // written until the first edit (same as v1).
      if (tpl && !hasManualCert) {
        update({ certData: cur, ...(nextLayout !== m.certLayout ? { certLayout: nextLayout } : {}), ...(nextSchema !== m.testSchema ? { testSchema: nextSchema } : {}) });
      }
      setHydrated(true);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, spJob?.QuoteNum, dataSets?.length]);

  // ── multiple certificates ──────────────────────────────────────────────
  const tabs = (meta.certificates?.length ? meta.certificates : [{ name: 'Certificate 1' }]);

  /** certificates[] with the live certificate written into its slot. */
  const materialize = () => {
    const m = metaRef.current;
    const certs = [...(m.certificates?.length ? m.certificates : [])];
    while (certs.length <= activeIndex) certs.push({ name: `Certificate ${certs.length + 1}` });
    certs[activeIndex] = { ...certs[activeIndex], ...slotFrom({ certData: formRef.current, certLayout: layoutRef.current, testSchema: schemaRef.current, aiMessages: aiRef.current }, certs[activeIndex].name) };
    return certs;
  };

  const load = (certs, idx) => {
    const t = certs[idx] || {};
    const cd = normalizeCertData(t.certData);
    const l = t.certLayout || DEFAULT_LAYOUT;
    const s = t.testSchema || null;
    const chat = t.aiMessages || [];
    update({ certificates: certs, activeCertIndex: idx, certData: t.certData ? cd : null, certLayout: l, testSchema: s, aiMessages: chat });
    formRef.current = cd;
    setFormState(cd); setLayoutState(l); setSchemaState(s); setAiState(chat); setActiveIndex(idx);
  };

  const switchTo = (idx) => {
    if (idx === activeIndex) return;
    const certs = materialize();
    if (idx >= certs.length) return;
    load(certs, idx);
  };

  const addCertificate = () => {
    const certs = materialize();
    certs.push({ name: `Certificate ${certs.length + 1}`, certData: null, certLayout: DEFAULT_LAYOUT, testSchema: null, aiMessages: [] });
    const idx = certs.length - 1;
    const fresh = fillCustomerInfo(defaultCertData(), spJob, metaRef.current);
    certs[idx].certData = fresh;
    load(certs, idx);
  };

  // New tab started from an earlier certificate (this job or another one).
  const addCopy = (source, { otherJob = false } = {}) => {
    const certs = materialize();
    let cd = copyCertData(source.certData, { otherJob });
    if (otherJob) cd = fillCustomerInfo(cd, spJob, metaRef.current);
    certs.push({ name: `${source.name || 'Certificate'} (copy)`, certData: cd, certLayout: source.certLayout || DEFAULT_LAYOUT, testSchema: source.testSchema || null, aiMessages: [] });
    load(certs, certs.length - 1);
  };

  /** The current tab as a stored snapshot (for copying it). */
  const snapshot = () => materialize()[activeIndex];

  /** Put the job's certificates back exactly as they were (Undo). */
  const restore = (certs, idx) => load(certs, Math.min(idx, certs.length - 1));

  const renameCertificate = (idx, name) => {
    const certs = materialize();
    if (idx < certs.length) { certs[idx] = { ...certs[idx], name }; update({ certificates: certs }); }
  };

  const deleteCertificate = (idx) => {
    const certs = materialize();
    if (certs.length <= 1 || idx < 0 || idx >= certs.length) return;
    certs.splice(idx, 1);
    let next = activeIndex;
    if (idx === activeIndex) next = Math.max(0, idx - 1);
    else if (idx < activeIndex) next = activeIndex - 1;
    next = Math.min(next, certs.length - 1);
    // load() re-reads the slot even if the index is unchanged.
    load(certs, next);
  };

  const reset = () => {
    const d = defaultCertData();
    setLayoutState(DEFAULT_LAYOUT); setSchemaState(null);
    formRef.current = d; setFormState(d);
    update({ certData: d, certLayout: DEFAULT_LAYOUT, testSchema: null });
  };

  return {
    form, setForm, layout, setLayout, schema, setSchema, aiMessages, setAiMessages,
    tabs, activeIndex, switchTo, addCertificate, addCopy, snapshot, materialize, restore, renameCertificate, deleteCertificate, reset,
    assignedTemplate, hydrated,
  };
}
