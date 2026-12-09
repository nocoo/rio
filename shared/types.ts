import type { LiveVoice } from "./voice";

export type ApprovalMode = "ask" | "auto";

export interface Gateway {
  id: string;
  name: string;
  machine: string;
  profile: string;
  url: string;
  verifiedAt: string | null;
  status: "connected" | "unverified" | "unavailable";
  voice: LiveVoice;
  prompt: string;
  approvalMode: ApprovalMode;
}

export interface GatewayInput {
  name: string;
  machine: string;
  profile: string;
  url: string;
  accessClientId: string;
  accessClientSecret: string;
  apiKey: string;
  voice: LiveVoice;
  prompt: string;
  approvalMode: ApprovalMode;
}

export interface Conversation {
  id: string;
  gatewayId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  activeRunId: string | null;
}

export interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
}

export type RunStatus =
  | "queued"
  | "running"
  | "waiting_for_approval"
  | "stopping"
  | "completed"
  | "failed"
  | "cancelled"
  | "interrupted";

export interface Run {
  id: string;
  conversationId: string;
  status: RunStatus;
  approvalMode: ApprovalMode;
  output?: string;
  error?: string;
  replayed?: boolean;
  approval?: RunEvent;
}

export interface RunEvent {
  event: string;
  run_id: string;
  delta?: string;
  text?: string;
  content?: string;
  message?: string;
  tool_name?: string;
  tool?: string;
  name?: string;
  request_id?: string;
  command?: string;
  description?: string;
  choices?: string[];
  status?: string;
  [key: string]: unknown;
}

export interface Diagnostic {
  status: "connected" | "unavailable";
  checkedAt: string;
  latencyMs: number;
  capabilities: string[];
  message: string;
}

export interface ApiErrorBody {
  error: { code: string; message: string; requestId: string };
}
