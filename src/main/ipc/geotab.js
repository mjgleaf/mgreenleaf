// geotab:* — Geotab API integration.
const { ipcMain } = require('electron');
const { geotabAuthenticate, fetchGeotabVehicles, fetchGeotabELD } = require('../geotab/geotab');

function registerGeotabIpc() {
    ipcMain.handle('geotab:authenticate', async (event, credentials) => {
        try {
            return await geotabAuthenticate(credentials);
        } catch (err) {
            console.error('Geotab Auth Error:', err.message);
            return { success: false, error: err.message };
        }
    });

    ipcMain.handle('geotab:fetchVehicles', async () => {
        try {
            return await fetchGeotabVehicles();
        } catch (err) {
            console.error('Geotab Vehicles Error:', err.message);
            return { success: false, error: err.message };
        }
    });

    ipcMain.handle('geotab:fetchELD', async (event, { fromDate, toDate }) => {
        try {
            return await fetchGeotabELD(fromDate, toDate);
        } catch (err) {
            console.error('Geotab ELD Error:', err.message);
            return { success: false, error: err.message };
        }
    });
}

module.exports = { registerGeotabIpc };
