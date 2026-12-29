import type { Context } from "hono";

import { version } from "../package.json";

const LIVE_TIMEOUT_MS = 2_000;
const LIVE_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
};

// Limits handler wait time against a shared deadline; does not cancel in-flight D1 queries.
async function withDeadline<T>(promise: Promise<T>, deadline: number): Promise<T> {
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw new Error("live_timeout");
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("live_timeout")), remaining);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export async function evaluateLive(
  env: Pick<Env, "DB" | "VERSION">,
  timeoutMs = LIVE_TIMEOUT_MS,
): Promise<{
  status: 200 | 503;
  body: {
    status: "ok" | "down";
    service: "rio";
    version: string;
    revision: string;
    checks: { db: "ok" | "error" };
  };
  headers: Record<string, string>;
}> {
  const deadline = Date.now() + timeoutMs;
  let dbOk = false;

  if (!env?.DB) {
    console.error("live_check_missing_binding", "DB");
  } else {
    try {
      const row = await withDeadline(
        env.DB.prepare("SELECT 1 AS ok").first<{ ok: number }>(),
        deadline,
      );
      if (row?.ok !== 1) throw new Error("unexpected_result");
      dbOk = true;
    } catch (err) {
      console.error("live_check_db_failed", err instanceof Error ? err.message : String(err));
    }
  }

  return {
    status: dbOk ? 200 : 503,
    body: {
      status: dbOk ? "ok" : "down",
      service: "rio",
      version,
      revision: env?.VERSION?.id || "local",
      checks: { db: dbOk ? "ok" : "error" },
    },
    headers: LIVE_HEADERS,
  };
}

export async function liveRoute(c: Context<{ Bindings: Env }>): Promise<Response> {
  const result = await evaluateLive(c.env);
  return c.body(JSON.stringify(result.body), result.status, result.headers);
}
