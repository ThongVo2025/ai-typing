import { contextBridge, ipcRenderer } from 'electron';
import { IPC } from '../shared/ipc-channels';
import type { KeyValueValidationRequest, SettingsApi, SettingsUpdate } from '../shared/types';

const api: SettingsApi = {
  getSettings: () => ipcRenderer.invoke(IPC.SettingsGet),
  setSettings: (update: SettingsUpdate) => ipcRenderer.invoke(IPC.SettingsSet, update),
  validateKeys: () => ipcRenderer.invoke(IPC.KeysValidate),
  validateKeyValue: (req: KeyValueValidationRequest) =>
    ipcRenderer.invoke(IPC.ValidateKeyValue, req),
  applyHotkey: (accelerator: string) => ipcRenderer.invoke(IPC.HotkeyApply, accelerator),
  openLogFolder: () => ipcRenderer.invoke(IPC.LogOpenFolder),
  getAppInfo: () => ipcRenderer.invoke(IPC.AppGetInfo),
  ttsPreview: (req: { voice: string }) => ipcRenderer.invoke(IPC.TtsPreview, req),
};

contextBridge.exposeInMainWorld('settingsApi', api);
