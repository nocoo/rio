<h1 align="center">Rio</h1>
<p align="center">A web voice interface for local Hermes agents, powered by GPT-Live and Cloudflare Workers, Access, and Tunnel.</p>
<p align="center"><a href="https://rio.hexly.ai">Website</a> · <a href="../README.md">简体中文</a></p>

## What it does

Rio separates the GPT-Live voice interaction layer from local Hermes reasoning and tool execution, exposing each local Gateway profile as an independently selectable agent.

The current `main` branch holds the architecture research, phased POC plan, and base Cloudflare Worker + Vite scaffold (including `GET /api/live`), progressing from a verified text round trip before enabling live voice.

## Features

- **Architecture and security boundaries**: Defines fail-closed Cloudflare Access for browsers, separate Gateway Service Auth and Hermes API credentials, Origin checks, and idempotency boundaries.
- **Phased POC plan**: Validates a real text round trip from the deployed Worker to the local default Hermes Gateway before adding live voice and tool delegation.
- **Base Worker and health check**: Ships a Hono + React + Cloudflare Vite scaffold with the `GET /api/live` endpoint.

## Development

Run from the repository root (Bun 1.4+):

```sh
bun install --frozen-lockfile
bun run dev             # Start local cf dev server (127.0.0.1:7054)
bun run build           # Build Build Output v1 artifacts (.cloudflare/output)
bun run deploy:check    # Build and run cf deploy --prebuilt --dry-run
```

## Tests

```sh
bun run typecheck       # TypeScript typecheck
bun run lint            # Biome check-only (0 warnings)
bun run test            # Vitest unit tests
bun run test:coverage   # Vitest unit tests with coverage
```

## Stack

| Technology | Role |
| --- | --- |
| Hono / Cloudflare Workers | Worker routing, `/api/live` health check, and static asset hosting |
| React 19 / Vite 8 / `@cloudflare/vite-plugin` | Web UI and build pipeline |
| Vitest / Biome / TypeScript | Unit testing, linting, and strict type checking |

## Documentation

- [Architecture & Feasibility](architecture.md) — GPT-Live, Hermes, and Cloudflare protocol, ownership, and security boundaries
- [Phased POC Plan](poc-plan.md) — Default Gateway, named Tunnel, real tool validation, and rollback plan
- [Web & Mobile Experience](experience.md) — Voice interface, immersive settings, and motion direction
- [AGENTS.md](../AGENTS.md) — Project boundaries, quality contract, and release conventions
- [Retrospective.md](../Retrospective.md) — Incident and retrospective log

## License

This repository does not currently include a `LICENSE` file.
