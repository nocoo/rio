import { z } from "zod";
import type { RunEvent } from "../shared/types";
import { handleApproval } from "./approvals";
import { fingerprint } from "./crypto";
import { AppError } from "./errors";
import { hermesJson } from "./hermes";
import { type ConversationRow, type GatewayRow, type RunRow, terminalStatuses } from "./models";
import { ownedRun } from "./store";

const admissionSchema = z.object({
  run_id: z.string().regex(/^run_[a-f0-9]+$/),
  replayed: z.boolean().optional(),
});
const statusSchema = z.object({
  status: z.enum([
    "queued",
    "running",
    "waiting_for_approval",
    "stopping",
    "completed",
    "failed",
    "cancelled",
    "interrupted",
  ]),
  output: z.string().optional(),
  error: z.string().optional(),
  approval: z
    .object({
      event: z.string(),
      run_id: z.string(),
      request_id: z.string(),
      choices: z.array(z.string()).optional(),
    })
    .passthrough()
    .optional(),
});

export async function submitRun(
  env: Env,
  gateway: GatewayRow,
  conversation: ConversationRow,
  input: { input: string; requestId: string; voiceSessionId?: string; displayInput?: string },
) {
  const owner = conversation.owner_id;
  const hash = await fingerprint(input.input);
  const existing = () =>
    env.DB.prepare(
      "SELECT * FROM runs WHERE conversation_id = ? AND request_id = ? AND owner_id = ?",
    )
      .bind(conversation.id, input.requestId, owner)
      .first<RunRow>();
  const replay = async (run: RunRow) => {
    if (
      run.input_hash !== hash ||
      (run.voice_session_id ?? null) !== (input.voiceSessionId ?? null)
    )
      throw new AppError(
        409,
        "IDEMPOTENCY_CONFLICT",
        "This request ID belongs to a different message.",
      );
    return { run: await admitRun(env, gateway, conversation, run), replayed: true };
  };
  const prior = await existing();
  if (prior) return replay(prior);
  if (conversation.active_run_id) {
    const active = await syncRun(
      env,
      gateway,
      conversation,
      await ownedRun(env, owner, conversation.active_run_id),
    );
    if (!terminalStatuses.includes(active.status))
      throw new AppError(
        409,
        "TASK_ALREADY_RUNNING",
        "This conversation has a task in progress. Send a direction or stop it first.",
      );
  }
  const id = crypto.randomUUID();
  try {
    const inserted =
      await env.DB.prepare(`INSERT INTO runs (id, owner_id, conversation_id, request_id, input_hash, pending_input, voice_session_id, display_input, approval_mode, created_at)
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ? IS NOT NULL OR NOT EXISTS
      (SELECT 1 FROM voice_sessions WHERE conversation_id = ? AND status IN ('starting', 'active', 'closing'))`)
        .bind(
          id,
          owner,
          conversation.id,
          input.requestId,
          hash,
          input.input,
          input.voiceSessionId ?? null,
          input.displayInput ?? null,
          gateway.approval_mode,
          new Date().toISOString(),
          input.voiceSessionId ?? null,
          conversation.id,
        )
        .run();
    if (!inserted.meta.changes)
      throw new AppError(
        409,
        "VOICE_ALREADY_RUNNING",
        "A voice call is using this conversation. Finish the call before sending a text message.",
      );
  } catch (error) {
    const duplicate = await existing();
    if (duplicate) return replay(duplicate);
    if (String(error).includes("UNIQUE constraint"))
      throw new AppError(
        409,
        "TASK_ALREADY_RUNNING",
        "This conversation already has a task in progress.",
      );
    throw error;
  }
  return {
    run: await admitRun(env, gateway, conversation, await ownedRun(env, owner, id)),
    replayed: false,
  };
}

export async function admitRun(
  env: Env,
  gateway: GatewayRow,
  conversation: ConversationRow,
  run: RunRow,
): Promise<RunRow> {
  if (run.hermes_id) return run;
  if (!run.pending_input || Date.now() - Date.parse(run.created_at) > 23 * 60 * 60 * 1000) {
    throw new AppError(
      409,
      "ADMISSION_EXPIRED",
      "This unconfirmed task is too old to retry safely. Check its history before starting a new conversation.",
    );
  }
  const response = admissionSchema.parse(
    await hermesJson(env, gateway, "/v1/runs", {
      method: "POST",
      body: { input: run.pending_input, session_id: conversation.session_id },
      idempotencyKey: `rio:${run.id}`,
    }),
  );
  await env.DB.batch([
    env.DB.prepare(
      "UPDATE runs SET hermes_id = ?, pending_input = NULL WHERE id = ? AND owner_id = ?",
    ).bind(response.run_id, run.id, run.owner_id),
    env.DB.prepare("UPDATE conversations SET updated_at = ? WHERE id = ? AND owner_id = ?").bind(
      new Date().toISOString(),
      conversation.id,
      run.owner_id,
    ),
  ]);
  return { ...run, hermes_id: response.run_id, pending_input: null };
}

export async function syncRun(
  env: Env,
  gateway: GatewayRow,
  conversation: ConversationRow,
  run: RunRow,
): Promise<RunRow & { approval?: RunEvent }> {
  if (terminalStatuses.includes(run.status)) return run;
  run = await admitRun(env, gateway, conversation, run);
  const result = statusSchema.parse(await hermesJson(env, gateway, `/v1/runs/${run.hermes_id}`));
  if (
    result.status === "waiting_for_approval" &&
    result.approval &&
    (await handleApproval(env, gateway, run, result.approval))
  ) {
    result.status = "running";
    delete result.approval;
  }
  await env.DB.prepare(
    "UPDATE runs SET status = ?, output = ?, error = ? WHERE id = ? AND owner_id = ?",
  )
    .bind(result.status, result.output ?? null, result.error ?? null, run.id, run.owner_id)
    .run();
  return {
    ...run,
    status: result.status,
    output: result.output ?? null,
    error: result.error ?? null,
    approval: result.approval,
  };
}
