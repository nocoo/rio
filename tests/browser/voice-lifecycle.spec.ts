import { expect, test } from "@playwright/test";

import type { VoiceSession } from "../../shared/voice";
import { defaultAgentPrompt } from "../../shared/voice";

for (const stage of ["microphone", "session"] as const) {
  test(`cancels a backgrounded call while ${stage} startup is pending`, async ({ page }) => {
    const gateway = {
      id: "mongo",
      name: "Mongo",
      machine: "Mac",
      profile: "default",
      url: "https://fixture.example.com",
      verifiedAt: null,
      status: "connected",
      voice: "marin",
      prompt: defaultAgentPrompt,
      approvalMode: "ask",
    };
    const conversation = {
      id: "thread",
      gatewayId: gateway.id,
      title: "Voice",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      activeRunId: null,
    };
    let session: VoiceSession | null = null;
    let starts = 0;
    let closeRequests = 0;
    let completeCreation!: () => void;
    const creation = new Promise<void>((resolve) => {
      completeCreation = resolve;
    });
    const unexpected: string[] = [];
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.addInitScript((stage) => {
      const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async (constraints) => {
        const stream = await capture(constraints);
        (window as any).__rioTracks = stream.getTracks();
        if (stage === "microphone")
          await new Promise<void>((resolve) => {
            (window as any).__rioCompleteCapture = resolve;
          });
        return stream;
      };
    }, stage);
    await page.route("**/api/**", async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const json = (value: unknown) => route.fulfill({ json: value });
      const missing = () =>
        route.fulfill({ status: 404, json: { error: { message: "Creation is pending." } } });
      if (path === "/api/gateways") return json({ gateways: [gateway] });
      if (path === "/api/voice/settings")
        return json({
          settings: {
            endpoint: "https://fixture.openai.azure.com",
            deployment: "gpt-live-1",
            hasKey: true,
            updatedAt: new Date().toISOString(),
          },
        });
      if (path === "/api/voice/sessions/current") return json({ session: null });
      if (path === "/api/conversations")
        return json(request.method() === "POST" ? { conversation } : { conversations: [] });
      if (path === "/api/conversations/thread") return json({ conversation, messages: [] });
      if (path === "/api/voice/sessions") {
        starts++;
        const input = request.postDataJSON();
        await creation;
        session = {
          id: input.requestId,
          conversationId: conversation.id,
          gatewayId: gateway.id,
          agentName: "Mongo",
          voice: "marin",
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
        return json({ session, sdp: "v=0\r\ns=late-answer-must-not-play\r\n" });
      }
      if (path.endsWith("/close")) {
        closeRequests++;
        if (!session) return missing();
        session = { ...session, status: "closed", usageSeconds: 0, usageFinal: true };
        return json({ session });
      }
      if (path.endsWith("/status")) return session ? json({ session }) : missing();
      unexpected.push(path);
      return route.fulfill({ status: 500 });
    });
    await page.goto("/app");
    await page.getByRole("button", { name: "Start voice conversation", exact: true }).click();
    if (stage === "session") await expect.poll(() => starts).toBe(1);
    else
      await expect
        .poll(() => page.evaluate(() => !!(window as any).__rioCompleteCapture))
        .toBe(true);
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, value: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    if (stage === "session") {
      expect(
        await page.evaluate(() =>
          (window as any).__rioTracks.every(
            (track: MediaStreamTrack) => track.readyState === "ended",
          ),
        ),
      ).toBe(true);
      await expect.poll(() => closeRequests).toBe(1);
    }
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, value: false });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    if (stage === "session") completeCreation();
    else await page.evaluate(() => (window as any).__rioCompleteCapture());
    await expect(page.getByRole("button", { name: "Talk again", exact: true })).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(() =>
          (window as any).__rioTracks.every(
            (track: MediaStreamTrack) => track.readyState === "ended",
          ),
        ),
      )
      .toBe(true);
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect(starts).toBe(stage === "session" ? 1 : 0);
    expect(closeRequests).toBe(stage === "session" ? 2 : 0);
    expect(unexpected).toEqual([]);
    expect(errors).toEqual([]);
  });
}
