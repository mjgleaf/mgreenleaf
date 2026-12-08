// Runs the Claude helpers against a local fake Messages API, so the request
// shape and the reply handling are checked without a real key or network.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'http';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));

let server, requests = [], nextReply = null;
let ai;

function message(text, stop_reason = 'end_turn') {
  return { id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason, stop_sequence: null,
    content: text === null ? [] : [{ type: 'thinking', thinking: '', signature: 'x' }, { type: 'text', text }],
    usage: { input_tokens: 10, output_tokens: 10 } };
}

function sse(msg) {
  const ev = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
  const { content, ...start } = msg;
  let out = ev('message_start', { message: { ...start, content: [], stop_reason: null } });
  content.forEach((b, index) => {
    if (b.type === 'text') {
      out += ev('content_block_start', { index, content_block: { type: 'text', text: '' } });
      out += ev('content_block_delta', { index, delta: { type: 'text_delta', text: b.text } });
    } else {
      out += ev('content_block_start', { index, content_block: { type: 'thinking', thinking: '', signature: '' } });
      out += ev('content_block_delta', { index, delta: { type: 'signature_delta', signature: 'x' } });
    }
    out += ev('content_block_stop', { index });
  });
  out += ev('message_delta', { delta: { stop_reason: msg.stop_reason, stop_sequence: null }, usage: { output_tokens: 10 } });
  out += ev('message_stop', {});
  return out;
}

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      const json = JSON.parse(body);
      requests.push({ url: req.url, headers: req.headers, body: json });
      if (nextReply?.status) {
        res.writeHead(nextReply.status, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }));
        return;
      }
      if (json.stream) {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.end(sse(nextReply));
      } else {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(nextReply));
      }
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${server.address().port}`;

  // Stand in for storage/settings (it needs Electron).
  const settingsPath = require.resolve(path.join(here, '../storage/settings.js'));
  require.cache[settingsPath] = { id: settingsPath, filename: settingsPath, loaded: true,
    exports: { loadSettings: () => ({ anthropicKey: 'sk-ant-test' }) } };
  ai = require(path.join(here, 'claude.js'));
});

afterAll(() => { server?.close(); delete process.env.ANTHROPIC_BASE_URL; });

describe('Claude AI helpers', () => {
  it('Standard Finder sends a structured-output request and cleans the IDs', async () => {
    requests = [];
    nextReply = message(JSON.stringify({ standards: [{ referenceId: 'asme b30.2', explanation: 'Overhead cranes' }, { referenceId: '', explanation: 'x' }], generalExplanation: 'Use both.' }));
    const r = await ai.determineStandard(null, { equipment: 'Bridge crane', environment: 'Factory', wllPercentage: '125%' });
    expect(r).toEqual({ standards: [{ referenceId: 'ASME B30.2', explanation: 'Overhead cranes' }], generalExplanation: 'Use both.' });
    const { body, headers } = requests[0];
    expect(body.model).toBe('claude-opus-5-5');
    expect(body.output_config.format.type).toBe('json_schema');
    expect(body.output_config.effort).toBe('medium');
    expect(body.fallbacks).toBe('default');
    expect(body.temperature).toBeUndefined();
    expect(headers['anthropic-beta']).toContain('server-side-fallback-2026-07-01');
    expect(headers.authorization || headers['x-api-key']).toContain('sk-ant-test');
  });

  it('certificate chat: questions round', async () => {
    requests = [];
    nextReply = message('{"message":"What is the SWL?","ready":false}');
    const r = await ai.generateCertTemplate(null, 'Proof test a 20 t crane', null, null);
    expect(r).toEqual({ message: 'What is the SWL?', ready: false });
    expect(requests[0].body.stream).toBe(true);
    expect(requests[0].body.system[0].cache_control).toEqual({ type: 'ephemeral' });
  });

  it('certificate chat: follow-up sends state and history, accepts a fenced reply', async () => {
    requests = [];
    nextReply = message('```json\n{"certLayout":"crane-hook","formData":{"numTests":2},"summary":"Built.","ready":true}\n```');
    const history = [{ role: 'assistant', content: 'hi' }, { role: 'user', content: 'Proof test' }, { role: 'assistant', content: 'SWL?' }, { role: 'user', content: '20 t, go ahead' }];
    const r = await ai.generateCertTemplate(null, '20 t, go ahead', history, { certLayout: 'crane-hook', formData: { soldTo: 'Acme', photos: ['data:big'] } });
    expect(r.ready).toBe(true);
    expect(r.certLayout).toBe('crane-hook');
    const { body } = requests[0];
    expect(body.messages[0].role).toBe('user');            // leading assistant turn dropped
    expect(body.messages).toHaveLength(3);
    expect(body.system[1].text).toContain('"soldTo":"Acme"');
    expect(body.system[1].text).not.toContain('data:big');  // photos stripped
  });

  it('layout optimiser converts page breaks to the preview shape and clamps values', async () => {
    nextReply = message(JSON.stringify({ chartHeights: [500, 50], photoCols: 3, photoHeight: 120, graphPageBreaks: [false, true], graphSpacing: 6 }));
    const r = await ai.optimizeCertLayout(null, { chartCount: 2 });
    expect(r).toEqual({ chartHeights: [400, 80], photoCols: 3, photoHeight: 120, graphPageBreaks: { 0: false, 1: true }, graphSpacing: 6 });
  });

  it('refusals and bad keys become readable errors', async () => {
    nextReply = message(null, 'refusal');
    await expect(ai.optimizeCertLayout(null, {})).rejects.toThrow(/declined/);
    nextReply = { status: 401 };
    await expect(ai.determineStandard(null, {})).rejects.toThrow(/API key missing or invalid/);
  });
});
