import { DurableObject } from "cloudflare:workers";
import { z } from "zod";

import type { RunEvent } from "../shared/types";
import {
  keepVoiceFragment,
  type VoiceFragment,
  voiceIsOpen,
  voiceLimits,
  type VoiceSession as SessionView,
  type VoiceStatus,
} from "../shared/voice";
import { answerApproval } from "./approvals";
import { attachAzureSession, createAzureSession } from "./azure-live";
import { conversationMessages } from "./conversation-messages";
import { fingerprint } from "./crypto";
import { AppError } from "./errors";
import { hermes, hermesJson } from "./hermes";
import { runView, terminalStatuses } from "./models";
import { submitRun, syncRun } from "./runs";
import { ownedConversation, ownedGateway, ownedRun } from "./store";
import { approvalSchema, idSchema, parse, steerSchema } from "./validation";
import { appendChunks, transcriptContext } from "./voice-context";
import { voiceSettings, type VoiceSettingsRow } from "./voice-settings";

export const voiceStartSchema = z
  .object({
    requestId: idSchema,
    conversationId: idSchema,
    sdp: z.string().min(20).max(24_000).startsWith("v=0"),
  })
  .strict();
const fragmentSchema = z.object({
  delta: z.string().min(1).max(4000),
  start_ms: z.number().nonnegative(),
  end_ms: z.number().nonnegative(),
});
const delegationSchema = z.object({
  offset_ms: z.number().nonnegative(),
  delegation: z.object({ id: z.string().min(1).max(256), target: z.literal("client") }),
});
const usageSchema = z.object({ usage: z.object({ seconds: z.number().nonnegative().finite() }) });

interface Delegation {
  id: string;
  offsetMs: number;
  receivedAt: number;
  state: "pending" | "applied" | "ignored";
  input?: string;
  display?: string;
}

interface StoredSession extends SessionView {
  owner: string;
  settings: VoiceSettingsRow;
  offerHash: string;
  answer: string | null;
  azureId: string | null;
  creationAttempted: boolean;
  lastSeenAt: number;
  lastInputAt: number;
  connected: boolean;
  requestedThroughMs: number;
  closingAt: number | null;
  delegations: Delegation[];
  task: {
    runId: string;
    delegationId: string;
    delivered: boolean;
    stopped: boolean;
    resultSafe: boolean;
    notifiedApproval: string | null;
  } | null;
  pendingAppends: string[];
  greeted: boolean;
}

export class VoiceSession extends DurableObject<Env> {
  private session: StoredSession | null = null;
  private sideband: WebSocket | null = null;
  private events: EventSource | null = null;
  private eventsRun: string | null = null;
  private creation: Promise<void> | null = null;
  private attaching: Promise<void> | null = null;
  private eventQueue: Promise<void> = Promise.resolve();
  private driveTimer: ReturnType<typeof setTimeout> | null = null;
  private driving = false;
  private driveFailures = 0;
  private driveError: string | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.session = (await ctx.storage.get<StoredSession>("session")) ?? null;
    });
  }

  private snapshot(): SessionView {
    const s = this.session!;
    return {
      id: s.id,
      conversationId: s.conversationId,
      gatewayId: s.gatewayId,
      agentName: s.agentName,
      voice: s.voice,
      status: s.status,
      startedAt: s.startedAt,
      endsAt: s.endsAt,
      reason: s.reason,
      usageSeconds: s.usageSeconds,
      usageFinal: s.usageFinal,
      transcript: s.transcript,
      run: s.run,
      activity: s.activity,
      error: s.error,
    };
  }

  private persist() {
    return this.ctx.storage.put("session", this.session);
  }

  private async status(status: VoiceStatus) {
    const s = this.session!;
    s.status = status;
    await this.persist();
    await this.env.DB.prepare("UPDATE voice_sessions SET status = ? WHERE id = ? AND owner_id = ?")
      .bind(status, s.id, s.owner)
      .run();
  }

  private enqueue(work: () => Promise<void>) {
    this.eventQueue = this.eventQueue.then(work).catch(async () => {
      if (this.session && voiceIsOpen(this.session.status)) {
        this.session.error =
          "The voice coordinator could not process an event. The call is closing; check task history before trying again.";
        await this.close("coordinator_error");
      }
    });
    this.ctx.waitUntil(this.eventQueue);
  }

  async fetch(request: Request): Promise<Response> {
    try {
      const owner = request.headers.get("X-Rio-Owner");
      if (!owner) throw new AppError(401, "LOGIN_REQUIRED", "Sign in to Rio to continue.");
      const action = new URL(request.url).pathname;
      if (action === "/start") {
        const input = parse(voiceStartSchema, await request.json());
        const hash = await fingerprint(input.sdp);
        if (this.creation) await this.creation;
        if (!this.session) {
          this.creation = this.create(owner, input, hash);
          try {
            await this.creation;
          } finally {
            this.creation = null;
          }
        }
        const s = this.session!;
        if (s.owner !== owner)
          throw new AppError(404, "VOICE_NOT_FOUND", "This call is not available to your account.");
        if (s.offerHash !== hash || s.conversationId !== input.conversationId)
          throw new AppError(
            409,
            "VOICE_REQUEST_CONFLICT",
            "This call request belongs to a different connection.",
          );
        if (!this.sideband && voiceIsOpen(s.status)) await this.close("coordinator_restarted");
        return Response.json({
          session: this.snapshot(),
          sdp: s.status === "active" ? s.answer : null,
        });
      }
      const s = this.session;
      if (!s || s.owner !== owner)
        throw new AppError(404, "VOICE_NOT_FOUND", "This call is not available to your account.");
      if (action === "/close") await this.close("close_requested");
      else if (action === "/heartbeat") {
        const { connected } = parse(
          z.object({ connected: z.boolean() }).strict(),
          await request.json(),
        );
        if (s.status === "active") {
          s.lastSeenAt = Date.now();
          s.connected ||= connected;
          if (!this.sideband) await this.close("coordinator_restarted");
          else {
            if (connected && !s.greeted) {
              s.greeted = true;
              await this.persist();
              if (!s.transcript.some((fragment) => fragment.role === "user"))
                this.append(
                  "instructions",
                  null,
                  `The user has joined the call. Introduce yourself briefly as ${s.agentName}, invite them to speak, then listen. Follow your personal instructions for language and tone.`,
                );
            }
            await this.persist();
          }
        }
      } else if (["/stop", "/steer", "/approval"].includes(action)) {
        if (request.headers.get("X-Rio-Run-Id") !== s.task?.runId)
          throw new AppError(
            409,
            "VOICE_TASK_CHANGED",
            "The active task changed. Refresh its status before controlling it.",
          );
        await this.control(action, await request.json());
      } else if (action !== "/status")
        throw new AppError(404, "NOT_FOUND", "This call action does not exist.");
      return Response.json({ session: this.snapshot() });
    } catch (error) {
      const known =
        error instanceof AppError
          ? error
          : error instanceof SyntaxError
            ? new AppError(400, "INVALID_JSON", "Send a valid JSON request.")
            : new AppError(
                500,
                "VOICE_INTERNAL_ERROR",
                "The voice connection could not complete this action. Check its status before starting another call.",
              );
      return Response.json(
        { error: { code: known.code, message: known.message } },
        { status: known.status },
      );
    }
  }

  private async create(owner: string, input: z.infer<typeof voiceStartSchema>, hash: string) {
    const settings = await voiceSettings(this.env, owner);
    if (!settings)
      throw new AppError(
        400,
        "VOICE_SETTINGS_REQUIRED",
        "Connect Azure Foundry in Settings before starting a call.",
      );
    const conversation = await ownedConversation(this.env, owner, input.conversationId);
    const gateway = await ownedGateway(this.env, owner, conversation.gateway_id);
    if (conversation.active_run_id) {
      const run = await syncRun(
        this.env,
        gateway,
        conversation,
        await ownedRun(this.env, owner, conversation.active_run_id),
      );
      if (!terminalStatuses.includes(run.status))
        throw new AppError(
          409,
          "TASK_ALREADY_RUNNING",
          "Let the current task finish before starting a voice call.",
        );
    }
    const now = Date.now();
    this.session = {
      id: input.requestId,
      owner,
      conversationId: conversation.id,
      gatewayId: gateway.id,
      agentName: gateway.name,
      voice: gateway.voice,
      settings,
      offerHash: hash,
      answer: null,
      azureId: null,
      creationAttempted: false,
      status: "starting",
      startedAt: now,
      endsAt: now + voiceLimits.durationMs,
      lastSeenAt: now,
      lastInputAt: now,
      connected: false,
      requestedThroughMs: -1,
      closingAt: null,
      reason: null,
      usageSeconds: null,
      usageFinal: false,
      transcript: [],
      run: null,
      activity: "",
      error: null,
      delegations: [],
      task: null,
      pendingAppends: [],
      greeted: false,
    };
    const s = this.session;
    await this.persist();
    try {
      const inserted = await this.env.DB.prepare(
        `INSERT INTO voice_sessions (id, owner_id, conversation_id, status, created_at)
        SELECT ?, ?, ?, 'starting', ? WHERE NOT EXISTS
        (SELECT 1 FROM runs WHERE conversation_id = ? AND status IN ('queued', 'running', 'waiting_for_approval', 'stopping'))`,
      )
        .bind(s.id, owner, conversation.id, new Date(now).toISOString(), conversation.id)
        .run();
      if (!inserted.meta.changes)
        throw new AppError(
          409,
          "TASK_ALREADY_RUNNING",
          "A task started in this conversation. Wait for it to finish.",
        );
      await this.ctx.storage.setAlarm(now + 2_000);
      s.creationAttempted = true;
      await this.persist();
      const created = await createAzureSession(this.env, settings, input.sdp, gateway);
      s.azureId = created.session.id;
      s.answer = created.transport.sdp;
      await this.persist();
      await this.attach();
      if (s.status === "closing") this.send({ type: "session.close" });
      else if (s.status === "starting") {
        s.lastSeenAt = Date.now();
        s.lastInputAt = Date.now();
        await this.status("active");
        this.ctx.waitUntil(this.seedContext().catch(() => {}));
      }
    } catch (error) {
      const known = String(error).includes("UNIQUE constraint")
        ? new AppError(
            409,
            "VOICE_ALREADY_RUNNING",
            "You already have a voice call open. End it before starting another.",
          )
        : error;
      s.error = known instanceof AppError ? known.message : "The voice connection could not start.";
      if (s.azureId) await this.close("startup_failed");
      else
        await this.finish(
          "failed",
          "startup_failed",
          !s.creationAttempted ||
            (known instanceof AppError &&
              ["AZURE_AUTH_REJECTED", "AZURE_DEPLOYMENT_MISSING", "AZURE_CAPACITY"].includes(
                known.code,
              )),
        );
      throw known;
    }
  }

  private async seedContext() {
    const s = this.session!;
    const conversation = await ownedConversation(this.env, s.owner, s.conversationId);
    const gateway = await ownedGateway(this.env, s.owner, conversation.gateway_id);
    const messages = await conversationMessages(this.env, gateway, conversation);
    if (s.status !== "active" || !messages.length) return;
    this.append(
      "thinking",
      null,
      `Earlier text conversation, for context only:\n${messages
        .slice(-6)
        .map((m) => `${m.role}: ${m.content.slice(0, 600)}`)
        .join("\n")}`,
    );
  }

  private async attach() {
    if (this.sideband?.readyState === WebSocket.OPEN) return;
    if (this.attaching) return this.attaching;
    this.attaching = (async () => {
      const s = this.session!;
      if (!s.azureId) return;
      const socket = await attachAzureSession(this.env, s.settings, s.azureId);
      if (!voiceIsOpen(s.status)) {
        socket.accept();
        socket.close(1000, "Session already ended");
        return;
      }
      this.sideband = socket;
      socket.addEventListener("message", (event) => {
        if (typeof event.data !== "string" || event.data.length > 256_000) return;
        let data: Record<string, unknown>;
        try {
          data = JSON.parse(event.data);
        } catch {
          return;
        }
        if (!data || typeof data !== "object" || Array.isArray(data)) return;
        if (
          data.type === "session.output_audio.delta" ||
          data.type === "session.input_audio.append"
        )
          return;
        this.enqueue(() => this.providerEvent(data));
      });
      const lost = () => {
        if (this.sideband !== socket) return;
        this.sideband = null;
        if (this.session && ["starting", "active"].includes(this.session.status))
          this.enqueue(() => this.close("connection_lost"));
      };
      socket.addEventListener("close", lost);
      socket.addEventListener("error", lost);
      socket.accept();
    })();
    try {
      await this.attaching;
    } finally {
      this.attaching = null;
    }
  }

  private send(event: Record<string, unknown>) {
    if (this.sideband?.readyState !== WebSocket.OPEN) return false;
    try {
      this.sideband.send(JSON.stringify(event));
      return true;
    } catch {
      return false;
    }
  }

  private append(
    kind: "thinking" | "commentary" | "instructions",
    delegationId: string | null,
    text: string,
  ) {
    const s = this.session!;
    if (s.status !== "active") return;
    const chunks = appendChunks(text);
    const selected =
      chunks.length > 16
        ? [...chunks.slice(0, 15), "Further details are saved in the text conversation."]
        : chunks;
    for (const content of selected) {
      const eventId = crypto.randomUUID();
      if (
        this.send({
          type: `session.${kind}.append`,
          event_id: eventId,
          delegation_id: delegationId,
          content,
        })
      )
        s.pendingAppends.push(eventId);
    }
    s.pendingAppends = s.pendingAppends.slice(-64);
  }

  private async providerEvent(event: Record<string, unknown>) {
    const s = this.session;
    if (!s || !voiceIsOpen(s.status)) return;
    if (event.type === "session.closed") {
      const usage = usageSchema.safeParse(event);
      if (usage.success) s.usageSeconds = usage.data.usage.seconds;
      await this.finish(
        "closed",
        s.reason || (typeof event.reason === "string" ? event.reason.slice(0, 100) : "closed"),
        usage.success,
      );
      return;
    }
    if (event.type === "session.usage.updated") {
      const usage = usageSchema.safeParse(event);
      if (usage.success) s.usageSeconds = Math.max(s.usageSeconds ?? 0, usage.data.usage.seconds);
    } else if (
      event.type === "session.input_transcript.delta" ||
      event.type === "session.output_transcript.delta"
    ) {
      const parsed = fragmentSchema.safeParse(event);
      if (!parsed.success) return;
      const fragment: VoiceFragment = {
        role: event.type === "session.input_transcript.delta" ? "user" : "assistant",
        text: parsed.data.delta,
        startMs: parsed.data.start_ms,
        endMs: parsed.data.end_ms,
      };
      s.transcript = keepVoiceFragment(s.transcript, fragment);
      if (fragment.role === "user") s.lastInputAt = Date.now();
    } else if (event.type === "session.delegation.created" && s.status === "active") {
      const parsed = delegationSchema.safeParse(event);
      if (!parsed.success || s.delegations.some((item) => item.id === parsed.data.delegation.id))
        return;
      if (s.delegations.length >= 100) {
        await this.close("delegation_limit");
        return;
      }
      s.delegations.push({
        id: parsed.data.delegation.id,
        offsetMs: parsed.data.offset_ms,
        receivedAt: Date.now(),
        state: "pending",
      });
      this.wake(650);
    } else if (typeof event.type === "string" && event.type.endsWith(".appended")) {
      s.pendingAppends = s.pendingAppends.filter((id) => id !== event.client_event_id);
    } else if (event.type === "error") {
      if (s.status === "closing") return;
      const parsed = z
        .object({ error: z.object({ code: z.string().optional() }) })
        .safeParse(event);
      if (parsed.success && parsed.data.error.code === "context_injection_incomplete")
        s.error =
          "A spoken update was interrupted before the voice model accepted it. The verified result remains in task history.";
      else {
        s.error =
          "Azure reported a voice protocol error. The call is closing; your Hermes task is preserved.";
        await this.close("provider_error");
        return;
      }
    } else return;
    await this.persist();
  }

  private wake(delay = 0) {
    if (this.driveTimer !== null) return;
    this.driveTimer = setTimeout(() => {
      this.driveTimer = null;
      this.ctx.waitUntil(this.drive());
    }, delay);
  }

  private async drive() {
    const s = this.session;
    if (s?.status !== "active" || this.driving) return;
    this.driving = true;
    try {
      const conversation = await ownedConversation(this.env, s.owner, s.conversationId);
      const gateway = await ownedGateway(this.env, s.owner, conversation.gateway_id);
      if (s.task) {
        const synced = await syncRun(
          this.env,
          gateway,
          conversation,
          await ownedRun(this.env, s.owner, s.task.runId),
        );
        s.run = { ...runView(synced), ...(synced.approval ? { approval: synced.approval } : {}) };
        if (s.task.stopped && !terminalStatuses.includes(s.run.status)) s.run.status = "stopping";
        if (s.run.approval?.request_id && s.task.notifiedApproval !== s.run.approval.request_id) {
          s.task.notifiedApproval = s.run.approval.request_id;
          s.activity = "Your permission is needed";
          this.append(
            "commentary",
            s.task.delegationId,
            "This task needs your permission. Review the exact action on screen and choose Allow once or Deny.",
          );
        }
      }
      if (s.status !== "active") return;
      for (const delegation of s.delegations.filter((item) => item.state === "pending")) {
        if (Date.now() - delegation.receivedAt < 650) continue;
        const context = transcriptContext(s.transcript, delegation.offsetMs);
        if (!context) {
          if (Date.now() - delegation.receivedAt < 3_000) continue;
          delegation.state = "ignored";
          this.append(
            "instructions",
            delegation.id,
            "The request could not be transcribed. Ask the user to repeat it before starting work.",
          );
          continue;
        }
        if (s.run?.status === "stopping") continue;
        if (context.userEndMs <= s.requestedThroughMs && s.task) {
          delegation.state = "applied";
          s.task.delegationId = delegation.id;
          this.append(
            "thinking",
            delegation.id,
            s.run && terminalStatuses.includes(s.run.status)
              ? "This spoken request was already handled. Use its verified result in the conversation."
              : "This request is already in progress. Continue waiting for its result.",
          );
          continue;
        }
        delegation.input ??= context.input;
        delegation.display ??= context.display;
        await this.persist();
        if (s.task && s.run && !terminalStatuses.includes(s.run.status)) {
          delegation.state = "applied";
          s.requestedThroughMs = context.userEndMs;
          s.task.delegationId = delegation.id;
          s.task.resultSafe = false;
          await this.persist();
          const row = await ownedRun(this.env, s.owner, s.task.runId);
          await hermesJson(this.env, gateway, `/v1/runs/${row.hermes_id}/steer`, {
            method: "POST",
            body: { input: delegation.display },
          });
          s.task.resultSafe = true;
          this.append(
            "thinking",
            delegation.id,
            "The current task has received the latest spoken context and is still in progress.",
          );
        } else {
          const { run } = await submitRun(
            this.env,
            gateway,
            { ...conversation, active_run_id: null },
            {
              input: delegation.input,
              displayInput: delegation.display,
              requestId: `voice:${s.id}:${delegation.id}`,
              voiceSessionId: s.id,
            },
          );
          delegation.state = "applied";
          s.requestedThroughMs = context.userEndMs;
          s.task = {
            runId: run.id,
            delegationId: delegation.id,
            delivered: false,
            stopped: false,
            resultSafe: true,
            notifiedApproval: null,
          };
          s.run = runView(run);
          s.activity = "Working on your request";
          await this.persist();
          this.append(
            "thinking",
            delegation.id,
            "Your task is in progress. Share verified results when they arrive.",
          );
          await this.watchRun();
        }
        if (s.status !== "active") return;
      }
      const task = s.task;
      if (
        task &&
        s.run &&
        terminalStatuses.includes(s.run.status) &&
        !task.delivered &&
        !s.delegations.some((item) => item.state === "pending")
      ) {
        if (Date.now() - s.lastInputAt < 650) return;
        task.delivered = true;
        await this.persist();
        if (!task.resultSafe && !task.stopped) {
          this.append(
            "commentary",
            task.delegationId,
            "Your correction was not confirmed. The earlier task has finished, but its result may not include your change. Review the saved result before taking another action.",
          );
          s.activity = "Correction unconfirmed · review the result";
        } else if (s.run.status === "completed" && !task.stopped) {
          this.append(
            "commentary",
            task.delegationId,
            s.run.output ||
              "The task finished without a text response. Ask if the user needs anything else.",
          );
          s.activity = "Task complete";
        } else {
          const content =
            s.run.status === "cancelled"
              ? "The task has stopped. Actions completed before the stop remain in effect."
              : task.stopped
                ? "The task finished while stopping. Its result is available in the text conversation."
                : "The task could not finish. Ask the user to check its status in the text conversation.";
          this.append("commentary", task.delegationId, content);
          s.activity = s.run.status === "cancelled" ? "Task stopped" : "Check task history";
        }
        this.events?.close();
        this.events = null;
      }
      this.driveFailures = 0;
      if (s.error === this.driveError) s.error = null;
      this.driveError = null;
      await this.persist();
    } catch (error) {
      if (s.status === "active") {
        this.driveFailures++;
        const retryable =
          error instanceof AppError &&
          ["GATEWAY_UNREACHABLE", "GATEWAY_UNAVAILABLE", "GATEWAY_BUSY"].includes(error.code);
        if (s.task?.resultSafe === false) {
          s.error =
            "Your correction was not confirmed. Review the task before relying on its result.";
          this.driveError = null;
        } else if (
          (!retryable || this.driveFailures >= 3) &&
          (!s.error || s.error === this.driveError)
        ) {
          this.driveError =
            error instanceof AppError
              ? error.message
              : "Could not check the Hermes task. Its request is preserved and will be checked again.";
          s.error = this.driveError;
        }
        await this.persist();
      }
    } finally {
      this.driving = false;
    }
  }

  private async watchRun() {
    const s = this.session!;
    const task = s.task!;
    if (this.eventsRun === task.runId) return;
    this.events?.close();
    this.events = null;
    this.eventsRun = task.runId;
    const claimed = await this.env.DB.prepare(
      "UPDATE runs SET events_claimed = 1 WHERE id = ? AND owner_id = ? AND events_claimed = 0 RETURNING id",
    )
      .bind(task.runId, s.owner)
      .first();
    if (!claimed) return;
    const run = await ownedRun(this.env, s.owner, task.runId);
    const conversation = await ownedConversation(this.env, s.owner, s.conversationId);
    const gateway = await ownedGateway(this.env, s.owner, conversation.gateway_id);
    const response = await hermes(this.env, gateway, `/v1/runs/${run.hermes_id}/events`);
    if (
      !response.body ||
      !response.headers.get("Content-Type")?.includes("text/event-stream") ||
      s.status !== "active"
    ) {
      await response.body?.cancel();
      return;
    }
    const events = (
      EventSource as typeof EventSource & { from(stream: ReadableStream): EventSource }
    ).from(response.body);
    this.events = events;
    events.onmessage = (message) => {
      if (s.task?.runId !== task.runId || s.status !== "active") return;
      let event: RunEvent;
      try {
        event = JSON.parse(message.data);
      } catch {
        return;
      }
      if (!event || typeof event.event !== "string") return;
      if (event.event === "tool.started") {
        const tool = String(event.tool_name || event.tool || event.name || "a tool").slice(0, 80);
        s.activity = `Using ${tool}`;
        this.append(
          "thinking",
          s.task.delegationId,
          "You are using a tool. The task is still in progress.",
        );
      }
      if (event.event.startsWith("run.") || event.event === "approval.request") this.wake();
    };
    events.onerror = () => {
      events.close();
      if (this.events === events) this.events = null;
      this.wake();
    };
  }

  private async control(action: string, body: unknown) {
    const s = this.session!;
    if (s.status !== "active" || !s.task)
      throw new AppError(409, "NO_VOICE_TASK", "There is no active voice task to control.");
    const task = s.task;
    const input =
      action === "/approval"
        ? parse(approvalSchema, body)
        : action === "/steer"
          ? parse(steerSchema, body)
          : parse(z.object({}).strict(), body);
    const conversation = await ownedConversation(this.env, s.owner, s.conversationId);
    const gateway = await ownedGateway(this.env, s.owner, conversation.gateway_id);
    const stored = await ownedRun(this.env, s.owner, task.runId);
    const run =
      action === "/approval" ? stored : await syncRun(this.env, gateway, conversation, stored);
    if (s.status !== "active" || s.task !== task)
      throw new AppError(
        409,
        "VOICE_TASK_CHANGED",
        "The active task changed. Refresh its status before controlling it.",
      );
    if (terminalStatuses.includes(run.status)) {
      s.run = runView(run);
      await this.persist();
      return;
    }
    if (action === "/approval") {
      const approval = parse(approvalSchema, input);
      await answerApproval(this.env, gateway, run, approval);
      s.run = { ...runView(run), status: "running" };
      s.activity = approval.choice === "once" ? "Permission sent" : "Permission denied";
    } else if (action === "/stop") {
      task.stopped = true;
      await this.persist();
      await hermesJson(this.env, gateway, `/v1/runs/${run.hermes_id}/stop`, {
        method: "POST",
        body: {},
      });
      await this.env.DB.prepare(
        "UPDATE runs SET status = 'stopping' WHERE id = ? AND owner_id = ? AND status IN ('queued', 'running', 'waiting_for_approval', 'stopping')",
      )
        .bind(run.id, s.owner)
        .run();
      s.run = { ...runView(run), status: "stopping" };
      s.activity = "Stopping task";
      this.append(
        "thinking",
        s.task.delegationId,
        "The user requested a task stop. Cancellation is pending. Announce that the task has stopped after confirmation.",
      );
    } else {
      const steer = parse(steerSchema, input);
      task.resultSafe = false;
      await this.persist();
      await hermesJson(this.env, gateway, `/v1/runs/${run.hermes_id}/steer`, {
        method: "POST",
        body: steer,
      });
      task.resultSafe = true;
      s.activity = "Direction sent";
      this.append(
        "thinking",
        s.task.delegationId,
        `The user added typed context to the current task: ${steer.input.slice(0, 1000)}`,
      );
    }
    await this.persist();
    this.wake();
  }

  private async close(reason: string) {
    const s = this.session;
    if (!s || !voiceIsOpen(s.status) || s.status === "closing") return;
    s.reason = reason;
    s.closingAt = Date.now();
    await this.status("closing");
    await this.ctx.storage.setAlarm(Date.now() + 2_000);
    this.events?.close();
    this.events = null;
    if (!s.azureId) {
      if (!this.creation) await this.finish("failed", reason, !s.creationAttempted);
      return;
    }
    try {
      await this.attach();
      this.send({ type: "session.close" });
    } catch {
      s.error =
        "The provider has not confirmed that this voice session closed. Final usage is unconfirmed.";
      await this.persist();
    }
  }

  private async finish(status: "closed" | "failed", reason: string, final: boolean) {
    const s = this.session!;
    s.reason = reason;
    s.usageFinal = final;
    s.answer = null;
    s.settings.credentials = "";
    if (!s.azureId && final) s.usageSeconds = 0;
    await this.status(status);
    await this.ctx.storage.deleteAlarm();
    if (this.driveTimer !== null) clearTimeout(this.driveTimer);
    this.driveTimer = null;
    this.events?.close();
    this.events = null;
    const socket = this.sideband;
    this.sideband = null;
    if (socket?.readyState === WebSocket.OPEN) socket.close(1000, "Rio session ended");
  }

  async alarm() {
    const s = this.session;
    if (!s || !voiceIsOpen(s.status)) return;
    await this.ctx.storage.setAlarm(Date.now() + 2_000);
    const now = Date.now();
    if (s.status === "closing") {
      if (now - s.closingAt! >= voiceLimits.closeMs) {
        s.error ??=
          "The provider did not confirm final voice usage. Check Azure usage before repeating an uncertain call.";
        await this.finish("failed", s.reason || "close_unconfirmed", false);
      } else if (!this.sideband && s.azureId) {
        try {
          await this.attach();
          this.send({ type: "session.close" });
        } catch {
          /* The next alarm retries closure within the fixed deadline. */
        }
      }
    } else if (s.status === "starting") {
      if (!this.creation || now - s.startedAt > 45_000) await this.close("startup_interrupted");
    } else if (!this.sideband) await this.close("coordinator_restarted");
    else if (now >= s.endsAt) await this.close("duration_limit");
    else if (
      now - s.lastSeenAt > voiceLimits.disconnectMs ||
      (!s.connected && now - s.startedAt > 45_000)
    )
      await this.close("client_disconnected");
    else if (now - s.lastInputAt > voiceLimits.idleMs) await this.close("idle_limit");
    else await this.drive();
  }
}
