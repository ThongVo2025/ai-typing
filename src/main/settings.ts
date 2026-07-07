import { safeStorage } from 'electron';
import Store from 'electron-store';
import type { AppSettings, PublicSettings, SettingsUpdate } from '../shared/types';

interface StoreSchema extends AppSettings {
  /** safeStorage-encrypted, base64 — never stored or sent in plaintext */
  deepgramKeyEnc?: string;
  anthropicKeyEnc?: string;
  openaiKeyEnc?: string;
  /** First-run wizard gate — see isOnboardingCompleted/migrateOnboardingFlag below. */
  onboardingCompleted?: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  hotkey: 'Control+Alt+Space',
  insertMode: 'corrected-english',
  ttsEnabled: true,
  autoLaunch: true,
  ttsVoice: 'aura-2-odysseus-en',
  insertionStrategy: 'clipboard-paste',
  correctionProvider: 'claude-code',
  claudeCodeModel: 'haiku',
  openaiBaseUrl: '',
  openaiModel: '',
  toastDurationMs: 12_000,
};

const store = new Store<StoreSchema>({ defaults: { ...DEFAULT_SETTINGS } });

// One-time migration: the default TTS voice changed thalia → odysseus. Stores
// that still carry the OLD default were never a deliberate user choice (the
// settings UI has no voice picker yet), so move them to the new default.
if (store.get('ttsVoice') === 'aura-2-thalia-en') {
  store.set('ttsVoice', DEFAULT_SETTINGS.ttsVoice);
}

function encrypt(plain: string): string {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('safeStorage encryption is not available on this system');
  }
  return safeStorage.encryptString(plain).toString('base64');
}

function decrypt(enc: string | undefined): string | undefined {
  if (!enc) return undefined;
  try {
    return safeStorage.decryptString(Buffer.from(enc, 'base64'));
  } catch {
    return undefined;
  }
}

export function getAppSettings(): AppSettings {
  return {
    hotkey: store.get('hotkey'),
    insertMode: store.get('insertMode'),
    ttsEnabled: store.get('ttsEnabled'),
    autoLaunch: store.get('autoLaunch', true),
    ttsVoice: store.get('ttsVoice'),
    insertionStrategy: store.get('insertionStrategy'),
    correctionProvider: store.get('correctionProvider', 'claude-code'),
    claudeCodeModel: store.get('claudeCodeModel', 'haiku'),
    openaiBaseUrl: store.get('openaiBaseUrl', ''),
    openaiModel: store.get('openaiModel', ''),
    toastDurationMs: store.get('toastDurationMs', 12_000),
    micDeviceId: store.get('micDeviceId'),
  };
}

export function getPublicSettings(): PublicSettings {
  return {
    ...getAppSettings(),
    hasDeepgramKey: Boolean(store.get('deepgramKeyEnc')),
    hasAnthropicKey: Boolean(store.get('anthropicKeyEnc')),
    hasOpenaiKey: Boolean(store.get('openaiKeyEnc')),
  };
}

export function applySettingsUpdate(update: SettingsUpdate): void {
  const { deepgramKey, anthropicKey, openaiKey, ...rest } = update;
  for (const [key, value] of Object.entries(rest)) {
    if (value !== undefined) store.set(key as keyof AppSettings, value);
  }
  if (deepgramKey) store.set('deepgramKeyEnc', encrypt(deepgramKey));
  if (anthropicKey) store.set('anthropicKeyEnc', encrypt(anthropicKey));
  if (openaiKey) store.set('openaiKeyEnc', encrypt(openaiKey));
}

export function getDeepgramKey(): string | undefined {
  return decrypt(store.get('deepgramKeyEnc'));
}

export function getAnthropicKey(): string | undefined {
  return decrypt(store.get('anthropicKeyEnc'));
}

export function getOpenaiKey(): string | undefined {
  return decrypt(store.get('openaiKeyEnc'));
}

export function isOnboardingCompleted(): boolean {
  return Boolean(store.get('onboardingCompleted'));
}

export function setOnboardingCompleted(): void {
  store.set('onboardingCompleted', true);
}

/**
 * Existing users (already have a Deepgram key from before this wizard existed)
 * must never see the wizard — only run once, only when the flag has never been
 * set at all (a fresh install has neither the flag nor a key, and correctly
 * falls through to showing the wizard).
 */
export function migrateOnboardingFlag(): void {
  if (!store.has('onboardingCompleted') && store.get('deepgramKeyEnc')) {
    store.set('onboardingCompleted', true);
  }
}
