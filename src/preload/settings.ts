import { contextBridge, ipcRenderer } from 'electron';
import { IPC } from '../shared/ipc-channels';
import type { SettingsApi, SettingsUpdate } from '../shared/types';

const api: SettingsApi = {
  getSettings: () => ipcRenderer.invoke(IPC.SettingsGet),
  setSettings: (update: SettingsUpdate) => ipcRenderer.invoke(IPC.SettingsSet, update),
  validateKeys: () => ipcRenderer.invoke(IPC.KeysValidate),
  applyHotkey: (accelerator: string) => ipcRenderer.invoke(IPC.HotkeyApply, accelerator),
  openLogFolder: () => ipcRenderer.invoke(IPC.LogOpenFolder),
};

contextBridge.exposeInMainWorld('settingsApi', api);
