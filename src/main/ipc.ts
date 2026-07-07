import { app, ipcMain } from 'electron';
import { IPC } from '../shared/ipc-channels';
import type { KeyValueValidationRequest, SettingsUpdate } from '../shared/types';
import { AURA2_VOICE_IDS } from '../shared/voices';
import { applyAutoLaunch } from './auto-launch';
import { applyHotkey } from './hotkeys';
import { openLogFolder } from './learning-log';
import { voiceSession } from './session';
import { applySettingsUpdate, getDeepgramKey, getPublicSettings, setOnboardingCompleted } from './settings';
import * as sttWarm from './stt-warm';
import { showReadyBalloon } from './tray';
import { synthesize } from './tts-deepgram';
import { validateKeys, validateKeyValue } from './validate-keys';
import { closeWizard, showSettings } from './windows';

const TTS_PREVIEW_TEXT = 'Hello! This is how I sound when reading your corrected sentences.';

// Wizard step 4 ("thử phím tắt"): while ON, every hotkey fire is routed to the wizard
// window (see src/main/index.ts's onToggle) instead of toggling the voice session.
// Cleared from three places so it can never leak ON after the wizard closes — the
// wizard renderer's own unmount (StepHotkey), the WizardComplete handler below, and
// windows.ts's wizard-window 'closed' listener (covers the window being torn down
// without the renderer getting a chance to run its own cleanup).
let hotkeyTestMode = false;

export function isHotkeyTestMode(): boolean {
  return hotkeyTestMode;
}

export function setHotkeyTestMode(on: boolean): void {
  hotkeyTestMode = on;
}

/**
 * Every ipcMain registration lives here so the IPC surface is auditable in one place.
 */
export function registerIpcHandlers(): void {
  // --- overlay ---------------------------------------------------------
  ipcMain.on(IPC.OverlayReady, () => {
    // Overlay renderer booted — nothing to do yet.
  });

  ipcMain.on(IPC.AudioChunk, (_event, chunk: ArrayBuffer) => {
    voiceSession.onAudioChunk(chunk);
  });

  ipcMain.on(IPC.ToastHover, (_event, hovering: boolean) => {
    voiceSession.onToastHover(hovering);
  });

  ipcMain.on(IPC.ToastDismiss, () => {
    voiceSession.onToastDismiss();
  });

  ipcMain.on(IPC.TtsEnded, () => {
    voiceSession.onTtsEnded();
  });

  ipcMain.on(IPC.MicError, (_event, message: string) => {
    voiceSession.onMicError(message);
  });

  ipcMain.on(IPC.OpenSettings, () => {
    showSettings();
  });

  // --- settings --------------------------------------------------------
  ipcMain.handle(IPC.SettingsGet, () => getPublicSettings());

  ipcMain.handle(IPC.SettingsSet, (_event, update: SettingsUpdate) => {
    applySettingsUpdate(update);
    if (update.autoLaunch !== undefined) applyAutoLaunch(update.autoLaunch);
    if (update.deepgramKey) {
      // New key saved — any warm/dialing socket was authorized under the OLD key.
      sttWarm.invalidate();
      sttWarm.warmUp();
    }
  });

  ipcMain.handle(IPC.KeysValidate, () => validateKeys());

  ipcMain.handle(IPC.ValidateKeyValue, (_event, req: KeyValueValidationRequest) =>
    validateKeyValue(req),
  );

  ipcMain.handle(IPC.HotkeyApply, (_event, accelerator: string) => {
    const result = applyHotkey(accelerator);
    if (result.ok) applySettingsUpdate({ hotkey: accelerator });
    return result;
  });

  ipcMain.handle(IPC.LogOpenFolder, () => openLogFolder());

  ipcMain.handle(IPC.AppGetInfo, () => ({ version: app.getVersion() }));

  ipcMain.handle(IPC.TtsPreview, async (_event, req: { voice: string }) => {
    const key = getDeepgramKey();
    if (!key) throw new Error('Chưa có Deepgram key');
    if (!AURA2_VOICE_IDS.has(req.voice)) throw new Error('Giọng đọc không hợp lệ');
    const wav = await synthesize(key, TTS_PREVIEW_TEXT, req.voice);
    return wav.buffer.slice(wav.byteOffset, wav.byteOffset + wav.byteLength);
  });

  // --- wizard ------------------------------------------------------------
  ipcMain.handle(IPC.HotkeyTestMode, (_event, on: boolean) => {
    setHotkeyTestMode(on);
  });

  ipcMain.handle(IPC.WizardComplete, () => {
    setHotkeyTestMode(false); // defensive — see windows.ts's 'closed' handler for the main guard
    setOnboardingCompleted();
    showReadyBalloon();
    closeWizard();
  });
}
