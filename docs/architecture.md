# Rio architecture

Research and validation date: **2026-09-20**. Production includes Azure Foundry voice and secondary text conversations. Mongo/default and Cherry passed real local voice delegation; both also passed production text routing. See [voice evidence](local-voice.md) and [production validation](validation.md) for the acceptance boundaries.

## Decisions and evidence

| Question | Decision and evidence |
| --- | --- |
| Can a deployed Worker reach an existing local Hermes agent securely? | Yes. Both profiles completed real file-reading and multi-turn tests through Access and a named Tunnel. See [validation](validation.md). |
| Which Hermes service is used? | The API Server adapter inside the existing `hermes gateway run` processes, not a new Desktop `hermes serve` process. |
| How are profiles addressed? | Independent loopback ports, HTTPS hostnames, API keys, Access service tokens, and Rio bindings. One named Tunnel serves this machine. |
| What is available? | Production voice, native WebRTC, captions, per-agent personality and approval settings, plus text, history, task controls, and diagnostics. |
| Which voice API was researched? | GPT-Live 1 (`gpt-live-1`), released on 2026-09-10 according to the OpenAI changelog. Use the Live session protocol, not a GPT-4o Chat Completions endpoint. [O1][O2] |
| Can Hermes perform delegated work? | Live client delegation allows an application-controlled backend. Hermes Desktop already implements this pattern. [O3][H1–H3] |

The installed Hermes runtime is 0.21.1 at `b7ac3ba1cdf89f94dfe86de27e01358b194f4053`. Research used the separate, ignored `reference/hermes-agent` checkout, 0.21.3 at `30de041b011aa3d3830a7ffa05815e2cb2f063be`. Runtime capabilities were verified before use; no Hermes source upgrade was needed.

## Deployed text topology

```mermaid
flowchart LR
    B[Phone or desktop browser] --> P[Public homepage and assets]
    B --> A[Access: private app and API]
    A --> W[Rio Worker: identity, API, routing]
    W <--> D[(D1: ownership, routes, run admission)]
    W --> S[Access: per-gateway Service Auth]
    S --> T[Named Tunnel: rio-mbp]
    T --> M[Default gateway: 127.0.0.1:8642]
    T --> C[Cherry gateway: 127.0.0.1:8643]
```

| Surface | Address |
| --- | --- |
| Public product homepage | `https://rio.hexly.ai/` |
| Private production application | `https://rio.hexly.ai/app` |
| Local application | `https://rio.dev.hexly.ai/app` → local port 7054 |
| Mongo / default | `https://rio-tun-mongo.hexly.ai` → loopback 8642 |
| Cherry / cherry | `https://rio-tun-cherry.hexly.ai` → loopback 8643 |

The Tunnel hosts are single-level names under `hexly.ai` and use Cloudflare edge HTTPS. Advanced Certificate Manager was not enabled. The development hostname uses the machine's existing Caddy wildcard certificate; it is a separate local route.

React views use `useRio` as their view model. Hono handles Worker routing, D1 stores durable ownership and admission records, and native Fetch/Streams carries requests and SSE. The text product needs no additional agent framework, Durable Object, queue, media server, or local bridge service.

Hermes remains responsible for models, tools, profile memory, approvals, and session history. API sessions are new Rio conversations; they do not take over Telegram or Discord conversations. The `api_server` tool configuration remains the authority for available tools and can differ from another Hermes platform.

## Routing and storage

Ownership is fixed by `Access subject → Rio conversation → gateway ID → Hermes session ID`. A run adds `Rio request ID → Rio run ID → Hermes run ID`. Every operation rechecks the owning subject; an ID alone never grants access.

A gateway stores its name, voice, editable prompt, tool approval policy, machine, profile label, HTTPS origin, last diagnostic status/time, and encrypted credentials. The selected gateway supplies the speaking identity as `You are <name>.` followed by its prompt. The first gateway is the initial selection; the browser remembers subsequent selections in localStorage. The profile label documents the process behind its configured origin; it is not a remote process selector. Used gateway routes cannot be retargeted to another machine, profile, or URL. Add another binding instead.

Hermes also supports multiplexed `/p/<profile>/...` routing. Rio uses separate origins for the two existing processes and does not merge their supervisors or expose arbitrary profile/path proxying. [H4][H8]

One named Tunnel can publish several gateways on a machine. Another machine gets its own connector topology and bindings. Do not place distinct machine identities behind interchangeable HA replicas of the same Tunnel: a hostname must resolve to the intended agent, not a random replica.

D1 retains encrypted gateway/voice credentials, conversation mappings, request hashes, pending admission input, voice-call reservations, run status/output, and exact-request approval receipts. Hermes is the primary task-history store. Rio fetches the latest 200 raw history records and displays user/assistant text; the conversation list contains the latest 100 entries. This is not a complete history archive or an end-to-end encrypted system.

## Text execution and recovery

| Operation | Hermes endpoint |
| --- | --- |
| Health and capabilities | `GET /health/detailed`, `GET /v1/capabilities` |
| Session creation/history | `POST /api/sessions`, `GET /api/sessions/{id}/messages` |
| Admission | `POST /v1/runs`, with `input`, `session_id`, and `Idempotency-Key` |
| Events/status | `GET /v1/runs/{id}/events`, `GET /v1/runs/{id}` |
| Control | `POST /v1/runs/{id}/steer`, `/stop`, `/approval` |

HTTP control requests and an independent SSE response provide bidirectional application interaction. The actual agent task belongs to Hermes, not to a Worker background promise.

1. The browser creates a request UUID. D1 binds it to the conversation and input hash before upstream admission.
2. Hermes receives the stable key `rio:<Rio run ID>`. If admission becomes uncertain, retry the same record and key. A changed input with the same request ID returns 409.
3. A D1 unique index permits one active run per conversation. Resubmission of an old completed request returns that run rather than executing again.
4. Unconfirmed admission may be retried for 23 hours, below Hermes's 24-hour retention horizon. After that, inspect the existing task instead of starting an automatic replacement.
5. Worker requests identify themselves as `Rio/<version>` and carry the gateway's service credentials and Bearer key. Upstream redirects are rejected.

Hermes SSE payloads use the `event` field, including `message.delta`, `tool.started`, and `run.completed`. Heartbeats are comments. The Worker streams the body without buffering it; the browser's EventSource handles frame boundaries and UTF-8.

**There is one event consumer per run.** Hermes's run queue is not a replayable event log. A D1 claim prevents a second subscription. After a disconnect or refresh, Rio polls status and history; it neither resubscribes upstream nor automatically resubmits the prompt. [H5]

Stop is cooperative and initially returns `stopping`; the UI waits for a terminal status. Additional text during a run is an explicit steer operation. Approvals preserve Hermes's precise request ID and accept only `once` or `deny`. No interruption can undo a tool action that already completed. Admission idempotency does not make arbitrary external side effects exactly-once.

Accepted messages and directions are displayed immediately, then reconciled against Hermes history using their positions in the conversation. Delayed history must not erase a newly accepted message, and repeated identical messages remain distinct. The installed Hermes version does not reliably persist mid-run directions as standalone user rows; those local direction bubbles are retained in the current browser session, while the original task and its final result remain recoverable after reload.

## Security boundaries

The application and gateways have separate Access applications:

- **People:** The existing `rio-auth` application protects `/app`, `/app/*`, `/api`, and `/api/*` on `rio.hexly.ai`. The more specific existing `/api/live` Bypass remains public. The Worker independently verifies the JWT signature, issuer, audience, expiry, and human subject/email claims on private paths. It scopes storage by subject rather than trusting an email header.
- **Services:** Each Tunnel hostname accepts only its own service token using a Service Auth policy. The connector also validates the corresponding Access audience. The gateway separately requires its own Hermes API key.

The browser never receives the gateway credentials and never calls a gateway origin directly. AES-GCM encrypts the credentials in D1 using a random IV and `owner ID:gateway ID` as associated data. `ENCRYPTION_KEY` is a Worker Secret. Replacing that key without re-encrypting existing rows makes the saved credentials unreadable.

Mutation requests require the application's Origin header, bodies are limited to 32 KiB, and configured gateway addresses must be HTTPS origins without user information or arbitrary paths. There is no user-controlled transparent proxy. Secret inputs clear after saving or closing Settings.

The homepage, artwork, fonts, and frontend bundles are public and contain no owner data. They still run through the Worker for host validation and security headers. `/app` HTML is served only after authentication and carries `Cache-Control: no-store` and `X-Robots-Tag: noindex, nofollow`. The Worker explicitly serves the application shell for private app paths; unknown public paths do not receive a catch-all SPA document.

The public React view neither mounts private view models nor makes business API requests. The private app is loaded lazily after navigating to `/app`; the same-origin Access cookie then authorizes its API calls. Keep Cookie Path Attribute disabled so both path families share the cookie, and retain the existing Access application/audience. See [Access configuration](access.md).

`workers.dev` and preview URLs are disabled. Production has no `LOCAL_DEV` binding; the local bypass accepts only designated development hosts. Security headers restrict embedding, content sources, and device access. Public documents disable microphone access; private app documents permit same-origin capture after an explicit gesture.

`GET /api/live` remains the only public API endpoint. It returns service/version/revision metadata without checking the gateway or incurring model calls. Gateway diagnostics check health, capabilities, and durable idempotency separately. Application failure logs contain request IDs and error categories, not credentials or full prompts.

Tunnel provides outbound connectivity and transport, not application authorization. Both Hermes listeners stay on loopback and no router ports are opened. Quick Tunnels are unsuitable for this SSE path; the documented Quick Tunnel service does not support SSE. [C1–C5][C8]

## Azure voice architecture

Voice reuses the validated text transport. Desktop's voice protocol and delegation handling are references, while its `hermes serve` JSON-RPC execution path is a different backend and is not copied. [H2][H3][H6]

```mermaid
sequenceDiagram
    participant B as Browser
    participant V as GPT-Live
    participant R as Rio voice coordinator
    participant H as Selected Hermes gateway
    B->>V: WebRTC audio and data channel
    V->>R: Transcript fragments and delegation event
    R->>R: Context assembly and delegation deduplication
    R->>H: Existing Runs API, fixed profile/session
    H-->>R: Task progress, approval, assistant result
    R->>V: Thinking/commentary append for that delegation
    V-->>B: Speech while continuing to receive input
```

### Session setup

The browser obtains microphone permission from an explicit gesture, creates an `RTCPeerConnection`, `oai-events` channel, and SDP offer. A protected Rio API validates the user and conversation. A native Durable Object creates `POST {Azure resource}/openai/v1/live/sessions` with the configured deployment, `delegation: {type: client}`, speaking instructions, and selected voice. Azure settings are owner-scoped, encrypted, and write-only for the key; saving them never starts a call. Only documented Azure fields are sent.

The server retains the session ID and attaches at `/openai/v1/live/sessions/{id}/attach`. WebRTC creation accepts the resource key as a bearer credential; sideband uses Azure's `api-key` header. On the tested Foundry resource, reusing bearer-key authentication for the upgrade produced a 302. Rio rejects redirects and never places the key in a connection URL. The microphone stays disabled until the coordinator, data channel, and `session.started` are ready. HTTP creation already starts the session, so no second `session.start` is sent. [O4][O5][A1][A2]

WebRTC media travels between browser and provider. The sideband also reflects audio frames; the Worker cannot be described as never receiving audio. Discard those frames without logging, persistence, or playback, and measure their processing cost. A compatible provider must implement Live session creation, WebRTC SDP, delegation, sideband, and closure; ordinary Chat Completions compatibility is insufficient.

Playback uses one native HTML audio element attached to the WebRTC stream. Input and output levels come from `RTCPeerConnection.getStats()` at 10 Hz. Application code does not create an AudioContext or analyser for the call; this avoids the Web Audio interaction associated with the reported Safari crackling.

### Delegation and context

A delegation event has no task text. The coordinator collects `session.input_transcript.delta` and `session.output_transcript.delta` with their timestamps, then assembles recent context around the delegation's `offset_ms`. It briefly waits for late fragments and deduplicates both delegation IDs and already-submitted user timestamp ranges. Timestamps are not reliable sentence boundaries. [O3]

Desktop's `delegationPrompt()` combines recent utterances and spoken context. The Gateway Runs API has no Desktop `surface: voice-live` or `voice_context` contract. Rio includes recent transcript context and voice-style instructions in its ordinary Runs `input`. This context is recorded in the Hermes session. The browser history replaces Rio's prompt wrapper with the user-facing utterance. [H2][H3][H5]

Completed assistant results return through `session.commentary.append` for the current delegation. Live may paraphrase them. `session.thinking.append` carries brief status, never private reasoning or raw tools. Appends are bounded to 480 UTF-8 bytes, conservatively below the protocol's 500-token limit for Chinese as well as English. Long results explicitly direct the user to full task history. [O3]

### Coordination, interruptions, and persistence

One Durable Object per Live session owns sideband events, transcript assembly, delegation deduplication, result delivery, time limits, and closure. The browser never executes a delegation. D1 enforces one open call per owner and excludes concurrent text admission into its conversation.

Ownership, provider/run IDs, processed delegations, and result-delivery state are persisted before external work. Unknown Hermes admission reuses its fixed request identity. Unknown steering is not automatically repeated, and an unconfirmed correction prevents the earlier result from being announced as current. A coordinator restart closes the existing session; it never automatically creates a new paid call.

Audio interruption and task interruption are separate. Additional information steers the foreground task. Stop waits for a terminal status. Each new run snapshots the gateway’s `ask` or `auto` approval mode. Ask mode presents the exact pending request; auto mode sends `once` for each eligible request from the Worker. D1 claims and confirms replies by run/request ID, hides stale confirmed requests, and never automatically retries an uncertain reply. Spoken agreement does not change the saved policy. Ending voice leaves existing Hermes work available through ordinary run status and history.

An outbound sideband WebSocket prevents Durable Object hibernation and can incur duration charges. It is not an indefinitely free idle connection. [C7]

### Cost controls and acceptance

OpenAI's research-time GPT-Live list price was $0.05/minute; this is not a statement of the owner's Azure billing terms. Verify the configured Azure deployment's current pricing separately. Muting and tool wait time do not end a session. [O2][O4][O6]

A connected call requests a browser screen wake lock. Ending, page departure, or `document.hidden` immediately releases owned media and the lock. Backgrounding cancels pending startup and closes a session even if its creation response arrives later. A best-effort close beacon requests provider shutdown; server heartbeat limits remain the cleanup backstop. Returning to the foreground never starts a replacement call. Unsupported or denied wake locks do not prevent audio use.

Normal tests create no paid sessions. Server alarms cap each call at ten minutes, two minutes without user transcript activity, and 25 seconds without a browser heartbeat. Closing allows 15 seconds for final provider acknowledgment. Scheduling and network delays mean these are application limits, not vendor monetary caps.

Enforce server-side duration and concurrency limits. `session.usage.updated.usage.seconds` is cumulative and must not be summed repeatedly. Wait for `session.closed` when ending a session; otherwise report final usage as unconfirmed. Muting does not stop billing. A long Hermes task may continue after voice ends.

Real local acceptance verified Azure speech input, delegated Hermes file reads through both profile Tunnels, exact nonces in Azure output transcripts, incoming WebRTC audio, and confirmed closure (Mongo 31.4 seconds; Cherry 31 seconds). The owner subsequently confirmed normal production Safari audio. Physical wake-lock/background behavior, echo/Bluetooth, Chinese corrections, interruption, and network transitions remain separate device checks. See [the evidence and limits](local-voice.md).

## Alternative connectivity

Workers VPC was a beta alternative at research time. A VPC service binding could avoid a public gateway hostname but adds infrastructure-specific bindings and a separate access model. The selected HTTPS plus Access Service Auth design supports independently configured machines and gateway origins without that dependency. Reassess VPC only if the requirement changes; the Hermes protocol is independent of this choice. [C9]

## References

Official pages were retrieved during the 2026-09-20 research. Hermes links are pinned to the research commit.

### OpenAI

- [O1: API changelog](https://developers.openai.com/api/docs/changelog)
- [O2: GPT-Live 1](https://developers.openai.com/api/docs/models/gpt-live-1)
- [O3: Live delegation and tools](https://developers.openai.com/api/docs/guides/live-delegation)
- [O4: Live WebRTC](https://developers.openai.com/api/docs/guides/voice-webrtc?api=live)
- [O5: Voice sideband and server controls](https://developers.openai.com/api/docs/guides/voice-server-controls?api=live)
- [O6: Voice latency and cost](https://developers.openai.com/api/docs/guides/voice-latency-cost?api=live)
- [O7: Live conversations](https://developers.openai.com/api/docs/guides/live-conversations)

### Hermes

- [H1: Desktop voice documentation](https://github.com/NousResearch/hermes-agent/blob/30de041b011aa3d3830a7ffa05815e2cb2f063be/website/docs/user-guide/features/voice-mode.md#desktop-gpt-live-voice-chat-mode-full-duplex-delegates-to-hermes)
- [H2: Browser media and Live events](https://github.com/NousResearch/hermes-agent/blob/30de041b011aa3d3830a7ffa05815e2cb2f063be/apps/desktop/src/lib/voice-live.ts)
- [H3: Desktop delegation coordination](https://github.com/NousResearch/hermes-agent/blob/30de041b011aa3d3830a7ffa05815e2cb2f063be/apps/desktop/src/app/chat/composer/hooks/use-voice-live-conversation.ts)
- [H4: API Server documentation](https://github.com/NousResearch/hermes-agent/blob/30de041b011aa3d3830a7ffa05815e2cb2f063be/website/docs/user-guide/features/api-server.md)
- [H5: Runs, SSE, approvals, and stop implementation](https://github.com/NousResearch/hermes-agent/blob/30de041b011aa3d3830a7ffa05815e2cb2f063be/gateway/platforms/api_server_runs.py)
- [H6: Desktop service boundaries](https://github.com/NousResearch/hermes-agent/blob/30de041b011aa3d3830a7ffa05815e2cb2f063be/apps/desktop/src/AGENTS.md)
- [H7: Live sessions and provider configuration](https://github.com/NousResearch/hermes-agent/blob/30de041b011aa3d3830a7ffa05815e2cb2f063be/tools/voice_live.py)
- [H8: API authentication, capabilities, and sessions](https://github.com/NousResearch/hermes-agent/blob/30de041b011aa3d3830a7ffa05815e2cb2f063be/gateway/platforms/api_server.py)

### Azure

- [A1: GPT-Live via WebRTC](https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/gpt-live-webrtc)
- [A2: GPT-Live event reference](https://learn.microsoft.com/en-us/azure/foundry/openai/gpt-live-reference)

### Cloudflare

- [C1: Access service tokens](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/)
- [C2: Access JWT validation](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/)
- [C3: Tunnel architecture](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/) and [remote Tunnel setup](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/get-started/create-remote-tunnel/)
- [C4: Quick Tunnel limits](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/trycloudflare/)
- [C5: Worker Streams](https://developers.cloudflare.com/workers/runtime-apis/streams/)
- [C6: Worker Secrets](https://developers.cloudflare.com/workers/configuration/secrets/)
- [C7: Durable Object lifecycle](https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/) and [pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)
- [C8: Worker-first assets](https://developers.cloudflare.com/workers/static-assets/routing/worker-script/) and [workers.dev](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/)
- [C9: Workers VPC](https://developers.cloudflare.com/workers-vpc/)
- [C10: cloudflared run parameters](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/configure-tunnels/cloudflared-parameters/run-parameters/)
