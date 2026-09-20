# Rio text API

All endpoints are same-origin JSON behind Cloudflare Access, except the public GET /api/live liveness endpoint. Mutation requests require an Origin header matching the application origin. Error responses use `{ "error": { "code": "...", "message": "...", "requestId": "..." } }`. Credentials are write-only.

Shared TypeScript response types are in `shared/types.ts`.

| Request | Body | Response |
| --- | --- | --- |
| GET /api/me | | `{ user: { name, email } }` |
| GET /api/gateways | | `{ gateways: Gateway[] }` |
| POST /api/gateways | GatewayInput | `{ gateway: Gateway }` |
| PUT /api/gateways/:id | GatewayInput; empty credential fields preserve saved values | `{ gateway: Gateway }` |
| POST /api/gateways/:id/test | `{}` | `{ diagnostic: Diagnostic }` |
| GET /api/conversations | | `{ conversations: Conversation[] }` |
| POST /api/conversations | `{ gatewayId, title? }` | `{ conversation: Conversation }` |
| GET /api/conversations/:id | | `{ conversation, messages: Message[] }` |
| POST /api/conversations/:id/runs | `{ input: string, requestId: UUID }` | `{ run: Run }` |
| GET /api/runs/:id | | `{ run: Run }` |
| GET /api/runs/:id/events | | SSE with Hermes RunEvent JSON in each data frame |
| POST /api/runs/:id/stop | `{}` | `{ status: "stopping" }` |
| POST /api/runs/:id/steer | `{ input: string }` | `{ accepted: true }` |
| POST /api/runs/:id/approval | `{ requestId: string, choice: "once" or "deny" }` | `{ resolved: true }` |

Hermes events use the `event` discriminator, including `message.delta`, `tool.started`, `tool.completed`, `approval.request`, `run.completed`, `run.failed`, `run.cancelled`, `run.interrupted`. Render text only from assistant text events, not tool arguments or reasoning. On terminal events or broken streams, refresh run status and conversation history. There is exactly one event subscription per run; reconnect by polling status, never opening a second SSE subscriber or resubmitting the prompt automatically.

The first product is text only. Do not show microphone or GPT-Live configuration. Show real gateway diagnostics, multi-turn history, clear task progress, and an explicit stop action. During a run, additional input is an explicitly labeled steer action. A switch of agent starts a separate conversation and retains the previous one in history.
