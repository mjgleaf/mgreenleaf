// Shared runtime references for the main process.
//
// Modules read these at CALL time (ctx.mainWindow, ctx.deviceStatus, ...), never
// at require time, so the order in which main.js wires things up does not matter
// and there are no circular requires between feature modules.
//
//   mainWindow      — the BrowserWindow (null until createWindow runs)
//   deviceStatus    — 'connected' | 'disconnected' (T24 dongle)
//   t24Reader       — the hardware/T24Reader instance
//   companionServer — the CompanionServer instance (phone PWA)
const ctx = {
    mainWindow: null,
    deviceStatus: 'disconnected',
    t24Reader: null,
    companionServer: null,
};

module.exports = ctx;
