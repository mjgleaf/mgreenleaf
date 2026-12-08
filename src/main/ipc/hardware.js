// t24:* — dongle control, zero/tare, operator notices.
const { ipcMain } = require('electron');
const ctx = require('../context');

function registerHardwareIpc() {
    const reader = () => ctx.t24Reader;

    ipcMain.handle('t24:wakeSensors', (event) => {
        reader().manualWake();
        return { success: true };
    });

    ipcMain.handle('t24:toggleKeepAwake', (event, enabled) => {
        if (enabled) {
            reader().startKeepAwake();
        } else {
            reader().stopKeepAwake();
        }
        // Also keep the Windows PC awake while Keep Awake is on — not just during a
        // recording. Otherwise the OS can sleep after its idle timeout, halting the
        // stay-awake pulses and letting the T24 transmitter (and the handheld) drop.
        reader().updatePowerSaveBlocker();
        return { success: true };
    });

    ipcMain.handle('t24:getKeepStatus', (event) => {
        return reader().keepAwakeTimer !== null;
    });

    ipcMain.handle('t24:startPolling', (event, tags) => {
        reader().startPolling(tags);
        return { success: true };
    });

    ipcMain.handle('t24:stopPolling', (event) => {
        reader().stopPolling();
        return { success: true };
    });

    ipcMain.handle('t24:tare', (event, tag) => {
        const ok = reader().tare(tag);
        return ok
            ? { success: true }
            : { success: false, error: 'No reading received from this cell yet — Zero was not applied' };
    });

    ipcMain.handle('t24:clearTare', (event, tag) => {
        reader().clearTare(tag);
        return { success: true };
    });

    // Operator notices that may have fired before any view was listening
    // (auto-detect at launch, safety-log failures in another mode). Views pull
    // these on mount so warnings are never silently lost.
    ipcMain.handle('t24:getPendingNotices', () => ({
        unitNotices: reader().unitNotices,
        safetyLogError: reader().safetyLogHealthy === false ? reader().lastSafetyLogError : null,
    }));

    // Dismissing a notice must stick — otherwise every view remount re-shows
    // it and trains the operator to reflex-dismiss real warnings.
    ipcMain.handle('t24:dismissNotices', (event, opts) => {
        if (!opts || opts.units) reader().unitNotices = [];
        if (!opts || opts.safetyLog) reader().lastSafetyLogError = null;
        return { success: true };
    });

    ipcMain.handle('t24:getStatus', () => ctx.deviceStatus);
}

module.exports = { registerHardwareIpc };
