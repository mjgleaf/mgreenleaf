// Render the currently-previewed certificate to PDF and email it via the signed-in
// Microsoft account (Graph /me/sendMail). The renderer must be in Preview mode when
// this is called; the email dialog itself is marked .no-print so it is excluded.
const ctx = require('../context');
const { printCertificateToPDF } = require('../export/pdf');
const { sendGraphMail, parseRecipients } = require('./mail');
const { createOutbox, isNetworkError } = require('./outbox');
const { userDataPath } = require('../paths');

let outbox = null;
function getOutbox() {
    if (!outbox) outbox = createOutbox(userDataPath('outbox'), sendGraphMail);
    return outbox;
}

async function handleEmailCertificate(event, opts) {
    const { to, cc, subject, body, fileName } = opts || {};
    if (!to || !to.trim()) {
        return { success: false, error: 'No recipient email address was provided.' };
    }
    if (!ctx.mainWindow) {
        return { success: false, error: 'Application window is not available.' };
    }

    try {
        const pdfData = await printCertificateToPDF();

        const safeName = (fileName || 'Certificate').replace(/[^a-zA-Z0-9_\- ]+/g, '_').trim() || 'Certificate';
        const toRecipients = parseRecipients(to);
        const ccRecipients = parseRecipients(cc);

        if (toRecipients.length === 0) {
            return { success: false, error: 'No valid recipient email address was provided.' };
        }

        const message = {
            subject: subject || 'Load Test Certificate',
            body: { contentType: 'HTML', content: (body || '').replace(/\n/g, '<br>') },
            toRecipients,
            ...(ccRecipients.length ? { ccRecipients } : {}),
            attachments: [{
                '@odata.type': '#microsoft.graph.fileAttachment',
                name: `${safeName}.pdf`,
                contentType: 'application/pdf',
                contentBytes: Buffer.from(pdfData).toString('base64')
            }]
        };

        // Silent-only: by the time a user reaches the email dialog they've signed in for
        // SharePoint (which now also consents Mail.Send), so a token is cached. If not,
        // fail with clear guidance instead of hanging "Sending…" on a device-code login.
        // No connection: keep the finished e-mail (PDF included) in the outbox;
        // the app sends it automatically once the computer is back online.
        let resp;
        try {
            resp = await sendGraphMail(message, { saveToSentItems: true });
        } catch (err) {
            if (!isNetworkError(err)) throw err;
            getOutbox().enqueue(message, true);
            return { success: true, queued: true };
        }

        if (!resp.ok) {
            const errText = await resp.text();
            console.error('Certificate email Graph error:', resp.status, errText.slice(0, 300));
            return { success: false, error: `Email service error ${resp.status}: ${errText.slice(0, 200)}` };
        }

        return { success: true };
    } catch (error) {
        console.error('Failed to email certificate:', error);
        return { success: false, error: error.message };
    }
}

module.exports = { handleEmailCertificate, getOutbox };
