# Changelog

## 0.1.3 — 2026-12-29

- Align `/api/live` with `system1-live`: probe required D1 (`SELECT 1 AS ok`) with a 2,000 ms deadline and explicit missing-binding `503` handling (`status: "down"` + `console.error`), keep `VOICE_SESSIONS` DO untouched, set explicit `Content-Type: application/json; charset=utf-8` alongside `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`, and `X-Content-Type-Options: nosniff`, add `checks: { db }`, and expand unit/Worker tests.

## 0.1.2 — 2026-12-19

- Migrate toolchain to Bun `1.5.0` (native `bun fmt`, `bun lint`, `bun check`, and `bun test` with `bunfig.toml`), replacing Biome, Vitest, and standalone TypeScript; add `@types/bun` and update `tsconfig.json`.
- Update `tests/worker.test.ts` to send requests directly to `worker.ready` with `MF-Original-URL` / `MF-Disable-Pretty-Error` for Bun `1.5.0` Miniflare compatibility, and address native lint checks across source files.
- Bump `nocoo/base-ci` workflows and actions to `v2026.28` (`75d55d94f2e5`) using native Bun actions and update `.githooks/pre-commit` and `AGENTS.md`.

## 0.1.1 — 2026-12-18

- Bump `nocoo/base-ci` to `v2026.27` (`a8a318475855`) and pin Node.js `26.15.1` (CVE-2026-143945).

## 0.1.0 — 2026-09-20

- Connect Azure Foundry GPT-Live 1 voice to a selected local Hermes Gateway through Cloudflare Workers, Access, and Tunnel.
- Introduce the parrot identity, rainforest motion, rising captions, immersive settings, and secondary text conversations.
- Publish a public product homepage with original rainforest artwork and a private `/app` entrance. Scope Access to the app and business APIs while preserving public liveness, independent JWT verification, and owner isolation.
- Save per-agent voice, editable prompt, and Ask each time / Always approve tool permissions; remember the selected agent in the browser.
- Prevent duplicate permission replies with immediate button feedback and exact-request receipts.
- Keep the screen awake during a call and disconnect owned media when the page enters the background. Require an explicit new call on return.
- Use native WebRTC playback and statistics to resolve reported Safari crackling while preserving responsive visual levels.
- Preserve accepted text messages and directions while delayed history catches up; recover transient task-status failures without an immediate error banner.

Validation: 13 runtime/context tests and 26 desktop/mobile browser cases pass. Production checks confirm the anonymous homepage and assets, protected application/API paths, authenticated settings, and the expected deployment revision. Both profiles have real local voice delegation evidence; the owner confirmed normal production Safari audio. New physical-device wake-lock and background behavior remains to be checked on the phone.
