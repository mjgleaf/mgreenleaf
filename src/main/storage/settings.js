// settings.json: user settings merged over defaults (.env → bundled
// config/app-defaults.json → built-in). Credentials are encrypted at rest with
// safeStorage.
const { app, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const { getDataPath } = require('../paths');
const { DEFAULT_GROUP_ID } = require('../config/hardware');

// Keys that contain sensitive credentials — encrypted with safeStorage.
// 'chrPassword' is kept (C.H. Robinson code is gone) so a value an older
// version saved stays encrypted at rest when settings are re-saved.
// 'openaiKey' is kept for the same reason (AI moved to Claude in 2.0).
const SENSITIVE_KEYS = ['anthropicKey', 'openaiKey', 'chrPassword', 'geotabPassword'];

function encryptValue(value) {
    if (!value || !safeStorage.isEncryptionAvailable()) return value;
    try {
        return safeStorage.encryptString(value).toString('base64');
    } catch (e) {
        console.error('Failed to encrypt value:', e);
        return value;
    }
}

function decryptValue(value) {
    if (!value || !safeStorage.isEncryptionAvailable()) return value;
    try {
        const buffer = Buffer.from(value, 'base64');
        return safeStorage.decryptString(buffer);
    } catch (e) {
        // Value may not be encrypted yet (pre-migration) — return as-is
        return value;
    }
}

function loadBundledDefaults() {
    try {
        const bundledPath = app.isPackaged
            ? path.join(process.resourcesPath, 'app-defaults.json')
            : path.resolve(__dirname, '../../../config/app-defaults.json');
        if (fs.existsSync(bundledPath)) {
            return JSON.parse(fs.readFileSync(bundledPath, 'utf-8'));
        }
    } catch (e) {
        console.error('[SETTINGS] Failed to load bundled defaults:', e);
    }
    return {};
}

function loadSettings() {
    const settingsPath = getDataPath('settings.json');
    let saved = {};
    if (fs.existsSync(settingsPath)) {
        try {
            saved = JSON.parse(fs.readFileSync(settingsPath, 'utf-8'));
        } catch (e) {
            console.error('Failed to parse settings:', e);
            // Back up corrupted settings file
            if (e instanceof SyntaxError) {
                try {
                    const backupPath = settingsPath + '.corrupted.' + Date.now();
                    fs.renameSync(settingsPath, backupPath);
                    console.warn(`[SETTINGS] Corrupted settings backed up to: ${backupPath}`);
                } catch (be) { }
            }
        }
    }

    // Values bundled with the app at build time (config/app-defaults.json).
    // Used as a fallback when the user has no saved settings and no .env is present.
    const bundled = loadBundledDefaults();

    // Default configuration (from .env, bundled defaults, or reasonable defaults)
    const defaults = {
        clientId: process.env.AZURE_CLIENT_ID || bundled.clientId || '',
        tenantId: process.env.AZURE_TENANT_ID || bundled.tenantId || '',
        sharepointSite: bundled.sharepointSite || 'https://hydrowates.sharepoint.com/sites/Hydro-WatesFiles',
        leadListName: bundled.leadListName || 'Lead List',
        anthropicKey: process.env.ANTHROPIC_API_KEY || bundled.anthropicKey || '',
        t24GroupId: DEFAULT_GROUP_ID,
        t24ScaleFactors: {},
        t24TagNames: {}, // tag hex -> friendly name (e.g. "58E3": "LL-1053")
        // Geotab Credentials
        geotabServer: process.env.VITE_GEOTAB_SERVER || bundled.geotabServer || 'my.geotab.com',
        geotabDatabase: process.env.VITE_GEOTAB_DATABASE || bundled.geotabDatabase || '',
        geotabUsername: process.env.VITE_GEOTAB_USERNAME || bundled.geotabUsername || '',
        geotabPassword: process.env.VITE_GEOTAB_PASSWORD || bundled.geotabPassword || '',
    };

    // Return defaults merged with saved user settings
    const merged = { ...defaults, ...saved };

    // Decrypt sensitive fields
    for (const key of SENSITIVE_KEYS) {
        if (merged[key]) {
            merged[key] = decryptValue(merged[key]);
        }
    }

    console.log('[Geotab Debug] loadSettings merged result:', {
        server: merged.geotabServer,
        database: merged.geotabDatabase,
        username: merged.geotabUsername,
        password: merged.geotabPassword ? '********' : 'MISSING'
    });
    return merged;
}

// Write settings.json (sensitive fields encrypted). Applying the new values to
// the reader / Geotab is done by the settings IPC handler.
function writeSettings(settings) {
    const settingsPath = getDataPath('settings.json');

    // Encrypt sensitive fields before writing to disk
    const toSave = { ...settings };
    for (const key of SENSITIVE_KEYS) {
        if (toSave[key]) {
            toSave[key] = encryptValue(toSave[key]);
        }
    }
    fs.writeFileSync(settingsPath, JSON.stringify(toSave, null, 2));
}

module.exports = { SENSITIVE_KEYS, encryptValue, decryptValue, loadBundledDefaults, loadSettings, writeSettings };
