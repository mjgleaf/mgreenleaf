// Hooks the companion server (phone PWA) into the rest of the main process:
// leak persistence + email, phase markers, photo persistence.
const fs = require('fs');
const path = require('path');
const ctx = require('../context');
const { userDataPath } = require('../paths');
const { loadLeaksFromDisk, saveLeaksToDisk } = require('../storage/leaks');
const { sendLeakEmail } = require('../microsoft/leak-email');

function sendToWindow(channel, payload) {
    const { mainWindow } = ctx;
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(channel, payload);
        return true;
    }
    return false;
}

function wireCompanion(companionServer) {
    companionServer.setLeaks(loadLeaksFromDisk());
    companionServer.onLeaksChanged = (leaks) => { saveLeaksToDisk(leaks); };

    companionServer.onMarkerToggle = (phase) => {
        // Return whether the marker can actually land: /api/marker used to return
        // 200 unconditionally, so a tap after Stop (or with no window) was silently
        // dropped while the phone showed success. A false here becomes an HTTP 409
        // that triggers the PWA's failure alert.
        if (!ctx.t24Reader.isLogging) return false;
        return sendToWindow('companion-marker-toggle', phase);
    };

    // When a phone sends a photo, persist it to disk and notify the renderer.
    // Photos previously lived only in RAM + React state, so an app restart
    // silently destroyed every field photo the crew had taken.
    const companionPhotosDir = userDataPath('companion-photos');
    // index.json lists the photos currently shown in OSCAR (file + timestamp + GPS),
    // so they come back after a restart. "Clear" empties the index but keeps the
    // image files on disk as an archive.
    const indexFile = path.join(companionPhotosDir, 'index.json');
    const readIndex = () => {
        try { return JSON.parse(fs.readFileSync(indexFile, 'utf8')) || []; } catch { return []; }
    };
    const writeIndex = (entries) => {
        try {
            if (!fs.existsSync(companionPhotosDir)) fs.mkdirSync(companionPhotosDir, { recursive: true });
            fs.writeFileSync(indexFile, JSON.stringify(entries.slice(-companionServer.maxPhotos), null, 2));
        } catch (e) { console.error('[COMPANION] Photo index save failed:', e.message); }
    };
    try {
        const restored = [];
        for (const e of readIndex()) {
            const f = path.join(companionPhotosDir, path.basename(e.file || ''));
            if (!e.file || !fs.existsSync(f)) continue;
            const ext = path.extname(f).slice(1).toLowerCase();
            const mime = ext === 'jpg' ? 'jpeg' : ext;
            restored.push({ dataUrl: `data:image/${mime};base64,${fs.readFileSync(f).toString('base64')}`, timestamp: e.timestamp, gps: e.gps || null });
        }
        companionServer.photos.push(...restored);
    } catch (e) { console.error('[COMPANION] Photo restore failed:', e.message); }
    const origClear = companionServer.clearPhotos.bind(companionServer);
    companionServer.clearPhotos = () => { origClear(); writeIndex([]); };

    companionServer.onPhotoReceived = (photo) => {
        try {
            const m = /^data:image\/(\w+);base64,(.+)$/s.exec(photo.dataUrl || '');
            if (m) {
                if (!fs.existsSync(companionPhotosDir)) fs.mkdirSync(companionPhotosDir, { recursive: true });
                const stamp = new Date(photo.timestamp || Date.now()).toISOString().replace(/[:.]/g, '-');
                const ext = m[1].toLowerCase() === 'jpeg' ? 'jpg' : m[1].toLowerCase();
                const file = path.join(companionPhotosDir, `photo-${stamp}.${ext}`);
                fs.writeFile(file, Buffer.from(m[2], 'base64'), (err) => {
                    if (err) { console.error('[COMPANION] Photo save to disk failed:', err.message); return; }
                    console.log(`[COMPANION] Photo saved to ${file}`);
                    writeIndex([...readIndex(), { file: path.basename(file), timestamp: photo.timestamp || Date.now(), gps: photo.gps || null }]);
                });
            }
        } catch (e) {
            console.error('[COMPANION] Photo persistence error:', e.message);
        }
        sendToWindow('companion-photo-received', photo);
    };

    // When a phone logs a leak, notify the renderer and email warehouse ops
    companionServer.onLeakReceived = (leak) => {
        sendToWindow('companion-leak-received', leak);
        sendLeakEmail(leak);
    };
}

module.exports = { wireCompanion };
