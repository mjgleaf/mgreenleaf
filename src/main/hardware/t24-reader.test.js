import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const fs = require('fs');
const path = require('path');
const T24Reader = require('./t24-reader');
const { tmpDir, makePacket } = require('./test-helpers');

const T2L = 2204.62262;

function fakeWindow() {
    const sent = [];
    return {
        sent,
        isDestroyed: () => false,
        webContents: { send: (channel, payload) => sent.push({ channel, payload }) },
    };
}

function makeReader(userCalibration = {}) {
    const dir = tmpDir();
    const empty = tmpDir(); // no bundled calibration anywhere
    fs.writeFileSync(path.join(dir, 'calibration.json'), JSON.stringify(userCalibration));
    const win = fakeWindow();
    const reader = new T24Reader({
        userDataPath: dir, projectRoot: empty, cwd: empty, autosavePath: path.join(dir, '_autosave.json'),
        getWindow: () => win,
    });
    const live = () => win.sent.filter(s => s.channel === 'live-data-packet').map(s => s.payload);
    return { reader, win, live, dir };
}

describe('T24Reader value pipeline', () => {
    let r;
    beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-01-01T00:00:00Z')); });
    afterEach(() => { r?.reader.dispose(); vi.useRealTimers(); });

    it('converts tonnes→lbs then applies zeroOffset then calibration scaleFactor', () => {
        r = makeReader({ AAAA: { zeroOffset: 4.62262, scaleFactor: 0.5 } });
        r.reader.parsePacket(makePacket('AAAA', 1));
        expect(r.live()[0].value).toBeCloseTo((T2L - 4.62262) * 0.5, 2);
    });

    it('averages the last 10 samples', () => {
        r = makeReader({ AAAA: { skipTonnesConversion: true } });
        for (let i = 1; i <= 12; i++) r.reader.parsePacket(makePacket('AAAA', i * 10));
        const values = r.live().map(p => p.value);
        expect(values[0]).toBeCloseTo(10);
        expect(values[1]).toBeCloseTo(15);
        // samples 3..12 → 30..120 → mean 75
        expect(values[11]).toBeCloseTo(75);
    });

    it('drops garbage before it reaches the smoothing buffer', () => {
        r = makeReader({ AAAA: { skipTonnesConversion: true } });
        r.reader.parsePacket(makePacket('AAAA', 100));
        r.reader.parsePacket(makePacket('AAAA', 5e6));
        r.reader.parsePacket(makePacket('AAAA', NaN));
        r.reader.parsePacket(makePacket('AAAA', 200));
        expect(r.live().map(p => p.value)).toEqual([100, 150]);
    });

    it('tare subtracts the smoothed value, then the user scale factor applies', () => {
        r = makeReader({ AAAA: { skipTonnesConversion: true } });
        r.reader.loadScaleFactors({ AAAA: 2 });
        expect(r.reader.tare('AAAA')).toBe(false); // no reading yet → fail loudly
        r.reader.parsePacket(makePacket('AAAA', 100));
        expect(r.live()[0]).toMatchObject({ value: 200, tareOffset: 0 });
        expect(r.reader.tare('AAAA')).toBe(true);
        r.reader.parsePacket(makePacket('AAAA', 100));
        expect(r.live()[1]).toMatchObject({ value: 0, tareOffset: 100 });
        r.reader.parsePacket(makePacket('AAAA', 400)); // avg(100,100,400)=200 → (200-100)*2
        expect(r.live()[2].value).toBeCloseTo(200);
        r.reader.clearTare('AAAA');
        r.reader.parsePacket(makePacket('AAAA', 200)); // avg 200 → 200*2
        expect(r.live()[3]).toMatchObject({ value: 400, tareOffset: 0 });
    });

    it('ignores the user scale factor when calibration has a scaleFactor', () => {
        r = makeReader({ AAAA: { skipTonnesConversion: true, scaleFactor: 3 } });
        r.reader.loadScaleFactors({ AAAA: 10 });
        r.reader.parsePacket(makePacket('AAAA', 100));
        expect(r.live()[0].value).toBeCloseTo(300);
    });

    it('resets the smoothing buffer after a >3 s per-tag gap', () => {
        r = makeReader({ AAAA: { skipTonnesConversion: true } });
        r.reader.parsePacket(makePacket('AAAA', 100));
        vi.advanceTimersByTime(4000); // event loop healthy (tick timer runs)
        r.reader.parsePacket(makePacket('AAAA', 300));
        expect(r.live()[1].value).toBeCloseTo(300);
    });

    it('keeps the smoothing buffer when the gap came from a main-process stall', () => {
        r = makeReader({ AAAA: { skipTonnesConversion: true } });
        r.reader.parsePacket(makePacket('AAAA', 100));
        vi.setSystemTime(Date.now() + 4000); // clock moved but no timers ran = stalled loop
        r.reader.parsePacket(makePacket('AAAA', 300));
        expect(r.live()[1].value).toBeCloseTo(200);
    });

    it('holds back an unknown tag until 10 samples, then auto-detects, saves and notifies', () => {
        r = makeReader({});
        for (let i = 0; i < 9; i++) r.reader.parsePacket(makePacket('BEEF', 0.5));
        expect(r.live()).toEqual([]);
        r.reader.parsePacket(makePacket('BEEF', 0.5));
        expect(r.live()).toHaveLength(1);
        expect(r.live()[0].value).toBeCloseTo(0.5 * T2L, 2);
        expect(r.reader.calibrationConfig.BEEF).toMatchObject({ unitAutoDetected: true });
        const saved = JSON.parse(fs.readFileSync(path.join(r.dir, 'calibration.json'), 'utf8'));
        expect(saved.BEEF).toMatchObject({ unitAutoDetected: true });
        expect(r.reader.unitNotices).toEqual([{ tag: 'BEEF', label: 'BE+tonnes', unit: 'tonnes → lbs' }]);
        expect(r.win.sent.some(s => s.channel === 'unit-autodetected')).toBe(true);
    });

    it('synthetic heartbeats use the same tare/scale tail and are flagged', () => {
        r = makeReader({ AAAA: { skipTonnesConversion: true } });
        r.reader.loadScaleFactors({ AAAA: 2 });
        r.reader.parsePacket(makePacket('AAAA', 100));
        r.reader.tare('AAAA');
        r.reader.tares.set('AAAA', 40);
        expect(r.reader.buildHeartbeat('AAAA', 123)).toEqual({ tag: 'AAAA', value: 120, tareOffset: 40, timestamp: 123, synthetic: true });
    });

    it('appends logged packets to the safety log with Elapsed (ms)', () => {
        r = makeReader({ AAAA: { skipTonnesConversion: true } });
        r.reader.startSafetyLog(0, false);
        r.reader.parsePacket(makePacket('AAAA', 100));
        vi.advanceTimersByTime(500);
        r.reader.parsePacket(makePacket('AAAA', 100));
        r.reader.stopSafetyLog();
        const lines = fs.readFileSync(r.reader.logFilePath, 'utf8').trim().split('\n').map(JSON.parse);
        expect(lines.map(l => l['Elapsed (ms)'])).toEqual([0, 500]);
        expect(lines[0]).toMatchObject({ tag: 'AAAA', value: 100 });
    });
});
