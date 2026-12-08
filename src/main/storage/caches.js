// Offline caches for SharePoint data (job list, job-assigned certificate templates).
const fs = require('fs');
const { getDataPath } = require('../paths');
const { backupCorruptFile } = require('./atomic');

// --- Job Cache for Offline Use ---
function saveJobCache(jobs) {
    const cachePath = getDataPath('jobs-cache.json');
    const cacheData = {
        timestamp: new Date().toISOString(),
        jobs: jobs
    };
    fs.writeFileSync(cachePath, JSON.stringify(cacheData, null, 2));
    console.log(`Job cache saved: ${jobs.length} jobs at ${cacheData.timestamp}`);
}

function loadJobCache() {
    const cachePath = getDataPath('jobs-cache.json');
    if (fs.existsSync(cachePath)) {
        try {
            const data = JSON.parse(fs.readFileSync(cachePath, 'utf-8'));
            console.log(`Job cache loaded: ${data.jobs?.length || 0} jobs from ${data.timestamp}`);
            return data;
        } catch (e) {
            console.error('Failed to load job cache:', e);
            if (e instanceof SyntaxError) backupCorruptFile(cachePath, 'JOBS-CACHE');
            return null;
        }
    }
    return null;
}

// --- Job-Assigned Certificate Templates Cache for Offline Use ---
function saveTemplatesCache(templates) {
    const cachePath = getDataPath('templates-cache.json');
    const cacheData = {
        timestamp: new Date().toISOString(),
        templates: templates
    };
    fs.writeFileSync(cachePath, JSON.stringify(cacheData, null, 2));
    console.log(`Templates cache saved: ${templates.length} templates at ${cacheData.timestamp}`);
}

function loadTemplatesCache() {
    const cachePath = getDataPath('templates-cache.json');
    if (fs.existsSync(cachePath)) {
        try {
            const data = JSON.parse(fs.readFileSync(cachePath, 'utf-8'));
            console.log(`Templates cache loaded: ${data.templates?.length || 0} templates from ${data.timestamp}`);
            return data;
        } catch (e) {
            console.error('Failed to load templates cache:', e);
            if (e instanceof SyntaxError) backupCorruptFile(cachePath, 'TEMPLATES-CACHE');
            return null;
        }
    }
    return null;
}

module.exports = { saveJobCache, loadJobCache, saveTemplatesCache, loadTemplatesCache };
