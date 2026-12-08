// companion:* — phone PWA server control, photos and leak log.
const { ipcMain } = require('electron');
const ctx = require('../context');

function registerCompanionIpc() {
    const companion = () => ctx.companionServer;

    ipcMain.handle('companion:start', async () => {
        try {
            const result = await companion().start();
            // Sync current device status immediately so phones see the correct state
            companion().updateSessionState({ deviceStatus: ctx.deviceStatus });
            return { success: true, port: result.port, ips: result.ips, token: companion().authToken };
        } catch (err) {
            console.error('[COMPANION] Start failed:', err);
            return { success: false, error: err.message };
        }
    });

    ipcMain.handle('companion:stop', async () => {
        try {
            await companion().stop();
            return { success: true };
        } catch (err) {
            return { success: false, error: err.message };
        }
    });

    ipcMain.handle('companion:status', () => {
        return companion().getStatus();
    });

    ipcMain.handle('companion:updateState', (event, state) => {
        if (!state || typeof state !== 'object') return { success: false };
        const companionServer = companion();
        if (companionServer.isRunning) {
            // Overload membership BEFORE updateSessionState overwrites it —
            // needed for the change detection below.
            const prevOverload = [...(companionServer.currentState.overloadTags || [])].sort().join(',');
            // Always include current device status from main process
            companionServer.updateSessionState({ ...state, deviceStatus: ctx.deviceStatus });
            // Overload changes also go out as the dedicated 'overload' broadcast —
            // that's the message the PWA's flashing banner + phone vibration are
            // wired to. Only on MEMBERSHIP change: re-broadcasting per packet
            // restarted the phones' vibration pattern continuously during an overload.
            if (Array.isArray(state.overloadTags)) {
                const nextOverload = [...state.overloadTags].sort().join(',');
                if (prevOverload !== nextOverload) {
                    companionServer.sendOverloadAlert(state.overloadTags, state.wllThreshold || 0);
                }
            }
        }
        return { success: true };
    });

    ipcMain.handle('companion:getPhotos', () => {
        return companion().getPhotos();
    });

    ipcMain.handle('companion:clearPhotos', () => {
        companion().clearPhotos();
        return { success: true };
    });

    ipcMain.handle('companion:getLeaks', () => {
        return companion().getLeaks();
    });

    ipcMain.handle('companion:clearLeaks', () => {
        companion().clearLeaks();
        return { success: true };
    });

    ipcMain.handle('companion:deleteLeak', (event, id) => {
        const removed = companion().deleteLeak(id);
        return { success: removed };
    });
}

module.exports = { registerCompanionIpc };
