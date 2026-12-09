// Certificate e-mails that could not be sent because the computer was offline.
// Each queued e-mail is one JSON file (the complete Graph message, PDF
// included) so nothing is lost if OSCAR closes before the connection returns.
const fs = require('fs');
const path = require('path');

// True for errors that mean "no connection", as opposed to the service
// refusing the message (which must be shown to the technician instead).
function isNetworkError(err) {
    const s = `${err?.code || ''} ${err?.cause?.code || ''} ${err?.message || ''} ${err?.cause?.message || ''}`;
    return /ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH|UND_ERR_CONNECT|fetch failed|network|getaddrinfo|socket hang up|ClientAuthError.*(network|endpoints_resolution)/i.test(s);
}

function createOutbox(dir, send) {
    const ensure = () => fs.mkdirSync(dir, { recursive: true });

    function list() {
        try {
            return fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort().map(f => {
                try {
                    const item = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
                    return { file: f, ...item };
                } catch { return null; }
            }).filter(Boolean);
        } catch { return []; }
    }

    function enqueue(message, saveToSentItems = true) {
        ensure();
        const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const item = { id, queuedAt: new Date().toISOString(), saveToSentItems, message };
        fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify(item));
        return item;
    }

    function summary() {
        return list().map(i => ({
            id: i.id, queuedAt: i.queuedAt, subject: i.message?.subject || '',
            to: (i.message?.toRecipients || []).map(r => r.emailAddress?.address).join(', '),
        }));
    }

    // Try every queued e-mail once. Stops at the first network failure (still
    // offline); a refusal from the service is reported and the e-mail kept.
    let running = null;
    async function flush() {
        if (running) return running;
        running = (async () => {
            const sent = []; const failed = [];
            let offline = false;
            for (const item of list()) {
                try {
                    const resp = await send(item.message, { saveToSentItems: item.saveToSentItems !== false });
                    if (resp && resp.ok === false) {
                        const text = typeof resp.text === 'function' ? await resp.text() : '';
                        failed.push({ subject: item.message?.subject, error: `Email service error ${resp.status}: ${String(text).slice(0, 200)}` });
                        continue;
                    }
                    fs.unlinkSync(path.join(dir, item.file));
                    sent.push({ subject: item.message?.subject, to: (item.message?.toRecipients || []).map(r => r.emailAddress?.address).join(', ') });
                } catch (err) {
                    if (isNetworkError(err)) { offline = true; break; }
                    failed.push({ subject: item.message?.subject, error: err?.message || String(err) });
                }
            }
            return { sent, failed, offline, remaining: list().length };
        })();
        try { return await running; } finally { running = null; }
    }

    return { enqueue, list, summary, flush };
}

module.exports = { createOutbox, isNetworkError };
