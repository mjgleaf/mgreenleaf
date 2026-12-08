// Crash-recovery files are archived, never deleted, while they hold data.
const fs = require('fs');
const path = require('path');

// Rename `file` to a timestamped archive in the same folder (`<prefix><stamp><suffix>`),
// keeping at most 5 archives. Files of <= 10 bytes hold no data and are just removed.
function archiveRolling(file, prefix, suffix, archiveRe) {
    try {
        if (!fs.existsSync(file)) return;
        if (fs.statSync(file).size <= 10) { fs.unlinkSync(file); return; }
        const dir = path.dirname(file);
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        fs.renameSync(file, path.join(dir, `${prefix}${stamp}${suffix}`));
        const archives = fs.readdirSync(dir).filter(f => archiveRe.test(f)).sort();
        while (archives.length > 5) {
            try { fs.unlinkSync(path.join(dir, archives.shift())); } catch (e) { }
        }
    } catch (e) { }
}

// The safety log is the crash-recovery net for in-progress recordings. Never
// destroy one that has data in it — rename it to a timestamped archive so a
// mis-click or a premature clear can always be undone from disk.
function archiveSafetyLogFile(logPath) {
    archiveRolling(logPath, 'safety-log-', '.jsonl.bak', /^safety-log-.*\.jsonl\.bak$/);
}

// The rolling 60s autosave shares the crash-recovery duty with the safety log.
// A leftover _autosave.json belongs to a session that never saved cleanly, so
// before anything could overwrite it (a new recording's autosave tick, or a
// recovery discard) move it to a timestamped archive instead of deleting it.
function archiveAutosaveFile(autosavePath) {
    if (!autosavePath) autosavePath = require('../paths').getAutosavePath();
    archiveRolling(autosavePath, '_autosave-', '.json.bak', /^_autosave-.*\.json\.bak$/);
}

module.exports = { archiveSafetyLogFile, archiveAutosaveFile };
