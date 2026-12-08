import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const cal = require('./calibration');
const { makePacket } = require('./test-helpers');

describe('bundled / user calibration merge', () => {
    it('uses a tag from either file when it is only in one', () => {
        const { merged, events } = cal.mergeCalibration({ A: { skipTonnesConversion: true } }, { B: { useFloatLE: true } });
        expect(merged).toEqual({ A: { skipTonnesConversion: true, fromBundled: true }, B: { useFloatLE: true } });
        expect(events).toEqual([]);
    });

    it('bundled entry heals an auto-detected guess (flagged or legacy unflagged)', () => {
        const bundled = { A: { skipTonnesConversion: true }, B: { skipTonnesConversion: true } };
        const user = {
            A: { unitAutoDetected: true, detectedAt: '2026-01-01T00:00:00Z' }, // flagged guess, tonnes
            B: { useFloatLE: false },                                        // legacy guess
        };
        const { merged, events } = cal.mergeCalibration(bundled, user);
        expect(merged.A).toEqual({ skipTonnesConversion: true, fromBundled: true });
        expect(merged.B).toEqual({ skipTonnesConversion: true, fromBundled: true });
        expect(events.map(e => [e.type, e.tag])).toEqual([['bundled-overrides-guess', 'A'], ['bundled-overrides-guess', 'B']]);
    });

    it('does not report an override when the guess already matches the bundled format', () => {
        const { events } = cal.mergeCalibration({ A: { skipTonnesConversion: true } }, { A: { skipTonnesConversion: true, unitAutoDetected: true } });
        expect(events).toEqual([]);
    });

    it('a hand-edited user entry wins over bundled, but the disagreement is reported', () => {
        const { merged, events } = cal.mergeCalibration(
            { A: { skipTonnesConversion: true } },
            { A: { zeroOffset: 12, skipTonnesConversion: false } }
        );
        expect(merged.A).toEqual({ zeroOffset: 12, skipTonnesConversion: false });
        expect(events).toEqual([{ type: 'user-disagrees', tag: 'A', user: { zeroOffset: 12, skipTonnesConversion: false }, bundled: { skipTonnesConversion: true } }]);
    });

    it('saves only user-origin entries back to userData', () => {
        expect(cal.userOnlyEntries({ A: { fromBundled: true }, B: { useFloatLE: true }, C: {} }))
            .toEqual({ B: { useFloatLE: true }, C: {} });
    });
});

describe('unit auto-detection', () => {
    const samples = (vals, opts) => vals.map(v => makePacket('58E3', v, opts));

    it('scores a small tonnes float as BE+tonnes', () => {
        const { bestCombo } = cal.scoreUnitCombos(samples(Array(10).fill(0.5)), [false, true]);
        expect(bestCombo.label).toBe('BE+tonnes');
    });

    it('scores a raw lbs float as raw (tonnes conversion would exceed 1e6)', () => {
        const { bestCombo } = cal.scoreUnitCombos(samples(Array(10).fill(1500)), [false, true]);
        expect(bestCombo.label).toBe('BE+raw');
    });

    it('detects little-endian when the bytes only make sense LE', () => {
        const { bestCombo } = cal.scoreUnitCombos(samples(Array(10).fill(0.5), { le: true }), [false, true]);
        expect(bestCombo.useFloatLE).toBe(true);
        expect(bestCombo.skipTonnesConversion).toBe(false);
    });

    it('endianness consensus comes from known tags; null when none or they disagree', () => {
        expect(cal.getKnownFormatConsensus({}, 'X')).toBeNull();
        expect(cal.getKnownFormatConsensus({ A: { useFloatLE: true }, B: { useFloatLE: true, skipTonnesConversion: true } }, 'X')).toEqual({ useFloatLE: true });
        expect(cal.getKnownFormatConsensus({ A: { useFloatLE: true }, B: {} }, 'X')).toBeNull();
        expect(cal.getKnownFormatConsensus({ A: { useFloatLE: true }, X: {} }, 'X')).toEqual({ useFloatLE: true });
    });

    it('inherits endianness but scores the unit per tag (LL-1053 / 58E3 bug)', () => {
        // Every known tag is a tonnes cell; the new tag sends raw lbs.
        const known = { A: {}, B: {} };
        const r = cal.detectTagFormat(known, '58E3', samples(Array(10).fill(1500)), new Date('2026-01-01T00:00:00Z'));
        expect(r.consensus).toEqual({ useFloatLE: false });
        expect(r.bestCombo.label).toBe('BE+raw');
        expect(r.config).toEqual({ skipTonnesConversion: true, unitAutoDetected: true, detectedAt: '2026-01-01T00:00:00.000Z' });
    });

    it('restricts to the inherited endianness', () => {
        const r = cal.detectTagFormat({ A: { useFloatLE: true } }, 'N', samples(Array(10).fill(0.5), { le: true }));
        expect(r.bestCombo.label).toBe('LE+tonnes');
        expect(r.config).toEqual(expect.objectContaining({ useFloatLE: true, unitAutoDetected: true }));
        expect(r.config.skipTonnesConversion).toBeUndefined();
    });

    it('marks every detection as a guess', () => {
        expect(cal.looksAutoDetected(cal.detectTagFormat({}, 'N', samples(Array(10).fill(0.5))).config)).toBe(true);
    });
});
