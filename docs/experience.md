# Rio experience

Production runs the text conversation release. Local development adds an immersive Azure Foundry GPT-Live interface and saved provider settings, with a real voice-to-Hermes call verified.

## Visual direction

Warm ivory, deep teal, translucent glass, and quiet water reflections establish the visual identity. Instrument Serif carries short expressive headings; DM Sans carries controls and conversation text. Fonts and artwork are served locally. Shared CSS tokens define the core palette, surface, radius, and shadow.

The idle screen contains a glass loop, a brief invitation, voice/text entry points, and the composer. Beginning a conversation gives that space to the messages. Connection details appear in Settings, while the main page keeps the agent selector, history, and controls within reach.

CSS animates entrances and transitions. Reduced-motion preferences disable decorative motion. These animations do not represent microphone activity or model readiness.

## Conversation behavior

Selecting an agent starts a separate conversation associated with that gateway. Previous conversations remain in history. A conversation never changes its gateway because another agent was selected elsewhere.

Assistant text appears incrementally. Tool events produce a short activity label. Additional input during a task is explicitly labeled as a direction to that task. Stop displays “Stopping” until Hermes confirms a terminal status.

User bubbles contain the message without a redundant “YOU” label. Once Hermes accepts a message or direction, it appears immediately. Delayed history is reconciled without removing accepted messages or merging separate identical submissions.

An uncertain submission retains its request ID and offers “Retry same task.” A refresh can recover the task through history and status polling. It does not open another consumer of the Hermes event stream.

Approvals show the requested action and offer **Allow once** or **Deny**. The UI does not create permanent approval or treat an unrelated reply as permission.

Markdown renders assistant text. Raw tool arguments and reasoning events are not rendered as assistant replies. Hermes profile personalities remain intact, including language, forms of address, and emoji.

## Immersive settings

Settings opens within the application using a Radix dialog. Desktop uses a broad panel and side navigation; mobile uses a full-screen surface with its own scroll area. Closing it returns to the current conversation and preserves the composer draft.

Each gateway shows its name, machine, profile, HTTPS address, and last diagnostic result. New connections require all three credentials: Hermes API key, Access client ID, and Access client secret. During editing, empty credential fields preserve saved values; the server never returns those secret values.

The guide explains the Hermes API adapter, one named Tunnel per machine, and separate protected hostnames for each gateway. Infrastructure setup uses Cloudflare tools outside Rio; the interface does not request an account-management token.

“Connected” means the gateway passed health and capability checks at the recorded time. It is not a live heartbeat or a guarantee that its model provider is available.

## Mobile and accessibility

- The composer respects viewport and safe-area sizing. Mobile Enter inserts a line break; the send button submits. Desktop Enter submits unless Shift is held or an input method is composing.
- Dialogs and menus provide focus management, keyboard navigation, accessible names, and dismissal controls.
- Errors remain visible with a dismiss action. Loading, approval, and terminal states have explicit text.
- Desktop and 390-pixel mobile captures have no horizontal overflow or browser script errors. Mobile evidence is Chromium emulation, not physical-device certification.

## Local voice experience

Voice shares the selected agent and conversation. The full-screen dialog uses the same glass artwork and typography, with a call timer, immediate captions, microphone/speaker controls, and compact task/approval cards. Microphone input, playback, and Hermes task activity are separate states: all three can be active simultaneously.

Ending voice releases the microphone and closes the billed Live session. Muting keeps the session open and may continue billing. Stopping a Hermes task remains separate; interrupting speech cannot undo a completed tool action.

Settings include the Azure resource URL, write-only key, deployment name, and supported voice. Saved keys are not returned to the browser. Saving or opening the page does not start a billed session. The call starts only from an explicit action. Input remains disabled until both connections and Azure's `session.started` are ready.

Separate native audio analysers measure input and output activity and update the visual levels at 10 Hz. Reduced-motion preferences remove decorative movement. Blocked playback offers an explicit enable-sound action. Ending a call stops microphone tracks immediately, then waits for final provider usage; refreshing never automatically opens another microphone or session.

Physical-device acceptance must cover microphone permission, autoplay, speaker echo, Bluetooth changes, virtual keyboards, lock screens, Wi-Fi/cellular transitions, Chinese names and dates, interruption, and session closure. A reachable Cloudflare page does not establish that a device can reach the OpenAI media service.
