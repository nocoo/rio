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
