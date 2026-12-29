import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { exportJWK, generateKeyPair, type JWTPayload, SignJWT } from "jose";
import {
  convertV4MiniflareOptions,
  Miniflare,
  Response as RuntimeResponse,
  type V4FetchHandler,
  WebSocketPair as RuntimeWebSocketPair,
} from "miniflare";

import { version } from "../package.json";
import { defaultAgentPrompt } from "../shared/voice";

const origin = "https://rio.example.com";
const audience = "rio-test-audience";
const agentDefaults = { voice: "marin", prompt: defaultAgentPrompt, approvalMode: "ask" };
const credentials = {
  accessClientId: "test-client",
  accessClientSecret: "test-access-secret",
  apiKey: "test-hermes-secret",
};
const submitted = new Map<string, string>();
const states = new Map<string, Record<string, unknown>>();
const calls: { path: string; host: string; body?: Record<string, unknown> }[] = [];
let uncertainAdmission = false;
let uncertainSteer = false;
let unavailableStatus = false;
let approvalOutcome: "confirmed" | "unavailable" | "mismatched" = "confirmed";
let streamCount = 0;
let worker: Miniflare;
let runtimeOrigin: string;
let alice: string;
let bob: string;
let sign: (claims?: JWTPayload) => Promise<string>;
let providerSocket: InstanceType<typeof RuntimeWebSocketPair>[1];
const voiceCreates: Record<string, any>[] = [];
const voiceCommands: Record<string, any>[] = [];

beforeAll(async () => {
  const keys = await generateKeyPair("RS256", { extractable: true });
  const jwk = { ...(await exportJWK(keys.publicKey)), kid: "rio-test", alg: "RS256", use: "sig" };
  sign = (claims = {}) =>
    new SignJWT({
      email: "alice@example.com",
      iss: "https://test-team.cloudflareaccess.com",
      aud: audience,
      sub: "alice",
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 3600,
      ...claims,
    })
      .setProtectedHeader({ alg: "RS256", kid: "rio-test" })
      .sign(keys.privateKey);
  alice = await sign();
  bob = await new SignJWT({ email: "bob@example.com" })
    .setProtectedHeader({ alg: "RS256", kid: "rio-test" })
    .setIssuer("https://test-team.cloudflareaccess.com")
    .setAudience(audience)
    .setSubject("bob")
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(keys.privateKey);
  const outbound: V4FetchHandler = async (request) => {
    const url = new URL(request.url);
    if (url.hostname === "test-team.cloudflareaccess.com")
      return RuntimeResponse.json({ keys: [jwk] });
    if (url.hostname === "rio-voice.openai.azure.com") {
      if (request.method === "POST" && url.pathname === "/openai/v1/live/sessions") {
        expect(request.headers.get("Authorization")).toBe("Bearer test-azure-private-key");
        const body = (await request.json()) as Record<string, any>;
        voiceCreates.push(body);
        return RuntimeResponse.json({
          session: { id: `sess_test_${voiceCreates.length}` },
          transport: { type: "webrtc", sdp: "v=0\r\ns=fixture-answer\r\n" },
        });
      }
      if (url.pathname.endsWith("/attach")) {
        if (request.headers.get("Authorization"))
          return new RuntimeResponse(null, {
            status: 302,
            headers: {
              Location: `wss://${url.host}${url.pathname}?api-key=test-azure-private-key`,
            },
          });
        expect(request.headers.get("api-key")).toBe("test-azure-private-key");
        expect(url.search).toBe("");
        const pair = new RuntimeWebSocketPair();
        providerSocket = pair[1];
        providerSocket.accept();
        providerSocket.addEventListener("message", (event) => {
          const command = JSON.parse(String(event.data));
          voiceCommands.push(command);
          if (command.type === "session.close")
            providerSocket.send(
              JSON.stringify({
                type: "session.closed",
                reason: "close_requested",
                usage: { seconds: 31 },
              }),
            );
          else if (command.type.endsWith(".append"))
            providerSocket.send(
              JSON.stringify({
                type: command.type.replace(/append$/, "appended"),
                client_event_id: command.event_id,
              }),
            );
        });
        return new RuntimeResponse(null, { status: 101, webSocket: pair[0] });
      }
      return new RuntimeResponse("Unmocked Azure request", { status: 500 });
    }
    expect(["mongo.example.com", "cherry.example.com"]).toContain(url.hostname);
    expect(request.headers.get("Authorization")).toBe(`Bearer ${credentials.apiKey}`);
    expect(request.headers.get("CF-Access-Client-Id")).toBe(credentials.accessClientId);
    expect(request.headers.get("CF-Access-Client-Secret")).toBe(credentials.accessClientSecret);
    const body =
      request.method === "POST" ? ((await request.json()) as Record<string, unknown>) : undefined;
    calls.push({ path: url.pathname, host: url.hostname, body });
    if (url.pathname === "/health/detailed")
      return RuntimeResponse.json({ status: "ok", gateway_state: "running" });
    if (url.pathname === "/v1/capabilities")
      return RuntimeResponse.json({
        features: {
          run_submission: true,
          run_status: true,
          run_events_sse: true,
          run_stop: true,
          run_steer: true,
          run_approval_response: true,
          session_resources: true,
          runs_idempotency: { supported: true, durable: true },
        },
      });
    if (url.pathname === "/api/sessions")
      return RuntimeResponse.json({ session: { id: body!.id } });
    if (url.pathname.endsWith("/messages"))
      return RuntimeResponse.json({
        data: [
          { id: 1, role: "user", content: "Read the local nonce." },
          { id: 2, role: "tool", content: "private tool output" },
          { id: 3, role: "assistant", content: [{ type: "text", text: "The nonce is ready." }] },
        ],
      });
    if (url.pathname === "/v1/runs") {
      const key = request.headers.get("Idempotency-Key")!;
      let id = submitted.get(key);
      if (!id) {
        id = `run_${crypto.randomUUID().replaceAll("-", "")}`;
        submitted.set(key, id);
        states.set(id, { status: "running" });
      }
      if (uncertainAdmission) {
        uncertainAdmission = false;
        return new RuntimeResponse("", { status: 503 });
      }
      return RuntimeResponse.json({ run_id: id });
    }
    const [, , , id, action] = url.pathname.split("/");
    if (action === "events") {
      streamCount++;
      return new RuntimeResponse(
        `data: ${JSON.stringify({ event: "message.delta", run_id: id, delta: "Hello" })}\n\n`,
        { headers: { "Content-Type": "text/event-stream" } },
      );
    }
    if (action === "steer" && uncertainSteer) {
      uncertainSteer = false;
      return new RuntimeResponse("", { status: 503 });
    }
    if (action === "approval") {
      if (approvalOutcome === "unavailable") return new RuntimeResponse("", { status: 503 });
      return RuntimeResponse.json({
        resolved: 1,
        request_id: approvalOutcome === "mismatched" ? "another-request" : body!.request_id,
        run_id: id,
        choice: body!.choice,
      });
    }
    if (action) return RuntimeResponse.json({ accepted: true });
    if (states.has(id))
      return unavailableStatus
        ? new RuntimeResponse("", { status: 503 })
        : RuntimeResponse.json(states.get(id));
    return new RuntimeResponse("Unmocked request", { status: 500 });
  };
  worker = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      scriptPath: resolve(".cloudflare/output/v1/workers/default/bundle/index.js"),
      compatibilityDate: "2026-09-18",
      compatibilityFlags: ["nodejs_compat"],
      d1Databases: { DB: "rio-isolated-test" },
      durableObjects: { VOICE_SESSIONS: { className: "VoiceSession", useSQLite: true } },
      bindings: {
        APP_ORIGIN: origin,
        ACCESS_TEAM: "test-team",
        ACCESS_AUD: audience,
        VERSION: { id: "test" },
        ENCRYPTION_KEY: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64"),
      },
      serviceBindings: {
        ASSETS: (request) =>
          new RuntimeResponse(
            new URL(request.url).pathname === "/" ? "<html>Rio website</html>" : "Public asset",
            {
              headers: {
                "Content-Type": new URL(request.url).pathname === "/" ? "text/html" : "text/plain",
              },
            },
          ),
      },
      outboundService: outbound,
    }),
  );
  runtimeOrigin = (await worker.ready).origin;
  const db = await worker.getD1Database("DB");
  for (const file of (await readdir("migrations")).filter((file) => file.endsWith(".sql")).sort()) {
    const sql = await readFile(resolve("migrations", file), "utf8");
    await db.batch(
      sql
        .split(";")
        .filter((statement) => statement.trim())
        .map((statement) => db.prepare(statement)),
    );
  }
}, 20_000);

afterAll(async () => {
  await worker?.dispose();
});

function request(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    token?: string | null;
    requestOrigin?: string;
    host?: string;
  } = {},
) {
  const headers: Record<string, string> = {};
  if (options.token !== null) headers["Cf-Access-Jwt-Assertion"] = options.token ?? alice;
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (options.requestOrigin !== "") headers.Origin = options.requestOrigin ?? origin;
  // Bun 1.5.0's built-in undici.fetch shim ignores Miniflare's DispatchFetchDispatcher, so route to workerd directly.
  headers["MF-Original-URL"] = `${options.host ?? origin}${path}`;
  headers["MF-Disable-Pretty-Error"] = "true";
  return fetch(`${runtimeOrigin}${path}`, {
    method: options.method ?? (options.body === undefined ? "GET" : "POST"),
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
}

async function data(path: string, body?: unknown, token = alice) {
  const response = await request(path, { body, token });
  const value = (await response.json()) as Record<string, any>;
  expect(response.status, JSON.stringify(value)).toBeLessThan(300);
  return value;
}

describe("protected Worker with isolated D1 and simulated Hermes", () => {
  it("saves owner-scoped Azure settings without exposing keys or making a paid call", async () => {
    expect((await data("/api/voice/settings")).settings).toBeNull();
    const input = {
      endpoint: "https://rio-voice.openai.azure.com/openai/v1/",
      deployment: "gpt-live-1",
      apiKey: "test-azure-private-key",
    };
    const previous = calls.length;
    const save = (body: unknown, token = alice) =>
      request("/api/voice/settings", { body, method: "PUT", token });
    expect((await save({ ...input, apiKey: "" })).status).toBe(400);
    for (const endpoint of [
      "http://rio-voice.openai.azure.com",
      "https://localhost",
      "https://openai.azure.com.attacker.example.com",
      "https://rio-voice.openai.azure.com/redirect",
      "https://user:pass@rio-voice.openai.azure.com",
    ]) {
      expect((await save({ ...input, endpoint })).status).toBe(400);
    }
    const response = await save(input);
    expect(response.status).toBe(200);
    const settings = ((await response.json()) as { settings: Record<string, unknown> }).settings;
    expect(settings).toMatchObject({
      endpoint: "https://rio-voice.openai.azure.com",
      deployment: "gpt-live-1",
      hasKey: true,
    });
    expect(JSON.stringify(settings)).not.toContain(input.apiKey);
    expect((await data("/api/voice/settings", undefined, bob)).settings).toBeNull();
    runtimeOrigin = (await worker.ready).origin;
    const db = await worker.getD1Database("DB");
    const stored = await db
      .prepare("SELECT credentials FROM voice_settings WHERE owner_id = ?")
      .bind("alice")
      .first<{ credentials: string }>();
    expect(stored!.credentials).not.toContain(input.apiKey);
    expect((await save({ ...input, apiKey: "" })).status).toBe(200);
    expect(
      (await db
        .prepare("SELECT credentials FROM voice_settings WHERE owner_id = ?")
        .bind("alice")
        .first<{ credentials: string }>())!.credentials,
    ).toBe(stored!.credentials);
    expect(
      (await save({ ...input, apiKey: "", endpoint: "https://another.openai.azure.com" })).status,
    ).toBe(400);
    expect((await save(input, bob)).status).toBe(200);
    expect(
      (await db
        .prepare("SELECT credentials FROM voice_settings WHERE owner_id = ?")
        .bind("bob")
        .first<{ credentials: string }>())!.credentials,
    ).not.toBe(stored!.credentials);
    expect(calls).toHaveLength(previous);
  });

  it("publishes the homepage and assets without exposing the app or private APIs", async () => {
    const live = await request("/api/live", { token: null });
    expect(live.status).toBe(200);
    expect(live.headers.get("Content-Type")).toBe("application/json; charset=utf-8");
    expect(live.headers.get("Cache-Control")).toBe("no-store");
    expect(live.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
    expect(live.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(await live.json()).toEqual({
      status: "ok",
      service: "rio",
      version,
      revision: "test",
      checks: { db: "ok" },
    });
    for (const path of [
      "/",
      "/images/rainforest-river.webp",
      "/rio-parrot.png",
      "/assets/index.js",
      "/robots.txt",
      "/sitemap.xml",
    ]) {
      const response = await request(path, { token: null });
      expect(response.status).toBe(200);
      expect(response.headers.get("Permissions-Policy")).toContain("microphone=()");
      expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
      expect(response.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
    }
    expect((await request("/", { token: "stale.cookie.is.ignored" })).status).toBe(200);
    for (const path of [
      "/app",
      "/app/",
      "/app/settings",
      "/api",
      "/api/",
      "/api/me",
      "/api/gateways",
      "/api/conversations",
      "/api/voice/settings",
      "/api/voice/sessions/current",
      "/api/live/private",
    ]) {
      for (const method of ["GET", "HEAD", "POST"]) {
        const response = await request(path, { method, token: null });
        expect(response.status).toBe(401);
        expect(response.headers.get("Cache-Control")).toBe("no-store");
        expect(response.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
      }
    }
    for (const path of ["/app", "/app/", "/app/settings"]) {
      const response = await request(path);
      expect(response.status).toBe(200);
      expect(await response.text()).toBe("<html>Rio website</html>");
      expect(response.headers.get("Permissions-Policy")).toContain("microphone=(self)");
      expect(response.headers.get("Cache-Control")).toBe("no-store");
    }
    expect((await request("/api/not-a-route")).status).toBe(404);
    expect((await request("/api")).status).toBe(404);
    for (const path of ["/", "/app", "/api/live", "/api/me", "/images/rainforest-river.webp"]) {
      expect((await request(path, { host: "https://rio.workers.dev" })).status).toBe(403);
    }
  });

  it("requires human JWTs and enforces origin and input limits", async () => {
    expect((await request("/app", { token: "forged.jwt.token" })).status).toBe(401);
    expect((await request("/api/me", { token: "forged.jwt.token" })).status).toBe(401);
    expect((await request("/api/me", { token: await sign({ email: undefined }) })).status).toBe(
      401,
    );
    for (const claims of [
      { aud: "another-app" },
      { iss: "https://attacker.example.com" },
      { exp: 1 },
      { nbf: Math.floor(Date.now() / 1000) + 3600 },
    ]) {
      expect((await request("/api/me", { token: await sign(claims) })).status).toBe(401);
    }
    expect((await request("/api/gateways", { body: {}, requestOrigin: "" })).status).toBe(403);
    expect(
      (await request("/api/gateways", { body: {}, requestOrigin: "https://attacker.example.com" }))
        .status,
    ).toBe(403);
    expect((await request("/api/gateways", { body: { extra: "x".repeat(33_000) } })).status).toBe(
      413,
    );
    for (const url of [
      "http://mongo.example.com",
      "https://127.0.0.1",
      "https://private.local",
      "https://user:password@mongo.example.com",
      "https://mongo.example.com/path",
    ]) {
      expect(
        (
          await request("/api/gateways", {
            body: {
              name: "Mongo",
              machine: "Mac",
              profile: "default",
              url,
              ...agentDefaults,
              ...credentials,
            },
          })
        ).status,
      ).toBe(400);
    }
  });

  it("isolates owners, encrypts credentials, and routes the two profiles explicitly", async () => {
    const mongo = (
      await data("/api/gateways", {
        name: "Mongo",
        machine: "Mac",
        profile: "default",
        url: "https://mongo.example.com",
        ...agentDefaults,
        ...credentials,
      })
    ).gateway;
    const cherry = (
      await data("/api/gateways", {
        name: "Cherry",
        machine: "Mac",
        profile: "cherry",
        url: "https://cherry.example.com",
        ...agentDefaults,
        voice: "cedar",
        prompt: "Speak in short, friendly sentences.",
        ...credentials,
      })
    ).gateway;
    const listed = await data("/api/gateways");
    expect(listed.gateways).toHaveLength(2);
    expect(
      listed.gateways.every((gateway: { approvalMode: string }) => gateway.approvalMode === "ask"),
    ).toBe(true);
    for (const secret of Object.values(credentials))
      expect(JSON.stringify(listed)).not.toContain(secret);
    runtimeOrigin = (await worker.ready).origin;
    const db = await worker.getD1Database("DB");
    const stored = await db
      .prepare("SELECT credentials FROM gateways WHERE id = ?")
      .bind(mongo.id)
      .first<{ credentials: string }>();
    for (const secret of Object.values(credentials))
      expect(stored!.credentials).not.toContain(secret);
    expect((await data("/api/gateways", undefined, bob)).gateways).toEqual([]);
    const previous = calls.length;
    expect((await request(`/api/gateways/${mongo.id}/test`, { body: {}, token: bob })).status).toBe(
      404,
    );
    expect(calls).toHaveLength(previous);
    expect((await data(`/api/gateways/${mongo.id}/test`, {})).diagnostic.status).toBe("connected");
    const persona = {
      name: "Mongo",
      machine: "Mac",
      profile: "default",
      url: mongo.url,
      voice: "willow",
      prompt: "Ask thoughtful follow-up questions.",
      approvalMode: "ask",
      accessClientId: "",
      accessClientSecret: "",
      apiKey: "",
    };
    expect(
      (await request(`/api/gateways/${mongo.id}`, { method: "PUT", body: persona, token: bob }))
        .status,
    ).toBe(404);
    const updated = await request(`/api/gateways/${mongo.id}`, { method: "PUT", body: persona });
    expect(updated.status).toBe(200);
    expect(((await updated.json()) as { gateway: Record<string, unknown> }).gateway).toMatchObject({
      id: mongo.id,
      name: persona.name,
      voice: persona.voice,
      prompt: persona.prompt,
      status: "connected",
    });
    expect(
      (await data("/api/gateways")).gateways.find((item: { id: string }) => item.id === mongo.id),
    ).toMatchObject({ voice: persona.voice, prompt: persona.prompt });
    for (const gateway of [mongo, cherry]) {
      const conversation = (await data("/api/conversations", { gatewayId: gateway.id }))
        .conversation;
      expect(calls.at(-1)!.host).toBe(new URL(gateway.url).hostname);
      expect((await request(`/api/conversations/${conversation.id}`, { token: bob })).status).toBe(
        404,
      );
      expect((await data(`/api/conversations/${conversation.id}`)).messages).toEqual([
        { id: "1", role: "user", content: "Read the local nonce." },
        { id: "3", role: "assistant", content: "The nonce is ready." },
      ]);
    }
    expect((await request(`/api/gateways/${mongo.id}`, { method: "POST", body: {} })).status).toBe(
      404,
    );
    expect((await request("/api/gateways", { method: "PUT", body: {} })).status).toBe(404);
    const update = { ...mongo, url: "https://different.example.com", ...credentials };
    for (const key of ["id", "status", "verifiedAt"]) delete update[key];
    expect(
      (await request(`/api/gateways/${mongo.id}`, { method: "PUT", body: update })).status,
    ).toBe(409);
  });

  it("recovers uncertain admission without duplicating work and claims SSE only once", async () => {
    const gateway = (await data("/api/gateways")).gateways[0];
    const conversation = (await data("/api/conversations", { gatewayId: gateway.id })).conversation;
    const body = { input: "Read the local nonce.", requestId: crypto.randomUUID() };
    const path = `/api/conversations/${conversation.id}/runs`;
    const count = submitted.size;
    uncertainAdmission = true;
    expect((await request(path, { body })).status).toBe(503);
    expect(submitted.size).toBe(count + 1);
    const pending = (await data("/api/conversations")).conversations.find(
      (item: { id: string }) => item.id === conversation.id,
    ).activeRunId;
    const beforeInvalidAction = calls.length;
    expect((await request(`/api/runs/${pending}/invalid`, { body: {} })).status).toBe(404);
    expect(
      (
        await request(`/api/runs/${pending}/approval`, {
          body: { requestId: "wrong", choice: "always" },
        })
      ).status,
    ).toBe(400);
    expect(calls).toHaveLength(beforeInvalidAction);
    const [first, replay] = await Promise.all([data(path, body), data(path, body)]);
    expect(first.run.id).toBe(replay.run.id);
    expect(first.run.replayed).toBe(true);
    expect(submitted.size).toBe(count + 1);
    expect((await request(path, { body: { ...body, input: "Changed request" } })).status).toBe(409);
    expect(
      (await request(path, { body: { input: "New request", requestId: crypto.randomUUID() } }))
        .status,
    ).toBe(409);
    const runPath = `/api/runs/${first.run.id}`;
    for (const suffix of ["", "/events"])
      expect((await request(`${runPath}${suffix}`, { token: bob })).status).toBe(404);
    expect((await request(`${runPath}/stop`, { token: bob, body: {} })).status).toBe(404);
    const events = await request(`${runPath}/events`);
    expect(events.status).toBe(200);
    expect(await events.text()).toContain("message.delta");
    expect((await request(`${runPath}/events`)).status).toBe(409);
    expect(streamCount).toBe(1);
    const hermesId = [...submitted.values()].at(-1)!;
    states.set(hermesId, {
      status: "waiting_for_approval",
      approval: {
        event: "approval.request",
        run_id: hermesId,
        request_id: "approval-1",
        command: "test command",
      },
    });
    expect((await data(runPath)).run.approval.request_id).toBe("approval-1");
    await data(`${runPath}/approval`, { requestId: "approval-1", choice: "once" });
    expect(calls.at(-1)!.body).toEqual({ request_id: "approval-1", choice: "once" });
    await data(`${runPath}/steer`, { input: "Keep it brief." });
    expect(calls.at(-1)!.body).toEqual({ input: "Keep it brief." });
    expect((await data(`${runPath}/stop`, {})).status).toBe("stopping");
    states.set(hermesId, { status: "completed", output: "The nonce is ready." });
    expect((await data(runPath)).run.status).toBe("completed");
    expect((await data(path, body)).run.id).toBe(first.run.id);
    expect(submitted.size).toBe(count + 1);
    expect(
      (await data("/api/conversations")).conversations.find(
        (item: { id: string }) => item.id === conversation.id,
      ).activeRunId,
    ).toBeNull();
    expect(
      (await data(path, { input: "Continue.", requestId: crypto.randomUUID() })).run.id,
    ).not.toBe(first.run.id);
  });

  it("snapshots tool permissions for each task and approves exact requests only once", async () => {
    const input = {
      name: "Policy fixture",
      machine: "Mac",
      profile: "policy",
      url: "https://mongo.example.com",
      ...agentDefaults,
      ...credentials,
    };
    const gateway = (await data("/api/gateways", input)).gateway;
    const conversation = (await data("/api/conversations", { gatewayId: gateway.id })).conversation;
    const first = (
      await data(`/api/conversations/${conversation.id}/runs`, {
        input: "Manual task",
        requestId: crypto.randomUUID(),
      })
    ).run;
    const firstHermes = [...submitted.values()].at(-1)!;
    const auto = { ...input, approvalMode: "auto" };
    expect(
      (await request(`/api/gateways/${gateway.id}`, { method: "PUT", body: auto, token: bob }))
        .status,
    ).toBe(404);
    expect(
      (await data("/api/gateways")).gateways.find((item: { id: string }) => item.id === gateway.id)
        .approvalMode,
    ).toBe("ask");
    expect(
      (
        await request(`/api/gateways/${gateway.id}`, {
          method: "PUT",
          body: { ...auto, approvalMode: "invalid" },
        })
      ).status,
    ).toBe(400);
    expect(
      (await request(`/api/gateways/${gateway.id}`, { method: "PUT", body: auto })).status,
    ).toBe(200);
    states.set(firstHermes, {
      status: "waiting_for_approval",
      approval: {
        event: "approval.request",
        run_id: firstHermes,
        request_id: "manual-policy",
        choices: ["once", "deny"],
      },
    });
    expect((await data(`/api/runs/${first.id}`)).run).toMatchObject({
      approvalMode: "ask",
      status: "waiting_for_approval",
    });
    expect(calls.filter((call) => call.path === `/v1/runs/${firstHermes}/approval`)).toHaveLength(
      0,
    );
    states.set(firstHermes, { status: "completed" });
    await data(`/api/runs/${first.id}`);
    const run = (
      await data(`/api/conversations/${conversation.id}/runs`, {
        input: "Automatic task",
        requestId: crypto.randomUUID(),
      })
    ).run;
    const hermesId = [...submitted.values()].at(-1)!;
    expect(run.approvalMode).toBe("auto");
    expect(
      (await request(`/api/gateways/${gateway.id}`, { method: "PUT", body: input })).status,
    ).toBe(200);
    const path = `/api/runs/${run.id}`;
    const responses = () => calls.filter((call) => call.path === `/v1/runs/${hermesId}/approval`);
    const pending = (requestId: string, choices = ["once", "deny"]) =>
      states.set(hermesId, {
        status: "waiting_for_approval",
        approval: { event: "approval.request", run_id: hermesId, request_id: requestId, choices },
      });
    pending("automatic-1");
    expect((await request(path, { token: bob })).status).toBe(404);
    expect(responses()).toHaveLength(0);
    const concurrent = await Promise.all([data(path), data(path), data(path)]);
    for (const result of concurrent) {
      expect(result.run.status).toBe("running");
      expect(result.run.approval).toBeUndefined();
    }
    expect(responses()).toHaveLength(1);
    expect(responses()[0].body).toEqual({ request_id: "automatic-1", choice: "once" });
    await data(`${path}/approval`, { requestId: "automatic-1", choice: "once" });
    expect(
      (await request(`${path}/approval`, { body: { requestId: "automatic-1", choice: "deny" } }))
        .status,
    ).toBe(409);
    expect((await data(path)).run.approval).toBeUndefined();
    expect(responses()).toHaveLength(1);
    pending("automatic-2");
    expect((await data(path)).run.approval).toBeUndefined();
    expect(responses().at(-1)!.body).toEqual({ request_id: "automatic-2", choice: "once" });
    expect(responses()).toHaveLength(2);
    pending("deny-only", ["deny"]);
    expect((await data(path)).run.approval.request_id).toBe("deny-only");
    expect(responses()).toHaveLength(2);
    await data(`${path}/approval`, { requestId: "deny-only", choice: "deny" });
    expect(responses().at(-1)!.body).toEqual({ request_id: "deny-only", choice: "deny" });
  });

  it("leaves uncertain automatic approvals for explicit review without retrying them", async () => {
    const gateway = (
      await data("/api/gateways", {
        name: "Uncertain policy",
        machine: "Mac",
        profile: "uncertain",
        url: "https://mongo.example.com",
        ...agentDefaults,
        approvalMode: "auto",
        ...credentials,
      })
    ).gateway;
    for (const outcome of ["unavailable", "mismatched"] as const) {
      const conversation = (await data("/api/conversations", { gatewayId: gateway.id }))
        .conversation;
      const run = (
        await data(`/api/conversations/${conversation.id}/runs`, {
          input: "Check permissions",
          requestId: crypto.randomUUID(),
        })
      ).run;
      const hermesId = [...submitted.values()].at(-1)!;
      const path = `/api/runs/${run.id}`;
      const responses = () => calls.filter((call) => call.path === `/v1/runs/${hermesId}/approval`);
      states.set(hermesId, {
        status: "waiting_for_approval",
        approval: { event: "approval.request", run_id: hermesId, request_id: "uncertain-request" },
      });
      try {
        approvalOutcome = outcome;
        expect((await request(path)).status).toBe(outcome === "unavailable" ? 503 : 502);
      } finally {
        approvalOutcome = "confirmed";
      }
      for (let i = 0; i < 2; i++)
        expect((await data(path)).run.approval.request_id).toBe("uncertain-request");
      expect(responses()).toHaveLength(1);
      await data(`${path}/approval`, { requestId: "uncertain-request", choice: "once" });
      expect(responses()).toHaveLength(2);
      expect((await data(path)).run.approval).toBeUndefined();
    }
  });

  it("owns Azure delegation, uses the chosen Hermes profile once, and confirms cumulative final usage", async () => {
    const gateway = (await data("/api/gateways")).gateways.find(
      (item: { profile: string }) => item.profile === "cherry",
    );
    const conversation = (await data("/api/conversations", { gatewayId: gateway.id })).conversation;
    const input = {
      requestId: crypto.randomUUID(),
      conversationId: conversation.id,
      sdp: "v=0\r\ns=fixture-offer\r\n",
    };
    const [start, replay] = await Promise.all([
      data("/api/voice/sessions", input),
      data("/api/voice/sessions", input),
    ]);
    const path = `/api/voice/sessions/${input.requestId}`;
    expect(start.session).toMatchObject({
      status: "active",
      gatewayId: gateway.id,
      agentName: "Cherry",
      voice: "cedar",
    });
    expect(replay.session.id).toBe(start.session.id);
    expect(voiceCreates).toHaveLength(1);
    expect(voiceCreates[0].session).toMatchObject({
      model: "gpt-live-1",
      instructions: "You are Cherry.\n\nSpeak in short, friendly sentences.",
      audio: { output: { voice: "cedar" } },
      delegation: { type: "client" },
    });
    expect(JSON.stringify(start)).not.toContain("test-azure-private-key");
    expect(JSON.stringify(start)).not.toContain("sess_test_");
    expect(
      (
        await request("/api/voice/sessions", {
          body: { ...input, sdp: "v=0\r\ns=changed-fixture\r\n" },
        })
      ).status,
    ).toBe(409);
    expect(
      (await request("/api/voice/sessions", { body: { ...input, requestId: crypto.randomUUID() } }))
        .status,
    ).toBe(409);
    expect(voiceCreates).toHaveLength(1);
    for (const action of ["status", "heartbeat", "close"])
      expect(
        (
          await request(`${path}/${action}`, {
            token: bob,
            ...(action === "status" ? {} : { body: {} }),
          })
        ).status,
      ).toBe(404);
    expect((await data("/api/voice/sessions/current")).session.id).toBe(input.requestId);
    await data(`${path}/heartbeat`, { connected: true });
    expect(
      (
        await request(`/api/conversations/${conversation.id}/runs`, {
          body: { requestId: crypto.randomUUID(), input: "Concurrent text task" },
        })
      ).status,
    ).toBe(409);
    const before = submitted.size;
    const streamsBefore = streamCount;
    const send = (event: Record<string, unknown>) => providerSocket.send(JSON.stringify(event));
    const transcript = {
      type: "session.input_transcript.delta",
      delta: "Read the local nonce file.",
      start_ms: 100,
      end_ms: 500,
    };
    send(transcript);
    send(transcript);
    send({
      type: "session.output_transcript.delta",
      delta: "I will check.",
      start_ms: 400,
      end_ms: 700,
    });
    const delegation = {
      type: "session.delegation.created",
      offset_ms: 800,
      delegation: { id: "delegate_first", target: "client" },
    };
    send(delegation);
    send(delegation);
    await expect.poll(() => submitted.size, { timeout: 8000 }).toBe(before + 1);
    await expect.poll(() => streamCount, { timeout: 8000 }).toBe(streamsBefore + 1);
    const call = calls.filter((call) => call.path === "/v1/runs").at(-1)!;
    expect(call.host).toBe("cherry.example.com");
    expect(call.body!.input).toContain("Read the local nonce file.");
    let session = (await data(`${path}/status`)).session;
    expect(
      session.transcript.filter((item: { role: string }) => item.role === "user"),
    ).toHaveLength(1);
    const runId = session.run.id;
    const hermesId = [...submitted.values()].at(-1)!;
    expect((await request(`/api/runs/${runId}/events`)).status).toBe(409);
    send({ ...delegation, delegation: { id: "delegate_same_speech", target: "client" } });
    await expect
      .poll(
        () => voiceCommands.some((command) => command.delegation_id === "delegate_same_speech"),
        { timeout: 8000 },
      )
      .toBe(true);
    expect(submitted.size).toBe(before + 1);
    expect(calls.filter((call) => call.path === `/v1/runs/${hermesId}/steer`)).toHaveLength(0);
    send({
      type: "session.input_transcript.delta",
      delta: "Actually, use the other nonce file.",
      start_ms: 3000,
      end_ms: 3400,
    });
    send({
      type: "session.delegation.created",
      offset_ms: 3500,
      delegation: { id: "delegate_correction", target: "client" },
    });
    await expect
      .poll(() => calls.filter((call) => call.path === `/v1/runs/${hermesId}/steer`).length, {
        timeout: 8000,
      })
      .toBe(1);
    expect(submitted.size).toBe(before + 1);
    states.set(hermesId, {
      status: "waiting_for_approval",
      approval: {
        event: "approval.request",
        run_id: hermesId,
        request_id: "voice-approval",
        command: "read fixture",
      },
    });
    await expect
      .poll(async () => (await data(`${path}/heartbeat`, { connected: true })).session.run.status, {
        timeout: 8000,
      })
      .toBe("waiting_for_approval");
    expect(
      (
        await request(`/api/runs/${runId}/approval`, {
          body: { requestId: "outdated-approval", choice: "once" },
        })
      ).status,
    ).toBe(409);
    const approved = await data(`/api/runs/${runId}/approval`, {
      requestId: "voice-approval",
      choice: "once",
    });
    expect(approved.session.run.approval).toBeUndefined();
    await data(`/api/runs/${runId}/approval`, { requestId: "voice-approval", choice: "once" });
    expect(calls.filter((call) => call.path === `/v1/runs/${hermesId}/approval`)).toHaveLength(1);
    expect(
      calls.filter((call) => call.path === `/v1/runs/${hermesId}/approval`).at(-1)?.body,
    ).toEqual({ request_id: "voice-approval", choice: "once" });
    states.set(hermesId, {
      status: "completed",
      output: "Verified nonce: voice-fixture-42. 已经确认工具结果。".repeat(30),
    });
    await expect
      .poll(
        () =>
          voiceCommands
            .filter(
              (command) =>
                command.type === "session.commentary.append" &&
                command.delegation_id === "delegate_correction",
            )
            .map((command) => command.content)
            .join(""),
        { timeout: 8000 },
      )
      .toContain("Verified nonce: voice-fixture-42.");
    const results = voiceCommands.filter(
      (command) =>
        command.type === "session.commentary.append" &&
        command.delegation_id === "delegate_correction",
    );
    expect(results.map((command) => command.content).join("")).toContain(
      "Verified nonce: voice-fixture-42.",
    );
    for (const command of results)
      expect(new TextEncoder().encode(command.content).length).toBeLessThanOrEqual(480);
    expect(voiceCommands.some((command) => command.type === "session.start")).toBe(false);
    send({ type: "session.usage.updated", usage: { seconds: 15 } });
    send({ type: "session.usage.updated", usage: { seconds: 30 } });
    send({ type: "session.usage.updated", usage: { seconds: 30 } });
    await expect.poll(async () => (await data(`${path}/status`)).session.usageSeconds).toBe(30);
    await data(`${path}/close`, {});
    await expect.poll(async () => (await data(`${path}/status`)).session.status).toBe("closed");
    session = (await data(`${path}/status`)).session;
    expect(session.usageFinal).toBe(true);
    expect(session.usageSeconds).toBe(31);
    expect(voiceCreates).toHaveLength(1);
    expect(submitted.size).toBe(before + 1);
    expect((await data("/api/voice/sessions/current")).session).toBeNull();
  }, 25_000);

  it("automatically answers voice task permissions without announcing a manual prompt", async () => {
    const gateway = (
      await data("/api/gateways", {
        name: "Automatic voice",
        machine: "Mac",
        profile: "voice-auto",
        url: "https://cherry.example.com",
        ...agentDefaults,
        approvalMode: "auto",
        ...credentials,
      })
    ).gateway;
    const conversation = (await data("/api/conversations", { gatewayId: gateway.id })).conversation;
    const id = crypto.randomUUID();
    await data("/api/voice/sessions", {
      requestId: id,
      conversationId: conversation.id,
      sdp: "v=0\r\ns=auto-voice-fixture\r\n",
    });
    const path = `/api/voice/sessions/${id}`;
    const before = submitted.size;
    const commandsBefore = voiceCommands.length;
    providerSocket.send(
      JSON.stringify({
        type: "session.input_transcript.delta",
        delta: "Read the fixture file.",
        start_ms: 100,
        end_ms: 500,
      }),
    );
    providerSocket.send(
      JSON.stringify({
        type: "session.delegation.created",
        offset_ms: 600,
        delegation: { id: "automatic_voice", target: "client" },
      }),
    );
    await expect.poll(() => submitted.size, { timeout: 8000 }).toBe(before + 1);
    const hermesId = [...submitted.values()].at(-1)!;
    states.set(hermesId, {
      status: "waiting_for_approval",
      approval: {
        event: "approval.request",
        run_id: hermesId,
        request_id: "automatic-voice-request",
        choices: ["once", "deny"],
      },
    });
    const responses = () => calls.filter((call) => call.path === `/v1/runs/${hermesId}/approval`);
    await expect.poll(responses, { timeout: 8000 }).toHaveLength(1);
    expect(responses()[0].body).toEqual({ request_id: "automatic-voice-request", choice: "once" });
    const { session } = await data(`${path}/heartbeat`, { connected: true });
    expect(session.run).toMatchObject({ approvalMode: "auto", status: "running" });
    expect(session.run.approval).toBeUndefined();
    expect(
      voiceCommands
        .slice(commandsBefore)
        .some((command) => String(command.content).includes("needs your permission")),
    ).toBe(false);
    states.set(hermesId, { status: "completed", output: "The fixture is ready." });
    await data(`${path}/close`, {});
    await expect.poll(async () => (await data(`${path}/status`)).session.status).toBe("closed");
  }, 15_000);

  it("recovers transient voice failures quietly and preserves unconfirmed correction warnings", async () => {
    const gateway = (await data("/api/gateways")).gateways[0];
    const conversation = (await data("/api/conversations", { gatewayId: gateway.id })).conversation;
    const input = {
      requestId: crypto.randomUUID(),
      conversationId: conversation.id,
      sdp: "v=0\r\ns=uncertain-voice-offer\r\n",
    };
    await data("/api/voice/sessions", input);
    const path = `/api/voice/sessions/${input.requestId}`;
    const send = (event: Record<string, unknown>) => providerSocket.send(JSON.stringify(event));
    const before = submitted.size;
    uncertainAdmission = true;
    send({
      type: "session.input_transcript.delta",
      delta: "Check the Friday schedule.",
      start_ms: 0,
      end_ms: 500,
    });
    send({
      type: "session.delegation.created",
      offset_ms: 600,
      delegation: { id: "uncertain_admission", target: "client" },
    });
    const admissionErrors: unknown[] = [];
    await expect
      .poll(
        async () => {
          const { session } = await data(`${path}/heartbeat`, { connected: true });
          admissionErrors.push(session.error);
          return !!session.run;
        },
        { timeout: 10_000 },
      )
      .toBe(true);
    expect(admissionErrors.every((error) => error === null)).toBe(true);
    expect(submitted.size).toBe(before + 1);
    const hermesId = [...submitted.values()].at(-1)!;
    const statusCalls = () => calls.filter((call) => call.path === `/v1/runs/${hermesId}`).length;
    const beforeStatus = statusCalls();
    unavailableStatus = true;
    await expect.poll(statusCalls, { timeout: 5000 }).toBeGreaterThanOrEqual(beforeStatus + 1);
    expect((await data(`${path}/status`)).session.error).toBeNull();
    await expect
      .poll(async () => (await data(`${path}/heartbeat`, { connected: true })).session.error, {
        timeout: 10_000,
      })
      .toContain("temporarily unavailable");
    expect(statusCalls()).toBeGreaterThanOrEqual(beforeStatus + 3);
    unavailableStatus = false;
    await expect
      .poll(async () => (await data(`${path}/status`)).session.error, { timeout: 5000 })
      .toBeNull();
    uncertainSteer = true;
    send({
      type: "session.input_transcript.delta",
      delta: "Actually, change that to Thursday.",
      start_ms: 4000,
      end_ms: 4700,
    });
    send({
      type: "session.delegation.created",
      offset_ms: 4800,
      delegation: { id: "uncertain_correction", target: "client" },
    });
    await expect
      .poll(async () => (await data(`${path}/status`)).session.error, { timeout: 8000 })
      .toContain("correction was not confirmed");
    states.set(hermesId, { status: "completed", output: "OUTDATED_RESULT_FOR_FRIDAY" });
    await expect
      .poll(
        () =>
          voiceCommands.some(
            (command) =>
              command.type === "session.commentary.append" &&
              command.delegation_id === "uncertain_correction",
          ),
        { timeout: 8000 },
      )
      .toBe(true);
    const returned = voiceCommands
      .filter(
        (command) =>
          command.type === "session.commentary.append" &&
          command.delegation_id === "uncertain_correction",
      )
      .map((command) => command.content)
      .join("");
    expect(returned).toContain("correction was not confirmed");
    expect(returned).not.toContain("OUTDATED_RESULT_FOR_FRIDAY");
    expect(calls.filter((call) => call.path === `/v1/runs/${hermesId}/steer`)).toHaveLength(1);
    expect(submitted.size).toBe(before + 1);
    expect((await data(`${path}/status`)).session.error).toContain("correction was not confirmed");
    await data(`${path}/close`, {});
    await expect.poll(async () => (await data(`${path}/status`)).session.status).toBe("closed");
  }, 35_000);

  it("closes a disconnected browser from a durable alarm without creating a replacement session", async () => {
    const gateway = (await data("/api/gateways")).gateways[0];
    const conversation = (await data("/api/conversations", { gatewayId: gateway.id })).conversation;
    const input = {
      requestId: crypto.randomUUID(),
      conversationId: conversation.id,
      sdp: "v=0\r\ns=orphan-fixture-offer\r\n",
    };
    const count = voiceCreates.length;
    await data("/api/voice/sessions", input);
    const path = `/api/voice/sessions/${input.requestId}/status`;
    await expect
      .poll(async () => (await data(path)).session.status, { timeout: 35_000, interval: 1000 })
      .toBe("closed");
    const session = (await data(path)).session;
    expect(session.reason).toBe("client_disconnected");
    expect(session.usageFinal).toBe(true);
    expect(voiceCreates).toHaveLength(count + 1);
  }, 40_000);
});
