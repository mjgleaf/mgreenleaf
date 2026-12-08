// SharePoint lists via Microsoft Graph: Lead List (jobs), Load Out List and
// HydroWates Inventory (equipment + attached certificates for phones).
const path = require('path');
const axios = require('axios');
const ctx = require('../context');
const { getAccessToken, getSharePointRestToken } = require('./auth');
const { loadSettings } = require('../storage/settings');
const { saveJobCache, loadJobCache } = require('../storage/caches');

const DEFAULT_SITE = 'https://hydrowates.sharepoint.com/sites/Hydro-WatesFiles';

// Look up a list field by any of several display/internal names (SharePoint
// internal column names vary: 'JobNumber' vs 'Job_x0020_Number' vs lookup columns).
function spFieldLookup(fields, names) {
    for (const name of names) {
        if (fields[name] !== undefined) {
            const v = fields[name];
            return (v && typeof v === 'object' && v.Value !== undefined) ? v.Value : v;
        }
        const clean = name.replace(/[^a-zA-Z0-9]/g, '');
        if (fields[clean] !== undefined) {
            const v = fields[clean];
            return (v && typeof v === 'object' && v.Value !== undefined) ? v.Value : v;
        }
    }
    const key = Object.keys(fields).find(k =>
        names.some(n => k.toLowerCase() === n.toLowerCase().replace(/ /g, ''))
    );
    if (key) {
        const v = fields[key];
        return (v && typeof v === 'object' && v.Value !== undefined) ? v.Value : v;
    }
    return undefined;
}

async function resolveSiteAndList(graphToken, sharepointSite, listDisplayName) {
    const config = { headers: { Authorization: `Bearer ${graphToken}` } };
    const urlObj = new URL(sharepointSite);
    const hostname = urlObj.hostname;
    const sitePath = urlObj.pathname.startsWith('/') ? urlObj.pathname : `/${urlObj.pathname}`;

    let siteId;
    try {
        const r = await axios.get(`https://graph.microsoft.com/v1.0/sites/${hostname}:${sitePath}`, config);
        siteId = r.data.id;
    } catch (e) {
        const r = await axios.get(`https://graph.microsoft.com/v1.0/sites?search=${path.basename(sitePath)}`, config);
        const found = r.data.value.find(s => s.name === path.basename(sitePath));
        if (!found) throw new Error(`Site ${sharepointSite} not found`);
        siteId = found.id;
    }

    const listsRes = await axios.get(`https://graph.microsoft.com/v1.0/sites/${siteId}/lists`, config);
    const list = listsRes.data.value.find(l => l.name === listDisplayName || l.displayName === listDisplayName);
    if (!list) {
        const names = listsRes.data.value.map(l => l.displayName || l.name).join(', ');
        throw new Error(`List "${listDisplayName}" not found. Available: ${names}`);
    }

    return { hostname, siteId, listId: list.id };
}

// --- Lead List (jobs) ---

// Map one Lead List item into the job object the renderer expects.
// `isFirst` only controls a one-off debug log of the field keys.
function mapLeadItem(item, isFirst) {
    const fields = item.fields || {};

    // Helper to find a field by various common SharePoint internal name patterns
    const getField = (displayNames) => {
        for (let name of displayNames) {
            if (fields[name] !== undefined) {
                const val = fields[name];
                if (val && typeof val === 'object' && val.Value) return val.Value;
                return val;
            }
            const cleanName = name.replace(/[^a-zA-Z0-9]/g, '');
            if (fields[cleanName] !== undefined) {
                const val = fields[cleanName];
                if (val && typeof val === 'object' && val.Value) return val.Value;
                return val;
            }
        }
        const key = Object.keys(fields).find(k =>
            displayNames.some(dn => k.toLowerCase() === dn.toLowerCase().replace(/ /g, ''))
        );
        if (key) {
            const val = fields[key];
            if (val && typeof val === 'object' && val.Value) return val.Value;
            return val;
        }
        return undefined;
    };

    if (isFirst) {
        console.log('[SP DEBUG] Sample field keys:', Object.keys(fields).join(', '));
    }

    // Resolve customer contact email. Try the known column names first, then fall
    // back to scanning every field value for the first email-looking string so we
    // still find it even if the Leads List column has an unexpected internal name.
    let contactEmail = getField([
        'ContactEmail', 'Contact Email', 'Contact_x0020_Email', 'CustomerEmail', 'Customer Email',
        'Email', 'EmailAddress', 'Email Address', 'Email_x0020_Address', 'ContactEmailAddress'
    ]);
    if (!contactEmail) {
        const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        for (const v of Object.values(fields)) {
            const candidate = (v && typeof v === 'object' && v.Value) ? v.Value : v;
            if (typeof candidate === 'string' && emailRe.test(candidate.trim())) {
                contactEmail = candidate.trim();
                break;
            }
        }
    }

    return {
        ...fields,
        id: item.id,
        QuoteNum: getField(['QuoteNum', 'Quote Number', 'Quote_x0023_', 'Title']),
        Customer: getField(['Customer', 'Client']),
        LeadCompany: getField(['LeadCompany', 'Company', 'Lead Company']),
        PODate: getField(['PODate', 'PO Date']),
        PONumber: getField(['PONumber', 'PONum', 'PO_x0020_Number', 'PurchaseOrder']),
        JobNum: getField(['JobNumber', 'Job_x0023_', 'Job Num']),
        ProjType: getField(['ProjType', 'Project Type', 'Type']),
        Status: getField(['Status', 'LeadStatus', 'JobStatus', 'Job_x0020_Status']),
        CompanyAddress: getField(['CompanyAddress', 'Company Address', 'Address', 'LeadAddress', 'Lead Address', 'BillingAddress', 'Billing Address', 'Address1', 'StreetAddress', 'Street Address', 'MainAddress']),
        ShipToAddress: getField(['ShipToAddress', 'Ship To Address', 'Ship_x0020_To_x0020_Address', 'ShipTo', 'ShippingAddress', 'Shipping Address', 'JobLocation', 'Job Location', 'Location']),
        ContactEmail: contactEmail || '',
        ContactName: getField(['ContactName', 'Contact Name', 'Contact_x0020_Name', 'Contact', 'CustomerContact', 'Customer Contact', 'AttentionTo', 'Attn']) || ''
    };
}

// Keep Project Type "Service" jobs with a "PO Received" indicator, newest first.
function filterServiceJobs(allItems) {
    const filteredItems = allItems.filter((item) => {
        const type = (item.ProjType || "").toString().trim().toLowerCase();
        const status = (item.Status || "").toString().trim().toLowerCase();
        const poNum = (item.PONumber || item.PONum || "").toString().trim();

        const isService = type === 'service';

        // Heuristic for "PO Received":
        // 1. Explicit status string
        // 2. Presence of a PO Number
        const isAwarded = status.includes('po received') || status.includes('awarded') || poNum.length > 0;

        return isService && isAwarded;
    });

    // Sort by ID descending (most recent first)
    filteredItems.sort((a, b) => parseInt(b.id) - parseInt(a.id));
    return filteredItems;
}

async function fetchLeadList() {
    console.log('Starting fetchLeadList...');
    const token = await getAccessToken(); // Now throws on error
    // Token valid if we get here

    const settings = loadSettings();
    const sharepointSite = settings.sharepointSite || 'https://oscarapp.sharepoint.com/sites/Production';
    const leadListName = settings.leadListName || 'Lead List';

    console.log('SharePoint Site:', sharepointSite);
    console.log('Lead List Name:', leadListName);

    const config = { headers: { Authorization: `Bearer ${token}` } };

    try {
        // 1. Get Site ID
        let siteId;
        const urlObj = new URL(sharepointSite);
        const hostname = urlObj.hostname;
        const sitePath = urlObj.pathname.startsWith('/') ? urlObj.pathname : `/${urlObj.pathname}`;

        console.log(`Getting Site ID for ${hostname}:${sitePath}...`);
        try {
            const siteResponse = await axios.get(`https://graph.microsoft.com/v1.0/sites/${hostname}:${sitePath}`, config);
            siteId = siteResponse.data.id;
            console.log('Site ID found via direct path:', siteId);
        } catch (e) {
            console.log('Direct path site lookup failed, trying search fallback...');
            const searchResponse = await axios.get(`https://graph.microsoft.com/v1.0/sites?search=${path.basename(sitePath)}`, config);
            const foundSite = searchResponse.data.value.find(s => s.name === path.basename(sitePath));
            if (!foundSite) {
                console.error('Site search failed to find matching site name.');
                throw new Error(`Site at ${sharepointSite} not found`);
            }
            siteId = foundSite.id;
            console.log('Site ID found via search:', siteId);
        }

        // 2. Get List ID
        console.log(`Getting List ID for "${leadListName}"...`);
        const listsResponse = await axios.get(`https://graph.microsoft.com/v1.0/sites/${siteId}/lists`, config);
        const list = listsResponse.data.value.find(l => l.name === leadListName || l.displayName === leadListName);

        if (!list) {
            const listNames = listsResponse.data.value.map(l => l.displayName || l.name).join(', ');
            console.error('Available lists:', listNames);
            throw new Error(`List "${leadListName}" not found. Available lists: ${listNames}`);
        }

        const listId = list.id;
        console.log('List ID found:', listId);

        // 3. Get Items (Expand fields to get actual data, sorted by most recent first)
        console.log('Fetching list items (expand=fields, orderby=lastModifiedDateTime desc)...');
        const itemsResponse = await axios.get(`https://graph.microsoft.com/v1.0/sites/${siteId}/lists/${listId}/items?expand=fields&$orderby=lastModifiedDateTime desc&$top=200`, config);

        console.log(`Total items fetched: ${itemsResponse.data.value.length}`);

        if (itemsResponse.data.value.length === 0) {
            console.warn('SharePoint returned 0 items. Check if the list name and permissions are correct.');
            return [];
        }

        const firstId = itemsResponse.data.value[0]?.id;
        const allItems = itemsResponse.data.value.map(item => mapLeadItem(item, item.id === firstId));

        const filteredItems = filterServiceJobs(allItems);

        console.log(`[BACKEND] Found ${filteredItems.length} service jobs. (Total: ${allItems.length})`);

        // Cache the results for offline use
        saveJobCache(filteredItems);

        return filteredItems;

    } catch (err) {
        const errorMsg = err.response?.data?.error?.message || err.message;

        console.error('SharePoint Fetch failed, trying cache:', errorMsg);
        const cached = loadJobCache();
        if (cached && cached.jobs) {
            console.log('Returning cached jobs for offline state.');
            return cached.jobs;
        }

        throw new Error(`SharePoint Error: ${errorMsg}`);
    }
}

// --- Load Out List + HydroWates Inventory (equipment + attached certificates) ---

async function fetchLoadOutItemsForJob(jobNum) {
    if (!jobNum) return [];
    const token = await getAccessToken();
    const settings = loadSettings();
    const sharepointSite = settings.sharepointSite || DEFAULT_SITE;
    const { siteId, listId } = await resolveSiteAndList(token, sharepointSite, 'Load Out List');

    const config = { headers: { Authorization: `Bearer ${token}` } };
    // Page through all items (200/page). Load Out lists are usually small per-job; we filter client-side
    // because SP internal column names vary ('JobNumber' vs 'Job_x0020_Number' vs lookup columns).
    let items = [];
    let nextUrl = `https://graph.microsoft.com/v1.0/sites/${siteId}/lists/${listId}/items?expand=fields&$top=200`;
    while (nextUrl) {
        const res = await axios.get(nextUrl, config);
        items = items.concat(res.data.value || []);
        nextUrl = res.data['@odata.nextLink'] || null;
    }

    const jobNumStr = String(jobNum).trim();
    const matches = items.filter(item => {
        const fields = item.fields || {};
        const raw = spFieldLookup(fields, ['JobNumber', 'Job Number', 'Job_x0020_Number', 'JobNum', 'Job_x0023_']);
        if (raw === undefined || raw === null) return false;
        return String(raw).trim() === jobNumStr;
    });

    return matches.map(item => {
        const fields = item.fields || {};
        return {
            id: item.id,
            serialNumber: spFieldLookup(fields, ['AssemblySN', 'SerialNumber', 'Serial Number', 'Serial_x0020_Number', 'Serial']),
            description: spFieldLookup(fields, ['Description', 'Title', 'ItemDescription', 'Item_x0020_Description']),
            wll: spFieldLookup(fields, ['WLL', 'SWL', 'Capacity']),
            quantity: spFieldLookup(fields, ['CartQty', 'Quantity', 'Qty']),
            fields
        };
    });
}

async function fetchInventoryCertsBySerial(serials) {
    // Returns Map<serial, [{ name, serverRelativeUrl, itemId }]> for each matched serial.
    const result = new Map();
    if (!serials || serials.length === 0) return result;

    const token = await getAccessToken();
    const settings = loadSettings();
    const sharepointSite = settings.sharepointSite || DEFAULT_SITE;
    const { hostname, siteId, listId } = await resolveSiteAndList(token, sharepointSite, 'HydroWates Inventory');

    const config = { headers: { Authorization: `Bearer ${token}` } };
    // Fetch all inventory items once; typically a few hundred rows. Page through.
    let items = [];
    let nextUrl = `https://graph.microsoft.com/v1.0/sites/${siteId}/lists/${listId}/items?expand=fields&$top=500`;
    while (nextUrl) {
        const res = await axios.get(nextUrl, config);
        items = items.concat(res.data.value || []);
        nextUrl = res.data['@odata.nextLink'] || null;
    }

    const wanted = new Set(serials.map(s => String(s).trim()).filter(Boolean));
    const bySerial = new Map();
    for (const item of items) {
        const fields = item.fields || {};
        const candidates = [
            spFieldLookup(fields, ['SerialNumber', 'Serial Number', 'Serial_x0020_Number']),
            spFieldLookup(fields, ['AssemblySerialNumber', 'Assembly Serial Number', 'AssemblySN']),
        ].filter(v => v !== undefined && v !== null).map(v => String(v).trim()).filter(Boolean);
        for (const key of candidates) {
            if (wanted.has(key) && !bySerial.has(key)) bySerial.set(key, item);
        }
    }
    console.log(`[INVENTORY] Matched ${bySerial.size} of ${wanted.size} serials against ${items.length} inventory items`);

    if (bySerial.size === 0) return result;

    // For attachments we need SharePoint REST (Graph v1 doesn't surface classic-list attachments).
    // Graph list IDs have the form "siteId,<siteGuid>,<listGuid>" — SP REST wants just the list GUID.
    const listGuid = (listId.includes(',') ? listId.split(',').pop() : listId).trim();
    const spToken = await getSharePointRestToken(hostname);
    const urlObj = new URL(sharepointSite);
    const sitePath = urlObj.pathname.startsWith('/') ? urlObj.pathname : `/${urlObj.pathname}`;
    const restBase = `https://${hostname}${sitePath}/_api/web`;

    for (const [serial, item] of bySerial.entries()) {
        try {
            const attRes = await axios.get(
                `${restBase}/lists(guid'${listGuid}')/items(${item.id})/AttachmentFiles`,
                { headers: { Authorization: `Bearer ${spToken}`, Accept: 'application/json;odata=nometadata' } }
            );
            const files = (attRes.data.value || []).map(f => ({
                name: f.FileName,
                serverRelativeUrl: f.ServerRelativeUrl,
                itemId: item.id
            }));
            result.set(serial, files);
        } catch (err) {
            console.warn(`[INVENTORY] Attachment fetch failed for serial ${serial} (item ${item.id}):`, err.response?.status, err.message);
            result.set(serial, []);
        }
    }

    return result;
}

function mimeFromFilename(name) {
    const ext = (name || '').toLowerCase().split('.').pop();
    const map = {
        pdf: 'application/pdf',
        png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
        txt: 'text/plain', csv: 'text/csv', html: 'text/html',
        xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    };
    return map[ext] || null;
}

async function downloadSharePointFile(hostname, serverRelativeUrl, sharepointSite, fileName) {
    const spToken = await getSharePointRestToken(hostname);
    const urlObj = new URL(sharepointSite);
    const sitePath = urlObj.pathname.startsWith('/') ? urlObj.pathname : `/${urlObj.pathname}`;
    const escaped = serverRelativeUrl.replace(/'/g, "''");
    const url = `https://${hostname}${sitePath}/_api/web/GetFileByServerRelativeUrl('${encodeURIComponent(escaped)}')/$value`;
    const res = await axios.get(url, {
        headers: { Authorization: `Bearer ${spToken}` },
        responseType: 'arraybuffer'
    });
    const serverMime = res.headers['content-type'] || '';
    // SharePoint often returns application/octet-stream — fall back to extension-based detection
    // so browsers render PDFs inline instead of prompting a download.
    const byName = mimeFromFilename(fileName);
    const mime = (byName || (serverMime && !serverMime.includes('octet-stream') ? serverMime : null)) || serverMime || 'application/octet-stream';
    return { buffer: Buffer.from(res.data), mime };
}

// Load Out items for a job, each with its Inventory certificates downloaded into
// the companion server's cert cache (served to phones at /api/cert/<id>).
async function fetchEquipmentForJob(event, jobNum) {
    const companionServer = ctx.companionServer;
    if (!jobNum) return [];
    console.log(`[EQUIPMENT] Fetching Load Out + certificates for JobNum ${jobNum}...`);
    const loadOut = await fetchLoadOutItemsForJob(jobNum);
    if (loadOut.length === 0) {
        console.log(`[EQUIPMENT] No Load Out items for job ${jobNum}`);
        companionServer.clearCertCache();
        return [];
    }

    const serials = loadOut.map(it => it.serialNumber).filter(Boolean);
    console.log(`[EQUIPMENT] Load Out: ${loadOut.length} items (${serials.length} with serials)`);
    const certsBySerial = await fetchInventoryCertsBySerial(serials);

    const settings = loadSettings();
    const sharepointSite = settings.sharepointSite || DEFAULT_SITE;
    const hostname = new URL(sharepointSite).hostname;

    companionServer.clearCertCache();

    const equipmentItems = [];
    for (const item of loadOut) {
        const certs = certsBySerial.get(String(item.serialNumber || '').trim()) || [];
        const certEntries = [];
        for (const cert of certs) {
            try {
                const { buffer, mime } = await downloadSharePointFile(hostname, cert.serverRelativeUrl, sharepointSite, cert.name);
                const certId = companionServer.addCertCache({ name: cert.name, buffer, mime });
                certEntries.push({ id: certId, name: cert.name, url: `/api/cert/${certId}` });
            } catch (err) {
                console.warn(`[EQUIPMENT] Failed to download cert "${cert.name}":`, err.message);
            }
        }
        equipmentItems.push({
            id: item.id,
            serialNumber: item.serialNumber || '',
            description: item.description || '',
            wll: item.wll || '',
            quantity: item.quantity || '',
            certificates: certEntries
        });
    }

    console.log(`[EQUIPMENT] Built ${equipmentItems.length} equipment items (${equipmentItems.reduce((n, e) => n + e.certificates.length, 0)} certs) for job ${jobNum}`);
    return equipmentItems;
}

module.exports = {
    spFieldLookup, resolveSiteAndList, mapLeadItem, filterServiceJobs, fetchLeadList,
    fetchLoadOutItemsForJob, fetchInventoryCertsBySerial, mimeFromFilename,
    downloadSharePointFile, fetchEquipmentForJob,
};
