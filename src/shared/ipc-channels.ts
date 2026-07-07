// Single source of truth for every IPC channel name.
export const IPC = {
  // Renderer -> Main (fire-and-forget)
  AudioChunk: 'audio:chunk',
  OverlayReady: 'overlay:ready',
  ToastHover: 'overlay:toast-hover',
  ToastDismiss: 'overlay:toast-dismiss',
  TtsEnded: 'tts:ended',
  MicError: 'mic:error',
  OpenSettings: 'window:open-settings',

  // Renderer -> Main (invoke/handle)
  SettingsGet: 'settings:get',
  SettingsSet: 'settings:set',
  KeysValidate: 'keys:validate',
  ValidateKeyValue: 'keys:validate-value',
  HotkeyApply: 'hotkey:apply',
  LogOpenFolder: 'log:open-folder',
  AppGetInfo: 'app:get-info',
  TtsPreview: 'tts:preview',
  HotkeyTestMode: 'hotkey:test-mode',
  WizardComplete: 'wizard:complete',

  // Main -> Renderer
  SessionState: 'session:state',
  SttInterim: 'stt:interim',
  ResultToast: 'result:toast',
  TtsPlay: 'tts:play',
  TtsStop: 'tts:stop',
  MicStart: 'mic:start',
  MicStop: 'mic:stop',
  HotkeyFired: 'hotkey:fired',
} as const;

export type IpcChannel = (typeof IPC)[keyof typeof IPC];
