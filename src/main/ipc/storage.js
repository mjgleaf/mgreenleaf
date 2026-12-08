// Local data store and file import (dialog:openFile, storage:save, storage:load).
const { ipcMain } = require('electron');
const { saveData, loadData } = require('../storage/data-store');
const { handleFileOpen } = require('../storage/file-import');

function registerStorageIpc() {
    ipcMain.handle('dialog:openFile', handleFileOpen);
    ipcMain.handle('storage:save', saveData);
    ipcMain.handle('storage:load', loadData);
}

module.exports = { registerStorageIpc };
