// userData-relative paths. Electron's `app` is required lazily so pure modules
// that import this file can still be loaded by unit tests running under plain
// Node (where require('electron') is only the binary path string).
const path = require('path');

function getApp() {
    return require('electron').app;
}

function userDataPath(...parts) {
    return path.join(getApp().getPath('userData'), ...parts);
}

function getDataPath(filename) {
    return userDataPath(filename || 'dashboard-data.json');
}

function getSafetyLogPath() {
    return userDataPath('safety-log.jsonl');
}

function getSessionsDir() {
    return userDataPath('sessions');
}

function getAutosavePath() {
    return userDataPath('sessions', '_autosave.json');
}

module.exports = { userDataPath, getDataPath, getSafetyLogPath, getSessionsDir, getAutosavePath };
