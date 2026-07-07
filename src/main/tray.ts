import path from 'node:path';
import { app, Menu, nativeImage, Tray } from 'electron';
import { showSettings } from './windows';

let tray: Tray | null = null;

/** 16x16 BGRA microphone-ish dot — fallback if assets/tray.png is missing. */
function buildFallbackTrayImage(): Electron.NativeImage {
  const size = 16;
  const buf = Buffer.alloc(size * size * 4, 0);
  const cx = 7.5;
  const cy = 7.5;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const d = Math.sqrt((px - cx) ** 2 + (py - cy) ** 2);
      if (d <= 6.5) {
        const i = (py * size + px) * 4;
        const inner = d <= 3 ? 255 : 200;
        buf[i] = 246; // B
        buf[i + 1] = 130; // G
        buf[i + 2] = 59; // R
        buf[i + 3] = inner; // A
      }
    }
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size });
}

export function createTray(options: { onTestOverlay: () => void }): Tray {
  // app.getAppPath() = project root in dev, asar root when packaged
  // (forge.config.ts RUNTIME_ASSETS copies the pngs into the package;
  // nativeImage.createFromPath reads from inside asar fine).
  const trayIcon = nativeImage.createFromPath(path.join(app.getAppPath(), 'assets', 'tray.png'));
  tray = new Tray(trayIcon.isEmpty() ? buildFallbackTrayImage() : trayIcon);
  tray.setToolTip('AI Typing — voice typing & English coach');

  const menu = Menu.buildFromTemplate([
    { label: 'Cài đặt…', click: () => showSettings() },
    { label: 'Test overlay (3s)', click: () => options.onTestOverlay() },
    { type: 'separator' },
    {
      label: 'Thoát',
      click: () => {
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
  tray.on('double-click', () => showSettings());
  return tray;
}

/** Wizard step 5 "Hoàn tất" — a friendly nudge now that the tray icon is the only UI left. */
export function showReadyBalloon(): void {
  if (!tray) return; // createTray() runs before showWizard() in index.ts, but stay defensive
  tray.displayBalloon({
    title: 'AI Typing',
    content: 'AI Typing đã sẵn sàng — gõ nhanh Ctrl 2 lần để bắt đầu nói',
  });
}
