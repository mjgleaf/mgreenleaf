// Certificate registry (auto-numbering). Certificate numbers are printed on
// delivered certificates, so they must NEVER be reissued: a missing or corrupt
// registry is restored from its rolling .bak before ever resetting to 0.
const fs = require('fs');
const { writeFileAtomic, backupCorruptFile, restoreFromBak } = require('./atomic');

function formatCertNumber(year, n) {
    return `HW-${year}-${String(n).padStart(4, '0')}`;
}

function createCertRegistry(certRegistryPath) {
    function load() {
        try {
            if (fs.existsSync(certRegistryPath)) {
                return JSON.parse(fs.readFileSync(certRegistryPath, 'utf8'));
            }
            // Missing file: check the rolling backup before resetting to 0 —
            // a reset reissues certificate numbers already printed on
            // delivered certificates. restoreFromBak also re-materializes
            // the file so the restore isn't one-shot.
            const restored = restoreFromBak(certRegistryPath, 'CERT-REGISTRY');
            if (restored) return restored;
        } catch (e) {
            console.error('[CERT-REGISTRY] Load failed:', e);
            if (e instanceof SyntaxError) backupCorruptFile(certRegistryPath, 'CERT-REGISTRY');
            const restored = restoreFromBak(certRegistryPath, 'CERT-REGISTRY');
            if (restored) return restored;
        }
        return { lastNumber: 0, certs: [] };
    }

    function save(registry) {
        try {
            writeFileAtomic(certRegistryPath, JSON.stringify(registry, null, 2), { backupIntervalMs: 24 * 60 * 60 * 1000 });
        } catch (e) { console.error('[CERT-REGISTRY] Save failed:', e); }
    }

    function nextNumber(now = new Date()) {
        const registry = load();
        const year = now.getFullYear();
        registry.lastNumber = (registry.lastNumber || 0) + 1;
        const certNo = formatCertNumber(year, registry.lastNumber);
        save(registry);
        return certNo;
    }

    function register({ certNo, jobName, customer, testDate, template, result }) {
        const registry = load();
        registry.certs = registry.certs || [];
        // Avoid duplicates
        const existing = registry.certs.findIndex(c => c.certNo === certNo);
        const entry = { certNo, jobName, customer, testDate, template, result, issuedAt: new Date().toISOString() };
        if (existing >= 0) {
            registry.certs[existing] = entry;
        } else {
            registry.certs.push(entry);
        }
        save(registry);
        return { success: true };
    }

    function list() {
        const registry = load();
        return registry.certs || [];
    }

    return { load, save, nextNumber, register, list };
}

module.exports = { createCertRegistry, formatCertNumber };
