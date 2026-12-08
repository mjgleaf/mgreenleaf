// T24 dongle reader: HID I/O, keep-awake, polling, the measurement pipeline,
// unit auto-detection, the LOG100-style watchdog and the crash-recovery safety log.
//
// Electron and node-hid are INJECTED (see constructor) so the measurement path
// can be unit-tested under plain Node with fakes.
const fs = require('fs');
const path = require('path');
const {
    CMD_STAY_AWAKE, CMD_WAKE_UP,
    WAKE_BURST_COUNT, WAKE_BURST_INTERVAL_MS,
    KEEP_AWAKE_INTERVAL_MS, POLL_INTERVAL_MS,
    DEFAULT_GROUP_ID, SMOOTHING_BUFFER_SIZE,
} = require('../config/hardware');
const packet = require('./packet');
const calibration = require('./calibration');
const { writeFileAtomic } = require('../storage/atomic');
const { archiveSafetyLogFile, archiveAutosaveFile } = require('../recording/archive');

class T24Reader {
    /**
     * @param {object} deps
     * @param {string} deps.userDataPath   Electron userData folder (calibration.json, safety-log.jsonl)
     * @param {string} [deps.resourcesPath] process.resourcesPath (bundled calibration.json when installed)
     * @param {string} [deps.projectRoot]  repo root (dev bundled calibration: config/calibration.json)
     * @param {string} [deps.cwd]          last-resort bundled calibration root (default process.cwd())
     * @param {string} [deps.autosavePath] sessions/_autosave.json (archived when a new recording starts)
     * @param {object} [deps.HID]          node-hid module
     * @param {object} [deps.powerSaveBlocker] Electron powerSaveBlocker
     * @param {Function} [deps.getWindow]  () => BrowserWindow | null
     * @param {Function} [deps.getCompanion] () => CompanionServer | null
     * @param {Function} [deps.onDeviceLost] called when the open device errors or fails to open
     */
    constructor(deps = {}) {
        this.deps = deps;
        this.HID = deps.HID || null;
        this.powerSaveBlocker = deps.powerSaveBlocker || null;
        this.getWindow = deps.getWindow || (() => null);
        this.getCompanion = deps.getCompanion || (() => null);
        this.onDeviceLost = deps.onDeviceLost || (() => { });
        this.userDataPath = deps.userDataPath;
        this.autosavePath = deps.autosavePath;

        this.device = null;
        this.keepAwakeTimer = null;
        this.pollTimer = null;
        this.pollTags = [];
        this.powerSaveId = null;
        this.tares = new Map(); // Tag -> Offset Value
        this.lastValues = new Map(); // Tag -> Last Raw Value (for taring)
        this.isLogging = false;
        this.logFilePath = path.join(this.userDataPath, 'safety-log.jsonl');
        this.firstTimestamp = null;
        this.logInterval = 0; // 0 = record every packet
        this.lastLoggedTimestamps = new Map(); // Tag -> Last Log Time
        this.groupId = DEFAULT_GROUP_ID; // Will be loaded from settings
        this.scaleFactors = new Map(); // Tag -> Scale Factor (default 1.0)
        this.sampleBuffers = new Map(); // Tag -> Array of last N samples
        this.autoDetectBuffers = new Map(); // Tag -> Array of raw packet buffers for auto-detection
        this.autoDetectComplete = new Set(); // Tags that have been auto-detected
        // Default calibration to prevent massive readings if file fails to load
        this.calibrationConfig = {};
        // Operator notices that must not be lost when no window/listener exists
        // yet (auto-detect can finish before the first view mounts). Views pull
        // these via t24:getPendingNotices on mount; live events still fire too.
        this.unitNotices = [];
        this.lastSafetyLogError = null;
        // Event-loop heartbeat: lets packet handling distinguish "the radio
        // went quiet" from "the main process itself stalled on a big
        // synchronous write" — only the former should reset smoothing buffers
        // or trigger watchdog heartbeats.
        this.lastTickAt = Date.now();
        this.tickTimer = setInterval(() => { this.lastTickAt = Date.now(); }, 1000);
        this.loadCalibration();
    }

    // Send to the renderer if the window exists and is alive.
    sendToWindow(channel, payload) {
        const win = this.getWindow();
        if (win && !win.isDestroyed()) {
            win.webContents.send(channel, payload);
            return true;
        }
        return false;
    }

    forwardToCompanion(pkt) {
        const companion = this.getCompanion();
        if (companion && companion.isRunning) {
            companion.sendLiveData(pkt);
        }
    }

    queueUnitNotice(notice) {
        this.unitNotices = [...this.unitNotices.filter(n => n.tag !== notice.tag), notice].slice(-10);
        // try/catch: this can run from the constructor, before the window exists.
        try {
            this.sendToWindow('unit-autodetected', notice);
        } catch (e) { /* window not created yet — notice stays queued */ }
    }

    calibrationUserPath() {
        return path.join(this.userDataPath, 'calibration.json');
    }

    loadCalibration() {
        try {
            const userDataPath = this.calibrationUserPath();
            const bundledPath = calibration.resolveBundledCalibrationPath({
                resourcesPath: this.deps.resourcesPath,
                projectRoot: this.deps.projectRoot || path.resolve(__dirname, '../../../'),
                cwd: this.deps.cwd || process.cwd(),
            });
            let bundled = {};
            if (bundledPath) {
                try { bundled = JSON.parse(fs.readFileSync(bundledPath, 'utf8')); } catch (e) {
                    console.error('[CALIBRATION] Bundled config unreadable:', e.message);
                }
            }

            let userCfg = {};
            if (fs.existsSync(userDataPath)) {
                userCfg = JSON.parse(fs.readFileSync(userDataPath, 'utf8'));
            }

            // Merge rules live in hardware/calibration.js (mergeCalibration).
            const { merged, events } = calibration.mergeCalibration(bundled, userCfg);
            for (const ev of events) {
                if (ev.type === 'bundled-overrides-guess') {
                    console.log(`[CALIBRATION] Tag ${ev.tag}: bundled entry overrides auto-detected guess`, { bundled: ev.bundled, guess: ev.guess });
                    this.queueUnitNotice({
                        tag: ev.tag,
                        unit: ev.bundled.skipTonnesConversion ? 'raw (lbs)' : 'tonnes → lbs',
                        label: 'shipped calibration override',
                        note: 'Shipped calibration replaced this cell\'s previous auto-detected format — verify the reading against a known load.',
                    });
                } else if (ev.type === 'user-disagrees') {
                    console.warn(`[CALIBRATION] Tag ${ev.tag}: userData disagrees with bundled config — using userData`, { user: ev.user, bundled: ev.bundled });
                }
            }

            this.calibrationConfig = { ...this.calibrationConfig, ...merged };
            console.log(`[CALIBRATION] Loaded config (bundled: ${bundledPath || 'none'}, user: ${fs.existsSync(userDataPath) ? userDataPath : 'none'}):`, this.calibrationConfig);
        } catch (err) {
            console.error('[CALIBRATION] Failed to load calibration config:', err);
            // If parsing failed, the file may be corrupted. Back it up and start fresh.
            if (err instanceof SyntaxError) {
                try {
                    const userDataPath = this.calibrationUserPath();
                    if (fs.existsSync(userDataPath)) {
                        const backupPath = userDataPath + '.corrupted.' + Date.now();
                        fs.renameSync(userDataPath, backupPath);
                        console.warn(`[CALIBRATION] Corrupted config backed up to: ${backupPath}`);
                    }
                } catch (backupErr) {
                    console.error('[CALIBRATION] Failed to backup corrupted config:', backupErr);
                }
            }
        }
    }

    autoDetectTag(tagHex, samples) {
        // Endianness is inherited from known tags; the unit is always scored from
        // this tag's own samples (see calibration.detectTagFormat).
        const { consensus, bestCombo, bestScore, config } = calibration.detectTagFormat(this.calibrationConfig, tagHex, samples);
        if (consensus) {
            console.log(`[AUTO-DETECT] Tag ${tagHex}: inheriting ${consensus.useFloatLE ? 'LE' : 'BE'} endianness from known tags`);
        }

        console.log(`[AUTO-DETECT] Tag ${tagHex}: detected ${bestCombo.label} (score: ${bestScore.toFixed(1)})`);
        console.log(`[AUTO-DETECT] Config for ${tagHex}:`, config);

        // Apply immediately
        this.calibrationConfig[tagHex] = { ...config, ...(this.calibrationConfig[tagHex] || {}) };

        // Persist to calibration.json
        this.saveCalibration();

        // Tell the operator: an unconfirmed unit guess on a load reading is a
        // wrong-certificate risk, not a detail for the console log. Queued so
        // it survives firing before the window/view exists.
        this.queueUnitNotice({
            tag: tagHex,
            label: bestCombo.label,
            unit: bestCombo.skipTonnesConversion ? 'raw (lbs)' : 'tonnes → lbs',
        });
    }

    getKnownFormatConsensus(excludeTag) {
        return calibration.getKnownFormatConsensus(this.calibrationConfig, excludeTag);
    }

    saveCalibration() {
        try {
            // Always save to userData, but only the USER-origin entries —
            // bundled entries stay in the shipped file so installer updates to
            // them keep taking effect on this machine.
            const savePath = this.calibrationUserPath();
            const userOnly = calibration.userOnlyEntries(this.calibrationConfig);
            writeFileAtomic(savePath, JSON.stringify(userOnly, null, 4));
            console.log(`[CALIBRATION] Saved config to ${savePath}`);
        } catch (err) {
            console.error('[CALIBRATION] Failed to save calibration config:', err);
        }
    }

    open(devicePath) {
        try {
            if (this.device) this.close();
            this.device = new this.HID.HID(devicePath);

            this.device.on('data', (data) => {
                this.parsePacket(data);
            });

            this.device.on('error', (err) => {
                console.error('HID Device Error:', err);
                this.close();
                // node-hid permanently stops reading after an 'error' event, but
                // if the dongle is still enumerated (sleep/resume, USB hiccup)
                // the scan loop's status never changes, so nothing ever reopens
                // the device: acquisition stalls forever while the UI says
                // "Connected". Flip the status so the next 2s scan re-opens and
                // resumes polling/logging, and tell the renderer meanwhile.
                this.onDeviceLost();
            });

            console.log('T24 Device opened.');
        } catch (err) {
            console.error('Failed to open T24 device:', err);
            // scanForDongle flips deviceStatus to 'connected' BEFORE calling
            // open(); if the open fails (device still re-enumerating after
            // sleep/resume, EBUSY) nothing would ever retry — status shows
            // Connected with no device forever. Flip back so the 2s scan
            // keeps retrying until the open actually succeeds.
            try {
                this.onDeviceLost();
            } catch (e) { /* module bindings not initialized yet */ }
        }
    }

    close() {
        this.stopKeepAwake();
        if (this.device) {
            try {
                this.device.close();
            } catch (e) { }
            this.device = null;
        }
    }

    startKeepAwake() {
        console.log('Sending T24 Telemetry Wake Burst...');

        // 1. Initial Wake Burst (Helpful for modules with short wake-listening windows)
        let burstCount = 0;
        const burstTimer = setInterval(() => {
            this.sendWakeBroadcast();
            burstCount++;
            if (burstCount >= WAKE_BURST_COUNT) clearInterval(burstTimer);
        }, WAKE_BURST_INTERVAL_MS);

        if (this.keepAwakeTimer) return;

        console.log('Starting T24 Telemetry Maintenance pulse (65-byte buffers)...');

        // 2. Continuous Maintenance — LOG100-style aggressive keep-awake
        //    Sends stay-awake + wake-up broadcasts AND direct polls to all known tags
        this.keepAwakeTimer = setInterval(() => {
            if (this.device) {
                try {
                    // Stay Awake + Wake Up broadcast (current group)
                    this.device.write(packet.buildControlPacket(CMD_STAY_AWAKE, this.groupId));
                    this.device.write(packet.buildControlPacket(CMD_WAKE_UP, this.groupId));

                    // Send to Group 0 as well if not already on Group 0
                    if (this.groupId !== DEFAULT_GROUP_ID) {
                        this.device.write(packet.buildControlPacket(CMD_STAY_AWAKE, DEFAULT_GROUP_ID));
                        this.device.write(packet.buildControlPacket(CMD_WAKE_UP, DEFAULT_GROUP_ID));
                    }

                    // Tag-specific polling is handled by startPolling() separately
                } catch (err) {
                    console.error('Stay-awake failed:', err);
                }
            }
        }, KEEP_AWAKE_INTERVAL_MS);
    }

    manualWake() {
        if (!this.device) return;
        if (this.manualWakeActive) return; // Prevent overlapping bursts
        this.manualWakeActive = true;
        console.log('User initiated MANUAL WAKE-UP burst (Global + Selected Group)...');
        let burstCount = 0;
        const burstTimer = setInterval(() => {
            // Send to selected group
            this.sendWakeBroadcast(this.groupId);
            // Also send to Group 0 (Global Wake) just in case
            if (this.groupId !== DEFAULT_GROUP_ID) {
                this.sendWakeBroadcast(DEFAULT_GROUP_ID);
            }
            burstCount++;
            if (burstCount >= WAKE_BURST_COUNT) {
                clearInterval(burstTimer);
                this.manualWakeActive = false;
                console.log('Manual wake burst complete.');
            }
        }, WAKE_BURST_INTERVAL_MS);
    }

    sendWakeBroadcast(groupId = this.groupId) {
        if (!this.device) return;
        try {
            this.device.write(packet.buildControlPacket(CMD_WAKE_UP, groupId));
        } catch (e) { }
    }

    stopKeepAwake() {
        if (this.keepAwakeTimer) {
            clearInterval(this.keepAwakeTimer);
            this.keepAwakeTimer = null;
            console.log('Stopped Keep Awake signals.');
        }
    }

    startPolling(tags) {
        this.stopPolling();
        this.pollTags = tags.filter(t => t !== null);
        if (this.pollTags.length === 0) return;

        // Also poll all previously discovered tags so they stay active and visible
        const allKnownTags = new Set([...this.pollTags, ...this.lastValues.keys()]);

        console.log(`Starting active polling for tags: ${[...allKnownTags].join(', ')}`);
        this.pollTimer = setInterval(() => {
            if (!this.device) return;
            // Re-check for newly discovered tags each interval
            const currentTags = new Set([...this.pollTags, ...this.lastValues.keys()]);
            currentTags.forEach(tag => {
                try {
                    this.device.write(packet.buildPollPacket(tag));
                } catch (err) {
                    console.error('Polling error:', err);
                }
            });
        }, POLL_INTERVAL_MS);
    }

    stopPolling() {
        if (this.pollTimer) {
            clearInterval(this.pollTimer);
            this.pollTimer = null;
            console.log('Stopped active polling.');
        }
    }

    startSafetyLog(intervalMs = 0, preserve = false) {
        this.isLogging = true;
        this.firstTimestamp = null;
        this.logInterval = intervalMs;
        this.lastLoggedTimestamps.clear();
        if (preserve) {
            // Resuming a recovered session: keep appending to the existing log,
            // with Elapsed continuous from its first sample. Skip unparseable
            // lines (a truncated line is exactly why we may be resuming).
            // NEVER archive in preserve mode — when the recovery came from the
            // autosave fallback (no safety log on disk), archiving here would
            // move the just-recovered data's only on-disk copy out of reach
            // for the 60s until the first new autosave tick.
            if (fs.existsSync(this.logFilePath)) {
                try {
                    for (const line of fs.readFileSync(this.logFilePath, 'utf-8').split('\n')) {
                        if (!line.trim()) continue;
                        try { this.firstTimestamp = JSON.parse(line).timestamp || null; break; } catch (e) { }
                    }
                } catch (e) { }
            }
        } else {
            archiveSafetyLogFile(this.logFilePath);
            // A leftover rolling autosave belongs to a previous session that
            // never saved cleanly. Archive it before this session's 60s ticks
            // overwrite the only copy.
            archiveAutosaveFile(this.autosavePath);
        }
        this.updatePowerSaveBlocker();

        // Auto-enable keep-awake during logging
        this.wasKeepAwakeBeforeLog = !!this.keepAwakeTimer;
        if (!this.keepAwakeTimer) {
            this.startKeepAwake();
            console.log('[T24] Auto-enabled keep-awake for logging session.');
        }

        // Start watchdog: detect silent tags and aggressively wake them
        this.lastPacketTimes = new Map();
        this.startWatchdog();

        console.log('Safety Log started.');
    }

    stopSafetyLog() {
        this.isLogging = false;
        this.firstTimestamp = null;
        this.stopWatchdog();
        // Restore keep-awake to previous state
        if (!this.wasKeepAwakeBeforeLog && this.keepAwakeTimer) {
            this.stopKeepAwake();
            console.log('[T24] Auto-disabled keep-awake after logging session.');
        }
        // Release the PC-sleep blocker only if Keep Awake isn't still holding it.
        this.updatePowerSaveBlocker();
        console.log('Safety Log stopped.');
    }

    // Keep the Windows PC awake whenever the sensors are being kept awake OR a
    // recording is in progress. Both the "Keep Awake" checkbox and logging route
    // through here, so the two never fight over the single powerSaveBlocker handle:
    // the blocker stays on as long as at least one of them still wants it, and is
    // released only once neither does. Call this after any change to keepAwakeTimer
    // or isLogging.
    updatePowerSaveBlocker() {
        const powerSaveBlocker = this.powerSaveBlocker;
        if (!powerSaveBlocker) return;
        const shouldBlock = this.keepAwakeTimer !== null || this.isLogging;
        if (shouldBlock) {
            if (this.powerSaveId === null || !powerSaveBlocker.isStarted(this.powerSaveId)) {
                this.powerSaveId = powerSaveBlocker.start('prevent-app-suspension');
                console.log(`[T24] Power save blocker started: ${this.powerSaveId}`);
            }
        } else if (this.powerSaveId !== null) {
            if (powerSaveBlocker.isStarted(this.powerSaveId)) {
                powerSaveBlocker.stop(this.powerSaveId);
                console.log(`[T24] Power save blocker stopped: ${this.powerSaveId}`);
            }
            this.powerSaveId = null;
        }
    }

    // LOG100-style watchdog: timer-based logging + aggressive reconnection
    // Unlike packet-driven logging, this fires on an interval and uses last-known
    // values when transmitters are silent — matching Mantracourt LOG100 behavior.
    startWatchdog() {
        this.stopWatchdog();
        const SILENT_THRESHOLD_MS = 3000; // 3 seconds = tag considered timed out
        const WATCHDOG_INTERVAL_MS = 2000; // Check every 2 seconds

        this.watchdogTimer = setInterval(() => {
            if (!this.isLogging || !this.device) return;
            const now = Date.now();
            // Skip the round right after an event-loop stall (big synchronous
            // save): tags look silent only because the process froze — don't
            // inject synthetic heartbeats for a dropout that never happened.
            if (now - (this.lastTickAt || 0) > 2500) return;

            for (const [tag, lastTime] of (this.lastPacketTimes || new Map())) {
                const silentMs = now - lastTime;

                if (silentMs > SILENT_THRESHOLD_MS) {
                    // Tag is silent — LOG100 behavior: use default/last-known value
                    // and aggressively try to wake the transmitter

                    // 1. Wake + poll for the silent tag (one pass to avoid USB flooding)
                    this.sendWakeBroadcast(this.groupId);
                    if (this.groupId !== DEFAULT_GROUP_ID) {
                        this.sendWakeBroadcast(DEFAULT_GROUP_ID);
                    }
                    try {
                        this.device.write(packet.buildControlPacket(CMD_STAY_AWAKE, this.groupId));
                    } catch (e) { }
                    try {
                        this.device.write(packet.buildPollPacket(tag));
                    } catch (e) { }

                    // 2. Emit heartbeat with last-known value (LOG100 "Default Value" behavior)
                    //    This keeps the recording continuous with no gaps.
                    //    Heartbeats are SYNTHETIC — they repeat the last real reading, so
                    //    they must (a) carry the same tare/scale pipeline as real packets,
                    //    (b) carry tareOffset so the ZEROED badge doesn't flicker off, and
                    //    (c) be flagged so the renderer can distinguish them from measured
                    //    data (recorded rows keep the flag for auditability, and staleness
                    //    indicators ignore them so a radio dropout is visible live).
                    const win = this.getWindow();
                    if (this.lastValues.has(tag) && win && !win.isDestroyed()) {
                        const heartbeat = this.buildHeartbeat(tag, now);
                        win.webContents.send('live-data-packet', heartbeat);
                        // Forward heartbeat to companion
                        this.forwardToCompanion(heartbeat);
                    }

                    // Log timeout event periodically (not every second to avoid spam)
                    if (silentMs % 10000 < WATCHDOG_INTERVAL_MS) {
                        console.log(`[WATCHDOG] Tag ${tag} timed out (${(silentMs / 1000).toFixed(0)}s) — using last-known value, sending wake commands`);
                    }
                }
            }
        }, WATCHDOG_INTERVAL_MS);
        console.log('[WATCHDOG] LOG100-style watchdog started (2s interval, 3s timeout threshold).');
    }

    // Synthetic watchdog reading: last smoothed value through the same
    // tare → user-scale tail as a real packet, flagged synthetic.
    buildHeartbeat(tag, now) {
        let value = this.lastValues.get(tag);
        const tareOffset = this.tares.get(tag) || 0;
        value -= tareOffset;
        const cfg = this.calibrationConfig[tag] || {};
        if (cfg.scaleFactor === undefined) {
            value *= this.scaleFactors.get(tag) || 1.0;
        }
        return {
            tag: tag,
            value: value,
            tareOffset: tareOffset,
            timestamp: now,
            synthetic: true
        };
    }

    stopWatchdog() {
        if (this.watchdogTimer) {
            clearInterval(this.watchdogTimer);
            this.watchdogTimer = null;
            console.log('[WATCHDOG] Watchdog stopped.');
        }
    }

    clearSafetyLog() {
        archiveSafetyLogFile(this.logFilePath);
    }

    tare(tag) {
        if (this.lastValues.has(tag)) {
            this.tares.set(tag, this.lastValues.get(tag));
            console.log(`Tared tag ${tag} at value ${this.lastValues.get(tag).toFixed(2)}`);
            return true;
        }
        // No reading yet (e.g. Zero pressed right after app start, before the
        // first packet) — the old code silently no-op'd and the whole test then
        // recorded the rigging dead weight. Report failure so the UI can say so.
        console.warn(`[T24] Zero ignored for tag ${tag}: no reading received yet`);
        return false;
    }

    clearTare(tag) {
        this.tares.delete(tag);
        console.log(`Cleared tare for tag ${tag}`);
    }

    // Value pipeline (order matters — see packet.calibratedValue for steps 1-4):
    //   raw float → tonnes→lbs → −zeroOffset → ×calibration scaleFactor
    //   → sanity filter (non-finite or |v| > 1e6 dropped)
    //   → 10-sample moving average (buffer reset after a >3s per-tag gap,
    //     unless the main process itself stalled)
    //   → lastValues (what Zero/tare captures)
    //   → −tare → ×user scale factor (only when no calibration scaleFactor)
    parsePacket(data) {
        if (!packet.isDataPacket(data)) return;

        try {
            const tagHex = packet.readTagHex(data);

            // Auto-detect calibration for unknown tags
            if (!this.calibrationConfig[tagHex] && !this.autoDetectComplete.has(tagHex)) {
                if (!this.autoDetectBuffers.has(tagHex)) {
                    this.autoDetectBuffers.set(tagHex, []);
                    console.log(`[AUTO-DETECT] New unknown tag ${tagHex}, collecting samples...`);
                }
                const buf = this.autoDetectBuffers.get(tagHex);
                buf.push(Buffer.from(data));
                if (buf.length >= 10) {
                    this.autoDetectTag(tagHex, buf);
                    this.autoDetectComplete.add(tagHex);
                    this.autoDetectBuffers.delete(tagHex);
                } else {
                    return; // Don't emit packets until detection is complete
                }
            }

            const config = this.calibrationConfig[tagHex] || {};
            let value = packet.calibratedValue(data, config);

            if (!packet.isSaneValue(value)) {
                console.log(`[T24] Filtered out tag ${tagHex}: value=${value}`);
                return; // Skip this packet - it contains garbage data
            }

            // Smoothing Filter (Moving Average)
            // Use 10-sample buffer to smooth out jitter (Tag 6762 needs this)
            if (!this.sampleBuffers.has(tagHex)) {
                this.sampleBuffers.set(tagHex, []);
            }
            // After a per-tag silence gap (radio dropout, transmitter sleep,
            // dongle replug), discard the stale buffer: averaging up to 9
            // pre-gap samples into the first fresh readings recorded a
            // never-measured ramp and attenuated real load changes.
            // Guard: when the 1s event-loop heartbeat is itself stale, the gap
            // came from the main process stalling on a big synchronous write —
            // the radio was fine, so keep the buffers.
            const nowMs = Date.now();
            if (!this.lastSampleTimes) this.lastSampleTimes = new Map();
            const lastSampleAt = this.lastSampleTimes.get(tagHex) || 0;
            const loopStalled = nowMs - (this.lastTickAt || 0) > 2500;
            if (lastSampleAt && nowMs - lastSampleAt > 3000 && !loopStalled) {
                this.sampleBuffers.set(tagHex, []);
                console.log(`[T24] Tag ${tagHex}: cleared smoothing buffer after ${((nowMs - lastSampleAt) / 1000).toFixed(1)}s gap`);
            }
            this.lastSampleTimes.set(tagHex, nowMs);
            const buffer = this.sampleBuffers.get(tagHex);
            buffer.push(value);
            if (buffer.length > SMOOTHING_BUFFER_SIZE) buffer.shift();

            // Use averaged value passing forward
            const sum = buffer.reduce((a, b) => a + b, 0);
            value = sum / buffer.length;

            this.lastValues.set(tagHex, value);

            // Apply Tare
            if (this.tares.has(tagHex)) {
                value -= this.tares.get(tagHex);
            }

            // Apply Scale Factor
            // A system calibration scale factor (config.scaleFactor) supersedes the
            // user-defined scale factor (this.scaleFactors) to avoid double-scaling.
            if (config.scaleFactor === undefined) {
                const userScale = this.scaleFactors.get(tagHex) || 1.0;
                value *= userScale;
            }

            const livePacket = {
                tag: tagHex,
                value: value,
                // How much this reading is being offset by an active Zero (tare), so the
                // UI can show it. 0 = not zeroed. The value above is already net of this.
                tareOffset: this.tares.get(tagHex) || 0,
                timestamp: Date.now()
            };

            // Track last packet time for watchdog
            if (this.lastPacketTimes) {
                this.lastPacketTimes.set(tagHex, Date.now());
            }

            this.sendToWindow('live-data-packet', livePacket);

            // Forward to companion server for mobile phones
            this.forwardToCompanion(livePacket);

            // Persistence: Safety Log (Throttled by interval)
            if (this.isLogging) {
                const lastLog = this.lastLoggedTimestamps.get(tagHex) || 0;
                if (livePacket.timestamp - lastLog >= this.logInterval) {
                    if (this.firstTimestamp === null) this.firstTimestamp = livePacket.timestamp;
                    const logEntry = {
                        ...livePacket,
                        "Elapsed (ms)": livePacket.timestamp - this.firstTimestamp
                    };
                    // The safety log is the crash-recovery net: an append failure
                    // (disk full, AV lock, permissions) must NOT be swallowed with
                    // the malformed-packet errors — surface it to the operator.
                    try {
                        fs.appendFileSync(this.logFilePath, JSON.stringify(logEntry) + '\n');
                        this.lastLoggedTimestamps.set(tagHex, livePacket.timestamp);
                        this.safetyLogHealthy = true;
                    } catch (writeErr) {
                        this.reportSafetyLogFailure(writeErr);
                    }
                }
            }
        } catch (err) {
            // Silently fail if buffer reading fails (wrong packet format)
        }
    }

    // Tell the renderer the crash-recovery log is failing, at most once per 30s,
    // so the operator sees a persistent warning instead of a silent dead net.
    reportSafetyLogFailure(err) {
        const now = Date.now();
        if (this.safetyLogHealthy !== false || now - (this.lastSafetyLogErrorAt || 0) > 30000) {
            this.safetyLogHealthy = false;
            this.lastSafetyLogErrorAt = now;
            this.lastSafetyLogError = { message: err.message, timestamp: now };
            console.error('[SAFETY-LOG] Append failed:', err.message);
            this.sendToWindow('safety-log-error', this.lastSafetyLogError);
        }
    }

    setGroupId(groupId) {
        this.groupId = groupId;
        console.log(`T24 Group ID set to: ${groupId}`);
    }

    loadScaleFactors(scaleFactorsObj) {
        // Load scale factors from settings object { "6762": 0.01, "2075": 1.0, ... }
        this.scaleFactors.clear();
        if (scaleFactorsObj) {
            Object.entries(scaleFactorsObj).forEach(([tag, factor]) => {
                this.scaleFactors.set(tag, factor);
            });
            console.log(`Loaded ${this.scaleFactors.size} scale factors from settings`);
        }
    }

    // Stop the event-loop heartbeat timer (tests; the app never needs this).
    dispose() {
        clearInterval(this.tickTimer);
    }
}

module.exports = T24Reader;
