import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const fs = require('fs');
const path = require('path');
const recovery = require('./recovery');
const { tmpDir } = require('../hardware/test-helpers');

function setup({ log, autosaveRows } = {}) {
    const dir = tmpDir();
    const logPath = path.join(dir, 'safety-log.jsonl');
    const autosavePath = path.join(dir, 'sessions', '_autosave.json');
    fs.mkdirSync(path.dirname(autosavePath));
    if (log !== undefined) fs.writeFileSync(logPath, log);
    if (autosaveRows) fs.writeFileSync(autosavePath, JSON.stringify({ name: 'x', data: autosaveRows }));
    return { dir, logPath, autosavePath };
}

const line = (o) => JSON.stringify(o) + '\n';

describe('crash recovery', () => {
    it('tolerates a truncated final JSONL line', () => {
        const log = line({ tag: 'A', value: 10, 'Elapsed (ms)': 0 }) + line({ tag: 'B', value: 5, 'Elapsed (ms)': 100 }) + '{"tag":"A","val';
        const { logPath, autosavePath } = setup({ log });
        const rows = recovery.loadRecovery(logPath, autosavePath);
        expect(rows).toHaveLength(2);
    });

    it('normalizes tag → Tag and carries a running Total Load', () => {
        const log = line({ tag: 'A', value: 10 }) + line({ tag: 'B', value: 5 }) + line({ tag: 'A', value: 12 });
        const { logPath, autosavePath } = setup({ log });
        const rows = recovery.loadRecovery(logPath, autosavePath);
        expect(rows.map(r => [r.Tag, r['Total Load']])).toEqual([['A', 10], ['B', 15], ['A', 17]]);
    });

    it('returns the autosave when it holds more of the recording', () => {
        const auto = [{ Tag: 'A', value: 1 }, { Tag: 'A', value: 2 }, { Tag: 'A', value: 3 }];
        const { logPath, autosavePath } = setup({ log: line({ tag: 'A', value: 1 }), autosaveRows: auto });
        expect(recovery.loadRecovery(logPath, autosavePath)).toEqual(auto);
    });

    it('returns the safety log when it holds more of the recording', () => {
        const log = line({ tag: 'A', value: 1 }) + line({ tag: 'A', value: 2 });
        const { logPath, autosavePath } = setup({ log, autosaveRows: [{ Tag: 'A', value: 1 }] });
        expect(recovery.loadRecovery(logPath, autosavePath)).toHaveLength(2);
        expect(recovery.loadRecovery(logPath, autosavePath)[0].Tag).toBe('A');
    });

    it('offers recovery from the log or the autosave, not from an empty log', () => {
        expect(recovery.hasRecovery(...Object.values(setup({ log: '' })).slice(1))).toBe(false);
        const a = setup({ log: line({ tag: 'A', value: 1 }) });
        expect(recovery.hasRecovery(a.logPath, a.autosavePath)).toBe(true);
        const b = setup({ autosaveRows: [{ Tag: 'A' }] });
        expect(recovery.hasRecovery(b.logPath, b.autosavePath)).toBe(true);
    });

    it('clear archives (never deletes) the log; discard also archives the autosave', () => {
        const { dir, logPath, autosavePath } = setup({ log: line({ tag: 'A', value: 1 }), autosaveRows: [{ Tag: 'A' }] });
        recovery.clearRecovery(logPath, autosavePath, { discard: true });
        expect(fs.existsSync(logPath)).toBe(false);
        expect(fs.existsSync(autosavePath)).toBe(false);
        expect(fs.readdirSync(dir).filter(f => /^safety-log-.*\.jsonl\.bak$/.test(f))).toHaveLength(1);
        expect(fs.readdirSync(path.dirname(autosavePath)).filter(f => /^_autosave-.*\.json\.bak$/.test(f))).toHaveLength(1);
    });
});
