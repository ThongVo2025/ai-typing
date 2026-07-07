import './bootstrap';
import { app, dialog, session } from 'electron';
import started from 'electron-squirrel-startup';
import { IPC } from '../shared/ipc-channels';
import { applyAutoLaunch } from './auto-launch';
import { initHotkeys, unregisterAll } from './hotkeys';
import { isHotkeyTestMode, registerIpcHandlers } from './ipc';
import log, { initLogging } from './logger';
import { voiceSession } from './session';
import { getAppSettings, getPublicSettings, isOnboardingCompleted, migrateOnboardingFlag } from './settings';
import * as sttWarm from './stt-warm';
import { createTray } from './tray';
import {
  getOverlayWindow,
  getWizardWindow,
  hideOverlay,
  showOverlay,
  showSettings,
  showWizard,
} from './windows';

// electron-squirrel-startup removes shortcuts on uninstall but leaves the
// login item behind — clean it up ourselves before the quit below.
if (process.argv[1] === '--squirrel-uninstall') {
  applyAutoLaunch(false);
}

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
    // Started from the login item (--hidden): stay in the tray, never pop
    // settings automatically — the tray + hotkey are the UI at login.
    const startHidden = process.argv.includes('--hidden');

    // Verified gap: a quiet boot wrote NO log lines, so the production log
    // file was never even created. Always log at least this one line.
    log.scope('boot').info(
      `v${app.getVersion()} packaged=${app.isPackaged} argv=${JSON.stringify(process.argv.slice(1))} userData=${app.getPath('userData')}`,
    );

    // Existing users (already have a Deepgram key from before this wizard existed) must
    // never see it — run this before the onboarding gate check below.
    migrateOnboardingFlag();

    // Mic permission for our own renderer (overlay) — deny everything else.
    session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
      callback(permission === 'media');
    });

    registerIpcHandlers();

    // Pre-create the overlay hidden so the AudioContext can spin up instantly later.
    getOverlayWindow();

    const settings = getAppSettings();
    // Idempotent — keeps the Run entry in sync on every boot (incl. --squirrel-firstrun).
    applyAutoLaunch(settings.autoLaunch);
    // Pre-dial the STT socket so the very first dictation after boot is instant too.
    if (getPublicSettings().hasDeepgramKey) sttWarm.warmUp();
    const hotkeyResult = initHotkeys(settings.hotkey, {
      onToggle: (via) => {
        // Wizard step 4 ("thử phím tắt"): borrow every fire to animate the wizard
        // instead of toggling a real dictation session. isHotkeyTestMode() is only
        // ever true while that step is mounted (see the b-trace in ipc.ts/windows.ts).
        if (isHotkeyTestMode()) {
          getWizardWindow()?.webContents.send(IPC.HotkeyFired, { via });
          return;
        }
        voiceSession.toggle();
      },
      onCancel: () => voiceSession.cancel(),
    });
    if (!hotkeyResult.ok) {
      // Surface the problem instead of silently running without a hotkey —
      // unless we started hidden from the login item, in which case just log.
      if (startHidden) {
        log.scope('boot').warn('hotkey registration failed while started hidden');
      } else {
        showSettings();
      }
    }

    createTray({
      onTestOverlay: () => {
        showOverlay();
        setTimeout(() => hideOverlay(), 3000);
      },
    });

    // First run: the 5-step wizard replaces the old "just open settings" prompt.
    // Existing users are exempt via migrateOnboardingFlag() above.
    const pub = getPublicSettings();
    const providerNeedsSetup =
      (pub.correctionProvider === 'anthropic-api' && !pub.hasAnthropicKey) ||
      (pub.correctionProvider === 'openai-compatible' && !pub.openaiBaseUrl.trim());
    if (!isOnboardingCompleted()) {
      if (startHidden) {
        log.scope('boot').info('started hidden (login item) — skipping first-run wizard');
      } else {
        showWizard();
      }
    } else if (!pub.hasDeepgramKey || providerNeedsSetup) {
      if (startHidden) {
        log.scope('boot').info('started hidden (login item) — skipping first-run settings prompt');
      } else {
        showSettings();
      }
    }
  };

  app.whenReady().then(onReady).catch((err) => {
    log.error('[boot] failed', err);
    dialog.showErrorBox('AI Typing — không khởi động được', String(err?.stack ?? err));
    app.quit();
  });

  app.on('will-quit', () => {
    unregisterAll();
    sttWarm.invalidate();
  });

  // Tray app: keep running when all windows are closed.
  app.on('window-all-closed', () => {
    /* no-op — quit only via tray menu */
  });
}
