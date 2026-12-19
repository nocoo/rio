import { expect, test } from "@playwright/test";

import type { Conversation, Gateway } from "../../shared/types";
import { defaultAgentPrompt, type VoiceSession, type VoiceSettings } from "../../shared/voice";

const gateway: Gateway = {
  id: "f593b643-4a6b-4dd7-a1b8-1d8b98b90b1a",
  name: "Mongo",
  machine: "MacBook Pro",
  profile: "default",
  url: "https://rio-tun-mongo.hexly.ai",
  verifiedAt: null,
  status: "connected",
  voice: "marin",
  prompt: defaultAgentPrompt,
  approvalMode: "ask",
};
const configuration: VoiceSettings = {
  endpoint: "https://fixture.openai.azure.com",
  deployment: "gpt-live-1",
  hasKey: true,
  updatedAt: new Date().toISOString(),
};

test("carries native audio, locks the screen, and releases media when ending or backgrounding", async ({
  page,
}, testInfo) => {
  test.setTimeout(45_000);
  let conversation: Conversation | null = null;
  let session: VoiceSession | null = null;
  let starts = 0;
  let closeRequests = 0;
  let approvals = 0;
  let statusRequests = 0;
  let confirmApproval!: () => void;
  const pendingApproval = new Promise<void>((resolve) => {
    confirmApproval = resolve;
  });
  let confirmLateApproval!: () => void;
  const lateApproval = new Promise<void>((resolve) => {
    confirmLateApproval = resolve;
  });
  let confirmClose!: () => void;
  const pendingClose = new Promise<void>((resolve) => {
    confirmClose = resolve;
  });
  const errors: string[] = [];
  const unexpected: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    const wake = { requested: 0, released: 0, deny: false };
    (window as any).__rioWake = wake;
    Object.defineProperty(navigator, "wakeLock", {
      value: {
        request: async (type: string) => {
          if (type !== "screen") throw new Error("Unexpected wake lock type");
          wake.requested++;
          if (wake.deny) throw new DOMException("Wake lock denied by fixture", "NotAllowedError");
          return {
            release: async () => {
              wake.released++;
            },
          };
        },
      },
    });
    (window as any).Audio = new Proxy(Audio, {
      construct(target, args) {
        const audio = Reflect.construct(target, args);
        (window as any).__rioPlayback = audio;
        return audio;
      },
    });
    (window as any).__rioFixtureAudioContext = window.AudioContext;
    (window as any).AudioContext = class {
      constructor() {
        throw new Error("Voice playback must not depend on Web Audio.");
      }
    };
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const stream = await original(constraints);
      (window as any).__rioCapturedTracks = stream.getTracks();
      return stream;
    };
    const beacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = (url, body) => {
      const accepted = beacon(url, body);
      sessionStorage.setItem("rio-fixture-beacon", JSON.stringify({ url: String(url), accepted }));
      return accepted;
    };
  });
  await page.context().route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const json = (value: unknown) => route.fulfill({ json: value });
    if (path === "/api/gateways") return json({ gateways: [gateway] });
    if (path === "/api/voice/settings") return json({ settings: configuration });
    if (path === "/api/voice/sessions/current")
      return json({ session: session?.status === "active" ? session : null });
    if (path === "/api/conversations" && request.method() === "GET")
      return json({ conversations: conversation ? [conversation] : [] });
    if (path === "/api/conversations") {
      conversation = {
        id: crypto.randomUUID(),
        gatewayId: gateway.id,
        title: "A voice conversation",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        activeRunId: null,
      };
      return json({ conversation });
    }
    if (path === "/api/voice/sessions") {
      starts++;
      const input = request.postDataJSON();
      expect(input.conversationId).toBe(conversation!.id);
      expect(input.sdp).toContain("m=audio");
      session = {
        id: input.requestId,
        conversationId: conversation!.id,
        gatewayId: gateway.id,
        agentName: gateway.name,
        voice: gateway.voice,
        status: "active",
        startedAt: Date.now(),
        endsAt: Date.now() + 600_000,
        reason: null,
        usageSeconds: null,
        usageFinal: false,
        transcript: [],
        run: null,
        activity: "",
        error: null,
      };
      const sdp = await page.evaluate(async (offer) => {
        const peer = new RTCPeerConnection();
        const context = new (window as any).__rioFixtureAudioContext();
        await context.resume();
        const output = context.createMediaStreamDestination();
        const tone = context.createOscillator();
        const gain = context.createGain();
        gain.gain.value = 0.06;
        tone.frequency.value = 220;
        tone.connect(gain).connect(output);
        tone.start();
        (window as any).__rioFixturePeer = { peer, context, commands: [] };
        peer.ondatachannel = ({ channel }) => {
          (window as any).__rioFixturePeer.channel = channel;
          channel.onmessage = (event) =>
            (window as any).__rioFixturePeer.commands.push(JSON.parse(String(event.data)));
          channel.onopen = () => {
            (window as any).__rioFixturePeer.microphoneHeldUntilStart = (
              window as any
            ).__rioCapturedTracks.every((track: MediaStreamTrack) => !track.enabled);
            channel.send(
              JSON.stringify({
                type: "session.started",
                session: { id: "fixture-session", status: "active" },
              }),
            );
            channel.send(
              JSON.stringify({
                type: "session.input_transcript.delta",
                delta: "Could you read the note on my Mac?",
                start_ms: 100,
                end_ms: 1000,
              }),
            );
            channel.send(
              JSON.stringify({
                type: "session.output_transcript.delta",
                delta: "Of course. Let me check.",
                start_ms: 1100,
                end_ms: 1800,
              }),
            );
            channel.send(
              JSON.stringify({
                type: "session.delegation.created",
                offset_ms: 1900,
                delegation: { id: "browser-must-not-execute", target: "client" },
              }),
            );
          };
        };
        await peer.setRemoteDescription({ type: "offer", sdp: offer });
        peer.addTrack(output.stream.getAudioTracks()[0], output.stream);
        await peer.setLocalDescription(await peer.createAnswer());
        if (peer.iceGatheringState !== "complete")
          await new Promise<void>((resolve) => {
            peer.onicegatheringstatechange = () => {
              if (peer.iceGatheringState === "complete") resolve();
            };
          });
        return peer.localDescription!.sdp;
      }, input.sdp);
      return json({ session, sdp });
    }
    if (session && path === `/api/voice/sessions/${session.id}/close`) {
      closeRequests++;
      session.status = "closing";
      session.reason = "close_requested";
      const closing = { ...session };
      setTimeout(() => {
        session!.status = "closed";
        session!.usageSeconds = 12;
        session!.usageFinal = true;
      }, 300);
      if (closeRequests === 1) await pendingClose;
      return json({ session: closing });
    }
    if (session && (path.endsWith("/heartbeat") || path.endsWith("/status"))) {
      statusRequests++;
      return json({ session });
    }
    if (conversation && path === `/api/conversations/${conversation.id}`)
      return json({
        conversation,
        messages: [
          {
            id: "result",
            role: "assistant",
            content: "The note says: take a little time to think.",
          },
        ],
      });
    if (path.endsWith("/approval")) {
      approvals++;
      expect(request.postDataJSON()).toEqual({ requestId: "approve-note", choice: "once" });
      const confirmed: VoiceSession = {
        ...session!,
        run: {
          id: session!.run!.id,
          conversationId: conversation!.id,
          approvalMode: "ask",
          status: "completed",
          output: "The note says: take a little time to think.",
        },
        activity: "Task complete",
      };
      if (approvals === 2) {
        await lateApproval;
        return json({ session: confirmed });
      }
      await pendingApproval;
      session = confirmed;
      return json({ session });
    }
    unexpected.push(path);
    return route.fulfill({
      status: 404,
      json: { error: { message: "Unexpected fixture request" } },
    });
  });
  await page.goto("/app");
  await expect(
    page.getByRole("button", { name: "Start voice conversation", exact: true }),
  ).toBeVisible();
  expect(starts).toBe(0);
  await page.screenshot({
    path: `.dream-loop/voice-ready-${testInfo.project.name}.png`,
    animations: "disabled",
  });
  await page.getByRole("button", { name: "Start voice conversation", exact: true }).click();
  await expect(page.getByRole("button", { name: "Mute microphone", exact: true })).toBeVisible({
    timeout: 15_000,
  });
  expect(await page.evaluate(() => (window as any).__rioFixturePeer.microphoneHeldUntilStart)).toBe(
    true,
  );
  expect(
    await page.evaluate(() =>
      (window as any).__rioCapturedTracks.every((track: MediaStreamTrack) => track.enabled),
    ),
  ).toBe(true);
  await expect.poll(() => page.evaluate(() => (window as any).__rioWake.requested)).toBe(1);
  await expect(page.getByText("Could you read the note on my Mac?", { exact: true })).toBeVisible();
  await expect(page.getByText("Of course. Let me check.", { exact: true })).toBeVisible();
  await expect(page.getByText("Speaking", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Mute microphone", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Unmute microphone", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  expect(
    await page.evaluate(() =>
      (window as any).__rioCapturedTracks.every((track: MediaStreamTrack) => !track.enabled),
    ),
  ).toBe(true);
  await page.evaluate(() =>
    (window as any).__rioFixturePeer.channel.send(
      JSON.stringify({ type: "session.started", session: { status: "active" } }),
    ),
  );
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as any).__rioCapturedTracks.every((track: MediaStreamTrack) => !track.enabled),
      ),
    )
    .toBe(true);
  await page.getByRole("button", { name: "Unmute microphone", exact: true }).click();
  await page.getByRole("button", { name: "Mute speaker", exact: true }).click();
  await expect(page.getByText("Sound off", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Unmute speaker", exact: true }).click();
  await expect(page.getByRole("button", { name: "Select agent", exact: true })).toBeDisabled();
  const toggleDebug = async () => {
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("button", { name: "Experience", exact: true }).click();
    await page.getByRole("switch", { name: /Show tool activity/ }).click();
    await page.getByRole("button", { name: "Close settings", exact: true }).click();
  };
  await toggleDebug();
  expect(closeRequests).toBe(0);
  expect(
    await page.evaluate(() =>
      (window as any).__rioCapturedTracks.every(
        (track: MediaStreamTrack) => track.readyState === "live" && track.enabled,
      ),
    ),
  ).toBe(true);
  session!.run = {
    id: crypto.randomUUID(),
    conversationId: conversation!.id,
    approvalMode: "ask",
    status: "waiting_for_approval",
    approval: {
      event: "approval.request",
      run_id: "run_fixture",
      request_id: "approve-note",
      description: "Read the selected local note.",
      command: "cat note.txt",
    },
  };
  const pendingRun = session!.run;
  await expect(page.getByRole("button", { name: "Allow once", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Allow once", exact: true }).click();
  await expect(page.getByRole("button", { name: "Allow once", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Deny", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Allow once", exact: true })).toHaveAttribute(
    "aria-busy",
    "true",
  );
  await expect(
    page.getByRole("button", { name: "Allow once", exact: true }).locator(".spin"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Allow once", exact: true }).evaluate((button) => {
    (button as HTMLButtonElement).click();
    (button as HTMLButtonElement).click();
  });
  expect(approvals).toBe(1);
  confirmApproval();
  await expect(page.locator(".approval-card")).toHaveCount(0);
  const confirmedRun = session!.run;
  const previousStatus = statusRequests;
  session!.run = pendingRun;
  await expect.poll(() => statusRequests).toBeGreaterThan(previousStatus);
  await expect(page.locator(".approval-card")).toHaveCount(0);
  session!.run = confirmedRun;
  await expect(page.getByLabel("Tool activity", { exact: true })).toHaveCount(0);
  session!.error = "The task needs your attention.";
  await expect(page.getByRole("alert")).toHaveText("The task needs your attention.");
  session!.error = null;
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.screenshot({
    path: `.dream-loop/voice-active-${testInfo.project.name}.png`,
    animations: "disabled",
  });
  await toggleDebug();
  await expect(page.getByText("Task complete", { exact: true })).toBeVisible();
  session!.run = {
    ...session!.run!,
    status: "failed",
    error: "The requested file is unavailable.",
  };
  session!.activity = "Check task history";
  await expect(page.getByLabel("Tool activity", { exact: true })).toContainText(
    "Task needs attention",
  );
  await expect(page.getByRole("alert")).toHaveText("The requested file is unavailable.");
  session!.run = { ...session!.run!, status: "completed", error: undefined };
  session!.activity = "Task complete";
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.screenshot({
    path: `.dream-loop/voice-debug-${testInfo.project.name}.png`,
    animations: "disabled",
  });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(0);
  await page.getByRole("button", { name: "End call", exact: true }).click();
  await expect(page.getByText("0:12 · Voice usage confirmed", { exact: true })).toBeVisible({
    timeout: 10_000,
  });
  expect(
    await page.evaluate(() =>
      (window as any).__rioCapturedTracks.every(
        (track: MediaStreamTrack) => track.readyState === "ended",
      ),
    ),
  ).toBe(true);
  expect(await page.evaluate(() => (window as any).__rioWake.released)).toBe(1);
  const commands = await page.evaluate(() =>
    (window as any).__rioFixturePeer.commands.map((command: { type: string }) => command.type),
  );
  expect(commands).toContain("session.input_audio.mute");
  expect(commands).toContain("session.input_audio.unmute");
  expect(commands).not.toContain("session.start");
  expect(starts).toBe(1);
  expect(closeRequests).toBe(1);
  expect(approvals).toBe(1);
  expect(unexpected).toEqual([]);
  expect(errors).toEqual([]);
  await page.getByRole("button", { name: "View conversation", exact: true }).click();
  await expect(
    page.getByText("The note says: take a little time to think.", { exact: true }),
  ).toBeVisible();
  await page.evaluate(() => {
    (window as any).__rioFixturePeer.peer.close();
    void (window as any).__rioFixturePeer.context.close();
  });
  await page.getByRole("button", { name: "Close text conversation", exact: true }).click();
  await page.getByRole("button", { name: "Talk again", exact: true }).click();
  await expect(page.getByRole("button", { name: "Mute microphone", exact: true })).toBeVisible();
  const oldClose = page.waitForResponse((response) => response.url().endsWith("/close"));
  confirmClose();
  await (await oldClose).finished();
  await expect(page.getByRole("button", { name: "Mute microphone", exact: true })).toBeVisible();
  expect(
    await page.evaluate(() =>
      (window as any).__rioCapturedTracks.every(
        (track: MediaStreamTrack) => track.readyState === "live",
      ),
    ),
  ).toBe(true);
  expect(await page.evaluate(() => (window as any).__rioWake.requested)).toBe(2);
  session!.run = { ...pendingRun, id: crypto.randomUUID() };
  await page.getByRole("button", { name: "Allow once", exact: true }).click();
  await expect(page.getByRole("button", { name: "Allow once", exact: true })).toBeDisabled();
  expect(approvals).toBe(2);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(
    await page.evaluate(() =>
      (window as any).__rioCapturedTracks.every(
        (track: MediaStreamTrack) => track.readyState === "ended",
      ),
    ),
  ).toBe(true);
  expect(
    await page.evaluate(
      () =>
        (window as any).__rioPlayback.paused && (window as any).__rioPlayback.srcObject === null,
    ),
  ).toBe(true);
  expect(await page.evaluate(() => (window as any).__rioWake.released)).toBe(2);
  await expect.poll(() => closeRequests).toBe(2);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(page.getByRole("button", { name: "Talk again", exact: true })).toBeVisible();
  expect(starts).toBe(2);
  const oldApproval = page.waitForResponse((response) => response.url().endsWith("/approval"));
  confirmLateApproval();
  await (await oldApproval).finished();
  await expect(page.locator(".approval-card")).toHaveCount(0);
  await page.evaluate(() => {
    (window as any).__rioFixturePeer.peer.close();
    void (window as any).__rioFixturePeer.context.close();
    (window as any).__rioWake.deny = true;
  });
  await page.getByRole("button", { name: "Talk again", exact: true }).click();
  await expect(page.getByRole("button", { name: "Mute microphone", exact: true })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__rioWake.requested)).toBe(3);
  await page.reload();
  const beacon = await page.evaluate(() =>
    JSON.parse(sessionStorage.getItem("rio-fixture-beacon") || "null"),
  );
  expect(beacon).toEqual({ url: `/api/voice/sessions/${session!.id}/close`, accepted: true });
  expect(await page.evaluate(() => (window as any).__rioCapturedTracks)).toBeUndefined();
  expect(starts).toBe(3);
  expect(errors).toEqual([]);
});

test("opens voice configuration without requesting audio or creating a session", async ({
  page,
}) => {
  const unexpected: string[] = [];
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/gateways") return route.fulfill({ json: { gateways: [gateway] } });
    if (path === "/api/conversations") return route.fulfill({ json: { conversations: [] } });
    if (path === "/api/voice/settings") return route.fulfill({ json: { settings: null } });
    if (path === "/api/voice/sessions/current") return route.fulfill({ json: { session: null } });
    unexpected.push(path);
    return route.fulfill({ status: 500 });
  });
  await page.goto("/app");
  await page.getByRole("button", { name: "Set up your voice", exact: true }).click();
  await expect(page.getByLabel("Azure endpoint", { exact: true })).toBeVisible();
  expect(unexpected).toEqual([]);
});

test("handles microphone denial before creating any session", async ({ page }) => {
  const unexpected: string[] = [];
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException("Permission denied by fixture", "NotAllowedError");
    };
  });
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/gateways") return route.fulfill({ json: { gateways: [gateway] } });
    if (path === "/api/conversations" && route.request().method() === "GET")
      return route.fulfill({ json: { conversations: [] } });
    if (path === "/api/voice/settings") return route.fulfill({ json: { settings: configuration } });
    if (path === "/api/voice/sessions/current") return route.fulfill({ json: { session: null } });
    unexpected.push(path);
    return route.fulfill({ status: 500 });
  });
  await page.goto("/app");
  await page.getByRole("button", { name: "Start voice conversation", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Allow microphone access for Rio");
  await expect(page.getByRole("button", { name: "Talk again", exact: true })).toBeVisible();
  expect(unexpected).toEqual([]);
});
