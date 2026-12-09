export const liveVoices = [
  "marin",
  "cedar",
  "quartz",
  "ripple",
  "vesper",
  "willow",
  "stone",
  "gleam",
  "meridian",
  "bossa",
  "tempo",
  "beacon",
  "delta",
  "cinder",
] as const;
export type LiveVoice = (typeof liveVoices)[number];

export const defaultAgentPrompt = `Speak warmly, calmly, and naturally. Start in Mandarin Chinese, then follow the user's language. Address the user as 哥 when speaking Chinese. Keep ordinary replies brief and conversational.

Backchannel policy: Use brief, natural acknowledgments and leave room for the user to speak.
Interruption policy: Yield when interrupted, listen, and adapt to the latest correction.

Delegation policy:
Your tools can reason, search, read files, and execute configured actions. Use them when a request needs careful reasoning, factual verification, file access, an action, or a correction to work in progress. Handle greetings, ordinary conversation, clarifications, and repeating verified results directly.
Before starting work, briefly say what you will do, such as "Let me check that." Speak in the first person: these are your own abilities. Keep the user company while waiting, acknowledge interruptions, and share meaningful progress without repeatedly asking them to wait.
Report results after verification and describe uncertainty clearly. Ask for clarification when a necessary detail is missing. Keep spoken answers focused on useful conclusions and meaningful progress.
When an action needs permission, ask the user to use Allow once or Deny on screen. Tool authorization requires that exact on-screen decision. Yield to speech interruptions while ongoing work continues. Use Stop task to request cancellation, and End call to close the voice connection.`;

export interface VoiceSettings {
  endpoint: string;
  deployment: string;
  hasKey: boolean;
  updatedAt: string;
}

export interface VoiceSettingsInput {
  endpoint: string;
  deployment: string;
  apiKey: string;
}

export interface VoiceFragment {
  role: "user" | "assistant";
  text: string;
  startMs: number;
  endMs: number;
}

export type VoiceStatus = "starting" | "active" | "closing" | "closed" | "failed";

export interface VoiceSession {
  id: string;
  conversationId: string;
  gatewayId: string;
  agentName: string;
  voice: LiveVoice;
  status: VoiceStatus;
  startedAt: number;
  endsAt: number;
  reason: string | null;
  usageSeconds: number | null;
  usageFinal: boolean;
  transcript: VoiceFragment[];
  run: Run | null;
  activity: string;
  error: string | null;
}

export const voiceLimits = {
  durationMs: 10 * 60_000,
  idleMs: 2 * 60_000,
  disconnectMs: 25_000,
  closeMs: 15_000,
};
export const voiceIsOpen = (status: VoiceStatus) =>
  ["starting", "active", "closing"].includes(status);

export function voiceTurns(fragments: VoiceFragment[]): VoiceFragment[] {
  const turns: VoiceFragment[] = [];
  const current: Partial<Record<VoiceFragment["role"], VoiceFragment>> = {};
  for (const fragment of [...fragments].sort((a, b) => a.startMs - b.startMs)) {
    const last = current[fragment.role];
    if (last && fragment.startMs - last.endMs < 2_000) {
      last.text += fragment.text;
      last.endMs = Math.max(last.endMs, fragment.endMs);
    } else {
      const turn = { ...fragment };
      turns.push(turn);
      current[fragment.role] = turn;
    }
  }
  return turns;
}

export function keepVoiceFragment(
  fragments: VoiceFragment[],
  fragment: VoiceFragment,
): VoiceFragment[] {
  if (
    fragments.some(
      (saved) =>
        saved.role === fragment.role &&
        saved.startMs === fragment.startMs &&
        saved.endMs === fragment.endMs &&
        saved.text === fragment.text,
    )
  )
    return fragments;
  return [...fragments, fragment].sort((a, b) => a.startMs - b.startMs).slice(-800);
}

import type { Run } from "./types";
