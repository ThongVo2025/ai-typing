import { contextBridge, ipcRenderer, IpcRendererEvent } from 'electron';
import { IPC } from '../shared/ipc-channels';
import type {
  HotkeyFiredPayload,
  KeyValueValidationRequest,
  SettingsApi,
  SettingsUpdate,
} from '../shared/types';

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_e: IpcRendererEvent, payload: T) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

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
  hotkeyTestMode: (on: boolean) => ipcRenderer.invoke(IPC.HotkeyTestMode, on),
  onHotkeyFired: (cb) => subscribe<HotkeyFiredPayload>(IPC.HotkeyFired, cb),
  wizardComplete: () => ipcRenderer.invoke(IPC.WizardComplete),
};

contextBridge.exposeInMainWorld('settingsApi', api);
