// Calibration rules for T24 tags. Pure functions so the merge and auto-detect
// rules (hard-won from field bugs) are unit-tested. T24Reader does the file I/O,
// logging and operator notices.
const path = require('path');
const fs = require('fs');
const { MAX_REASONABLE_VALUE, WEIGHT_CONVERSION, WEIGHT_VALUE_OFFSET } = require('../config/hardware');

// Keys auto-detect writes. An entry with nothing else is a GUESS (legacy guesses
// predate the unitAutoDetected flag).
const GUESS_KEYS = ['skipTonnesConversion', 'useFloatLE', 'unitAutoDetected', 'detectedAt'];

function looksAutoDetected(cfg) {
    return !!cfg && typeof cfg === 'object' && Object.keys(cfg).every(k => GUESS_KEYS.includes(k));
}

// Bundled calibration (shipped with the app) is the curated base. Search order:
// <resources>/calibration.json (installed), <projectRoot>/config/calibration.json (dev),
// <cwd>/config/calibration.json.
function resolveBundledCalibrationPath({ resourcesPath, projectRoot, cwd }) {
    const resPath = resourcesPath ? path.join(resourcesPath, 'calibration.json') : null;
    const devPath = path.join(projectRoot, 'config/calibration.json');
    if (resPath && fs.existsSync(resPath)) return resPath;
    if (fs.existsSync(devPath)) return devPath;
    const fallbackPath = path.join(cwd, 'config/calibration.json');
    if (fs.existsSync(fallbackPath)) return fallbackPath;
    return null;
}

// Merge per tag. Old behavior loaded ONLY userData when it existed, so
// calibration fixes shipped in a release never reached field machines
// (auto-detect creates userData on the first unknown tag). Rules:
//  - tag only in one file → use it
//  - tag in both, user entry was AUTO-DETECTED (a guess) → the curated
//    bundled entry wins and heals the guess. Legacy guesses predate the
//    unitAutoDetected flag, but auto-detect only ever wrote the unit/
//    endian keys — an entry with nothing else is treated as a guess.
//  - tag in both, user entry is hand-edited (has zeroOffset/scaleFactor
//    or other keys) → user wins, but log the disagreement loudly
// Entries taken from the bundled file are marked fromBundled so
// saveCalibration() can keep them OUT of userData — otherwise one
// auto-detect save would freeze today's bundled values into userData
// and future shipped calibration fixes would never apply again.
//
// Returns { merged, events } where events (in tag order) are
//   { type: 'bundled-overrides-guess', tag, bundled, guess }   (format differed)
//   { type: 'user-disagrees', tag, user, bundled }
function mergeCalibration(bundled, userCfg) {
    bundled = bundled || {};
    userCfg = userCfg || {};
    const merged = {};
    const events = [];
    for (const [tag, cfg] of Object.entries(bundled)) {
        merged[tag] = { ...cfg, fromBundled: true };
    }
    for (const [tag, cfg] of Object.entries(userCfg)) {
        const differs = tag in bundled && (JSON.stringify({ s: !!cfg?.skipTonnesConversion, e: !!cfg?.useFloatLE })
            !== JSON.stringify({ s: !!bundled[tag].skipTonnesConversion, e: !!bundled[tag].useFloatLE }));
        if (!(tag in bundled)) {
            merged[tag] = cfg;
        } else if (looksAutoDetected(cfg)) {
            if (differs) events.push({ type: 'bundled-overrides-guess', tag, bundled: bundled[tag], guess: cfg });
        } else {
            merged[tag] = cfg;
            if (differs) events.push({ type: 'user-disagrees', tag, user: cfg, bundled: bundled[tag] });
        }
    }
    return { merged, events };
}

// Only USER-origin entries are saved to userData — bundled entries stay in the
// shipped file so installer updates to them keep taking effect on this machine.
function userOnlyEntries(calibrationConfig) {
    return Object.fromEntries(
        Object.entries(calibrationConfig).filter(([, cfg]) => !(cfg && cfg.fromBundled))
    );
}

// Returns the float endianness ({useFloatLE}) shared by all already-known
// tags, or null if there are none or they disagree. New tags inherit this so
// they match the dongle's actual byte order instead of independently guessing
// (which can pick the wrong endianness). The unit (skipTonnesConversion) is
// deliberately NOT part of the consensus -- it varies per transmitter module.
function getKnownFormatConsensus(calibrationConfig, excludeTag) {
    const formats = [];
    for (const [tag, cfg] of Object.entries(calibrationConfig)) {
        if (tag === excludeTag || !cfg || typeof cfg !== 'object') continue;
        formats.push({ useFloatLE: !!cfg.useFloatLE });
    }
    if (formats.length === 0) return null;
    const first = formats[0];
    const allAgree = formats.every(f => f.useFloatLE === first.useFloatLE);
    if (!allAgree) return null;
    return { useFloatLE: first.useFloatLE };
}

// Score every candidate (endianness × unit) and pick the one whose values are
// most reasonable for a load cell reading in lbs. `samples` are raw packet
// Buffers for ONE tag. Returns { bestCombo, bestScore }.
function scoreUnitCombos(samples, endianOptions) {
    const combos = [];
    for (const useFloatLE of endianOptions) {
        const endianLabel = useFloatLE ? 'LE' : 'BE';
        combos.push({ useFloatLE, skipTonnesConversion: false, label: `${endianLabel}+tonnes` });
        combos.push({ useFloatLE, skipTonnesConversion: true, label: `${endianLabel}+raw` });
    }

    let bestCombo = combos[0];
    let bestScore = Infinity;

    for (const combo of combos) {
        const values = samples.map(buf => {
            const raw = combo.useFloatLE
                ? buf.readFloatLE(WEIGHT_VALUE_OFFSET)
                : buf.readFloatBE(WEIGHT_VALUE_OFFSET);
            return combo.skipTonnesConversion ? raw : raw * WEIGHT_CONVERSION.TONNES_TO_LBS;
        });

        // Filter out non-finite values
        const finite = values.filter(v => isFinite(v));
        if (finite.length < samples.length * 0.8) continue; // Too many garbage values

        const mean = finite.reduce((a, b) => a + b, 0) / finite.length;
        const variance = finite.reduce((a, v) => a + (v - mean) ** 2, 0) / finite.length;
        const absMean = Math.abs(mean);

        // Penalize values outside reasonable range heavily
        if (absMean > MAX_REASONABLE_VALUE) continue;

        // Scoring: A real load cell in lbs should produce values in a typical range.
        // Key insight: if the raw float is very small (< 1), it's likely in tonnes
        // and needs conversion. If it's in the hundreds/thousands, it's already lbs.
        // We prefer values that land in the "typical load cell lbs" range: 0-50000 lbs.
        // Penalize values that are suspiciously small (< 1 lbs) — likely wrong unit.
        let score = absMean + Math.sqrt(variance) * 0.5;

        // If the result is extremely small (< 1 lbs), it's probably in the wrong unit
        // A real lbs reading even unloaded usually has some offset (10+ lbs)
        if (absMean < 1.0) {
            score += 10000; // Heavy penalty — this is likely tonnes, not lbs
        }

        if (score < bestScore) {
            bestScore = score;
            bestCombo = combo;
        }
    }
    return { bestCombo, bestScore };
}

// Endianness is a property of the T24 dongle's firmware and is shared by
// EVERY tag it reports, so a newly-seen tag can inherit it from known tags
// (guessing endianness from magnitude scrambled the float bytes in the
// tag-2075 LE mis-detection bug). The UNIT (tonnes vs raw lbs), however,
// is calibrated per transmitter module and must NOT be inherited: LL-1053
// (tag 58E3) transmits raw lbs but inherited "tonnes" from earlier tags,
// so every reading was multiplied by 2204.62. Always score the unit from
// this tag's own samples, restricting to the known endianness if any.
//
// Returns { consensus, bestCombo, bestScore, config }.
function detectTagFormat(calibrationConfig, tagHex, samples, now = new Date()) {
    const consensus = getKnownFormatConsensus(calibrationConfig, tagHex);
    const endianOptions = consensus ? [consensus.useFloatLE] : [false, true];
    const { bestCombo, bestScore } = scoreUnitCombos(samples, endianOptions);

    const config = {};
    if (bestCombo.skipTonnesConversion) config.skipTonnesConversion = true;
    if (bestCombo.useFloatLE) config.useFloatLE = true;
    // The unit is a magnitude-based GUESS: a tonnes cell first seen under
    // >=1t of load, or a well-zeroed lbs cell, can be guessed wrong — a
    // 2204.62x error that would otherwise persist forever. Mark the entry
    // so (a) a curated bundled calibration can override it on a later
    // launch and (b) the operator is told to sanity-check the reading.
    config.unitAutoDetected = true;
    config.detectedAt = now.toISOString();
    return { consensus, bestCombo, bestScore, config };
}

module.exports = {
    GUESS_KEYS, looksAutoDetected, resolveBundledCalibrationPath, mergeCalibration,
    userOnlyEntries, getKnownFormatConsensus, scoreUnitCombos, detectTagFormat,
};
