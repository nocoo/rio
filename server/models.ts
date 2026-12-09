import type { Conversation, Gateway, Run, RunStatus } from "../shared/types";

export interface GatewayRow {
  id: string;
  owner_id: string;
  name: string;
  machine: string;
  profile: string;
  url: string;
  credentials: string;
  status: Gateway["status"];
  verified_at: string | null;
  created_at: string;
  voice: Gateway["voice"];
  prompt: string;
  approval_mode: Gateway["approvalMode"];
}

export interface ConversationRow {
  id: string;
  owner_id: string;
  gateway_id: string;
  session_id: string;
  title: string;
  created_at: string;
  updated_at: string;
  active_run_id?: string | null;
}

export interface RunRow {
  id: string;
  owner_id: string;
  conversation_id: string;
  request_id: string;
  input_hash: string;
  pending_input: string | null;
  hermes_id: string | null;
  status: RunStatus;
  events_claimed: number;
  output: string | null;
  error: string | null;
  created_at: string;
  voice_session_id: string | null;
  display_input: string | null;
  approval_mode: Run["approvalMode"];
}

export const activeStatuses = ["queued", "running", "waiting_for_approval", "stopping"];
export const terminalStatuses = ["completed", "failed", "cancelled", "interrupted"];
export const conversationSelect = `SELECT c.*, (SELECT id FROM runs WHERE conversation_id = c.id AND status IN ('queued', 'running', 'waiting_for_approval', 'stopping') LIMIT 1) AS active_run_id FROM conversations c`;

export function gatewayView(row: GatewayRow): Gateway {
  return {
    id: row.id,
    name: row.name,
    machine: row.machine,
    profile: row.profile,
    url: row.url,
    verifiedAt: row.verified_at,
    status: row.status,
    voice: row.voice,
    prompt: row.prompt,
    approvalMode: row.approval_mode,
  };
}

export function conversationView(row: ConversationRow): Conversation {
  return {
    id: row.id,
    gatewayId: row.gateway_id,
    title: row.title,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    activeRunId: row.active_run_id ?? null,
  };
}

export function runView(row: RunRow, replayed?: boolean): Run {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    status: row.status,
    approvalMode: row.approval_mode,
    ...(row.output ? { output: row.output } : {}),
    ...(row.error ? { error: row.error } : {}),
    ...(replayed === undefined ? {} : { replayed }),
  };
}
