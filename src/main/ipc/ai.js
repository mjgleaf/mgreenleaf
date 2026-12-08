// ai:* — OpenAI helpers.
const { ipcMain } = require('electron');
const { determineStandard, generateCertTemplate, optimizeCertLayout } = require('../ai/openai');

function registerAiIpc() {
    ipcMain.handle('ai:determineStandard', determineStandard);
    ipcMain.handle('ai:generateCertTemplate', generateCertTemplate);
    ipcMain.handle('ai:optimizeCertLayout', optimizeCertLayout);
}

module.exports = { registerAiIpc };
