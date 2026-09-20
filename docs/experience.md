# Rio experience

The first release is a complete text conversation interface. Voice controls and GPT-Live settings are deferred until the text path is accepted.

## Visual direction

Warm ivory, deep teal, translucent glass, and quiet water reflections establish the visual identity. Instrument Serif carries short expressive headings; DM Sans carries controls and conversation text. Fonts and artwork are served locally. Shared CSS tokens define the core palette, surface, radius, and shadow.

The idle screen contains a glass loop, a brief invitation, two optional writing prompts, and the composer. Beginning a conversation gives that space to the messages. Connection details appear in Settings, while the main page keeps the agent selector, history, and controls within reach.

CSS animates entrances and transitions. Reduced-motion preferences disable decorative motion. These animations do not represent microphone activity or model readiness.

## Conversation behavior

Selecting an agent starts a separate conversation associated with that gateway. Previous conversations remain in history. A conversation never changes its gateway because another agent was selected elsewhere.

Assistant text appears incrementally. Tool events produce a short activity label. Additional input during a task is explicitly labeled as a direction to that task. Stop displays “Stopping” until Hermes confirms a terminal status.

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

## Voice phase design decisions

Voice will share the selected agent and conversation. Microphone input, playback, and Hermes task activity are separate states: all three can be active simultaneously. Full duplex cannot be represented by a single mutually exclusive listening/thinking/speaking state.

Ending voice releases the microphone and closes the billed Live session. Muting keeps the session open and may continue billing. Stopping a Hermes task remains separate; interrupting speech cannot undo a completed tool action.

Provider settings will include URL, write-only key, model, voice, and time limits. Saving settings or opening the page must not create a billed session. An explicit voice test remains separate from connection diagnostics.

Input and output visualizations should use separate smoothed audio envelopes outside the React render loop. Background decorative animation should pause; network and audio lifecycles remain independent. Reduced-motion support, clear textual states, and a 44-pixel target for primary touch controls remain design requirements.

Physical-device acceptance must cover microphone permission, autoplay, speaker echo, Bluetooth changes, virtual keyboards, lock screens, Wi-Fi/cellular transitions, Chinese names and dates, interruption, and session closure. A reachable Cloudflare page does not establish that a device can reach the OpenAI media service.
