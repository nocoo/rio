import { z } from "zod";

import type { Message } from "../shared/types";
import { fingerprint } from "./crypto";
import { hermesJson } from "./hermes";
import type { ConversationRow, GatewayRow } from "./models";

export async function conversationMessages(
  env: Env,
  gateway: GatewayRow,
  conversation: ConversationRow,
): Promise<Message[]> {
  const data = await hermesJson(
    env,
    gateway,
    `/api/sessions/${encodeURIComponent(conversation.session_id)}/messages?limit=200&order=latest`,
  );
  const rows = z
    .array(
      z.object({
        id: z.union([z.string(), z.number()]).optional(),
        role: z.string(),
        content: z.unknown(),
      }),
    )
    .parse(data.data);
  const { results } = await env.DB.prepare(
    "SELECT input_hash, display_input FROM runs WHERE conversation_id = ? AND owner_id = ? AND display_input IS NOT NULL ORDER BY created_at DESC LIMIT 200",
  )
    .bind(conversation.id, conversation.owner_id)
    .all<{ input_hash: string; display_input: string }>();
  const displayed = new Map(results.map((row) => [row.input_hash, row.display_input]));
  const messages: Message[] = [];
  for (const [index, row] of rows.entries()) {
    if (row.role !== "user" && row.role !== "assistant") continue;
    let content =
      typeof row.content === "string"
        ? row.content
        : Array.isArray(row.content)
          ? row.content
              .flatMap((part) => {
                const parsed = z
                  .object({ type: z.literal("text"), text: z.string() })
                  .safeParse(part);
                return parsed.success ? [parsed.data.text] : [];
              })
              .join("\n")
          : "";
    if (row.role === "user" && displayed.size && content)
      content = displayed.get(await fingerprint(content)) ?? content;
    if (content)
      messages.push({
        id: String(row.id ?? `${conversation.id}:${index}`),
        role: row.role,
        content,
      });
  }
  return messages;
}
