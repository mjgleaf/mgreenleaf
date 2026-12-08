// OSCAR Dashboard — Electron main process entry.
//
// Thin wiring only: creates the shared singletons (T24 reader, companion server),
// starts dongle discovery, registers IPC and opens the window. Feature logic lives in:
//   hardware/   T24 HID reader, packet parsing, calibration, dongle discovery
//   recording/  safety-log / autosave archiving, crash recovery
//   storage/    atomic writes, data store, settings, sessions, cert registry, caches
//   microsoft/  MSAL sign-in, SharePoint lists, job templates, Graph mail, leak outbox
//   ai/         Claude helpers
//   export/     certificate PDF, CSV, customer package
//   geotab/     Geotab integration (kept pending a decision)
//   companion/  phone companion server hooks
//   ipc/        ipcMain channel registration (the contract with preload.js)
const { app, BrowserWindow, powerSaveBlocker } = require('electron');
const path = require('path');
require('dotenv').config();
const CompanionServer = require('./companion-server');
const AppUpdater = require('./updater');
const ctx = require('./context');
const { getAutosavePath } = require('./paths');
const T24Reader = require('./hardware/t24-reader');
const deviceManager = require('./hardware/device-manager');
const { wireCompanion } = require('./companion/wiring');
const { initLeakOutbox } = require('./microsoft/leak-email');
const { loadSettings } = require('./storage/settings');
const { registerAllIpc } = require('./ipc');

ctx.t24Reader = new T24Reader({
    userDataPath: app.getPath('userData'),
    resourcesPath: process.resourcesPath,
    projectRoot: path.resolve(__dirname, '../../'),
    autosavePath: getAutosavePath(),
    HID: deviceManager.HID,
    powerSaveBlocker,
    getWindow: () => ctx.mainWindow,
    getCompanion: () => ctx.companionServer,
    onDeviceLost: deviceManager.handleDeviceLost,
});
ctx.companionServer = new CompanionServer();
wireCompanion(ctx.companionServer);

// Start scanning for T24 dongle (cleared on quit)
deviceManager.startDeviceScan();

// Retry leak emails left unsent by a previous run
initLeakOutbox();

function createWindow() {
    const mainWindow = new BrowserWindow({
        width: 1200,
        height: 800,
        icon: path.join(__dirname, '../../public/icon.png'),
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            nodeIntegration: false,
            contextIsolation: true,
            backgroundThrottling: false,
            webviewTag: true, // Enable webview for embedded browsing
        },
    });
    ctx.mainWindow = mainWindow;

    // Check if we are in dev mode (Vite server running)
    const isDev = !app.isPackaged;

    if (isDev) {
        mainWindow.loadURL('http://localhost:5173');
        mainWindow.webContents.openDevTools();
    } else {
        mainWindow.loadFile(path.join(__dirname, '../../dist/index.html'));
    }

    // Send initial status after window loads
    mainWindow.webContents.on('did-finish-load', () => {
        mainWindow.webContents.send('device-status-changed', ctx.deviceStatus);
    });
}

app.whenReady().then(() => {
    // Load T24 Group ID from settings
    const settings = loadSettings();
    if (settings.t24GroupId !== undefined) {
        ctx.t24Reader.setGroupId(settings.t24GroupId);
    }
    if (settings.t24ScaleFactors) {
        ctx.t24Reader.loadScaleFactors(settings.t24ScaleFactors);
    }

    registerAllIpc();

    // Initial scan before window creates
    deviceManager.scanForDongle();

    createWindow();

    // Auto-updater (after window is created)
    const appUpdater = new AppUpdater(ctx.mainWindow);
    appUpdater.registerIPC();
    // Check for updates 5 seconds after launch (non-blocking)
    setTimeout(() => {
        if (app.isPackaged) {
            appUpdater.checkForUpdates();
        }
    }, 5000);

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            createWindow();
        }
    });
});

// Tear down background work cleanly on quit: stop the dongle scan loop and all T24
// reader timers (keep-awake / poll / watchdog), release the power-save blocker, and
// stop the companion server. Prevents leaked intervals and a stuck OS-sleep blocker.
let didQuitCleanup = false;
app.on('before-quit', () => {
    if (didQuitCleanup) return;
    didQuitCleanup = true;
    const { t24Reader, companionServer } = ctx;
    try { deviceManager.stopDeviceScan(); } catch (e) { }
    try { t24Reader.stopSafetyLog(); } catch (e) { }   // stops watchdog + releases powerSaveBlocker
    try { t24Reader.stopPolling(); } catch (e) { }
    try { t24Reader.close(); } catch (e) { }            // stops keep-awake + closes HID device
    try { companionServer.stop().catch(() => { }); } catch (e) { }
    console.log('[QUIT] Cleaned up timers, reader, and companion server.');
});

app.on('window-all-closed', () => {
    ctx.companionServer.stop().catch(() => {});
    if (process.platform !== 'darwin') {
        app.quit();
    }
});
