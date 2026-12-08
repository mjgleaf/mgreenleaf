import { describe, it, expect } from 'vitest';
import { makeTempJobNumber, mergeSharePointIntoManual, TEMP_JOB_RE } from './jobs.jsx';

describe('hand-added jobs', () => {
  it('makes a TEMP number from the date and time, avoiding clashes', () => {
    const d = new Date(2026, 11, 8, 9, 5);
    expect(makeTempJobNumber(d)).toBe('TEMP-261208-0905');
    expect(makeTempJobNumber(d, ['TEMP-261208-0905'])).toBe('TEMP-261208-0905-2');
    expect(makeTempJobNumber(d, ['temp-261208-0905', 'TEMP-261208-0905-2'])).toBe('TEMP-261208-0905-3');
  });

  it('recognises temporary numbers only', () => {
    expect(TEMP_JOB_RE.test('TEMP-261208-0905')).toBe(true);
    expect(TEMP_JOB_RE.test('TEMP-261208-0905-2')).toBe(true);
    expect(TEMP_JOB_RE.test('HWI-26-512')).toBe(false);
  });

  it('fills SharePoint details in but keeps what the tech typed when SharePoint is blank', () => {
    const meta = { jobNumber: 'HWI-26-512', customer: 'Acme', leadCompany: 'Acme', poNumber: 'verbal', siteLocation: 'Dock 3',
      jobNotes: 'Not in list', manualEntry: { addedAt: 'x' }, certificates: [{ name: 'Certificate 1' }] };
    const out = mergeSharePointIntoManual(meta, { QuoteNum: 'HWI-26-512', Customer: 'Acme Corp', LeadCompany: '', PONumber: 'PO-77', PODate: '2026-12-01' });
    expect(out.customer).toBe('Acme Corp');
    expect(out.leadCompany).toBe('Acme');        // blank in SharePoint → kept
    expect(out.poNumber).toBe('PO-77');
    expect(out.siteLocation).toBe('Dock 3');
    expect(out.jobNotes).toBe('Not in list');
    expect(out.certificates).toEqual([{ name: 'Certificate 1' }]);
    expect(out.manualEntry.addedAt).toBe('x');
    expect(out.manualEntry.linkedToSharePointAt).toBeTruthy();
  });
});
