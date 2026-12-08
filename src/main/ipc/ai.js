// ai:* — Claude helpers (Standard Finder, certificate generator, layout).
const { ipcMain } = require('electron');
const { determineStandard, generateCertTemplate, optimizeCertLayout } = require('../ai/claude');

function registerAiIpc() {
    ipcMain.handle('ai:determineStandard', determineStandard);
    ipcMain.handle('ai:generateCertTemplate', generateCertTemplate);
    ipcMain.handle('ai:optimizeCertLayout', optimizeCertLayout);
}

module.exports = { registerAiIpc };
