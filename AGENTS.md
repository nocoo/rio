# Rio

## Scope

Rio is a private web client for existing local Hermes Gateway processes. The current product is text only. GPT-Live, microphone controls, provider settings, and voice-session coordination are deferred.

## Structure

- `src/`: React views, `useRio` view model, design tokens, and styles.
- `server/`: Hono routes, Access validation, encryption, Hermes transport, and run admission.
- `shared/`: browser and Worker API types.
- `migrations/`: D1 schema.
- `tests/`: workerd integration and Playwright browser tests with isolated fixtures.
- `docs/`: architecture, API, deployment, experience, and validation evidence.

## Development

- Runtime: Bun, React, Vite, TypeScript, Cloudflare Workers, and D1.
- Dev port: `7054`; browser tests: `17054`; reserved BDD port: `27054`; inspector: `37054`.
- Local domain: `https://rio.dev.hexly.ai`, through existing Caddy HTTPS.
- Production: `https://rio.hexly.ai`, protected by Access team `nocoo`.
- Start: `bun run dev`.
- Typecheck and runtime tests: `bun run check`.
- Browser tests: `bun run test:browser`.
- Build and deploy: `bun run deploy`; apply D1 migrations separately.

## Invariants

- Use the API adapter in `hermes gateway run`, not a separate `hermes serve` backend.
- Keep one immutable gateway route per conversation. Default and cherry have independent API keys and Access service credentials.
- Approved Tunnel hosts: `rio-tun-mongo.hexly.ai` and `rio-tun-cherry.hexly.ai`; loopback ports `8642` and `8643` respectively.
- Authenticate human Access JWTs cryptographically and scope every stored resource to their subject.
- Keep credentials encrypted in D1 with a Worker Secret; never return them through the API.
- Keep `LOCAL_DEV` in ignored local variables only. Keep `workers.dev` and preview URLs disabled.
- Hermes run streams have one consumer. Claim once; recover via status and history polling.
- Preserve request IDs across uncertain admission. Never repeat a model/tool run just to obtain its result.
- Stop is cooperative. Approvals must match the exact pending request and allow only once or deny.
- `/api/live` is public Worker liveness, not gateway or model readiness.
- Keep secrets, `.dev.vars`, operational evidence, artifacts, and `reference/` out of Git.
- Do not alter local certificates, Keychain, or unrelated services for this project.

## Validation discipline

Automated tests use fixtures and make no paid model calls. Label fixture evidence separately from live acceptance. Do not add paid calls to normal test commands. For a real test, record conversation and request IDs before retrying, and recover any existing run first.

Follow the machine Git rules for atomic commits and publication. Architecture and operational details belong in `docs/`; incident narratives belong in `Retrospective.md`.
