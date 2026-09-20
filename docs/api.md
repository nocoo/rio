# Rio API

All API endpoints are same-origin JSON behind Cloudflare Access, except the public GET /api/live liveness endpoint. The public product homepage is `/`; the private browser application is `/app`. Both private path families share the existing Access audience and a domain-scoped cookie. See [Access configuration](access.md). Mutation requests require an Origin header matching the application origin. Error responses include `{ "error": { "code": "...", "message": "..." } }`. The `X-Request-Id` response header identifies the request; route errors also include it in the error body. Credentials are write-only.

Shared TypeScript response types are in `shared/types.ts` and `shared/voice.ts`.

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

GatewayInput includes `name`, `machine`, `profile`, `url`, `voice`, `prompt`, `approvalMode`, `apiKey`, `accessClientId`, and `accessClientSecret`. `approvalMode` is `ask` or `auto`; new UI configurations and migrated records default to `ask`. Each run snapshots the value at admission and exposes it in `Run.approvalMode`. Changing the gateway setting affects new tasks only.

The Worker records approval decisions by exact `(run_id, request_id)`. Confirmed repeats do not send another Hermes request. Concurrent decisions are claimed before forwarding. Auto mode sends `once` for each eligible request; it does not send permanent Hermes grants. An uncertain automatic response is not retried automatically and leaves a pending request for explicit review. Confirmed receipts suppress stale approval snapshots.

During a text run, additional input is an explicitly labeled steer action. A switch of agent starts a separate conversation and retains the previous one in history.

## Voice settings and sessions

Voice routes are available in local development and production. Azure connection settings are separate from each gateway’s voice and prompt.

| Request | Body | Response |
| --- | --- | --- |
| GET /api/voice/settings | | `{ settings: VoiceSettings or null }` |
| PUT /api/voice/settings | `{ endpoint, deployment, apiKey }` | `{ settings: VoiceSettings }` |
| GET /api/voice/sessions/current | | `{ session: VoiceSession or null }` |
| POST /api/voice/sessions | `{ requestId: UUID, conversationId: UUID, sdp }` | `{ session: VoiceSession, sdp: answer or null }` |
| GET /api/voice/sessions/:id/status | | `{ session: VoiceSession }` |
| POST /api/voice/sessions/:id/heartbeat | `{ connected: boolean }` | `{ session: VoiceSession }` |
| POST /api/voice/sessions/:id/close | `{}` | `{ session: VoiceSession }` |

Settings accept HTTPS Azure resource origins under `openai.azure.com` or `services.ai.azure.com`. A trailing `/openai/v1` is normalized away. Blank keys preserve the saved key only if the endpoint is unchanged. Reads return `hasKey`, never the secret. Configuration reads and writes make no provider request.

An active call owns its conversation's foreground task. Text submission to that conversation returns 409. The server deduplicates voice requests before forwarding them to Hermes. Browser code must not execute `session.delegation.created` events.

Existing `/api/runs/:id/stop`, `/steer`, and `/approval` controls route through the owning voice coordinator during a live call and return `{ session: VoiceSession }`. They use the original task and exact approval request IDs. After voice ends, ordinary run controls and polling remain available. Voice-owned runs reject direct browser SSE subscriptions.

The browser supplies a stable session request ID. Reusing it with a changed SDP or conversation returns 409. Repeating the same request cannot issue another Azure creation POST. A lost creation response must be recovered by status or closed, never automatically replaced with another paid session.

Backgrounding or leaving the page immediately stops owned microphone tracks and playback, releases its wake lock, and sends a best-effort close beacon. Foregrounding only recovers status; a new call requires an explicit action.

Browser heartbeats run every two seconds. Status reads do not renew the browser lease. Server alarms enforce a 10-minute duration limit, two minutes without user transcript activity, and a 25-second heartbeat deadline. Shutdown allows 15 seconds for `session.closed`; missing final usage remains explicitly unconfirmed. These are application deadlines with alarm/network scheduling delay, not Azure billing caps.
