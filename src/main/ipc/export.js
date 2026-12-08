// PDF / CSV / customer package exports.
const { ipcMain } = require('electron');
const { handleSavePDF } = require('../export/pdf');
const { handleSaveCSV } = require('../export/csv');
const { exportCustomerPackage } = require('../export/customer-package');

function registerExportIpc() {
    ipcMain.handle('storage:savePDF', handleSavePDF);
    ipcMain.handle('storage:saveCSV', handleSaveCSV);
    ipcMain.handle('export:customerPackage', exportCustomerPackage);
}

module.exports = { registerExportIpc };
