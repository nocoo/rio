import { z } from "zod";

import type { RunEvent } from "../shared/types";
import { AppError } from "./errors";
import { hermesJson } from "./hermes";
import type { GatewayRow, RunRow } from "./models";

interface Receipt {
  choice: "once" | "deny";
  state: "pending" | "confirmed" | "uncertain";
  attempted_at: number;
}
const pendingMs = 30_000;

function receipt(env: Env, run: RunRow, requestId: string) {
  return env.DB.prepare(
    "SELECT choice, state, attempted_at FROM run_approvals WHERE run_id = ? AND request_id = ?",
  )
    .bind(run.id, requestId)
    .first<Receipt>();
}

export async function answerApproval(
  env: Env,
  gateway: GatewayRow,
  run: RunRow,
  input: { requestId: string; choice: "once" | "deny" },
  automatic = false,
): Promise<boolean> {
  if (automatic && run.approval_mode !== "auto") return false;
  const now = Date.now();
  let claim = await env.DB.prepare(
    "INSERT OR IGNORE INTO run_approvals (run_id, request_id, choice, state, attempted_at) VALUES (?, ?, ?, 'pending', ?)",
  )
    .bind(run.id, input.requestId, input.choice, now)
    .run();
  if (!claim.meta.changes) {
    const saved = (await receipt(env, run, input.requestId))!;
    if (saved.state === "confirmed") {
      if (saved.choice !== input.choice)
        throw new AppError(
          409,
          "APPROVAL_DECIDED",
          "This permission request has already been answered.",
        );
      return true;
    }
    if (saved.state === "pending" && now - saved.attempted_at < pendingMs) {
      if (automatic) return true;
      throw new AppError(
        409,
        "APPROVAL_PENDING",
        "Your permission response is still being checked. Wait for the task to update.",
      );
    }
    if (automatic) return false;
    claim = await env.DB.prepare(
      "UPDATE run_approvals SET state = 'pending', choice = ?, attempted_at = ? WHERE run_id = ? AND request_id = ? AND state = ? AND attempted_at = ?",
    )
      .bind(input.choice, now, run.id, input.requestId, saved.state, saved.attempted_at)
      .run();
    if (!claim.meta.changes)
      throw new AppError(
        409,
        "APPROVAL_PENDING",
        "Your permission response is still being checked. Wait for the task to update.",
      );
  }
  try {
    if (!automatic) {
      const current = z
        .object({
          status: z.literal("waiting_for_approval"),
          approval: z.object({
            request_id: z.literal(input.requestId),
            choices: z.array(z.string()).optional(),
          }),
        })
        .safeParse(await hermesJson(env, gateway, `/v1/runs/${run.hermes_id}`));
      if (
        !current.success ||
        (current.data.approval.choices && !current.data.approval.choices.includes(input.choice))
      ) {
        throw new AppError(
          409,
          "APPROVAL_CHANGED",
          "That permission request is no longer pending. Refresh the task before deciding.",
        );
      }
    }
    const response = await hermesJson(env, gateway, `/v1/runs/${run.hermes_id}/approval`, {
      method: "POST",
      body: { request_id: input.requestId, choice: input.choice },
    });
    if (response.resolved !== 1 || response.request_id !== input.requestId)
      throw new AppError(
        502,
        "APPROVAL_UNCONFIRMED",
        "The gateway did not confirm this permission response. Check task progress before deciding again.",
      );
    await env.DB.prepare(
      "UPDATE run_approvals SET state = 'confirmed' WHERE run_id = ? AND request_id = ? AND attempted_at = ?",
    )
      .bind(run.id, input.requestId, now)
      .run();
    return true;
  } catch (error) {
    await env.DB.prepare(
      "UPDATE run_approvals SET state = 'uncertain' WHERE run_id = ? AND request_id = ? AND attempted_at = ?",
    )
      .bind(run.id, input.requestId, now)
      .run();
    throw error;
  }
}

export async function handleApproval(
  env: Env,
  gateway: GatewayRow,
  run: RunRow,
  approval: RunEvent,
) {
  if (!approval.request_id) return false;
  const saved = await receipt(env, run, approval.request_id);
  if (
    saved?.state === "confirmed" ||
    (saved?.state === "pending" && Date.now() - saved.attempted_at < pendingMs)
  )
    return true;
  if (
    saved ||
    run.approval_mode !== "auto" ||
    (approval.choices && !approval.choices.includes("once"))
  )
    return false;
  return answerApproval(
    env,
    gateway,
    run,
    { requestId: approval.request_id, choice: "once" },
    true,
  );
}
