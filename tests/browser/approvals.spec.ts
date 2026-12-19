import { expect, test } from "@playwright/test";

import type { Run, RunEvent } from "../../shared/types";
import { defaultAgentPrompt } from "../../shared/voice";

for (const approvalMode of ["ask", "auto"] as const) {
  test(`handles ${approvalMode} permissions without duplicate decisions or stale cards`, async ({
    page,
  }) => {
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
      approvalMode,
    };
    const conversation = {
      id: "thread",
      gatewayId: gateway.id,
      title: "Read the file",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      activeRunId: null,
    };
    const approval = (id: string): RunEvent => ({
      event: "approval.request",
      run_id: "hermes",
      request_id: id,
      command: `Read ${id}.`,
    });
    let run: Run = { id: "task", conversationId: conversation.id, status: "running", approvalMode };
    let statusRequests = 0;
    const decisions: unknown[] = [];
    let confirm!: () => void;
    const pending = new Promise<void>((resolve) => {
      confirm = resolve;
    });
    await page.route("**/api/**", async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const json = (value: unknown) => route.fulfill({ json: value });
      if (path === "/api/gateways") return json({ gateways: [gateway] });
      if (path === "/api/voice/settings") return json({ settings: null });
      if (path === "/api/voice/sessions/current") return json({ session: null });
      if (path === "/api/conversations")
        return json(request.method() === "POST" ? { conversation } : { conversations: [] });
      if (path === "/api/conversations/thread")
        return json({
          conversation,
          messages: [{ id: "user", role: "user", content: "Read the file" }],
        });
      if (path === "/api/conversations/thread/runs") return json({ run });
      if (path === "/api/runs/task/events") {
        if (approvalMode === "ask")
          run = { ...run, status: "waiting_for_approval", approval: approval("first-file") };
        return route.fulfill({
          contentType: "text/event-stream",
          body: `data: ${JSON.stringify(approval("first-file"))}\n\n`,
        });
      }
      if (path === "/api/runs/task") {
        statusRequests++;
        return json({ run });
      }
      if (path === "/api/runs/task/approval") {
        decisions.push(request.postDataJSON());
        if (decisions.length === 1) await pending;
        return json({ resolved: true });
      }
      return route.fulfill({
        status: 500,
        json: { error: { message: `Unexpected request: ${path}` } },
      });
    });
    await page.goto("/app");
    await page.getByRole("button", { name: "Text conversations", exact: true }).click();
    await page.getByRole("textbox", { name: "Message agent", exact: true }).fill("Read the file");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    if (approvalMode === "auto") {
      await expect.poll(() => statusRequests).toBeGreaterThan(0);
      await expect(page.locator(".approval-card")).toHaveCount(0);
      expect(decisions).toEqual([]);
      return;
    }
    const allow = page.getByRole("button", { name: "Allow once", exact: true });
    const deny = page.getByRole("button", { name: "Deny", exact: true });
    await allow.click();
    await expect(allow).toBeDisabled();
    await expect(deny).toBeDisabled();
    await expect(allow).toHaveAttribute("aria-busy", "true");
    await expect(allow.locator(".spin")).toBeVisible();
    await allow.evaluate((button) => {
      (button as HTMLButtonElement).click();
      (button as HTMLButtonElement).click();
    });
    expect(decisions).toEqual([{ requestId: "first-file", choice: "once" }]);
    run = { ...run, approval: approval("second-file") };
    await expect(page.getByText("Read second-file.", { exact: true })).toBeVisible();
    confirm();
    await expect(allow).toBeEnabled();
    await expect(page.getByText("Read second-file.", { exact: true })).toBeVisible();
    await deny.click();
    await expect(page.locator(".approval-card")).toHaveCount(0);
    const before = statusRequests;
    await expect.poll(() => statusRequests).toBeGreaterThan(before);
    await expect(page.locator(".approval-card")).toHaveCount(0);
    expect(decisions).toEqual([
      { requestId: "first-file", choice: "once" },
      { requestId: "second-file", choice: "deny" },
    ]);
  });
}
