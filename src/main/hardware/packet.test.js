import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const packet = require('./packet');
const { makePacket } = require('./test-helpers');

const T2L = 2204.62262;

describe('packet parsing', () => {
    it('accepts only Data Provider packets of at least 12 bytes', () => {
        expect(packet.isDataPacket(makePacket('58E3', 1))).toBe(true);
        const wrongReport = makePacket('58E3', 1); wrongReport[0] = 0x05;
        expect(packet.isDataPacket(wrongReport)).toBe(false);
        expect(packet.isDataPacket(Buffer.alloc(11, 0x0B))).toBe(false);
        expect(packet.isDataPacket(makePacket('58E3', 1, { length: 12 }))).toBe(true);
    });

    it('reads the tag as 4-char upper-case hex from bytes 4-5', () => {
        expect(packet.readTagHex(makePacket('58e3', 0))).toBe('58E3');
        expect(packet.readTagHex(makePacket('000b', 0))).toBe('000B');
    });

    it('reads the float big-endian by default and little-endian when configured', () => {
        expect(packet.calibratedValue(makePacket('0001', 1.5), { skipTonnesConversion: true })).toBeCloseTo(1.5);
        expect(packet.calibratedValue(makePacket('0001', 1.5, { le: true }), { skipTonnesConversion: true, useFloatLE: true })).toBeCloseTo(1.5);
        // LE bytes read as BE are garbage, not 1.5
        expect(packet.calibratedValue(makePacket('0001', 1.5, { le: true }), { skipTonnesConversion: true })).not.toBeCloseTo(1.5);
    });

    it('converts tonnes to lbs unless skipTonnesConversion', () => {
        expect(packet.calibratedValue(makePacket('0001', 2), {})).toBeCloseTo(2 * T2L, 2);
        expect(packet.calibratedValue(makePacket('0001', 2), undefined)).toBeCloseTo(2 * T2L, 2);
        expect(packet.calibratedValue(makePacket('0001', 2000), { skipTonnesConversion: true })).toBeCloseTo(2000, 3);
    });

    it('subtracts zeroOffset BEFORE multiplying by scaleFactor', () => {
        const v = packet.calibratedValue(makePacket('0001', 1000), { skipTonnesConversion: true, zeroOffset: 100, scaleFactor: 2 });
        expect(v).toBeCloseTo((1000 - 100) * 2, 3); // not 1000*2-100
        const t = packet.calibratedValue(makePacket('0001', 1), { zeroOffset: 4.62262, scaleFactor: 0.5 });
        expect(t).toBeCloseTo((T2L - 4.62262) * 0.5, 2);
    });

    it('rejects non-finite and >1e6 values', () => {
        expect(packet.isSaneValue(999999)).toBe(true);
        expect(packet.isSaneValue(-1000000)).toBe(true);
        expect(packet.isSaneValue(1000001)).toBe(false);
        expect(packet.isSaneValue(NaN)).toBe(false);
        expect(packet.isSaneValue(Infinity)).toBe(false);
    });

    it('builds 65-byte control and poll packets', () => {
        const c = packet.buildControlPacket(0x02, 7);
        expect(c.length).toBe(65);
        expect([...c.subarray(0, 5)]).toEqual([0x05, 0x02, 0xFF, 0xFF, 7]);
        const p = packet.buildPollPacket('58E3');
        expect(p.length).toBe(65);
        expect([...p.subarray(0, 4)]).toEqual([0x01, 0x03, 0x58, 0xE3]);
    });
});
