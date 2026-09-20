import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { exportJWK, generateKeyPair, SignJWT, type JWTPayload } from 'jose';
import { Miniflare, Response as RuntimeResponse, convertV4MiniflareOptions, type V4FetchHandler } from 'miniflare';

const origin = 'https://rio.example.com';
const audience = 'rio-test-audience';
const credentials = { accessClientId: 'test-client', accessClientSecret: 'test-access-secret', apiKey: 'test-hermes-secret' };
const submitted = new Map<string, string>();
const states = new Map<string, Record<string, unknown>>();
const calls: { path: string; host: string; body?: Record<string, unknown> }[] = [];
let uncertainAdmission = false;
let streamCount = 0;
let worker: Miniflare;
let alice: string;
let bob: string;
let sign: (claims?: JWTPayload) => Promise<string>;

beforeAll(async () => {
  const keys = await generateKeyPair('RS256', { extractable: true });
  const jwk = { ...await exportJWK(keys.publicKey), kid: 'rio-test', alg: 'RS256', use: 'sig' };
  sign = (claims = {}) => new SignJWT({ email: 'alice@example.com', iss: 'https://test-team.cloudflareaccess.com', aud: audience, sub: 'alice', iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600, ...claims })
    .setProtectedHeader({ alg: 'RS256', kid: 'rio-test' }).sign(keys.privateKey);
  alice = await sign();
  bob = await new SignJWT({ email: 'bob@example.com' }).setProtectedHeader({ alg: 'RS256', kid: 'rio-test' })
    .setIssuer('https://test-team.cloudflareaccess.com').setAudience(audience).setSubject('bob').setIssuedAt().setExpirationTime('1h').sign(keys.privateKey);
  const outbound: V4FetchHandler = async request => {
    const url = new URL(request.url);
    if (url.hostname === 'test-team.cloudflareaccess.com') return RuntimeResponse.json({ keys: [jwk] });
    expect(['mongo.example.com', 'cherry.example.com']).toContain(url.hostname);
    expect(request.headers.get('Authorization')).toBe(`Bearer ${credentials.apiKey}`);
    expect(request.headers.get('CF-Access-Client-Id')).toBe(credentials.accessClientId);
    expect(request.headers.get('CF-Access-Client-Secret')).toBe(credentials.accessClientSecret);
    const body = request.method === 'POST' ? await request.json() as Record<string, unknown> : undefined;
    calls.push({ path: url.pathname, host: url.hostname, body });
    if (url.pathname === '/health/detailed') return RuntimeResponse.json({ status: 'ok', gateway_state: 'running' });
    if (url.pathname === '/v1/capabilities') return RuntimeResponse.json({ features: {
      run_submission: true, run_status: true, run_events_sse: true, run_stop: true, run_steer: true,
      run_approval_response: true, session_resources: true, runs_idempotency: { supported: true, durable: true },
    } });
    if (url.pathname === '/api/sessions') return RuntimeResponse.json({ session: { id: body!.id } });
    if (url.pathname.endsWith('/messages')) return RuntimeResponse.json({ data: [
      { id: 1, role: 'user', content: 'Read the local nonce.' },
      { id: 2, role: 'tool', content: 'private tool output' },
      { id: 3, role: 'assistant', content: [{ type: 'text', text: 'The nonce is ready.' }] },
    ] });
    if (url.pathname === '/v1/runs') {
      const key = request.headers.get('Idempotency-Key')!;
      let id = submitted.get(key);
      if (!id) { id = `run_${crypto.randomUUID().replaceAll('-', '')}`; submitted.set(key, id); states.set(id, { status: 'running' }); }
      if (uncertainAdmission) { uncertainAdmission = false; return new RuntimeResponse('', { status: 503 }); }
      return RuntimeResponse.json({ run_id: id });
    }
    const [, , , id, action] = url.pathname.split('/');
    if (action === 'events') { streamCount++; return new RuntimeResponse(`data: ${JSON.stringify({ event: 'message.delta', run_id: id, delta: 'Hello' })}\n\n`, { headers: { 'Content-Type': 'text/event-stream' } }); }
    if (action) return RuntimeResponse.json({ accepted: true });
    if (states.has(id)) return RuntimeResponse.json(states.get(id));
    return new RuntimeResponse('Unmocked request', { status: 500 });
  };
  worker = new Miniflare(convertV4MiniflareOptions({
    modules: true, scriptPath: resolve('dist/rio/index.js'), compatibilityDate: '2026-09-18', compatibilityFlags: ['nodejs_compat'],
    d1Databases: { DB: 'rio-isolated-test' },
    bindings: { APP_ORIGIN: origin, ACCESS_TEAM: 'test-team', ACCESS_AUD: audience, APP_VERSION: 'test', VERSION: { id: 'test' }, ENCRYPTION_KEY: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64') },
    serviceBindings: { ASSETS: () => new RuntimeResponse('<html>Protected Rio</html>') },
    outboundService: outbound,
  }));
  const db = await worker.getD1Database('DB');
  for (const file of (await readdir('migrations')).filter(file => file.endsWith('.sql')).sort()) {
    const sql = await readFile(resolve('migrations', file), 'utf8');
    await db.batch(sql.split(';').filter(statement => statement.trim()).map(statement => db.prepare(statement)));
  }
}, 20_000);

afterAll(async () => { await worker?.dispose(); });

function request(path: string, options: { method?: string; body?: unknown; token?: string | null; requestOrigin?: string; host?: string } = {}) {
  const headers: Record<string, string> = {};
  if (options.token !== null) headers['Cf-Access-Jwt-Assertion'] = options.token ?? alice;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.requestOrigin !== '') headers.Origin = options.requestOrigin ?? origin;
  return worker.dispatchFetch(`${options.host ?? origin}${path}`, { method: options.method ?? (options.body === undefined ? 'GET' : 'POST'), headers, body: options.body === undefined ? undefined : JSON.stringify(options.body) });
}

async function data(path: string, body?: unknown, token = alice) {
  const response = await request(path, { body, token });
  const value = await response.json() as Record<string, any>;
  expect(response.status, JSON.stringify(value)).toBeLessThan(300);
  return value;
}

describe('protected Worker with isolated D1 and simulated Hermes', () => {
  it('saves owner-scoped Azure settings without exposing keys or making a paid call', async () => {
    expect((await data('/api/voice/settings')).settings).toBeNull();
    const input = { endpoint: 'https://rio-voice.openai.azure.com/openai/v1/', deployment: 'gpt-live-1', voice: 'marin', apiKey: 'test-azure-private-key' };
    const previous = calls.length;
    const save = (body: unknown, token = alice) => request('/api/voice/settings', { body, method: 'PUT', token });
    expect((await save({ ...input, apiKey: '' })).status).toBe(400);
    for (const endpoint of ['http://rio-voice.openai.azure.com', 'https://localhost', 'https://openai.azure.com.attacker.example.com', 'https://rio-voice.openai.azure.com/redirect', 'https://user:pass@rio-voice.openai.azure.com']) {
      expect((await save({ ...input, endpoint })).status).toBe(400);
    }
    const response = await save(input);
    expect(response.status).toBe(200);
    const settings = (await response.json() as { settings: Record<string, unknown> }).settings;
    expect(settings).toMatchObject({ endpoint: 'https://rio-voice.openai.azure.com', deployment: 'gpt-live-1', voice: 'marin', hasKey: true });
    expect(JSON.stringify(settings)).not.toContain(input.apiKey);
    expect((await data('/api/voice/settings', undefined, bob)).settings).toBeNull();
    const db = await worker.getD1Database('DB');
    const stored = await db.prepare('SELECT credentials FROM voice_settings WHERE owner_id = ?').bind('alice').first<{ credentials: string }>();
    expect(stored!.credentials).not.toContain(input.apiKey);
    expect((await save({ ...input, apiKey: '', voice: 'cedar' })).status).toBe(200);
    expect((await db.prepare('SELECT credentials FROM voice_settings WHERE owner_id = ?').bind('alice').first<{ credentials: string }>())!.credentials).toBe(stored!.credentials);
    expect((await save({ ...input, apiKey: '', endpoint: 'https://another.openai.azure.com' })).status).toBe(400);
    expect((await save(input, bob)).status).toBe(200);
    expect((await db.prepare('SELECT credentials FROM voice_settings WHERE owner_id = ?').bind('bob').first<{ credentials: string }>())!.credentials).not.toBe(stored!.credentials);
    expect(calls).toHaveLength(previous);
  });

  it('protects assets and APIs, requires human JWTs, and enforces origin and input limits', async () => {
    expect((await request('/api/live', { token: null })).status).toBe(200);
    for (const path of ['/', '/api/me', '/api/gateways']) expect((await request(path, { token: null })).status).toBe(401);
    expect((await request('/api/me', { token: 'forged.jwt.token' })).status).toBe(401);
    expect((await request('/api/me', { token: await sign({ email: undefined }) })).status).toBe(401);
    for (const claims of [{ aud: 'another-app' }, { iss: 'https://attacker.example.com' }, { exp: 1 }, { nbf: Math.floor(Date.now() / 1000) + 3600 }]) {
      expect((await request('/api/me', { token: await sign(claims) })).status).toBe(401);
    }
    expect((await request('/api/me', { host: 'https://rio.workers.dev' })).status).toBe(403);
    expect((await request('/api/gateways', { body: {}, requestOrigin: '' })).status).toBe(403);
    expect((await request('/api/gateways', { body: {}, requestOrigin: 'https://attacker.example.com' })).status).toBe(403);
    expect((await request('/api/gateways', { body: { extra: 'x'.repeat(33_000) } })).status).toBe(413);
    expect((await request('/', {})).status).toBe(200);
    for (const url of ['http://mongo.example.com', 'https://127.0.0.1', 'https://private.local', 'https://user:password@mongo.example.com', 'https://mongo.example.com/path']) {
      expect((await request('/api/gateways', { body: { name: 'Mongo', machine: 'Mac', profile: 'default', url, ...credentials } })).status).toBe(400);
    }
  });

  it('isolates owners, encrypts credentials, and routes the two profiles explicitly', async () => {
    const mongo = (await data('/api/gateways', { name: 'Mongo', machine: 'Mac', profile: 'default', url: 'https://mongo.example.com', ...credentials })).gateway;
    const cherry = (await data('/api/gateways', { name: 'Cherry', machine: 'Mac', profile: 'cherry', url: 'https://cherry.example.com', ...credentials })).gateway;
    const listed = await data('/api/gateways');
    expect(listed.gateways).toHaveLength(2);
    for (const secret of Object.values(credentials)) expect(JSON.stringify(listed)).not.toContain(secret);
    const db = await worker.getD1Database('DB');
    const stored = await db.prepare('SELECT credentials FROM gateways WHERE id = ?').bind(mongo.id).first<{ credentials: string }>();
    for (const secret of Object.values(credentials)) expect(stored!.credentials).not.toContain(secret);
    expect((await data('/api/gateways', undefined, bob)).gateways).toEqual([]);
    const previous = calls.length;
    expect((await request(`/api/gateways/${mongo.id}/test`, { body: {}, token: bob })).status).toBe(404);
    expect(calls).toHaveLength(previous);
    expect((await data(`/api/gateways/${mongo.id}/test`, {})).diagnostic.status).toBe('connected');
    for (const gateway of [mongo, cherry]) {
      const conversation = (await data('/api/conversations', { gatewayId: gateway.id })).conversation;
      expect(calls.at(-1)!.host).toBe(new URL(gateway.url).hostname);
      expect((await request(`/api/conversations/${conversation.id}`, { token: bob })).status).toBe(404);
      expect((await data(`/api/conversations/${conversation.id}`)).messages).toEqual([
        { id: '1', role: 'user', content: 'Read the local nonce.' }, { id: '3', role: 'assistant', content: 'The nonce is ready.' },
      ]);
    }
    expect((await request(`/api/gateways/${mongo.id}`, { method: 'POST', body: {} })).status).toBe(404);
    expect((await request('/api/gateways', { method: 'PUT', body: {} })).status).toBe(404);
    const update = { ...mongo, url: 'https://different.example.com', ...credentials };
    for (const key of ['id', 'status', 'verifiedAt']) delete update[key];
    expect((await request(`/api/gateways/${mongo.id}`, { method: 'PUT', body: update })).status).toBe(409);
  });

  it('recovers uncertain admission without duplicating work and claims SSE only once', async () => {
    const gateway = (await data('/api/gateways')).gateways[0];
    const conversation = (await data('/api/conversations', { gatewayId: gateway.id })).conversation;
    const body = { input: 'Read the local nonce.', requestId: crypto.randomUUID() };
    const path = `/api/conversations/${conversation.id}/runs`;
    const count = submitted.size;
    uncertainAdmission = true;
    expect((await request(path, { body })).status).toBe(503);
    expect(submitted.size).toBe(count + 1);
    const pending = (await data('/api/conversations')).conversations.find((item: { id: string }) => item.id === conversation.id).activeRunId;
    const beforeInvalidAction = calls.length;
    expect((await request(`/api/runs/${pending}/invalid`, { body: {} })).status).toBe(404);
    expect((await request(`/api/runs/${pending}/approval`, { body: { requestId: 'wrong', choice: 'always' } })).status).toBe(400);
    expect(calls).toHaveLength(beforeInvalidAction);
    const [first, replay] = await Promise.all([data(path, body), data(path, body)]);
    expect(first.run.id).toBe(replay.run.id);
    expect(first.run.replayed).toBe(true);
    expect(submitted.size).toBe(count + 1);
    expect((await request(path, { body: { ...body, input: 'Changed request' } })).status).toBe(409);
    expect((await request(path, { body: { input: 'New request', requestId: crypto.randomUUID() } })).status).toBe(409);
    const runPath = `/api/runs/${first.run.id}`;
    for (const suffix of ['', '/events']) expect((await request(`${runPath}${suffix}`, { token: bob })).status).toBe(404);
    expect((await request(`${runPath}/stop`, { token: bob, body: {} })).status).toBe(404);
    const events = await request(`${runPath}/events`);
    expect(events.status).toBe(200);
    expect(await events.text()).toContain('message.delta');
    expect((await request(`${runPath}/events`)).status).toBe(409);
    expect(streamCount).toBe(1);
    const hermesId = [...submitted.values()].at(-1)!;
    states.set(hermesId, { status: 'waiting_for_approval', approval: { event: 'approval.request', run_id: hermesId, request_id: 'approval-1', command: 'test command' } });
    expect((await data(runPath)).run.approval.request_id).toBe('approval-1');
    await data(`${runPath}/approval`, { requestId: 'approval-1', choice: 'once' });
    expect(calls.at(-1)!.body).toEqual({ request_id: 'approval-1', choice: 'once' });
    await data(`${runPath}/steer`, { input: 'Keep it brief.' });
    expect(calls.at(-1)!.body).toEqual({ input: 'Keep it brief.' });
    expect((await data(`${runPath}/stop`, {})).status).toBe('stopping');
    states.set(hermesId, { status: 'completed', output: 'The nonce is ready.' });
    expect((await data(runPath)).run.status).toBe('completed');
    expect((await data(path, body)).run.id).toBe(first.run.id);
    expect(submitted.size).toBe(count + 1);
    expect((await data('/api/conversations')).conversations.find((item: { id: string }) => item.id === conversation.id).activeRunId).toBeNull();
    expect((await data(path, { input: 'Continue.', requestId: crypto.randomUUID() })).run.id).not.toBe(first.run.id);
  });
});
