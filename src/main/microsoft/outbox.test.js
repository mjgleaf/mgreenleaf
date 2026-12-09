import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { createOutbox, isNetworkError } = require('./outbox');

const msg = (subject) => ({ subject, toRecipients: [{ emailAddress: { address: 'a@b.com' } }] });

describe('outbox', () => {
  let dir;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oscar-outbox-')); });

  it('keeps queued e-mails while offline and sends them when back online', async () => {
    let online = false;
    const sentLog = [];
    const send = async (m) => {
      if (!online) { const e = new TypeError('fetch failed'); e.cause = { code: 'ENOTFOUND' }; throw e; }
      sentLog.push(m.subject); return { ok: true };
    };
    const box = createOutbox(dir, send);
    box.enqueue(msg('Cert 1'));
    box.enqueue(msg('Cert 2'));

    let r = await box.flush();
    expect(r).toMatchObject({ offline: true, remaining: 2, sent: [] });

    online = true;
    r = await box.flush();
    expect(r.sent.map(s => s.subject)).toEqual(['Cert 1', 'Cert 2']);
    expect(r.remaining).toBe(0);
    expect(sentLog).toEqual(['Cert 1', 'Cert 2']);
  });

  it('keeps an e-mail the service refuses and reports why', async () => {
    const box = createOutbox(dir, async () => ({ ok: false, status: 400, text: async () => 'bad address' }));
    box.enqueue(msg('Cert 3'));
    const r = await box.flush();
    expect(r.failed[0].error).toMatch(/400: bad address/);
    expect(r.remaining).toBe(1);
    expect(box.summary()[0]).toMatchObject({ subject: 'Cert 3', to: 'a@b.com' });
  });

  it('tells network errors from other errors', () => {
    expect(isNetworkError(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } }))).toBe(true);
    expect(isNetworkError(new Error('getaddrinfo ENOTFOUND login.microsoftonline.com'))).toBe(true);
    expect(isNetworkError(new Error('No account is signed in'))).toBe(false);
  });
});
