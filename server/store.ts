import { AppError } from "./errors";
import { type ConversationRow, conversationSelect, type GatewayRow, type RunRow } from "./models";

export async function ownedGateway(env: Env, owner: string, id: string): Promise<GatewayRow> {
  const row = await env.DB.prepare("SELECT * FROM gateways WHERE id = ? AND owner_id = ?")
    .bind(id, owner)
    .first<GatewayRow>();
  if (!row)
    throw new AppError(404, "AGENT_NOT_FOUND", "This agent is not available to your account.");
  return row;
}

export async function ownedConversation(
  env: Env,
  owner: string,
  id: string,
): Promise<ConversationRow> {
  const row = await env.DB.prepare(`${conversationSelect} WHERE c.id = ? AND c.owner_id = ?`)
    .bind(id, owner)
    .first<ConversationRow>();
  if (!row)
    throw new AppError(
      404,
      "CONVERSATION_NOT_FOUND",
      "This conversation is not available to your account.",
    );
  return row;
}

export async function ownedRun(env: Env, owner: string, id: string): Promise<RunRow> {
  const row = await env.DB.prepare("SELECT * FROM runs WHERE id = ? AND owner_id = ?")
    .bind(id, owner)
    .first<RunRow>();
  if (!row)
    throw new AppError(404, "TASK_NOT_FOUND", "This task is not available to your account.");
  return row;
}
