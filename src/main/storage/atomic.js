// Crash-safe file primitives shared by every on-disk store. Pure Node (fs/path
// only) so they can be unit-tested without Electron.
const fs = require('fs');
const path = require('path');

// Crash-safe file write: a plain writeFileSync truncates the target first, so a
// power loss mid-write destroys the only copy (this is how a 63MB
// dashboard-data.json gets corrupted). Instead: write to a temp file, fsync it,
// then atomically rename over the target — the target is always either the old
// complete file or the new complete file, never a truncated one. Optionally
// refreshes a rolling `.bak` of the previous good version at most once per
// backupIntervalMs, as a second line of defense against logically-bad writes.
function writeFileAtomic(filePath, contents, { backupIntervalMs = 0 } = {}) {
    const tmpPath = filePath + '.tmp';
    const fd = fs.openSync(tmpPath, 'w');
    try {
        fs.writeFileSync(fd, contents);
        fs.fsyncSync(fd);
    } finally {
        try { fs.closeSync(fd); } catch (e) { }
    }
    if (backupIntervalMs > 0 && fs.existsSync(filePath)) {
        const bakPath = filePath + '.bak';
        try {
            const bakAge = fs.existsSync(bakPath) ? Date.now() - fs.statSync(bakPath).mtimeMs : Infinity;
            if (bakAge >= backupIntervalMs) fs.copyFileSync(filePath, bakPath);
        } catch (e) { }
    }
    // On Windows, renaming over a file an AV scanner / indexer momentarily
    // holds throws EPERM/EBUSY. Retry briefly instead of failing the save.
    let lastErr = null;
    for (let attempt = 0; attempt < 3; attempt++) {
        try {
            fs.renameSync(tmpPath, filePath);
            return;
        } catch (err) {
            lastErr = err;
            if (!['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) break;
            const until = Date.now() + 60 * (attempt + 1);
            while (Date.now() < until) { /* bounded blocking wait */ }
        }
    }
    try { fs.unlinkSync(tmpPath); } catch (e) { }
    throw lastErr;
}

// Move a corrupt JSON data file aside (instead of silently returning empty and letting
// the next save overwrite it) so the data is recoverable. Mirrors the settings/
// calibration backup behavior. Call only on JSON parse (SyntaxError) failures.
function backupCorruptFile(filePath, tag) {
    try {
        if (fs.existsSync(filePath)) {
            const backup = `${filePath}.corrupted.${Date.now()}`;
            fs.renameSync(filePath, backup);
            console.warn(`[${tag || 'DATA'}] Corrupt file backed up to: ${backup}`);
        }
    } catch (e) {
        console.error(`[${tag || 'DATA'}] Failed to back up corrupt file:`, e.message);
    }
}

// Restore a data file from its rolling .bak. Re-materializes the main file
// immediately so the restore survives even if the caller never saves again —
// a one-shot in-memory restore would silently reset to nothing on next launch
// (backupCorruptFile has already renamed the corrupt original away).
function restoreFromBak(dataPath, label) {
    try {
        const bakPath = dataPath + '.bak';
        if (!fs.existsSync(bakPath)) return null;
        const raw = fs.readFileSync(bakPath, 'utf-8');
        const bak = JSON.parse(raw);
        try {
            writeFileAtomic(dataPath, raw);
        } catch (writeErr) {
            console.error(`[${label}] Could not re-materialize restored file:`, writeErr.message);
        }
        console.warn(`[${label}] Restored ${path.basename(dataPath)} from rolling backup (${bakPath})`);
        return bak;
    } catch (bakErr) {
        console.error(`[${label}] Rolling backup also unreadable:`, bakErr);
        return null;
    }
}

// Parse a JSONL file tolerantly: a truncated final line (power loss mid-append)
// must never discard the thousands of good lines before it.
function parseJsonlLines(content) {
    return content.split('\n')
        .map(l => { try { return JSON.parse(l); } catch (e) { return null; } })
        .filter(e => e && typeof e === 'object');
}

module.exports = { writeFileAtomic, backupCorruptFile, restoreFromBak, parseJsonlLines };
