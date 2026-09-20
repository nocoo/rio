export const liveVoices = ['marin', 'cedar', 'quartz', 'ripple', 'vesper', 'willow', 'stone', 'gleam', 'meridian', 'bossa', 'tempo', 'beacon', 'delta', 'cinder'] as const;
export type LiveVoice = typeof liveVoices[number];

export interface VoiceSettings {
  endpoint: string;
  deployment: string;
  voice: LiveVoice;
  hasKey: boolean;
  updatedAt: string;
}

export interface VoiceSettingsInput {
  endpoint: string;
  deployment: string;
  voice: LiveVoice;
  apiKey: string;
}

export interface VoiceFragment {
  role: 'user' | 'assistant';
  text: string;
  startMs: number;
  endMs: number;
}

export type VoiceStatus = 'starting' | 'active' | 'closing' | 'closed' | 'failed';

export interface VoiceSession {
  id: string;
  conversationId: string;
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

export const voiceLimits = { durationMs: 10 * 60_000, idleMs: 2 * 60_000, disconnectMs: 25_000, closeMs: 15_000 };
export const voiceIsOpen = (status: VoiceStatus) => ['starting', 'active', 'closing'].includes(status);

export function voiceTurns(fragments: VoiceFragment[]): VoiceFragment[] {
  const turns: VoiceFragment[] = [];
  const current: Partial<Record<VoiceFragment['role'], VoiceFragment>> = {};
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

export function keepVoiceFragment(fragments: VoiceFragment[], fragment: VoiceFragment): VoiceFragment[] {
  if (fragments.some(saved => saved.role === fragment.role && saved.startMs === fragment.startMs && saved.endMs === fragment.endMs && saved.text === fragment.text)) return fragments;
  return [...fragments, fragment].sort((a, b) => a.startMs - b.startMs).slice(-800);
}
import type { Run } from './types';
