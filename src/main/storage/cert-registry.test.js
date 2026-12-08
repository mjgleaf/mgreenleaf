import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const fs = require('fs');
const path = require('path');
const { createCertRegistry } = require('./cert-registry');
const { writeFileAtomic } = require('./atomic');
const { tmpDir } = require('../hardware/test-helpers');

const year = new Date('2026-06-01T12:00:00');

describe('certificate number sequence', () => {
    it('issues HW-YYYY-NNNN numbers in sequence and persists them', () => {
        const file = path.join(tmpDir(), 'cert-registry.json');
        const reg = createCertRegistry(file);
        expect(reg.nextNumber(year)).toBe('HW-2026-0001');
        expect(reg.nextNumber(year)).toBe('HW-2026-0002');
        expect(createCertRegistry(file).nextNumber(year)).toBe('HW-2026-0003');
        expect(JSON.parse(fs.readFileSync(file, 'utf8')).lastNumber).toBe(3);
    });

    it('registers certificates without duplicating a number', () => {
        const reg = createCertRegistry(path.join(tmpDir(), 'cert-registry.json'));
        reg.register({ certNo: 'HW-2026-0001', jobName: 'a', result: 'PASS' });
        reg.register({ certNo: 'HW-2026-0001', jobName: 'b', result: 'PASS' });
        reg.register({ certNo: 'HW-2026-0002', jobName: 'c', result: 'FAIL' });
        expect(reg.list().map(c => [c.certNo, c.jobName])).toEqual([['HW-2026-0001', 'b'], ['HW-2026-0002', 'c']]);
    });

    it('restores a missing registry from .bak instead of reissuing numbers', () => {
        const file = path.join(tmpDir(), 'cert-registry.json');
        fs.writeFileSync(file + '.bak', JSON.stringify({ lastNumber: 41, certs: [] }));
        const reg = createCertRegistry(file);
        expect(reg.nextNumber(year)).toBe('HW-2026-0042');
        expect(fs.existsSync(file)).toBe(true); // re-materialized, not a one-shot restore
    });

    it('quarantines a corrupt registry and restores from .bak', () => {
        const dir = tmpDir();
        const file = path.join(dir, 'cert-registry.json');
        fs.writeFileSync(file, '{"lastNumber": 7, "cer');
        fs.writeFileSync(file + '.bak', JSON.stringify({ lastNumber: 6, certs: [] }));
        const reg = createCertRegistry(file);
        expect(reg.nextNumber(year)).toBe('HW-2026-0007');
        expect(fs.readdirSync(dir).some(f => f.startsWith('cert-registry.json.corrupted.'))).toBe(true);
    });

    it('only starts from 1 when there is no registry and no backup', () => {
        const reg = createCertRegistry(path.join(tmpDir(), 'cert-registry.json'));
        expect(reg.load()).toEqual({ lastNumber: 0, certs: [] });
    });
});

describe('atomic write', () => {
    it('replaces the file and refreshes .bak with the previous version', () => {
        const file = path.join(tmpDir(), 'data.json');
        writeFileAtomic(file, '{"v":1}', { backupIntervalMs: 1 });
        expect(fs.existsSync(file + '.bak')).toBe(false); // nothing to back up yet
        writeFileAtomic(file, '{"v":2}', { backupIntervalMs: 1 });
        expect(fs.readFileSync(file, 'utf8')).toBe('{"v":2}');
        expect(fs.readFileSync(file + '.bak', 'utf8')).toBe('{"v":1}');
        expect(fs.existsSync(file + '.tmp')).toBe(false);
    });
});
