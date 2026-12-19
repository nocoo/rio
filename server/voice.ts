import { Hono } from "hono";

import { AppError } from "./errors";
import type { AppEnv } from "./index";
import { ownedConversation } from "./store";
import { idSchema, parse } from "./validation";
import { voiceStartSchema } from "./voice-session";

export function voiceRequest(
  env: Env,
  owner: string,
  id: string,
  action: string,
  body?: unknown,
  runId?: string,
) {
  const headers = new Headers({ "X-Rio-Owner": owner });
  if (body !== undefined) headers.set("Content-Type", "application/json");
  if (runId) headers.set("X-Rio-Run-Id", runId);
  return env.VOICE_SESSIONS.getByName(id).fetch(
    new Request(`https://voice.internal/${action}`, {
      method: body === undefined ? "GET" : "POST",
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
}

export const voiceRoutes = new Hono<AppEnv>();

voiceRoutes.get("/current", async (c) => {
  const owner = c.get("user").id;
  const row = await c.env.DB.prepare(
    "SELECT id FROM voice_sessions WHERE owner_id = ? AND status IN ('starting', 'active', 'closing') LIMIT 1",
  )
    .bind(owner)
    .first<{ id: string }>();
  return row ? voiceRequest(c.env, owner, row.id, "status") : c.json({ session: null });
});

voiceRoutes.post("/", async (c) => {
  const input = parse(voiceStartSchema, await c.req.json());
  const owner = c.get("user").id;
  await ownedConversation(c.env, owner, input.conversationId);
  return voiceRequest(c.env, owner, input.requestId, "start", input);
});

voiceRoutes.use("/:id/*", async (c, next) => {
  const id = parse(idSchema, c.req.param("id"));
  const row = await c.env.DB.prepare("SELECT id FROM voice_sessions WHERE id = ? AND owner_id = ?")
    .bind(id, c.get("user").id)
    .first();
  if (!row)
    throw new AppError(404, "VOICE_NOT_FOUND", "This call is not available to your account.");
  await next();
});

voiceRoutes.get("/:id/status", (c) =>
  voiceRequest(c.env, c.get("user").id, c.req.param("id"), "status"),
);
voiceRoutes.post("/:id/heartbeat", async (c) =>
  voiceRequest(c.env, c.get("user").id, c.req.param("id"), "heartbeat", await c.req.json()),
);
voiceRoutes.post("/:id/close", (c) =>
  voiceRequest(c.env, c.get("user").id, c.req.param("id"), "close", {}),
);
