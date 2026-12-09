# Local Azure GPT-Live integration

Implementation, fixture validation, and real Azure/Hermes acceptance: **2026-09-20**.

The local voice application is available at **https://rio.dev.hexly.ai/app** on port **7054**. Production at **https://rio.hexly.ai/app** runs the same voice architecture behind Cloudflare Access. Both root URLs serve the public product homepage. Local and production D1 configurations remain separate.

**The real local voice loop passed.** The owner's saved Azure resource accepted browser WebRTC and an authenticated server sideband. A generated spoken request caused Mongo/default Hermes to read a fresh nonce file through the existing Tunnel. Azure returned the nonce in its output transcript and delivered audio to the browser. The provider confirmed closure and **31.4 seconds** of final usage. This used generated speech as the browser's microphone source. A separate Cherry check also passed, and the owner subsequently confirmed normal production Safari audio. Remaining hardware acceptance is listed below.

## Configure the local product

1. Open **Settings → Voice connection**.
2. Enter the Azure resource endpoint, for example `https://your-resource.openai.azure.com`. Use the resource endpoint, not a Foundry portal or project-management URL.
3. Enter the deployment name of a GPT-Live 1 model in that resource. This can differ from the model's `gpt-live-1` identifier.
4. Enter the resource's API key. Select the supported voice separately under **Settings → Your agents → Agent settings**, alongside the editable prompt and tool approval policy.
5. Save. The form clears the key; subsequent reads show only that a key is saved. An empty key on later saves preserves the existing key, unless the resource endpoint changes.
6. Choose Mongo/default or Cherry/cherry on the home screen, select **Let’s talk**, and permit the microphone. The first agent is selected initially; subsequent choices are remembered in the browser.

Saving settings and opening the page never start a paid call. The provider key is encrypted in local D1 using the existing local `ENCRYPTION_KEY` and the owner's identity as authenticated encryption context. No key is placed in browser storage or returned by configuration reads. Local configuration is separate from production. Both environments currently have saved provider settings; deployments must preserve their encryption keys.

## Runtime design

```mermaid
sequenceDiagram
    participant B as Browser
    participant W as Rio Worker
    participant D as Voice Durable Object
    participant A as Azure GPT-Live
    participant H as Selected Hermes gateway
    B->>W: Authenticated SDP offer, stable request ID
    W->>D: Owned conversation and call request
    D->>A: Create WebRTC session with client delegation
    D->>A: Attach authenticated sideband
    D-->>B: SDP answer after control connection is ready
    B<<->>A: WebRTC media and oai-events
    A->>D: Timestamped transcript and delegation
    D->>H: Runs API through Access and Tunnel
    H-->>D: Progress, exact approval, final result
    D->>A: Thinking or commentary append
    A-->>B: Spoken response, while listening
    B->>D: Close request
    D->>A: session.close
    A-->>D: session.closed with final cumulative usage
```

The browser owns microphone capture, playback, native WebRTC, and immediate captions. Input tracks remain disabled until the server's sideband, browser data channel, and provider's `session.started` are ready. Input activity, output activity, and Hermes task state are independent. Audio is not uploaded through a Worker HTTP media proxy. The Azure sideband can reflect audio; Rio drops those frames without logging or persisting them.

One native Durable Object owns each paid session. D1 reserves one active call per owner and prevents concurrent text admission to the voice conversation. The Durable Object stores ownership, encrypted provider configuration, Azure session identity, recent transcript fragments, delegation state, and task/result delivery state. Its encrypted provider credential copy and cached SDP answer are cleared when the call ends; saved D1 settings remain available for the next explicit call.

The browser polls authenticated control status every two seconds. The service-to-service sideband is a WebSocket. The Hermes stream uses Workers' native `EventSource.from()` on the already-authenticated response, with one durable stream claim and independent status reconciliation. No additional SDK, media bridge, local Hermes process, or listening port was introduced.

### Delegation and correctness

`session.delegation.created` has no task text. Rio assembles the recent timestamped conversation around `offset_ms`, allowing a short interval for late fragments. Same-speaker fragments can overlap the other speaker; fragments are not treated as authoritative completed turns. The prompt includes recent context and concise spoken-answer instructions in the existing Runs API's ordinary `input` field.

Delegation IDs and already-submitted user transcript ranges prevent repeat execution. An uncertain admission retains the same request/input and Hermes idempotency key. Additional speech steers the current foreground run. A failed or uncertain steer is not retried automatically; its final result is withheld as current and the user is told that the correction was unconfirmed. A UI stop waits for a terminal status and does not report cancellation just because the stop request was accepted.

Each new task snapshots its agent’s saved **Ask each time** or **Always approve (YOLO)** policy. Ask mode offers **Allow once** or **Deny** for the exact pending request. Auto mode sends `once` from the Worker for each eligible request, with D1 receipts preventing repeated replies. An uncertain automatic response is left for manual review. Spoken agreement does not change the policy. Credentials and raw tool/reasoning output are not voice progress messages.

Completed results are appended using their current delegation ID. Each append is at most 480 UTF-8 bytes, a conservative bound below the 500-token limit for byte-level tokenization, including Chinese and emoji. Very long spoken results are bounded and explicitly point to the complete text result. Appended acknowledgments confirm context injection, not that audio was heard. Hermes retains the full task input/history; Rio displays the user-facing utterance in place of its own voice prompt wrapper.

### Lifetime and recovery

- One call per owner, at most 10 minutes per call.
- Close after two minutes without user transcript activity or 25 seconds without a browser heartbeat. Alarms run approximately every two seconds; in-flight network work can delay a deadline.
- A WebSocket handshake timeout is cleared once connected; it is not the call lifetime.
- Hanging up stops microphone capture immediately, requests provider closure, and retains the control connection while waiting for final usage. A separate **Stop task** action controls Hermes; hanging up alone does not cancel work.
- A connected call requests a screen wake lock. Hangup or backgrounding releases it. Backgrounding and page departure immediately release microphone, playback, and WebRTC and attempt a close beacon. Pending startup is cancelled; a late session response is closed. Server alarms enforce cleanup if the beacon is lost. Foregrounding never reopens the microphone or creates a replacement session.
- A coordinator restart closes the old voice session rather than continuing with missing sideband history. Hermes work remains discoverable through the original run and conversation IDs.
- `usage.seconds` snapshots are cumulative. Final usage is confirmed only by `session.closed` with valid usage. A 15-second close deadline produces an explicitly unconfirmed result if Azure does not acknowledge.

Muting does not stop billing. Duration limits are application controls, not guaranteed Azure monetary caps. Verify Azure's model access, region and capacity availability, networking, and pricing for the configured deployment. An active outbound sideband prevents Durable Object hibernation.

## Verification completed

| Layer | Evidence |
| --- | --- |
| Types/build | `bun run check` passes. |
| Workerd and pure context tests | Twelve tests pass, using isolated D1/Durable Objects, signed Access JWTs, a simulated Azure sideband, and simulated Hermes. |
| Browser | Twenty-two tests pass across desktop and mobile Chromium emulation, including successive text, delayed history, permission settings and duplicate prevention, wake-lock release, and background startup cancellation. |
| Media | Native browser-to-browser WebRTC carries synthetic audio. Captions use actual data-channel events. Levels come from getStats; the fixture rejects application AudioContext creation. |
| Controls | Independent mute, spinning/disabled approval buttons, stale-card suppression, closure, final usage, and immediate media release are verified. |
| Configuration | Save/reload, write-only encrypted keys, owner isolation, endpoint validation, and no paid creation on settings interactions are verified. |
| Recovery | Same-request creation, delegation deduplication, admission replay, uncertain-correction suppression, single stream ownership, cumulative usage, and abandoned-browser cleanup are verified. |
| Refresh | Browser emits an accepted close beacon and does not reopen the microphone or create a replacement session. Beacon delivery is best effort; server abandonment closure is verified separately in workerd. |
| Local UI | Real local HTTPS settings pages show both saved gateways, no script errors, and no horizontal overflow at desktop and 390-pixel mobile sizes. Ignored screenshots are in `.dream-loop/voice-*.png`. |

The loopback WebRTC provider supplies fixture transcripts and results. It is not Azure speech inference or a real Hermes voice call. Existing real text-through-Tunnel proof for both profiles is in [production validation](validation.md).

## Real Azure and Hermes evidence

The successful call used the saved Foundry resource, `gpt-live-1` deployment, and `marin` voice. Chromium opened the actual local product without API fixtures. A native Web Audio stream supplied locally generated speech, followed by continuous silence, over native WebRTC. The spoken request supplied `/tmp/rio-voice-check.txt`, but not its contents. The file contained three words and a fresh random four-digit value.

| Evidence | Result |
| --- | --- |
| Rio call | `95069344-5dce-4694-867c-2eee5a278edd` |
| Rio conversation | `8dcf5014-c36a-46d7-822a-a909df2fbd54` |
| Rio run | `c2eeb8fa-9b43-4d23-bbcb-fb4944756902` |
| Hermes run | `run_59ba59455de441d5b491abebb4d0b018` |
| Routing | Mongo/default through `rio-tun-mongo.hexly.ai`; `read_file` tool activity observed. |
| Task result | Completed, containing the exact full nonce; recovered through conversation history. |
| Voice events | 42 input transcript fragments, one delegation, 34 output transcript fragments, and a commentary acknowledgment before closure. |
| Spoken result | Final Azure output transcript contained the same words and number. |
| Media | 82,881 outbound RTP bytes and 149,891 inbound RTP bytes; received audio energy was positive. |
| Closure | `closed`, reason `close_requested`, `usageFinal: true`, `usageSeconds: 31.4`; browser tracks ended. |
| Browser | No page script errors. |

The ignored `.dream-loop/live-2026-09-20T04-48-36.252Z/` directory retains the input recording, status/events, media statistics, and screenshots. A preceding diagnostic call (`dc850c6d-9b5c-460a-9553-b26d936ab790`) established both connections but received no transcripts from its finite synthetic microphone source. It was closed with provider-confirmed usage of zero. The successful harness waited for `session.started` and maintained a continuous microphone stream. These are distinct from the owner's earlier startup failures, whose unconfirmed closure is recorded in `Retrospective.md`.

### Cherry voice acceptance

A separate real local call used Cherry/cherry and the `willow` voice. The generated request supplied a file path without its nonce. Hermes returned the full fresh nonce, Azure’s output transcript contained it, and closure was confirmed with 31 seconds of usage.

| Identifier | Value |
| --- | --- |
| Rio call | `74e099c9-062f-43c0-b86b-6d833a77fe09` |
| Rio conversation | `d295b5b8-84b3-48a6-9474-4012fa3eee8e` |
| Rio run | `9276924e-33ab-4ba6-ab9e-bf2a6dd05ab4` |
| Hermes run | `run_1591f5311d154e8b9ae98f07323f8d6e` |
| Private evidence | `.dream-loop/live-2026-09-20T05-55-58.176Z/` |

### Remaining acceptance

The owner reports normal desktop operation and normal production Safari audio after the native-playback fix. Verify the new screen wake lock and background shutdown on the physical phone, plus spoken correction, interruption, autoplay, echo, Bluetooth routing, and Wi-Fi/cellular changes. Browser visibility and wake-lock fixtures are lifecycle regression evidence, not proof of physical display behavior. Normal `test` commands never create paid sessions.

## Official references

- [Azure GPT-Live WebRTC](https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/gpt-live-webrtc)
- [Azure GPT-Live event reference](https://learn.microsoft.com/en-us/azure/foundry/openai/gpt-live-reference)
- [OpenAI client delegation](https://developers.openai.com/api/docs/guides/live-delegation)
- [Sideband session control](https://developers.openai.com/api/docs/guides/voice-server-controls?api=live)
- [Cloudflare Durable Object alarms](https://developers.cloudflare.com/durable-objects/api/alarms/)
- [Workers EventSource](https://developers.cloudflare.com/workers/runtime-apis/eventsource/)

Azure session creation uses `/openai/v1/live/sessions`, `Authorization: Bearer <resource key>`, and a strict session object with `model`, `instructions`, `audio.output.voice`, and `delegation: { type: "client" }`. Sideband attaches at `/openai/v1/live/sessions/{id}/attach` with the resource key in the `api-key` header; it must not send another `session.start`. On the tested resource, bearer-key sideband authentication caused a 302 redirect; the header avoids that redirect and keeps credentials out of the URL. The implementation rejects redirects and does not assume unsupported session fields or ephemeral credentials.
