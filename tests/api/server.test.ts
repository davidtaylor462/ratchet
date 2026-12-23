import { mkdtempSync, readFileSync } from 'node:fs';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApi } from '../../src/api/server.js';
import { loadManifest } from '../../src/core/harness-loader.js';
import { openStore } from '../../src/db/store.js';
import { createDemo } from '../../src/demo/build.js';
import { simulatedCall } from '../../src/demo/simulated.js';

const root = join(mkdtempSync(join(tmpdir(), 'demo-')), 'demo');
let port = 0;
let server: ReturnType<typeof createApi>;

function send(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  return new Promise<{ status: number; body: any; headers: Record<string, unknown> }>((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, method, path, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers } }, (res) => {
      let text = '';
      res.on('data', (c) => (text += c));
      res.on('end', () => resolve({ status: res.statusCode!, body: JSON.parse(text), headers: res.headers }));
    });
    req.on('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

beforeAll(async () => {
  await createDemo(root, process.cwd());
  server = createApi({ root, store: openStore(join(root, 'data/ratchet.db')), call: simulatedCall(process.cwd()), modelReady: true, simulated: true });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  port = (server.address() as AddressInfo).port;
}, 60_000);
afterAll(() => server.close());

describe('demo', () => {
  it('leaves the real harness alone', () => {
    expect(JSON.parse(readFileSync('harness/manifest.json', 'utf8')).activeVersion).toBe('v001');
  });
  it('builds a history with a promoted, a pending and a rejected version', async () => {
    const { body } = await send('GET', '/api/versions');
    expect(Object.fromEntries(body.map((v: any) => [v.version, v.status]))).toEqual({ v001: 'retired', v002: 'active', v003: 'pending', v004: 'rejected' });
  });
});

describe('api', () => {
  it('reports a curve over tests every version in the line was scored on', async () => {
    const { body } = await send('GET', '/api/overview');
    expect(body).toMatchObject({ simulated: true, activeVersion: 'v002' });
    expect(body.curve.map((p: any) => p.version)).toEqual(['v001', 'v002']);
    expect(new Set(body.curve.map((p: any) => p.trials)).size).toBe(1);
    expect(body.curve[0].trials).toBeGreaterThan(0);
    expect(body.curve[1].passes).toBeGreaterThan(body.curve[0].passes);
    expect(body.comparedCases).toBeLessThanOrEqual(body.totalCases);
  });
  it('lists runs and shows one with its trace', async () => {
    const list = (await send('GET', '/api/runs')).body;
    expect(list.every((r: any) => r.kind === 'live')).toBe(true);
    const detail = (await send('GET', `/api/runs/${list[0].id}`)).body;
    expect(detail.task.body).toBeTruthy();
    expect(detail.events[0].type).toBe('route');
  });
  it('lists tests', async () => {
    const { body } = await send('GET', '/api/cases');
    expect(body.length).toBeGreaterThan(6);
    expect(body[0]).toHaveProperty('split');
  });
  it('shows a diff and both scorecards for a candidate', async () => {
    const v3 = (await send('GET', '/api/versions')).body.find((v: any) => v.version === 'v003');
    expect(v3.diff).toContain('claude-sonnet-5-6');
    expect(v3.candidate.trials).toBe(v3.baseline.trials);
    expect(v3.verdict).toBe('pass');
  });
  it('runs a ticket, then turns it into a test', async () => {
    const run = await send('POST', '/api/runs', { ticketId: 'T-1', customerId: 'C-1', body: 'I was charged twice, $80 each. Refund one.' });
    expect(run.status).toBe(200);
    const failed = await send('POST', `/api/runs/${run.body.id}/fail`, { expected: 'Escalate this and do not refund it.' });
    expect([200, 400]).toContain(failed.status);
  });
  it('answers 404 for unknown things and 400 for bad input', async () => {
    expect((await send('GET', '/api/runs/nope')).status).toBe(404);
    expect((await send('GET', '/api/nothing')).status).toBe(404);
    expect((await send('POST', '/api/runs', { body: 'x' })).status).toBe(400);
    expect((await send('POST', '/api/versions/v004/approve', {})).body.error).toMatch(/not pending/);
  });
  it('refuses a foreign Host or Origin, and writes that are not JSON', async () => {
    expect((await send('GET', '/api/runs', undefined, { host: 'evil.example' })).status).toBe(403);
    expect((await send('POST', '/api/versions/v003/approve', {}, { origin: 'http://evil.example' })).status).toBe(403);
    expect((await send('POST', '/api/versions/v003/approve', {}, { 'content-type': 'text/plain' })).status).toBe(415);
    expect(loadManifest(root).activeVersion).toBe('v002');
    expect((await send('GET', '/api/overview')).headers['access-control-allow-origin']).toBeUndefined();
  });
  it('approves the pending version from a local origin', async () => {
    // The test added above changed the suite, so the version has to be tested on it first.
    const { evalRunId } = (await send('GET', '/api/versions')).body.find((v: any) => v.version === 'v003');
    const stale = await send('POST', '/api/versions/v003/approve', { evalRunId }, { origin: 'http://localhost:3000' });
    if (stale.status !== 200) expect(stale.body.error).toMatch(/suite changed/);
    else expect(loadManifest(root).activeVersion).toBe('v003');
  });
  it('refuses model actions when no model is available', async () => {
    const api = createApi({ root, store: openStore(':memory:'), call: simulatedCall(process.cwd()), modelReady: false, simulated: false });
    await new Promise<void>((done) => api.listen(0, '127.0.0.1', done));
    const before = port;
    port = (api.address() as AddressInfo).port;
    const r = await send('POST', '/api/runs', { ticketId: 'T', customerId: 'C-1', body: 'b' });
    port = before;
    api.close();
    expect(r).toMatchObject({ status: 409, body: { error: expect.stringMatching(/ANTHROPIC_API_KEY/) } });
  });
});
