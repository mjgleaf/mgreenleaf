// Customer Center session history + the rolling 60s recording autosave, stored as
// one JSON file per session under <userData>/sessions.
const fs = require('fs');
const path = require('path');
const { writeFileAtomic } = require('./atomic');

function createSessionStore(sessionsDir) {
    const autosaveFile = path.join(sessionsDir, '_autosave.json');

    function ensureDir() {
        if (!fs.existsSync(sessionsDir)) fs.mkdirSync(sessionsDir, { recursive: true });
    }

    function save({ name, data, meta }) {
        try {
            const id = `${Date.now()}-${name.replace(/[^a-zA-Z0-9]/g, '_')}`;
            const sessionFile = path.join(sessionsDir, `${id}.json`);
            writeFileAtomic(sessionFile, JSON.stringify({ name, data, meta, savedAt: new Date().toISOString() }));
            console.log(`[SESSIONS] Saved session: ${name} (${data.length} samples)`);
            return { success: true, id };
        } catch (err) {
            console.error('[SESSIONS] Save failed:', err);
            return { success: false, error: err.message };
        }
    }

    function list() {
        try {
            const files = fs.readdirSync(sessionsDir).filter(f => f.endsWith('.json')).sort().reverse();
            return files.map(f => {
                try {
                    const raw = fs.readFileSync(path.join(sessionsDir, f), 'utf8');
                    const session = JSON.parse(raw);
                    return { id: f.replace('.json', ''), name: session.name, savedAt: session.savedAt, meta: session.meta, sampleCount: session.data?.length || 0 };
                } catch (e) { return null; }
            }).filter(Boolean);
        } catch (err) { return []; }
    }

    function load(id) {
        try {
            const raw = fs.readFileSync(path.join(sessionsDir, `${id}.json`), 'utf8');
            return JSON.parse(raw);
        } catch (err) { return null; }
    }

    function remove(id) {
        try {
            fs.unlinkSync(path.join(sessionsDir, `${id}.json`));
            return { success: true };
        } catch (err) { return { success: false }; }
    }

    function autosave({ name, data, meta }) {
        try {
            // Atomic: a crash during the 60s tick must not destroy the previous
            // good snapshot — this file exists precisely to survive crashes.
            writeFileAtomic(autosaveFile, JSON.stringify({ name, data, meta, savedAt: new Date().toISOString() }));
            return { success: true };
        } catch (err) { return { success: false }; }
    }

    function loadAutosave() {
        try {
            if (!fs.existsSync(autosaveFile)) return null;
            const raw = fs.readFileSync(autosaveFile, 'utf8');
            return JSON.parse(raw);
        } catch (err) { return null; }
    }

    function clearAutosave() {
        try {
            if (fs.existsSync(autosaveFile)) fs.unlinkSync(autosaveFile);
            return { success: true };
        } catch (err) { return { success: false }; }
    }

    return { ensureDir, save, list, load, remove, autosave, loadAutosave, clearAutosave };
}

module.exports = { createSessionStore };
