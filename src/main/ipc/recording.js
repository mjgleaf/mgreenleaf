// Safety log start/stop and crash recovery (t24:*Recovery, t24:*SafetyLog).
const { ipcMain } = require('electron');
const ctx = require('../context');
const { getSafetyLogPath, getAutosavePath } = require('../paths');
const recovery = require('../recording/recovery');

function registerRecordingIpc() {
    ipcMain.handle('t24:checkRecovery', () => recovery.hasRecovery(getSafetyLogPath(), getAutosavePath()));

    ipcMain.handle('t24:loadRecovery', () => recovery.loadRecovery(getSafetyLogPath(), getAutosavePath()));

    ipcMain.handle('t24:clearRecovery', (event, opts) => recovery.clearRecovery(getSafetyLogPath(), getAutosavePath(), opts));

    ipcMain.on('t24:startSafetyLog', (event, intervalMs, preserve) => {
        ctx.t24Reader.startSafetyLog(intervalMs, preserve);
    });

    ipcMain.on('t24:stopSafetyLog', () => {
        ctx.t24Reader.stopSafetyLog();
    });
}

module.exports = { registerRecordingIpc };
