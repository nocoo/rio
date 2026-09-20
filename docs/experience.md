# Rio experience

Rio's public homepage introduces the product. Signing in opens the private voice conversation space at `/app`, with settings and text available there. The parrot is the product identity; the selected Hermes agent supplies the speaking identity. Text is a secondary surface.

## Public introduction

The public homepage uses an original rainforest river photograph for the opening scene and an original water-light study for an illustrative conversation preview. Both were generated with Workflow's `agi-image-generation` skill using `gpt-image-2.5-sunburst`. Native PNGs and generation prompts are retained in ignored `artifacts/landing-2026-09-20/`; optimized WebP derivatives and a social preview are served from `public/images/`. The official parrot is unchanged.

The hero uses a dedicated portrait crop on phones. Product benefits, a three-step setup introduction, and privacy information remain readable without signing in. The preview is labeled as an illustration and plays no audio. Public visits make no business API requests, request no microphone, and start no billed sessions. All conversation entry links navigate to `/app` through Access; the private app's brand links back to the introduction.

The desktop hero image is approximately 194 KiB, the mobile crop 130 KiB, and the water study 191 KiB. The opening image has high fetch priority; lower-page artwork loads lazily. Motion honors reduced-motion preferences. Public metadata includes a canonical URL, social image, robots exclusions for private paths, and a sitemap containing only the homepage.

## Visual direction

Rainforest tones, flowing water, and soft light establish the setting. Instrument Serif carries expressive headings; DM Sans carries controls and conversation text. Fonts and artwork are served locally. Shared CSS tokens define the palette, surfaces, radii, and layers.

The private home screen keeps the agent selector, a clear invitation to talk, and compact access to settings and text history. Captions rise from the bottom like lyrics. Native WebRTC statistics supply separate input and output levels for the river animation. Reduced-motion preferences suppress decorative motion.

## Voice and identity

The first configured gateway is selected initially. Later selections are remembered in localStorage. Each agent has its own name, supported voice, and editable full prompt. Session instructions begin with `You are <configured name>.` and then the saved prompt. Rio does not introduce a separate speaking persona, fallback agent, or automatic routing layer.

The default prompt asks the agent to briefly explain a task before delegating it to Hermes. Agent selection remains fixed during a call. Name, voice, and prompt changes apply to the next call.

Tool activity is optional, with a terminal icon identifying the diagnostic surface. Production starts with activity hidden; development starts with it visible. The preference is stored in the browser. Permission requests and actionable errors remain visible independently of this preference.

## Call lifecycle

Calls start only from an explicit action. Opening the page or saving settings never creates a paid session. Microphone input stays disabled until the provider and both control connections are ready. Microphone mute and speaker mute are independent; muting keeps the call open.

Playback uses a native HTML audio element and no application Web Audio graph. The owner confirmed normal Safari audio after this change. Blocked autoplay offers a tap-to-listen control.

A connected call requests a screen wake lock. Ending the call releases it. Moving the page into the background immediately stops microphone tracks and playback, closes WebRTC, and requests provider closure. Pending startup is cancelled too. Returning to the foreground does not reconnect; the user chooses when to talk again. A denied or unavailable wake lock does not block the conversation. Physical-device wake-lock behavior remains subject to the browser and operating system.

A separate Stop task control stops Hermes cooperatively. Ending voice preserves existing Hermes work and its history. Final voice usage is confirmed only after the provider reports closure.

## Tool permissions

Each agent offers **Ask each time** (the default) or **Always approve (YOLO)** under Tool approvals. The saved policy applies to new text and voice tasks. Auto mode authorizes requested actions, including commands and file changes, within those Rio tasks.

Manual requests show the exact action with **Allow once** and **Deny**. Clicking either disables both buttons immediately and spins the selected button. A confirmed card disappears; stale status snapshots cannot bring it back. A different request arriving during submission remains available after that submission finishes. Unconfirmed automatic decisions require explicit review rather than automatic retries.

## Text conversations

Text opens in a secondary dialog with no voice entry in its composer. Agent selection creates a separate conversation bound to that gateway; history retains earlier conversations and their original routes.

Accepted messages and directions appear immediately. User bubbles have no redundant YOU label. Delayed history cannot remove an accepted message or merge separate identical submissions. Markdown renders assistant text; raw tool arguments and reasoning are not assistant replies.

Additional text during a run is a direction to that task. Stop remains Stopping until Hermes confirms a terminal state. An uncertain submission retains its request ID and offers Retry same task. Reload recovery uses status and history instead of opening another Hermes event consumer.

## Settings and accessibility

Settings uses a Radix dialog with a broad desktop panel and a scrollable mobile surface. Agent settings contain name, voice, prompt, approvals, and connection credentials. Voice connection contains the Azure endpoint, deployment, and write-only key. The connection guide explains Tunnel setup outside Rio.

Credential reads never return secrets. Empty credential fields preserve saved values when editing. Connected means the last gateway health and capability check passed; it is not a continuous readiness guarantee.

Dialogs and menus support focus management, keyboard navigation, dismissal, and accessible names. The composer respects safe areas. Mobile Enter inserts a line break; desktop Enter submits except during composition or with Shift. Browser coverage uses desktop and 390-pixel touch emulation and reports no horizontal overflow. Hardware microphone, Bluetooth, network transitions, and screen-lock behavior require device testing.
