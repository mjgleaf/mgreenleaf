// Leak log persistence (leaks.json) for reports logged from the companion app.
const fs = require('fs');
const { userDataPath } = require('../paths');
const { writeFileAtomic, backupCorruptFile } = require('./atomic');

function leaksFile() {
    return userDataPath('leaks.json');
}

function loadLeaksFromDisk() {
    const LEAKS_FILE = leaksFile();
    try {
        if (!fs.existsSync(LEAKS_FILE)) return [];
        const raw = fs.readFileSync(LEAKS_FILE, 'utf8');
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
        console.error('[LEAKS] Failed to load:', e.message);
        if (e instanceof SyntaxError) backupCorruptFile(LEAKS_FILE, 'LEAKS');
        return [];
    }
}

function saveLeaksToDisk(leaks) {
    try {
        writeFileAtomic(leaksFile(), JSON.stringify(leaks, null, 2));
    } catch (e) {
        console.error('[LEAKS] Failed to save:', e.message);
    }
}

module.exports = { loadLeaksFromDisk, saveLeaksToDisk };
