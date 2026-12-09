// Turn raw technical errors into a sentence a technician can act on.
// Returns { text, action, detail }: text is what to show, action is an optional
// fix the UI can offer ('signin'), detail is the original message (for support).

const RULES = [
  {
    test: /interaction_required|invalid_grant|AADSTS|token.*(expired|missing)|no cached (account|token)|not signed in|sign[- ]?in required|\b401\b|unauthori[sz]ed/i,
    text: 'Your Microsoft sign-in has expired. Sign in again, then try once more.',
    action: 'signin',
    unless: /anthropic|claude|api key|x-api-key/i,
  },
  {
    test: /anthropic|claude|api key|x-api-key/i,
    and: /\b401\b|invalid.*key|authentication/i,
    text: 'The AI key is missing or not valid. Ask the office for an updated OSCAR install.',
  },
  {
    test: /\b(429|529)\b|overloaded|rate.?limit/i,
    text: 'The online service is busy right now. Wait a minute and try again.',
  },
  {
    test: /ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENETUNREACH|fetch failed|Failed to fetch|network|getaddrinfo|socket hang up|offline/i,
    text: 'No internet connection. Your work is saved on this computer; try again once you are back online.',
  },
  {
    test: /ENOSPC|no space left|disk full/i,
    text: 'This computer’s disk is full. Delete some files (or empty the Recycle Bin) and try again.',
  },
  {
    test: /EBUSY|EPERM|EACCES|resource busy|locked|being used by another process/i,
    text: 'The file is open in another program (often a PDF viewer or Excel). Close it and try again.',
  },
  {
    test: /\b403\b|forbidden|access denied/i,
    text: 'Your account does not have permission for this. Ask the office to check your SharePoint access.',
  },
  {
    test: /\b5\d\d\b|service unavailable|internal server error|bad gateway/i,
    text: 'The online service had a problem. Wait a minute and try again.',
  },
];

export function friendlyError(err) {
  const raw = typeof err === 'string' ? err : (err?.message || String(err || ''));
  if (!raw) return { text: 'Something went wrong. Try again.', action: null, detail: '' };
  for (const r of RULES) {
    if (r.test.test(raw) && (!r.and || r.and.test(raw)) && (!r.unless || !r.unless.test(raw))) {
      return { text: r.text, action: r.action || null, detail: raw };
    }
  }
  return { text: raw, action: null, detail: '' };
}
