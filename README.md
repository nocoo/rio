<p align="center"><img src="logo.png" width="104" alt="Rio" /></p>
<h1 align="center">Rio</h1>
<p align="center">A little clarity. A natural conversation.</p>
<p align="center"><a href="https://rio.hexly.ai">Open Rio</a> · <a href="docs/architecture.md">Architecture</a> · <a href="docs/poc-plan.md">Setup</a> · <a href="docs/validation.md">Validation</a></p>

Rio connects voice conversations on your phone or computer to your own Hermes agents. Choose an agent, start talking, and use its existing models, tools, and memory. Text conversations remain one tap away.

**v0.1.0** is deployed at **https://rio.hexly.ai**, with a public product homepage and a private application at **[/app](https://rio.hexly.ai/app)**. Cloudflare Access protects conversations, settings, and business APIs. Azure Foundry GPT-Live 1 handles speech; the selected Hermes Gateway handles delegated analysis and tools through a named Tunnel. Both Mongo/default and Cherry passed real local voice-to-file-reading checks, and both passed production text checks. The owner confirmed normal production Safari audio after the native-playback fix.

## What works

- Public rainforest product introduction, generated artwork, and a separate sign-in entrance to the private app.
- Independent gateway connections for each machine and Hermes profile.
- Per-agent name, voice, editable prompt, and tool approval policy: ask each time or Always approve (YOLO).
- Streaming replies, optional tool activity, conversation history, steering, stopping, and exact-request approval controls.
- Immersive settings with connection diagnostics and a Tunnel setup guide.
- Write-only credentials, encrypted storage, and separate human and service authentication.
- Saved Azure settings, native WebRTC audio, flowing captions, independent microphone/playback controls, and Hermes delegation.
- Screen wake lock during calls, immediate media release on backgrounding, manual reconnection, and bounded call lifetimes.

The interface uses Rio’s parrot identity, rainforest tones, flowing water motion, locally bundled typography, and rising lyric-like captions. Desktop and mobile layouts are tested with Playwright. See the [experience notes](docs/experience.md).

## Connection

```mermaid
flowchart LR
  B[Browser] --> P[Public homepage]
  B --> A[Access: private app and API]
  A --> W[Rio Worker]
  W --> D[(D1: routes and encrypted credentials)]
  W --> S[Access: service authentication]
  S --> T[Named Cloudflare Tunnel]
  T --> M[Default Hermes gateway · 8642]
  T --> C[Cherry Hermes gateway · 8643]
```

Rio uses the API adapter inside each existing `hermes gateway run` process. Text and agent controls go through Rio. Voice media connects directly to Azure, with a Rio Durable Object coordinating the same session over a private sideband connection. Agent work runs on the selected local gateway, and Hermes retains the task history.

## Development

Requirements: Bun, a Cloudflare account, and a Hermes gateway with durable Runs API support. The validated runtime is Hermes 0.21.1; reference research uses 0.21.3.

```sh
bun install --frozen-lockfile
cp .dev.vars.example .dev.vars
```

Set `ENCRYPTION_KEY` in `.dev.vars` to a base64-encoded 32-byte random key and restrict the file to mode `0600`. Keep `LOCAL_DEV="true"` local; it bypasses Access only on the permitted development hosts.

```sh
bunx --no-install wrangler d1 migrations apply rio --local
bun run dev
```

Open **http://127.0.0.1:7054** for the product homepage or **http://127.0.0.1:7054/app** for conversations and settings. On the configured development machine, **https://rio.dev.hexly.ai** proxies to the same port through the existing Caddy wildcard certificate. Local D1 state and encryption keys are separate from production.

Open **Settings → Voice connection** to save the Azure resource endpoint, GPT-Live deployment name, and API key. Use **Settings → Your agents** to choose each agent’s voice, prompt, and tool approval policy, then start a call from the home screen. See [local voice setup and validation](docs/local-voice.md). Saving configuration does not start a call.

If this machine blocks the npm registry, use the temporary package mirror documented in its machine rules. Do not change the committed lockfile to mirror-specific URLs.

## Verification and deployment

```sh
bun run check
bun run test:browser
bunx --no-install wrangler d1 migrations apply rio --remote
bun run deploy
```

Before a first deployment, configure Access, the named Tunnel, D1, the custom domain, and the `ENCRYPTION_KEY` Worker Secret as described in the [deployment guide](docs/poc-plan.md). Development and preview URLs on `workers.dev` are disabled.

Runtime tests use isolated D1 and Durable Objects, simulated Azure/Hermes responses, and signed JWT fixtures. Browser voice tests negotiate native WebRTC against a local peer with synthetic audio. Normal tests make no paid model calls. The separate [production validation record](docs/validation.md) documents real text model and tool execution; [local voice evidence](docs/local-voice.md) records the voice acceptance boundary.

`GET /api/live` is a public, non-sensitive Worker liveness check. Gateway readiness is checked separately in Settings. The Mac and its gateway processes must be running for conversations to work.

## Documentation

- [Architecture and voice coordination](docs/architecture.md)
- [Deployment, Tunnel setup, operations, and rollback](docs/poc-plan.md)
- [Public/private routes and Cloudflare Access configuration](docs/access.md)
- [Text and voice API contract](docs/api.md)
- [Local Azure voice setup and validation](docs/local-voice.md)
- [Interface and mobile behavior](docs/experience.md)
- [Production validation and known limits](docs/validation.md)

The public repository contains source and documentation. Credentials, local databases, reference checkouts, acceptance fixtures, and private operational evidence are excluded from Git.
