/**
 * Curated Deepgram Aura-2 voices offered in Settings. Shared between the
 * renderer (VoicePicker's <select>) and main (tts:preview's allowlist) so the
 * two never drift apart — odysseus is first in the list and the app default
 * (see DEFAULT_SETTINGS.ttsVoice in main/settings.ts).
 */
export interface Aura2Voice {
  id: string;
  label: string;
}

export const AURA2_VOICES: Aura2Voice[] = [
  { id: 'aura-2-odysseus-en', label: 'Odysseus — nam, tự nhiên (mặc định)' },
  { id: 'aura-2-orion-en', label: 'Orion — nam, trầm' },
  { id: 'aura-2-arcas-en', label: 'Arcas — nam, ấm' },
  { id: 'aura-2-thalia-en', label: 'Thalia — nữ, tự nhiên' },
  { id: 'aura-2-asteria-en', label: 'Asteria — nữ, rõ ràng' },
  { id: 'aura-2-luna-en', label: 'Luna — nữ, trẻ' },
];

/** Allowlist for the tts:preview IPC handler — never synthesize an arbitrary voice id. */
export const AURA2_VOICE_IDS: ReadonlySet<string> = new Set(AURA2_VOICES.map((v) => v.id));
