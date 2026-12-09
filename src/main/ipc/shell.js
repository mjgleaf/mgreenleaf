// Utilities: open links / bundled docs, GPS passthrough.
const { app, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');

function registerShellIpc() {
    ipcMain.handle('app:version', () => app.getVersion());

    ipcMain.handle('shell:openExternal', (event, url) => {
        if (url && (url.startsWith('http://') || url.startsWith('https://'))) {
            shell.openExternal(url);
            return { success: true };
        }
        return { success: false, error: 'Invalid URL' };
    });

    ipcMain.handle('shell:openBundledDoc', (event, filename) => {
        // Sanitize: only allow filenames, no path traversal
        const safeName = path.basename(filename);
        const isDev = !app.isPackaged;
        const docPath = isDev
            ? path.join(__dirname, '..', '..', '..', 'public', 'docs', safeName)
            : path.join(process.resourcesPath, 'docs', safeName);
        if (fs.existsSync(docPath)) {
            shell.openPath(docPath);
            return { success: true };
        }
        return { success: false, error: 'Document not found' };
    });

    // ── GPS Location (for session tagging) ──
    ipcMain.handle('gps:getLocation', async () => {
        // In Electron, we use the Chromium geolocation API from renderer
        // This handler is a passthrough for manual coordinate entry if needed
        return { success: true, note: 'Use navigator.geolocation in renderer' };
    });
}

module.exports = { registerShellIpc };
