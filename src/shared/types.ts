export type InsertMode = 'corrected-english' | 'vietnamese-translation';
export type InsertionStrategy = 'clipboard-paste' | 'powershell';
/**
 * Which engine corrects/translates the transcript:
 * - 'claude-code': spawns the locally-installed Claude Code CLI (`claude -p`) —
 *   uses the user's existing Claude subscription, no API key needed.
 * - 'anthropic-api': direct Claude API call, requires an Anthropic API key.
 * - 'openai-compatible': any user-configured OpenAI-compatible endpoint
 *   (Groq, OpenRouter, DeepSeek, local Ollama, ...) — base URL + key + model.
 */
export type CorrectionProvider = 'claude-code' | 'anthropic-api' | 'openai-compatible';

export interface AppSettings {
  hotkey: string; // Electron accelerator, e.g. "Control+Alt+Space"
  insertMode: InsertMode;
  ttsEnabled: boolean;
  autoLaunch: boolean;
  ttsVoice: string; // Deepgram Aura-2 voice id
  insertionStrategy: InsertionStrategy;
  correctionProvider: CorrectionProvider;
  /** Model alias passed to `claude -p --model` ('haiku' | 'sonnet' | 'default' = user's CLI default) */
  claudeCodeModel: string;
  /** OpenAI-compatible endpoint, e.g. https://api.groq.com/openai/v1 */
  openaiBaseUrl: string;
  /** Model name at that endpoint, e.g. llama-3.3-70b-versatile */
  openaiModel: string;
  /** How long the correction toast stays visible */
  toastDurationMs: number;
  micDeviceId?: string;
}

/** Settings shape exposed to renderers — API keys never cross IPC in plaintext. */
export interface PublicSettings extends AppSettings {
  hasDeepgramKey: boolean;
  hasAnthropicKey: boolean;
  hasOpenaiKey: boolean;
}

/** Renderer -> main settings update; raw keys are encrypted on write and never read back. */
export interface SettingsUpdate extends Partial<AppSettings> {
  deepgramKey?: string;
  anthropicKey?: string;
  openaiKey?: string;
}

export type SessionStateName =
  | 'idle'
  | 'connecting'
  | 'recording'
  | 'finalizing'
  | 'correcting'
  | 'inserting'
  | 'speaking'
  | 'error';

export interface SessionStatePayload {
  state: SessionStateName;
  message?: string;
}

export type ErrorCategory =
  | 'grammar'
  | 'tense'
  | 'article'
  | 'preposition'
  | 'word-choice'
  | 'word-order'
  | 'naturalness'
  | 'spelling';

export interface GrammarError {
  original: string;
  corrected: string;
  explanation_vi: string;
  category: ErrorCategory;
}

/** Structured output returned by Claude (matches CORRECTION_SCHEMA). */
export interface CorrectionResult {
  corrected_english: string;
  errors: GrammarError[];
  vietnamese_translation: string;
}

export interface ResultToast {
  correctedEnglish: string;
  errors: GrammarError[];
  inserted: InsertMode;
  /** true when paste failed and the result was only copied to the clipboard */
  insertFailed?: boolean;
  /** display time before auto-hide (from settings) */
  durationMs: number;
}

export interface SttInterim {
  transcript: string;
  isFinal: boolean;
}

export interface KeyValidationResult {
  deepgram: boolean;
  anthropic: boolean;
  claudeCode: boolean;
  openai: boolean;
  errors: string[];
}

/** kind of key being validated as-typed (see KeyField) — never persisted, never echoed back. */
export type KeyKind = 'deepgram' | 'anthropic';

export interface KeyValueValidationRequest {
  kind: KeyKind;
  value: string;
}

export interface KeyValueValidationResult {
  ok: boolean;
  reason?: string;
}

export interface AppInfo {
  version: string;
}

/** Which physical path triggered the hotkey — see src/main/hotkeys.ts. */
export type HotkeyFireVia = 'accelerator' | 'double-ctrl';

/** Sent main -> wizard while hotkey test mode is on (see IPC.HotkeyFired). */
export interface HotkeyFiredPayload {
  via: HotkeyFireVia;
}

export interface LogEntry {
  ts: string;
  raw_transcript: string;
  corrected_english: string;
  errors: GrammarError[];
  vietnamese_translation: string;
  insert_mode: InsertMode;
  latency_ms: { stt: number; claude: number; total: number };
}

// ---------------------------------------------------------------------------
// contextBridge API surfaces
// ---------------------------------------------------------------------------

export interface OverlayApi {
  ready(): void;
  sendAudioChunk(chunk: ArrayBuffer): void;
  /** Mouse is over the toast — pause/resume the auto-hide timers in main. */
  toastHover(hovering: boolean): void;
  /** User clicked the toast close button. */
  toastDismiss(): void;
  /** TTS playback finished — natural end, playback error, or after a TtsStop-triggered stop. */
  ttsEnded(): void;
  /** Mic capture failed to start/continue in the renderer; message is user-facing Vietnamese. */
  micError(message: string): void;
  /** User clicked "Mở Cài đặt" on the error card. */
  openSettings(): void;
  onSessionState(cb: (s: SessionStatePayload) => void): () => void;
  onInterim(cb: (i: SttInterim) => void): () => void;
  onToast(cb: (t: ResultToast) => void): () => void;
  onTtsPlay(cb: (wav: ArrayBuffer) => void): () => void;
  /** Stop any in-flight TTS playback (Esc / watchdog). */
  onTtsStop(cb: () => void): () => void;
  onMicStart(cb: () => void): () => void;
  onMicStop(cb: () => void): () => void;
}

export interface SettingsApi {
  getSettings(): Promise<PublicSettings>;
  setSettings(update: SettingsUpdate): Promise<void>;
  validateKeys(): Promise<KeyValidationResult>;
  /** Validate a key value as the user types it — never persisted, never echoed back. */
  validateKeyValue(req: KeyValueValidationRequest): Promise<KeyValueValidationResult>;
  applyHotkey(accelerator: string): Promise<{ ok: boolean; reason?: string }>;
  openLogFolder(): Promise<void>;
  getAppInfo(): Promise<AppInfo>;
  /** Synthesize a short sample with the given voice id; returns a WAV ArrayBuffer. */
  ttsPreview(req: { voice: string }): Promise<ArrayBuffer>;
  /** Wizard step 4 only: while on, hotkey fires route to the wizard instead of the session. */
  hotkeyTestMode(on: boolean): Promise<void>;
  /** Wizard step 4 only: fires while hotkeyTestMode(true) is active. */
  onHotkeyFired(cb: (payload: HotkeyFiredPayload) => void): () => void;
  /** Wizard step 5 "Hoàn tất": marks onboarding done, shows the tray balloon, closes the wizard. */
  wizardComplete(): Promise<void>;
}
