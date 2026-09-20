# Retrospective

## 2026-09-20 — Misread the local hostname shorthand

The initial local-development request used `rio.dev`. I treated it as a literal hostname instead of resolving it to the established `rio.dev.hexly.ai` convention. This led to an unnecessary local leaf-certificate regeneration using the existing mkcert CA and an unsuccessful attempt to add a hosts entry. No root CA was installed, no Keychain settings changed, and the hosts write was rejected without modification.

The owner clarified the intended hostname. The Caddy entries, application host checks, and nmem record were corrected to `rio.dev.hexly.ai`; the added `rio.dev` entry was removed from the certificate-generation source. The currently valid local certificate still covers the existing wildcard, so no further certificate regeneration is needed. Existing unrelated routing and pending workflow edits were preserved.

Resolve local hostname shorthand against the machine's documented namespace before making certificate or resolver changes.

## 2026-09-20 — Menu beneath the settings overlay

The new voice selector reused the gateway menu's stacking level inside the full-screen settings dialog. Its portaled menu rendered beneath the dialog overlay, preventing selection. Desktop and mobile browser tests caught the failure before publication. A dialog-menu layer token now places the selector above the settings dialog. Exercise nested portal controls with real pointer interaction, not only DOM visibility assertions.

## 2026-09-20 — Handshake deadline terminated the live socket

The first sideband implementation used `AbortSignal.timeout(10000)` on the WebSocket upgrade fetch. Workerd retained the signal after the upgrade and terminated the active socket at ten seconds. A longer integration test intended to verify abandoned-call cleanup exposed the premature disconnect. The handshake now uses an explicit controller whose timer is cleared as soon as the upgrade completes. The regression waits for the separate browser-disconnect deadline and verifies its exact close reason and final usage. No paid provider session was used to discover or test this issue.

## 2026-09-20 — Azure resource key used as a sideband bearer token

The initial implementation reused the WebRTC creation request's bearer-key authentication for the sideband upgrade. The configured Azure Foundry resource accepted session creation, but redirected the sideband request with HTTP 302 to a WebSocket URL containing an `api-key` query parameter. Rio correctly refused to follow that redirect, but reported an inaccurate deployment/voice error. Two user attempts created provider sessions without attaching controls; their final usage was unconfirmed.

A diagnostic with an intentionally invalid SDP confirmed the resource key and deployment without creating a session. An attachment probe against the old session reproduced the 302. Sending the resource key in Azure's `api-key` header instead reached the actual session handler, which reported that the old call no longer existed. The sideband now uses that header, retains manual redirect rejection, and keeps credentials out of the URL. Attachment errors are distinguished from creation errors. The workerd provider fixture reproduces the bearer-header redirect and verifies the header-only attachment path.
