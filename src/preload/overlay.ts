import { contextBridge, ipcRenderer, IpcRendererEvent } from 'electron';
import { IPC } from '../shared/ipc-channels';
import type { OverlayApi, ResultToast, SessionStatePayload, SttInterim } from '../shared/types';

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_e: IpcRendererEvent, payload: T) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const api: OverlayApi = {
  ready: () => ipcRenderer.send(IPC.OverlayReady),
  sendAudioChunk: (chunk: ArrayBuffer) => ipcRenderer.send(IPC.AudioChunk, chunk),
  toastHover: (hovering: boolean) => ipcRenderer.send(IPC.ToastHover, hovering),
  toastDismiss: () => ipcRenderer.send(IPC.ToastDismiss),
  ttsEnded: () => ipcRenderer.send(IPC.TtsEnded),
  micError: (message: string) => ipcRenderer.send(IPC.MicError, message),
  openSettings: () => ipcRenderer.send(IPC.OpenSettings),
  onSessionState: (cb) => subscribe<SessionStatePayload>(IPC.SessionState, cb),
  onInterim: (cb) => subscribe<SttInterim>(IPC.SttInterim, cb),
  onToast: (cb) => subscribe<ResultToast>(IPC.ResultToast, cb),
  onTtsPlay: (cb) => subscribe<ArrayBuffer>(IPC.TtsPlay, cb),
  onTtsStop: (cb) => subscribe<void>(IPC.TtsStop, () => cb()),
  onMicStart: (cb) => subscribe<void>(IPC.MicStart, () => cb()),
  onMicStop: (cb) => subscribe<void>(IPC.MicStop, () => cb()),
};

contextBridge.exposeInMainWorld('overlayApi', api);
