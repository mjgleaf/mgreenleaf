// T24 dongle discovery: scans HID every 2 s, opens the dongle when it appears,
// and resumes polling/logging after a replug.
const HID = require('node-hid');
const ctx = require('../context');
const { T24_VID, T24_PID, DEVICE_SCAN_INTERVAL_MS } = require('../config/hardware');

function broadcastDeviceStatus() {
    const { mainWindow, companionServer, deviceStatus } = ctx;
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('device-status-changed', deviceStatus);
    }
    // Forward device status to companion server for mobile phones
    if (companionServer && companionServer.isRunning) {
        companionServer.updateSessionState({ deviceStatus });
    }
}

// Called by T24Reader when the open device errors or fails to open: flip the
// status so the next 2s scan re-opens it (and resumes polling/logging).
function handleDeviceLost() {
    if (ctx.deviceStatus === 'connected') {
        ctx.deviceStatus = 'disconnected';
        broadcastDeviceStatus();
    }
}

function scanForDongle() {
    const t24Reader = ctx.t24Reader;
    try {
        const devices = HID.devices();
        const info = devices.find(d => d.vendorId === T24_VID && d.productId === T24_PID);
        const newStatus = info ? 'connected' : 'disconnected';

        if (newStatus !== ctx.deviceStatus) {
            const wasLogging = t24Reader.isLogging;
            const prevPollTags = [...t24Reader.pollTags];
            ctx.deviceStatus = newStatus;
            console.log(`Device status changed: ${ctx.deviceStatus}`);

            if (ctx.deviceStatus === 'connected') {
                t24Reader.open(info.path);
                // Ensure stay-awake is active by default on connection
                t24Reader.startKeepAwake();

                // Auto-reconnect: resume polling and logging if they were active before disconnect
                if (prevPollTags.length > 0) {
                    console.log('[AUTO-RECONNECT] Resuming polling for:', prevPollTags.join(', '));
                    t24Reader.startPolling(prevPollTags);
                }
                if (wasLogging) {
                    console.log('[AUTO-RECONNECT] Resuming logging session after dongle replug.');
                    // Re-enable logging state (watchdog, keep-awake, etc.)
                    t24Reader.isLogging = true;
                    t24Reader.startWatchdog();
                }
            } else {
                // Dongle unplugged — close device but DON'T clear logging state
                // so it can resume on replug
                t24Reader.stopWatchdog();
                if (t24Reader.device) {
                    try { t24Reader.device.close(); } catch (e) { }
                    t24Reader.device = null;
                }
                t24Reader.stopKeepAwake();
                console.log('[AUTO-RECONNECT] Dongle disconnected. Logging state preserved for reconnect.');
            }

            broadcastDeviceStatus();
        }
    } catch (err) {
        console.error('Error scanning for HID devices:', err);
    }
}

let deviceScanTimer = null;

// Start scanning for T24 dongle (handle kept so it can be cleared on quit)
function startDeviceScan() {
    if (!deviceScanTimer) deviceScanTimer = setInterval(scanForDongle, DEVICE_SCAN_INTERVAL_MS);
}

function stopDeviceScan() {
    clearInterval(deviceScanTimer);
    deviceScanTimer = null;
}

module.exports = { HID, scanForDongle, startDeviceScan, stopDeviceScan, handleDeviceLost };
