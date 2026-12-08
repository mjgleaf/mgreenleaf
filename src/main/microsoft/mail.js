// Microsoft Graph /me/sendMail.
const { getAccessToken } = require('./auth');

// Send `message` (a Graph message object) as the signed-in user. Always
// silent-only: mail is never allowed to pop a device-code sign-in. Resolves to
// the fetch Response; callers decide how to report a non-OK status.
async function sendGraphMail(message, { saveToSentItems }) {
    const token = await getAccessToken(['Mail.Send'], { silentOnly: true });
    return fetch('https://graph.microsoft.com/v1.0/me/sendMail', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, saveToSentItems })
    });
}

// Split "a@x.com; b@y.com, c@z.com" into Graph recipient objects.
function parseRecipients(list) {
    return (list || '').split(/[;,]+/).map(s => s.trim()).filter(Boolean)
        .map(addr => ({ emailAddress: { address: addr } }));
}

// Escape user-supplied text before interpolating into HTML email bodies. Leak fields
// arrive from the companion app over the LAN, so they must never be trusted as markup.
function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => (
        { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
}

module.exports = { sendGraphMail, parseRecipients, escapeHtml };
