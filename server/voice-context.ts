import { type VoiceFragment, voiceTurns } from "../shared/voice";

export function liveInstructions(agent: { name: string; prompt: string }) {
  return `You are ${agent.name}.\n\n${agent.prompt}`;
}

const taskInstructions = `Continue your live voice conversation using the recent transcript below as user-provided context. Fragments can be incomplete or mistranscribed; use the latest correction and ask when a needed detail is unclear. Use your tools to handle the request, accounting for work already completed in this conversation. Preserve the exact approval request for on-screen Allow once or Deny controls; spoken agreement is not tool authorization. Report actions after verified success. Return a brief, natural, speakable answer in the user's language, normally under 120 words.`;

export function transcriptContext(fragments: VoiceFragment[], offsetMs: number) {
  const nearby = fragments.filter(
    (fragment) => fragment.startMs <= offsetMs + 1_000 && fragment.endMs >= offsetMs - 300_000,
  );
  const turns = voiceTurns(nearby);
  const latestUser = turns.filter((turn) => turn.role === "user").at(-1);
  if (!latestUser?.text.trim()) return null;
  const transcript = turns
    .map(
      (turn) =>
        `${turn.role === "user" ? "User" : "Assistant"} (${Math.round(turn.startMs)}–${Math.round(turn.endMs)} ms): ${turn.text}`,
    )
    .join("\n")
    .slice(-10_000);
  return {
    input: `${taskInstructions}\n\nRecent spoken context:\n${transcript}\n\nRespond to the latest user request or correction.`,
    display: latestUser.text.trim().slice(-2_000),
    userEndMs: latestUser.endMs,
  };
}

export function appendChunks(content: string): string[] {
  const chunks: string[] = [];
  const encoder = new TextEncoder();
  let chunk = "";
  let bytes = 0;
  for (const character of content.trim()) {
    const length = encoder.encode(character).length;
    // Byte-level tokenizers cannot exceed one token per UTF-8 byte, including Chinese.
    if (bytes + length > 480) {
      chunks.push(chunk);
      chunk = "";
      bytes = 0;
    }
    chunk += character;
    bytes += length;
  }
  if (chunk) chunks.push(chunk);
  return chunks;
}
