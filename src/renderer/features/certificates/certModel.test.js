import { describe, it, expect } from 'vitest';
import {
  normalizeCertData, fillCustomerInfo, autoFillFromData, staticHoldMinutes, mergeAiFormData,
  applyTemplate, splitStandards, joinStandards, resolveContactEmail, certFileBase, testFieldFor, emptyTest,
} from './certModel';

const rows = (peak) => [
  { Tag: 'A', 'Total Load': 0, Value: 0, 'Elapsed (ms)': 0, Timestamp: 1700000000000 },
  { Tag: 'A', 'Total Load': peak, Value: peak, 'Elapsed (ms)': 60000, Timestamp: 1700000060000 },
  { Tag: 'A', 'Total Load': 10, Value: 10, 'Elapsed (ms)': 120000, Timestamp: 1700000120000 },
];

describe('normalizeCertData', () => {
  it('migrates a legacy single instrument and single hook', () => {
    const cd = normalizeCertData({ instrument: 'Load Cell', serialNo: 'S1', equipmentWll: '20 t', hasAuxHook: true, auxHookWll: '5 t', hooks: [] });
    expect(cd.instruments).toEqual([{ instrument: 'Load Cell', capacity: '', serialNo: 'S1', dataLink: '', accuracy: '' }]);
    expect(cd.instrument).toBeUndefined();
    expect(cd.hooks.map(h => [h.name, h.wll])).toEqual([['Main Hook', '20 t'], ['Aux Hook', '5 t']]);
  });
  it('pads tests to 10 and moves legacy force into hookData', () => {
    const cd = normalizeCertData({ tests: [{ measuredForce: 1234, accept: 'NO' }] });
    expect(cd.tests).toHaveLength(10);
    expect(cd.tests[0].hookData[0]).toEqual({ measuredForce: '1234', accept: 'NO' });
  });
  it('does not mutate the saved object', () => {
    const saved = { tests: [{ measuredForce: 5 }] };
    normalizeCertData(saved);
    expect(saved.tests[0].hookData).toBeUndefined();
  });
});

describe('fillCustomerInfo', () => {
  it('fills blanks only, SharePoint first', () => {
    const cd = fillCustomerInfo({ soldTo: '', buyer: 'Kept', projectRef: '', customerPO: '', facilityLocation: '' },
      { QuoteNum: 'HWI-26-001', LeadCompany: 'Acme', CompanyAddress: '1 Main St', PONumber: 'PO9', Customer: 'Bob', Location: 'Yard' },
      { jobNumber: 'IGNORED' });
    expect(cd).toMatchObject({ soldTo: 'Acme\n1 Main St', buyer: 'Kept', projectRef: 'HWI-26-001', customerPO: 'PO9', facilityLocation: 'Yard' });
  });
});

describe('autoFillFromData', () => {
  it('fills the peak into the single hook and uses the static hold for duration', () => {
    const base = normalizeCertData({});
    const ds = { data: rows(5000), markers: [{ phase: 'static', edge: 'start', elapsedMs: 0 }, { phase: 'static', edge: 'end', elapsedMs: 600000 }] };
    const cd = autoFillFromData(base, [ds]);
    expect(cd.tests[0].hookData[0].measuredForce).toBe('5000');
    expect(cd.tests[0].testDuration).toBe('10');
  });
  it('never writes the combined peak into hook 1 when there are several hooks', () => {
    const base = normalizeCertData({ hooks: [{ name: 'Main Hook' }, { name: 'Aux Hook' }] });
    const cd = autoFillFromData(base, [{ data: rows(5000) }]);
    expect(cd.tests[0].hookData[0].measuredForce).toBe('');
  });
  it('raises numTests to the number of data sets and keeps typed values', () => {
    const base = normalizeCertData({});
    base.tests[1] = { ...base.tests[1], testDuration: '15 minutes' };
    const cd = autoFillFromData(base, [{ data: rows(100) }, { data: rows(200) }]);
    expect(cd.numTests).toBe(2);
    expect(cd.tests[1].testDuration).toBe('15 minutes');
  });
  it('spreads data sets across spreader pick points', () => {
    const base = normalizeCertData({ numPickPoints: 2 });
    const cd = autoFillFromData(base, [{ data: rows(100) }, { data: rows(200) }]);
    expect(cd.spreaderTests[0].pickPointData.slice(0, 2).map(p => p.measuredForce)).toEqual(['100', '200']);
  });
});

describe('helpers', () => {
  it('staticHoldMinutes ignores unmatched or other phases', () => {
    expect(staticHoldMinutes([{ phase: 'dynamic', edge: 'start', elapsedMs: 0 }])).toBeNull();
    expect(staticHoldMinutes([{ phase: 'static', edge: 'start', elapsedMs: 0 }, { phase: 'static', edge: 'end', elapsedMs: 300000 }])).toBe(5);
  });
  it('mergeAiFormData skips blanks and keeps photos and signature', () => {
    const cur = { soldTo: 'A', photos: ['p'], customerSignature: 'sig', sectionOrder: ['x'] };
    const m = mergeAiFormData(cur, { soldTo: '', buyer: 'B', photos: [], tests: [] });
    expect(m).toMatchObject({ soldTo: 'A', buyer: 'B', photos: ['p'], customerSignature: 'sig', sectionOrder: ['x'] });
  });
  it('applyTemplate respects manual edits', () => {
    const cur = { soldTo: 'Typed', buyer: '', photos: ['p'] };
    expect(applyTemplate(cur, { soldTo: 'Tpl', buyer: 'TplBuyer' }, { hasManualCert: true })).toMatchObject({ soldTo: 'Typed', buyer: 'TplBuyer', photos: ['p'] });
    expect(applyTemplate(cur, { soldTo: 'Tpl' }, { hasManualCert: false }).soldTo).toBe('Tpl');
  });
  it('standards round-trip', () => {
    const s = splitStandards('ASME B30, API 2C, OSHA 29 CFR 1910.179');
    expect(s).toEqual({ core: ['ASME B30', 'OSHA 29 CFR 1910.179'], other: 'API 2C' });
    expect(joinStandards(['ASME B30'], 'API 2C')).toBe('ASME B30, API 2C');
  });
  it('contact email falls back to any email-looking field', () => {
    expect(resolveContactEmail({ ContactEmail: ' a@b.co ' })).toBe('a@b.co');
    expect(resolveContactEmail({ Other: { Value: 'x@y.com' } })).toBe('x@y.com');
    expect(resolveContactEmail({ Name: 'none' })).toBe('');
  });
  it('file names and layouts', () => {
    expect(certFileBase('HWI-26-001', 'HW-2026-0001')).toBe('Certificate_HWI-26-001');
    expect(certFileBase('', '')).toBe('Certificate');
    expect(testFieldFor('gangway')).toBe('gangwayTests');
    expect(emptyTest('dynamic', { columns: [{ key: 'a', type: 'select', options: ['X'] }], groups: [{ toggleKey: 't', fields: [{ key: 'f' }] }] })).toEqual({ a: 'X', t: false, f: '' });
  });
});

import { certIssues, defaultCertData, copyCertData, localToday } from './certModel';
describe('certIssues', () => {
  const good = () => ({
    ...defaultCertData(), soldTo: 'Crane 1', certNo: 'HW-2026-0100', customerPO: '123', facilityLocation: 'Pittsburgh', projectMgr: 'Reid Scofield',
    instruments: [{ instrument: '50T load link', capacity: '50 Tons', serialNo: 'LL-1053', dataLink: '', accuracy: '' }],
    equipmentSerial: 'X1', equipmentWll: '20 Tons', targetLoad: '25 Tons', referenceStandards: 'ASME B30',
  });
  it('is empty for a complete crane certificate with data', () => {
    expect(certIssues(good(), { meta: { jobNumber: 'HWI-26-483' }, dataSets: [{}], layout: 'crane-hook' })).toEqual([]);
  });
  it('flags a temporary job number, missing PO and load cell serial', () => {
    const f = { ...good(), customerPO: '', instruments: [{ instrument: '50T link', capacity: '', serialNo: '' }] };
    const issues = certIssues(f, { meta: { jobNumber: 'TEMP-261208-1400' }, dataSets: [{}], layout: 'crane-hook' });
    const ids = issues.map(i => i.id);
    expect(ids).toEqual(expect.arrayContaining(['jobNumber', 'customerPO', 'instSerial0', 'instCap0']));
    expect(issues.find(i => i.id === 'instSerial0').severity).toBe('must');
    expect(issues.find(i => i.id === 'customerPO').severity).toBe('should');
  });
  it('notes a job with no recordings', () => {
    expect(certIssues(good(), { meta: {}, dataSets: [], layout: 'crane-hook' }).map(i => i.id)).toContain('data');
  });
});

describe('copyCertData', () => {
  const src = () => {
    const d = defaultCertData();
    d.soldTo = 'Joseph Clark'; d.certNo = 'HW-2026-0007'; d.customerPO = 'PO-1'; d.customerSignature = 'data:x';
    d.photos = [{ src: 'p' }]; d.instruments[0] = { instrument: '10T ram', capacity: '10 Tons', serialNo: 'MRCW3T1', dataLink: '', accuracy: '' };
    d.tests[0].measuredForce = 11000; d.tests[0].hookData[0].measuredForce = '11000';
    return d;
  };
  it('keeps the set-up and clears what belongs to the earlier test', () => {
    const c = copyCertData(src(), { today: '2026-12-08' });
    expect(c.instruments[0].serialNo).toBe('MRCW3T1');
    expect(c.soldTo).toBe('Joseph Clark');
    expect(c).toMatchObject({ certNo: '', testDate: '2026-12-08', customerSignature: null, photos: [] });
    expect(c.tests[0].measuredForce).toBeNull();
    expect(c.tests[0].hookData[0].measuredForce).toBe('');
  });
  it('clears customer details when copying from another job', () => {
    const c = copyCertData(src(), { otherJob: true });
    expect(c.soldTo).toBe('');
    expect(c.customerPO).toBe('');
    expect(c.instruments[0].instrument).toBe('10T ram');
  });
  it('does not change the original', () => {
    const s = src();
    copyCertData(s);
    expect(s.certNo).toBe('HW-2026-0007');
    expect(s.tests[0].measuredForce).toBe(11000);
  });
});

describe('localToday', () => {
  it('uses the local calendar date, not UTC', () => {
    expect(localToday(new Date(2026, 11, 8, 23, 30))).toBe('2026-12-08');
  });
});
