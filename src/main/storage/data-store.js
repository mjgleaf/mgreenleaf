// Local job data store (dashboard-data.json by default): every job and
// certificate dataset lives here, so it is written atomically with an hourly
// rolling .bak and restored from that .bak when missing or corrupt.
const fs = require('fs');
const { getDataPath } = require('../paths');
const { writeFileAtomic, backupCorruptFile, restoreFromBak } = require('./atomic');

function saveDataFile(dataPath, data) {
    try {
        // Atomic write + hourly rolling .bak: this file holds every job and
        // certificate dataset, so a truncated write here is catastrophic.
        writeFileAtomic(dataPath, JSON.stringify(data), { backupIntervalMs: 60 * 60 * 1000 });
        return { success: true };
    } catch (error) {
        console.error('Failed to save data:', error);
        return { success: false, error: error.message };
    }
}

function loadDataFile(dataPath) {
    try {
        if (fs.existsSync(dataPath)) {
            const data = fs.readFileSync(dataPath, 'utf-8');
            return JSON.parse(data);
        }
        // Main file missing but a rolling backup exists: a corrupt original was
        // renamed away on a previous launch (or the file was deleted). Restore
        // rather than silently starting with zero jobs.
        return restoreFromBak(dataPath, 'DATA');
    } catch (error) {
        console.error('Failed to load data:', error);
        if (error instanceof SyntaxError) {
            backupCorruptFile(dataPath, 'DATA');
            const bak = restoreFromBak(dataPath, 'DATA');
            if (bak) return bak;
        }
        return null;
    }
}

// IPC-shaped wrappers (event first), same signatures as v1 main.js.
function saveData(event, data, filename) {
    return saveDataFile(getDataPath(filename), data);
}

function loadData(event, filename) {
    return loadDataFile(getDataPath(filename));
}

module.exports = { saveData, loadData, saveDataFile, loadDataFile };
