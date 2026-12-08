// Crash recovery: the safety log (JSONL, appended per packet) and the rolling
// 60s autosave (_autosave.json) are two independent copies of an interrupted
// recording. Pure fs so it can be unit-tested; callers pass the file paths.
const fs = require('fs');
const { parseJsonlLines } = require('../storage/atomic');
const { archiveSafetyLogFile, archiveAutosaveFile } = require('./archive');

function readAutosaveRows(autosavePath) {
    try {
        if (!fs.existsSync(autosavePath)) return null;
        const saved = JSON.parse(fs.readFileSync(autosavePath, 'utf8'));
        if (saved && Array.isArray(saved.data) && saved.data.length > 0) return saved.data;
    } catch (e) { }
    return null;
}

function hasRecovery(logPath, autosavePath) {
    try {
        if (fs.existsSync(logPath) && fs.statSync(logPath).size > 10) return true;
    } catch (e) { }
    // No safety log, but a leftover rolling autosave means a recording was
    // interrupted without a clean save — offer it for recovery too.
    return readAutosaveRows(autosavePath) !== null;
}

// Safety-log rows carry the raw packet's lowercase `tag`; the renderer's
// entire pipeline (charts, certificates, CSV) keys on capital-T `Tag`.
// Normalize so a recovered session behaves like a live one, and carry-forward
// a "Total Load" the way live logging does — without it, pivoted CSV exports
// of recovered data show a blank totals column.
function normalizeSafetyLogRows(entries) {
    const lastVals = new Map();
    return entries.map(e => {
        if (e && e.tag !== undefined && typeof e.value === 'number') lastVals.set(e.tag, e.value);
        let row = e;
        if (row.Tag === undefined && row.tag !== undefined) row = { ...row, Tag: row.tag };
        if (row['Total Load'] === undefined) {
            let total = 0;
            lastVals.forEach(v => { total += v; });
            row = { ...row, 'Total Load': total };
        }
        return row;
    });
}

function loadRecovery(logPath, autosavePath) {
    let entries = [];
    if (fs.existsSync(logPath)) {
        try {
            // Tolerant per-line parse: a truncated final line (power loss
            // mid-append) must not throw away every good sample before it.
            entries = parseJsonlLines(fs.readFileSync(logPath, 'utf-8'));
        } catch (e) { entries = []; }
    }
    entries = normalizeSafetyLogRows(entries);
    // The safety log can die mid-recording (disk full, AV lock) while the
    // 60s autosave keeps flushing the full dataset — or vice versa. Return
    // whichever recovery source holds MORE of the recording.
    const autosaveRows = readAutosaveRows(autosavePath) || [];
    return autosaveRows.length > entries.length ? autosaveRows : entries;
}

function clearRecovery(logPath, autosavePath, opts) {
    archiveSafetyLogFile(logPath);
    // On an explicit recovery discard, also archive the rolling autosave —
    // it may hold the only copy of the discarded recording. On the normal
    // post-save clear the autosave is deleted separately (clearAutosave).
    if (opts && opts.discard) archiveAutosaveFile(autosavePath);
    return true;
}

module.exports = { readAutosaveRows, hasRecovery, normalizeSafetyLogRows, loadRecovery, clearRecovery };
