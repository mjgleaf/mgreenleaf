// Certificate data model — pure functions, no React.
//
// Ported from v1's CertificateView so the saved `certData` shape is unchanged:
// jobs written by v1.0.x open in 2.0 and vice versa. Every rule here encodes a
// past field fix; the comments say which.
import processChartData from '../../utils/processChartData';
import { deepFillBlanks } from '../../data/templateSchema';

export const DEFAULT_LAYOUT = 'crane-hook';
export const MAIN_SECTIONS = ['header', 'infoGrid', 'testTable', 'footer'];
export const DEFAULT_SECTION_ORDER = ['header', 'infoGrid', 'testTable', 'footer', 'graphs', 'photos'];
export const MAX_PHOTOS = 10;

export const LAYOUTS = [
  { value: 'crane-hook', label: 'Crane hook' },
  { value: 'spreader-beam', label: 'Spreader beam' },
  { value: 'steel-weight', label: 'Steel weight' },
  { value: 'gangway', label: 'Gangway (flow meter)' },
];

export const PROJECT_MANAGERS = ['Michael Greenleaf', 'Joseph Clark', 'Vanoy Harris', 'Eric Wilkerson', 'Reid Scofield', 'Michael Scofield'];
export const CORE_STANDARDS = ['ASME B30', 'OSHA 29 CFR 1910.179'];
export const DURATION_SUGGESTIONS = ['5 minutes', '10 minutes', '15 minutes'];
export const GANGWAY_INSTRUMENT = '3" Zenner Flow Meter';

const fill = (n, make) => Array.from({ length: n }, (_, i) => make(i));
const emptyHookData = () => fill(10, () => ({ measuredForce: '', accept: 'YES' }));
const emptyPickPointData = () => fill(6, () => ({ measuredForce: '', accept: 'YES' }));

export function emptyCraneTest() {
  return { loadType: 'Static', wllPercentage: '100%', measuredForce: null, localTime: null, testDuration: '', accept: 'YES', testResults: 'PASS', hookTested: 'Main Hook', itemDescription: '', hookData: emptyHookData() };
}
export function emptySpreaderTest() {
  return { loadType: 'Static', wllPercentage: '100%', testDuration: '', localTime: null, accept: 'YES', testResults: 'PASS', itemDescription: '', numPickPoints: null, pickPointStart: 0, pickPointData: emptyPickPointData() };
}
export function emptySteelTest() {
  return { loadType: 'Static', equipmentTested: '', swl: '', testLoad: '', localTime: null, testDuration: '', description: '', accept: 'YES', testResults: 'PASS', useLoadCell: false, loadCellSerial: '', loadCellCapacity: '', loadCellReading: '' };
}
export function emptyGangwayTest() {
  return { loadType: 'Static', equipmentTested: '', swl: '', testLoad: '', flowMeterBefore: '', flowMeterAtLoad: '', flowMeterUnits: 'gal', deflectionBefore: '', deflectionAfter: '', deflectionRecovered: '', deflectionUnits: 'in', localTime: null, testDuration: '', description: '', accept: 'YES', testResults: 'PASS' };
}
export function emptyDynamicTest(schema) {
  if (!schema) return { accept: 'YES' };
  const t = {};
  for (const col of schema.columns || []) t[col.key] = col.type === 'select' && col.options?.length ? col.options[0] : '';
  for (const g of schema.groups || []) {
    if (g.toggleKey) t[g.toggleKey] = false;
    for (const f of g.fields || []) t[f.key] = '';
  }
  return t;
}

export function emptyTest(layout, schema) {
  switch (layout) {
    case 'dynamic': return emptyDynamicTest(schema);
    case 'spreader-beam': return emptySpreaderTest();
    case 'steel-weight': return emptySteelTest();
    case 'gangway': return emptyGangwayTest();
    default: return emptyCraneTest();
  }
}

export const testFieldFor = (layout) => (
  layout === 'spreader-beam' ? 'spreaderTests'
    : layout === 'steel-weight' ? 'steelWeightTests'
      : layout === 'gangway' ? 'gangwayTests'
        : layout === 'dynamic' ? 'dynamicTests'
          : 'tests'
);

// Today's date on this computer as YYYY-MM-DD (toISOString is UTC, which is
// already tomorrow on a US evening).
export function localToday(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function defaultCertData() {
  return {
    soldTo: '', facilityLocation: '', customerPO: '', buyer: '', vesselName: '', vesselClass: '',
    projectRef: '', testDate: localToday(), projectMgr: '', certNo: '',
    instruments: [{ instrument: '', capacity: '', serialNo: '', dataLink: '', accuracy: '' }],
    targetLoad: '', equipmentTested: '', equipmentManufacturer: '', equipmentSerial: '', equipmentWll: '',
    hooks: [{ name: 'Main Hook', manufacturer: '', serial: '', wll: '' }],
    procedureSummary: '', referenceStandards: '', numTests: 1, testResults: 'PASS',
    tests: fill(10, emptyCraneTest),
    photos: [], hasAuxHook: false, auxHookWll: '', graphPageBreaks: {},
    sectionOrder: [...DEFAULT_SECTION_ORDER],
    beamLength: '', beamManufacturer: '', beamSerial: '', beamWll: '', numPickPoints: 2,
    pickPoints: fill(6, i => ({ label: `Pick Point ${i + 1}`, position: '', measuredForce: '', accept: 'YES' })),
    spreaderTests: fill(10, emptySpreaderTest),
    steelWeightTests: fill(10, emptySteelTest),
    gangwayTests: fill(10, emptyGangwayTest),
    dynamicTests: [],
    // 2.0: the customer's acknowledgement signature is part of the certificate
    // (v1 kept it in component state, so leaving preview lost it).
    customerSignature: null,
    customerSignedAt: null,
  };
}

/** Saved certData → a complete, migrated form. Never mutates its input. */
export function normalizeCertData(saved) {
  const cur = { ...defaultCertData(), ...(saved || {}) };

  // Older jobs saved fewer than 10 crane test slots.
  if (Array.isArray(cur.tests) && cur.tests.length < 10) {
    cur.tests = [...cur.tests, ...fill(10 - cur.tests.length, emptyCraneTest)];
  }
  // Legacy single instrument → instruments[].
  if (saved && !saved.instruments && (saved.instrument || saved.serialNo)) {
    cur.instruments = [{ instrument: saved.instrument || '', capacity: saved.capacity || '', serialNo: saved.serialNo || '', dataLink: saved.dataLink || '', accuracy: saved.accuracy || '' }];
    delete cur.instrument; delete cur.capacity; delete cur.serialNo; delete cur.dataLink; delete cur.accuracy;
  }
  // Legacy single hook (+ optional aux) → hooks[].
  if (!Array.isArray(cur.hooks) || cur.hooks.length === 0) {
    const main = { name: 'Main Hook', manufacturer: cur.equipmentManufacturer || '', serial: cur.equipmentSerial || '', wll: cur.equipmentWll || '' };
    cur.hooks = cur.hasAuxHook ? [main, { name: 'Aux Hook', manufacturer: '', serial: '', wll: cur.auxHookWll || '' }] : [main];
  }
  // Legacy crane tests kept the force on the test; it now lives per hook.
  cur.tests = (cur.tests || []).map(t => {
    if (t.hookData) return t;
    const hookData = emptyHookData();
    if (t.measuredForce) hookData[0] = { measuredForce: String(t.measuredForce), accept: t.accept || 'YES' };
    return { ...t, hookData };
  });
  if (!cur.graphPageBreaks || typeof cur.graphPageBreaks !== 'object') cur.graphPageBreaks = {};
  if (!Array.isArray(cur.sectionOrder) || !cur.sectionOrder.length) cur.sectionOrder = [...DEFAULT_SECTION_ORDER];
  return cur;
}

/** Fill blank customer fields from the SharePoint row and the job's own metadata. */
export function fillCustomerInfo(cur, spJob, jobMeta) {
  const next = { ...cur };
  if (spJob) {
    if (!next.projectRef) next.projectRef = spJob.QuoteNum || '';
    if (!next.soldTo) {
      const company = spJob.LeadCompany || spJob.Customer || '';
      const addr = spJob.CompanyAddress || '';
      next.soldTo = addr ? `${company}\n${addr}` : company;
    }
    if (!next.customerPO) next.customerPO = spJob.PONumber || '';
    if (!next.buyer) next.buyer = spJob.Customer || spJob.LeadName || '';
    if (!next.facilityLocation) next.facilityLocation = spJob.ShipToAddress || spJob.Location || spJob.JobLocation || spJob.ShippingAddress || '';
  }
  if (jobMeta) {
    if (!next.projectRef) next.projectRef = jobMeta.jobNumber || '';
    if (!next.soldTo) next.soldTo = jobMeta.leadCompany || jobMeta.customer || '';
    if (!next.customerPO) next.customerPO = jobMeta.poNumber || '';
    if (!next.buyer) next.buyer = jobMeta.customer || '';
  }
  return next;
}

/**
 * Apply a PM-prepared template.
 *  • Fresh job  → the template wins for fields it sets; customer info fills its gaps.
 *  • Edited job → blank fields only, so a tech's manual edits are never overwritten.
 * Photos, page breaks and section order always stay the job's own.
 */
export function applyTemplate(cur, tplForm, { hasManualCert }) {
  if (!tplForm) return cur;
  const keep = { photos: cur.photos || [], graphPageBreaks: cur.graphPageBreaks || {}, sectionOrder: cur.sectionOrder };
  const merged = hasManualCert ? deepFillBlanks(cur, tplForm) : deepFillBlanks(tplForm, cur);
  return { ...merged, ...keep };
}

/** Duration (minutes) of the first complete static-hold marker pair, or null. */
export function staticHoldMinutes(markers) {
  if (!Array.isArray(markers)) return null;
  let start = null;
  for (const m of markers) {
    if (m.phase !== 'static') continue;
    if (m.edge === 'start') start = m;
    else if (m.edge === 'end' && start) {
      const mins = (m.elapsedMs - start.elapsedMs) / 60000;
      return mins > 0 ? mins : null;
    }
  }
  return null;
}

const serialsOf = (cur) => (cur.instruments || []).map(i => i.serialNo).filter(Boolean).flatMap(s => s.split(/[, \s]+/));

/**
 * Fill test records from each data set's peak — only fields that are still blank.
 * Crane: one data set per test. Spreader: data sets spread across pick points.
 */
export function autoFillFromData(cur, dataSets) {
  if (!dataSets?.length) return cur;
  const serials = serialsOf(cur);
  const next = { ...cur };
  const tests = [...next.tests];

  dataSets.forEach((ds, idx) => {
    if (!ds?.data?.length || idx >= tests.length) return;
    const stats = processChartData(ds.data, serials);
    if (!stats) return;
    let t = { ...tests[idx] };
    if (t.measuredForce === null || t.measuredForce === undefined) t.measuredForce = stats.maxWeight.toFixed(0);
    // maxWeight is the COMBINED peak. With one hook that is the hook's force; with
    // several, writing it into Hook 1 would certify one hook held the whole load.
    if ((next.hooks || []).length <= 1 && t.hookData && !t.hookData[0]?.measuredForce) {
      const hd = [...t.hookData];
      hd[0] = { ...hd[0], measuredForce: stats.maxWeight.toFixed(0) };
      t.hookData = hd;
    }
    if (t.localTime === null || t.localTime === undefined) t.localTime = stats.peakTime;
    if (t.testDuration === null || t.testDuration === undefined || t.testDuration === '') {
      const hold = staticHoldMinutes(ds.markers);
      t.testDuration = hold !== null ? hold.toFixed(0) : stats.totalTime.toFixed(0);
    }
    tests[idx] = t;
  });
  next.tests = tests;
  if (dataSets.length > parseInt(next.numTests, 10)) next.numTests = dataSets.length;
  // equipmentWll is deliberately NOT filled from the peak: a proof test runs at
  // 100–125 % of WLL, so the peak is never the rated capacity.

  if (next.spreaderTests) {
    const sb = [...next.spreaderTests];
    const globalPP = parseInt(next.numPickPoints, 10) || 2;
    const active = parseInt(next.numTests, 10) || 1;
    let d = 0;
    for (let ti = 0; ti < active && ti < sb.length && d < dataSets.length; ti++) {
      const count = sb[ti].numPickPoints ?? globalPP;
      const pp = [...sb[ti].pickPointData];
      let first = null, firstMarkers = null;
      for (let p = 0; p < count && d < dataSets.length; p++, d++) {
        const ds = dataSets[d];
        if (!ds?.data?.length) continue;
        const stats = processChartData(ds.data, serials);
        if (!stats) continue;
        if (!pp[p]?.measuredForce) pp[p] = { ...pp[p], measuredForce: stats.maxWeight.toFixed(0) };
        if (!first) { first = stats; firstMarkers = ds.markers; }
      }
      let t = { ...sb[ti], pickPointData: pp };
      if (first) {
        if (t.localTime === null || t.localTime === undefined) t.localTime = first.peakTime;
        if (!t.testDuration) {
          const hold = staticHoldMinutes(firstMarkers);
          t.testDuration = hold !== null ? hold.toFixed(0) : first.totalTime.toFixed(0);
        }
      }
      sb[ti] = t;
    }
    next.spreaderTests = sb;
  }
  return next;
}

/** Merge an AI result's formData: ignore blanks, keep the job's photos/layout extras. */
export function mergeAiFormData(cur, aiForm) {
  const merged = { ...cur };
  for (const [k, v] of Object.entries(aiForm || {})) {
    if (v === undefined || v === null) continue;
    if (typeof v === 'string' && v.trim() === '') continue;
    if (Array.isArray(v) && v.length === 0) continue;
    merged[k] = v;
  }
  merged.photos = cur.photos || [];
  merged.graphPageBreaks = cur.graphPageBreaks || {};
  merged.sectionOrder = cur.sectionOrder;
  merged.customerSignature = cur.customerSignature ?? null;
  merged.customerSignedAt = cur.customerSignedAt ?? null;
  return merged;
}

/** Applying the gangway layout locks instrument #1 to the Zenner flow meter. */
export function applyGangwayInstrument(cur) {
  const first = cur.instruments?.[0] || {};
  return { ...cur, instruments: [{ instrument: GANGWAY_INSTRUMENT, capacity: first.capacity || '3"', serialNo: first.serialNo || '', dataLink: first.dataLink || 'Analog', accuracy: first.accuracy || '' }] };
}

export const hasEnteredData = (cd) => !!cd && !!((cd.soldTo || '').trim() || (cd.buyer || '').trim() || (cd.certNo || '').trim() || (cd.procedureSummary || '').trim());

/** Standards string ↔ checkboxes + free text. */
export function splitStandards(str) {
  const all = (str || '').split(',').map(s => s.trim()).filter(Boolean);
  return { core: all.filter(s => CORE_STANDARDS.includes(s)), other: all.filter(s => !CORE_STANDARDS.includes(s)).join(', ') };
}
export const joinStandards = (core, other) => [...core, other].filter(s => s && s.trim()).join(', ');

/** Customer contact email: the mapped field, else any email-looking value on the row. */
export function resolveContactEmail(spJob) {
  if (!spJob) return '';
  if (spJob.ContactEmail && String(spJob.ContactEmail).trim()) return String(spJob.ContactEmail).trim();
  const re = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  for (const v of Object.values(spJob)) {
    const c = v && typeof v === 'object' && v.Value ? v.Value : v;
    if (typeof c === 'string' && re.test(c.trim())) return c.trim();
  }
  return '';
}

/** "Certificate_<job>" — the saved PDF and the e-mailed attachment name. */
export function certFileBase(jobNumber, certNo) {
  const id = jobNumber || certNo;
  return id ? `Certificate_${id}` : 'Certificate';
}

/** Detect a data set's source time unit from its headers (matches Review). */
export function inputTimeUnitOf(ds) {
  if (ds.inputTimeUnit) return ds.inputTimeUnit;
  if (!ds.data?.length) return 'sec';
  const headers = Object.keys(ds.data[0]);
  const h = headers.find(x => /elapsed|second/i.test(x)) || headers.find(x => /time|stamp/i.test(x)) || '';
  if (/ms|millisecond/i.test(h)) return 'ms';
  if (/min/i.test(h)) return 'min';
  if (/hour|hr/i.test(h)) return 'hrs';
  return 'sec';
}

/** Per-data-set chart stats for the certificate graphs, in the display units. */
export function certChartStats(dataSets, instruments, displayUnit, xUnit) {
  const serials = (instruments || []).map(i => i.serialNo).filter(Boolean).flatMap(s => s.split(/[, \s]+/));
  return (dataSets || []).map(ds =>
    processChartData(ds.data, serials, displayUnit, xUnit === 'hour' ? 'hrs' : 'min', inputTimeUnitOf(ds), xUnit, ds.chartMode || 'perCell'));
}

/** Layout metrics sent to the AI page-2 optimiser. */
export function layoutMetrics(stats, dataSets, form, layout) {
  return {
    chartCount: stats.length,
    photoCount: (form.photos || []).length,
    chartDataPoints: stats.map(s => s?.chartData?.labels?.length || 0),
    chartNames: (dataSets || []).map(d => d?.name || ''),
    hasPhotos: (form.photos || []).length > 0,
    numTests: parseInt(form.numTests, 10) || 0,
    certLayout: layout,
  };
}

/** Downscale a data-URL photo (max 1024 px, JPEG 0.7) — field photos are huge. */
export function compressImage(src, maxW = 1024, maxH = 1024, quality = 0.7) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      let { width: w, height: h } = img;
      if (w > h) { if (w > maxW) { h *= maxW / w; w = maxW; } }
      else if (h > maxH) { w *= maxH / h; h = maxH; }
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      c.getContext('2d').drawImage(img, 0, 0, w, h);
      resolve(c.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => resolve(src);
    img.src = src;
  });
}

/** Snapshot of one certificate slot as stored in metadata.certificates[]. */
export const slotFrom = (meta, name) => ({
  name,
  certData: meta.certData || null,
  certLayout: meta.certLayout || DEFAULT_LAYOUT,
  testSchema: meta.testSchema || null,
  aiMessages: meta.aiMessages || [],
});

// ── "What's missing" before the certificate leaves the building ───────────
// Returns [{ id, label, severity: 'must'|'should' }]. 'must' = the certificate
// is not valid without it; 'should' = usually wanted (can still be sent).
const blank = (v) => v === undefined || v === null || String(v).trim() === '';
export function certIssues(form, { meta = {}, dataSets = [], layout } = {}) {
  const out = [];
  const add = (id, label, severity = 'should') => out.push({ id, label, severity });
  const jobNumber = meta.jobNumber || '';
  if (/^TEMP-/i.test(jobNumber)) add('jobNumber', `The job still has a temporary number (${jobNumber}). Set the real HWI number on the Jobs screen.`, 'must');
  if (blank(form.soldTo)) add('soldTo', 'Customer (Sold to)', 'must');
  if (blank(form.certNo)) add('certNo', 'Certificate number', 'must');
  if (blank(form.testDate)) add('testDate', 'Test date', 'must');
  if (blank(form.customerPO)) add('customerPO', 'Customer P.O.');
  if (blank(form.facilityLocation)) add('facilityLocation', 'Test facility & location');
  if (blank(form.projectMgr)) add('projectMgr', 'Project manager');
  const insts = (form.instruments || []).filter(i => !blank(i.instrument) || !blank(i.serialNo));
  if (!insts.length) add('instrument', 'Test instrument / load cell', 'must');
  insts.forEach((inst, i) => {
    const which = insts.length > 1 ? ` #${i + 1}` : '';
    if (blank(inst.serialNo)) add(`instSerial${i}`, `Instrument${which} serial number`, 'must');
    if (blank(inst.capacity)) add(`instCap${i}`, `Instrument${which} capacity`);
  });
  if (layout === 'crane-hook') {
    if (blank(form.equipmentSerial)) add('equipmentSerial', 'Crane serial number');
    if (blank(form.equipmentWll)) add('equipmentWll', 'Crane WLL');
    if (blank(form.targetLoad)) add('targetLoad', 'Target test load');
  }
  if (layout === 'spreader-beam') {
    if (blank(form.beamSerial)) add('beamSerial', 'Beam serial number');
    if (blank(form.beamWll)) add('beamWll', 'Beam WLL');
  }
  if (blank(form.referenceStandards)) add('referenceStandards', 'Reference standards');
  if (layout !== 'steel-weight' && !dataSets.length) add('data', 'No recordings on this job, so the certificate has no graphs.');
  return out;
}

// ── Start a certificate from an earlier one ───────────────────────────────
// Keeps the equipment, instruments, procedure, standards and test set-up.
// Clears what belongs to the earlier test: certificate number, date,
// signature, photos and every measured reading. From another job, the
// customer details are cleared too (the new job's details fill them in).
export function copyCertData(src, { otherJob = false, today = localToday() } = {}) {
  const c = normalizeCertData(JSON.parse(JSON.stringify(src || {})));
  Object.assign(c, { certNo: '', testDate: today, customerSignature: null, customerSignedAt: null, photos: [], graphPageBreaks: {} });
  c.tests = (c.tests || []).map(t => ({ ...t, measuredForce: null, localTime: null,
    hookData: (t.hookData || []).map(h => ({ ...h, measuredForce: '' })) }));
  c.spreaderTests = (c.spreaderTests || []).map(t => ({ ...t, localTime: null,
    pickPointData: (t.pickPointData || []).map(p => ({ ...p, measuredForce: '' })) }));
  c.pickPoints = (c.pickPoints || []).map(p => ({ ...p, measuredForce: '' }));
  c.steelWeightTests = (c.steelWeightTests || []).map(t => ({ ...t, localTime: null, loadCellReading: '' }));
  c.gangwayTests = (c.gangwayTests || []).map(t => ({ ...t, localTime: null, flowMeterBefore: '', flowMeterAtLoad: '', deflectionBefore: '', deflectionAfter: '', deflectionRecovered: '' }));
  if (otherJob) Object.assign(c, { soldTo: '', facilityLocation: '', customerPO: '', buyer: '', projectRef: '', vesselName: '', vesselClass: '' });
  return c;
}
