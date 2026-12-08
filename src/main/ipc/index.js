// Registers every ipcMain channel. Channel names, arguments and return shapes
// are the contract with src/main/preload.js — do not change them.
const { registerStorageIpc } = require('./storage');
const { registerHardwareIpc } = require('./hardware');
const { registerRecordingIpc } = require('./recording');
const { registerExportIpc } = require('./export');
const { registerSettingsIpc } = require('./settings');
const { registerMicrosoftIpc } = require('./microsoft');
const { registerAiIpc } = require('./ai');
const { registerGeotabIpc } = require('./geotab');
const { registerShellIpc } = require('./shell');
const { registerSessionsIpc } = require('./sessions');
const { registerCompanionIpc } = require('./companion');
const { registerCertIpc } = require('./certs');

function registerAllIpc() {
    registerStorageIpc();
    registerHardwareIpc();
    registerRecordingIpc();
    registerExportIpc();
    registerSettingsIpc();
    registerMicrosoftIpc();
    registerAiIpc();
    registerGeotabIpc();
    registerShellIpc();
    registerSessionsIpc();
    registerCompanionIpc();
    registerCertIpc();
}

module.exports = { registerAllIpc };
