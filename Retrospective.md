# Retrospective

## 2026-09-20 — Misread the local hostname shorthand

The initial local-development request used `rio.dev`. I treated it as a literal hostname instead of resolving it to the established `rio.dev.hexly.ai` convention. This led to an unnecessary local leaf-certificate regeneration using the existing mkcert CA and an unsuccessful attempt to add a hosts entry. No root CA was installed, no Keychain settings changed, and the hosts write was rejected without modification.

The owner clarified the intended hostname. The Caddy entries, application host checks, and nmem record were corrected to `rio.dev.hexly.ai`; the added `rio.dev` entry was removed from the certificate-generation source. The currently valid local certificate still covers the existing wildcard, so no further certificate regeneration is needed. Existing unrelated routing and pending workflow edits were preserved.

Resolve local hostname shorthand against the machine's documented namespace before making certificate or resolver changes.

## 2026-09-20 — Menu beneath the settings overlay

The new voice selector reused the gateway menu's stacking level inside the full-screen settings dialog. Its portaled menu rendered beneath the dialog overlay, preventing selection. Desktop and mobile browser tests caught the failure before publication. A dialog-menu layer token now places the selector above the settings dialog. Exercise nested portal controls with real pointer interaction, not only DOM visibility assertions.

## 2026-09-20 — Handshake deadline terminated the live socket

The first sideband implementation used `AbortSignal.timeout(10000)` on the WebSocket upgrade fetch. Workerd retained the signal after the upgrade and terminated the active socket at ten seconds. A longer integration test intended to verify abandoned-call cleanup exposed the premature disconnect. The handshake now uses an explicit controller whose timer is cleared as soon as the upgrade completes. The regression waits for the separate browser-disconnect deadline and verifies its exact close reason and final usage. No paid provider session was used to discover or test this issue.
