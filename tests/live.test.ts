import { describe, expect, it, vi } from "bun:test";

import { version } from "../package.json";
import { evaluateLive } from "../server/live";
import { createLivePayload } from "../src/lib/live";

describe("createLivePayload", () => {
  it("returns the production health contract", () => {
    expect(createLivePayload("0.1.0")).toEqual({
      status: "ok",
      name: "rio",
      version: "0.1.0",
    });
  });
});

describe("evaluateLive", () => {
  it("returns 200 ok via SELECT 1 AS ok with required headers and no success logging", async () => {
    const first = vi.fn().mockResolvedValue({ ok: 1 });
    const prepare = vi.fn(() => ({ first }));
    const env = {
      DB: { prepare },
      VERSION: { id: "rev-1" },
    } as unknown as Pick<Env, "DB" | "VERSION">;
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await evaluateLive(env);
      expect(res.status).toBe(200);
      expect(prepare).toHaveBeenCalledWith("SELECT 1 AS ok");
      expect(res.headers).toEqual({
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "X-Robots-Tag": "noindex, nofollow",
      });
      expect(res.body).toEqual({
        status: "ok",
        service: "rio",
        version,
        revision: "rev-1",
        checks: { db: "ok" },
      });
      expect(JSON.stringify(res.body).length).toBeLessThanOrEqual(4096);
      expect(logSpy).not.toHaveBeenCalled();
      expect(infoSpy).not.toHaveBeenCalled();
      expect(errorSpy).not.toHaveBeenCalled();
    } finally {
      logSpy.mockRestore();
      infoSpy.mockRestore();
      errorSpy.mockRestore();
    }
  });

  it("returns 503 down when DB binding is missing", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await evaluateLive({ VERSION: { id: "" } } as unknown as Pick<
        Env,
        "DB" | "VERSION"
      >);
      expect(res.status).toBe(503);
      expect(res.body).toEqual({
        status: "down",
        service: "rio",
        version,
        revision: "local",
        checks: { db: "error" },
      });
      expect(errorSpy).toHaveBeenCalledWith("live_check_missing_binding", "DB");
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("returns sanitized 503 down on DB error, invalid row, or deadline timeout", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const failed = await evaluateLive({
        DB: {
          prepare: vi.fn(() => ({
            first: vi.fn().mockRejectedValue(new Error("internal d1 detail")),
          })),
        },
        VERSION: { id: "rev-1" },
      } as unknown as Pick<Env, "DB" | "VERSION">);
      expect(failed.status).toBe(503);
      expect(JSON.stringify(failed.body)).not.toContain("internal d1 detail");
      expect(failed.body.status).toBe("down");
      expect(failed.body.checks).toEqual({ db: "error" });

      const badRow = await evaluateLive({
        DB: { prepare: vi.fn(() => ({ first: vi.fn().mockResolvedValue({ ok: 0 }) })) },
        VERSION: { id: "rev-1" },
      } as unknown as Pick<Env, "DB" | "VERSION">);
      expect(badRow.status).toBe(503);

      const never = new Promise<never>(() => {});
      const timedOut = await evaluateLive(
        {
          DB: { prepare: vi.fn(() => ({ first: vi.fn(() => never) })) },
          VERSION: { id: "rev-1" },
        } as unknown as Pick<Env, "DB" | "VERSION">,
        15,
      );
      expect(timedOut.status).toBe(503);
      expect(timedOut.body.status).toBe("down");
      expect(errorSpy).toHaveBeenCalledWith("live_check_db_failed", "live_timeout");
    } finally {
      errorSpy.mockRestore();
    }
  });
});
