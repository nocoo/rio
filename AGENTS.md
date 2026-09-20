# Rio

## Scope

Rio connects browser voice and text conversations to existing local Hermes Gateway processes. Production includes Azure Foundry GPT-Live 1, native browser WebRTC, and a Durable Object voice coordinator. Both Mongo/default and Cherry passed real local voice delegation with confirmed closure on 2026-09-20; the owner confirmed normal production Safari audio after the native-playback fix.

## Structure

- `src/`: React views, `useRio` and `useVoice` view models, design tokens, and styles.
- `server/`: Hono routes, Access validation, encryption, Hermes transport, and run admission.
- `shared/`: browser and Worker API types.
- `migrations/`: D1 schema.
- `tests/`: workerd integration and Playwright browser tests with isolated fixtures.
- `docs/`: architecture, API, deployment, experience, and validation evidence.

## Development

- Runtime: Bun, React, Vite, TypeScript, Cloudflare Workers, and D1.
- Dev port: `7054`; browser tests: `17054`; reserved BDD port: `27054`; inspector: `37054`.
- Local domain: `https://rio.dev.hexly.ai`, through existing Caddy HTTPS.
- Public website: `https://rio.hexly.ai/`. Private application: `/app`, protected by Access team `nocoo`.
- Start: `bun run dev`.
- Typecheck and runtime tests: `bun run check`.
- Browser tests: `bun run test:browser`.
- Build and deploy: `bun run deploy`; apply D1 migrations separately.

## Invariants

- Use the API adapter in `hermes gateway run`, not a separate `hermes serve` backend.
- Keep one immutable gateway route per conversation. Default and cherry have independent API keys and Access service credentials.
- Approved Tunnel hosts: `rio-tun-mongo.hexly.ai` and `rio-tun-cherry.hexly.ai`; loopback ports `8642` and `8643` respectively.
- Authenticate human Access JWTs cryptographically and scope every stored resource to their subject.
- Keep `/`, images, fonts, and frontend assets public. Authenticate `/app`, `/app/*`, `/api`, and `/api/*`, except GET `/api/live`. Public pages must not mount private view models, fetch private data, or request a microphone.
- Keep `rio-auth` and its audience when changing Access paths. The app and API share a domain-scoped authorization cookie. See `docs/access.md`.
- Keep credentials encrypted in D1 with a Worker Secret; never return them through the API.
- Keep `LOCAL_DEV` in ignored local variables only. Keep `workers.dev` and preview URLs disabled.
- Hermes run streams have one consumer. Claim once; recover via status and history polling.
- Preserve request IDs across uncertain admission. Never repeat a model/tool run just to obtain its result.
- Stop is cooperative. Approvals must match the exact pending request and send only once or deny. Each new run snapshots its gateway approval mode: ask by default, or explicitly saved auto. Deduplicate decisions by run/request ID; uncertain auto replies require manual review.
- `/api/live` is public Worker liveness, not gateway or model readiness.
- Keep secrets, `.dev.vars`, operational evidence, artifacts, and `reference/` out of Git.
- Do not alter local certificates, Keychain, or unrelated services for this project.
- Azure credentials are write-only and encrypted per owner. Saving settings never creates a billed session.
- Browser media goes directly to Azure; the Durable Object owns sideband events and all delegation execution. Never execute a delegation in both places.
- Microphone capture needs an explicit gesture. Keep its track disabled until the sideband, data channel, and provider's `session.started` are ready.
- Azure sideband authentication uses the resource key in the `api-key` header. Reject redirects and keep keys out of connection URLs.
- One live call per owner; enforce duration, idle, and disconnected-client limits in Durable Object alarms. End voice separately from stopping Hermes work.
- Persist request identity before admission. Never automatically repeat an uncertain Azure session-creation POST or an unconfirmed Hermes steer.
- Only return a final result as current when all its corrections were acknowledged. Preserve exact approval request IDs; speech never grants permanent permission.
- Drop reflected sideband audio without logging or storage. Usage snapshots are cumulative; only `session.closed` can confirm final voice usage.
- Keep native WebRTC playback on an HTML audio element. Read levels with getStats; do not attach Web Audio analysers to the call.
- Request a screen wake lock while connected. Backgrounding or leaving the page releases all owned media immediately and requests closure. Foregrounding never reconnects automatically.
- Check the current production call before migration or deployment; do not interrupt an owner’s live test.

## Validation discipline

Automated tests use fixtures and make no paid model calls. Browser voice tests use native WebRTC with a local peer and synthetic audio. Label this separately from Azure/Hermes live acceptance and physical-device testing. For a real test, record conversation and request IDs before retrying, and recover any existing run first. See `docs/local-voice.md` for current setup and evidence.

Follow the machine Git rules for atomic commits and publication. Architecture and operational details belong in `docs/`; incident narratives belong in `Retrospective.md`.
