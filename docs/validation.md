# Production validation

Validated on **2026-09-20**. This record separates real network/model execution from automated fixture coverage.

## Deployed system

- Application: `https://rio.hexly.ai`, Cloudflare Access team `nocoo`.
- Real task tests: Worker version `845580fc-41dd-46cc-8d35-678786143cfa`.
- Final deployed version: `3728e992-02e9-41de-bd3c-43d1e898ad49`; the subsequent change only fixes mobile settings text spacing.
- Local application: `https://rio.dev.hexly.ai`, port 7054, also bound to both real gateways.
- Runtime: Hermes 0.21.1, commit `b7ac3ba1cdf89f94dfe86de27e01358b194f4053`.
- Listener snapshot: default PID 87840 on `127.0.0.1:8642`; cherry PID 94716 on `127.0.0.1:8643`. These are the existing gateway processes, with their original supervisors retained.
- Tunnel: `rio-mbp`, with `rio-tun-mongo.hexly.ai` and `rio-tun-cherry.hexly.ai`. Both public TLS connections validate normally. Advanced Certificate Manager was not enabled.

## Real file and conversation proof

A separate random nonce was written into each ignored local fixture under `artifacts/acceptance/`. The prompt supplied the file path but never the nonce contents. Each request went through the deployed Worker, its stored credentials, Access, and the named Tunnel.

The first response contained the exact complete nonce and corresponding successful tool events. The second turn asked for the previous value without reading the file again; both profiles returned their own nonce without tool events. Four history messages per conversation were recovered through the Worker.

| Gateway | File-reading turn | Memory-only turn | Nonce, stream, and history |
| --- | --- | --- | --- |
| Mongo / default | 18.6 s | 7.85 s | Passed |
| Cherry / cherry | 17.23 s | 6.53 s | Passed |

These are individual end-to-end client timings, including admission and status reconciliation, not a latency benchmark. Streamed assistant deltas were checked against the final persisted output.

Mongo used `read_file`. Cherry first attempted `execute_code`, which reported an error, then successfully read the fixture through `terminal`. Both personalities added their customary greeting or emoji; the complete random token was validated independently from that presentation. No profile personality was changed to make the test pass.

### Correlation trace

| Profile | Rio conversation | First request ID | First Hermes run |
| --- | --- | --- | --- |
| default | `474193d9-2079-4c39-81cd-19e003036016` | `509c252e-7612-4444-9211-48ae7cb53f41` | `run_b8c28ec95c5e4de780fc01e21e38590c` |
| cherry | `3586f9d1-65b1-4e36-b934-436a0f3cb7fd` | `4d7c691e-4741-4bb4-9a72-dbd69ec27029` | `run_349417191fb44544a2e5a66ae46cc846` |

Full prompts, events, nonce values, and subsequent run IDs are retained in private local evidence. They are not required credentials and are not automatically published.

## Real controls and recovery

| Check | Observation |
| --- | --- |
| Idempotent replay, both profiles | Same request ID and input returned the same Rio run with `replayed: true`; no second task was admitted. |
| Conflicting replay, both profiles | Same request ID with changed input returned 409. |
| Single event consumer, both profiles | A second event subscription returned 409; original status and history remained available. |
| Desktop UI steering, Mongo | A harmless bounded terminal wait was started from the real webpage. A direction changed the final response to `RIO_BROWSER_STEER_CONFIRMED`. |
| Refresh during that run | The page was refreshed and the same conversation reopened. It recovered the completed response using status/history; exactly one event request was made for the run. |
| Desktop UI stopping, Cherry | Stop was clicked after the terminal tool began. The API returned `stopping`, then the run reached `cancelled`. Exactly one event request was made. |
| UI errors during controls | No page script errors in either control scenario. |

The control fixtures only waited and printed a marker; they did not read or modify user files. No destructive approval test was run.

## Real authentication and routing

For **each** gateway, all five checks passed:

1. Correct Access token and Hermes key: 200, ready gateway, expected process identity.
2. Missing Access credentials: 403.
3. Correct Access credentials and incorrect Hermes key: 401.
4. Other profile's Access credentials: 403.
5. Correct Access credentials and other profile's Hermes key: 401.

The production human `/api/me` returned 200 after login. Without authentication, `/` and `/api/me` returned a 302 to Access, while `/api/live` returned 200 and the expected status. Production deployment variables do not include `LOCAL_DEV`.

The local application also passed gateway diagnostics through both public Tunnel routes. Its normal HTTPS hostname resolves and works without a hosts-file override.

## Automated checks for the deployed text release

| Check | Result and scope |
| --- | --- |
| `bun run typecheck` | Passed, including the final UI text change. |
| `bun run test` | Passed: three broad runtime integration scenarios, executing the Worker with isolated D1 and simulated Hermes/JWKS services. |
| `bun run test:browser` | Passed: desktop and mobile fixture scenarios. |
| Production build/deploy | Passed for the final deployed version. |
| Real production UI captures | Desktop 1440×1000 and mobile 390×844, two saved gateways, four recovered messages, no horizontal overflow or page script errors. |

Runtime fixtures cover JWT rejection, owner isolation, origin/body/URL validation, encryption, profile routing, uncertain/concurrent admission, single-stream claims, polling, and stop/steer/approval forwarding. Browser fixtures cover settings, required credentials, routing, streaming, duplicate-message prevention, and layout. Fixture tests are not counted as evidence of real model execution.

## Local voice and chat follow-up

The 2026-09-20 local build adds Azure Foundry voice and fixes accepted text/direction bubbles disappearing while history is delayed. Current validation passes `bun run check` (nine tests) and twelve desktop/mobile browser cases. Normal test commands still use provider fixtures and make no paid calls.

A separate real Azure → Mongo/default Hermes → spoken-result test passed through `rio.dev.hexly.ai` and `rio-tun-mongo.hexly.ai`. Hermes read a fresh random nonce, Azure's output transcript contained the same value, native WebRTC received audio, and Azure confirmed closure with 31.4 seconds of usage. [Local voice evidence](local-voice.md) records call/run IDs, metrics, the generated microphone source, and remaining physical-device checks. This build has not replaced the deployed text version above.

## Monitoring

Uptime Kuma monitor **95**, `rio`, is active under **Host: Cloudflare Worker** (39). It checks `https://rio.hexly.ai/api/live` every 60 seconds for `"status":"ok"`, with TLS verification, 200–299 status acceptance, zero redirects, and no notification destinations.

Three captured heartbeats at 03:26–03:28 UTC returned **Up**, with `200 - OK, keyword is found` and response times of 124, 86, and 83 ms. This is Worker liveness only; a sleeping Mac can still make conversations unavailable while this monitor remains healthy.

## Limits of this acceptance

- The production text acceptance did not exercise voice. The separate local voice check uses actual Azure inference with a generated microphone source; it does not establish physical-device behavior.
- Mobile checks use Chromium viewport/touch emulation. Physical iPhone/Android and Safari behavior remain separate acceptance work.
- Approval forwarding and owner-isolation attack cases have runtime fixture coverage; no production destructive operation was submitted to obtain an approval prompt.
- The production connector was not deliberately taken offline for an outage drill.
- Hermes streams are not replayable. Recovery may omit incremental progress while preserving final status and history.
- Both profiles retain the file permissions of their existing OS account. A profile binding does not introduce an OS sandbox.
- Current lists are bounded to 100 Rio conversations and the latest 200 raw Hermes history records per conversation.
- The Mac, its user services, Tunnel connector, and selected model provider remain runtime dependencies.
