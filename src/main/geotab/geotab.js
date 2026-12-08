// Geotab (fleet vehicles + ELD duty-status logs). Kept as its own module until
// it is decided whether OSCAR 2.0 keeps it (see docs/redesign/PLAN.md §6).
const fs = require('fs');
const axios = require('axios');
const { getDataPath } = require('../paths');
const { loadSettings } = require('../storage/settings');

// --- Geotab Logic ---
async function geotabAuthenticate(credentials) {
    const { server, database, username, password } = credentials;
    const response = await axios.post(`https://${server}/apiv1`, {
        method: "Authenticate",
        params: {
            database,
            userName: username,
            password
        }
    });

    if (response.data.error) throw new Error(response.data.error.message);

    // Save session
    const session = response.data.result;
    const sessionPath = getDataPath('geotab-session.json');
    fs.writeFileSync(sessionPath, JSON.stringify({
        server,
        database,
        credentials: session.credentials,
        path: session.path
    }, null, 2));

    return { success: true, user: session.user };
}

async function ensureGeotabSession() {
    const sessionPath = getDataPath('geotab-session.json');
    if (fs.existsSync(sessionPath)) {
        try {
            return JSON.parse(fs.readFileSync(sessionPath, 'utf-8'));
        } catch (e) {
            console.error('Failed to parse Geotab session, re-authenticating...');
        }
    }

    // Try to re-authenticate using settings
    const settings = loadSettings();
    console.log('[Geotab Debug] Loaded settings for auto-auth:', {
        server: settings.geotabServer,
        database: settings.geotabDatabase,
        username: settings.geotabUsername,
        password: settings.geotabPassword ? '********' : 'MISSING'
    });

    if (settings.geotabServer && settings.geotabDatabase && settings.geotabUsername && settings.geotabPassword) {
        console.log('Attempting automatic Geotab re-authentication...');
        const auth = await geotabAuthenticate({
            server: settings.geotabServer,
            database: settings.geotabDatabase,
            username: settings.geotabUsername,
            password: settings.geotabPassword
        });
        if (auth.success) {
            return JSON.parse(fs.readFileSync(sessionPath, 'utf-8'));
        }
    }
    throw new Error('Not authenticated with Geotab. Please check credentials in Settings.');
}

async function fetchGeotabVehicles() {
    try {
        const session = await ensureGeotabSession();
        const response = await axios.post(`https://${session.server}/apiv1`, {
            method: "Get",
            params: {
                typeName: "Device",
                credentials: session.credentials
            }
        });

        if (response.data.error) {
            if (response.data.error.name === 'DbUnavailableException' || response.data.error.name === 'InvalidUserException') {
                const sessionPath = getDataPath('geotab-session.json');
                if (fs.existsSync(sessionPath)) fs.unlinkSync(sessionPath);
                return await fetchGeotabVehicles(); // Recurse once
            }
            throw new Error(response.data.error.message);
        }
        saveGeotabVehiclesCache(response.data.result);
        return { success: true, vehicles: response.data.result };
    } catch (err) {
        console.error('Geotab Vehicles Error:', err.message);
        const cached = loadGeotabVehiclesCache();
        if (cached) {
            console.log('Returning cached Geotab vehicles for offline state.');
            return { success: true, vehicles: cached.vehicles, cached: true };
        }
        return { success: false, error: err.message };
    }
}

async function fetchGeotabELD(fromDate, toDate) {
    try {
        const session = await ensureGeotabSession();
        const response = await axios.post(`https://${session.server}/apiv1`, {
            method: "Get",
            params: {
                typeName: "DutyStatusLog",
                search: {
                    fromDate: fromDate || new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
                    toDate: toDate || new Date().toISOString()
                },
                credentials: session.credentials
            }
        });

        if (response.data.error) {
            if (response.data.error.name === 'DbUnavailableException' || response.data.error.name === 'InvalidUserException') {
                const sessionPath = getDataPath('geotab-session.json');
                if (fs.existsSync(sessionPath)) fs.unlinkSync(sessionPath);
                return await fetchGeotabELD(fromDate, toDate); // Recurse once
            }
            throw new Error(response.data.error.message);
        }
        saveGeotabELDCache(response.data.result);
        return { success: true, logs: response.data.result };
    } catch (err) {
        console.error('Geotab ELD Error:', err.message);
        const cached = loadGeotabELDCache();
        if (cached) {
            console.log('Returning cached Geotab ELD data for offline state.');
            return { success: true, logs: cached.logs, cached: true };
        }
        return { success: false, error: err.message };
    }
}

// --- Geotab Cache for Offline Use ---
function saveGeotabVehiclesCache(vehicles) {
    const cachePath = getDataPath('geotab-vehicles-cache.json');
    const cacheData = {
        timestamp: new Date().toISOString(),
        vehicles: vehicles
    };
    fs.writeFileSync(cachePath, JSON.stringify(cacheData, null, 2));
    console.log(`Geotab vehicles cache saved: ${vehicles.length} vehicles`);
}

function loadGeotabVehiclesCache() {
    const cachePath = getDataPath('geotab-vehicles-cache.json');
    if (fs.existsSync(cachePath)) {
        try {
            return JSON.parse(fs.readFileSync(cachePath, 'utf-8'));
        } catch (e) {
            console.error('Failed to load Geotab vehicles cache:', e);
            return null;
        }
    }
    return null;
}

function saveGeotabELDCache(logs) {
    const cachePath = getDataPath('geotab-eld-cache.json');
    const cacheData = {
        timestamp: new Date().toISOString(),
        logs: logs
    };
    fs.writeFileSync(cachePath, JSON.stringify(cacheData, null, 2));
    console.log(`Geotab ELD cache saved: ${logs.length} logs`);
}

function loadGeotabELDCache() {
    const cachePath = getDataPath('geotab-eld-cache.json');
    if (fs.existsSync(cachePath)) {
        try {
            return JSON.parse(fs.readFileSync(cachePath, 'utf-8'));
        } catch (e) {
            console.error('Failed to load Geotab ELD cache:', e);
            return null;
        }
    }
    return null;
}

module.exports = { geotabAuthenticate, ensureGeotabSession, fetchGeotabVehicles, fetchGeotabELD };
