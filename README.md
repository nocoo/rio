<p align="center"><img src="logo.png" width="104" alt="Rio" /></p>
<h1 align="center">Rio</h1>
<p align="center">A little clarity. A natural conversation.</p>
<p align="center"><a href="https://rio.hexly.ai">Open Rio</a> · <a href="docs/architecture.md">Architecture</a> · <a href="docs/poc-plan.md">Setup</a> · <a href="docs/validation.md">Validation</a></p>

Rio is a lightweight web client for your local Hermes agents. Choose an agent, send a message, and use its existing models, tools, and memory from your phone or computer.

The text POC is deployed at **https://rio.hexly.ai**, protected by Cloudflare Access. Both the default and cherry profiles have passed real file-reading, conversation, and routing checks through the deployed Worker. GPT-Live voice and provider settings are the next phase; no voice sessions have been created.

## What works

- Independent gateway connections for each machine and Hermes profile.
- Streaming replies, tool activity, conversation history, steering, stopping, and single-action approvals.
- Immersive settings with connection diagnostics and a Tunnel setup guide.
- Write-only credentials, encrypted storage, and separate human and service authentication.

The interface uses warm ivory, teal, glass artwork, locally bundled typography, and restrained motion. Desktop and mobile layouts are tested with Playwright. See the [experience notes](docs/experience.md).

## Connection

```mermaid
flowchart LR
  B[Browser] --> A[Access: human login]
  A --> W[Rio Worker]
  W --> D[(D1: routes and encrypted credentials)]
  W --> S[Access: service authentication]
  S --> T[Named Cloudflare Tunnel]
  T --> M[Default Hermes gateway · 8642]
  T --> C[Cherry Hermes gateway · 8643]
```

Rio uses the API adapter inside each existing `hermes gateway run` process. The browser communicates only with Rio. Agent work runs on the selected local gateway, and Hermes retains the conversation history.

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

Open **http://127.0.0.1:7054**. On the configured development machine, **https://rio.dev.hexly.ai** proxies to the same port through the existing Caddy wildcard certificate. Local D1 state and encryption keys are separate from production.

If this machine blocks the npm registry, use the temporary package mirror documented in its machine rules. Do not change the committed lockfile to mirror-specific URLs.

## Verification and deployment

```sh
bun run check
bun run test:browser
bunx --no-install wrangler d1 migrations apply rio --remote
bun run deploy
```

Before a first deployment, configure Access, the named Tunnel, D1, the custom domain, and the `ENCRYPTION_KEY` Worker Secret as described in the [deployment guide](docs/poc-plan.md). Development and preview URLs on `workers.dev` are disabled.

Runtime tests use isolated D1, simulated Hermes responses, and signed JWT fixtures. Browser tests also use fixtures and make no paid model calls. The separate [production validation record](docs/validation.md) documents real model and tool execution.

`GET /api/live` is a public, non-sensitive Worker liveness check. Gateway readiness is checked separately in Settings. The Mac and its gateway processes must be running for conversations to work.

## Documentation

- [Architecture and deferred voice design](docs/architecture.md)
- [Deployment, Tunnel setup, operations, and rollback](docs/poc-plan.md)
- [Text API contract](docs/api.md)
- [Interface and mobile behavior](docs/experience.md)
- [Production validation and known limits](docs/validation.md)

The public repository contains source and documentation. Credentials, local databases, reference checkouts, acceptance fixtures, and private operational evidence are excluded from Git.
