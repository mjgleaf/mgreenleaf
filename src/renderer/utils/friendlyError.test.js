import { describe, it, expect } from 'vitest';
import { friendlyError } from './friendlyError';

describe('friendlyError', () => {
  it('offers sign-in for an expired Microsoft token', () => {
    const r = friendlyError('Email service error 401: InvalidAuthenticationToken');
    expect(r.action).toBe('signin');
    expect(r.text).toMatch(/sign-in has expired/);
    expect(r.detail).toMatch(/401/);
  });
  it('explains a bad AI key without offering Microsoft sign-in', () => {
    const r = friendlyError('Anthropic 401 authentication_error: invalid x-api-key');
    expect(r.action).toBeNull();
    expect(r.text).toMatch(/AI key/);
  });
  it('recognises no internet', () => {
    expect(friendlyError(new Error('getaddrinfo ENOTFOUND graph.microsoft.com')).text).toMatch(/No internet/);
    expect(friendlyError('TypeError: fetch failed').text).toMatch(/No internet/);
  });
  it('recognises a locked file', () => {
    expect(friendlyError("EBUSY: resource busy or locked, open 'C:\\x.pdf'").text).toMatch(/open in another program/);
  });
  it('passes unknown messages through unchanged', () => {
    const r = friendlyError('Use the format HWI-XX-XXX');
    expect(r.text).toBe('Use the format HWI-XX-XXX');
    expect(r.detail).toBe('');
  });
});
