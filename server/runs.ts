import { z } from 'zod';
import type { RunEvent } from '../shared/types';
import { AppError } from './errors';
import { hermesJson } from './hermes';
import { terminalStatuses, type ConversationRow, type GatewayRow, type RunRow } from './models';

const admissionSchema = z.object({ run_id: z.string().regex(/^run_[a-f0-9]+$/), replayed: z.boolean().optional() });
const statusSchema = z.object({
  status: z.enum(['queued', 'running', 'waiting_for_approval', 'stopping', 'completed', 'failed', 'cancelled', 'interrupted']),
  output: z.string().optional(),
  error: z.string().optional(),
  approval: z.object({ event: z.string(), run_id: z.string(), request_id: z.string() }).passthrough().optional(),
});

export async function admitRun(env: Env, gateway: GatewayRow, conversation: ConversationRow, run: RunRow): Promise<RunRow> {
  if (run.hermes_id) return run;
  if (!run.pending_input || Date.now() - Date.parse(run.created_at) > 23 * 60 * 60 * 1000) {
    throw new AppError(409, 'ADMISSION_EXPIRED', 'This unconfirmed task is too old to retry safely. Check its history before starting a new conversation.');
  }
  const response = admissionSchema.parse(await hermesJson(env, gateway, '/v1/runs', {
    method: 'POST', body: { input: run.pending_input, session_id: conversation.session_id }, idempotencyKey: `rio:${run.id}`,
  }));
  await env.DB.batch([
    env.DB.prepare('UPDATE runs SET hermes_id = ?, pending_input = NULL WHERE id = ? AND owner_id = ?').bind(response.run_id, run.id, run.owner_id),
    env.DB.prepare('UPDATE conversations SET updated_at = ? WHERE id = ? AND owner_id = ?').bind(new Date().toISOString(), conversation.id, run.owner_id),
  ]);
  return { ...run, hermes_id: response.run_id, pending_input: null };
}

export async function syncRun(env: Env, gateway: GatewayRow, conversation: ConversationRow, run: RunRow): Promise<RunRow & { approval?: RunEvent }> {
  if (terminalStatuses.includes(run.status)) return run;
  run = await admitRun(env, gateway, conversation, run);
  const result = statusSchema.parse(await hermesJson(env, gateway, `/v1/runs/${run.hermes_id}`));
  await env.DB.prepare('UPDATE runs SET status = ?, output = ?, error = ? WHERE id = ? AND owner_id = ?')
    .bind(result.status, result.output ?? null, result.error ?? null, run.id, run.owner_id).run();
  return { ...run, status: result.status, output: result.output ?? null, error: result.error ?? null, approval: result.approval };
}
