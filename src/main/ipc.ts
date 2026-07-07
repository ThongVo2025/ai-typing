import { app, ipcMain } from 'electron';
import { IPC } from '../shared/ipc-channels';
import type { KeyValueValidationRequest, SettingsUpdate } from '../shared/types';
import { AURA2_VOICE_IDS } from '../shared/voices';
import { applyAutoLaunch } from './auto-launch';
import { applyHotkey } from './hotkeys';
import { openLogFolder } from './learning-log';
import { voiceSession } from './session';
import { applySettingsUpdate, getDeepgramKey, getPublicSettings } from './settings';
import * as sttWarm from './stt-warm';
import { synthesize } from './tts-deepgram';
import { validateKeys, validateKeyValue } from './validate-keys';
import { showSettings } from './windows';

const TTS_PREVIEW_TEXT = 'Hello! This is how I sound when reading your corrected sentences.';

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
}
