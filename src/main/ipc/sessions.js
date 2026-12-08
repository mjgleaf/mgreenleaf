// Customer Center session history + recording autosave (sessions:*).
const { ipcMain } = require('electron');
const { getSessionsDir } = require('../paths');
const { createSessionStore } = require('../storage/sessions');

function registerSessionsIpc() {
    const store = createSessionStore(getSessionsDir());
    store.ensureDir();

    ipcMain.handle('sessions:save', (event, payload) => store.save(payload));
    ipcMain.handle('sessions:list', () => store.list());
    ipcMain.handle('sessions:load', (event, id) => store.load(id));
    ipcMain.handle('sessions:delete', (event, id) => store.remove(id));

    // ── Auto-save (periodic temp save during recording) ──
    ipcMain.handle('sessions:autosave', (event, payload) => store.autosave(payload));
    ipcMain.handle('sessions:loadAutosave', () => store.loadAutosave());
    ipcMain.handle('sessions:clearAutosave', () => store.clearAutosave());
}

module.exports = { registerSessionsIpc };
