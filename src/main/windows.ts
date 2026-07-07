import { BrowserWindow, screen } from 'electron';
import path from 'node:path';
import { getForegroundWindowRect } from './focused-display';
import log from './logger';

const wlog = log.scope('windows');
const overlayRendererLog = log.scope('overlay-renderer');
const settingsRendererLog = log.scope('settings-renderer');

let overlayWindow: BrowserWindow | null = null;
let settingsWindow: BrowserWindow | null = null;

function loadRenderer(win: BrowserWindow, page: 'overlay' | 'settings'): void {
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    win.loadURL(`${MAIN_WINDOW_VITE_DEV_SERVER_URL}/src/renderer/${page}/index.html`);
  } else {
    win.loadFile(
      path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/src/renderer/${page}/index.html`),
    );
  }
}

const OVERLAY_WIDTH = 480;
// Tall enough for the status card (incl. VU meter/spinner/error button) plus a
// toast with 3 errors; content is bottom-anchored so unused space stays transparent.
const OVERLAY_HEIGHT = 360;

/**
 * The overlay must NEVER take keyboard focus away from the app the user is
 * dictating into. Hence focusable:false and showInactive() only.
 */
export function getOverlayWindow(): BrowserWindow {
  if (overlayWindow && !overlayWindow.isDestroyed()) return overlayWindow;

  overlayWindow = new BrowserWindow({
    width: OVERLAY_WIDTH,
    height: OVERLAY_HEIGHT,
    frame: false,
    transparent: true,
    resizable: false,
    hasShadow: false,
    focusable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'overlay.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  overlayWindow.setAlwaysOnTop(true, 'screen-saver', 1);
  overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlayWindow.on('closed', () => {
    overlayWindow = null;
  });
  // Surface renderer console in the main log — vital for diagnosing "no beep/no UI" reports.
  overlayWindow.webContents.on('console-message', (event) => {
    switch (event.level) {
      case 'warning':
        overlayRendererLog.warn(event.message);
        break;
      case 'error':
        overlayRendererLog.error(event.message);
        break;
      default:
        overlayRendererLog.info(event.message);
    }
  });
  loadRenderer(overlayWindow, 'overlay');
  return overlayWindow;
}

/**
 * Show the overlay bottom-center of the display the user is TYPING on (the
 * focused window's display — that's where they're looking), falling back to
 * the cursor's display. Never steals focus.
 */
export function showOverlay(): void {
  const win = getOverlayWindow();
  const focusedRect = getForegroundWindowRect();
  const display = focusedRect
    ? screen.getDisplayMatching(focusedRect)
    : screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const { x, y, width, height } = display.workArea;
  wlog.info(
    `showOverlay focusedRect=${JSON.stringify(focusedRect)} display=${JSON.stringify(display.workArea)} visibleBefore=${win.isVisible()}`,
  );
  win.setBounds({
    x: Math.round(x + (width - OVERLAY_WIDTH) / 2),
    y: Math.round(y + height - OVERLAY_HEIGHT - 24),
    width: OVERLAY_WIDTH,
    height: OVERLAY_HEIGHT,
  });
  win.showInactive(); // never win.show() — it would steal focus
}

export function hideOverlay(): void {
  if (overlayWindow && !overlayWindow.isDestroyed()) overlayWindow.hide();
}

export function getSettingsWindow(): BrowserWindow {
  if (settingsWindow && !settingsWindow.isDestroyed()) return settingsWindow;

  settingsWindow = new BrowserWindow({
    width: 680,
    height: 760,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'settings.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  settingsWindow.on('closed', () => {
    settingsWindow = null;
  });
  // Surface renderer console in the main log, same as the overlay window.
  settingsWindow.webContents.on('console-message', (event) => {
    switch (event.level) {
      case 'warning':
        settingsRendererLog.warn(event.message);
        break;
      case 'error':
        settingsRendererLog.error(event.message);
        break;
      default:
        settingsRendererLog.info(event.message);
    }
  });
  loadRenderer(settingsWindow, 'settings');
  return settingsWindow;
}

export function showSettings(): void {
  const win = getSettingsWindow();
  win.show();
  win.focus();
}
