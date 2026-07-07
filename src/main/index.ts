import './bootstrap';
import { app, dialog, session } from 'electron';
import started from 'electron-squirrel-startup';
import { initHotkeys, unregisterAll } from './hotkeys';
import { registerIpcHandlers } from './ipc';
import log, { initLogging } from './logger';
import { voiceSession } from './session';
import { getAppSettings, getPublicSettings } from './settings';
import { createTray } from './tray';
import { getOverlayWindow, hideOverlay, showOverlay, showSettings } from './windows';

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (started) {
  app.quit();
}

// Second launch should focus the settings window, not spawn a second instance
// (which would fail to register the global hotkey).
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  initLogging();
  // Squirrel convention: com.squirrel.<nupkgId=ai_typing>.<exeBaseName=ai-typing>
  app.setAppUserModelId('com.squirrel.ai_typing.ai-typing');

  app.on('second-instance', () => {
    showSettings();
  });

  const onReady = (): void => {
    // Mic permission for our own renderer (overlay) — deny everything else.
    session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
      callback(permission === 'media');
    });

    registerIpcHandlers();

    // Pre-create the overlay hidden so the AudioContext can spin up instantly later.
    getOverlayWindow();

    const settings = getAppSettings();
    const hotkeyResult = initHotkeys(settings.hotkey, {
      onToggle: () => voiceSession.toggle(),
      onCancel: () => voiceSession.cancel(),
    });
    if (!hotkeyResult.ok) {
      // Surface the problem instead of silently running without a hotkey.
      showSettings();
    }

    createTray({
      onTestOverlay: () => {
        showOverlay();
        setTimeout(() => hideOverlay(), 3000);
      },
    });

    // First run with missing config: open settings so onboarding starts immediately.
    const pub = getPublicSettings();
    const providerNeedsSetup =
      (pub.correctionProvider === 'anthropic-api' && !pub.hasAnthropicKey) ||
      (pub.correctionProvider === 'openai-compatible' && !pub.openaiBaseUrl.trim());
    if (!pub.hasDeepgramKey || providerNeedsSetup) {
      showSettings();
    }
  };

  app.whenReady().then(onReady).catch((err) => {
    log.error('[boot] failed', err);
    dialog.showErrorBox('AI Typing — không khởi động được', String(err?.stack ?? err));
    app.quit();
  });

  app.on('will-quit', () => {
    unregisterAll();
  });

  // Tray app: keep running when all windows are closed.
  app.on('window-all-closed', () => {
    /* no-op — quit only via tray menu */
  });
}
