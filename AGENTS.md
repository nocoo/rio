# Rio

Browser voice and text gateway for local Hermes agents on Cloudflare Workers, D1, Durable Objects (`VoiceSession`), and Azure Foundry GPT-Live.
Docs: [README](README.md) · [Architecture](docs/architecture.md) · [API](docs/api.md) · [Access](docs/access.md) · [Local Voice](docs/local-voice.md) · [Validation](docs/validation.md) · [Retrospective](Retrospective.md)

## Commands & Pitfalls

- Local dev: `bun run dev` (`cf dev`) at `https://rio.dev.hexly.ai` (`:7054`; browser tests `:17054`, inspector `:37054`); config lives in `cloudflare.config.ts` and runtime/build state in `.cloudflare/`; keep `LOCAL_DEV` in ignored `.dev.vars` only.
- Cloudflare CLI (`cf@1.0.0`): `bun run cf:types` (`cf workers types` -> `.cloudflare/types/index.d.ts`), `bun run build` (`cf build` -> `.cloudflare/output/v1/workers/default/`), `bun run deploy:check` (`cf deploy --prebuilt --dry-run`), and manual D1 migrations via UUID: `bunx cf d1 migrations apply 065e4bc6-f491-4c1d-aac0-faba31ef70b6 --dir migrations`.
- Tests: `bun run test` and `bun run test:coverage` build `.cloudflare/output/v1/workers/default/` first so Miniflare tests load `bundle/index.js`; `bun run test:browser` runs Playwright.
- CD: [pipeline.yml](.github/workflows/pipeline.yml) deploys `.cloudflare/output` via `cf@1.0.0` (`deploy-cli: cf`) on `main` and checks `/api/live`; run D1 migrations manually.

## Invariants

- Auth: `/`, images, fonts, and assets stay public; `/app*` and `/api*` (except `GET /api/live`) require verified Access JWTs scoped to owner subject.
- Gateways: use `hermes gateway run` API adapter (not `hermes serve`); tunnels are `rio-tun-mongo.hexly.ai` (`:8642`) and `rio-tun-cherry.hexly.ai` (`:8643`).
- Credentials: encrypt Hermes/Azure creds per owner in D1 (write-only); auth Azure sideband via `api-key` header (reject redirects, no URL keys).
- Runs: single SSE consumer per run; keep request IDs on uncertain admission/steer (no auto-retry); match exact pending approval IDs and dedupe decisions.
- Voice: browser WebRTC connects directly to Azure while `VoiceSession` DO owns sideband and delegation (one call/owner, alarm limits); never run both places.
- Media: keep native HTML audio playback (`getStats` levels, no Web Audio analysers); gate mic until `session.started`; backgrounding releases media and closes.
- Safety: keep `workers.dev` and preview URLs off, `reference/` out of Git, and check live production calls before deploying or migrating.

## Quality Exceptions

Follows `system1-quality` ([quality-slots.yml](.github/workflows/quality-slots.yml), invoked by [pipeline.yml](.github/workflows/pipeline.yml), `quality / Z1: Gate` required on `main`).

- `L1` enforces `90/90/90/85%` on `src/lib/**/*.ts` plus Miniflare worker and voice-context tests; `L2`, `L3`, `L4` are `N/A` in CI (`test:browser` is manual).
