# Changelog

## 0.1.0 — 2026-09-20

- Connect Azure Foundry GPT-Live 1 voice to a selected local Hermes Gateway through Cloudflare Workers, Access, and Tunnel.
- Introduce the parrot identity, rainforest motion, rising captions, immersive settings, and secondary text conversations.
- Save per-agent voice, editable prompt, and Ask each time / Always approve tool permissions; remember the selected agent in the browser.
- Prevent duplicate permission replies with immediate button feedback and exact-request receipts.
- Keep the screen awake during a call and disconnect owned media when the page enters the background. Require an explicit new call on return.
- Use native WebRTC playback and statistics to resolve reported Safari crackling while preserving responsive visual levels.
- Preserve accepted text messages and directions while delayed history catches up; recover transient task-status failures without an immediate error banner.

Validation: 12 runtime/context tests and 22 desktop/mobile browser cases pass. Both profiles have real local voice delegation evidence; the owner confirmed normal production Safari audio. New physical-device wake-lock and background behavior remains to be checked on the phone.
