// settings:load / settings:save. Saving applies the T24 group + scale factors to
// the reader immediately and re-authenticates Geotab when credentials are present.
const { ipcMain } = require('electron');
const ctx = require('../context');
const { loadSettings, writeSettings } = require('../storage/settings');
const { geotabAuthenticate } = require('../geotab/geotab');

function saveSettings(event, settings) {
    writeSettings(settings);

    // Apply Group ID to T24Reader immediately
    if (settings.t24GroupId !== undefined) {
        ctx.t24Reader.setGroupId(settings.t24GroupId);
    }

    // Apply Scale Factors to T24Reader immediately
    if (settings.t24ScaleFactors) {
        ctx.t24Reader.loadScaleFactors(settings.t24ScaleFactors);
    }

    // Attempt Geotab Authentication automatically if credentials are provided
    if (settings.geotabServer && settings.geotabDatabase && settings.geotabUsername && settings.geotabPassword) {
        geotabAuthenticate({
            server: settings.geotabServer,
            database: settings.geotabDatabase,
            username: settings.geotabUsername,
            password: settings.geotabPassword
        }).catch(err => console.error('Auto-Geotab Auth Failed:', err.message));
    }

    return { success: true };
}

function registerSettingsIpc() {
    ipcMain.handle('settings:load', (event) => loadSettings());
    ipcMain.handle('settings:save', saveSettings);
}

module.exports = { registerSettingsIpc, saveSettings };
