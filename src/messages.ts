import type { Message } from "../shared/types";

export interface MessageEcho extends Message {
  afterId: string | null;
}

export function reconcileMessages(
  history: Message[],
  echoes: MessageEcho[],
  confirmed: Map<string, string>,
) {
  const messages = [...history];
  const pending: MessageEcho[] = [];
  for (const echo of echoes) {
    const afterId = echo.afterId === null ? null : (confirmed.get(echo.afterId) ?? echo.afterId);
    const anchor = afterId === null ? -1 : messages.findIndex((message) => message.id === afterId);
    const match =
      afterId === null || anchor >= 0
        ? messages.find(
            (message, index) =>
              index > anchor &&
              message.role === "user" &&
              message.content.trim() === echo.content.trim(),
          )
        : undefined;
    if (match) confirmed.set(echo.id, match.id);
    else {
      messages.splice(afterId !== null && anchor < 0 ? messages.length : anchor + 1, 0, echo);
      pending.push({ ...echo, afterId });
    }
  }
  return { messages, pending };
}
