// Certificate registry (cert:*) — auto-numbering HW-YYYY-NNNN, never reissued.
const { ipcMain } = require('electron');
const { userDataPath } = require('../paths');
const { createCertRegistry } = require('../storage/cert-registry');

function registerCertIpc() {
    const registry = createCertRegistry(userDataPath('cert-registry.json'));

    ipcMain.handle('cert:nextNumber', () => registry.nextNumber());
    ipcMain.handle('cert:register', (event, entry) => registry.register(entry));
    ipcMain.handle('cert:listRegistry', () => registry.list());
}

module.exports = { registerCertIpc };
