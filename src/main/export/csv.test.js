import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { buildCsv } = require('./csv');

describe('CSV export', () => {
    it('pivots live multi-tag rows to one row per timestamp with carry-forward', () => {
        const rows = [
            { Tag: 'B', value: 2, 'Elapsed (ms)': 0, 'Total Load': 2 },
            { Tag: 'A', value: 1, 'Elapsed (ms)': 0, 'Total Load': 3 },
            { Tag: 'A', value: 1.5, 'Elapsed (ms)': 1000, 'Total Load': 3.5 },
            { Tag: 'B', value: 4, 'Elapsed (ms)': 2500 },
        ];
        expect(buildCsv(rows).split('\n')).toEqual([
            'Elapsed (ms),Elapsed (sec),Cell A (lbs),Cell B (lbs),Total Load (lbs)',
            '0,0.00,1.00,2.00,3.00',     // latest Total Load at this timestamp wins
            '1000,1.00,1.50,2.00,3.50',  // B carried forward
            '2500,2.50,1.50,4.00,',      // A carried forward; no total → blank
        ]);
    });

    it('sorts timestamps numerically and leaves a cell blank before its first sample', () => {
        const rows = [
            { Tag: 'A', value: 1, 'Elapsed (ms)': 10000, 'Total Load': 1 },
            { Tag: 'B', value: 2, 'Elapsed (ms)': 900, 'Total Load': 2 },
        ];
        expect(buildCsv(rows).split('\n').slice(1)).toEqual([
            '900,0.90,,2.00,2.00',
            '10000,10.00,1.00,2.00,1.00',
        ]);
    });

    it('exports other data generically with CSV quoting', () => {
        const rows = [{ name: 'a,b', note: 'say "hi"', n: 1, empty: null }, { name: 'x\ny', note: 'ok', n: 2 }];
        expect(buildCsv(rows)).toBe('name,note,n,empty\n"a,b","say ""hi""",1,\n"x\ny",ok,2,');
    });
});
