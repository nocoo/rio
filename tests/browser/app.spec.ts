import { expect, test } from "@playwright/test";

import type { Message } from "../../shared/types";
import { defaultAgentPrompt, type VoiceSettings } from "../../shared/voice";

const gateways = [
  {
    id: "mongo",
    name: "Mongo",
    machine: "MacBook Pro",
    profile: "default",
    url: "https://rio-tun-mongo.hexly.ai",
    verifiedAt: null,
    status: "connected",
    voice: "marin",
    prompt: defaultAgentPrompt,
    approvalMode: "ask",
  },
  {
    id: "cherry",
    name: "Cherry",
    machine: "MacBook Pro",
    profile: "cherry",
    url: "https://rio-tun-cherry.hexly.ai",
    verifiedAt: null,
    status: "connected",
    voice: "marin",
    prompt: defaultAgentPrompt,
    approvalMode: "ask",
  },
];

test("saves Azure settings, clears the key, and restores the saved configuration", async ({
  page,
}) => {
  let settings: VoiceSettings | null = null;
  const unexpected: string[] = [];
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === "/api/gateways") return route.fulfill({ json: { gateways } });
    if (path === "/api/voice/sessions/current") return route.fulfill({ json: { session: null } });
    if (path === "/api/conversations") return route.fulfill({ json: { conversations: [] } });
    if (path === "/api/voice/settings") {
      if (request.method() === "PUT") {
        const input = request.postDataJSON();
        expect(input.apiKey).toBe("fixture-azure-key");
        settings = {
          endpoint: input.endpoint,
          deployment: input.deployment,
          hasKey: true,
          updatedAt: new Date().toISOString(),
        };
      }
      return route.fulfill({ json: { settings } });
    }
    unexpected.push(path);
    return route.fulfill({ status: 404, json: { error: { message: "Unexpected request" } } });
  });
  await page.goto("/app");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Voice connection", exact: true }).click();
  await expect(page.getByRole("heading", { name: "A natural connection." })).toBeVisible();
  await page
    .getByLabel("Azure endpoint", { exact: true })
    .fill("https://rio-test.openai.azure.com");
  await page.getByLabel("Deployment name", { exact: true }).fill("my-live-deployment");
  await page.getByLabel("API key", { exact: true }).fill("fixture-azure-key");
  await page.getByRole("button", { name: "Save voice settings", exact: true }).click();
  await expect(
    page.getByText("Saved. Your next conversation will use these settings."),
  ).toBeVisible();
  await expect(page.getByLabel("API key Saved securely")).toHaveValue("");
  await page.getByRole("button", { name: "Close settings", exact: true }).click();
  await page.reload();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Voice connection", exact: true }).click();
  await expect(page.getByLabel("Deployment name")).toHaveValue("my-live-deployment");
  await expect(page.getByLabel("API key Saved securely")).toHaveValue("");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(0);
  expect(unexpected).toEqual([]);
});

test("responsive settings, profile routing, and streamed conversation", async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem("rio.gateway-id"))
      localStorage.setItem("rio.gateway-id", "removed-agent");
  });
  let selected = "";
  let submitted = 0;
  let status = "running";
  let conversation: Record<string, unknown> | null = null;
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const json = (value: unknown) => route.fulfill({ status: 200, json: value });
    if (path === "/api/gateways") return json({ gateways });
    if (path === "/api/voice/settings") return json({ settings: null });
    if (path === "/api/voice/sessions/current") return json({ session: null });
    if (path === "/api/conversations" && request.method() === "GET")
      return json({ conversations: conversation ? [conversation] : [] });
    if (path === "/api/conversations") {
      selected = request.postDataJSON().gatewayId;
      conversation = {
        id: "conversation",
        gatewayId: selected,
        title: "Hello Cherry",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        activeRunId: "run",
      };
      return json({ conversation });
    }
    if (path === "/api/conversations/conversation/runs") {
      submitted++;
      return json({
        run: { id: "run", conversationId: "conversation", status: "running", replayed: false },
      });
    }
    if (path === "/api/conversations/conversation")
      return json({
        conversation,
        messages: [
          { id: "user", role: "user", content: "Hello Cherry" },
          ...(status === "completed"
            ? [{ id: "assistant", role: "assistant", content: "Hello from Cherry." }]
            : []),
        ],
      });
    if (path === "/api/runs/run/events") {
      status = "completed";
      return route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: 'data: {"event":"message.delta","run_id":"run","delta":"Hello from Cherry."}\n\ndata: {"event":"run.completed","run_id":"run"}\n\n',
      });
    }
    if (path === "/api/runs/run")
      return json({
        run: { id: "run", conversationId: "conversation", status, output: "Hello from Cherry." },
      });
    return route.fulfill({
      status: 404,
      json: { error: { message: `Unmocked request: ${path}` } },
    });
  });
  await page.goto("/app");
  await expect(page.getByRole("heading", { name: "Let it flow." })).toBeVisible();
  await expect(page.getByRole("button", { name: "Select agent", exact: true })).toContainText(
    "Mongo",
  );
  await page.evaluate(() => document.fonts.ready);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(0);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Your agents.", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Add agent", exact: true }).click();
  await expect(page.getByRole("button", { name: "Tool approvals", exact: true })).toContainText(
    "Ask each time",
  );
  await expect(page.getByLabel("Access client ID", { exact: true })).toHaveAttribute(
    "required",
    "",
  );
  await expect(page.getByLabel("Hermes API key", { exact: true })).toHaveAttribute(
    "type",
    "password",
  );
  await page.getByLabel("Hermes API key", { exact: true }).fill("temporary-test-secret");
  await page.getByRole("button", { name: "Close settings", exact: true }).click();
  await page.getByRole("button", { name: "Select agent", exact: true }).first().click();
  await page.getByRole("menuitem").filter({ hasText: "Cherry" }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: "Select agent", exact: true })).toContainText(
    "Cherry",
  );
  expect(await page.evaluate(() => localStorage.getItem("rio.gateway-id"))).toBe("cherry");
  await page.getByRole("button", { name: "Text conversations", exact: true }).click();
  await expect(
    page.getByRole("dialog").getByRole("button", { name: /voice|microphone/i }),
  ).toHaveCount(0);
  await page.getByRole("textbox", { name: "Message agent", exact: true }).fill("Hello Cherry");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(page.getByText("Hello from Cherry.", { exact: true })).toBeVisible();
  await expect(page.getByText("Hello from Cherry.", { exact: true })).toHaveCount(1);
  expect(selected).toBe("cherry");
  expect(submitted).toBe(1);
  expect(errors).toEqual([]);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(0);
});

test("keeps successive messages and accepted directions visible while history catches up", async ({
  page,
}, testInfo) => {
  const conversation = {
    id: "thread",
    gatewayId: "mongo",
    title: "Read the file",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    activeRunId: null,
  };
  const messages: Message[] = [];
  const states = new Map<string, string>();
  let submitted = 0;
  const directions: string[] = [];
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const json = (value: unknown) => route.fulfill({ json: value });
    if (path === "/api/gateways") return json({ gateways });
    if (path === "/api/voice/settings") return json({ settings: null });
    if (path === "/api/voice/sessions/current") return json({ session: null });
    if (path === "/api/conversations")
      return json(
        request.method() === "POST" ? { conversation } : { conversations: [conversation] },
      );
    if (path === "/api/conversations/thread") return json({ conversation, messages });
    if (path === "/api/conversations/thread/runs") {
      const id = `run-${++submitted}`;
      states.set(id, "running");
      if (submitted === 1)
        messages.push({ id: "user-1", role: "user", content: request.postDataJSON().input });
      return json({ run: { id, conversationId: "thread", status: "running" } });
    }
    const match = path.match(/^\/api\/runs\/(run-\d+)(?:\/(events|steer))?$/);
    if (match) {
      const [, id, action] = match;
      if (action === "steer") {
        directions.push(request.postDataJSON().input);
        return json({ accepted: true });
      }
      if (action === "events")
        return route.fulfill({
          contentType: "text/event-stream",
          body: `data: ${JSON.stringify({ event: "tool.started", run_id: id, tool: "read_file" })}\n\n`,
        });
      return json({ run: { id, conversationId: "thread", status: states.get(id) } });
    }
    return route.fulfill({
      status: 404,
      json: { error: { message: `Unexpected request: ${path}` } },
    });
  });
  const submit = async (content: string, busy = false) => {
    const composer = page.getByRole("textbox", {
      name: busy ? "Steer the current task" : "Message agent",
      exact: true,
    });
    await composer.fill(content);
    if (testInfo.project.name === "desktop") await composer.press("Enter");
    else
      await page
        .getByRole("button", { name: busy ? "Send direction" : "Send message", exact: true })
        .click();
    await expect(page.locator("#message")).toHaveValue("");
  };
  await page.goto("/app");
  await page.getByRole("button", { name: "Text conversations", exact: true }).click();
  await submit("Read the file");
  await expect(page.locator(".message.user .message-content")).toHaveText(["Read the file"]);
  await submit("Keep the answer brief.", true);
  await expect(page.locator(".message.user .message-content")).toHaveText([
    "Read the file",
    "Keep the answer brief.",
  ]);
  expect(directions).toEqual(["Keep the answer brief."]);
  messages.push({ id: "assistant-1", role: "assistant", content: "The file is ready." });
  states.set("run-1", "completed");
  await expect(page.getByRole("textbox", { name: "Message agent", exact: true })).toBeVisible();
  await expect(page.locator(".message .message-content")).toHaveText([
    "Read the file",
    "Keep the answer brief.",
    "The file is ready.",
  ]);
  for (const turn of [2, 3]) {
    await submit("Check again.");
    await expect(page.locator(".message.user").filter({ hasText: /^Check again\.$/ })).toHaveCount(
      turn - 1,
    );
    messages.push(
      { id: `user-${turn}`, role: "user", content: "Check again." },
      { id: `assistant-${turn}`, role: "assistant", content: `Checked ${turn}.` },
    );
    states.set(`run-${turn}`, "completed");
    await expect(page.getByText(`Checked ${turn}.`, { exact: true })).toBeVisible();
    await expect(page.locator(".message.user").filter({ hasText: /^Check again\.$/ })).toHaveCount(
      turn - 1,
    );
  }
  expect(submitted).toBe(3);
  await expect(page.locator(".message.user .message-label")).toHaveCount(0);
});

test("saves each agent voice, prompt, and approval policy independently", async ({ page }) => {
  let agents = gateways.map((gateway) => ({ ...gateway }));
  let saved = 0;
  const unexpected: string[] = [];
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === "/api/gateways") return route.fulfill({ json: { gateways: agents } });
    if (path === "/api/conversations") return route.fulfill({ json: { conversations: [] } });
    if (path === "/api/voice/settings") return route.fulfill({ json: { settings: null } });
    if (path === "/api/voice/sessions/current") return route.fulfill({ json: { session: null } });
    if (path === "/api/gateways/cherry" && request.method() === "PUT") {
      const input = request.postDataJSON();
      expect(input.apiKey).toBe("");
      expect(input.accessClientSecret).toBe("");
      saved++;
      agents = agents.map((gateway) =>
        gateway.id === "cherry"
          ? {
              ...gateway,
              name: input.name,
              voice: input.voice,
              prompt: input.prompt,
              approvalMode: input.approvalMode,
            }
          : gateway,
      );
      return route.fulfill({ json: { gateway: agents[1] } });
    }
    unexpected.push(path);
    return route.fulfill({ status: 500 });
  });
  await page.goto("/app");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Edit Cherry", exact: true }).click();
  await expect(page.getByLabel("Prompt", { exact: true })).toHaveValue(defaultAgentPrompt);
  await page.getByLabel("Agent name", { exact: true }).fill("Cherry Studio");
  await expect(page.getByText("You are Cherry Studio.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Voice", exact: true }).click();
  await page.getByRole("menuitem", { name: "willow", exact: true }).click();
  await page
    .getByLabel("Prompt", { exact: true })
    .fill("Speak gently. Help me plan creative projects.");
  await page.getByRole("button", { name: "Tool approvals", exact: true }).click();
  await page.getByRole("menuitem", { name: "Always approve (YOLO)", exact: true }).click();
  await expect(page.getByText(/including commands and file changes/)).toBeVisible();
  await page.getByRole("button", { name: "Save agent", exact: true }).click();
  await expect(page.getByRole("button", { name: "Edit Cherry Studio", exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Edit Cherry Studio", exact: true }).click();
  await expect(page.getByLabel("Prompt", { exact: true })).toHaveValue(
    "Speak gently. Help me plan creative projects.",
  );
  await expect(page.getByRole("button", { name: "Voice", exact: true })).toContainText("willow");
  await expect(page.getByRole("button", { name: "Tool approvals", exact: true })).toContainText(
    "Always approve (YOLO)",
  );
  await page.getByRole("button", { name: "Reset to default", exact: true }).click();
  await expect(page.getByLabel("Prompt", { exact: true })).toHaveValue(defaultAgentPrompt);
  expect(agents[0].prompt).toBe(defaultAgentPrompt);
  expect(agents[0].voice).toBe("marin");
  expect(agents[0].approvalMode).toBe("ask");
  expect(saved).toBe(1);
  expect(unexpected).toEqual([]);
});
